import { useLanguage } from "../i18n/language";
import { documentTypeLabel } from "../i18n/documentLabels";
import type { Translate } from "../i18n/language";
import {
  ArrowRight,
  FileText,
  Search,
  ScanLine,
  UserRound,
  UsersRound,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import "./Counterparties.css";

type HistoryRecord = {
  personId: string;
  scanId: string;
  firstName?: string;
  lastName?: string;
  documentType?: string;
  documentNumber?: string;
  createdAt: string;
};

type HistoryResponse = {
  success: boolean;
  records?: HistoryRecord[];
  error?: string;
};

type PersonSummary = {
  personId: string;
  fullName: string;
  documents: number;
  scans: number;
  documentSummary: string;
  lastActivity: string;
  searchable: string;
};

const API_URL =
  import.meta.env.VITE_API_URL ?? "";

function groupByPerson(records: HistoryRecord[], t: Translate): PersonSummary[] {
  const groups = new Map<string, HistoryRecord[]>();

  for (const record of records) {
    if (!record.personId) continue;
    const group = groups.get(record.personId) ?? [];
    group.push(record);
    groups.set(record.personId, group);
  }

  return Array.from(groups.entries())
    .map(([personId, personRecords]) => {
      const sorted = [...personRecords].sort(
        (a, b) =>
          new Date(b.createdAt).getTime() -
          new Date(a.createdAt).getTime()
      );

      const latest = sorted[0];

      const fullName =
        [latest?.firstName, latest?.lastName]
          .filter(Boolean)
          .join(" ") || "Unknown person";

      const documentKeys = new Set(
        personRecords.filter((record) => record.documentType || record.documentNumber).map((record) =>
          `${record.documentType ?? ""}:${record.documentNumber ?? ""}`
        )
      );

      const documentSummary =
        Array.from(
          new Set(
            personRecords
              .map((record) =>
                [record.documentType ? documentTypeLabel(record.documentType, t) : "", record.documentNumber]
                  .filter(Boolean)
                  .join(" ")
              )
              .filter(Boolean)
          )
        )
          .slice(0, 3)
          .join(" · ") || "No document summary";

      return {
        personId,
        fullName,
        documents: documentKeys.size,
        scans: personRecords.filter((record) => Boolean(record.scanId)).length,
        documentSummary,
        lastActivity: latest?.createdAt ?? "",
        searchable: personRecords
          .flatMap((record) => [
            record.firstName,
            record.lastName,
            record.personId,
            record.scanId,
            record.documentType,
            record.documentNumber,
          ])
          .filter(Boolean)
          .join(" ")
          .toLowerCase(),
      };
    })
    .sort((a, b) => a.fullName.localeCompare(b.fullName));
}

export default function Counterparties() {
  const { t, language } = useLanguage();
  const navigate = useNavigate();
  const [records, setRecords] = useState<HistoryRecord[]>([]);
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async (showLoading = true) => {
    try {
      if (showLoading) setLoading(true);
      setError("");

      const response = await fetch(`${API_URL}/api/workspace/history`, {
        credentials: "include",
        method: "GET",
        cache: "no-store",
      });

      const data = (await response.json()) as HistoryResponse;

      if (!response.ok) {
        throw new Error(data.error ?? "Failed to load people.");
      }

      const history = Array.isArray(data.records) ? data.records : [];
      const peopleResponse = await fetch(`${API_URL}/api/workspace/people`, {
        method: "GET", credentials: "include", cache: "no-store",
      });
      const peopleJson = await peopleResponse.json();
      if (!peopleResponse.ok) throw new Error(peopleJson?.code ?? "Failed to load workspace people.");
      const known = new Set(history.map(item => item.personId));
      const noScanPeople: HistoryRecord[] = (Array.isArray(peopleJson.people) ? peopleJson.people : [])
        .filter((p: {id:string}) => !known.has(p.id))
        .map((p: {id:string;firstName:string;lastName:string;createdAt:string}) => ({
          personId: p.id, scanId: "", firstName: p.firstName,
          lastName: p.lastName, createdAt: p.createdAt,
        }));
      setRecords([...history, ...noScanPeople]);
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : "Failed to load people."
      );
    } finally {
      if (showLoading) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();

    const refresh = () => void load(false);
    window.addEventListener("focus", refresh);

    return () => {
      window.removeEventListener("focus", refresh);
    };
  }, [load]);

  const people = useMemo(() => groupByPerson(records, t), [records, t]);

  const filtered = useMemo(() => {
    const value = query.trim().toLowerCase();
    if (!value) return people;
    return people.filter((person) => person.searchable.includes(value));
  }, [people, query]);

  return (
    <main className="counterparties-page">
      <section className="counterparties-header">
        <div>
          <span className="counterparties-eyebrow">
            <UsersRound size={15} />
            {t("PEOPLE ARCHIVE")}
          </span>

          <h1>{t("People")}</h1>

          <p>{t("Saved people and their document history.")}</p>
        </div>

        <Link to="/new" className="counterparties-scan-button">
          <ScanLine size={18} />
          {t("Scan new document")}
          <ArrowRight size={17} />
        </Link>
      </section>

      <section className="counterparties-toolbar">
        <div className="counterparties-search">
          <Search size={17} />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t("Search by name, Person ID or document number...")}
          />
        </div>

        <span className="counterparties-status">
          {people.length} {t("saved")} {t(people.length === 1 ? "person" : "people")}
        </span>
      </section>

      {loading ? (
        <Empty title={t("Loading people…")} text={t("Reading saved people from PostgreSQL.")} />
      ) : error ? (
        <section className="counterparties-empty">
          <div className="counterparties-empty-icon">
            <UsersRound size={32} />
          </div>
          <h2>{t("People could not be loaded")}</h2>
          <p>{error}</p>
          <button
            type="button"
            className="counterparties-retry"
            onClick={() => void load()}
          >
            {t("Try again")}
          </button>
        </section>
      ) : filtered.length === 0 ? (
        <Empty
          title={t(people.length === 0 ? "No saved people yet" : "Nothing found")}
          text={t(people.length === 0 ? "Scanned people will appear here after you save them." : "Try another name, Person ID or document number.")}
        />
      ) : (
        <section className="counterparties-list">
          {filtered.map((person) => {
            const date = person.lastActivity
              ? new Date(person.lastActivity)
              : null;

            const dateText =
              date && !Number.isNaN(date.getTime())
                ? date.toLocaleString(language === "cs" ? "cs-CZ" : language === "ru" ? "ru-RU" : "en-US")
                : "—";

            return (
              <button
                key={person.personId}
                type="button"
                className="counterparty-card"
                onClick={() =>
                  navigate(
                    `/persons/${encodeURIComponent(person.personId)}`
                  )
                }
              >
                <div className="counterparty-avatar">
                  <UserRound size={24} />
                </div>

                <div className="counterparty-main">
                  <strong>{person.fullName === "Unknown person" ? t("Unknown person") : person.fullName}</strong>
                  <span className="counterparty-person-id">
                    {person.personId}
                  </span>
                  <span className="counterparty-document-summary">
                    {person.documentSummary === "No document summary" ? t("No document summary") : person.documentSummary}
                  </span>
                </div>

                <div className="counterparty-stat">
                  <span>{t("Documents")}</span>
                  <strong>{person.documents}</strong>
                </div>

                <div className="counterparty-stat">
                  <span>{t("Scans")}</span>
                  <strong>{person.scans}</strong>
                </div>

                <div className="counterparty-last">
                  <span>{t("Last activity")}</span>
                  <strong>{dateText}</strong>
                </div>

                <div className="counterparty-open">
                  <FileText size={17} />{t("Open")}
                  <ArrowRight size={16} />
                </div>
              </button>
            );
          })}
        </section>
      )}
    </main>
  );
}

function Empty({
  title,
  text,
}: {
  title: string;
  text: string;
}) {
  return (
    <section className="counterparties-empty">
      <div className="counterparties-empty-icon">
        <UsersRound size={32} />
      </div>
      <h2>{title}</h2>
      <p>{text}</p>
    </section>
  );
}
