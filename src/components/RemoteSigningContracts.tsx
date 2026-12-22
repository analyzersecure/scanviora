import { useLanguage } from "../i18n/language";
import type { Translate } from "../i18n/language";
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { FileSignature, FileText, RefreshCw, RotateCw, Eye, Clock3, PenLine,
  Trash2, RotateCcw, X, AlertTriangle, Copy, ExternalLink } from 'lucide-react';
import './RemoteSigningContracts.css';

const CONTRACTS_API = '/api/workspace/contracts';
const DRAFTS_API = '/api/workspace/remote-drafts';

type Status = 'draft'|'pending_signature'|'generated'|'employee_signed'|'demo_signed'|'complete'|'demo_complete'|string;
type Contract = {
  id:string;personId?:string;title:string;status:Status;createdAt:string;updatedAt:string;
  mode:'sign'|'preview'|null;expiresAt:string|null;
  sessionState:string|null;viewedAt:string|null;testMode?:boolean;
};
type Deleted = { contractId:string;title:string;status:string;deletedAt:string;sessionRevoked:boolean };
type Group = 'pending'|'draft'|'complete'|'trash';
type Share = {link:string;expiresAt:string;publicHttps:boolean};
type Intent = {kind:'reopen'|'delete'|'restore'|'revoke';id:string;title:string;status:string};
const signedStatuses = new Set(['complete','demo_complete']);
const employeeSigned = new Set(['employee_signed','demo_signed']);
const waitingStatuses = new Set(['pending_signature','generated']);
const fmt=(value:string|null|undefined,locale:string)=>value?new Date(value).toLocaleString(locale):'—';
const dateOf=(item:Contract)=>Date.parse(item.updatedAt||item.createdAt||'')||0;
const label=(c:Contract,t:Translate)=>{
  if(signedStatuses.has(c.status))return t(c.testMode||c.status==='demo_complete'?'Завершён · тест':'Завершён');
  if(employeeSigned.has(c.status))return t('Подписан сотрудником · ждёт работодателя');
  if(c.status==='draft')return t('Черновик · можно редактировать');
  if(c.sessionState==='revoked')return t('Ссылка отозвана · нужно продолжить');
  if(c.expiresAt&&Date.parse(c.expiresAt)<Date.now())return t('Ссылка истекла');
  if(c.status==='generated')return t('Отправлен на просмотр');
  if(c.status==='pending_signature')return t(c.viewedAt?'Клиент посмотрел · ждём подписи':'Ожидает подписи сотрудника');
  return c.status;
};
const statusLabel=(status:string,t:Translate)=>{
  if(signedStatuses.has(status))return t('Завершён');
  if(employeeSigned.has(status))return t('Подписан сотрудником · ждёт работодателя');
  if(status==='draft')return t('Черновик');
  if(status==='generated')return t('Отправлен на просмотр');
  if(status==='pending_signature')return t('Ожидают подписи');
  return status;
};
const groupOf=(c:Contract):Group=>signedStatuses.has(c.status)?'complete':c.status==='draft'?'draft':'pending';

export default function RemoteSigningContracts({personId}:{personId:string}){
  const { t, language } = useLanguage();
  const dateLocale=language==='cs'?'cs-CZ':language==='ru'?'ru-RU':'en-US';
  const navigate=useNavigate();
  const [items,setItems]=useState<Contract[]>([]);
  const [trash,setTrash]=useState<Deleted[]>([]);
  const [selected,setSelected]=useState<Group>('pending');
  const [shown,setShown]=useState(8);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [intent,setIntent]=useState<Intent|null>(null);
  const [share,setShare]=useState<Share|null>(null);
  const request=useCallback(async<T,>(route:string,method:'GET'|'POST'='GET',body?:unknown):Promise<T>=>{
    const r=await fetch(`${CONTRACTS_API}${route}`,{method,cache:'no-store',credentials:'include',
      headers:{'Content-Type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)})});
    const data=await r.json().catch(()=>({success:false,error:'Неверный ответ сервера'}));
    if(!r.ok||!data.success)throw Error(data.error||`HTTP ${r.status}`);
    return data as T;
  },[]);
  const refresh=useCallback(async()=>{
    if(!personId)return;
    try{
      const listResponse=await fetch(CONTRACTS_API+'?personId='+encodeURIComponent(personId),{credentials:'include',cache:'no-store'});
      const listData=await listResponse.json().catch(()=>({}));
      if(!listResponse.ok||listData.success!==true)throw Error(listData.error||listData.code||`HTTP ${listResponse.status}`);
      const contracts:Contract[]=(Array.isArray(listData.contracts)?listData.contracts:[]).map((c:any)=>({
        id:c.id,personId:c.personId,title:c.title||t('Договор'),status:c.status,
        createdAt:String(c.createdAt||''),updatedAt:String(c.updatedAt||''),
        mode:c.mode||null,expiresAt:c.expiresAt||null,sessionState:c.sessionState||null,
        viewedAt:c.viewedAt||null,testMode:c.testMode===true,
      }));
      const draftResponse=await fetch(DRAFTS_API,{credentials:'include',cache:'no-store'});
      const draftData=await draftResponse.json().catch(()=>({}));
      if(draftResponse.ok&&draftData.success===true){
        const seen=new Set(contracts.map(c=>c.id));
        for(const d of (Array.isArray(draftData.drafts)?draftData.drafts:[])){
          if(d.personId!==personId||seen.has(d.contractId))continue;
          contracts.push({id:d.contractId,personId:d.personId,title:d.title||t('Черновик'),status:'draft',
            createdAt:d.updatedAt||'',updatedAt:d.updatedAt||'',mode:null,expiresAt:null,
            sessionState:null,viewedAt:null});
        }
      }
      const trashResponse=await fetch(CONTRACTS_API+'/trash',{credentials:'include',cache:'no-store'});
      const trashData=await trashResponse.json().catch(()=>({}));
      if(!trashResponse.ok||trashData.success!==true)throw Error(trashData.error||trashData.code||`HTTP ${trashResponse.status}`);
      const deleted:Deleted[]=(Array.isArray(trashData.contracts)?trashData.contracts:[])
        .filter((c:any)=>c.personId===personId)
        .map((c:any)=>({contractId:c.contractId,title:c.title||t('Договор'),status:c.status||'draft',deletedAt:c.deletedAt||'',sessionRevoked:true}));
      const draftTrashResponse=await fetch(DRAFTS_API+'/trash',{credentials:'include',cache:'no-store'});
      const draftTrashData=await draftTrashResponse.json().catch(()=>({}));
      if(draftTrashResponse.ok&&draftTrashData.success===true){
        const seenTrash=new Set(deleted.map(c=>c.contractId));
        for(const d of (Array.isArray(draftTrashData.drafts)?draftTrashData.drafts:[])){
          if(d.personId!==personId||seenTrash.has(d.contractId))continue;
          deleted.push({contractId:d.contractId,title:d.title||t('Черновик'),status:'draft',deletedAt:d.deletedAt||'',sessionRevoked:true});
        }
      }
      setItems(contracts);setTrash(deleted);setError('');
    }catch(err){setError(err instanceof Error?t(err.message):t('Не удалось загрузить договоры'))}
  },[personId,t]);
  useEffect(()=>{void refresh();const interval=window.setInterval(()=>{if(document.visibilityState==='visible')void refresh()},5000);
    const focus=()=>void refresh();window.addEventListener('focus',focus);
    const message=(ev:MessageEvent)=>{if(ev.origin===window.location.origin&&ev.data?.type==='docscan:remote-signing:updated')void refresh()};
    window.addEventListener('message',message);
    return()=>{clearInterval(interval);window.removeEventListener('focus',focus);window.removeEventListener('message',message)};
  },[refresh]);
  useEffect(()=>{setShown(8)},[selected,personId]);
  const groups=useMemo(()=>({
    pending:items.filter(c=>groupOf(c)==='pending').sort((a,b)=>dateOf(b)-dateOf(a)),
    draft:items.filter(c=>groupOf(c)==='draft').sort((a,b)=>dateOf(b)-dateOf(a)),
    complete:items.filter(c=>groupOf(c)==='complete').sort((a,b)=>dateOf(b)-dateOf(a)),
  }),[items]);
  const current=selected==='trash'?trash:groups[selected as Exclude<Group,'trash'>];
  const studio=(id:string,isDraft:boolean)=>`/contract-templates?personId=${encodeURIComponent(personId)}&${isDraft?'remoteDraftId':'remoteContractId'}=${encodeURIComponent(id)}`;

  async function pdf(id:string){
    setError('');
    try{
      const res=await fetch(`${CONTRACTS_API}/${encodeURIComponent(id)}/pdf`,{cache:'no-store',credentials:'include'});
      if(!res.ok)throw Error('PDF недоступен');
      const url=URL.createObjectURL(await res.blob());window.open(url,'_blank','noopener');
      window.setTimeout(()=>URL.revokeObjectURL(url),60_000);
    }catch(e){setError(e instanceof Error?t(e.message):t('Ошибка открытия PDF'))}
  }
  async function reissue(id:string){
    setBusy(true);setError('');setShare(null);
    try{
      const data=await request<Share>(`/${encodeURIComponent(id)}/reissue`,'POST');
      setShare(data);await refresh();
    }catch(e){setError(e instanceof Error?t(e.message):t('Не удалось создать ссылку'))}
    finally{setBusy(false)}
  }
  async function confirm(){
    if(!intent)return;
    const action=intent;setBusy(true);setError('');
    try{
      if(action.kind==='reopen'){
        const data=await request<{contractId:string}>(`/${encodeURIComponent(action.id)}/reopen`,'POST',{confirmation:'РЕДАКТИРОВАТЬ'});
        setIntent(null);await refresh();navigate(studio(data.contractId,true));return;
      }
      if(action.kind==='delete'||action.kind==='restore'){
        const draftOperation=action.status==='draft';
        const url=(draftOperation?DRAFTS_API:CONTRACTS_API)+'/'+encodeURIComponent(action.id)+(action.kind==='restore'?'/restore':'');
        const response=await fetch(url,{method:action.kind==='delete'?'DELETE':'POST',credentials:'include',cache:'no-store',
          headers:{'Content-Type':'application/json'},body:JSON.stringify({confirmation:action.kind==='delete'?'\u0423\u0414\u0410\u041b\u0418\u0422\u042c':'\u0412\u041e\u0421\u0421\u0422\u0410\u041d\u041e\u0412\u0418\u0422\u042c'})});
        const data=await response.json().catch(()=>({}));
        if(!response.ok||data.success!==true)throw Error(data.error||data.code||`HTTP ${response.status}`);
      }else if(action.kind==='revoke'){
        await request('/'+encodeURIComponent(action.id)+'/revoke','POST');
      }else{
        throw Error('\u041d\u0435\u043f\u043e\u0434\u0434\u0435\u0440\u0436\u0438\u0432\u0430\u0435\u043c\u0430\u044f \u043e\u043f\u0435\u0440\u0430\u0446\u0438\u044f');
      }
      setIntent(null);await refresh();
    }catch(e){setError(e instanceof Error?t(e.message):t('Действие не выполнено'))}
    finally{setBusy(false)}
  }

  return <section className="rs-person" aria-label={t("Договоры клиента")}>
    <div className="rs-heading">
      <div><FileSignature size={19}/><strong>{t("Договоры клиента")}</strong></div>
      <button type="button" onClick={()=>void refresh()} title={t("Обновить статусы")}><RefreshCw size={16}/>{t("Обновить")}</button>
    </div>
    <p className="rs-muted">{t("Черновики, ожидающие подписи и завершённые договоры. Статус проверяется автоматически.")}</p>
    <div className="rs-groups" role="tablist" aria-label={t("Состояние договоров")}>
      {([
        {id:'pending',name:'Awaiting signature',count:groups.pending.length},
        {id:'draft',name:'Drafts',count:groups.draft.length},
        {id:'complete',name:'Completed',count:groups.complete.length},
        {id:'trash',name:'Trash',count:trash.length},
      ] as Array<{id:Group;name:string;count:number}>).map(g=><button type="button" role="tab"
        aria-selected={selected===g.id} className={selected===g.id?'rs-group active':'rs-group'}
        key={g.id} onClick={()=>setSelected(g.id)}>{t(g.name)} <span>{g.count}</span></button>)}
    </div>
    {current.length===0&&!error&&<div className="rs-empty"><Clock3 size={18}/>{t(selected==='pending'?'Нет договоров на подпись':selected==='draft'?'Черновиков нет':selected==='complete'?'Завершённых договоров нет':'Корзина пуста')}</div>}
    <div className="rs-list">
      {selected==='trash'?trash.slice(0,shown).map(c=><div className="rs-item" key={c.contractId}>
        <div className="rs-main"><Trash2 size={18}/><div><strong>{c.title}</strong><small>{t("Удалён")} {fmt(c.deletedAt,dateLocale)}{t("· исходный статус:")} {statusLabel(c.status,t)}</small></div></div>
        <div className="rs-actions"><button type="button" disabled={busy} onClick={()=>setIntent({kind:'restore',id:c.contractId,title:c.title,status:c.status})}><RotateCcw size={14}/>{t("Восстановить")}</button></div>
      </div>):(current as Contract[]).slice(0,shown).map(c=><div className="rs-item" key={c.id}>
        <div className="rs-main"><FileText size={19}/><div><strong>{c.title}</strong>
          <small className={groupOf(c)==='complete'?'rs-tag rs-tag--complete':'rs-tag'}>{label(c,t)}</small>
          <small>{t("Обновлён")} {fmt(c.updatedAt,dateLocale)}</small>
          {c.testMode&&<small className="rs-demo-badge">{t("TEST ONLY · не для реального подписания")}</small>}
        </div></div>
        <div className="rs-actions">
          {c.status==='draft'&&<Link to={studio(c.id,true)}><PenLine size={14}/>{t("Продолжить в Studio")}</Link>}
          {waitingStatuses.has(c.status)&&<button type="button" disabled={busy} onClick={()=>setIntent({kind:'reopen',id:c.id,title:c.title,status:c.status})}><PenLine size={14}/>{t("Продолжить редактирование")}</button>}
          {employeeSigned.has(c.status)&&<Link to={studio(c.id,false)}><PenLine size={14}/>{t("Добавить подпись работодателя")}</Link>}
          {c.status!=='draft'&&<button type="button" onClick={()=>void pdf(c.id)}><Eye size={14}/> PDF</button>}
          {waitingStatuses.has(c.status)&&<>
            <button type="button" disabled={busy} onClick={()=>void reissue(c.id)}><RotateCw size={14}/>{t("Новая ссылка")}</button>
            {c.sessionState!=='revoked'&&<button type="button" disabled={busy} onClick={()=>setIntent({kind:'revoke',id:c.id,title:c.title,status:c.status})}>{t("Отозвать")}</button>}
          </>}
          <button type="button" className="rs-delete" disabled={busy} onClick={()=>setIntent({kind:'delete',id:c.id,title:c.title,status:c.status})}><Trash2 size={14}/>{t("Удалить")}</button>
        </div>
      </div>)}
    </div>
    {current.length>shown&&<button type="button" className="rs-more" onClick={()=>setShown(n=>n+8)}>{t("Показать ещё 8 · осталось")} {current.length-shown}</button>}
    {share&&<div className="rs-share"><strong>{t("Ссылка обновлена")}</strong><p>{t("Предыдущая ссылка недействительна.")}</p>
      <button type="button" onClick={()=>void navigator.clipboard.writeText(share.link)}><Copy size={14}/>{t("Скопировать")}</button>
      <a href={share.link} target="_blank" rel="noreferrer"><ExternalLink size={14}/>{t("Открыть")}</a>
      {!share.publicHttps&&<small>{t("Для удалённого просмотра нужен HTTPS.")}</small>}
    </div>}
    {error&&<p className="rs-error" role="alert">{t(error)}</p>}
    {intent&&<div className="rs-backdrop" role="presentation" onMouseDown={e=>{if(e.target===e.currentTarget&&!busy)setIntent(null)}}>
      <section className="rs-dialog" role="dialog" aria-modal="true" aria-labelledby="rs-dialog-title">
        <div className="rs-dialog-head"><AlertTriangle size={23}/><h3 id="rs-dialog-title">{t(intent.kind==='reopen'?'Продолжить редактирование?':intent.kind==='delete'?'Удалить договор?':intent.kind==='restore'?'Восстановить договор?':'Отозвать ссылку?')}</h3><button type="button" aria-label={t("Закрыть")} disabled={busy} onClick={()=>setIntent(null)}><X size={18}/></button></div>
        <p className="rs-dialog-contract">{intent.title}</p>
        <p>{t(intent.kind==='reopen'?'Старая ссылка перестанет работать. Тот же договор откроется в Studio для исправления. После правок понадобится новая ссылка и повторное подписание.':
          intent.kind==='delete'?'Договор исчезнет из активного списка и окажется в корзине. Уже подписанный PDF останется неизменным в архиве до отдельного подтверждённого удаления.':
          intent.kind==='restore'?'Договор снова появится в списке. Ранее отозванная ссылка не восстановится.':
          'Клиент больше не сможет открыть эту ссылку. Содержание договора не изменится.')}</p>
        <div className="rs-dialog-actions"><button type="button" disabled={busy} onClick={()=>setIntent(null)}>{t("Отмена")}</button>
          <button type="button" disabled={busy} className={intent.kind==='delete'?'danger':'primary'} onClick={()=>void confirm()}>{t(busy?'Выполняем...':intent.kind==='reopen'?'Открыть редактор':intent.kind==='delete'?'В корзину':intent.kind==='restore'?'Восстановить':'Отозвать')}</button>
        </div>
      </section>
    </div>}
  </section>;
}
