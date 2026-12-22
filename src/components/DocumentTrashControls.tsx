import { useLanguage } from "../i18n/language";
import { documentTypeLabel } from "../i18n/documentLabels";
import {useCallback,useEffect,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {ArchiveRestore,Trash2,RotateCcw,X} from 'lucide-react';
import './DocumentTrashControls.css';

const API=(import.meta.env.VITE_API_URL ?? "").replace(/\/$/,'');
type ArchivedDocument={id:string;documentType:string;documentNumber:string;deletedAt:string;scans:number};
type ArchivedScan={id:string;personDocumentId:string|null;fileName:string;deletedAt:string};
export type TrashData={documents:ArchivedDocument[];scans:ArchivedScan[]};
export async function readDocumentTrash(personId:string):Promise<TrashData>{
  const r=await fetch(`${API}/api/workspace/people/${encodeURIComponent(personId)}/document-trash`,{credentials:'include',cache:'no-store'});
  const j=await r.json();
  if(!r.ok||!j.success)throw Error(j.error||'Не удалось загрузить корзину');
  return {documents:j.documents||[],scans:j.scans||[]};
}
async function change(personId:string,kind:'documents'|'scans',id:string,action:'archive'|'restore'){
  const base=`${API}/api/workspace/people/${encodeURIComponent(personId)}/${kind}/${encodeURIComponent(id)}`;
  const r=await fetch(action==='restore'?`${base}/restore`:base,{
    method:action==='restore'?'POST':'DELETE',credentials:'include',
    headers:{'Content-Type':'application/json'},
    body:JSON.stringify({confirmation:action==='archive'?'\u0423\u0414\u0410\u041b\u0418\u0422\u042c':'\u0412\u041e\u0421\u0421\u0422\u0410\u041d\u041e\u0412\u0418\u0422\u042c'})});
  const j=await r.json().catch(()=>({}));
  if(!r.ok||!j.success)throw Error(j.code||j.error||`HTTP ${r.status}`);
}

export function ArchiveDocumentButton({personId,id,kind,onChanged}:{personId:string;id:string;kind:'documents'|'scans';onChanged:()=>Promise<void>|void}){
  const { t } = useLanguage();
  const [opened,setOpened]=useState(false);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const noRef=useRef<HTMLButtonElement>(null);
  const originalFocus=useRef<HTMLElement|null>(null);
  useEffect(()=>{
    if(!opened)return;
    originalFocus.current=document.activeElement instanceof HTMLElement?document.activeElement:null;
    noRef.current?.focus();
    const onKey=(e:KeyboardEvent)=>{
      if(e.key==='Escape'&&!busy){e.preventDefault();setOpened(false)}
      if(e.key==='Tab'){
        const dlg=document.querySelector<HTMLElement>('[data-docscan-delete-dialog]');
        if(!dlg)return;
        const buttons=Array.from(dlg.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'));
        if(!buttons.length)return;
        const first=buttons[0],last=buttons[buttons.length-1];
        if(e.shiftKey&&document.activeElement===first){e.preventDefault();last.focus()}
        else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus()}
      }
    };
    document.addEventListener('keydown',onKey);
    return ()=>{document.removeEventListener('keydown',onKey);originalFocus.current?.focus()};
  },[opened,busy]);
  async function archive(){
    if(busy)return;
    setBusy(true);setError('');
    try{await change(personId,kind,id,'archive');setOpened(false);await onChanged()}
    catch(e){setError(e instanceof Error?t(e.message):t('Ошибка удаления'))}
    finally{setBusy(false)}
  }
  return <span className="dtrash-inline">
    <button type="button" className="dtrash-danger" disabled={busy} onClick={()=>{setError('');setOpened(true)}}><Trash2 size={14}/>{t("Удалить")}</button>
    {error&&!opened&&<small role="alert">{error}</small>}
    {opened&&createPortal(<div className="dtrash-modal-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget&&!busy)setOpened(false)}}>
      <div className="dtrash-modal" role="alertdialog" aria-modal="true" aria-labelledby="dtrash-title" aria-describedby="dtrash-description" data-docscan-delete-dialog>
        <button type="button" className="dtrash-modal-close" aria-label={t("Закрыть")} disabled={busy} onClick={()=>setOpened(false)}><X size={18}/></button>
        <span className="dtrash-modal-icon"><Trash2 size={21}/></span>
        <h3 id="dtrash-title">{t("Удалить")} {t(kind==='documents'?'документ':'скан')}?</h3>
        <p id="dtrash-description">{t(kind==='documents'?'Документ и все его сканы исчезнут из активной карточки клиента.':'Выбранный скан исчезнет из активной карточки клиента.')}{t("Договоры, их связи и подписанные версии, исходные фотографии и JSON останутся сохранёнными. Элемент можно восстановить из корзины.")}</p>
        {error&&<p role="alert" className="dtrash-error">{error}</p>}
        <div className="dtrash-modal-actions">
          <button type="button" className="dtrash-cancel" ref={noRef} disabled={busy} onClick={()=>setOpened(false)}>{t("Отмена")}</button>
          <button type="button" className="dtrash-confirm" disabled={busy} onClick={()=>void archive()}>{t(busy?'Удаление…':'Да, удалить')}</button>
        </div>
      </div>
    </div>,document.body)}
  </span>;
}

export default function DocumentTrashPanel({personId,onChanged}:{personId:string;onChanged:()=>Promise<void>|void}){
  const { t } = useLanguage();
  const [open,setOpen]=useState(false);
  const [data,setData]=useState<TrashData>({documents:[],scans:[]});
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const load=useCallback(async()=>setData(await readDocumentTrash(personId)),[personId]);
  useEffect(()=>{if(open)void load().catch(e=>setError(String(e)))},[open,load]);
  async function restore(kind:'documents'|'scans',id:string){
    if(busy)return;setBusy(true);setError('');
    try{await change(personId,kind,id,'restore');await load();await onChanged()}
    catch(e){setError(e instanceof Error?t(e.message):t('Ошибка восстановления'))}
    finally{setBusy(false)}
  }
  return <section className="dtrash-panel">
    <button type="button" onClick={()=>setOpen(v=>!v)}><ArchiveRestore size={17}/>{t(open?'Скрыть корзину':'Корзина документов')}</button>
    {open&&<div className="dtrash-content"><p>{t("Скрытые документы, сканы и оригиналы хранятся в базе и архиве. Подписанные договоры не меняются.")}</p>
      {error&&<p role="alert" className="dtrash-error">{error}</p>}
      {!data.documents.length&&!data.scans.length&&<p>{t("Корзина пуста")}</p>}
      {data.documents.map(x=><div className="dtrash-item" key={'doc'+x.id}><span>{documentTypeLabel(x.documentType,t)} · {x.documentNumber||x.id}{t("· сканов")} {x.scans}</span>
        <button type="button" disabled={busy} onClick={()=>void restore('documents',x.id)}><RotateCcw size={15}/>{t("Восстановить")}</button></div>)}
      {data.scans.map(x=><div className="dtrash-item" key={'scan'+x.id}><span>{x.fileName}</span>
        <button type="button" disabled={busy} onClick={()=>void restore('scans',x.id)}><RotateCcw size={15}/>{t("Восстановить")}</button></div>)}
    </div>}
  </section>;
}
