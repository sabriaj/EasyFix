(function initEasyFixConfig() {
  const consentScript = document.createElement("script");
  consentScript.src = new URL("analytics-consent.js", document.currentScript.src).href;
  document.head.append(consentScript);

  const pathname = String(window.location.pathname || "/");
  const host = String(window.location.hostname || "").toLowerCase();
  const configuredBasePath = String(window.localStorage.getItem("easyfix_base_path_override") || "").trim();
  const configuredApiUrl = host === "localhost"
    ? String(window.localStorage.getItem("easyfix_api_url_override") || "").trim()
    : "";
  const isLocalStaticHost =
    host === "localhost" ||
    host === "127.0.0.1" ||
    host === "[::1]" ||
    host === "";
  const production = host === "easyfix.services" || host === "www.easyfix.services";
  const defaultApiUrl = production
    ? "https://easyfix.onrender.com"
    : "https://easyfix-dev-1.onrender.com";
  const apiUrl = configuredApiUrl || defaultApiUrl;
  let basePath = "";

  if (configuredBasePath) {
    basePath = configuredBasePath;
  } else {
    const parts = pathname.split("/").filter(Boolean);
    const lastPart = parts[parts.length - 1] || "";
    const looksLikeFile = /\.[a-z0-9]+$/i.test(lastPart);
    // Local static testing should always resolve page links from the site root.
    // Otherwise clean URLs like /auth or /buy-credits get treated as directories
    // and navigation becomes /auth/login.html or /buy-credits/auth.html.
    if (isLocalStaticHost) {
      basePath = "";
    } else if (host.endsWith("github.io") && parts.length > 0) {
      basePath = `/${parts[0]}`;
    } else if (looksLikeFile && parts.length > 1) {
      basePath = `/${parts.slice(0, -1).join("/")}`;
    } else if (!looksLikeFile && parts.length > 0) {
      basePath = `/${parts.join("/")}`;
    }
  }

  basePath = basePath.replace(/\/+$/, "");

  function pagePath(page = "") {
    const cleanPage = String(page || "").replace(/^\/+/, "");
    if (!cleanPage) {
      return basePath || "/";
    }
    return `${basePath}/${cleanPage}`.replace(/\/+/g, "/");
  }

  function goToPage(page = "") {
    window.location.href = pagePath(page);
  }

  function setPaymentsEnabled(enabled) {
    const controls = document.querySelector("[data-payment-controls]");
    controls.disabled = !enabled;
    controls.style.opacity = enabled ? "" : "0.65";
    const notice = document.querySelector("[data-i18n='payments_soon']");
    notice.textContent = window.EASYFIX_I18N.t("payments_soon");
    notice.hidden = enabled;
  }

  async function checkPayments() {
    if (!document.querySelector("[data-payment-controls]")) return;
    let enabled = false;
    try {
      const response = await fetch(`${window.EASYFIX_CONFIG.API_URL}/agentaos/status`, {
        cache: "no-store", credentials: "omit", referrerPolicy: "no-referrer"
      });
      if (response.ok) {
        const status = await response.json();
        enabled = status.enabled === true && (!production || status.live === true);
      }
    } catch {
      // Keep checkout disabled if the server cannot confirm availability.
    }
    setPaymentsEnabled(enabled);
  }

  document.addEventListener("DOMContentLoaded", checkPayments);

  window.EASYFIX_CONFIG = Object.freeze({
    disablePayments: () => setPaymentsEnabled(false),
    API_URL: apiUrl.replace(/\/+$/, ""),
    BASE_PATH: basePath,
    pagePath,
    goToPage
  });
})();
