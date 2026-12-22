/* Scanviora AI Studio Remote Signing — additive plugin, preserves existing Template Studio. */
(()=>{
'use strict';
if(window.__dsSigningStudio)return;
window.__dsSigningStudio=true;
const API='/api/remote-signing';
const CONTRACT_TYPE=window.DOCSCAN_CONTRACT_TYPE||'DPP';
const params=new URLSearchParams(location.search);
let personId=params.get('personId')||'';
// The active remote contract must survive Studio reloads and mode changes.
const activeKey=id=>'docscan:active-signing:v7:'+id;
function storedContract(id){try{return sessionStorage.getItem(activeKey(id))||''}catch{return ''}}
function rememberContract(id){if(!personId||!id)return;try{sessionStorage.setItem(activeKey(personId),id)}catch{}}
function forgetContract(id=personId){if(!id)return;try{sessionStorage.removeItem(activeKey(id))}catch{}}
let lastPublishedId=params.has('remoteDraftId') ? '' : (params.get('remoteContractId')||(personId?storedContract(personId):''));
let lastPublishedSigned=false;
let autoShownId='';
let lastContractStatus='';
let signedTextBaseline=null;
let signaturesOutdated=false;
let previewError='';
// The publish dialog must follow the actual signature status of its specific contract.
let pendingPublishDialog=null;
let pendingPublishPoll=null;
let signingStatusInFlight=false;
function stopPublishPolling(){
 if(pendingPublishPoll!==null){clearInterval(pendingPublishPoll);pendingPublishPoll=null;}
}
function startPublishPolling(){
 stopPublishPolling();
 pendingPublishPoll=setInterval(()=>{
  if(!pendingPublishDialog||!pendingPublishDialog.dialog.isConnected){
   pendingPublishDialog=null;stopPublishPolling();return;
  }
  void updateSigningStatus();
 },2500);
}
let savedPeopleCache=null;
// Workspace-scoped server is authoritative; sessionStorage contains ONLY an opaque draft ID.
const draftPointerKey=(id)=>'scanviora:c2:active-draft:'+CONTRACT_TYPE+':'+id;
function readDraftPointer(id){try {const value=sessionStorage.getItem(draftPointerKey(id));return /^[0-9a-f-]{36}$/i.test(value||'')?value:'';}catch{return '';}}
function writeDraftPointer(id,value){if(!id)return;try{if(value)sessionStorage.setItem(draftPointerKey(id),value);else sessionStorage.removeItem(draftPointerKey(id));}catch{}}
let draftId=params.get('remoteDraftId')||(personId?readDraftPointer(personId):'');
let createRequestId=crypto.randomUUID();

// Local development: no user-entered administrative key.
const $=id=>document.getElementById(id);
const editor=document.querySelector('.editor');
if(!editor)return;
const panel=document.createElement('section');panel.id='dsSigningPanel';
panel.innerHTML=`<div class="ds-title">Удалённый просмотр и подпись</div>
<p class="ds-help">Отдельно от «Моих шаблонов». Работа с одним договором. Подписи появляются прямо на последней странице редактора.</p>
<div class="ds-selected-person" id="dsPersonBinding"><span id="dsPersonText">Клиент ещё не выбран</span><button type="button" id="dsPickPerson">Выбрать клиента</button></div><button type="button" class="ds-small-refresh" id="dsFillPerson" hidden>Подтянуть ФИО и дату из карточки</button><div class="ds-actions"><button type="button" id="dsSaveDraft">Сохранить черновик</button><button type="button" class="ds-primary" id="dsPublish">Отправить на подпись</button></div><div class="ds-sign-progress" id="dsSignProgress" role="status">Сотрудник: ожидает подписи · Работодатель: не подписано</div><button type="button" id="dsCheckSignature" class="ds-small-refresh">↻ Проверить полученную подпись</button><button type="button" id="dsNewDraft" class="ds-new-revision" hidden>Изменить подписанный текст → новая версия</button>
<p class="ds-status" id="dsStatus"></p>`;
// Put panel near the start of form, not at bottom of the 80-scan list.
const insertNear=editor.querySelector('.studio-modes')??editor.querySelector('.tabs');
if(insertNear)insertNear.insertAdjacentElement('beforebegin',panel);else editor.prepend(panel);
const status=(msg)=>{$('dsStatus').textContent=msg};
function modal(title,body){
 const outer=document.createElement('div');outer.className='ds-sign-backdrop';
 const dialog=document.createElement('section');dialog.className='ds-sign-modal';dialog.setAttribute('role','dialog');dialog.setAttribute('aria-modal','true');
 dialog.innerHTML='<h2></h2>';$('dsSigningPanel');dialog.querySelector('h2').textContent=title;
 dialog.append(body);outer.append(dialog);document.body.append(outer);
 const close=()=>outer.remove();outer.addEventListener('click',e=>{if(e.target===outer)close()});
 return{dialog,close};
}
const personText=()=>{ $('dsPersonText').textContent=personId ? ('Привязано к клиенту · '+personId) : 'Клиент не выбран. Можно связать прямо здесь.'; $('dsFillPerson').hidden=!personId||CONTRACT_TYPE!=='HPP'; };
function selectPerson(id, name){
 if(!/^[A-Za-z0-9_-]{8,128}$/.test(String(id)))return;
 if(personId && personId!==id){
  createRequestId=crypto.randomUUID();
  // Never allow a signature for a previous client to close this client's dialog.
  if(pendingPublishDialog){const previous=pendingPublishDialog;pendingPublishDialog=null;stopPublishPolling();previous.close();}
  writeDraftPointer(personId,'');draftId='';lastPublishedId='';params.delete('remoteDraftId');params.delete('remoteContractId');signedTextBaseline=null;signaturesOutdated=false;previewError='';}
 if(!lastPublishedId)lastPublishedId=storedContract(id);
 personId=id;params.set('personId',id);if(!draftId){draftId=readDraftPointer(id);if(draftId)params.set('remoteDraftId',draftId);}history.replaceState(null,'',location.pathname+'?'+params.toString());
 personText();$('dsPersonText').textContent='Клиент: '+name+' · '+id;
 status('✓ Клиент привязан. Нажмите «Проверить полученную подпись», чтобы восстановить текущий подписанный договор.');
 if(draftId)void loadDraft(draftId);else if(lastPublishedId)void loadDraft(lastPublishedId,true);
}
window.addEventListener('docscan:studio:person-selected',event=>{
 const detail=event instanceof CustomEvent?event.detail:null;
 const id=String(detail?.personId??'');
 if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id))return;
 const fullName=[detail?.firstName,detail?.lastName].filter(Boolean).join(' ').trim()||"Клиент";
 selectPerson(id,fullName);
});
function normalizedName(value){return String(value??'').normalize('NFC').trim().replace(/\s+/g,' ').toLocaleLowerCase('en-US')}
function nameMatch(value, wanted){
 const needle=normalizedName(wanted);return !!needle && String(value??'').split(/[/|]/).some(x=>normalizedName(x)===needle);
}
// SCANVIORA_C1C_SIGNING_PICKER_WORKSPACE: server-authenticated picker, no legacy /api/history.
async function savedPeople(){
 if(savedPeopleCache)return savedPeopleCache;
 const r=await fetch('/api/workspace/people',{cache:'no-store',credentials:'include'});
 const data=await r.json().catch(()=>null);
 if(!r.ok)throw Error('Не удалось загрузить клиентов: '+(data?.code||('HTTP '+r.status)));
 if(!Array.isArray(data?.people))throw Error('Неверный ответ Workspace API');
 savedPeopleCache=data.people.filter(p=>p&&typeof p.id==='string'&&p.firstName&&p.lastName).map(p=>({
   personId:p.id,firstName:p.firstName,lastName:p.lastName,birthDate:String(p.birthDate||'').slice(0,10),
   documentType:'',documentNumber:''
 }));
 return savedPeopleCache;
}
function candidateMatch(p,fields){
 return (!String(fields.firstName||'').trim()||nameMatch(p.firstName,fields.firstName)) &&
  (!String(fields.lastName||'').trim()||nameMatch(p.lastName,fields.lastName)) &&
  (!String(fields.birthDate||'').trim()||String(p.birthDate??'').slice(0,10)===fields.birthDate);
}
async function choosePerson(){
 let list;try{list=await savedPeople()}catch(e){status('Ошибка архива: '+e.message);return false}
 if(!list.length){status('В архиве нет клиентов. Сначала подтвердите данные распознавания и сохраните человека.');return false}
 const fields=currentFields();const suggested=list.filter(p=>candidateMatch(p,fields));
 return new Promise(resolve=>{
  const content=document.createElement('div');
  const hint=document.createElement('p');hint.textContent='Выберите человека прямо в Studio. Сначала показаны совпадения с заполненными именем и датой рождения. При несовпадении данных привязка заблокирована.';
  const search=document.createElement('input');search.type='search';search.placeholder='Поиск по ФИО, документу, ID';search.autocomplete='off';
  const rows=document.createElement('div');rows.className='ds-person-results';
  const buttons=document.createElement('div');buttons.className='ds-buttons';
  const cancel=document.createElement('button');cancel.textContent='Отмена';cancel.type='button';buttons.append(cancel);
  content.append(hint,search,rows,buttons);
  const {close:closeRaw}=modal('Выбрать клиента',content);
  const close=(value)=>{closeRaw();resolve(value)};
  cancel.onclick=()=>close(false);
  const render=()=>{
   rows.replaceChildren();const q=normalizedName(search.value);
   const filtered=(q?list.filter(p=>normalizedName([p.firstName,p.lastName,p.documentNumber,p.personId].join(' ')).includes(q)):[...suggested,...list.filter(p=>!suggested.includes(p))]).slice(0,100);
   for(const p of filtered){
    const row=document.createElement('button');row.type='button';row.className='ds-person-choice';
    const a=document.createElement('strong');a.textContent=[p.firstName,p.lastName].filter(Boolean).join(' ');
    const b=document.createElement('small');b.textContent=[p.birthDate,p.documentType,p.documentNumber].filter(Boolean).join(' · ');
    row.append(a,b);
    const mismatch=!candidateMatch(p,fields);
    row.disabled=mismatch;
    if(mismatch)row.title='ФИО или дата рождения не совпадают с введёнными данными. Исправьте поля в Studio перед выбором этого человека.';
    row.onclick=()=>{selectPerson(p.personId,a.textContent);close(true)};
    rows.append(row);
   }
   if(!filtered.length)rows.textContent='Совпадений не найдено';
  };
  search.addEventListener('input',render);render();search.focus();
 });
}
async function ensurePerson(){if(personId)return true;return await choosePerson()}
// Reconcile the selected Person with the contract BEFORE the server stores a personal draft.
// We never bypass the backend person-name check or silently replace a different employee.
async function reconcilePersonFields({force=false}={}){
 if(CONTRACT_TYPE!=='HPP'&&!force)return true; // Preserve the established DPP workflow.
 if(!personId)return false;
 let person;
 try{
  const response=await fetch('/api/workspace/dossier/'+encodeURIComponent(personId),{cache:'no-store',credentials:'include'});
  if(!response.ok)throw Error('HTTP '+response.status);
  person=(await response.json()).person;
  if(!person)throw Error('Клиент не найден');
 }catch(e){status('Не удалось проверить выбранного клиента: '+e.message);return false}
 const first=String(person.firstName??'').trim(),last=String(person.lastName??'').trim();
 const dob=String(person.birthDate??'').slice(0,10);
 if(!first||!last){status('В карточке клиента нет подтверждённого ФИО. Проверьте её прежде чем оформлять договор.');return false}
 const fields=currentFields();
 const firstOk=nameMatch(fields.firstName,first),lastOk=nameMatch(fields.lastName,last);
 const dobOk=!dob||String(fields.birthDate??'')===dob;
 if(firstOk&&lastOk&&dobOk&&!force)return true;
 // Fill only missing DOB automatically when the identity names already match.
 if(firstOk&&lastOk&&!String(fields.birthDate??'').trim()&&dob&&!force){
  const input=document.querySelector('[data-input="birthDate"]');
  if(input){input.value=dob;input.dispatchEvent(new Event('input',{bubbles:true}));input.dispatchEvent(new Event('change',{bubbles:true}))}
  return true;
 }
 return new Promise(resolve=>{
  const content=document.createElement('div');
  const heading=document.createElement('p');heading.textContent='Данные выбранной карточки и договора отличаются. Чтобы не отправить документ чужому человеку, проверьте сведения перед заменой.';
  const identity=document.createElement('div');identity.className='ds-person-choice';
  const card=document.createElement('strong');card.textContent='Карточка: '+first+' '+last+(dob?' · '+dob:'');
  const entered=document.createElement('small');entered.textContent='В договоре: '+[fields.firstName||'—',fields.lastName||'—',fields.birthDate||'—'].join(' · ');
  identity.append(card,entered);content.append(heading,identity);
  const actions=document.createElement('div');actions.className='ds-buttons';
  const cancel=document.createElement('button');cancel.type='button';cancel.textContent='Отмена';
  const change=document.createElement('button');change.type='button';change.textContent='Выбрать другого';
  const fill=document.createElement('button');fill.type='button';fill.className='ds-primary';fill.textContent='Подставить из карточки';
  actions.append(cancel,change,fill);content.append(actions);
  const {close}=modal('Проверка сотрудника',content);
  cancel.onclick=()=>{close();resolve(false)};
  change.onclick=()=>{close();void choosePerson();resolve(false)};
  fill.onclick=()=>{
   for(const [key,value] of [['firstName',first],['lastName',last],...(dob?[['birthDate',dob]]:[])]){
    const input=document.querySelector('[data-input="'+key+'"]');
    if(input){input.value=value;input.dispatchEvent(new Event('input',{bubbles:true}));input.dispatchEvent(new Event('change',{bubbles:true}))}
   }
   close();status('✓ Данные сотрудника взяты из выбранной карточки. Проверьте остальные поля договора.');resolve(true);
  };
 });
}
const REQUIRED=[
 ['firstName','Имя сотрудника'],['lastName','Фамилия сотрудника'],['birthDate','Дата рождения'],
 ['employeeAddress','Адрес сотрудника'],['employerName','Название работодателя'],
 ['employerIco','IČO работодателя'],['employerAddress','Адрес работодателя'],
 ['representativeName','Представитель работодателя'],['workDescription','Предмет работы'],
 ['workLocation','Место работы'],['rewardAmount','Вознаграждение'],
 ['rewardWords','Сумма прописью'],['signCity','Город подписания'],['signDate','Дата оформления']
];
function missingFields(values){
 const missing=REQUIRED.filter(([id])=>!String(values[id]??'').trim());
 if(CONTRACT_TYPE==='HPP'&&!values.startDate)missing.push(['startDate','Дата начала HPP обязательна']);
 if(CONTRACT_TYPE==='HPP'&&Number(values.probationMonths)>(values.isManager?8:4))missing.push(['probationMonths','Испытательный срок превышает допустимый предел']);
 if(!values.indefinite){if(!values.startDate)missing.push(['startDate','Дата начала']);if(!values.endDate)missing.push(['endDate','Дата окончания']);}
 const amount=Number(values.rewardAmount);if(String(values.rewardAmount??'').trim() && (!(amount>0)||!Number.isFinite(amount)))missing.push(['rewardAmount','Вознаграждение должно быть положительным']);
 if(values.startDate&&values.endDate&&!values.indefinite&&values.endDate<values.startDate)missing.push(['endDate','Конец договора раньше начала']);
 return missing;
}
function validationDialog(missing){
 return new Promise(resolve=>{
  const content=document.createElement('div');
  const p=document.createElement('p');p.textContent='Нужно проверить или заполнить следующие пункты перед созданием PDF:';content.append(p);
  const list=document.createElement('div');list.className='ds-missing-list';content.append(list);
  const closeBtn=document.createElement('button');closeBtn.textContent='Закрыть';closeBtn.type='button';
  const {close}=modal('Проверка заполнения договора',content);
  for(const [key,label] of missing){
   const b=document.createElement('button');b.textContent='→ '+label;b.type='button';
   b.onclick=()=>{close();const el=document.querySelector('[data-input="'+key+'"]');if(el){const tab=el.closest('[data-page]')?.dataset.page;document.querySelector('[data-tab="'+tab+'"]')?.click();el.scrollIntoView({behavior:'smooth',block:'center'});el.focus({preventScroll:true})}resolve(false)};
   list.append(b);
  }
  content.append(closeBtn);closeBtn.onclick=()=>{close();resolve(false)};
 });
}
function clearDraftReference(){writeDraftPointer(personId,'');draftId='';params.delete('remoteDraftId');history.replaceState(null,'',location.pathname+'?'+params.toString())}
function signatureSlot(role){
 const blocks=document.querySelectorAll('.docstack > .sheet');
 const last=blocks[blocks.length-1];
 if(!last)return null;
 return last.querySelector(role==='employee' ? '.signatures > div:nth-child(2) .sig-space' : '.signatures > div:first-child .sig-space');
}
function signatureStatus(){
 const el=$('dsSignProgress');if(!el)return;
 const signed=!!signatureSlot('employee')?.querySelector('[data-ds-employee]');
 const employer=!!signatureSlot('employer')?.querySelector('[data-ds-employer]');
 const complete=!signaturesOutdated&&['complete','demo_complete'].includes(lastContractStatus);
 const serverHasSigned=['employee_signed','demo_signed','complete','demo_complete'].includes(lastContractStatus);
 const left=signaturesOutdated?'⚠ Текст изменён — требуется новая подпись':complete?'✓ COMPLETE':signed?'✓ Подпись сотрудника отображается':serverHasSigned?'✓ Подпись получена сервером, но не отображена':'Сотрудник: ожидает подписи';
 el.textContent=left+' · '+(employer?'✓ Подпись работодателя':'Работодатель: подписи нет')+(previewError?' · '+previewError:'');
 el.classList.toggle('ds-complete',complete);
 window.dispatchEvent(new CustomEvent('docscan:signing:state',{detail:{contractId:lastPublishedId,status:lastContractStatus,employee:signed,employer,outdated:signaturesOutdated}}));
}
async function inlineSignature(contractId,role){
 if(!contractId)return false;
 if(!await askAdminKey())return false;
 const suffix=role==='employee'?'employee-preview':'employer-preview';
 const r=await request('/contracts/'+encodeURIComponent(contractId)+'/'+suffix,undefined,'GET');
 if(!r.image)return false;
 const slot=signatureSlot(role);if(!slot)return false;
 let img=slot.querySelector('[data-ds-'+role+']');
 if(!img){img=document.createElement('img');img.dataset['ds'+(role==='employee'?'Employee':'Employer')]='true';img.className='ds-inline-ink';img.alt=role==='employee'?'Подпись сотрудника':'Подпись работодателя';slot.replaceChildren(img)}
 img.src=r.image;
 signatureStatus();
 return true;
}
async function showPdf(id,isSigned=false){
 if(signaturesOutdated){status('⚠ Договор изменён после подписания. Создайте новую версию и подпишите её заново.');return;}
 // V6: never replaces editor with a PDF and never creates a PDF list.
 if(!isSigned)return;
 try{
  const found=await inlineSignature(id,'employee');
  if(!found)throw Error('API вернул пустое изображение подписи');
  previewError='';
  await inlineSignature(id,'employer').catch(()=>false);
  signedTextBaseline=JSON.stringify(currentFields())+'|'+JSON.stringify(currentSnapshot().legalEdits);
  status('✓ Подпись отображается на последней странице исходного редактора. После двух подписей можно завершить договор.');
 }catch(e){previewError='Предпросмотр не загружен: '+e.message;status('Подпись на сервере есть, но предпросмотр не загружен: '+e.message);signatureStatus()}
}
async function openCompletedPdf(id){
 if(!id||!await askAdminKey())return;
 const r=await fetch('/api/workspace/contracts/'+encodeURIComponent(id)+'/pdf',{cache:'no-store',credentials:'include',signal:AbortSignal.timeout(25000)});
 if(!r.ok)throw Error('PDF недоступен · HTTP '+r.status);
 const blob=await r.blob();if(blob.type!=='application/pdf')throw Error('Некорректный PDF');
 const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download='Scanviora_AI_signed_'+id+'.pdf';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);
}
async function issueAgain(id){
 if(!await askAdminKey())return;
 try{
  const data=await request('/contracts/'+encodeURIComponent(id)+'/reissue',{});
  status('✓ Ссылка обновлена. Исходный договор в редакторе не изменён.');
  showLinkModal(data,'Новая одноразовая ссылка');
  signatureStatus();
 }catch(e){status('Нельзя создать новую ссылку: '+e.message+' · Для подписанного документа создайте новый договор.')}
}
function appendFriendlyLink(host,url,expiresAt){
 // Propagate the interface preference, never the signing token or contract payload.
 try { const chosen=localStorage.getItem('docscan.ui.language.v1');
   if(['en','cs','ru'].includes(chosen)){const link=new URL(url,location.href);link.searchParams.set('ui_lang',chosen);url=link.toString();}
 }catch{}
 const card=document.createElement('div');card.className='ds-friendly-link';
 const top=document.createElement('div');top.className='ds-friendly-link-top';
 const icon=document.createElement('span');icon.textContent='🔗';
 const label=document.createElement('div');
 const title=document.createElement('strong');title.textContent='Ссылка на документ';
 const hint=document.createElement('small');
 try{const u=new URL(url);hint.textContent=u.host+' · защищённая сессия';}
 catch{hint.textContent='Одноразовая сессия';}
 label.append(title,hint);top.append(icon,label);
 const actions=document.createElement('div');actions.className='ds-friendly-actions';
 const copy=document.createElement('button');copy.type='button';copy.textContent='Скопировать ссылку';copy.className='ds-primary';
 const open=document.createElement('a');open.href=url;open.target='_blank';open.rel='noopener noreferrer';open.textContent='Открыть ↗';
 const detail=document.createElement('p');detail.className='ds-friendly-hint';
 detail.textContent=expiresAt?'Действует до '+new Date(expiresAt).toLocaleString('ru-RU'):'Ссылку можно отправить получателю';
 copy.onclick=async()=>{
  try{await navigator.clipboard.writeText(url);copy.textContent='✓ Скопировано';}
  catch{detail.textContent='Браузер запретил копирование. Откройте ссылку и скопируйте её из адресной строки.';}
 };
 actions.append(copy,open);card.append(top,actions,detail);host.append(card);
 return card;
}
function showLinkModal(data,title){
 const content=document.createElement('div');
 const msg=document.createElement('p');msg.textContent='Ссылка относится к зафиксированной версии договора. Предыдущая ссылка отозвана.';
 content.append(msg);appendFriendlyLink(content,data.link,data.expiresAt);
 const done=document.createElement('button');done.type='button';done.textContent='Закрыть';done.className='ds-link-close';content.append(done);
 const {close}=modal(title,content);done.onclick=close;
}

async function updateSigningStatus({announce=false}={}){
 if(!personId||signingStatusInFlight)return;
 signingStatusInFlight=true;
 try{
  const data=await request('/person/'+encodeURIComponent(personId),undefined,'GET');
  const all=Array.isArray(data.contracts)?data.contracts:[];
  if(!lastPublishedId){
    const remembered=storedContract(personId);
    if(remembered&&all.some(x=>x.id===remembered)){
      lastPublishedId=remembered;
      params.set('remoteContractId',remembered);
      history.replaceState(null,'',location.pathname+'?'+params.toString());
    } else if(announce){
      // Never bind a random old signature to a possibly different document.
      const candidates=all.filter(x=>['employee_signed','demo_signed','complete','demo_complete'].includes(x.status)).sort((a,b)=>String(b.updatedAt||b.createdAt||'').localeCompare(String(a.updatedAt||a.createdAt||'')));
      if(!candidates.length){status('Для выбранного клиента нет полученных подписей.');return}
      const latest=candidates[0];
      const stamp=String(latest.updatedAt||latest.createdAt||'');
      if(!confirm('Найден подписанный договор от '+stamp+'. Открыть его исходную версию в редакторе? Текущие несохранённые правки будут заменены.'))return;
      lastPublishedId=latest.id;
      rememberContract(latest.id);
      await loadDraft(latest.id,true);
      return;
    }else return;
  }
  const item=all.find(x=>x.id===lastPublishedId);
  if(!item){
    previewError='Договор не найден в карточке клиента';
    signatureStatus();
    if(announce)status('Текущий ID не принадлежит этому клиенту. Проверьте выбранного человека.');
    return;
  }
  lastContractStatus=item.status;
  const isSigned=['employee_signed','demo_signed','complete','demo_complete'].includes(item.status);
  // Close only for the exact published contract, once server confirms a signature.
  if(isSigned&&pendingPublishDialog?.contractId===item.id){
   const pending=pendingPublishDialog;
   pendingPublishDialog=null;stopPublishPolling();
   if(pending.dialog.isConnected)pending.close();
   status(['complete','demo_complete'].includes(item.status)
    ? '✓ Обе подписи получены. Договор готов к завершению и итоговому PDF.'
    : '✓ Подпись сотрудника получена. Окно закрыто; договор ожидает подписи работодателя.');
  }
  if(isSigned){
    lastPublishedSigned=true;$('dsNewDraft').hidden=false;
    if(!signaturesOutdated&&(autoShownId!==item.id||!signatureSlot('employee')?.querySelector('[data-ds-employee]'))){
      autoShownId=item.id;
      await showPdf(item.id,true);
    }
    if(announce&&!previewError)status('✓ Подпись получена и находится на четвёртой странице редактора.');
  }else if(announce){status('Текущий договор: '+item.status+' · подпись ещё не получена.');}
  signatureStatus();
 }catch(e){
  if(announce)status('Не удалось проверить подпись: '+e.message);
  console.warn('[Scanviora AI Signing] Status check failed',e);
 }finally{signingStatusInFlight=false;}
}
function currentFields(){const out={};for(const field of document.querySelectorAll('[data-input]')){
  const name=field.dataset.input;if(!name||!/^[a-zA-Z]\w{0,49}$/.test(name))continue;
  out[name]=field.type==='checkbox'?field.checked:field.value;
 }return out;
}
function tokens(el){return [...el.childNodes].map(node=>{
 if(node.nodeType===3)return node.textContent;
 if(node.nodeType!==1)return '';
 if(node.hasAttribute('data-bind'))return '{{'+node.dataset.bind+'}}';
 if(node.tagName==='BR')return '\n';
 return tokens(node);
}).join('');}
function currentSnapshot(){
 const pages=[...document.querySelectorAll('.docstack > .sheet')];if(pages.length!==4)throw Error('Нужны четыре страницы A4');
 const clauses=[];const legalEdits={};
 for(const page of pages){
  for(const p of page.querySelectorAll('[data-legal-id]'))legalEdits[p.dataset.legalId]=tokens(p);
  for(const c of page.querySelectorAll('[data-added-clause]'))clauses.push({id:c.dataset.addedClause,page:Number(page.id.replace('page','')),content:tokens(c)});
 }
 const copies=pages.map(p=>p.cloneNode(true));
 for(const p of copies){
  p.querySelectorAll('.live-studio-highlight,mark.live-v2-new').forEach(el=>el.replaceWith(document.createTextNode(el.textContent)));
  p.querySelectorAll('[data-legal-id]').forEach(el=>{el.classList.remove('live-v2-active','live-v2-changed','live-studio-changed','live-studio-current');el.style.removeProperty('background');el.style.removeProperty('outline')});
 }
 const sig=copies[3].querySelector('.signatures > div:nth-child(2) .sig-space');
 if(!sig)throw Error('Место подписи Zaměstnanec не найдено в документе');
 sig.textContent='__DOCSCAN_EMPLOYEE_SIGNATURE_SLOT__';
 const employer=copies[3].querySelector('.signatures > div:first-child .sig-space');
 if(!employer)throw Error('Место подписи Zaměstnavatel не найдено в документе');
 // Never include an inline base64 employer PNG in a serialized draft.
 // Backend renders the per-contract encrypted stamp into the final immutable PDF.
 employer.textContent='__DOCSCAN_EMPLOYER_SIGNATURE_SLOT__';
 const snapshotHtml=copies.map(el=>el.outerHTML).join('\n');
 return {values:currentFields(),legalEdits,addedClauses:clauses,snapshotHtml};
}
function apiUrlFor(path){
 const uuid='[0-9a-f-]{36}';
 if(path==='/drafts'||new RegExp('^/drafts/'+uuid+'$','i').test(path))return '/api/workspace/remote-drafts'+path.slice('/drafts'.length);
 let m=path.match(new RegExp('^/drafts/('+uuid+')/publish$','i'));
 if(m)return '/api/workspace/contracts/'+m[1]+'/publish';
 m=path.match(new RegExp('^/contracts/('+uuid+')(?:/([a-z-]+))?$','i'));
 if(m)return '/api/workspace/contracts/'+m[1]+(m[2]?'/'+m[2]:'');
 m=path.match(new RegExp('^/person/('+uuid+')$','i'));
 if(m)return '/api/workspace/contracts?personId='+encodeURIComponent(m[1]);
 m=path.match(new RegExp('^/employer/contracts/('+uuid+')/apply$','i'));
 if(m)return '/api/workspace/employer-signatures/contracts/'+m[1]+'/apply';
 m=path.match(/^\/employer\/signatures\/([A-Za-z0-9_-]{8,128})(?:\/(preview|replace))?$/);
 if(m)return '/api/workspace/employer-signatures/'+m[1]+(m[2]?'/'+m[2]:'');
 if(path==='/employer/signatures')return '/api/workspace/employer-signatures';
 return API+path;
}
async function request(path,body,method='POST'){
 const url=apiUrlFor(path);
 const r=await fetch(url,{method,credentials:'include',headers:{'Content-Type':'application/json'},
  ...(body===undefined?{}:{body:JSON.stringify(body)}),cache:'no-store',signal:AbortSignal.timeout(25000)});
 const json=await r.json().catch(()=>({error:'Server returned non-JSON'}));
 if(!r.ok||!json.success){throw Error((json.error||json.code||'API error')+` (HTTP ${r.status}, ${url})`);}
 return json;
}
async function askAdminKey(){ return true; }
let draftSaveInFlight=null;
function saveDraft(){
 if(draftSaveInFlight)return draftSaveInFlight;
 draftSaveInFlight=saveDraftOnce().finally(()=>{draftSaveInFlight=null});
 return draftSaveInFlight;
}
async function saveDraftOnce(){
 if(!await ensurePerson())return null
 if(!await askAdminKey())return null;
 if(!await reconcilePersonFields())return null;
 status('Подготавливаем договор к подписанию...');
 try{
  const payload=currentSnapshot();
  const result=await request('/drafts',{personId,contractType:CONTRACT_TYPE,...payload,contractId:draftId||undefined,createRequestId:draftId?undefined:createRequestId,title:CONTRACT_TYPE+' · ' +[payload.values.firstName,payload.values.lastName].filter(Boolean).join(' ')});
  draftId=result.contractId;writeDraftPointer(personId,draftId);params.set('remoteDraftId',draftId);history.replaceState(null,'',location.pathname+'?'+params.toString());
  status('✓ Договор сохранён в базе и готов к следующему шагу.');
  if(window.parent!==window && /^https?:/.test(location.origin))window.parent.postMessage({type:'docscan:remote-signing:updated'},location.origin);
  return draftId;
 }catch(e){status('Ошибка сохранения: '+e.message);return null}
}
async function loadDraft(id, isPublished=false){
 if(!await askAdminKey())return;
 try{
  const {draft}=await request((isPublished?'/contracts/':'/drafts/')+encodeURIComponent(id)+(isPublished?'/editor-state':''),undefined,'GET');
  if((draft.type||'DPP')!==CONTRACT_TYPE)throw Error('Тип договора не совпадает. Откройте /contract-templates?contractType='+encodeURIComponent(draft.type||'DPP')+'&remoteDraftId='+encodeURIComponent(id));
  for(const [k,v] of Object.entries(draft.values||{})){
   const el=document.querySelector(`[data-input="${CSS.escape(k)}"]`);if(!el)continue;
   if(el.type==='checkbox')el.checked=Boolean(v);else el.value=String(v);
   el.dispatchEvent(new Event('input',{bubbles:true}));
  }
  // Reconstruct legal edits using Studio's existing page editor handlers.
  const full=document.querySelector('[data-studio-mode="full"]');full?.click();
  const picker=$('legalPageSelect');
  if(picker){
   for(let page=1;page<=4;page++){
    picker.value=String(page);picker.dispatchEvent(new Event('change',{bubbles:true}));
    for(const [key,v] of Object.entries(draft.legalEdits||{})){
     if(!key.startsWith('p'+page+'_'))continue;
     const field=[...document.querySelectorAll('#legalBlockEditor .legal-edit')].find(item=>item.querySelector('label')?.textContent?.includes('Блок '+key+' '))?.querySelector('textarea');
     if(!field)continue;field.value=String(v);field.dispatchEvent(new Event('input',{bubbles:true}));
    }
    for(const item of (draft.addedClauses||[]).filter(x=>x.page===page)){
      $('addLegalParagraph')?.click();
      const areas=[...document.querySelectorAll('#legalBlockEditor .legal-edit')];
      const last=areas.at(-1)?.querySelector('textarea');
      if(last){last.value=item.content;last.dispatchEvent(new Event('input',{bubbles:true}))}
    }
   }
  }
  if(isPublished){lastPublishedId=id;rememberContract(id);params.set('remoteContractId',id);draftId='';}
  else{
   draftId=id;writeDraftPointer(personId,id);lastPublishedId='';lastPublishedSigned=false;lastContractStatus='draft';
   signedTextBaseline=null;signaturesOutdated=false;previewError='';autoShownId='';
   forgetContract();params.delete('remoteContractId');params.set('remoteDraftId',id);
   signatureSlot('employee')?.replaceChildren();
   // Do not erase the employer's saved local signature library or personal selection.
   signatureStatus();
  }
  history.replaceState(null,'',location.pathname+'?'+params.toString());
  status(isPublished?'✓ Подписанный документ открыт в исходном редакторе. Изменения текста потребуют переподписания.':'✓ Черновик клиента восстановлен.');
  if(isPublished)void updateSigningStatus();
 }catch(e){status('Не удалось открыть черновик: '+e.message)}
}
async function newSigningAfterPublished(){
 if(!lastPublishedId)return false;
 const publishedId=lastPublishedId;
 const content=document.createElement('div');
 const text=document.createElement('p');text.textContent=lastPublishedSigned?'Договор уже подписан. Создайте НОВЫЙ договор: повторная подпись того же PDF запрещена.':'Уже создана ссылка для этого договора. Можно перевыпустить ссылку на тот же PDF (старая перестанет работать) или создать отдельный новый договор из текущих полей.';
 const actions=document.createElement('div');actions.className='ds-buttons';
 const repeat=document.createElement('button');repeat.textContent='Новая ссылка к PDF';repeat.type='button';
 const fresh=document.createElement('button');fresh.textContent='Новый договор';fresh.type='button';fresh.className='ds-primary';
 const cancel=document.createElement('button');cancel.textContent='Отмена';cancel.type='button';
 if(!lastPublishedSigned)actions.append(repeat);actions.append(fresh,cancel);content.append(text,actions);
 return new Promise(resolve=>{
  const {close}=modal('Этот документ уже подготовлен',content);
  repeat.onclick=()=>{close();void issueAgain(publishedId);resolve(true)};
  fresh.onclick=()=>{close();forgetContract();lastPublishedId='';lastPublishedSigned=false;lastContractStatus='';signaturesOutdated=false;signedTextBaseline=null;params.delete('remoteContractId');createRequestId=crypto.randomUUID();clearDraftReference();resolve(false)};
  cancel.onclick=()=>{close();resolve(true)};
 });
}
async function publish(){
 if(!await ensurePerson())return;
 if(!await reconcilePersonFields())return;
 if(await newSigningAfterPublished())return;
 const missing=missingFields(currentFields());
 if(missing.length){await validationDialog(missing);return;}
 if(!await askAdminKey())return;
 // Always save CURRENT visual text before freezing to prevent signing an outdated draft.
 if(!await saveDraft())return;
 const content=document.createElement('div');content.innerHTML=`<p>Зафиксируем именно текущий сохранённый черновик как PDF. После отправки менять его нельзя — для исправления создайте новый договор.</p>
  <label>Тип ссылки</label><select id="dsMode"><option value="sign">Просмотр + подпись</option><option value="preview">Только просмотр</option></select>
  <label>Срок действия (часов)</label><input id="dsHours" type="number" min="1" max="168" value="24">
  <div class="ds-inline" style="margin-top:16px"><input id="dsLegalOk" type="checkbox"><label for="dsLegalOk">Подтверждаю, что версия договора проверена и может быть отправлена получателю.</label></div>
  <p>Scanviora AI зафиксирует PDF перед выдачей ссылки. Рабочая подпись доступна только после проверки юридической редакции и разрешения режима подписания на сервере. Тестовый режим всегда содержит отметку TEST ONLY.</p>
  <p class="ds-error" id="dsPublishError"></p>
  <div class="ds-buttons"><button type="button" id="dsPubCancel">Отмена</button><button type="button" class="ds-primary" id="dsPubConfirm">Создать ссылку</button></div><div class="ds-result" id="dsPubResult" hidden></div>`;
 const {close:rawClose,dialog}=modal('Подготовить документ',content);
 const close=()=>{
  if(pendingPublishDialog?.dialog===dialog){pendingPublishDialog=null;stopPublishPolling();}
  rawClose();
 };
 content.querySelector('#dsPubCancel').onclick=close;
 content.querySelector('#dsPubConfirm').onclick=async()=>{
  const button=content.querySelector('#dsPubConfirm');button.disabled=true;
  try{
   const r=await request('/drafts/'+encodeURIComponent(draftId)+'/publish',{mode:content.querySelector('#dsMode').value,
    expiresHours:Number(content.querySelector('#dsHours').value),legalReviewConfirmed:content.querySelector('#dsLegalOk').checked});
   const result=content.querySelector('#dsPubResult');result.hidden=false;
   const strong=document.createElement('strong');strong.textContent='✓ Ссылка готова';
   const warning=document.createElement('p');warning.textContent=r.testMode ? 'Только тест: PDF содержит TEST ONLY. Не отправляйте реальному клиенту.' : r.publicHttps?'Защищённая HTTPS-ссылка.':'Локальная ссылка для проверки на этом ПК.';
   result.replaceChildren(strong);appendFriendlyLink(result,r.link,r.expiresAt);result.append(warning);
   lastPublishedId=r.contractId;rememberContract(lastPublishedId);params.set('remoteContractId',lastPublishedId);history.replaceState(null,'',location.pathname+'?'+params.toString());lastPublishedSigned=false;lastContractStatus='pending_signature';signedTextBaseline=null;signaturesOutdated=false;clearDraftReference();
   status('✓ Ссылка готова. После подписания клиента подпись появится прямо на странице договора в редакторе.');
   signatureStatus();
   // A ready link is NOT a signature. Watch only links that allow signing.
   if(content.querySelector('#dsMode').value==='sign'){
    const waiting=document.createElement('p');
    waiting.className='ds-signature-waiting';waiting.setAttribute('role','status');
    waiting.textContent='⏳ Ожидаем подпись сотрудника… Это окно закроется автоматически после подтверждения сервером.';
    waiting.style.cssText='margin:14px 0 0;padding:12px 14px;border:1px solid #49688e;border-radius:10px;background:#142b47;color:#dcecff;line-height:1.5';
    result.append(waiting);
    pendingPublishDialog={contractId:r.contractId,dialog,close};
    startPublishPolling();
    void updateSigningStatus();
   }
   if(window.parent!==window && /^https?:/.test(location.origin))window.parent.postMessage({type:'docscan:remote-signing:updated'},location.origin);
  }catch(e){const errorText=String(e?.message??e);content.querySelector('#dsPublishError').textContent=(/Signing is disabled for real clients/i.test(errorText) ? 'Для тестового подписания с текущей карточкой включите DOC_SCAN_SIGNING_DEMO_MODE=true и DOC_SCAN_SIGNING_DEMO_EXISTING_PEOPLE=true; перезапустите backend. PDF будет с водяным знаком TEST ONLY.' : errorText);button.disabled=false}
 };
}
$('dsPickPerson').addEventListener('click',()=>void choosePerson());
$('dsFillPerson').addEventListener('click',()=>void reconcilePersonFields({force:true}));
// Use the immutable PDF from backend once both signatures were recorded.
// Capture phase precedes the original browser-print handler in contract-template-studio.html.
const printButton=$('printPdf');
if(printButton){
 printButton.addEventListener('click',event=>{
  if(!lastPublishedId||signaturesOutdated||!['complete','demo_complete'].includes(lastContractStatus))return;
  event.preventDefault();event.stopImmediatePropagation();
  void openCompletedPdf(lastPublishedId).catch(e=>status('Итоговый PDF недоступен: '+e.message));
 },true);
 window.addEventListener('docscan:signing:state',()=>{
  const ready=lastPublishedId&&!signaturesOutdated&&['complete','demo_complete'].includes(lastContractStatus);
  printButton.textContent=ready?'↓ Итоговый PDF':'⎙ Печать черновика';
 });
 printButton.textContent='⎙ Печать черновика';
}
// Autosave only an existing server-confirmed draft, never a new document implicitly.
let c2AutoTimer=null;
function scheduleC2Autosave(event){
 if(!event.isTrusted)return;
 if(!draftId||!personId||lastPublishedId||!event.target?.closest?.('.editor'))return;
 if(!event.target?.matches?.('[data-input],#legalBlockEditor textarea,textarea,input,select'))return;
 clearTimeout(c2AutoTimer);
 c2AutoTimer=setTimeout(async()=>{c2AutoTimer=null;if(draftId&&personId&&!lastPublishedId)await saveDraft();},5000);
}
document.addEventListener('input',scheduleC2Autosave,true);
document.addEventListener('change',scheduleC2Autosave,true);
$('dsSaveDraft').addEventListener('click',()=>void saveDraft());
$('dsNewDraft').addEventListener('click',()=>{
 if(!confirm('Изменение текста после подписи делает предыдущие подписи неприменимыми к новой версии. Создать новую версию для повторного подписания?'))return;
 forgetContract();lastPublishedId='';lastPublishedSigned=false;lastContractStatus='';autoShownId='';signedTextBaseline=null;signaturesOutdated=false;params.delete('remoteContractId');createRequestId=crypto.randomUUID();clearDraftReference();
 signatureSlot('employee')?.replaceChildren();signatureSlot('employer')?.replaceChildren();
 $('dsNewDraft').hidden=true;signatureStatus();status('Новая версия черновика. Старый подписанный PDF не меняется; потребуется переподписание.');
});
$('dsPublish').addEventListener('click',()=>void publish());
$('dsCheckSignature').addEventListener('click',async()=>{
 if(!await ensurePerson())return;
 if(!await askAdminKey())return;
 await updateSigningStatus({announce:true});
});
personText();
if(draftId&&personId){setTimeout(()=>void loadDraft(draftId),1200)}
else if(lastPublishedId&&personId){setTimeout(()=>void loadDraft(lastPublishedId,true),1200)}
if(personId){status('Клиент указан. Если подпись уже отправлена, нажмите «Проверить полученную подпись».');}
else status('Клиента можно выбрать здесь — кнопка «Выбрать клиента», без перехода в People.');
// Poll overlays signature images on the original editor, never renders a PDF viewer.

// Explicit bridge to optional employer-signature module. Never persists admin key.
window.DocscanEmployerBridge={
 getPersonId:()=>personId,
 getDraftId:()=>draftId,
 getPublishedId:()=>lastPublishedId,
 saveDraft,
 showPdf,
 inlineSignature,
 signatureStatus,
 openCompletedPdf,
 getContractStatus:()=>lastContractStatus,
 isSignatureDirty:()=>signaturesOutdated,
 request,
 ensureAdmin:askAdminKey,
 notify:status,
 refresh:updateSigningStatus,
 selectPerson,
};

// Editing after signing never reuses an autograph against changed contract text.
document.addEventListener('input',event=>{
 if(!signedTextBaseline||signaturesOutdated||!event.target?.closest?.('.editor'))return;
 if(!event.target?.matches?.('[data-input],#legalBlockEditor textarea,textarea'))return;
 try{
  const current=JSON.stringify(currentFields())+'|'+JSON.stringify(currentSnapshot().legalEdits);
  if(current!==signedTextBaseline){
   signaturesOutdated=true;signatureSlot('employee')?.replaceChildren();signatureSlot('employer')?.replaceChildren();
   $('dsNewDraft').hidden=false;
   status('⚠ Текст изменён после подписи. Старый подписанный PDF сохранён неизменным. Для нового текста необходима новая версия и повторная подпись.');
   signatureStatus();
  }
 }catch{}
},true);
// Refresh instantly when guest returns to this tab; polling is a fallback.
window.addEventListener('focus',()=>void updateSigningStatus());
document.addEventListener('visibilitychange',()=>{if(!document.hidden)void updateSigningStatus()});
setInterval(()=>void updateSigningStatus(),4500);
signatureStatus();
})();
