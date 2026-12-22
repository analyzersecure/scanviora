window.SCANVIORA_LEGAL_CONTENT = {
  privacy: {
    cs: `
      <div class="legal-info"><strong>Jasné údaje o provozovateli.</strong> Scanviora AI provozuje nezávislý vývojář. Nejde o tvrzení o registrované společnosti. Nakonfigurované kontaktní kanály níže směrují právní, soukromí, účetní a bezpečnostní žádosti na příslušnou schránku.</div>
      <h2 id="who-we-are">1. Kdo odpovídá za vaše údaje</h2>
      <p>Scanviora AI je služba pro zpracování dokumentů dostupná na scanviora.example. Provozovatel služby je správcem údajů potřebných k vytvoření a zabezpečení účtu, webu, integrací Google a samotné služby.</p>
      <div class="legal-identity-grid">
        <div class="legal-fact"><span>Služba</span><strong data-legal-value="serviceName">Scanviora AI</strong></div>
        <div class="legal-fact"><span>Provozovatel</span><strong data-legal-value="operatorName"></strong></div>
        <div class="legal-fact"><span>Typ provozovatele</span><strong data-legal-value="operatorType"></strong></div>
        <div class="legal-fact"><span>Kontakt pro soukromí</span><strong><a data-legal-contact-link="privacy" href="mailto:">Contact</a></strong></div>
        <div class="legal-fact"><span>Kontakt podpory</span><strong><a data-legal-contact-link="support" href="mailto:">Contact</a></strong></div>
      </div>
      <p>U dokumentů v pracovním prostoru může být správcem organizace nebo osoba, která Scanviora AI používá, a Scanviora AI může vystupovat jako zpracovatel. Vlastník pracovního prostoru odpovídá za právní základ pro nahrání dokumentů klientů, zaměstnanců nebo dalších osob a za poskytnutí informací vyžadovaných právem.</p>
      <h2 id="scope">2. Rozsah a právní základy</h2>
      <p>Tato politika se vztahuje na web Scanviora AI, přihlášený pracovní prostor, nahrávání z počítače, prohlížeč cloudového úložiště a související rozpoznávání dokumentů z Androidu.</p>
      <p>Údaje zpracováváme podle okolností k plnění smlouvy nebo kroků před uzavřením smlouvy, k zabezpečení služby a prevenci zneužití na základě oprávněného zájmu, k plnění právních povinností a k volitelnému použití Google Drive nebo AI rozpoznávání, které si vyžádáte.</p>
      <p>Některé snímky a rozpoznaná pole se mohou týkat dokladů totožnosti nebo jiných citlivých údajů. Vlastník pracovního prostoru musí před nahráním určit vhodný právní základ a případný požadavek na výslovný souhlas.</p>
      <h2 id="data-we-process">3. Jaké údaje zpracováváme</h2>
      <h3>Účet a přihlášení</h3>
      <ul>
        <li>Jméno, e-mail, volitelný telefon a název firmy, role, ID uživatele a členství v pracovním prostoru.</li>
        <li>Údaje autentizace Better Auth, relace, stav ověření e-mailu a krátkodobé ověřovací nebo resetovací kódy. Heslo není ukládáno v čitelné podobě.</li>
        <li>Při přihlášení Google identifikátory a profilové údaje, které Google poskytne, zejména jméno a e-mail.</li>
      </ul>
      <h3>Dokumenty a obsah pracovního prostoru</h3>
      <ul>
        <li>Nahrané nebo naskenované obrázky a PDF, původní název, MIME typ, velikost, hash a interní identifikátory.</li>
        <li>Rozpoznaná pole, například jméno, datum a místo narození, pohlaví, státní příslušnost, číslo dokladu, data vydání a platnosti, vydávající orgán, adresa, MRZ a údaje víza, pobytu nebo pojištění.</li>
        <li>Záznamy osob, dokumentů, skenů, smluv, šablon, vzdáleného podpisu, údajů zaměstnavatele, podpisů a PDF, které uložíte.</li>
        <li>Opravy při kontrole, informace pro párování, identifikátory požadavků a metadata bránící duplicitám.</li>
      </ul>
      <h3>Google Drive</h3>
      <ul>
        <li>E-mail propojeného účtu Google, vlastnictví propojení pracovním prostorem a informace o rozsahu OAuth.</li>
        <li>Metadata souborů a složek v otevřené složce: ID, název, MIME typ, popis, čas změny, velikost a odkazy poskytnuté Googlem.</li>
        <li>Obsah obrázku JPEG, PNG nebo WEBP pouze tehdy, když jej zvolíte k importu pasu. Tato cesta přijímá jen tyto formáty do 14 MB.</li>
      </ul>
      <h3>Provozní a bezpečnostní údaje</h3>
      <ul>
        <li>Údaje požadavků, jako čas, cesta, stav odpovědi, ID požadavku, síťová adresa a user agent, mohou být součástí aplikačních nebo infrastrukturních logů.</li>
        <li>Denní počty a tokeny požadavků Gemini podle pracovního prostoru, hash a strukturovaný výsledek cache, stav dávky a omezené chybové kódy.</li>
        <li>Místní předvolby v prohlížeči: jazyk, motiv, dočasné ID mobilní relace a jazyk právních stránek.</li>
      </ul>
      <h3>Android skener a dočasné párování telefonu</h3>
      <p>Server podporuje loopback OCR můstek pro Android a dočasné QR párování. Snímek z telefonu může být odeslán do backendu Scanviora a poté do Gemini. Webová aplikace ukládá v <code>sessionStorage</code> pouze dočasné ID relace a tokeny, nikoli bajty snímku ani přihlašovací údaje OCR. QR párování je jednorázové a vyprší. Místní cache a zálohy klientské aplikace Android se řídí zařízením a nejsou součástí této politiky webové služby.</p>
      <p>Scanviora nepoužívá produktovou analytiku ani reklamní SDK třetí strany. Poskytovatel infrastruktury může vést samostatné přístupové a bezpečnostní logy.</p>
      <h2 id="google-account">4. Účet Google a OAuth</h2>
      <h3>Přihlášení Google</h3>
      <p>Přihlášení používá Better Auth a Google Identity. Získá údaje potřebné k identifikaci uživatele a k vytvoření relace Scanviora. Běžná relace vyprší po sedmi dnech nečinnosti, s výhradou konfigurace serveru a obnovování relace.</p>
      <h3>Oprávnění Google Drive</h3>
      <p>Integrace žádá <code>https://www.googleapis.com/auth/drive.readonly</code> spolu s identitou OpenID a e-mailem. Google tento rozsah označuje jako omezený, protože může poskytnout široký přístup pro čtení Disku. Scanviora jej žádá pouze tehdy, když uživatel výslovně připojí Drive.</p>
      <p>Rozsah je potřebný k procházení vlastních složek od kořene Disku, otevírání podsložek, načtení metadat a výběru obrázku pasu k importu. Aplikace načítá obsah zvolené složky a do Disku nenahrává, needituje, nepřesouvá ani nemaže soubory. Server ověřuje přístup a jeden účet Google nelze připojit k více pracovním prostorům Scanviora.</p>
      <h2 id="drive-use">5. Použití a předání údajů Google Drive</h2>
      <p>Metadata slouží k zobrazení složek, filtrování načtených souborů, zobrazení detailů a odkazu zpět do Disku. Zvolený podporovaný obrázek se stáhne přes server Scanviora do běžného procesu importu dokumentu.</p>
      <p><strong>Tento veřejný informační release neposkytuje zpracování Disku ani Gemini.</strong> Samostatně nasazená aplikace na <code>app.scanviora.example</code> vystavuje trasy Disku a Gemini. Její skutečné oprávnění a zpracování řídí toto nasazení a veřejný web je nepotvrzuje. Nepovažujte tuto stránku za důkaz, že jsou tyto funkce v produkci vypnuté nebo schválené. Pokud produkční aplikace povolí uživatelem vyžádaný import, obrázek se odešle do ověřené služby rozpoznávání a backend jej předá API Google Gemini jako inline obrázek. Gemini vrátí strukturovaný JSON OCR ke kontrole v prohlížeči. Služba rozpoznávání sama zdrojové bajty neukládá.</p>
      <p>Pokud výsledek potvrdíte v části Kontrola, zdrojový obrázek se zapíše do soukromého úložiště pracovního prostoru a rozpoznaná pole do PostgreSQL. Bez potvrzení Scanviora zdrojový obrázek touto cestou záměrně neukládá; dočasná paměť, údaje prohlížeče, logy, síťové cache a zpracování poskytovatelem však mohou existovat podle této politiky.</p>
      <p>Soubory se do Disku nenahrávají ani se touto integrací nemažou či nemění. Oprávnění a soubory v Disku zůstávají pod systémy Google a vaším nastavením.</p>
      <h2 id="gemini">6. AI rozpoznávání pomocí Gemini</h2>
      <p>Scanviora používá API Google Gemini na adrese <code>generativelanguage.googleapis.com</code>. Obrázky mohou být před odesláním zmenšeny nebo převedeny na JPEG. Podporované PDF může být odesláno přímo. Aplikace omezuje velikost, počet stran a odmítá šifrovaná nebo neplatná PDF.</p>
      <p>Obsah může zahrnovat celou stránku, fotografii, čitelné údaje a MRZ. Výsledek není zaručeně přesný a před uložením nebo použitím ve smlouvě jej musí zkontrolovat člověk.</p>
      <p>Aktuální podmínky Gemini rozlišují neplacené a placené služby. U neplacených služeb Google uvádí, že obsah mohou číst lidští recenzenti a používat jej ke zlepšování produktů. Placené služby mají odlišná pravidla logování a zpracování. Zpracování na straně poskytovatele se řídí skutečnou úrovní služby a aktuálními podmínkami Google.</p>
      <div class="legal-warning"><strong>Netvrdíme, že se obsah nikdy nepoužívá k trénování.</strong> Scanviora nekontroluje interní uchovávání ani trénování na straně Googlu. Zpracování obsahu z Disku v Gemini je technicky zakázáno, dokud není ověřena skutečná úroveň služby a příslušné zpracovatelské podmínky. Viz <a href="https://ai.google.dev/gemini-api/terms" rel="noopener noreferrer">podmínky Gemini API</a>.</div>
      <h2 id="processors">7. Poskytovatelé a mezinárodní přenosy</h2>
      <div class="legal-table-wrap"><table class="legal-table"><thead><tr><th>Poskytovatel</th><th>Údaje a účel</th></tr></thead><tbody>
        <tr><td>Google Identity a OAuth</td><td>Identita při přihlášení, e-mail, autorizace, tokeny Drive a ověření propojení.</td></tr>
        <tr><td>Google Drive API</td><td>Metadata složek a souborů pro čtení a uživatelem zvolený obrázek k importu.</td></tr>
        <tr><td>Google Gemini API</td><td>Nahrané, naskenované nebo výslovně importované obrázky či PDF pro OCR a extrakci polí.</td></tr>
        <tr><td>Konfigurovaná SMTP služba</td><td>E-mail, ověřovací a resetovací kódy, transakční zprávy. Skutečný poskytovatel závisí na konfiguraci nasazení.</td></tr>
        <tr><td>Český registr ARES</td><td>Vyhledání názvu nebo čísla firmy pro doplnění údajů zaměstnavatele.</td></tr>
        <tr><td>Databáze, úložiště a hosting</td><td>Záznamy PostgreSQL, soukromé dokumenty, šifrované přihlašovací údaje Drive, aplikační data a logy spravované pro nasazení Scanviora.</td></tr>
      </tbody></table></div>
      <p>Google a další poskytovatelé mohou zpracovávat údaje mimo Evropský hospodářský prostor. Je-li to nutné, přenos musí mít vhodný právní mechanismus a smluvní podmínky. Toto zveřejnění samo neprokazuje uzavření konkrétních zpracovatelských smluv ani umístění dat v produkci.</p>
      <h2 id="security">8. Uložení, řízení přístupu a zabezpečení</h2>
      <ul>
        <li>Chráněné endpointy pracovního prostoru a Drive ověřují relaci a členství; databázové dotazy používají ID pracovního prostoru určené serverem.</li>
        <li>Adresáře skenů používají omezená oprávnění a soubory se podle možností úložiště vytvářejí pouze pro vlastníka.</li>
        <li>Samostatný tok Drive ukládá refresh token do souboru šifrovaného AES-256-GCM pomocí 256bitového klíče z konfigurace nasazení. Přístupové tokeny interaktivního prohlížeče jsou v paměti serveru do vypršení.</li>
        <li>OAuth používá state a PKCE, citlivé odpovědi mají private/no-store, změny kontrolují Origin a nasazení vyžaduje HTTPS a bezpečné cookies.</li>
      </ul>
      <p>Tato opatření neznamenají, že bezpečnostní incident je nemožný. Aplikace nešifruje na aplikační úrovni řádky PostgreSQL, obrázky dokumentů, rozpoznaná pole, smlouvy ani tokeny Google účtu uložené Better Auth. Šifrování záloh není v současném provozu potvrzeno. Správci s přístupem k databázi a úložišti mohou technicky údaje zobrazit.</p>
      <h2 id="retention">9. Uchovávání a mazání</h2>
      <p>Neexistuje jedna univerzální doba uchování. Platí tyto lhůty a pravidla:</p>
      <div class="legal-table-wrap"><table class="legal-table"><thead><tr><th>Údaje</th><th>Současné chování</th></tr></thead><tbody>
        <tr><td>Účet, pracovní prostor, profil</td><td>Po dobu aktivity účtu. Nastavení účtu odkazuje na ověřený samoobslužný proces smazání.</td></tr>
        <tr><td>Uložené skeny, dokumenty, pole</td><td>Do smazání dostupnými nástroji, dokončením autorizovaného smazání účtu nebo jiným oprávněným smazáním.</td></tr>
        <tr><td>Smazaná karta osoby</td><td>Obvykle purge po sedmi dnech. Při propojených smlouvách se automatické mazání zastaví a záznam může zůstat pod smluvní/právní výhradou.</td></tr>
        <tr><td>Smlouvy a PDF</td><td>Automatická ochrana záměrně zachovává záznamy s vazbou na smlouvy. Doba závisí na zákonné povinnosti a ruční kontrole, nikoli na jednotném automatickém vypršení.</td></tr>
        <tr><td>Zdrojové soubory dávky</td><td>Po úspěšném dokončení a úklidu se originály mažou. Neúspěšné, zrušené nebo nedokončené položky mohou zůstat do autorizovaného smazání.</td></tr>
        <tr><td>OCR cache dávek</td><td>Výsledky se po 30 dnech nepoužívají. Automatický úklid starých řádků databáze není v současnosti spuštěn.</td></tr>
        <tr><td>Přihlašovací údaje Drive</td><td>Šifrovaný refresh token zůstává do odpojení nebo nahrazení. Tokeny v paměti zanikají restartem a vyprší. Pole Google účtu v Better Auth mohou zůstat v PostgreSQL.</td></tr>
        <tr><td>Logy</td><td>Aplikace neurčuje pevnou dobu; závisí na provozovateli a poskytovateli hostingu.</td></tr>
        <tr><td>Zpracování Gemini</td><td>Řídí se skutečnou úrovní služby, podmínkami Google a nastavením účtu. Scanviora neuvádí dobu na straně poskytovatele, kterou nemůže ověřit.</td></tr>
      </tbody></table></div>
      <p>Po dokončeném smazání se primární záznamy a spravované místní soubory odstraní nebo nevratně oddělí. Dočasné kopie mohou zůstat v zálohách, obnově po havárii, bezpečnostních logech, systémech poskytovatelů nebo v záznamech vyžadovaných zákonem. Provozovatel musí zdokumentovat rotaci záloh a obhajitelný plán uchovávání.</p>
      <h2 id="rights">10. Vaše práva podle GDPR</h2>
      <p>Podle platného práva a výjimek můžete požádat o přístup a informace o zpracování, opravu, výmaz, omezení, námitku, přenositelnost údajů, které jste poskytli, a odvolání souhlasu. Máte právo podat stížnost dozorovému úřadu.</p>
      <p>Žádost lze podat přes <a data-legal-contact-link="privacy" href="mailto:">kontakt pro soukromí</a>. Obvykle odpovídáme do jednoho měsíce a můžeme lhůtu prodloužit, pokud to právo umožňuje. Pro ochranu dokumentů může být nutné přiměřeně ověřit totožnost.</p>
      <p>Pokud Scanviora zpracovává údaje jako zpracovatel pro vlastníka pracovního prostoru, obraťte se nejprve na tohoto vlastníka. Scanviora mu poskytne pomoc podle příslušné zpracovatelské smlouvy.</p>
      <h2 id="withdrawal">11. Smazání účtu a odvolání přístupu Google</h2>
      <p>Google Drive můžete odpojit na stránce Cloud Storage. Odpojení odstraní místní údaje propojení pracovního prostoru a zastaví jejich použití. Zároveň se pokusí co nejlépe odvolat příslušný token Google. Pokud Google není dostupný nebo odvolání nepotvrdí, oprávnění může v účtu Google zůstat, dokud je neodstraníte.</p>
      <p>Přístup Google zrušte v <a href="https://myaccount.google.com/permissions" rel="noopener noreferrer">Účet Google → Data a soukromí → Aplikace a služby třetích stran</a>. Zrušení přístupu Google samo nesmaže účet Scanviora ani místní dokumenty.</p>
      <p>Jednotlivé dokumenty a vhodné karty osob lze spravovat v pracovním prostoru. Smazání účtu vyžaduje opětovné ověření, výslovné potvrzení a kontrolu vlastnictví pracovního prostoru. Data vlastněného osobního prostoru a způsobilé soubory se odstraní; spoluvlastněné prostory jsou blokovány do převodu vlastnictví. Smlouvy výslovně označené pro zákonné uchování se zkopírují do omezeného archivu. Viz <a href="/delete-account?lang=cs">stránka smazání účtu</a>.</p>
      <h2 id="google-limited-use">12. Google API Services User Data Policy a Limited Use</h2>
      <p>Scanviora používá údaje Google pouze k zobrazení Disku, importu a rozpoznávání viditelnému v rozhraní a vyžádanému uživatelem. Současné funkce nepoužívají údaje Disku pro reklamu, retargeting, prodej, datové makléře, bonitu ani půjčky a nemění soubory Disku.</p>
      <p>Vybraný obsah Disku může být předán Gemini pouze pro OCR, které uživatel vyžádá. Aplikace automaticky neodesílá nevybrané soubory ani rekurzivně nečte celý Drive. Přístup je ověřený a omezený pracovním prostorem.</p>
      <div class="legal-warning"><strong>Netvrdíme, že plné dodržování Limited Use je ověřené.</strong> Ověření omezeného rozsahu a příslušné bezpečnostní hodnocení Google zůstávají samostatnými požadavky před spuštěním. Nasazení blokuje zpracování dat z Disku v Gemini, dokud není výslovně schválena ověřená placená úroveň služby a příslušné zpracovatelské podmínky.</div>
      <p>Viz <a href="https://developers.google.com/terms/api-services-user-data-policy" rel="noopener noreferrer">Google API Services User Data Policy</a>.</p>
      <h2 id="updates">13. Změny a kontakt</h2>
      <p>Politiku můžeme změnit při změně služby, poskytovatelů, práva nebo zabezpečení. Podstatné změny by měly být oznámeny před účinností, pokud to právo vyžaduje. Verze a datum aktualizace jsou uvedeny nahoře.</p>
      <p>Dotazy k soukromí a žádosti o práva směřujte na sledovaný <a data-legal-contact-link="privacy" href="mailto:">kontakt pro soukromí</a>. Bezpečnostní hlášení směřujte na <a data-legal-contact-link="security" href="mailto:">bezpečnostní kontakt</a>.</p>
      <div class="legal-action">Otázky k těmto zásadám nebo žádost o práva k údajům? Kontaktujte <a data-legal-contact-link="privacy" href="mailto:">Contact</a>. Problémy s účtem řeší <a href="/support?lang=cs">podpora</a>.</div>
    `,
    ru: `
      <div class="legal-info"><strong>Понятные сведения об операторе.</strong> Scanviora AI управляется независимым разработчиком. Мы не заявляем о регистрации компании. Настроенные каналы ниже направляют юридические запросы, запросы о конфиденциальности, обращения по аккаунту и сообщения о безопасности в соответствующий ящик.</div>
      <h2 id="who-we-are">1. Кто отвечает за ваши данные</h2>
      <p>Scanviora AI — сервис обработки документов на сайте scanviora.example. Оператор Scanviora AI является контроллером данных, необходимых для создания аккаунта, защиты сайта, интеграций Google и работы сервиса.</p>
      <div class="legal-identity-grid">
        <div class="legal-fact"><span>Сервис</span><strong data-legal-value="serviceName">Scanviora AI</strong></div>
        <div class="legal-fact"><span>Оператор</span><strong data-legal-value="operatorName"></strong></div>
        <div class="legal-fact"><span>Тип оператора</span><strong data-legal-value="operatorType"></strong></div>
        <div class="legal-fact"><span>Контакт по конфиденциальности</span><strong><a data-legal-contact-link="privacy" href="mailto:">Contact</a></strong></div>
        <div class="legal-fact"><span>Поддержка</span><strong><a data-legal-contact-link="support" href="mailto:">Contact</a></strong></div>
      </div>
      <p>Для документов в рабочем пространстве контроллером может быть организация или пользователь Scanviora AI, а Scanviora AI может выступать обработчиком. Владелец workspace отвечает за правовое основание загрузки документов клиентов, сотрудников и других лиц и за предоставление им обязательной информации.</p>
      <h2 id="scope">2. Область и правовые основания</h2>
      <p>Политика охватывает сайт Scanviora AI, авторизованный workspace, загрузку с компьютера, браузер облачного хранилища и связанное распознавание документов через Android.</p>
      <p>Мы обрабатываем данные для исполнения договора или шагов по вашему запросу; для защиты сервиса, предотвращения злоупотреблений и диагностики на основе законного интереса; для соблюдения закона; для дополнительного доступа к Google Drive и отправки выбранного документа в AI только в рамках запрошенной функции.</p>
      <p>Часть изображений и извлечённых полей относится к удостоверениям личности или иным чувствительным данным. Владелец workspace обязан определить правовое основание и необходимость явного согласия до загрузки таких данных.</p>
      <h2 id="data-we-process">3. Какие данные мы обрабатываем</h2>
      <h3>Аккаунт и вход</h3>
      <ul>
        <li>Имя, email, необязательные телефон и компания, роль, идентификатор пользователя и членство в workspace.</li>
        <li>Данные аутентификации Better Auth, сессии, статус подтверждения email и краткосрочные коды проверки или сброса пароля. Пароль не хранится в читаемом виде.</li>
        <li>При входе через Google — идентификаторы и профильные данные от Google, включая имя и email.</li>
      </ul>
      <h3>Документы и содержимое workspace</h3>
      <ul>
        <li>Загруженные или отсканированные изображения и PDF, исходное имя, MIME-тип, размер, хэш и внутренние идентификаторы.</li>
        <li>Распознанные поля: имя, дата и место рождения, пол, гражданство, номер документа, даты выдачи и действия, орган, адрес, MRZ и специальные поля визы, ВНЖ или страховки.</li>
        <li>Записи людей, документов, сканов, договоров, шаблонов, удалённого подписания, данные работодателя, подписи и созданные PDF, которые вы сохраняете.</li>
        <li>Исправления при проверке, сведения о сопоставлении, идентификаторы запросов и метаданные защиты от дубликатов.</li>
      </ul>
      <h3>Google Drive</h3>
      <ul>
        <li>Email подключённого аккаунта Google, привязка к workspace и информация о разрешениях OAuth.</li>
        <li>Метаданные файлов и папок в выбранной папке: ID, имя, MIME-тип, описание, время изменения, размер и ссылки Google.</li>
        <li>Содержимое JPEG, PNG или WEBP только если вы выбрали файл для импорта паспорта. Этот путь принимает только указанные форматы до 14 МБ.</li>
      </ul>
      <h3>Операционные и защитные данные</h3>
      <ul>
        <li>Метаданные запросов — время, маршрут, статус, ID запроса, сетевой адрес и user agent — могут попадать в журналы приложения или инфраструктуры.</li>
        <li>Суточное число и токены запросов Gemini по workspace, хэш и структурированный результат кэша, статус пакетов и ограниченные коды ошибок.</li>
        <li>Локальные настройки браузера: язык, тема, временный идентификатор мобильной сессии и язык юридических страниц.</li>
      </ul>
      <h3>Android-сканер и временное подключение телефона</h3>
      <p>Сервер поддерживает loopback OCR-мост для Android и временное QR-подключение. Изображение с телефона может отправляться в backend Scanviora, а затем в Gemini. Веб-приложение хранит в <code>sessionStorage</code> только временный ID сессии и токены, но не байты изображения или учётные данные OCR. QR-подключение одноразовое и истекает. Локальный кэш и резервные копии Android-клиента определяются устройством и не входят в эту политику веб-сервиса.</p>
      <p>Scanviora не использует продуктовую аналитику или рекламный SDK третьих сторон. Поставщик инфраструктуры может вести собственные журналы доступа и безопасности.</p>
      <h2 id="google-account">4. Аккаунт Google и OAuth</h2>
      <h3>Вход через Google</h3>
      <p>Вход использует Better Auth и Google Identity. Сервис получает сведения, необходимые для идентификации пользователя и создания сессии Scanviora. Обычная сессия истекает через семь дней неактивности с учётом конфигурации сервера и обновления сессии.</p>
      <h3>Доступ к Google Drive</h3>
      <p>Интеграция запрашивает <code>https://www.googleapis.com/auth/drive.readonly</code>, а также OpenID и email. Google относит этот scope к ограниченным, поскольку он может давать широкий доступ на чтение Диска. Scanviora запрашивает его только после явного подключения Drive.</p>
      <p>Scope нужен для просмотра папок от корня собственного Диска, открытия вложенных папок, списка метаданных и выбора изображения паспорта для импорта. Приложение читает содержимое выбранной папки и не загружает, не изменяет, не перемещает и не удаляет файлы в Drive. Сервер проверяет доступ; один аккаунт Google нельзя подключить к нескольким workspace Scanviora.</p>
      <h2 id="drive-use">5. Использование и передача данных Drive</h2>
      <p>Метаданные используются для браузера папок, поиска по загруженному списку, показа сведений и перехода в Google Drive. Выбранное поддерживаемое изображение скачивается через сервер Scanviora в обычный процесс импорта документа.</p>
      <p><strong>Этот публичный информационный выпуск не предоставляет обработку Drive или Gemini.</strong> Отдельно развёрнутое приложение на <code>app.scanviora.example</code> публикует маршруты Drive и Gemini. Его фактические разрешения и обработку определяет это развёртывание; публичный сайт их не подтверждает. Не считайте эту страницу доказательством того, что функции отключены или одобрены в production. Если production-приложение разрешает запрошенный пользователем импорт, изображение отправляется в защищённую службу распознавания, а backend передаёт его в API Google Gemini как встроенное изображение. Gemini возвращает структурированный JSON OCR для проверки в браузере. Сама служба распознавания не сохраняет исходные байты.</p>
      <p>Если вы подтверждаете результат, исходное изображение записывается в приватное хранилище workspace, а поля — в PostgreSQL. Без подтверждения Scanviora намеренно не сохраняет это изображение через маршрут распознавания, однако временная память, данные браузера, журналы, сетевые кэши и обработка провайдером могут существовать, как описано здесь.</p>
      <p>Интеграция не загружает файлы обратно в Drive и не удаляет и не изменяет их. Разрешения и файлы Диска остаются в системах Google и подчиняются вашим настройкам.</p>
      <h2 id="gemini">6. AI-распознавание через Gemini</h2>
      <p>Scanviora использует API Google Gemini по адресу <code>generativelanguage.googleapis.com</code>. Перед отправкой изображение может быть уменьшено или преобразовано в JPEG. Поддерживаемый PDF может отправляться напрямую. Приложение ограничивает размер и число страниц и отклоняет зашифрованные или недействительные PDF.</p>
      <p>Передаваемый контент может включать всю страницу, фотографию, читаемые поля и MRZ. Результат не гарантирует точность и требует проверки человеком до сохранения или использования в договоре.</p>
      <p>Текущие условия Gemini различают платные и бесплатные сервисы. Для бесплатных Google указывает, что люди-рецензенты могут читать отправленные материалы и что контент может использоваться для улучшения продуктов. Для платных действуют иные правила журналирования и обработки. Обработка у провайдера определяется фактическим уровнем сервиса и актуальными условиями Google.</p>
      <div class="legal-warning"><strong>Мы не утверждаем, что данные никогда не используются для обучения.</strong> Scanviora не управляет внутренним хранением или обучением Google. Публичный сайт не подтверждает и не отключает конфигурацию Gemini в отдельно развёрнутом приложении. Не отправляйте контент из Drive, пока текущее развёртывание приложения, разрешения и условия обработки не будут подтверждены. См. <a href="https://ai.google.dev/gemini-api/terms" rel="noopener noreferrer">условия Gemini API</a>.</div>
      <h2 id="processors">7. Поставщики и международная передача</h2>
      <div class="legal-table-wrap"><table class="legal-table"><thead><tr><th>Поставщик</th><th>Данные и цель</th></tr></thead><tbody>
        <tr><td>Google Identity и OAuth</td><td>Идентификация при входе, email, авторизация, токены Drive и проверка подключения.</td></tr>
        <tr><td>Google Drive API</td><td>Метаданные папок и файлов для чтения и выбранное пользователем изображение для импорта.</td></tr>
        <tr><td>Google Gemini API</td><td>Загруженные, отсканированные или выбранные изображения и PDF для OCR и извлечения полей.</td></tr>
        <tr><td>Настроенный SMTP-сервис</td><td>Email, коды проверки и сброса, транзакционные сообщения. Конкретный провайдер зависит от конфигурации развёртывания.</td></tr>
        <tr><td>Чешский реестр ARES</td><td>Поиск названия или номера компании для заполнения данных работодателя.</td></tr>
        <tr><td>База, хранилище и хостинг</td><td>Записи PostgreSQL, приватные файлы, зашифрованные учётные данные Drive, данные приложения и журналы, управляемые для развёртывания Scanviora.</td></tr>
      </tbody></table></div>
      <p>Google и другие провайдеры могут обрабатывать данные за пределами ЕЭЗ. Где требуется, передача должна опираться на надлежащий правовой механизм и условия поставщика. Это раскрытие само по себе не доказывает наличие конкретного договора обработки, выбранного региона или подписанных гарантий в production.</p>
      <h2 id="security">8. Хранение, доступ и защита</h2>
      <ul>
        <li>Защищённые endpoint проверяют сессию и членство, а запросы к данным используют workspace ID, определённый сервером.</li>
        <li>Каталоги сканов имеют ограниченные права; где поддерживается, файлы создаются с доступом только владельца.</li>
        <li>Отдельный поток Drive хранит refresh token в файле AES-256-GCM с 256-битным ключом развёртывания. Access token интерактивного браузера находится в памяти сервера до истечения.</li>
        <li>OAuth использует state и PKCE, чувствительные ответы — private/no-store, изменения проверяют Origin, production требует HTTPS и безопасные cookies.</li>
      </ul>
      <p>Эти меры не означают невозможность утечки. Приложение не применяет прикладное шифрование к строкам PostgreSQL, изображениям, полям, договорам или Google-токенам Better Auth. Шифрование резервных копий в текущей эксплуатации не подтверждено. Администраторы с доступом к базе и хранилищу технически могут просматривать данные.</p>
      <h2 id="retention">9. Хранение и удаление</h2>
      <p>Единого срока хранения нет. В приложении действуют следующие правила:</p>
      <div class="legal-table-wrap"><table class="legal-table"><thead><tr><th>Данные</th><th>Текущее поведение</th></tr></thead><tbody>
        <tr><td>Аккаунт, workspace, профиль</td><td>Пока аккаунт активен. В настройках аккаунта доступен проверенный процесс самостоятельного удаления.</td></tr>
        <tr><td>Сохранённые сканы, документы, поля</td><td>До удаления доступными средствами, завершённым авторизованным удалением аккаунта или иным разрешённым удалением.</td></tr>
        <tr><td>Удалённая карточка клиента</td><td>Обычно очищается через семь дней. При связанных договорах автоматическая очистка блокируется и запись может оставаться под юридическим удержанием.</td></tr>
        <tr><td>Договоры и PDF</td><td>Защитное правило намеренно сохраняет связанные с договорами записи. Срок зависит от юридической обязанности и ручной проверки, а не от общего автоматического срока.</td></tr>
        <tr><td>Исходники пакетного импорта</td><td>Удаляются после успешной фиксации в базе и очистки. Неуспешные, отменённые или незавершённые материалы могут оставаться до авторизованного удаления.</td></tr>
        <tr><td>OCR-кэш пакетов</td><td>Результаты не используются после 30 дней. Автоматическая очистка старых строк базы в настоящее время не запущена.</td></tr>
        <tr><td>Учётные данные Drive</td><td>Зашифрованный refresh token хранится до отключения или замены. Токены в памяти исчезают при перезапуске и истекают. Поля Google-аккаунта Better Auth могут сохраняться в PostgreSQL.</td></tr>
        <tr><td>Журналы</td><td>Постоянный срок приложением не задан; зависит от оператора и хостинга.</td></tr>
        <tr><td>Обработка Gemini</td><td>Определяется фактическим уровнем сервиса, условиями Google и настройками аккаунта. Scanviora не заявляет непроверенный срок на стороне провайдера.</td></tr>
      </tbody></table></div>
      <p>После завершённого удаления основные записи и управляемые локальные файлы удаляются или необратимо отделяются. Остаточные копии могут временно сохраняться в резервных копиях, аварийном восстановлении, журналах безопасности, системах провайдеров или обязательных юридических записях. Оператор должен документировать оборот резервных копий и обоснованный график хранения.</p>
      <h2 id="rights">10. Ваши права по GDPR</h2>
      <p>В пределах закона и исключений вы можете запросить доступ и сведения об обработке, исправление, удаление, ограничение, возражение, переносимость предоставленных вами данных и отзыв согласия. Вы можете подать жалобу в компетентный надзорный орган.</p>
      <p>Запрос направляется через <a data-legal-contact-link="privacy" href="mailto:">контакт по конфиденциальности</a>. Обычно мы отвечаем в течение месяца и можем продлить срок, если это разрешено. Для защиты документов может потребоваться соразмерная проверка личности.</p>
      <p>Если Scanviora является обработчиком для владельца workspace, сначала обратитесь к этому владельцу. Scanviora окажет ему содействие в соответствии с договором обработки.</p>
      <h2 id="withdrawal">11. Удаление аккаунта и отзыв доступа Google</h2>
      <p>Google Drive можно отключить на странице Cloud Storage. Отключение удаляет локальные данные подключения workspace и прекращает их использование. Также выполняется попытка отозвать связанный Google token. Если Google недоступен или не подтверждает отзыв, разрешение может сохраняться в Google Аккаунте до удаления вручную.</p>
      <p>Отзовите доступ в <a href="https://myaccount.google.com/permissions" rel="noopener noreferrer">Аккаунт Google → Данные и конфиденциальность → Сторонние приложения и сервисы</a>. Отзыв Google не удаляет аккаунт Scanviora или уже сохранённые документы.</p>
      <p>Отдельными документами и подходящими карточками клиентов можно управлять в workspace. Для удаления аккаунта требуются повторная аутентификация, явное подтверждение и проверка владения пространством. Данные личного пространства и допустимые файлы удаляются; совместно принадлежащие пространства блокируются до передачи владения. Договоры с явным законным удержанием копируются в ограниченное хранилище. См. <a href="/delete-account?lang=ru">удаление аккаунта</a>.</p>
      <h2 id="google-limited-use">12. Google API Services User Data Policy и Limited Use</h2>
      <p>Scanviora использует данные Google только для видимого в интерфейсе и запрошенного пользователем просмотра Drive, импорта и OCR. Текущие функции не используют данные Drive для рекламы, ретаргетинга, продажи, брокеров данных, оценки кредитоспособности или кредитования и не изменяют файлы Drive.</p>
      <p>Выбранное содержимое может передаваться в Gemini только для запрошенного OCR. Приложение не отправляет автоматически невыбранные файлы и не читает рекурсивно весь Drive. Доступ аутентифицирован и ограничен workspace.</p>
      <div class="legal-warning"><strong>Мы не заявляем, что полное соблюдение Limited Use проверено.</strong> Проверка ограниченного доступа и применимая оценка безопасности Google остаются отдельными требованиями до запуска. Развёртывание блокирует обработку данных Диска в Gemini до явного подтверждения проверенного платного уровня и применимых условий обработки.</div>
      <p>См. <a href="https://developers.google.com/terms/api-services-user-data-policy" rel="noopener noreferrer">Google API Services User Data Policy</a>.</p>
      <h2 id="updates">13. Изменения и контакт</h2>
      <p>Политика может меняться при изменении сервиса, провайдеров, закона или защиты. О существенных изменениях следует сообщать до вступления в силу, когда это требуется. Версия и дата указаны вверху.</p>
      <p>Вопросы о конфиденциальности и запросы прав направляйте на контролируемый <a data-legal-contact-link="privacy" href="mailto:">контакт по конфиденциальности</a>. Сообщения о безопасности направляйте на <a data-legal-contact-link="security" href="mailto:">контакт по безопасности</a>.</p>
      <div class="legal-action">Вопросы по политике или запрос о правах? Напишите на <a data-legal-contact-link="privacy" href="mailto:">Contact</a>. Проблемы аккаунта решает <a href="/support?lang=ru">поддержка</a>.</div>
    `,
    toc: {
      cs: ["Správce", "Rozsah a základy", "Údaje", "Účet Google", "Disk Google", "Gemini OCR", "Poskytovatelé", "Zabezpečení", "Uchovávání", "Práva GDPR", "Smazání", "Limited Use", "Změny a kontakt"],
      ru: ["Контроллер", "Область и основания", "Какие данные", "Аккаунт Google", "Данные Drive", "Gemini OCR", "Поставщики", "Безопасность", "Хранение", "Права GDPR", "Удаление", "Limited Use", "Изменения и контакт"]
    },
    hero: {
      cs: { kicker: "Zásady ochrany osobních údajů", title: "Vaše dokumenty. Jasná pravidla.", intro: "Tyto zásady vysvětlují, jak Scanviora AI zpracovává účet, dokumenty, data Google Drive a výsledky AI.", meta: ["Verze 1.0", "Aktualizováno 14. listopadu 2026", "Účinné po nasazení"] },
      ru: { kicker: "Политика конфиденциальности", title: "Ваши документы. Понятные правила.", intro: "Здесь описано, как Scanviora AI обрабатывает аккаунт, документы, данные Google Drive и результаты AI.", meta: ["Версия 1.0", "Обновлено 14 ноября 2026", "Действует после развёртывания"] }
    }
  },
  terms: {
    cs: `
      <div class="legal-info"><strong>Kdo poskytuje Scanviora AI.</strong> Službu poskytuje nezávislý vývojář. Tyto podmínky nevydávají provozovatele za registrovanou společnost. Povinná práva spotřebitelů a práva na ochranu údajů zůstávají nedotčena.</div>
      <div class="legal-facts">
        <div class="legal-fact"><span>Provozovatel</span><strong data-legal-value="operatorName"></strong></div>
        <div class="legal-fact"><span>Typ provozovatele</span><strong data-legal-value="operatorType"></strong></div>
        <div class="legal-fact"><span>Podpora</span><strong><a data-legal-contact-link="support" href="mailto:">Contact</a></strong></div>
        <div class="legal-fact"><span>Soukromí</span><strong><a data-legal-contact-link="privacy" href="mailto:">Contact</a></strong></div>
      </div>
      <h2 id="service">1. Služba</h2>
      <p>Scanviora AI nabízí nahrání nebo skenování dokumentů, strojové rozpoznání polí, kontrolu, organizaci záznamů a přípravu či podpis souvisejících dokumentů. Funkce a limity se mohou vyvíjet.</p>
      <p>Google Drive je volitelný zdroj v samostatně nasazené aplikaci. Aplikace na <code>app.scanviora.example</code> vystavuje trasy Disku; tento veřejný web přístup k Disku neposkytuje a netvrdí, že jsou produkční trasy povolené, omezené nebo schválené. Když produkční aplikace funkci povolí, zamýšlené chování je přístup pouze pro čtení: zobrazit metadata a po vyžádání importovat vybraný podporovaný obrázek. Integrace do Disku nezapisuje, nepřesouvá ani nemaže soubory.</p>
      <h2 id="eligibility">2. Účet a oprávněné použití</h2>
      <ul>
        <li>Uveďte správné údaje účtu a chraňte heslo, zařízení a relace.</li>
        <li>Musíte být oprávněni nahrát každý dokument a osobní záznam a používat pracovní prostor pro zamýšlený účel.</li>
        <li>Odpovídáte za uživatele pracovního prostoru, klientské údaje, údaje zaměstnavatele, podpisy, smlouvy a informace přenesené do dokumentů.</li>
        <li>Podezření na neoprávněný přístup nahlaste <a data-legal-contact-link="security" href="mailto:">bezpečnostnímu kontaktu</a>.</li>
      </ul>
      <h2 id="your-content">3. Váš obsah a oprávnění</h2>
      <p>K dokumentům a dalšímu obsahu si zachováváte práva podle omezení třetích stran a zákona. Scanviora a její zpracovatelé získávají omezené právo obsah hostovat, kopírovat, přenášet a zpracovávat podle potřeby k poskytnutí požadované funkce, zabezpečení a plnění práva.</p>
      <p>Nesmíte nahrát obsah, ke kterému nemáte oprávnění. Odpovídáte za oznámení, souhlasy a smlouvy pro údaje klientů, zaměstnanců a dokladů. Technické zpracování Scanviora samo nečiní zpracování ve vaší organizaci zákonným.</p>
      <h2 id="ai">4. AI rozpoznávání je pomůcka, nikoli pravda</h2>
      <p>OCR a extrakce mohou být neúplné nebo chybné kvůli kvalitě obrazu i modelu. Výstup Gemini je neověřený kandidát. Před uložením, podpisem, odesláním nebo použitím porovnejte všechna pole, čísla, data, MRZ a smluvní hodnoty se zdrojem.</p>
      <p>Scanviora neposkytuje právní, imigrační, pracovněprávní, daňové, účetní ani jiné odborné poradenství. Šablony a vytvořené dokumenty vyžadují odpovídající právní kontrolu a podpisy.</p>
      <p>Samostatně nasazená aplikace vystavuje trasy zpracování dokumentů v Gemini. Tento veřejný web neurčuje produkční úroveň, oprávnění ani stav schválení. Pokud produkční aplikace rozpoznávání povolí, vybrané dokumenty se předají Google Gemini. Zpracování poskytovatelem je popsáno v <a href="/privacy?lang=cs">zásadách soukromí</a> a aktuálních podmínkách Gemini.</p>
      <h2 id="acceptable">5. Přípustné použití</h2>
      <ul>
        <li>Nepřistupujte bez oprávnění k účtu, pracovnímu prostoru, Disku Google nebo datům jiné osoby.</li>
        <li>Nepoužívejte službu k podvodu, krádeži identity, nezákonnému sledování, diskriminaci, rozhodování o úvěru, reklamě nebo prodeji dat.</li>
        <li>Nenahrávejte malware ani obsah porušující práva duševního vlastnictví, soukromí, pracovní, trestní nebo jiné právo.</li>
        <li>Neobcházejte autentizaci, izolaci pracovních prostorů, limity, Origin kontroly nebo omezení poskytovatelů.</li>
        <li>Nepoužívejte data Google v rozporu s Google API Services User Data Policy a neskrývejte jejich použití před uživateli.</li>
      </ul>
      <h2 id="availability">6. Dostupnost a změny</h2>
      <p>Služba může být změněna, pozastavena nebo nedostupná kvůli údržbě, incidentu, limitům poskytovatele, chybám nebo okolnostem mimo kontrolu provozovatele. Není slibován nepřetržitý nebo bezchybný provoz. Povinná práva spotřebitelů nejsou vyloučena.</p>
      <h2 id="third-parties">7. Služby třetích stran</h2>
      <p>Google Identity, Google Drive, Gemini, konfigurovaný e-mail a veřejný registr ARES jsou služby třetích stran s vlastními podmínkami a dostupností. Výpadek Google nebo odvolané oprávnění může zastavit funkce Disku.</p>
      <h2 id="deletion">8. Uchovávání, odpojení a ukončení</h2>
      <p>Dokumenty mohou zůstat do smazání dostupnými nástroji, dokončeného autorizovaného smazání účtu nebo jiného oprávněného smazání. Smlouvy a jiné záznamy mohou zůstat, pokud to vyžaduje zákon nebo doložená právní výhrada. Aktuální chování je v <a href="/privacy?lang=cs#retention">části o uchovávání</a>.</p>
      <p>Odpojení Disku odstraní místní údaje propojení pracovního prostoru a zastaví použití tohoto propojení. Nesmaže dokumenty Scanviora ani soubory v Disku. Přístup Google lze zrušit také v účtu Google.</p>
      <p>Nastavení účtu odkazuje na ověřený samoobslužný proces, který vyžaduje opětovné ověření, výslovné potvrzení, kontrolu aktivní relace a vlastnictví pracovního prostoru. Spoluvlastněný prostor je nutné nejprve vyřešit. Viz <a href="/delete-account?lang=cs">smazání účtu</a>.</p>
      <h2 id="liability">9. Prohlášení a odpovědnost</h2>
      <p>V rozsahu povoleném zákonem se neposkytuje záruka, že rozpoznání, párování, vytvoření smluv nebo dostupnost splní konkrétní účel. Odpovídáte za kontrolu záznamů, určení uchovávání a získání potřebného právního poradenství.</p>
      <p>Nic zde nevylučuje odpovědnost ani zákonná práva, která nelze platně vyloučit. Povinná práva spotřebitelů zůstávají nedotčena.</p>
      <h2 id="updates-contact">10. Změny a kontakt</h2>
      <p>Podmínky můžeme aktualizovat kvůli službě, poskytovatelům nebo právu. Verze a datum jsou nahoře. Podstatné změny oznamujeme, pokud to zákon vyžaduje. Pro servisní otázky použijte <a data-legal-contact-link="support" href="mailto:">podporu</a> a pro práva k údajům <a data-legal-contact-link="privacy" href="mailto:">kontakt pro soukromí</a>.</p>
      <div class="legal-action">Problém s účtem nebo stížnost? Viz <a href="/support?lang=cs">Podpora a práva k údajům</a> a <a href="/privacy?lang=cs">zásady soukromí</a>.</div>
    `,
    ru: `
      <div class="legal-info"><strong>Кто предоставляет Scanviora AI.</strong> Сервис предоставляет независимый разработчик. Условия не представляют оператора зарегистрированной компанией. Обязательные права потребителей и права на защиту данных сохраняются.</div>
      <div class="legal-facts">
        <div class="legal-fact"><span>Оператор</span><strong data-legal-value="operatorName"></strong></div>
        <div class="legal-fact"><span>Тип оператора</span><strong data-legal-value="operatorType"></strong></div>
        <div class="legal-fact"><span>Поддержка</span><strong><a data-legal-contact-link="support" href="mailto:">Contact</a></strong></div>
        <div class="legal-fact"><span>Конфиденциальность</span><strong><a data-legal-contact-link="privacy" href="mailto:">Contact</a></strong></div>
      </div>
      <h2 id="service">1. Сервис</h2>
      <p>Scanviora AI позволяет загружать или сканировать документы, запускать машинное распознавание полей, проверять данные, вести записи и готовить или подписывать связанные документы. Функции и лимиты могут развиваться.</p>
      <p>Google Drive — необязательный источник в отдельно развёрнутом приложении. Приложение на <code>app.scanviora.example</code> публикует маршруты Drive; этот публичный сайт не предоставляет доступ к Drive и не утверждает, что production-маршруты включены, ограничены или одобрены. Когда production-приложение разрешает функцию, предполагаемое поведение — доступ только на чтение: показать метаданные и импортировать выбранное поддерживаемое изображение по запросу. Интеграция не записывает, не перемещает и не удаляет файлы Диска.</p>
      <h2 id="eligibility">2. Аккаунт и разрешённое использование</h2>
      <ul>
        <li>Указывайте правильные данные аккаунта и защищайте пароль, устройства и сессии.</li>
        <li>Вы должны иметь право загружать каждый документ и личную запись и использовать workspace по назначению.</li>
        <li>Вы отвечаете за пользователей workspace, данные клиентов, работодателя, подписи, договоры и сведения, перенесённые в документы.</li>
        <li>О подозрении на несанкционированный доступ сообщайте на <a data-legal-contact-link="security" href="mailto:">контакт по безопасности</a>.</li>
      </ul>
      <h2 id="your-content">3. Ваш контент и разрешения</h2>
      <p>Вы сохраняете права на загруженные документы с учётом прав третьих лиц и закона. Scanviora и её обработчики получают ограниченное право хранить, копировать, передавать и обрабатывать контент в объёме, необходимом для запрошенной функции, защиты и соблюдения закона.</p>
      <p>Не загружайте материалы, на обработку которых у вас нет права. Вы отвечаете за уведомления, согласия и договоры для данных клиентов, сотрудников и удостоверений. Техническая обработка Scanviora сама по себе не создаёт законное основание для вашей организации.</p>
      <h2 id="ai">4. AI-распознавание — помощь, а не истина</h2>
      <p>OCR и извлечение могут быть неполными или ошибочными из-за качества изображения и модели. Результат Gemini остаётся непроверенным кандидатом. До сохранения, подписания, отправки или использования сверяйте все поля, номера, даты, MRZ и значения договора с источником.</p>
      <p>Scanviora не оказывает юридические, иммиграционные, трудовые, налоговые, бухгалтерские или иные профессиональные консультации. Шаблоны и созданные документы требуют надлежащей юридической проверки и подписания.</p>
      <p>Отдельно развёрнутое приложение публикует маршруты обработки документов в Gemini. Этот публичный сайт не определяет production-уровень, разрешения или статус одобрения. Если production-приложение разрешает распознавание, выбранные документы передаются Google Gemini. Обработка провайдером описана в <a href="/privacy?lang=ru">политике конфиденциальности</a> и актуальных условиях Gemini.</p>
      <h2 id="acceptable">5. Допустимое использование</h2>
      <ul>
        <li>Не получайте без разрешения доступ к чужому аккаунту, workspace, Google Drive или данным.</li>
        <li>Не используйте сервис для мошенничества, кражи личности, незаконного наблюдения, дискриминации, кредитных решений, рекламы или продажи данных.</li>
        <li>Не загружайте вредоносное ПО и материалы, нарушающие интеллектуальные, личные, трудовые, уголовные или иные права.</li>
        <li>Не обходите аутентификацию, изоляцию workspace, лимиты, проверку Origin и ограничения провайдеров.</li>
        <li>Не используйте данные Google вопреки Google API Services User Data Policy и не скрывайте их использование от пользователей.</li>
      </ul>
      <h2 id="availability">6. Доступность и изменения</h2>
      <p>Сервис может изменяться, приостанавливаться или быть недоступным из-за обслуживания, инцидента, лимитов провайдера, ошибок и внешних обстоятельств. Постоянная и безошибочная работа не обещается. Обязательные права потребителей не исключаются.</p>
      <h2 id="third-parties">7. Сторонние сервисы</h2>
      <p>Google Identity, Google Drive, Gemini, настроенный email и публичный реестр ARES являются сторонними сервисами со своими условиями и доступностью. Сбой Google или отзыв разрешения может остановить функции Диска.</p>
      <h2 id="deletion">8. Хранение, отключение и прекращение</h2>
      <p>Документы могут храниться до удаления доступными средствами, завершённого авторизованного удаления аккаунта или иного разрешённого удаления. Договоры и другие записи могут сохраняться по закону или подтверждённому юридическому удержанию. Текущее поведение описано в <a href="/privacy?lang=ru#retention">разделе о хранении</a>.</p>
      <p>Отключение Drive удаляет локальные данные подключения workspace и прекращает использование подключения. Оно не удаляет документы Scanviora или файлы Диска. Доступ Google также можно отозвать в Google Аккаунте.</p>
      <p>В настройках аккаунта доступен проверенный самостоятельный процесс, который требует повторной аутентификации, явного подтверждения, проверки активной сессии и владения пространством. Совместное владение сначала нужно урегулировать. См. <a href="/delete-account?lang=ru">удаление аккаунта</a>.</p>
      <h2 id="liability">9. Заявления и ответственность</h2>
      <p>В максимально допустимой законом степени не гарантируется, что распознавание, сопоставление, создание договоров или доступность подойдут для конкретной цели. Вы отвечаете за проверку записей, определение сроков хранения и получение необходимой юридической консультации.</p>
      <p>Ничто здесь не исключает ответственность или законные права, которые нельзя исключить. Обязательные права потребителей сохраняются.</p>
      <h2 id="updates-contact">10. Изменения и контакт</h2>
      <p>Условия могут обновляться из-за сервиса, провайдеров или закона. Версия и дата указаны вверху. Об изменениях сообщается, когда это требуется. Для вопросов сервиса используйте <a data-legal-contact-link="support" href="mailto:">поддержку</a>, для прав на данные — <a data-legal-contact-link="privacy" href="mailto:">контакт по конфиденциальности</a>.</p>
      <div class="legal-action">Проблема с аккаунтом или жалоба? См. <a href="/support?lang=ru">Поддержка и права на данные</a> и <a href="/privacy?lang=ru">политику конфиденциальности</a>.</div>
    `,
    toc: {
      cs: ["Služba", "Účet", "Váš obsah", "AI rozpoznávání", "Přípustné použití", "Dostupnost", "Třetí strany", "Uchovávání", "Odpovědnost", "Změny a kontakt"],
      ru: ["Сервис", "Аккаунт", "Ваш контент", "AI-распознавание", "Допустимое использование", "Доступность", "Сторонние сервисы", "Хранение", "Ответственность", "Изменения и контакт"]
    },
    hero: {
      cs: { kicker: "Podmínky služby", title: "Pravidla používání Scanviora AI.", intro: "Tyto podmínky upravují přístup k pracovnímu prostoru, rozpoznávání dokumentů, importu Google Drive a přípravě smluv.", meta: ["Verze 1.0", "Aktualizováno 14. listopadu 2026", "Účinné po nasazení"] },
      ru: { kicker: "Условия использования", title: "Правила использования Scanviora AI.", intro: "Условия регулируют доступ к рабочему пространству, распознаванию документов, импорту Google Drive и подготовке договоров.", meta: ["Версия 1.0", "Обновлено 14 ноября 2026", "Действует после развёртывания"] }
    }
  },
  "delete-account": {
    cs: `
      <div class="legal-info"><strong>Vyžadujeme ověřené vlastnictví.</strong> Samoobslužný proces používá přihlášený účet, opětovné ověření a serverovou kontrolu členství v pracovním prostoru. Pokud se nemůžete přihlásit, sledovaný kontakt pro soukromí provede přiměřené ověření vlastnictví.</div>
      <h2 id="before">1. Než začnete mazat</h2>
      <ul>
        <li>Uložte si záznamy, které potřebujete, dostupnými nástroji pracovního prostoru.</li>
        <li>Ověřte, zda smlouvy, mzdy, imigrační, účetní nebo jiné předpisy nevyžadují uchování.</li>
        <li>Smazání účtu Scanviora nesmaže původní soubory v Google Drive.</li>
        <li>Při firemním použití získejte před žádostí o smazání celého pracovního prostoru souhlas jeho vlastníka.</li>
      </ul>
      <h2 id="workspace">2. Smazání dokumentů a klientských údajů</h2>
      <p>Ověřené nástroje umožňují přesunout jednotlivé dokumenty, skeny a vhodné karty osob do koše nebo je smazat. Karta v koši se obvykle uchová sedm dní pro obnovení. Poté mohou být vhodné záznamy a spravované místní soubory odstraněny.</p>
      <p>Pokud je karta propojena se smlouvou, automatické mazání se záměrně zastaví, aby nedošlo ke zničení zákonné povinnosti. Ověřte příslušný právní požadavek a použijte smazání účtu nebo kontaktujte podporu, pokud má být smlouva uchována.</p>
      <h2 id="request">3. Žádost o smazání účtu Scanviora</h2>
      <ol>
        <li>Odešlete žádost z e-mailu spojeného s účtem nebo prokažte kontrolu nad účtem.</li>
        <li>Uveďte, zda chcete smazat celý účet a osobní pracovní prostor, nebo jen určité údaje.</li>
        <li>Určete pracovní prostor a podle možnosti klienta, dokument nebo sken. Neposílejte doklady, dokud provozovatel neposkytne bezpečný způsob ověření.</li>
        <li>Potvrdíme přijetí, ověříme vlastnictví a vysvětlíme případné zákonné uchování.</li>
      </ol>
      <div class="legal-facts">
        <div class="legal-fact"><span>Kontakt pro soukromí</span><strong><a data-legal-contact-link="privacy" href="mailto:">Contact</a></strong></div>
        <div class="legal-fact"><span>Kontakt podpory</span><strong><a data-legal-contact-link="support" href="mailto:">Contact</a></strong></div>
      </div>
      <p>Žádost odešlete z e-mailu účtu. Neodeslaný koncept ani odhlášení prohlížeče se nepovažují za žádost o smazání.</p>
      <h2 id="scope">4. Co smazání účtu zahrnuje</h2>
      <p>Dokončené ukončení účtu odstraní účet, členství ve vlastněném osobním prostoru, profil pracovního prostoru, uložené skeny a dokumenty, rozpoznané záznamy, spravované podpisy a smlouvy bez výjimky uchovávání. Zneplatní aktivní relace a po pokusu o odvolání u Google odstraní místní údaje Drive.</p>
      <p>Členové jiných pracovních prostorů se nikdy nemažou. Pokud vlastníte pracovní prostor s dalšími členy, samoobslužné smazání je blokováno do převodu vlastnictví nebo vyřešení sdíleného prostoru s podporou.</p>
      <p>Smlouvy s <code>legalHold=true</code>, doloženým důvodem uchovávání a neexpirovaným datem se před smazáním způsobilých dat zkopírují do omezeného archivu zákonného uchovávání. Bezpečnostní protokoly, záznamy pro obhajobu práv a omezené záložní kopie mohou zůstat podle dokumentovaných cyklů. Zpracování Gemini a záznamy Google účtu se řídí podmínkami poskytovatelů.</p>
      <h2 id="google">5. Odvolání přístupu Google Drive</h2>
      <p>V Cloud Storage zvolte Odpojit. Tím se odstraní místní údaje propojení a provede se pokus o odvolání tokenu Google. Google nemusí být dostupný nebo odvolání potvrdit, proto přístup ověřte přímo:</p>
      <ol>
        <li>Otevřete <a href="https://myaccount.google.com/permissions" rel="noopener noreferrer">Účet Google → Data a soukromí → Aplikace a služby třetích stran</a>.</li>
        <li>Vyberte Scanviora AI.</li>
        <li>Odeberte přístup a potvrďte.</li>
      </ol>
      <p>Odvolání přístupu Google nesmaže účet Scanviora ani dokumenty již uložené v pracovním prostoru.</p>
      <h2 id="timing">6. Lhůta a výsledek</h2>
      <p>Po ověření vlastnictví se zahrnuté primární systémy mažou bez zbytečného odkladu a ve lhůtě stanovené zákonem. Obvykle odpovídáme do jednoho měsíce a vysvětlíme zákonné prodloužení nebo důvod, proč záznam zatím nelze smazat. Záložní kopie se neupravují jednotlivě; odstraňují se podle dokumentovaného cyklu.</p>
      <p>Smazání účtu je nevratné. Minimální záznam o vyřízení žádosti může zůstat jako doklad splnění povinnosti.</p>
      <h2 id="help">7. Pokud se nemůžete přihlásit</h2>
      <p>Použijte <a data-legal-contact-link="privacy" href="mailto:">kontakt pro soukromí</a> a popište problém bez fotografie pasu, hesla, OAuth tokenu nebo celého čísla dokladu. Ověření je přiměřené a nesmí vytvořit nové riziko.</p>
      <div class="legal-action">Podrobnosti o datech a uchovávání jsou v <a href="/privacy?lang=cs">zásadách soukromí</a>. Další problémy řeší <a href="/support?lang=cs">podpora</a>.</div>
    `,
    ru: `
      <div class="legal-info"><strong>Требуется подтверждённое владение.</strong> Самостоятельный процесс использует авторизованный аккаунт, повторную аутентификацию и серверную проверку членства в рабочем пространстве. Если войти невозможно, контролируемый контакт по конфиденциальности выполняет соразмерную проверку владения.</div>
      <h2 id="before">1. До удаления</h2>
      <ul>
        <li>Сохраните нужные записи доступными средствами workspace.</li>
        <li>Проверьте, не требуют ли договоры, зарплата, иммиграционное, бухгалтерское или иное законодательство хранения данных.</li>
        <li>Удаление аккаунта Scanviora не удаляет исходные файлы в Google Drive.</li>
        <li>При использовании в организации получите согласие владельца workspace на удаление всего рабочего пространства.</li>
      </ul>
      <h2 id="workspace">2. Удаление документов и данных клиентов</h2>
      <p>Авторизованные инструменты позволяют перемещать отдельные документы, сканы и подходящие карточки клиентов в корзину или удалять их. Карточка в корзине обычно хранится семь дней для восстановления. Затем подходящие записи и управляемые локальные файлы могут быть удалены.</p>
      <p>Если с карточкой связаны договоры, автоматическая очистка намеренно блокируется, чтобы не уничтожить обязанность хранения. Проверьте применимое требование и используйте удаление аккаунта или обратитесь в поддержку, если договор должен сохраняться.</p>
      <h2 id="request">3. Запрос на удаление аккаунта Scanviora</h2>
      <ol>
        <li>Отправьте запрос с email, связанного с аккаунтом, или подтвердите контроль над аккаунтом.</li>
        <li>Укажите, нужно ли удалить весь аккаунт и личный workspace или только определённые данные.</li>
        <li>Назовите workspace и, если известно, клиента, документ или скан. Не отправляйте удостоверение личности, пока оператор не предложит безопасный способ проверки.</li>
        <li>Мы подтверждаем получение, проверяем владение и объясняем обязательное хранение.</li>
      </ol>
      <div class="legal-facts">
        <div class="legal-fact"><span>Контакт по конфиденциальности</span><strong><a data-legal-contact-link="privacy" href="mailto:">Contact</a></strong></div>
        <div class="legal-fact"><span>Поддержка</span><strong><a data-legal-contact-link="support" href="mailto:">Contact</a></strong></div>
      </div>
      <p>Отправьте запрос с email аккаунта. Неотправленный черновик или выход из браузера не являются запросом на удаление.</p>
      <h2 id="scope">4. Что включает удаление</h2>
      <p>Завершённое закрытие аккаунта удаляет аккаунт, членство в личном пространстве, профиль пространства, сохранённые сканы и документы, извлечённые записи, управляемые подписи и договоры без применимого исключения хранения. Активные сессии аннулируются, а после попытки отзыва Google удаляются локальные учётные данные Drive.</p>
      <p>Участники других пространств никогда не удаляются. Если вы владеете пространством с другими участниками, самостоятельное удаление блокируется до передачи владения или урегулирования общего пространства с поддержкой.</p>
      <p>Договоры с <code>legalHold=true</code>, документированной причиной и неистёкшей датой копируются в ограниченное хранилище законного удержания до удаления допустимых данных. Журналы безопасности, материалы защиты прав и ограниченные резервные копии могут сохраняться по документированным срокам. Обработка Gemini и записи Google определяются условиями провайдеров.</p>
      <h2 id="google">5. Отзыв доступа Google Drive</h2>
      <p>В Cloud Storage выберите «Отключить». Это удалит локальные данные подключения и выполнит попытку отзыва Google token. Google может быть недоступен или не подтвердить отзыв, поэтому проверьте доступ отдельно:</p>
      <ol>
        <li>Откройте <a href="https://myaccount.google.com/permissions" rel="noopener noreferrer">Аккаунт Google → Данные и конфиденциальность → Сторонние приложения и сервисы</a>.</li>
        <li>Выберите Scanviora AI.</li>
        <li>Удалите доступ и подтвердите.</li>
      </ol>
      <p>Отзыв Google не удаляет аккаунт Scanviora или документы, уже сохранённые в workspace.</p>
      <h2 id="timing">6. Срок и результат</h2>
      <p>После проверки владения затронутые основные системы очищаются без неоправданной задержки и в установленный законом срок. Обычно мы отвечаем в течение месяца и объясняем законное продление или причину, по которой запись пока нельзя удалить. Резервные копии не изменяются выборочно, а удаляются по документированному циклу.</p>
      <p>Удаление аккаунта необратимо. Минимальная запись об обработке запроса может сохраняться как подтверждение исполнения обязанности.</p>
      <h2 id="help">7. Если нет доступа к аккаунту</h2>
      <p>Используйте настроенный контакт поддержки и опишите проблему без фотографии паспорта, пароля, OAuth token или полного номера документа. Проверка личности должна быть соразмерной и не создавать новый риск.</p>
      <div class="legal-action">Подробные сведения о данных и хранении — в <a href="/privacy?lang=ru">политике конфиденциальности</a>. Другие вопросы — в <a href="/support?lang=ru">поддержке</a>.</div>
    `,
    toc: {
      cs: ["Před smazáním", "Údaje pracovního prostoru", "Žádost o účet", "Rozsah smazání", "Přístup Google", "Lhůta", "Problém s přístupem"],
      ru: ["До удаления", "Данные workspace", "Запрос на удаление", "Объём удаления", "Доступ Google", "Срок", "Проблема с доступом"]
    },
    hero: {
      cs: { kicker: "Smazání účtu a údajů", title: "Smažte svá data vědomě.", intro: "Zjistěte, co lze smazat v Scanviora AI, jak požádat o ukončení účtu a jak odvolat přístup Google Drive.", meta: ["Aktualizováno 14. listopadu 2026", "Platí pro scanviora.example"] },
      ru: { kicker: "Удаление аккаунта и данных", title: "Удаляйте данные осознанно.", intro: "Узнайте, что можно удалить в Scanviora AI, как запросить закрытие аккаунта и отозвать доступ Google Drive.", meta: ["Обновлено 14 ноября 2026", "Для scanviora.example"] }
    }
  },
  support: {
    cs: `
      <div class="legal-info"><strong>Samostatné, sledované kontaktní kanály.</strong> Zprávy kontroluje nezávislý vývojář, který Scanviora AI provozuje. Použijte kanál odpovídající žádosti, aby bylo možné účet, soukromí a bezpečnost správně směrovat.</div>
      <h2 id="contact">1. Kontakty</h2>
      <div class="legal-facts">
        <div class="legal-fact"><span>Obecné informace</span><strong><a data-legal-contact-link="general" href="mailto:">Contact</a></strong></div>
        <div class="legal-fact"><span>Zákaznická podpora</span><strong><a data-legal-contact-link="support" href="mailto:">Contact</a></strong></div>
        <div class="legal-fact"><span>Soukromí a GDPR</span><strong><a data-legal-contact-link="privacy" href="mailto:">Contact</a></strong></div>
        <div class="legal-fact"><span>Bezpečnostní hlášení</span><strong><a data-legal-contact-link="security" href="mailto:">Contact</a></strong></div>
        <div class="legal-fact"><span>Provozovatel</span><strong data-legal-value="operatorName"></strong></div>
        <div class="legal-fact"><span>Typ provozovatele</span><strong data-legal-value="operatorType"></strong></div>
      </div>
      <p>Pro žádost o soukromí použijte předmět „Privacy request“. Při mazání postupujte podle <a href="/delete-account?lang=cs">návodu</a>. V první zprávě neposílejte hesla, OAuth tokeny, plné fotografie dokladů ani celé MRZ.</p>
      <h2 id="common">2. Časté problémy</h2>
      <h3>Nelze se přihlásit</h3>
      <p>Zkontrolujte e-mail, heslo a požadavek na ověření. Použijte obnovu hesla, pokud je dostupná. U Google vstupu zkontrolujte blokování popupů a zkuste běžný aktuální prohlížeč. Neposkytujte podpoře heslo přes neověřený kanál.</p>
      <h3>Google Drive se nepřipojí</h3>
      <p>Tento veřejný web neposkytuje připojení k Disku. Samostatně nasazená aplikace na <code>app.scanviora.example</code> vystavuje trasy Disku, ale tato stránka nepotvrzuje jejich aktuální produkční dostupnost. Pokud aplikaci používáte, ověřte správný účet Google, povolení <code>drive.readonly</code> a zda už propojení nepatří jinému pracovnímu prostoru. Po vypršení nebo odvolání se připojte znovu. Při konfliktu nejprve odpojte kopii v aktuálním pracovním prostoru.</p>
      <h3>Soubor nelze importovat</h3>
      <p>Aktuální import pasu z Disku přijímá JPEG, PNG a WEBP do 14 MB. Google Docs, nepodporované PDF a jiné formáty se mohou zobrazit jako metadata či odkaz, ale touto cestou se neimportují.</p>
      <h3>Rozpoznání je neúplné</h3>
      <p>Použijte ostřejší a dobře osvětlený snímek bez oříznutí a ručně ověřte každé pole. Rozpoznání nezaručuje správné údaje. Neukládejte nejistý výsledek jen pro dokončení procesu.</p>
      <h3>Potřebuji opravit nebo smazat dokument</h3>
      <p>Použijte nástroje kontroly, úprav a mazání. Smlouvy pod zákonným uchováním mohou blokovat automatické smazání. Při komunikaci připravte relevantní interní ID, ale neposílejte zbytečné osobní údaje.</p>
      <h2 id="rights">3. Soukromí a práva GDPR</h2>
      <p>Můžete požádat o přístup, opravu, výmaz, omezení, námitku, přenositelnost nebo odvolání souhlasu v rozsahu práva. Uveďte žádost a e-mail účtu. Správce může požadovat přiměřené ověření a vysvětlit povinné uchování.</p>
      <p>Pokud Scanviora zpracovávala údaje pouze pro zákaznický pracovní prostor, obraťte se nejprve na tohoto zákazníka. Scanviora mu má pomáhat podle zpracovatelské smlouvy.</p>
      <h2 id="security">4. Bezpečnostní hlášení</h2>
      <p>Bezpečnostní hlášení nahlaste na <a data-legal-contact-link="security" href="mailto:">bezpečnostní kontakt</a>. Uveďte čas, trasu nebo účet, reprodukci a dopad. Nepřistupujte k cizím datům a nezveřejňujte funkční exploit před přiměřenou možností reakce.</p>
      <h2 id="google">5. Správa přístupu Google</h2>
      <p>Drive odpojíte v Cloud Storage. Přístup lze také zrušit v <a href="https://myaccount.google.com/permissions" rel="noopener noreferrer">Účtu Google → Aplikace a služby třetích stran</a>. Odvolání Google nesmaže dokumenty již uložené ve Scanviora.</p>
      <h2 id="documents">6. Právní a poskytovatelské dokumenty</h2>
      <div class="legal-facts">
        <div class="legal-fact"><span>Data</span><strong><a href="/privacy?lang=cs">Zásady soukromí</a></strong></div>
        <div class="legal-fact"><span>Pravidla</span><strong><a href="/terms?lang=cs">Podmínky služby</a></strong></div>
        <div class="legal-fact"><span>Smazání</span><strong><a href="/delete-account?lang=cs">Návod</a></strong></div>
        <div class="legal-fact"><span>Google</span><strong><a href="https://developers.google.com/terms/api-services-user-data-policy" rel="noopener noreferrer">User Data Policy</a></strong></div>
      </div>
    `,
    ru: `
      <div class="legal-info"><strong>Отдельные контролируемые каналы связи.</strong> Сообщения проверяет независимый разработчик, управляющий Scanviora AI. Используйте канал, соответствующий запросу, чтобы направить обращение по аккаунту, конфиденциальности или безопасности правильно.</div>
      <h2 id="contact">1. Контакты</h2>
      <div class="legal-facts">
        <div class="legal-fact"><span>Общая информация</span><strong><a data-legal-contact-link="general" href="mailto:">Contact</a></strong></div>
        <div class="legal-fact"><span>Поддержка клиентов</span><strong><a data-legal-contact-link="support" href="mailto:">Contact</a></strong></div>
        <div class="legal-fact"><span>Конфиденциальность и GDPR</span><strong><a data-legal-contact-link="privacy" href="mailto:">Contact</a></strong></div>
        <div class="legal-fact"><span>Сообщения о безопасности</span><strong><a data-legal-contact-link="security" href="mailto:">Contact</a></strong></div>
        <div class="legal-fact"><span>Оператор</span><strong data-legal-value="operatorName"></strong></div>
        <div class="legal-fact"><span>Тип оператора</span><strong data-legal-value="operatorType"></strong></div>
      </div>
      <p>Для запроса о данных используйте тему «Privacy request». Для удаления следуйте <a href="/delete-account?lang=ru">инструкции</a>. Не отправляйте в первом сообщении пароли, OAuth token, полные фото документов или целые строки MRZ.</p>
      <h2 id="common">2. Частые проблемы</h2>
      <h3>Не удаётся войти</h3>
      <p>Проверьте email, пароль и требование подтверждения. Используйте восстановление пароля, если доступно. Для Google проверьте блокировку popup и современный обычный браузер. Не сообщайте пароль поддержке в непроверенном канале.</p>
      <h3>Google Drive не подключается</h3>
      <p>Этот публичный сайт не предоставляет подключение к Drive. Отдельно развёрнутое приложение на <code>app.scanviora.example</code> публикует маршруты Drive, но эта страница не подтверждает их текущую production-доступность. Если вы используете приложение, проверьте нужный аккаунт Google, разрешение <code>drive.readonly</code> и отсутствие подключения в другом workspace. После истечения или отзыва подключитесь снова. При конфликте сначала отключите копию в текущем workspace.</p>
      <h3>Файл не импортируется</h3>
      <p>Текущий импорт паспорта из Drive принимает JPEG, PNG и WEBP до 14 МБ. Google Docs, неподдерживаемые PDF и другие форматы могут отображаться как метаданные или ссылка, но не импортируются этим способом.</p>
      <h3>Распознавание неполное</h3>
      <p>Используйте резкое, хорошо освещённое изображение без обрезки и вручную проверьте каждое поле. Распознавание не гарантирует правильные данные. Не сохраняйте сомнительный результат только для завершения процесса.</p>
      <h3>Нужно исправить или удалить документ</h3>
      <p>Используйте инструменты проверки, редактирования и удаления. Договоры под обязательным хранением могут блокировать автоматическое удаление. Подготовьте внутренние ID, но не передавайте лишние персональные данные.</p>
      <h2 id="rights">3. Конфиденциальность и права GDPR</h2>
      <p>В пределах закона вы можете запросить доступ, исправление, удаление, ограничение, возражение, переносимость и отзыв согласия. Опишите запрос и email аккаунта. Контроллер может запросить соразмерную проверку и объяснить обязательное хранение.</p>
      <p>Если Scanviora обрабатывала данные только для клиентского workspace, сначала обратитесь к этому клиенту. Scanviora должна помогать ему по договору обработки.</p>
      <h2 id="security">4. Сообщения о безопасности</h2>
      <p>Сообщайте о рисках на <a data-legal-contact-link="security" href="mailto:">контакт по безопасности</a>. Укажите время, маршрут или аккаунт, шаги воспроизведения и влияние. Не получайте доступ к чужим данным и не публикуйте рабочий exploit до разумной возможности ответить.</p>
      <h2 id="google">5. Управление доступом Google</h2>
      <p>Drive отключается в Cloud Storage. Доступ также отзывается в <a href="https://myaccount.google.com/permissions" rel="noopener noreferrer">Аккаунт Google → Сторонние приложения и сервисы</a>. Отзыв Google не удаляет документы, уже сохранённые в Scanviora.</p>
      <h2 id="documents">6. Правовые документы</h2>
      <div class="legal-facts">
        <div class="legal-fact"><span>Данные</span><strong><a href="/privacy?lang=ru">Конфиденциальность</a></strong></div>
        <div class="legal-fact"><span>Правила</span><strong><a href="/terms?lang=ru">Условия</a></strong></div>
        <div class="legal-fact"><span>Удаление</span><strong><a href="/delete-account?lang=ru">Инструкция</a></strong></div>
        <div class="legal-fact"><span>Google</span><strong><a href="https://developers.google.com/terms/api-services-user-data-policy" rel="noopener noreferrer">User Data Policy</a></strong></div>
      </div>
    `,
    toc: {
      cs: ["Kontakt", "Časté problémy", "Práva k údajům", "Bezpečnost", "Přístup Google", "Právní dokumenty"],
      ru: ["Контакты", "Частые проблемы", "Права на данные", "Безопасность", "Доступ Google", "Правовые документы"]
    },
    hero: {
      cs: { kicker: "Podpora a práva k údajům", title: "Najděte správné místo.", intro: "Základní informace pro řešení účtu, rozpoznávání, Google Drive a žádostí o soukromí.", meta: ["Aktualizováno 14. listopadu 2026", "Angličtina · čeština · ruština"] },
      ru: { kicker: "Поддержка и права на данные", title: "Найдите нужный раздел.", intro: "Основные сведения для решения вопросов аккаунта, распознавания, Google Drive и конфиденциальности.", meta: ["Обновлено 14 ноября 2026", "Английский · чешский · русский"] }
    }
  }
};
