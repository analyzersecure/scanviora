import type { FastifyInstance, FastifyRequest } from 'fastify';
import { fromNodeHeaders } from 'better-auth/node';
import { Pool, type PoolClient } from 'pg';
import { auth } from './auth';

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  options: '-c search_path=auth',
  max: 4,
  connectionTimeoutMillis: 5000,
});

const ID = /^[A-Za-z0-9_-]{1,128}$/;
const DOCUMENT_TYPES = new Set(['passport', 'national_id', 'residence_permit', 'visa']);
const CONFIRM_DELETE = 'УДАЛИТЬ';
const CONFIRM_RESTORE = 'ВОССТАНОВИТЬ';

type Principal = { workspaceId: string; role: string };

async function principal(request: FastifyRequest): Promise<Principal | null> {
  const session = await auth.api.getSession({
    headers: fromNodeHeaders(request.headers),
    query: { disableCookieCache: true },
  });
  if (!session?.session || !session.user?.id) return null;
  if (process.env.SCANVIORA_REQUIRE_EMAIL_VERIFICATION === '1' && session.user.emailVerified !== true) return null;
  const result = await pool.query(
    `SELECT wm."workspaceId", wm.role
       FROM auth.workspace_member wm
       JOIN auth.workspace w ON w.id = wm."workspaceId"
      WHERE wm."userId" = $1 LIMIT 2`,
    [session.user.id],
  );
  return result.rowCount === 1 ? result.rows[0] as Principal : null;
}

function trustedOrigin(origin: unknown): boolean {
  if (typeof origin !== 'string') return false;
  return (process.env.SCANVIORA_AUTH_TRUSTED_ORIGINS || 'http://127.0.0.1:5173')
    .split(',').map(value => value.trim()).filter(Boolean).includes(origin);
}

function text(value: unknown, max: number, required = false): string | null {
  if (value === null || value === undefined || value === '') return required ? null : null;
  if (typeof value !== 'string') return null;
  const result = value.trim();
  if (!result || result.length > max || /[\u0000-\u001f\u007f]/.test(result)) return null;
  return result;
}

function isoDate(value: unknown): string | null | undefined {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value.trim())) return undefined;
  const result = value.trim();
  const [year, month, day] = result.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return undefined;
  return result;
}

function bodyObject(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

function fail(request: FastifyRequest, reply: any, error: unknown) {
  request.log.error({ err: error }, 'Workspace document operation failed');
  return reply.code(503).send({ success: false, code: 'WORKSPACE_DOCUMENTS_UNAVAILABLE' });
}

async function activePerson(client: Pool | PoolClient, workspaceId: string, personId: string): Promise<boolean> {
  const result = await client.query(
    `SELECT 1 FROM public.person p
      WHERE p.id = $1 AND p."workspaceId" = $2
        AND NOT EXISTS (
          SELECT 1 FROM public.scanviora_person_trash t
           WHERE t."personId" = p.id::text AND t."workspaceId" = p."workspaceId"::text
        ) LIMIT 1`,
    [personId, workspaceId],
  );
  return result.rowCount === 1;
}

function documentPayload(raw: Record<string, unknown>): {
  documentType: string; documentNumber: string; issuingCountry: string | null;
  issueDate: string | null; validUntil: string | null; mrz: string | null;
} | null {
  const documentType = text(raw.documentType, 40);
  const documentNumber = text(raw.documentNumber, 90)?.toUpperCase() ?? null;
  const issuingCountry = text(raw.issuingCountry, 80)?.toUpperCase() ?? null;
  const issueDate = isoDate(raw.issueDate);
  const validUntil = isoDate(raw.validUntil);
  const mrz = text(raw.mrz, 1000);
  if (!documentType || !DOCUMENT_TYPES.has(documentType) || !documentNumber ||
      issueDate === undefined || validUntil === undefined) return null;
  return { documentType, documentNumber, issuingCountry, issueDate: issueDate ?? null,
    validUntil: validUntil ?? null, mrz };
}

export function registerScanvioraWorkspaceDocumentRoutes(app: FastifyInstance): void {
  app.get('/api/workspace/people/:personId/documents', async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    if (process.env.SCANVIORA_AUTH_PHASE1 !== '1') return reply.code(503).send({ code: 'AUTH_DISABLED' });
    try {
      const p = await principal(request);
      if (!p) return reply.code(401).send({ code: 'UNAUTHENTICATED_OR_NO_WORKSPACE' });
      if (p.role !== 'owner') return reply.code(403).send({ code: 'FORBIDDEN' });
      const { personId } = request.params as { personId: string };
      if (!ID.test(personId) || !await activePerson(pool, p.workspaceId, personId)) return reply.code(404).send({ code: 'NOT_FOUND' });
      const result = await pool.query(
        `SELECT id, "documentType", "documentNumber", "issuingCountry", "issueDate", "validUntil", mrz, "createdAt", "updatedAt"
           FROM public."personDocument"
          WHERE "personId" = $1 AND "workspaceId" = $2 AND "deletedAt" IS NULL
          ORDER BY "createdAt" DESC LIMIT 200`,
        [personId, p.workspaceId],
      );
      return reply.send({ success: true, documents: result.rows });
    } catch (error) { return fail(request, reply, error); }
  });

  app.get('/api/workspace/people/:personId/documents/:documentId', async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    if (process.env.SCANVIORA_AUTH_PHASE1 !== '1') return reply.code(503).send({ code: 'AUTH_DISABLED' });
    try {
      const p = await principal(request);
      if (!p) return reply.code(401).send({ code: 'UNAUTHENTICATED_OR_NO_WORKSPACE' });
      if (p.role !== 'owner') return reply.code(403).send({ code: 'FORBIDDEN' });
      const { personId, documentId } = request.params as { personId: string; documentId: string };
      if (!ID.test(personId) || !ID.test(documentId) || !await activePerson(pool, p.workspaceId, personId)) return reply.code(404).send({ code: 'NOT_FOUND' });
      const result = await pool.query(
        `SELECT id, "personId", "documentType", "documentNumber", "issuingCountry", "issueDate", "validUntil", mrz, "createdAt", "updatedAt"
           FROM public."personDocument"
          WHERE id = $1 AND "personId" = $2 AND "workspaceId" = $3 AND "deletedAt" IS NULL LIMIT 1`,
        [documentId, personId, p.workspaceId],
      );
      if (!result.rows[0]) return reply.code(404).send({ code: 'NOT_FOUND' });
      return reply.send({ success: true, document: result.rows[0] });
    } catch (error) { return fail(request, reply, error); }
  });

  app.patch('/api/workspace/people/:personId/documents/:documentId', async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    if (process.env.SCANVIORA_AUTH_PHASE1 !== '1') return reply.code(503).send({ code: 'AUTH_DISABLED' });
    if (!trustedOrigin(request.headers.origin)) return reply.code(403).send({ code: 'ORIGIN_DENIED' });
    try {
      const p = await principal(request);
      if (!p) return reply.code(401).send({ code: 'UNAUTHENTICATED_OR_NO_WORKSPACE' });
      if (p.role !== 'owner') return reply.code(403).send({ code: 'FORBIDDEN' });
      const { personId, documentId } = request.params as { personId: string; documentId: string };
      if (!ID.test(personId) || !ID.test(documentId) || !await activePerson(pool, p.workspaceId, personId)) return reply.code(404).send({ code: 'NOT_FOUND' });
      const raw = bodyObject(request.body);
      if (!raw) return reply.code(400).send({ code: 'INVALID_BODY' });
      const fields = documentPayload(raw);
      if (!fields) return reply.code(400).send({ code: 'INVALID_DOCUMENT_FIELDS' });
      const result = await pool.query(
        `UPDATE public."personDocument"
            SET "documentType" = $1, "documentNumber" = $2, "issuingCountry" = $3,
                "issueDate" = $4, "validUntil" = $5, mrz = $6, "updatedAt" = NOW()
          WHERE id = $7 AND "personId" = $8 AND "workspaceId" = $9 AND "deletedAt" IS NULL
          RETURNING id, "personId", "documentType", "documentNumber", "issuingCountry", "issueDate", "validUntil", mrz, "updatedAt"`,
        [fields.documentType, fields.documentNumber, fields.issuingCountry, fields.issueDate,
          fields.validUntil, fields.mrz, documentId, personId, p.workspaceId],
      );
      if (!result.rows[0]) return reply.code(404).send({ code: 'NOT_FOUND' });
      return reply.send({ success: true, document: result.rows[0] });
    } catch (error) {
      if ((error as { code?: string }).code === '23505') return reply.code(409).send({ code: 'DOCUMENT_CONFLICT' });
      return fail(request, reply, error);
    }
  });

  app.delete('/api/workspace/people/:personId/documents/:documentId', async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    if (process.env.SCANVIORA_AUTH_PHASE1 !== '1') return reply.code(503).send({ code: 'AUTH_DISABLED' });
    if (!trustedOrigin(request.headers.origin)) return reply.code(403).send({ code: 'ORIGIN_DENIED' });
    const { personId, documentId } = request.params as { personId: string; documentId: string };
    if (!ID.test(personId) || !ID.test(documentId)) return reply.code(404).send({ code: 'NOT_FOUND' });
    if (bodyObject(request.body)?.confirmation !== CONFIRM_DELETE) return reply.code(400).send({ code: 'CONFIRMATION_REQUIRED' });
    const client = await pool.connect().catch(() => null);
    if (!client) return reply.code(503).send({ code: 'DATABASE_UNAVAILABLE' });
    try {
      const p = await principal(request);
      if (!p) return reply.code(401).send({ code: 'UNAUTHENTICATED_OR_NO_WORKSPACE' });
      if (p.role !== 'owner') return reply.code(403).send({ code: 'FORBIDDEN' });
      await client.query('BEGIN');
      if (!await activePerson(client, p.workspaceId, personId)) {
        await client.query('ROLLBACK');
        return reply.code(404).send({ code: 'NOT_FOUND' });
      }
      const document = await client.query(
        `UPDATE public."personDocument"
            SET "deletedAt" = NOW(), "updatedAt" = NOW()
          WHERE id = $1 AND "personId" = $2 AND "workspaceId" = $3 AND "deletedAt" IS NULL
          RETURNING id`,
        [documentId, personId, p.workspaceId],
      );
      if (document.rowCount !== 1) {
        await client.query('ROLLBACK');
        return reply.code(404).send({ code: 'NOT_FOUND_OR_ALREADY_TRASHED' });
      }
      const scans = await client.query(
        `UPDATE public.scan SET "deletedAt" = NOW()
          WHERE "personId" = $1 AND "workspaceId" = $2 AND "personDocumentId" = $3 AND "deletedAt" IS NULL
          RETURNING id`,
        [personId, p.workspaceId, documentId],
      );
      await client.query('COMMIT');
      return reply.send({ success: true, documentId, scansTrashed: scans.rowCount ?? 0 });
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {});
      return fail(request, reply, error);
    } finally { client.release(); }
  });

  app.get('/api/workspace/people/:personId/document-trash', async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    if (process.env.SCANVIORA_AUTH_PHASE1 !== '1') return reply.code(503).send({ code: 'AUTH_DISABLED' });
    try {
      const p = await principal(request);
      if (!p) return reply.code(401).send({ code: 'UNAUTHENTICATED_OR_NO_WORKSPACE' });
      if (p.role !== 'owner') return reply.code(403).send({ code: 'FORBIDDEN' });
      const { personId } = request.params as { personId: string };
      if (!ID.test(personId)) return reply.code(404).send({ code: 'NOT_FOUND' });
      const documents = await pool.query(
        `SELECT d.id, d."documentType", d."documentNumber", d."deletedAt",
                (SELECT COUNT(*)::int FROM public.scan s WHERE s."personDocumentId" = d.id AND s."workspaceId" = d."workspaceId" AND s."deletedAt" IS NOT NULL) AS scans
           FROM public."personDocument" d
          WHERE d."personId" = $1 AND d."workspaceId" = $2 AND d."deletedAt" IS NOT NULL
          ORDER BY d."deletedAt" DESC LIMIT 200`,
        [personId, p.workspaceId],
      );
      const scans = await pool.query(
        `SELECT s.id, s."personDocumentId", s."originalFileName" AS "fileName", s."deletedAt"
           FROM public.scan s
          WHERE s."personId" = $1 AND s."workspaceId" = $2 AND s."deletedAt" IS NOT NULL
            AND (s."personDocumentId" IS NULL OR NOT EXISTS (
              SELECT 1 FROM public."personDocument" d
               WHERE d.id = s."personDocumentId" AND d."workspaceId" = s."workspaceId" AND d."deletedAt" IS NOT NULL
            ))
          ORDER BY s."deletedAt" DESC LIMIT 200`,
        [personId, p.workspaceId],
      );
      return reply.send({ success: true, documents: documents.rows, scans: scans.rows });
    } catch (error) { return fail(request, reply, error); }
  });

  app.post('/api/workspace/people/:personId/documents/:documentId/restore', async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    if (process.env.SCANVIORA_AUTH_PHASE1 !== '1') return reply.code(503).send({ code: 'AUTH_DISABLED' });
    if (!trustedOrigin(request.headers.origin)) return reply.code(403).send({ code: 'ORIGIN_DENIED' });
    try {
      const p = await principal(request);
      if (!p) return reply.code(401).send({ code: 'UNAUTHENTICATED_OR_NO_WORKSPACE' });
      if (p.role !== 'owner') return reply.code(403).send({ code: 'FORBIDDEN' });
      const { personId, documentId } = request.params as { personId: string; documentId: string };
      if (!ID.test(personId) || !ID.test(documentId) || !await activePerson(pool, p.workspaceId, personId)) return reply.code(404).send({ code: 'NOT_FOUND' });
      if (bodyObject(request.body)?.confirmation !== CONFIRM_RESTORE) return reply.code(400).send({ code: 'CONFIRMATION_REQUIRED' });
      const client = await pool.connect().catch(() => null);
      if (!client) return reply.code(503).send({ code: 'DATABASE_UNAVAILABLE' });
      try {
        await client.query('BEGIN');
        const document = await client.query(
          `UPDATE public."personDocument"
              SET "deletedAt" = NULL, "updatedAt" = NOW()
            WHERE id = $1 AND "personId" = $2 AND "workspaceId" = $3 AND "deletedAt" IS NOT NULL
            RETURNING id`,
          [documentId, personId, p.workspaceId],
        );
        if (document.rowCount !== 1) {
          await client.query('ROLLBACK');
          return reply.code(404).send({ code: 'NOT_FOUND_OR_NOT_TRASHED' });
        }
        const scans = await client.query(
          `UPDATE public.scan SET "deletedAt" = NULL
            WHERE "personId" = $1 AND "workspaceId" = $2 AND "personDocumentId" = $3 AND "deletedAt" IS NOT NULL
            RETURNING id`,
          [personId, p.workspaceId, documentId],
        );
        await client.query('COMMIT');
        return reply.send({ success: true, documentId, scansRestored: scans.rowCount ?? 0 });
      } catch (error) {
        await client.query('ROLLBACK').catch(() => {});
        return fail(request, reply, error);
      } finally {
        client.release();
      }
    } catch (error) { return fail(request, reply, error); }
  });

  app.get('/api/workspace/people/:personId/scans', async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    if (process.env.SCANVIORA_AUTH_PHASE1 !== '1') return reply.code(503).send({ code: 'AUTH_DISABLED' });
    try {
      const p = await principal(request);
      if (!p) return reply.code(401).send({ code: 'UNAUTHENTICATED_OR_NO_WORKSPACE' });
      if (p.role !== 'owner') return reply.code(403).send({ code: 'FORBIDDEN' });
      const { personId } = request.params as { personId: string };
      if (!ID.test(personId) || !await activePerson(pool, p.workspaceId, personId)) return reply.code(404).send({ code: 'NOT_FOUND' });
      const result = await pool.query(
        `SELECT s.id, s."personDocumentId", s."originalFileName" AS "fileName", s."mimeType",
                s."ocrConfidence" AS confidence, s."ocrProvider" AS provider, s."createdAt"
           FROM public.scan s
           LEFT JOIN public."personDocument" d
             ON d.id = s."personDocumentId" AND d."personId" = s."personId" AND d."workspaceId" = s."workspaceId"
          WHERE s."personId" = $1 AND s."workspaceId" = $2 AND s."deletedAt" IS NULL
            AND (s."personDocumentId" IS NULL OR d.id IS NOT NULL AND d."deletedAt" IS NULL)
          ORDER BY s."createdAt" DESC LIMIT 200`,
        [personId, p.workspaceId],
      );
      return reply.send({ success: true, scans: result.rows });
    } catch (error) { return fail(request, reply, error); }
  });

  app.patch('/api/workspace/people/:personId/scans/:scanId', async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    if (process.env.SCANVIORA_AUTH_PHASE1 !== '1') return reply.code(503).send({ code: 'AUTH_DISABLED' });
    if (!trustedOrigin(request.headers.origin)) return reply.code(403).send({ code: 'ORIGIN_DENIED' });
    try {
      const p = await principal(request);
      if (!p) return reply.code(401).send({ code: 'UNAUTHENTICATED_OR_NO_WORKSPACE' });
      if (p.role !== 'owner') return reply.code(403).send({ code: 'FORBIDDEN' });
      const { personId, scanId } = request.params as { personId: string; scanId: string };
      if (!ID.test(personId) || !ID.test(scanId) || !await activePerson(pool, p.workspaceId, personId)) return reply.code(404).send({ code: 'NOT_FOUND' });
      const raw = bodyObject(request.body);
      if (!raw || !raw.extractedData || typeof raw.extractedData !== 'object' || Array.isArray(raw.extractedData)) {
        return reply.code(400).send({ code: 'EXTRACTED_DATA_REQUIRED' });
      }
      const serialized = JSON.stringify(raw.extractedData);
      if (serialized.length > 30000) return reply.code(413).send({ code: 'EXTRACTED_DATA_TOO_LARGE' });
      const result = await pool.query(
        `UPDATE public.scan SET "extractedData" = $1::json
          WHERE id = $2 AND "personId" = $3 AND "workspaceId" = $4 AND "deletedAt" IS NULL
          RETURNING id, "personId", "personDocumentId", "originalFileName" AS "fileName", "mimeType",
                    "ocrConfidence" AS confidence, "ocrProvider" AS provider, "createdAt"`,
        [serialized, scanId, personId, p.workspaceId],
      );
      if (!result.rows[0]) return reply.code(404).send({ code: 'NOT_FOUND' });
      return reply.send({ success: true, scan: result.rows[0] });
    } catch (error) { return fail(request, reply, error); }
  });

  app.delete('/api/workspace/people/:personId/scans/:scanId', async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    if (process.env.SCANVIORA_AUTH_PHASE1 !== '1') return reply.code(503).send({ code: 'AUTH_DISABLED' });
    if (!trustedOrigin(request.headers.origin)) return reply.code(403).send({ code: 'ORIGIN_DENIED' });
    try {
      const p = await principal(request);
      if (!p) return reply.code(401).send({ code: 'UNAUTHENTICATED_OR_NO_WORKSPACE' });
      if (p.role !== 'owner') return reply.code(403).send({ code: 'FORBIDDEN' });
      const { personId, scanId } = request.params as { personId: string; scanId: string };
      if (!ID.test(personId) || !ID.test(scanId) || !await activePerson(pool, p.workspaceId, personId)) return reply.code(404).send({ code: 'NOT_FOUND' });
      if (bodyObject(request.body)?.confirmation !== CONFIRM_DELETE) return reply.code(400).send({ code: 'CONFIRMATION_REQUIRED' });
      const result = await pool.query(
        `UPDATE public.scan SET "deletedAt" = NOW()
          WHERE id = $1 AND "personId" = $2 AND "workspaceId" = $3 AND "deletedAt" IS NULL
          RETURNING id`,
        [scanId, personId, p.workspaceId],
      );
      if (result.rowCount !== 1) return reply.code(404).send({ code: 'NOT_FOUND_OR_ALREADY_TRASHED' });
      return reply.send({ success: true, scanId });
    } catch (error) { return fail(request, reply, error); }
  });

  app.get('/api/workspace/people/:personId/scan-trash', async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    if (process.env.SCANVIORA_AUTH_PHASE1 !== '1') return reply.code(503).send({ code: 'AUTH_DISABLED' });
    try {
      const p = await principal(request);
      if (!p) return reply.code(401).send({ code: 'UNAUTHENTICATED_OR_NO_WORKSPACE' });
      if (p.role !== 'owner') return reply.code(403).send({ code: 'FORBIDDEN' });
      const { personId } = request.params as { personId: string };
      if (!ID.test(personId)) return reply.code(404).send({ code: 'NOT_FOUND' });
      const result = await pool.query(
        `SELECT s.id, s."personDocumentId", s."originalFileName" AS "fileName", s."deletedAt"
           FROM public.scan s
          WHERE s."personId" = $1 AND s."workspaceId" = $2 AND s."deletedAt" IS NOT NULL
            AND (s."personDocumentId" IS NULL OR NOT EXISTS (
              SELECT 1 FROM public."personDocument" d
               WHERE d.id = s."personDocumentId" AND d."workspaceId" = s."workspaceId" AND d."deletedAt" IS NOT NULL
            ))
          ORDER BY s."deletedAt" DESC LIMIT 200`,
        [personId, p.workspaceId],
      );
      return reply.send({ success: true, scans: result.rows });
    } catch (error) { return fail(request, reply, error); }
  });

  app.post('/api/workspace/people/:personId/scans/:scanId/restore', async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    if (process.env.SCANVIORA_AUTH_PHASE1 !== '1') return reply.code(503).send({ code: 'AUTH_DISABLED' });
    if (!trustedOrigin(request.headers.origin)) return reply.code(403).send({ code: 'ORIGIN_DENIED' });
    try {
      const p = await principal(request);
      if (!p) return reply.code(401).send({ code: 'UNAUTHENTICATED_OR_NO_WORKSPACE' });
      if (p.role !== 'owner') return reply.code(403).send({ code: 'FORBIDDEN' });
      const { personId, scanId } = request.params as { personId: string; scanId: string };
      if (!ID.test(personId) || !ID.test(scanId) || !await activePerson(pool, p.workspaceId, personId)) return reply.code(404).send({ code: 'NOT_FOUND' });
      if (bodyObject(request.body)?.confirmation !== CONFIRM_RESTORE) return reply.code(400).send({ code: 'CONFIRMATION_REQUIRED' });
      const result = await pool.query(
        `UPDATE public.scan s SET "deletedAt" = NULL
          WHERE s.id = $1 AND s."personId" = $2 AND s."workspaceId" = $3 AND s."deletedAt" IS NOT NULL
            AND (s."personDocumentId" IS NULL OR EXISTS (
              SELECT 1 FROM public."personDocument" d
               WHERE d.id = s."personDocumentId" AND d."workspaceId" = s."workspaceId" AND d."deletedAt" IS NULL
            ))
          RETURNING s.id`,
        [scanId, personId, p.workspaceId],
      );
      if (result.rowCount !== 1) return reply.code(409).send({ code: 'DOCUMENT_MUST_BE_RESTORED_FIRST' });
      return reply.send({ success: true, scanId });
    } catch (error) { return fail(request, reply, error); }
  });
}