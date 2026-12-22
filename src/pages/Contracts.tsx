import { useLanguage } from "../i18n/language";
import {
  ArrowDown, ArrowRight, Clock3,
  FileText, FolderClosed, RefreshCw, Search, UserRound,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useScanFlow } from "../context/ScanFlowContext";
import ContractTemplateLibrary from "../components/ContractTemplateLibrary";
import "./Contracts.css";

type SavedContract = {
  id: string;
  personId: string;
  personName: string;
  contractType: string;
  status: string;
  pdfAvailable: boolean;
  olderVersions?: number;
  remoteSigning?: boolean;
  createdAt: string;
  updatedAt: string;
};
type ClientGroup = { personId: string; personName: string; contracts: SavedContract[]; latest: number };
const API_URL = import.meta.env.VITE_API_URL ?? "";
const PAGE_SIZE = 10;
const normalizeType = (type: string): "DPP" | "DPČ" | "HPP" | "OTHER" => {
  const code = type.trim().toUpperCase();
  return code === "DPP" ? "DPP" : code === "DPC" || code === "DPČ" ? "DPČ" : code === "HPP" ? "HPP" : "OTHER";
};
const timestamp = (value: string) => Number.isFinite(Date.parse(value)) ? Date.parse(value) : 0;
const priority = (c: SavedContract) => c.status === "pending_signature" ? 2 : 1;
const formatDate = (value: string, locale = "en-US") => {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : date.toLocaleDateString(locale);
};
const contractUrl = (c: SavedContract) => {
  const type = normalizeType(c.contractType);
  if (c.remoteSigning || type === "HPP") {
    const query = new URLSearchParams({ contractType: type === "OTHER" ? "DPP" : type, personId: c.personId });
    query.set(c.status === "draft" ? "remoteDraftId" : "remoteContractId", c.id);
    return `/contract-templates?${query.toString()}`;
  }
  return `/contract-preview?type=${type === "DPČ" ? "DPC" : "DPP"}&contractId=${encodeURIComponent(c.id)}`;
};

export default function Contracts() {
  const { t, language } = useLanguage();
  const dateLocale = language === "cs" ? "cs-CZ" : language === "ru" ? "ru-RU" : "en-US";
  const { lastRecord = null, history = [] } = useScanFlow();
  const safeHistory = Array.isArray(history) ? history : [];
  const person = lastRecord ?? safeHistory[0] ?? null;
  const fullName = person ? `${person.firstName} ${person.lastName}` : "";
  const [savedContracts, setSavedContracts] = useState<SavedContract[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [archiveError, setArchiveError] = useState("");
  const [refresh, setRefresh] = useState(0);
  const [query, setQuery] = useState("");
  const [typeFilter, setTypeFilter] = useState<"all" | "DPP" | "DPČ" | "HPP">("all");
  const [statusFilter, setStatusFilter] = useState<"all" | "pending_signature" | "draft">("all");
  const [page, setPage] = useState(1);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [archivingId, setArchivingId] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      setIsLoading(true);
      setArchiveError("");
      try {
        const res = await fetch(`${API_URL}/api/workspace/contracts`, { signal: controller.signal, cache: "no-store", credentials: "include" });
        const body = await res.json();
        if (!res.ok || !body?.success) throw new Error(body?.error ?? body?.code ?? "Unable to load saved contracts.");
        const records = Array.isArray(body.contracts) ? body.contracts.map((item: any) => ({
          ...item,
          personName: item.personName || "",
          remoteSigning: item.templateCode === "DOCSCAN_REMOTE_V1",
        })) : [];
        if (!controller.signal.aborted) setSavedContracts(records);
      } catch (error) {
        if (!controller.signal.aborted) setArchiveError(error instanceof Error ? error.message : "Unable to load archive.");
      } finally {
        if (!controller.signal.aborted) setIsLoading(false);
      }
    }
    void load();
    return () => controller.abort();
  }, [refresh]);

  // Second-level UI de-duplication protects against legacy API records and
  // merges different stored spellings of DPČ/DPC under a single type.
  const groups = useMemo(() => {
    const people = new Map<string, ClientGroup>();
    for (const contract of savedContracts) {
      if (!["pending_signature", "draft", "generated", "employee_signed", "demo_signed", "complete", "demo_complete"].includes(contract.status)) continue;
      const type = normalizeType(contract.contractType);
      if (typeFilter !== "all" && type !== typeFilter) continue;
      if (statusFilter === "pending_signature" && contract.status !== "pending_signature") continue;
      if (statusFilter === "draft" && !["draft", "generated"].includes(contract.status)) continue;
      if (query.trim()) {
        const text = `${contract.personName} ${contract.personId} ${type}`.toLocaleLowerCase();
        if (!text.includes(query.trim().toLocaleLowerCase())) continue;
      }
      const group = people.get(contract.personId) ?? {
        personId: contract.personId, personName: contract.personName, contracts: [], latest: 0,
      };
      const match = group.contracts.findIndex((item) => normalizeType(item.contractType) === type);
      if (match === -1) group.contracts.push(contract);
      else {
        const old = group.contracts[match];
        if (priority(contract) > priority(old) ||
            (priority(contract) === priority(old) && timestamp(contract.updatedAt) > timestamp(old.updatedAt))) {
          group.contracts[match] = { ...contract, olderVersions: (contract.olderVersions ?? 0) + 1 + (old.olderVersions ?? 0) };
        } else {
          group.contracts[match] = { ...old, olderVersions: (old.olderVersions ?? 0) + 1 + (contract.olderVersions ?? 0) };
        }
      }
      group.latest = Math.max(group.latest, timestamp(contract.updatedAt));
      people.set(contract.personId, group);
    }
    return [...people.values()].sort((a, b) => b.latest - a.latest || a.personName.localeCompare(b.personName));
  }, [savedContracts, typeFilter, statusFilter, query]);
  const pages = Math.max(1, Math.ceil(groups.length / PAGE_SIZE));
  const currentPage = Math.min(page, pages);
  const visibleGroups = groups.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);
  const pendingCount = savedContracts.filter((item) => item.status === "pending_signature").length;
  const activeTypeCount = groups.reduce((sum, group) => sum + group.contracts.length, 0);

  async function removeFromQueue(contract: SavedContract) {
    const answer = window.confirm(
      `${t("Move to archive?")} ${normalizeType(contract.contractType)}\n\n` +
      t("It will disappear from the awaiting-signature list. This does NOT mark the contract as signed.")
    );
    if (!answer) return;
    setArchivingId(contract.id);
    setArchiveError("");
    try {
      const response = await fetch(`${API_URL}/api/workspace/contracts/${encodeURIComponent(contract.id)}`, {
        method: "DELETE", credentials: "include", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirmation: "\u0423\u0414\u0410\u041b\u0418\u0422\u042c" }),
      });
      const result = await response.json();
      if (!response.ok || !result?.success) throw new Error(result?.error ?? "Could not archive contract.");
      setRefresh((value) => value + 1);
    } catch (error) {
      setArchiveError(error instanceof Error ? error.message : "Could not archive contract.");
    } finally {
      setArchivingId(null);
    }
  }

  return (
    <div className="page contracts-page">
      
      <header className="contracts-header">
        <div>
          <span className="section-eyebrow">{t("CONTRACT WORKSPACE")}</span>
          <h1>{t("Contracts & awaiting signature")}</h1>
          <p>{language === "ru" ? "Выбирайте сохранённые шаблоны, редактируйте их и управляйте договорами, ожидающими подписи." : language === "cs" ? "Vyberte uložené šablony, upravujte je a spravujte smlouvy čekající na podpis." : "Choose saved templates, edit them, and manage contracts awaiting signature."}</p>
        </div>
        {person && <div className="contract-person-chip">
          <div className="contract-person-icon"><UserRound size={24} /></div>
          <div><span>{t("Creating for")}</span><strong>{fullName}</strong></div>
        </div>}
      </header>

      {/* Saved templates shared with the Dashboard.
          This is separate from existing unsigned-contract / PDF workflow. */}
      <ContractTemplateLibrary
        placement="contracts"
        personId={person?.personId ?? null}
        scanId={person?.scanId ?? null}
      />

      <section className="saved-contracts-section" aria-label={t("Current unsigned contracts")}>
        <header className="saved-contracts-heading"><div>
          <span className="section-eyebrow">{t("LOCAL CONTRACT ARCHIVE")}</span>
          <h2><Clock3 size={23}/> {t("Current documents")} <span className="saved-contracts-count">{groups.length}</span></h2>
          <p>{pendingCount} {t("pending-signature record(s). Archived documents are retained and are not considered signed automatically.")}</p>
        </div><button className="saved-contract-refresh" type="button" disabled={isLoading} onClick={() => setRefresh(n => n + 1)}><RefreshCw size={16}/> {t("Refresh")}</button></header>

        <div className="contract-archive-filters">
          <label className="contract-archive-search"><Search size={17}/>
            <input aria-label={t("Search client, ID or contract")} value={query} placeholder={t("Search person, ID or contract type...")} onChange={(e) => { setQuery(e.target.value); setPage(1); }}/>
          </label>
          <div className="contract-filter-row">
            <select aria-label={t("Contract type")} value={typeFilter} onChange={(e) => { setTypeFilter(e.target.value as typeof typeFilter); setPage(1); }}>
              <option value="all">{t("All types")}</option><option value="DPP">DPP</option><option value="DPČ">DPČ</option><option value="HPP">HPP</option>
            </select>
            <select aria-label={t("Contract status")} value={statusFilter} onChange={(e) => { setStatusFilter(e.target.value as typeof statusFilter); setPage(1); }}>
              <option value="all">{t("All active")}</option><option value="pending_signature">{t("Awaiting signature")}</option><option value="draft">{t("Drafts")}</option>
            </select>
          </div>
        </div>
        {archiveError && <p role="alert" className="contract-save-error">{archiveError}</p>}
        {isLoading ? <p className="saved-contracts-empty">{t("Loading contracts...")}</p> : !groups.length ?
          <p className="saved-contracts-empty">{t("No matching active contracts. Select another filter or create a contract for a person.")}</p> :
          <div className="contract-client-list">
            {visibleGroups.map((group, idx) => {
              const expanded = expandedId === group.personId || (expandedId === null && idx === 0 && currentPage === 1);
              return <article key={group.personId} className={`contract-client-card ${expanded ? "is-expanded" : ""}`}>
                <button type="button" className="contract-client-header" aria-expanded={expanded} onClick={() => setExpandedId(expanded ? "" : group.personId)}>
                  <span className="contract-client-avatar"><UserRound size={21}/></span>
                  <span className="contract-client-name"><strong>{group.personName}</strong><small>{t("Updated")} {formatDate(new Date(group.latest).toISOString(), dateLocale)} · {group.contracts.map(c=>normalizeType(c.contractType)).join(" + ")}</small></span>
                  <span className="contract-client-count">{group.contracts.length} {t("type(s)")}</span>
                  <ArrowDown className="contract-client-chevron" size={19}/>
                </button>
                {expanded && <div className="contract-client-body">
                  <div className="contract-client-types">
                    {group.contracts.slice().sort((a,b)=> normalizeType(a.contractType).localeCompare(normalizeType(b.contractType))).map(c => (
                      <div key={c.id} className="contract-type-line">
                        <span className="saved-contract-file"><FileText size={20}/></span>
                        <span className="saved-contract-main">
                          <strong>{normalizeType(c.contractType)} <span className={`saved-contract-state ${["pending_signature", "generated", "employee_signed", "demo_signed"].includes(c.status) ? "pending" : "draft"}`}>{["pending_signature", "generated"].includes(c.status) ? t("Awaiting signature") : ["employee_signed", "demo_signed", "complete", "demo_complete"].includes(c.status) ? t("Signed") : t("Draft")}</span></strong>
                          <small>{t("Updated")} {formatDate(c.updatedAt, dateLocale)} · {t(c.pdfAvailable ? "Local PDF saved" : "PDF not generated")}{c.olderVersions ? ` · ${c.olderVersions} ${t("older duplicate(s) hidden")}` : ""}</small>
                        </span>
                        <Link to={contractUrl(c)} className="contract-mini-action"><FileText size={15}/> {t("Open")}</Link>
                        {["pending_signature", "generated"].includes(c.status) && <button type="button" className="contract-archive-action" disabled={archivingId===c.id} onClick={() => void removeFromQueue(c)} title={t("Remove from awaiting signature; does not mark as signed")}>
                          <FolderClosed size={15}/> {t("Archive")}
                        </button>}
                      </div>
                    ))}
                  </div>
                  <Link className="contract-person-link" to={`/persons/${encodeURIComponent(group.personId)}`}>{t("Open person card")} <ArrowRight size={16}/></Link>
                </div>}
              </article>;
            })}
          </div>}
        {!isLoading && groups.length > PAGE_SIZE && <div className="contract-page-navigation">
          <span>{t("Showing")} {(currentPage-1)*PAGE_SIZE+1}–{Math.min(currentPage*PAGE_SIZE,groups.length)} {t("of")} {groups.length} {t("people")} · {activeTypeCount} {t("active types")}</span>
          <div><button disabled={currentPage<=1} onClick={() => {setPage(n=>n-1);setExpandedId(null);}}>{t("Previous")}</button>
            <button disabled={currentPage>=pages} onClick={() => {setPage(n=>n+1);setExpandedId(null);}}>{t("Next")}</button></div>
        </div>}
        <p className="contract-archive-note">{t("Only up to 10 people are shown per page. Legacy duplicates remain in PostgreSQL for audit and are not automatically deleted. Archiving removes an item from this queue, not from your records.")}</p>
      </section>
    </div>
  );
}
