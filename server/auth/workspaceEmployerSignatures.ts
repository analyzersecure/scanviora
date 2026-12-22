import type { FastifyInstance, FastifyRequest } from 'fastify';
import { fromNodeHeaders } from 'better-auth/node';
import { Pool } from 'pg';
import { auth } from './auth';
import { createHash, randomBytes } from 'node:crypto';
import { lstat, mkdir, readFile, readdir, rename, rm, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DRAFT_TEMPLATE_CODE, UUID_RE } from './workspaceDraftValidation';
import {
  type EmployerEncrypted,
  completeSignedPdfWithEmployerStamp,
  decryptEmployerSignature,
  encryptEmployerSignature,
  initializeEmployerVault,
  validEmployerSignature,
} from '../signing/employerSignatures';

const STORAGE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'storage', 'workspaces');
const pool = new Pool({ connectionString: process.env.DATABASE_URL, options: '-c search_path=auth', max: 4 });
const ID = /^[A-Za-z0-9_-]{8,128}$/;
const hash = (data: Buffer) => createHash('sha256').update(data).digest('hex');
const obj = (value: unknown): Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};

type ContractRow = {
  id: string;
  status: string;
  data: Record<string, unknown> | null;
  templateCode: string | null;
};

function noCache(reply: any): any {
  return reply.header('Cache-Control', 'no-store').header('X-Content-Type-Options', 'nosniff');
}
function fail(reply: any, code: number, status: string, error?: string) {
  return noCache(reply).code(code).send({ success: false, code: status, ...(error ? { error } : {}) });
}
function trustedOrigin(origin: unknown): boolean {
  return typeof origin === 'string' &&
    (process.env.SCANVIORA_AUTH_TRUSTED_ORIGINS || 'http://127.0.0.1:5173')
      .split(',').map(value => value.trim()).filter(Boolean).includes(origin);
}
async function principal(request: FastifyRequest): Promise<{ workspaceId: string; role: string } | null> {
  const session = await auth.api.getSession({
    headers: fromNodeHeaders(request.headers),
    query: { disableCookieCache: true },
  });
  if (!session?.session || !session.user?.id ||
      (process.env.SCANVIORA_REQUIRE_EMAIL_VERIFICATION === '1' && session.user.emailVerified !== true)) return null;
  const result = await pool.query(
    `SELECT wm."workspaceId", wm.role
       FROM auth.workspace_member wm
       JOIN auth.workspace w ON w.id=wm."workspaceId"
      WHERE wm."userId"=$1 LIMIT 2`,
    [session.user.id],
  );
  return result.rowCount === 1 ? result.rows[0] as { workspaceId: string; role: string } : null;
}
async function tenant(request: FastifyRequest, reply: any, mutation = false): Promise<{ workspaceId: string; role: string } | null> {
  noCache(reply);
  if (mutation && !trustedOrigin(request.headers.origin)) {
    fail(reply, 403, 'ORIGIN_DENIED');
    return null;
  }
  try {
    const scope = await principal(request);
    if (!scope) {
      fail(reply, 401, 'UNAUTHENTICATED_OR_NO_WORKSPACE');
      return null;
    }
    if (scope.role !== 'owner') {
      fail(reply, 403, 'FORBIDDEN');
      return null;
    }
    if (!UUID_RE.test(scope.workspaceId)) {
      fail(reply, 403, 'INVALID_WORKSPACE');
      return null;
    }
    return scope;
  } catch (error) {
    request.log.error({ err: error }, 'Workspace signature authentication failed');
    fail(reply, 503, 'WORKSPACE_UNAVAILABLE');
    return null;
  }
}
function workspaceRoot(workspaceId: string): string {
  return path.join(STORAGE, workspaceId);
}
function libraryRoot(workspaceId: string): string {
  return path.join(workspaceRoot(workspaceId), 'employer-signatures');
}
function signatureFile(workspaceId: string, id: string): string {
  if (!ID.test(id)) throw new Error('Invalid signature ID');
  return path.join(libraryRoot(workspaceId), `${id}.json`);
}
function contractRoot(workspaceId: string, contractId: string): string {
  if (!UUID_RE.test(contractId)) throw new Error('Invalid contract ID');
  return path.join(workspaceRoot(workspaceId), 'contracts', contractId);
}
function stampFile(workspaceId: string, contractId: string): string {
  return path.join(contractRoot(workspaceId, contractId), 'employer-stamp.enc.json');
}
async function atomic(file: string, data: string | Buffer): Promise<void> {
  await mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
  const temporary = `${file}.${randomBytes(8).toString('hex')}.tmp`;
  await writeFile(temporary, data, { flag: 'wx', mode: 0o600 });
  try {
    await rename(temporary, file);
  } catch (error) {
    await unlink(temporary).catch(() => {});
    throw error;
  }
}
async function contractRow(workspaceId: string, contractId: string): Promise<ContractRow | null> {
  if (!UUID_RE.test(contractId)) return null;
  const result = await pool.query(
    `SELECT c.id, c.status, c.data, c."templateCode"
       FROM public.contract c
       JOIN public.person p ON p.id=c."personId" AND p."workspaceId"=c."workspaceId"
      WHERE c.id=$1 AND c."workspaceId"=$2 AND c."templateCode"=$3 AND c.status<>'trashed'
        AND NOT EXISTS (
          SELECT 1 FROM public.scanviora_person_trash t
           WHERE t."personId"=p.id::text AND t."workspaceId"=p."workspaceId"::text
        ) LIMIT 1`,
    [contractId, workspaceId, DRAFT_TEMPLATE_CODE],
  );
  return result.rows[0] ? result.rows[0] as ContractRow : null;
}
async function updateContract(workspaceId: string, contractId: string, status: string, data: Record<string, unknown>, outputFilePath?: string) {
  const result = await pool.query(
    `UPDATE public.contract
        SET status=$1,
            data=(COALESCE(data::jsonb, '{}'::jsonb) || $2::jsonb)::json,
            "outputFilePath"=COALESCE($3, "outputFilePath"),
            "updatedAt"=NOW()
      WHERE id=$4 AND "workspaceId"=$5 AND "templateCode"=$6`,
    [status, JSON.stringify(data), outputFilePath ?? null, contractId, workspaceId, DRAFT_TEMPLATE_CODE],
  );
  if (result.rowCount !== 1) throw new Error('CONTRACT_UPDATE_CONFLICT');
}

export async function readWorkspaceEmployerStamp(storageRoot: string, workspaceId: string, contractId: string): Promise<Buffer | null> {
  const file = path.join(storageRoot, 'workspaces', workspaceId, 'contracts', contractId, 'employer-stamp.enc.json');
  try {
    const encrypted = JSON.parse(await readFile(file, 'utf8')) as EmployerEncrypted;
    return decryptEmployerSignature(encrypted);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  }
}

export async function registerWorkspaceEmployerSignatureRoutes(app: FastifyInstance, storageRoot: string): Promise<void> {
  await initializeEmployerVault(storageRoot);

  async function signatures(workspaceId: string) {
    const directory = libraryRoot(workspaceId);
    const names = await readdir(directory).catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return [] as string[];
      throw error;
    });
    const entries: Array<{ id: string; name: string; createdAt: string; updatedAt?: string }> = [];
    for (const file of names) {
      if (!/^[A-Za-z0-9_-]{8,128}\.json$/.test(file)) continue;
      try {
        const value = JSON.parse(await readFile(path.join(directory, file), 'utf8'));
        entries.push({ id: value.id, name: value.name, createdAt: value.createdAt, ...(value.updatedAt ? { updatedAt: value.updatedAt } : {}) });
      } catch { /* Ignore an unreadable entry without disclosing it. */ }
    }
    return entries.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  app.get('/api/workspace/employer-signatures', async (request, reply) => {
    const scope = await tenant(request, reply);
    if (!scope) return;
    try {
      return noCache(reply).send({ success: true, signatures: await signatures(scope.workspaceId) });
    } catch (error) {
      request.log.error({ err: error }, 'Workspace employer signature list failed');
      return fail(reply, 503, 'SIGNATURE_LIBRARY_UNAVAILABLE');
    }
  });

  app.post('/api/workspace/employer-signatures', async (request, reply) => {
    const scope = await tenant(request, reply, true);
    if (!scope) return;
    try {
      const body = obj(request.body);
      const name = String(body.name ?? '').trim().slice(0, 70);
      if (name.length < 2) return fail(reply, 400, 'SIGNATURE_NAME_REQUIRED');
      const image = validEmployerSignature(body.signature);
      const id = randomBytes(18).toString('base64url');
      const createdAt = new Date().toISOString();
      await atomic(signatureFile(scope.workspaceId, id), JSON.stringify({
        id, name, createdAt, sha256: hash(image), image: encryptEmployerSignature(image),
      }));
      return noCache(reply).send({ success: true, id, name, createdAt });
    } catch (error) {
      return fail(reply, 400, 'SIGNATURE_NOT_SAVED', error instanceof Error ? error.message : 'Signature not saved');
    }
  });

  app.post<{ Params: { id: string } }>('/api/workspace/employer-signatures/:id/replace', async (request, reply) => {
    const scope = await tenant(request, reply, true);
    if (!scope) return;
    if (!ID.test(request.params.id)) return fail(reply, 400, 'INVALID_SIGNATURE_ID');
    const body = obj(request.body);
    if (body.confirmation !== 'ЗАМЕНИТЬ') return fail(reply, 400, 'CONFIRMATION_REQUIRED');
    try {
      const file = signatureFile(scope.workspaceId, request.params.id);
      const previous = JSON.parse(await readFile(file, 'utf8'));
      const name = String(body.name ?? '').trim().slice(0, 70);
      if (name.length < 2) return fail(reply, 400, 'SIGNATURE_NAME_REQUIRED');
      const image = validEmployerSignature(body.signature);
      await atomic(file, JSON.stringify({
        id: previous.id, name, createdAt: previous.createdAt, updatedAt: new Date().toISOString(),
        sha256: hash(image), image: encryptEmployerSignature(image),
      }));
      return noCache(reply).send({ success: true, id: previous.id, name, updated: true });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return fail(reply, 404, 'SIGNATURE_NOT_FOUND');
      return fail(reply, 400, 'SIGNATURE_REPLACE_FAILED');
    }
  });

  app.get<{ Params: { id: string } }>('/api/workspace/employer-signatures/:id/preview', async (request, reply) => {
    const scope = await tenant(request, reply);
    if (!scope) return;
    if (!ID.test(request.params.id)) return fail(reply, 400, 'INVALID_SIGNATURE_ID');
    try {
      const record = JSON.parse(await readFile(signatureFile(scope.workspaceId, request.params.id), 'utf8'));
      const image = decryptEmployerSignature(record.image as EmployerEncrypted);
      return noCache(reply).send({ success: true, image: `data:image/png;base64,${image.toString('base64')}` });
    } catch {
      return fail(reply, 404, 'SIGNATURE_NOT_FOUND');
    }
  });

  app.delete<{ Params: { id: string } }>('/api/workspace/employer-signatures/:id', async (request, reply) => {
    const scope = await tenant(request, reply, true);
    if (!scope) return;
    if (!ID.test(request.params.id)) return fail(reply, 400, 'INVALID_SIGNATURE_ID');
    if (obj(request.body).confirmation !== 'УДАЛИТЬ') return fail(reply, 400, 'CONFIRMATION_REQUIRED');
    await rm(signatureFile(scope.workspaceId, request.params.id), { force: true });
    return noCache(reply).send({ success: true, deleted: true });
  });

  app.get<{ Params: { id: string } }>('/api/workspace/contracts/:id/employer-preview', async (request, reply) => {
    const scope = await tenant(request, reply);
    if (!scope) return;
    if (!await contractRow(scope.workspaceId, request.params.id)) return fail(reply, 404, 'NOT_FOUND');
    try {
      const image = await readWorkspaceEmployerStamp(storageRoot, scope.workspaceId, request.params.id);
      if (!image) return fail(reply, 404, 'EMPLOYER_SIGNATURE_NOT_AVAILABLE');
      return noCache(reply).send({ success: true, image: `data:image/png;base64,${image.toString('base64')}` });
    } catch {
      return fail(reply, 404, 'EMPLOYER_SIGNATURE_NOT_AVAILABLE');
    }
  });

  app.post<{ Params: { id: string } }>('/api/workspace/employer-signatures/contracts/:id/apply', async (request, reply) => {
    const scope = await tenant(request, reply, true);
    if (!scope) return;
    if (!UUID_RE.test(request.params.id)) return fail(reply, 400, 'INVALID_CONTRACT_ID');
    const body = obj(request.body);
    if (body.confirmation !== true || !ID.test(String(body.signatureId ?? ''))) {
      return fail(reply, 400, 'EXPLICIT_APPROVAL_REQUIRED');
    }
    try {
      const row = await contractRow(scope.workspaceId, request.params.id);
      if (!row) return fail(reply, 404, 'CONTRACT_NOT_FOUND');
      const entry = JSON.parse(await readFile(signatureFile(scope.workspaceId, String(body.signatureId)), 'utf8'));
      const image = decryptEmployerSignature(entry.image as EmployerEncrypted);
      const directory = contractRoot(scope.workspaceId, request.params.id);
      if (row.status === 'draft') {
        await atomic(stampFile(scope.workspaceId, row.id), JSON.stringify(encryptEmployerSignature(image)));
        await updateContract(scope.workspaceId, row.id, 'draft', {
          ...obj(row.data), employerStampReady: true, employerSignedAt: new Date().toISOString(),
        });
        return noCache(reply).send({ success: true, status: 'draft', ready: true });
      }
      if (!['employee_signed', 'demo_signed'].includes(row.status)) {
        return fail(reply, 409, 'CONTRACT_NOT_SIGNABLE', 'Only a draft or employee-signed contract can receive this signature.');
      }
      const signed = await readFile(path.join(directory, 'signed.pdf'));
      if (signed.subarray(0, 5).toString() !== '%PDF-') return fail(reply, 409, 'SIGNED_PDF_MISSING');
      const existing = await readWorkspaceEmployerStamp(storageRoot, scope.workspaceId, row.id);
      const embedded = row.data?.employerStampEmbedded === true;
      const completed = existing && embedded ? signed : await completeSignedPdfWithEmployerStamp(signed, image);
      const completedAt = new Date().toISOString();
      const completedPath = path.join(directory, 'completed.pdf');
      await atomic(completedPath, completed);
      if (!existing) await atomic(stampFile(scope.workspaceId, row.id), JSON.stringify(encryptEmployerSignature(image)));
      const finalStatus = row.status === 'demo_signed' ? 'demo_complete' : 'complete';
      await updateContract(scope.workspaceId, row.id, finalStatus, {
        ...obj(row.data), employerSignedAt: completedAt, completedAt,
        completedHash: hash(completed), priorSignedHash: hash(signed), employerStampApplied: true,
      }, completedPath);
      return noCache(reply).send({ success: true, status: finalStatus, completedAt });
    } catch (error) {
      request.log.error({ err: error }, 'Workspace employer signature apply failed');
      return fail(reply, 500, 'EMPLOYER_SIGNATURE_APPLY_FAILED');
    }
  });

  // Fail closed if an unexpected object appears in the per-workspace library.
  app.addHook('onReady', async () => {
    for (const entry of await readdir(STORAGE, { withFileTypes: true }).catch(() => [])) {
      if (!entry.isDirectory() || !UUID_RE.test(entry.name)) continue;
      const directory = libraryRoot(entry.name);
      await mkdir(directory, { recursive: true, mode: 0o700 });
      const metadata = await lstat(directory).catch(() => null);
      if (metadata && (!metadata.isDirectory() || metadata.isSymbolicLink())) {
        throw new Error('UNSAFE_EMPLOYER_SIGNATURE_LIBRARY');
      }
    }
  });
}
