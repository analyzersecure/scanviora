/**
 * DOC SCAN / Local developer workspace / controlled, irreversible person purge.
 * This is NOT a production RBAC replacement. Requires loopback, trusted Origin,
 * an independently configured .env admin key, time-limited settings enablement,
 * exact person ID and confirmation phrase. Disabled on every backend restart.
 *
 * Deletes PostgreSQL Person with ON DELETE CASCADE links, person-owned local scan
 * archive / scan-ID files, uniquely-owned OCR cache and managed local contract PDFs.
 * External exports, backups, Drive files, operating system snapshots, and arbitrary
 * external paths are outside its scope. Journal stores only IDs and file locations.
 * A durable pending job makes cleanup retryable after a crash.
 */
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { createHash, randomUUID, timingSafeEqual } from 'node:crypto';
import { lstat, mkdir, readFile, readdir, rename, rm, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { db } from '../../src/prisma/db';
import { forgetPersonTrashAfterCascade } from '../trash/personTrash';
import { forgetLegacyContractTrashAfterCascade } from '../trash/legacyContractTrash';

const ENABLE_FOR_MS = 15 * 60_000;
const PHRASE = 'УДАЛИТЬ ВСЁ НАВСЕГДА';
const NAME = /^[a-zA-Z0-9_-]{8,128}$/;
let enabledUntil = 0;
let exclusiveQueue: Promise<unknown> = Promise.resolve();
const processing = new Set<string>();

function serialize<T>(fn: () => Promise<T>): Promise<T> {
  const task = exclusiveQueue.then(fn,fn);
  exclusiveQueue = task.catch(() => undefined);
  return task;
}
export function isPersonCascadePurging(id?: string | null): boolean {
  return Boolean(id && processing.has(id));
}
function adminKey(): string | null {
  const key = process.env.DOC_SCAN_PURGE_ADMIN_KEY;
  return key && key.length >= 20 ? key : null;
}
function checkKey(provided: unknown): boolean {
  const expected = adminKey();
  if (!expected || typeof provided !== 'string') return false;
  const a = Buffer.from(provided), b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a,b);
}
function local(req: FastifyRequest): boolean {
  const ip = req.ip.replace(/^::ffff:/,'');
  if (ip !== '127.0.0.1' && ip !== '::1') return false;
  const origin = req.headers.origin;
  return !origin || ['http://127.0.0.1:5173','http://localhost:5173'].includes(origin);
}
function isInside(parent: string, candidate: string): boolean {
  const rel = path.relative(path.resolve(parent),path.resolve(candidate));
  return rel !== '' && rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel);
}
function safeSegment(text: string): string {
  return text.replace(/[^a-zA-Z0-9._-]/g,'_').slice(0,180);
}
function hash(text: string): string { return createHash('sha256').update(text).digest('hex'); }
function missing(err: unknown) { return (err as NodeJS.ErrnoException)?.code === 'ENOENT'; }
async function unlinkIfPresent(file: string) {
  try { await unlink(file); } catch(err) { if (!missing(err)) throw err; }
}

type CacheSource = { name: string; mimeType: string | null };
type PurgeJob = {
  id: string; personId: string; createdAt: string;
  scanIds: string[]; sources: CacheSource[];
  managedOutputs: string[]; skippedOutputCount: number;
  // Workspace-scoped files are stored under workspaces/<workspaceId>.
  // Optional for backwards compatibility with pending journals created by older builds.
  workspaceId?: string; contractIds?: string[];
};

export async function registerCascadeDeletionRoutes(app: FastifyInstance, storageRoot: string) {
  const base = path.resolve(storageRoot);
  const queueDir = path.join(base,'cascade-purge-pending');
  await mkdir(queueDir,{recursive:true,mode:0o700});
  const jobPath = (id: string) => path.join(queueDir,`job_${hash(id)}.json`);
  const writeJob = async(job: PurgeJob) => {
    const dest = jobPath(job.personId);
    const temp = path.join(queueDir,`${randomUUID()}.tmp`);
    await writeFile(temp,JSON.stringify(job,null,2),{mode:0o600,flag:'wx'});
    await rename(temp,dest);
  };
  async function jobFor(personId: string): Promise<PurgeJob | null> {
    try {
      const job = JSON.parse(await readFile(jobPath(personId),'utf8')) as PurgeJob;
      if (job.personId !== personId || !NAME.test(job.personId) ||
          !Array.isArray(job.scanIds) || !Array.isArray(job.sources) ||
          !Array.isArray(job.managedOutputs) ||
          !job.scanIds.every(value => typeof value === 'string' && NAME.test(value)) ||
          (job.workspaceId !== undefined && (typeof job.workspaceId !== 'string' || !NAME.test(job.workspaceId))) ||
          (job.contractIds !== undefined && (!Array.isArray(job.contractIds) ||
            !job.contractIds.every(value => typeof value === 'string' && NAME.test(value))))) {
        throw new Error('Invalid pending purge journal');
      }
      return job;
    } catch(err) { if(missing(err)) return null; throw err; }
  }
  async function collectJob(personId: string): Promise<PurgeJob | null> {
    const p = await db.orm.public.Person.where({id:personId}).first();
    if(!p) return null;
    const workspaceId = String((p as { workspaceId?: unknown }).workspaceId ?? '');
    if(!NAME.test(workspaceId)) throw new Error('Invalid person workspace id');
    const [scans,contracts] = await Promise.all([
      db.orm.public.Scan.where({personId}).all(),
      db.orm.public.Contract.where({personId}).all(),
    ]);
    const contractIds = contracts.map(item => String(item.id));
    if(!contractIds.every(id => NAME.test(id))) throw new Error('Invalid contract id');
    const managedOutputs: string[] = [];
    let skippedOutputCount = 0;
    for(const item of contracts) {
      if(!item.outputFilePath) continue;
      const candidate = path.isAbsolute(item.outputFilePath)
        ? path.resolve(item.outputFilePath)
        : path.resolve(base,item.outputFilePath);
      // Only delete owned PDF outputs within DOC SCAN's managed server/storage.
      // Never unlink arbitrary paths supplied by old database records.
      if(isInside(base,candidate) && /\.pdf$/i.test(candidate)) managedOutputs.push(candidate);
      else skippedOutputCount++;
    }
    return {
      id:randomUUID(),personId,createdAt:new Date().toISOString(),
      scanIds:scans.map(s=>s.id),
      sources:scans.map(s=>({name:s.originalFileName,mimeType:s.mimeType ?? null})),
      managedOutputs:[...new Set(managedOutputs)],skippedOutputCount,
      workspaceId,contractIds,
    };
  }
  async function removeOwnedDirectory(parent: string, candidate: string) {
    if(!isInside(parent,candidate)) throw new Error('Unsafe owned directory');
    let metadata;
    try { metadata=await lstat(candidate); }
    catch(err) { if(missing(err)) return; throw err; }
    if(metadata.isSymbolicLink() || !metadata.isDirectory()) {
      await unlink(candidate);
      return;
    }
    await rm(candidate,{recursive:true,force:true});
  }
  async function cleanupFiles(job: PurgeJob) {
    const archiveRoot = path.join(base,'archive');
    const personFolder = path.join(archiveRoot,safeSegment(job.personId));
    if(isInside(archiveRoot,personFolder)) await rm(personFolder,{recursive:true,force:true});
    const scanDir = path.join(base,'scans');
    for(const id of job.scanIds) {
      if(!NAME.test(id)) throw new Error('Invalid scan id in purge journal');
      for(const suffix of ['.jpg','.jpeg','.png','.webp']) {
        await unlinkIfPresent(path.join(scanDir,`${id}${suffix}`));
      }
    }
    if(job.workspaceId) {
      const workspaceRoot = path.join(base,'workspaces',job.workspaceId);
      const workspaceScanDir = path.join(workspaceRoot,'scans');
      for(const id of job.scanIds) {
        for(const suffix of ['.jpg','.jpeg','.png','.webp']) {
          await unlinkIfPresent(path.join(workspaceScanDir,`${id}${suffix}`));
        }
      }
      for(const id of job.contractIds ?? []) {
        await removeOwnedDirectory(path.join(workspaceRoot,'contracts'),path.join(workspaceRoot,'contracts',id));
        await unlinkIfPresent(path.join(workspaceRoot,'remote-drafts',`${id}.json`));
        await unlinkIfPresent(path.join(workspaceRoot,'remote-drafts','.trash',`${id}.json`));
      }
    }
    const used = new Set((await db.orm.public.Scan.all()).map(s=>s.originalFileName));
    for(const source of job.sources) {
      if(!/^docscan_[a-zA-Z0-9._-]{1,185}$/i.test(source.name) || used.has(source.name)) continue;
      const idHash = hash(source.name);
      await unlinkIfPresent(path.join(base,'ocr-pending',`${idHash}.bin`));
      for(const ext of ['.jpg','.jpeg','.png','.webp']) {
        await unlinkIfPresent(path.join(base,'ocr-by-name',`${idHash}${ext}`));
      }
    }
    // A legacy output may be referenced by a different client's contract.
    // Do not delete shared local PDFs even if the path is inside storageRoot.
    const usedContractPaths = new Set((await db.orm.public.Contract.all())
      .map(c => c.outputFilePath).filter((p): p is string => Boolean(p))
      .map(p => path.isAbsolute(p) ? path.resolve(p) : path.resolve(base,p)));
    for(const file of job.managedOutputs) {
      if(!isInside(base,file) || !/\.pdf$/i.test(file))
        throw new Error('Unsafe managed output in purge journal');
      if(usedContractPaths.has(file)) {
        job.skippedOutputCount++;
        app.log.warn({personId:job.personId},'Shared PDF output was preserved during cascade purge');
        continue;
      }
      await unlinkIfPresent(file);
    }
  }
  // Ensure permanent person deletion also erases Remote Signing snapshots and sessions.
  async function cleanupRemoteSigning(personId: string) {
    const remoteRoot=path.join(base,'remote-signing');
    let folders:string[]=[];
    try{folders=await readdir(remoteRoot)}catch(err){if(missing(err))return;throw err}
    for(const id of folders){
      if(!NAME.test(id))continue;
      const folder=path.join(remoteRoot,id);
      let draft;
      try{draft=JSON.parse(await readFile(path.join(folder,'draft.json'),'utf8'))}
      catch(err){if(missing(err))continue;throw err}
      if(draft.personId!==personId)continue;
      if(!isInside(remoteRoot,folder))throw Error('Unsafe remote signing folder');
      await rm(folder,{recursive:true,force:true});
    }
  }
  async function runJob(job: PurgeJob) {
    processing.add(job.personId);
    try {
      // The job is durably recorded before this transaction is attempted.
      await db.transaction(async tx => {
        const stillThere = await tx.orm.public.Person.where({id:job.personId}).first();
        if(stillThere) await tx.orm.public.Person.where({id:job.personId}).delete();
      });
      await cleanupFiles(job);
      await cleanupRemoteSigning(job.personId);
      await forgetLegacyContractTrashAfterCascade(job.personId);
      await forgetPersonTrashAfterCascade(job.personId);
      await unlinkIfPresent(jobPath(job.personId));
      app.log.info({personId:job.personId,skippedOutputCount:job.skippedOutputCount},
        'DOC SCAN person cascade purge completed; managed local scope only');
      return { success:true, personId:job.personId, cleanupPending:false,
        unmanagedContractFiles:job.skippedOutputCount };
    } catch(err) {
      app.log.error({err,personId:job.personId},'Cascade purge incomplete; journal kept for retry');
      return {success:false,personId:job.personId,cleanupPending:true,
        error:'Удаление не завершено. Сервер повторит очистку из защищённого журнала.'};
    } finally { processing.delete(job.personId); }
  }
  async function recoverPending() {
    await serialize(async()=>{
      for(const file of await readdir(queueDir)) {
        if(!/^job_[a-f0-9]{64}\.json$/.test(file)) continue;
        try {
          const job = JSON.parse(await readFile(path.join(queueDir,file),'utf8')) as PurgeJob;
          if(!NAME.test(job.personId) || path.basename(jobPath(job.personId)) !== file)
            throw new Error('Invalid job path');
          await runJob(job);
        } catch(err) { app.log.error({err,file},'Pending purge recovery failed'); }
      }
    });
  }

  app.get('/api/admin/cascade-delete/settings',async(req,reply)=>{
    if(!local(req)) return reply.code(403).send({success:false,error:'Only local administrator'});
    return reply.header('Cache-Control','no-store').send({success:true,
      configured:Boolean(adminKey()),enabled:Date.now()<enabledUntil,
      enabledUntil:Date.now()<enabledUntil?new Date(enabledUntil).toISOString():null,
      explanation:'Only managed local workspace data. Backups, external services and exports are excluded.'});
  });
  app.post<{Body:{adminKey?:string;enabled?:boolean}}>(
    '/api/admin/cascade-delete/settings',{bodyLimit:2048},async(req,reply)=>{
      if(!local(req)) return reply.code(403).send({success:false,error:'Only local administrator'});
      if(!checkKey(req.body?.adminKey)) return reply.code(403).send({success:false,error:'Неверный административный ключ'});
      if(typeof req.body?.enabled !== 'boolean') return reply.code(400).send({success:false,error:'Invalid setting'});
      enabledUntil = req.body.enabled ? Date.now()+ENABLE_FOR_MS : 0;
      return reply.header('Cache-Control','no-store').send({success:true,
        enabled:Date.now()<enabledUntil, enabledUntil:enabledUntil?new Date(enabledUntil).toISOString():null});
    }
  );
  app.delete<{Params:{personId:string};Body:{adminKey?:string;personIdConfirmation?:string;confirmation?:string;acknowledge?:boolean}}>(
    '/api/admin/cascade-delete/person/:personId',{bodyLimit:2048},async(req,reply)=>{
      if(!local(req)) return reply.code(403).send({success:false,error:'Only local administrator'});
      if(!adminKey()) return reply.code(503).send({success:false,error:'DOC_SCAN_PURGE_ADMIN_KEY is not configured'});
      if(Date.now()>=enabledUntil) return reply.code(403).send({success:false,error:'Включите режим в Настройках (действует 15 минут)'});
      if(!checkKey(req.body?.adminKey)) return reply.code(403).send({success:false,error:'Неверный административный ключ'});
      const id = req.params.personId;
      if(!NAME.test(id) || req.body?.personIdConfirmation!==id || req.body?.confirmation!==PHRASE || req.body?.acknowledge!==true)
        return reply.code(400).send({success:false,error:'Укажите точный Person ID, фразу подтверждения и согласие'});
      return serialize(async()=>{
        if(await jobFor(id)) return reply.code(409).send({success:false,error:'Задание удаления уже создано; идёт очистка'});
        const job = await collectJob(id);
        if(!job) return reply.code(404).send({success:false,error:'Клиент не найден'});
        // Explicit one-use confirmation grants no blanket delete permission.
        await writeJob(job);
        const result = await runJob(job);
        return reply.code(result.success?200:202).header('Cache-Control','no-store').send(result);
      });
    }
  );
  const timer = setInterval(()=>{void recoverPending();},60*60_000);
  timer.unref();
  app.addHook('onClose',async()=>clearInterval(timer));
  await recoverPending();
}
