import type { FastifyInstance, FastifyRequest } from 'fastify';
import { fromNodeHeaders } from 'better-auth/node';
import { Pool } from 'pg';
import { auth } from '../auth/auth';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { extractAresRepresentative } from '../contracts/aresRepresentative';

const pool = new Pool({ connectionString: process.env.DATABASE_URL, options: '-c search_path=auth', max: 4 });
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'storage', 'workspaces');
const ARES = 'https://ares.gov.cz/ekonomicke-subjekty-v-be/rest';
const ICO = /^\d{8}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const legalOrigin = (origin: unknown) => typeof origin === 'string' && (process.env.SCANVIORA_AUTH_TRUSTED_ORIGINS || 'http://127.0.0.1:5173').split(',').map(v => v.trim()).includes(origin);
const text = (v: unknown, max = 250) => typeof v === 'string' ? v.trim().slice(0,max) : '';
const obj = (v: unknown): Record<string,unknown> => v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string,unknown> : {};
const address = (v: unknown) => { const x=obj(v); return text(x.textovaAdresa,400) || [[text(x.nazevUlice)||text(x.nazevCastiObce), [text(x.cisloDomovni,12),text(x.cisloOrientacni,12)].filter(Boolean).join('/')].filter(Boolean).join(' '),[text(x.psc,10),text(x.nazevObce,100)].filter(Boolean).join(' ')].filter(Boolean).join(', '); };
const normalize = (v: unknown) => { const x=obj(v), ico=text(x.ico,8), legalName=text(x.obchodniJmeno); return ICO.test(ico) && legalName ? {ico,legalName,registeredAddress:address(x.sidlo),legalForm:text(x.pravniForma,60)||null}:null; };
type Profile = {
  ico:string;legalName:string;registeredAddress:string;legalForm:string|null;
  representativeName:string;representativeTitle:string;representativeCandidates?:string[];
  representativeSource?:'ARES VR'|null;source:'ARES';checkedAt:string;savedAt:string;updatedAt:string;
};
async function principal(req:FastifyRequest) {
 const s=await auth.api.getSession({headers:fromNodeHeaders(req.headers),query:{disableCookieCache:true}});
 if(!s?.session || !s.user?.id || (process.env.SCANVIORA_REQUIRE_EMAIL_VERIFICATION==='1' && s.user.emailVerified!==true))return null;
 const q=await pool.query('SELECT wm."workspaceId",wm.role FROM auth.workspace_member wm JOIN auth.workspace w ON w.id=wm."workspaceId" WHERE wm."userId"=$1 LIMIT 2',[s.user.id]);
 if(q.rowCount!==1 || q.rows[0].role!=='owner' || !UUID.test(q.rows[0].workspaceId))return null;
 return q.rows[0] as {workspaceId:string;role:string};
}
async function fetchAres(endpoint:string,init?:RequestInit):Promise<unknown>{
 const response=await fetch(ARES+endpoint,{...init,headers:{Accept:'application/json',...(init?.headers||{})},signal:AbortSignal.timeout(12000),redirect:'error'});
 if(!response.ok)throw new Error(`ARES_HTTP_${response.status}`);
 const body=await response.text();if(body.length>2_500_000)throw new Error('ARES_TOO_LARGE');return JSON.parse(body) as unknown;
}
async function officialDetail(ico:string){
 const [base,register]=await Promise.all([
  fetchAres(`/ekonomicke-subjekty/${ico}`),
  fetchAres(`/ekonomicke-subjekty-vr/${ico}`).catch(()=>null),
 ]);
 const company=normalize(base);
 if(!company)return null;
 return {...company,...extractAresRepresentative(register)};
}
const storeFile = (ws:string) => path.join(ROOT,ws,'employers.json');
async function readProfiles(ws:string):Promise<Profile[]>{try{const x:unknown=JSON.parse(await readFile(storeFile(ws),'utf8'));return Array.isArray(x)?x.filter(v=>ICO.test(v?.ico)).slice(0,100) as Profile[]:[];}catch(e){if((e as NodeJS.ErrnoException).code==='ENOENT')return [];throw e;}}
async function saveProfiles(ws:string,list:Profile[]){const dir=path.join(ROOT,ws);await mkdir(dir,{recursive:true,mode:0o700});const tmp=path.join(dir,`.employers-${randomUUID()}.tmp`);await writeFile(tmp,JSON.stringify(list,null,2),{encoding:'utf8',mode:0o600,flag:'wx'});await rename(tmp,storeFile(ws));}
const locks=new Map<string,Promise<unknown>>();
function serialized<T>(ws:string,action:()=>Promise<T>):Promise<T>{const next=(locks.get(ws)||Promise.resolve()).then(action,action);locks.set(ws,next.catch(()=>{}));return next;}
export function registerScanvioraWorkspaceAresRoutes(app:FastifyInstance):void{
 app.get('/api/workspace/ares/search',async(req,reply)=>{
  reply.header('Cache-Control','no-store');
  if(!(await principal(req)))return reply.code(401).send({success:false,code:'UNAUTHENTICATED'});
  const q=text((req.query as Record<string,unknown>).q,120);
  if(q.length<3)return reply.code(400).send({success:false,error:'Введите минимум три символа или IČO.'});
  try{
   if(/^\d+$/.test(q)){
    if(!ICO.test(q))return reply.code(400).send({success:false,error:'Неверный IČO.'});
    const company=await officialDetail(q);
    return reply.send({success:true,total:company?1:0,results:company?[company]:[]});
   }
   const raw=obj(await fetchAres('/ekonomicke-subjekty/vyhledat',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({obchodniJmeno:q,start:0,pocet:10})}));
   const items=Array.isArray(raw.ekonomickeSubjekty)?raw.ekonomickeSubjekty:[];
   const results=items.map(normalize).filter(Boolean);
   return reply.send({success:true,total:typeof raw.pocetCelkem==='number'?raw.pocetCelkem:results.length,results});
  }catch{return reply.code(502).send({success:false,error:'ARES временно недоступен.'});}
 });
 app.get('/api/workspace/employer-profiles',async(req,reply)=>{
  reply.header('Cache-Control','no-store');
  const p=await principal(req);if(!p)return reply.code(401).send({success:false,code:'UNAUTHENTICATED'});
  try{return reply.send({success:true,companies:await readProfiles(p.workspaceId)});}catch{return reply.code(503).send({success:false,error:'Хранилище компаний недоступно.'});}
 });
 app.post('/api/workspace/employer-profiles',async(req,reply)=>{
  reply.header('Cache-Control','no-store');
  if(!legalOrigin(req.headers.origin))return reply.code(403).send({success:false,code:'ORIGIN_DENIED'});
  const p=await principal(req);if(!p)return reply.code(401).send({success:false,code:'UNAUTHENTICATED'});
  const body=obj(req.body),ico=text(body.ico,20),representativeName=text(body.representativeName,150),representativeTitle=text(body.representativeTitle,150);
  if(!ICO.test(ico))return reply.code(400).send({success:false,error:'Неверный IČO.'});
  try{
   const official=await officialDetail(ico);
   if(!official)return reply.code(404).send({success:false,error:'Компания не найдена.'});
   return await serialized(p.workspaceId,async()=>{
    const list=await readProfiles(p.workspaceId),old=list.find(c=>c.ico===ico),now=new Date().toISOString();
    const company:Profile={...official,
      representativeName:representativeName||official.representativeName,
      representativeTitle:representativeTitle||official.representativeTitle,
      source:'ARES',checkedAt:now,savedAt:old?.savedAt||now,updatedAt:now};
    const next=[company,...list.filter(c=>c.ico!==ico)].slice(0,100);await saveProfiles(p.workspaceId,next);
    return reply.send({success:true,company});
   });
  }catch{return reply.code(503).send({success:false,error:'Не удалось проверить или сохранить компанию.'});}
 });
}
