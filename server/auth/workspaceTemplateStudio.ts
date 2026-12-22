import type { FastifyInstance, FastifyRequest } from 'fastify';
import { fromNodeHeaders } from 'better-auth/node';
import { Pool } from 'pg';
import { auth } from './auth';
import { randomUUID } from 'node:crypto';
import { mkdir, readdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const pool = new Pool({ connectionString: process.env.DATABASE_URL, options: '-c search_path=auth', max: 4 });
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'storage', 'workspaces');
const MAX_COUNT = 100;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const FIELDS = ["employerName", "employerAddress", "employerIco", "representativeName", "representativeTitle", "workDescription", "workLocation", "startDate", "endDate", "indefinite", "rewardAmount", "rewardWords", "hoursPerMonth", "payDay", "signCity", "terminationDays", "probationMonths", "isManager"] as const;
const PERSONAL_KEYS = ["firstName", "lastName", "middleName", "birthDate", "employeeAddress", "rodneCis", "employeeFullName", "signDate"];
type DraftData = { type: "DPP" | "CUSTOM_DPP" | "HPP"; name: string; company: Record<string, string>; defaults: Record<string, string | boolean>; legalEdits: Record<string, string>; addedClauses: Array<{ id: string; page: number; content: string }>; };
type Revision = DraftData & { version: number; createdAt: string; status: "draft_requires_legal_review" };
type Template = { id: string; createdAt: string; revisions: Revision[] };
async function principal(req: FastifyRequest): Promise<string | null> {
  const s = await auth.api.getSession({ headers: fromNodeHeaders(req.headers), query: { disableCookieCache: true } });
  if (!s?.session || !s.user?.id || (process.env.SCANVIORA_REQUIRE_EMAIL_VERIFICATION === '1' && s.user.emailVerified !== true)) return null;
  const q = await pool.query('SELECT wm."workspaceId", wm.role FROM auth.workspace_member wm JOIN auth.workspace w ON w.id=wm."workspaceId" WHERE wm."userId"=$1 LIMIT 2', [s.user.id]);
  if (q.rowCount !== 1 || q.rows[0].role !== 'owner' || !UUID.test(q.rows[0].workspaceId)) return null;
  return q.rows[0].workspaceId as string;
}
function trustedOrigin(v: unknown) {
  return typeof v === 'string' && (process.env.SCANVIORA_AUTH_TRUSTED_ORIGINS || 'http://127.0.0.1:5173').split(',').map(x => x.trim()).includes(v);
}
function root(ws: string) { return path.join(ROOT, ws, 'contract-templates'); }
function trash(ws: string) { return path.join(root(ws), '.trash'); }
function templatePath(ws: string, id: string, deleted = false) { return path.join(deleted ? trash(ws) : root(ws), id + '.json'); }
function isId(v: string) { return UUID.test(v); }
function summary(t: Template) { const last=t.revisions.at(-1)!; return {id:t.id,name:last.name,version:last.version,status:last.status,createdAt:t.createdAt,updatedAt:last.createdAt,type:last.type ?? 'DPP'}; }
function plainObj(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}
function cleanDraft(input: unknown): DraftData {
  const raw = plainObj(input);
  const type = raw.type === "HPP" ? "HPP" : raw.type === "CUSTOM_DPP" ? "CUSTOM_DPP" : "DPP";
  const name = typeof raw.name === "string" ? raw.name.trim().slice(0, 120) : "";
  if (!name || name.length < 2) throw new Error("Template name must contain at least 2 characters.");
  const source = plainObj(raw.values);
  const company: Record<string,string> = {};
  const defaults: Record<string,string|boolean> = {};
  for (const key of FIELDS) {
    const v = source[key];
    if (v === undefined) continue;
    if (typeof v !== "string" && typeof v !== "number" && typeof v !== "boolean") throw new Error(`Invalid field ${key}`);
    const normalized = typeof v === "boolean" ? v : String(v).slice(0, 600);
    (key.startsWith("employer") || key.startsWith("representative") ? company : defaults)[key] = normalized as never;
  }
  const legalRaw = plainObj(raw.legalEdits);
  if (Object.keys(legalRaw).length > 180) throw new Error("Too many edited legal blocks.");
  const legalEdits: Record<string,string> = {};
  for (const [key,value] of Object.entries(legalRaw)) {
    if (!/^p[1-4]_\d{1,3}$/.test(key) || typeof value !== "string" || value.length > 10000) throw new Error("Invalid legal block.");
    legalEdits[key] = value;
  }
  const additions = raw.addedClauses;
  if (additions !== undefined && (!Array.isArray(additions) || additions.length > 40)) throw new Error("Too many extra clauses.");
  const addedClauses: DraftData["addedClauses"] = [];
  for (const c of (additions ?? []) as unknown[]) {
    const x = plainObj(c);
    if (typeof x.id !== "string" || !/^add_[a-zA-Z0-9_-]{6,48}$/.test(x.id) ||
        !Number.isInteger(x.page) || (x.page as number) < 1 || (x.page as number) > 4 ||
        typeof x.content !== "string" || x.content.length > 2000) throw new Error("Invalid extra clause.");
    addedClauses.push({id:x.id,page:x.page as number,content:x.content});
  }
  const serialized = JSON.stringify({type,name,company,defaults,legalEdits,addedClauses});
  if (serialized.length > 150000 || PERSONAL_KEYS.some(k => Object.hasOwn(source,k))) throw new Error("Templates cannot contain employee personal data.");
  return {type,name,company,defaults,legalEdits,addedClauses};
}

async function readTemplate(ws: string, id: string, deleted = false): Promise<Template | null> {
  if (!isId(id)) return null;
  try {
    const value = JSON.parse(await readFile(templatePath(ws,id,deleted), 'utf8')) as Template;
    if (!value || value.id !== id || !Array.isArray(value.revisions) || value.revisions.length < 1) return null;
    return value;
  } catch (e) { if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null; throw e; }
}
async function catalog(ws: string, deleted = false) {
  const folder = deleted ? trash(ws) : root(ws);
  await mkdir(folder,{recursive:true,mode:0o700});
  const files = (await readdir(folder)).filter(n=>/^[0-9a-f-]{36}\.json$/.test(n)).slice(0,MAX_COUNT);
  const items = [] as ReturnType<typeof summary>[];
  for (const f of files) { const value=await readTemplate(ws,f.slice(0,-5),deleted); if(value) items.push(summary(value)); }
  return items.sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt));
}
async function writeAtomic(ws: string, t: Template) {
  const dir=root(ws); await mkdir(dir,{recursive:true,mode:0o700});
  const target=templatePath(ws,t.id),temp=path.join(dir,'.'+randomUUID()+'.tmp');
  await writeFile(temp,JSON.stringify(t,null,2),{encoding:'utf8',flag:'wx',mode:0o600});
  await rename(temp,target);
}
const locks = new Map<string,Promise<unknown>>();
async function serial<T>(ws: string, action: () => Promise<T>): Promise<T> {
  const next = (locks.get(ws)||Promise.resolve()).then(action,action);
  locks.set(ws,next.catch(()=>{})); return next;
}
export function registerWorkspaceTemplateRoutes(app:FastifyInstance):void {
  const prefix='/api/workspace/contract-templates';
  async function tenant(req:FastifyRequest, reply:any, mutation=false):Promise<string|null>{
    reply.header('Cache-Control','no-store');
    if(mutation && !trustedOrigin(req.headers.origin)){reply.code(403).send({success:false,code:'ORIGIN_DENIED'});return null;}
    try { const ws=await principal(req); if(ws)return ws;reply.code(401).send({success:false,code:'UNAUTHENTICATED'});return null; }
    catch {reply.code(503).send({success:false,code:'WORKSPACE_UNAVAILABLE'});return null;}
  }
  app.get(prefix,async(req,reply)=>{const ws=await tenant(req,reply);if(!ws)return;try{return {success:true,templates:await catalog(ws)};}catch{return reply.code(503).send({success:false,error:'Template catalog unavailable'});}});
  app.get(prefix+'/trash',async(req,reply)=>{const ws=await tenant(req,reply);if(!ws)return;try{return {success:true,templates:await catalog(ws,true)};}catch{return reply.code(503).send({success:false,error:'Template trash unavailable'});}});
  app.get<{Params:{id:string}}>(prefix+'/:id',async(req,reply)=>{const ws=await tenant(req,reply);if(!ws)return;const t=await readTemplate(ws,req.params.id);if(!t)return reply.code(404).send({success:false,error:'Template not found'});return {success:true,template:{...summary(t),revision:t.revisions.at(-1)}};});
  app.post<{Body:unknown}>(prefix,{bodyLimit:170000},async(req,reply)=>{
    const ws=await tenant(req,reply,true);if(!ws)return;
    try{const data=cleanDraft(req.body); const t=await serial(ws,async()=>{if((await catalog(ws)).length>=MAX_COUNT)throw Error('Template capacity reached');const now=new Date().toISOString();const value:Template={id:randomUUID(),createdAt:now,revisions:[{...data,version:1,createdAt:now,status:'draft_requires_legal_review'}]};await writeAtomic(ws,value);return value;});return reply.code(201).send({success:true,template:{...summary(t),revision:t.revisions.at(-1)}});}
    catch(e){return reply.code(400).send({success:false,error:(e as Error).message});}
  });
  app.post<{Params:{id:string};Body:unknown}>(prefix+'/:id/revisions',{bodyLimit:170000},async(req,reply)=>{
    const ws=await tenant(req,reply,true);if(!ws)return;
    try{const raw=plainObj(req.body),data=cleanDraft(req.body);const t=await serial(ws,async()=>{const value=await readTemplate(ws,req.params.id);if(!value)throw Error('Template not found');const curr=value.revisions.at(-1)!.version;if(!Number.isInteger(raw.baseVersion)||raw.baseVersion!==curr)throw Error('Version conflict');if(value.revisions.length>=100)throw Error('Maximum revisions reached');value.revisions.push({...data,version:curr+1,createdAt:new Date().toISOString(),status:'draft_requires_legal_review'});await writeAtomic(ws,value);return value;});return {success:true,template:{...summary(t),revision:t.revisions.at(-1)}};}
    catch(e){return reply.code(409).send({success:false,error:(e as Error).message});}
  });
  app.delete<{Params:{id:string};Body:unknown}>(prefix+'/:id',async(req,reply)=>{
    const ws=await tenant(req,reply,true);if(!ws)return;const body=plainObj(req.body);
    if(body.confirmation!=='УДАЛИТЬ'||typeof body.expectedName!=='string')return reply.code(400).send({success:false,error:'Confirmation required'});
    try{const status=await serial(ws,async()=>{const t=await readTemplate(ws,req.params.id);if(!t)return 'missing';if(t.revisions.at(-1)?.name!==body.expectedName)return 'changed';await mkdir(trash(ws),{recursive:true,mode:0o700});if(await readTemplate(ws,req.params.id,true))return 'conflict';await rename(templatePath(ws,t.id),templatePath(ws,t.id,true));return 'ok';});if(status!=='ok')return reply.code(status==='missing'?404:409).send({success:false,error:status});return {success:true,trashedId:req.params.id};}
    catch{return reply.code(503).send({success:false,error:'Move to trash failed'});}
  });
  app.post<{Params:{id:string}}>(prefix+'/:id/restore',async(req,reply)=>{
    const ws=await tenant(req,reply,true);if(!ws)return;
    try{const status=await serial(ws,async()=>{const t=await readTemplate(ws,req.params.id,true);if(!t)return 'missing';if(await readTemplate(ws,req.params.id))return 'conflict';await rename(templatePath(ws,t.id,true),templatePath(ws,t.id));return 'ok';});if(status!=='ok')return reply.code(status==='missing'?404:409).send({success:false,error:status});return {success:true,restoredId:req.params.id};}
    catch{return reply.code(503).send({success:false,error:'Restore failed'});}
  });
}
