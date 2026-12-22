(function () {
  if (window.EASYFIX_ANALYTICS_CONSENT_LOADED) return;
  window.EASYFIX_ANALYTICS_CONSENT_LOADED = true;
  const assetBase = new URL(".", document.currentScript.src);
  const measurementId = "G-CWDYCJ09D8";
  const preferenceKey = "easyfix_analytics_consent";
  const disableKey = `ga-disable-${measurementId}`;
  const publicPaths = new Map([
    ["", "index.html"],
    ["index.html", "index.html"],
    ["contact.html", "contact.html"],
    ["privacy.html", "privacy.html"]
  ]);

  function publicPageUrl(value) {
    if (!value) return "";
    try {
      const url = new URL(value);
      if (url.origin !== assetBase.origin || !url.pathname.startsWith(assetBase.pathname)) return "";
      const page = publicPaths.get(url.pathname.slice(assetBase.pathname.length));
      return page ? new URL(page, assetBase).href : "";
    } catch {
      return "";
    }
  }

  const pageLocation = publicPageUrl(window.location.href);
  let tag;
  let loaded = false;
  let initialized = false;
  let storageWriteFailed = false;
  window[disableKey] = true;

  function readChoice() {
    if (storageWriteFailed) return null;
    try {
      const saved = JSON.parse(window.localStorage.getItem(preferenceKey));
      if (saved?.version === 1 && (saved.analytics === "accepted" || saved.analytics === "rejected")) {
        return saved.analytics;
      }
    } catch {
      // Disabled also covers browsers that deny access to localStorage.
    }
    return null;
  }

  function clearAnalyticsCookies() {
    const host = window.location.hostname;
    const domains = [""];
    if (host) domains.push(host);
    if (host.endsWith(".easyfix.services")) domains.push("easyfix.services");
    const paths = new Set(["/", assetBase.pathname, assetBase.pathname.replace(/\/$/, "") || "/"]);
    for (const name of ["_ga", `_ga_${measurementId.slice(2)}`]) {
      for (const path of paths) {
        for (const domain of domains) {
          const scope = domain ? `; Domain=${domain}` : "";
          document.cookie = `${name}=; Max-Age=0; Path=${path}${scope}`;
        }
      }
    }
  }

  function synchronizeAnalytics() {
    const choice = readChoice();
    if (!pageLocation || choice !== "accepted") {
      const wasEnabled = window[disableKey] === false;
      window[disableKey] = true;
      if (wasEnabled || choice === "rejected" || storageWriteFailed) clearAnalyticsCookies();
      return choice;
    }

    if (!tag) {
      tag = document.createElement("script");
      tag.async = true;
      tag.referrerPolicy = "no-referrer";
      tag.src = `https://www.googletagmanager.com/gtag/js?id=${measurementId}`;
      tag.addEventListener("load", () => {
        loaded = true;
        synchronizeAnalytics();
      }, { once: true });
      tag.addEventListener("error", () => {
        tag.remove();
        tag = null;
      }, { once: true });
      document.head.append(tag);
    }
    // A pending script can finish after withdrawal. It has no queued configuration.
    if (!loaded) return choice;

    window[disableKey] = false;
    if (initialized) return choice;
    initialized = true;

    window.dataLayer = window.dataLayer || [];
    function gtag() {
      window.dataLayer.push(arguments);
    }
    const page = { page_location: pageLocation, page_referrer: publicPageUrl(document.referrer) };
    gtag("consent", "default", {
      analytics_storage: "granted",
      ad_storage: "denied",
      ad_user_data: "denied",
      ad_personalization: "denied"
    });
    gtag("js", new Date());
    gtag("set", page);
    gtag("config", measurementId, {
      ...page,
      send_page_view: false,
      allow_google_signals: false,
      allow_ad_personalization_signals: false
    });
    gtag("event", "page_view", { ...page, send_to: measurementId });
    return choice;
  }

  function saveChoice(analytics) {
    try {
      window.localStorage.setItem(preferenceKey, JSON.stringify({ version: 1, analytics }));
      storageWriteFailed = false;
    } catch {
      storageWriteFailed = true;
      try {
        window.localStorage.removeItem(preferenceKey);
      } catch {
        // Keep analytics disabled in this document even if the previous choice cannot be removed.
      }
    }
  }

  function mountSettings() {
    const controls = document.createElement("div");
    controls.innerHTML = `
      <button type="button" class="rounded-lg px-2 py-2 text-sm font-semibold underline focus-visible:ring-2 focus-visible:ring-blue-600"
        aria-controls="easyfix-analytics-settings" aria-expanded="false" data-consent="settings"></button>
      <section id="easyfix-analytics-settings" aria-labelledby="easyfix-analytics-title"
        style="position:fixed;z-index:60;left:0;right:0;margin:auto;width:calc(100% - 1rem);max-width:34rem;max-height:45vh;overflow:auto"
        class="rounded-xl border border-blue-200 bg-white p-3 text-sm text-gray-800 shadow-lg" hidden>
        <h2 id="easyfix-analytics-title" tabindex="-1" class="font-bold text-blue-900" data-consent="title"></h2>
        <p class="mt-2" data-consent="description"></p>
        <div class="mt-3 flex flex-wrap gap-2">
          <button type="button" class="flex-1 rounded-lg border border-blue-700 px-3 py-2 font-semibold text-blue-800 hover:bg-blue-50 focus-visible:ring-2 focus-visible:ring-blue-600" data-consent="accept"></button>
          <button type="button" class="flex-1 rounded-lg border border-blue-700 px-3 py-2 font-semibold text-blue-800 hover:bg-blue-50 focus-visible:ring-2 focus-visible:ring-blue-600" data-consent="reject"></button>
        </div>
        <p class="mt-2 text-red-700" role="status" data-consent="unavailable" hidden></p>
      </section>`;

    const panel = controls.querySelector("section");
    const settings = controls.querySelector('[data-consent="settings"]');
    const title = controls.querySelector('[data-consent="title"]');
    const unavailable = controls.querySelector('[data-consent="unavailable"]');
    const accept = controls.querySelector('[data-consent="accept"]');
    const reject = controls.querySelector('[data-consent="reject"]');
    const labels = controls.querySelectorAll("[data-consent]");
    let footer = document.querySelector("footer");
    if (!footer || footer.hasAttribute("data-i18n")) {
      footer = document.createElement("footer");
      footer.className = "text-center text-blue-800";
      if (document.body.classList.contains("items-center")) document.body.classList.add("flex-col");
      document.body.append(footer);
    }
    const legalLink = footer.querySelector('a[href="privacy.html"], a[href="terms.html"]');
    if (legalLink) legalLink.after(settings);
    else footer.append(settings);
    document.body.append(panel);

    const sticky = document.querySelector("#registerStickyBar");
    if (sticky) settings.classList.add("text-blue-800");
    const position = () => {
      const offset = (sticky?.offsetHeight || 0) + 8;
      panel.style.bottom = `calc(${offset}px + env(safe-area-inset-bottom))`;
      footer.style.marginBottom = panel.hidden ? "" :
        `calc(${offset + panel.offsetHeight}px + env(safe-area-inset-bottom))`;
    };
    if (window.ResizeObserver) {
      const observer = new window.ResizeObserver(position);
      observer.observe(panel);
      if (sticky) observer.observe(sticky);
    }
    const translate = () => {
      const i18n = window.EASYFIX_I18N;
      if (!i18n) return;
      let lang = document.documentElement.lang;
      try {
        lang = window.localStorage.getItem("easyfix_lang") || lang;
      } catch {
        // The consent UI can still use the document language.
      }
      labels.forEach(element => {
        element.textContent = i18n.t(`analytics_consent_${element.dataset.consent}`, undefined, lang);
      });
    };
    const setOpen = open => {
      panel.hidden = !open;
      position();
      settings.setAttribute("aria-expanded", String(open));
    };
    const showChoice = () => {
      const choice = readChoice();
      accept.setAttribute("aria-pressed", String(choice === "accepted"));
      reject.setAttribute("aria-pressed", String(choice === "rejected"));
    };
    const choose = choice => {
      saveChoice(choice);
      synchronizeAnalytics();
      showChoice();
      unavailable.hidden = !storageWriteFailed;
      if (!storageWriteFailed) {
        setOpen(false);
        settings.focus({ preventScroll: true });
      }
    };

    setOpen(Boolean(pageLocation && !readChoice()));
    settings.addEventListener("click", () => {
      setOpen(panel.hidden);
      if (!panel.hidden) title.focus();
    });
    panel.addEventListener("keydown", event => {
      if (event.key !== "Escape") return;
      setOpen(false);
      settings.focus({ preventScroll: true });
    });
    accept.addEventListener("click", () => choose("accepted"));
    reject.addEventListener("click", () => choose("rejected"));
    const refresh = () => {
      showChoice();
      setOpen(Boolean(pageLocation && !readChoice()));
      translate();
    };
    window.addEventListener("pageshow", refresh);
    window.addEventListener("storage", event => {
      if (event.key === preferenceKey || event.key === null) refresh();
      else if (event.key === "easyfix_lang") translate();
    });
    window.addEventListener("easyfix:languagechange", translate);
    showChoice();
    translate();
  }

  function start() {
    if (window.EASYFIX_I18N) {
      mountSettings();
      return;
    }
    // Some pages use fixed-language copy. Load translations for this control only.
    const translations = document.createElement("script");
    translations.src = new URL("i18n.js", assetBase).href;
    translations.dataset.consentOnly = "true";
    translations.addEventListener("load", mountSettings, { once: true });
    document.head.append(translations);
  }

  window.addEventListener("storage", event => {
    if (event.key === preferenceKey || event.key === null) synchronizeAnalytics();
  });
  window.addEventListener("pageshow", synchronizeAnalytics);
  synchronizeAnalytics();
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", start, { once: true });
  } else {
    start();
  }
})();
