import { useLanguage } from "../i18n/language";
import { useEffect, useState } from 'react';
import { AlertTriangle, Info, LockKeyhole, Trash2, X } from 'lucide-react';
import { Link } from 'react-router-dom';
import './CascadeDeleteSettings.css';

const API=(import.meta.env.VITE_API_URL ?? "").replace(/\/$/,'');
const PHRASE='УДАЛИТЬ ВСЁ НАВСЕГДА';
type Props={personId:string;name:string;documents:number;scans:number;contracts:number;onDeleted:()=>void};
export default function CascadeDeleteClient({personId,name,documents,scans,contracts,onDeleted}:Props) {
  const { t } = useLanguage();
  const [allowed,setAllowed]=useState(false);
  const [visible,setVisible]=useState(false);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [idInput,setIdInput]=useState('');
  const [phrase,setPhrase]=useState('');
  const [adminKey,setAdminKey]=useState('');
  const [ack,setAck]=useState(false);
  useEffect(()=>{let active=true;
    fetch(`${API}/api/admin/cascade-delete/settings`,{cache:'no-store'})
      .then(r=>r.json()).then(data=>{if(active)setAllowed(Boolean(data.success&&data.enabled));})
      .catch(()=>{});
    return()=>{active=false;};
  },[]);
  const valid=idInput===personId&&phrase===PHRASE&&adminKey.length>=1&&ack;
  const deleteNow=async()=>{
    if(!valid||busy)return;
    setBusy(true);setError('');
    try {
      const res=await fetch(`${API}/api/admin/cascade-delete/person/${encodeURIComponent(personId)}`,{
        method:'DELETE',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({adminKey,confirmation:PHRASE,personIdConfirmation:idInput,acknowledge:true}),
      });
      const data=await res.json();
      if(!res.ok||!data.success)throw new Error(data.error||'Операция не завершена');
      setVisible(false);setAdminKey('');
      if(data.unmanagedContractFiles>0) window.alert(`Карточка удалена из PostgreSQL и локального архива. Внешних/неуправляемых файлов договоров: ${data.unmanagedContractFiles}. Они не удалены автоматически.`);
      onDeleted();
    }catch(e){setError(e instanceof Error?e.message:String(e));}finally{setBusy(false);}
  };
  return <div className="cascade-client-block">
    <div className="cascade-client-intro"><div><strong><Trash2 size={17}/>{t("Полное удаление данных клиента")}</strong>
      <p>{t("Обходит корзину на 7 дней и включает все договоры, документы и сканы, даже архивные.")}</p></div>
      <span title={t("Удаляются связанные записи БД и управляемые локальные файлы. Резервные копии, облачные файлы и сторонние экспорты очищаются отдельно.")}><Info size={18}/></span>
    </div>
    {allowed ? <button className="cascade-client-button" type="button" onClick={()=>{setVisible(true);setError('');}}><Trash2 size={17}/>{t("Удалить карточку навсегда")}</button>
      : <p className="cascade-client-locked"><LockKeyhole size={15}/>{t("Режим выключен. Включите его в")} <Link to="/settings">{t("Настройках → Безопасность и данные")}</Link>.</p>}
    {visible && <div className="cascade-modal-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget&&!busy)setVisible(false);}}>
      <section className="cascade-modal" role="dialog" aria-modal="true" aria-labelledby="cascade-confirm-title">
        <button type="button" className="cascade-modal-close" disabled={busy} onClick={()=>setVisible(false)} aria-label={t("Отмена")}><X size={19}/></button>
        <div className="cascade-modal-icon"><AlertTriangle size={28}/></div>
        <h3 id="cascade-confirm-title">{t("Безвозвратно удалить клиента?")}</h3>
        <p><strong>{name}</strong></p>
        <p className="cascade-modal-id">Person ID: {personId}</p>
        <div className="cascade-modal-stats"><span>{t("Документов:")} <b>{documents}</b></span><span>{t("Сканов:")} <b>{scans}</b></span><span>{t("Договоров:")} <b>{contracts}</b></span></div>
        <p className="cascade-modal-warning">{t("Все договоры, включая архивированные, и связанная история PostgreSQL будут уничтожены сразу. Корзина на 7 дней не используется. Резервные копии и внешние файлы не охватываются.")}</p>
        <label htmlFor="cascade-id">{t("Введите точный ID человека")}</label>
        <input id="cascade-id" value={idInput} onChange={e=>setIdInput(e.target.value)} autoComplete="off" placeholder={personId}/>
        <label htmlFor="cascade-phrase">{t("Введите")} <b>{PHRASE}</b></label>
        <input id="cascade-phrase" value={phrase} onChange={e=>setPhrase(e.target.value)} autoComplete="off"/>
        <label htmlFor="cascade-secret">{t("Административный ключ")}</label>
        <input id="cascade-secret" type="password" autoComplete="off" value={adminKey} onChange={e=>setAdminKey(e.target.value)}/>
        <label className="cascade-ack"><input type="checkbox" checked={ack} onChange={e=>setAck(e.target.checked)}/><span>{t("Подтверждаю, что проверил необходимость хранения договоров и понимаю необратимость.")}</span></label>
        {error && <p className="cascade-settings-error" role="alert">{error}</p>}
        <div className="cascade-modal-actions"><button type="button" disabled={busy} onClick={()=>setVisible(false)}>{t("Отмена")}</button><button type="button" disabled={!valid||busy} onClick={()=>void deleteNow()}><Trash2 size={16}/>{busy?'Удаляется…':'Удалить навсегда'}</button></div>
      </section>
    </div>}
  </div>;
}
