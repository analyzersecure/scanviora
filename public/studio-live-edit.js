/* Scanviora AI / CLASSIC LIVE EDIT V8
 * Presentation-only: no modifications to contract DOM contents, form values, signed PDFs,
 * template payloads, OCR, ARES, or employer signatures.
 */
(() => {
 'use strict';
 if (window.__DOCSCAN_CLASSIC_LIVE_EDIT_V8__) return;
 function init() {
  const host=document.querySelector('#legalBlockEditor');
  const viewer=document.querySelector('.viewer');
  const picker=document.querySelector('#legalPageSelect');
  const full=document.querySelector('[data-studio-mode="full"]');
  if(!host||!viewer||!picker||!full) return;
  window.__DOCSCAN_CLASSIC_LIVE_EDIT_V8__=true;
  document.body.classList.add('docscan-classic-live-v8');
  const base=new Map(),current=new Map();
  let selected='',scheduled=false;
  const top=document.createElement('div');
  top.className='docscan-live-panel';
  top.setAttribute('role','status');
  top.innerHTML='<div class="docscan-live-panel-top"><span class="docscan-live-light" aria-hidden="true"></span><strong>LIVE EDIT · СРАВНЕНИЕ РЕДАКЦИЙ</strong><span class="docscan-live-count">0 изменений</span></div><p class="docscan-live-description">Редактируй слева — соответствующий пункт справа подсветится.</p><div class="docscan-live-diff" hidden><div><span>Было</span><del></del></div><div><span>Стало</span><ins></ins></div></div><small class="docscan-live-version"></small>';
  viewer.insertBefore(top,viewer.firstChild);
  const total=top.querySelector('.docscan-live-count');
  const description=top.querySelector('.docscan-live-description');
  const diff=top.querySelector('.docscan-live-diff');
  const before=top.querySelector('del'),after=top.querySelector('ins');
  const version=top.querySelector('.docscan-live-version');
  const msg=document.getElementById('studioMessage');
  const templateLabel=document.getElementById('activeTemplateLabel');
  const isFull=()=>full.getAttribute('aria-selected')==='true';
  const targetNodes=()=>[...viewer.querySelectorAll('[data-legal-id],[data-added-clause]')];
  function targetId(node){return node.dataset.legalId||node.dataset.addedClause||'';}
  const targetFor=id=>targetNodes().find(node=>targetId(node)===id);
  function activeFields(){return [...host.querySelectorAll('.legal-edit textarea[data-entry-id]')];}
  function capture(reset=false){
   if(reset){base.clear();current.clear();}
   for(const area of activeFields()){
    const id=area.dataset.entryId,value=area.value;
    if(!base.has(id))base.set(id,id.startsWith('add_')?'':value);
    current.set(id,value);
   }
  }
  function visibleDifference(a,b){
   const tokens=x=>String(x??'').match(/\s+|[\p{L}\p{N}]+|[^\s\p{L}\p{N}]/gu)||[];
   const left=tokens(a),right=tokens(b);
   let prefix=0,suffix=0;
   while(prefix<left.length&&prefix<right.length&&left[prefix]===right[prefix])prefix++;
   while(suffix<left.length-prefix&&suffix<right.length-prefix&&left[left.length-suffix-1]===right[right.length-suffix-1])suffix++;
   return {removed:left.slice(prefix,left.length-suffix).join(''),added:right.slice(prefix,right.length-suffix).join('')};
  }
  function paint(){
   scheduled=false;capture();
   const changed=[...current].filter(([id,value])=>value!==base.get(id)).map(([id])=>id);
   total.textContent=changed.length+' '+(changed.length===1?'изменённый пункт':'изменённых пунктов');
   top.classList.toggle('docscan-live-has-changes',changed.length>0);
   for(const node of targetNodes()){
    const id=targetId(node);
    node.classList.toggle('docscan-live-selected',id===selected&&!!id);
    node.classList.toggle('docscan-live-changed',changed.includes(id));
   }
   const node=targetFor(selected);
   if(node){
    const page=node.closest('.sheet')?.id.replace('page','')||'?';
    const isDirty=changed.includes(selected);
    description.textContent='Страница '+page+' / 4 · '+(isDirty?'Пункт изменён':'Пункт без изменений');
    if(isDirty){
     const delta=visibleDifference(base.get(selected),current.get(selected));
     before.textContent=(delta.removed||'—').slice(0,1000);
     after.textContent=(delta.added||'—').slice(0,1000);
     diff.hidden=false;
    } else diff.hidden=true;
   }else{
    description.textContent=isFull()?'Нажми на поле слева или на пункт договора справа.':'Открой «Полная редакция» для сравнения пунктов.';
    diff.hidden=true;
   }
   version.textContent=(templateLabel?.textContent?.trim()||'Шаблон DPP')+(changed.length?' · Есть несохранённые изменения':' · Изменений нет');
  }
  function schedule(){if(scheduled)return;scheduled=true;requestAnimationFrame(paint);}
  function movePreview(node){
   if(!node)return;
   const rect=node.getBoundingClientRect(),box=viewer.getBoundingClientRect();
   if(getComputedStyle(viewer).overflowY!=='visible'&&viewer.scrollHeight>viewer.clientHeight+10){
    viewer.scrollTo({top:viewer.scrollTop+rect.top-box.top-Math.max(110,box.height*.2),behavior:'smooth'});
   }else node.scrollIntoView({block:'center',behavior:'smooth'});
  }
  host.addEventListener('focusin',e=>{
   const area=e.target;if(!(area instanceof HTMLTextAreaElement))return;
   selected=area.dataset.entryId||'';schedule();requestAnimationFrame(()=>movePreview(targetFor(selected)));
  });
  host.addEventListener('input',e=>{
   const area=e.target;if(!(area instanceof HTMLTextAreaElement)||!area.dataset.entryId)return;
   selected=area.dataset.entryId;schedule();
  });
  new MutationObserver(()=>{capture();schedule();}).observe(host,{childList:true,subtree:true});
  window.addEventListener('scanviora:i18n-updated',schedule);
  picker.addEventListener('change',()=>{selected='';schedule()});
  full.addEventListener('click',()=>requestAnimationFrame(schedule));
  viewer.addEventListener('click',e=>{
   const node=e.target instanceof Element?e.target.closest('[data-legal-id],[data-added-clause]'):null;
   if(!node||!viewer.contains(node))return;
   if(!isFull())full.click();
   const page=node.closest('.sheet')?.id.replace('page','');
   if(page&&picker.value!==page){picker.value=page;picker.dispatchEvent(new Event('change',{bubbles:true}));}
   requestAnimationFrame(()=>{
    const area=activeFields().find(el=>el.dataset.entryId===targetId(node));
    if(area){selected=targetId(node);area.focus({preventScroll:true});area.scrollIntoView({block:'center',behavior:'smooth'});schedule();}
   });
  });
  if(msg)new MutationObserver(()=>{
   const message=msg.textContent?.trim()||'';
   if(/^(Сохранено в «Мои шаблоны»|Создана версия)/.test(message)){
    capture();for(const [id,value] of current)base.set(id,value);schedule();
   }else if(/^(Открыт .+ · версия|Создан новый черновик)/.test(message)){
    base.clear();current.clear();selected='';schedule();
   }
  }).observe(msg,{childList:true,characterData:true,subtree:true});
  if(templateLabel)new MutationObserver(schedule).observe(templateLabel,{childList:true});
  capture(true);paint();
 }
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init,{once:true});
 else init();
})();
