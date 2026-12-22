import { useLanguage } from "../i18n/language";
import { useCallback, useEffect, useState } from 'react';
import { ArchiveRestore, AlertTriangle, Check, Clock3, RotateCcw, Trash2, X } from 'lucide-react';
import './PersonTrashManager.css';

const API = ''; // Same-origin Vite proxy forwards /api and browser cookies.
type TrashEntry = {
  personId: string;
  displayName: string;
  deletedAt: string;
  expiresAt: string;
  documents: number;
  scans: number;
  contracts?: number;
  legalHold?: boolean;
  state: 'active' | 'blocked' | 'purging';
  canRestore: boolean;
};
type Props = {
  personId: string;
  fullName: string;
  contractsCount: number;
  archived?: boolean;
  onDeleted?: () => void;
};

async function postJson(endpoint: string, confirmation: string) {
  const response = await fetch(API + endpoint, {
    credentials: 'include',
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ confirmation }),
  });
  const data: { success?: boolean; error?: string } = await response.json();
  if (!response.ok || !data.success) throw new Error(data.error || `HTTP ${response.status}`);
  return data;
}

export default function PersonTrashManager({ personId, fullName, contractsCount, archived = false, onDeleted }: Props) {
  const { t } = useLanguage();
  const [dialog, setDialog] = useState<'delete' | 'trash' | 'restore' | null>(null);
  const [confirmation, setConfirmation] = useState('');
  const [pendingRestore, setPendingRestore] = useState<TrashEntry | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [items, setItems] = useState<TrashEntry[]>([]);
  const [busy, setBusy] = useState(false);
  const [loadingTrash, setLoadingTrash] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [refresh, setRefresh] = useState(0);
  const close = useCallback(() => {
    if (busy) return;
    setDialog(null);
    setConfirmation('');
    setPendingRestore(null);
    setError('');
  }, [busy]);

  useEffect(() => {
    if (!dialog) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [dialog, close]);

  useEffect(() => {
    if (dialog !== 'trash') return;
    const controller = new AbortController();
    setLoadingTrash(true);
    setError('');
    fetch(API + '/api/workspace/people-trash', { credentials: 'include', cache: 'no-store', signal: controller.signal })
      .then(async r => {
        const j = await r.json();
        if (!r.ok || !j.success || !Array.isArray(j.entries)) throw new Error(j.error || t('Unable to open trash'));
        return j.entries as TrashEntry[];
      })
      .then(setItems)
      .catch(e => { if (!controller.signal.aborted) setError(e instanceof Error ? e.message : t('Loading failed')); })
      .finally(() => { if (!controller.signal.aborted) setLoadingTrash(false); });
    return () => controller.abort();
  }, [dialog, refresh, t]);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  async function sendToTrash() {
    setBusy(true); setError('');
    try {
      await postJson('/api/workspace/people-trash/' + encodeURIComponent(personId), confirmation);
      setDialog(null); setConfirmation('');
      onDeleted?.();
    } catch (e) { setError(e instanceof Error ? t(e.message) : t('Unable to delete the person card')); }
    finally { setBusy(false); }
  }
  async function restore() {
    if (!pendingRestore) return;
    setBusy(true); setError('');
    try {
      const id = pendingRestore.personId;
      await postJson('/api/workspace/people-trash/' + encodeURIComponent(id) + '/restore', 'ВОССТАНОВИТЬ');
      setDialog('trash'); setPendingRestore(null); setConfirmation('');
      setSuccess(t('Person card restored.')); setRefresh(v => v + 1);
      if (id === personId && archived) window.location.reload();
    } catch (e) { setError(e instanceof Error ? t(e.message) : t('Unable to restore the person card')); }
    finally { setBusy(false); }
  }

  function timeLeft(iso: string) {
    const ms = Date.parse(iso) - now;
    if (ms <= 0) return t('Expired');
    const days = Math.floor(ms / 86400000);
    const hours = Math.ceil((ms % 86400000) / 3600000);
    return days ? `${days} ${t('d.')} ${hours} ${t('h.')}` : `${hours} ${t('h.')}`;
  }
  return <>
    <div className="ptm-toolbar">
      <div className="ptm-toolbar-label"><Clock3 size={16} />{t("Корзина хранит удалённые карточки 7 дней")}</div>
      <div className="ptm-actions">
        <button type="button" className="ptm-button" onClick={() => { setDialog('trash'); setSuccess(''); }}>
          <ArchiveRestore size={16}/>{t("Открыть корзину")}
        </button>
        {!archived && <button type="button" className="ptm-button ptm-button-danger" onClick={() => { setDialog('delete'); setConfirmation(''); setError(''); }}>
          <Trash2 size={16}/>{t("Удалить карточку")}
        </button>}
      </div>
    </div>

    {dialog && <div className="ptm-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) close(); }}>
      <section className="ptm-dialog" role="dialog" aria-modal="true" aria-labelledby="ptm-title">
        <div className="ptm-dialog-top">
          <div className="ptm-dialog-symbol">{dialog === 'delete' ? <Trash2 size={23}/> : dialog === 'trash' ? <ArchiveRestore size={23}/> : <RotateCcw size={23}/>}</div>
          <div><h2 id="ptm-title">{dialog === 'delete' ? t('Delete person card?') : dialog === 'trash' ? t('Temporary archive of people') : t('Restore person card?')}</h2>
            <p>{dialog === 'trash' ? t('Restoration is available for 7 days') : dialog === 'restore' ? pendingRestore?.displayName : fullName}</p></div>
          <button type="button" className="ptm-close" onClick={close} aria-label={t("Закрыть")}><X size={20}/></button>
        </div>

        {dialog === 'delete' && <div className="ptm-content">
          <div className="ptm-alert"><AlertTriangle size={20}/><span>{t("Карточка, документы, сканы и договоры исчезнут из активных разделов. В течение 7 дней их можно восстановить вместе. Если договоры требуют хранения, после этого срока данные останутся в защищённом архиве, без автоматического уничтожения подписанных PDF.")}
          </span></div>
          {contractsCount > 0 && <div className="ptm-blocked">{t("Связанные договоры (")}{contractsCount}{t(") будут скрыты вместе с карточкой, но останутся сохранёнными. Ссылки на неподписанные документы станут недоступны на время нахождения карточки в корзине.")}</div>}
          <label htmlFor="ptm-confirm">{t("Для подтверждения введи")} <b>УДАЛИТЬ</b></label>
          <input id="ptm-confirm" autoFocus value={confirmation} placeholder="УДАЛИТЬ" onChange={e => setConfirmation(e.target.value)}/>
          {error && <p className="ptm-error" role="alert">{t(error)}</p>}
          <div className="ptm-footer"><button className="ptm-button" type="button" onClick={close} disabled={busy}>{t("Отмена")}</button>
            <button className="ptm-button ptm-button-danger" type="button" disabled={confirmation !== 'УДАЛИТЬ' || busy} onClick={() => void sendToTrash()}>
              <Trash2 size={16}/>{busy ? t('Moving to trash...') : t('Move to trash')}</button></div>
        </div>}

        {dialog === 'trash' && <div className="ptm-content">
          {success && <p className="ptm-success"><Check size={16}/>{success}</p>}
          {error && <p className="ptm-error" role="alert">{t(error)}</p>}
          {loadingTrash ? <p>{t("Загрузка корзины…")}</p> : !items.length ? <p className="ptm-empty">{t("Корзина пуста.")}</p> :
            <div className="ptm-entries">{items.map(item => <div key={item.personId} className="ptm-entry">
              <div><strong>{item.displayName || item.personId}</strong><small>{item.documents}{t("док. ·")} {item.scans}{t("сканов ·")} {item.contracts ?? 0}{t("договоров")}</small>
                <span className={item.canRestore ? 'ptm-countdown' : 'ptm-expired'}>{item.state === 'blocked' ? t('Protected archive: contracts are retained') : `${t('Remaining:')} ${timeLeft(item.expiresAt)}`}</span>
              </div><button type="button" className="ptm-button ptm-restore" disabled={!item.canRestore} onClick={() => {setPendingRestore(item); setError(''); setDialog('restore');}}><RotateCcw size={15}/>{t("Восстановить")}</button>
            </div>)}</div>}
          <div className="ptm-footer"><button type="button" className="ptm-button" onClick={close}>{t("Закрыть")}</button></div>
        </div>}

        {dialog === 'restore' && pendingRestore && <div className="ptm-content">
          <p>{t("Карточка, документы, сканы и связанные договоры снова будут доступны в рабочих разделах.")}</p>
          {error && <p className="ptm-error" role="alert">{t(error)}</p>}
          <div className="ptm-footer"><button type="button" className="ptm-button" onClick={() => {setDialog('trash'); setError('');}} disabled={busy}>{t("Назад")}</button>
            <button type="button" className="ptm-button ptm-restore" onClick={() => void restore()} disabled={busy}><RotateCcw size={16}/>{busy ? t('Restoring...') : t('Confirm restoration')}</button></div>
        </div>}
      </section>
    </div>}
  </>;
}
