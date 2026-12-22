(() => {
  "use strict";

  const config = window.SCANVIORA_LEGAL_CONFIG || {};
  const allowedLanguages = new Set(["en", "cs", "ru"]);
  const page = document.body.dataset.legalPage || "";
  const article = document.querySelector(".legal-article");
  if (!article) return;

  const englishArticle = article.innerHTML;
  const englishHero = {
    kicker: document.querySelector(".legal-hero .legal-kicker")?.textContent || "",
    title: document.querySelector(".legal-hero h1")?.textContent || "",
    intro: document.querySelector(".legal-hero > p")?.textContent || "",
    meta: Array.from(document.querySelectorAll(".legal-meta span"), item => item.textContent || ""),
  };
  const englishToc = Array.from(document.querySelectorAll(".legal-toc nav a"), item => item.textContent || "");
  const messages = {
    en: {
      home: "Back to site",
      privacy: "Privacy",
      terms: "Terms",
      deleteAccount: "Delete account",
      support: "Support",
      contents: "On this page",
      footer: "Legal and privacy",
      missing: "Not configured in this build",
      individual: "Independent developer",
      company: "Registered company",
      notApplicableIndividual: "Not applicable to an independent developer",
      contact: "Contact",
      language: "Language",
      contactChannels: "Contact channels",
      generalContact: "General information",
      supportContact: "Customer support",
      privacyContact: "Privacy and GDPR requests",
      securityContact: "Security reports",
      notificationsContact: "Automated notifications",
      notificationsOutbound: "Outbound notifications only; replies are not monitored.",
    },
    cs: {
      home: "Zpět na web",
      privacy: "Soukromí",
      terms: "Podmínky",
      deleteAccount: "Smazat účet",
      support: "Podpora",
      contents: "Na této stránce",
      footer: "Právní informace a soukromí",
      missing: "V tomto sestavení není nastaveno",
      individual: "Nezávislý vývojář",
      company: "Registrovaná společnost",
      notApplicableIndividual: "Nevztahuje se na nezávislého vývojáře",
      contact: "Kontakt",
      language: "Jazyk",
      contactChannels: "Kontaktní kanály",
      generalContact: "Obecné informace",
      supportContact: "Zákaznická podpora",
      privacyContact: "Ochrana soukromí a žádosti GDPR",
      securityContact: "Bezpečnostní hlášení",
      notificationsContact: "Automatická oznámení",
      notificationsOutbound: "Pouze odchozí oznámení; odpovědi se nekontrolují.",
    },
    ru: {
      home: "Вернуться на сайт",
      privacy: "Конфиденциальность",
      terms: "Условия",
      deleteAccount: "Удаление аккаунта",
      support: "Поддержка",
      contents: "На этой странице",
      footer: "Правовая информация",
      missing: "Не настроено в этой сборке",
      individual: "Независимый разработчик",
      company: "Зарегистрированная компания",
      notApplicableIndividual: "Не применяется к независимому разработчику",
      contact: "Контакт",
      language: "Язык",
      contactChannels: "Контактные каналы",
      generalContact: "Общая информация",
      supportContact: "Поддержка клиентов",
      privacyContact: "Конфиденциальность и запросы GDPR",
      securityContact: "Сообщения о безопасности",
      notificationsContact: "Автоматические уведомления",
      notificationsOutbound: "Только исходящие уведомления; ответы не проверяются.",
    },
  };
  const identityPending = {
    en: "Verified operator identity will be published before launch",
    cs: "Ověřená identita provozovatele bude zveřejněna před spuštěním",
    ru: "Подтверждённая идентичность оператора будет опубликована до запуска",
  };
  const deletionCopy = {
    en: {
      title: "Delete your account securely",
      intro: "This panel verifies your current session, workspace ownership and legal-retention exceptions before any deletion. No completion is reported until the server transaction succeeds.",
      loading: "Checking your account and workspace…",
      guestTitle: "Sign in to start a verified deletion",
      guestIntro: "Self-service deletion requires the account session. If you cannot sign in, use the monitored privacy contact from the email address associated with the account.",
      signIn: "Sign in to delete your account",
      requestByEmail: "Request deletion by email",
      accountLabel: "Deleting account",
      scopeLabel: "Deletion scope",
      scope: "Owned personal workspace data and eligible files are removed. Other tenants and co-owned workspaces are never deleted.",
      password: "Current password",
      passwordHint: "Required to reauthenticate password accounts.",
      googleReauth: "You signed in with Google. Sign in again within 10 minutes immediately before deletion.",
      confirmation: "Type DELETE MY ACCOUNT",
      retention: "I understand that contracts marked for legal retention are copied to a restricted retention store and that backups and security logs follow their documented schedules.",
      submit: "Permanently delete account",
      deleting: "Deleting account…",
      blocked: "Account deletion is blocked because you own a workspace with another member. Transfer ownership first or contact privacy support.",
      emailVerification: "The account owner must be verified. Submit from the account email or sign in to continue.",
      phraseMismatch: "Type the confirmation phrase exactly.",
      retentionRequired: "Confirm that you understand the documented retention exceptions.",
      passwordRequired: "Enter your current password to reauthenticate.",
      signInAgain: "The Google session is not recent enough. Sign out and sign in again with Google, then return to this page.",
      signOutAgain: "Sign out and sign in again",
      complete: "Account deleted. Eligible workspace data was removed, sessions were invalidated, Drive revocation was attempted, and any retained-contract exception was recorded.",
      error: "Deletion did not complete. No completion is being claimed.",
      retry: "Check account status",
    },
    cs: {
      title: "Bezpečně smazat účet",
      intro: "Tento panel ověří aktuální relaci, vlastnictví pracovního prostoru a zákonné výjimky uchovávání před jakýmkoli smazáním. Dokončení se zobrazí až po úspěšné transakci serveru.",
      loading: "Kontrola účtu a pracovního prostoru…",
      guestTitle: "Přihlaste se pro ověřené smazání",
      guestIntro: "Samoobslužné smazání vyžaduje relaci účtu. Pokud se nemůžete přihlásit, použijte sledovaný kontakt pro soukromí z e-mailové adresy spojené s účtem.",
      signIn: "Přihlásit se a smazat účet",
      requestByEmail: "Požádat o smazání e-mailem",
      accountLabel: "Mazaný účet",
      scopeLabel: "Rozsah smazání",
      scope: "Odstraní se vlastněná osobní data pracovního prostoru a způsobilé soubory. Jiní nájemci ani spoluvlastněné pracovní prostory se nikdy nesmažou.",
      password: "Aktuální heslo",
      passwordHint: "Vyžadováno pro opětovné ověření účtu s heslem.",
      googleReauth: "Přihlásili jste se přes Google. Bezprostředně před smazáním se znovu přihlaste, nejpozději do 10 minut.",
      confirmation: "Napište DELETE MY ACCOUNT",
      retention: "Rozumím tomu, že smlouvy označené pro zákonné uchování se zkopírují do omezeného archivu uchovávání a že zálohy a bezpečnostní protokoly se řídí zdokumentovanými cykly.",
      submit: "Trvale smazat účet",
      deleting: "Mazání účtu…",
      blocked: "Smazání účtu je blokováno, protože vlastníte pracovní prostor s dalším členem. Nejprve převeďte vlastnictví nebo kontaktujte podporu pro soukromí.",
      emailVerification: "Vlastník účtu musí být ověřen. Odešlete žádost z e-mailu účtu nebo se přihlaste.",
      phraseMismatch: "Napište potvrzovací frázi přesně.",
      retentionRequired: "Potvrďte, že rozumíte zdokumentovaným výjimkám uchovávání.",
      passwordRequired: "Pro opětovné ověření zadejte aktuální heslo.",
      signInAgain: "Relace Google není dostatečně čerstvá. Odhlaste se, znovu se přihlaste přes Google a vraťte se na tuto stránku.",
      signOutAgain: "Odhlásit a znovu se přihlásit",
      complete: "Účet byl smazán. Způsobilá data pracovního prostoru byla odstraněna, relace zneplatněny, odvolání přístupu Drive bylo zahájeno a případná výjimka uchovávání smlouvy byla zaznamenána.",
      error: "Smazání nebylo dokončeno. Dokončení se nevykazuje.",
      retry: "Zkontrolovat stav účtu",
    },
    ru: {
      title: "Безопасно удалить аккаунт",
      intro: "Эта панель проверяет текущую сессию, владение рабочим пространством и законные исключения хранения до любого удаления. Завершение показывается только после успешной серверной транзакции.",
      loading: "Проверяем аккаунт и рабочее пространство…",
      guestTitle: "Войдите для подтверждённого удаления",
      guestIntro: "Для самостоятельного удаления требуется сессия аккаунта. Если войти невозможно, используйте контролируемый контакт по конфиденциальности с адреса электронной почты аккаунта.",
      signIn: "Войти и удалить аккаунт",
      requestByEmail: "Запросить удаление по email",
      accountLabel: "Удаляемый аккаунт",
      scopeLabel: "Объём удаления",
      scope: "Удаляются данные личного рабочего пространства и допустимые файлы. Данные других арендаторов и совместно принадлежащие пространства никогда не удаляются.",
      password: "Текущий пароль",
      passwordHint: "Требуется для повторной аутентификации аккаунта с паролем.",
      googleReauth: "Вы вошли через Google. Войдите снова не более чем за 10 минут до удаления.",
      confirmation: "Введите DELETE MY ACCOUNT",
      retention: "Я понимаю, что договоры с законным удержанием копируются в ограниченное хранилище, а резервные копии и журналы безопасности следуют документированным срокам.",
      submit: "Удалить аккаунт навсегда",
      deleting: "Удаляем аккаунт…",
      blocked: "Удаление заблокировано, потому что вы владеете пространством с другим участником. Сначала передайте владение или обратитесь в поддержку по конфиденциальности.",
      emailVerification: "Владелец аккаунта должен быть подтверждён. Отправьте запрос с email аккаунта или войдите.",
      phraseMismatch: "Введите контрольную фразу точно.",
      retentionRequired: "Подтвердите, что вам понятны документированные исключения хранения.",
      passwordRequired: "Введите текущий пароль для повторной аутентификации.",
      signInAgain: "Сессия Google недостаточно новая. Выйдите, войдите снова через Google и вернитесь на эту страницу.",
      signOutAgain: "Выйти и войти снова",
      complete: "Аккаунт удалён. Допустимые данные пространства удалены, сессии аннулированы, отзыв доступа Drive запущен, а исключение хранения договора записано при наличии.",
      error: "Удаление не завершено. Завершение не заявляется.",
      retry: "Проверить состояние аккаунта",
    },
  };
  let deletionAccount = null;
  let deletionStatusLoaded = false;

  const translatedArticle = window.SCANVIORA_LEGAL_CONTENT?.[page] || {};
  const titles = {
    privacy: {
      en: "Privacy Policy — Scanviora AI",
      cs: "Zásady ochrany osobních údajů — Scanviora AI",
      ru: "Политика конфиденциальности — Scanviora AI",
    },
    terms: {
      en: "Terms of Service — Scanviora AI",
      cs: "Podmínky služby — Scanviora AI",
      ru: "Условия использования — Scanviora AI",
    },
    "delete-account": {
      en: "Delete your account — Scanviora AI",
      cs: "Smazání účtu — Scanviora AI",
      ru: "Удаление аккаунта — Scanviora AI",
    },
    support: {
      en: "Support and data rights — Scanviora AI",
      cs: "Podpora a práva k údajům — Scanviora AI",
      ru: "Поддержка и права на данные — Scanviora AI",
    },
  };

  function queryLanguage() {
    const requested = new URLSearchParams(window.location.search).get("lang");
    return requested && allowedLanguages.has(requested) ? requested : null;
  }

  let language = queryLanguage() || "en";
  if (!queryLanguage()) {
    try {
      const stored = window.localStorage.getItem("scanviora.legal.language");
      if (stored === "cs" || stored === "ru" || stored === "en") language = stored;
    } catch {
      // English remains the default when storage is unavailable.
    }
  }

  function setRouteLinks() {
    for (const link of document.querySelectorAll("[data-legal-route]")) {
      const route = link.getAttribute("data-legal-route");
      if (!route) continue;
      link.setAttribute("href", `/${route}?lang=${language}`);
    }
  }

  function configuredEmail(key) {
    const value = typeof config[key] === "string" ? config[key].trim() : "";
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) ? value : "";
  }

  function contactSubject(kind) {
    return {
      general: "Scanviora AI general inquiry",
      support: "Scanviora AI support request",
      privacy: "Scanviora AI privacy request",
      security: "Scanviora AI security report",
    }[kind] || "Scanviora AI contact request";
  }

  function setContactLink(link, kind, email) {
    if (!email) {
      link.setAttribute("aria-disabled", "true");
      link.removeAttribute("href");
      return;
    }
    link.href = `mailto:${email}?subject=${encodeURIComponent(contactSubject(kind))}`;
    link.textContent = email;
    link.title = email;
    link.removeAttribute("aria-disabled");
  }

  function populateContactDirectory() {
    const copy = messages[language];
    const directory = document.createElement("section");
    directory.className = "legal-contact-directory";
    directory.setAttribute("data-legal-contact-directory", "");
    directory.setAttribute("aria-label", copy.contactChannels);

    const heading = document.createElement("strong");
    heading.textContent = copy.contactChannels;
    const grid = document.createElement("div");
    grid.className = "legal-facts";

    const contacts = [
      ["general", "generalEmail", "generalContact"],
      ["support", "supportEmail", "supportContact"],
      ["privacy", "privacyEmail", "privacyContact"],
      ["security", "securityEmail", "securityContact"],
    ];
    if (page === "privacy") {
      contacts.push(["notifications", "notificationsEmail", "notificationsContact"]);
    }

    for (const [kind, emailKey, labelKey] of contacts) {
      const email = configuredEmail(emailKey);
      if (!email) continue;
      const fact = document.createElement("div");
      fact.className = "legal-fact";
      const label = document.createElement("span");
      label.textContent = copy[labelKey];
      const value = document.createElement("strong");
      if (kind === "notifications") {
        const link = document.createElement("a");
        link.href = `mailto:${email}`;
        link.textContent = email;
        link.title = email;
        link.setAttribute("data-legal-contact-link", kind);
        link.setAttribute("data-legal-notification-email", "");
        value.append(link);
        const note = document.createElement("small");
        note.textContent = copy.notificationsOutbound;
        fact.append(label, value, note);
      } else {
        const link = document.createElement("a");
        link.setAttribute("data-legal-contact-link", kind);
        setContactLink(link, kind, email);
        value.append(link);
        fact.append(label, value);
      }
      grid.append(fact);
    }

    directory.append(heading, grid);
    const existing = article.querySelector("[data-legal-contact-directory]");
    if (existing) {
      existing.replaceWith(directory);
    } else {
      const info = article.querySelector(".legal-info");
      if (info) info.insertAdjacentElement("afterend", directory);
      else article.prepend(directory);
    }
  }

  function setConfiguredContacts() {
    const operatorName = typeof config.operatorName === "string" ? config.operatorName.trim()
      : typeof config.legalEntityName === "string" ? config.legalEntityName.trim() : "";
    for (const element of document.querySelectorAll("[data-legal-value]")) {
      const key = element.getAttribute("data-legal-value");
      let value = config[key];
      if (key === "legalEntityName") value = operatorName;
      if (key === "operatorType") {
        value = config.operatorType === "company" ? messages[language].company : messages[language].individual;
      }
      if ((key === "operatorName" || key === "legalEntityName")
          && config.operatorIdentityVerified !== true) {
        element.textContent = identityPending[language];
        element.removeAttribute("data-legal-missing");
        continue;
      }
      if (value === null || value === undefined || String(value).trim() === "") {
        const fact = element.closest(".legal-fact");
        if (config.operatorType === "individual" && ["registeredAddress", "registrationNumber", "euRepresentative"].includes(key)) {
          element.textContent = messages[language].notApplicableIndividual;
          element.removeAttribute("data-legal-missing");
        } else if (fact && fact.hasAttribute("data-legal-optional")) {
          fact.hidden = true;
        } else {
          element.textContent = messages[language].missing;
          element.setAttribute("data-legal-missing", "true");
        }
        continue;
      }
      element.removeAttribute("data-legal-missing");
      const emailKind = {
        generalEmail: "general",
        supportEmail: "support",
        privacyEmail: "privacy",
        securityEmail: "security",
      }[key];
      const email = emailKind ? configuredEmail(key) : "";
      if (email) {
        const existingLink = element.querySelector("[data-legal-contact-link]");
        if (existingLink) {
          setContactLink(existingLink, emailKind, email);
        } else {
          const link = document.createElement("a");
          setContactLink(link, emailKind, email);
          element.replaceChildren(link);
        }
      } else {
        element.textContent = String(value);
      }
    }
    for (const element of document.querySelectorAll("[data-legal-notification-email]")) {
      element.textContent = configuredEmail("notificationsEmail");
    }
    const emails = {
      general: configuredEmail("generalEmail"),
      support: configuredEmail("supportEmail"),
      privacy: configuredEmail("privacyEmail"),
      security: configuredEmail("securityEmail"),
    };
    for (const link of document.querySelectorAll("[data-legal-contact-link]")) {
      const kind = link.getAttribute("data-legal-contact-link");
      setContactLink(link, kind, emails[kind] || "");
    }
    populateContactDirectory();
  }

  function syncChrome() {
    document.documentElement.lang = language;
    document.title = titles[page]?.[language] || titles[page]?.en || document.title;
    const copy = messages[language];
    const setText = (selector, value) => {
      const node = document.querySelector(selector);
      if (node) node.textContent = value;
    };
    setText("[data-legal-home]", copy.home);
    setText("[data-legal-nav='privacy']", copy.privacy);
    setText("[data-legal-nav='terms']", copy.terms);
    setText("[data-legal-nav='delete-account']", copy.deleteAccount);
    setText("[data-legal-nav='support']", copy.support);
    setText("[data-legal-contents]", copy.contents);
    setText("[data-legal-footer-label]", copy.footer);
    const languageGroup = document.querySelector(".legal-language");
    if (languageGroup) languageGroup.setAttribute("aria-label", copy.language);
    for (const button of document.querySelectorAll("[data-legal-language]")) {
      button.setAttribute("aria-pressed", String(button.getAttribute("data-legal-language") === language));
    }
    setRouteLinks();
    setConfiguredContacts();
  }

  function syncPageCopy() {
    const pageCopy = window.SCANVIORA_LEGAL_CONTENT?.[page];
    const hero = pageCopy?.hero?.[language];
    const toc = pageCopy?.toc?.[language];
    if (hero) {
      const kicker = document.querySelector(".legal-hero .legal-kicker");
      const heading = document.querySelector(".legal-hero h1");
      const intro = document.querySelector(".legal-hero > p");
      const meta = document.querySelector(".legal-meta");
      if (kicker) kicker.textContent = hero.kicker;
      if (heading) heading.textContent = hero.title;
      if (intro) intro.textContent = hero.intro;
      if (meta && Array.isArray(hero.meta)) {
        meta.replaceChildren(...hero.meta.map(value => {
          const item = document.createElement("span");
          item.textContent = value;
          return item;
        }));
      }
    }
    if (Array.isArray(toc)) {
      const links = document.querySelectorAll(".legal-toc nav a");
      links.forEach((link, index) => {
        if (typeof toc[index] === "string") link.textContent = toc[index];
      });
    }
    if (language === "en") {
      const kicker = document.querySelector(".legal-hero .legal-kicker");
      const heading = document.querySelector(".legal-hero h1");
      const intro = document.querySelector(".legal-hero > p");
      const meta = document.querySelector(".legal-meta");
      if (kicker) kicker.textContent = englishHero.kicker;
      if (heading) heading.textContent = englishHero.title;
      if (intro) intro.textContent = englishHero.intro;
      if (meta) {
        meta.replaceChildren(...englishHero.meta.map(value => {
          const item = document.createElement("span");
          item.textContent = value;
          return item;
        }));
      }
      document.querySelectorAll(".legal-toc nav a").forEach((link, index) => {
        if (englishToc[index]) link.textContent = englishToc[index];
      });
    }
  }

  function configureDeletionEmailLink(email) {
    const link = document.querySelector("[data-deletion-email]");
    if (!link || !email) return;
    const subject = "Scanviora AI account deletion request";
    const body = [
      "I request deletion of my Scanviora AI account.",
      "",
      "Account email:",
      "Whether I still have access: yes / no",
      "",
      "I understand that I may be asked to verify ownership and that legally retained contracts may be excepted.",
      "I have not attached identity documents or credentials.",
    ].join("\n");
    link.href = `mailto:${email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
    link.removeAttribute("aria-disabled");
  }

  function setDeletionMessage(text) {
    const element = document.querySelector("[data-deletion-error]");
    if (!element) return;
    element.textContent = text || "";
    element.hidden = !text;
  }

  function syncDeletionCopy() {
    const copy = deletionCopy[language];
    for (const element of document.querySelectorAll("[data-deletion-text]")) {
      const key = element.getAttribute("data-deletion-text");
      if (key && copy[key]) element.textContent = copy[key];
    }
    for (const element of document.querySelectorAll("[data-deletion-placeholder]")) {
      const key = element.getAttribute("data-deletion-placeholder");
      if (key && copy[key]) element.setAttribute("placeholder", copy[key]);
    }
    configureDeletionEmailLink(config.privacyEmail);
    if (deletionAccount) renderDeletionAccount(deletionAccount);
  }

  function renderDeletionAccount(status) {
    const copy = deletionCopy[language];
    deletionAccount = status;
    const guest = document.querySelector("[data-deletion-guest]");
    const shell = document.querySelector("[data-deletion-form-shell]");
    const form = document.querySelector("[data-deletion-form]");
    const loading = document.querySelector("[data-deletion-loading]");
    const blocked = document.querySelector("[data-deletion-blocked]");
    const summary = document.querySelector("[data-deletion-account-summary]");
    const scope = document.querySelector("[data-deletion-scope-summary]");
    const passwordRow = document.querySelector("[data-deletion-password-row]");
    const googleNotice = document.querySelector("[data-deletion-google-notice]");
    const submit = document.querySelector("[data-deletion-submit]");
    const signOut = document.querySelector("[data-deletion-signout]");
    if (loading) loading.hidden = true;
    if (guest) guest.hidden = true;
    if (shell) shell.hidden = false;
    if (summary) summary.textContent = `${copy.accountLabel}: ${status.email || ""}`;
    if (scope) {
      scope.textContent = `${copy.scopeLabel}: ${status.workspaceCount} workspace(s), ${status.workspacesToDelete || 0} owned deletion, ${status.membershipsToRemove || 0} membership removal.`;
    }
    if (blocked) blocked.hidden = status.canDelete !== false;
    if (form) form.hidden = status.canDelete === false;
    if (passwordRow) passwordRow.hidden = !status.hasPassword;
    if (googleNotice) {
      googleNotice.hidden = status.hasPassword || status.reauthenticated === true;
      googleNotice.textContent = copy.signInAgain;
    }
    if (submit) {
      submit.disabled = status.canDelete === false
        || (!status.hasPassword && status.reauthenticated !== true);
    }
    if (signOut) signOut.hidden = status.hasPassword || status.reauthenticated === true;
  }

  async function loadDeletionStatus() {
    if (deletionStatusLoaded) return;
    deletionStatusLoaded = true;
    const copy = deletionCopy[language];
    try {
      const response = await fetch("/api/account/deletion/status", {
        method: "GET",
        credentials: "include",
        cache: "no-store",
        headers: { Accept: "application/json" },
      });
      const body = await response.json().catch(() => null);
      const loading = document.querySelector("[data-deletion-loading]");
      if (loading) loading.hidden = true;
      if (response.status === 401) {
        const guest = document.querySelector("[data-deletion-guest]");
        if (guest) guest.hidden = false;
        return;
      }
      if (!response.ok || !body?.success) throw new Error(body?.code || `HTTP ${response.status}`);
      renderDeletionAccount(body);
    } catch {
      setDeletionMessage(copy.error);
      const retry = document.querySelector("[data-deletion-retry]");
      if (retry) retry.hidden = false;
    }
  }

  async function submitDeletion(event) {
    event.preventDefault();
    const copy = deletionCopy[language];
    if (!deletionAccount || !deletionAccount.canDelete) return;
    const phrase = document.querySelector("#deletion-confirmation")?.value || "";
    const retention = document.querySelector("#deletion-retention")?.checked === true;
    const password = document.querySelector("#deletion-password")?.value || "";
    const submit = document.querySelector("[data-deletion-submit]");
    setDeletionMessage("");
    if (phrase !== deletionAccount.confirmationPhrase) {
      setDeletionMessage(copy.phraseMismatch);
      return;
    }
    if (!retention) {
      setDeletionMessage(copy.retentionRequired);
      return;
    }
    if (deletionAccount.hasPassword && !password) {
      setDeletionMessage(copy.passwordRequired);
      return;
    }
    if (!deletionAccount.hasPassword && deletionAccount.reauthenticated !== true) {
      setDeletionMessage(copy.signInAgain);
      return;
    }
    if (submit) {
      submit.disabled = true;
      submit.textContent = copy.deleting;
    }
    try {
      const response = await fetch("/api/account/delete", {
        method: "POST",
        credentials: "include",
        cache: "no-store",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({
          confirmation: phrase,
          acknowledgeRetention: retention,
          ...(deletionAccount.hasPassword ? { password } : {}),
        }),
      });
      const body = await response.json().catch(() => null);
      if (!response.ok || !body?.success) {
        const code = typeof body?.code === "string" ? body.code : "";
        if (code === "REAUTHENTICATION_FAILED") throw new Error(copy.passwordRequired);
        if (code === "SIGN_IN_AGAIN_WITH_GOOGLE") throw new Error(copy.signInAgain);
        if (code === "WORKSPACE_OWNERSHIP_ACTION_REQUIRED") throw new Error(copy.blocked);
        throw new Error(body?.message || copy.error);
      }
      const form = document.querySelector("[data-deletion-form]");
      const completed = document.querySelector("[data-deletion-complete]");
      if (form) form.hidden = true;
      if (completed) {
        completed.hidden = false;
        completed.textContent = `${copy.complete} ${body.retainedContractCount ? `(${body.retainedContractCount})` : ""}`;
      }
    } catch (reason) {
      setDeletionMessage(reason instanceof Error ? reason.message : copy.error);
      if (submit) {
        submit.disabled = false;
        submit.textContent = copy.submit;
      }
    }
  }

  function runDeletionTool() {
    if (page !== "delete-account" || !document.querySelector("[data-deletion-tool]")) return;
    syncDeletionCopy();
    const form = document.querySelector("[data-deletion-form]");
    form?.addEventListener("submit", submitDeletion);
    document.querySelector("[data-deletion-retry]")?.addEventListener("click", () => {
      deletionStatusLoaded = false;
      const retry = document.querySelector("[data-deletion-retry]");
      if (retry) retry.hidden = true;
      const loading = document.querySelector("[data-deletion-loading]");
      if (loading) loading.hidden = false;
      void loadDeletionStatus();
    });
    document.querySelector("[data-deletion-signout]")?.addEventListener("click", async () => {
      await fetch("/api/auth/sign-out", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      }).catch(() => undefined);
      window.location.assign("/auth?mode=login&returnTo=%2Fdelete-account");
    });
    void loadDeletionStatus();
  }

  function render(nextLanguage) {
    language = nextLanguage;
    article.innerHTML = language === "en" ? englishArticle : translatedArticle[language] || englishArticle;
    const requested = new URL(window.location.href);
    requested.searchParams.set("lang", language);
    window.history.replaceState(null, "", requested.toString());
    try {
      window.localStorage.setItem("scanviora.legal.language", language);
    } catch {
      // A language preference is optional.
    }
    syncChrome();
    syncPageCopy();
    syncDeletionCopy();
    article.focus({ preventScroll: true });
  }

  for (const button of document.querySelectorAll("[data-legal-language]")) {
    button.addEventListener("click", () => {
      const next = button.getAttribute("data-legal-language");
      if (!next || !allowedLanguages.has(next) || next === language) return;
      render(next);
    });
  }

  article.tabIndex = -1;
  syncChrome();
  syncPageCopy();
  runDeletionTool();
  if (language !== "en") render(language);
})();
