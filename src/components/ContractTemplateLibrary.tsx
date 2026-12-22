import { useLanguage } from "../i18n/language";
/**
 * Scanviora AI Contract Template Library V5 — safe template trash and restore.
 * Shared between Dashboard and Contracts; the existing Studio routes stay unchanged.
 * Reversible deletion requires a second confirmation on the backend.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import {
  BookOpen, FilePlus2, FileText, FolderOpen, RefreshCw, Search,
  Settings2, Trash2, RotateCcw, AlertTriangle, X, ShieldCheck,
} from 'lucide-react';
import './ContractTemplateLibrary.css';

const API = ''; // Same-origin Vite proxy; keeps authenticated workspace cookies
const TEMPLATE_API = API + '/api/workspace/contract-templates';
const CONFIRM_WORD = 'УДАЛИТЬ';

type TemplateType = 'DPP' | 'CUSTOM_DPP' | 'HPP';
type Template = {
  id: string;
  name: string;
  type: TemplateType;
  version: number;
  status: string;
  updatedAt: string;
};
type Props = {
  placement?: 'dashboard' | 'contracts';
  personId?: string | null;
  scanId?: string | null;
};
type CatalogMode = 'ready' | 'create' | 'trash';
type Notice = { type: 'success' | 'error'; message: string } | null;

function studioUrl(
  templateId: string | null,
  mode: 'quick' | 'full' | 'mine',
  personId?: string | null,
  scanId?: string | null,
  type: TemplateType = 'DPP',
) {
  const contractType = type === 'HPP' ? 'HPP' : 'DPP';
  const params = new URLSearchParams({ mode, contractType });
  if (type === 'CUSTOM_DPP') params.set('templateType', 'CUSTOM_DPP');
  if (templateId) params.set('templateId', templateId);
  if (personId) params.set('personId', personId);
  if (scanId) params.set('scanId', scanId);
  return '/contract-templates?' + params.toString();
}

async function jsonRequest(url: string, options: RequestInit = {}) {
  const response = await fetch(url, { cache: 'no-store', credentials: 'include', ...options });
  const data: unknown = await response.json().catch(() => null);
  if (!data || typeof data !== 'object') throw new Error(`Ошибка ответа сервера (HTTP ${response.status})`);
  const value = data as { success?: boolean; error?: string; templates?: Template[] };
  if (!response.ok || value.success !== true) {
    throw new Error(value.error || `HTTP ${response.status}. Проверь, что backend обновлён.`);
  }
  return value;
}

// Kept in this TSX file so the upgrade needs only TWO files, no CSS replacement.
const EXTRA_STYLES = `
.docscan-template-library .dtl-toolbar-actions{display:flex;gap:9px;align-items:center;flex-wrap:wrap}
.docscan-template-library .dtl-trash-tab{display:inline-flex;align-items:center;justify-content:center;gap:9px;border:1px solid #425b80;background:#1c304c;color:#c9dbf6;padding:10px 14px;border-radius:10px;cursor:pointer;font-size:12px;font-weight:750}
.docscan-template-library .dtl-trash-tab:hover,.docscan-template-library .dtl-trash-tab[aria-pressed="true"]{border-color:#8da8e8;background:#2b4672;color:white}
.docscan-template-library .dtl-trash-tab span{background:#334b73;padding:2px 7px;border-radius:7px}
.docscan-template-library .dtl-item-actions{display:flex;align-items:center;gap:7px}
.docscan-template-library .dtl-trash-icon{display:inline-flex;align-items:center;justify-content:center;width:35px;height:35px;border-radius:10px;border:1px solid #6f4b5c;background:#3b293b;color:#ffc5ca;cursor:pointer}
.docscan-template-library .dtl-trash-icon:hover{background:#573342;border-color:#ed8b9a;color:white}
.docscan-template-library .dtl-trash-icon:focus-visible,.docscan-template-library .dtl-trash-tab:focus-visible,.docscan-template-library .dtl-restore:focus-visible{outline:3px solid #a6b9ff;outline-offset:2px}
.docscan-template-library .dtl-item-trashed{border-color:#5b5570;background:#1a293f}
.docscan-template-library .dtl-restore{display:inline-flex;align-items:center;justify-content:center;gap:8px;background:#264b47;border:1px solid #43877d;border-radius:10px;color:#caffed;padding:11px;font-weight:750;cursor:pointer;margin-top:auto}
.docscan-template-library .dtl-restore:disabled{opacity:.65;cursor:wait}
.docscan-template-library .dtl-notice{margin:14px 0;padding:12px 14px;border-radius:12px;border:1px solid #437968;background:#183e39;color:#c7ffec;font-size:13px}
.docscan-template-library .dtl-notice.error{border-color:#9a6170;background:#432d3b;color:#ffd5d8}
.docscan-template-library .dtl-modal{position:fixed;inset:0;z-index:2000;display:grid;place-items:center;padding:18px}
.docscan-template-library .dtl-modal-backdrop{position:absolute;inset:0;background:rgba(1,6,15,.78);backdrop-filter:blur(8px)}
.docscan-template-library .dtl-dialog{position:relative;width:min(490px,100%);max-height:90dvh;overflow-y:auto;background:linear-gradient(155deg,#26364f,#17263d 60%,#101d30);border:1px solid #64789e;border-radius:22px;padding:24px;box-shadow:0 30px 100px #000a;color:#f2f6ff}
.docscan-template-library .dtl-dialog-top{display:flex;gap:14px;align-items:start}
.docscan-template-library .dtl-dialog-warning{width:46px;height:46px;border-radius:14px;background:#573339;color:#ffc7bd;display:grid;place-items:center;flex-shrink:0}
.docscan-template-library .dtl-dialog h3{font-size:21px;line-height:1.3;margin:0 0 6px;color:#fff}
.docscan-template-library .dtl-dialog p{font-size:13px;line-height:1.55;color:#bdcce4;margin:9px 0 14px}
.docscan-template-library .dtl-dialog .dtl-dialog-name{font-size:15px;font-weight:800;overflow-wrap:anywhere;padding:12px;background:#0e192b;border:1px solid #405471;border-radius:11px;color:#fff}
.docscan-template-library .dtl-dialog label{display:block;font-size:12px;font-weight:750;margin:13px 0 7px;color:#e0ebff}
.docscan-template-library .dtl-dialog input{box-sizing:border-box;width:100%;border:1px solid #5977a0;background:#0a182b;color:#fff;border-radius:10px;padding:12px 13px;font-size:14px;outline:none}
.docscan-template-library .dtl-dialog input:focus{border-color:#8aa9ff;box-shadow:0 0 0 3px #7998f43b}
.docscan-template-library .dtl-dialog-error{min-height:17px;color:#ffb8ba!important;margin:8px 0!important}
.docscan-template-library .dtl-dialog-buttons{display:flex;justify-content:flex-end;gap:10px;margin-top:13px}
.docscan-template-library .dtl-dialog-buttons button{border-radius:10px;padding:12px 15px;font-weight:750;border:1px solid #607492;cursor:pointer}
.docscan-template-library .dtl-dialog-cancel{background:#263b59;color:#e6eeff}
.docscan-template-library .dtl-dialog-confirm{background:#a33b4e;color:white;border-color:#d47483!important}
.docscan-template-library .dtl-dialog-confirm:disabled{opacity:.48;cursor:not-allowed}
@media(max-width:590px){.docscan-template-library .dtl-header{display:block}.docscan-template-library .dtl-toolbar-actions{margin-top:12px}.docscan-template-library .dtl-dialog{padding:19px}.docscan-template-library .dtl-dialog-buttons button{flex:1}}
`;

export default function ContractTemplateLibrary({ placement = 'contracts', personId, scanId }: Props) {
  const { t: translate } = useLanguage();
  const location = useLocation();
  const [mode, setMode] = useState<CatalogMode>('ready');
  const [templates, setTemplates] = useState<Template[]>([]);
  const [trash, setTrash] = useState<Template[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState('all');
  const [query, setQuery] = useState('');
  const [reload, setReload] = useState(0);
  const [pendingDelete, setPendingDelete] = useState<Template | null>(null);
  const [confirmText, setConfirmText] = useState('');
  const [modalError, setModalError] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<Notice>(null);
  const confirmationInput = useRef<HTMLInputElement>(null);
  const previousFocus = useRef<HTMLElement | null>(null);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    setLoading(true);
    setError('');
    void Promise.all([
      jsonRequest(TEMPLATE_API, { signal: controller.signal }),
      jsonRequest(TEMPLATE_API + '/trash', { signal: controller.signal }),
    ]).then(([live, deleted]) => {
      if (!active) return;
      setTemplates(Array.isArray(live.templates) ? live.templates : []);
      setTrash(Array.isArray(deleted.templates) ? deleted.templates : []);
    }).catch((e: unknown) => {
      if (active) setError(e instanceof Error ? e.message : 'Список шаблонов недоступен');
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; controller.abort(); };
  }, [location.key, reload]);

  useEffect(() => {
    if (!pendingDelete) return;
    confirmationInput.current?.focus();
    const onEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !busy) {
        event.preventDefault();
        setPendingDelete(null);
        setConfirmText('');
        setModalError('');
        previousFocus.current?.focus();
      }
    };
    document.addEventListener('keydown', onEscape);
    return () => document.removeEventListener('keydown', onEscape);
  }, [pendingDelete, busy]);

  const visible = useMemo(() => templates.filter(t =>
    (filter === 'all' || t.type === filter) &&
    `${t.name} ${t.type}`.toLocaleLowerCase().includes(query.toLocaleLowerCase().trim())
  ), [templates, filter, query]);

  function openDelete(item: Template) {
    previousFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setPendingDelete(item);
    setConfirmText('');
    setModalError('');
    setNotice(null);
  }
  function closeDelete() {
    if (busy) return;
    setPendingDelete(null);
    setConfirmText('');
    setModalError('');
    previousFocus.current?.focus();
  }
  async function moveToTrash() {
    if (!pendingDelete || confirmText.trim() !== CONFIRM_WORD || busy) return;
    const item = pendingDelete;
    setBusy(true);
    setModalError('');
    try {
      await jsonRequest(TEMPLATE_API + '/' + encodeURIComponent(item.id), {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ confirmation: CONFIRM_WORD, expectedName: item.name }),
      });
      setTemplates(old => old.filter(t => t.id !== item.id));
      setTrash(old => [item, ...old.filter(t => t.id !== item.id)]);
      setPendingDelete(null);
      setConfirmText('');
      setNotice({type:'success',message:`«${item.name}» перемещён в корзину. Его можно восстановить.`});
      setReload(v => v + 1);
    } catch (e) {
      setModalError(e instanceof Error ? e.message : 'Не удалось переместить шаблон в корзину');
    } finally {
      setBusy(false);
    }
  }
  async function restoreTemplate(item: Template) {
    if (busy) return;
    setBusy(true);
    setNotice(null);
    try {
      await jsonRequest(TEMPLATE_API + '/' + encodeURIComponent(item.id) + '/restore', { method: 'POST' });
      setTrash(old => old.filter(t => t.id !== item.id));
      setTemplates(old => [item, ...old.filter(t => t.id !== item.id)]);
      setNotice({type:'success',message:`«${item.name}» восстановлен. Все версии шаблона сохранены.`});
      setReload(v => v + 1);
    } catch (e) {
      setNotice({type:'error',message:e instanceof Error ? e.message : 'Не удалось восстановить шаблон'});
    } finally {
      setBusy(false);
    }
  }

  return <>
    <style>{EXTRA_STYLES}</style>
    <section className={`docscan-template-library docscan-template-library--${placement}`} aria-label="Каталог шаблонов договоров">
      <div className="dtl-header">
        <div>
          <span className="dtl-eyebrow">Scanviora AI · TEMPLATE LIBRARY</span>
          <h2>{translate("Договоры из моих шаблонов")}</h2>
          <p>{translate("Выбери сохранённую форму или открой конструктор. Ненужные шаблоны можно восстановить из корзины.")}</p>
        </div>
        <div className="dtl-toolbar-actions">
          <button type="button" title={translate("Обновить")} className="dtl-refresh" disabled={busy} onClick={() => setReload(v => v + 1)}><RefreshCw size={16}/>{translate("Обновить")}</button>
          <button type="button" className="dtl-trash-tab" aria-pressed={mode === 'trash'} onClick={() => setMode('trash')}><Trash2 size={16}/>{translate("Корзина")} <span>{trash.length}</span></button>
        </div>
      </div>
      <div className="dtl-modes" role="group" aria-label="Способ создания договора">
        <button className={mode === 'ready' ? 'active' : ''} aria-pressed={mode === 'ready'} type="button" onClick={() => setMode('ready')}><FolderOpen size={17}/>{translate("Готовый шаблон")} <span>{templates.length}</span></button>
        <button className={mode === 'create' ? 'active' : ''} aria-pressed={mode === 'create'} type="button" onClick={() => setMode('create')}><Settings2 size={17}/>{translate("Создать / редактировать")}</button>
      </div>

      {notice && <p className={`dtl-notice ${notice.type === 'error' ? 'error' : ''}`} role="status">{notice.message}</p>}
      {loading && <p className="dtl-feedback">{translate("Загрузка шаблонов…")}</p>}
      {!loading && error && <p className="dtl-feedback error" role="alert">{translate("Не удалось загрузить каталог:")} {error}</p>}

      {!loading && !error && mode === 'ready' && <>
        <div className="dtl-filter">
          <label><Search size={17}/><input type="search" value={query} onChange={e => setQuery(e.target.value)} placeholder="Поиск по названию шаблона..." aria-label="Поиск шаблона"/></label>
          <select value={filter} onChange={e => setFilter(e.target.value)} aria-label="Тип шаблона"><option value="all">{translate("Все типы")}</option><option value="DPP">DPP</option><option value="CUSTOM_DPP">{translate("Мои на основе DPP")}</option><option value="HPP">HPP</option></select>
        </div>
        {visible.length ? <div className="dtl-grid">
          {visible.map(t => <article key={t.id} className="dtl-item">
            <div className="dtl-item-head">
              <span className="dtl-icon"><FileText size={21}/></span>
              <div className="dtl-item-actions">
                <span className="dtl-type">{t.type === 'HPP' ? 'HPP' : t.type === 'CUSTOM_DPP' ? 'СВОЙ · DPP' : 'DPP'}</span>
                <button type="button" className="dtl-trash-icon" title={`Удалить шаблон «${t.name}»`} aria-label={`Удалить шаблон «${t.name}»`} onClick={() => openDelete(t)}><Trash2 size={17}/></button>
              </div>
            </div>
            <h3 title={t.name}>{t.name}</h3>
            <p>{translate("Версия")} {t.version}{translate("· Черновик для проверки")}</p>
            <div className="dtl-buttons">
              <Link className="dtl-button primary" to={studioUrl(t.id, 'quick', personId, scanId, t.type)}><BookOpen size={16}/>{translate("Выбрать")}</Link>
              <Link className="dtl-button" to={studioUrl(t.id, 'full', personId, scanId, t.type)}><Settings2 size={16}/>{translate("Изменить")}</Link>
            </div>
          </article>)}
        </div> : <div className="dtl-empty"><FolderOpen size={25}/><strong>{templates.length ? 'Нет совпадений' : 'Пока нет сохранённых шаблонов'}</strong><p>{templates.length ? 'Измени фильтр или поиск.' : 'Создай фирменный образец в конструкторе и нажми «Сохранить в Мои шаблоны».'}</p>
          <Link className="dtl-button primary" to={studioUrl(null,'full',personId,scanId)}><FilePlus2 size={16}/>{translate("Открыть конструктор")}</Link>
        </div>}
      </>}

      {!loading && !error && mode === 'trash' && (
        trash.length ? <div className="dtl-grid">
          {trash.map(t => <article key={t.id} className="dtl-item dtl-item-trashed">
            <div className="dtl-item-head"><span className="dtl-icon"><Trash2 size={20}/></span><span className="dtl-type">{translate("В КОРЗИНЕ ·")} {t.type === 'HPP' ? 'HPP' : t.type === 'CUSTOM_DPP' ? 'СВОЙ DPP' : 'DPP'}</span></div>
            <h3 title={t.name}>{t.name}</h3>
            <p>{translate("Версия")} {t.version}{translate("· Сохранены все редакции")}</p>
            <button type="button" className="dtl-restore" disabled={busy} onClick={() => { void restoreTemplate(t); }}><RotateCcw size={17}/>{translate("Восстановить")}</button>
          </article>)}
        </div> : <div className="dtl-empty"><ShieldCheck size={26}/><strong>{translate("Корзина пуста")}</strong><p>{translate("Здесь появятся шаблоны, перенесённые из основного каталога.")}</p></div>
      )}

      {!loading && !error && mode === 'create' && <div className="dtl-new-grid">
        <Link to={studioUrl(null,'full',personId,scanId,'DPP')} className="dtl-new-tile"><FilePlus2 size={23}/><strong>{translate("Создать DPP")}</strong><span>{translate("Новый шаблон на основе четырёхстраничного DPP")}</span></Link>
        <Link to={studioUrl(null,'mine',personId,scanId)} className="dtl-new-tile"><FolderOpen size={23}/><strong>{translate("Открыть мои шаблоны")}</strong><span>{translate("Редакция текста, версии и сохранение")}</span></Link>
        <Link to={studioUrl(null,'full',personId,scanId,'CUSTOM_DPP')} className="dtl-new-tile"><FilePlus2 size={23}/><strong>{translate("Свой шаблон")}</strong><span>{translate("Взять за основу DPP, изменить все нужные пункты и сохранить под новым названием")}</span></Link>
        <Link to={studioUrl(null,'full',personId,scanId,'HPP')} className="dtl-new-tile"><FilePlus2 size={23}/><strong>{translate("Создать HPP")}</strong><span>{translate("Pracovní smlouva в том же редакторе, с отдельным каталогом шаблонов")}</span></Link>
        <div className="dtl-new-tile disabled"><FileText size={23}/><strong>DPČ</strong><span>{translate("Отдельный юридический образец ещё не подключён — DPP вместо него не используем")}</span></div>
      </div>}
      <p className="dtl-footnote">{translate("Перенос в корзину не удаляет договоры, сканы и данные PostgreSQL. Для юридического использования шаблонов необходима проверка.")}</p>

      {pendingDelete && <div className="dtl-modal">
        <div className="dtl-modal-backdrop" aria-hidden="true"/>
        <div className="dtl-dialog" role="dialog" aria-modal="true" aria-labelledby="dtl-delete-title" aria-describedby="dtl-delete-description" onKeyDown={e => { if (e.key === 'Enter' && e.target instanceof HTMLInputElement && confirmText.trim() === CONFIRM_WORD) { e.preventDefault(); void moveToTrash(); } }}>
          <div className="dtl-dialog-top">
            <div className="dtl-dialog-warning"><AlertTriangle size={24}/></div>
            <div style={{flex:1}}><h3 id="dtl-delete-title">{translate("Убрать шаблон из каталога?")}</h3><p id="dtl-delete-description">{translate("Его можно будет восстановить из корзины вместе со всеми версиями.")}</p></div>
            <button className="dtl-trash-icon" aria-label={translate("Закрыть")} title={translate("Закрыть")} type="button" disabled={busy} onClick={closeDelete}><X size={18}/></button>
          </div>
          <div className="dtl-dialog-name">{pendingDelete.name}</div>
          <label htmlFor="dtl-confirm-word">{translate("Для подтверждения введи слово")} <strong>УДАЛИТЬ</strong></label>
          <input ref={confirmationInput} id="dtl-confirm-word" type="text" value={confirmText} disabled={busy} onChange={e => { setConfirmText(e.target.value); setModalError(''); }} autoComplete="off" placeholder="УДАЛИТЬ"/>
          <p className="dtl-dialog-error" role="alert">{modalError}</p>
          <div className="dtl-dialog-buttons">
            <button className="dtl-dialog-cancel" type="button" disabled={busy} onClick={closeDelete}>{translate("Отмена")}</button>
            <button className="dtl-dialog-confirm" type="button" disabled={busy || confirmText.trim() !== CONFIRM_WORD} onClick={() => { void moveToTrash(); }}>{busy ? 'Перемещение…' : 'В корзину'}</button>
          </div>
        </div>
      </div>}
    </section>
  </>;
}
