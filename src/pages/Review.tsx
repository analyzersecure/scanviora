import { useLanguage } from "../i18n/language";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  FileText,
  PencilLine,
  X,
  AlertTriangle,
  ArchiveRestore,
  ShieldCheck,
} from "lucide-react";

import { useEffect, useRef, useState } from "react";

import type {
  ChangeEvent,
} from "react";

import {
  Link,
  useNavigate,
} from "react-router-dom";

import {
  getDocumentTypeName,
} from "../types/document";

import type {
  DocumentType,
  IdentityDocumentData,
} from "../types/document";

import {
  ScanFlowApiError,
  useScanFlow,
} from "../context/ScanFlowContext";
import type { PersonMatchCandidate } from "../context/ScanFlowContext";

import { recognizeDocument } from "../../server/ocr/ocrApi";
import type { OCRApiResult } from "../../server/ocr/ocrApi";

import "./Review.css";

const visaWarningText: Record<string, string> = {
  VISA_MRZ_NOT_FOUND: "Visa MRZ was not detected. Enter and check the details manually.",
  VISA_MRZ_INCOMPLETE: "Some MRZ fields are missing. Verify names and document number.",
  VISA_SURNAME_VISUAL_MRZ_MISMATCH: "Printed surname differs from the MRZ. Check spelling on the original visa.",
  VISA_DOCUMENT_NUMBER_CHECK_FAILED: "MRZ document-number checksum failed. Check the number carefully.",
  VISA_BIRTH_DATE_CHECK_FAILED: "MRZ birth-date checksum failed. Check the date.",
  VISA_EXPIRY_CHECK_FAILED: "MRZ expiry-date checksum failed. Check the expiry date.",
  VISA_DATE_REVIEW_REQUIRED: "One or more MRZ dates could not be verified.",
  VISA_ISSUE_DATE_VERIFY: "Issue date was read from the printed visa, not MRZ. Verify visually.",
  VISA_ISSUE_DATE_NOT_FOUND: "Issue date not reliably found. Read it from the original visa and enter manually.",
};

/** The web review must never display demo identities as OCR output. */
function emptyDocument(type: DocumentType | null): IdentityDocumentData {
  return {
    documentType: type ?? "passport",
    firstName: "",
    lastName: "",
    birthDate: "",
    sex: "",
    nationality: "",
    documentNumber: "",
    issueDate: "",
    validUntil: "",
    issuingCountry: "",
    mrz: "",
    ...(type === "residence_permit" ? { permitType: "" } : {}),
    ...(type === "national_id" ? { personalNumber: "" } : {}),
  };
}

function verifiedOrBlank(
  type: DocumentType | null,
  ocrResult: OCRApiResult | null,
): IdentityDocumentData {
  const extracted = ocrResult?.extracted;
  return type && extracted && extracted.documentType === type
    ? { ...emptyDocument(type), ...extracted }
    : emptyDocument(type);
}

export default function Review() {
  const { t } = useLanguage();
  const navigate =
    useNavigate();

  const {
    file,
    previewUrl,

    documentType,
    ocrResult,

    confirmPerson,
    clearDocument,
    setDocumentType,
    setOCRResult,
  } =
    useScanFlow();

  const [form, setForm] = useState<IdentityDocumentData>(() =>
    verifiedOrBlank(documentType, ocrResult)
  );
  const [reclassifying, setReclassifying] = useState(false);
  const [reclassifyError, setReclassifyError] = useState("");
  const [confirmDialog, setConfirmDialog] = useState<"missing" | "unverified" | "trashed" | "person-match" | "error" | null>(null);
  const [saveError, setSaveError] = useState("");
  const [trashedPersonId, setTrashedPersonId] = useState<string | null>(null);
  const [matchCandidates, setMatchCandidates] = useState<PersonMatchCandidate[]>([]);
  const [saving, setSaving] = useState(false);
  const confirmButtonRef = useRef<HTMLButtonElement>(null);
  const dialogCloseRef = useRef<HTMLButtonElement>(null);
  const missingFields = [
    ...(form.firstName.trim() ? [] : [t("First name")]),
    ...(form.lastName.trim() ? [] : [t("Last name")]),
    ...(form.documentNumber.trim() ? [] : [t("Document number")]),
  ];

  useEffect(() => {
    if (!confirmDialog) return;
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const confirmButton = confirmButtonRef.current;
    dialogCloseRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !saving) {
        event.preventDefault();
        setConfirmDialog(null);
      }
      if (event.key !== "Tab") return;
      const dialog = document.getElementById("scanviora-review-dialog");
      if (!dialog) return;
      const available = Array.from(dialog.querySelectorAll<HTMLButtonElement>('button:not([disabled])'));
      if (!available.length) return;
      const first = available[0];
      const last = available[available.length - 1];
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
      else confirmButton?.focus();
    };
  }, [confirmDialog, saving]);

  const saveConfirmedDocument = async (restorePersonId?: string, personIdOverride?: string) => {
    if (saving) return;
    setSaving(true);
    setSaveError("");
    try {
      if (restorePersonId) {
        const restoreResponse = await fetch(
          `/api/workspace/people-trash/${encodeURIComponent(restorePersonId)}/restore`,
          {
            method: "POST",
            credentials: "include",
            cache: "no-store",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ confirmation: "ВОССТАНОВИТЬ" }),
          },
        );
        const restoreData = await restoreResponse.json().catch(() => null);
        // 404 means the row is already absent (for example, restored in
        // another tab). The scoped save request remains the source of truth.
        const alreadyRestored = restoreResponse.status === 404 && restoreData?.code === "NOT_FOUND";
        if ((!restoreResponse.ok || !restoreData?.success) && !alreadyRestored) {
          throw new ScanFlowApiError(
            typeof restoreData?.code === "string" ? restoreData.code : "RESTORE_FAILED",
            restoreResponse.status,
            t("Could not restore the client. The document was not saved."),
          );
        }
      }

      await confirmPerson(form, personIdOverride ? { personId: personIdOverride } : undefined);
      setTrashedPersonId(null);
      setMatchCandidates([]);
      setConfirmDialog(null);
      navigate("/person-result");
    } catch (error) {
      console.error("[UI] Confirm document error:", error);
      if (error instanceof ScanFlowApiError && error.code === "PERSON_TRASHED" && error.personId) {
        setTrashedPersonId(error.personId);
        setSaveError("");
        setConfirmDialog("trashed");
      } else if (error instanceof ScanFlowApiError &&
        (error.code === "PERSON_IDENTITY_AMBIGUOUS" || error.code === "PERSON_IDENTITY_CONFLICT")) {
        setMatchCandidates(error.candidates);
        setSaveError(error.code === "PERSON_IDENTITY_CONFLICT"
          ? t("The existing card has the same name but conflicting details. Choose it only after checking the original document.")
          : "");
        setConfirmDialog("person-match");
      } else {
        const dateConflict = error instanceof ScanFlowApiError
          ? error.code === "BIRTH_DATE_MRZ_CONFLICT"
            ? t("Date of birth conflicts with the checksum-verified MRZ. Correct the date before saving.")
            : error.code === "EXPIRY_DATE_MRZ_CONFLICT"
              ? t("Expiry date conflicts with the checksum-verified MRZ. Correct the date before saving.")
              : ""
          : "";
        setSaveError(dateConflict || (error instanceof Error && error.message ? error.message : t("Failed to save document.")));
        setConfirmDialog("error");
      }
    } finally {
      setSaving(false);
    }
  };

  const requestConfirmation = () => {
    if (saving) return;
    if (!form.firstName.trim() || !form.lastName.trim() || !form.documentNumber.trim()) {
      setConfirmDialog("missing");
    } else if (!isVerifiedExtraction) {
      setConfirmDialog("unverified");
    } else {
      void saveConfirmedDocument();
    }
  };

  useEffect(() => {
    setForm(verifiedOrBlank(documentType, ocrResult));
  }, [documentType, ocrResult]);

  const isVerifiedExtraction = Boolean(
    documentType && ocrResult?.extracted &&
    ocrResult.extracted.documentType === documentType
  );
  const needsVerification = documentType === "visa" || !isVerifiedExtraction;
  const canRetryAsPassport =
    documentType === "residence_permit" || documentType === "national_id";

  const recogniseExistingPhotoAsPassport = async () => {
    if (!file || reclassifying) return;
    setReclassifying(true);
    setReclassifyError("");
    try {
      // Use the exact File already received from the Android QR session.
      // This does NOT create a new Scan/Person or upload a new photo.
      const result = await recognizeDocument(file, "passport");
      if (!result.extracted || result.extracted.documentType !== "passport") {
        setReclassifyError(
          t("Passport data could not be extracted. Check the image and correct the document type.")
        );
        return;
      }
      setDocumentType("passport");
      setOCRResult(result);
      setForm(verifiedOrBlank("passport", result));
    } catch (error) {
      setReclassifyError(error instanceof Error ? error.message : t("Passport recognition failed."));
    } finally {
      setReclassifying(false);
    }
  };

  const updateField = (
    event:
      ChangeEvent<
        | HTMLInputElement
        | HTMLTextAreaElement
      >
  ) => {
    const {
      name,
      value,
    } =
      event.target;

    // Names in new OCR records are Latin-only; no Cyrillic/Latin duplicates.
    const nextValue = name === "firstName" || name === "lastName"
      ? value.replace(/\p{Script=Cyrillic}/gu, "").replace(/\s+/g, " ")
      : value;
    setForm((current) => ({ ...current, [name]: nextValue }));
  };

  if (
    !file ||
    !documentType
  ) {
    return (
      <div className="page review-empty-page">
        <div className="review-empty-card">
          <div className="review-empty-icon">
            <FileText
              size={30}
            />
          </div>

          <h1>
            {t("No document selected")}
          </h1>

          <p>
            {t("Choose a document type and upload the document first.")}
          </p>

          <Link
            to="/new"
            className="review-empty-button"
          >
            {t("Select document")}
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="page review-page">
      <div className="wizard-topbar">
        <Link
          to="/new"
          className="back-button"
        >
          <ArrowLeft
            size={19}
          />

          {t("Back to document")}
        </Link>

        <div className="safe-label">
          <ShieldCheck
            size={19}
          />

          {t("Nothing is saved until you confirm")}
        </div>
      </div>

      <header className="review-header">
        <div>
          <span className="section-eyebrow">
            {t("CHECK DETAILS")}
          </span>

          <h1>
            {t("Check the recognised information")}
          </h1>

          <p>
            {t("Scanviora AI identified this as a")} {" "}
            <strong>
              {t(getDocumentTypeName(documentType))}
            </strong>
            . Compare the fields with
            the original document.
          </p>
        </div>

        <div className="review-recognition-status">
          <div className="review-status-icon">
            <CheckCircle2
              size={23}
            />
          </div>

          <div>
            <strong>
              {t("Recognition complete")}
            </strong>

            <span>
              {t("Please verify the data")}
            </span>
          </div>
        </div>
      </header>

      <section className="review-layout">
        <div className="review-document-panel">
          <div className="review-panel-header">
            <div>
              <strong>
                {t("Original document")}
              </strong>

              <span>
                {file.name}
              </span>
            </div>

            <span className="review-document-badge">
              {t(getDocumentTypeName(documentType))}
            </span>
          </div>

          <div className="review-preview">
            {file.type ===
            "application/pdf" ? (
              <iframe
                title={t("Document preview")}
                src={previewUrl}
                className="review-pdf-preview"
              />
            ) : (
              <img
                src={previewUrl}
                alt={t("Original document")}
                className="review-image-preview"
              />
            )}
          </div>
        </div>

        <div className="review-form-panel">
          <div className="review-form-header">
            <div>
              <span className="section-eyebrow">
                {t("EXTRACTED DATA")}
              </span>

              <h2>
                {t(getDocumentTypeName(documentType))}
              </h2>

              <p>
                {t("Correct anything that does not match the document.")}
              </p>
            </div>

            <div className="editable-label">
              <PencilLine
                size={17}
              />
              {t("Editable")}
            </div>
          </div>

          {documentType === "visa" && (
            <div className="raw-ocr-empty" role="note" style={{ marginBottom: 16 }}>
              {t("Visa details require visual verification. Compare the printed surname with the MRZ and check the issue date on the sticker; that date is not in the MRZ.")}
            </div>
          )}
          {!isVerifiedExtraction && (
            <div className="raw-ocr-empty" role="alert" style={{ marginBottom: 16 }}>
              <strong>{t("Document details were not extracted.")}</strong>
              <p>
                {t("Scanviora AI has received your original photo, but verified data for this selected document type is unavailable. No sample names, numbers or dates have been inserted. Check the type before saving.")}
              </p>
              {canRetryAsPassport && (
                <button
                  type="button"
                  className="review-confirm-button"
                  disabled={reclassifying}
                  onClick={() => void recogniseExistingPhotoAsPassport()}
                  style={{ marginTop: 12 }}
                >
                  {t(reclassifying ? "Recognising passport..." : "Recognise this same photo as Passport")}
                </button>
              )}
              {reclassifyError && <p role="alert" style={{ marginTop: 10 }}>{reclassifyError}</p>}
            </div>
          )}
          <div className="review-form">
            <div className="review-two-columns">
              <ReviewField
                label={t("First name")}
                name="firstName"
                value={form.firstName}
                onChange={updateField}
              verificationRequired={needsVerification}
              />

              <ReviewField
                label={t("Last name")}
                name="lastName"
                value={form.lastName}
                onChange={updateField}
              verificationRequired={needsVerification}
              />
            </div>

            <div className="review-two-columns">
              <ReviewField
                label={t("Date of birth")}
                name="birthDate"
                type="date"
                value={form.birthDate}
                onChange={updateField}
              verificationRequired={needsVerification}
              />

              <ReviewField
                label={t("Sex")}
                name="sex"
                value={form.sex}
                onChange={updateField}
              verificationRequired={needsVerification}
              />
            </div>

            <ReviewField
              label={t("Nationality")}
              name="nationality"
              value={form.nationality}
              onChange={updateField}
            verificationRequired={needsVerification}
              />

            <div className="review-field review-field-warning">
              <div className="review-field-label">
                <label>
                  {t("Document number")}
                </label>

                <span className="field-status-check">
                  <AlertCircle
                    size={13}
                  />

                  {t("Please check")}
                </span>
              </div>

              <input
                name="documentNumber"
                value={
                  form.documentNumber
                }
                onChange={
                  updateField
                }
              />

              <span className="field-helper">
                {t("Document numbers should always be manually verified.")}
              </span>
            </div>

            <div className="review-two-columns">
              <ReviewField
                label={t("Issue date")}
                name="issueDate"
                type="date"
                value={form.issueDate}
                onChange={updateField}
              verificationRequired={needsVerification}
              />

              <ReviewField
                label={t("Valid until")}
                name="validUntil"
                type="date"
                value={form.validUntil}
                onChange={updateField}
              verificationRequired={needsVerification}
              />
            </div>

            <ReviewField
              label={t("Issuing country")}
              name="issuingCountry"
              value={form.issuingCountry}
              onChange={updateField}
            verificationRequired={needsVerification}
              />

            {documentType ===
              "national_id" && (
              <ReviewField
                label={t("Personal number")}
                name="personalNumber"
                value={
                  form.personalNumber ??
                  ""
                }
                onChange={
                  updateField
                }
              verificationRequired={needsVerification}
              />
            )}

            {documentType ===
              "residence_permit" && (
              <ReviewField
                label={t("Permit type")}
                name="permitType"
                value={
                  form.permitType ??
                  ""
                }
                onChange={
                  updateField
                }
              verificationRequired={needsVerification}
              />
            )}

            {(documentType === "passport" || documentType === "visa") && (
              <div className="review-field">
                <div className="review-field-label">
                  <label>
                    MRZ
                  </label>

                  <span className="field-status-good">
                    <Check
                      size={13}
                    />

                    {t(needsVerification ? "Please verify" : "Recognised")}
                  </span>
                </div>

                <textarea
                  className="review-mrz"
                  name="mrz"
                  value={
                    form.mrz ??
                    ""
                  }
                  onChange={
                    updateField
                  }
                  rows={3}
                />
              </div>
            )}
          </div>
                    <div className="raw-ocr-panel">
  <div className="raw-ocr-header">
    <div>
      <span className="section-eyebrow">
        {t("AI RECOGNITION RESULT")}
      </span>

      <h3>
        {t("Recognised text")}
      </h3>
    </div>

    {ocrResult && (
      <div className="ocr-confidence">
        {documentType === "visa" && ocrResult.confidence === 0
          ? t("Manual review required")
          : `${Math.round(ocrResult.confidence)}% ${t("confidence")}`}
      </div>
    )}
  </div>

  {documentType === "visa" && Boolean(ocrResult?.extractionWarnings?.length) && (
    <div className="raw-ocr-empty" role="alert">
      {t("Visa MRZ requires additional verification")} ({ocrResult?.mrzFormat ?? t("unknown format")}):
      <ul>
        {(ocrResult?.extractionWarnings ?? []).map((warning) => (
          <li key={warning}>{t(visaWarningText[warning] ?? warning.replace(/_/g, " "))}</li>
        ))}
      </ul>
    </div>
  )}
  {documentType === "visa" && !ocrResult?.extracted && (
    <div className="raw-ocr-empty" role="alert">
      {t("Visa MRZ could not be reliably extracted. Enter and verify the fields manually before saving. Nothing has been guessed.")}
    </div>
  )}
  {ocrResult?.text ? (
    <pre className="raw-ocr-text">
      {ocrResult.text}
    </pre>
  ) : (
    <div className="raw-ocr-empty">
      {t("Recognition text is unavailable.")}
    </div>
  )}
</div>
          <div className="review-confirmation">
            <div className="review-confirmation-copy">
              <div className="review-confirm-icon">
                <ShieldCheck
                  size={22}
                />
              </div>

              <div>
                <strong>
                  {t("Confirm the document")}
                </strong>

                <span>
                  {t("These values will be stored as the confirmed document data.")}
                </span>
              </div>
            </div>

            <button
              ref={confirmButtonRef}
              type="button"
              className="review-confirm-button"
              disabled={saving}
              onClick={requestConfirmation}
            >
              {saving ? t("Saving document...") : t("Confirm details")}

              <ArrowRight
                size={20}
              />
            </button>
          </div>
        </div>
      </section>

     <div className="review-demo-note">
  <Check size={16} />

  {isVerifiedExtraction
    ? t("AI recognition data loaded. Verify all fields before confirming.")
    : t("No verified recognition fields. Manual entry required; never save demo data.")}
</div>

      {confirmDialog && (
        <div className="review-dialog-backdrop" onMouseDown={(event) => {
          if (event.target === event.currentTarget && !saving) setConfirmDialog(null);
        }}>
          <section id="scanviora-review-dialog" className="review-dialog" role="alertdialog" aria-modal="true"
            aria-labelledby="review-dialog-title" aria-describedby="review-dialog-description">
            <div className="review-dialog-header">
              <div className={`review-dialog-icon ${confirmDialog === "error" ? "is-error" : "is-warning"}`}>
                {confirmDialog === "error" ? <AlertCircle size={23} /> : <AlertTriangle size={23} />}
              </div>
              <button ref={dialogCloseRef} className="review-dialog-close" type="button" disabled={saving}
                aria-label={t("Close")} onClick={() => setConfirmDialog(null)}><X size={19}/></button>
            </div>
            <h2 id="review-dialog-title">{t(confirmDialog === "missing"
              ? "Complete required fields" : confirmDialog === "unverified"
                ? "Review unverified data" : confirmDialog === "trashed"
                  ? "Client is in trash" : confirmDialog === "person-match"
                    ? "Existing client card found" : "Document could not be saved")}</h2>
            <p id="review-dialog-description">{confirmDialog === "missing"
              ? t("The following details are required before saving:")
              : confirmDialog === "unverified"
                ? t("AI could not verify the extracted details. Compare all fields with the original document before saving.")
                : confirmDialog === "trashed"
                  ? t("This document belongs to a client card in the trash. Restore the card explicitly before saving.")
                  : confirmDialog === "person-match"
                    ? t("Attach this document to the correct existing client card. A new client card will not be created.")
                    : t("The save status is uncertain. Check the document history before trying again to avoid duplicates.")}</p>
            {confirmDialog === "missing" && <ul className="review-dialog-fields">
              {missingFields.map(field => <li key={field}><AlertCircle size={15}/>{field}</li>)}
            </ul>}
            {confirmDialog === "error" && <p className="review-dialog-error" role="alert">{saveError || t("Failed to save document.")}</p>}
            {confirmDialog === "unverified" && <div className="review-dialog-hint"><ShieldCheck size={17}/>
              {t("Save only after manually checking every field against the original photo.")}
            </div>}
            {confirmDialog === "trashed" && <div className="review-dialog-hint"><ArchiveRestore size={17}/>
              {t("Only this client card will be restored. No other archived client will be changed.")}
            </div>}
            {confirmDialog === "person-match" && <div className="review-dialog-fields">
              {saveError && <p className="review-dialog-error" role="alert">{saveError}</p>}
              {matchCandidates.length === 0 && <p className="review-dialog-error" role="alert">
                {t("No matching client card could be selected automatically. Check the name and document number.")}
              </p>}
              {matchCandidates.map(candidate => <button key={candidate.personId} type="button"
                className="review-dialog-primary" disabled={saving}
                onClick={() => void saveConfirmedDocument(undefined, candidate.personId)}>
                {[candidate.firstName, candidate.lastName].filter(Boolean).join(" ")}
                {candidate.birthDate ? ` · ${candidate.birthDate}` : ""}
              </button>)}
            </div>}
            <div className="review-dialog-actions">
              <button type="button" className="review-dialog-secondary" disabled={saving}
                onClick={() => setConfirmDialog(null)}>
                {t(confirmDialog === "unverified" || confirmDialog === "trashed" || confirmDialog === "person-match" ? "Cancel" : "Back to fields")}
              </button>
              {confirmDialog === "error" && saveError.includes("Документ уже сохранён") && (
                <button type="button" className="review-dialog-primary" disabled={saving}
                  onClick={() => {
                    // Explicit user action starts an entirely new scan session.
                    // Do not silently reuse a committed requestId or the old File.
                    clearDocument();
                    setSaveError("");
                    setConfirmDialog(null);
                    navigate("/new");
                  }}>
                  Начать новое сканирование
                </button>
              )}
              {confirmDialog === "unverified" && <button type="button" className="review-dialog-primary" disabled={saving}
                onClick={() => void saveConfirmedDocument()}>
                {saving ? t("Saving document...") : t("I checked the document — save")}
              </button>}
              {confirmDialog === "trashed" && <button type="button" className="review-dialog-primary"
                disabled={saving || !trashedPersonId}
                onClick={() => void saveConfirmedDocument(trashedPersonId ?? undefined)}>
                {saving ? t("Restoring client and saving...") : t("Restore client and save")}
              </button>}
            </div>
          </section>
        </div>
      )}

    </div>
  );
}

interface ReviewFieldProps {
  label: string;
  name: string;
  value: string;
  type?: string;
  verificationRequired?: boolean;

  onChange: (
    event:
      ChangeEvent<HTMLInputElement>
  ) => void;
}

function ReviewField({
  label,
  name,
  value,
  type = "text",
  verificationRequired = false,
  onChange,
}: ReviewFieldProps) {
  const { t } = useLanguage();
  return (
    <div className="review-field">
      <div className="review-field-label">
        <label htmlFor={name}>
          {label}
        </label>

        {(verificationRequired || !value.trim()) ? (
          <span className="field-status-check">
            <AlertCircle size={12} />
            {t(value ? "Verify on document" : "Missing — enter manually")}
          </span>
        ) : (
          <span className="field-status-good">
            <Check size={12} />
            {t("Looks good")}
          </span>
        )}
      </div>

      <input
        id={name}
        name={name}
        type={type}
        value={value}
        onChange={onChange}
      />
    </div>
  );
}
