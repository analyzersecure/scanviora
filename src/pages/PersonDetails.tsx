import { useLanguage } from "../i18n/language";
import { documentCategory, documentTypeLabel } from "../i18n/documentLabels";
import type { Translate } from "../i18n/language";
import {
  ArrowLeft,
  Archive,
  Trash2,
  RotateCcw,
  AlertTriangle,
  CalendarDays,
  ChevronRight,
  Clock3,
  FileSearch,
  FolderOpen,
  LayoutDashboard,
  Search,
  SlidersHorizontal,
  Tags,
  ExternalLink,
  FileText,
  Maximize2,
  ScanLine,
  UserRound,
  X,
} from "lucide-react";

import {
  Link,
  useParams,
  useSearchParams,
} from "react-router-dom";

import {
  useEffect,
  useState,
} from "react";

import "./PersonDetails.css";
import "./PersonDossier.css";
import PersonTrashManager from "../components/PersonTrashManager";
import DossierLibrary from "../components/DossierLibrary";
import RemoteSigningContracts from "../components/RemoteSigningContracts";

interface PersonApiResponse {
  success: boolean;

  person: {
    id: string;

    firstName: string;
    lastName: string;

    birthDate:
      string | null;

    sex:
      string | null;

    nationality:
      string | null;

    createdAt: string;
  };

  documents: {
    id: string;

    documentType:
      string;

    documentNumber:
      string;

    issuingCountry:
      string | null;

    issueDate:
      string | null;

    validUntil:
      string | null;

    mrz:
      string | null;

    createdAt:
      string;
  }[];

  scans: {
    id: string;

    personDocumentId:
      string | null;

    fileName:
      string;

    mimeType:
      string | null;

    confidence:
      number | null;

    provider:
      string | null;

    createdAt:
      string;

    imageAvailable:
      boolean;

    imageUrl:
      string | null;
  }[];


  contractsDeleteBlockCount?: number;
  contracts: {
  id: string;

  personId: string;

  scanId:
    string | null;

  contractType:
    string;

  status:
    string;

  templateCode:
    string | null;

  templateVersion:
    string | null;

  outputFilePath:
    string | null;

  createdAt:
    string;

  updatedAt:
    string;
}[];
}



const API_URL =
  import.meta.env.VITE_API_URL ?? "";


type LegacyTrashEntry = {
  contractId: string;
  personId: string;
  contractType: string;
  statusAtRemoval: string;
  deletedAt: string;
  expiresAt: string | null;
  state: 'active' | 'blocked' | 'purging';
  canRestore: boolean;
};
type LegacyTarget = { id: string; name: string; action: 'remove' | 'restore' };

type DossierTab = 'overview' | 'documents' | 'scans' | 'contracts' | 'manage';
type Category = 'all' | 'passport' | 'visa' | 'residence' | 'registration' | 'identity' | 'other';
type Period = 'all' | 'today' | '7d' | '30d' | 'exact';

type PersonDocument = PersonApiResponse['documents'][number];
type PersonScan = PersonApiResponse['scans'][number];

const CATEGORY_OPTIONS: Array<{ value: Category; label: string }> = [
  { value: 'all', label: 'All categories' },
  { value: 'passport', label: 'Passports' },
  { value: 'visa', label: 'Visas' },
  { value: 'residence', label: 'Residence permits' },
  { value: 'registration', label: 'Registration' },
  { value: 'identity', label: 'Identity cards' },
  { value: 'other', label: 'Other documents' },
];
const CATEGORY_LABELS: Record<Exclude<Category, 'all'>, string> = {
  passport: 'Passport', visa: 'Visa', residence: 'Residence permit',
  registration: 'Registration', identity: 'Identity card', other: 'Other document',
};

function localDayKey(value: string): string {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
function matchesPeriod(timestamp: string, period: Period, exact: string): boolean {
  if (period === 'all') return true;
  if (period === 'exact') return Boolean(exact) && localDayKey(timestamp) === exact;
  const time = new Date(timestamp).getTime();
  if (!Number.isFinite(time)) return false;
  if (period === 'today') return localDayKey(timestamp) === localDayKey(new Date().toISOString());
  const days = period === '7d' ? 7 : 30;
  return time >= Date.now() - days * 24 * 60 * 60 * 1000 && time <= Date.now();
}
function shortDate(value: string | null | undefined, locale: string): string {
  if (!value) return '—';
  const time = new Date(value);
  return Number.isNaN(time.getTime()) ? value : time.toLocaleDateString(locale);
}
function isExpired(value: string | null | undefined): boolean {
  return !!value && /^\d{4}-\d{2}-\d{2}/.test(value) && value.slice(0, 10) < new Date().toISOString().slice(0, 10);
}
// SCANVIORA_WORKSPACE_COMPAT_P0: same-origin Vite proxy + authenticated workspace-scoped image route.
function scanLink(_api: string, scan: PersonScan, personId: string): string | null {
  if (!scan.imageAvailable) return null;
  return `/api/workspace/people/${encodeURIComponent(personId)}/scans/${encodeURIComponent(scan.id)}/preview`;
}

function contractStatusLabel(status: string, t: Translate): string {
  const labels: Record<string, string> = {
    draft: "Draft",
    generated: "Sent for review",
    pending_signature: "Awaiting signature",
    employee_signed: "Signed by employee · awaiting employer",
    demo_signed: "Signed by employee · awaiting employer",
    complete: "Completed",
    demo_complete: "Completed · test",
  };
  return labels[status] ? t(labels[status]) : status;
}

export default function PersonDetails() {
  const { t, language } = useLanguage();
  const dateLocale = language === "cs" ? "cs-CZ" : language === "ru" ? "ru-RU" : "en-US";
  const {
    personId,
  } =
    useParams<{
      personId: string;
    }>();

  const [
    data,
    setData,
  ] =
    useState<PersonApiResponse | null>(
      null
    );

  const [
    loading,
    setLoading,
  ] =
    useState(true);

  const [
    error,
    setError,
  ] =
    useState("");

  const [
    searchParams,
    setSearchParams,
  ] =
    useSearchParams();

  const requestedScanId =
    searchParams.get("scanId");

  const source =
    searchParams.get("source");

  const [
    selectedScanId,
    setSelectedScanId,
  ] =
    useState<string | null>(
      requestedScanId
    );

  const [
    previewFailed,
    setPreviewFailed,
  ] =
    useState(false);

  const [
    fullSizeOpen,
    setFullSizeOpen,
  ] =
    useState(false);

  const [activeTab, setActiveTab] = useState<DossierTab>('overview');
  const [docSearch, setDocSearch] = useState('');
  const [docCategory, setDocCategory] = useState<Category>('all');
  const [docSort, setDocSort] = useState<'new' | 'old' | 'valid'>('new');
  const [scanSearch, setScanSearch] = useState('');
  const [scanCategory, setScanCategory] = useState<Category>('all');
  const [scanPeriod, setScanPeriod] = useState<Period>('all');
  const [scanExactDate, setScanExactDate] = useState('');
  const [scanSort, setScanSort] = useState<'new' | 'old'>('new');
  const [scanLimit, setScanLimit] = useState(12);
  const [showOlderContracts, setShowOlderContracts] = useState(false);
  const [showLegacyTrash, setShowLegacyTrash] = useState(false);
  const [legacyTrash, setLegacyTrash] = useState<LegacyTrashEntry[]>([]);
  const [legacyError, setLegacyError] = useState('');
  const [legacyTarget, setLegacyTarget] = useState<LegacyTarget | null>(null);
  const [legacyConfirm, setLegacyConfirm] = useState('');
  const [legacyBusy, setLegacyBusy] = useState(false);

  const [archivedSelf, setArchivedSelf] = useState(false);
  const [archivedFromServer, setArchivedFromServer] = useState(false);

  useEffect(() => {
    setSelectedScanId(
      requestedScanId
    );

    setPreviewFailed(false);
    setFullSizeOpen(false);
    setArchivedSelf(false);
    setArchivedFromServer(false);
  }, [
    personId,
    requestedScanId,
  ]);

  useEffect(() => {
    if (!personId) {
      return;
    }

    async function loadPerson() {
      try {
        setLoading(true);
        setError("");

        const response =
          await fetch(
            `${API_URL}/api/workspace/dossier/${encodeURIComponent(personId!)}`,
            { credentials: "include", cache: "no-store" }
          );

        const result =
          await response.json();

        if (response.status === 410) setArchivedFromServer(true);
        if (!response.ok) {
          throw new Error(
            result?.error ??
            "Failed to load person."
          );
        }

        setData(result);
      } catch (error) {
        setError(
          error instanceof Error
            ? t(error.message)
            : t("Клиент не найден.")
        );
      } finally {
        setLoading(false);
      }
    }

    void loadPerson();
  }, [personId, t]);

  useEffect(() => {
    if (!personId || activeTab !== 'contracts') return;
    const controller = new AbortController();
    fetch(`${API_URL}/api/workspace/contracts/trash?personId=${encodeURIComponent(personId)}`, {
      credentials: 'include', cache: 'no-store', signal: controller.signal,
    }).then(async r => {
      const result = await r.json();
      if (!r.ok || !result.success || !Array.isArray(result.contracts))
        throw new Error(result.error || result.code || 'Не удалось открыть корзину договоров');
      return result.contracts as LegacyTrashEntry[];
    }).then(setLegacyTrash).catch(e => {
      if (!controller.signal.aborted) setLegacyError(e instanceof Error ? t(e.message) : t('Ошибка корзины'));
    });
    return () => controller.abort();
  }, [personId, activeTab, t]);

  async function performLegacyAction() {
    if (!legacyTarget || !personId || legacyBusy) return;
    const action = legacyTarget.action;
    const expected = action === 'remove' ? 'УДАЛИТЬ' : 'ВОССТАНОВИТЬ';
    if (legacyConfirm !== expected) return;
    setLegacyBusy(true); setLegacyError('');
    try {
      const endpoint = `/api/workspace/contracts/${encodeURIComponent(legacyTarget.id)}` +
        (action === 'restore' ? '/restore' : '');
      const res = await fetch(API_URL + endpoint, {
        method: action === 'remove' ? 'DELETE' : 'POST',
        credentials: 'include',
        headers: {'Content-Type':'application/json'},
        body: JSON.stringify({confirmation:expected}),
      });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.error || json.code || 'Операция не выполнена');
      const [personResponse, trashResponse] = await Promise.all([
        fetch(`${API_URL}/api/workspace/dossier/${encodeURIComponent(personId)}`, {credentials:'include', cache:'no-store'}),
        fetch(`${API_URL}/api/workspace/contracts/trash?personId=${encodeURIComponent(personId)}`, {credentials:'include', cache:'no-store'}),
      ]);
      if (personResponse.ok) {
        const responseData = await personResponse.json();
        if (responseData.success) setData(responseData);
      }
      if (trashResponse.ok) {
        const trashData = await trashResponse.json();
        if (Array.isArray(trashData.contracts)) setLegacyTrash(trashData.contracts);
      }
      setLegacyTarget(null); setLegacyConfirm('');
      if (action === 'remove') setShowLegacyTrash(false);
    } catch(e) {
      setLegacyError(e instanceof Error ? t(e.message) : t('Ошибка операции'));
    } finally { setLegacyBusy(false); }
  }

  if (loading) {
    return (
      <div className="person-page">{t("Loading person...")}
      </div>
    );
  }

  if (
    error ||
    !data
  ) {
    return (
      <div className="person-page">
        <p>
          {t(error ||
            "Клиент не найден.")}
        </p>

        <Link to="/history">{t("Back to history")}
        </Link>
        {archivedFromServer && personId &&
          <PersonTrashManager personId={personId} fullName="" contractsCount={0} archived />}
      </div>
    );
  }

  const {
    person,
    documents,
    scans,
    contracts,
  } = data;

  if (archivedSelf) {
    return <div className="person-page">
      <Link to="/history" className="person-back"><ArrowLeft size={18}/>{t("Вернуться в историю")}</Link>
      <section className="person-hero"><div><span className="person-eyebrow">{t("ВРЕМЕННЫЙ АРХИВ")}</span>
        <h1>{t("Карточка перемещена в корзину")}</h1>
        <p className="person-id">{t("Данные доступны для восстановления в течение 7 дней.")}</p>
      </div></section>
      <PersonTrashManager personId={person.id} fullName={[person.firstName, person.lastName].join(' ')}
        contractsCount={data.contractsDeleteBlockCount ?? contracts.length} archived />
    </div>;
  }


  const fullName =
    [
      person.firstName,
      person.lastName,
    ]
      .filter(Boolean)
      .join(" ");

  const sortedScans =
    [...scans]
      .sort(
        (a, b) =>
          new Date(
            b.createdAt
          ).getTime() -
          new Date(
            a.createdAt
          ).getTime()
      );

  const latestAvailableScan =
    sortedScans.find(
      (scan) =>
        scan.imageAvailable
    ) ??
    null;

  const requestedScan =
    selectedScanId
      ? sortedScans.find(
          (scan) =>
            scan.id ===
            selectedScanId
        ) ?? null
      : null;

  /*
   * If the user explicitly selected a historical Scan, keep that exact
   * record even when it is metadata-only.
   *
   * When opening a Person without scanId, prefer the newest Scan that
   * actually has a physical image. This prevents an old metadata-only
   * record from taking over the preview while newer archived scans exist.
   */
  const selectedScan =
    requestedScan ??
    latestAvailableScan ??
    sortedScans[0] ??
    null;

  const selectedDocument =
    selectedScan?.personDocumentId
      ? documents.find(
          (document) =>
            document.id ===
            selectedScan.personDocumentId
        ) ?? null
      : null;

  const selectedImageUrl =
    selectedScan && selectedScan.imageAvailable
      ? scanLink(API_URL, selectedScan, person.id)
      : null;

  const selectScan = (
    scanId: string
  ) => {
    setSelectedScanId(scanId);
    setPreviewFailed(false);
    setFullSizeOpen(false);

    const nextParams =
      new URLSearchParams(
        searchParams
      );

    nextParams.set(
      "scanId",
      scanId
    );

    /*
     * Once the operator manually chooses another Scan it is no longer
     * the one-shot mobile handoff state.
     */
    nextParams.delete(
      "source"
    );

    setSearchParams(
      nextParams,
      {
        replace: true,
      }
    );

    setActiveTab('overview');
    window.scrollTo({
      top: 0,
      behavior: "smooth",
    });
  };

  const docMap = new Map<string, PersonDocument>(documents.map((d) => [d.id, d]));
  const sortedDocuments = documents.filter((doc) => {
    if (docCategory !== 'all' && documentCategory(doc.documentType) !== docCategory) return false;
    const q = docSearch.trim().toLocaleLowerCase();
    return !q || `${doc.documentNumber} ${doc.documentType} ${doc.issuingCountry ?? ''}`.toLocaleLowerCase().includes(q);
  }).sort((a,b) => {
    if (docSort === 'valid') return String(b.validUntil ?? '').localeCompare(String(a.validUntil ?? ''));
    const diff = new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    return docSort === 'new' ? diff : -diff;
  });
  const filteredScans = sortedScans.filter((scan) => {
    const parent = scan.personDocumentId ? docMap.get(scan.personDocumentId) : null;
    if (scanCategory !== 'all' && documentCategory(parent?.documentType) !== scanCategory) return false;
    if (!matchesPeriod(scan.createdAt, scanPeriod, scanExactDate)) return false;
    const q = scanSearch.trim().toLocaleLowerCase();
    return !q || `${scan.fileName} ${scan.id} ${parent?.documentNumber ?? ''} ${parent?.documentType ?? ''}`.toLocaleLowerCase().includes(q);
  }).sort((a,b) => scanSort === 'new'
    ? new Date(b.createdAt).getTime()-new Date(a.createdAt).getTime()
    : new Date(a.createdAt).getTime()-new Date(b.createdAt).getTime());
  const categoryCounts = CATEGORY_OPTIONS.filter(x=>x.value!=='all').map(x=>({
    ...x, count:documents.filter(d=>documentCategory(d.documentType)===x.value).length,
  })).filter(x=>x.count>0);
  const todayCount = scans.filter(s=>matchesPeriod(s.createdAt,'today','')).length;
  const studioPath = '/contract-templates?personId=' + encodeURIComponent(person.id);
  const changeTab = (next: DossierTab) => {
    setActiveTab(next);
    window.scrollTo({top:0,behavior:'smooth'});
  };

  return (
    <div className="person-page person-dossier">
      <div className="dossier-topline">
        <Link to="/history" className="person-back"><ArrowLeft size={18}/>{t("В историю")}</Link>
        <div className="dossier-top-actions">
          <button type="button" onClick={() => changeTab('contracts')} className="dossier-mini-action"><Clock3 size={15}/>{t("На подпись")}</button>
          <Link to={studioPath} className="dossier-mini-action dossier-mini-primary"><FileText size={15}/>{t("Открыть Studio")}</Link>
        </div>
      </div>
      <section className="person-hero dossier-hero">
        <div className="person-avatar-large"><UserRound size={30}/></div>
        <div className="dossier-person-info">
          <span className="person-eyebrow">{t("SMART PERSON DOSSIER · ПРОФИЛЬ")}</span>
          <h1>{fullName}</h1>
          <p className="person-id">{person.id}</p>
        </div>
        <div className="person-summary">
          <div><span>{t("Документы")}</span><strong>{documents.length}</strong></div>
          <div><span>{t("Сканы")}</span><strong>{scans.length}</strong></div>
          <div><span>{t("Сегодня")}</span><strong>{todayCount}</strong></div>
        </div>
      </section>

      <nav className="dossier-tabs" aria-label={t("Разделы карточки клиента")}>
        {([
          ['overview','Overview',LayoutDashboard],
          ['documents','Documents',FolderOpen],
          ['scans','All scans',ScanLine],
          ['contracts','Contracts',FileText],
          ['manage','Management',SlidersHorizontal],
        ] as const).map(([key,label,Icon]) => (
          <button key={key} type="button" className={activeTab===key?'dossier-tab active':'dossier-tab'}
            aria-current={activeTab===key?'page':undefined} onClick={()=>changeTab(key)}>
            <Icon size={17}/> {t(label)}
            {key==='documents' && <span>{documents.length}</span>}
            {key==='scans' && <span>{scans.length}</span>}
          </button>
        ))}
      </nav>

      {activeTab==='overview' && <>
        <div className="dossier-intro-row">
          <div><h2>{t("Карточка клиента")}</h2><p>{t("Актуальный документ, основные данные и быстрые переходы")}</p></div>
          <button type="button" className="dossier-link-button" onClick={()=>changeTab('scans')}><FileSearch size={16}/>{t("Все сканы")} <ChevronRight size={16}/></button>
        </div>
      {selectedScan && (
        <section
          className={`person-scan-preview-card ${
            source === "mobile"
              ? "person-scan-preview-card-mobile"
              : ""
          }`}
        >
          <div className="person-scan-preview-header">
            <div>
              <span className="person-scan-preview-eyebrow">
                {source === "mobile" &&
                requestedScanId ===
                  selectedScan.id
                  ? "MOBILE SCAN RECEIVED"
                  : "SCAN PREVIEW"}
              </span>

              <h2>
                {selectedDocument
                  ? `${documentTypeLabel(selectedDocument.documentType, t)} · ${selectedDocument.documentNumber}`
                  : t("Документ")}
              </h2>

              <p>
                {new Date(selectedScan.createdAt).toLocaleString(dateLocale)}
              </p>
            </div>

            <div className="person-scan-preview-actions">
              <Link
                to={`/persons/${encodeURIComponent(person.id)}/scans/${encodeURIComponent(selectedScan.id)}/edit-source`}
                className="person-scan-preview-action"
              >
                <FileText size={16} />{t("Correct recognized data")}
              </Link>
              {selectedImageUrl &&
              !previewFailed && (
                <a
                  href={selectedImageUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="person-scan-preview-action"
                >
                  <ExternalLink size={16} />{t("Open original")}
                </a>
              )}

              {selectedImageUrl &&
              !previewFailed && (
                <button
                  type="button"
                  className="person-scan-preview-action person-scan-preview-action-primary"
                  onClick={() =>
                    setFullSizeOpen(true)
                  }
                >
                  <Maximize2 size={16} />{t("Full size")}
                </button>
              )}
            </div>
          </div>

          <div className="person-scan-preview-body">
            <button
              type="button"
              className="person-scan-image-button"
              onClick={() => {
                if (!previewFailed) {
                  setFullSizeOpen(true);
                }
              }}
            >
              {!previewFailed &&
              selectedImageUrl ? (
                <img
                  src={selectedImageUrl}
                  alt={t("Миниатюра документа")}
                  className="person-scan-preview-image"
                  onError={() =>
                    setPreviewFailed(true)
                  }
                />
              ) : (
                <div className="person-scan-image-unavailable">
                  <ScanLine size={34} />

                  <strong>{t("Preview unavailable")}
                  </strong>

                  <span>{t("This Scan has database metadata, but no linked image file was found.")}
                  </span>
                </div>
              )}
            </button>

            <div className="person-scan-preview-details">
              <div>
                <span>Scan ID</span>
                <strong>
                  {selectedScan.id}
                </strong>
              </div>

              <div>
                <span>{t("File")}</span>
                <strong>
                  {selectedScan.fileName}
                </strong>
              </div>

              <div>
                <span>{t("AI-движок")}</span>
                <strong>
                  {selectedScan.provider ??
                    "—"}
                </strong>
              </div>

              <div>
                <span>{t("Confidence")}</span>
                <strong>
                  {selectedScan.confidence !==
                  null
                    ? `${selectedScan.confidence}%`
                    : "—"}
                </strong>
              </div>
            </div>
          </div>
        </section>
      )}

      <section className="person-info-card">
        <h2>{t("Personal details")}
        </h2>

        <div className="person-info-grid">
          <Info
            label={t("Date of birth")}
            value={
              person.birthDate ??
              "—"
            }
          />

          <Info
            label={t("Sex")}
            value={
              person.sex ??
              "—"
            }
          />

          <Info
            label={t("Nationality")}
            value={
              person.nationality ??
              "—"
            }
          />
        </div>
      </section>

        <section className="dossier-overview-bottom">
          <div className="dossier-overview-chips">
            {categoryCounts.map(item => <button type="button" key={item.value} onClick={()=>{setDocCategory(item.value);changeTab('documents')}}>
              <Tags size={14}/>{t(item.label)}<b>{item.count}</b>
            </button>)}
          </div>
          <div className="dossier-overview-recent">
            <div className="dossier-section-heading"><div><strong>{t("Последние сканирования")}</strong><small>{t("Быстрый доступ к оригиналам")}</small></div><button type="button" onClick={()=>changeTab('scans')}>{t("Посмотреть все →")}</button></div>
            {sortedScans.slice(0,5).map(scan=><button className="dossier-recent-item" type="button" key={scan.id} onClick={()=>selectScan(scan.id)}>
              <ScanLine size={17}/><span>{scan.fileName}</span><small>{shortDate(scan.createdAt, dateLocale)}</small><ChevronRight size={16}/>
            </button>)}
            {sortedScans.length===0 && <p className="dossier-empty">{t("Пока нет сканов.")}</p>}
          </div>
        </section>
      </>}

      {activeTab==='documents' && <><DossierLibrary personId={person.id} /><details className="dossier-legacy"><summary className="dossier-archive-summary">{t("Реестр удостоверений ·")} {documents.length}{t("записей")}</summary><section className="dossier-panel" aria-label={t("Реестр документов")}>
        <div className="dossier-section-heading"><div><h2>{t("Документы клиента")}</h2><p>{t("Паспорт, виза, ВНЖ, регистрация и остальные документы")}</p></div><span className="dossier-count">{sortedDocuments.length}{t("из")} {documents.length}</span></div>
        <div className="dossier-toolbar">
          <label className="dossier-search"><Search size={16}/><input value={docSearch} onChange={e=>setDocSearch(e.target.value)} placeholder={t("Поиск по номеру или типу...")} aria-label={t("Поиск документов")}/></label>
          <label><span>{t("Категория")}</span><select value={docCategory} onChange={e=>setDocCategory(e.target.value as Category)}>{CATEGORY_OPTIONS.map(x=><option key={x.value} value={x.value}>{t(x.label)}</option>)}</select></label>
          <label><span>{t("Порядок")}</span><select value={docSort} onChange={e=>setDocSort(e.target.value as 'new'|'old'|'valid')}><option value="new">{t("Новые сначала")}</option><option value="old">{t("Старые сначала")}</option><option value="valid">{t("По сроку действия")}</option></select></label>
        </div>
        <div className="dossier-doc-grid">
            {sortedDocuments.map(doc=>{
            const category = documentCategory(doc.documentType);
            const history = sortedScans.filter(s=>s.personDocumentId===doc.id);
            return <article className="dossier-doc-card" key={doc.id}>
              <div className="dossier-doc-header"><span className={`dossier-category dossier-category-${category}`}>{t(CATEGORY_LABELS[category])}</span>{isExpired(doc.validUntil) && <span className="dossier-expired">{t("Срок истёк")}</span>}</div>
              <h3>{doc.documentNumber || t('Без номера')}</h3>
              <p className="dossier-doc-raw">{documentTypeLabel(doc.documentType, t)}</p>
              <div className="dossier-doc-meta"><span>{t("Страна:")} <b>{doc.issuingCountry || '—'}</b></span><span>{t("Выдан:")} <b>{shortDate(doc.issueDate, dateLocale)}</b></span><span>{t("Действует до:")} <b>{shortDate(doc.validUntil, dateLocale)}</b></span><span>{t("Сканирований:")} <b>{history.length}</b></span></div>
              <div className="dossier-doc-actions">
                {history[0] ? <button type="button" onClick={()=>selectScan(history[0].id)}>{t("Открыть документ")} <ChevronRight size={15}/></button> : <span>{t("Скан ещё не привязан")}</span>}
              </div>
            </article>;
          })}
        </div>
        {sortedDocuments.length===0 && <p className="dossier-empty">{t("Документы не найдены. Измени фильтры.")}</p>}
      </section></details></>}

      {activeTab==='scans' && <section className="dossier-panel" aria-label={t("История сканирования")}>
        <div className="dossier-section-heading"><div><h2>{t("Все сканирования")}</h2><p>{t("Отбирай по дате и виду документа, без бесконечной прокрутки")}</p></div><span className="dossier-count">{filteredScans.length}{t("из")} {scans.length}</span></div>
        <div className="dossier-toolbar dossier-toolbar-scans">
          <label className="dossier-search"><Search size={16}/><input value={scanSearch} onChange={e=>{setScanSearch(e.target.value);setScanLimit(12)}} placeholder={t("Название файла, Scan ID, номер...")} aria-label={t("Поиск сканов")}/></label>
          <label><span>{t("Период")}</span><select value={scanPeriod} onChange={e=>{setScanPeriod(e.target.value as Period);setScanLimit(12)}}>
            <option value="all">{t("За всё время")}</option><option value="today">{t("Сегодня")}</option><option value="7d">{t("Последние 7 дней")}</option><option value="30d">{t("Последние 30 дней")}</option><option value="exact">{t("Конкретная дата")}</option>
          </select></label>
          {scanPeriod==='exact' && <label><span>{t("Дата сканирования")}</span><input type="date" value={scanExactDate} onChange={e=>{setScanExactDate(e.target.value);setScanLimit(12)}}/></label>}
          <label><span>{t("Тип")}</span><select value={scanCategory} onChange={e=>{setScanCategory(e.target.value as Category);setScanLimit(12)}}>{CATEGORY_OPTIONS.map(x=><option key={x.value} value={x.value}>{t(x.label)}</option>)}</select></label>
          <label><span>{t("Сортировка")}</span><select value={scanSort} onChange={e=>{setScanSort(e.target.value as 'new'|'old');setScanLimit(12)}}><option value="new">{t("Новые сначала")}</option><option value="old">{t("Старые сначала")}</option></select></label>
        </div>
        <div className="dossier-scan-grid">
          {filteredScans.slice(0,scanLimit).map(scan=>{
            const doc = scan.personDocumentId ? docMap.get(scan.personDocumentId) : null;
            const category = documentCategory(doc?.documentType);
            const image = scanLink(API_URL,scan,person.id);
            return <article className="dossier-scan-tile" key={scan.id}>
              <button type="button" className="dossier-scan-preview-btn" onClick={()=>selectScan(scan.id)} aria-label={`${t("Открыть скан")} ${scan.fileName}`}>
                {image ? <img src={image} loading="lazy" alt={t("Миниатюра документа")}/> : <div className="dossier-placeholder"><ScanLine size={27}/><span>{t("Без миниатюры")}</span></div>}
              </button>
              <div className="dossier-scan-tile-content"><span className={`dossier-category dossier-category-${category}`}>{t(CATEGORY_LABELS[category])}</span>
                <h3 title={scan.fileName}>{scan.fileName}</h3><small><CalendarDays size={13}/>{new Date(scan.createdAt).toLocaleString(dateLocale)}</small>
                <button type="button" onClick={()=>selectScan(scan.id)}>{t("Посмотреть")} <ChevronRight size={15}/></button>
              </div>
            </article>;
          })}
        </div>
        {filteredScans.length===0 && <p className="dossier-empty">{t("За выбранный период сканов нет.")}</p>}
        {filteredScans.length>scanLimit && <div className="dossier-more"><button type="button" onClick={()=>setScanLimit(n=>n+12)}>{t("Показать ещё 12 · осталось")} {filteredScans.length-scanLimit}</button></div>}
        {filteredScans.length>0 && <p className="dossier-list-footer">{t("Показано")} {Math.min(scanLimit,filteredScans.length)}{t("из")} {filteredScans.length}{t("сканов")}</p>}
      </section>}

      {activeTab==='contracts' && <section className="dossier-panel">
        <div className="dossier-section-heading"><div><h2>{t("Договоры и подписание")}</h2><p>{t("Новые персональные договоры будут сохраняться здесь из Studio")}</p></div><Link to={studioPath} className="dossier-link-button"><FileText size={16}/>{t("Открыть конструктор")}</Link></div>
        <RemoteSigningContracts personId={person.id} />
        <div className="dossier-legacy">
          <button type="button" onClick={()=>setShowOlderContracts(v=>!v)} aria-expanded={showOlderContracts}>
            <Archive size={18}/><span>{t("Старые договоры прежнего генератора")}</span><b>{contracts.filter(c=>c.templateCode!=='DOCSCAN_REMOTE_V1').length}</b><span>{t(showOlderContracts?'Скрыть':'Показать')}</span>
          </button>
          {showOlderContracts && <div className="dossier-legacy-list">
            {contracts.filter(c=>c.templateCode!=='DOCSCAN_REMOTE_V1').length===0 && <p>{t("Активных старых договоров нет.")}</p>}
            {contracts.filter(c=>c.templateCode!=='DOCSCAN_REMOTE_V1').slice().sort((a,b)=>new Date(b.updatedAt||b.createdAt).getTime()-new Date(a.updatedAt||a.createdAt).getTime()).map(contract=>{
              const previewType = contract.contractType==='DPČ'?'DPC':contract.contractType;
              const canRemove = ['draft','generated','pending_signature'].includes(contract.status) && !contract.outputFilePath;
              return <div className="dossier-contract-record" key={contract.id}>
                <Link className="dossier-legacy-row" to={`/contract-preview?type=${encodeURIComponent(previewType)}&contractId=${encodeURIComponent(contract.id)}`}>
                  <FileText size={17}/><span><b>{contract.contractType} · {contract.id}</b><small>{shortDate(contract.createdAt, dateLocale)}{t("· старая запись:")} {contractStatusLabel(contract.status, t)}</small></span><ChevronRight size={15}/>
                </Link>
                <button type="button" className="dossier-contract-delete" disabled={!canRemove}
                  title={canRemove ? t('В корзину') : t('Подписанные, напечатанные и архивные договоры защищены')}
                  onClick={()=>{setLegacyError('');setLegacyConfirm('');setLegacyTarget({id:contract.id,name:contract.contractType+' · '+contract.id,action:'remove'});}}>
                  <Trash2 size={16}/>{t("Удалить")}
                </button>
              </div>;
            })}
          </div>}
          <div className="dossier-contract-trash-actions">
            <button type="button" onClick={()=>setShowLegacyTrash(v=>!v)}>
              <RotateCcw size={16}/>{t("Корзина договоров")} {legacyTrash.length ? `(${legacyTrash.length})` : ''}
            </button>
            <small>{t("Удалённые договоры можно восстановить")}</small>
          </div>
          {showLegacyTrash && <div className="dossier-contract-trash-list">
            {!legacyTrash.length && <p>{t("Корзина договоров пуста.")}</p>}
            {legacyTrash.map(item=><div className="dossier-contract-trash-item" key={item.contractId}>
              <div><strong>{item.contractType} · {item.contractId}</strong>
                <small>{t("Удалён:")} {shortDate(item.deletedAt, dateLocale)} · {t(item.state==='blocked' ? 'очистка заблокирована' : 'в корзине')}</small></div>
              <button type="button" disabled={!item.canRestore} onClick={()=>{setLegacyError('');setLegacyConfirm('');setLegacyTarget({id:item.contractId,name:item.contractType+' · '+item.contractId,action:'restore'});}}>
                <RotateCcw size={15}/>{t("Восстановить")}</button>
            </div>)}
          </div>}
          {legacyError && !legacyTarget && <p className="dossier-contract-error" role="alert">{legacyError}</p>}
        </div>
        {legacyTarget && <div className="dossier-contract-confirm-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget && !legacyBusy){setLegacyTarget(null);setLegacyConfirm('');}}}>
          <section className="dossier-contract-confirm" role="dialog" aria-modal="true" aria-labelledby="dossier-contract-confirm-title">
            <div className="dossier-contract-confirm-title"><AlertTriangle size={25}/><h3 id="dossier-contract-confirm-title">{t(legacyTarget.action==='remove'?'Удалить старый договор?':'Восстановить договор?')}</h3></div>
            <p>{legacyTarget.name}</p>
            <p>{t(legacyTarget.action==='remove'?'Договор будет скрыт из активного списка и перемещён в корзину. Остальные документы человека останутся нетронутыми.':'Договор снова появится в старом архиве клиента.')}</p>
            <label htmlFor="dossier-contract-confirm-input">{t("Введите")} <b>{legacyTarget.action==='remove'?'УДАЛИТЬ':'ВОССТАНОВИТЬ'}</b></label>
            <input id="dossier-contract-confirm-input" autoFocus value={legacyConfirm} onChange={e=>setLegacyConfirm(e.target.value)} placeholder={legacyTarget.action==='remove'?'УДАЛИТЬ':'ВОССТАНОВИТЬ'}/>
            {legacyError && <p className="dossier-contract-error" role="alert">{legacyError}</p>}
            <div className="dossier-contract-confirm-actions">
              <button type="button" disabled={legacyBusy} onClick={()=>{setLegacyTarget(null);setLegacyConfirm('');setLegacyError('');}}>{t("Отмена")}</button>
              <button type="button" className={legacyTarget.action==='remove'?'danger':'restore'} disabled={legacyBusy || legacyConfirm!==(legacyTarget.action==='remove'?'УДАЛИТЬ':'ВОССТАНОВИТЬ')} onClick={()=>void performLegacyAction()}>
                {legacyBusy?t('Выполняется…'):t(legacyTarget.action==='remove'?'В корзину':'Восстановить')}</button>
            </div>
          </section>
        </div>}

      </section>}

      {activeTab==='manage' && <section className="dossier-panel"><div className="dossier-section-heading"><div><h2>{t("Управление карточкой")}</h2><p>{t("Удаление, временная корзина и восстановление с подтверждением")}</p></div></div>
        <PersonTrashManager personId={person.id} fullName={fullName} contractsCount={data.contractsDeleteBlockCount ?? contracts.length} onDeleted={()=>setArchivedSelf(true)}/>
      </section>}

      {fullSizeOpen &&
        selectedImageUrl &&
        !previewFailed && (
          <div
            className="person-scan-modal"
            role="dialog"
            aria-modal="true"
            aria-label={t("Полный размер")}
            onClick={() =>
              setFullSizeOpen(false)
            }
          >
            <button
              type="button"
              className="person-scan-modal-close"
              onClick={() =>
                setFullSizeOpen(false)
              }
              aria-label={t("Закрыть")}
            >
              <X size={22} />
            </button>

            <img
              src={selectedImageUrl}
              alt={t("Полный размер")}
              className="person-scan-modal-image"
              onClick={(event) =>
                event.stopPropagation()
              }
              onError={() => {
                setPreviewFailed(true);
                setFullSizeOpen(false);
              }}
            />
          </div>
        )}
    </div>
  );
}

function Info({label,value}:{label:string;value:string}){
  return <div className="person-info-item"><span>{label}</span><strong>{value}</strong></div>;
}
