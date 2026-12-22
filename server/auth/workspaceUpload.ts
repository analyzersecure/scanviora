import type { FastifyInstance, FastifyRequest } from 'fastify';
import { fromNodeHeaders } from 'better-auth/node';
import { Pool } from 'pg';
import { randomUUID } from 'node:crypto';
import { mkdir, lstat, writeFile, rename, unlink } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { auth } from './auth';

// STAGE 2C.1 - isolated raw scan intake ONLY. No OCR, downloading, image preview,
// contracts, batch operations, Google Drive, or generic legacy API unlocking.
const MAX_BYTES = 8 * 1024 * 1024;
const STORAGE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'storage');
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  options: '-c search_path=auth',
  max: 4,
  connectionTimeoutMillis: 5000,
});

function validOrigin(origin: unknown): boolean {
  if (typeof origin !== 'string') return false;
  const trusted = (process.env.SCANVIORA_AUTH_TRUSTED_ORIGINS || 'http://127.0.0.1:5173')
    .split(',').map(v => v.trim()).filter(Boolean);
  return trusted.includes(origin);
}

function detectImage(bytes: Buffer): { mime: string; ext: string } | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff)
    return { mime: 'image/jpeg', ext: 'jpg' };
  if (bytes.length >= 8 && bytes.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10])))
    return { mime: 'image/png', ext: 'png' };
  if (bytes.length >= 12 && bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP')
    return { mime: 'image/webp', ext: 'webp' };
  return null;
}

// Refuse preexisting symlink components under private storage. No user input is
// ever used as a file basename; all IDs come from server or authenticated DB.
async function ensurePrivateDirectory(dir: string): Promise<void> {
  const rel = path.relative(STORAGE_ROOT, dir);
  if (rel.startsWith('..') || path.isAbsolute(rel)) throw new Error('STORAGE_ESCAPE');
  let current = STORAGE_ROOT;
  const verify = async (candidate: string) => {
    try {
      const item = await lstat(candidate);
      if (!item.isDirectory() || item.isSymbolicLink()) throw new Error('UNSAFE_STORAGE_COMPONENT');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      await mkdir(candidate, { mode: 0o700 }).catch(e => {
        if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e;
      });
      const item = await lstat(candidate);
      if (!item.isDirectory() || item.isSymbolicLink()) throw new Error('UNSAFE_STORAGE_COMPONENT');
    }
  };
  await verify(current);
  for (const segment of rel.split(path.sep).filter(Boolean)) {
    current = path.join(current, segment);
    await verify(current);
  }
}

async function findWorkspace(request: FastifyRequest): Promise<{ workspaceId: string; role: string } | null> {
  const session = await auth.api.getSession({
    headers: fromNodeHeaders(request.headers),
    query: { disableCookieCache: true },
  });
  if (!session?.session || !session.user?.id || (process.env.SCANVIORA_REQUIRE_EMAIL_VERIFICATION === '1' && session.user.emailVerified !== true)) return null;
  const result = await pool.query(
    `SELECT wm."workspaceId", wm.role
       FROM auth.workspace_member AS wm
       JOIN auth.workspace AS w ON w.id = wm."workspaceId"
      WHERE wm."userId" = $1 LIMIT 1`,
    [session.user.id],
  );
  return result.rowCount === 1 ? result.rows[0] as { workspaceId: string; role: string } : null;
}

export function registerScanvioraWorkspaceUploadRoutes(app: FastifyInstance): void {
  app.post('/api/workspace/people/:personId/scans/upload', async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    if (process.env.SCANVIORA_AUTH_PHASE1 !== '1') return reply.code(503).send({ code: 'AUTH_DISABLED' });
    if (!validOrigin(request.headers.origin)) return reply.code(403).send({ code: 'ORIGIN_DENIED' });

    try {
      const principal = await findWorkspace(request);
      if (!principal) return reply.code(401).send({ code: 'UNAUTHENTICATED_OR_NO_WORKSPACE' });
      if (principal.role !== 'owner') return reply.code(403).send({ code: 'FORBIDDEN' });
      const personId = (request.params as { personId: string }).personId;
      if (!/^[a-zA-Z0-9_-]{1,100}$/.test(personId)) return reply.code(404).send({ code: 'NOT_FOUND' });
      // Refuse to allocate memory or accept files for another tenant's person.
      const check = await pool.query(
        `SELECT 1 FROM public.person p
          WHERE p.id=$1 AND p."workspaceId"=$2
            AND NOT EXISTS (
              SELECT 1 FROM public.scanviora_person_trash t
               WHERE t."personId"=p.id::text AND t."workspaceId"=p."workspaceId"::text
            ) LIMIT 1`,
        [personId, principal.workspaceId],
      );
      if (check.rowCount !== 1) return reply.code(404).send({ code: 'NOT_FOUND' });
      if (!request.isMultipart()) return reply.code(415).send({ code: 'MULTIPART_REQUIRED' });

      let incoming: Awaited<ReturnType<typeof request.file>>;
      try {
        incoming = await request.file({ limits: { fileSize: MAX_BYTES, files: 1 } });
      } catch (error) {
        request.log.warn({ err: error }, 'Workspace upload multipart rejected');
        return reply.code(413).send({ code: 'FILE_TOO_LARGE_OR_INVALID' });
      }
      if (!incoming || incoming.fieldname !== 'document') return reply.code(400).send({ code: 'DOCUMENT_FILE_REQUIRED' });
      let bytes: Buffer;
      try { bytes = await incoming.toBuffer(); }
      catch (error) {
        request.log.warn({ err: error }, 'Workspace upload file rejected');
        return reply.code(413).send({ code: 'FILE_TOO_LARGE_OR_INVALID' });
      }
      if (!bytes.length || bytes.length > MAX_BYTES || incoming.file.truncated)
        return reply.code(413).send({ code: 'FILE_TOO_LARGE_OR_EMPTY' });
      if (!['image/jpeg','image/png','image/webp'].includes(incoming.mimetype))
        return reply.code(415).send({ code: 'UNSUPPORTED_FILE_TYPE' });
      const type = detectImage(bytes);
      if (!type || type.mime !== incoming.mimetype) return reply.code(415).send({ code: 'FILE_SIGNATURE_MISMATCH' });

      const scanId = randomUUID();
      const scopedDir = path.join(STORAGE_ROOT, 'workspaces', principal.workspaceId, 'scans');
      const finalName = `${scanId}.${type.ext}`;
      const finalPath = path.join(scopedDir, finalName);
      const temporaryPath = path.join(scopedDir, `.${scanId}.part`);
      let stored = false;
      try {
        await ensurePrivateDirectory(scopedDir);
        await writeFile(temporaryPath, bytes, { flag: 'wx', mode: 0o600 });
        await rename(temporaryPath, finalPath);
        stored = true;
        const relativeFilePath = path.posix.join('workspaces', principal.workspaceId, 'scans', finalName);
        // The SELECT is scoped again at the point of insertion to handle
        // concurrent removal of the person. Foreign keys keep tenant links valid.
        const result = await pool.query(
          `INSERT INTO public.scan
            (id, "personId", "workspaceId", "originalFileName", "mimeType", "filePath")
           SELECT $1, p.id, $2, $3, $4, $5
             FROM public.person AS p
            WHERE p.id=$6 AND p."workspaceId"=$2
           RETURNING id, "personId", "createdAt"`,
          [scanId, principal.workspaceId, finalName, type.mime, relativeFilePath, personId],
        );
        if (result.rowCount !== 1) {
          await unlink(finalPath).catch(() => {});
          return reply.code(404).send({ code: 'NOT_FOUND' });
        }
        // Do not expose stored paths, source filename, OCR contents or original bytes.
        return reply.code(201).send({ scan: result.rows[0], ocrStatus: 'LOCKED' });
      } catch (error) {
        if (stored) await unlink(finalPath).catch(() => {});
        await unlink(temporaryPath).catch(() => {});
        throw error;
      }
    } catch (error) {
      request.log.error({ err: error }, 'Workspace isolated scan upload unavailable');
      return reply.code(503).send({ code: 'WORKSPACE_UPLOAD_UNAVAILABLE' });
    }
  });
}
