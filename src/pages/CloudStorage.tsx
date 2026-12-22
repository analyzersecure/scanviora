import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  ChevronRight,
  Cloud,
  ExternalLink,
  File as FileIcon,
  FileImage,
  FileSpreadsheet,
  FileText,
  Folder,
  HardDrive,
  ScanLine,
  LoaderCircle,
  LogOut,
  RefreshCw,
  Search,
  ShieldCheck,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { motion, useReducedMotion } from "motion/react";
import { Link, useNavigate } from "react-router-dom";
import { useScanFlow } from "../context/ScanFlowContext";
import { useLanguage } from "../i18n/language";
import { recognizeDocument } from "../../server/ocr/ocrApi";

import "./CloudStorage.css";

// Route Google Drive through the same origin as the React app.
// Vite proxies /api/cloud to Fastify in development; production must proxy it too.
// Do not call port 3001 directly from the browser (cross-origin cookies/CORS).
const API_URL = window.location.origin;

const FOLDER_MIME = "application/vnd.google-apps.folder";

interface DriveFile {
  id: string;
  name: string;
  mimeType: string;
  modifiedTime?: string;
  size?: string | number;
  webViewLink?: string;
  thumbnailLink?: string;
  description?: string;
  iconLink?: string;
}

type ConnectionState =
  | "idle"
  | "checking"
  | "backend-missing"
  | "not-configured"
  | "disconnected"
  | "connected"
  | "conflict"
  | "restricted"
  | "error";

type FileFilter = "all" | "folders" | "documents" | "images" | "other";

type DriveGeminiCompliance = {
  approved: boolean;
  reason: string;
  serviceTier: string;
};

interface FolderCrumb {
  id: string;
  label: string;
}

function driveFileType(file: DriveFile): FileFilter {
  if (file.mimeType === FOLDER_MIME) return "folders";
  if (file.mimeType.startsWith("image/")) return "images";
  if (
    file.mimeType === "application/pdf" ||
    file.mimeType.includes("document") ||
    file.mimeType.includes("wordprocessingml") ||
    file.mimeType.includes("spreadsheet") ||
    file.mimeType.includes("presentation") ||
    file.mimeType.includes("msword") ||
    file.mimeType.includes("text/")
  ) {
    return "documents";
  }
  return "other";
}

function FileGlyph({ file, size = 21 }: { file: DriveFile; size?: number }) {
  if (file.mimeType === FOLDER_MIME) return <Folder size={size} />;
  if (file.mimeType.startsWith("image/")) return <FileImage size={size} />;
  if (file.mimeType.includes("spreadsheet") || file.mimeType.includes("excel")) {
    return <FileSpreadsheet size={size} />;
  }
  if (file.mimeType === "application/pdf" || file.mimeType.includes("document")) {
    return <FileText size={size} />;
  }
  return <FileIcon size={size} />;
}

function formatSize(value?: string | number) {
  if (value == null) return "—";
  const bytes = Number(value);
  if (!Number.isFinite(bytes) || bytes < 0) return "—";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatDate(value?: string, language: "en" | "cs" | "ru" = "en") {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : date.toLocaleDateString(language === "ru" ? "ru-RU" : language === "cs" ? "cs-CZ" : "en-US");
}

function safeDriveLink(value?: string) {
  if (!value) return null;
  try {
    const url = new URL(value);
    if (
      url.protocol === "https:" &&
      (url.hostname === "drive.google.com" ||
        url.hostname === "docs.google.com" ||
        url.hostname.endsWith(".google.com"))
    ) {
      return url.href;
    }
  } catch {
    // An untrusted/invalid URL must not be opened from our app.
  }
  return null;
}

function extractApiError(value: unknown, fallback: string) {
  if (typeof value === "object" && value !== null) {
    const record = value as Record<string, unknown>;
    if (typeof record.error === "string") return record.error;
    if (typeof record.message === "string") return record.message;
  }
  return fallback;
}

function driveConfigurationMessage(code: string, language: "en" | "cs" | "ru") {
  if (code === "REDIRECT_ORIGIN_MISMATCH") {
    return {
      en: "Google Drive callback uses a different hostname. Set the app and callback to the same host, for example both to localhost.",
      cs: "Callback Disku Google používá jiný hostname. Aplikace i callback musí používat stejný host, například localhost.",
      ru: "Callback Google Drive использует другой hostname. Приложение и callback должны использовать один хост, например localhost.",
    }[language];
  }
  if (code === "OAUTH_CLIENT_MISSING") {
    return {
      en: "Google Drive client ID or client secret is missing.",
      cs: "Chybí client ID nebo client secret Disku Google.",
      ru: "Не задан client ID или client secret Google Drive.",
    }[language];
  }
  return {
    en: "Google Drive OAuth configuration is invalid. Check the callback URI and encryption key.",
    cs: "Konfigurace OAuth Disku Google je neplatná. Zkontrolujte callback URI a šifrovací klíč.",
    ru: "Конфигурация OAuth Google Drive неверна. Проверьте callback URI и ключ шифрования.",
  }[language];
}

export default function CloudStorage() {
  const prefersReducedMotion = useReducedMotion();
  const navigate = useNavigate();
  const { t, language } = useLanguage();
  const { setDocument, setDocumentType, setOCRResult } = useScanFlow();
  const [importBusy, setImportBusy] = useState(false);
  const [importError, setImportError] = useState("");
  const [connection, setConnection] = useState<ConnectionState>("idle");
  const [account, setAccount] = useState("");
  const [connectionError, setConnectionError] = useState("");
  const [oauthStarting, setOauthStarting] = useState(false);
  const [googleClientId, setGoogleClientId] = useState("");
  const [disconnectDialog, setDisconnectDialog] = useState(false);
  const [disconnectBusy, setDisconnectBusy] = useState(false);
  const [disconnectError, setDisconnectError] = useState("");
  const [driveGemini, setDriveGemini] = useState<DriveGeminiCompliance>({
    approved: false,
    reason: "NOT_CHECKED",
    serviceTier: "unverified",
  });
  const disconnectCloseRef = useRef<HTMLButtonElement>(null);
  // Restore the connection status automatically on every visit.
  // The backend checks credentials for the authenticated workspace;
  // OAuth consent is requested only when the user explicitly clicks Connect.
  const [connectionRequest, setConnectionRequest] = useState<{
    mode: "connect" | "check";
    seq: number;
  } | null>({ mode: "check", seq: 1 });
  const manualLabels = {
    en: { check: "Check connection", pending: "Connect Google Drive to get started", blocked: "Google Drive is unavailable until secure user isolation is completed. Your files were not accessed.", reconnect: "Google Drive authorization expired or was revoked. Reconnect the account." },
    cs: { check: "Ověřit připojení", pending: "Začněte připojením Disku Google", blocked: "Disk Google není dostupný, dokud nebude dokončeno bezpečné oddělení uživatelů. K souborům nebyl přístup.", reconnect: "Autorizace Disku Google vypršela nebo byla zrušena. Připojte účet znovu." },
    ru: { check: "Проверить подключение", pending: "Подключите Google Drive, чтобы начать", blocked: "Google Drive пока недоступен до завершения безопасного разделения пользователей. Доступа к файлам не было.", reconnect: "Срок авторизации Google Drive истёк или доступ был отозван. Подключите аккаунт заново." },
  }[language];

  const [folderTrail, setFolderTrail] = useState<FolderCrumb[]>([
    { id: "root", label: "My Drive" },
  ]);
  const folderId = folderTrail[folderTrail.length - 1].id;

  const [files, setFiles] = useState<DriveFile[]>([]);
  const [nextPageToken, setNextPageToken] = useState<string | null>(null);
  const [filesLoading, setFilesLoading] = useState(false);
  const [loadMoreLoading, setLoadMoreLoading] = useState(false);
  const [filesError, setFilesError] = useState("");
  const [refreshVersion, setRefreshVersion] = useState(0);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<FileFilter>("all");
  const [selectedId, setSelectedId] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    async function loadCompliance() {
      try {
        const response = await fetch(`${API_URL}/api/cloud/drive/compliance`, {
          credentials: "include",
          cache: "no-store",
          signal: controller.signal,
        });
        const body = await response.json().catch(() => null) as Record<string, unknown> | null;
        const value = body?.driveGeminiProcessing;
        if (!response.ok || !value || typeof value !== "object") throw new Error("unavailable");
        const record = value as Record<string, unknown>;
        setDriveGemini({
          approved: record.approved === true,
          reason: typeof record.reason === "string" ? record.reason : "SERVICE_TIER_UNVERIFIED",
          serviceTier: typeof record.serviceTier === "string" ? record.serviceTier : "unverified",
        });
      } catch {
        if (!controller.signal.aborted) {
          setDriveGemini({ approved: false, reason: "COMPLIANCE_CHECK_UNAVAILABLE", serviceTier: "unverified" });
        }
      }
    }
    void loadCompliance();
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (!disconnectDialog) return;
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    disconnectCloseRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !disconnectBusy) {
        event.preventDefault();
        setDisconnectDialog(false);
      }
      if (event.key !== "Tab") return;
      const dialog = document.getElementById("drive-disconnect-dialog");
      if (!dialog) return;
      const focusable = Array.from(dialog.querySelectorAll<HTMLButtonElement>("button:not([disabled])"));
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      if (previousFocus?.isConnected) previousFocus.focus();
    };
  }, [disconnectDialog, disconnectBusy]);

  useEffect(() => {
    if ((window as unknown as { google?: unknown }).google) return;
    if (document.querySelector('script[data-google-identity-services]')) return;
    const script = document.createElement("script");
    script.src = "https://accounts.google.com/gsi/client";
    script.async = true;
    script.defer = true;
    script.dataset.googleIdentityServices = "true";
    document.head.append(script);
  }, []);

  useEffect(() => {
    if (!connectionRequest) return;
    const controller = new AbortController();

    async function checkConnection() {
      setConnection("checking");
      setConnectionError("");
      try {
        const response = await fetch(`${API_URL}/api/cloud/drive/status`, {
          credentials: "include",
          signal: controller.signal,
          cache: "no-store",
        });
        if (response.status === 423) {
          setConnection("backend-missing");
          setConnectionError(manualLabels.blocked);
          return;
        }
        if (response.status === 404) {
          setConnection("backend-missing");
          setConnectionError(t("Google Drive integration is not available in this deployment."));
          return;
        }
        if (response.status === 503) {
          setConnection("not-configured");
          const failure = await response.json().catch(() => null) as Record<string, unknown> | null;
          const configurationCode = typeof failure?.configurationCode === "string"
            ? failure.configurationCode
            : typeof failure?.code === "string" ? failure.code : "";
          setConnectionError(configurationCode
            ? driveConfigurationMessage(configurationCode, language)
            : t("Google Drive needs to be configured"));
          return;
        }
        const body: unknown = await response.json().catch(() => null);
        if (response.status === 409 && typeof body === "object" && body !== null &&
            (body as Record<string, unknown>).code === "GOOGLE_DRIVE_IDENTITY_CONFLICT") {
          setConnection("conflict");
          setConnectionError(extractApiError(body, t("This Google account is already connected to another workspace.")));
          return;
        }
        if (!response.ok) {
          throw new Error(extractApiError(body, `HTTP ${response.status}`));
        }
        if (!body || typeof body !== "object") {
          throw new Error(t("Invalid Google Drive status response."));
        }
        const status = body as Record<string, unknown>;
        if (controller.signal.aborted) return;
        setGoogleClientId(typeof status.browserClientId === "string" ? status.browserClientId : "");
        if (status.configured === false) {
          setAccount("");
          setConnection("not-configured");
          setConnectionError(typeof status.configurationCode === "string"
            ? driveConfigurationMessage(status.configurationCode, language)
            : t("Google Drive needs to be configured"));
          return;
        }
        if (status.available === false) {
          setAccount("");
          setConnection("restricted");
          const restricted = status.restrictedAccess;
          const reason = restricted && typeof restricted === "object"
            && typeof (restricted as Record<string, unknown>).reason === "string"
            ? (restricted as Record<string, unknown>).reason
            : "";
          setConnectionError(t(reason === "CASA_UNVERIFIED"
            ? "Google Drive CASA assessment verification is incomplete."
            : reason === "RESTRICTED_SCOPE_UNVERIFIED"
              ? "Google Drive restricted-scope verification is incomplete."
              : reason === "LIMITED_USE_UNVERIFIED"
                ? "Google Drive Limited Use verification is incomplete."
                : "Google Drive restricted-scope access is pending Google verification and CASA approval."));
          return;
        }
        const connected = status.connected === true;
        setAccount(connected && typeof status.email === "string" ? status.email : "");
        if (status.reconnectRequired === true) {
          setConnectionError(manualLabels.reconnect);
          if (connectionRequest?.mode === "connect") {
            void startLinkedDrive();
          } else {
            setConnection("disconnected");
          }
        } else if (connected) {
          setConnectionError("");
          setConnection("connected");
        } else if (connectionRequest?.mode === "connect") {
          // Redirect only after the user explicitly pressed Connect Drive.
          void startLinkedDrive();
        } else {
          setConnection("disconnected");
        }
      } catch (error) {
        if (controller.signal.aborted) return;
        setConnection("error");
        setConnectionError(error instanceof Error ? error.message : t("Google Drive connection failed."));
      }
    }

    void checkConnection();
    return () => controller.abort();
    // A state-change in language alone must never trigger an additional request.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [connectionRequest]);

  useEffect(() => {
    if (connection !== "connected") return;
    const controller = new AbortController();

    async function readFiles() {
      setFilesLoading(true);
      setFilesError("");
      setSelectedId(null);
      setFiles([]);
      setNextPageToken(null);

      try {
        const url = new URL(`${API_URL}/api/cloud/drive/files`);
        url.searchParams.set("folderId", folderId);
        url.searchParams.set("pageSize", "100");
        const response = await fetch(url.toString(), {
      credentials: "include",
          signal: controller.signal,
          cache: "no-store",
        });
        const body: unknown = await response.json();
        if (!response.ok) throw new Error(extractApiError(body, `HTTP ${response.status}`));
        if (!body || typeof body !== "object") throw new Error(t("Invalid file listing response."));
        const result = body as Record<string, unknown>;
        if (!Array.isArray(result.files)) throw new Error(t("Google Drive file list is unavailable."));
        const validFiles = result.files.filter(
          (file: unknown): file is DriveFile =>
            typeof file === "object" &&
            file !== null &&
            typeof (file as DriveFile).id === "string" &&
            typeof (file as DriveFile).name === "string" &&
            typeof (file as DriveFile).mimeType === "string"
        );
        if (controller.signal.aborted) return;
        setFiles(validFiles);
        setNextPageToken(typeof result.nextPageToken === "string" ? result.nextPageToken : null);
      } catch (error) {
        if (controller.signal.aborted) return;
        setFilesError(error instanceof Error ? error.message : t("Could not load files."));
      } finally {
        if (!controller.signal.aborted) setFilesLoading(false);
      }
    }

    void readFiles();
    return () => controller.abort();
  }, [connection, folderId, refreshVersion, t]);

  const visibleFiles = useMemo(() => {
    const term = search.trim().toLocaleLowerCase();
    return files.filter((file) => {
      if (filter !== "all" && driveFileType(file) !== filter) return false;
      return !term || file.name.toLocaleLowerCase().includes(term);
    });
  }, [files, search, filter]);

  const selectedFile = files.find((file) => file.id === selectedId) ?? null;

  async function loadMore() {
    if (!nextPageToken || loadMoreLoading) return;
    setLoadMoreLoading(true);
    setFilesError("");
    try {
      const url = new URL(`${API_URL}/api/cloud/drive/files`);
      url.searchParams.set("folderId", folderId);
      url.searchParams.set("pageSize", "100");
      url.searchParams.set("pageToken", nextPageToken);
      const response = await fetch(url.toString(), {
      credentials: "include", cache: "no-store" });
      const body: unknown = await response.json();
      if (!response.ok) throw new Error(extractApiError(body, `HTTP ${response.status}`));
      if (!body || typeof body !== "object") throw new Error(t("Invalid file listing response."));
      const result = body as Record<string, unknown>;
      if (!Array.isArray(result.files)) throw new Error(t("Google Drive file list is unavailable."));
      const nextFiles = result.files.filter(
        (file: unknown): file is DriveFile =>
          typeof file === "object" &&
          file !== null &&
          typeof (file as DriveFile).id === "string" &&
          typeof (file as DriveFile).name === "string" &&
          typeof (file as DriveFile).mimeType === "string"
      );
      setFiles((previous) => {
        const known = new Set(previous.map((file) => file.id));
        return [...previous, ...nextFiles.filter((file) => !known.has(file.id))];
      });
      setNextPageToken(typeof result.nextPageToken === "string" ? result.nextPageToken : null);
    } catch (error) {
      setFilesError(error instanceof Error ? error.message : t("Could not load more files."));
    } finally {
      setLoadMoreLoading(false);
    }
  }

  async function importPassport(file: DriveFile) {
    if (importBusy || !file.mimeType.startsWith("image/")) return;
    setImportError("");
    setImportBusy(true);
    try {
      const response = await fetch(
        `${API_URL}/api/cloud/drive/files/${encodeURIComponent(file.id)}/content`,
        { credentials: "include", cache: "no-store" }
      );
      if (!response.ok) {
        let reason: unknown;
        try { reason = await response.json(); } catch { /* non-JSON error */ }
        throw new Error(extractApiError(reason, `${t("Google Drive download failed")} (${response.status})`));
      }
      const mime = response.headers.get("content-type")?.split(";")[0]?.trim() ?? "";
      const driveImportToken = response.headers.get("x-scanviora-drive-import-token") ?? undefined;
      const ext = mime === "image/jpeg" ? "jpg" : mime === "image/png" ? "png" : mime === "image/webp" ? "webp" : null;
      if (!ext) throw new Error(t("Only JPEG, PNG and WEBP passport photos can be recognized."));
      const blob = await response.blob();
      if (!blob.size || blob.size > 14 * 1024 * 1024) throw new Error(t("Invalid image size. 14 MB maximum."));
      // A unique filename is required by the existing V6 OCR staging/cache logic.
      const cleanName = file.name.replace(/\.[^.]+$/, "").replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 85);
      const uniqueName = `docscan_drive_${crypto.randomUUID().slice(0, 12)}_${cleanName || "passport"}.${ext}`;
      const localPhoto = new File([blob], uniqueName, { type: mime, lastModified: Date.now() });
      // Exactly the same OCR endpoint and Review context as a local passport upload.
      const ocr = await recognizeDocument(localPhoto, "passport", { driveImportToken });
      if (!ocr.extracted) {
        throw new Error(t("AI recognition could not extract passport fields. Please try a clearer photo."));
      }
      setDocumentType("passport");
      setDocument(localPhoto);
      setOCRResult(ocr);
      navigate("/review");
    } catch (error) {
      setImportError(error instanceof Error ? error.message : t("Passport import failed."));
    } finally {
      setImportBusy(false);
    }
  }

  function openFolder(file: DriveFile) {
    if (file.mimeType !== FOLDER_MIME) return;
    setFolderTrail((previous) => [...previous, { id: file.id, label: file.name }]);
    setSearch("");
    setFilter("all");
    setSelectedId(null);
  }

  async function startLinkedDrive() {
    if (oauthStarting) return;
    if (!googleClientId) {
      setConnection("error");
      setConnectionError(t("Google Drive connection is not configured."));
      return;
    }
    setOauthStarting(true);
    setConnectionError("");
    try {
      const google = (window as unknown as {
        google?: {
          accounts?: {
            oauth2?: {
              initTokenClient: (options: {
                client_id: string;
                scope: string;
                callback: (response: { access_token?: string; expires_in?: number; scope?: string; error?: string }) => void;
                error_callback?: (error: { message?: string; type?: string }) => void;
              }) => { requestAccessToken: (options: { prompt: string; include_granted_scopes: boolean }) => void };
            };
          };
        };
      }).google;
      const tokenClientFactory = google?.accounts?.oauth2?.initTokenClient;
      if (!tokenClientFactory) throw new Error(t("Google sign-in script is not ready. Refresh the page and try again."));
      const tokenResponse = await new Promise<{ access_token?: string; expires_in?: number; scope?: string; error?: string }>((resolve, reject) => {
        const client = tokenClientFactory({
          client_id: googleClientId,
          scope: "https://www.googleapis.com/auth/drive.readonly",
          callback: resolve,
          error_callback: error => reject(new Error(error.message || error.type || "Google authorization failed.")),
        });
        client.requestAccessToken({ prompt: "consent", include_granted_scopes: true });
      });
      if (!tokenResponse.access_token || tokenResponse.error) {
        throw new Error(tokenResponse.error || "Google Drive access was not granted.");
      }
      const response = await fetch(`${API_URL}/api/cloud/drive/token`, {
        method: "POST",
        credentials: "include",
        cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          accessToken: tokenResponse.access_token,
          expiresIn: tokenResponse.expires_in,
          scope: tokenResponse.scope,
        }),
      });
      const data = await response.json().catch(() => null) as { success?: boolean; email?: unknown; error?: unknown } | null;
      if (!response.ok || data?.success !== true) {
        throw new Error(typeof data?.error === "string" ? data.error : `HTTP ${response.status}`);
      }
      setAccount(typeof data.email === "string" ? data.email : "");
      setConnection("connected");
      setConnectionError("");
      setRefreshVersion(value => value + 1);
    } catch (error) {
      setConnection("error");
      setConnectionError(error instanceof Error ? error.message : t("Google Drive connection failed."));
    } finally {
      setOauthStarting(false);
    }
  }

  function connectDrive() {
    if (connection === "checking") return;
    void startLinkedDrive();
  }

  function checkDrive() {
    if (connection === "checking") return;
    setConnectionRequest((previous) => ({ mode: "check", seq: (previous?.seq ?? 0) + 1 }));
  }

  async function disconnectDrive() {
    setDisconnectBusy(true);
    setDisconnectError("");
    try {
      const response = await fetch(`${API_URL}/api/cloud/drive/disconnect`, {
        method: "POST",
        credentials: "include",
      });
      const body: unknown = await response.json();
      if (!response.ok || (typeof body === "object" && body !== null && (body as Record<string, unknown>).success === false)) {
        throw new Error(extractApiError(body, `HTTP ${response.status}`));
      }
      setConnection("disconnected");
      setFiles([]);
      setNextPageToken(null);
      setSelectedId(null);
      setAccount("");
      setFolderTrail([{ id: "root", label: "My Drive" }]);
      setDisconnectDialog(false);
    } catch (error) {
      setDisconnectError(error instanceof Error ? error.message : t("Disconnect failed."));
    } finally {
      setDisconnectBusy(false);
    }
  }

  function requestDisconnect() {
    setDisconnectError("");
    setDisconnectDialog(true);
  }

  const oauthOutcome = new URLSearchParams(window.location.search).get("drive");
  const oauthMessage = oauthOutcome === "invalid_state"
    ? t("Google sign-in expired or was interrupted. Please connect again.")
    : oauthOutcome === "authorization_denied"
      ? t("Google Drive access was declined. You can try connecting again.")
      : oauthOutcome === "callback_error"
        ? t("Google sign-in could not finish. Check the backend log and OAuth configuration.")
        : oauthOutcome === "link_error"
          ? t("Google Drive permission could not be linked to this account. Please try again.")
        : "";

  const unavailable = connection !== "connected";

  return (
    <main className="cloud-page">
      <div className="cloud-topline">
        <Link to="/app" className="cloud-back-link"><ArrowLeft size={16} />{t("Back to workspace")}</Link>
        <span className="cloud-context"><Cloud size={14} /> Scanviora AI / {t("Storage")}</span>
      </div>

      <motion.section
        className="cloud-hero cloud-welcome-motion"
        initial={prefersReducedMotion ? false : { opacity: 0, y: 18, filter: "blur(7px)" }}
        animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
        transition={prefersReducedMotion ? { duration: 0 } : { duration: 0.65, ease: [0.22, 1, 0.36, 1] }}
        onPointerMove={(event) => {
          if (event.pointerType === "touch" || prefersReducedMotion) return;
          const rect = event.currentTarget.getBoundingClientRect();
          event.currentTarget.style.setProperty("--cloud-pointer-x", `${event.clientX - rect.left}px`);
          event.currentTarget.style.setProperty("--cloud-pointer-y", `${event.clientY - rect.top}px`);
        }}
      >
        <div className="cloud-welcome-aurora" aria-hidden="true" />
        <div className="cloud-welcome-spotlight" aria-hidden="true" />
        <div className="cloud-hero-main">
          <span className="cloud-overline"><Cloud size={15} /> {t("CLOUD WORKSPACE")}</span>
          <h1>{t("One place for all your files.")}</h1>
          <p>{t("Explore documents from Google Drive and keep everything organized alongside your Scanviora AI workspace.")}</p>
          <div className="cloud-hero-points">
            <span><ShieldCheck size={15} /> {t("Read-only access")}</span>
            <span><RefreshCw size={15} /> {t("Refresh")}</span>
          </div>
        </div>
        <div className="cloud-hero-art" aria-hidden="true">
          <div className="cloud-halo cloud-halo-one" />
          <div className="cloud-halo cloud-halo-two" />
          <div className="cloud-art-icon"><Cloud size={62} strokeWidth={1.65} /></div>
          <div className="cloud-art-caption">{t("Your cloud, your workspace.")}</div>
        </div>
      </motion.section>

      <section className="cloud-connection-card" aria-live="polite">
        <div className="cloud-connection-identity">
          <div className="cloud-google-mark" aria-hidden="true"><span>G</span></div>
          <div className="cloud-connection-text">
            <strong>{t("Google Drive")}</strong>
            <span>{account && connection === "connected" ? account : t("Connect your cloud files to Scanviora AI")}</span>
          </div>
        </div>
        <div className="cloud-connection-controls">
          {connection === "checking" && <span className="cloud-state-checking"><LoaderCircle size={15} className="cloud-spin" /> {t("Checking connection")}</span>}
          {connection === "connected" && <span className="cloud-state-connected"><CheckCircle2 size={15} /> {t("Connected")}</span>}
          {connection !== "connected" && connection !== "checking" && (
            <>
              <button type="button" className="cloud-primary-button" onClick={connectDrive} disabled={oauthStarting || connection === "not-configured" || connection === "backend-missing" || connection === "restricted"}>
                {oauthStarting ? <LoaderCircle size={16} className="cloud-spin" /> : null}{oauthStarting ? t("Connecting…") : t("Connect Drive")} <ArrowRight size={16} />
              </button>
              <button type="button" className="cloud-secondary-button" onClick={checkDrive}>
                <RefreshCw size={15} /> {manualLabels.check}
              </button>
            </>
          )}
          {connection === "connected" && (
            <button type="button" className="cloud-secondary-button" onClick={() => setRefreshVersion((value) => value + 1)} disabled={filesLoading}>
              <RefreshCw size={15} className={filesLoading ? "cloud-spin" : ""} /> {t("Refresh")}
            </button>
          )}
          {connection === "connected" && (
            <button type="button" className="cloud-secondary-button" onClick={requestDisconnect}>
              <LogOut size={15} /> {t("Disconnect")}
            </button>
          )}
          {connection === "conflict" && (
            <button type="button" className="cloud-secondary-button" onClick={requestDisconnect}>
              <LogOut size={15} /> {t("Disconnect this copy")}
            </button>
          )}
          {connection === "restricted" && (
            <button type="button" className="cloud-secondary-button" onClick={requestDisconnect}>
              <LogOut size={15} /> {t("Remove saved Drive connection")}
            </button>
          )}
        </div>
      </section>

      {oauthMessage && <div className="cloud-inline-error" role="alert"><AlertCircle size={17} /> {t(oauthMessage)}</div>}

      {unavailable ? (
        <section className="cloud-onboarding">
          <div className="cloud-onboarding-illustration"><HardDrive size={42} strokeWidth={1.5} /></div>
          <h2>
            {connection === "checking" ? t("Checking cloud connection…") :
              connection === "backend-missing" ? t("Cloud integration is not installed yet") :
              connection === "not-configured" ? t("Google Drive needs to be configured") :
              connection === "restricted" ? t("Google Drive restricted-scope access is not released") :
              connection === "conflict" ? t("This Google account is already used by another workspace") :
              connection === "error" ? t("Could not connect to the cloud service") :
              t("Your files, just one connection away")}
          </h2>
          <p>
            {connection === "backend-missing" ?
              (connectionError || t("The Cloud Storage page is ready. The Google Drive API routes still need to be added to the backend before your files can load.")) :
              connection === "not-configured" ?
              (connectionError || t("Add Google OAuth credentials to the server configuration. Connection and file access will then be available here.")) :
              connection === "restricted" ?
              (connectionError || t("Your files were not accessed.")) :
              connection === "conflict" ?
              `${t("Drive access is blocked to protect workspace isolation.")} ${connectionError} ${t("Disconnect this workspace copy, then reconnect the intended account.")}` :
              connection === "error" ?
              `${t("The server connection could not be verified.")} ${t(connectionError)}` :
              connection === "disconnected" ?
              (connectionError || t("Connect your Google account to browse its folders, documents, scans and PDFs without changing your local archive.")) :
              connection === "idle" ? manualLabels.pending :
              t("Scanviora AI is checking whether Google Drive has been connected.")}
          </p>
          <div className="cloud-onboarding-features">
            <div><div className="cloud-feature-icon"><Folder size={20} /></div><strong>{t("Browse folders")}</strong><span>{t("See your Drive files in one clean view")}</span></div>
            <div><div className="cloud-feature-icon"><Search size={20} /></div><strong>{t("Find documents")}</strong><span>{t("Search and filter the loaded results")}</span></div>
            <div><div className="cloud-feature-icon"><ShieldCheck size={20} /></div><strong>{t("Stay in control")}</strong><span>{t("Your local documents stay untouched")}</span></div>
          </div>
        </section>
      ) : (
        <section className="cloud-browser" aria-label={t("Google Drive file browser")}>
          <div className="cloud-browser-heading">
            <div><span className="cloud-section-kicker">{t("YOUR CLOUD LIBRARY")}</span><h2>{t("Files and folders")}</h2></div>
            <span className="cloud-total">{files.length} {t("loaded")} {nextPageToken ? t("(more available)") : ""}</span>
          </div>

          <div className="cloud-browser-tools">
            <label className="cloud-search"><Search size={18} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder={t("Search loaded files…")} aria-label={t("Search loaded files")} /></label>
            <div className="cloud-filter-strip" role="group" aria-label={t("Filter files")}>
              {([
                ["all", "All files"], ["folders", "Folders"], ["documents", "Documents"],
                ["images", "Images"], ["other", "Other"],
              ] as const).map(([value, label]) => (
                <button type="button" key={value} className={filter === value ? "cloud-filter cloud-filter-active" : "cloud-filter"} onClick={() => setFilter(value)}>{t(label)}</button>
              ))}
            </div>
          </div>

          <div className="cloud-crumbs" aria-label={t("Current folder")}>
            {folderTrail.map((crumb, index) => (
              <span key={`${crumb.id}-${index}`} className="cloud-crumb-part">
                {index > 0 && <ChevronRight size={14} />}
                <button type="button" className={index === folderTrail.length - 1 ? "cloud-crumb-current" : ""} onClick={() => {
                  if (index !== folderTrail.length - 1) {
                    setFolderTrail((previous) => previous.slice(0, index + 1));
                    setSelectedId(null);
                  }
                }}>
                  {index === 0 && <HardDrive size={14} />}{index === 0 ? t("My Drive") : crumb.label}
                </button>
              </span>
            ))}
          </div>

          {filesError && <div className="cloud-inline-error" role="alert"><AlertCircle size={17} /> {t(filesError)} <button type="button" onClick={() => setRefreshVersion((value) => value + 1)}>{t("Retry")}</button></div>}

          <div className="cloud-browser-layout">
            <div className="cloud-files-card">
              <div className="cloud-table-header"><span>{t("Name")}</span><span>{t("Modified")}</span><span>{t("Size")}</span></div>
              {filesLoading ? (
                <div className="cloud-files-empty"><LoaderCircle size={32} className="cloud-spin"/><strong>{t("Loading Google Drive…")}</strong><span>{t("Fetching files from your connected account")}</span></div>
              ) : visibleFiles.length === 0 ? (
                <div className="cloud-files-empty"><Folder size={36}/><strong>{t(files.length === 0 ? "This folder is empty" : "No matching files")}</strong><span>{t(files.length === 0 ? "Files from Google Drive will appear here." : "Try a different search or filter.")}</span></div>
              ) : (
                <div className="cloud-file-rows">
                  {visibleFiles.map((file) => (
                    <button type="button" key={file.id} className={`cloud-file-row ${selectedId === file.id ? "cloud-file-row-selected" : ""}`} onClick={() => {
                      if (file.mimeType === FOLDER_MIME) openFolder(file);
                      else { setSelectedId(file.id); setImportError(""); }
                    }}>
                      <span className="cloud-file-name"><span className={`cloud-file-icon cloud-file-icon-${driveFileType(file)}`}><FileGlyph file={file}/></span><span className="cloud-file-name-text"><strong title={file.name}>{file.name}</strong><small>{t(file.mimeType === FOLDER_MIME ? "Folder" : file.mimeType === "application/pdf" ? "PDF document" : file.mimeType.startsWith("image/") ? "Image" : "Document")}</small></span></span>
                      <span className="cloud-file-date">{formatDate(file.modifiedTime, language)}</span>
                      <span className="cloud-file-size">{file.mimeType === FOLDER_MIME ? <ChevronRight size={17}/> : formatSize(file.size)}</span>
                    </button>
                  ))}
                </div>
              )}
              {nextPageToken && !filesLoading && (
                <div className="cloud-load-more"><button type="button" className="cloud-secondary-button" disabled={loadMoreLoading} onClick={() => void loadMore()}>{loadMoreLoading ? <LoaderCircle size={15} className="cloud-spin"/> : <ArrowRight size={15}/>} {t("Load more files")}</button></div>
              )}
            </div>

            <aside className="cloud-details-card">
              {selectedFile ? (
                <>
                  <span className="cloud-details-eyebrow">{t("FILE DETAILS")}</span>
                  <div className="cloud-details-preview"><FileGlyph file={selectedFile} size={52}/></div>
                  <h3 title={selectedFile.name}>{selectedFile.name}</h3>
                  <p>{selectedFile.description || t("Stored in your Google Drive account.")}</p>
                  <div className="cloud-detail-divider" />
                  <div className="cloud-detail-meta"><span>{t("Type")}</span><strong>{selectedFile.mimeType === "application/pdf" ? "PDF" : t(selectedFile.mimeType.startsWith("image/") ? "Image" : "Document")}</strong></div>
                  <div className="cloud-detail-meta"><span>{t("Modified")}</span><strong>{formatDate(selectedFile.modifiedTime, language)}</strong></div>
                  <div className="cloud-detail-meta"><span>{t("Size")}</span><strong>{formatSize(selectedFile.size)}</strong></div>
                  {["image/jpeg", "image/png", "image/webp"].includes(selectedFile.mimeType) && (
                <button type="button" className="cloud-primary-button" style={{ width: "100%", justifyContent: "center", marginTop: 14 }} disabled={importBusy || !driveGemini.approved} onClick={() => void importPassport(selectedFile)}>
                      {importBusy ? <LoaderCircle size={16} className="cloud-spin" /> : <ScanLine size={16} />}
                  {t(importBusy ? "Importing and recognizing…" : driveGemini.approved ? "Import passport to Scanviora AI" : "Drive AI import is paused")}
                    </button>
                  )}
              {["image/jpeg", "image/png", "image/webp"].includes(selectedFile.mimeType) && !driveGemini.approved && (
                <div className="cloud-inline-error" role="status" style={{ marginTop: 12 }}>
                  <AlertCircle size={16}/>
                  {t("Drive browsing remains available. Gemini processing of Drive data is disabled until the service tier and data-processing terms are verified.")}
                </div>
              )}
                  {importError && <div className="cloud-inline-error" role="alert" style={{ marginTop: 12 }}><AlertCircle size={16}/>{t(importError)}</div>}
                  {safeDriveLink(selectedFile.webViewLink) && <a className="cloud-open-link" href={safeDriveLink(selectedFile.webViewLink)!} target="_blank" rel="noopener noreferrer"><ExternalLink size={17}/> {t("Open in Google Drive")} <ArrowRight size={16}/></a>}
                </>
              ) : (
                <div className="cloud-details-empty"><div><FileText size={29}/></div><strong>{t("File preview")}</strong><p>{t("Select a document to view its details and open it in Google Drive.")}</p></div>
              )}
            </aside>
          </div>
          <p className="cloud-footnote"><ShieldCheck size={14}/> {t("Google Drive is read-only. Passport photos are copied locally only after you select Import and confirm the recognition results in Review.")}</p>
        </section>
      )}
      {disconnectDialog && (
        <div className="cloud-modal-backdrop" onMouseDown={event => {
          if (event.target === event.currentTarget && !disconnectBusy) setDisconnectDialog(false);
        }}>
          <section id="drive-disconnect-dialog" className="cloud-disconnect-dialog" role="alertdialog" aria-modal="true" aria-labelledby="drive-disconnect-title" aria-describedby="drive-disconnect-description">
            <span className="cloud-disconnect-glow" aria-hidden="true" />
            <header className="cloud-disconnect-head">
              <span className="cloud-disconnect-icon"><LogOut size={22} /></span>
              <div>
                <span className="cloud-disconnect-kicker">GOOGLE DRIVE</span>
                <h2 id="drive-disconnect-title">{t("Disconnect this Google Drive account from Scanviora AI?")}</h2>
                <p id="drive-disconnect-description">{t("The Drive connection will be removed from this workspace.")}</p>
              </div>
              <button ref={disconnectCloseRef} type="button" className="cloud-disconnect-close" aria-label={t("Close")} disabled={disconnectBusy} onClick={() => setDisconnectDialog(false)}>×</button>
            </header>
            <div className="cloud-disconnect-account"><span>G</span><div><small>{t("Connected Google Drive account")}</small><strong>{account || t("Google Drive")}</strong></div></div>
            <div className="cloud-disconnect-safety"><ShieldCheck size={18}/><span><strong>{t("Your local Scanviora documents stay untouched.")}</strong>{t("Files in Google Drive will not be deleted.")}</span></div>
            {disconnectError && <div className="cloud-disconnect-error" role="alert"><AlertCircle size={16}/>{t(disconnectError)}</div>}
            <footer className="cloud-disconnect-actions">
              <button type="button" className="cloud-disconnect-cancel" disabled={disconnectBusy} onClick={() => setDisconnectDialog(false)}>{t("Keep connection")}</button>
              <button type="button" className="cloud-disconnect-confirm" disabled={disconnectBusy} onClick={() => void disconnectDrive()}>
                {disconnectBusy ? <LoaderCircle size={16} className="cloud-spin"/> : <LogOut size={16}/>}
                {disconnectBusy ? t("Disconnecting…") : t("Disconnect account")}
              </button>
            </footer>
          </section>
        </div>
      )}
    </main>
  );
}
