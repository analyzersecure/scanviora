/**
 * DOC SCAN · Universal Document Intelligence POC 0.1
 * Offline, side-effect-free analysis of an existing OCR TEXT. Does not perform OCR or write to PostgreSQL.
 * Recognition is conservative: a role is assigned only when clear labeled evidence is present.
 * Not production-ready. Actual Azure OCR outputs require a labeled validation corpus.
 */
const upper = value => String(value ?? '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toUpperCase();
const stripped = value => upper(value).replace(/\s+/g, ' ').trim();
const clean = value => String(value ?? '').trim().replace(/\s+/g, ' ');
const record = (value, raw, line) => ({value:clean(value),evidence:{line,source:clean(raw)}});
const normalizeDate = s => {
 const m=String(s).trim().match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/);
 if (!m) return null;
 const d=+m[1],mo=+m[2],y=+m[3];
 const dt=new Date(Date.UTC(y,mo-1,d));
 if (dt.getUTCFullYear()!==y||dt.getUTCMonth()!==mo-1||dt.getUTCDate()!==d) return null;
 return `${y}-${String(mo).padStart(2,'0')}-${String(d).padStart(2,'0')}`;
};
function linesOf(text){return String(text??'').split(/\r?\n/).map((raw,i)=>({raw,normalized:upper(raw).replace(/\s+/g,' ').trim(),line:i+1})).filter(x=>x.normalized)}
function labelled(lines, label, maxLookahead=1){
 for (let i=0;i<lines.length;i++){
   const line=lines[i];const m=line.normalized.match(label);
   if(!m) continue;
   const value=line.raw.slice(m.index+m[0].length).replace(/^[\s:;—–-]+/,'').trim();
   if(value) return record(value,line.raw,line.line);
   for(let j=1;j<=maxLookahead&&i+j<lines.length;j++){
      const raw=lines[i+j].raw.trim(); if (raw) return record(raw,lines[i+j].raw,lines[i+j].line);
   }
 }
 return null;
}
const onlyName=value=>{
 const v=clean(value).replace(/[\d:;()]/g,'');
 return v.length>1 && /^[\p{L}'’-]+(?:\s+[\p{L}'’-]+)*$/u.test(v)?v:null;
};
function toDate(rec){if(!rec)return null;const m=rec.value.match(/\d{1,2}[./-]\d{1,2}[./-]\d{4}/);if(!m)return null;const date=normalizeDate(m[0]);return date?{value:date,evidence:rec.evidence}:null;}
function toNum(rec){if(!rec)return null;const m=rec.value.match(/[A-Z0-9-]{5,32}/i);return m?{value:m[0],evidence:rec.evidence}:null;}
function splitName(value){
 const n=onlyName(value);if(!n)return null;
 const parts=n.split(/\s+/);
 if(parts.length<2)return null;
 return {firstName:parts.slice(0,-1).join(' '),lastName:parts.at(-1)};
}
export function classifyText(text){
 const t=stripped(text);
 // Specific subtype order matters: a card backside contains VZP text, but no personal data.
 if (/VZP|VSEOBECNE ZDRAVOTNI POJISTOVNY|VSEOBECNA ZDRAVOTNI POJISTOVNA/.test(t)){
   if(/NAHRADNI PRUKAZ POJISTENCE/.test(t))return {type:'insurance',subtype:'vzp_temporary_certificate',confidence:'high'};
   if(/PRI NALEZU|CARD VERIFICATION|V PRIPADE PROBLEMU/.test(t))return {type:'insurance',subtype:'vzp_card_back',confidence:'high'};
   return {type:'insurance',subtype:'vzp_card_or_policy',confidence:'medium'};
 }
 if(/DOKLAD.*ZAJISTENI UBYTOVANI|POTVRZENI O UBYTOVANI/.test(t))return {type:'registration',subtype:'accommodation_confirmation',confidence:'high'};
 if(/DODATEK.*SMLOUV.*NAJMU BYTU/.test(t))return {type:'contract_document',subtype:'rental_addendum',confidence:'high'};
 if(/SMLOUVA O NAJMU BYTU|NAJEMNI SMLOUVA/.test(t))return {type:'contract_document',subtype:'rental_agreement',confidence:'medium'};
 if(/VIZUM|VISA|MRZ/.test(t))return {type:'visa',subtype:'unknown_visa',confidence:'low'};
 return {type:'unknown',subtype:'unknown',confidence:'none'};
}
function insurance(text){
 const lines=linesOf(text);
 const last=labelled(lines,/\bPRIJMENI\s*:?/u);
 const first=labelled(lines,/\bJMENO\s*:?/u);
 const dob=toDate(labelled(lines,/\bDATUM\s+NAROZENI\s*:?/u));
 const policy=toNum(labelled(lines,/\bCISLO\s+POJISTENCE\s*:?/u));
 const card=toNum(labelled(lines,/\bCISLO\s+PRUKAZU\s*:?/u));
 const start=toDate(labelled(lines,/\b(?:DOBA\s+PLATNOSTI\s*:?\s*)?OD\s*:?/u));
 const end=toDate(labelled(lines,/\bDO\s*:?/u));
 const fields={};
 if(first&&onlyName(first.value))fields.firstName={...first,value:onlyName(first.value)};
 if(last&&onlyName(last.value))fields.lastName={...last,value:onlyName(last.value)};
 if(dob)fields.birthDate=dob;if(policy)fields.insuranceNumber=policy;if(card)fields.cardNumber=card;
 if(start)fields.validFrom=start;if(end)fields.validUntil=end;
 const owner=fields.firstName&&fields.lastName&&fields.birthDate ?
   {role:'insured',firstName:fields.firstName.value,lastName:fields.lastName.value,birthDate:fields.birthDate.value,evidence:['firstName','lastName','birthDate']} : null;
 return {fields, ownerCandidates: owner?[owner]:[], needsReview:!owner};
}
function accommodation(text){
 const ls=linesOf(text);
 const normalized=ls.map(x=>x.normalized);
 const host=normalized.findIndex(x=>x.includes('JA, UBYTOVATEL'));
 const foreigner=normalized.findIndex(x=>x.includes('CIZINCI:'));
 const roles=[];const fields={};
 if(foreigner>=0){
   const block=ls.slice(foreigner+1,foreigner+10);
   const name=labelled(block,/\bJMENO\s+A\s+PRIJMENI\s*:?/u);
   const dob=toDate(labelled(block,/\bDATUM\s+NAROZENI\s*:?/u));
   const passport=labelled(block,/\bCESTOVNI\s+DOKLAD\s*:?/u);
   const n=name&&splitName(name.value);
   if(n&&dob){
     roles.push({role:'accommodated_person',...n,birthDate:dob.value,evidence:['accommodatedName','birthDate']});
     fields.accommodatedName=name;fields.birthDate=dob;
   }
   if(passport)fields.travelDocument=passport;
 }
 if(host>=0){
   const block=ls.slice(host,foreigner>host?foreigner:host+12);
   const hostName=labelled(block,/\bJMENO\s+A\s+PRIJMENI\s*:?/u);
   if(hostName)fields.hostName=hostName;
 }
 return {fields,ownerCandidates:roles,needsReview:roles.length!==1};
}
function rental(text){
 const ls=linesOf(text); const normalized=ls.map(x=>x.normalized);const roles=[];const fields={};
 // The owner of a tenant's copy is the party marked 'najemce', NOT the landlord or household members.
 const tenantRoleIndex=normalized.findIndex(x=>/NA STRANE DRUHE JAKO NAJEMCE/.test(x));
 if(tenantRoleIndex>=0){
   const block=ls.slice(Math.max(0,tenantRoleIndex-12),tenantRoleIndex);
   const dobIndex=block.findLastIndex(x=>/NAROZEN[AY]?\s*:/.test(x.normalized));
   const dob=dobIndex>=0?toDate(labelled([block[dobIndex]],/NAROZEN[AY]?\s*:?/u,0)):null;
   let name=null;
   if(dobIndex>=1){
     for(let j=dobIndex-1;j>=Math.max(0,dobIndex-3);j--){
       const found=splitName(block[j].raw.trim());if(found){name=found;break}
     }
   }
   if(name&&dob)roles.push({role:'tenant',...name,birthDate:dob.value,evidence:['tenantClause','nameNearBirthDate']});
 }
 return {fields,ownerCandidates:roles,needsReview:roles.length!==1};
}
export function analyzeOcrText(text){
 const classification=classifyText(text);
 let result={fields:{},ownerCandidates:[],needsReview:true};
 if(classification.subtype==='vzp_temporary_certificate')result=insurance(text);
 if(classification.subtype==='accommodation_confirmation')result=accommodation(text);
 if(['rental_addendum','rental_agreement'].includes(classification.subtype))result=rental(text);
 const flags=[];
 if(classification.type==='unknown')flags.push('UNSUPPORTED_DOCUMENT_TYPE');
 if(classification.subtype==='vzp_card_back')flags.push('BACK_SIDE_WITHOUT_OWNER: pair only with independent evidence');
 if(!result.ownerCandidates.length)flags.push('OWNER_NOT_ESTABLISHED');
 return {classification,...result,flags};
}
