(function () {
  const page = document.querySelector("[data-legal-page]");
  const i18n = window.EASYFIX_I18N;
  if (!page || !i18n) return;

  const choices = page.querySelectorAll("[data-legal-language-choice]");
  const documents = page.querySelectorAll("[data-legal-language]");

  function render() {
    const language = i18n.getLang();
    i18n.applyTranslations();
    document.title = `EasyFix - ${i18n.t(page.dataset.legalTitle)}`;

    choices.forEach(button => {
      button.setAttribute("aria-pressed", String(button.dataset.legalLanguageChoice === language));
    });
    documents.forEach(section => {
      section.hidden = section.dataset.legalLanguage !== language;
    });
  }

  choices.forEach(button => {
    button.addEventListener("click", () => i18n.setLang(button.dataset.legalLanguageChoice));
  });
  window.addEventListener("easyfix:languagechange", render);
  render();
})();
