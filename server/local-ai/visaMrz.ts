/** DOC SCAN V0.7 — deterministic ICAO MRV-A/MRV-B parser.
 * NO network/DB calls, and no guessed corrections of check-digit-bearing data.
 * A visa date of birth with 2-digit year is NOT enough to infer the century:
 * the 4-digit printed date must agree with the MRZ YYMMDD to be saved.
 */
import type { NormalizedResult } from './documentNormalizer';

export type VisaMrz = {
  format:'MRV-A'|'MRV-B'; firstName:string; lastName:string;
  visaNumber:string; issuingCountry:string; nationality:string;
  birthYYMMDD:string; birthDate:string|null; sex:string|null;
  expiryYYMMDD:string; validUntil:string|null; checks:{number:boolean;birth:boolean;expiry:boolean};
  line1:string;line2:string;
};
const cleanup=(s:string)=>s.toUpperCase().replace(/[ \t«‹⟨]/g, m=>m.trim()?'<':'').replace(/[^A-Z0-9<]/g,'');
const cks=(s:string)=>{
  let sum=0;const weights=[7,3,1];
  for(let n=0;n<s.length;n++){
    const c=s[n];const val=c==='<'?0:c>='0'&&c<='9'?c.charCodeAt(0)-48:c>='A'&&c<='Z'?c.charCodeAt(0)-55:-1;
    if(val<0)return -1;
    sum+=val*weights[n%3];
  }
  return sum%10;
};
const valid=(s:string,d:string)=>/^\d$/.test(d) && cks(s)===Number(d);
const iso=(year:number,mm:number,dd:number)=>{
  const dt=new Date(Date.UTC(year,mm-1,dd));
  return year>=1900&&year<=2100&&dt.getUTCFullYear()===year&&dt.getUTCMonth()===mm-1&&dt.getUTCDate()===dd
    ? `${year}-${String(mm).padStart(2,'0')}-${String(dd).padStart(2,'0')}`:null;
};
const validYYMMDD=(s:string)=>/^\d{6}$/.test(s)&&[1900,2000].some(c=>iso(c+Number(s.slice(0,2)),Number(s.slice(2,4)),Number(s.slice(4,6))));
function expiryDate(s:string):string|null{
  if(!validYYMMDD(s))return null;
  const yy=Number(s.slice(0,2)),today=new Date().getUTCFullYear();
  // For expiry the century can still be ambiguous: only accept an expiry
  // between now-30 and now+30, otherwise require printed four-digit date.
  const candidates=[1900+yy,2000+yy].map(y=>iso(y,Number(s.slice(2,4)),Number(s.slice(4,6))))
    .filter((d):d is string=>Boolean(d)&&Number(d!.slice(0,4))>=today-30&&Number(d!.slice(0,4))<=today+30);
  return candidates.length===1?candidates[0]:null;
}
const name=(s:string)=>s.replace(/<+/g,' ').trim().replace(/\s+/g,' ');
function candidate(a:string,b:string):VisaMrz|null{
  if(b.length!==36&&b.length!==44)return null;
  if(!/^V[A-Z<][A-Z<]{3}/.test(a)||a.length<20)return null;
  if(a.length<b.length-2||a.length>b.length+5)return null;
  const issuer=a.slice(2,5);if(!/^[A-Z]{3}$/.test(issuer))return null;
  const parts=a.slice(5).split('<<');if(parts.length<2)return null;
  const lastName=name(parts[0]),firstName=name(parts.slice(1).join('<<'));
  if(!lastName||!firstName||!/[A-Z]/.test(firstName))return null;
  const number=b.slice(0,9).replace(/<+$/,'');
  const nationality=b.slice(10,13);
  const birth=b.slice(13,19),sex=b.slice(20,21),expiry=b.slice(21,27);
  const checks={number:valid(b.slice(0,9),b[9]),birth:valid(birth,b[19]),expiry:valid(expiry,b[27])};
  if(!number||!/^\w+$/.test(number)||!/^[A-Z]{3}$/.test(nationality)||!validYYMMDD(birth)||!validYYMMDD(expiry))return null;
  return {format:b.length===36?'MRV-B':'MRV-A',firstName,lastName,visaNumber:number,
    issuingCountry:issuer,nationality,birthYYMMDD:birth,birthDate:null,sex:sex==='M'||sex==='F'?sex:null,
    expiryYYMMDD:expiry,validUntil:expiryDate(expiry),checks,line1:a,line2:b};
}
export function parseVisaMrz(raw:unknown):VisaMrz|null{
  if(typeof raw!=='string')return null;
  const lines=raw.split(/[\r\n]+/).map(cleanup).filter(Boolean);
  const pairs:Array<[string,string]>=[];
  for(let n=0;n<lines.length-1;n++)pairs.push([lines[n],lines[n+1]]);
  // Gemini sometimes glues two MRZ lines. We do NOT touch line 2 bytes.
  if(lines.length===1&&lines[0].startsWith('V'))for(const len of [36,44]){
    if(lines[0].length>=len*2-2&&lines[0].length<=len*2+5)
      pairs.push([lines[0].slice(0,-len),lines[0].slice(-len)]);
  }
  for(const [a,b] of pairs){const parsed=candidate(a,b);if(parsed)return parsed;}
  return null;
}
const sameYMD=(date:string,raw:string)=>/^\d{4}-\d{2}-\d{2}$/.test(date)&&date.slice(2,4)+date.slice(5,7)+date.slice(8,10)===raw;
function normalizePrintedDob(value:string):string|null{
  const text=value.trim();
  const m=text.match(/^(\d{1,2})[.\-/](\d{1,2})[.\-/](\d{4})$/);
  if(m)return iso(Number(m[3]),Number(m[2]),Number(m[1]));
  const y=text.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if(y)return iso(Number(y[1]),Number(y[2]),Number(y[3]));
  return null;
}
function explicitPrintedDate(result:NormalizedResult,field:'birthDate'|'validUntil'){
  const e=result.evidence.filter(v=>v.field===field).map(v=>normalizePrintedDob(v.printedValue)).filter((v):v is string=>Boolean(v));
  return [...new Set(e)].length===1?e[0]:null;
}
/** Mutates NO source JSON. Returns a new normalized result, with MRZ validated.
 * For visa, ONLY checked MRZ fields are authoritative. Issue date is NOT in MRZ.
 */
export function verifyVisaResult(result:NormalizedResult):NormalizedResult{
  if(result.documentType!=='visa')return result;
  const parsed=parseVisaMrz(result.mrz);
  const fields={...result.fields};const warnings=[...result.warnings];
  const push=(s:string)=>{if(!warnings.includes(s))warnings.push(s)};
  if(!parsed){push('VISA_MRZ_NOT_READABLE');return {...result,fields,warnings,status:'needs_review'};}
  if(!Object.values(parsed.checks).every(Boolean)){
    push('VISA_MRZ_CHECK_FAILED');return {...result,fields,warnings,status:'needs_review'};
  }
  const trusted:{[k:string]:string|null}={firstName:parsed.firstName,lastName:parsed.lastName,
    documentNumber:parsed.visaNumber,nationality:parsed.nationality,issuingCountry:parsed.issuingCountry,sex:parsed.sex};
  for(const [key,v] of Object.entries(trusted)){
    if(!v)continue;
    const k=key as keyof typeof fields;
    if(fields[k] && String(fields[k]).replace(/[^A-Z0-9]/gi,'').toUpperCase()!==v.replace(/[^A-Z0-9]/gi,'').toUpperCase())
      push(`VISA_VISUAL_MRZ_CONFLICT:${key}`);
    fields[k]=v;
  }
  const birth=explicitPrintedDate(result,'birthDate');
  if(birth && sameYMD(birth,parsed.birthYYMMDD))fields.birthDate=birth;
  else {fields.birthDate=null;push('VISA_BIRTH_CENTURY_UNVERIFIED');}
  const printedExpiry=explicitPrintedDate(result,'validUntil');
  if(printedExpiry){if(sameYMD(printedExpiry,parsed.expiryYYMMDD))fields.validUntil=printedExpiry;
    else {fields.validUntil=null;push('VISA_EXPIRY_PRINTED_MRZ_CONFLICT');}}
  else if(parsed.validUntil)fields.validUntil=parsed.validUntil;
  else {fields.validUntil=null;push('VISA_EXPIRY_CENTURY_UNVERIFIED');}
  if(fields.birthDate&&fields.validUntil&&fields.birthDate>fields.validUntil){fields.birthDate=null;push('VISA_BIRTH_AFTER_EXPIRY');}
  if(fields.issueDate&&fields.validUntil&&fields.issueDate>fields.validUntil){fields.issueDate=null;push('VISA_ISSUE_AFTER_EXPIRY');}
  if(fields.birthDate) {
    for (const w of ['BIRTH_DATE_NOT_VERIFIED','birthDate:AMBIGUOUS_TWO_DIGIT_BIRTH_YEAR']) {
      const index=warnings.indexOf(w);if(index!==-1)warnings.splice(index,1);
    }
  }
  push('VISA_MRZ_CHECKED');
  // The parser never emits a calibrated confidence. For batch auto-merge,
  // separate strong identity verification is required by batch policy.
  return {...result,fields,warnings,status:'needs_review',mrzIdentity:{
    firstName:parsed.firstName,lastName:parsed.lastName,birthDate:fields.birthDate,
    documentNumber:parsed.visaNumber,nationality:parsed.nationality,validUntil:fields.validUntil,
    sex:parsed.sex,issuingCountry:parsed.issuingCountry,
  }};
}
