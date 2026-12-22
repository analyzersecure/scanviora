/* Scanviora AI Unified Contract Studio: HPP document flavor inside existing DPP Studio.
   Original editor, ARES, live edit, draft/signing controls are shared. */
(() => {
 'use strict';
 const params=new URLSearchParams(location.search);
 const type=params.get('contractType')==='HPP'?'HPP':'DPP';
 window.DOCSCAN_CONTRACT_TYPE=type;
 window.DOCSCAN_TEMPLATE_TYPE=type==='DPP'&&params.get('templateType')==='CUSTOM_DPP'?'CUSTOM_DPP':type;
 document.querySelectorAll('[data-contract-option]').forEach(a=>a.classList.toggle('selected',a.dataset.contractOption===type));
 if(type!=='HPP')return;
 document.body.classList.add('docscan-type-hpp');
 document.title='Scanviora AI · HPP · Pracovní smlouva';
 document.querySelector('.brand small').textContent='Contract Template Editor · HPP';
 document.querySelector('.editor h1').textContent='Редактор договора HPP';
 document.querySelector('.viewer-head h2').textContent='Pracovní smlouva';
 document.querySelector('#mineContent h3').textContent='Сохранённые шаблоны HPP';
 document.querySelector('#newTemplate').textContent='+ Новый шаблон HPP';
 // Never inherit the demo company from the DPP sample into a new HPP.
 for(const key of ['employerName','employerAddress','employerIco','representativeName','representativeTitle']){
  const input=document.querySelector('[data-input="'+key+'"]');if(input)input.value='';
 }
 const work=document.querySelector('[data-input="workDescription"]');if(work)work.value='';
 const rate=document.querySelector('[data-input="rewardAmount"]');if(rate)rate.value='';
 const hours=document.querySelector('[data-input="hoursPerMonth"]');if(hours)hours.value='';
 const reward=document.querySelector('[data-input="rewardWords"]');if(reward)reward.value='';
 const term=document.querySelector('[data-input="indefinite"]');if(term)term.checked=true;
 const labels={workDescription:'Druh práce · Вид работы',workLocation:'Místo výkonu práce',startDate:'Den nástupu do práce',endDate:'Doba určitá do',rewardAmount:'Hrubá měsíční mzda · Kč',hoursPerMonth:'Часы / месяц (ориентировочно)',rewardWords:'Сумма прописью (по согласованию)'};
 for(const [k,label] of Object.entries(labels)){
  const input=document.querySelector('[data-input="'+k+'"]');const span=input?.closest('label')?.querySelector('span');if(span)span.textContent=label;
 }
 const clauses=document.querySelector('.docstack');
 clauses.innerHTML=`
 <article class="sheet" id="page1"><h2>PRACOVNÍ SMLOUVA</h2>
 <p class="center">uzavřená podle § 34 zákona č. 262/2006 Sb., zákoníku práce</p>
 <div class="party">
 <p><b>Zaměstnavatel:</b> <span class="var" data-bind="employerName"></span></p>
 <p><b>IČO:</b> <span class="var" data-bind="employerIco"></span></p>
 <p><b>Sídlo:</b> <span class="var" data-bind="employerAddress"></span></p>
 <p><b>Zastoupený:</b> <span class="var" data-bind="representativeName"></span>, <span class="var" data-bind="representativeTitle"></span></p>
 <p><b>Zaměstnanec:</b> <span class="var" data-bind="employeeFullName"></span></p>
 <p><b>Datum narození:</b> <span class="var" data-bind="birthDate"></span></p>
 <p><b>Bydliště:</b> <span class="var" data-bind="employeeAddress"></span></p>
 </div>
 <h3>Článek I. Druh práce</h3>
 <p>Zaměstnanec bude pro zaměstnavatele vykonávat práci: <span class="var" data-bind="workDescription"></span>.</p>
 <h3>Článek II. Místo výkonu práce</h3>
 <p>Místem výkonu práce se sjednává: <span class="var" data-bind="workLocation"></span>.</p>
 <h3>Článek III. Den nástupu a doba trvání</h3>
 <p>Den nástupu do práce: <span class="var" data-bind="startDate"></span>. Pracovní poměr je sjednán <span class="var" data-bind="contractPeriod"></span>.</p>
 <div class="page-footer"><span>Scanviora AI · Pracovní smlouva</span><span>01 / 04</span></div></article>
 <article class="sheet" id="page2"><h2>PRACOVNÍ SMLOUVA · PODMÍNKY</h2>
 <h3>Článek IV. Pracovní doba</h3>
 <p>Rozvržení pracovní doby a směn určuje zaměstnavatel v souladu s právními předpisy a sjednaným rozsahem pracovní doby. Orientační rozsah práce činí <span class="var" data-bind="hoursPerMonth"></span> hodin za měsíc.</p>
 <h3>Článek V. Mzda</h3>
 <p>Za vykonanou práci náleží zaměstnanci hrubá měsíční mzda ve výši <span class="var" data-bind="rewardFormat"></span> Kč, slovy: <span class="var" data-bind="rewardWords"></span>. Mzda je splatná za vykonanou práci v zákonných lhůtách; sjednaný výplatní termín je <span class="var" data-bind="payDay"></span>. den následujícího měsíce.</p>
 <h3>Článek VI. Zkušební doba</h3>
 <p>Zkušební doba: <span class="var" data-bind="probationText"></span>. Je-li sjednána, musí odpovídat platným zákonným limitům.</p>
 <div class="page-footer"><span>Scanviora AI · Pracovní smlouva</span><span>02 / 04</span></div></article>
 <article class="sheet" id="page3"><h2>PRACOVNÍ SMLOUVA · UJEDNÁNÍ</h2>
 <h3>Článek VII. Povinnosti smluvních stran</h3>
 <p>Zaměstnanec se zavazuje dodržovat vnitřní předpisy zaměstnavatele, pokyny nadřízených, pravidla bezpečnosti a ochrany zdraví při práci a pravidla ochrany svěřených informací v rozsahu stanoveném právními předpisy.</p>
 <p>Zaměstnavatel se zavazuje přidělovat sjednanou práci, vytvářet podmínky pro její výkon a poskytovat mzdu v souladu se smlouvou a právními předpisy.</p>
 <h3>Článek VIII. Další podmínky</h3>
 <p>Práva a povinnosti smluvních stran, dovolená, překážky v práci a skončení pracovního poměru se řídí zákoníkem práce a souvisejícími předpisy. Další písemné informace zaměstnavatele se předávají samostatně, pokud to zákon vyžaduje.</p>
 <div class="page-footer"><span>Scanviora AI · Pracovní smlouva</span><span>03 / 04</span></div></article>
 <article class="sheet" id="page4"><h2>PRACOVNÍ SMLOUVA · PODPISY</h2>
 <p>Smluvní strany potvrzují, že se s obsahem smlouvy seznámily a souhlasí s jejím zněním. Smlouva je sepsána ve dvou vyhotoveních, z nichž každá strana obdrží jedno.</p>
 <p>V <span class="var" data-bind="signCity"></span> dne <span class="var" data-bind="signDate"></span>.</p>
 <div class="signatures"><div><div class="sig-space"></div><div class="signature-line">Zaměstnavatel</div><div class="signature-label" data-bind="representativeName"></div></div><div><div class="sig-space"></div><div class="signature-line">Zaměstnanec</div><div class="signature-label" data-bind="employeeFullName"></div></div></div>
 <div class="page-footer"><span>Scanviora AI · Pracovní smlouva</span><span>04 / 04</span></div></article>`;
 // DPP's obsolete validation and GDPR notice are not shown on HPP.
 const note=document.querySelector('.viewer > .issues');if(note)note.hidden=true;
})();
