import { useLanguage } from "../i18n/language";
import {useCallback, useEffect, useState} from 'react';
import type {HppContractData} from '../../server/contracts/hpp/hppSchema';
import {cleanHppLegalDoc,type HppLegalDoc} from '../../server/contracts/hpp/hppLegalEdit';

const API=(import.meta.env.VITE_API_URL || "").replace(/\/$/,'');
export const HPP_TEMPLATE_FIELDS=[
  'employerName','employerIco','employerAddress','employerRepresentative','jobTitle','placeOfWork',
  'employmentTerm','weeklyHours','grossMonthlySalary','salaryPaymentDay','probationMonths','isManager','notes'
] as const;
type TemplatesListItem={id:string;name:string;version:number;updatedAt:string};
const templateValues=(form:HppContractData)=>Object.fromEntries(HPP_TEMPLATE_FIELDS.map(k=>[k,form[k]]));
async function api(url:string,opts?:RequestInit){
  const r=await fetch(API+url,{cache:'no-store',...opts});
  const j=await r.json();
  if(!r.ok||j.success===false)throw Error(j.error || `HTTP ${r.status}`);
  return j;
}
export default function HppTemplateLibrary({form,legalDoc,disabled,onApply}: {
  form:HppContractData;legalDoc:HppLegalDoc;disabled:boolean;
  onApply:(fields:Partial<HppContractData>,legal:HppLegalDoc)=>void;
}){
  const { t } = useLanguage();
  const [open,setOpen]=useState(false);
  const [items,setItems]=useState<TemplatesListItem[]>([]);
  const [name,setName]=useState('');
  const [selected,setSelected]=useState('');
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState('');
  const [error,setError]=useState(false);
  const refresh=useCallback(async()=>{
    const d=await api('/api/hpp-templates');
    setItems(Array.isArray(d.templates)?d.templates:[]);
  },[]);
  useEffect(()=>{if(open)void refresh().catch(e=>{setMessage(e.message);setError(true);});},[open,refresh]);
  const selectedItem=items.find(t=>t.id===selected);
  const task=async(run:()=>Promise<void>)=>{
    setBusy(true);setMessage('');setError(false);
    try{await run();}catch(e){setMessage(e instanceof Error?e.message:String(e));setError(true);}
    finally{setBusy(false);}
  };
  const saveNew=()=>task(async()=>{
    if(name.trim().length<2)throw Error('Введите название шаблона');
    const d=await api('/api/hpp-templates',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({name:name.trim(),values:templateValues(form),legalDoc})});
    await refresh();setSelected(d.template.id);setMessage(`Шаблон «${d.template.name}» сохранён (версия 1).`);
  });
  const saveVersion=()=>task(async()=>{
    if(!selectedItem)throw Error('Сначала выберите шаблон');
    const d=await api(`/api/hpp-templates/${encodeURIComponent(selectedItem.id)}/revisions`,{
      method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({name:name.trim()||selectedItem.name,values:templateValues(form),legalDoc,expectedVersion:selectedItem.version})});
    await refresh();setMessage(`Редакция #${d.template.version} сохранена.`);
  });
  const apply=()=>task(async()=>{
    if(!selectedItem)throw Error('Выберите шаблон');
    const d=await api(`/api/hpp-templates/${encodeURIComponent(selectedItem.id)}`);
    if(!window.confirm(`Применить шаблон «${selectedItem.name}» к текущему HPP? Персональные данные сотрудника сохранятся.`))return;
    onApply(d.template.revision.values,cleanHppLegalDoc(d.template.revision.legalDoc));
    setName(selectedItem.name);setMessage('Шаблон применён. Проверьте условия и сохраните черновик договора.');
  });
  return <div className="hpp-template-library">
    <div className="hpp-template-heading">
      <h3>{t("Мои шаблоны HPP")}</h3>
      <div className="hpp-template-actions">
        <button type="button" className="hpp-button hpp-primary" onClick={()=>setOpen(x=>!x)}>{open?'Свернуть':'Сохранить / выбрать шаблон'}</button>
      </div>
    </div>
    {open&&<div className="hpp-template-panel">
      <label className="hpp-template-name">{t("Название шаблона")}
        <input value={name} disabled={disabled||busy} onChange={e=>setName(e.target.value)} placeholder="Например: HPP — административный сотрудник" maxLength={100}/>
      </label>
      <div className="hpp-template-actions"><button type="button" className="hpp-button hpp-primary" disabled={disabled||busy} onClick={saveNew}>{t("+ Сохранить как новый")}</button></div>
      <label className="hpp-template-selector">{t("Сохранённые шаблоны")}
        <select value={selected} disabled={busy} onChange={e=>{setSelected(e.target.value);const item=items.find(x=>x.id===e.target.value);if(item)setName(item.name);}}>
          <option value="">{t("— Выберите шаблон —")}</option>
          {items.map(t=><option key={t.id} value={t.id}>{t.name} · v{t.version}</option>)}
        </select>
      </label>
      <div className="hpp-template-actions">
        <button type="button" className="hpp-button hpp-secondary" disabled={disabled||busy||!selected} onClick={apply}>{t("Применить к HPP")}</button>
        <button type="button" className="hpp-button hpp-secondary" disabled={disabled||busy||!selected} onClick={saveVersion}>{t("Сохранить новую версию")}</button>
        <button type="button" className="hpp-button hpp-secondary" disabled={busy} onClick={()=>void refresh().catch(e=>{setMessage(e.message);setError(true);})}>{t("Обновить список")}</button>
      </div>
      <div className="hpp-writing-tip">{t("Шаблон хранит юридические пункты, данные работодателя и условия работы. ФИО, дата рождения, адрес сотрудника, подписи и индивидуальные даты не копируются.")}</div>
      {message&&<p className="hpp-template-message" data-error={error}>{message}</p>}
    </div>}
  </div>;
}
