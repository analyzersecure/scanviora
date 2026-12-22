import { useLanguage } from "../i18n/language";
import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { ArrowLeft, Check, FileText, Image as ImageIcon, LockKeyhole, Save, ShieldCheck } from "lucide-react";
import { Link, useNavigate, useParams } from "react-router-dom";
import "./EditSavedDocument.css";

const API_URL = import.meta.env.VITE_API_URL ?? "";
const FIELD_DETAILS = [
  { key: "firstName", label: "First name", required: true },
  { key: "lastName", label: "Last name", required: true },
  { key: "birthDate", label: "Date of birth", type: "date" },
  { key: "sex", label: "Sex" },
  { key: "nationality", label: "Nationality" },
  { key: "documentType", label: "Document type", required: true },
  { key: "documentNumber", label: "Document number", required: true },
  { key: "issueDate", label: "Issue date", type: "date" },
  { key: "validUntil", label: "Valid until", type: "date" },
  { key: "issuingCountry", label: "Issuing country" },
  { key: "mrz", label: "MRZ text", multiline: true },
] as const;
type FieldName = (typeof FIELD_DETAILS)[number]["key"];
type FormFields = Record<FieldName, string>;
interface EditContext {
  success: boolean;
  mode: "contract" | "global";
  contractId: string | null;
  contractType: string | null;
  status: string;
  editable: boolean;
  personId: string;
  scanId: string | null;
  imageUrl: string | null;
  originalFileName: string | null;
  fields: FormFields;
}

export default function EditSavedDocument() {
  const { t } = useLanguage();
  const { contractId, personId, scanId } = useParams<{ contractId: string; personId: string; scanId: string }>();
  const globalMode = Boolean(personId && scanId);
  const navigate = useNavigate();
  const [context, setContext] = useState<EditContext | null>(null);
  const [fields, setFields] = useState<FormFields | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [imageError, setImageError] = useState(false);
  const contractUrl = `/contract-preview?contractId=${encodeURIComponent(contractId ?? "")}`;
  const personUrl = `/persons/${encodeURIComponent(personId ?? "")}?scanId=${encodeURIComponent(scanId ?? "")}`;
  const returnUrl = globalMode ? personUrl : contractUrl;
  const endpoint = globalMode
    ? `/api/workspace/people/${encodeURIComponent(personId ?? "")}/scans/${encodeURIComponent(scanId ?? "")}`
    : "";

  useEffect(() => {
    if (!globalMode) return;
    if (!personId || !scanId) {
      setLoading(false); setError("Missing document identifier."); return;
    }
    const controller = new AbortController();
    setLoading(true); setError(""); setContext(null); setFields(null); setImageError(false);
    const url = `${endpoint}/edit-context`;
    void (async () => {
      try {
        const res = await fetch(url, { signal: controller.signal, cache: "no-store" });
        const data = await res.json();
        if (!res.ok || !data.success) throw new Error(data?.error ?? "Could not load saved document.");
        if (!controller.signal.aborted) { setContext(data); setFields(data.fields); }
      } catch (e) {
        if (!controller.signal.aborted) setError(e instanceof Error ? e.message : "Could not load document.");
      } finally { if (!controller.signal.aborted) setLoading(false); }
    })();
    return () => controller.abort();
  }, [endpoint, globalMode, personId, scanId]);

  useEffect(() => {
    if (globalMode || !contractId) return;
    const controller = new AbortController();
    void (async () => {
      try {
        const response = await fetch(`/api/workspace/contracts/${encodeURIComponent(contractId)}`, {
          signal: controller.signal, cache: "no-store", credentials: "include",
        });
        const data = await response.json();
        if (!response.ok || !data.success) throw new Error(data?.code ?? data?.error ?? `HTTP ${response.status}`);
        const contract = data.contract;
        const query = new URLSearchParams({ contractType: contract.contractType, personId: contract.personId });
        query.set(contract.status === "draft" ? "remoteDraftId" : "remoteContractId", contract.id);
        navigate(`/contract-templates?${query.toString()}`, { replace: true });
      } catch (reason) {
        if (!controller.signal.aborted) {
          setError(reason instanceof Error ? reason.message : "Could not open this contract.");
          setLoading(false);
        }
      }
    })();
    return () => controller.abort();
  }, [contractId, globalMode, navigate]);

  function setField(key: FieldName, value: string) {
    setFields((prev) => prev ? { ...prev, [key]: value } : null);
  }
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!fields || !context?.editable || busy) return;
    if (globalMode) {
      if (!window.confirm(t("Update the client's canonical identity and this scan? Existing contract snapshots and PDFs will NOT change. Continue?"))) return;
    } else if (["pending_signature", "generated"].includes(context.status)) {
      if (!window.confirm(t("This edit changes only the current contract. Its existing PDF will need to be regenerated. Continue?"))) return;
    }
    setBusy(true); setError("");
    try {
      const url = `${endpoint}/corrected-fields`;
      const res = await fetch(url, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fields }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) throw new Error(data?.error ?? `Save failed (HTTP ${res.status}).`);
      navigate(returnUrl, { replace: true, state: { corrected: true } });
    } catch (e) {
      setError(e instanceof TypeError
        ? "Cannot reach the API. Check the backend and authentication session."
        : e instanceof Error ? e.message : "Could not save corrections.");
    } finally { setBusy(false); }
  }
  if (loading) return <div className="page saved-editor-page">{t("Loading the saved document...")}</div>;
  if (!context || !fields) return <div className="page saved-editor-page"><h2>{t("Cannot load saved document")}</h2><p role="alert">{error}</p><Link to="/contracts">{t("Back to contracts")}</Link></div>;
  const readonly = !context.editable;
  const changed = FIELD_DETAILS.some((f) => fields[f.key].trim() !== context.fields[f.key].trim());
  const scopeDescription = globalMode
    ? t("Correct the client's canonical Person / ID document / selected Scan. The original photo and raw OCR are retained. Existing contract snapshots stay unchanged.")
    : t("Edit values only in this contract's snapshot and PDF. The client's identity, original scan and other contracts stay unchanged.");
  return <div className="page saved-editor-page">
    <div className="saved-editor-top"><Link to={returnUrl}><ArrowLeft size={17}/>{t("Back to")} {t(globalMode ? "person" : "same contract")}</Link>
      <span><ShieldCheck size={15}/>{t("Linked saved document")}</span></div>
    <header className="saved-editor-head"><div><span className="section-eyebrow">{t(globalMode ? "PERSON / SOURCE CORRECTION" : "CONTRACT-ONLY OVERRIDE")}</span>
      <h1>{t(globalMode ? "Correct recognized passport data" : "Edit this contract only")}</h1><p>{scopeDescription}</p></div>
      <div className="saved-editor-identity"><FileText size={20}/><span>{globalMode ? t("Global client data") : context.contractType}<small>{globalMode ? context.personId : context.contractId}</small></span></div>
    </header>
    <div className="saved-editor-scope">
      <strong>{t(globalMode ? "Global correction" : "Local contract correction")}</strong>
      <p>{scopeDescription}</p>
      {!globalMode && context.scanId && <Link to={`/persons/${encodeURIComponent(context.personId)}/scans/${encodeURIComponent(context.scanId)}/edit-source`}>{t("Need to fix source OCR data instead? Open global correction")}</Link>}
    </div>
    <div className="saved-editor-grid">
      <aside className="saved-editor-preview"><div className="saved-editor-cardtitle"><ImageIcon size={17}/>{t("Original stored image")}</div>
        {context.imageUrl && !imageError ? <img src={`${API_URL}${context.imageUrl}`} alt={t("Original stored image")} onError={() => setImageError(true)}/>
          : <div className="saved-editor-missing"><ImageIcon size={26}/><strong>{t("Original image unavailable")}</strong><span>{t("The saved scan remains linked to the record.")}</span></div>}
        <p><strong>{context.originalFileName || t("Stored identity document")}</strong></p>
        <dl><dt>Person ID</dt><dd>{context.personId}</dd><dt>Scan ID</dt><dd>{context.scanId ?? "Not linked"}</dd>{context.contractId && <><dt>Contract ID</dt><dd>{context.contractId}</dd></>}</dl>
        {context.scanId && <Link className="saved-editor-open-image" to={`/persons/${encodeURIComponent(context.personId)}?scanId=${encodeURIComponent(context.scanId)}`}><ImageIcon size={16}/>{t("View original in person's card")}</Link>}
      </aside>
      <form className="saved-editor-fields" onSubmit={(e) => void save(e)}>
        <div className="saved-editor-cardtitle"><FileText size={18}/>{t("Recognized and confirmed fields")}</div>
        {!readonly && <p className="saved-editor-note">{scopeDescription}</p>}
        {readonly && <p className="saved-editor-locked"><LockKeyhole size={17}/>{t("This historical contract is read-only.")}</p>}
        <div className="saved-editor-formgrid">{FIELD_DETAILS.map((f) => <label key={f.key} className={"multiline" in f && f.multiline ? "saved-editor-full" : ""}>
          <span>{t(f.label)}</span>
          {"multiline" in f && f.multiline ? <textarea value={fields[f.key]} disabled={readonly || busy} onChange={(e) => setField(f.key, e.target.value)} rows={2}/>
            : <input value={fields[f.key]} type={"type" in f ? f.type : "text"} required={"required" in f && f.required} disabled={readonly || busy} onChange={(e) => setField(f.key, e.target.value)}/>}</label>)}</div>
        {error && <div role="alert" className="saved-editor-error">{error}</div>}
        <div className="saved-editor-actions"><Link className="saved-editor-cancel" to={returnUrl}>{t("Cancel")}</Link>
          {!readonly && <button type="submit" disabled={!changed || busy}><Save size={17}/>{t(busy ? "Saving..." : globalMode ? "Save to person and scan" : "Save only in this contract")}</button>}
        </div>
        <div className="saved-editor-foot"><Check size={16}/>{globalMode ? "Raw OCR, original image, and existing contract snapshots are preserved." : "Original image and person record remain unchanged. Regenerate the PDF after editing."}</div>
      </form>
    </div>
  </div>;
}
