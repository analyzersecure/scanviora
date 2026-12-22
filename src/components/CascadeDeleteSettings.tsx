import { useLanguage } from "../i18n/language";
import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, Info, LockKeyhole, RefreshCw, ShieldAlert, ShieldCheck } from 'lucide-react';
import './CascadeDeleteSettings.css';

const API=(import.meta.env.VITE_API_URL ?? "").replace(/\/$/,'');
type State={success:boolean;configured:boolean;enabled:boolean;enabledUntil:string|null;error?:string};
export default function CascadeDeleteSettings() {
  const { t } = useLanguage();
  const [state,setState]=useState<State|null>(null);
  const [key,setKey]=useState('');
  const [working,setWorking]=useState(false);
  const [error,setError]=useState('');
  const [notice,setNotice]=useState('');
  const refresh=useCallback(async()=>{
    const res=await fetch(`${API}/api/admin/cascade-delete/settings`,{cache:'no-store'});
    const data=await res.json() as State;
    if(!res.ok||!data.success) throw new Error(data.error||'Невозможно получить настройки');
    setState(data);
  },[]);
  useEffect(()=>{let active=true;refresh().catch(e=>{if(active)setError(e instanceof Error?e.message:String(e));});return()=>{active=false;};},[refresh]);
  const change=async(enabled:boolean)=>{
    if(!key){setError('Укажите локальный административный ключ из .env');return;}
    setWorking(true);setError('');setNotice('');
    try {
      const res=await fetch(`${API}/api/admin/cascade-delete/settings`,{
        method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({adminKey:key,enabled}),
      });
      const result=await res.json();
      if(!res.ok||!result.success)throw new Error(result.error||'Не удалось изменить настройку');
      setKey('');await refresh();
      setNotice(enabled?'Расширенное удаление разрешено на 15 минут.':'Расширенное удаление отключено.');
    }catch(e){setError(e instanceof Error?e.message:String(e));}finally{setWorking(false);}
  };
  return <section className="cascade-settings-card" aria-label="Каскадное удаление клиентов">
    <div className="cascade-settings-head">
      <div className="cascade-settings-icon"><ShieldAlert size={23}/></div>
      <div className="cascade-settings-headline"><span>{t("РАСШИРЕННЫЕ ДЕЙСТВИЯ · БЕЗОПАСНОСТЬ")}</span>
        <h3>{t("Полное каскадное удаление клиентов")}</h3>
        <p>{t("По умолчанию выключено. При включении в карточке клиента появляется кнопка безвозвратного удаления.")}</p>
      </div>
      <span className="cascade-settings-info" tabIndex={0} aria-label="Что удаляется" title="Удаляются Person, PersonDocument, Scan, Contract (включая архивные и ожидающие подписи), сканы и принадлежащие записи локального хранилища. Внешние экспорты, Google Drive, резервные копии, системные журналы и файлы за пределами управляемого каталога не затрагиваются."><Info size={19}/></span>
    </div>
    <div className="cascade-settings-row">
      <div><strong>{state?.enabled?'Разрешено на ограниченное время':'Запрещено'}</strong>
        <small>{state?.enabled && state.enabledUntil?`До ${new Date(state.enabledUntil).toLocaleTimeString()}`:'Каскадное удаление не доступно из карточек.'}</small></div>
      <span className={`cascade-settings-switch ${state?.enabled?'on':''}`} aria-hidden="true"><span/></span>
    </div>
    {!state?.configured && <p className="cascade-settings-warning"><AlertTriangle size={16}/>{t("В `.env` отсутствует `DOC_SCAN_PURGE_ADMIN_KEY` (не менее 20 символов). Пока ключ не задан, режим недоступен.")}</p>}
    <label className="cascade-settings-label" htmlFor="cascade-admin-key"><LockKeyhole size={15}/>{t("Административный ключ (из локального `.env`)")}</label>
    <input id="cascade-admin-key" type="password" autoComplete="off" value={key} onChange={e=>setKey(e.target.value)} placeholder="Введите административный ключ" disabled={working||!state?.configured}/>
    <div className="cascade-settings-actions">
      <button type="button" onClick={()=>void change(!state?.enabled)} disabled={working||!state?.configured||!key} className={state?.enabled?'cascade-disable':'cascade-enable'}>
        {state?.enabled?<><ShieldCheck size={16}/>{t("Отключить режим")}</>:<><ShieldAlert size={16}/>{t("Разрешить на 15 минут")}</>}
      </button>
      <button type="button" className="cascade-refresh" title={t("Обновить состояние")} onClick={()=>void refresh().catch(e=>setError(String(e)))}><RefreshCw size={17}/></button>
    </div>
    {error && <p className="cascade-settings-error" role="alert">{error}</p>}
    {notice && <p className="cascade-settings-success" role="status">{notice}</p>}
    <p className="cascade-settings-footnote"><Info size={16}/>{t("Это локальный административный режим, а не полноценная система ролей. После перезапуска backend выключается. Архивные/напечатанные договоры могут требовать законного хранения — проверь разрешение на удаление до подтверждения. Резервные и внешние копии отдельно.")}</p>
  </section>;
}
