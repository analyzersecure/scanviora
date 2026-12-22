/* Scanviora AI — deterministic guest UI localization for DPP and HPP (V4.1 loop fix).
 * UI-only. Does not touch contract PDF, signer data, signature canvas or server messages.
 */
(() => {
  'use strict';
  const STORAGE_KEY = 'docscan.ui.language.v1';
  const allowed = new Set(['en', 'cs', 'ru']);
  const queryLang = new URLSearchParams(location.search).get('ui_lang');
  const row = (ru, en, cs) => ({ru, en, cs});
  const labels = [
    ['.guest-header small', row('Защищённый просмотр документа','Secure document viewing','Zabezpečené zobrazení dokumentu')],
    ['.guest-brow > span:first-child',row('ДОКУМЕНТ','DOCUMENT','DOKUMENT')],
    ['.guest-facts > div:first-child > span',row('Получатель','Recipient','Příjemce')],
    ['.guest-facts > div:last-child > span',row('Ссылка действует до','Link expires','Odkaz platí do')],
    ['#demoNotice strong',row('ТЕСТОВОЕ ПОДПИСАНИЕ','TEST SIGNING','TESTOVACÍ PODEPSÁNÍ')],
    ['#demoNotice span',row('Договор с водяным знаком TEST ONLY. Подпись создана для проверки работы, не для юридического использования.','This contract is marked TEST ONLY. The signature is for testing and has no intended legal effect.','Smlouva je označena TEST ONLY. Podpis slouží pouze k testování, nikoli k právnímu použití.')],
    ['#documentPanel > .guest-note:not(.small)',row('Прочитайте документ полностью, особенно персональные данные и условия. Редактировать его по этой ссылке нельзя.','Please read the full document, especially personal details and terms. This link does not allow editing.','Přečtěte si celý dokument, zejména osobní údaje a podmínky. Tento odkaz neumožňuje úpravy.')],
    ['.pdfbar strong',row('Предварительный просмотр PDF','PDF preview','Náhled PDF')],
    ['#openPdf',row('Открыть или скачать PDF ↗','Open or download PDF ↗','Otevřít nebo stáhnout PDF ↗')],
    ['#jumpToSignature',row('Я ознакомился(-ась) с документом · перейти к подписи ↓','I have read the document · continue to signature ↓','Seznámil(a) jsem se s dokumentem · pokračovat k podpisu ↓')],
    ['#documentPanel > .guest-note.small',row('Если предпросмотр не открывается в браузере телефона, используйте кнопку «Открыть или скачать PDF».','If the preview does not work on your phone, use “Open or download PDF”.','Pokud náhled na telefonu nefunguje, použijte „Otevřít nebo stáhnout PDF“.')],
    ['.guest-signhead h2',row('Подпись сотрудника','Employee signature','Podpis zaměstnance')],
    ['.guest-signhead p',row('Нарисуйте подпись пальцем, мышью или стилусом. Можно стереть и повторить.','Draw your signature with a finger, mouse or stylus. You can clear it and try again.','Nakreslete podpis prstem, myší nebo stylusem. Můžete jej vymazat a zkusit znovu.')],
    ['.signhint',row('Подпись здесь','Sign here','Podpis zde')],
    ['#clearSignature',row('Очистить подпись','Clear signature','Vymazat podpis')],
    ['.guest-label[for="typedName"]',row('Подтвердите имя получателя','Confirm recipient name','Potvrďte jméno příjemce')],
    ['.consent span',row('Я ознакомился(-ась) с документом, согласен(-на) подписать именно эту версию и подтверждаю, что подпись нарисована мной.','I have read the document, agree to sign this exact version and confirm that I drew the signature myself.','Seznámil(a) jsem se s dokumentem, souhlasím s podpisem této konkrétní verze a potvrzuji, že jsem podpis vytvořil(a) osobně.')],
    ['#previewOnly',row('✓ Документ доступен только для ознакомления. Подписать его по этой ссылке нельзя.','✓ View-only document. Signing is not available through this link.','✓ Dokument je určen pouze k nahlédnutí. Tento odkaz neumožňuje podpis.')],
    ['#completed h1',row('Подпись отправлена','Signature submitted','Podpis byl odeslán')],
    ['#completed p',row('Документ подписан. Одноразовая ссылка закрыта. Подписанный PDF доступен оператору Scanviora AI.','The document has been signed. This signing link is now closed. The signed PDF is available to the Scanviora AI operator.','Dokument byl podepsán. Odkaz pro podpis je uzavřen. Podepsané PDF je dostupné obsluze Scanviora AI.')],
    ['.guest-footer',row('Scanviora AI · Разовая сессия. Не пересылайте ссылку третьим лицам.','Scanviora AI · One-time session. Do not share this link.','Scanviora AI · Jednorázová relace. Nepřeposílejte tento odkaz.')],
  ];
  const attrs = [
    ['#pdfFrame','title',row('Договор для ознакомления','Document preview','Náhled dokumentu')],
    ['#signatureCanvas','aria-label',row('Поле для рисования подписи','Signature drawing area','Pole pro nakreslení podpisu')],
    ['#typedName','placeholder',row('Точно как указано выше','Exactly as shown above','Přesně podle údajů výše')],
  ];
  const dynamic = {
    modeSign:row('Просмотр и подпись','View and sign','Zobrazit a podepsat'),
    modePreview:row('Только просмотр','View only','Pouze zobrazení'),
    loading:row('Подключаем защищённый документ…','Loading secure document…','Načítání zabezpečeného dokumentu…'),
    testButton:row('ТЕСТ: отправить подпись','TEST: submit signature','TEST: odeslat podpis'),
    submit:row('Подписать и отправить','Sign and submit','Podepsat a odeslat'),
    signedDate:row('Дата:','Date:','Datum:'),
    invalidToken:row('Ссылка отсутствует или повреждена. Попросите отправителя создать новую.','The link is missing or invalid. Ask the sender to create a new one.','Odkaz chybí nebo je neplatný. Požádejte odesílatele o nový.'),
    unavailable:row('Документ недоступен или срок ссылки истёк','This document is unavailable or the link has expired.','Dokument není dostupný nebo platnost odkazu vypršela.'),
    invalidPdf:row('PDF повреждён','The PDF is invalid.','Soubor PDF je poškozen.'),
    serverResponse:row('Ошибка ответа сервера','Invalid server response.','Neplatná odpověď serveru.'),
  };
  const known = new Map();
  for (const item of Object.values(dynamic)) for(const value of Object.values(item)) known.set(value,item);
  // The base i18n observer does not need to rewrite guest text, which can be
  // loaded asynchronously. Mark this area before its DOMContentLoaded scan.
  const main = document.querySelector('.guest-container');
  if (!main) return;
  main.setAttribute('data-i18n-preserve','guest-ui-v4');
  // Chrome machine translation must not compete with the application's own EN/CS/RU switcher.
  document.documentElement.setAttribute('translate','no');
  main.setAttribute('translate','no');
  let current = allowed.has(queryLang) ? queryLang : null;
  function getLang(){
    if (current) return current;
    const fromMain = window.ScanvioraI18n?.language;
    if(allowed.has(fromMain))return fromMain;
    try{const stored=localStorage.getItem(STORAGE_KEY);if(allowed.has(stored))return stored;}catch{}
    const browser=(navigator.language||'en').toLowerCase();
    return browser.startsWith('cs')?'cs':browser.startsWith('ru')?'ru':'en';
  }
  function valueFor(element, translation){
    if (!element) return;
    const desired = translation[getLang()];
    if(element.textContent!==desired)element.textContent=desired;
  }
  function dynamicTranslate(element){
    if(!element) return;
    if(element.id==='modeTag' && !document.querySelector('#documentPanel')?.hidden){
      valueFor(element,document.querySelector('#jumpToSignature')?.hidden?dynamic.modePreview:dynamic.modeSign);
      return;
    }
    const raw=element.textContent.trim();
    const translation=known.get(raw);
    if(translation)valueFor(element,translation);
    else if(element.id==='signedAt'){
      const match=/^(?:Дата:|Date:|Datum:)\s+(.*)$/.exec(raw);
      if(match){
        const translated=dynamic.signedDate[getLang()]+' '+match[1];
        if(element.textContent!==translated)element.textContent=translated;
      }
    }
  }
  const dynamicSelectors=['#modeTag','#loading','#submitSignature','#actionError','#signedAt'];
  const dynamicEls=dynamicSelectors.map(sel=>document.querySelector(sel)).filter(Boolean);
  function apply(){
    const lang=getLang(); document.documentElement.lang=lang;
    document.title=row('Scanviora AI · Просмотр и подпись договора','Scanviora AI · Document viewing and signing','Scanviora AI · Zobrazení a podpis dokumentu')[lang];
    for(const [selector,translations] of labels)valueFor(document.querySelector(selector),translations);
    for(const [selector,attr,translations] of attrs){const el=document.querySelector(selector);if(el&&el.getAttribute(attr)!==translations[lang])el.setAttribute(attr,translations[lang]);}
    const notes=document.querySelectorAll('.guest-signing > .guest-note.small');
    for(const el of notes)valueFor(el,row('Нажатие создаёт подписанный PDF на стороне отправителя. Изображение подписи отдельно не сохраняется.','Submitting creates a signed PDF on the sender’s server. Your signature image is not saved separately.','Odesláním se na serveru odesílatele vytvoří podepsané PDF. Obrázek podpisu se samostatně neukládá.'));
    for(const el of dynamicEls)dynamicTranslate(el);
    ensureSwitcher();
  }
  function setLang(lang){
    if(!allowed.has(lang))return;
    current=lang;
    try{localStorage.setItem(STORAGE_KEY,lang);}catch{}
    // Keep the shared React/Studio choice in sync, without changing document data.
    if(window.ScanvioraI18n?.language!==lang)window.ScanvioraI18n?.setLanguage?.(lang);
    apply();
  }
  function ensureSwitcher(){
    const header=document.querySelector('.guest-header'); if(!header)return;
    let nav=document.querySelector('#scanviora-language-switcher');
    if(!nav){nav=document.createElement('div');nav.id='scanviora-language-switcher';header.appendChild(nav);}
    nav.setAttribute('role','group');nav.setAttribute('aria-label','Interface language');
    if(!nav.dataset.guestV4){
      nav.replaceChildren();
      for(const lang of ['en','cs','ru']){
        const button=document.createElement('button');button.type='button';
        button.dataset.scanvioraLanguage=lang;
        button.textContent=lang.toUpperCase();
        button.title=({en:'English',cs:'Čeština',ru:'Русский'})[lang];
        button.setAttribute('aria-label',button.title);
        button.addEventListener('click',()=>setLang(lang));
        nav.append(button);
      }
      nav.dataset.guestV4='1';
    }
    for(const button of nav.querySelectorAll('[data-scanviora-language]')){
      const caption=button.dataset.scanvioraLanguage.toUpperCase();
      if(button.textContent!==caption)button.textContent=caption;
      button.setAttribute('aria-pressed',String(button.dataset.scanvioraLanguage===getLang()));
    }
  }
  function init(){
    apply();
    // Observe asynchronous data from remote-sign.js without observing our own text writes.
    // A single observer is disconnected while applying the minimal translations,
    // then restored. This prevents an unbounded MutationObserver feedback loop.
    const observerOptions={subtree:true,childList:true,characterData:true};
    const observer=new MutationObserver(records=>{
      const changed=new Set();
      for(const record of records){
        for(const node of dynamicEls){
          if(node===record.target||node.contains(record.target))changed.add(node);
        }
      }
      if(!changed.size)return;
      observer.disconnect();
      try{for(const node of changed)dynamicTranslate(node);}
      finally{for(const node of dynamicEls)observer.observe(node,observerOptions);}
    });
    for(const node of dynamicEls)observer.observe(node,observerOptions);
    window.addEventListener('scanviora:i18n-updated',e=>{if(allowed.has(e.detail?.language)){current=e.detail.language;apply();}});
    window.addEventListener('storage',e=>{if(e.key===STORAGE_KEY&&allowed.has(e.newValue)){current=e.newValue;apply();}});
    if(allowed.has(queryLang))setLang(queryLang);
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init,{once:true});else init();
})();
