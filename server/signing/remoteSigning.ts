/** DOC SCAN Remote Signing V1
 * - Dedicated personal Contract records in PostgreSQL (templateCode=DOCSCAN_REMOTE_V1)
 * - Immutable unsigned PDF + one-time bearer token SHA-256 stored locally
 * - Canvas signature lives in memory until embedded directly in final PDF
 * - Guest never receives editable HTML; only frozen PDF.
 * Requires Node >=22, installed Chrome/Chromium, HTTPS reverse proxy for off-device use.
 * Not a qualified eIDAS signature provider.
 */
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { allowLocalSingleUser } from './localSingleUser';
import { mkdir, readFile, writeFile, rename } from 'node:fs/promises';
import path from 'node:path';
import { db } from '../../src/prisma/db';
import { PAGE_CSS, htmlToA4Pdf, pdfPageCount } from './pdfRender';
import { validateSignaturePng } from './signatureImage';
import { isPersonTrashed } from '../trash/personTrash';
import { isPersonCascadePurging } from '../admin/cascadeDeletion';
import { readEmployerStamp } from './employerSignatures';

const TEMPLATE_CODE='DOCSCAN_REMOTE_V1';
const SIGN_SLOT='__DOCSCAN_EMPLOYEE_SIGNATURE_SLOT__';
const EMPLOYER_SLOT='__DOCSCAN_EMPLOYER_SIGNATURE_SLOT__';
const HASH=(input: string | Buffer) => createHash('sha256').update(input).digest('hex');
function legacyWorkspaceId(): string {
  const value=process.env.SCANVIORA_LEGACY_WORKSPACE_ID?.trim();
  if(!value)throw new Error('LEGACY_WORKSPACE_NOT_CONFIGURED');
  return value;
}
const MAX_HTML=180_000;
// No manually entered admin key in local single-user development.
const BASE=(process.env.DOC_SCAN_PUBLIC_SIGNING_URL ?? 'http://127.0.0.1:5173').replace(/\/$/,'');
const LOCKS=new Map<string,Promise<unknown>>();
// Watermarked local demo. Existing people are allowed only with a separate explicit opt-in.
// No legal approval is inferred from DEMO mode.
const DEMO_ENABLED = process.env.DOC_SCAN_SIGNING_DEMO_MODE === 'true';
const DEMO_EXISTING_PEOPLE = process.env.DOC_SCAN_SIGNING_DEMO_EXISTING_PEOPLE === 'true';
const LOCAL_PREVIEW_URL = /^http:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?$/i.test(BASE);
function demoPerson(person: unknown): boolean {
  const p = obj(person);
  return String(p.firstName ?? '').trim().toUpperCase() === 'TEST' &&
    String(p.lastName ?? '').trim().toUpperCase() === 'TEST';
}

function lock<T>(id:string, operation:()=>Promise<T>):Promise<T> {
  const previous=LOCKS.get(id)??Promise.resolve();
  const next=previous.catch(()=>{}).then(operation);
  LOCKS.set(id,next);
  void next.finally(()=>{if(LOCKS.get(id)===next)LOCKS.delete(id);}).catch(()=>{});
  return next;
}
function isId(id:string) {return /^[A-Za-z0-9_-]{8,128}$/.test(id);}
function local(req:FastifyRequest){const ip=req.ip.replace(/^::ffff:/,'');return ip==='127.0.0.1'||ip==='::1';}
function admin(req:FastifyRequest):boolean { return allowLocalSingleUser(req); }
function errorText(err:unknown){return err instanceof Error?err.message:'Unexpected error';}
function sendNoCache(reply:any){return reply.header('Cache-Control','no-store').header('Referrer-Policy','no-referrer').header('X-Content-Type-Options','nosniff');}
function obj(value:unknown):Record<string,unknown>{return value&&typeof value==='object'&&!Array.isArray(value)?value as Record<string,unknown>:{};}
function safeTitle(value:unknown){return String(value??'').trim().slice(0,100);}
function readValue(value:unknown){return typeof value==='boolean'?value:String(value??'').slice(0,500);}
function plainName(value:unknown){return String(value??'').normalize('NFC').trim().replace(/\s+/g,' ').toLocaleLowerCase();}
function matchesStoredName(input:unknown,stored:unknown):boolean {
  const v=plainName(input);return !!v && (v===plainName(stored)||String(stored??'').split(/[/|]/).some(name=>plainName(name)===v));
}
function validateSnapshot(html:unknown):string {
  if(typeof html!=='string'||html.length<150||html.length>MAX_HTML)throw new Error('Document HTML size is invalid');
  // Only static markup from the trusted Studio; no scripts, stylesheets, media, requests or active content.
  const forbidden=/<\s*\/?\s*(script|style|iframe|object|embed|svg|math|link|meta|base|form|input|button|video|audio|img)\b|\bon[a-z]+\s*=|\b(?:src|href|srcset|action|formaction)\s*=|javascript\s*:|url\s*\(|@import|<!--|<!doctype|<\?/i;
  if(forbidden.test(html))throw new Error('Unsafe/active content in document snapshot');
  if((html.match(/class="sheet"/g)||[]).length!==4)throw new Error('Exactly 4 A4 sheets are required');
  if(html.split(SIGN_SLOT).length!==2)throw new Error('Employee signature location is missing or duplicated');
  if(!/Zaměstnanec/.test(html))throw new Error('Employee signature label is missing');
  return html;
}
function documentHtml(snapshot:string, png?:string, approved=false, testMode=false, employerPng?:string):string {
  const employee=png?`<img class="docscan-signed-ink" alt="Podpis zaměstnance" src="data:image/png;base64,${png}">`:'';
  const employer=employerPng?`<img class="docscan-signed-ink" alt="Podpis zaměstnavatele" src="data:image/png;base64,${employerPng}">`:'';
  // Old personal drafts have no explicit employer marker: insert it only into left sig-space.
  const html=snapshot.includes(EMPLOYER_SLOT)?snapshot.replace(EMPLOYER_SLOT,employer)
    : snapshot.replace(/(<div class="signatures">\s*<div>\s*<div class="sig-space">)\s*(<\/div>)/,`$1${employer}$2`);
  return `<!doctype html><html lang="cs"><head><meta charset="utf-8"><style>${PAGE_CSS}</style></head><body class="${approved?'ds-approved':testMode?'ds-demo':''}">${html.replace(SIGN_SLOT,employee)}</body></html>`;
}
type SignSession={
  contractId:string;personId:string;title:string;signerName:string;mode:'preview'|'sign';
  tokenHash:string;expiresAt:string;state:'pending'|'revoked'|'signed';
  docHash:string;pageCount:number;legalApproved:boolean;testMode?:boolean;createdAt:string;viewedAt:string|null;signedAt:string|null;
};
type Draft={
  personId:string;type:string;title:string;values:Record<string,string|boolean>;
  legalEdits:Record<string,string>;addedClauses:Array<{id:string;page:number;content:string}>;
  snapshotHtml:string;createdAt:string;updatedAt:string;
};

export async function registerRemoteSigningRoutes(app:FastifyInstance, storageRoot:string):Promise<void>{
  const root=path.join(storageRoot,'remote-signing');
  await mkdir(root,{recursive:true,mode:0o700});
  const dir=(id:string)=>{if(!isId(id))throw new Error('Invalid contract ID');return path.join(root,id)};
  const location=(id:string,name:string)=>path.join(dir(id),name);
  const loadJson=async <T>(id:string,name:string):Promise<T>=>JSON.parse(await readFile(location(id,name),'utf8')) as T;
  const atomic=async(id:string,name:string,data:string|Buffer)=>{
    const target=location(id,name), temp=target+'.'+randomBytes(8).toString('hex')+'.tmp';
    await mkdir(dir(id),{recursive:true,mode:0o700});
    await writeFile(temp,data,{mode:0o600,flag:'wx'});
    await rename(temp,target);
  };
  // Soft-delete is a UI trash marker, not a destructive database cascade.
  // Signed/archived documents are intentionally NEVER auto-purged by this module.
  type Recycled = {contractId:string;personId:string;title:string;status:string;deletedAt:string;sessionRevoked:boolean};
  const trashPath=path.join(root,'recycled-contracts.json');
  const recycled=new Map<string,Recycled>();
  try {
    const items:unknown=JSON.parse(await readFile(trashPath,'utf8'));
    if(!Array.isArray(items)) throw new Error('Invalid remote signing trash index');
    for(const raw of items){
      const v=raw as Recycled;
      if(!isId(v.contractId)||!isId(v.personId)||!Number.isFinite(Date.parse(v.deletedAt)))
        throw new Error('Invalid entry in remote signing trash index');
      recycled.set(v.contractId,v);
    }
  } catch(e) {
    if((e as NodeJS.ErrnoException).code!=='ENOENT') throw e;
  }
  async function persistTrash(){
    const tmp=trashPath+'.'+randomBytes(8).toString('hex')+'.tmp';
    await writeFile(tmp,JSON.stringify([...recycled.values()],null,2),{mode:0o600,flag:'wx'});
    await rename(tmp,trashPath);
  }
  // Crash recovery: if the signed PDF and consumed session were persisted but
  // the last PostgreSQL update failed, finish it on next backend startup.
  async function reconcileSigned():Promise<void> {
    const {readdir}=await import('node:fs/promises');
    const folders=await readdir(root,{withFileTypes:true});
    for(const folder of folders){
      if(!folder.isDirectory()||!isId(folder.name))continue;
      let state:SignSession;
      try{state=await loadJson<SignSession>(folder.name,'session.json')}catch{continue}
      if(state.state!=='signed'||!state.signedAt)continue;
      const contract=await db.orm.public.Contract.where({id:folder.name}).first();
      if(!contract||contract.templateCode!==TEMPLATE_CODE||['employee_signed','demo_signed','complete','demo_complete'].includes(contract.status))continue;
      const signed=await readFile(location(folder.name,'signed.pdf'));
      if(pdfPageCount(signed)!==state.pageCount)throw new Error('Corrupt signed PDF for '+folder.name);
      const employer=await readEmployerStamp(storageRoot,folder.name);
      const finalStatus=employer ? (state.testMode?'demo_complete':'complete') : (state.testMode?'demo_signed':'employee_signed');
      await db.orm.public.Contract.where({id:folder.name}).update({status:finalStatus,
        outputFilePath:location(folder.name,'signed.pdf'),
        data:{remoteSigning:true,title:state.title,signedAt:state.signedAt,
          originalHash:state.docHash,signedHash:HASH(signed),signatureMode:'canvas_simple',signerName:state.signerName,testMode:state.testMode===true}});
    }
  }
  await reconcileSigned();
  const findSession=async(token:string):Promise<{contract:any;session:SignSession}|null>=>{
    if(!/^[A-Za-z0-9_-]{35,100}$/.test(token))return null;
    const hashed=HASH(token);
    // No token index in this dev adapter; bounded directory scan and constant-time hash compare.
    const {readdir}=await import('node:fs/promises');
    const list=(await readdir(root,{withFileTypes:true})).filter(f=>f.isDirectory()).slice(0,2000);
    for(const f of list){
      if(!isId(f.name))continue;
      let session:SignSession;
      try{session=await loadJson<SignSession>(f.name,'session.json')}catch{continue}
      if(session.tokenHash.length!==hashed.length||!timingSafeEqual(Buffer.from(session.tokenHash,'hex'),Buffer.from(hashed,'hex')))continue;
      if(session.state!=='pending'||Date.parse(session.expiresAt)<=Date.now())return null;
      const contract=await db.orm.public.Contract.where({id:session.contractId}).first();
      if(recycled.has(session.contractId)||!contract||contract.templateCode!==TEMPLATE_CODE||isPersonTrashed(session.personId)||isPersonCascadePurging(session.personId))return null;
      return {contract,session};
    }
    return null;
  };
  const forbid=(reply:any)=>sendNoCache(reply).code(403).send({success:false,error:'Signing management is only available on this computer in local development'});
  const protect=(req:FastifyRequest,reply:any)=>admin(req)?false:forbid(reply);
  const bad=(reply:any,status:number,message:string)=>sendNoCache(reply).code(status).send({success:false,error:message});

  app.post<{Body:any}>('/api/remote-signing/drafts',async(req,reply)=>{
    if(protect(req,reply))return;
    try{
      const b=obj(req.body),personId=String(b.personId??'');
      if(!isId(personId))return bad(reply,400,'Select a person in Scanviora AI before saving');
      const person=await db.orm.public.Person.where({id:personId}).first();
      if(!person||isPersonTrashed(personId)||isPersonCascadePurging(personId))return bad(reply,404,'Person not found or unavailable');
      const values=obj(b.values),safeValues:Record<string,string|boolean>={};
      if(Object.keys(values).length>80)return bad(reply,400,'Too many fields');
      for(const [k,v] of Object.entries(values)){
        if(!/^[a-zA-Z][\w]{0,49}$/.test(k))return bad(reply,400,'Invalid form field');
        safeValues[k]=readValue(v);
      }
      if(!matchesStoredName(safeValues.firstName,person.firstName)||!matchesStoredName(safeValues.lastName,person.lastName))return bad(reply,409,'Employee name does not match selected person');
      const legalRaw=obj(b.legalEdits),legalEdits:Record<string,string>={};
      if(Object.keys(legalRaw).length>180)return bad(reply,400,'Too many paragraphs');
      for(const [id,v] of Object.entries(legalRaw)){
        if(!/^p[1-4]_\d{1,3}$/.test(id)||typeof v!=='string'||v.length>10000)return bad(reply,400,'Invalid paragraph');
        legalEdits[id]=v;
      }
      const rawClauses=b.addedClauses;
      if(!Array.isArray(rawClauses)||rawClauses.length>40)return bad(reply,400,'Invalid extra clauses');
      const clauses:Draft['addedClauses']=[];
      for(const c of rawClauses){const x=obj(c);if(typeof x.id!=='string'||!/^add_[\w-]{5,48}$/.test(x.id)||!Number.isInteger(x.page)||Number(x.page)<1||Number(x.page)>4||typeof x.content!=='string'||x.content.length>2000)return bad(reply,400,'Invalid extra clause');clauses.push({id:x.id,page:Number(x.page),content:x.content});}
      const snapshot=validateSnapshot(b.snapshotHtml);
      const chosenType=b.contractType==='HPP'?'HPP':'DPP';
      const title=safeTitle(b.title)||(chosenType+' · договор клиента');
      if(chosenType==='HPP'&&!/PRACOVNÍ SMLOUVA/i.test(snapshot))return bad(reply,400,'HPP snapshot does not match type');
      if(chosenType==='DPP'&&/PRACOVNÍ SMLOUVA/i.test(snapshot))return bad(reply,400,'DPP snapshot does not match type');
      let contract:any;
      if(b.contractId){
        const currentId=String(b.contractId);
        if(!isId(currentId))return bad(reply,400,'Invalid draft ID');
        contract=await db.orm.public.Contract.where({id:currentId}).first();
        if(!contract||contract.personId!==personId||contract.templateCode!==TEMPLATE_CODE||recycled.has(contract.id)||isPersonTrashed(contract.personId))return bad(reply,404,'Personal draft not found');
        if(contract.status!=='draft')return bad(reply,409,'Prepared/signed contract is frozen. Create a new draft');
        if(contract.contractType!==chosenType)return bad(reply,409,'Draft type differs from selected contract type');
      }else{
        contract=await db.orm.public.Contract.create({workspaceId:legacyWorkspaceId(),personId,scanId:null,contractType:chosenType,status:'draft',templateCode:TEMPLATE_CODE,templateVersion:'1',data:{remoteSigning:true,title},outputFilePath:null});
      }
      const id=contract.id;
      const original=await loadJson<Draft>(id,'draft.json').catch(()=>null);
      const draft:Draft={personId,type:chosenType,title,values:safeValues,legalEdits,addedClauses:clauses,
        snapshotHtml:snapshot,createdAt:original?.createdAt??new Date().toISOString(),updatedAt:new Date().toISOString()};
      await atomic(id,'draft.json',JSON.stringify(draft));
      await db.orm.public.Contract.where({id}).update({data:{remoteSigning:true,title,updatedAt:draft.updatedAt}});
      return sendNoCache(reply).send({success:true,contractId:id,status:'draft'});
    }catch(e){req.log.error(e);return bad(reply,400,errorText(e))}
  });

  app.get<{Params:{personId:string}}>('/api/remote-signing/person/:personId',async(req,reply)=>{
    if(protect(req,reply))return;
    const {personId}=req.params;if(!isId(personId))return bad(reply,400,'Invalid person ID');
    if(isPersonTrashed(personId))return bad(reply,410,'Person is in the recycle bin');
    const contracts=await db.orm.public.Contract.where({personId}).all();
    const entries=await Promise.all(contracts.filter(c=>c.templateCode===TEMPLATE_CODE&&!recycled.has(c.id)).map(async c=>{
      let s:SignSession|null=null;
      try{s=await loadJson<SignSession>(c.id,'session.json')}catch{}
      return {id:c.id,personId,contractType:c.contractType,title:String(obj(c.data).title||'DPP'),status:c.status,
        createdAt:String(c.createdAt),updatedAt:String(c.updatedAt),mode:s?.mode??null,
        expiresAt:s?.expiresAt??null,sessionState:s?.state??null,viewedAt:s?.viewedAt??null,testMode:s?.testMode===true};
    }));
    entries.sort((a,b)=>Date.parse(b.updatedAt)-Date.parse(a.updatedAt));
    return sendNoCache(reply).send({success:true,contracts:entries});
  });

  // Bring an unsigned, frozen contract back into the SAME draft.
  // Any issued bearer token is revoked BEFORE an editable version is exposed.
  app.post<{Params:{id:string};Body:{confirmation?:string}}>('/api/remote-signing/contracts/:id/reopen',async(req,reply)=>{
    if(protect(req,reply))return;
    if(req.body?.confirmation!=='РЕДАКТИРОВАТЬ')return bad(reply,400,'Подтвердите изменение отправленного документа');
    return lock(req.params.id,async()=>{
      const c=await db.orm.public.Contract.where({id:req.params.id}).first();
      if(!c||c.templateCode!==TEMPLATE_CODE||recycled.has(c.id)||isPersonTrashed(c.personId))return bad(reply,404,'Contract not found');
      if(['employee_signed','demo_signed','complete','demo_complete'].includes(c.status))
        return bad(reply,409,'Signed contract is immutable. Create a separate revision');
      if(c.status==='draft')return sendNoCache(reply).send({success:true,contractId:c.id,status:'draft'});
      if(!['pending_signature','generated'].includes(c.status))return bad(reply,409,'Unsupported contract state');
      try {
        const old=await loadJson<SignSession>(c.id,'session.json');
        if(old.state==='signed')return bad(reply,409,'Already signed');
        old.state='revoked';
        await atomic(c.id,'session.json',JSON.stringify(old));
        // Signed PDF is NEVER edited. The old frozen PDF is retained for audit.
        const prior=obj(c.data);
        await db.orm.public.Contract.where({id:c.id}).update({status:'draft',outputFilePath:null,
          data:{...prior,remoteSigning:true,previousFrozenHash:old.docHash,
            resumedAt:new Date().toISOString(),oldLinkRevoked:true}});
        return sendNoCache(reply).send({success:true,contractId:c.id,status:'draft',oldLinkRevoked:true});
      }catch(e){req.log.error(e);return bad(reply,500,'Could not safely revoke the old link')}
    });
  });

  // Safe remove: keep signed files and PostgreSQL records intact; hide in trash.
  app.get<{Params:{personId:string}}>('/api/remote-signing/person/:personId/trash',async(req,reply)=>{
    if(protect(req,reply))return;
    if(!isId(req.params.personId))return bad(reply,400,'Invalid person ID');
    const contracts=[...recycled.values()].filter(x=>x.personId===req.params.personId)
      .sort((a,b)=>b.deletedAt.localeCompare(a.deletedAt));
    return sendNoCache(reply).send({success:true,contracts});
  });
  app.post<{Params:{id:string};Body:{confirmation?:string}}>('/api/remote-signing/contracts/:id/trash',async(req,reply)=>{
    if(protect(req,reply))return;
    if(req.body?.confirmation!=='УДАЛИТЬ')return bad(reply,400,'Введите УДАЛИТЬ');
    return lock(req.params.id,async()=>{
      const c=await db.orm.public.Contract.where({id:req.params.id}).first();
      if(!c||c.templateCode!==TEMPLATE_CODE||isPersonTrashed(c.personId))return bad(reply,404,'Contract not found');
      if(recycled.has(c.id))return bad(reply,409,'Already in trash');
      let s:SignSession|null=null;
      try{s=await loadJson<SignSession>(c.id,'session.json')}catch{}
      const tombstone:Recycled={contractId:c.id,personId:c.personId,title:String(obj(c.data).title||'DPP'),
        status:c.status,deletedAt:new Date().toISOString(),sessionRevoked:!!s&&s.state==='pending'};
      recycled.set(c.id,tombstone);
      try{await persistTrash();}catch(e){recycled.delete(c.id);throw e;}
      if(s&&s.state==='pending'){
        s.state='revoked';
        try{await atomic(c.id,'session.json',JSON.stringify(s))}catch(e){
          // Tombstone persists and public findSession rejects access regardless.
          req.log.error(e,'Signing link was blocked by trash marker, session revocation needs retry');
        }
      }
      return sendNoCache(reply).send({success:true,contractId:c.id});
    });
  });
  app.post<{Params:{id:string};Body:{confirmation?:string}}>('/api/remote-signing/contracts/:id/restore',async(req,reply)=>{
    if(protect(req,reply))return;
    if(req.body?.confirmation!=='ВОССТАНОВИТЬ')return bad(reply,400,'Confirm restore');
    return lock(req.params.id,async()=>{
      const t=recycled.get(req.params.id);
      if(!t)return bad(reply,404,'Contract is not in trash');
      const c=await db.orm.public.Contract.where({id:t.contractId}).first();
      if(!c||c.personId!==t.personId||isPersonTrashed(c.personId))return bad(reply,404,'Source contract missing');
      recycled.delete(t.contractId);
      try{await persistTrash();}catch(e){recycled.set(t.contractId,t);throw e;}
      return sendNoCache(reply).send({success:true,contractId:t.contractId,
        revokedLinkMustBeReissued:t.sessionRevoked});
    });
  });

  app.get<{Params:{id:string}}>('/api/remote-signing/drafts/:id',async(req,reply)=>{
    if(protect(req,reply))return;
    try{
      const c=await db.orm.public.Contract.where({id:req.params.id}).first();
      if(!c||c.templateCode!==TEMPLATE_CODE||recycled.has(c.id)||isPersonTrashed(c.personId))return bad(reply,404,'Draft not found');
      if(c.status!=='draft')return bad(reply,409,'Contract already frozen');
      const draft=await loadJson<Draft>(c.id,'draft.json');
      return sendNoCache(reply).send({success:true,contractId:c.id,draft});
    }catch(e){return bad(reply,404,errorText(e))}
  });

  app.post<{Params:{id:string};Body:any}>('/api/remote-signing/drafts/:id/publish',async(req,reply)=>{
    if(protect(req,reply))return;
    return lock(req.params.id,async()=>{
      try{
        const c=await db.orm.public.Contract.where({id:req.params.id}).first();
        if(!c||c.templateCode!==TEMPLATE_CODE||recycled.has(c.id)||isPersonTrashed(c.personId))return bad(reply,404,'Draft not found');
        if(c.status!=='draft')return bad(reply,409,'Contract already published');
        const draft=await loadJson<Draft>(c.id,'draft.json');
        const b=obj(req.body),mode=b.mode==='preview'?'preview':b.mode==='sign'?'sign':null;
        if(!mode)return bad(reply,400,'Mode must be preview or sign');
        if(b.legalReviewConfirmed!==true)return bad(reply,400,'Legal review confirmation is required');
        const person=await db.orm.public.Person.where({id:c.personId}).first();
        if(!person)return bad(reply,404,'Person not found');
        const legalApproved=process.env.DOC_SCAN_SIGNING_LEGAL_APPROVED==='true' && (draft.type!=='HPP' || process.env.DOC_SCAN_HPP_SIGNING_LEGAL_APPROVED==='true') && b.legalReviewConfirmed===true;
        const testMode = mode==='sign' && !legalApproved && DEMO_ENABLED && LOCAL_PREVIEW_URL && local(req) &&
          (demoPerson(person) || DEMO_EXISTING_PEOPLE);
        if(mode==='sign' && !legalApproved && !testMode)return bad(reply,403,
          'Signing is disabled. For a watermarked local demo with an existing person: set DOC_SCAN_SIGNING_DEMO_MODE=true and DOC_SCAN_SIGNING_DEMO_EXISTING_PEOPLE=true; restart the backend. This is not a legally valid signature.');
        if(mode==='sign'&&(!String(draft.values.employeeAddress??'').trim()||!String(draft.values.birthDate??'').trim()))return bad(reply,400,'Complete employee address and birth date first');
        if(draft.type==='HPP' && (!String(draft.values.startDate??'').trim()||!String(draft.values.workDescription??'').trim()||!String(draft.values.workLocation??'').trim()))return bad(reply,400,'HPP requires start date, type of work and workplace');
        const expiresHours=Number(b.expiresHours??24);
        if(!Number.isInteger(expiresHours)||expiresHours<1||expiresHours>168)return bad(reply,400,'Expiry must be between 1 and 168 hours');
        const employer=await readEmployerStamp(storageRoot,c.id);
        const pdf=await htmlToA4Pdf(documentHtml(draft.snapshotHtml,undefined,legalApproved,testMode,employer?.toString('base64')));
        const pageCount=pdfPageCount(pdf);
        if(pageCount!==4)throw new Error('Contract page layout changed to '+pageCount+' pages; check text flow before publishing');
        await atomic(c.id,'unsigned.pdf',pdf);
        const token=randomBytes(32).toString('base64url'),now=new Date();
        const session:SignSession={contractId:c.id,personId:c.personId,title:draft.title,
          signerName:[draft.values.firstName,draft.values.lastName].map(v=>String(v??'')).join(' ').trim(),mode,
          tokenHash:HASH(token),expiresAt:new Date(now.getTime()+expiresHours*3_600_000).toISOString(),
          state:'pending',docHash:HASH(pdf),pageCount,legalApproved,testMode,createdAt:now.toISOString(),viewedAt:null,signedAt:null};
        await atomic(c.id,'session.json',JSON.stringify(session));
        await db.orm.public.Contract.where({id:c.id}).update({status:mode==='sign'?'pending_signature':'generated',outputFilePath:location(c.id,'unsigned.pdf'),data:{remoteSigning:true,title:draft.title,documentHash:session.docHash,mode,expiresAt:session.expiresAt,testMode}});
        return sendNoCache(reply).send({success:true,contractId:c.id,link:`${BASE}/remote-sign.html#token=${token}`,mode,expiresAt:session.expiresAt,documentHash:session.docHash,testMode,publicHttps:BASE.startsWith('https://')});
      }catch(e){req.log.error(e);return bad(reply,500,'Could not freeze document: '+errorText(e))}
    });
  });

  app.post<{Params:{id:string};Body:any}>('/api/remote-signing/contracts/:id/reissue',async(req,reply)=>{
    if(protect(req,reply))return;
    return lock(req.params.id,async()=>{
      try{
        const c=await db.orm.public.Contract.where({id:req.params.id}).first();
        if(!c||c.templateCode!==TEMPLATE_CODE||recycled.has(c.id)||isPersonTrashed(c.personId))return bad(reply,404,'Contract not found');
        if(['employee_signed','demo_signed','complete','demo_complete'].includes(c.status))return bad(reply,409,'Signed contract cannot be reissued');
        if(!['pending_signature','generated'].includes(c.status))return bad(reply,409,'Draft must be published before issuing a link');
        const old=await loadJson<SignSession>(c.id,'session.json');
        if(old.state==='signed')return bad(reply,409,'Already signed');
        const payload=obj(req.body);
        const nextMode=payload.mode==='sign'?'sign':old.mode;
        if(nextMode==='sign'&&old.mode!=='sign'&&(payload.legalReviewConfirmed!==true || process.env.DOC_SCAN_SIGNING_LEGAL_APPROVED!=='true' || !old.legalApproved))return bad(reply,403,'Legal approval is required before converting preview into signing');
        const token=randomBytes(32).toString('base64url');
        const s:SignSession={...old,mode:nextMode,tokenHash:HASH(token),state:'pending',createdAt:new Date().toISOString(),expiresAt:new Date(Date.now()+24*3_600_000).toISOString(),viewedAt:null};
        await atomic(c.id,'session.json',JSON.stringify(s));
        if(nextMode!==old.mode)await db.orm.public.Contract.where({id:c.id}).update({status:'pending_signature',data:{remoteSigning:true,title:old.title,mode:'sign',documentHash:old.docHash,expiresAt:s.expiresAt}});
        return sendNoCache(reply).send({success:true,link:`${BASE}/remote-sign.html#token=${token}`,expiresAt:s.expiresAt,publicHttps:BASE.startsWith('https://')});
      }catch(e){return bad(reply,400,errorText(e))}
    });
  });
  app.post<{Params:{id:string}}>('/api/remote-signing/contracts/:id/revoke',async(req,reply)=>{
    if(protect(req,reply))return;
    return lock(req.params.id,async()=>{
      try{
        const c=await db.orm.public.Contract.where({id:req.params.id}).first();
        if(!c||c.templateCode!==TEMPLATE_CODE||recycled.has(c.id)||isPersonTrashed(c.personId))return bad(reply,404,'Contract not found');
        const s=await loadJson<SignSession>(c.id,'session.json');
        if(s.state==='signed')return bad(reply,409,'Signed session cannot be revoked');
        s.state='revoked';await atomic(c.id,'session.json',JSON.stringify(s));
        return sendNoCache(reply).send({success:true});
      }catch(e){return bad(reply,404,errorText(e))}
    });
  });
  app.get<{Params:{id:string}}>('/api/remote-signing/contracts/:id/pdf',async(req,reply)=>{
    if(protect(req,reply))return;
    try{
      const c=await db.orm.public.Contract.where({id:req.params.id}).first();
      if(!c||c.templateCode!==TEMPLATE_CODE||recycled.has(c.id)||isPersonTrashed(c.personId))return bad(reply,404,'Contract not found');
      const file=['complete','demo_complete'].includes(c.status)
        ? await readFile(location(c.id,'completed.pdf')).catch(()=>readFile(location(c.id,'signed.pdf')))
        : await readFile(location(c.id,['employee_signed','demo_signed'].includes(c.status)?'signed.pdf':'unsigned.pdf'));
      const pdf=file;
      return sendNoCache(reply).type('application/pdf').header('Content-Disposition','inline; filename="docscan-contract.pdf"').send(pdf);
    }catch{return bad(reply,404,'PDF is not available')}
  });

  app.post<{Body:any}>('/api/remote-signing/public/resolve',async(req,reply)=>{
    const token=String(obj(req.body).token??'');
    const found=await findSession(token);
    if(!found)return bad(reply,410,'Link expired, revoked, signed or invalid');
    const {session}=found;
    if(session.testMode && !local(req))return bad(reply,403,'Local demo link is accessible only from this computer');
    if(!session.viewedAt){session.viewedAt=new Date().toISOString();await lock(session.contractId,async()=>{
      const latest=await loadJson<SignSession>(session.contractId,'session.json');
      if(latest.state==='pending'&&latest.tokenHash===session.tokenHash&&!latest.viewedAt){latest.viewedAt=session.viewedAt;await atomic(session.contractId,'session.json',JSON.stringify(latest))}
    });}
    return sendNoCache(reply).send({success:true,title:session.title,signerName:session.signerName,
      mode:session.mode,expiresAt:session.expiresAt,documentHash:session.docHash,testMode:session.testMode===true});
  });
  app.post<{Body:any}>('/api/remote-signing/public/pdf',async(req,reply)=>{
    const token=String(obj(req.body).token??'');
    const found=await findSession(token);
    if(!found)return bad(reply,410,'Link expired or unavailable');
    if(found.session.testMode && !local(req))return bad(reply,403,'Local demo link is accessible only from this computer');
    try{
      const pdf=await readFile(location(found.session.contractId,'unsigned.pdf'));
      if(HASH(pdf)!==found.session.docHash)return bad(reply,409,'Document integrity check failed');
      return sendNoCache(reply).header('Content-Security-Policy',"default-src 'none'").type('application/pdf').header('Content-Disposition','inline; filename="contract-preview.pdf"').send(pdf);
    }catch{return bad(reply,404,'Document unavailable')}
  });
  app.post<{Body:any}>('/api/remote-signing/public/sign',async(req,reply)=>{
    const b=obj(req.body),token=String(b.token??'');
    const found=await findSession(token);
    if(!found)return bad(reply,410,'Link expired or already used');
    if(found.session.mode!=='sign')return bad(reply,403,'This link is preview only');
    if(found.session.testMode===true && (!DEMO_ENABLED || !LOCAL_PREVIEW_URL || !local(req)))return bad(reply,403,'Demo signing is only available from localhost');
    if(b.accepted!==true)return bad(reply,400,'Consent and confirmation required');
    if(plainName(b.typedName)!==plainName(found.session.signerName))return bad(reply,400,'Type the recipient name exactly as displayed');
    let image:string;try{image=validateSignaturePng(b.signature)}catch(e){return bad(reply,400,errorText(e))}
    return lock(found.session.contractId,async()=>{
      const id=found.session.contractId;
      const current=await loadJson<SignSession>(id,'session.json');
      if(current.state!=='pending'||current.tokenHash!==HASH(token)||Date.parse(current.expiresAt)<=Date.now())return bad(reply,410,'Link has already been used');
      const contract=await db.orm.public.Contract.where({id}).first();
      if(!contract||contract.status!=='pending_signature'||recycled.has(id)||isPersonTrashed(contract.personId)||isPersonCascadePurging(contract.personId))return bad(reply,409,'Contract is not available for signing');
      try{
        const baseline=await readFile(location(id,'unsigned.pdf'));
        if(HASH(baseline)!==current.docHash)return bad(reply,409,'Document has changed; signing blocked');
        const draft=await loadJson<Draft>(id,'draft.json');
        const employer=await readEmployerStamp(storageRoot,id);
        const pdf=await htmlToA4Pdf(documentHtml(draft.snapshotHtml,image,current.legalApproved,current.testMode===true,employer?.toString('base64')));
        if(pdfPageCount(pdf)!==current.pageCount)return bad(reply,409,'Signing would change PDF pagination; document is unchanged and signature was not accepted');
        // PNG image is not written separately. Only signed PDF is persisted.
        await atomic(id,'signed.pdf',pdf);
        const signedAt=new Date().toISOString();
        current.state='signed';current.signedAt=signedAt;
        await atomic(id,'session.json',JSON.stringify(current));
        const complete=Boolean(employer);
        const finalStatus=complete?(current.testMode?'demo_complete':'complete'):(current.testMode?'demo_signed':'employee_signed');
        await db.orm.public.Contract.where({id}).update({status:finalStatus,outputFilePath:location(id,'signed.pdf'),
          data:{remoteSigning:true,title:current.title,signedAt,originalHash:current.docHash,signedHash:HASH(pdf),signatureMode:'canvas_simple',signerName:current.signerName,testMode:current.testMode===true,employerStampApplied:complete,completedAt:complete?signedAt:null}});
        return sendNoCache(reply).send({success:true,contractId:id,signedAt,documentHash:HASH(pdf)});
      }catch(e){req.log.error(e);return bad(reply,500,'Signing failed; please contact the sender')}
    });
  });
}
