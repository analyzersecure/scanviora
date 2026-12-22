/* Scanviora AI Remote Signing — public/mobile browser. No local storage, analytics or trackers. */
(()=>{
'use strict';
const $=(id)=>document.getElementById(id);
const BASE=location.origin;
const token=(new URLSearchParams(location.hash.replace(/^#/,''))).get('token')??'';
let info=null, pdfUrl=null,dirty=false,painting=false,previous=null;
const tr=source=>window.ScanvioraI18n?.t(source)||source;
const uiDate=value=>new Date(value).toLocaleString(({cs:'cs-CZ',ru:'ru-RU',en:'en-US'})[window.ScanvioraI18n?.language||'en']);
function validToken(value){
 if(/^[A-Za-z0-9_-]{35,100}$/.test(value))return true;
 if(typeof value!=='string'||value.length<40||value.length>1200)return false;
 const separator=value.lastIndexOf('.');
 if(separator<1)return false;
 const payload=value.slice(0,separator),signature=value.slice(separator+1);
 return /^[A-Za-z0-9_-]{20,1000}$/.test(payload)&&/^[A-Za-z0-9_-]{43}$/.test(signature);
}
function refreshGuestUi(){if(!info)return; $('modeTag').textContent=tr(info.mode==='sign'?'Просмотр и подпись':'Только просмотр');$('expiresAt').textContent=uiDate(info.expiresAt);if(!(!$('signedAt').textContent)&&info.signedAt)$('signedAt').textContent=tr('Дата:')+' '+uiDate(info.signedAt);if(info.testMode===true)$('submitSignature').textContent=tr('ТЕСТ: отправить подпись');}
window.addEventListener('scanviora:i18n-updated',refreshGuestUi);
const canvas=$('signatureCanvas'),ctx=canvas.getContext('2d');
const fail=(reason)=>{$('loading').hidden=false;$('loading').textContent=reason;$('documentPanel').hidden=true};
async function json(path,body){
 const res=await fetch(BASE+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),cache:'no-store',credentials:'omit'});
 const data=await res.json().catch(()=>({error:'Ошибка ответа сервера'}));
 if(!res.ok||!data.success)throw new Error(data.error||'HTTP '+res.status);
 return data;
}
function setError(msg){$('actionError').hidden=!msg;$('actionError').textContent=msg}
function resizeCanvas(){const r=canvas.getBoundingClientRect();if(!r.width||!r.height)return;const ratio=Math.min(window.devicePixelRatio||1,2);canvas.width=Math.floor(r.width*ratio);canvas.height=Math.floor(r.height*ratio);ctx.setTransform(ratio,0,0,ratio,0,0);ctx.lineWidth=2.9;ctx.lineCap='round';ctx.lineJoin='round';ctx.strokeStyle='#14253d';dirty=false;updateSignButton()}
function point(event){const r=canvas.getBoundingClientRect();return{x:event.clientX-r.left,y:event.clientY-r.top}}
canvas.addEventListener('pointerdown',(e)=>{if(!info||info.mode!=='sign')return; e.preventDefault();canvas.setPointerCapture(e.pointerId);painting=true;previous=point(e);ctx.beginPath();ctx.moveTo(previous.x,previous.y);ctx.lineTo(previous.x+.1,previous.y+.1);ctx.stroke();dirty=true;document.querySelector('.signhint').hidden=true;updateSignButton()});
canvas.addEventListener('pointermove',(e)=>{if(!painting)return;e.preventDefault();const next=point(e);ctx.beginPath();ctx.moveTo(previous.x,previous.y);ctx.lineTo(next.x,next.y);ctx.stroke();previous=next});
for(const name of ['pointerup','pointercancel','lostpointercapture'])canvas.addEventListener(name,()=>{painting=false;previous=null});
$('clearSignature').addEventListener('click',()=>{ctx.clearRect(0,0,canvas.width,canvas.height);dirty=false;document.querySelector('.signhint').hidden=false;updateSignButton()});
$('jumpToSignature').addEventListener('click',()=>{$('signingArea').scrollIntoView({behavior:'smooth',block:'start'})});
$('typedName').addEventListener('input',updateSignButton);$('acceptSignature').addEventListener('change',updateSignButton);
function sameName(a,b){return String(a).normalize('NFC').trim().replace(/\s+/g,' ').toLocaleLowerCase()===String(b).normalize('NFC').trim().replace(/\s+/g,' ').toLocaleLowerCase()}
function updateSignButton(){const ok=dirty&&!!info&&sameName($('typedName').value,info.signerName)&&$('acceptSignature').checked;$('submitSignature').disabled=!ok}
function signatureImage(){
 // Normalize high-DPI canvas pixels to a bounded PNG accepted on every device.
 const maxWidth=1200,maxHeight=400;
 const scale=Math.min(1,maxWidth/canvas.width,maxHeight/canvas.height);
 const output=document.createElement('canvas');
 output.width=Math.max(1,Math.floor(canvas.width*scale));
 output.height=Math.max(1,Math.floor(canvas.height*scale));
 const outputContext=output.getContext('2d');
 outputContext.drawImage(canvas,0,0,output.width,output.height);
 return output.toDataURL('image/png');
}
$('submitSignature').addEventListener('click',async()=>{
 if(!dirty||!info||!sameName($('typedName').value,info.signerName)||!$('acceptSignature').checked)return;
 $('submitSignature').disabled=true;setError('');
 try{
   // Browser pixels are temporary: transfer as PNG once, then clear canvas.
   const signature=signatureImage();
   const result=await json('/api/public-signing/sign',{token,signature,accepted:true,typedName:$('typedName').value});
   ctx.clearRect(0,0,canvas.width,canvas.height);dirty=false;
   if(pdfUrl)URL.revokeObjectURL(pdfUrl);
   $('documentPanel').hidden=true;$('completed').hidden=false;
   info.signedAt=result.signedAt;$('signedAt').textContent=tr('Дата:')+' '+uiDate(result.signedAt);
 }catch(e){setError(e.message);updateSignButton()}
});
(async()=>{
 if(!validToken(token)){fail('Ссылка отсутствует или повреждена. Попросите отправителя создать новую.');return}
 try{
  info=await json('/api/public-signing/resolve',{token});
  $('documentTitle').textContent=info.title;$('signerName').textContent=info.signerName;
  $('expiresAt').textContent=uiDate(info.expiresAt);
  $('modeTag').textContent=tr(info.mode==='sign'?'Просмотр и подпись':'Только просмотр');
  $('demoNotice').hidden=info.testMode!==true;
  $('jumpToSignature').hidden=info.mode!=='sign';
  if(info.testMode===true)$('submitSignature').textContent=tr('ТЕСТ: отправить подпись');
  const response=await fetch(BASE+'/api/public-signing/pdf',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({token}),credentials:'omit',cache:'no-store'});
  if(!response.ok)throw new Error('Документ недоступен или срок ссылки истёк');
  const blob=await response.blob();if(blob.type!=='application/pdf')throw new Error('PDF повреждён');
  pdfUrl=URL.createObjectURL(blob);$('pdfFrame').src=pdfUrl;$('openPdf').href=pdfUrl;
  $('loading').hidden=true;$('documentPanel').hidden=false;
  $('signingArea').hidden=info.mode!=='sign';$('previewOnly').hidden=info.mode!=='preview';
  if(info.mode==='sign')resizeCanvas();
 }catch(e){fail(e.message)}
})();
})();
