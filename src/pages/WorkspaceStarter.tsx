import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { FileClock, Eye, LockKeyhole, Pencil, X, Plus, UploadCloud, RefreshCw, ScanLine, Search, ShieldCheck, UsersRound } from 'lucide-react';
import { useLanguage } from '../i18n/language';
import './WorkspaceStarter.css';

type Person = { id: string; firstName: string; lastName: string; createdAt: string };
type Scan = { scanId: string; personId: string; firstName: string; lastName: string; documentType: string | null; createdAt: string };
type Copy = { [K in keyof typeof translations.ru]: string };
const translations = {
  ru: {
    title: 'Ваши клиенты', intro: 'Только данные текущего Workspace. Никаких общих записей.',
    refresh: 'Обновить', add: 'Добавить клиента', first: 'Имя', last: 'Фамилия',
    search: 'Поиск по имени', noPeople: 'Клиентов пока нет',
    noPeopleHint: 'Добавьте тестового клиента, чтобы загрузить изображение. OCR пока закрыт.',
    noMatches: 'По вашему запросу ничего не найдено',
    saving: 'Сохранение…', cancel: 'Отмена', create: 'Создать',
    recent: 'История сканирования', noScans: 'Сохранённых сканов пока нет.',
    pending: 'OCR и договоры пока заблокированы. Доступен защищённый просмотр тестового скана.',
    personCount: 'Клиенты', scanCount: 'Сканы',
    fail: 'Не удалось загрузить данные Workspace.', invalid: 'Введите имя и фамилию (до 100 символов).',
    created: 'Клиент создан в вашем Workspace.', edit: 'Изменить', saveChanges: 'Сохранить изменения', updated: 'Данные клиента обновлены.',
    locked: 'Просмотр доступен только владельцу Workspace. OCR и старые файловые API закрыты.',
    logout: 'Сессия недействительна. Войдите снова.',
    upload: 'Загрузить скан', uploading: 'Загрузка…', uploaded: 'Файл сохранён только в вашем Workspace. OCR пока закрыт.',
    invalidFile: 'Выберите JPG, PNG или WebP размером до 8 МБ.', uploadError: 'Не удалось загрузить файл. Проверьте backend и доступ.',
    preview: 'Просмотреть', closePreview: 'Закрыть', loadingPreview: 'Загрузка изображения…', previewNotFound: 'Изображение недоступно.', previewFailed: 'Не удалось открыть изображение.', previewTitle: 'Защищённый просмотр скана',
  },
  en: {
    title: 'Your clients', intro: 'Only data from your own workspace. No shared records.',
    refresh: 'Refresh', add: 'Add client', first: 'First name', last: 'Last name',
    search: 'Search by name', noPeople: 'No clients yet',
    noPeopleHint: 'Add a test client to upload an image. OCR remains locked.',
    noMatches: 'No matching clients', saving: 'Saving…', cancel: 'Cancel', create: 'Create',
    recent: 'Scan history', noScans: 'No saved scans yet.',
    pending: 'OCR and contracts remain locked. Private previews of test scans are available.',
    personCount: 'Clients', scanCount: 'Scans', fail: 'Could not load workspace data.',
    invalid: 'Enter first and last name (up to 100 characters).',
    created: 'Client created in your workspace.', edit: 'Edit', saveChanges: 'Save changes', updated: 'Client details updated.',
    locked: 'Preview is restricted to this workspace. OCR and legacy file APIs remain locked.',
    logout: 'Session expired. Please sign in again.',
    upload: 'Upload scan', uploading: 'Uploading…', uploaded: 'File stored only in your workspace. OCR remains locked.',
    invalidFile: 'Choose a JPG, PNG or WebP file up to 8 MB.', uploadError: 'Upload failed. Check backend and permissions.',
    preview: 'Preview', closePreview: 'Close', loadingPreview: 'Loading image…', previewNotFound: 'Image unavailable.', previewFailed: 'Could not open image.', previewTitle: 'Private scan preview',
  },
  cs: {
    title: 'Vaši klienti', intro: 'Pouze údaje vašeho pracovního prostoru. Žádné sdílené záznamy.',
    refresh: 'Obnovit', add: 'Přidat klienta', first: 'Jméno', last: 'Příjmení',
    search: 'Hledat podle jména', noPeople: 'Zatím žádní klienti',
    noPeopleHint: 'Přidejte testovacího klienta a nahrajte obrázek. OCR zůstává zamčené.',
    noMatches: 'Žádní odpovídající klienti', saving: 'Ukládání…', cancel: 'Zrušit', create: 'Vytvořit',
    recent: 'Historie skenů', noScans: 'Zatím žádné uložené skeny.',
    pending: 'OCR a smlouvy zůstávají zamčené. K dispozici je soukromý náhled testovacích skenů.',
    personCount: 'Klienti', scanCount: 'Skeny', fail: 'Nelze načíst data pracovního prostoru.',
    invalid: 'Zadejte jméno a příjmení (max. 100 znaků).',
    created: 'Klient vytvořen ve vašem pracovním prostoru.', edit: 'Upravit', saveChanges: 'Uložit změny', updated: 'Údaje klienta byly aktualizovány.',
    locked: 'Náhled je omezený na váš pracovní prostor. OCR a stará souborová API zůstávají zamčená.',
    logout: 'Relace vypršela. Přihlaste se znovu.',
    upload: 'Nahrát sken', uploading: 'Nahrávám…', uploaded: 'Soubor uložen pouze ve vašem prostoru. OCR je stále uzamčeno.',
    invalidFile: 'Vyberte JPG, PNG nebo WebP do 8 MB.', uploadError: 'Nahrávání selhalo. Ověřte server a oprávnění.',
    preview: 'Náhled', closePreview: 'Zavřít', loadingPreview: 'Načítání obrázku…', previewNotFound: 'Obrázek není dostupný.', previewFailed: 'Nelze otevřít obrázek.', previewTitle: 'Soukromý náhled skenu',
  },
} as const;

async function readApi<T>(url: string, options?: RequestInit): Promise<T> {
  const response = await fetch(url, { credentials: 'include', cache: 'no-store', ...options });
  const data: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const code = data && typeof data === 'object' && 'code' in data ? String(data.code) : `HTTP ${response.status}`;
    throw new Error(response.status === 401 ? 'UNAUTHENTICATED' : code);
  }
  return data as T;
}

export default function WorkspaceStarter() {
  const { language } = useLanguage();
  const t: Copy = translations[language] ?? translations.ru;
  const [people, setPeople] = useState<Person[]>([]);
  const [scans, setScans] = useState<Scan[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [query, setQuery] = useState('');
  const [isFormOpen, setFormOpen] = useState(false);
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [editing, setEditing] = useState<Person | null>(null);
  const [editFirst, setEditFirst] = useState('');
  const [editLast, setEditLast] = useState('');
  const uploadInput = useRef<HTMLInputElement | null>(null);
  const uploadTarget = useRef<string | null>(null);
  const [uploadingId, setUploadingId] = useState<string | null>(null);
  const [previewId, setPreviewId] = useState<string | null>(null);
  const [previewSrc, setPreviewSrc] = useState<string | null>(null);
  const [previewBusy, setPreviewBusy] = useState(false);
  const [previewError, setPreviewError] = useState('');
  const previewAbort = useRef<AbortController | null>(null);
  const previewUrl = useRef<string | null>(null);
  const previewCloseButton = useRef<HTMLButtonElement | null>(null);

  const closePreview = useCallback(() => {
    previewAbort.current?.abort();
    previewAbort.current = null;
    if (previewUrl.current) URL.revokeObjectURL(previewUrl.current);
    previewUrl.current = null;
    setPreviewSrc(null);
    setPreviewId(null);
    setPreviewBusy(false);
    setPreviewError('');
  }, []);
  useEffect(() => () => {
    previewAbort.current?.abort();
    if (previewUrl.current) URL.revokeObjectURL(previewUrl.current);
  }, []);
  useEffect(() => {
    if (!previewId) return;
    previewCloseButton.current?.focus();
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closePreview();
      if (e.key === 'Tab') {
        // Modal contains only one interactive control.
        e.preventDefault();
        previewCloseButton.current?.focus();
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [previewId, closePreview]);

  const openPreview = async (scan: Scan) => {
    closePreview();
    const controller = new AbortController();
    previewAbort.current = controller;
    setPreviewId(scan.scanId);
    setPreviewBusy(true);
    try {
      const r = await fetch(`/api/workspace/people/${encodeURIComponent(scan.personId)}/scans/${encodeURIComponent(scan.scanId)}/preview`, {
        credentials: 'include', cache: 'no-store', signal: controller.signal,
      });
      if (!r.ok) throw new Error(r.status === 404 ? 'NOT_FOUND' : r.status === 401 ? 'UNAUTHENTICATED' : 'PREVIEW_FAILED');
      const mime = r.headers.get('content-type')?.split(';')[0].trim();
      if (!['image/jpeg', 'image/png', 'image/webp'].includes(mime || '')) throw new Error('PREVIEW_FAILED');
      const blob = await r.blob();
      if (blob.size < 1 || blob.size > 8 * 1024 * 1024) throw new Error('PREVIEW_FAILED');
      if (controller.signal.aborted) return;
      const url = URL.createObjectURL(blob);
      previewUrl.current = url;
      setPreviewSrc(url);
    } catch (e) {
      if (controller.signal.aborted) return;
      const code = e instanceof Error ? e.message : '';
      setPreviewError(code === 'NOT_FOUND' ? t.previewNotFound : code === 'UNAUTHENTICATED' ? t.logout : t.previewFailed);
    } finally {
      if (!controller.signal.aborted) setPreviewBusy(false);
    }
  };


  const load = useCallback(async (signal?: AbortSignal) => {
    setError('');
    try {
      const [persons, history] = await Promise.all([
        readApi<{ people: Person[] }>('/api/workspace/people', { signal }),
        readApi<{ records: Scan[] }>('/api/workspace/history', { signal }),
      ]);
      if (signal?.aborted) return;
      setPeople(Array.isArray(persons.people) ? persons.people : []);
      setScans(Array.isArray(history.records) ? history.records : []);
    } catch (caught) {
      if (signal?.aborted) return;
      setPeople([]);
      setScans([]);
      setError(caught instanceof Error && caught.message === 'UNAUTHENTICATED' ? t.logout : t.fail);
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [t.fail, t.logout]);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  const filtered = useMemo(() => {
    const q = query.trim().toLocaleLowerCase();
    return q ? people.filter(p => `${p.firstName} ${p.lastName}`.toLocaleLowerCase().includes(q)) : people;
  }, [people, query]);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const first = firstName.trim(), last = lastName.trim();
    if (!first || !last || first.length > 100 || last.length > 100) { setError(t.invalid); return; }
    setBusy(true); setError(''); setNotice('');
    try {
      await readApi('/api/workspace/people', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ firstName: first, lastName: last }),
      });
      setFirstName(''); setLastName(''); setFormOpen(false);
      setNotice(t.created);
      await load();
    } catch (caught) {
      setError(caught instanceof Error && caught.message === 'UNAUTHENTICATED' ? t.logout : t.fail);
    } finally { setBusy(false); }
  };

  const saveEdit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!editing || busy) return;
    const first = editFirst.trim(), last = editLast.trim();
    if (!first || !last || first.length > 100 || last.length > 100) { setError(t.invalid); return; }
    setBusy(true); setError(''); setNotice('');
    try {
      await readApi(`/api/workspace/people/${encodeURIComponent(editing.id)}`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ firstName: first, lastName: last }),
      });
      setEditing(null);
      setNotice(t.updated);
      await load();
    } catch (caught) {
      setError(caught instanceof Error && caught.message === 'UNAUTHENTICATED' ? t.logout : t.fail);
    } finally { setBusy(false); }
  };

  const uploadScan = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    const personId = uploadTarget.current;
    event.target.value = '';
    if (!file || !personId || uploadingId) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size < 1 || file.size > 8 * 1024 * 1024) {
      setError(t.invalidFile);
      return;
    }
    setError(''); setNotice(''); setUploadingId(personId);
    try {
      const body = new FormData();
      body.append('document', file);
      await readApi(`/api/workspace/people/${encodeURIComponent(personId)}/scans/upload`, { method: 'POST', body });
      setNotice(t.uploaded);
      await load();
    } catch (caught) {
      setError(caught instanceof Error && caught.message === 'UNAUTHENTICATED' ? t.logout : t.uploadError);
    } finally { setUploadingId(null); uploadTarget.current = null; }
  };
  const startUpload = (personId: string) => {
    if (busy || uploadingId) return;
    uploadTarget.current = personId;
    uploadInput.current?.click();
  };

  return <section className="sws" aria-label={t.title}>
    <input ref={uploadInput} className="sws-file-input" type="file" accept="image/jpeg,image/png,image/webp" onChange={event => { void uploadScan(event); }} aria-label={t.upload} />
    <div className="sws-stats">
      <div><UsersRound size={19}/><strong>{people.length}</strong><span>{t.personCount}</span></div>
      <div><FileClock size={19}/><strong>{scans.length}</strong><span>{t.scanCount}</span></div>
      <div className="sws-stats-safe"><ShieldCheck size={18}/><span>{t.pending}</span></div>
    </div>
    <div className="sws-head">
      <div><h2>{t.title}</h2><p>{t.intro}</p></div>
      <div className="sws-actions">
        <button type="button" disabled={busy || loading} onClick={() => { setLoading(true); void load(); }}><RefreshCw size={16}/> {t.refresh}</button>
        <button type="button" className="sws-primary" disabled={busy} onClick={() => { setFormOpen(!isFormOpen); setError(''); }}><Plus size={17}/> {t.add}</button>
      </div>
    </div>
    {error ? <p className="sws-error" role="alert">{error}</p> : null}
    {notice ? <p className="sws-notice" role="status">{notice}</p> : null}
    {isFormOpen ? <form onSubmit={submit} className="sws-form">
      <label>{t.first}<input value={firstName} onChange={e=>setFirstName(e.target.value)} required maxLength={100} autoComplete="off" /></label>
      <label>{t.last}<input value={lastName} onChange={e=>setLastName(e.target.value)} required maxLength={100} autoComplete="off" /></label>
      <button className="sws-primary" type="submit" disabled={busy}>{busy ? t.saving : t.create}</button>
      <button type="button" onClick={()=>setFormOpen(false)} disabled={busy}>{t.cancel}</button>
    </form> : null}
    <label className="sws-search"><Search size={17}/><input aria-label={t.search} placeholder={t.search} value={query} onChange={e=>setQuery(e.target.value)} /></label>
    <div className="sws-list" aria-live="polite">
      {loading ? <p className="sws-empty">…</p> : filtered.length ? filtered.map(p =>
        <div className="sws-person" key={p.id}><span className="sws-avatar"><UsersRound size={18}/></span><div><strong>{p.firstName} {p.lastName}</strong><small>{p.id}</small></div><button type="button" className="sws-upload-trigger" disabled={busy || uploadingId !== null} onClick={() => startUpload(p.id)}><UploadCloud size={15}/>{uploadingId === p.id ? t.uploading : t.upload}</button><button type="button" className="sws-edit-trigger" aria-label={`${t.edit}: ${p.firstName} ${p.lastName}`} disabled={busy} onClick={() => { setEditing(p); setEditFirst(p.firstName); setEditLast(p.lastName); setError(''); setNotice(''); }}><Pencil size={15}/><span>{t.edit}</span></button><ShieldCheck size={17} aria-label="Workspace scoped" /></div>
      ) : <div className="sws-empty"><UsersRound size={26}/><strong>{people.length ? t.noMatches : t.noPeople}</strong><p>{people.length ? '' : t.noPeopleHint}</p></div>}
    </div>
    {editing ? <form className="sws-form sws-edit-form" onSubmit={saveEdit} aria-label={t.edit}>
      <label>{t.first}<input value={editFirst} onChange={e => setEditFirst(e.target.value)} required maxLength={100} autoComplete="off" /></label>
      <label>{t.last}<input value={editLast} onChange={e => setEditLast(e.target.value)} required maxLength={100} autoComplete="off" /></label>
      <button className="sws-primary" type="submit" disabled={busy}>{busy ? t.saving : t.saveChanges}</button>
      <button type="button" onClick={() => setEditing(null)} disabled={busy}>{t.cancel}</button>
    </form> : null}
    <div className="sws-history"><h3><FileClock size={18}/>{t.recent}</h3>
      {scans.length ? scans.slice(0, 5).map(s=><div className="sws-scan-row" key={s.scanId}>
        <strong>{s.firstName} {s.lastName}</strong>
        <span>{s.documentType || '—'}</span>
        <button type="button" className="sws-preview-trigger" aria-label={`${t.preview}: ${s.firstName} ${s.lastName}`} onClick={() => { void openPreview(s); }}><Eye size={15}/>{t.preview}</button>
      </div>) : <p>{t.noScans}</p>}
    </div>
    {previewId ? <div className="sws-preview-overlay" role="presentation" onMouseDown={e => { if (e.target === e.currentTarget) closePreview(); }}>
      <section className="sws-preview-dialog" role="dialog" aria-modal="true" aria-label={t.previewTitle}>
        <header><h3>{t.previewTitle}</h3><button ref={previewCloseButton} type="button" onClick={closePreview} aria-label={t.closePreview}><X size={18}/>{t.closePreview}</button></header>
        <div className="sws-preview-body" role="status" aria-live="polite">
          {previewBusy ? <p>{t.loadingPreview}</p> : previewError ? <p className="sws-preview-error">{previewError}</p> : previewSrc ? <img src={previewSrc} alt={t.previewTitle} /> : null}
        </div>
      </section>
    </div> : null}
    <div className="sws-locked"><LockKeyhole size={17}/><span>{t.locked}</span><ScanLine size={17}/></div>
  </section>;
}
