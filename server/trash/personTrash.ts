/**
 * DOC SCAN People Trash V1 (single-process localhost workspace).
 * Database rows and original scan files remain intact during the seven-day
 * restore window. No generated Prisma contract / database schema changes.
 * A person with contracts can enter the trash, but those contracts are
 * preserved under retention hold; automatic purge never deletes them.
 */
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { randomUUID, createHash } from 'node:crypto';
import { mkdir, readFile, rename, rm, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { db } from '../../src/prisma/db';

const RETENTION_MS = 7 * 24 * 60 * 60 * 1000;
const RUN_EVERY_MS = 60 * 60 * 1000;
type State = 'active' | 'blocked' | 'purging';
type TrashRecord = {
  personId: string;
  displayName: string;
  deletedAt: string;
  expiresAt: string;
  scanIds: string[];
  uniqueSourceFiles: Array<{ name: string; mimeType: string | null }>;
  documents: number;
  scans: number;
  contracts?: number; // optional for existing index.json records
  state: State;
};
const entries = new Map<string, TrashRecord>();
let queue: Promise<unknown> = Promise.resolve();
function exclusive<T>(fn: () => Promise<T>): Promise<T> {
  const result = queue.then(fn, fn);
  queue = result.catch(() => {});
  return result;
}
let forgetCascade: ((personId: string) => Promise<void>) | null = null;
export async function forgetPersonTrashAfterCascade(personId: string): Promise<void> {
  if (!forgetCascade) throw new Error('People trash manager is not initialized');
  await forgetCascade(personId);
}
export function isPersonTrashed(personId: string | null | undefined): boolean {
  return Boolean(personId && entries.has(personId));
}
function isLocal(req: FastifyRequest): boolean {
  const ip = req.ip.replace(/^::ffff:/, '');
  return ip === '127.0.0.1' || ip === '::1';
}
function isId(id: string): boolean {
  return /^[a-zA-Z0-9_-]{8,128}$/.test(id);
}
function missing(err: unknown): boolean {
  return (err as NodeJS.ErrnoException).code === 'ENOENT';
}
function safeName(name: string): boolean {
  return /^[a-zA-Z0-9._-]{1,200}$/.test(name);
}
function safeSegment(id: string): string {
  return id.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 180);
}
function extFromType(mime: string | null): string {
  return mime === 'image/png' ? '.png' : mime === 'image/webp' ? '.webp' : '.jpg';
}
function publicEntry(entry: TrashRecord) {
  return {
    personId: entry.personId,
    displayName: entry.displayName,
    deletedAt: entry.deletedAt,
    expiresAt: entry.expiresAt,
    scans: entry.scans,
    documents: entry.documents,
    contracts: entry.contracts ?? 0,
    state: entry.state,
    legalHold: entry.state === 'blocked',
    // An expired record with signed/retained contracts still exists intact;
    // allow restoring it rather than leaving recoverable data inaccessible.
    canRestore: entry.state === 'blocked' || (entry.state !== 'purging' && Date.now() < Date.parse(entry.expiresAt)),
  };
}

export async function registerPersonTrashRoutes(app: FastifyInstance, storageRoot: string): Promise<void> {
  const directory = path.join(storageRoot, 'people-trash');
  const indexFile = path.join(directory, 'index.json');
  await mkdir(directory, { recursive: true, mode: 0o700 });
  try {
    const parsed: unknown = JSON.parse(await readFile(indexFile, 'utf8'));
    if (!Array.isArray(parsed)) throw new Error('Invalid people trash registry: expected array');
    for (const value of parsed) {
      if (!value || typeof value !== 'object') throw new Error('Invalid trash entry');
      const e = value as TrashRecord;
      if (!isId(e.personId) || !Number.isFinite(Date.parse(e.expiresAt)) || !Array.isArray(e.scanIds) ||
          !Array.isArray(e.uniqueSourceFiles) || !['active','blocked','purging'].includes(e.state)) {
        throw new Error('Invalid trash registry entry');
      }
      entries.set(e.personId, e);
    }
  } catch (err) {
    if (!missing(err)) throw err; // Never overwrite corrupt registry: people must not reappear.
  }

  async function persist(): Promise<void> {
    const temp = path.join(directory, `${randomUUID()}.tmp`);
    await writeFile(temp, JSON.stringify([...entries.values()], null, 2), { encoding: 'utf8', mode: 0o600, flag: 'wx' });
    await rename(temp, indexFile);
  }

  forgetCascade = (personId: string) => exclusive(async () => {
    const old = entries.get(personId);
    if (!old) return;
    entries.delete(personId);
    try { await persist(); } catch (err) { entries.set(personId, old); throw err; }
  });

  async function discardFile(file: string): Promise<void> {
    try { await unlink(file); } catch (err) { if (!missing(err)) throw err; }
  }
  async function cleanupImages(entry: TrashRecord): Promise<void> {
    // Only person-scoped images or immutable scan-id files: never remove a shared file by an old generic filename.
    await rm(path.join(storageRoot, 'archive', safeSegment(entry.personId)), { recursive: true, force: true });
    for (const scanId of entry.scanIds) {
      if (!isId(scanId)) throw new Error('Invalid stored scanId in trash');
      for (const suffix of ['.jpg', '.jpeg', '.png', '.webp']) {
        await discardFile(path.join(storageRoot, 'scans', `${scanId}${suffix}`));
      }
    }
    // Unique DOC SCAN generated OCR names may have secondary copies in the OCR staging cache.
    for (const source of entry.uniqueSourceFiles) {
      if (!safeName(source.name) || !/^docscan_/i.test(source.name)) continue;
      const stillUsed = (await db.orm.public.Scan.all()).some(s => s.originalFileName === source.name);
      if (stillUsed) continue;
      const hash = createHash('sha256').update(source.name).digest('hex');
      await discardFile(path.join(storageRoot, 'ocr-pending', `${hash}.bin`));
      for (const suffix of new Set([extFromType(source.mimeType), '.jpg', '.png', '.webp'])) {
        await discardFile(path.join(storageRoot, 'ocr-by-name', `${hash}${suffix}`));
      }
    }
  }

  async function purgeOne(entry: TrashRecord): Promise<void> {
    const present = await db.orm.public.Person.where({ id: entry.personId }).first();
    if (present) {
      const contracts = await db.orm.public.Contract.where({ personId: entry.personId }).all();
      if (contracts.length) {
        // The Person row has ON DELETE CASCADE Contract. Never call delete()
        // while contracts still exist: this would erase signed/legal records.
        if (entry.state !== 'blocked' || entry.contracts !== contracts.length) {
          entry.state = 'blocked';
          entry.contracts = contracts.length;
          await persist();
        }
        app.log.warn({ personId: entry.personId, contracts: contracts.length }, 'People trash: legal hold; contracts preserved');
        return;
      }
      entry.state = 'purging';
      await persist();
      // Database enforces ON DELETE CASCADE for scans/documents/CONTRACTS.
      // Recheck inside the transaction immediately before deleting the person.
      await db.transaction(async tx => {
        const found = await tx.orm.public.Person.where({ id: entry.personId }).first();
        if (!found) return;
        const references = await tx.orm.public.Contract.where({ personId: entry.personId }).all();
        if (references.length) throw new Error('Contract appeared during purge; refusing cascade');
        await tx.orm.public.Person.where({ id: entry.personId }).delete();
      });
    }
    await cleanupImages(entry);
    entries.delete(entry.personId);
    await persist();
    app.log.info({ personId: entry.personId }, 'People trash purged');
  }

  async function purgeExpired(): Promise<void> {
    await exclusive(async () => {
      for (const entry of [...entries.values()]) {
        if (entry.state !== 'purging' && Date.now() < Date.parse(entry.expiresAt)) continue;
        try {
          await purgeOne(entry);
        } catch (err) {
          app.log.error({ err, personId: entry.personId }, 'People trash purge failed; will retry');
          // If DB deletion failed, keep tombstone; never allow record to reappear.
        }
      }
    });
  }
  app.get('/api/person-trash', async (request, reply) => {
    if (!isLocal(request)) return reply.code(403).send({ success: false, error: 'Local workspace only' });
    return reply.header('Cache-Control', 'no-store').send({ success: true, retentionDays: 7,
      entries: [...entries.values()].sort((a,b) => b.deletedAt.localeCompare(a.deletedAt)).map(publicEntry) });
  });
  app.post<{ Params: { personId: string }, Body: { confirmation?: string } }>(
    '/api/person-trash/:personId', { bodyLimit: 2048 }, async (request, reply) => {
      if (!isLocal(request)) return reply.code(403).send({ success: false, error: 'Local workspace only' });
      const personId = request.params.personId;
      if (!isId(personId) || request.body?.confirmation !== 'УДАЛИТЬ')
        return reply.code(400).send({ success: false, error: 'Требуется подтверждение УДАЛИТЬ' });
      return exclusive(async () => {
        if (entries.has(personId)) return reply.code(409).send({ success: false, error: 'Карточка уже в корзине' });
        const person = await db.orm.public.Person.where({ id: personId }).first();
        if (!person) return reply.code(404).send({ success: false, error: 'Карточка не найдена' });
        const contracts = await db.orm.public.Contract.where({ personId }).all();
        // This is a reversible, logical archive: database rows, contract
        // snapshots, signature sessions, PDFs and scan images are untouched.
        // Signing routes already reject owners that are in the person trash.
        const [documents, scans] = await Promise.all([
          db.orm.public.PersonDocument.where({ personId }).all(),
          db.orm.public.Scan.where({ personId }).all(),
        ]);
        const deletedAt = new Date();
        const entry: TrashRecord = {
          personId, displayName: [person.firstName, person.lastName].filter(Boolean).join(' '),
          deletedAt: deletedAt.toISOString(), expiresAt: new Date(deletedAt.getTime() + RETENTION_MS).toISOString(),
          scanIds: scans.map(s => s.id),
          uniqueSourceFiles: scans.map(s => ({name: s.originalFileName, mimeType: s.mimeType ?? null})),
          documents: documents.length, scans: scans.length, contracts: contracts.length, state: 'active',
        };
        entries.set(personId, entry);
        try { await persist(); } catch (err) { entries.delete(personId); throw err; }
        app.log.info({ personId, expiresAt: entry.expiresAt }, 'People trash: moved to temporary archive');
        return reply.code(201).send({ success: true, entry: publicEntry(entry) });
      });
    }
  );
  app.post<{ Params: { personId: string }, Body: { confirmation?: string } }>(
    '/api/person-trash/:personId/restore', { bodyLimit: 2048 }, async (request, reply) => {
      if (!isLocal(request)) return reply.code(403).send({ success: false, error: 'Local workspace only' });
      if (request.body?.confirmation !== 'ВОССТАНОВИТЬ')
        return reply.code(400).send({ success: false, error: 'Требуется подтверждение ВОССТАНОВИТЬ' });
      return exclusive(async () => {
        const entry = entries.get(request.params.personId);
        if (!entry) return reply.code(404).send({ success: false, error: 'Не найдено в корзине' });
        if (entry.state === 'purging' || (entry.state !== 'blocked' && Date.now() >= Date.parse(entry.expiresAt)))
          return reply.code(410).send({ success: false, error: 'Срок восстановления истёк' });
        const person = await db.orm.public.Person.where({ id: entry.personId }).first();
        if (!person) return reply.code(410).send({ success: false, error: 'Данные уже очищены' });
        entries.delete(entry.personId);
        try { await persist(); } catch (err) { entries.set(entry.personId, entry); throw err; }
        app.log.info({ personId: entry.personId }, 'People trash: restored');
        return reply.send({ success: true, personId: entry.personId });
      });
    }
  );
  const timer = setInterval(() => { void purgeExpired(); }, RUN_EVERY_MS);
  timer.unref();
  app.addHook('onClose', async () => clearInterval(timer));
  // App was stopped during an expiry? Continue cleanup on startup.
  await purgeExpired();
}
