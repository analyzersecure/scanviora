/**
 * DOC SCAN: seven-day recycle bin for unsigned LEGACY contracts only.
 * No PostgreSQL migrations. Stored contract stays untouched until expiry.
 * Loopback-only development API, not production authorization.
 */
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { db } from '../../src/prisma/db';

const RETENTION_MS = 7 * 24 * 60 * 60 * 1000;
const ELIGIBLE = new Set(['draft', 'generated', 'pending_signature']);
type State = 'active' | 'blocked' | 'purging';
type DeletedContract = {
  contractId: string;
  personId: string;
  contractType: string;
  statusAtRemoval: string;
  deletedAt: string;
  expiresAt: string;
  state: State;
};
const removed = new Map<string, DeletedContract>();
let mutex: Promise<unknown> = Promise.resolve();
function serialized<T>(fn: () => Promise<T>): Promise<T> {
  const next = mutex.then(fn,fn);
  mutex = next.catch(() => {});
  return next;
}
function loopback(request: FastifyRequest) {
  return ['127.0.0.1', '::1'].includes(request.ip.replace(/^::ffff:/, ''));
}
function validId(value: string) { return /^[a-zA-Z0-9_-]{8,128}$/.test(value); }
function notFound(error: unknown) { return (error as NodeJS.ErrnoException)?.code === 'ENOENT'; }
let forgetCascade: ((personId: string) => Promise<void>) | null = null;
export async function forgetLegacyContractTrashAfterCascade(personId: string): Promise<void> {
  if (!forgetCascade) throw new Error('Legacy contract trash manager is not initialized');
  await forgetCascade(personId);
}
export function isLegacyContractTrashed(id: string | null | undefined) {
  return Boolean(id && removed.has(id));
}
function publicItem(item: DeletedContract) {
  return { ...item, canRestore: item.state !== 'purging' && Date.now() < Date.parse(item.expiresAt) };
}
export async function registerLegacyContractTrashRoutes(app: FastifyInstance, storageRoot: string) {
  const dir = path.join(storageRoot, 'contract-trash');
  const index = path.join(dir, 'index.json');
  await mkdir(dir, {recursive:true, mode:0o700});
  try {
    const payload:unknown = JSON.parse(await readFile(index,'utf8'));
    if (!Array.isArray(payload)) throw new Error('Damaged contract-trash index; refusing to start');
    for(const v of payload) {
      const e = v as DeletedContract;
      if (!e || !validId(e.contractId) || !validId(e.personId) ||
          !Number.isFinite(Date.parse(e.expiresAt)) ||
          !['active','blocked','purging'].includes(e.state))
        throw new Error('Damaged contract-trash entry; refusing to start');
      removed.set(e.contractId,e);
    }
  } catch(err) { if(!notFound(err)) throw err; }

  async function save() {
    const temp = path.join(dir, randomUUID()+'.tmp');
    await writeFile(temp,JSON.stringify([...removed.values()],null,2),
      {encoding:'utf8',mode:0o600,flag:'wx'});
    await rename(temp,index);
  }
  forgetCascade = (personId: string) => serialized(async()=> {
    const old = [...removed.values()].filter(e=>e.personId===personId);
    if(!old.length) return;
    for(const e of old) removed.delete(e.contractId);
    try { await save(); } catch(err) { for(const e of old) removed.set(e.contractId,e); throw err; }
  });

  async function purgeExpired() {
    await serialized(async()=> {
      for(const e of [...removed.values()]) {
        if (e.state !== 'purging' && Date.now() < Date.parse(e.expiresAt)) continue;
        try {
          const contract = await db.orm.public.Contract.where({id:e.contractId}).first();
          if (contract) {
            // Recheck actual row each time: never delete a signed/archived/printed
            // or a newly modified contract just because it was once a draft.
            if (contract.personId !== e.personId ||
                !ELIGIBLE.has(contract.status) || contract.outputFilePath ||
                contract.status !== e.statusAtRemoval) {
              e.state='blocked'; await save();
              app.log.warn({contractId:e.contractId},'Contract trash purge blocked due to changed/retained contract');
              continue;
            }
            e.state='purging'; await save();
            await db.transaction(async(tx)=>{
              const current = await tx.orm.public.Contract.where({id:e.contractId}).first();
              if (!current) return;
              if (current.personId !== e.personId || current.status !== e.statusAtRemoval ||
                  !ELIGIBLE.has(current.status) || current.outputFilePath)
                throw new Error('Contract changed during cleanup');
              await tx.orm.public.Contract.where({id:e.contractId}).delete();
            });
          }
          removed.delete(e.contractId);
          await save();
        } catch(err) {
          app.log.error({err,contractId:e.contractId},'Contract cleanup failed; will retry');
          // Keep tombstone, so entry is not accidentally visible after failure.
        }
      }
    });
  }

  app.get('/api/legacy-contract-trash',async(req,reply)=>{
    if(!loopback(req)) return reply.code(403).send({success:false,error:'Local only'});
    const {personId} = req.query as {personId?:string};
    if(!personId || !validId(personId)) return reply.code(400).send({success:false,error:'Missing personId'});
    const entries = [...removed.values()].filter(x=>x.personId===personId)
      .sort((a,b)=>b.deletedAt.localeCompare(a.deletedAt)).map(publicItem);
    return reply.header('Cache-Control','no-store').send({success:true,entries});
  });

  app.post<{Params:{contractId:string};Body:{confirmation?:string}}>(
    '/api/legacy-contract-trash/:contractId', {bodyLimit:2048}, async(req,reply)=>{
      if(!loopback(req)) return reply.code(403).send({success:false,error:'Local only'});
      if(!validId(req.params.contractId) || req.body?.confirmation!=='УДАЛИТЬ')
        return reply.code(400).send({success:false,error:'Введите УДАЛИТЬ для подтверждения'});
      return serialized(async()=>{
        const id=req.params.contractId;
        if(removed.has(id)) return reply.code(409).send({success:false,error:'Договор уже в корзине'});
        const c=await db.orm.public.Contract.where({id}).first();
        if(!c) return reply.code(404).send({success:false,error:'Договор не найден'});
        if(!ELIGIBLE.has(c.status) || Boolean(c.outputFilePath))
          return reply.code(409).send({success:false,error:'Этот договор нельзя удалить: возможно, он распечатан, подписан или архивирован'});
        const date=Date.now();
        const e:DeletedContract={contractId:id,personId:c.personId,contractType:c.contractType,
          statusAtRemoval:c.status,deletedAt:new Date(date).toISOString(),
          expiresAt:new Date(date+RETENTION_MS).toISOString(),state:'active'};
        removed.set(id,e);
        try { await save(); } catch(err) { removed.delete(id); throw err; }
        return reply.code(201).send({success:true,entry:publicItem(e)});
      });
    }
  );

  app.post<{Params:{contractId:string};Body:{confirmation?:string}}>(
    '/api/legacy-contract-trash/:contractId/restore', {bodyLimit:2048}, async(req,reply)=>{
      if(!loopback(req)) return reply.code(403).send({success:false,error:'Local only'});
      if(req.body?.confirmation!=='ВОССТАНОВИТЬ')
        return reply.code(400).send({success:false,error:'Требуется подтверждение ВОССТАНОВИТЬ'});
      return serialized(async()=>{
        const e=removed.get(req.params.contractId);
        if(!e) return reply.code(404).send({success:false,error:'Договор не находится в корзине'});
        if(e.state==='purging' || Date.now()>=Date.parse(e.expiresAt))
          return reply.code(410).send({success:false,error:'Срок восстановления истёк'});
        const c=await db.orm.public.Contract.where({id:e.contractId}).first();
        if(!c || c.personId!==e.personId)
          return reply.code(410).send({success:false,error:'Исходный договор больше не существует'});
        removed.delete(e.contractId);
        try { await save(); } catch(err) { removed.set(e.contractId,e); throw err; }
        return reply.send({success:true,contractId:e.contractId});
      });
    }
  );

  const timer=setInterval(()=>void purgeExpired(),60*60*1000);
  timer.unref();
  app.addHook('onClose',async()=>clearInterval(timer));
  await purgeExpired();
}
