import type { FastifyInstance, FastifyRequest } from 'fastify';
import { fromNodeHeaders } from 'better-auth/node';
import { Pool } from 'pg';
import { constants } from 'node:fs';
import { lstat, open, realpath } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { auth } from './auth';
import { resolveScanImageLocation } from './scanImagePath';

// Stage 2C.2 — STRICTLY read-only preview of images created by the 2C.1
// upload. No legacy scan lookup, arbitrary file paths, OCR, or downloads.
const MAX_BYTES = 8 * 1024 * 1024;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const STORAGE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'storage');
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  options: '-c search_path=auth',
  max: 4,
  connectionTimeoutMillis: 5000,
});

function matchesSignature(buf: Buffer, mime: string): boolean {
  if (mime === 'image/jpeg') return buf.length >= 3 && buf[0] === 255 && buf[1] === 216 && buf[2] === 255;
  if (mime === 'image/png') return buf.length >= 8 && buf.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10]));
  if (mime === 'image/webp') return buf.length >= 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP';
  return false;
}

function samePath(left: string, right: string): boolean {
  const a = path.normalize(left), b = path.normalize(right);
  return process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b;
}

// Never read symlinks/reparse-point aliases inside the private storage tree.
async function readPrivateImage(fullPath: string, mime: string): Promise<Buffer | null> {
  const relative = path.relative(STORAGE_ROOT, fullPath);
  if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) return null;
  let current = STORAGE_ROOT;
  const parts = relative.split(path.sep).filter(Boolean);
  try {
    for (let i = -1; i < parts.length; i++) {
      if (i >= 0) current = path.join(current, parts[i]);
      const st = await lstat(current);
      if (st.isSymbolicLink()) return null;
      if (i < parts.length - 1 && !st.isDirectory()) return null;
      if (i === parts.length - 1 && (!st.isFile() || st.size < 1 || st.size > MAX_BYTES)) return null;
    }
    // Compare resolved path, never follow a redirect into an unrelated store.
    if (!samePath(await realpath(fullPath), fullPath)) return null;
    const flags = constants.O_RDONLY | (process.platform === 'win32' ? 0 : (constants.O_NOFOLLOW || 0));
    const file = await open(fullPath, flags);
    try {
      const st = await file.stat();
      if (!st.isFile() || st.size < 1 || st.size > MAX_BYTES) return null;
      const result = await file.readFile();
      if (result.length < 1 || result.length > MAX_BYTES || !matchesSignature(result, mime)) return null;
      return result;
    } finally {
      await file.close();
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  }
}

async function currentWorkspace(request: FastifyRequest): Promise<{ workspaceId: string; role: string } | null> {
  const session = await auth.api.getSession({
    headers: fromNodeHeaders(request.headers),
    query: { disableCookieCache: true },
  });
  if (!session?.session || !session.user?.id || (process.env.SCANVIORA_REQUIRE_EMAIL_VERIFICATION === '1' && session.user.emailVerified !== true)) return null;
  const result = await pool.query(
    `SELECT wm."workspaceId", wm.role
       FROM auth.workspace_member wm
       JOIN auth.workspace w ON w.id=wm."workspaceId"
      WHERE wm."userId"=$1 LIMIT 1`,
    [session.user.id],
  );
  return result.rowCount === 1 ? result.rows[0] as { workspaceId: string; role: string } : null;
}

export function registerScanvioraWorkspacePreviewRoutes(app: FastifyInstance): void {
  app.get('/api/workspace/people/:personId/scans/:scanId/preview', async (request, reply) => {
    reply.header('Cache-Control', 'private, no-store, max-age=0');
    reply.header('Pragma', 'no-cache');
    reply.header('X-Content-Type-Options', 'nosniff');
    reply.header('Cross-Origin-Resource-Policy', 'same-origin');
    reply.header('Content-Security-Policy', 'sandbox');
    if (process.env.SCANVIORA_AUTH_PHASE1 !== '1') return reply.code(503).send({ code: 'AUTH_DISABLED' });
    // A normal same-origin GET does not necessarily carry Origin. Reject
    // explicit cross-origin requests, but never weaken the auth check.
    if (request.headers['sec-fetch-site'] === 'cross-site') return reply.code(403).send({ code: 'ORIGIN_DENIED' });
    if (request.headers.origin) {
      const trusted = (process.env.SCANVIORA_AUTH_TRUSTED_ORIGINS || 'http://127.0.0.1:5173')
        .split(',').map(x => x.trim()).filter(Boolean);
      if (!trusted.includes(request.headers.origin)) return reply.code(403).send({ code: 'ORIGIN_DENIED' });
    }
    const { personId, scanId } = request.params as { personId: string; scanId: string };
    if (!UUID.test(personId)) {
      return reply.code(404).send({ code: 'NOT_FOUND' });
    }
    try {
      const principal = await currentWorkspace(request);
      if (!principal) return reply.code(401).send({ code: 'UNAUTHENTICATED_OR_NO_WORKSPACE' });
      if (principal.role !== 'owner') return reply.code(403).send({ code: 'FORBIDDEN' });
      if (!UUID.test(principal.workspaceId)) return reply.code(503).send({ code: 'WORKSPACE_INVALID' });

      // All three relationships checked inside SQL; no cross-workspace fallback.
      const result = await pool.query(
        `SELECT s.id, s."mimeType", s."filePath"
           FROM public.scan AS s
           JOIN public.person AS p ON p.id = s."personId"
          WHERE s.id=$1 AND s."personId"=$2 AND s."workspaceId"=$3
            AND p."workspaceId"=$3 AND s."deletedAt" IS NULL
            AND NOT EXISTS (
              SELECT 1 FROM public.scanviora_person_trash t
               WHERE t."personId"=p.id::text AND t."workspaceId"=p."workspaceId"::text
            )
            AND (s."personDocumentId" IS NULL OR EXISTS (
              SELECT 1 FROM public."personDocument" d
               WHERE d.id=s."personDocumentId" AND d."workspaceId"=$3
                 AND d."personId"=s."personId" AND d."deletedAt" IS NULL
            ))
          LIMIT 1`,
        [scanId, personId, principal.workspaceId],
      );
      if (result.rowCount !== 1) return reply.code(404).send({ code: 'NOT_FOUND' });
      const row = result.rows[0] as { mimeType: string | null; filePath: string | null };
      const location = resolveScanImageLocation({
        storageRoot: STORAGE_ROOT,
        workspaceId: principal.workspaceId,
        personId,
        scanId,
        mimeType: row.mimeType,
        filePath: row.filePath,
      });
      if (!location) return reply.code(404).send({ code: 'NOT_FOUND' });
      const bytes = await readPrivateImage(location.absolutePath, row.mimeType!);
      if (!bytes) return reply.code(404).send({ code: 'NOT_FOUND' });
      reply.type(row.mimeType!);
      reply.header('Content-Disposition', `inline; filename="scan-preview.${location.absolutePath.split('.').pop()}"`);
      return reply.code(200).send(bytes);
    } catch (error) {
      request.log.error({ err: error }, 'Isolated workspace preview unavailable');
      return reply.code(503).send({ code: 'WORKSPACE_PREVIEW_UNAVAILABLE' });
    }
  });
}
