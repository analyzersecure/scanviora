import { useLanguage } from "../i18n/language";
import { useCallback, useEffect, useRef, useState } from "react";
import "./HppCompanyPicker.css";

/** The same ARES endpoints and server-side company profiles as Scanviora AI Contract Studio. */
export type HppSelectedCompany = {
  ico: string;
  name: string;
  address: string;
  dic?: string;
  representativeName?: string;
  representativeTitle?: string;
  fromSaved?: boolean;
};

type JsonObject = Record<string, unknown>;
function isRecord(v: unknown): v is JsonObject { return v !== null && typeof v === "object" && !Array.isArray(v); }
function field(v: unknown): string { return typeof v === "string" || typeof v === "number" ? String(v).trim() : ""; }
function first(...values: unknown[]): string { return values.map(field).find(Boolean) || ""; }
function buildAddress(value: unknown): string {
  if (typeof value === "string") return value.trim();
  if (!isRecord(value)) return "";
  return first(value.textovaAdresa, value.registeredAddress, value.formattedAddress, value.address) ||
    [first(value.nazevUlice, value.nazevCastiObce),
      [field(value.cisloDomovni),field(value.cisloOrientacni)].filter(Boolean).join("/"),
      [field(value.psc),field(value.nazevObce)].filter(Boolean).join(" ")].filter(Boolean).join(", ");
}
export function normalizeAresCompany(raw: unknown): HppSelectedCompany | null {
  if (!isRecord(raw)) return null;
  const ico = first(raw.ico, raw.ic, raw.icO, raw["IČO"]).replace(/\s/g, "");
  // Existing Fastify adapter returns legalName + registeredAddress, NOT name + address.
  const name = first(raw.legalName, raw.name, raw.obchodniJmeno, raw.nazev, raw.companyName, raw.firma);
  const address = buildAddress(raw.registeredAddress ?? raw.address ?? raw.sidlo ?? raw.adresa);
  if (!/^\d{8}$/.test(ico) || !name) return null;
  return {
    ico, name, address,
    dic: first(raw.dic, raw.dicCz),
    representativeName: field(raw.representativeName),
    representativeTitle: field(raw.representativeTitle),
  };
}
function findResults(payload: unknown): unknown[] {
  if (Array.isArray(payload)) return payload;
  if (!isRecord(payload)) return [];
  for (const key of ["results","companies","items","data","ekonomickeSubjekty","records"]) {
    const value = payload[key];
    if (Array.isArray(value)) return value;
    if (isRecord(value)) { const nested = findResults(value); if (nested.length) return nested; }
  }
  if (isRecord(payload.company)) return [payload.company];
  return normalizeAresCompany(payload) ? [payload] : [];
}
export function parseAresSearch(payload: unknown): {companies:HppSelectedCompany[]; total:number|null} {
  const unique = new Map<string,HppSelectedCompany>();
  for (const row of findResults(payload)) {
    const company = normalizeAresCompany(row);
    if (company) unique.set(company.ico,company);
  }
  const totalRaw = isRecord(payload) ? payload.total ?? payload.count ?? payload.totalCount : null;
  return {companies:[...unique.values()],total:typeof totalRaw==="number"&&Number.isFinite(totalRaw)?totalRaw:null};
}
async function apiGet(url:string,signal?:AbortSignal):Promise<unknown> {
  const response = await fetch(url,{cache:"no-store",signal});
  const payload:unknown = await response.json().catch(()=>({}));
  if (!response.ok || (isRecord(payload) && payload.success === false)) {
    throw new Error(isRecord(payload) ? first(payload.error,payload.message) || `HTTP ${response.status}` : `HTTP ${response.status}`);
  }
  return payload;
}

export default function HppCompanyPicker({apiUrl,onChoose,disabled=false,currentEmployerIco="",representativeName=""}: {
  apiUrl:string;
  onChoose:(company:HppSelectedCompany)=>void;
  disabled?:boolean;
  /** Optional current employer information is only used when user explicitly saves a profile. */
  currentEmployerIco?:string;
  representativeName?:string;
}) {
  const { t } = useLanguage();
  const base=apiUrl.replace(/\/$/,"");
  const [open,setOpen]=useState(false);
  const [query,setQuery]=useState("");
  const [loading,setLoading]=useState(false);
  const [results,setResults]=useState<HppSelectedCompany[]>([]);
  const [saved,setSaved]=useState<HppSelectedCompany[]>([]);
  const [savedLoading,setSavedLoading]=useState(false);
  const [message,setMessage]=useState("Введите название компании или IČO.");
  const [error,setError]=useState("");
  const [savedError,setSavedError]=useState("");
  const [savingCompany,setSavingCompany]=useState(false);
  const [saveMessage,setSaveMessage]=useState("");
  const searchInput=useRef<HTMLInputElement|null>(null);
  const activeRequest=useRef<AbortController|null>(null);
  const activeSavedRequest=useRef<AbortController|null>(null);

  const close=useCallback(()=>{
    activeRequest.current?.abort();activeSavedRequest.current?.abort();
    setLoading(false);setSavedLoading(false);setOpen(false);
  },[]);
  const loadSaved=useCallback(async()=>{
    activeSavedRequest.current?.abort();
    const controller=new AbortController();activeSavedRequest.current=controller;
    setSavedLoading(true);setSavedError("");
    try {
      const payload=await apiGet(`${base}/api/workspace/employer-profiles`,controller.signal);
      if (!controller.signal.aborted) setSaved(parseAresSearch(payload).companies);
    } catch(e) {
      if (!controller.signal.aborted) setSavedError(`Не удалось загрузить справочник: ${e instanceof Error?e.message:String(e)}`);
    } finally {if (activeSavedRequest.current===controller) setSavedLoading(false);}
  },[base]);
  useEffect(()=>{
    if (!open)return;
    searchInput.current?.focus();
    void loadSaved();
    const esc=(e:KeyboardEvent)=>{if(e.key==="Escape")close();};
    window.addEventListener("keydown",esc);
    return ()=>{window.removeEventListener("keydown",esc);activeSavedRequest.current?.abort();};
  },[open,close,loadSaved]);

  const choose=async(company:HppSelectedCompany,fromSaved=false)=>{
    if(disabled)return;
    setLoading(true);setError("");
    try {
      // Match existing Contract Studio: fresh ARES choice is resolved by IČO.
      // Saved profiles retain their manually verified representative.
      let selected={...company,fromSaved};
      if(!fromSaved){
        const payload=await apiGet(`${base}/api/workspace/ares/search?q=${encodeURIComponent(company.ico)}`);
        const official=parseAresSearch(payload).companies[0];
        if(!official)throw Error("ARES не подтвердил реквизиты компании");
        selected={...official,fromSaved:false};
      }
      onChoose(selected);close();
    }catch(e){setError(`Не удалось выбрать фирму: ${e instanceof Error?e.message:String(e)}`);}
    finally{setLoading(false);}
  };
  const search=async()=>{
    const value=query.trim();
    if(value.length<3){setError("Введите не менее 3 символов или 8 цифр IČO.");return;}
    activeRequest.current?.abort();
    const controller=new AbortController();activeRequest.current=controller;
    setLoading(true);setError("");setResults([]);setMessage("Ищем в ARES…");
    try{
      const payload=await apiGet(`${base}/api/workspace/ares/search?q=${encodeURIComponent(value)}`,controller.signal);
      if(controller.signal.aborted)return;
      const parsed=parseAresSearch(payload);
      setResults(parsed.companies);
      setMessage(parsed.companies.length ? `Найдено: ${parsed.total??parsed.companies.length} · показано: ${parsed.companies.length}` : "Компании не найдены.");
    }catch(e){if(!controller.signal.aborted)setError(`Ошибка ARES: ${e instanceof Error?e.message:String(e)}`);}
    finally{if(activeRequest.current===controller)setLoading(false);}
  };
  const saveEmployer=async()=>{
    const ico=currentEmployerIco.trim();
    if(!/^\d{8}$/.test(ico)){setSaveMessage("Сначала выбери компанию из ARES.");return;}
    if(disabled)return;
    setSavingCompany(true);setSaveMessage("");
    try{
      const existing=saved.find(s=>s.ico===ico);
      const response=await fetch(`${base}/api/workspace/employer-profiles`,{
        method:"POST",cache:"no-store",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({ico,representativeName:representativeName.trim()||existing?.representativeName||"",
          representativeTitle:existing?.representativeTitle||""}),
      });
      const payload:unknown=await response.json().catch(()=>({}));
      if(!response.ok || !isRecord(payload)||payload.success!==true)throw Error(isRecord(payload)?first(payload.error,payload.message)||`HTTP ${response.status}`:`HTTP ${response.status}`);
      setSaveMessage("✓ Компания сохранена в общем справочнике Contract Studio.");
      void loadSaved();
    }catch(e){setSaveMessage(`Не удалось сохранить: ${e instanceof Error?e.message:String(e)}`);}
    finally{setSavingCompany(false);}
  };

  return <>
    <div className="hpp-company-launch">
      <div><strong>{t("Работодатель · ARES")}</strong><small>{t("Единый поиск и общий справочник первого Contract Studio")}</small></div>
      <button type="button" className="hpp-button hpp-primary" disabled={disabled} onClick={()=>{setError("");setOpen(true);}}>{t("Выбрать компанию")}</button>
      {currentEmployerIco && <button type="button" className="hpp-button hpp-secondary" disabled={disabled||savingCompany} onClick={()=>void saveEmployer()}>
        {savingCompany?"Сохранение…":"Сохранить в «Мои компании»"}
      </button>}
      {saveMessage && <small role="status">{saveMessage}</small>}
      {disabled && <small>{t("Для изменения работодателя сначала очисти подписи.")}</small>}
    </div>
    {open && <div className="hpp-company-overlay" onMouseDown={e=>{if(e.target===e.currentTarget)close();}}>
      <div className="hpp-company-dialog" role="dialog" aria-modal="true" aria-label={t("Компании Чехии · ARES")}>
        <div className="hpp-company-head"><div><h2>{t("Компании Чехии · ARES")}</h2><small>{t("Официальный реестр Минфина ЧР · поиск названия или IČO")}</small></div>
          <button type="button" className="hpp-company-close" onClick={close} aria-label={t("Закрыть")}>×</button></div>
        <form className="hpp-company-search" onSubmit={e=>{e.preventDefault();void search();}}>
          <input ref={searchInput} value={query} onChange={e=>setQuery(e.target.value)} placeholder={t("Название фирмы или 8 цифр IČO")}/>
          <button type="submit" className="hpp-button hpp-primary" disabled={loading}>{loading?"Поиск…":"Найти"}</button>
        </form>
        {error ? <p className="hpp-company-error" role="alert">{error}</p> : <p className="hpp-company-muted" role="status">{message}</p>}
        <div className="hpp-company-results" aria-label="Найденные компании">
          {results.map(c=><button type="button" disabled={loading} className="hpp-company-result" key={c.ico} onClick={()=>void choose(c)}>
            <span><strong>{c.name}</strong><small>{c.address||"Адрес не указан"}</small></span><span>IČO {c.ico}</span>
          </button>)}
        </div>
        <div className="hpp-company-saved-head"><strong>{t("Мои сохранённые компании · общий справочник")}</strong>
          <button type="button" className="hpp-button hpp-secondary" disabled={savedLoading} onClick={()=>void loadSaved()}>{t("↻ Обновить")}</button></div>
        {savedError && <p className="hpp-company-error" role="alert">{savedError}</p>}
        <div className="hpp-company-saved">
          {savedLoading ? <small>{t("Загрузка…")}</small> : saved.length ? saved.map(c=><button type="button" className="hpp-company-result" key={c.ico} onClick={()=>void choose(c,true)}>
            <span><strong>{c.name}</strong><small>{c.address}</small></span><span>IČO {c.ico}</span>
          </button>) : <small>{t("Сохранённых компаний пока нет. Выбери фирму и сохрани её в общий справочник.")}</small>}
        </div>
        <p className="hpp-company-muted hpp-company-footnote">{t("ARES показывает регистрационные сведения. Полномочия представителя и право подписи проверяются отдельно.")}</p>
      </div>
    </div>}
  </>;
}
