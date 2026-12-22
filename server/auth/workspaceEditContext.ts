import type { FastifyInstance, FastifyRequest } from 'fastify';
import { fromNodeHeaders } from 'better-auth/node';
import { Pool } from 'pg';
import { auth } from './auth';

const pool = new Pool({ connectionString: process.env.DATABASE_URL, options: '-c search_path=auth', max: 4 });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const TYPES = new Set(['passport', 'national_id', 'residence_permit', 'visa']);

function text(value: unknown, max = 100): string | null {
  if (typeof value !== 'string') return null;
  const result = value.trim().replace(/\s+/g, ' ');
  return result && result.length <= max && !/[\u0000-\u001f\u007f]/.test(result) ? result : null;
}
function optional(value: unknown, max = 100): string | null | undefined {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value !== 'string') return undefined;
  const result = value.trim().replace(/\s+/g, ' ');
  return !result ? null : result.length <= max && !/[\u0000-\u001f\u007f]/.test(result) ? result : undefined;
}
function isoDate(value: unknown): string | null | undefined {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value.trim())) return undefined;
  const date = value.trim();
  const [year, month, day] = date.split('-').map(Number);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  return parsed.getUTCFullYear() === year && parsed.getUTCMonth() === month - 1 && parsed.getUTCDate() === day ? date : undefined;
}
function trustedOrigin(origin: unknown): boolean {
  return typeof origin === 'string' && (process.env.SCANVIORA_AUTH_TRUSTED_ORIGINS || 'http://127.0.0.1:5173')
    .split(',').map((item) => item.trim()).filter(Boolean).includes(origin);
}
async function principal(request: FastifyRequest): Promise<{ workspaceId: string; role: string } | null> {
  const session = await auth.api.getSession({ headers: fromNodeHeaders(request.headers), query: { disableCookieCache: true } });
  if (!session?.session || !session.user?.id || (process.env.SCANVIORA_REQUIRE_EMAIL_VERIFICATION === '1' && session.user.emailVerified !== true)) return null;
  const result = await pool.query(
    `SELECT wm."workspaceId", wm.role FROM auth.workspace_member wm
       JOIN auth.workspace w ON w.id=wm."workspaceId" WHERE wm."userId"=$1 LIMIT 2`,
    [session.user.id],
  );
  return result.rowCount === 1 ? result.rows[0] as { workspaceId: string; role: string } : null;
}

type EditRow = {
  personId: string; firstName: string; lastName: string; birthDate: string | null; sex: string | null; nationality: string | null;
  documentId: string | null; documentType: string | null; documentNumber: string | null; issuingCountry: string | null;
  issueDate: string | null; validUntil: string | null; mrz: string | null; scanId: string; fileName: string;
  mimeType: string | null; filePath: string | null; extractedData: Record<string, unknown> | null;
};

async function loadEditRow(workspaceId: string, personId: string, scanId: string): Promise<EditRow | null> {
  const result = await pool.query(
    `SELECT p.id AS "personId", p."firstName", p."lastName", to_char(p."birthDate",'YYYY-MM-DD') AS "birthDate",
            p.sex, p.nationality, d.id AS "documentId", d."documentType", d."documentNumber", d."issuingCountry",
            to_char(d."issueDate",'YYYY-MM-DD') AS "issueDate", to_char(d."validUntil",'YYYY-MM-DD') AS "validUntil", d.mrz,
            s.id AS "scanId", s."originalFileName" AS "fileName", s."mimeType", s."filePath", s."extractedData"
       FROM public.scan s
       JOIN public.person p ON p.id=s."personId" AND p."workspaceId"=s."workspaceId"
       LEFT JOIN public."personDocument" d ON d.id=s."personDocumentId" AND d."personId"=s."personId"
         AND d."workspaceId"=s."workspaceId" AND d."deletedAt" IS NULL
      WHERE s.id=$1 AND s."personId"=$2 AND s."workspaceId"=$3 AND s."deletedAt" IS NULL
        AND NOT EXISTS (SELECT 1 FROM public.scanviora_person_trash t WHERE t."personId"=p.id::text AND t."workspaceId"=p."workspaceId"::text)
      LIMIT 1`,
    [scanId, personId, workspaceId],
  );
  return result.rows[0] as EditRow | undefined ?? null;
}

function responseFor(row: EditRow, workspaceId: string) {
  const source = row.extractedData && typeof row.extractedData === 'object' ? row.extractedData : {};
  const confirmed = source.confirmedFields && typeof source.confirmedFields === 'object' && !Array.isArray(source.confirmedFields)
    ? source.confirmedFields as Record<string, unknown> : source;
  const pick = (key: string): string => {
    const direct = key === 'firstName' || key === 'lastName' || key === 'birthDate' || key === 'sex' || key === 'nationality'
      ? (row as unknown as Record<string, unknown>)[key]
      : (row as unknown as Record<string, unknown>)[key];
    const value = direct ?? confirmed[key];
    return typeof value === 'string' ? value : '';
  };
  const ext = row.mimeType === 'image/jpeg' ? 'jpg' : row.mimeType === 'image/png' ? 'png' : row.mimeType === 'image/webp' ? 'webp' : null;
  const expected = ext ? `workspaces/${workspaceId}/scans/${row.scanId}.${ext}` : null;
    const imageAvailable = row.filePath === expected
      || (/^batchv2_[a-f0-9]{40}$/.test(row.scanId) && Boolean(row.filePath));
    const imageUrl = expected && imageAvailable ? `/api/workspace/people/${row.personId}/scans/${row.scanId}/preview` : null;
  return {
    success: true, mode: 'global' as const, contractId: null, contractType: row.documentType,
    status: 'saved', editable: true, personId: row.personId, scanId: row.scanId,
    imageUrl, originalFileName: row.fileName,
    fields: {
      firstName: pick('firstName'), lastName: pick('lastName'), birthDate: pick('birthDate'), sex: pick('sex'), nationality: pick('nationality'),
      documentType: pick('documentType'), documentNumber: pick('documentNumber'), issueDate: pick('issueDate'),
      validUntil: pick('validUntil'), issuingCountry: pick('issuingCountry'), mrz: pick('mrz'),
    },
  };
}

export function registerWorkspaceEditContextRoutes(app: FastifyInstance): void {
  app.get('/api/workspace/people/:personId/scans/:scanId/edit-context', async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    const { personId, scanId } = request.params as { personId: string; scanId: string };
    if (!UUID.test(personId) || !UUID.test(scanId)) return reply.code(404).send({ code: 'NOT_FOUND' });
    try {
      const scope = await principal(request);
      if (!scope) return reply.code(401).send({ code: 'UNAUTHENTICATED_OR_NO_WORKSPACE' });
      if (scope.role !== 'owner') return reply.code(403).send({ code: 'FORBIDDEN' });
      const row = await loadEditRow(scope.workspaceId, personId, scanId);
      if (!row) return reply.code(404).send({ code: 'NOT_FOUND' });
      return reply.send(responseFor(row, scope.workspaceId));
    } catch (error) {
      request.log.error({ err: error }, 'Workspace edit context failed');
      return reply.code(503).send({ code: 'EDIT_CONTEXT_UNAVAILABLE' });
    }
  });

  app.patch('/api/workspace/people/:personId/scans/:scanId/corrected-fields', async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    if (!trustedOrigin(request.headers.origin)) return reply.code(403).send({ code: 'ORIGIN_DENIED' });
    const { personId, scanId } = request.params as { personId: string; scanId: string };
    if (!UUID.test(personId) || !UUID.test(scanId)) return reply.code(404).send({ code: 'NOT_FOUND' });
    const body = request.body && typeof request.body === 'object' && !Array.isArray(request.body)
      ? request.body as Record<string, unknown> : null;
    const input = body?.fields && typeof body.fields === 'object' && !Array.isArray(body.fields)
      ? body.fields as Record<string, unknown> : null;
    if (!input) return reply.code(400).send({ code: 'FIELDS_REQUIRED' });
    const firstName = text(input.firstName);
    const lastName = text(input.lastName);
    const birthDate = isoDate(input.birthDate);
    const sex = optional(input.sex, 40);
    const nationality = optional(input.nationality, 80);
    const documentType = text(input.documentType, 40);
    const documentNumber = text(input.documentNumber, 90)?.toUpperCase() ?? null;
    const issueDate = isoDate(input.issueDate);
    const validUntil = isoDate(input.validUntil);
    const issuingCountry = optional(input.issuingCountry, 80);
    const mrz = optional(input.mrz, 1000);
    if (!firstName || !lastName || birthDate === undefined || sex === undefined || nationality === undefined ||
        !documentType || !TYPES.has(documentType) || !documentNumber || issueDate === undefined || validUntil === undefined ||
        issuingCountry === undefined || mrz === undefined) {
      return reply.code(400).send({ code: 'INVALID_DOCUMENT_FIELDS' });
    }
    const client = await pool.connect().catch(() => null);
    if (!client) return reply.code(503).send({ code: 'DATABASE_UNAVAILABLE' });
    try {
      await client.query('BEGIN');
      const scope = await principal(request);
      if (!scope) { await client.query('ROLLBACK'); return reply.code(401).send({ code: 'UNAUTHENTICATED_OR_NO_WORKSPACE' }); }
      if (scope.role !== 'owner') { await client.query('ROLLBACK'); return reply.code(403).send({ code: 'FORBIDDEN' }); }
      const row = await loadEditRow(scope.workspaceId, personId, scanId);
      if (!row) { await client.query('ROLLBACK'); return reply.code(404).send({ code: 'NOT_FOUND' }); }
      if (row.documentId) {
        const conflict = await client.query(
          `SELECT id, "personId" FROM public."personDocument"
            WHERE "workspaceId"=$1 AND "documentType"=$2 AND "documentNumber"=$3
              AND "issuingCountry" IS NOT DISTINCT FROM $4 AND id<>$5 AND "deletedAt" IS NULL LIMIT 1`,
          [scope.workspaceId, documentType, documentNumber, issuingCountry ?? null, row.documentId],
        );
        if (conflict.rows[0]) {
          await client.query('ROLLBACK');
          return reply.code(409).send({ code: 'DOCUMENT_IDENTITY_CONFLICT', personId: conflict.rows[0].personId });
        }
      }
      await client.query(
        `UPDATE public.person SET "firstName"=$1,"lastName"=$2,"birthDate"=$3::date,sex=$4,nationality=$5,"updatedAt"=NOW()
          WHERE id=$6 AND "workspaceId"=$7`,
        [firstName, lastName, birthDate, sex, nationality, personId, scope.workspaceId],
      );
      if (row.documentId) {
        await client.query(
          `UPDATE public."personDocument" SET "documentType"=$1,"documentNumber"=$2,"issuingCountry"=$3,
             "issueDate"=$4::date,"validUntil"=$5::date,mrz=$6,"updatedAt"=NOW()
           WHERE id=$7 AND "personId"=$8 AND "workspaceId"=$9`,
          [documentType, documentNumber, issuingCountry, issueDate, validUntil, mrz, row.documentId, personId, scope.workspaceId],
        );
      }
      const correctedFields = { firstName, lastName, birthDate, sex, nationality, documentType, documentNumber, issuingCountry, issueDate, validUntil, mrz };
      await client.query(
        `UPDATE public.scan
            SET "extractedData"=(COALESCE("extractedData"::jsonb,'{}'::jsonb) || $1::jsonb)::json
          WHERE id=$2 AND "personId"=$3 AND "workspaceId"=$4 AND "deletedAt" IS NULL`,
        [JSON.stringify({ confirmedFields: correctedFields, correctedFields, correctedAt: new Date().toISOString() }), scanId, personId, scope.workspaceId],
      );
      await client.query('COMMIT');
      return reply.send({ success: true, personId, scanId, documentId: row.documentId, fields: correctedFields });
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {});
      const code = (error as { code?: string }).code;
      if (code === '23505') return reply.code(409).send({ code: 'DOCUMENT_IDENTITY_CONFLICT' });
      request.log.error({ err: error }, 'Workspace correction failed');
      return reply.code(503).send({ code: 'CORRECTION_UNAVAILABLE' });
    } finally { client.release(); }
  });
}
