import type { FastifyInstance, FastifyRequest } from 'fastify';
import { fromNodeHeaders } from 'better-auth/node';
import { Pool, type PoolClient } from 'pg';
import { randomUUID } from 'node:crypto';
import { auth } from './auth';

// Stage 2A is strictly a workspace identity foundation. It does NOT unlock
// scanning, contracts, OCR, Google Drive, or any legacy business API.
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  options: '-c search_path=auth',
  max: 4,
});

type WorkspaceView = {
  id: string;
  name: string;
  role: 'owner';
  createdAt: string;
};

async function sessionUserId(request: FastifyRequest): Promise<string | null> {
  const identity = await auth.api.getSession({
    headers: fromNodeHeaders(request.headers),
    query: { disableCookieCache: true },
  });
  return identity?.session && identity?.user?.id && (process.env.SCANVIORA_REQUIRE_EMAIL_VERIFICATION !== '1' || identity.user.emailVerified === true) ? identity.user.id : null;
}

async function loadWorkspace(userId: string, db: Pool | PoolClient): Promise<WorkspaceView | null> {
  // Identity comes ONLY from the verified server session, never from query/body.
  const result = await db.query(`SELECT w.id, w.name, wm.role, w."createdAt"
       FROM auth.workspace_member AS wm
       JOIN auth.workspace AS w ON w.id = wm."workspaceId"
       WHERE wm."userId" = $1`, [userId]);
  const w = result.rows[0] as { id: string; name: string; role: 'owner'; createdAt: Date } | undefined;
  return w ? { id: w.id, name: w.name, role: w.role, createdAt: w.createdAt.toISOString() } : null;
}

function matchesBrowserOrigin(origin: unknown): boolean {
  if (typeof origin !== 'string') return false;
  const allowed = (process.env.SCANVIORA_AUTH_TRUSTED_ORIGINS || 'http://127.0.0.1:5173')
    .split(',').map(x => x.trim()).filter(Boolean);
  return allowed.includes(origin);
}

export function registerScanvioraWorkspaceRoutes(app: FastifyInstance): void {
  app.get('/api/workspace/me', async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    if (process.env.SCANVIORA_AUTH_PHASE1 !== '1') {
      return reply.code(503).send({ code: 'AUTH_DISABLED' });
    }
    try {
      const userId = await sessionUserId(request);
      if (!userId) return reply.code(401).send({ code: 'UNAUTHENTICATED' });
      return reply.send({ authenticated: true, workspace: await loadWorkspace(userId, pool) });
    } catch (error) {
      request.log.error({ err: error }, 'Workspace lookup failed');
      return reply.code(503).send({ code: 'WORKSPACE_UNAVAILABLE' });
    }
  });

  app.post('/api/workspace/bootstrap', async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    if (process.env.SCANVIORA_AUTH_PHASE1 !== '1') {
      return reply.code(503).send({ code: 'AUTH_DISABLED' });
    }
    // CSRF defense: this state-changing endpoint requires a trusted browser Origin.
    if (!matchesBrowserOrigin(request.headers.origin)) {
      return reply.code(403).send({ code: 'ORIGIN_DENIED' });
    }
    let userId: string | null;
    try { userId = await sessionUserId(request); }
    catch (error) {
      request.log.error({ err: error }, 'Workspace session check failed');
      return reply.code(503).send({ code: 'SESSION_CHECK_FAILED' });
    }
    if (!userId) return reply.code(401).send({ code: 'UNAUTHENTICATED' });
    const client = await pool.connect().catch((error: unknown) => {
      request.log.error({ err: error }, 'Workspace database unavailable');
      return null;
    });
    if (!client) return reply.code(503).send({ code: 'WORKSPACE_UNAVAILABLE' });
    try {
      await client.query('BEGIN');
      // Serialize simultaneous bootstrap requests for the SAME user.
      const owner = await client.query('SELECT id FROM auth."user" WHERE id = $1 FOR UPDATE', [userId]);
      if (owner.rowCount !== 1) {
        await client.query('ROLLBACK');
        return reply.code(401).send({ code: 'USER_NOT_FOUND' });
      }
      let workspace = await loadWorkspace(userId, client);
      if (!workspace) {
        const id = randomUUID();
        const membershipId = randomUUID();
        await client.query('INSERT INTO auth.workspace (id, name) VALUES ($1, $2)', [id, 'Personal workspace']);
        await client.query('INSERT INTO auth.workspace_member (id, "workspaceId", "userId", role) VALUES ($1, $2, $3, $4)', [membershipId, id, userId, 'owner']);
        workspace = await loadWorkspace(userId, client);
      }
      await client.query('COMMIT');
      return reply.code(200).send({ workspace });
    } catch (error) {
      try { await client.query('ROLLBACK'); } catch { /* preserving original error */ }
      request.log.error({ err: error }, 'Workspace bootstrap failed');
      return reply.code(503).send({ code: 'WORKSPACE_BOOTSTRAP_FAILED' });
    } finally {
      client.release();
    }
  });
}
