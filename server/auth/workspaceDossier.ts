import type { FastifyInstance, FastifyRequest } from 'fastify';
import { fromNodeHeaders } from 'better-auth/node';
import { Pool } from 'pg';
import { auth } from './auth';

// Read-only person dossier. Never query a person without the session workspace filter.
const pool = new Pool({ connectionString: process.env.DATABASE_URL,
  options: '-c search_path=auth', max: 4, connectionTimeoutMillis: 5000 });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
async function principal(req: FastifyRequest) {
  const s = await auth.api.getSession({ headers: fromNodeHeaders(req.headers), query: { disableCookieCache: true } });
  if (!s?.session || !s.user?.id ||
    (process.env.SCANVIORA_REQUIRE_EMAIL_VERIFICATION === '1' && s.user.emailVerified !== true)) return null;
  const r = await pool.query(`SELECT wm."workspaceId", wm.role FROM auth.workspace_member wm
    JOIN auth.workspace w ON w.id=wm."workspaceId" WHERE wm."userId"=$1 LIMIT 2`, [s.user.id]);
  return r.rowCount === 1 ? r.rows[0] as { workspaceId: string; role: string } : null;
}
export function registerScanvioraWorkspaceDossierRoutes(app: FastifyInstance): void {
  app.get('/api/workspace/dossier/:personId', async (req, reply) => {
    reply.header('Cache-Control','private, no-store');
    if (process.env.SCANVIORA_AUTH_PHASE1 !== '1') return reply.code(503).send({code:'AUTH_DISABLED'});
    const {personId} = req.params as {personId:string};
    if (!UUID.test(personId)) return reply.code(404).send({code:'NOT_FOUND'});
    try {
      const p = await principal(req);
      if (!p) return reply.code(401).send({code:'UNAUTHENTICATED_OR_NO_WORKSPACE'});
      if (p.role !== 'owner') return reply.code(403).send({code:'FORBIDDEN'});
      const person = await pool.query(`SELECT p.id,p."firstName",p."lastName",p."birthDate",p.sex,p.nationality,p."createdAt",
          EXISTS (SELECT 1 FROM public.scanviora_person_trash t WHERE t."personId"=p.id::text AND t."workspaceId"=p."workspaceId"::text) AS "archived"
        FROM public.person p WHERE p.id=$1 AND p."workspaceId"=$2 LIMIT 1`,[personId,p.workspaceId]);
      if (person.rowCount !== 1) return reply.code(404).send({code:'NOT_FOUND'});
      if (person.rows[0].archived === true) {
        return reply.code(410).header('Cache-Control','private, no-store').send({success:false,code:'PERSON_TRASHED',personId,archived:true});
      }
      const docs = await pool.query(`SELECT id,"documentType","documentNumber","issuingCountry","issueDate",
          "validUntil",mrz,"createdAt" FROM public."personDocument"
        WHERE "personId"=$1 AND "workspaceId"=$2 AND "deletedAt" IS NULL
        ORDER BY "createdAt" DESC LIMIT 200`,[personId,p.workspaceId]);
      const scans = await pool.query(`SELECT id,"personDocumentId","originalFileName" AS "fileName", "mimeType",
          "ocrConfidence" AS confidence,"ocrProvider" AS provider,"createdAt","filePath"
        FROM public.scan WHERE "personId"=$1 AND "workspaceId"=$2 AND "deletedAt" IS NULL
          AND ("personDocumentId" IS NULL OR EXISTS (
            SELECT 1 FROM public."personDocument" d
             WHERE d.id=public.scan."personDocumentId" AND d."workspaceId"=public.scan."workspaceId"
               AND d."deletedAt" IS NULL
          ))
        ORDER BY "createdAt" DESC LIMIT 500`,[personId,p.workspaceId]);
      const contracts = await pool.query(`SELECT id,"contractType",status,"templateCode","templateVersion","outputFilePath","createdAt","updatedAt"
        FROM public.contract WHERE "personId"=$1 AND "workspaceId"=$2 AND status<>'trashed'
        ORDER BY "updatedAt" DESC LIMIT 200`,[personId,p.workspaceId]);
      const safeScans = scans.rows.map((s: any) => {
        const ext = s.mimeType === 'image/jpeg' ? 'jpg' : s.mimeType === 'image/png' ? 'png' : s.mimeType === 'image/webp' ? 'webp' : null;
        const expected = ext ? `workspaces/${p.workspaceId}/scans/${s.id}.${ext}` : null;
        const imageAvailable = Boolean(ext && (
          s.filePath === expected
          || (/^batchv2_[a-f0-9]{40}$/.test(s.id) && s.filePath)
        ));
        return {id:s.id,personDocumentId:s.personDocumentId,fileName:s.fileName,mimeType:s.mimeType,
          confidence:s.confidence,provider:s.provider,createdAt:s.createdAt,imageAvailable,
          imageUrl:imageAvailable ? `/api/workspace/people/${personId}/scans/${s.id}/preview` : null};
      });
      return reply.send({success:true,person:person.rows[0],documents:docs.rows,scans:safeScans,
        contracts:contracts.rows,contractsLocked:false,contractsDeleteBlockCount:0});
    } catch {
      req.log.warn('Workspace dossier read failed');
      return reply.code(503).send({code:'WORKSPACE_DOSSIER_UNAVAILABLE'});
    }
  });
}
