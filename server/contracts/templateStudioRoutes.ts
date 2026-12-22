/** DOC SCAN Contract Template Studio V1 — loopback-only, append-only local template versions.
 * This is a DEVELOPMENT storage adapter; enable server authentication/RBAC before network deployment.
 * No employee personal data are permitted in saved templates.
 */
import type { FastifyInstance, FastifyRequest } from "fastify";
import { randomUUID } from "node:crypto";
import { mkdir, readdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const STORE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../storage/contract-templates");
const TRASH = path.join(STORE, ".trash");
const MAX_COUNT = 100;
const FIELDS = ["employerName", "employerAddress", "employerIco", "representativeName", "representativeTitle", "workDescription", "workLocation", "startDate", "endDate", "indefinite", "rewardAmount", "rewardWords", "hoursPerMonth", "payDay", "signCity", "terminationDays", "probationMonths", "isManager"] as const;
const PERSONAL_KEYS = ["firstName", "lastName", "middleName", "birthDate", "employeeAddress", "rodneCis", "employeeFullName", "signDate"];
type DraftData = { type: "DPP" | "CUSTOM_DPP" | "HPP"; name: string; company: Record<string, string>; defaults: Record<string, string | boolean>; legalEdits: Record<string, string>; addedClauses: Array<{ id: string; page: number; content: string }>; };
type Revision = DraftData & { version: number; createdAt: string; status: "draft_requires_legal_review" };
type Template = { id: string; createdAt: string; revisions: Revision[] };

function isLocal(request: FastifyRequest): boolean {
  const ip = request.ip.replace(/^::ffff:/, "");
  return ip === "127.0.0.1" || ip === "::1";
}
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
async function readTemplate(id: string): Promise<Template | null> {
  if (!/^[0-9a-f-]{36}$/.test(id)) return null;
  try { return JSON.parse(await readFile(path.join(STORE, `${id}.json`), "utf8")) as Template; }
  catch (err) { if ((err as NodeJS.ErrnoException).code === "ENOENT") return null; throw err; }
}
async function readTrashedTemplate(id: string): Promise<Template | null> {
  if (!/^[0-9a-f-]{36}$/.test(id)) return null;
  try { return JSON.parse(await readFile(path.join(TRASH, `${id}.json`), "utf8")) as Template; }
  catch (err) { if ((err as NodeJS.ErrnoException).code === "ENOENT") return null; throw err; }
}
async function writeAtomic(t: Template) {
  await mkdir(STORE, {recursive:true});
  const dest = path.join(STORE, `${t.id}.json`), tmp = `${dest}.${randomUUID()}.tmp`;
  await writeFile(tmp, JSON.stringify(t,null,2), {encoding:"utf8",flag:"wx",mode:0o600});
  await rename(tmp,dest);
}
let sequence: Promise<unknown> = Promise.resolve();
function serial<T>(operation: () => Promise<T>): Promise<T> {
  const next = sequence.then(operation,operation);
  sequence = next.catch(() => {});
  return next;
}
export async function registerContractTemplateStudioRoutes(app: FastifyInstance): Promise<void> {
  app.addHook("onRequest", async (request, reply) => {
    if (request.url.startsWith("/api/contract-template-studio") && !isLocal(request)) {
      return reply.code(403).send({success:false,error:"Template Studio is available only through loopback in development."});
    }
  });
  app.get("/api/contract-template-studio", async (_,reply) => {
    await mkdir(STORE,{recursive:true});
    const files = (await readdir(STORE)).filter(f=>/^[0-9a-f-]{36}\.json$/.test(f)).slice(0,MAX_COUNT);
    const templates: Array<ReturnType<typeof summary>> = [];
    for (const file of files) { const t = await readTemplate(file.slice(0,-5)); if (t?.revisions.length) templates.push(summary(t)); }
    templates.sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt));
    return reply.header("Cache-Control","no-store").send({success:true,templates});
  });
  // Trash is a reversible file move, never deletion of PostgreSQL contracts or scans.
  app.get("/api/contract-template-studio/trash", async (_, reply) => {
    await mkdir(TRASH, {recursive:true});
    const files = (await readdir(TRASH)).filter(f=>/^[0-9a-f-]{36}\.json$/.test(f));
    const templates: Array<ReturnType<typeof summary>> = [];
    for (const file of files) {
      const t = await readTrashedTemplate(file.slice(0,-5));
      if (t?.revisions.length) templates.push(summary(t));
    }
    templates.sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt));
    return reply.header("Cache-Control","no-store").send({success:true,templates});
  });
  app.delete<{Params:{id:string};Body:unknown}>("/api/contract-template-studio/:id", async(req,reply)=>{
    const body=plainObj(req.body);
    if (body.confirmation !== "УДАЛИТЬ" || typeof body.expectedName !== "string") {
      return reply.code(400).send({success:false,error:"Confirm deletion by typing УДАЛИТЬ."});
    }
    try {
      const result=await serial(async()=>{
        const t=await readTemplate(req.params.id);
        if (!t) return "missing" as const;
        if (t.revisions.at(-1)?.name !== body.expectedName) return "changed" as const;
        await mkdir(TRASH,{recursive:true});
        if (await readTrashedTemplate(req.params.id)) return "conflict" as const;
        await rename(path.join(STORE, `${t.id}.json`),path.join(TRASH, `${t.id}.json`));
        return "ok" as const;
      });
      if (result==="missing") return reply.code(404).send({success:false,error:"Template not found."});
      if (result==="changed") return reply.code(409).send({success:false,error:"Template name has changed. Refresh the catalog first."});
      if (result==="conflict") return reply.code(409).send({success:false,error:"This template is already in Trash."});
      return reply.header("Cache-Control","no-store").send({success:true,trashedId:req.params.id});
    } catch(err) { return reply.code(500).send({success:false,error:"Unable to move template to Trash: "+(err as Error).message}); }
  });
  app.post<{Params:{id:string}}>("/api/contract-template-studio/:id/restore", async(req,reply)=>{
    try {
      const result=await serial(async()=>{
        const t=await readTrashedTemplate(req.params.id);
        if (!t) return "missing" as const;
        if (await readTemplate(req.params.id)) return "conflict" as const;
        await rename(path.join(TRASH, `${t.id}.json`),path.join(STORE, `${t.id}.json`));
        return "ok" as const;
      });
      if (result==="missing") return reply.code(404).send({success:false,error:"Template not found in Trash."});
      if (result==="conflict") return reply.code(409).send({success:false,error:"An active template with this ID already exists."});
      return reply.header("Cache-Control","no-store").send({success:true,restoredId:req.params.id});
    } catch(err) { return reply.code(500).send({success:false,error:"Unable to restore template: "+(err as Error).message}); }
  });
  app.get<{Params:{id:string}}>("/api/contract-template-studio/:id",async(req,reply)=>{
    const t=await readTemplate(req.params.id);
    if (!t) return reply.code(404).send({success:false,error:"Template not found"});
    return reply.header("Cache-Control","no-store").send({success:true,template:{...summary(t),revision:t.revisions.at(-1)}});
  });
  app.post<{Body:unknown}>("/api/contract-template-studio",{bodyLimit:170000},async(req,reply)=>{
    try { const data=cleanDraft(req.body);
      const template=await serial(async()=>{
        await mkdir(STORE,{recursive:true});
        if ((await readdir(STORE)).filter(f=>f.endsWith(".json")).length>=MAX_COUNT) throw new Error("Template capacity reached (100).");
        const now=new Date().toISOString();
        const t:Template={id:randomUUID(),createdAt:now,revisions:[{...data,version:1,createdAt:now,status:"draft_requires_legal_review"}]};
        await writeAtomic(t); return t;
      });
      return reply.code(201).send({success:true,template:{...summary(template),revision:template.revisions.at(-1)}});
    }catch(err){return reply.code(400).send({success:false,error:(err as Error).message});}
  });
  app.post<{Params:{id:string};Body:unknown}>("/api/contract-template-studio/:id/revisions",{bodyLimit:170000},async(req,reply)=>{
    try { const raw=plainObj(req.body), data=cleanDraft(req.body);
      const template=await serial(async()=>{
        const t=await readTemplate(req.params.id);
        if (!t) throw new Error("Template not found.");
        const current=t.revisions.at(-1)!.version;
        if (!Number.isInteger(raw.baseVersion)||raw.baseVersion!==current) throw new Error(`Version conflict; current version is ${current}. Refresh first.`);
        t.revisions.push({...data,version:current+1,createdAt:new Date().toISOString(),status:"draft_requires_legal_review"});
        if (t.revisions.length>100) throw new Error("Maximum versions reached (100).");
        await writeAtomic(t);return t;
      });
      return reply.send({success:true,template:{...summary(template),revision:template.revisions.at(-1)}});
    }catch(err){return reply.code(409).send({success:false,error:(err as Error).message});}
  });
}
function summary(t:Template){const last=t.revisions.at(-1)!;return {id:t.id,name:last.name,version:last.version,status:last.status,createdAt:t.createdAt,updatedAt:last.createdAt,type:last.type ?? "DPP"};}
