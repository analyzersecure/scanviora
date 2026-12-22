import type { FastifyInstance, FastifyRequest } from 'fastify';
import { fromNodeHeaders } from 'better-auth/node';
import { Pool } from 'pg';
import { randomUUID } from 'node:crypto';
import { auth } from './auth';

// Stage 2B.1 only: a completely separate, tightly allowlisted, tenant-scoped
// API. Old /api/history, /api/person, image, OCR, batch, contracts, and Drive
// routes MUST remain behind the global HTTP 423 gate.
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  options: '-c search_path=auth',
  max: 4,
  connectionTimeoutMillis: 5000,
});

async function resolvePrincipal(request: FastifyRequest): Promise<{ workspaceId: string; role: string } | null> {
  const session = await auth.api.getSession({
    headers: fromNodeHeaders(request.headers),
    query: { disableCookieCache: true },
  });
  if (!session?.session || !session.user?.id || (process.env.SCANVIORA_REQUIRE_EMAIL_VERIFICATION === '1' && session.user.emailVerified !== true)) return null;
  const membership = await pool.query(
    `SELECT wm."workspaceId", wm.role
       FROM auth.workspace_member AS wm
       JOIN auth.workspace AS w ON w.id = wm."workspaceId"
      WHERE wm."userId" = $1 LIMIT 1`,
    [session.user.id],
  );
  if (membership.rowCount !== 1) return null; // No tenant assigned: fail closed.
  return membership.rows[0] as { workspaceId: string; role: string };
}

function trustedOrigin(origin: unknown): boolean {
  if (typeof origin !== 'string') return false;
  const trusted = (process.env.SCANVIORA_AUTH_TRUSTED_ORIGINS || 'http://127.0.0.1:5173')
    .split(',').map(value => value.trim()).filter(Boolean);
  return trusted.includes(origin);
}

function normalName(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim().replace(/\s+/g, ' ');
  if (trimmed.length < 1 || trimmed.length > 100 || /[\u0000-\u001f\u007f]/.test(trimmed)) return null;
  return trimmed;
}

function optionalName(value: unknown, max = 80): string | null {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value !== 'string') return undefined as never;
  const trimmed = value.trim().replace(/\s+/g, ' ');
  return trimmed && trimmed.length <= max && !/[\u0000-\u001f\u007f]/.test(trimmed) ? trimmed : null;
}

function isoDate(value: unknown): string | null | undefined {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value.trim())) return undefined;
  const result = value.trim();
  const [year, month, day] = result.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day ? result : undefined;
}

function unavailable(reply: any, request: FastifyRequest, error: unknown) {
  request.log.error({ err: error }, 'Workspace scoped API unavailable');
  return reply.code(503).send({ code: 'WORKSPACE_DATA_UNAVAILABLE' });
}

export function registerScanvioraWorkspaceDataRoutes(app: FastifyInstance): void {
  // SCANVIORA_PERSON_TRASH_WS_V1: non-destructive tenant-scoped person archive.
  // Requires migration SQL in tools/person-trash-migration.sql before deployment.
  app.get('/api/workspace/people-trash', async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    if (process.env.SCANVIORA_AUTH_PHASE1 !== '1') return reply.code(503).send({ code: 'AUTH_DISABLED' });
    try {
      const p = await resolvePrincipal(request);
      if (!p) return reply.code(401).send({ code: 'UNAUTHENTICATED_OR_NO_WORKSPACE' });
      if (p.role !== 'owner') return reply.code(403).send({ code: 'FORBIDDEN' });
      const r = await pool.query(`SELECT t."personId", p."firstName", p."lastName", t."deletedAt",
        (t."deletedAt" + interval '7 days') AS "expiresAt",
        (SELECT COUNT(*)::int FROM public."personDocument" d WHERE d."workspaceId"::text=t."workspaceId" AND d."personId"::text=t."personId") AS documents,
        (SELECT COUNT(*)::int FROM public.scan s WHERE s."workspaceId"::text=t."workspaceId" AND s."personId"::text=t."personId") AS scans
        FROM public.scanviora_person_trash t JOIN public.person p ON p.id::text=t."personId" AND p."workspaceId"::text=t."workspaceId"
        WHERE t."workspaceId"=$1 ORDER BY t."deletedAt" DESC LIMIT 100`, [p.workspaceId]);
      return reply.send({success:true,entries:r.rows.map(x=>({
        personId:x.personId, displayName:[x.firstName,x.lastName].filter(Boolean).join(' '),
        deletedAt:x.deletedAt,expiresAt:x.expiresAt,documents:x.documents,scans:x.scans,
        contracts:0,legalHold:true,state:'blocked',canRestore:true
      }))});
    } catch(error) { return unavailable(reply,request,error); }
  });
  app.post('/api/workspace/people-trash/:personId', async(request,reply)=>{
    reply.header('Cache-Control','no-store');
    if (process.env.SCANVIORA_AUTH_PHASE1 !== '1') return reply.code(503).send({code:'AUTH_DISABLED'});
    if (!trustedOrigin(request.headers.origin)) return reply.code(403).send({code:'ORIGIN_DENIED'});
    try {
      const p=await resolvePrincipal(request);
      if (!p) return reply.code(401).send({code:'UNAUTHENTICATED_OR_NO_WORKSPACE'});
      if (p.role !== 'owner') return reply.code(403).send({code:'FORBIDDEN'});
      const {personId}=request.params as {personId:string};
      if (!/^[0-9a-f-]{36}$/i.test(personId)) return reply.code(404).send({code:'NOT_FOUND'});
      if ((request.body as {confirmation?:unknown}|null)?.confirmation !== 'УДАЛИТЬ') return reply.code(400).send({code:'CONFIRMATION_REQUIRED'});
      const r=await pool.query(`INSERT INTO public.scanviora_person_trash ("personId","workspaceId")
        SELECT id::text,"workspaceId"::text FROM public.person WHERE id=$1 AND "workspaceId"=$2
        ON CONFLICT ("personId","workspaceId") DO NOTHING RETURNING "personId"`,[personId,p.workspaceId]);
      if (r.rowCount!==1) return reply.code(404).send({code:'NOT_FOUND_OR_ALREADY_TRASHED'});
      return reply.send({success:true,personId});
    }catch(error){return unavailable(reply,request,error);}
  });
  app.post('/api/workspace/people-trash/:personId/restore',async(request,reply)=>{
    reply.header('Cache-Control','no-store');
    if (process.env.SCANVIORA_AUTH_PHASE1 !== '1') return reply.code(503).send({code:'AUTH_DISABLED'});
    if (!trustedOrigin(request.headers.origin)) return reply.code(403).send({code:'ORIGIN_DENIED'});
    try{
      const p=await resolvePrincipal(request);
      if (!p) return reply.code(401).send({code:'UNAUTHENTICATED_OR_NO_WORKSPACE'});
      if (p.role!=='owner') return reply.code(403).send({code:'FORBIDDEN'});
      const {personId}=request.params as {personId:string};
      if (!/^[0-9a-f-]{36}$/i.test(personId)) return reply.code(404).send({code:'NOT_FOUND'});
      if ((request.body as {confirmation?:unknown}|null)?.confirmation !== 'ВОССТАНОВИТЬ') return reply.code(400).send({code:'CONFIRMATION_REQUIRED'});
      const r=await pool.query(`DELETE FROM public.scanviora_person_trash t WHERE t."personId"=$1 AND t."workspaceId"=$2
       AND EXISTS (SELECT 1 FROM public.person p WHERE p.id::text=t."personId" AND p."workspaceId"::text=t."workspaceId") RETURNING t."personId"`,[personId,p.workspaceId]);
      if (r.rowCount!==1) return reply.code(404).send({code:'NOT_FOUND'});
      return reply.send({success:true,personId});
    }catch(error){return unavailable(reply,request,error);}
  });
  app.get('/api/workspace/people', async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    if (process.env.SCANVIORA_AUTH_PHASE1 !== '1') return reply.code(503).send({ code: 'AUTH_DISABLED' });
    try {
      const principal = await resolvePrincipal(request);
      if (!principal) return reply.code(401).send({ code: 'UNAUTHENTICATED_OR_NO_WORKSPACE' });
      const result = await pool.query(
        `SELECT id, "firstName", "lastName", "createdAt" FROM public.person
          WHERE "workspaceId" = $1 AND NOT EXISTS (SELECT 1 FROM public.scanviora_person_trash t WHERE t."personId" = public.person.id::text AND t."workspaceId" = public.person."workspaceId"::text) ORDER BY "createdAt" DESC LIMIT 100`,
        [principal.workspaceId],
      );
      return reply.send({ people: result.rows, limit: 100 });
    } catch (error) { return unavailable(reply, request, error); }
  });

  app.post('/api/workspace/people', async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    if (process.env.SCANVIORA_AUTH_PHASE1 !== '1') return reply.code(503).send({ code: 'AUTH_DISABLED' });
    if (!trustedOrigin(request.headers.origin)) return reply.code(403).send({ code: 'ORIGIN_DENIED' });
    try {
      const principal = await resolvePrincipal(request);
      if (!principal) return reply.code(401).send({ code: 'UNAUTHENTICATED_OR_NO_WORKSPACE' });
      if (principal.role !== 'owner') return reply.code(403).send({ code: 'FORBIDDEN' });
      const body = request.body;
      if (!body || typeof body !== 'object' || Array.isArray(body)) return reply.code(400).send({ code: 'INVALID_BODY' });
      const fields = body as Record<string, unknown>;
      const allowed = new Set(['firstName', 'lastName', 'birthDate', 'sex', 'nationality']);
      if (Object.keys(fields).some(k => !allowed.has(k))) return reply.code(400).send({ code: 'UNEXPECTED_FIELD' });
      const firstName = normalName(fields.firstName);
      const lastName = normalName(fields.lastName);
      const birthDate = isoDate(fields.birthDate);
      const sex = fields.sex === undefined ? null : optionalName(fields.sex, 40);
      const nationality = fields.nationality === undefined ? null : optionalName(fields.nationality, 80);
      if (!firstName || !lastName || birthDate === undefined || sex === undefined || nationality === undefined) {
        return reply.code(400).send({ code: 'INVALID_PERSON_FIELDS' });
      }
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [
          `scanviora-person:${principal.workspaceId}:${firstName.toLowerCase()}:${lastName.toLowerCase()}:${birthDate ?? ''}`,
        ]);
        if (birthDate) {
          const duplicate = await client.query(
            `SELECT id FROM public.person
              WHERE "workspaceId" = $1 AND "birthDate" = $2::date
                AND lower(trim("firstName")) = lower($3) AND lower(trim("lastName")) = lower($4)
                AND NOT EXISTS (SELECT 1 FROM public.scanviora_person_trash t WHERE t."personId" = public.person.id::text AND t."workspaceId" = public.person."workspaceId"::text)
              LIMIT 1`,
            [principal.workspaceId, birthDate, firstName, lastName],
          );
          if (duplicate.rows[0]) {
            await client.query('ROLLBACK');
            return reply.code(409).send({ code: 'PERSON_ALREADY_EXISTS', personId: duplicate.rows[0].id });
          }
        }
        const id = randomUUID();
        const result = await client.query(
          `INSERT INTO public.person (id, "firstName", "lastName", "birthDate", sex, nationality, "workspaceId", "updatedAt")
           VALUES ($1, $2, $3, $4, $5, $6, $7, NOW())
           RETURNING id, "firstName", "lastName", "birthDate", sex, nationality, "createdAt"`,
          [id, firstName, lastName, birthDate, sex, nationality, principal.workspaceId],
        );
        await client.query('COMMIT');
        return reply.code(201).send({ person: result.rows[0] });
      } catch (error) {
        await client.query('ROLLBACK').catch(() => {});
        throw error;
      } finally {
        client.release();
      }
    } catch (error) { return unavailable(reply, request, error); }
  });

  app.get('/api/workspace/people/:personId', async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    if (process.env.SCANVIORA_AUTH_PHASE1 !== '1') return reply.code(503).send({ code: 'AUTH_DISABLED' });
    try {
      const principal = await resolvePrincipal(request);
      if (!principal) return reply.code(401).send({ code: 'UNAUTHENTICATED_OR_NO_WORKSPACE' });
      const personId = (request.params as { personId: string }).personId;
      if (!/^[a-zA-Z0-9_-]{1,100}$/.test(personId)) return reply.code(404).send({ code: 'NOT_FOUND' });
      const result = await pool.query(
        `SELECT id, "firstName", "lastName", "birthDate", sex, nationality, "createdAt", "updatedAt" FROM public.person
          WHERE id = $1 AND "workspaceId" = $2 AND NOT EXISTS (SELECT 1 FROM public.scanviora_person_trash t WHERE t."personId" = public.person.id::text AND t."workspaceId" = public.person."workspaceId"::text) LIMIT 1`,
        [personId, principal.workspaceId],
      );
      if (!result.rows[0]) return reply.code(404).send({ code: 'NOT_FOUND' });
      return reply.send({ person: result.rows[0] });
    } catch (error) { return unavailable(reply, request, error); }
  });

  // STAGE 2B.2B-1: update only the current workspace's person.
  // No workspace/user IDs are accepted from client-supplied JSON.
  app.patch('/api/workspace/people/:personId', async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    if (process.env.SCANVIORA_AUTH_PHASE1 !== '1') return reply.code(503).send({ code: 'AUTH_DISABLED' });
    if (!trustedOrigin(request.headers.origin)) return reply.code(403).send({ code: 'ORIGIN_DENIED' });
    try {
      const principal = await resolvePrincipal(request);
      if (!principal) return reply.code(401).send({ code: 'UNAUTHENTICATED_OR_NO_WORKSPACE' });
      if (principal.role !== 'owner') return reply.code(403).send({ code: 'FORBIDDEN' });
      const personId = (request.params as { personId: string }).personId;
      if (!/^[a-zA-Z0-9_-]{1,100}$/.test(personId)) return reply.code(404).send({ code: 'NOT_FOUND' });
      const body = request.body;
      if (!body || typeof body !== 'object' || Array.isArray(body)) return reply.code(400).send({ code: 'INVALID_BODY' });
      const fields = body as Record<string, unknown>;
      // Explicit allowlist prevents mass-assignment of workspaceId or unrelated PII.
      const allowed = new Set(['firstName', 'lastName', 'birthDate', 'sex', 'nationality']);
      if (Object.keys(fields).some(k => !allowed.has(k))) {
        return reply.code(400).send({ code: 'UNEXPECTED_FIELD' });
      }
      const firstName = normalName(fields.firstName);
      const lastName = normalName(fields.lastName);
      const birthDate = isoDate(fields.birthDate);
      const sex = fields.sex === undefined ? undefined : optionalName(fields.sex, 40);
      const nationality = fields.nationality === undefined ? undefined : optionalName(fields.nationality, 80);
      if (!firstName || !lastName || birthDate === undefined || sex === undefined || nationality === undefined) {
        return reply.code(400).send({ code: 'INVALID_PERSON_FIELDS' });
      }
      const result = await pool.query(
        `UPDATE public.person
            SET "firstName" = $1, "lastName" = $2,
                "birthDate" = COALESCE($3::date, "birthDate"),
                sex = COALESCE($4, sex), nationality = COALESCE($5, nationality),
                "updatedAt" = NOW()
          WHERE id = $6 AND "workspaceId" = $7 AND NOT EXISTS (SELECT 1 FROM public.scanviora_person_trash t WHERE t."personId" = public.person.id::text AND t."workspaceId" = public.person."workspaceId"::text)
          RETURNING id, "firstName", "lastName", "birthDate", sex, nationality, "createdAt"`,
        [firstName, lastName, birthDate, sex, nationality, personId, principal.workspaceId],
      );
      if (result.rowCount !== 1) return reply.code(404).send({ code: 'NOT_FOUND' });
      return reply.send({ person: result.rows[0] });
    } catch (error) { return unavailable(reply, request, error); }
  });

  // STAGE 2B.2A: metadata-only history; all joins are workspace-constrained.
  // No filenames, OCR content, document numbers, media paths or download URLs.
  app.get('/api/workspace/history', async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    if (process.env.SCANVIORA_AUTH_PHASE1 !== '1') return reply.code(503).send({ code: 'AUTH_DISABLED' });
    try {
      const principal = await resolvePrincipal(request);
      if (!principal) return reply.code(401).send({ code: 'UNAUTHENTICATED_OR_NO_WORKSPACE' });
      const result = await pool.query(
        `SELECT s.id AS "scanId", s."personId", p."firstName", p."lastName",
                s."createdAt", s."originalFileName" AS "fileName",
                d.id AS "documentId", d."documentType", d."documentNumber", d."issuingCountry"
           FROM public.scan AS s
           JOIN public.person AS p ON p.id = s."personId"
             AND p."workspaceId" = s."workspaceId"
           LEFT JOIN public."personDocument" AS d ON d.id = s."personDocumentId"
             AND d."workspaceId" = s."workspaceId"
             AND d."personId" = s."personId" AND d."deletedAt" IS NULL
          WHERE s."workspaceId" = $1 AND s."deletedAt" IS NULL
            AND (s."personDocumentId" IS NULL OR d.id IS NOT NULL)
            AND NOT EXISTS (SELECT 1 FROM public.scanviora_person_trash t WHERE t."personId" = s."personId"::text AND t."workspaceId" = s."workspaceId"::text)
          ORDER BY s."createdAt" DESC LIMIT 500`,
        [principal.workspaceId],
      );
      return reply.send({ records: result.rows, limit: 500 });
    } catch (error) { return unavailable(reply, request, error); }
  });

  app.get('/api/workspace/scans', async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    if (process.env.SCANVIORA_AUTH_PHASE1 !== '1') return reply.code(503).send({ code: 'AUTH_DISABLED' });
    try {
      const principal = await resolvePrincipal(request);
      if (!principal) return reply.code(401).send({ code: 'UNAUTHENTICATED_OR_NO_WORKSPACE' });
      // Metadata ONLY: no OCR contents, document numbers or filesystem paths.
      const result = await pool.query(
        `SELECT s.id, s."personId", s."personDocumentId", s."originalFileName" AS "fileName", s."createdAt"
           FROM public.scan AS s
           JOIN public.person AS p ON p.id = s."personId" AND p."workspaceId" = s."workspaceId"
          WHERE s."workspaceId" = $1 AND s."deletedAt" IS NULL AND NOT EXISTS (SELECT 1 FROM public.scanviora_person_trash t WHERE t."personId" = s."personId"::text AND t."workspaceId" = s."workspaceId"::text)
          ORDER BY s."createdAt" DESC LIMIT 500`,
        [principal.workspaceId],
      );
      return reply.send({ scans: result.rows, limit: 500 });
    } catch (error) { return unavailable(reply, request, error); }
  });
}
