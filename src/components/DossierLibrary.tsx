import { useLanguage } from "../i18n/language";
import { documentCategory, documentTypeLabel } from "../i18n/documentLabels";
import { useEffect, useMemo, useState } from "react";
import { FileText, FolderOpen, RefreshCw, Search, ShieldCheck } from "lucide-react";
import DocumentTrashPanel, { ArchiveDocumentButton } from "./DocumentTrashControls";
import "./DossierLibrary.css";

const TYPES = [
  ["passport", "Passport"], ["visa", "Visa"], ["residence", "Residence permit"],
  ["registration", "Registration"], ["identity", "Identity card"],
  ["other", "Other document"],
] as const;
type Entry = { id: string; scanId: string; personDocumentId: string | null;
  documentType: string; documentNumber: string; fileName: string; createdAt: string;
  issuingCountry: string; validUntil: string | null; hasImage: boolean; imageUrl: string | null };
type DossierResponse = { success: boolean; documents?: Array<{ id:string; documentType:string;
  documentNumber:string; issuingCountry:string | null; validUntil:string | null }>;
  scans?: Array<{ id:string; personDocumentId:string | null; fileName:string;
  createdAt:string; imageAvailable:boolean; imageUrl:string | null }>; code?:string };
function safePreview(personId:string, scanId:string, url:string | null): string | null {
  const expected = `/api/workspace/people/${encodeURIComponent(personId)}/scans/${encodeURIComponent(scanId)}/preview`;
  return url === expected ? expected : null;
}
export default function DossierLibrary({personId}:{personId:string}) {
  const {t, language} = useLanguage();
  const dateLocale = language === "cs" ? "cs-CZ" : language === "ru" ? "ru-RU" : "en-US";
  const [entries,setEntries] = useState<Entry[]>([]);
  const [loading,setLoading] = useState(true);
  const [error,setError] = useState("");
  const [filter,setFilter] = useState("all");
  const [query,setQuery] = useState("");
  const [reloadIndex,setReloadIndex] = useState(0);
  const reload = async () => { setReloadIndex(value => value + 1); };
  useEffect(() => {
    let alive = true;
    const controller = new AbortController();
    setLoading(true); setError(""); setEntries([]);
    (async () => {
      const response = await fetch(`/api/workspace/dossier/${encodeURIComponent(personId)}`, {
        credentials:"include", cache:"no-store", signal:controller.signal,
      });
      const body = await response.json() as DossierResponse;
      if (!response.ok || !body.success) throw new Error(body.code || `HTTP ${response.status}`);
      const docs = new Map((body.documents || []).map(d=>[d.id,d]));
      const list: Entry[] = (body.scans || []).map(s=> {
        const doc = s.personDocumentId ? docs.get(s.personDocumentId) : undefined;
        return { id:s.id, scanId:s.id, personDocumentId:s.personDocumentId,
          documentType:doc?.documentType || "other", documentNumber:doc?.documentNumber || "",
          fileName:s.fileName, createdAt:s.createdAt,
          issuingCountry:doc?.issuingCountry || "",validUntil:doc?.validUntil || null,
          hasImage:s.imageAvailable,
          imageUrl:s.imageAvailable ? safePreview(personId,s.id,s.imageUrl) : null };
      });
      if(alive) setEntries(list);
    })().catch(e=> { if(alive && !controller.signal.aborted) setError(e instanceof Error?t(e.message):t("Ошибка загрузки")); })
      .finally(()=>{if(alive)setLoading(false)});
    return ()=>{alive=false;controller.abort()};
  },[personId,reloadIndex, t]);
  const groups=useMemo(()=>TYPES.map(([key,label])=>({key,label,count:entries.filter(e=>documentCategory(e.documentType)===key).length})),[entries]);
  const visible=entries.filter(e=>(filter==="all"||documentCategory(e.documentType)===filter) &&
    `${e.fileName} ${e.documentNumber}`.toLowerCase().includes(query.trim().toLowerCase()));
  return <section className="dlib">
    <div className="dlib-heading"><div><span className="dlib-eyebrow">DOCUMENT LIBRARY · WORKSPACE</span>
      <h2>{t("Все документы по категориям")}</h2>
      <p>{t("Оригиналы доступны только текущему рабочему пространству.")}</p></div>
      <button type="button" onClick={()=>setReloadIndex(v=>v+1)}><RefreshCw size={15}/>{t("Обновить")}</button></div>
    <div className="dlib-types">{groups.map(g=><button type="button" key={g.key} className={filter===g.key?"active":""} onClick={()=>setFilter(v=>v===g.key?"all":g.key)}>
      <FolderOpen size={17}/><span>{t(g.label)}</span><strong>{g.count}</strong></button>)}</div>
    <div className="dlib-toolbar"><label><Search size={16}/><input value={query} onChange={e=>setQuery(e.target.value)} placeholder={t("Поиск по файлу или номеру")}/></label>
      <span>{visible.length} {t("файлов ·")} {entries.length} {t("сканов")}</span></div>
    {error&&<p role="alert" className="dlib-error">{t(error)}</p>}
    {loading?<p>{t("Загрузка архива…")}</p>:visible.length===0?<div className="dlib-empty">{t("Нет файлов в выбранной категории.")}</div>:<div className="dlib-grid">
      {visible.map(e=><article key={e.id} className="dlib-card"><div className="dlib-card-top"><FileText size={17}/><b>{documentTypeLabel(e.documentType, t)}</b>
        {e.personDocumentId&&<span><ShieldCheck size={14}/>{t("ID документ")}</span>}</div>
        <h3 title={e.fileName}>{e.fileName}</h3><small>{new Date(e.createdAt).toLocaleString(dateLocale)}</small>
        {e.documentNumber&&<p>{t("Номер:")} <strong>{e.documentNumber}</strong></p>}
        <div className="dlib-actions">{e.hasImage&&e.imageUrl?
          <a href={e.imageUrl} target="_blank" rel="noreferrer"><FileText size={15}/>{t("Оригинал")}</a>:
          <span>{t("Оригинал недоступен")}</span>}<ArchiveDocumentButton personId={personId} id={e.scanId} kind="scans" onChanged={reload}/></div>
      </article>)}</div>}
    <DocumentTrashPanel personId={personId} onChanged={reload}/>
  </section>;
}
