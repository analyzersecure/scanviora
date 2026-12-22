import type { FastifyInstance, FastifyRequest } from 'fastify';
import { fromNodeHeaders } from 'better-auth/node';
import { Pool } from 'pg';
import { readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { auth } from './auth';

const pool = new Pool({ connectionString: process.env.DATABASE_URL, options: '-c search_path=auth', max: 4 });
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'storage', 'workspaces');
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

async function principal(request: FastifyRequest): Promise<string | null> {
  const identity = await auth.api.getSession({ headers: fromNodeHeaders(request.headers), query: { disableCookieCache: true } });
  if (!identity?.session || !identity.user?.id || (process.env.SCANVIORA_REQUIRE_EMAIL_VERIFICATION === '1' && identity.user.emailVerified !== true)) return null;
  const result = await pool.query(
    `SELECT wm."workspaceId", wm.role FROM auth.workspace_member wm
       JOIN auth.workspace w ON w.id=wm."workspaceId"
      WHERE wm."userId"=$1 LIMIT 2`,
    [identity.user.id],
  );
  if (result.rowCount !== 1 || result.rows[0].role !== 'owner' || !UUID.test(result.rows[0].workspaceId)) return null;
  return result.rows[0].workspaceId as string;
}

async function directoryCount(directory: string): Promise<{ exists: boolean; items: number }> {
  try {
    const entries = await readdir(directory, { withFileTypes: true });
    return { exists: true, items: entries.filter((entry) => entry.isFile() && !entry.name.startsWith('.')).length };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { exists: false, items: 0 };
    throw error;
  }
}

export function registerWorkspaceStorageRoutes(app: FastifyInstance): void {
  app.get('/api/workspace/storage/status', async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    try {
      const workspaceId = await principal(request);
      if (!workspaceId) return reply.code(401).send({ success: false, code: 'UNAUTHENTICATED_OR_NO_WORKSPACE' });
      const workspaceRoot = path.join(ROOT, workspaceId);
      const [scans, drafts, contracts] = await Promise.all([
        directoryCount(path.join(workspaceRoot, 'scans')),
        directoryCount(path.join(workspaceRoot, 'remote-drafts')),
        directoryCount(path.join(workspaceRoot, 'contracts')),
      ]);
      const db = await pool.query(
        `SELECT
           (SELECT COUNT(*)::int FROM public.scan WHERE "workspaceId"=$1 AND "deletedAt" IS NULL) AS scans,
           (SELECT COUNT(*)::int FROM public."personDocument" WHERE "workspaceId"=$1 AND "deletedAt" IS NULL) AS documents,
           (SELECT COUNT(*)::int FROM public.contract WHERE "workspaceId"=$1 AND status<>'trashed') AS contracts`,
        [workspaceId],
      );
      return {
        success: true,
        status: {
          archive: { exists: scans.exists || drafts.exists || contracts.exists, items: Number(db.rows[0]?.scans ?? 0) },
          scans,
          ocrByName: drafts,
          contracts,
        },
        counts: db.rows[0] ?? { scans: 0, documents: 0, contracts: 0 },
      };
    } catch (error) {
      request.log.error({ err: error }, 'Workspace storage status failed');
      return reply.code(503).send({ success: false, code: 'STORAGE_STATUS_UNAVAILABLE' });
    }
  });
}
