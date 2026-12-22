import { useLanguage } from "../i18n/language";
import { documentTypeLabel } from "../i18n/documentLabels";
import type { Translate } from "../i18n/language";
import {
  ChevronRight,
  Clock3,
  FileText,
  History as HistoryIcon,
  Search,
  UserRound,
  UsersRound,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import "./History.css";

type HistoryRecord = {
  personId: string;
  scanId: string;
  firstName?: string;
  lastName?: string;
  documentType?: string;
  documentNumber?: string;
  fileName?: string;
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
  scans: number;
  documents: number;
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
        personRecords.map((record) =>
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
        scans: personRecords.length,
        documents: documentKeys.size,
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
            record.fileName,
          ])
          .filter(Boolean)
          .join(" ")
          .toLowerCase(),
      };
    })
    .sort(
      (a, b) =>
        new Date(b.lastActivity).getTime() -
        new Date(a.lastActivity).getTime()
    );
}

export default function History() {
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
        method: "GET",
        credentials: "include",
        cache: "no-store",
      });

      const data = (await response.json()) as HistoryResponse;

      if (!response.ok) {
        throw new Error(data.error ?? "Failed to load history.");
      }

      setRecords(Array.isArray(data.records) ? data.records : []);
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : "Failed to load history."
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
    <div className="page history-page">
      <header className="history-header">
        <div>
          <span className="section-eyebrow">{t("DOCUMENT HISTORY")}</span>
          <h1>{t("Previous documents")}</h1>
          <p>
            {t("One person per row. Open a person to see every saved scan.")}
          </p>
        </div>

        <div className="history-counters">
          <div className="history-counter">
            <UsersRound size={22} />
            <div>
              <strong>{people.length}</strong>
              <span>{t("people")}</span>
            </div>
          </div>

          <div className="history-counter">
            <HistoryIcon size={22} />
            <div>
              <strong>{records.length}</strong>
              <span>{t("saved scans")}</span>
            </div>
          </div>
        </div>
      </header>

      <div className="history-search">
        <Search size={22} />
        <input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={t("Search by name, Person ID, Scan ID or document number...")}
        />
      </div>

      {loading ? (
        <Empty
          icon={<HistoryIcon size={34} />}
          title={t("Loading history…")}
          text={t("Reading saved scans from PostgreSQL.")}
        />
      ) : error ? (
        <div className="history-empty">
          <div className="history-empty-icon">
            <FileText size={34} />
          </div>
          <h2>{t("History could not be loaded")}</h2>
          <p>{error}</p>
          <button
            type="button"
            className="history-retry"
            onClick={() => void load()}
          >
            {t("Try again")}
          </button>
        </div>
      ) : filtered.length === 0 ? (
        <Empty
          icon={<FileText size={34} />}
          title={t(people.length === 0 ? "No saved people yet" : "Nothing found")}
          text={t(people.length === 0 ? "Saved scans will appear here after a document is confirmed." : "Try another name, Person ID, Scan ID or document number.")}
        />
      ) : (
        <div className="history-list">
          {filtered.map((person) => {
            const date = person.lastActivity
              ? new Date(person.lastActivity)
              : null;

            const dateText =
              date && !Number.isNaN(date.getTime())
                ? date.toLocaleString(language === "cs" ? "cs-CZ" : language === "ru" ? "ru-RU" : "en-US")
                : t("Date unavailable");

            return (
              <button
                key={person.personId}
                type="button"
                className="history-person-card"
                onClick={() =>
                  navigate(
                    `/persons/${encodeURIComponent(person.personId)}`
                  )
                }
              >
                <div className="history-avatar">
                  <UserRound size={24} />
                </div>

                <div className="history-person-main">
                  <strong>{person.fullName === "Unknown person" ? t("Unknown person") : person.fullName}</strong>
                  <span className="history-person-id">
                    {person.personId}
                  </span>
                  <span className="history-document-summary">
                    {person.documentSummary === "No document summary" ? t("No document summary") : person.documentSummary}
                  </span>
                </div>

                <div className="history-data">
                  <span>{t("Documents")}</span>
                  <strong>{person.documents}</strong>
                </div>

                <div className="history-data">
                  <span>{t("Scans")}</span>
                  <strong>{person.scans}</strong>
                </div>

                <div className="history-date">
                  <Clock3 size={16} />
                  <span>{dateText}</span>
                </div>

                <ChevronRight size={21} />
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

function Empty({
  icon,
  title,
  text,
}: {
  icon: ReactNode;
  title: string;
  text: string;
}) {
  return (
    <div className="history-empty">
      <div className="history-empty-icon">{icon}</div>
      <h2>{title}</h2>
      <p>{text}</p>
    </div>
  );
}
