import type { FastifyInstance, FastifyRequest } from 'fastify';
import { fromNodeHeaders } from 'better-auth/node';
import { Pool } from 'pg';
import { auth } from './auth';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile, rename, readdir, unlink, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DRAFT_TEMPLATE_CODE,
  UUID_RE,
  validateWorkspaceDraft,
  type WorkspaceDraft,
} from './workspaceDraftValidation';

const pool = new Pool({ connectionString: process.env.DATABASE_URL, options: '-c search_path=auth', max: 4 });
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'storage', 'workspaces');
const CONFIRM_DELETE = '\u0423\u0414\u0410\u041b\u0418\u0422\u042c';

async function principal(req: FastifyRequest): Promise<string | null> {
  const session = await auth.api.getSession({ headers: fromNodeHeaders(req.headers), query: { disableCookieCache: true } });
  if (!session?.session || !session.user?.id ||
      (process.env.SCANVIORA_REQUIRE_EMAIL_VERIFICATION === '1' && session.user.emailVerified !== true)) return null;
  const result = await pool.query(
    `SELECT wm."workspaceId", wm.role
       FROM auth.workspace_member wm
       JOIN auth.workspace w ON w.id=wm."workspaceId"
      WHERE wm."userId"=$1 LIMIT 2`,
    [session.user.id],
  );
  if (result.rowCount !== 1 || result.rows[0].role !== 'owner' || !UUID_RE.test(result.rows[0].workspaceId)) return null;
  return result.rows[0].workspaceId as string;
}

function trustedOrigin(value: unknown): boolean {
  return typeof value === 'string' &&
    (process.env.SCANVIORA_AUTH_TRUSTED_ORIGINS || 'http://127.0.0.1:5173')
      .split(',').map((item) => item.trim()).filter(Boolean).includes(value);
}

function deterministicDraftId(workspaceId: string, createRequestId: string): string {
  const hash = createHash('sha256')
    .update(`${workspaceId}\0scanviora-draft-create\0${createRequestId}`)
    .digest('hex');
  return `${hash.slice(0, 8)}-${hash.slice(8, 12)}-4${hash.slice(13, 16)}-a${hash.slice(17, 20)}-${hash.slice(20, 32)}`;
}

function draftDir(workspaceId: string): string {
  return path.join(ROOT, workspaceId, 'remote-drafts');
}
function draftPath(workspaceId: string, id: string): string {
  return path.join(draftDir(workspaceId), `${id}.json`);
}
function trashDir(workspaceId: string): string {
  return path.join(draftDir(workspaceId), '.trash');
}
function trashPath(workspaceId: string, id: string): string {
  return path.join(trashDir(workspaceId), `${id}.json`);
}
function object(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

async function activePerson(workspaceId: string, personId: string): Promise<boolean> {
  const result = await pool.query(
    `SELECT 1 FROM public.person p
      WHERE p.id=$1 AND p."workspaceId"=$2
        AND NOT EXISTS (
          SELECT 1 FROM public.scanviora_person_trash t
           WHERE t."personId"=p.id::text AND t."workspaceId"=p."workspaceId"::text
        ) LIMIT 1`,
    [personId, workspaceId],
  );
  return result.rowCount === 1;
}

async function readDraft(workspaceId: string, id: string): Promise<WorkspaceDraft | null> {
  if (!UUID_RE.test(id)) return null;
  try {
    return JSON.parse(await readFile(draftPath(workspaceId, id), 'utf8')) as WorkspaceDraft;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  }
}

async function atomicDraft(workspaceId: string, id: string, draft: WorkspaceDraft): Promise<void> {
  const folder = draftDir(workspaceId);
  await mkdir(folder, { recursive: true, mode: 0o700 });
  const temporary = path.join(folder, `.${randomUUID()}.tmp`);
  try {
    await writeFile(temporary, JSON.stringify(draft), { encoding: 'utf8', mode: 0o600, flag: 'wx' });
    await rename(temporary, draftPath(workspaceId, id));
  } catch (error) {
    await unlink(temporary).catch(() => {});
    throw error;
  }
}

async function restoreDraftBytes(workspaceId: string, id: string, previous: string | null): Promise<void> {
  if (previous === null) {
    await unlink(draftPath(workspaceId, id)).catch(() => {});
    return;
  }
  const folder = draftDir(workspaceId);
  const temporary = path.join(folder, `.${randomUUID()}.restore`);
  try {
    await writeFile(temporary, previous, { encoding: 'utf8', mode: 0o600, flag: 'wx' });
    await rename(temporary, draftPath(workspaceId, id));
  } catch (error) {
    await unlink(temporary).catch(() => {});
    throw error;
  }
}

const locks = new Map<string, Promise<unknown>>();
async function serialized<T>(key: string, operation: () => Promise<T>): Promise<T> {
  const previous = locks.get(key) || Promise.resolve();
  const next = previous.catch(() => {}).then(operation);
  locks.set(key, next);
  void next.finally(() => {
    if (locks.get(key) === next) locks.delete(key);
  }).catch(() => {});
  return next;
}

async function ensureContract(
  workspaceId: string,
  contractId: string,
  draft: WorkspaceDraft,
  status: 'draft' | 'trashed' = 'draft',
): Promise<void> {
  const existing = await pool.query(
    `SELECT id, status, "personId", "contractType"
       FROM public.contract
      WHERE id=$1 AND "workspaceId"=$2 LIMIT 1`,
    [contractId, workspaceId],
  );
  if (existing.rowCount === 1) {
    const row = existing.rows[0];
    if (row.personId !== draft.personId || row.contractType !== draft.type) throw new Error('DRAFT_OWNER_OR_TYPE_CONFLICT');
    if (row.status !== 'draft' && row.status !== 'trashed') throw new Error('DRAFT_FROZEN');
    if (status === 'draft' && row.status === 'trashed') throw new Error('DRAFT_TRASHED');
    await pool.query(
      `UPDATE public.contract
          SET status=$1, "templateCode"=$2, "templateVersion"='1',
              data=(COALESCE(data::jsonb, '{}'::jsonb) || $3::jsonb)::json, "updatedAt"=NOW()
        WHERE id=$4 AND "workspaceId"=$5`,
      [status, DRAFT_TEMPLATE_CODE, JSON.stringify({ remoteSigning: true, title: draft.title, draftType: draft.type, updatedAt: draft.updatedAt }), contractId, workspaceId],
    );
    return;
  }
  await pool.query(
    `INSERT INTO public.contract
      (id, "workspaceId", "personId", "scanId", "contractType", status,
       "templateCode", "templateVersion", data, "outputFilePath", "updatedAt")
     VALUES ($1, $2, $3, NULL, $4, $5, $6, '1', $7::json, NULL, NOW())`,
    [contractId, workspaceId, draft.personId, draft.type, status, DRAFT_TEMPLATE_CODE,
      JSON.stringify({ remoteSigning: true, title: draft.title, draftType: draft.type, updatedAt: draft.updatedAt })],
  );
}

async function setContractStatus(workspaceId: string, contractId: string, status: string): Promise<void> {
  await pool.query(
    `UPDATE public.contract SET status=$1, "updatedAt"=NOW()
      WHERE id=$2 AND "workspaceId"=$3`,
    [status, contractId, workspaceId],
  );
}

function draftSummary(id: string, draft: WorkspaceDraft) {
  return {
    contractId: id,
    personId: draft.personId,
    type: draft.type,
    title: draft.title,
    updatedAt: draft.updatedAt,
    version: draft.version,
    status: 'draft',
  };
}

export function registerWorkspaceRemoteDraftRoutes(app: FastifyInstance): void {
  const prefix = '/api/workspace/remote-drafts';

  async function tenant(req: FastifyRequest, reply: any, mutation = false): Promise<string | null> {
    reply.header('Cache-Control', 'no-store');
    if (mutation && !trustedOrigin(req.headers.origin)) {
      reply.code(403).send({ success: false, code: 'ORIGIN_DENIED' });
      return null;
    }
    try {
      const workspaceId = await principal(req);
      if (workspaceId) return workspaceId;
      reply.code(401).send({ success: false, code: 'UNAUTHENTICATED' });
      return null;
    } catch (error) {
      req.log.error(error);
      reply.code(503).send({ success: false, code: 'WORKSPACE_UNAVAILABLE' });
      return null;
    }
  }

  app.get<{ Params: { id: string } }>(`${prefix}/:id`, async (req, reply) => {
    const workspaceId = await tenant(req, reply);
    if (!workspaceId) return;
    if (!UUID_RE.test(req.params.id)) return reply.code(400).send({ success: false, code: 'INVALID_ID' });
    try {
      const draft = await readDraft(workspaceId, req.params.id);
      if (!draft) return reply.code(404).send({ success: false, code: 'NOT_FOUND' });
      if (!await activePerson(workspaceId, draft.personId)) return reply.code(404).send({ success: false, code: 'PERSON_NOT_FOUND' });
      await ensureContract(workspaceId, req.params.id, draft);
      return { success: true, contractId: req.params.id, draft };
    } catch (error) {
      req.log.error(error);
      return reply.code(503).send({ success: false, code: 'DRAFT_READ_UNAVAILABLE' });
    }
  });

  app.get(prefix, async (req, reply) => {
    const workspaceId = await tenant(req, reply);
    if (!workspaceId) return;
    try {
      const folder = draftDir(workspaceId);
      await mkdir(folder, { recursive: true, mode: 0o700 });
      const names = (await readdir(folder))
        .filter((name) => name.endsWith('.json') && UUID_RE.test(name.slice(0, -5)))
        .slice(0, 200);
      const drafts: Array<ReturnType<typeof draftSummary>> = [];
      for (const name of names) {
        const id = name.slice(0, -5);
        const draft = await readDraft(workspaceId, id);
        if (!draft || !await activePerson(workspaceId, draft.personId)) continue;
        try { await ensureContract(workspaceId, id, draft); } catch { continue; }
        drafts.push(draftSummary(id, draft));
      }
      drafts.sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));
      return { success: true, drafts };
    } catch (error) {
      req.log.error(error);
      return reply.code(503).send({ success: false, code: 'DRAFT_LIST_UNAVAILABLE' });
    }
  });

  app.get(`${prefix}/trash`, async (req, reply) => {
    const workspaceId = await tenant(req, reply);
    if (!workspaceId) return;
    try {
      const folder = trashDir(workspaceId);
      await mkdir(folder, { recursive: true, mode: 0o700 });
      const names = (await readdir(folder))
        .filter((name) => name.endsWith('.json') && UUID_RE.test(name.slice(0, -5)))
        .slice(0, 200);
      const drafts: Array<{
        contractId: string; personId: string; title: string; status: string;
        deletedAt: string; sessionRevoked: boolean;
      }> = [];
      for (const name of names) {
        const id = name.slice(0, -5);
        try {
          const draft = JSON.parse(await readFile(trashPath(workspaceId, id), 'utf8')) as WorkspaceDraft;
          const metadata = await stat(trashPath(workspaceId, id));
          drafts.push({
            contractId: id,
            personId: draft.personId,
            title: draft.title,
            status: 'trashed',
            deletedAt: metadata.mtime.toISOString(),
            sessionRevoked: true,
          });
        } catch { /* skip corrupt trash item, never delete it */ }
      }
      return { success: true, drafts };
    } catch (error) {
      req.log.error(error);
      return reply.code(503).send({ success: false, code: 'DRAFT_TRASH_UNAVAILABLE' });
    }
  });

  app.delete<{ Params: { id: string }; Body: unknown }>(`${prefix}/:id`, async (req, reply) => {
    const workspaceId = await tenant(req, reply, true);
    if (!workspaceId) return;
    if (!UUID_RE.test(req.params.id)) return reply.code(400).send({ success: false, code: 'INVALID_ID' });
    if (object(req.body).confirmation !== CONFIRM_DELETE) return reply.code(400).send({ success: false, code: 'CONFIRMATION_REQUIRED' });
    return serialized(`${workspaceId}:${req.params.id}`, async () => {
      try {
        const draft = await readDraft(workspaceId, req.params.id);
        if (!draft) return reply.code(404).send({ success: false, code: 'NOT_FOUND' });
        await ensureContract(workspaceId, req.params.id, draft);
        await mkdir(trashDir(workspaceId), { recursive: true, mode: 0o700 });
        try {
          await readFile(trashPath(workspaceId, req.params.id), 'utf8');
          return reply.code(409).send({ success: false, code: 'TRASH_CONFLICT' });
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
        }
        await rename(draftPath(workspaceId, req.params.id), trashPath(workspaceId, req.params.id));
        try {
          await setContractStatus(workspaceId, req.params.id, 'trashed');
        } catch (error) {
          await rename(trashPath(workspaceId, req.params.id), draftPath(workspaceId, req.params.id)).catch(() => {});
          throw error;
        }
        return { success: true, trashedId: req.params.id };
      } catch (error) {
        req.log.error(error);
        return reply.code(503).send({ success: false, code: 'DRAFT_TRASH_FAILED' });
      }
    });
  });

  app.post<{ Params: { id: string } }>(`${prefix}/:id/restore`, async (req, reply) => {
    const workspaceId = await tenant(req, reply, true);
    if (!workspaceId) return;
    if (!UUID_RE.test(req.params.id)) return reply.code(400).send({ success: false, code: 'INVALID_ID' });
    return serialized(`${workspaceId}:${req.params.id}`, async () => {
      try {
        const raw = await readFile(trashPath(workspaceId, req.params.id), 'utf8');
        if (await readDraft(workspaceId, req.params.id)) return reply.code(409).send({ success: false, code: 'ACTIVE_CONFLICT' });
        const draft = JSON.parse(raw) as WorkspaceDraft;
        if (!await activePerson(workspaceId, draft.personId)) return reply.code(409).send({ success: false, code: 'PERSON_TRASHED' });
        await rename(trashPath(workspaceId, req.params.id), draftPath(workspaceId, req.params.id));
        try {
          await ensureContract(workspaceId, req.params.id, draft, 'trashed');
          await setContractStatus(workspaceId, req.params.id, 'draft');
        } catch (error) {
          await rename(draftPath(workspaceId, req.params.id), trashPath(workspaceId, req.params.id)).catch(() => {});
          throw error;
        }
        return { success: true, restoredId: req.params.id };
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') return reply.code(404).send({ success: false, code: 'NOT_FOUND' });
        req.log.error(error);
        return reply.code(503).send({ success: false, code: 'DRAFT_RESTORE_FAILED' });
      }
    });
  });

  app.post<{ Body: unknown }>(prefix, { bodyLimit: 700000 }, async (req, reply) => {
    const workspaceId = await tenant(req, reply, true);
    if (!workspaceId) return;
    let data: ReturnType<typeof validateWorkspaceDraft>;
    try { data = validateWorkspaceDraft(req.body); }
    catch (error) { return reply.code(400).send({ success: false, code: 'INVALID_DRAFT', error: (error as Error).message }); }
    try {
      if (!await activePerson(workspaceId, data.personId)) return reply.code(404).send({ success: false, code: 'PERSON_NOT_FOUND' });
      const body = object(req.body);
      const rawId = body.contractId;
      if (rawId !== undefined && (typeof rawId !== 'string' || !UUID_RE.test(rawId))) {
        return reply.code(400).send({ success: false, code: 'INVALID_ID' });
      }
      const createRequestId = body.createRequestId;
      if (rawId === undefined && (typeof createRequestId !== 'string' || !UUID_RE.test(createRequestId))) {
        return reply.code(400).send({ success: false, code: 'CREATE_REQUEST_ID_REQUIRED' });
      }
      const id = typeof rawId === 'string' ? rawId : deterministicDraftId(workspaceId, String(createRequestId));
      return await serialized(`${workspaceId}:${id}`, async () => {
        const previous = await readDraft(workspaceId, id);
        if (rawId && !previous) return reply.code(404).send({ success: false, code: 'DRAFT_NOT_FOUND' });
        if (previous && (previous.personId !== data.personId || previous.type !== data.type)) {
          return reply.code(409).send({ success: false, code: 'DRAFT_OWNER_OR_TYPE_CONFLICT' });
        }
        if (!rawId && previous) {
          try { await ensureContract(workspaceId, id, previous); }
          catch { return reply.code(409).send({ success: false, code: 'DRAFT_FROZEN' }); }
          return reply.code(200).send({
            success: true, contractId: id, status: 'draft', version: previous.version, replayed: true,
          });
        }
        let previousBytes: string | null = null;
        if (previous) {
          try { previousBytes = await readFile(draftPath(workspaceId, id), 'utf8'); } catch { previousBytes = null; }
        }
        const now = new Date().toISOString();
        const draft: WorkspaceDraft = {
          ...data,
          createdAt: previous?.createdAt || now,
          updatedAt: now,
          version: (previous?.version || 0) + 1,
        };
        await atomicDraft(workspaceId, id, draft);
        try {
          await ensureContract(workspaceId, id, draft);
        } catch (error) {
          await restoreDraftBytes(workspaceId, id, previousBytes).catch(() => {});
          if ((error as Error).message === 'DRAFT_FROZEN' || (error as Error).message === 'DRAFT_TRASHED') {
            return reply.code(409).send({ success: false, code: 'DRAFT_FROZEN' });
          }
          throw error;
        }
        return reply.code(previous ? 200 : 201).send({
          success: true, contractId: id, status: 'draft', version: draft.version,
        });
      });
    } catch (error) {
      req.log.error(error);
      return reply.code(503).send({ success: false, code: 'DRAFT_SAVE_UNAVAILABLE' });
    }
  });
}
