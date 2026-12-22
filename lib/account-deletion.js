import crypto from "node:crypto";
import { cancelPremiumForAccountDeletion } from "./agentaos-payments.js";

const PREMIUM_CANCEL_ERROR = "Account deletion could not be completed because Premium cancellation could not be confirmed. Please try again or contact EasyFix support.";

export function registerAccountDeletionRoutes({ app, emailActionLimiter, Firma, User, Notification, AgentaOS, AgentaSubscription, products, sha256Hex, getCookieValue, clearCookie, COOKIE_NAMES, errorWithTime }) {
  app.post("/delete-confirm", emailActionLimiter, async (req, res) => {
    const bodyToken = String(req.body?.token || req.body?.delete_token || req.body?.t || "").trim();
    const tokenHash = bodyToken ? sha256Hex(bodyToken) : getCookieValue(req, COOKIE_NAMES.deleteSession);
    if (!tokenHash) return res.status(400).json({ success: false, error: "Missing delete token" });

    let firmId = "";
    let deletionLockToken = "";
    let lockHeartbeat;
    try {
      const now = new Date();
      const candidate = await Firma.findOne({
        delete_token_hash: tokenHash,
        delete_token_expires: { $gt: now }
      }).select("_id email owner_user_id agentaos_subscription_id plan agentaos_subscription_status").lean();

      if (!candidate) {
        clearCookie(res, COOKIE_NAMES.deleteSession);
        return res.status(400).json({ success: false, error: "Invalid or expired link" });
      }

      firmId = String(candidate._id);
      deletionLockToken = crypto.randomUUID();
      const claimed = await Firma.findOneAndUpdate({
        _id: candidate._id,
        delete_token_hash: tokenHash,
        delete_token_expires: { $gt: new Date() },
        $or: [
          { deletion_lock_until: { $exists: false } },
          { deletion_lock_until: null },
          { deletion_lock_until: { $lte: new Date() } }
        ]
      }, { $set: {
        deletion_lock_token: deletionLockToken,
        deletion_lock_until: new Date(Date.now() + 60_000)
      } }, { new: true }).select("_id email owner_user_id agentaos_subscription_id plan agentaos_subscription_status").lean();

      if (!claimed) return res.status(409).json({ success: false, error: "Account deletion is already being processed. Please wait and try again." });

      lockHeartbeat = setInterval(() => {
        Firma.updateOne({ _id: candidate._id, deletion_lock_token: deletionLockToken }, {
          $set: { deletion_lock_until: new Date(Date.now() + 60_000) }
        }).catch(() => {});
      }, 15_000);
      lockHeartbeat.unref?.();

      try {
        await cancelPremiumForAccountDeletion({ AgentaOS, AgentaSubscription, Firma, products, firm: claimed });
      } catch (error) {
        errorWithTime("ACCOUNT DELETION PREMIUM CANCELLATION UNCONFIRMED", {
          errorName: String(error?.name || "Error").slice(0, 80),
          errorCode: String(error?.code || "").slice(0, 80)
        });
        return res.status(502).json({ success: false, error_code: "PREMIUM_CANCELLATION_UNCONFIRMED", error: PREMIUM_CANCEL_ERROR });
      }

      const deletedAt = new Date();
      const firmaResult = await Firma.updateOne({
        _id: candidate._id,
        deletion_lock_token: deletionLockToken,
        delete_token_hash: tokenHash
      }, { $set: {
        deleted_at: deletedAt,
        payment_status: "expired",
        expires_at: deletedAt
      } });
      if (!firmaResult.matchedCount && !firmaResult.n) throw new Error("Account deletion could not be persisted");

      if (claimed.owner_user_id) {
        const deletedEmail = `deleted-${String(claimed.owner_user_id)}@deleted.easyfix.local`;
        await User.updateOne(
          { _id: claimed.owner_user_id, role: "pro" },
          {
            $set: {
              name: "Deleted",
              surname: "Account",
              address: "",
              avatarUrl: "",
              email: deletedEmail,
              password_hash: "",
              deleted_at: deletedAt
            },
            $unset: {
              session_token: "",
              email_otp_hash: "",
              email_otp_expires: ""
            }
          }
        );
        await Notification.deleteMany({ recipient_user_id: claimed.owner_user_id });
      }

      const completed = await Firma.updateOne({
        _id: candidate._id,
        deletion_lock_token: deletionLockToken,
        delete_token_hash: tokenHash
      }, { $unset: {
        delete_token_hash: "",
        delete_token_expires: "",
        deletion_lock_token: "",
        deletion_lock_until: ""
      } });
      if (!completed.matchedCount && !completed.n) throw new Error("Account deletion completion could not be recorded");

      clearCookie(res, COOKIE_NAMES.deleteSession);
      return res.json({ success: true });
    } catch (error) {
      errorWithTime("DELETE CONFIRM ERROR", {
        errorName: String(error?.name || "Error").slice(0, 80),
        errorCode: String(error?.code || "").slice(0, 80)
      });
      return res.status(500).json({ success: false, error: "Account deletion could not be completed. Please try again." });
    } finally {
      if (lockHeartbeat) clearInterval(lockHeartbeat);
      if (firmId && deletionLockToken) {
        await Firma.updateOne({ _id: firmId, deletion_lock_token: deletionLockToken }, {
          $unset: { deletion_lock_token: "", deletion_lock_until: "" }
        }).catch(() => {});
      }
    }
  });
}
