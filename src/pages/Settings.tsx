import { useTheme } from "../theme/theme";
import { useLanguage } from "../i18n/language";
import type { Translate } from "../i18n/language";
import type { ReadinessPayload } from "../system/systemStatus";
import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  Activity,
  CheckCircle2,
  ChevronRight,
  Cloud,
  Database,
  ExternalLink,
  FileCheck2,
  FolderArchive,
  HardDrive,
  Info,
  LockKeyhole,
  Languages,
  Sun,
  Moon,
  Monitor,
  RefreshCw,
  ScanLine,
  Server,
  ShieldCheck,
} from "lucide-react";

import "./Settings.css";

const API_BASE = "";

type CheckState = "checking" | "online" | "offline";
type DriveStatus = {
  success?: boolean;
  configured?: boolean;
  available?: boolean;
  connected?: boolean;
  reconnectRequired?: boolean;
  email?: string | null;
  code?: string;
  restrictedAccess?: { reason?: string };
};
type StorageStatus = {
  success?: boolean;
  status?: {
    archive?: { exists?: boolean; items?: number };
    scans?: { exists?: boolean; items?: number };
    ocrPending?: { exists?: boolean; items?: number };
    ocrByName?: { exists?: boolean; items?: number };
  };
};

type SettingsStatus = {
  backend: CheckState;
  database: CheckState;
  ocr: "checking" | "available" | "disabled" | "failed";
  googleLogin: "checking" | "configured" | "not_configured";
  drive: "checking" | "connected" | "reconnect" | "disconnected" | "unconfigured" | "restricted" | "conflict" | "offline";
  driveEmail: string | null;
  storage: CheckState;
  storageData: StorageStatus | null;
};

const INITIAL_STATUS: SettingsStatus = {
  backend: "checking",
  database: "checking",
  ocr: "checking",
  googleLogin: "checking",
  drive: "checking",
  driveEmail: null,
  storage: "checking",
  storageData: null,
};

async function readApi(path: string, signal: AbortSignal): Promise<unknown> {
  const response = await fetch(`${API_BASE}${path}`, {
    method: "GET",
    cache: "no-store",
    credentials: "include",
    signal,
  });
  if (!response.ok && response.status !== 409 && response.status !== 503) {
    throw new Error(`HTTP ${response.status}`);
  }
  return response.json();
}

function StatusPill({ status, title }: { status: "good" | "warn" | "muted" | "load"; title: string }) {
  return <span className={`settings-pill settings-pill--${status}`}>
    <span className="settings-pill__dot" aria-hidden="true" />{title}
  </span>;
}

function statusFromCheck(state: CheckState, t: Translate) {
  if (state === "checking") return <StatusPill status="load" title={t('Checking')} />;
  if (state === "online") return <StatusPill status="good" title={t('Available')} />;
  return <StatusPill status="warn" title={t('Unavailable')} />;
}

function useSettingsStatus() {
  const [status, setStatus] = useState<SettingsStatus>(INITIAL_STATUS);
  const [lastChecked, setLastChecked] = useState<Date | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const refresh = useCallback(async (signal?: AbortSignal) => {
    const controller = new AbortController();
    if (signal?.aborted) controller.abort();
    signal?.addEventListener("abort", () => controller.abort(), { once: true });
    const activeSignal = controller.signal;
    setRefreshing(true);
    const timer = window.setTimeout(() => controller.abort(), 7500);
    const results = await Promise.allSettled([
      readApi("/health/ready", activeSignal),
      readApi("/api/cloud/drive/status", activeSignal),
      readApi("/api/workspace/storage/status", activeSignal),
    ]);
    window.clearTimeout(timer);
    if (activeSignal.aborted) { setRefreshing(false); return; }

    const [health, drive, storage] = results;
    const healthData = health.status === "fulfilled" ? health.value as ReadinessPayload & { status?: string } : null;
    const driveData = drive.status === "fulfilled" ? drive.value as DriveStatus : null;
    const storageData = storage.status === "fulfilled" ? storage.value as StorageStatus : null;
    setStatus({
      backend: healthData?.checks ? "online" : "offline",
      database: healthData?.checks?.database === "ok" ? "online" : healthData ? "offline" : "checking",
      ocr: healthData?.checks?.ocr === "ok"
        ? "available"
        : healthData?.checks?.ocr === "disabled" ? "disabled" : healthData ? "failed" : "checking",
      googleLogin: healthData?.capabilities?.googleLogin?.status === "configured"
        ? "configured"
        : healthData ? "not_configured" : "checking",
      drive: driveData?.code === "GOOGLE_DRIVE_IDENTITY_CONFLICT"
        ? "conflict"
        : !driveData?.success
          ? "offline"
          : driveData.configured === false
            ? "unconfigured"
            : driveData.available === false
              ? "restricted"
              : driveData.reconnectRequired
                ? "reconnect"
                : driveData.connected ? "connected" : "disconnected",
      driveEmail: driveData?.connected ? (driveData.email ?? null) : null,
      storage: storageData?.success === true && storageData.status?.archive?.exists === true ? "online" : "offline",
      storageData: storageData?.success ? storageData : null,
    });
    setLastChecked(new Date());
    setRefreshing(false);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void refresh(controller.signal);
    return () => controller.abort();
  }, [refresh]);

  return { status, refresh, lastChecked, refreshing };
}

function SectionHeading({ eyebrow, title, description }: { eyebrow: string; title: string; description: string }) {
  return <div className="settings-section-heading">
    <div className="settings-eyebrow">{eyebrow}</div>
    <h2>{title}</h2><p>{description}</p>
  </div>;
}

export default function Settings() {
  const { language, setLanguage, t } = useLanguage();
  const { mode: themeMode, resolved: activeTheme, setMode: setThemeMode } = useTheme();
  const { status, refresh, lastChecked, refreshing } = useSettingsStatus();

  const drivePill = status.drive === "connected"
    ? <StatusPill status="good" title={t("Connected")} />
    : status.drive === "conflict"
      ? <StatusPill status="warn" title={t("Connection conflict")} />
    : status.drive === "reconnect"
      ? <StatusPill status="warn" title={t("Reconnect required")} />
    : status.drive === "restricted"
      ? <StatusPill status="warn" title={t("Google Drive approval pending")} />
    : status.drive === "checking"
      ? <StatusPill status="load" title={t('Checking')} />
      : status.drive === "offline"
        ? <StatusPill status="warn" title={t("Unable to check")} />
        : <StatusPill status="muted" title={status.drive === "unconfigured" ? t("Not configured") : t("Not connected")} />;
  const ocrPill = status.ocr === "available"
    ? <StatusPill status="good" title={t("Available")} />
    : status.ocr === "disabled"
      ? <StatusPill status="warn" title={t("OCR configuration incomplete")} />
      : status.ocr === "failed"
        ? <StatusPill status="warn" title={t("Unavailable")} />
        : <StatusPill status="load" title={t("Checking")} />;
  const loginPill = status.googleLogin === "configured"
    ? <StatusPill status="good" title={t("Available")} />
    : status.googleLogin === "not_configured"
      ? <StatusPill status="warn" title={t("Not configured")} />
      : <StatusPill status="load" title={t("Checking")} />;

  return (
    <div className="settings-page">
      <header className="settings-hero">
        <div className="settings-hero__content">
          <div className="settings-eyebrow"><ShieldCheck size={14} />{t('Scanviora AI WORKSPACE')}</div>
          <h1>{t('Settings & integrations')}</h1>
          <p>{t('Manage your document workspace, cloud integrations, appearance and local storage. Your documents stay under your control.')}</p>
          <div className="settings-hero__tags"><span><LockKeyhole size={15} />{t('Local-first storage')}</span><span><ScanLine size={15} />{t('Human-verified AI recognition')}</span></div>
        </div>
        <div className="settings-hero__art" aria-hidden="true"><Server size={58} strokeWidth={1.35} /></div>
      </header>

      <div className="settings-toolbar">
        <div><span className="settings-toolbar__label">{t('SYSTEM OVERVIEW')}</span><p>{t('Live checks from your local Scanviora AI backend.')}</p></div>
        <div className="settings-toolbar__action">
          {lastChecked && <span className="settings-time">{t("Checked")} {lastChecked.toLocaleTimeString(language === "cs" ? "cs-CZ" : language === "ru" ? "ru-RU" : "en-US")}</span>}
          <button className="settings-button settings-button--secondary" type="button" onClick={() => void refresh()} disabled={refreshing}>
            <RefreshCw size={16} className={refreshing ? "settings-spin" : ""} /> {refreshing ? t('Checking...') : t('Refresh status')}
          </button>
        </div>
      </div>

      <div className="settings-status-grid">
        <div className="settings-mini-card"><div className="settings-mini-card__icon"><Activity size={21} /></div><div><span>Scanviora AI API</span><strong>{status.backend === "online" ? t('Backend running') : status.backend === "checking" ? t('Connecting...') : t('Backend not reachable')}</strong></div>{statusFromCheck(status.backend, t)}</div>
        <div className="settings-mini-card"><div className="settings-mini-card__icon"><Database size={21} /></div><div><span>{t("Database")}</span><strong>{status.database === "online" ? t("Available") : status.database === "checking" ? t("Checking...") : t("Database unavailable")}</strong></div>{statusFromCheck(status.database, t)}</div>
        <div className="settings-mini-card"><div className="settings-mini-card__icon"><ScanLine size={21} /></div><div><span>{t("Gemini OCR")}</span><strong>{status.ocr === "available" ? t("Available") : status.ocr === "disabled" ? t("OCR configuration incomplete") : status.ocr === "failed" ? t("Unavailable") : t("Checking...")}</strong></div>{ocrPill}</div>
        <div className="settings-mini-card"><div className="settings-mini-card__icon"><LockKeyhole size={21} /></div><div><span>{t("Google Login")}</span><strong>{status.googleLogin === "configured" ? t("Available") : status.googleLogin === "not_configured" ? t("Not configured") : t("Checking...")}</strong></div>{loginPill}</div>
        <div className="settings-mini-card"><div className="settings-mini-card__icon"><HardDrive size={21} /></div><div><span>{t('LOCAL ARCHIVE')}</span><strong>{status.storage === "online" ? t('Storage available') : status.storage === "checking" ? t('Checking storage...') : t('Not verified')}</strong></div>{statusFromCheck(status.storage, t)}</div>
        <div className="settings-mini-card"><div className="settings-mini-card__icon"><Cloud size={21} /></div><div><span>GOOGLE DRIVE</span><strong>{status.driveEmail ?? (status.drive === "connected" ? t('Account linked') : t('Cloud integration'))}</strong></div>{drivePill}</div>
      </div>


      <section className="settings-section" id="languages">
        <SectionHeading eyebrow={t("00 / LANGUAGE")} title={t("Language & region")} description={t("Select the language of Scanviora AI. Changes take effect immediately and stay after restarting the browser.")} />
        <div className="settings-panel settings-languages-panel">
          <div className="settings-languages-header">
            <div className="settings-feature__icon"><Languages size={22} /></div>
            <div><h3>{t("Interface language")}</h3><p>{t("Applied immediately")}</p></div>
          </div>
          <div className="settings-language-options" role="radiogroup" aria-label={t("Interface language")}>
            {([
              { code: "en", label: "English", secondary: "English" },
              { code: "cs", label: "Čeština", secondary: "Czech" },
              { code: "ru", label: "Русский", secondary: "Russian" },
            ] as const).map((option) => (
              <button key={option.code} type="button" role="radio" aria-checked={language === option.code}
                className={`settings-language-option ${language === option.code ? "settings-language-option--selected" : ""}`}
                onClick={() => setLanguage(option.code)}>
                <span className="settings-language-option__code">{option.code.toUpperCase()}</span>
                <span className="settings-language-option__name">{option.label}</span>
                {language === option.code && <CheckCircle2 size={18} aria-hidden="true" />}
              </button>
            ))}
          </div>
          <p className="settings-language-note"><Info size={16} />{t("The language applies to Settings, navigation, Home, New Document, Review, People, History and Contracts. Other detail screens will follow.")}</p>
          <p className="settings-language-note"><ShieldCheck size={16} />{t("Recognition is independent of interface language. Identity names stay in Latin characters; saved recognition data is never translated.")}</p>
        </div>
      </section>

      <section className="settings-section" id="appearance">
        <SectionHeading
          eyebrow={{ru: "00 / ОФОРМЛЕНИЕ", cs: "00 / VZHLED", en: "00 / APPEARANCE"}[language]}
          title={{ru: "Тема оформления", cs: "Vzhled aplikace", en: "Appearance"}[language]}
          description={{ru: "Тема применяется ко всему Scanviora AI и сохраняется после перезапуска.", cs: "Motiv platí pro celý Scanviora AI a zůstane uložen i po restartu.", en: "Theme applies to all Scanviora AI screens and stays after restarting."}[language]}
        />
        <div className="settings-panel">
          <div className="settings-theme-options" role="group" aria-label={{ru:"Тема оформления",cs:"Vzhled aplikace",en:"Appearance"}[language]}>
            {([
              {value:"dark", Icon:Moon, en:"Dark", cs:"Tmavý", ru:"Тёмная"},
              {value:"light", Icon:Sun, en:"Light", cs:"Světlý", ru:"Светлая"},
              {value:"system", Icon:Monitor, en:"System", cs:"Podle systému", ru:"Системная"},
            ] as const).map(({value, Icon, ...labels}) => (
              <button key={value} type="button" className={`settings-theme-option ${themeMode === value ? "settings-theme-option--selected" : ""}`}
                aria-pressed={themeMode === value} onClick={() => setThemeMode(value)}>
                <Icon size={21} aria-hidden="true" />
                <span>{labels[language]}</span>
                {themeMode === value && <CheckCircle2 size={17} className="settings-theme-check" aria-hidden="true" />}
              </button>
            ))}
          </div>
          <p className="settings-theme-note">
            {({ru:`Сейчас: ${activeTheme === "dark" ? "тёмная" : "светлая"}. Листы договоров и PDF остаются белыми для печати.`,
              cs:`Nyní: ${activeTheme === "dark" ? "tmavý" : "světlý"}. Smlouvy a PDF zůstanou bílé pro tisk.`,
              en:`Active: ${activeTheme}. Contract paper and PDF remain white for printing.`})[language]}
          </p>
        </div>
      </section>

      <section className="settings-section" id="ocr">
        <SectionHeading eyebrow={t('01 / INTELLIGENCE')} title={t('AI recognition & document processing')} description={t('Recognize documents with the configured AI engine and verify extracted fields before saving.')} />
        <div className="settings-panel settings-split">
          <div className="settings-feature"><div className="settings-feature__icon"><ScanLine size={22} /></div><h3>{t('Document types')}</h3><div className="settings-feature-row"><CheckCircle2 size={16} />{t('Passport — field extraction')}</div><div className="settings-feature-row"><CheckCircle2 size={16} />{t('Visa — MRZ and visual text')}</div><div className="settings-feature-row settings-feature-row--muted"><Info size={16} />{t('National ID / residence permit — verify extracted fields')}</div></div>
          <div className="settings-feature"><div className="settings-feature__icon"><FileCheck2 size={22} /></div><h3>{t('Recognition policy')}</h3><p>{t('Latin-only identity names. Do not invent missing values. Check document numbers, dates and uncertain MRZ fields manually.')}</p><div className="settings-note"><ShieldCheck size={17} /><span>{t('API status alone does not confirm recognition quality. Check the AI engine and review document fields.')}</span></div><Link className="settings-text-link" to="/new">{t('Open scanner')}<ChevronRight size={16} /></Link></div>
        </div>
      </section>

      <section className="settings-section" id="storage">
        <SectionHeading eyebrow={t('02 / LOCAL DATA')} title={t('Storage & database')} description={t('Your database stores records and relationships; the scanned images are kept in the local archive.')} />
        <div className="settings-panel settings-storage-panel">
          <div className="settings-storage-top"><div className="settings-feature__icon"><FolderArchive size={23} /></div><div><h3>{t('Document archive')}</h3><p>{status.storage === "online" ? t('Local directory accessible to the backend') : t('Storage check not available')}</p></div>{statusFromCheck(status.storage, t)}</div>
          <div className="settings-storage-stats"><div><span>{t('Archive folders')}</span><strong>{status.storageData?.status?.archive?.items ?? "—"}</strong></div><div><span>{t('Legacy scan files')}</span><strong>{status.storageData?.status?.scans?.items ?? "—"}</strong></div><div><span>{t('Recognition cache files')}</span><strong>{status.storageData?.status?.ocrByName?.items ?? "—"}</strong></div></div>
          <div className="settings-info-line"><Database size={17} /><span>{t('PostgreSQL connection health is not exposed by the current read-only diagnostics. No database contents are fetched on this page.')}</span></div>
          <div className="settings-info-line"><LockKeyhole size={17} /><span>{t('No files are deleted, moved or uploaded to Drive by Settings. Verified backup and restore will be a separate feature.')}</span></div>
          <Link className="settings-text-link" to="/history">{t('View scan history')}<ChevronRight size={16} /></Link>
        </div>
      </section>

      <section className="settings-section" id="cloud">
        <SectionHeading eyebrow={t('03 / INTEGRATIONS')} title={t('Cloud services')} description={t("Google Drive is an optional source of documents, not Scanviora AI's primary storage.")} />
        <div className="settings-panel settings-cloud-panel"><div className="settings-cloud-icon"><Cloud size={26} /></div><div><h3>{t("Google Drive")}</h3><p>{status.driveEmail ? `${t("Connected as")} ${status.driveEmail}` : status.drive === "reconnect" ? t("Google Drive authorization expired. Reconnect the account.") : status.drive === "restricted" ? t("Google Drive restricted-scope access is pending Google verification and CASA approval.") : status.drive === "unconfigured" ? t("Google Drive needs to be configured") : t('Browse and import selected files with read-only access.')}</p><div className="settings-feature-row"><ShieldCheck size={16} />{t('No automatic uploads or Drive file deletions')}</div></div>{drivePill}<Link to="/cloud-storage" className="settings-button settings-button--secondary">{status.drive === "reconnect" ? t('Reconnect Google Drive') : t('Manage Drive')}<ExternalLink size={16} /></Link></div>
      </section>

      <section className="settings-section" id="account-deletion">
        <SectionHeading
          eyebrow={t("04 / ACCOUNT")}
          title={t("Account deletion")}
          description={t("Review the exact deletion scope, retention exceptions and Google Drive revocation before permanently deleting your account.")}
        />
        <div className="settings-panel">
          <div className="settings-feature-row">
            <ShieldCheck size={17} />
            {t("Deletion requires your current password or a recent Google sign-in, explicit confirmation, and workspace ownership checks.")}
          </div>
          <Link className="settings-button settings-button--secondary" to="/delete-account">
            {t("Open account deletion")}<ChevronRight size={16} />
          </Link>
        </div>
      </section>

   

    
    </div>

  );
}
