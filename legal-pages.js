(function () {
  const page = document.querySelector("[data-legal-page]");
  const i18n = window.EASYFIX_I18N;
  if (!page || !i18n) return;

  const documents = page.querySelectorAll("[data-legal-language]");

  function render() {
    const language = i18n.getLang();
    document.documentElement.lang = language;
    i18n.applyTranslations();
    document.title = `EasyFix - ${i18n.t(page.dataset.legalTitle)}`;

    documents.forEach(section => {
      section.hidden = section.dataset.legalLanguage !== language;
    });
  }

  window.addEventListener("pageshow", render);
  window.addEventListener("easyfix:languagechange", render);
  render();
})();
