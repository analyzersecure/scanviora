import { useLanguage } from "../i18n/language";
import {
  ArrowRight,
  Check,
  FileText,
  History,
  ScanLine,
  UserRound,
} from "lucide-react";
import {
  Link,
  Navigate,
} from "react-router-dom";

import { useScanFlow } from "../context/ScanFlowContext";

import "./PersonResult.css";

export default function PersonResult() {
  const { t } = useLanguage();
  const {
    lastRecord,
    clearDocument,
  } = useScanFlow();

  if (!lastRecord) {
    return (
      <Navigate
        to="/app"
        replace
      />
    );
  }

  const fullName =
    `${lastRecord.firstName} ${lastRecord.lastName}`;

  return (
    <div className="page person-result-page">
      <section className="success-hero">
        <div className="success-main-icon">
          <Check size={36} />
        </div>

        <span className="success-eyebrow">{t("DOCUMENT SAVED")}
        </span>

        <h1>{t("Everything is ready")}
        </h1>

        <p>
          {lastRecord.matchedExistingPerson
            ? t("The document was added to the existing client card. A duplicate client was not created.")
            : t("The person's details and this document have been added to the local workspace.")}
        </p>
      </section>

      <section className="result-grid">
        <div className="result-person-card">
          <div className="result-card-heading">
            <div className="result-heading-icon">
              <UserRound size={24} />
            </div>

            <div>
              <span>{t("PERSON")}</span>
              <h2>{fullName}</h2>
            </div>
          </div>

          <div className="result-id-box">
            <span>Person ID</span>

            <strong>
              {lastRecord.personId}
            </strong>
          </div>

          <div className="result-details">
            <div>
              <span>{t("Date of birth")}</span>
              <strong>
                {lastRecord.birthDate ||
                  "—"}
              </strong>
            </div>

            <div>
              <span>{t("Nationality")}</span>
              <strong>
                {lastRecord.nationality ||
                  "—"}
              </strong>
            </div>
          </div>
        </div>

        <div className="result-scan-card">
          <div className="result-card-heading">
            <div className="result-heading-icon">
              <ScanLine size={24} />
            </div>

            <div>
              <span>{t("DOCUMENT")}</span>
              <h2>{t("Scan saved")}</h2>
            </div>
          </div>

          <div className="result-id-box">
            <span>Scan ID</span>

            <strong>
              {lastRecord.scanId}
            </strong>
          </div>

          <div className="result-details">
            <div>
              <span>{t("File")}</span>
              <strong>
                {lastRecord.fileName}
              </strong>
            </div>

            <div>
              <span>{t("Document number")}</span>
              <strong>
                {lastRecord.documentNumber}
              </strong>
            </div>
          </div>
        </div>
      </section>

      <section className="next-action-card">
        <div className="next-action-copy">
          <div className="next-action-icon">
            <FileText size={26} />
          </div>

          <div>
            <span className="success-eyebrow">{t("NEXT STEP")}
            </span>

            <h2>{t("Create a contract")}
            </h2>

            <p>
              Use the confirmed information
              to prepare a DPP, DPČ or another
              document template.
            </p>
          </div>
        </div>

        <Link
          to="/contracts"
          className="next-action-button"
        >{t("Choose contract")}
          <ArrowRight size={20} />
        </Link>
      </section>

      <div className="result-secondary-actions">
        <Link
          to="/history"
          className="result-secondary-button"
        >
          <History size={19} />{t("View history")}
        </Link>

        <Link
          to="/new"
          className="result-secondary-button"
          onClick={() =>
            clearDocument()
          }
        >
          <ScanLine size={19} />{t("Process another document")}
        </Link>
      </div>
    </div>
  );
}
