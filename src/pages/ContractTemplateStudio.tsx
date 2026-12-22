/** Scanviora AI Contract Studio V2 — OCR-first employee details bridge.
 * Existing Contracts, ContractPreview and local PDF archive are not modified.
 * Identity data is delivered to our same-origin studio only on a user request.
 */
import { useEffect, useRef } from "react";
import { useLocation } from "react-router-dom";
import { useScanFlow } from "../context/ScanFlowContext";
import { useLanguage } from "../i18n/language";
import "./ContractTemplateStudio.css";

type StudioRequest = { type?: unknown };
type StudioPerson = {
  personId?: string;
  firstName?: string;
  lastName?: string;
  middleName?: string;
  birthDate?: string;
  employeeAddress?: string;
  rodneCis?: string;
};

export default function ContractTemplateStudio() {
  const { t, language } = useLanguage();
  const frameRef = useRef<HTMLIFrameElement>(null);
  const location = useLocation();
  const { file, lastRecord, ocrResult } = useScanFlow();
  const frameQuery = new URLSearchParams(location.search);
  const permittedQuery = new URLSearchParams();
  for (const key of ["personId", "scanId", "remoteDraftId", "remoteContractId"]) {
    const value = frameQuery.get(key);
    if (value && value.length < 150) permittedQuery.set(key, value);
  }
  const requestedMode = frameQuery.get("mode");
  if (requestedMode === "quick" || requestedMode === "full" || requestedMode === "mine") {
    permittedQuery.set("mode", requestedMode);
  }
  const requestedType = frameQuery.get("type") ?? frameQuery.get("templateType");
  const contractType =
    frameQuery.get("contractType") === "HPP" || requestedType === "HPP" ? "HPP" : "DPP";
  permittedQuery.set("contractType", contractType);
  if (requestedType === "CUSTOM_DPP" && contractType === "DPP") {
    permittedQuery.set("templateType", "CUSTOM_DPP");
  }
  const templateId = frameQuery.get("templateId");
  if (templateId && /^[0-9a-f-]{36}$/i.test(templateId)) permittedQuery.set("templateId", templateId);
  permittedQuery.set("ui_lang", language);
  const suffix = permittedQuery.toString();

  useEffect(() => {
    const receive = (event: MessageEvent<StudioRequest>) => {
      if (
        event.origin !== window.location.origin ||
        event.source !== frameRef.current?.contentWindow ||
        event.data?.type !== "docscan:studio:request-current"
      ) return;

      // Prefer saved, confirmed details. Unconfirmed OCR is labeled as such.
      const recognized = ocrResult?.extracted ?? null;
      // A new photo may already be open while lastRecord belongs to another client.
      const confirmed = file ? null : (lastRecord ?? null);
      const person: StudioPerson | null = confirmed
        ? {
            personId: confirmed.personId,
            firstName: confirmed.firstName,
            lastName: confirmed.lastName,
            birthDate: confirmed.birthDate,
          }
        : recognized
          ? {
              firstName: recognized.firstName,
              lastName: recognized.lastName,
              birthDate: recognized.birthDate,
            }
          : null;

      frameRef.current?.contentWindow?.postMessage(
        {
          type: "docscan:studio:current",
          source: confirmed ? "confirmed" : recognized ? "ocr" : "none",
          person,
        },
        window.location.origin,
      );
    };
    window.addEventListener("message", receive);
    return () => window.removeEventListener("message", receive);
  }, [file, lastRecord, ocrResult]);

  return (
    <main className="docscan-template-studio" aria-label={t("Конструктор договоров")}>
      <iframe
        ref={frameRef}
        title={t("Scanviora AI — Конструктор договоров")}
        src={`/contract-template-studio.html${suffix ? `?${suffix}` : ""}`}
      />
    </main>
  );
}
