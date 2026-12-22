/** DOC SCAN · Local Vision V0.4. Pure normalization; no DB, network or file writes.
 * Model output is unverified. A printed "Name" without another disambiguator is NOT firstName.
 */
export type CanonicalField =
  | 'firstName' | 'lastName' | 'birthDate' | 'sex' | 'placeOfBirth'
  | 'nationality' | 'documentNumber' | 'issueDate' | 'validUntil'
  | 'issuingAuthority' | 'issuingCountry' | 'insuranceNumber' | 'address';
export type DocumentKind = 'passport' | 'visa' | 'national_id' | 'residence_permit'
  | 'insurance' | 'registration' | 'contract_document' | 'bank_document' | 'unknown';
export type CanonicalValues = Record<CanonicalField, string | null>;
export type Evidence = { field: CanonicalField; printedLabel: string; printedValue: string };
export type NormalizedResult = {
  documentType: DocumentKind;
  holderRole: string | null;
  fields: CanonicalValues;
  sourceFields: CanonicalValues;
  mrz: string | null;
  mrzIdentity: { firstName: string; lastName: string; birthDate: string | null;
    documentNumber: string | null; nationality: string | null; validUntil: string | null;
    sex: string | null; issuingCountry: string | null } | null;
  evidence: Evidence[];
  warnings: string[];
  status: 'unverified' | 'needs_review';
};
const KEYS: CanonicalField[] = ['firstName','lastName','birthDate','sex','placeOfBirth','nationality',
  'documentNumber','issueDate','validUntil','issuingAuthority','issuingCountry','insuranceNumber','address'];
const DOCS: DocumentKind[] = ['passport','visa','national_id','residence_permit','insurance','registration',
  'contract_document','bank_document','unknown'];
const aliases: Record<CanonicalField, string[]> = {
  firstName: ['first name','first names','given name','given names','forename','forenames',
    'имя','іменa','ім’я','імя','jméno','jmena','jméno(a)','imię','imiona','аты','есімі'],
  lastName: ['last name','last names','surname','surnames','family name','family names',
    'фамилия','прізвище','прозвище','příjmení','prijmeni','nazwisko','тегі','фамилиясы'],
  birthDate: ['birth date','date of birth','dob','d.o.b.','дата рождения','дата народження',
    'datum narození','datum narozenia','data urodzenia','туған күні','дата рождения/дата народження'],
  sex: ['sex','gender','пол','стать','pohlaví','pohlavi','płeć','жынысы'],
  placeOfBirth: ['place of birth','birthplace','birth place','міcце народження','місце народження',
    'место рождения','místo narození','misto narozeni','miejsce urodzenia','туған жері'],
  nationality: ['nationality','national','citizenship','гражданство','громадянство','національність',
    'nationalita','státní občanství','statni obcanstvi','obywatelstwo','азаматтығы'],
  documentNumber: ['passport no','passport no.','passport number','document no','document no.',
    'document number','id number','номер паспорта','№ паспорта','номер документа',
    'номер документу','серія та номер','číslo dokladu','cislo dokladu','číslo pasu','numer paszportu'],
  issueDate: ['issue date','date of issue','date of issuance','issued on','дата выдачи',
    'дата видачі','datum vydání','datum vydani','data wydania','берілген күні'],
  validUntil: ['date of expiry','expiry date','expiration date','expiration','valid until',
    'действителен до','дійсний до','дата закінчення строку дії','platnost do','data ważności',
    'valid to','expires','жарамдылық мерзімі'],
  issuingAuthority: ['authority','issuing authority','issued by','орган выдачи','орган видачі',
    'орган, що видав','vydávající orgán','vydal','organ wydający','берген орган'],
  issuingCountry: ['issuing country','country of issue','страна выдачи','країна видачі',
    'země vydání','pays de délivrance'],
  insuranceNumber: ['insurance number','policy number','insured number','číslo pojištěnce',
    'cislo pojistence','номер страховки','номер страхування','číslo pojištění'],
  address: ['address','residential address','address of residence','адрес','адреса',
    'адрес проживания','адреса проживання','adresa pobytu','místo pobytu','bydliště'],
};
const keyify = (s: string) => s.normalize('NFKD').replace(/[\u0300-\u036f]/g,'')
  .replace(/[’‘ʼ`]/g,"'").toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const aliasMap = new Map<string,CanonicalField>();
for (const key of KEYS) {
  aliasMap.set(keyify(key),key);
  for (const label of aliases[key]) aliasMap.set(keyify(label),key);
}
export function resolvePrintedLabel(label: string): CanonicalField | null {
  const normalized=keyify(label);
  // Bare "Name" is ambiguous; never interpret it as a given name by itself.
  if (['name','names','full name','fio','фио','піб','пиб','ім я та прізвище'].includes(normalized)) return null;
  const direct=aliasMap.get(normalized);
  if(direct)return direct;
  // Most international passports use bilingual headings such as
  // "Прізвище / Surname". Both parts must agree on the canonical meaning.
  const fragments=label.split(/[/|]/).map(s=>aliasMap.get(keyify(s)) ?? null).filter(Boolean);
  if(fragments.length && fragments.every(k=>k===fragments[0]))return fragments[0]!;
  return null;
}
const clean = (s: unknown, max=120): string | null => {
  if (typeof s !== 'string') return null;
  const result=s.normalize('NFKC').replace(/\s+/g,' ').trim();
  return result && !/^(null|none|unknown|n\/a|unreadable|illegible|неизвестно|невідомо)$/i.test(result)
    ? result.slice(0,max) : null;
};
const MONTHS: Record<string,number> = {
  jan:1,yan:1,янв:1,січ:1,сiч:1,ян:1,led:1,sty:1,
  feb:2,фев:2,лют:2,uno:2,úno:2,lut:2,
  mar:3,мар:3,бер:3,bre:3,bře:3,marc:3,
  apr:4,апр:4,кві:4,kvi:4,dub:4,kwi:4,
  may:5,май:5,тра:5,kve:5,kvě:5,maj:5,
  jun:6,июн:6,чер:6,cze:6,cer:6,čvn:6,
  jul:7,июл:7,лип:7,lip:7,čvc:7,
  aug:8,авг:8,сер:8,srp:8,sie:8,
  sep:9,сен:9,вер:9,zаr:9,zar:9,zář:9,wrz:9,
  oct:10,окт:10,жов:10,rij:10,říj:10,paz:10,
  nov:11,ноя:11,лис:11,lis:11,list:11,
  dec:12,дек:12,гру:12,pro:12,gru:12,
};
const isValidDate = (y:number,m:number,d:number) => {
  if(y<1900||y>2100||m<1||m>12||d<1||d>31)return false;
  const dt=new Date(Date.UTC(y,m-1,d));
  return dt.getUTCFullYear()===y&&dt.getUTCMonth()===m-1&&dt.getUTCDate()===d;
};
const iso = (y:number,m:number,d:number) => isValidDate(y,m,d)
  ? `${y}-${String(m).padStart(2,'0')}-${String(d).padStart(2,'0')}` : null;
function twoDigitYear(year:number,kind:'birthDate'|'issueDate'|'validUntil') {
  // No silent century inference for DOB: 08 can mean 1908 or 2008.
  if(kind==='birthDate')return null;
  const now=new Date().getUTCFullYear();
  const guess=2000+year;
  return kind==='issueDate' && guess>now+1 ? 1900+year
    : kind==='validUntil' && guess>now+60 ? 1900+year : guess;
}
export function normalizeDate(value: unknown, kind:'birthDate'|'issueDate'|'validUntil'):
    { value:string|null; warning?:string } {
  const raw=clean(value,80);if(!raw)return {value:null};
  let m=raw.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
  if(m)return {value:iso(+m[1],+m[2],+m[3]),warning:isValidDate(+m[1],+m[2],+m[3])?undefined:'INVALID_DATE'};
  m=raw.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2}|\d{4})$/);
  if(m){const y=m[3].length===4 ? +m[3] : twoDigitYear(+m[3],kind);
    return y===null?{value:null,warning:'AMBIGUOUS_TWO_DIGIT_BIRTH_YEAR'}:
      {value:iso(y,+m[2],+m[1]),warning:isValidDate(y,+m[2],+m[1])?undefined:'INVALID_DATE'};}
  m=raw.match(/^(\d{1,2})\s+([\p{L}]+)(?:\s*\/\s*([\p{L}]+))?\s+(\d{2}|\d{4})$/u);
  if(m){
    // A bilingual date may have OCR-damaged Ukrainian letters, e.g. "TPA/MAY".
    // Read each printed month independently; never invent an unseen translation.
    const left=MONTHS[m[2].toLowerCase()] ?? MONTHS[keyify(m[2])];
    const right=m[3] ? (MONTHS[m[3].toLowerCase()] ?? MONTHS[keyify(m[3])]) : undefined;
    if(left && right && left!==right)return {value:null,warning:'CONFLICTING_BILINGUAL_MONTHS'};
    const month=left ?? right;
    const y=m[4].length===4 ? +m[4] : twoDigitYear(+m[4],kind);
    if(!month)return {value:null,warning:'UNRECOGNIZED_DATE_MONTH'};
    if(y===null)return {value:null,warning:'AMBIGUOUS_TWO_DIGIT_BIRTH_YEAR'};
    return {value:iso(y,month,+m[1]),warning:isValidDate(y,month,+m[1])?undefined:'INVALID_DATE'};
  }
  return {value:null,warning:'UNSUPPORTED_DATE_FORMAT'};
}
function mrzDigit(text:string):number {
  const weights=[7,3,1];let sum=0;
  for(let i=0;i<text.length;i++){
    const ch=text[i];const n=ch==='<'?0:/\d/.test(ch)?Number(ch):ch.charCodeAt(0)-55;
    if(n<0||n>35)return -1;sum+=n*weights[i%3];
  }
  return sum%10;
}
const mrzDate = (part:string,kind:'birthDate'|'validUntil') => {
  if(!/^\d{6}$/.test(part))return null;
  const yy=+part.slice(0,2),m=+part.slice(2,4),d=+part.slice(4,6);
  const thisYear=new Date().getUTCFullYear();
  const pivot=kind==='birthDate' ? thisYear % 100 : Math.min(99,thisYear%100+30);
  const y=yy<=pivot?2000+yy:1900+yy;
  return iso(y,m,d);
};
export function parsePassportMrz(raw: unknown) {
  if(typeof raw!=='string')return null;
  // Gemini sometimes joins both TD3 lines without a newline, and sometimes drops
  // one trailing filler '<' from the name line. The second line still contains
  // independently checkable numeric fields. Do not silently repair other MRZ bytes.
  const ls=raw.toUpperCase().split(/\r?\n/).map(s=>s.replace(/[ «‹⟨]/g,'<').replace(/[^A-Z0-9<]/g,''))
    .filter(Boolean);
  // Gemini can add filler '<' characters to the end of the first TD3 line.
  // Anchor on the exactly 44-character second line (whose numeric fields have
  // independent checksums), and only change padding at the END of line 1.
  const candidatePairs: Array<readonly [string,string,string[]]> = [];
  // Some vision models misread the TD3 filler after the P as a second P:
  // P<UKR... becomes PPUKR.... Repair only when the following three letters
  // exactly match the independently parsed nationality on the data line.
  const repairIssuerFiller=(nameLine:string,dataLine:string)=>{
    if(/^PP[A-Z]{3}/.test(nameLine)&&nameLine.slice(2,5)===dataLine.slice(10,13))
      return {nameLine:`P<${nameLine.slice(2)}`,flags:['MRZ_ISSUER_FILLER_REPAIRED']};
    return {nameLine,flags:[] as string[]};
  };
  for(let i=0;i<ls.length-1;i++){
    if(ls[i+1].length!==44)continue;
    const repaired=repairIssuerFiller(ls[i],ls[i+1]);
    if(repaired.nameLine.startsWith('P<'))
      candidatePairs.push([repaired.nameLine,ls[i+1],repaired.flags]);
  }
  if(ls.length===1 && ls[0].length>=87 && ls[0].length<=94){
    const second=ls[0].slice(-44);
    const repaired=repairIssuerFiller(ls[0].slice(0,-44),second);
    if(repaired.nameLine.startsWith('P<'))
      candidatePairs.push([repaired.nameLine,second,repaired.flags]);
  }
  if(!candidatePairs.length)return null;
  let pair: readonly [string,string] | null=null;
  let firstLineFlags:string[]=[];
  for(const [nameLine,dataLine,repairFlags] of candidatePairs){
    if(nameLine.length<43 || nameLine.length>50)continue;
    if(!nameLine.includes('<<'))continue;
    const tail=nameLine.slice(44);
    if(nameLine.length>44 && !/^<+$/.test(tail))continue;
    if(nameLine.length===43 && !nameLine.endsWith('<'))continue;
    let padded=nameLine;
    const flags:string[]=[...repairFlags];
    if(nameLine.length===43){padded+='<';flags.push('MRZ_FIRST_LINE_INCOMPLETE');}
    if(nameLine.length>44){padded=nameLine.slice(0,44);flags.push('MRZ_FIRST_LINE_PADDING_EXTRA');}
    if(padded.length!==44)continue;
    pair=[padded,dataLine];
    firstLineFlags=flags;
    break;
  }
  if(!pair)return null;
  const [first,second]=pair;
  // Check that the second line has the expected TD3 layout before reading offsets.
  if(!/^[A-Z0-9<]{9}[0-9][A-Z<]{3}[0-9]{6}[0-9][MFX<][0-9]{6}[0-9][A-Z0-9<]{15}[0-9]$/.test(second))return null;
  const [lastRaw,firstRaw='']=first.slice(5).split('<<');
  const lastName=lastRaw.replace(/<+/g,' ').trim();
  const firstName=firstRaw.replace(/<+/g,' ').trim();
  if(!lastName||!firstName)return null;
  const check=(start:number,end:number,index:number)=>mrzDigit(second.slice(start,end))===Number(second[index]) && /\d/.test(second[index]);
  const flags:string[]=[...firstLineFlags];
  if(!check(0,9,9))flags.push('MRZ_DOCUMENT_NUMBER_CHECK_FAILED');
  if(!check(13,19,19))flags.push('MRZ_BIRTH_DATE_CHECK_FAILED');
  if(!check(21,27,27))flags.push('MRZ_EXPIRY_CHECK_FAILED');
  if(mrzDigit(second.slice(0,10)+second.slice(13,20)+second.slice(21,43))!==Number(second[43]) || !/\d/.test(second[43]))
    flags.push('MRZ_COMPOSITE_CHECK_FAILED');
  return {firstName,lastName,documentNumber:second.slice(0,9).replace(/<+$/g,''),
    nationality:second.slice(10,13).replace(/</g,''),birthDate:mrzDate(second.slice(13,19),'birthDate'),
    validUntil:mrzDate(second.slice(21,27),'validUntil'),
    sex:/^[MF]$/.test(second[20]) ? second[20] : null,
    issuingCountry:/^[A-Z]{3}$/.test(first.slice(2,5)) ? first.slice(2,5) : null,
    flags};
}
/** A lost trailing filler is noncritical for TD3 second-line checksum verification.
 * Any corrupted number/DOB/expiry/composite checksum is critical.
 */
export function hasCheckedPassportMrz(mrz: ReturnType<typeof parsePassportMrz>): boolean {
  return Boolean(mrz && mrz.birthDate && mrz.validUntil && mrz.documentNumber &&
    mrz.flags.every(flag=>flag==='MRZ_FIRST_LINE_INCOMPLETE'||flag==='MRZ_FIRST_LINE_PADDING_EXTRA'||flag==='MRZ_ISSUER_FILLER_REPAIRED'));
}

/** A DOB has its own TD3 check digit. Damage to expiry/composite fields must not
 * discard a date whose date block and document-number block both validate. */
export function hasCheckedPassportBirthDate(mrz: ReturnType<typeof parsePassportMrz>): boolean {
  return Boolean(mrz && mrz.birthDate &&
    !mrz.flags.includes('MRZ_BIRTH_DATE_CHECK_FAILED') &&
    !mrz.flags.includes('MRZ_DOCUMENT_NUMBER_CHECK_FAILED'));
}

// Printed labels are stronger evidence for the ROLE of a field than the model's guessed
// `field` key. A document with "Surname" must not be interpreted as firstName.
function getPrintedEvidence(evidence: Evidence[],field:CanonicalField):string[] {
  return evidence.filter(e=>resolvePrintedLabel(e.printedLabel)===field)
    .map(e=>e.printedValue);
}
function bestPrintedDate(evidence: Evidence[],kind:'birthDate'|'issueDate'|'validUntil') {
  const values=getPrintedEvidence(evidence,kind);
  for(const value of values){
    const normalized=normalizeDate(value,kind);
    if(normalized.value)return {value:normalized.value,raw:value};
  }
  return null;
}
function printedLatinEvidence(evidence:Evidence[], field:'firstName'|'lastName') {
  for(const value of getPrintedEvidence(evidence,field)) {
    const latin=printedLatinName(value);
    if(latin)return latin;
  }
  return null;
}

/** Only copy an explicitly printed Latin variant; never auto-transliterate Cyrillic names. */
function printedLatinName(value:string|null):string|null {
  if(!value)return null;
  const fragments=value.split(/[/|]/).map(s=>s.trim()).filter(Boolean);
  for(const fragment of fragments.slice().reverse()){
    if(/^[A-Za-z][A-Za-z '-]*$/.test(fragment))return fragment.toUpperCase().replace(/\s+/g,' ');
  }
  return null;
}
function compactName(v:string|null){return (v??'').normalize('NFKD').replace(/[\u0300-\u036f]/g,'').replace(/[^A-Za-z]/g,'').toUpperCase();}

/** Romanize an explicitly printed place, NOT a person's legal name.
 * Official document transliterations differ; flag this for human review.
 * Country is taken only from the SAME printed place string when present.
 */
const CYRILLIC_TO_LATIN:Record<string,string>={
  'А':'A','Б':'B','В':'V','Г':'H','Ґ':'G','Д':'D','Е':'E','Є':'YE','Ж':'ZH',
  'З':'Z','И':'Y','І':'I','Ї':'YI','Й':'Y','К':'K','Л':'L','М':'M','Н':'N',
  'О':'O','П':'P','Р':'R','С':'S','Т':'T','У':'U','Ф':'F','Х':'KH','Ц':'TS',
  'Ч':'CH','Ш':'SH','Щ':'SHCH','Ь':'','Ю':'YU','Я':'YA',
  'Ы':'Y','Э':'E','Ъ':'','Ё':'YO',
};
function latinPlaceFromPrinted(raw:string|null):string|null {
  if(!raw)return null;
  const parts=raw.normalize('NFKC').trim().split(/\s*\/\s*/);
  // Avoid treating country code UKR as if it were the city's Latin translation.
  const location=parts[0].trim();
  const suffix=(parts.length>1?parts[parts.length-1]:'').trim().toUpperCase();
  const country=suffix==='UKR'||suffix==='UKRAINE'?'UKRAINE':null;
  if(!/[\u0400-\u052F]/u.test(location)){
    if(!/^[A-Za-z .,-]+$/.test(location))return null;
    return country ? `${location.toUpperCase()}, ${country}` : location.toUpperCase();
  }
  const upper=location.toUpperCase();
  let latin:string;
  if(/^ЗАКАРПАТСЬКА\s+ОБЛ\.?$/u.test(upper))latin='ZAKARPATTIA OBLAST';
  else {
    latin=[...upper].map(ch=>CYRILLIC_TO_LATIN[ch]??ch).join('');
    latin=latin.replace(/\bOBL\.?$/,'OBLAST').replace(/^M\.\s*/,'');
    if(/[^A-Z .,'-]/.test(latin))return null;
  }
  return country ? `${latin}, ${country}` : latin;
}

function printedDateAgreesWithMrz(source:string|null, expected:string):boolean|null {
  if(!source)return null;
  // Full-year printed dates are definitive; short years must agree on day/month/YY.
  const found=normalizeDate(source,'birthDate');
  if(found.value)return found.value===expected;
  const dotted=source.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2})$/);
  if(dotted) return +dotted[1]===+expected.slice(8,10) &&
    +dotted[2]===+expected.slice(5,7) && dotted[3]===expected.slice(2,4);
  const months=source.match(/^(\d{1,2})\s+([\p{L}]+)(?:\s*\/\s*([\p{L}]+))?\s+(\d{2})$/u);
  if(months){
    const left=MONTHS[months[2].toLowerCase()]??MONTHS[keyify(months[2])];
    const right=months[3] ? (MONTHS[months[3].toLowerCase()]??MONTHS[keyify(months[3])]) : undefined;
    if(left&&right&&left!==right)return false;
    const month=left??right;
    return month==null ? null : (+months[1]===+expected.slice(8,10) &&
      month===+expected.slice(5,7) && months[4]===expected.slice(2,4));
  }
  return null;
}
export function normalizeDocumentResult(raw: unknown): NormalizedResult {
  if(!raw||typeof raw!=='object'||Array.isArray(raw))throw Error('MODEL_RESULT_NOT_OBJECT');
  const input=raw as Record<string,unknown>;
  const kind=DOCS.includes(input.documentType as DocumentKind)?input.documentType as DocumentKind:'unknown';
  const fields=Object.fromEntries(KEYS.map(k=>[k,null])) as CanonicalValues;
  const warnings:string[]=[];
  const values=input.fields && typeof input.fields==='object' && !Array.isArray(input.fields)
    ? input.fields as Record<string,unknown> : {};
  // Accept either canonical keys or documented multilingual labels; NEVER guess "Name".
  const combined={...input,...values};
  for(const [label,value] of Object.entries(combined)){
    const canonical=resolvePrintedLabel(label);if(!canonical)continue;
    const cleaned=clean(value,canonical==='address'?240:100);if(!cleaned)continue;
    if(fields[canonical]&&fields[canonical]!==cleaned){warnings.push(`CONFLICTING_VALUES:${canonical}`);continue;}
    fields[canonical]=cleaned;
  }
  const sourceFields={...fields};
  const evidence:Evidence[]=[];
  if(Array.isArray(input.evidence))for(const e of input.evidence.slice(0,35)){
    if(!e||typeof e!=='object')continue;const entry=e as Record<string,unknown>;
    const label=clean(entry.printedLabel,80),value=clean(entry.printedValue,180);
    // The printed label owns the semantic role: the proposed `field` may
    // literally be reversed (e.g. `firstName` beside printed `Surname`).
    const fromLabel=label?resolvePrintedLabel(label):null;
    const fromModel=resolvePrintedLabel(String(entry.field??''));
    if(fromLabel && fromModel && fromLabel!==fromModel)
      warnings.push(`MODEL_EVIDENCE_ROLE_CONFLICT:${fromModel}:${fromLabel}`);
    const key=fromLabel??fromModel;
    if(key&&label&&value)evidence.push({field:key,printedLabel:label,printedValue:value});
  }
  for(const field of ['birthDate','issueDate','validUntil'] as const){
    const date=normalizeDate(fields[field],field);
    if(date.warning)warnings.push(`${field}:${date.warning}`);
    fields[field]=date.value;
  }
  const rawMrz=typeof input.mrz==='string'?input.mrz.trim().slice(0,256):null;
  const mrz=rawMrz||null;
  const parsedMrz=kind==='passport'?parsePassportMrz(mrz):null;
  let mrzIdentity:NormalizedResult['mrzIdentity']=null;
  if(kind==='passport'){
    // UI values and model-generated `fields` are not independently verified. Use
    // explicit label/value evidence and checksum-verified MRZ to repair conflicts.
    // Preserve untouched model text in sourceFields for investigation.
    const printedFirst=printedLatinEvidence(evidence,'firstName');
    const printedLast=printedLatinEvidence(evidence,'lastName');
    for(const field of ['firstName','lastName'] as const){
      const latin=printedLatinName(fields[field]);
      const fromEvidence=field==='firstName'?printedFirst:printedLast;
      if(!latin && !fromEvidence)warnings.push(`NO_PRINTED_LATIN:${field}`);
      const selected=fromEvidence??latin;
      if(selected && fields[field] && compactName(selected)!==compactName(fields[field]))
        warnings.push(`MODEL_EVIDENCE_CONFLICT:${field}`);
      fields[field]=selected;
    }
    // Handle misleading ISO dates from the model: if they contradict a value
    // explicitly printed next to an unambiguous Date of Issue/Expiry label,
    // prefer the labeled reading AND mark that result as requiring review.
    for(const field of ['issueDate','validUntil'] as const){
      const printed=bestPrintedDate(evidence,field);
      if(!printed)continue;
      if(fields[field] && fields[field]!==printed.value)
        warnings.push(`MODEL_EVIDENCE_CONFLICT:${field}`);
      fields[field]=printed.value;
    }
    // Birth with two-digit year needs an independently checked date source.
    const birthPrinted=getPrintedEvidence(evidence,'birthDate');
    if(birthPrinted.length && fields.birthDate){
      const matches=birthPrinted.some(d=>printedDateAgreesWithMrz(d,fields.birthDate!)===true);
      if(!matches){
        warnings.push('MODEL_EVIDENCE_CONFLICT:birthDate');
        fields.birthDate=null;
      }
    }
    // ".../UKR" is a country indicator, NOT a Latin place of birth.
    const birthplace=fields.placeOfBirth;
    if(birthplace && /[\u0400-\u052f]/.test(birthplace)){
      const originalLocation=getPrintedEvidence(evidence,'placeOfBirth')[0]??birthplace;
      fields.placeOfBirth=latinPlaceFromPrinted(originalLocation);
      warnings.push(fields.placeOfBirth?'PLACE_OF_BIRTH_TRANSLITERATED_REVIEW':'PLACE_OF_BIRTH_NEEDS_LATIN_SOURCE');
    }
    if(fields.sex){
      const tokens=fields.sex.toUpperCase().split(/[/|\s]+/);
      fields.sex=tokens.find(v=>v==='M'||v==='F')??null;
    }
    if(fields.nationality && /[^A-Za-z \-']/u.test(fields.nationality))
      fields.nationality=printedLatinName(fields.nationality);
    if(fields.issuingCountry && /[^A-Za-z \-']/u.test(fields.issuingCountry))
      fields.issuingCountry=printedLatinName(fields.issuingCountry);
    // Labeled citizenship is not necessarily the issuing country; if MRZ is
    // absent, leave it null rather than extrapolating from Authority or address.
    const trusted=hasCheckedPassportMrz(parsedMrz);
    if(trusted && parsedMrz){
      mrzIdentity={
        firstName:parsedMrz.firstName,lastName:parsedMrz.lastName,
        birthDate:parsedMrz.birthDate,documentNumber:parsedMrz.documentNumber,
        nationality:parsedMrz.nationality,validUntil:parsedMrz.validUntil,
        sex:parsedMrz.sex,issuingCountry:parsedMrz.issuingCountry,
      };
      for(const field of ['firstName','lastName','documentNumber','validUntil','nationality','sex','issuingCountry'] as const){
        const checked=mrzIdentity[field];
        if(!checked)continue;
        if(fields[field] && compactName(fields[field])!==compactName(checked))
          warnings.push(`VISUAL_MRZ_CONFLICT:${field}`);
        fields[field]=checked;
      }
      const printedBirth=birthPrinted.length?birthPrinted:sourceFields.birthDate?[sourceFields.birthDate]:[];
      const agrees=printedBirth.length?printedBirth.some(d=>printedDateAgreesWithMrz(d,parsedMrz.birthDate!)===true):true;
      if(!agrees){
        fields.birthDate=null;
        warnings.push('PRINTED_MRZ_BIRTH_DATE_CONFLICT');
      }else{
        if(sourceFields.birthDate && fields.birthDate && fields.birthDate!==parsedMrz.birthDate)
          warnings.push('MODEL_MRZ_CONFLICT:birthDate');
        fields.birthDate=parsedMrz.birthDate;
        warnings.push('BIRTH_DATE_FROM_CHECKED_MRZ');
        const old=warnings.indexOf('birthDate:AMBIGUOUS_TWO_DIGIT_BIRTH_YEAR');
        if(old!==-1)warnings.splice(old,1);
      }
      for(const flag of parsedMrz.flags)
        if(flag==='MRZ_FIRST_LINE_INCOMPLETE'||flag==='MRZ_FIRST_LINE_PADDING_EXTRA'||flag==='MRZ_ISSUER_FILLER_REPAIRED')warnings.push(flag);
    } else {
      warnings.push('MRZ_NOT_VERIFIED');
      if(parsedMrz)warnings.push(...parsedMrz.flags);
      // A full printed four-digit DOB could be kept only if it also agrees with
      // explicitly labeled evidence; do not silently accept a hallucinated ISO.
      // However, the TD3 date block has its own checksum: unrelated damage in
      // expiry/composite fields must not discard a checksum-valid birth date.
      const checkedBirthDate=hasCheckedPassportBirthDate(parsedMrz)?parsedMrz!.birthDate:null;
      const printed=bestPrintedDate(evidence,'birthDate');
      if(printed && checkedBirthDate && printed.value!==checkedBirthDate){
        fields.birthDate=null;
        warnings.push('PRINTED_MRZ_BIRTH_DATE_CONFLICT');
      }else if(printed){
        if(fields.birthDate && fields.birthDate!==printed.value)
          warnings.push('MODEL_EVIDENCE_CONFLICT:birthDate');
        fields.birthDate=printed.value;
      }else if(checkedBirthDate){
        if(sourceFields.birthDate && fields.birthDate && fields.birthDate!==checkedBirthDate)
          warnings.push('MODEL_MRZ_CONFLICT:birthDate');
        fields.birthDate=checkedBirthDate;
        warnings.push('BIRTH_DATE_FROM_CHECKED_MRZ');
      } else if(birthPrinted.length || mrz){
        // A raw but unverified MRZ is still evidence: do not let an occasional
        // model-only date silently populate the card on a failed OCR attempt.
        if(fields.birthDate)warnings.push('BIRTH_DATE_MODEL_ONLY');
        fields.birthDate=null;
      }
    }
    if(fields.issueDate && fields.validUntil && fields.issueDate>fields.validUntil){
      warnings.push('ISSUE_AFTER_EXPIRY');
      fields.issueDate=null;
      fields.validUntil=null;
    }
    if(fields.birthDate && fields.issueDate && fields.birthDate>fields.issueDate){
      warnings.push('BIRTH_AFTER_ISSUE');
      fields.birthDate=null;
    }
  }
  if(kind==='unknown')warnings.push('UNSUPPORTED_DOCUMENT_TYPE');
  if(!fields.firstName||!fields.lastName)warnings.push('OWNER_NAME_INCOMPLETE');
  if(!fields.birthDate)warnings.push('BIRTH_DATE_NOT_VERIFIED');
  const role=clean(input.holderRole,80);
  return {documentType:kind,holderRole:role,fields,sourceFields,mrz,mrzIdentity,evidence,
    warnings:[...new Set(warnings)],status:warnings.length?'needs_review':'unverified'};
}
