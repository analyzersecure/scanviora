import { useLanguage } from "../i18n/language";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  normalizeHpp, validateHpp,
  type HppContractData, type HppIssue,
} from "../../server/contracts/hpp/hppSchema";
import "./HppContractStudio.css";
import HppSignaturePad, { type HppSignaturePreview } from "./HppSignaturePad";
import HppCompanyPicker, { type HppSelectedCompany } from "./HppCompanyPicker";
import HppLegalStudio from "./HppLegalStudio";
import HppTemplateLibrary from "./HppTemplateLibrary";
import { cleanHppLegalDoc, renderHppLegalHtml, type HppLegalDoc } from "../../server/contracts/hpp/hppLegalEdit";

const API_URL = (import.meta.env.VITE_API_URL || "").replace(/\/$/, "");
const defaultDraft = normalizeHpp({
  employmentTerm: "indefinite", weeklyHours: 40, salaryPaymentDay: 15,
  probationMonths: 0, signatureDate: "",
});
type HppSignatureSet = { employer?:HppSignaturePreview; employee?:HppSignaturePreview };
type PersonOption = { personId: string; firstName: string; lastName: string; birthDate: string };

function HppField({ k, label, type="text", placeholder="", required=false, wide=false, form, update, errorsFor }: {
  k: keyof HppContractData; label:string; type?:string; placeholder?:string; required?:boolean; wide?:boolean;
  form: HppContractData;
  update: <K extends keyof HppContractData>(field:K,value:HppContractData[K])=>void;
  errorsFor: (field:keyof HppContractData)=>string;
}) {
  const value = form[k];
  return <label className={`hpp-field ${wide ? "hpp-wide" : ""}`}>
    <span>{label} {required ? <em>*</em>:null}</span>
    <input type={type} value={typeof value === "boolean" ? "" : String(value)} placeholder={placeholder}
      onChange={e => update(k, (type === "number" ? Number(e.target.value) : e.target.value) as never)}
      aria-invalid={Boolean(errorsFor(k))} />
    {errorsFor(k) ? <small className="hpp-error">{errorsFor(k)}</small> : null}
  </label>;
}

export default function HppContractStudio() {
  const { t } = useLanguage();
  const [params, setParams] = useSearchParams();
  const [personId, setPersonId] = useState(params.get("personId") || "");
  const [contractId, setContractId] = useState(params.get("contractId") || "");
  const [people, setPeople] = useState<PersonOption[]>([]);
  const [form, setForm] = useState<HppContractData>(defaultDraft);
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState("");
  const [message, setMessage] = useState("");
  const [apiError, setApiError] = useState("");
  const [section, setSection] = useState("parties");
  const [filter, setFilter] = useState("");
  const [signatures,setSignatures] = useState<HppSignatureSet>({});
  const [storedHash,setStoredHash] = useState("");
  const [legalDoc,setLegalDoc] = useState<HppLegalDoc>(()=>cleanHppLegalDoc({}));
  const [revision,setRevision] = useState(1);
  const [history,setHistory] = useState<Array<{revision:number;hpp:unknown;legalDoc:unknown}>>([]);
  const [activeClause,setActiveClause] = useState('');

  const validation = useMemo(() => validateHpp(form), [form]);
  const legalHtml = useMemo(() => {
    let html = renderHppLegalHtml(form,legalDoc);
    const box = (sig:HppSignaturePreview|undefined,label:string) =>
      `<div class="hpp-signed-slot">${sig ? `<img src="${sig.image}" alt="Podpis"/><small>${sig.signedBy.replace(/[<>&]/g,"")} · ${sig.recordedAt.slice(0,10)}</small>` : "................................................"}<br>${label}</div>`;
    if (signatures.employer || signatures.employee) html = html.replace(/<div class="hpp-signatures">[\s\S]*?<\/div>\s*<\/article>/,
      `<div class="hpp-signatures">${box(signatures.employer,"Zaměstnavatel")}${box(signatures.employee,"Zaměstnanec")}</div></article>`);
    return html;
  }, [form,signatures,legalDoc]);
  const hasErrors = validation.errors.length > 0;
  const errorsFor = (field: keyof HppContractData): string => validation.errors.filter(x => x.field === field).map(x => x.message).join(" · ");
  const update = <K extends keyof HppContractData>(field: K, value: HppContractData[K]) => {
    setForm(p => ({ ...p, [field]: value }));
    setMessage("");
    setStatus("edited");
  };

  const getJson = useCallback(async (url: string, options?: RequestInit) => {
    const response = await fetch(`${API_URL}${url}`, { cache: "no-store", credentials: "include", ...options });
    const json = await response.json();
    if (!response.ok) throw new Error(json?.error || `HTTP ${response.status}`);
    return json;
  }, []);

  useEffect(() => {
    getJson("/api/workspace/people").then(result => {
      const found = new Map<string, PersonOption>();
      for (const item of Array.isArray(result?.people) ? result.people : []) {
        if (item.id && !found.has(item.id)) found.set(item.id, {
          personId: item.id, firstName: item.firstName || "", lastName: item.lastName || "", birthDate: "",
        });
      }
      setPeople([...found.values()].sort((a,b) => `${a.lastName}${a.firstName}`.localeCompare(`${b.lastName}${b.firstName}`)));
    }).catch(err => setApiError(`${t("Не удалось загрузить клиентов:")} ${err.message}`));
  }, [getJson, t]);

  useEffect(() => {
    if (!contractId) return;
    getJson(`/api/hpp-contracts/${encodeURIComponent(contractId)}`).then(response => {
      const c = response.contract;
      if (!c?.data?.hpp) throw new Error("The saved HPP contract has no editable data");
      setPersonId(c.personId);
      setForm(normalizeHpp(c.data.hpp));
      setSignatures(c.data.hppSignatures || {});
      setStoredHash(String(c.data.documentHash||""));
      setLegalDoc(cleanHppLegalDoc(c.data.hppLegalDoc));
      setRevision(Number(c.data.hppRevision)||1);
      setHistory(Array.isArray(c.data.hppRevisions)?c.data.hppRevisions:[]);
      setStatus(c.status);
      setMessage(t("Ранее сохранённый HPP открыт для редактирования."));
    }).catch(err => setApiError(`${t("Ошибка открытия черновика:")} ${err.message}`));
  }, [contractId, getJson, t]);

  const choosePerson = (id: string) => {
    setPersonId(id);
    setContractId("");setSignatures({});setStoredHash("");setLegalDoc(cleanHppLegalDoc({}));setRevision(1);setHistory([]);
    const person = people.find(p => p.personId === id);
    if (person) setForm(prev => ({ ...prev, employeeFirstName: person.firstName,
      employeeLastName: person.lastName, employeeBirthDate: person.birthDate }));
    setMessage("");
    setStatus("edited");
  };

  const loadPersonById = async () => {
    if (!personId) { setApiError(t("Введи Person ID")); return; }
    setApiError("");
    try {
      const data = await getJson(`/api/workspace/dossier/${encodeURIComponent(personId)}`);
      const p = data?.person;
      if (!p) throw new Error(t("Карточка не найдена"));
      setForm(prev => ({ ...prev, employeeFirstName: String(p.firstName||""),
        employeeLastName: String(p.lastName||""), employeeBirthDate: String(p.birthDate||"").slice(0,10) }));
      setStatus("edited");
      setMessage(t("Данные сотрудника загружены из карточки."));
    } catch(err) {setApiError(err instanceof Error ? err.message : String(err));}
  };

  const save = async () => {
    if (hasErrors || !personId) { setApiError(t("Выбери клиента и исправь обязательные поля.")); return; }
    setApiError(""); setMessage(""); setSaving(true);
    try {
      const result = await getJson("/api/hpp-contracts/drafts", {
        method:"POST", headers: {"Content-Type":"application/json"},
        body: JSON.stringify({ personId, contractId: contractId || undefined, hpp: form, legalDoc, expectedRevision: contractId?revision:undefined }),
      });
      setContractId(result.id);setStoredHash(String(result.documentHash||""));setRevision(Number(result.revision)||1);setStatus("draft");
      void getJson(`/api/hpp-contracts/${encodeURIComponent(result.id)}`).then(res=>setHistory(Array.isArray(res.contract?.data?.hppRevisions)?res.contract.data.hppRevisions:[])).catch(()=>{});
      setParams({ personId, contractId: result.id }, {replace:true});
      setMessage(t("Черновик HPP сохранён в PostgreSQL. Подписывать его можно только после юридической проверки и настройки общего подписания."));
    } catch (err) { setApiError(err instanceof Error ? t(err.message) : t("Ошибка сохранения")); }
    finally {setSaving(false);}
  };

  const selectEmployer = (company: HppSelectedCompany) => {
    if (signatures.employer || signatures.employee) {
      setApiError(t("Сначала очисти подписи, чтобы изменить работодателя."));
      return;
    }
    setForm(prev => ({ ...prev, employerIco: company.ico,
      employerName: company.name, employerAddress: company.address,
      // Reuse a saved representative only for the selected company, never the prior employer.
      employerRepresentative: company.fromSaved
        ? (company.representativeName || "")
        : (prev.employerIco === company.ico ? prev.employerRepresentative : "") }));
    setApiError("");
    setMessage(`${t("Компания выбрана:")} ${company.name}. ${t(". Представителя и право подписи проверь отдельно.")}`);
    setStatus("edited");
  };

  const saveGraphicSignature = async (role:"employer"|"employee",image:string,signedBy:string)=>{
    if(!contractId||status!=="draft"||!storedHash) throw new Error(t("Сначала сохрани текущий текст договора"));
    setApiError("");
    try {
      const result=await getJson(`/api/hpp-contracts/${encodeURIComponent(contractId)}/signature`,{
        method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({role,image,signedBy,documentHash:storedHash}),
      });
      setSignatures(result.signatures||{});
      setMessage(t("Графическая подпись сохранена в черновике HPP. Личность подписанта не проверена."));
    }catch(err){setApiError(err instanceof Error?err.message:String(err));}
  };
  const clearGraphicSignatures=async()=>{
    if(!contractId||!window.confirm(t("Очистить обе графические подписи из черновика HPP?")))return;
    try {
      await getJson(`/api/hpp-contracts/${encodeURIComponent(contractId)}/signatures`,{method:"DELETE"});
      setSignatures({});setMessage(t("Подписи очищены. Теперь можно менять текст и сохранять черновик."));
    }catch(err){setApiError(err instanceof Error?err.message:String(err));}
  };

  const filteredPeople = people.filter(p => `${p.firstName} ${p.lastName}`.toLowerCase().includes(filter.toLowerCase()));
  const sections = [
    {id:"parties", label:"Parties"}, {id:"terms", label:"Work and term"},
    {id:"salary", label:"Pay"}, {id:"legal", label:"Additional"}, {id:"legal-full",label:"Full edit"}, {id:"versions",label:"Versions"}, {id:"sign",label:"Signatures"},
  ];
  return <div className="hpp-page">
    <div className="hpp-topline">
      <div><span className="hpp-eyebrow">Scanviora AI / CONTRACT STUDIO / HPP</span>
        <h1>{t("Pracovní smlouva")} <span>HPP</span></h1>
        <p>{t("Новый трудовой договор — с существующей карточкой клиента и сохранением в PostgreSQL.")}</p>
      </div>
      <div className="hpp-actions">
        <Link to="/contract-templates" className="hpp-button hpp-secondary">{t("Старый Contract Studio")}</Link>
        <button className="hpp-button hpp-secondary" onClick={() => window.print()}>{t("Печать / PDF")}</button>
        <button className="hpp-button hpp-primary" disabled={saving || hasErrors || !personId || (!!contractId && status !== "draft" && status !== "edited")} onClick={() => void save()}>{t(saving?"Сохранение…":"Сохранить черновик")}</button>
      </div>
    </div>
    {apiError ? <div className="hpp-alert hpp-alert-error">{t(apiError)}</div> : null}
    {message ? <div className="hpp-alert hpp-alert-success">{t(message)}</div> : null}
    <div className="hpp-workspace">
      <aside className="hpp-editor">
        <div className="hpp-employee-block">
          <div className="hpp-head"><strong>{t("Сотрудник из базы")}</strong><span>{contractId ? `${t("Черновик")} ${contractId.slice(0,10)}…` : t("Новый HPP")}</span></div>
          <input aria-label={t("Поиск клиента")} placeholder={t("Поиск имени или фамилии")} value={filter} onChange={e => setFilter(e.target.value)} />
          <select aria-label={t("Выбрать клиента")} value={personId} onChange={e => choosePerson(e.target.value)}>
            <option value="">{t("— Выбери клиента Scanviora AI —")}</option>
            {filteredPeople.map(p => <option key={p.personId} value={p.personId}>{p.lastName} {p.firstName}</option>)}
          </select>
          {!people.length ? <small>{t("Список формируется из /api/history. Если клиент без сканов, открой его Person ID из карточки.")}</small> : null}
          <div className="hpp-personid"><input aria-label="Person ID" placeholder={t("Или вставь Person ID")} value={personId} onChange={e => {setPersonId(e.target.value.trim());setContractId("");setSignatures({});setStoredHash("");setLegalDoc(cleanHppLegalDoc({}));setRevision(1);setHistory([]);setStatus("edited");}} />
            <button onClick={() => void loadPersonById()} type="button">{t("Подтянуть из карточки")}</button></div>
        </div>
        <div className="hpp-tabs">{sections.map(s=><button key={s.id} className={section===s.id?"active":""} onClick={()=>setSection(s.id)}>{t(s.label)}</button>)}</div>
        {section === "parties" && <div className="hpp-form-grid">
          <h3>{t("Работодатель")}</h3>
          <div className="hpp-wide">
            <HppCompanyPicker apiUrl={API_URL}
              disabled={Boolean(signatures.employer || signatures.employee)}
              currentEmployerIco={form.employerIco}
              representativeName={form.employerRepresentative}
              onChoose={selectEmployer} />
          </div>
          <HppField k="employerName" label="Název zaměstnavatele" required wide form={form} update={update} errorsFor={errorsFor} />
          <HppField k="employerIco" label="IČO" placeholder="12345678" form={form} update={update} errorsFor={errorsFor} />
          <HppField k="employerRepresentative" label="Zastoupený" form={form} update={update} errorsFor={errorsFor} />
          <HppField k="employerAddress" label="Sídlo" required wide form={form} update={update} errorsFor={errorsFor} />
          <h3>{t("Сотрудник")}</h3>
          <HppField k="employeeFirstName" label={t("Jméno")} required form={form} update={update} errorsFor={errorsFor} />
          <HppField k="employeeLastName" label={t("Příjmení")} required form={form} update={update} errorsFor={errorsFor} />
          <HppField k="employeeBirthDate" label={t("Datum narození")} type="date" form={form} update={update} errorsFor={errorsFor} />
          <HppField k="employeeAddress" label="Bydliště" wide form={form} update={update} errorsFor={errorsFor} />
        </div>}
        {section === "terms" && <div className="hpp-form-grid">
          <h3>{t("Условия трудового договора")}</h3>
          <HppField k="jobTitle" label="Druh práce" required wide placeholder="Administrativní pracovník" form={form} update={update} errorsFor={errorsFor} />
          <HppField k="placeOfWork" label={t("Místo výkonu práce")} required wide placeholder="Praha, Česká republika" form={form} update={update} errorsFor={errorsFor} />
          <HppField k="startDate" label={t("Den nástupu do práce")} type="date" required form={form} update={update} errorsFor={errorsFor} />
          <label className="hpp-field"><span>{t("Doba trvání")}</span><select value={form.employmentTerm} onChange={e => update("employmentTerm", e.target.value as "fixed"|"indefinite")}><option value="indefinite">{t("Na dobu neurčitou")}</option><option value="fixed">{t("Na dobu určitou")}</option></select></label>
          {form.employmentTerm === "fixed" ? <HppField k="endDate" label={t("Doba určitá do")} type="date" required form={form} update={update} errorsFor={errorsFor} />:null}
          <HppField k="weeklyHours" label={t("Týdenní pracovní doba (hodin)")} type="number" form={form} update={update} errorsFor={errorsFor} />
          <label className="hpp-field hpp-wide hpp-checkbox"><input type="checkbox" checked={form.isManager} onChange={e => update("isManager", e.target.checked)} /><span>{t("Vedoucí zaměstnanec (для предела испытательного срока)")}</span></label>
          <HppField k="probationMonths" label={t("Zkušební doba (měsíce, 0 = без неё)")} type="number" form={form} update={update} errorsFor={errorsFor} />
        </div>}
        {section === "salary" && <div className="hpp-form-grid">
          <h3>{t("Вознаграждение")}</h3>
          <HppField k="grossMonthlySalary" label={t("Hrubá mzda — Kč / měsíc")} type="number" required form={form} update={update} errorsFor={errorsFor} />
          <HppField k="salaryPaymentDay" label={t("Výplatní termín — день месяца")} type="number" form={form} update={update} errorsFor={errorsFor} />
          <div className="hpp-tip hpp-wide">{t("Сумму указываем **brutto**, не netto. Сверхурочные, надбавки и другие обязательные выплаты регулируются законодательством. Условия можно уточнить дополнительным соглашением.")}</div>
        </div>}
        {section === "legal" && <div className="hpp-form-grid">
          <h3>{t("Подписание и дополнительные условия")}</h3>
          <HppField k="signaturePlace" label={t("Místo podpisu")} form={form} update={update} errorsFor={errorsFor} />
          <HppField k="signatureDate" label={t("Datum podpisu")} type="date" form={form} update={update} errorsFor={errorsFor} />
          <label className="hpp-field hpp-wide"><span>{t("Особые условия (дополнительная редакция)")}</span><textarea rows={5} value={form.notes} onChange={e=>update("notes",e.target.value)} /></label>
          <div className="hpp-tip hpp-wide">{t("Графические подписи находятся на отдельной вкладке. Финальное удалённое подписание и официальный PDF-архив по-прежнему обслуживаются основным Contract Studio.")}</div>
        </div>}
        {section === "legal-full" && <HppLegalStudio form={form} value={legalDoc}
          selected={activeClause} disabled={Boolean(signatures.employer||signatures.employee)}
          templateControls={<HppTemplateLibrary form={form} legalDoc={legalDoc}
            disabled={Boolean(signatures.employer||signatures.employee)}
            onApply={(fields, legal)=>{setForm(prev=>({...prev,...fields}));setLegalDoc(legal);setStatus('edited');setMessage(t("Шаблон загружен. Проверьте реквизиты перед сохранением черновика."));}} />}
          onSelect={id=>{setActiveClause(id);document.querySelector(`[data-hpp-clause="${id}"]`)?.scrollIntoView({behavior:'smooth',block:'center'});}}
          onChange={next=>{setLegalDoc(next);setStatus('edited');setMessage('');}} />}
        {section === "versions" && <div className="hpp-sign-section">
          <h3>{t("История черновика HPP")}</h3>
          <p>{t("Текущая редакция: #")}{revision}{t(". Предыдущие редакции сохраняются в PostgreSQL (до 30).")}</p>
          {history.length===0?<p>{t("Предыдущих редакций ещё нет. Сохрани черновик, затем измени и сохрани снова.")}</p>:null}
          {history.map((v,i)=><div className="hpp-history-row" key={i}>
            <span>{t("Редакция #")}{v.revision}</span>
            <button type="button" className="hpp-button hpp-secondary" disabled={Boolean(signatures.employer||signatures.employee)}
              onClick={()=>{setForm(normalizeHpp(v.hpp));setLegalDoc(cleanHppLegalDoc(v.legalDoc));setStatus('edited');setMessage(t("Предыдущая версия загружена в редактор. Чтобы сохранить её как новую редакцию, нажми «Сохранить черновик»."));}}>{t("Открыть как черновик")}</button>
          </div>)}
        </div>}
        {section === "sign" && <div className="hpp-sign-section">
          <h3>{t("Графические подписи на HPP")}</h3>
          <p>{t("Сохрани заполненный договор перед добавлением подписей. После первой подписи изменение текста потребует очистить подписи.")}</p>
          <div className="hpp-sign-grid">
            <HppSignaturePad role="employer" label={t("Подпись работодателя")} recorded={signatures.employer} disabled={!contractId||status!=="draft"} onSubmit={(image,name)=>saveGraphicSignature("employer",image,name)}/>
            <HppSignaturePad role="employee" label={t("Подпись сотрудника")} recorded={signatures.employee} disabled={!contractId||status!=="draft"} onSubmit={(image,name)=>saveGraphicSignature("employee",image,name)}/>
          </div>
          {Boolean(signatures.employer||signatures.employee) && <button className="hpp-button hpp-secondary" type="button" onClick={()=>void clearGraphicSignatures()}>{t("Очистить обе сохранённые подписи")}</button>}
          <div className="hpp-tip">{t("Штатное удалённое подписание Scanviora AI открывается в карточке сотрудника. Совместимость этого нового типа HPP с тем модулем необходимо проверить отдельно. Сохранённые здесь рисунки не подтверждают личность и не заменяют защищённый механизм подписания.")}</div>
          {personId ? <Link to={`/persons/${encodeURIComponent(personId)}`} className="hpp-button hpp-secondary">{t("Перейти к договорам сотрудника и штатному подписанию")}</Link>:null}
        </div>}
        <div className="hpp-validation"><strong>{t("Проверка перед сохранением")}</strong>
          <p>{validation.errors.length}{t("блокирующих ошибок ·")} {validation.warnings.length}{t("замечаний")}</p>
          {[...validation.errors,...validation.warnings].map((issue:HppIssue,i)=><div key={`${issue.field}-${i}`} className={i<validation.errors.length?"hpp-check-error":"hpp-check-warn"}>{issue.field}: {issue.message}</div>)}
        </div>
      </aside>
      <main className="hpp-preview-panel">
        <div className="hpp-preview-bar"><strong>Live preview / A4</strong><span>{t(status === "draft" ? "Сохранённый черновик" : status === "edited" ? "Есть несохранённые изменения" : "Не сохранено")} · HPP CZ</span></div>
        <div className="hpp-page-sheet" onMouseOver={event=>{
          const el=(event.target as HTMLElement).closest('[data-hpp-clause]');
          if(el)setActiveClause(el.getAttribute('data-hpp-clause')||'');
        }}>
          <div className="hpp-legal-live" dangerouslySetInnerHTML={{__html: activeClause ? legalHtml.replace(`data-hpp-clause="${activeClause}"`,`data-hpp-clause="${activeClause}" data-hpp-active="true"`) : legalHtml}} />
        </div>
        <div className="hpp-footer-note">{t("Проект договора — юридическая проверка перед подписанием обязательна. Договор и отдельная информация работодателя по § 37 — не одно и то же.")}</div>
      </main>
    </div>
  </div>;
}
