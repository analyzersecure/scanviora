/** DOC SCAN — ARES + saved employers, first-stage localhost adapter.
 * Source: official Czech Ministry of Finance ARES REST API.
 * This module never uses untrusted URLs; no API keys or personal employee data.
 * Before network deployment add user authentication, RBAC and persistence in PostgreSQL.
 */
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { extractAresRepresentative } from './aresRepresentative';

const API = 'https://ares.gov.cz/ekonomicke-subjekty-v-be/rest';
const STORE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../storage/company-profiles.json');
const ICO_RE = /^\d{8}$/;
const cache = new Map<string,{expires:number;payload:unknown}>();
let nextOutboundAt = 0;
let queue:Promise<unknown> = Promise.resolve();

type Company = {
  ico: string; legalName: string; registeredAddress: string; legalForm: string | null;
  representativeName: string; representativeTitle: string; representativeCandidates?: string[];
  representativeSource?: 'ARES VR' | null;
  source: 'ARES'; checkedAt: string; savedAt: string; updatedAt: string;
};
function isLoopback(req:FastifyRequest){const ip=req.ip.replace(/^::ffff:/,'');return ip==='127.0.0.1'||ip==='::1';}
function serialized<T>(task:()=>Promise<T>):Promise<T>{const next=queue.then(task,task);queue=next.catch(()=>{});return next;}
function obj(x:unknown):Record<string,unknown>{return x!==null&&typeof x==='object'&&!Array.isArray(x)?x as Record<string,unknown>:{};}
function field(x:unknown,n=500):string{return typeof x==='string'?x.trim().slice(0,n):'';}
function address(x:unknown):string{
  const v=obj(x);
  const direct=field(v.textovaAdresa,400);
  if(direct)return direct;
  const street=field(v.nazevUlice,100)||field(v.nazevCastiObce,100);
  const building=[field(v.cisloDomovni,12),field(v.cisloOrientacni,12)].filter(Boolean).join('/');
  const locality=[field(v.psc,10),field(v.nazevObce,100)].filter(Boolean).join(' ');
  return [[street,building].filter(Boolean).join(' '),locality].filter(Boolean).join(', ').slice(0,400);
}
function normalize(raw:unknown){
  const x=obj(raw),ico=field(x.ico,100),legalName=field(x.obchodniJmeno,250);
  if(!ICO_RE.test(ico)||!legalName)return null;
  return {ico,legalName,registeredAddress:address(x.sidlo),legalForm:field(x.pravniForma,60)||null};
}
class UpstreamError extends Error{constructor(readonly status:number,message:string){super(message);}}
async function aresFetch(endpoint:string,init?:RequestInit,ttl=8*60*1000):Promise<unknown>{
  const key=endpoint+'::'+(init?.body??'');
  const old=cache.get(key);if(old&&old.expires>Date.now())return old.payload;
  return serialized(async()=>{
    const cached=cache.get(key);if(cached&&cached.expires>Date.now())return cached.payload;
    const wait=Math.max(0,nextOutboundAt-Date.now());if(wait)await new Promise(r=>setTimeout(r,wait));
    nextOutboundAt=Date.now()+1150;
    let resp:Response;
    try{resp=await fetch(API+endpoint,{...init,headers:{Accept:'application/json',...(init?.headers??{})},signal:AbortSignal.timeout(9000),redirect:'error'});}
    catch{throw new UpstreamError(502,'ARES временно недоступен. Попробуйте позже.');}
    if(resp.status===404)throw new UpstreamError(404,'Компания не найдена в ARES.');
    if(resp.status===429)throw new UpstreamError(503,'ARES ограничил частоту запросов. Повторите позже.');
    if(!resp.ok)throw new UpstreamError(502,`ARES вернул ошибку (${resp.status}).`);
    const length=Number(resp.headers.get('content-length')||0);
    if(length>2_500_000)throw new UpstreamError(502,'Слишком большой ответ ARES.');
    const body=await resp.text();if(body.length>2_500_000)throw new UpstreamError(502,'Слишком большой ответ ARES.');
    let json:unknown;try{json=JSON.parse(body);}catch{throw new UpstreamError(502,'ARES вернул некорректный JSON.');}
    if(cache.size>120)cache.clear();cache.set(key,{expires:Date.now()+ttl,payload:json});return json;
  });
}
async function detail(ico:string){
  const [raw,register]=await Promise.all([
    aresFetch(`/ekonomicke-subjekty/${ico}`,undefined,15*60*1000),
    aresFetch(`/ekonomicke-subjekty-vr/${ico}`,undefined,15*60*1000).catch(()=>null),
  ]);
  const company=normalize(raw);
  if(!company||company.ico!==ico)throw new UpstreamError(502,'ARES не вернул проверяемые реквизиты фирмы.');
  return {...company,...extractAresRepresentative(register)};
}
async function readProfiles():Promise<Company[]>{
  try{const value=JSON.parse(await readFile(STORE,'utf8')) as unknown;
    return Array.isArray(value)?value.filter(v=>typeof v?.ico==='string'&&ICO_RE.test(v.ico)).slice(0,100):[];
  }catch(e){if((e as NodeJS.ErrnoException).code==='ENOENT')return [];throw e;}
}
async function writeProfiles(data:Company[]){
  await mkdir(path.dirname(STORE),{recursive:true});
  const tmp=STORE+'.'+randomUUID()+'.tmp';
  await writeFile(tmp,JSON.stringify(data,null,2),{encoding:'utf8',mode:0o600,flag:'wx'});
  await rename(tmp,STORE);
}
function sendError(reply:any,e:unknown){
  if(e instanceof UpstreamError)return reply.code(e.status).send({success:false,error:e.message});
  return reply.code(500).send({success:false,error:'Внутренняя ошибка сервера при работе с ARES.'});
}
export async function registerAresCompanyRoutes(app:FastifyInstance):Promise<void>{
  app.addHook('onRequest',async(req,reply)=>{
    if((req.url.startsWith('/api/ares/')||req.url.startsWith('/api/employer-profiles'))&&!isLoopback(req))
      return reply.code(403).send({success:false,error:'This development API is restricted to localhost.'});
  });
  app.get<{Querystring:{q?:string}}>('/api/ares/search',async(req,reply)=>{
    const q=field(req.query.q,120);
    if(q.length<3)return reply.code(400).send({success:false,error:'Введите минимум три символа названия или восемь цифр IČO.'});
    try{
      if(/^\d+$/.test(q)){
        if(!ICO_RE.test(q))return reply.code(400).send({success:false,error:'IČO должен содержать ровно 8 цифр.'});
        const company=await detail(q);return reply.header('Cache-Control','no-store').send({success:true,total:1,results:[company]});
      }
      const raw=obj(await aresFetch('/ekonomicke-subjekty/vyhledat',{
        method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({obchodniJmeno:q,start:0,pocet:10})
      },5*60*1000));
      const list=Array.isArray(raw.ekonomickeSubjekty)?raw.ekonomickeSubjekty:[];
      const results=list.map(normalize).filter(Boolean);
      return reply.header('Cache-Control','no-store').send({success:true,total:typeof raw.pocetCelkem==='number'?raw.pocetCelkem:results.length,results});
    }catch(e){return sendError(reply,e);}
  });
  app.get<{Params:{ico:string}}>('/api/ares/company/:ico',async(req,reply)=>{
    if(!ICO_RE.test(req.params.ico))return reply.code(400).send({success:false,error:'Неверный IČO.'});
    try{return reply.header('Cache-Control','no-store').send({success:true,company:await detail(req.params.ico)});}
    catch(e){return sendError(reply,e);}
  });
  app.get('/api/employer-profiles',async(_,reply)=>{
    try{return reply.header('Cache-Control','no-store').send({success:true,companies:await readProfiles()});}
    catch(e){return sendError(reply,e);}
  });
  app.post<{Body:unknown}>('/api/employer-profiles',{bodyLimit:15000},async(req,reply)=>{
    const data=obj(req.body),ico=field(data.ico,100);
    if(!ICO_RE.test(ico))return reply.code(400).send({success:false,error:'Нужно выбрать компанию по корректному IČO.'});
    const representativeName=field(data.representativeName,150),representativeTitle=field(data.representativeTitle,150);
    // Server re-fetches official data: callers cannot inject arbitrary company name or address.
    try{
      const official=await detail(ico),checkedAt=new Date().toISOString();
      const profile=await serialized(async()=>{
        const list=await readProfiles();const found=list.findIndex(x=>x.ico===ico);
        if(found<0&&list.length>=100)throw new UpstreamError(409,'Лимит 100 профилей компаний.');
        const current=found>=0?list[found]:null;
        const saved:Company={...official,source:'ARES',checkedAt,
          representativeName:representativeName||official.representativeName,
          representativeTitle:representativeTitle||official.representativeTitle,
          savedAt:current?.savedAt??checkedAt,updatedAt:checkedAt};
        if(found<0)list.push(saved);else list[found]=saved;
        await writeProfiles(list);return saved;
      });
      return reply.header('Cache-Control','no-store').send({success:true,company:profile});
    }catch(e){return sendError(reply,e);}
  });
}
