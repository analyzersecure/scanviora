/**
 * DOC SCAN POC 0.1 — proposed owner groups from recognized OCR text.
 * Does NOT query or mutate the actual Person database. No auto-commit by design.
 * Only evidence-labeled primary owner roles are accepted; no 'first name in text' matching.
 */
import {analyzeOcrText} from './documentRecognitionCore.mjs';
const canonical=s=>String(s??'').normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLocaleUpperCase().replace(/[^\p{L}\p{N}]+/gu,'');
const key=o=>`${canonical(o.firstName)}|${canonical(o.lastName)}|${o.birthDate??''}`;
const ROLES=new Set(['insured','accommodated_person','tenant']);
export function planDossierGroups(items,knownPeople=[]){
 const groups=new Map(),exceptions=[],dupHashes=new Map(),duplicates=[];
 const people=new Map();
 for(const p of knownPeople){const k=key(p); people.set(k,[...(people.get(k)||[]),p]);}
 for(const item of items){
   if(item.sha256 && dupHashes.has(item.sha256)){
     duplicates.push({itemId:item.id,duplicateOf:dupHashes.get(item.sha256)});continue;
   }
   if(item.sha256) dupHashes.set(item.sha256,item.id);
   const result=analyzeOcrText(item.ocrText);
   const o=result.ownerCandidates.filter(v=>ROLES.has(v.role));
   if(o.length!==1){exceptions.push({itemId:item.id,type:result.classification.type,reason:o.length>1?'MULTIPLE_PRIMARY_OWNER_CANDIDATES':result.classification.type==='unknown'?'UNSUPPORTED_TYPE':'OWNER_NOT_ESTABLISHED'});continue;}
   const identity=o[0],k=key(identity);
   if(!(canonical(identity.firstName)&&canonical(identity.lastName)&&/^\d{4}-\d{2}-\d{2}$/.test(identity.birthDate))){exceptions.push({itemId:item.id,reason:'INCOMPLETE_IDENTITY'});continue;}
   const existing=people.get(k)||[];
   if(existing.length>1){exceptions.push({itemId:item.id,reason:'AMBIGUOUS_PERSON_DATABASE_MATCH'});continue;}
   const group=groups.get(k)||{identity:{firstName:identity.firstName,lastName:identity.lastName,birthDate:identity.birthDate},
      existingPersonId:existing[0]?.id??null,items:[],candidateOnly:true};
   group.items.push({itemId:item.id,role:identity.role,type:result.classification.type,subtype:result.classification.subtype,evidence:identity.evidence});
   groups.set(k,group);
 }
 return {groups:[...groups.values()],exceptions,duplicates,stats:{input:items.length,groups:groups.size,assigned:[...groups.values()].reduce((n,g)=>n+g.items.length,0),unresolved:exceptions.length,duplicates:duplicates.length}};
}
