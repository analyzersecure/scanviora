/* Scanviora AI V6 — minimal inline employer signature. No contract/PDF lists. */
(() => {
  'use strict';
  if (window.__dsEmployerV6) return;
  window.__dsEmployerV6 = true;
  function start() {
    const bridge = window.DocscanEmployerBridge;
    const host = document.getElementById('dsSigningPanel');
    if (!bridge || !host) return;

    const box = document.createElement('section');
    box.id = 'dsEmployerPanel';
    box.innerHTML = `<div class="dse-head"><strong>Подписи договора</strong></div>
      <div class="dse-compact-actions">
        <button id="dseOpen" type="button">✍ Моя подпись</button>
        <button id="dseFinish" type="button" disabled>✓ Завершить договор</button>
        <button id="dsePrint" type="button" hidden>↓ PDF</button>
      </div><p class="dse-note" id="dseSummary">Договор ожидает подписей</p>`;
    host.append(box);
    const find = (s, parent = document) => parent.querySelector(s);
    const text = (tag, value) => { const el = document.createElement(tag); el.textContent = value; return el; };
    const toast = message => bridge.notify(message);
    async function api(path, data, method = 'POST') { return bridge.request('/employer' + path, data, method); }
    async function authorized() { return true; }
    function dialog(title) {
      const backdrop = document.createElement('div'); backdrop.className = 'dse-backdrop';
      const shell = document.createElement('div'); shell.className = 'dse-modal';
      shell.setAttribute('role', 'dialog'); shell.setAttribute('aria-modal', 'true');
      const heading = document.createElement('header');
      const h = text('h2', title), x = text('button', '×'); x.type = 'button'; x.className = 'dse-close';
      const body = document.createElement('div'); body.className = 'dse-body';
      heading.append(h, x); shell.append(heading, body); backdrop.append(shell); document.body.append(backdrop);
      const close = () => backdrop.remove(); x.onclick = close;
      backdrop.addEventListener('click', ev => { if (ev.target === backdrop) close(); });
      return { body, close };
    }
    // In-app Scanviora AI confirmation (no native browser confirm dialog).
    function confirmInStudio({ title, message, signatureName, action = 'Поставить подпись', danger = false }) {
      return new Promise(resolve => {
        const previousFocus = document.activeElement;
        const overlay = document.createElement('div');
        overlay.className = 'dse-confirm-overlay';
        const modal = document.createElement('section');
        modal.className = 'dse-confirm-card';
        modal.setAttribute('role', 'alertdialog');
        modal.setAttribute('aria-modal', 'true');
        modal.setAttribute('aria-labelledby', 'dseConfirmTitle');
        modal.setAttribute('aria-describedby', 'dseConfirmMessage');

        const icon = document.createElement('div');
        icon.className = 'dse-confirm-icon';
        icon.textContent = danger ? '✕' : '✍';
        const close = document.createElement('button');
        close.type = 'button';
        close.className = 'dse-confirm-close';
        close.setAttribute('aria-label', 'Закрыть');
        close.textContent = '×';
        const heading = document.createElement('h2');
        heading.id = 'dseConfirmTitle';
        heading.textContent = title;
        const description = document.createElement('p');
        description.id = 'dseConfirmMessage';
        description.textContent = message;

        modal.append(icon, close, heading, description);
        if (signatureName) {
          const selected = document.createElement('div');
          selected.className = 'dse-confirm-selected';
          const small = document.createElement('span');
          small.textContent = 'Выбранная подпись';
          const strong = document.createElement('strong');
          strong.textContent = signatureName;
          selected.append(small, strong);
          modal.append(selected);
        }
        const actions = document.createElement('div');
        actions.className = 'dse-confirm-actions';
        const cancel = document.createElement('button');
        cancel.type = 'button';
        cancel.className = 'dse-confirm-cancel';
        cancel.textContent = 'Отмена';
        const accept = document.createElement('button');
        accept.type = 'button';
        accept.className = danger ? 'dse-confirm-accept danger' : 'dse-confirm-accept';
        accept.textContent = action;
        actions.append(cancel, accept);
        modal.append(actions);
        overlay.append(modal);
        const styleId = 'dse-confirm-in-app-style';
        if (!document.getElementById(styleId)) {
          const style = document.createElement('style');
          style.id = styleId;
          style.textContent = `
            .dse-confirm-overlay{position:fixed;inset:0;z-index:10020;display:grid;place-items:center;padding:18px;background:rgba(3,9,24,.75);backdrop-filter:blur(8px)}
            .dse-confirm-card{position:relative;width:min(460px,100%);padding:26px;border:1px solid #46618b;border-radius:22px;background:linear-gradient(155deg,#1b304f,#13233c);color:#edf4ff;box-shadow:0 28px 90px rgba(0,0,0,.52);animation:dseConfirmEnter .17s ease-out}
            @keyframes dseConfirmEnter{from{opacity:0;transform:translateY(8px) scale(.985)}to{opacity:1;transform:translateY(0) scale(1)}}
            .dse-confirm-icon{display:grid;place-items:center;width:54px;height:54px;border-radius:16px;background:#2f4f87;color:#dbe8ff;font-size:25px;margin-bottom:16px}
            .dse-confirm-card h2{font:750 21px/1.25 system-ui,sans-serif;margin:0 28px 9px 0;color:#f2f7ff}
            .dse-confirm-card p{font:400 13px/1.65 system-ui,sans-serif;color:#b7c9e6;margin:0 0 18px}
            .dse-confirm-selected{padding:11px 13px;border:1px solid #405c88;border-radius:11px;background:#102039;margin-bottom:18px}
            .dse-confirm-selected span{display:block;font:400 11px/1.5 system-ui,sans-serif;color:#90a9cf}
            .dse-confirm-selected strong{display:block;font:650 13px/1.5 system-ui,sans-serif;color:#ecf3ff;overflow-wrap:anywhere}
            .dse-confirm-actions{display:grid;grid-template-columns:1fr 1.2fr;gap:10px}
            .dse-confirm-actions button{min-height:45px;margin:0;padding:10px 13px;border-radius:11px;border:1px solid #56739f;font:700 13px/1.3 system-ui,sans-serif;cursor:pointer;transition:filter .15s,transform .15s}
            .dse-confirm-actions button:hover{filter:brightness(1.12);transform:translateY(-1px)}
            .dse-confirm-actions button:focus-visible,.dse-confirm-close:focus-visible{outline:3px solid #a1baff;outline-offset:3px}
            .dse-confirm-cancel{background:#253d60;color:#dce9ff}
            .dse-confirm-accept{background:#5379ee;color:white;border-color:#6c91fb!important}
            .dse-confirm-accept.danger{background:#a83c4a;border-color:#c75d69!important}
            .dse-confirm-close{position:absolute;right:18px;top:17px;width:33px;height:33px;border:1px solid #425e87;border-radius:9px;background:#263f63;color:#dbe6fa;font-size:22px;line-height:1;cursor:pointer}
            @media(max-width:400px){.dse-confirm-card{padding:20px}.dse-confirm-actions{grid-template-columns:1fr}}
            @media(prefers-reduced-motion:reduce){.dse-confirm-card{animation:none}.dse-confirm-actions button{transition:none}}
          `;
          document.head.append(style);
        }
        document.body.append(overlay);
        let settled = false;
        function finish(answer) {
          if (settled) return;
          settled = true;
          document.removeEventListener('keydown', onKeydown, true);
          overlay.remove();
          if (previousFocus && typeof previousFocus.focus === 'function') previousFocus.focus();
          resolve(answer);
        }
        function onKeydown(event) {
          if (event.key === 'Escape') { event.preventDefault(); finish(false); }
          if (event.key === 'Tab') {
            const current = document.activeElement;
            const focusables = [close, cancel, accept];
            const index = focusables.indexOf(current);
            if (event.shiftKey && (index <= 0)) { event.preventDefault(); accept.focus(); }
            else if (!event.shiftKey && index === focusables.length - 1) { event.preventDefault(); close.focus(); }
          }
        }
        document.addEventListener('keydown', onKeydown, true);
        overlay.addEventListener('click', e => { if (e.target === overlay) finish(false); });
        close.addEventListener('click', () => finish(false));
        cancel.addEventListener('click', () => finish(false));
        accept.addEventListener('click', () => finish(true));
        cancel.focus();
      });
    }

    async function signatures(select) {
      const r = await api('/signatures', undefined, 'GET');
      select.id = 'dsSignatureSelect';
      select.replaceChildren(new Option(
        window.ScanvioraI18n?.t?.('Выберите мою подпись') || 'Выберите мою подпись',
        '',
      ));
      for (const item of r.signatures || []) select.add(new Option(item.name, item.id));
      return r.signatures || [];
    }
    async function saveNewSignature(select, picture, existingId = '') {
      const dlg = dialog(existingId ? 'Изменить сохранённую подпись' : 'Создать личную подпись');
      dlg.body.append(text('p', 'Нарисуйте свою подпись мышью, пальцем или стилусом. Сохранённая подпись не ставится автоматически без вашего подтверждения.'));
      const name = document.createElement('input'); name.maxLength = 70; name.value = existingId ? select.selectedOptions[0]?.textContent || '' : 'Подпись работодателя';
      name.setAttribute('aria-label', 'Имя подписанта или название подписи'); name.placeholder = 'Имя подписанта или название подписи';
      const canvas = document.createElement('canvas'); canvas.width = 800; canvas.height = 260;
      canvas.className = 'dse-canvas'; canvas.setAttribute('aria-label', 'Поле рисования подписи');
      const ctx = canvas.getContext('2d'); ctx.strokeStyle = '#102747'; ctx.lineWidth = 3.5;
      ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      let isDrawing = false, distance = 0, previous = null;
      const coords = event => { const b = canvas.getBoundingClientRect(); return {x:(event.clientX-b.left)*800/b.width, y:(event.clientY-b.top)*260/b.height}; };
      canvas.addEventListener('pointerdown', ev => {ev.preventDefault();canvas.setPointerCapture(ev.pointerId);isDrawing=true;previous=coords(ev);ctx.beginPath();ctx.moveTo(previous.x, previous.y);});
      canvas.addEventListener('pointermove', ev => { if(!isDrawing)return; ev.preventDefault();const p=coords(ev);distance+=Math.hypot(p.x-previous.x,p.y-previous.y);ctx.lineTo(p.x,p.y);ctx.stroke();previous=p; });
      ['pointerup','pointercancel','lostpointercapture'].forEach(name => canvas.addEventListener(name, () => {isDrawing=false;}));
      const error = text('p', ''); error.className = 'dse-error';
      const buttons = document.createElement('div');buttons.className = 'dse-actions';
      const erase = text('button', 'Очистить');erase.type = 'button';
      erase.onclick = () => {ctx.clearRect(0,0,800,260);distance=0;};
      const save = text('button', existingId ? 'Сохранить изменения' : 'Сохранить подпись');save.type='button';save.className='dse-primary';
      save.onclick = async () => {
        if(distance < 30){error.textContent='Нарисуйте подпись';return;}
        if(name.value.trim().length < 2){error.textContent='Введите название';return;}
        save.disabled=true;
        try {
          const result=existingId
            ? await api('/signatures/'+encodeURIComponent(existingId)+'/replace', {name:name.value.trim(),signature:canvas.toDataURL('image/png'),confirmation:'ЗАМЕНИТЬ'})
            : await api('/signatures', {name:name.value.trim(),signature:canvas.toDataURL('image/png')});
          dlg.close();await signatures(select);select.value=result.id;
          await showChoicePreview(select,picture);
          toast('✓ Подпись сохранена в библиотеке. Применение к договору подтверждается отдельно.');
        } catch(e) {error.textContent=e.message;save.disabled=false;}
      };
      buttons.append(erase,save);dlg.body.append(name,canvas,buttons,error);
      if(existingId){
        try{
          const old=await api('/signatures/'+encodeURIComponent(existingId)+'/preview',undefined,'GET');
          const image=new Image();image.onload=()=>{ctx.clearRect(0,0,800,260);ctx.drawImage(image,0,0,800,260);distance=80};
          image.onerror=()=>{error.textContent='Не удалось загрузить старую подпись'};
          image.src=old.image;
        }catch(e){error.textContent=e.message}
      }
    }
    async function showChoicePreview(select,picture) {
      picture.hidden=true;
      if(!select.value)return;
      const r=await api('/signatures/'+encodeURIComponent(select.value)+'/preview',undefined,'GET');
      picture.src=r.image;picture.hidden=false;
    }
    async function applySignature(signatureId) {
      if(!signatureId)throw Error('Сначала выберите или создайте подпись');
      if(bridge.isSignatureDirty())throw Error('Текст после подписания изменён: сначала создайте новую версию.');
      let id=bridge.getPublishedId();
      const status=bridge.getContractStatus();
      if(['complete','demo_complete'].includes(status))throw Error('Договор уже завершён — менять подписи нельзя.');
      if(!id || !['employee_signed','demo_signed','complete','demo_complete'].includes(status)) {
        if(id&&status!=='draft')throw Error('Ссылка уже отправлена: для завершения дождитесь подписи сотрудника.');
        id=await bridge.saveDraft();
      }
      if(!id)throw Error('Не удалось сохранить договор. Проверьте выбранного клиента и его ФИО в разделе «Удалённый просмотр и подпись».');
      if (!(await confirmInStudio({
        title: 'Подтверждение подписи',
        message: 'Поставить выбранную подпись работодателя в этот договор?',
        signatureName: document.querySelector('.dse-modal select[aria-label="Выбор сохранённой подписи"]')?.selectedOptions?.[0]?.textContent || '',
        action: 'Поставить подпись'
      }))) return;
      const result=await api('/contracts/'+encodeURIComponent(id)+'/apply',{signatureId,confirmation:true});
      toast(result.status==='complete'||result.status==='demo_complete' ? '✓ Обе подписи в документе · COMPLETE' : '✓ Моя подпись появилась в исходном редакторе');
      updateButtons();
      // The server transaction is already committed. Refresh the inline preview
      // asynchronously so a preview problem cannot leave the modal spinning.
      void (async()=>{
        try{
          await bridge.inlineSignature(id,'employer');
          if(result.status==='complete'||result.status==='demo_complete')await bridge.showPdf(id,true);
          await bridge.refresh();
        }catch(e){
          toast('Подпись сохранена, но предпросмотр не обновился: '+e.message);
        }
      })();
    }
    async function deleteSavedSignature(select,picture,error){
      if(!select.value){error.textContent='Сначала выберите подпись';return}
      const chosen=select.selectedOptions[0]?.textContent || 'Выбранная подпись';
      const dlg=dialog('Удалить сохранённую подпись?');
      dlg.body.append(text('p',chosen+' будет удалена только из библиотеки. Уже подписанные документы не изменятся.'));
      const label=text('label','Для подтверждения введите УДАЛИТЬ');
      const field=document.createElement('input');field.setAttribute('aria-label','Подтверждение удаления');field.autocomplete='off';
      const buttons=document.createElement('div');buttons.className='dse-actions';
      const cancel=text('button','Отмена');cancel.onclick=()=>dlg.close();
      const erase=text('button','Удалить подпись');erase.className='dse-danger';
      const feedback=text('p','');feedback.className='dse-error';
      erase.onclick=async()=>{
        if(field.value.trim()!=='УДАЛИТЬ'){feedback.textContent='Введите УДАЛИТЬ';return}
        erase.disabled=true;
        try{
          await api('/signatures/'+encodeURIComponent(select.value),{confirmation:'УДАЛИТЬ'},'DELETE');
          dlg.close();await signatures(select);picture.hidden=true;error.textContent='';
          toast('✓ Подпись удалена из библиотеки. Применённые ранее подписи не изменены.');
        }catch(e){feedback.textContent=e.message;erase.disabled=false}
      };
      buttons.append(cancel,erase);dlg.body.append(label,field,buttons,feedback);
    }
    async function clearDraftSignature(error){
      const id=bridge.getDraftId();
      if(!id){error.textContent='Подпись можно убрать только из текущего черновика. Для готового документа создайте новую версию.';return}
      if(bridge.getPublishedId()){
        error.textContent='Подписанный/отправленный документ неизменяем. Создайте новую версию.';return;
      }
      if (!(await confirmInStudio({
        title: 'Убрать подпись из черновика?',
        message: 'Подпись будет удалена только из текущего черновика. В библиотеке она сохранится.',
        action: 'Убрать подпись', danger: true
      }))) return;
      try{
        await api('/contracts/'+encodeURIComponent(id)+'/stamp',{confirmation:'УДАЛИТЬ'},'DELETE');
        const slot=document.querySelector('.docstack .signatures > div:first-child .sig-space');
        slot?.replaceChildren();
        toast('✓ Подпись удалена из текущего черновика. В библиотеке она осталась.');
        error.textContent='';
        bridge.signatureStatus();
      }catch(e){error.textContent=e.message}
    }
    async function openPanel() {
      try {await authorized();} catch(e) {toast(e.message);return;}
      const dlg=dialog('Моя подпись / подпись компании');
      dlg.body.append(text('p','Выберите подпись конкретного сотрудника компании или нарисуйте новую. Подписи применяются только после подтверждения.'));
      const select=document.createElement('select');select.setAttribute('aria-label','Выбор сохранённой подписи');
      const picture=document.createElement('img');picture.className='dse-image-preview';picture.alt='Предпросмотр подписи';picture.hidden=true;
      const actions=document.createElement('div');actions.className='dse-manage-grid';
      const create=text('button','+ Создать');create.type='button';
      const edit=text('button','✎ Изменить');edit.type='button';
      const remove=text('button','Удалить');remove.type='button';remove.className='dse-danger';
      const apply=text('button','Поставить в договор');apply.type='button';apply.className='dse-primary dse-apply';
      const clear=text('button','Убрать из черновика');clear.type='button';
      const revision=text('button','Новая версия для замены');revision.type='button';revision.className='dse-primary';
      const error=text('p','');error.className='dse-error';
      const isCompleted=['complete','demo_complete'].includes(bridge.getContractStatus());
      const hasPublished=!!bridge.getPublishedId();
      apply.hidden=isCompleted;
      revision.hidden=!isCompleted;
      clear.hidden=hasPublished;
      select.onchange=()=>showChoicePreview(select,picture).catch(e=>error.textContent=e.message);
      create.onclick=()=>void saveNewSignature(select,picture);
      edit.onclick=()=>{if(!select.value){error.textContent='Выберите подпись';return}void saveNewSignature(select,picture,select.value)};
      remove.onclick=()=>void deleteSavedSignature(select,picture,error);
      apply.onclick=async()=>{apply.disabled=true;const label=apply.textContent;apply.textContent='Ставлю подпись…';try{await applySignature(select.value);dlg.close()}catch(e){error.textContent=e.message}finally{apply.disabled=false;apply.textContent=label}};
      clear.onclick=()=>void clearDraftSignature(error);
      revision.onclick=()=>{dlg.close();const btn=document.getElementById('dsNewDraft');if(btn){btn.hidden=false;btn.click()}else toast('Создайте новую версию договора для повторного подписания.')};
      actions.append(create,edit,remove);
      const applyRow=document.createElement('div');applyRow.className='dse-apply-row';applyRow.append(apply,clear,revision);
      dlg.body.append(select,picture,actions,applyRow,error);
      if(isCompleted)dlg.body.append(text('p','✓ Договор уже завершён. Исходный PDF остаётся неизменным. Для новой подписи нужна новая версия и повторное подписание.'));
      try {await signatures(select);} catch(e){error.textContent=e.message;}
    }
    async function checkCompleted() {
      const id=bridge.getPublishedId();
      if(!id)throw Error('Сперва подготовьте договор и получите две подписи');
      if(bridge.isSignatureDirty())throw Error('После подписи текст изменён. Нужна новая версия и повторная подпись.');
      // Local single-user mode has no password prompt.
      const person=bridge.getPersonId();
      const response=await bridge.request('/person/'+encodeURIComponent(person),undefined,'GET');
      const c=(response.contracts||[]).find(v=>v.id===id);
      if(!c||!['complete','demo_complete'].includes(c.status))throw Error('Документ ещё не подписан обеими сторонами');
      await bridge.showPdf(id,true);
      find('#dseSummary',box).textContent=c.status==='demo_complete' ? '✓ DEMO COMPLETE · Тестовый договор' : '✓ COMPLETE · Договор завершён';
      find('#dsePrint',box).hidden=false;
      toast('✓ COMPLETE. Подписи в редакторе. Нажмите PDF, чтобы экспортировать итоговый документ.');
      updateButtons();
    }
    function updateButtons() {
      const id=bridge.getPublishedId(),status=bridge.getContractStatus();
      const done=!bridge.isSignatureDirty()&&['complete','demo_complete'].includes(status);
      find('#dseFinish',box).disabled=!id||bridge.isSignatureDirty();
      find('#dsePrint',box).hidden=!done;
      if(done)find('#dseSummary',box).textContent='✓ COMPLETE · Обе подписи получены';
      else if(['employee_signed','demo_signed'].includes(status))find('#dseSummary',box).textContent='✓ Сотрудник подписал · добавьте подпись работодателя';
    }
    find('#dseOpen',box).onclick=()=>void openPanel();
    find('#dseFinish',box).onclick=()=>void checkCompleted().catch(e=>toast(e.message));
    find('#dsePrint',box).onclick=()=>void bridge.openCompletedPdf(bridge.getPublishedId()).catch(e=>toast(e.message));
    window.addEventListener('docscan:signing:state',updateButtons);
    updateButtons();
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',start,{once:true});
  else start();
})();
