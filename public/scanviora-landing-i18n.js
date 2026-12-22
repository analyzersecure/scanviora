(() => {
  'use strict';

  const STORAGE_KEY = 'docscan.ui.language.v1';
  const SOURCE_KEY = 'docscan.ui.language.source';
  const allowed = ['ru', 'en', 'cs'];
  const translations = {
    en: {
      'Scanviora AI — Документы и интеллектуальная обработка': 'Scanviora AI — Documents and intelligent processing',
      'Как работает': 'How it works',
      'Возможности': 'Features',
      'Войти': 'Sign in',
      'Звёздный гиперпрыжок: включить или остановить': 'Star flight: toggle animation',
      'От задачи.': 'From the task.',
      'До результата.': 'To the result.',
      'Сканируйте, распознавайте и обрабатывайте документы. Один понятный процесс — от изображения до готовых данных.': 'Scan, recognize and process documents in one clear workflow — from image to structured data.',
      'Увидеть процесс': 'See the workflow',
      'Начать работу': 'Get started',
      'Массовый импорт': 'Batch import',
      'Работа с договорами': 'Contract workflow',
      'РАСПОЗНАННЫЕ ПОЛЯ': 'RECOGNIZED FIELDS',
      'Имя и фамилия': 'Full name',
      'Тип': 'Type',
      'Номер': 'Number',
      'Результат': 'Result',
      '✓ Готов к проверке': '✓ Ready for review',
      '✓ Данные извлечены': '✓ Data extracted',
      'Поля готовы к проверке': 'Fields are ready for review',
      '▤ Готовый результат': '▤ Finished result',
      'Один документ → одна запись': 'One document → one record',
      'СКАНИРОВАНИЕ В ДЕЙСТВИИ': 'SCANNING IN ACTION',
      'Загрузили документы.': 'Upload the documents.',
      'Получили данные.': 'Get structured data.',
      'Увидьте весь процесс: очередь документов, сканирование, извлечение полей и готовые структурированные данные.': 'See the complete flow: document queue, scanning, field extraction and ready-to-use structured data.',
      '3 файла в очереди · готово к запуску': '3 files queued · ready to start',
      'ГОТОВ': 'READY',
      '01 / Документы': '01 / Documents',
      'Паспорт · 1.4 МБ': 'Passport · 1.4 MB',
      'Виза · 0.8 МБ': 'Visa · 0.8 MB',
      'Договор · 2 страницы': 'Contract · 2 pages',
      'В очереди': 'Queued',
      'Очередь:': 'Queue:',
      '3 документа': '3 documents',
      '· Автоопределение': '· Auto detection',
      '02 / Предпросмотр документа': '02 / Document preview',
      'Ожидает обработки': 'Waiting for processing',
      '01 · Скан': '01 · Scan',
      '02 · Извлечение': '02 · Extraction',
      '03 · Готово': '03 · Complete',
      '03 / Извлечённые данные': '03 / Extracted data',
      'ПАСПОРТ': 'PASSPORT',
      'ВИЗА': 'VISA',
      'ДОГОВОР': 'CONTRACT',
      'Имя': 'First name',
      'Фамилия': 'Last name',
      'Дата рождения': 'Date of birth',
      'Категория': 'Category',
      'Срок действия': 'Expiry date',
      'Работодатель': 'Employer',
      'Сотрудник': 'Employee',
      'Документ': 'Document',
      'Дата': 'Date',
      'Статус': 'Status',
      'Готов к проверке': 'Ready for review',
      'Готово к проверке и сохранению': 'Ready for review and saving',
      'Иллюстрация извлечения данных': 'Data extraction illustration',
      'Нажмите «Запустить импорт», чтобы увидеть весь процесс.': 'Press “Start import” to see the complete workflow.',
      'Можно выбрать любой документ из очереди.': 'You can select any document in the queue.',
      '▶ Запустить импорт': '▶ Start import',
      'Interactive workflow illustration. Document processing is available only when the separate application and Gemini release gates pass.': 'Interactive workflow illustration. Document processing is available only when the separate application and Gemini release gates pass.',
      'Сканирование и OCR': 'Scanning and OCR',
      'Изображения и PDF превращаются в структурированные поля для проверки.': 'Images and PDFs become structured fields for review.',
      'Очередь документов, автоматическая обработка и понятный результат.': 'Document queue, automatic processing and a clear result.',
      'Договоры и история': 'Contracts and history',
      'Подготовка документов и работа с данными в одном приложении.': 'Prepare documents and work with data in one application.',
      'Документы · Интеллектуальная обработка': 'Documents · Intelligent processing',
      'Паспорт': 'Passport',
      'Виза': 'Visa',
      'Договор': 'Contract',
      'Документ готов к проверке': 'Document is ready for review',
      '✓ Готов': '✓ Done',
      'Обработка': 'Processing',
      'Завершено': 'Completed',
      'Анализ изображения…': 'Analyzing image…',
      '02 / Сканирование': '02 / Scanning',
      '02 / Извлечение полей': '02 / Field extraction',
      'Автозаполнение полей…': 'Filling fields automatically…',
      'Документ готов': 'Document ready',
      'Все 3 файла обработаны · данные готовы': 'All 3 files processed · data ready',
      '3 / 3 ГОТОВО': '3 / 3 COMPLETE',
      '✓ Три документа прошли обработку и получили структурированные данные.': '✓ All three documents were processed and structured.',
      'Можно повторить анимацию или выбрать любой готовый файл.': 'You can replay the animation or select any completed file.',
      '↻ Повторить обработку': '↻ Run again',
      'Комплект готов: 3 документа': 'All set: 3 documents',
      'Обрабатываются три файла': 'Processing three files',
      'Линия сканирования → определение полей → готовый документ': 'Scan line → field detection → completed document',
      'Обработка…': 'Processing…',
    },
    cs: {
      'Scanviora AI — Документы и интеллектуальная обработка': 'Scanviora AI — Dokumenty a inteligentní zpracování',
      'Как работает': 'Jak to funguje',
      'Возможности': 'Funkce',
      'Войти': 'Přihlásit se',
      'Звёздный гиперпрыжок: включить или остановить': 'Hvězdný let: zapnout nebo zastavit animaci',
      'От задачи.': 'Od zadání.',
      'До результата.': 'K výsledku.',
      'Сканируйте, распознавайте и обрабатывайте документы. Один понятный процесс — от изображения до готовых данных.': 'Skenujte, rozpoznávejte a zpracovávejte dokumenty. Jeden srozumitelný postup – od obrázku k hotovým datům.',
      'Увидеть процесс': 'Prohlédnout proces',
      'Начать работу': 'Začít pracovat',
      'Массовый импорт': 'Hromadný import',
      'Работа с договорами': 'Práce se smlouvami',
      'РАСПОЗНАННЫЕ ПОЛЯ': 'ROZPOZNANÁ POLE',
      'Имя и фамилия': 'Jméno a příjmení',
      'Тип': 'Typ',
      'Номер': 'Číslo',
      'Результат': 'Výsledek',
      '✓ Готов к проверке': '✓ Připraveno ke kontrole',
      '✓ Данные извлечены': '✓ Údaje extrahovány',
      'Поля готовы к проверке': 'Pole jsou připravena ke kontrole',
      '▤ Готовый результат': '▤ Hotový výsledek',
      'Один документ → одна запись': 'Jeden dokument → jeden záznam',
      'СКАНИРОВАНИЕ В ДЕЙСТВИИ': 'SKENOVÁNÍ V AKCI',
      'Загрузили документы.': 'Nahrajte dokumenty.',
      'Получили данные.': 'Získejte strukturovaná data.',
      'Увидьте весь процесс: очередь документов, сканирование, извлечение полей и готовые структурированные данные.': 'Prohlédněte si celý postup: frontu dokumentů, skenování, extrakci polí a připravená strukturovaná data.',
      '3 файла в очереди · готово к запуску': '3 soubory ve frontě · připraveno ke spuštění',
      'ГОТОВ': 'PŘIPRAVENO',
      '01 / Документы': '01 / Dokumenty',
      'Паспорт · 1.4 МБ': 'Pas · 1,4 MB',
      'Виза · 0.8 МБ': 'Vízum · 0,8 MB',
      'Договор · 2 страницы': 'Smlouva · 2 strany',
      'В очереди': 'Ve frontě',
      'Очередь:': 'Fronta:',
      '3 документа': '3 dokumenty',
      '· Автоопределение': '· Automatické určení',
      '02 / Предпросмотр документа': '02 / Náhled dokumentu',
      'Ожидает обработки': 'Čeká na zpracování',
      '01 · Скан': '01 · Sken',
      '02 · Извлечение': '02 · Extrakce',
      '03 · Готово': '03 · Hotovo',
      '03 / Извлечённые данные': '03 / Extrahovaná data',
      'ПАСПОРТ': 'PAS',
      'ВИЗА': 'VÍZUM',
      'ДОГОВОР': 'SMLOUVA',
      'Имя': 'Jméno',
      'Фамилия': 'Příjmení',
      'Дата рождения': 'Datum narození',
      'Категория': 'Kategorie',
      'Срок действия': 'Platnost do',
      'Работодатель': 'Zaměstnavatel',
      'Сотрудник': 'Zaměstnanec',
      'Документ': 'Dokument',
      'Дата': 'Datum',
      'Статус': 'Stav',
      'Готов к проверке': 'Připraveno ke kontrole',
      'Готово к проверке и сохранению': 'Připraveno ke kontrole a uložení',
      'Иллюстрация извлечения данных': 'Ilustrace extrakce dat',
      'Нажмите «Запустить импорт», чтобы увидеть весь процесс.': 'Stiskněte „Spustit import“ a prohlédněte si celý postup.',
      'Можно выбрать любой документ из очереди.': 'Můžete vybrat kterýkoli dokument ve frontě.',
      '▶ Запустить импорт': '▶ Spustit import',
      'Interactive workflow illustration. Document processing is available only when the separate application and Gemini release gates pass.': 'Interaktivní náhled postupu. Zpracování dokumentů je dostupné pouze po schválení samostatných release gates aplikace a Gemini.',
      'Сканирование и OCR': 'Skenování a OCR',
      'Изображения и PDF превращаются в структурированные поля для проверки.': 'Obrázky a PDF se mění na strukturovaná pole ke kontrole.',
      'Очередь документов, автоматическая обработка и понятный результат.': 'Fronta dokumentů, automatické zpracování a jasný výsledek.',
      'Договоры и история': 'Smlouvy a historie',
      'Подготовка документов и работа с данными в одном приложении.': 'Příprava dokumentů a práce s daty v jedné aplikaci.',
      'Документы · Интеллектуальная обработка': 'Dokumenty · Inteligentní zpracování',
      'Паспорт': 'Pas',
      'Виза': 'Vízum',
      'Договор': 'Smlouva',
      'Документ готов к проверке': 'Dokument je připraven ke kontrole',
      '✓ Готов': '✓ Hotovo',
      'Обработка': 'Zpracování',
      'Завершено': 'Dokončeno',
      'Анализ изображения…': 'Analýza obrázku…',
      '02 / Сканирование': '02 / Skenování',
      '02 / Извлечение полей': '02 / Extrakce polí',
      'Автозаполнение полей…': 'Automatické vyplnění polí…',
      'Документ готов': 'Dokument je hotový',
      'Все 3 файла обработаны · данные готовы': 'Všechny 3 soubory zpracovány · data připravena',
      '3 / 3 ГОТОВО': '3 / 3 HOTOVO',
      '✓ Три документа прошли обработку и получили структурированные данные.': '✓ Tři dokumenty byly zpracovány a mají strukturovaná data.',
      'Можно повторить анимацию или выбрать любой готовый файл.': 'Můžete animaci opakovat nebo vybrat kterýkoli hotový soubor.',
      '↻ Повторить обработку': '↻ Opakovat zpracování',
      'Комплект готов: 3 документа': 'Sada je hotová: 3 dokumenty',
      'Обрабатываются три файла': 'Zpracovávají se tři soubory',
      'Линия сканирования → определение полей → готовый документ': 'Skenovací linka → určení polí → hotový dokument',
      'Обработка…': 'Zpracování…',
    },
  };
  const footerTranslations = {
    en: {
      aria: 'Legal and contact',
      privacy: 'Privacy',
      terms: 'Terms',
      deleteAccount: 'Delete account',
      support: 'Support',
      contact: 'Contact',
    },
    cs: {
      aria: 'Právní informace a kontakt',
      privacy: 'Soukromí',
      terms: 'Podmínky',
      deleteAccount: 'Smazat účet',
      support: 'Podpora',
      contact: 'Kontakt',
    },
    ru: {
      aria: 'Правовая информация и контакты',
      privacy: 'Конфиденциальность',
      terms: 'Условия',
      deleteAccount: 'Удаление аккаунта',
      support: 'Поддержка',
      contact: 'Контакт',
    },
  };
  const contactConfigKeys = {
    general: 'generalEmail',
    support: 'supportEmail',
    privacy: 'privacyEmail',
    security: 'securityEmail',
  };
  const contactSubjects = {
    general: 'Scanviora AI general inquiry',
    support: 'Scanviora AI support request',
    privacy: 'Scanviora AI privacy request',
    security: 'Scanviora AI security report',
  };
  const availabilityCopy = {
    en: {
      available: 'Available',
      unavailable: 'Separate application deployment',
      driveUnavailable: 'Not part of this public release',
      geminiUnavailable: 'Not part of this public release',
    },
    cs: {
      available: 'Dostupné',
      unavailable: 'Samostatné nasazení aplikace',
      driveUnavailable: 'Není součástí tohoto veřejného vydání',
      geminiUnavailable: 'Není součástí tohoto veřejného vydání',
    },
    ru: {
      available: 'Доступно',
      unavailable: 'Отдельное развёртывание приложения',
      driveUnavailable: 'Не входит в этот публичный выпуск',
      geminiUnavailable: 'Не входит в этот публичный выпуск',
    },
  };

  let stored = null;
  let manual = false;
  try {
    stored = localStorage.getItem(STORAGE_KEY);
    manual = localStorage.getItem(SOURCE_KEY) === 'manual';
  } catch { /* Language detection still works without storage. */ }
  const phoneLanguages = navigator.languages && navigator.languages.length ? navigator.languages : [navigator.language || 'en'];
  const detected = phoneLanguages.reduce((result, locale) => {
    if (result) return result;
    const normalized = String(locale).toLowerCase();
    if (normalized.startsWith('ru')) return 'ru';
    if (normalized.startsWith('cs') || normalized.startsWith('cz')) return 'cs';
    if (normalized.startsWith('en')) return 'en';
    return '';
  }, '');
  let language = manual && allowed.includes(stored) ? stored : detected || 'en';
  const originals = new WeakMap();
  const lastApplied = new WeakMap();

  function translate(source) {
    if (language === 'ru') return source;
    const trimmed = source.trim();
    if (!trimmed) return source;
    const dictionary = translations[language];
    let translated = dictionary[trimmed];
    if (!translated && trimmed.startsWith('02 / ')) {
      const tail = trimmed.slice(5);
      translated = `02 / ${dictionary[tail] || tail}`;
    }
    if (!translated && /^✓ .+ готов к проверке$/.test(trimmed)) {
      translated = language === 'en'
        ? trimmed.replace(' готов к проверке', ' is ready for review')
        : trimmed.replace(' готов к проверке', ' je připraven ke kontrole');
    }
    if (!translated) return source;
    return source.replace(trimmed, translated);
  }

  function localizedNode(node) {
    const parent = node.parentElement;
    if (!parent || parent.closest('script,style,canvas,textarea,input,[data-i18n-skip]')) return;
    const current = node.nodeValue || '';
    let source = originals.get(node);
    if (source === undefined || current !== lastApplied.get(node)) {
      source = current;
      originals.set(node, source);
    }
    const next = translate(source);
    lastApplied.set(node, next);
    if (current !== next) node.nodeValue = next;
  }

  function scan(root) {
    if (root.nodeType === Node.TEXT_NODE) {
      localizedNode(root);
      return;
    }
    if (root.nodeType !== Node.ELEMENT_NODE) return;
    if (root.matches('script,style,canvas,textarea,input,[data-i18n-skip]')) return;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const node = walker.currentNode;
      if (node.nodeType === Node.TEXT_NODE) localizedNode(node);
    }
    for (const element of root.querySelectorAll('[aria-label],[title]')) {
      for (const attribute of ['aria-label', 'title']) {
        if (!element.hasAttribute(attribute)) continue;
        const value = element.getAttribute(attribute);
        if (!value || element.dataset.i18nSourceAttribute === value) continue;
        const key = `${attribute}:${value}`;
        if (!element.dataset.i18nSourceMap) element.dataset.i18nSourceMap = key;
        const sourceValue = element.dataset.i18nSourceMap.startsWith(`${attribute}:`)
          ? element.dataset.i18nSourceMap.slice(attribute.length + 1)
          : value;
        element.setAttribute(attribute, translate(sourceValue));
      }
    }
  }

  function syncButtons() {
    document.documentElement.lang = language;
    for (const button of document.querySelectorAll('[data-landing-language]')) {
      button.setAttribute('aria-pressed', String(button.dataset.landingLanguage === language));
    }
  }

  function syncFooter() {
    const footer = document.querySelector('.footer-legal');
    const copy = footerTranslations[language];
    if (!footer || !copy) return;
    footer.setAttribute('aria-label', copy.aria);
    for (const element of footer.querySelectorAll('[data-landing-footer]')) {
      const key = element.dataset.landingFooter;
      if (key && copy[key]) element.textContent = copy[key];
    }
    for (const link of footer.querySelectorAll('[data-landing-legal-route]')) {
      const route = link.dataset.landingLegalRoute;
      if (route) link.href = `/${route}?lang=${language}`;
    }
    const config = window.SCANVIORA_LEGAL_CONFIG || {};
    for (const link of footer.querySelectorAll('[data-landing-contact]')) {
      const kind = link.dataset.landingContact;
      const emailKey = contactConfigKeys[kind];
      const email = emailKey && typeof config[emailKey] === 'string' ? config[emailKey].trim() : '';
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        link.hidden = true;
        link.removeAttribute('href');
        continue;
      }
      link.hidden = false;
      link.href = `mailto:${email}?subject=${encodeURIComponent(contactSubjects[kind])}`;
      link.textContent = email;
    }
  }

  function gateApproved(config, name) {
    const gate = config?.releaseGates?.[name];
    return gate?.approved === true
      && Array.isArray(gate.blockers)
      && gate.blockers.length === 0;
  }

  function syncAvailability() {
    const config = window.SCANVIORA_LEGAL_CONFIG || {};
    const copy = availabilityCopy[language] || availabilityCopy.en;
    const states = {
      'application-core': gateApproved(config, 'APPLICATION_CORE_RELEASE')
        ? copy.available
        : copy.unavailable,
      'google-drive': gateApproved(config, 'GOOGLE_DRIVE_RESTRICTED_ACCESS_RELEASE')
        && config.compliance?.googleRestrictedScopeVerification === 'verified'
        && config.compliance?.casaAssessment === 'verified'
        && config.compliance?.googleLimitedUseVerified === true
        ? copy.available
        : copy.driveUnavailable,
      gemini: gateApproved(config, 'GEMINI_DOCUMENT_PROCESSING_RELEASE')
        && ['paid', 'unpaid'].includes(config.compliance?.geminiServiceTier)
        && config.compliance?.geminiDataProcessingTermsVerified === true
        && config.compliance?.geminiDocumentProcessingApproved === true
        ? copy.available
        : copy.geminiUnavailable,
    };
    for (const element of document.querySelectorAll('[data-release-kind]')) {
      const kind = element.dataset.releaseKind;
      if (kind === 'website') {
        element.dataset.releaseState = 'available';
        element.textContent = copy.available;
      } else if (states[kind]) {
        const state = states[kind] === copy.available ? 'available' : 'separate';
        element.dataset.releaseState = state;
        element.textContent = states[kind];
      }
    }
  }

  try { localStorage.setItem(STORAGE_KEY, language); } catch { /* Volatile choice. */ }
  scan(document.body);
  document.title = translate(document.title);
  syncButtons();
  syncFooter();
  syncAvailability();

  for (const button of document.querySelectorAll('[data-landing-language]')) {
    button.addEventListener('click', () => {
      const next = button.dataset.landingLanguage;
      if (!allowed.includes(next) || next === language) return;
      try {
        localStorage.setItem(STORAGE_KEY, next);
        localStorage.setItem(SOURCE_KEY, 'manual');
      } catch { /* The page still reloads with the detected language. */ }
      location.reload();
    });
  }

  new MutationObserver(records => {
    for (const record of records) {
      if (record.type === 'characterData') localizedNode(record.target);
      if (record.type === 'childList') {
        for (const node of record.addedNodes) scan(node);
      }
    }
  }).observe(document.body, { subtree: true, childList: true, characterData: true });
})();
