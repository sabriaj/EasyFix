import { isFirmVisibleStatus, isRealFirmRecord } from "./contact-unlock.js";
import { sendError } from "./http.js";

const publicListingFields = "_id name city country categories category description logoUrl photos plan";
const publicReviewFields = "-_id reviewer_display_name reviewer_avatar_url rating comment createdAt";
const listingOrder = { is_boosted: -1, createdAt: -1 };

function publicListing(firm, photoLimits) {
  return {
    _id: firm._id,
    name: firm.name,
    city: firm.city,
    country: firm.country,
    categories: firm.categories,
    category: firm.category,
    description: firm.description || "",
    logoUrl: firm.logoUrl || "",
    photos: Array.isArray(firm.photos) ? firm.photos.slice(0, photoLimits[firm.plan === "premium" ? "premium" : "free"]) : [],
    plan: firm.plan || "free"
  };
}

function publicReview(review) {
  return {
    reviewer_display_name: review.reviewer_display_name,
    reviewer_avatar_url: review.reviewer_avatar_url,
    rating: review.rating,
    comment: review.comment,
    createdAt: review.createdAt
  };
}

function searchFilters(country) {
  const filters = [
    { deleted_at: null },
    { payment_status: "active" },
    { name: { $exists: true, $nin: [null, ""] } }
  ];
  if (country === "MK") {
    filters.push({ country: { $in: ["MK", "", null] } });
  } else if (/^[A-Z]{2}$/.test(country)) {
    filters.push({ country });
  }
  return filters;
}

export function registerPublicListingRoutes({ app, Firma, Review, photoLimits, isValidId, requireUserSession, requireRole, errorWithTime }) {
  async function search(filters) {
    const firms = await Firma.find({ $and: filters }).select(publicListingFields).sort(listingOrder).lean();
    if (!firms.length) return [];

    const summaries = await Review.aggregate([
      { $match: { firm_id: { $in: firms.map(firm => firm._id) } } },
      { $group: { _id: "$firm_id", averageRating: { $avg: "$rating" }, reviewCount: { $sum: 1 } } }
    ]);
    const byId = new Map(summaries.map(summary => [String(summary._id), summary]));
    return firms.map(firm => {
      const summary = byId.get(String(firm._id));
      return {
        ...publicListing(firm, photoLimits),
        averageRating: Math.round(Number(summary?.averageRating || 0) * 10) / 10,
        reviewCount: Number(summary?.reviewCount || 0)
      };
    });
  }

  async function readListing(firmId, fields) {
    const firm = await Firma.findById(firmId).select(`${fields} payment_status deleted_at`).lean();
    return isRealFirmRecord(firm) && isFirmVisibleStatus(firm.payment_status) ? firm : null;
  }

  async function readReviews(firmId) {
    const reviews = await Review.find({ firm_id: firmId }).select(publicReviewFields).sort({ createdAt: -1 }).lean();
    const average = reviews.length
      ? reviews.reduce((sum, review) => sum + Number(review.rating || 0), 0) / reviews.length
      : 0;
    return { reviews: reviews.map(publicReview), averageRating: Math.round(average * 10) / 10 };
  }

  app.get("/firms", async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    try {
      const country = String(req.query.country || "").trim().toUpperCase();
      return res.json(await search(searchFilters(country)));
    } catch (error) {
      errorWithTime("FIRMS ERROR:", error);
      return res.status(500).send("Server error");
    }
  });

  app.get("/firms/near", async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    try {
      const country = String(req.query.country || "").trim().toUpperCase();
      const lat = Number(req.query.lat);
      const lng = Number(req.query.lng);
      const requestedRadius = Number(req.query.radius_km || 25);
      const radius = Number.isFinite(requestedRadius) ? Math.max(1, Math.min(requestedRadius, 200)) : 25;

      if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
        return sendError(res, 400, "MISSING_LAT_LNG");
      }

      const filters = searchFilters(country);
      filters.push({
        location: {
          $nearSphere: {
            $geometry: { type: "Point", coordinates: [lng, lat] },
            $maxDistance: radius * 1000
          }
        }
      });
      return res.json(await search(filters));
    } catch (error) {
      errorWithTime("FIRMS NEAR ERROR:", error);
      return res.status(500).json({ success: false, error: "Server error" });
    }
  });

  app.get("/firms/:id", async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    try {
      const firmId = String(req.params.id || "").trim();
      if (!isValidId(firmId)) return sendError(res, 400, "INVALID_FIELDS");
      const firm = await readListing(firmId, publicListingFields);
      if (!firm) return sendError(res, 404, "FIRM_NOT_FOUND");

      const { reviews, averageRating } = await readReviews(firm._id);
      return res.json({
        success: true,
        firm: publicListing(firm, photoLimits),
        reviews,
        averageRating,
        reviewCount: reviews.length
      });
    } catch (error) {
      errorWithTime("PUBLIC FIRM DETAIL ERROR:", error);
      return sendError(res, 500, "SERVER_ERROR");
    }
  });

  app.get("/firms/:id/reviews", async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    try {
      const firmId = String(req.params.id || "").trim();
      if (!isValidId(firmId)) return sendError(res, 400, "INVALID_FIELDS");
      const firm = await readListing(firmId, "_id name");
      if (!firm) return sendError(res, 404, "FIRM_NOT_FOUND");

      const { reviews, averageRating } = await readReviews(firm._id);
      return res.json({ success: true, reviews, averageRating, count: reviews.length });
    } catch (error) {
      errorWithTime("REVIEWS LIST ERROR:", error);
      return sendError(res, 500, "SERVER_ERROR");
    }
  });

  app.get("/firms/:id/reviews/me", requireUserSession, requireRole("client"), async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    try {
      const firmId = String(req.params.id || "").trim();
      if (!isValidId(firmId)) return sendError(res, 400, "INVALID_FIELDS");
      const firm = await readListing(firmId, "_id name");
      if (!firm) return sendError(res, 404, "FIRM_NOT_FOUND");

      const review = await Review.findOne({ firm_id: firm._id, reviewer_user_id: req.authUser._id })
        .select("-_id rating comment").lean();
      return res.json({ success: true, review: review ? { rating: review.rating, comment: review.comment } : null });
    } catch (error) {
      errorWithTime("OWN REVIEW ERROR:", error);
      return sendError(res, 500, "SERVER_ERROR");
    }
  });
}
