import { useLanguage } from "../i18n/language";
import {
  ArrowLeft,
  ArrowRight,
  BadgeCheck,
  BookOpen,
  Check,
  CreditCard,
  FileImage,
  FileText,
  Smartphone,
  Cloud,
  MonitorUp,
  QrCode,
  ScanLine,
  ShieldCheck,
  UploadCloud,
  X,
} from "lucide-react";
import {
  ocrResultFromWorkspacePayload,
  recognizeDocument,
} from "../../server/ocr/ocrApi";
import type { OCRApiResult } from "../../server/ocr/ocrApi";


import {
  useRef,
  useState,
  useEffect,
} from "react";

import type {
  ChangeEvent,
  DragEvent,
} from "react";

import {
  Link,
  useNavigate,
} from "react-router-dom";

import {
  DOCUMENT_TYPES,
} from "../types/document";

import type {
  DocumentType,
} from "../types/document";

import {
  useScanFlow,
} from "../context/ScanFlowContext";

import * as QRCode from "qrcode";
import {
  readMobileScanSession,
  storeMobileScanSession,
  clearMobileScanSession,
} from "../utils/mobileScanSession";
import type { MobileScanSession } from "../utils/mobileScanSession";
import "./NewDocument.css";
import "./NewDocumentMobile.css";

function DocumentIcon({
  type,
}: {
  type: DocumentType;
}) {
  if (type === "visa") {
    return <FileText size={28} />;
  }

  if (
    type ===
    "national_id"
  ) {
    return (
      <CreditCard
        size={28}
      />
    );
  }

  if (
    type ===
    "residence_permit"
  ) {
    return (
      <BadgeCheck
        size={28}
      />
    );
  }

  return (
    <BookOpen
      size={28}
    />
  );
}

export default function NewDocument() {
  const { t, language } = useLanguage();
  const navigate =
    useNavigate();

  const inputRef =
    useRef<HTMLInputElement>(
      null
    );

  const {
    file,
    previewUrl,

    documentType,

    setDocumentType,
    setDocument,
    clearDocument,
    setOCRResult,
  } =
    useScanFlow();


const [
  isRecognizing,
  setIsRecognizing,
] = useState(false);

const [
  ocrError,
  setOcrError,
] =
  useState("");


  const API_BASE = import.meta.env.VITE_API_URL ?? "";
  const [source, setSource] = useState<"pc" | "drive" | "mobile">(
    () => readMobileScanSession() ? "mobile" : "pc"
  );
  const [mobileSession, setMobileSession] = useState<MobileScanSession | null>(
    () => readMobileScanSession()
  );
  const [qrImage, setQrImage] = useState("");
  const [mobileStatus, setMobileStatus] = useState("Choose 'Start phone session' to pair your Android scanner.");
  const [mobileBusy, setMobileBusy] = useState(false);
  const receiving = useRef(false);

  // Restore the QR on return from Settings without issuing a second session.
  useEffect(() => {
    if (!mobileSession) return;
    let live = true;
    void QRCode.toDataURL(mobileSession.pairUrl, {
      width: 256, margin: 2, errorCorrectionLevel: "M",
    }).then((image) => {
      if (live) setQrImage(image);
    }).catch(() => {
      if (live) setMobileStatus("QR preview unavailable. Start a fresh session.");
    });
    return () => { live = false; };
  }, [mobileSession]);

  const startPhoneSession = async () => {
    setMobileBusy(true);
    setMobileStatus("Creating a secure one-time session...");
    try {
      if (mobileSession) {
        await fetch(`${API_BASE}/api/workspace/mobile-scan/sessions/${mobileSession.sessionId}`, {
          method: "DELETE", headers: {"X-Docscan-Desktop-Token": mobileSession.desktopToken},
        }).catch(() => undefined);
      }
      if (mobileSession) clearMobileScanSession(mobileSession.sessionId);
      const response = await fetch(`${API_BASE}/api/workspace/mobile-scan/sessions`, {
        method: "POST",
        headers: {"Content-Type": "application/json"},
        body: JSON.stringify({language}),
      });
      if (!response.ok) throw new Error(`Server HTTP ${response.status}`);
      const value = await response.json() as {
        success: boolean; sessionId: string; desktopToken: string; pairUrl: string; expiresAt: string;
      };
      if (!value.success) throw new Error("Could not create phone session");
      receiving.current = false;
      storeMobileScanSession(value);
      setMobileSession(value);
      setQrImage(await QRCode.toDataURL(value.pairUrl, {width: 256, margin: 2, errorCorrectionLevel: "M"}));
      setMobileStatus("Scan the QR with your phone, open Scanviora AI and approve pairing.");
    } catch (error) {
      setMobileStatus(error instanceof Error ? error.message : "Cannot connect to the backend");
      setMobileSession(null);
    } finally { setMobileBusy(false); }
  };

  useEffect(() => {
    if (!mobileSession || source !== "mobile") return;
    let stopped = false;
    const poll = async () => {
      if (receiving.current || stopped) return;
      try {
        const headers = {"X-Docscan-Desktop-Token": mobileSession.desktopToken};
        const response = await fetch(`${API_BASE}/api/workspace/mobile-scan/sessions/${mobileSession.sessionId}`, {headers, cache: "no-store"});
        if (!response.ok) {
          if (response.status === 403 || response.status === 404) {
            clearMobileScanSession(mobileSession.sessionId);
            setMobileSession(null);
            setQrImage("");
          }
          throw new Error(`Session unavailable (HTTP ${response.status})`);
        }
        const data = await response.json() as {
          status: "waiting" | "paired" | "recognized" | "ready" | "complete";
        };
        if (stopped) return;
        if (data.status === "waiting") setMobileStatus("Waiting for phone pairing...");
        if (data.status === "paired") setMobileStatus("Phone connected. Capture and review the document, then tap CONTINUE IN WORKPLACE on your phone.");
        if (data.status === "recognized") {
          setMobileStatus("Gemini finished on the phone. Finish review and tap CONTINUE IN WORKPLACE.");
        }
        if (data.status === "complete") {
          clearMobileScanSession(mobileSession.sessionId);
          setMobileSession(null);
          setQrImage("");
          setMobileStatus("This scan was already received. Start a new session if needed.");
          return;
        }
        if (data.status !== "ready") return;
        receiving.current = true;
        setMobileStatus("Downloading the scanned photo...");
        const imageResponse = await fetch(`${API_BASE}/api/workspace/mobile-scan/sessions/${mobileSession.sessionId}/image`, {headers, cache: "no-store"});
        if (!imageResponse.ok) throw new Error(`Photo transfer failed (HTTP ${imageResponse.status})`);
        const blob = await imageResponse.blob();
        if (stopped) return;
        const received = new File([blob], `docscan_phone_${Date.now()}.jpg`, {type: "image/jpeg"});
        const recognitionResponse = await fetch(
          `${API_BASE}/api/workspace/mobile-scan/sessions/${mobileSession.sessionId}/recognition`,
          {headers, cache: "no-store"}
        );
        const recognitionPayload = recognitionResponse.ok
          ? await recognitionResponse.json().catch(() => null)
          : null;
        let recognized: OCRApiResult | null = null;
        if (recognitionPayload) {
          try {
            recognized = ocrResultFromWorkspacePayload(
              recognitionPayload,
              received,
              documentType!
            );
          } catch {
            // The image transfer is still valid; the desktop can retry Gemini.
          }
        }
        setDocument(received);
        if (recognized) {
          if (recognized.detectedDocumentType) {
            setDocumentType(recognized.detectedDocumentType);
          }
          setOCRResult(recognized);
          setMobileStatus("Photo and Gemini recognition synchronized. Opening Review...");
        } else {
          setMobileStatus("Photo received. Check Preview and click Recognise document.");
        }
        clearMobileScanSession(mobileSession.sessionId);
        setSource("pc");
        setMobileSession(null);
        setQrImage("");
        if (recognized) navigate("/review");
      } catch (error) {
        receiving.current = false; // Allow retry if image transfer failed.
        if (!stopped) setMobileStatus(error instanceof Error ? error.message : "Phone connection failed");
      }
    };
    void poll();
    const timer = window.setInterval(() => void poll(), 1300);
    return () => {stopped = true; window.clearInterval(timer);};
  }, [
    mobileSession,
    source,
    API_BASE,
    documentType,
    navigate,
    setDocument,
    setDocumentType,
    setOCRResult,
  ]);

  const handleRecognize = async () => {
  if (!file || !documentType) {
    console.log("Missing file or document type");

    return;
  }

  setOcrError("");
  setIsRecognizing(true);

  try {
    console.log("[UI] OCR started", {
      file: file.name,
      documentType,
    });

    const result =
      await recognizeDocument(
        file,
        documentType
      );

    console.log(
      "[UI] OCR result:",
      result
    );

    // Keep the existing Review form synchronized with the AI-detected type.
    if (result.detectedDocumentType && result.detectedDocumentType !== documentType) {
      setDocumentType(result.detectedDocumentType);
    }
    setOCRResult(result);

    navigate("/review");
  } catch (error) {
    console.error(
      "[UI] OCR error:",
      error
    );

    const message =
      error instanceof Error
        ? error.message
        : t("Recognition failed.");

    setOcrError(message);
  } finally {
    setIsRecognizing(false);
  }
};



  const selectFile = (
    selected?: File
  ) => {
    if (!selected) {
      return;
    }

    if (!documentType) {
      return;
    }

    const allowed = [
      "image/jpeg",
      "image/png",
      "image/webp",
      "application/pdf",
    ];

    if (
      !allowed.includes(
        selected.type
      )
    ) {
      alert(
        t("Please select a PDF, JPG, PNG or WEBP file.")
      );

      return;
    }

    setDocument(selected);
  };

  const handleChange = (
    event:
      ChangeEvent<HTMLInputElement>
  ) => {
    selectFile(
      event.target.files?.[0]
    );
  };

  const handleDrop = (
    event:
      DragEvent<HTMLDivElement>
  ) => {
    event.preventDefault();

    selectFile(
      event.dataTransfer
        .files?.[0]
    );
  };

  const removeFile = () => {
    clearDocument();

    if (inputRef.current) {
      inputRef.current.value =
        "";
    }
  };

  const formatSize = (
    bytes: number
  ) => {
    if (
      bytes <
      1024 * 1024
    ) {
      return `${Math.round(
        bytes / 1024
      )} KB`;
    }

    return `${(
      bytes /
      1024 /
      1024
    ).toFixed(1)} MB`;
  };

  return (
    <div className="page new-document-page">
      <div className="wizard-topbar">
        <Link
          to="/app"
          className="back-button"
        >
          <ArrowLeft size={19} />
          {t("Back")}
        </Link>

        <div className="safe-label">
          <ShieldCheck size={19} />
          {t("Processed securely")}
        </div>
      </div>

      <header className="new-document-header">
        <div className="new-document-title-icon">
          <ScanLine size={30} />
        </div>

        <div>
          <span className="section-eyebrow">
            {t("NEW DOCUMENT")}
          </span>

          <h1>
            {t("What document are you scanning?")}
          </h1>

          <p>
            {t("First choose the document type. Scanviora AI will then know which information should be recognised.")}
          </p>
        </div>
      </header>

      <section className="document-type-section">
        <div className="document-type-heading">
          <div>
            <span>
              {t("STEP 1")}
            </span>

            <h2>
              {t("Choose document type")}
            </h2>
          </div>

          {documentType && (
            <div className="document-type-ready">
              <Check size={16} />
              {t("Selected")}
            </div>
          )}
        </div>

        <div className="document-type-grid">
          {DOCUMENT_TYPES.map(
            (option) => (
              <button
                key={option.type}
                type="button"
                className={`document-type-card ${
                  documentType ===
                  option.type
                    ? "document-type-card-selected"
                    : ""
                }`}
                onClick={() => {
                  if (documentType !== option.type) {
                    // Preserve the real photo received from mobile QR.
                    // Only previous OCR results become invalid for the new type.
                    setOCRResult(null);
                  }
                  setDocumentType(option.type);
                }}
              >
                <div className="document-type-icon">
                  <DocumentIcon
                    type={
                      option.type
                    }
                  />
                </div>

                <div className="document-type-copy">
                  <span>
                    {
                      t(option.shortName)
                    }
                  </span>

                  <strong>
                    {t(option.name)}
                  </strong>

                  <p>
                    {
                      t(option.description)
                    }
                  </p>
                </div>

                <div
                  className={`document-radio ${
                    documentType ===
                    option.type
                      ? "selected"
                      : ""
                  }`}
                >
                  {documentType ===
                    option.type && (
                    <Check
                      size={15}
                    />
                  )}
                </div>
              </button>
            )
          )}
        </div>
      </section>

      {documentType && !file && (
        <section className="document-type-section mobile-source-section">
          <div className="document-type-heading"><div><span>{t("STEP 2")}</span><h2>{t("Choose scan source")}</h2></div></div>
          <div className="mobile-source-grid">
            <button type="button" className={`mobile-source-card ${source === "pc" ? "active" : ""}`} onClick={() => setSource("pc")}>
              <MonitorUp size={25}/><strong>{t("This computer")}</strong><small>{t("Upload a local file")}</small>
            </button>
            <button type="button" className={`mobile-source-card ${source === "drive" ? "active" : ""}`} onClick={() => setSource("drive")}>
              <Cloud size={25}/><strong>{t("Google Drive")}</strong><small>{t("Browse existing cloud files")}</small>
            </button>
            <button type="button" className={`mobile-source-card ${source === "mobile" ? "active" : ""}`} onClick={() => setSource("mobile")}>
              <Smartphone size={25}/><strong>{t("Scan with phone")}</strong><small>{t("Private QR pairing via USB")}</small>
            </button>
          </div>
        </section>
      )}

      {documentType && !file && source === "drive" && (
        <section className="document-type-section mobile-source-panel">
          <Cloud size={24}/><h2>{t("Google Drive")}</h2>
          <p>{t("Open your connected cloud workspace and choose a supported image. It will return through the existing import and AI recognition flow.")}</p>
          <Link to="/cloud-storage" className="mobile-action-link">{t("Browse Google Drive")} <ArrowRight size={17}/></Link>
        </section>
      )}

      {documentType && !file && source === "mobile" && (
        <section className="document-type-section mobile-source-panel">
          <QrCode size={24}/><h2>{t("Connect Android scanner")}</h2>
          <p>{t("Connect the phone by USB and run adb reverse tcp:3001 tcp:3001. Pairing expires automatically; no public network or Google Drive upload.")}</p>
          <button type="button" className="mobile-action-link" onClick={startPhoneSession} disabled={mobileBusy}>
            {mobileBusy ? t("Connecting...") : mobileSession ? t("New QR session") : t("Start phone session")}
          </button>
          {qrImage && mobileSession && <div className="mobile-qr-container"><img src={qrImage} alt={t("Temporary QR code for Scanviora AI Android pairing")} /><p>{t("Scan QR with your phone, open Scanviora AI and approve.")}</p></div>}
          <div className="mobile-pair-status" role="status">{t(mobileStatus)}</div>
        </section>
      )}

      {documentType && (file !== null || source === "pc") && (
        <section className="document-upload-section">
          <div className="document-type-heading">
            <div>
              <span>
                {t("STEP 3")}
              </span>

              <h2>
                {t("Add document")}
              </h2>
            </div>
          </div>

          {!file ? (
            <div
              className="upload-zone"
              onDragOver={(
                event
              ) =>
                event.preventDefault()
              }
              onDrop={
                handleDrop
              }
              onClick={() =>
                inputRef.current?.click()
              }
            >
              <input
                ref={inputRef}
                type="file"
                accept=".pdf,.jpg,.jpeg,.png,.webp"
                onChange={
                  handleChange
                }
                hidden
              />

              <div className="upload-icon">
                <UploadCloud
                  size={40}
                />
              </div>

              <h2>
                {t("Drop your document here")}
              </h2>

              <p>
                {t("Take a clear scan or photo of the selected document.")}
              </p>

              <button
                type="button"
                className="upload-button"
                onClick={(
                  event
                ) => {
                  event.stopPropagation();

                  inputRef.current?.click();
                }}
              >
                <UploadCloud
                  size={21}
                />

                {t("Choose document")}
              </button>

              <div className="file-types">
                <span>
                  <FileText
                    size={17}
                  />
                  PDF
                </span>

                <span>
                  <FileImage
                    size={17}
                  />
                  JPG
                </span>

                <span>
                  <FileImage
                    size={17}
                  />
                  PNG
                </span>
              </div>
            </div>
          ) : (
            <section className="selected-document-layout">
              <div className="document-preview-card">
                <div className="preview-toolbar">
                  <div>
                    <span className="preview-status-dot" />

                    {t("Document ready")}
                  </div>

                  <button
                    type="button"
                    className="remove-file-button"
                    onClick={
                      removeFile
                    }
                  >
                    <X
                      size={18}
                    />

                    {t("Remove")}
                  </button>
                </div>

                <div className="document-preview">
                  {file.type ===
                  "application/pdf" ? (
                    <iframe
                      title={t("PDF preview")}
                      src={
                        previewUrl
                      }
                      className="pdf-preview"
                    />
                  ) : (
                    <img
                      src={
                        previewUrl
                      }
                      alt={t("Document preview")}
                      className="image-preview"
                    />
                  )}
                </div>
              </div>

              <aside className="selected-file-panel">
                <div className="selected-file-success">
                  <div className="success-circle">
                    <Check
                      size={24}
                    />
                  </div>

                  <div>
                    <strong>
                      {t("Document uploaded")}
                    </strong>

                    <span>
                      {t("Ready for recognition.")}
                    </span>
                  </div>
                </div>

                <div className="file-information">
                  <span>
                    {t("Document")}
                  </span>

                  <strong>
                    {
                      t(DOCUMENT_TYPES.find((option) => option.type === documentType)?.name ?? "")
                    }
                  </strong>

                  <span>
                    {t("File")}
                  </span>

                  <strong>
                    {file.name}
                  </strong>

                  <span>
                    {t("Size")}
                  </span>

                  <strong>
                    {formatSize(
                      file.size
                    )}
                  </strong>
                </div>

                <button
  type="button"
  className="continue-button"
  disabled={
    isRecognizing
  }
  onClick={
    handleRecognize
  }
>
  {isRecognizing
    ? t("Recognising...")
    : t("Recognise document")}

  {!isRecognizing && (
    <ArrowRight
      size={20}
    />
  )}
</button>

{ocrError && (
  <div className="ocr-error-message">
    {t(ocrError)}
  </div>
)}
              </aside>
            </section>
          )}
        </section>
      )}
    </div>
  );
}
