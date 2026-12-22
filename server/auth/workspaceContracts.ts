import type { FastifyInstance, FastifyRequest } from 'fastify';
import { fromNodeHeaders } from 'better-auth/node';
import { Pool } from 'pg';
import { auth } from './auth';
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { lstat, mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { htmlToA4Pdf, PAGE_CSS, pdfPageCount } from '../signing/pdfRender';
import { validateSignaturePng } from '../signing/signatureImage';
import { readWorkspaceEmployerStamp } from './workspaceEmployerSignatures';
import {
  DRAFT_EMPLOYER_SLOT,
  DRAFT_SIGN_SLOT,
  DRAFT_TEMPLATE_CODE,
  UUID_RE,
  type WorkspaceDraft,
} from './workspaceDraftValidation';

const pool = new Pool({ connectionString: process.env.DATABASE_URL, options: '-c search_path=auth', max: 4 });
const STORAGE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'storage');
const STORAGE = path.join(STORAGE_ROOT, 'workspaces');
const PUBLIC_BASE = (process.env.DOC_SCAN_PUBLIC_SIGNING_URL || 'http://127.0.0.1:5173').replace(/\/$/, '');
const LOCAL_PUBLIC_BASE = /^http:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?$/i.test(PUBLIC_BASE);
const CONFIRM_DELETE = '\u0423\u0414\u0410\u041b\u0418\u0422\u042c';
const CONFIRM_REOPEN = '\u0420\u0415\u0414\u0410\u041a\u0422\u0418\u0420\u041e\u0412\u0410\u0422\u042c';
const COMPLETE_STATUSES = new Set(['employee_signed', 'demo_signed', 'complete', 'demo_complete']);
const FROZEN_STATUSES = new Set(['pending_signature', 'generated', 'employee_signed', 'demo_signed', 'complete', 'demo_complete']);
const LOCKS = new Map<string, Promise<unknown>>();

type SignSession = {
  contractId: string;
  personId: string;
  workspaceId: string;
  title: string;
  signerName: string;
  mode: 'preview' | 'sign';
  tokenHash: string;
  expiresAt: string;
  state: 'pending' | 'revoked' | 'signed';
  docHash: string;
  pageCount: number;
  legalApproved: boolean;
  testMode?: boolean;
  createdAt: string;
  viewedAt: string | null;
  signedAt: string | null;
};

type ContractRow = {
  id: string;
  workspaceId: string;
  personId: string;
  contractType: string;
  status: string;
  templateCode: string | null;
  templateVersion: string | null;
  data: Record<string, unknown> | null;
  outputFilePath: string | null;
  createdAt: Date | string;
  updatedAt: Date | string;
  firstName?: string;
  lastName?: string;
};

function object(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
}
function plainName(value: unknown): string {
  return String(value ?? '').normalize('NFC').trim().replace(/\s+/g, ' ').toLocaleLowerCase();
}
function isLocal(request: FastifyRequest): boolean {
  const ip = request.ip.replace(/^::ffff:/, '');
  return ip === '127.0.0.1' || ip === '::1';
}
function replyNoCache(reply: any): any {
  return reply.header('Cache-Control', 'no-store')
    .header('Referrer-Policy', 'no-referrer')
    .header('X-Content-Type-Options', 'nosniff');
}
function bad(reply: any, status: number, code: string, error?: string) {
  return replyNoCache(reply).code(status).send({ success: false, code, ...(error ? { error } : {}) });
}
function trustedOrigin(origin: unknown): boolean {
  return typeof origin === 'string' &&
    (process.env.SCANVIORA_AUTH_TRUSTED_ORIGINS || 'http://127.0.0.1:5173')
      .split(',').map((item) => item.trim()).filter(Boolean).includes(origin);
}
function hash(input: string | Buffer): string {
  return createHash('sha256').update(input).digest('hex');
}
function lock<T>(key: string, operation: () => Promise<T>): Promise<T> {
  const previous = LOCKS.get(key) || Promise.resolve();
  const next = previous.catch(() => {}).then(operation);
  LOCKS.set(key, next);
  void next.finally(() => {
    if (LOCKS.get(key) === next) LOCKS.delete(key);
  }).catch(() => {});
  return next;
}

function signTokenPayload(payload: string): string {
  const secret = process.env.BETTER_AUTH_SECRET;
  if (!secret) throw new Error('SIGNING_SECRET_MISSING');
  return createHmac('sha256', secret).update(payload).digest('base64url');
}
function makeToken(workspaceId: string, contractId: string): string {
  const payload = Buffer.from(JSON.stringify({
    v: 1,
    w: workspaceId,
    c: contractId,
    n: randomBytes(24).toString('base64url'),
  })).toString('base64url');
  return `${payload}.${signTokenPayload(payload)}`;
}
function parseToken(token: unknown): { workspaceId: string; contractId: string } | null {
  if (typeof token !== 'string' || token.length < 40 || token.length > 1200) return null;
  const separator = token.lastIndexOf('.');
  if (separator < 1) return null;
  const payload = token.slice(0, separator);
  const supplied = token.slice(separator + 1);
  if (!/^[A-Za-z0-9_-]{20,1000}$/.test(payload) || !/^[A-Za-z0-9_-]{43}$/.test(supplied)) return null;
  let expected: string;
  try { expected = signTokenPayload(payload); } catch { return null; }
  const left = Buffer.from(supplied);
  const right = Buffer.from(expected);
  if (left.length !== right.length || !timingSafeEqual(left, right)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as Record<string, unknown>;
    if (parsed.v !== 1 || !UUID_RE.test(String(parsed.w || '')) || !UUID_RE.test(String(parsed.c || ''))) return null;
    return { workspaceId: String(parsed.w), contractId: String(parsed.c) };
  } catch { return null; }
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

function workspaceRoot(workspaceId: string): string {
  return path.join(STORAGE, workspaceId);
}
function draftPath(workspaceId: string, contractId: string): string {
  return path.join(workspaceRoot(workspaceId), 'remote-drafts', `${contractId}.json`);
}
function contractDir(workspaceId: string, contractId: string): string {
  return path.join(workspaceRoot(workspaceId), 'contracts', contractId);
}
function contractFile(workspaceId: string, contractId: string, name: string): string {
  return path.join(contractDir(workspaceId, contractId), name);
}

async function ensureSafeDirectory(directory: string): Promise<void> {
  const relative = path.relative(STORAGE, directory);
  if (relative.startsWith('..') || path.isAbsolute(relative)) throw new Error('STORAGE_ESCAPE');
  let current = STORAGE;
  await mkdir(current, { recursive: true, mode: 0o700 });
  for (const segment of relative.split(path.sep).filter(Boolean)) {
    current = path.join(current, segment);
    await mkdir(current, { recursive: true, mode: 0o700 }).catch((error) => {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
    });
    const metadata = await lstat(current);
    if (!metadata.isDirectory() || metadata.isSymbolicLink()) throw new Error('UNSAFE_STORAGE_PATH');
  }
}

async function atomicFile(file: string, data: string | Buffer): Promise<void> {
  const directory = path.dirname(file);
  await ensureSafeDirectory(directory);
  const temporary = path.join(directory, `.${randomBytes(12).toString('hex')}.tmp`);
  try {
    await writeFile(temporary, data, { mode: 0o600, flag: 'wx' });
    await rename(temporary, file);
  } catch (error) {
    await unlink(temporary).catch(() => {});
    throw error;
  }
}

async function readDraft(workspaceId: string, contractId: string): Promise<WorkspaceDraft | null> {
  if (!UUID_RE.test(contractId)) return null;
  try {
    return JSON.parse(await readFile(draftPath(workspaceId, contractId), 'utf8')) as WorkspaceDraft;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  }
}

async function readSession(workspaceId: string, contractId: string): Promise<SignSession | null> {
  try {
    return JSON.parse(await readFile(contractFile(workspaceId, contractId, 'session.json'), 'utf8')) as SignSession;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  }
}

async function contractRow(workspaceId: string, contractId: string): Promise<ContractRow | null> {
  const result = await pool.query(
    `SELECT c.id, c."workspaceId", c."personId", c."contractType", c.status,
            c."templateCode", c."templateVersion", c.data, c."outputFilePath",
            c."createdAt", c."updatedAt", p."firstName", p."lastName"
       FROM public.contract c
       JOIN public.person p ON p.id=c."personId" AND p."workspaceId"=c."workspaceId"
      WHERE c.id=$1 AND c."workspaceId"=$2
        AND c."templateCode"=$3
        AND NOT EXISTS (
          SELECT 1 FROM public.scanviora_person_trash t
           WHERE t."personId"=p.id::text AND t."workspaceId"=p."workspaceId"::text
        )
      LIMIT 1`,
    [contractId, workspaceId, DRAFT_TEMPLATE_CODE],
  );
  return result.rows[0] ? result.rows[0] as ContractRow : null;
}

async function contractReadRow(workspaceId: string, contractId: string): Promise<ContractRow | null> {
  const result = await pool.query(
    `SELECT c.id, c."workspaceId", c."personId", c."contractType", c.status,
            c."templateCode", c."templateVersion", c.data, c."outputFilePath",
            c."createdAt", c."updatedAt", p."firstName", p."lastName"
       FROM public.contract c
       JOIN public.person p ON p.id=c."personId" AND p."workspaceId"=c."workspaceId"
      WHERE c.id=$1 AND c."workspaceId"=$2 AND c.status<>'trashed'
        AND NOT EXISTS (
          SELECT 1 FROM public.scanviora_person_trash t
           WHERE t."personId"=p.id::text AND t."workspaceId"=p."workspaceId"::text
        )
      LIMIT 1`,
    [contractId, workspaceId],
  );
  return result.rows[0] ? result.rows[0] as ContractRow : null;
}

async function contractMutationRow(workspaceId: string, contractId: string): Promise<ContractRow | null> {
  const result = await pool.query(
    `SELECT c.id, c."workspaceId", c."personId", c."contractType", c.status,
            c."templateCode", c."templateVersion", c.data, c."outputFilePath",
            c."createdAt", c."updatedAt", p."firstName", p."lastName"
       FROM public.contract c
       JOIN public.person p ON p.id=c."personId" AND p."workspaceId"=c."workspaceId"
      WHERE c.id=$1 AND c."workspaceId"=$2
        AND NOT EXISTS (
          SELECT 1 FROM public.scanviora_person_trash t
           WHERE t."personId"=p.id::text AND t."workspaceId"=p."workspaceId"::text
        )
      LIMIT 1`,
    [contractId, workspaceId],
  );
  return result.rows[0] ? result.rows[0] as ContractRow : null;
}

async function contractTrashedRow(workspaceId: string, contractId: string): Promise<ContractRow | null> {
  const result = await pool.query(
    `SELECT c.id, c."workspaceId", c."personId", c."contractType", c.status,
            c."templateCode", c."templateVersion", c.data, c."outputFilePath",
            c."createdAt", c."updatedAt", p."firstName", p."lastName"
       FROM public.contract c
       JOIN public.person p ON p.id=c."personId" AND p."workspaceId"=c."workspaceId"
      WHERE c.id=$1 AND c."workspaceId"=$2 AND c.status='trashed'
      LIMIT 1`,
    [contractId, workspaceId],
  );
  return result.rows[0] ? result.rows[0] as ContractRow : null;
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

async function updateContract(
  workspaceId: string,
  contractId: string,
  status: string,
  data: Record<string, unknown>,
  outputFilePath: string | null,
): Promise<void> {
  const result = await pool.query(
    `UPDATE public.contract
        SET status=$1,
            data=(COALESCE(data::jsonb, '{}'::jsonb) || $2::jsonb)::json,
            "outputFilePath"=$3,
            "updatedAt"=NOW()
      WHERE id=$4 AND "workspaceId"=$5 AND "templateCode"=$6`,
    [status, JSON.stringify(data), outputFilePath, contractId, workspaceId, DRAFT_TEMPLATE_CODE],
  );
  if (result.rowCount !== 1) throw new Error('CONTRACT_UPDATE_CONFLICT');
}

async function updateWorkspaceContract(
  workspaceId: string,
  contractId: string,
  status: string,
  data: Record<string, unknown>,
): Promise<void> {
  const result = await pool.query(
    `UPDATE public.contract
        SET status=$1,
            data=(COALESCE(data::jsonb, '{}'::jsonb) || $2::jsonb)::json,
            "updatedAt"=NOW()
      WHERE id=$3 AND "workspaceId"=$4`,
    [status, JSON.stringify(data), contractId, workspaceId],
  );
  if (result.rowCount !== 1) throw new Error('CONTRACT_UPDATE_CONFLICT');
}

function documentHtml(snapshot: string, signature?: string, approved = false, testMode = false, employerSignature?: string): string {
  const employee = signature
    ? `<img class="docscan-signed-ink" alt="Podpis zamestnance" src="data:image/png;base64,${signature}">`
    : '';
  const employer = employerSignature
    ? `<img class="docscan-signed-ink" alt="Podpis zamestnavatele" src="data:image/png;base64,${employerSignature}">`
    : '';
  const html = snapshot.includes(DRAFT_EMPLOYER_SLOT)
    ? snapshot.replace(DRAFT_EMPLOYER_SLOT, employer)
    : snapshot.replace(/(<div class="signatures">\s*<div>\s*<div class="sig-space">)\s*(<\/div>)/, '$1$2');
  return `<!doctype html><html lang="cs"><head><meta charset="utf-8"><style>${PAGE_CSS}</style></head>` +
    `<body class="${approved ? 'ds-approved' : testMode ? 'ds-demo' : ''}">${html.replace(DRAFT_SIGN_SLOT, employee)}</body></html>`;
}

function isDemoPerson(row: ContractRow): boolean {
  return String(row.firstName ?? '').trim().toUpperCase() === 'TEST' &&
    String(row.lastName ?? '').trim().toUpperCase() === 'TEST';
}

function publicView(session: SignSession) {
  return {
    title: session.title,
    signerName: session.signerName,
    mode: session.mode,
    expiresAt: session.expiresAt,
    documentHash: session.docHash,
    testMode: session.testMode === true,
  };
}

async function findPublicSession(token: unknown): Promise<{ session: SignSession; workspaceId: string; contractId: string } | null> {
  const parsed = parseToken(token);
  if (!parsed) return null;
  const row = await contractRow(parsed.workspaceId, parsed.contractId);
  if (!row || row.status === 'trashed') return null;
  const session = await readSession(parsed.workspaceId, parsed.contractId);
  if (!session || session.workspaceId !== parsed.workspaceId || session.contractId !== parsed.contractId) return null;
  if (session.state !== 'pending' || Date.parse(session.expiresAt) <= Date.now()) return null;
  if (session.tokenHash !== hash(String(token))) return null;
  if (!await activePerson(parsed.workspaceId, session.personId)) return null;
  return { session, workspaceId: parsed.workspaceId, contractId: parsed.contractId };
}
export function registerWorkspaceContractRoutes(app: FastifyInstance): void {
  const prefix = '/api/workspace/contracts';

  async function tenant(request: FastifyRequest, reply: any, mutation = false): Promise<{ workspaceId: string; role: string } | null> {
    replyNoCache(reply);
    if (mutation && !trustedOrigin(request.headers.origin)) {
      bad(reply, 403, 'ORIGIN_DENIED');
      return null;
    }
    try {
      const scope = await principal(request);
      if (!scope) {
        bad(reply, 401, 'UNAUTHENTICATED_OR_NO_WORKSPACE');
        return null;
      }
      if (scope.role !== 'owner') {
        bad(reply, 403, 'FORBIDDEN');
        return null;
      }
      return scope;
    } catch (error) {
      request.log.error(error);
      bad(reply, 503, 'WORKSPACE_LOOKUP_UNAVAILABLE');
      return null;
    }
  }

  app.get(prefix, async (request, reply) => {
    const scope = await tenant(request, reply);
    if (!scope) return;
    try {
      const query = request.query as { personId?: unknown };
      const personId = typeof query.personId === 'string' ? query.personId : null;
      if (personId && !UUID_RE.test(personId)) return bad(reply, 400, 'INVALID_PERSON_ID');
      const result = await pool.query(
        `SELECT c.id, c."personId", c."contractType", c.status, c."templateCode", c."templateVersion",
                c.data, c."outputFilePath", c."createdAt", c."updatedAt",
                p."firstName", p."lastName"
           FROM public.contract c
           JOIN public.person p ON p.id=c."personId" AND p."workspaceId"=c."workspaceId"
          WHERE c."workspaceId"=$1 AND c.status<>'trashed'
            AND ($2::text IS NULL OR c."personId"=$2)
            AND NOT EXISTS (
              SELECT 1 FROM public.scanviora_person_trash t
               WHERE t."personId"=p.id::text AND t."workspaceId"=p."workspaceId"::text
            )
          ORDER BY c."updatedAt" DESC LIMIT 500`,
        [scope.workspaceId, personId],
      );
      const contracts: Array<Record<string, unknown>> = [];
      for (const row of result.rows as ContractRow[]) {
        let pdfAvailable = false;
        if (COMPLETE_STATUSES.has(row.status)) {
          pdfAvailable = await lstat(contractFile(scope.workspaceId, row.id, 'signed.pdf')).then(() => true).catch(() => false);
        } else if (FROZEN_STATUSES.has(row.status)) {
          pdfAvailable = await lstat(contractFile(scope.workspaceId, row.id, 'unsigned.pdf')).then(() => true).catch(() => false);
        }
        const session = await readSession(scope.workspaceId, row.id).catch(() => null);
        contracts.push({
          id: row.id,
          personId: row.personId,
          personName: [row.firstName, row.lastName].filter(Boolean).join(' '),
          contractType: row.contractType,
          status: row.status,
          templateCode: row.templateCode,
          templateVersion: row.templateVersion,
          title: String(object(row.data).title || `${row.contractType} contract`),
          pdfAvailable,
          mode: session?.mode || null,
          expiresAt: session?.expiresAt || null,
          sessionState: session?.state || null,
          viewedAt: session?.viewedAt || null,
          testMode: session?.testMode === true,
          createdAt: row.createdAt,
          updatedAt: row.updatedAt,
        });
      }
      return { success: true, contracts };
    } catch (error) {
      request.log.error(error);
      return bad(reply, 503, 'CONTRACT_LIST_UNAVAILABLE');
    }
  });

  app.get(`${prefix}/trash`, async (request, reply) => {
    const scope = await tenant(request, reply);
    if (!scope) return;
    try {
      const query = request.query as { personId?: unknown };
      const personId = typeof query.personId === 'string' ? query.personId : null;
      if (personId && !UUID_RE.test(personId)) return bad(reply, 400, 'INVALID_PERSON_ID');
      const result = await pool.query(
        `SELECT c.id, c."personId", c."contractType", c.status, c.data, c."updatedAt",
                p."firstName", p."lastName"
           FROM public.contract c
           JOIN public.person p ON p.id=c."personId" AND p."workspaceId"=c."workspaceId"
          WHERE c."workspaceId"=$1 AND c.status='trashed'
            AND ($2::text IS NULL OR c."personId"=$2)
          ORDER BY c."updatedAt" DESC LIMIT 200`,
        [scope.workspaceId, personId],
      );
      return {
        success: true,
        contracts: result.rows.map((row: any) => ({
          contractId: row.id,
          personId: row.personId,
          contractType: row.contractType,
          title: String(object(row.data).title || `${row.contractType} contract`),
          status: String(object(row.data).previousStatus || 'draft'),
          statusAtRemoval: String(object(row.data).previousStatus || 'draft'),
          deletedAt: String(object(row.data).deletedAt || row.updatedAt),
          expiresAt: null,
          state: 'active',
          canRestore: true,
          sessionRevoked: object(row.data).sessionRevoked === true,
          personName: [row.firstName, row.lastName].filter(Boolean).join(' '),
        })),
      };
    } catch (error) {
      request.log.error(error);
      return bad(reply, 503, 'CONTRACT_TRASH_UNAVAILABLE');
    }
  });

  app.get<{ Params: { id: string } }>(`${prefix}/:id`, async (request, reply) => {
    const scope = await tenant(request, reply);
    if (!scope) return;
    if (!UUID_RE.test(request.params.id)) return bad(reply, 400, 'INVALID_ID');
    try {
      const row = await contractReadRow(scope.workspaceId, request.params.id);
      if (!row) return bad(reply, 404, 'NOT_FOUND');
      const draft = await readDraft(scope.workspaceId, request.params.id).catch(() => null);
      const pdfName = COMPLETE_STATUSES.has(row.status) ? 'signed.pdf' : 'unsigned.pdf';
      const pdfAvailable = row.templateCode === DRAFT_TEMPLATE_CODE &&
        await lstat(contractFile(scope.workspaceId, row.id, pdfName)).then(() => true).catch(() => false);
      return {
        success: true,
        contract: {
          id: row.id,
          personId: row.personId,
          personName: [row.firstName, row.lastName].filter(Boolean).join(' '),
          contractType: row.contractType,
          status: row.status,
          templateCode: row.templateCode,
          templateVersion: row.templateVersion,
          title: String(object(row.data).title || `${row.contractType} contract`),
          data: row.data,
          outputFilePath: row.outputFilePath,
          pdfAvailable,
          createdAt: row.createdAt,
          updatedAt: row.updatedAt,
        },
        draft,
      };
    } catch (error) {
      request.log.error(error);
      return bad(reply, 503, 'CONTRACT_READ_UNAVAILABLE');
    }
  });

  app.get<{ Params: { id: string } }>(`${prefix}/:id/editor-state`, async (request, reply) => {
    const scope = await tenant(request, reply);
    if (!scope) return;
    if (!UUID_RE.test(request.params.id)) return bad(reply, 400, 'INVALID_ID');
    try {
      const row = await contractRow(scope.workspaceId, request.params.id);
      if (!row || row.status === 'trashed') return bad(reply, 404, 'NOT_FOUND');
      const draft = await readDraft(scope.workspaceId, request.params.id);
      if (!draft) return bad(reply, 404, 'DRAFT_FILE_NOT_FOUND');
      return { success: true, contractId: request.params.id, status: row.status, draft };
    } catch (error) {
      request.log.error(error);
      return bad(reply, 503, 'CONTRACT_EDITOR_UNAVAILABLE');
    }
  });
  app.post<{ Params: { id: string }; Body: unknown }>(`${prefix}/:id/publish`, async (request, reply) => {
    const scope = await tenant(request, reply, true);
    if (!scope) return;
    if (!UUID_RE.test(request.params.id)) return bad(reply, 400, 'INVALID_ID');
    return lock(`${scope.workspaceId}:${request.params.id}`, async () => {
      try {
        const row = await contractRow(scope.workspaceId, request.params.id);
        if (!row || row.status === 'trashed') return bad(reply, 404, 'NOT_FOUND');
        if (row.status !== 'draft') return bad(reply, 409, 'CONTRACT_ALREADY_PUBLISHED');
        const body = object(request.body);
        const mode = body.mode === 'preview' ? 'preview' : body.mode === 'sign' ? 'sign' : null;
        if (!mode) return bad(reply, 400, 'INVALID_MODE');
        if (body.legalReviewConfirmed !== true) return bad(reply, 400, 'LEGAL_REVIEW_REQUIRED');
        const expiresHours = Number(body.expiresHours ?? 24);
        if (!Number.isInteger(expiresHours) || expiresHours < 1 || expiresHours > 168) {
          return bad(reply, 400, 'INVALID_EXPIRY');
        }
        const draft = await readDraft(scope.workspaceId, request.params.id);
        if (!draft) return bad(reply, 404, 'DRAFT_FILE_NOT_FOUND');
        if (draft.personId !== row.personId || draft.type !== row.contractType) {
          return bad(reply, 409, 'DRAFT_OWNER_OR_TYPE_CONFLICT');
        }
        if (!await activePerson(scope.workspaceId, row.personId)) return bad(reply, 409, 'PERSON_TRASHED');
        const legalApproved = process.env.DOC_SCAN_SIGNING_LEGAL_APPROVED === 'true' &&
          (draft.type !== 'HPP' || process.env.DOC_SCAN_HPP_SIGNING_LEGAL_APPROVED === 'true');
        const testMode = mode === 'sign' && !legalApproved &&
          process.env.DOC_SCAN_SIGNING_DEMO_MODE === 'true' && LOCAL_PUBLIC_BASE && isLocal(request) &&
          (isDemoPerson(row) || process.env.DOC_SCAN_SIGNING_DEMO_EXISTING_PEOPLE === 'true');
        if (mode === 'sign' && !legalApproved && !testMode) {
          return bad(reply, 403, 'SIGNING_NOT_APPROVED',
            'Signing is disabled until the legal template is approved. Local demo requires explicit demo flags.');
        }
        if (mode === 'sign' && (!String(draft.values.employeeAddress || '').trim() || !String(draft.values.birthDate || '').trim())) {
          return bad(reply, 400, 'EMPLOYEE_FIELDS_REQUIRED');
        }
        if (draft.type === 'HPP' && (!String(draft.values.startDate || '').trim() ||
            !String(draft.values.workDescription || '').trim() || !String(draft.values.workLocation || '').trim())) {
          return bad(reply, 400, 'HPP_FIELDS_REQUIRED');
        }
        const employer = await readWorkspaceEmployerStamp(STORAGE_ROOT, scope.workspaceId, request.params.id);
        const pdf = await htmlToA4Pdf(documentHtml(draft.snapshotHtml, undefined, legalApproved, testMode, employer?.toString('base64')));
        const pages = pdfPageCount(pdf);
        if (pages !== 4) throw new Error(`Contract layout changed to ${pages} pages`);
        const token = makeToken(scope.workspaceId, request.params.id);
        const now = new Date();
        const session: SignSession = {
          contractId: request.params.id,
          personId: row.personId,
          workspaceId: scope.workspaceId,
          title: draft.title,
          signerName: [draft.values.firstName, draft.values.lastName].map((item) => String(item ?? '')).join(' ').trim(),
          mode,
          tokenHash: hash(token),
          expiresAt: new Date(now.getTime() + expiresHours * 3_600_000).toISOString(),
          state: 'pending',
          docHash: hash(pdf),
          pageCount: pages,
          legalApproved,
          testMode,
          createdAt: now.toISOString(),
          viewedAt: null,
          signedAt: null,
        };
        await atomicFile(contractFile(scope.workspaceId, request.params.id, 'unsigned.pdf'), pdf);
        await atomicFile(contractFile(scope.workspaceId, request.params.id, 'session.json'), JSON.stringify(session));
        await updateContract(
          scope.workspaceId,
          request.params.id,
          mode === 'sign' ? 'pending_signature' : 'generated',
          {
            remoteSigning: true,
            title: draft.title,
            documentHash: session.docHash,
            mode,
            expiresAt: session.expiresAt,
            testMode,
            employerStampEmbedded: Boolean(employer),
            publishedAt: session.createdAt,
          },
          null,
        );
        return {
          success: true,
          contractId: request.params.id,
          link: `${PUBLIC_BASE}/remote-sign.html#token=${token}`,
          mode,
          expiresAt: session.expiresAt,
          documentHash: session.docHash,
          testMode,
          publicHttps: PUBLIC_BASE.startsWith('https://'),
        };
      } catch (error) {
        request.log.error(error);
        return bad(reply, 500, 'CONTRACT_PUBLISH_FAILED', 'Could not freeze document');
      }
    });
  });

  app.post<{ Params: { id: string }; Body: unknown }>(`${prefix}/:id/reissue`, async (request, reply) => {
    const scope = await tenant(request, reply, true);
    if (!scope) return;
    if (!UUID_RE.test(request.params.id)) return bad(reply, 400, 'INVALID_ID');
    return lock(`${scope.workspaceId}:${request.params.id}`, async () => {
      try {
        const row = await contractRow(scope.workspaceId, request.params.id);
        if (!row || row.status === 'trashed') return bad(reply, 404, 'NOT_FOUND');
        if (COMPLETE_STATUSES.has(row.status)) return bad(reply, 409, 'SIGNED_CONTRACT_IMMUTABLE');
        if (!['pending_signature', 'generated'].includes(row.status)) return bad(reply, 409, 'NOT_PUBLISHED');
        const session = await readSession(scope.workspaceId, request.params.id);
        if (!session || session.state === 'signed') return bad(reply, 409, 'SIGNED_CONTRACT_IMMUTABLE');
        const body = object(request.body);
        const mode = body.mode === 'sign' ? 'sign' : body.mode === 'preview' ? 'preview' : session.mode;
        if (mode === 'sign' && session.mode !== 'sign') {
          const legalApproved = process.env.DOC_SCAN_SIGNING_LEGAL_APPROVED === 'true' &&
            (row.contractType !== 'HPP' || process.env.DOC_SCAN_HPP_SIGNING_LEGAL_APPROVED === 'true');
          if (!legalApproved || body.legalReviewConfirmed !== true) {
            return bad(reply, 403, 'LEGAL_REVIEW_REQUIRED');
          }
        }
        const expiresHours = Number(body.expiresHours ?? 24);
        if (!Number.isInteger(expiresHours) || expiresHours < 1 || expiresHours > 168) return bad(reply, 400, 'INVALID_EXPIRY');
        const token = makeToken(scope.workspaceId, request.params.id);
        const next: SignSession = {
          ...session,
          mode,
          tokenHash: hash(token),
          state: 'pending',
          createdAt: new Date().toISOString(),
          expiresAt: new Date(Date.now() + expiresHours * 3_600_000).toISOString(),
          viewedAt: null,
        };
        await atomicFile(contractFile(scope.workspaceId, request.params.id, 'session.json'), JSON.stringify(next));
        if (mode !== session.mode) {
          await updateContract(scope.workspaceId, request.params.id, 'pending_signature', {
            remoteSigning: true,
            title: session.title,
            mode,
            documentHash: session.docHash,
            expiresAt: next.expiresAt,
          }, null);
        }
        return {
          success: true,
          contractId: request.params.id,
          link: `${PUBLIC_BASE}/remote-sign.html#token=${token}`,
          expiresAt: next.expiresAt,
          publicHttps: PUBLIC_BASE.startsWith('https://'),
        };
      } catch (error) {
        request.log.error(error);
        return bad(reply, 503, 'CONTRACT_REISSUE_FAILED');
      }
    });
  });

  app.post<{ Params: { id: string } }>(`${prefix}/:id/revoke`, async (request, reply) => {
    const scope = await tenant(request, reply, true);
    if (!scope) return;
    if (!UUID_RE.test(request.params.id)) return bad(reply, 400, 'INVALID_ID');
    return lock(`${scope.workspaceId}:${request.params.id}`, async () => {
      try {
        const row = await contractRow(scope.workspaceId, request.params.id);
        if (!row || row.status === 'trashed') return bad(reply, 404, 'NOT_FOUND');
        if (COMPLETE_STATUSES.has(row.status)) return bad(reply, 409, 'SIGNED_CONTRACT_IMMUTABLE');
        const session = await readSession(scope.workspaceId, request.params.id);
        if (!session) return bad(reply, 404, 'SESSION_NOT_FOUND');
        if (session.state === 'signed') return bad(reply, 409, 'SIGNED_CONTRACT_IMMUTABLE');
        session.state = 'revoked';
        await atomicFile(contractFile(scope.workspaceId, request.params.id, 'session.json'), JSON.stringify(session));
        return { success: true, revoked: true };
      } catch (error) {
        request.log.error(error);
        return bad(reply, 503, 'CONTRACT_REVOKE_FAILED');
      }
    });
  });

  app.post<{ Params: { id: string }; Body: unknown }>(`${prefix}/:id/reopen`, async (request, reply) => {
    const scope = await tenant(request, reply, true);
    if (!scope) return;
    if (!UUID_RE.test(request.params.id)) return bad(reply, 400, 'INVALID_ID');
    if (object(request.body).confirmation !== CONFIRM_REOPEN) return bad(reply, 400, 'CONFIRMATION_REQUIRED');
    return lock(`${scope.workspaceId}:${request.params.id}`, async () => {
      try {
        const row = await contractRow(scope.workspaceId, request.params.id);
        if (!row || row.status === 'trashed') return bad(reply, 404, 'NOT_FOUND');
        if (COMPLETE_STATUSES.has(row.status)) return bad(reply, 409, 'SIGNED_CONTRACT_IMMUTABLE');
        if (row.status === 'draft') return { success: true, contractId: row.id, status: 'draft' };
        if (!['pending_signature', 'generated'].includes(row.status)) return bad(reply, 409, 'UNSUPPORTED_STATE');
        const session = await readSession(scope.workspaceId, request.params.id);
        if (session) {
          session.state = 'revoked';
          await atomicFile(contractFile(scope.workspaceId, request.params.id, 'session.json'), JSON.stringify(session));
        }
        await updateContract(scope.workspaceId, request.params.id, 'draft', {
          remoteSigning: true,
          title: String(object(row.data).title || `${row.contractType} contract`),
          resumedAt: new Date().toISOString(),
          oldLinkRevoked: true,
        }, null);
        return { success: true, contractId: row.id, status: 'draft', oldLinkRevoked: true };
      } catch (error) {
        request.log.error(error);
        return bad(reply, 503, 'CONTRACT_REOPEN_FAILED');
      }
    });
  });
  app.delete<{ Params: { id: string }; Body: unknown }>(`${prefix}/:id`, async (request, reply) => {
    const scope = await tenant(request, reply, true);
    if (!scope) return;
    if (!UUID_RE.test(request.params.id)) return bad(reply, 400, 'INVALID_ID');
    if (object(request.body).confirmation !== CONFIRM_DELETE) return bad(reply, 400, 'CONFIRMATION_REQUIRED');
    return lock(`${scope.workspaceId}:${request.params.id}`, async () => {
      try {
        const row = await contractMutationRow(scope.workspaceId, request.params.id);
        if (!row) return bad(reply, 404, 'NOT_FOUND');
        if (row.status === 'trashed') return bad(reply, 409, 'ALREADY_TRASHED');
        const session = row.templateCode === DRAFT_TEMPLATE_CODE
          ? await readSession(scope.workspaceId, request.params.id)
          : null;
        if (session && session.state === 'pending') {
          session.state = 'revoked';
          await atomicFile(contractFile(scope.workspaceId, request.params.id, 'session.json'), JSON.stringify(session));
        }
        await updateWorkspaceContract(scope.workspaceId, request.params.id, 'trashed', {
          remoteSigning: row.templateCode === DRAFT_TEMPLATE_CODE,
          title: String(object(row.data).title || `${row.contractType} contract`),
          previousStatus: row.status,
          deletedAt: new Date().toISOString(),
          sessionRevoked: Boolean(session),
        });
        return { success: true, contractId: row.id, trashed: true };
      } catch (error) {
        request.log.error(error);
        return bad(reply, 503, 'CONTRACT_TRASH_FAILED');
      }
    });
  });

  app.post<{ Params: { id: string } }>(`${prefix}/:id/restore`, async (request, reply) => {
    const scope = await tenant(request, reply, true);
    if (!scope) return;
    if (!UUID_RE.test(request.params.id)) return bad(reply, 400, 'INVALID_ID');
    return lock(`${scope.workspaceId}:${request.params.id}`, async () => {
      try {
        const row = await contractTrashedRow(scope.workspaceId, request.params.id);
        if (!row) return bad(reply, 404, 'NOT_FOUND');
        if (row.status !== 'trashed') return bad(reply, 409, 'NOT_TRASHED');
        if (!await activePerson(scope.workspaceId, row.personId)) return bad(reply, 409, 'PERSON_TRASHED');
        const previous = String(object(row.data).previousStatus || 'draft');
        const restored = ['draft', 'generated', 'pending_signature', 'employee_signed', 'demo_signed', 'complete', 'demo_complete'].includes(previous)
          ? previous : 'draft';
        await updateWorkspaceContract(scope.workspaceId, request.params.id, restored, {
          remoteSigning: row.templateCode === DRAFT_TEMPLATE_CODE,
          title: String(object(row.data).title || `${row.contractType} contract`),
          restoredAt: new Date().toISOString(),
        });
        return { success: true, contractId: request.params.id, status: restored, linkMustBeReissued: row.templateCode === DRAFT_TEMPLATE_CODE && restored !== 'draft' };
      } catch (error) {
        request.log.error(error);
        return bad(reply, 503, 'CONTRACT_RESTORE_FAILED');
      }
    });
  });

  app.get<{ Params: { id: string } }>(`${prefix}/:id/pdf`, async (request, reply) => {
    const scope = await tenant(request, reply);
    if (!scope) return;
    if (!UUID_RE.test(request.params.id)) return bad(reply, 400, 'INVALID_ID');
    try {
      const row = await contractRow(scope.workspaceId, request.params.id);
      if (!row) return bad(reply, 404, 'NOT_FOUND');
      const signed = COMPLETE_STATUSES.has(row.status);
      const completed = ['complete', 'demo_complete'].includes(row.status);
      const file = contractFile(scope.workspaceId, request.params.id, completed ? 'completed.pdf' : signed ? 'signed.pdf' : 'unsigned.pdf');
      const bytes = completed
        ? await readFile(file).catch(() => readFile(contractFile(scope.workspaceId, request.params.id, 'signed.pdf')))
        : await readFile(file);
      return replyNoCache(reply).type('application/pdf')
        .header('Content-Disposition', `inline; filename="scanviora-contract-${request.params.id}.pdf"`)
        .send(bytes);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return bad(reply, 404, 'PDF_NOT_AVAILABLE');
      request.log.error(error);
      return bad(reply, 503, 'PDF_READ_FAILED');
    }
  });

  app.get<{ Params: { id: string } }>(`${prefix}/:id/employee-preview`, async (request, reply) => {
    const scope = await tenant(request, reply);
    if (!scope) return;
    if (!UUID_RE.test(request.params.id)) return bad(reply, 400, 'INVALID_ID');
    try {
      const row = await contractRow(scope.workspaceId, request.params.id);
      if (!row) return bad(reply, 404, 'NOT_FOUND');
      const image = await readFile(contractFile(scope.workspaceId, request.params.id, 'employee-signature.png'));
      return replyNoCache(reply).send({ success: true, image: `data:image/png;base64,${image.toString('base64')}` });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return bad(reply, 404, 'SIGNATURE_NOT_AVAILABLE');
      request.log.error(error);
      return bad(reply, 503, 'SIGNATURE_READ_FAILED');
    }
  });

  app.post<{ Body: unknown }>('/api/public-signing/resolve', async (request, reply) => {
    replyNoCache(reply);
    try {
      const found = await findPublicSession(object(request.body).token);
      if (!found) return bad(reply, 410, 'LINK_EXPIRED_OR_INVALID');
      if (found.session.testMode === true && (!LOCAL_PUBLIC_BASE || !isLocal(request))) return bad(reply, 403, 'LOCAL_DEMO_ONLY');
      if (!found.session.viewedAt) {
        const next = { ...found.session, viewedAt: new Date().toISOString() };
        await lock(`${found.workspaceId}:${found.contractId}`, async () => {
          const current = await readSession(found.workspaceId, found.contractId);
          if (current?.state === 'pending' && current.tokenHash === next.tokenHash && !current.viewedAt) {
            await atomicFile(contractFile(found.workspaceId, found.contractId, 'session.json'), JSON.stringify(next));
          }
        });
      }
      return { success: true, ...publicView(found.session) };
    } catch (error) {
      request.log.error(error);
      return bad(reply, 503, 'PUBLIC_SIGNING_UNAVAILABLE');
    }
  });

  app.post<{ Body: unknown }>('/api/public-signing/pdf', async (request, reply) => {
    replyNoCache(reply);
    try {
      const found = await findPublicSession(object(request.body).token);
      if (!found) return bad(reply, 410, 'LINK_EXPIRED_OR_INVALID');
      if (found.session.testMode === true && (!LOCAL_PUBLIC_BASE || !isLocal(request))) return bad(reply, 403, 'LOCAL_DEMO_ONLY');
      const pdf = await readFile(contractFile(found.workspaceId, found.contractId, 'unsigned.pdf'));
      if (hash(pdf) !== found.session.docHash) return bad(reply, 409, 'DOCUMENT_INTEGRITY_FAILED');
      return replyNoCache(reply)
        .header('Content-Security-Policy', "default-src 'none'")
        .type('application/pdf')
        .header('Content-Disposition', 'inline; filename="contract-preview.pdf"')
        .send(pdf);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return bad(reply, 404, 'PDF_NOT_AVAILABLE');
      request.log.error(error);
      return bad(reply, 503, 'PUBLIC_PDF_UNAVAILABLE');
    }
  });

  app.post<{ Body: unknown }>('/api/public-signing/sign', async (request, reply) => {
    replyNoCache(reply);
    try {
      const body = object(request.body);
      const found = await findPublicSession(body.token);
      if (!found) return bad(reply, 410, 'LINK_EXPIRED_OR_USED');
      if (found.session.mode !== 'sign') return bad(reply, 403, 'PREVIEW_ONLY');
      if (found.session.testMode === true && (!LOCAL_PUBLIC_BASE || !isLocal(request))) {
        return bad(reply, 403, 'LOCAL_DEMO_ONLY');
      }
      if (body.accepted !== true) return bad(reply, 400, 'CONSENT_REQUIRED');
      if (plainName(body.typedName) !== plainName(found.session.signerName)) {
        return bad(reply, 400, 'SIGNER_NAME_MISMATCH');
      }
      let signature: string;
      try { signature = validateSignaturePng(body.signature); }
      catch (error) { return bad(reply, 400, 'INVALID_SIGNATURE', (error as Error).message); }

      return lock(`${found.workspaceId}:${found.contractId}`, async () => {
        const current = await readSession(found.workspaceId, found.contractId);
        if (!current || current.state !== 'pending' || current.tokenHash !== hash(String(body.token)) ||
            Date.parse(current.expiresAt) <= Date.now()) {
          return bad(reply, 410, 'LINK_ALREADY_USED');
        }
        const row = await contractRow(found.workspaceId, found.contractId);
        if (!row || row.status !== 'pending_signature') return bad(reply, 409, 'CONTRACT_NOT_SIGNABLE');
        if (!await activePerson(found.workspaceId, current.personId)) return bad(reply, 409, 'CONTRACT_NOT_SIGNABLE');
        const baseline = await readFile(contractFile(found.workspaceId, found.contractId, 'unsigned.pdf'));
        if (hash(baseline) !== current.docHash) return bad(reply, 409, 'DOCUMENT_CHANGED');
        const draft = await readDraft(found.workspaceId, found.contractId);
        if (!draft) return bad(reply, 409, 'DRAFT_NOT_AVAILABLE');
        const employer = await readWorkspaceEmployerStamp(STORAGE_ROOT, found.workspaceId, found.contractId);
        const pdf = await htmlToA4Pdf(documentHtml(draft.snapshotHtml, signature, current.legalApproved, current.testMode === true, employer?.toString('base64')));
        if (pdfPageCount(pdf) !== current.pageCount) return bad(reply, 409, 'PAGINATION_CHANGED');
        const signedAt = new Date().toISOString();
        await atomicFile(contractFile(found.workspaceId, found.contractId, 'signed.pdf'), pdf);
        await atomicFile(contractFile(found.workspaceId, found.contractId, 'employee-signature.png'), Buffer.from(signature, 'base64'));
        const next: SignSession = { ...current, state: 'signed', signedAt };
        await atomicFile(contractFile(found.workspaceId, found.contractId, 'session.json'), JSON.stringify(next));
        const status = current.testMode === true ? 'demo_signed' : 'employee_signed';
        await updateContract(found.workspaceId, found.contractId, status, {
          remoteSigning: true,
          title: current.title,
          signedAt,
          originalHash: current.docHash,
          signedHash: hash(pdf),
          signatureMode: 'canvas_simple',
          signerName: current.signerName,
          testMode: current.testMode === true,
          employerStampEmbedded: Boolean(employer),
        }, null);
        return { success: true, contractId: found.contractId, signedAt, documentHash: hash(pdf), status };
      });
    } catch (error) {
      request.log.error(error);
      return bad(reply, 500, 'SIGNING_FAILED', 'Signing failed; please contact the sender');
    }
  });
}
