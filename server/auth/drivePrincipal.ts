/**
 * Scanviora Drive auth adapter.
 *
 * Kept inside server/auth/ because Better Auth and pg are installed in
 * server/auth/node_modules, not in the top-level project dependency tree.
 * This module never trusts a workspaceId supplied by a browser.
 */
import type { IncomingHttpHeaders } from "node:http";
import { fromNodeHeaders } from "better-auth/node";
import { Pool } from "pg";
import { auth } from "./auth";

type PrincipalResult =
  | { kind: "anonymous" }
  | { kind: "no-workspace" }
  | { kind: "ready"; userId: string; workspaceId: string };

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  options: "-c search_path=auth",
  max: 4,
  connectionTimeoutMillis: 5000,
});
const workspacePattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function resolveDriveWorkspacePrincipal(headers: IncomingHttpHeaders): Promise<PrincipalResult> {
  const session = await auth.api.getSession({
    headers: fromNodeHeaders(headers),
    query: { disableCookieCache: true },
  });
  const userId = session?.session && session?.user?.id ? session.user.id : null;
  if (!userId) return { kind: "anonymous" };
  const result = await pool.query(
    `SELECT w.id FROM auth.workspace_member wm JOIN auth.workspace w ON w.id = wm."workspaceId" WHERE wm."userId" = $1 AND wm.role = 'owner' LIMIT 2`,
    [userId],
  );
  if (result.rows.length !== 1 || !workspacePattern.test(String(result.rows[0].id))) {
    return { kind: "no-workspace" };
  }
  return { kind: "ready", userId, workspaceId: String(result.rows[0].id) };
}
