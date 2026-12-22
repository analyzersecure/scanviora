import { useLanguage } from "../i18n/language";
import {
  ArrowLeft,
  Check,
  FileDown,
  FileText,
  PencilLine,
  Printer,
  RefreshCw,
  Clock3,
  ShieldCheck,
  UserRound,
} from "lucide-react";


import {
  Link,
  Navigate,
  useSearchParams,
  useNavigate,
} from "react-router-dom";

import {
  useEffect,
  useState,
} from "react";

import { useScanFlow } from "../context/ScanFlowContext";

import "./ContractPreview.css";

interface SavedContractResponse {
  success: boolean;

  contract: {
    id: string;
    personId: string;
    scanId: string | null;

    contractType: string;
    status: string;

    data:
      | {
          documentType?: string;

          firstName?: string;
          lastName?: string;

          birthDate?: string;
          sex?: string;
          nationality?: string;

          documentNumber?: string;
          issueDate?: string;
          validUntil?: string;

          issuingCountry?: string;
          mrz?: string;

          personId?: string;
          scanId?: string;

          fileName?: string;
          fileType?: string;

          createdAt?: string;
        }
      | null;

    outputFilePath: string | null;
    pdfAvailable?: boolean;

    createdAt: string;
    updatedAt: string;
  };

  person: {
    id: string;

    firstName: string;
    lastName: string;

    birthDate: string | null;
    sex: string | null;
    nationality: string | null;
  };

  scan: {
    id: string;
    fileName: string;
    mimeType: string | null;
    createdAt: string;
  } | null;
}

export default function ContractPreview() {
  const { t } = useLanguage();
  const navigate = useNavigate();
  const [actionBusy, setActionBusy] = useState<"save" | "download" | null>(null);
  const [actionError, setActionError] = useState("");
const [searchParams] =
  useSearchParams();

const {
  lastRecord,
  history,
} =
  useScanFlow();

const contractId =
  searchParams.get(
    "contractId"
  );

const [
  savedContract,
  setSavedContract,
] =
  useState<SavedContractResponse | null>(
    null
  );

const [
  isLoadingContract,
  setIsLoadingContract,
] =
  useState(
    Boolean(contractId)
  );

const [
  contractError,
  setContractError,
] =
  useState("");

useEffect(() => {
  let cancelled = false;

  if (!contractId) {
    setIsLoadingContract(
      false
    );

    return;
  }

  async function loadContract() {
    try {
      setIsLoadingContract(
        true
      );

      setContractError("");

      const response = await fetch(`/api/workspace/contracts/${encodeURIComponent(contractId!)}`, {
        cache: "no-store", credentials: "include",
      });
      const data = await response.json();
      if (!response.ok || !data?.success) {
        throw new Error(data?.code ?? data?.error ?? `HTTP ${response.status}`);
      }
      const contract = data.contract;
      if (contract?.templateCode === "DOCSCAN_REMOTE_V1") {
        const query = new URLSearchParams({ contractType: contract.contractType, personId: contract.personId });
        query.set(contract.status === "draft" ? "remoteDraftId" : "remoteContractId", contract.id);
        navigate(`/contract-templates?${query.toString()}`, { replace: true });
        return;
      }
      const rawContractData = contract?.data && typeof contract.data === "object" ? contract.data : {};
      const draftValues = data.draft?.values && typeof data.draft.values === "object" ? data.draft.values : {};
      const personName = String(contract?.personName || "").trim().split(/\s+/);
      const mapped: SavedContractResponse = {
        success: true,
        contract: {
          id: contract.id, personId: contract.personId, scanId: null,
          contractType: contract.contractType, status: contract.status,
          data: { ...rawContractData, firstName: String(draftValues.firstName || rawContractData.firstName || personName[0] || ""), lastName: String(draftValues.lastName || rawContractData.lastName || personName.slice(1).join(" ")) },
          outputFilePath: contract.outputFilePath ?? null, pdfAvailable: contract.pdfAvailable === true,
          createdAt: contract.createdAt, updatedAt: contract.updatedAt,
        },
        person: {
          id: contract.personId, firstName: String(draftValues.firstName || rawContractData.firstName || personName[0] || ""),
          lastName: String(draftValues.lastName || rawContractData.lastName || personName.slice(1).join(" ")),
          birthDate: String(draftValues.birthDate || rawContractData.birthDate || "") || null,
          sex: String(rawContractData.sex || "") || null, nationality: String(rawContractData.nationality || "") || null,
        },
        scan: null,
      };
      if (!cancelled) setSavedContract(mapped);
    } catch (error) {
      if (!cancelled) {
        setContractError(
          error instanceof Error
            ? error.message
            : "Failed to load contract."
        );
      }
    } finally {
      if (!cancelled) {
        setIsLoadingContract(
          false
        );
      }
    }
  }

  void loadContract();

  return () => {
    cancelled = true;
  };
}, [contractId, navigate]);


 async function saveForLater() {
   if (!contractId || actionBusy) {
     setActionError("Please create a saved contract first.");
     return;
   }
   setActionBusy("save");
   setActionError("");
   try {
     // Workspace contracts are already persisted; the legacy save-for-later API is locked.
     navigate("/contracts");
   } finally {
     setActionBusy(null);
   }
 }

 async function downloadPdf() {
   if (!contractId || actionBusy) {
     setActionError("A saved contract ID is required for PDF export.");
     return;
   }
   setActionBusy("download");
   setActionError("");
   try {
     const downloadResponse = await fetch(`/api/workspace/contracts/${encodeURIComponent(contractId)}/pdf`, { cache: "no-store", credentials: "include" });
     if (!downloadResponse.ok) {
       const fault = await downloadResponse.json().catch(() => null);
       throw new Error(fault?.code === "PDF_NOT_AVAILABLE" ? "PDF is not generated yet. Publish the contract in Contract Studio." : (fault?.error ?? `Unable to download PDF (HTTP ${downloadResponse.status}).`));
     }
     const blob = await downloadResponse.blob();
     if (blob.type && blob.type !== "application/pdf") throw new Error("Server returned a non-PDF file.");
     const objectUrl = URL.createObjectURL(blob);
     try {
       const link = document.createElement("a");
       link.href = objectUrl;
       link.download = `DOCSCAN_${savedContract?.contract.contractType === "DPČ" ? "DPC" : "DPP"}_${contractId}.pdf`;
       document.body.appendChild(link);
       link.click();
       link.remove();
     } finally {
       window.setTimeout(() => URL.revokeObjectURL(objectUrl), 10_000);
     }
     setSavedContract(current => current ? {
       ...current,
       contract: { ...current.contract, outputFilePath: "saved-locally" },
     } : current);
   } catch (error) {
     setActionError(error instanceof Error ? error.message : "Unable to create PDF.");
   } finally {
     setActionBusy(null);
   }
 }

const safeHistory =
  Array.isArray(history)
    ? history
    : [];

/*
 * Saved DB contract wins.
 * Context is only fallback
 * for the old/new transient flow.
 */
const databasePerson =
  savedContract
    ? {
        documentType:
          savedContract.contract
            .data
            ?.documentType ??
          "passport",

        firstName:
          savedContract.contract
            .data
            ?.firstName ??
          savedContract.person
            .firstName,

        lastName:
          savedContract.contract
            .data
            ?.lastName ??
          savedContract.person
            .lastName,

        birthDate:
          savedContract.contract
            .data
            ?.birthDate ??
          savedContract.person
            .birthDate ??
          "",

        sex:
          savedContract.contract
            .data
            ?.sex ??
          savedContract.person
            .sex ??
          "",

        nationality:
          savedContract.contract
            .data
            ?.nationality ??
          savedContract.person
            .nationality ??
          "",

        documentNumber:
          savedContract.contract
            .data
            ?.documentNumber ??
          "",

        issueDate:
          savedContract.contract
            .data
            ?.issueDate ??
          "",

        validUntil:
          savedContract.contract
            .data
            ?.validUntil ??
          "",

        issuingCountry:
          savedContract.contract
            .data
            ?.issuingCountry ??
          "",

        mrz:
          savedContract.contract
            .data
            ?.mrz ??
          "",

        personId:
          savedContract.person.id,

        scanId:
          savedContract.scan?.id ??
          savedContract.contract
            .scanId ??
          "",

        fileName:
          savedContract.scan
            ?.fileName ??
          "Saved contract",

        fileType:
          savedContract.scan
            ?.mimeType ??
          "unknown",

        createdAt:
          savedContract.contract
            .createdAt,
      }
    : null;

const person =
  databasePerson ??
  lastRecord ??
  safeHistory[0] ??
  null;

const savedType =
  savedContract?.contract
    .contractType;

const contractType =
  savedType === "DPČ" ||
  savedType === "DPC"
    ? "DPC"
    : savedType === "DPP"
      ? "DPP"
      : searchParams.get(
            "type"
          ) === "DPC"
        ? "DPC"
        : "DPP";
        
const printDocument = () => {
  window.print();
};

if (
  contractId &&
  isLoadingContract
) {
  return (
    <div
      style={{
        padding: 32,
      }}
    >{t("Loading saved contract...")}
    </div>
  );
}

if (
  contractId &&
  contractError
) {
  return (
    <div
      style={{
        padding: 32,
      }}
    >
      <h2>{t("Contract could not be loaded")}
      </h2>

      <p>
        {contractError}
      </p>

      <Link to="/history">{t("Back to history")}
      </Link>
    </div>
  );
}

if (!person) {
  return (
    <Navigate
      to="/new"
      replace
    />
  );
}

const fullName =
  `${person.firstName} ${person.lastName}`;

const contractName =
  contractType === "DPP"
    ? "Dohoda o provedení práce"
    : "Dohoda o pracovní činnosti";

const contractCode =
  contractType === "DPP"
    ? "DPP"
    : "DPČ";
  return (
    <div className="page contract-preview-page">
      <div className="contract-preview-topbar no-print">
        <Link
          to="/contracts"
          className="back-button"
        >
          <ArrowLeft size={20} />{t("Back to contracts")}
        </Link>

        <div className="preview-ready-status">
          <Check size={17} />{t("Ready to review")}
        </div>
      </div>

      <header className="contract-preview-header no-print">
        <div>
          <span className="section-eyebrow">{t("DOCUMENT PREVIEW")}
          </span>

          <h1>{t("Check the final document")}</h1>

          <p>
            Review the information before printing
            or exporting the document.
          </p>
        </div>

        <div className="contract-preview-person">
          <div>
            <UserRound size={23} />
          </div>

          <section>
            <span>{t("Document for")}</span>
            <strong>{fullName}</strong>
            <small>{person.personId}</small>
          </section>
        </div>
      </header>

      <section className="contract-preview-layout">
        <div className="document-canvas-wrapper">
          <div className="document-canvas">
            <div className="document-paper">
              <div className="document-paper-header">
                <div>
                  <span className="paper-company">
                    Scanviora AI
                  </span>

                  <span className="paper-document-code">
                    {contractCode}
                  </span>
                </div>

                <span className="paper-status">
                  PREVIEW
                </span>
              </div>

              <div className="document-title">
                <span>
                  PRACOVNÍ DOKUMENT
                </span>

                <h2>
                  {contractName}
                </h2>

                <p>
                  Náhled dokumentu před tiskem
                </p>
              </div>

              <div className="document-section">
                <h3>
                  Údaje pracovníka
                </h3>

                <div className="document-data-grid">
                  <div>
                    <span>Jméno</span>
                    <strong>
                      {person.firstName || "—"}
                    </strong>
                  </div>

                  <div>
                    <span>Příjmení</span>
                    <strong>
                      {person.lastName || "—"}
                    </strong>
                  </div>

                  <div>
                    <span>Datum narození</span>
                    <strong>
                      {person.birthDate || "—"}
                    </strong>
                  </div>

                  <div>
                    <span>Státní příslušnost</span>
                    <strong>
                      {person.nationality || "—"}
                    </strong>
                  </div>

                  <div>
                    <span>Číslo dokladu</span>
                    <strong>
                      {person.documentNumber || "—"}
                    </strong>
                  </div>

                    <div>
  <span>Typ dokladu</span>
  <strong>
    {person.documentType}
  </strong>
                    </div>

                    <div>
  <span>Datum vydání</span>
  <strong>
    {person.issueDate || "—"}
  </strong>
                    </div>

                <div>
  <span>Vydávající země</span>
  <strong>
    {person.issuingCountry || "—"}
  </strong>
                    </div>

                  <div>
                    <span>Platnost dokladu</span>
                    <strong>
                      {person.validUntil || "—"}
                    </strong>
                  </div>
                </div>
              </div>

              <div className="document-section">
                <h3>
                  Identifikace v systému
                </h3>

                <div className="document-system-grid">
                  <div>
                    <span>Person ID</span>
                    <strong>
                      {person.personId}
                    </strong>
                  </div>

                  <div>
                    <span>Scan ID</span>
                    <strong>
                      {person.scanId}
                    </strong>
                  </div>
                </div>
              </div>

              <div className="document-contract-text">
                <p>
                  Tento dokument představuje pracovní
                  náhled vytvořený systémem Scanviora AI.
                </p>

                <p>
                  Osobní údaje byly převzaty z
                  potvrzených údajů pracovníka.
                </p>

                {contractType === "DPP" ? (
                  <>
                    <p>
                      Zaměstnanec vykonává práci na
                      základě dohody o provedení práce.
                    </p>

                    <p>
                      Konkrétní pracovní podmínky,
                      rozsah práce, odměna a další
                      ustanovení budou doplněny podle
                      finálního firemního vzoru.
                    </p>
                  </>
                ) : (
                  <>
                    <p>
                      Zaměstnanec vykonává práci na
                      základě dohody o pracovní činnosti.
                    </p>

                    <p>
                      Konkrétní pracovní podmínky,
                      pracovní doba, odměna a další
                      ustanovení budou doplněny podle
                      finálního firemního vzoru.
                    </p>
                  </>
                )}
              </div>

              <div className="document-signatures">
                <div>
                  <div className="signature-line" />
                  <strong>Zaměstnavatel</strong>
                  <span>Podpis</span>
                </div>

                <div>
                  <div className="signature-line" />
                  <strong>{fullName}</strong>
                  <span>Podpis pracovníka</span>
                </div>
              </div>

              <div className="document-footer">
                <span>
                  Generated by Scanviora AI
                </span>

                <span>
                  {contractCode}
                </span>
              </div>
            </div>
          </div>
        </div>

        <aside className="contract-preview-sidebar no-print">
          <div className="preview-sidebar-card">
            <span className="preview-sidebar-label">{t("DOCUMENT")}
            </span>

            <div className="preview-contract-icon">
              <FileText size={29} />
            </div>

            <h2>{contractCode}</h2>

            <p>{contractName}</p>

            <div className="preview-person-info">
              <span>{t("Person")}</span>
              <strong>{fullName}</strong>

              <span>Person ID</span>
              <strong>{person.personId}</strong>

              <span>Scan ID</span>
              <strong>{person.scanId}</strong>
            </div>
          </div>

          <div className="preview-verification">
            <ShieldCheck size={23} />

            <div>
              <strong>{t("Personal data confirmed")}
              </strong>

              <span>{t("Values come from the Review step.")}
              </span>
            </div>
          </div>

          <Link
            to={contractId
              ? `/contracts/${encodeURIComponent(contractId)}/edit-person`
              : "/review"}
            className="preview-action secondary"
          >
            <PencilLine size={20} />{t("Edit this contract only")}
          </Link>

          {savedContract?.contract.scanId && (
            <Link
              to={`/persons/${encodeURIComponent(savedContract.person.id)}/scans/${encodeURIComponent(savedContract.contract.scanId)}/edit-source`}
              className="preview-action secondary"
            >
              <PencilLine size={20} />{t("Correct original passport data")}
            </Link>
          )}

          <Link
            to={savedContract ? `/contracts?personId=${encodeURIComponent(savedContract.person.id)}${savedContract.contract.scanId ? `&scanId=${encodeURIComponent(savedContract.contract.scanId)}` : ""}` : "/contracts"}
            className="preview-action secondary"
          >
            <RefreshCw size={20} />{t("Change contract")}
          </Link>

          {savedContract?.contract.status === "pending_signature" && (
            <div className="contract-pending-notice"><Clock3 size={18}/><span>{t("Saved locally · Awaiting signature")}</span></div>
          )}

          <button
            type="button"
            className="preview-action save-for-later"
            onClick={() => void saveForLater()}
            disabled={actionBusy !== null || !contractId || savedContract?.contract.status === "pending_signature"}
          >
            <Clock3 size={20}/>
            {actionBusy === "save" ? "Saving locally..." : savedContract?.contract.status === "pending_signature" ? "Already saved for later" : "Save for later"}
          </button>

          <button
            type="button"
            className="preview-action download"
            onClick={() => void downloadPdf()}
            disabled={actionBusy !== null || !contractId}
          >
            <FileDown size={21} />
            {actionBusy === "download" ? "Preparing PDF..." : "Download PDF"}
          </button>
          {actionError && <div className="contract-action-error" role="alert">{actionError}</div>}

          <button
            type="button"
            className="preview-action primary"
            onClick={printDocument}
          >
            <Printer size={21} />{t("Print document")}
          </button>

          <div className="preview-help">
            <ShieldCheck size={18} />

            <span>
              Check the document carefully before
              printing.
            </span>
          </div>
        </aside>
      </section>

      <div className="contract-preview-demo-note no-print">
        This is currently a UI template. The real
        company DPP / DPČ template will replace the
        sample wording later.
      </div>
    </div>
  );
}
