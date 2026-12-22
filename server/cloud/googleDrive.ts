/**
 * Scanviora Workspace Drive: workspace-owned Google OAuth and read-only listing.
 * Requires Better Auth session and explicit Workspace membership on every request.
 */
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";
import { mkdir, readFile, readdir, rename, rm, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { Pool } from "pg";
import { resolveDriveWorkspacePrincipal } from "../auth/drivePrincipal";
import { resolveGeminiComplianceStatus } from "../compliance/geminiCompliance";
import { resolveDriveRestrictedAccess } from "../compliance/featureReleaseGates";
import { createDriveImportGrant } from "./driveImportGrant";
import { resolveGoogleDriveOAuthConfig } from "./googleDriveConfig";

const DRIVE_SCOPE = "https://www.googleapis.com/auth/drive.readonly";
const STATE_COOKIE = "docscan_drive_oauth_state";
const GOOGLE_OAUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
const GOOGLE_REVOKE_URL = "https://oauth2.googleapis.com/revoke";
const GOOGLE_DRIVE_API = "https://www.googleapis.com/drive/v3/files";

interface GoogleTokens {
  access_token?: string;
  refresh_token?: string;
  expires_in?: number;
  scope?: string;
  token_type?: string;
  error?: string;
  error_description?: string;
}
interface EncryptedRecord {
  v: 1;
  iv: string;
  authTag: string;
  cipherText: string;
}
interface StoredGoogleAuth {
  refreshToken: string;
  workspaceId: string;
  email: string;
  connectedAt: string;
}
interface OAuthPending {
  verifier: string;
  expiresAt: number;
  userId: string;
  workspaceId: string;
}
interface WorkspacePrincipal {
  userId: string;
  workspaceId: string;
}
interface LinkedGoogleAccount {
  accessToken: string;
  refreshToken: string;
  accessTokenExpiresAt: string | Date | null;
  scope: string;
  email: string;
}

class DriveReconnectRequiredError extends Error {
  readonly code = "GOOGLE_DRIVE_RECONNECT_REQUIRED";
}

function parseCookie(request: FastifyRequest, key: string): string | null {
  const header = request.headers.cookie ?? "";
  const item = header.split(";").map((value) => value.trim())
    .find((value) => value.startsWith(`${key}=`));
  return item ? item.slice(key.length + 1) : null;
}
function sameHash(expected: string, actual: string): boolean {
  const lhs = Buffer.from(expected, "utf8");
  const rhs = Buffer.from(actual, "utf8");
  return lhs.length === rhs.length && timingSafeEqual(lhs, rhs);
}
function base64url(bytes: Buffer): string {
  return bytes.toString("base64url");
}
function cookieHeader(key: string, value: string, age: number): string {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  return `${key}=${value}; Path=/api/cloud/drive; Max-Age=${age}; HttpOnly; SameSite=Lax${secure}`;
}
function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function workspaceCredentialPath(storageRoot: string, workspaceId: string): string {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(workspaceId)) {
    throw new Error("INVALID_WORKSPACE_ID");
  }
  return path.join(storageRoot, "workspaces", workspaceId, "drive", "credentials.enc.json");
}

/** Revoke the dedicated Drive-flow refresh token without deleting local state. */
export async function revokeWorkspaceDriveCredential(
  workspaceId: string,
  storageRoot: string,
  request: typeof fetch = fetch,
): Promise<boolean> {
  const config = resolveGoogleDriveOAuthConfig(process.env);
  if (!config.configured) return false;
  try {
    const record = JSON.parse(
      await readFile(workspaceCredentialPath(storageRoot, workspaceId), "utf8"),
    ) as EncryptedRecord;
    if (record.v !== 1
        || !/^[a-f0-9]{24}$/i.test(record.iv)
        || !/^[a-f0-9]{32}$/i.test(record.authTag)
        || !/^[a-f0-9]+$/i.test(record.cipherText)) {
      return false;
    }
    const decipher = createDecipheriv(
      "aes-256-gcm",
      Buffer.from(config.encryptionKeyHex, "hex"),
      Buffer.from(record.iv, "hex"),
    );
    decipher.setAuthTag(Buffer.from(record.authTag, "hex"));
    const plain = Buffer.concat([
      decipher.update(Buffer.from(record.cipherText, "hex")),
      decipher.final(),
    ]).toString("utf8");
    const stored = JSON.parse(plain) as StoredGoogleAuth;
    if (stored.workspaceId !== workspaceId || typeof stored.refreshToken !== "string") {
      return false;
    }
    return revokeGoogleOAuthToken(stored.refreshToken, request);
  } catch {
    return false;
  }
}

/** Remove only identity-claim directories that point at this workspace. */
export async function removeWorkspaceDriveIdentityClaims(
  storageRoot: string,
  workspaceId: string,
): Promise<void> {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(workspaceId)) {
    throw new Error("INVALID_WORKSPACE_ID");
  }
  const root = path.join(storageRoot, "drive-identity-claims");
  const entries = await readdir(root, { withFileTypes: true }).catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return [];
    throw error;
  });
  for (const entry of entries) {
    if (!entry.isDirectory() || entry.isSymbolicLink()) continue;
    const directory = path.join(root, entry.name);
    const owner = await readFile(path.join(directory, "workspace"), "utf8").catch(() => "");
    if (owner.trim() === workspaceId) {
      await rm(directory, { recursive: true, force: true });
    }
  }
}

/** Best-effort Google revocation. The token is sent only in the request body. */
export async function revokeGoogleOAuthToken(
  token: string,
  request: typeof fetch = fetch,
): Promise<boolean> {
  if (!token) return false;
  try {
    const response = await request(GOOGLE_REVOKE_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ token }).toString(),
      signal: AbortSignal.timeout(12_000),
    });
    return response.ok;
  } catch {
    return false;
  }
}

export function registerGoogleDriveRoutes(app: FastifyInstance, storageRoot: string): void {
  const oauthConfig = resolveGoogleDriveOAuthConfig(process.env);
  const {
    clientId,
    clientSecret,
    frontendUrl,
    redirectUri,
    configurationCode,
  } = oauthConfig;
  const configured = oauthConfig.configured;
  const linkedClientId = process.env.GOOGLE_CLIENT_ID?.trim() ?? "";
  const linkedClientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim() ?? "";
  const linkedConfigured = Boolean(linkedClientId && linkedClientSecret);
  const authPool = new Pool({
    connectionString: process.env.DATABASE_URL,
    options: "-c search_path=auth",
    max: 2,
  });
  const encryptionKey = configured ? Buffer.from(oauthConfig.encryptionKeyHex, "hex") : null;
  // Never open the old shared storage/cloud/google-drive-auth.enc.json file.
  // Every connection is scoped to an identity proven by Better Auth + DB membership.
  const pendingStates = new Map<string, OAuthPending>();
  const accessTokens = new Map<string, { token: string; expiresAt: number }>();
  const workspacePattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const driveScopes = new Set(["https://www.googleapis.com/auth/drive.readonly", "https://www.googleapis.com/auth/drive"]);
  const browserTokens = new Map<string, { token: string; expiresAt: number; email: string }>();

  async function linkedAccount(userId: string): Promise<LinkedGoogleAccount | null> {
    const result = await authPool.query(
      `SELECT a."accessToken", a."refreshToken", a."accessTokenExpiresAt", a.scope, u.email
         FROM auth.account a
         JOIN auth.user u ON u.id=a."userId"
        WHERE a."userId"=$1 AND a."providerId"='google'
        ORDER BY a."updatedAt" DESC LIMIT 1`,
      [userId],
    );
    const row = result.rows[0];
    if (!row || typeof row.email !== "string") return null;
    const scopes = String(row.scope ?? "").split(/[,\s]+/).filter(Boolean);
    if (!scopes.some((scope: string) => driveScopes.has(scope))) return null;
    return {
      accessToken: typeof row.accessToken === "string" ? row.accessToken : "",
      refreshToken: typeof row.refreshToken === "string" ? row.refreshToken : "",
      accessTokenExpiresAt: row.accessTokenExpiresAt ?? null,
      scope: scopes.join(","),
      email: row.email,
    };
  }

  async function linkedAccessToken(account: LinkedGoogleAccount): Promise<string> {
    const expiresAt = account.accessTokenExpiresAt ? Date.parse(String(account.accessTokenExpiresAt)) : 0;
    if (account.accessToken && Number.isFinite(expiresAt) && expiresAt > Date.now() + 60_000) {
      return account.accessToken;
    }
    if (!account.refreshToken) throw new DriveReconnectRequiredError("Google Drive permission must be granted again.");
    const response = await fetch(GOOGLE_TOKEN_URL, {
      method: "POST",
      body: new URLSearchParams({
        client_id: linkedClientId,
        client_secret: linkedClientSecret,
        refresh_token: account.refreshToken,
        grant_type: "refresh_token",
      }),
      signal: AbortSignal.timeout(20_000),
    });
    const result = (await response.json()) as GoogleTokens;
    if (!response.ok || !result.access_token) {
      if (result.error === "invalid_grant") {
        throw new DriveReconnectRequiredError("Google Drive authorization expired or was revoked.");
      }
      throw new Error(`Google token refresh failed (${response.status}).`);
    }
    account.accessToken = result.access_token;
    account.accessTokenExpiresAt = new Date(Date.now() + Math.max(60, result.expires_in ?? 3600) * 1000).toISOString();
    return result.access_token;
  }

  async function browserAccessToken(workspaceId: string): Promise<string | null> {
    const value = browserTokens.get(workspaceId);
    if (!value) return null;
    if (value.expiresAt <= Date.now() + 60_000) {
      browserTokens.delete(workspaceId);
      return null;
    }
    return value.token;
  }

  function workspaceAuthFile(workspaceId: string): string {
    if (!workspacePattern.test(workspaceId)) throw new Error("Invalid workspace ID.");
    return path.join(storageRoot, "workspaces", workspaceId, "drive", "credentials.enc.json");
  }

  async function requireWorkspace(request: FastifyRequest, reply: FastifyReply): Promise<WorkspacePrincipal | null> {
    if (process.env.SCANVIORA_AUTH_PHASE1 !== "1") {
      reply.code(503).send({ success: false, code: "AUTH_DISABLED" });
      return null;
    }
    try {
      const result = await resolveDriveWorkspacePrincipal(request.headers);
      if (result.kind === "anonymous") {
        reply.code(401).send({ success: false, code: "UNAUTHENTICATED" });
        return null;
      }
      if (result.kind === "no-workspace") {
        reply.code(403).send({ success: false, code: "WORKSPACE_REQUIRED" });
        return null;
      }
      return { userId: result.userId, workspaceId: result.workspaceId };
    } catch (error) {
      request.log.error({ err: error }, "Google Drive workspace identity check failed");
      reply.code(503).send({ success: false, code: "WORKSPACE_CHECK_FAILED" });
      return null;
    }
  }

  function requireRestrictedDriveAccess(
    principal: WorkspacePrincipal,
    reply: FastifyReply,
  ): boolean {
    const access = resolveDriveRestrictedAccess(process.env, principal.userId);
    if (access.allowed) return true;
    const messages: Record<typeof access.reason, string> = {
      APPROVED: 'Google Drive restricted-scope access is unavailable for this account.',
      CONTROLLED_VERIFICATION: 'Google Drive restricted-scope access is unavailable for this account.',
      RESTRICTED_ACCESS_NOT_APPROVED: 'Google Drive restricted-scope access is pending Google verification and CASA approval.',
      RESTRICTED_SCOPE_UNVERIFIED: 'Google Drive restricted-scope verification is incomplete.',
      CASA_UNVERIFIED: 'Google Drive CASA assessment verification is incomplete.',
      LIMITED_USE_UNVERIFIED: 'Google Drive Limited Use verification is incomplete.',
    };
    reply.code(403).send({
      success: false,
      code: "GOOGLE_DRIVE_RESTRICTED_ACCESS_DISABLED",
      reason: access.reason,
      error: messages[access.reason],
    });
    return false;
  }

  function allowMutationOrigin(request: FastifyRequest, reply: FastifyReply): boolean {
    const origin = request.headers.origin;
    const allowed = (process.env.SCANVIORA_AUTH_TRUSTED_ORIGINS || frontendUrl)
      .split(",").map(s => s.trim()).filter(Boolean);
    if (typeof origin !== "string" || !allowed.includes(origin)) {
      reply.code(403).send({ success: false, code: "ORIGIN_DENIED" });
      return false;
    }
    return true;
  }

  // Defend against arbitrary websites reading connected Drive data through
  // the existing broad @fastify/cors configuration in the older DOC SCAN API.
  function allowFrontend(request: FastifyRequest, reply: FastifyReply): boolean {
    const origin = request.headers.origin;
    if (origin && origin !== frontendUrl) {
      reply.code(403).send({ success: false, error: "Unexpected frontend origin." });
      return false;
    }
    return true;
  }

  async function readStoredAuth(workspaceId: string): Promise<StoredGoogleAuth | null> {
    const authFile = workspaceAuthFile(workspaceId);
    if (!encryptionKey) return null;
    let saved: EncryptedRecord;
    try {
      saved = JSON.parse(await readFile(authFile, "utf8")) as EncryptedRecord;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw error;
    }
    if (saved.v !== 1) throw new Error("Unsupported encrypted Google Drive credential version.");
    const decipher = createDecipheriv("aes-256-gcm", encryptionKey, Buffer.from(saved.iv, "base64"));
    decipher.setAuthTag(Buffer.from(saved.authTag, "base64"));
    const plain = Buffer.concat([
      decipher.update(Buffer.from(saved.cipherText, "base64")),
      decipher.final(),
    ]);
    const value = JSON.parse(plain.toString("utf8")) as StoredGoogleAuth;
    if (!value || typeof value.refreshToken !== "string" || !value.refreshToken || typeof value.email !== "string" || value.workspaceId !== workspaceId) {
      throw new Error("Invalid stored Google Drive credentials.");
    }
    return value;
  }

  // Strict deployment policy: one Google identity may belong to ONE Scanviora workspace.
  // Fail closed on legacy duplicate connections rather than picking a winner.
  function normalizedGoogleEmail(value: string): string | null {
    const email = value.trim().toLowerCase();
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : null;
  }

  async function driveIdentityConflicts(workspaceId: string, email: string): Promise<boolean> {
    const normalized = normalizedGoogleEmail(email);
    if (!normalized) return true; // Unidentified historic tokens must reconnect.
    const root = path.join(storageRoot, "workspaces");
    const dirs = await readdir(root, { withFileTypes: true }).catch((error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") return [];
      throw error;
    });
    for (const dir of dirs) {
      if (!dir.isDirectory() || dir.name === workspaceId || !workspacePattern.test(dir.name)) continue;
      const other = await readStoredAuth(dir.name);
      if (other && normalizedGoogleEmail(other.email) === normalized) return true;
    }
    return false;
  }

  async function requireUniqueDriveRecord(workspaceId: string): Promise<StoredGoogleAuth | null> {
    const record = await readStoredAuth(workspaceId);
    if (!record) return null;
    const hash = createHash("sha256").update(record.email.trim().toLowerCase()).digest("hex");
    const claimedBy = await readFile(path.join(storageRoot, "drive-identity-claims", hash, "workspace"), "utf8").catch(() => "");
    if ((claimedBy && claimedBy.trim() !== workspaceId) || await driveIdentityConflicts(workspaceId, record.email)) {
      const error = new Error("GOOGLE_DRIVE_IDENTITY_CONFLICT");
      throw error;
    }
    return record;
  }

  async function saveStoredAuth(workspaceId: string, auth: StoredGoogleAuth): Promise<void> {
    const authFile = workspaceAuthFile(workspaceId);
    const cloudDirectory = path.dirname(authFile);
    if (!encryptionKey) throw new Error("GOOGLE_DRIVE_ENCRYPTION_KEY is missing.");
    await mkdir(cloudDirectory, { recursive: true, mode: 0o700 });
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", encryptionKey, iv);
    const payload = Buffer.concat([
      cipher.update(JSON.stringify(auth), "utf8"),
      cipher.final(),
    ]);
    const encrypted: EncryptedRecord = {
      v: 1,
      iv: iv.toString("base64"),
      authTag: cipher.getAuthTag().toString("base64"),
      cipherText: payload.toString("base64"),
    };
    const temporary = `${authFile}.${base64url(randomBytes(8))}.tmp`;
    await writeFile(temporary, JSON.stringify(encrypted), { mode: 0o600 });
    try {
      await rename(temporary, authFile);
    } catch (error) {
      await unlink(temporary).catch(() => undefined);
      throw error;
    }
  }

  async function refreshAccessToken(record: StoredGoogleAuth, workspaceId: string): Promise<string> {
    const cached = accessTokens.get(workspaceId);
    if (cached && cached.expiresAt > Date.now() + 60_000) return cached.token;
    const response = await fetch(GOOGLE_TOKEN_URL, {
      method: "POST",
      body: new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        refresh_token: record.refreshToken,
        grant_type: "refresh_token",
      }),
      signal: AbortSignal.timeout(20_000),
    });
    const result = (await response.json()) as GoogleTokens;
    if (!response.ok || !result.access_token) {
      if (result.error === "invalid_grant") {
        accessTokens.delete(workspaceId);
        throw new DriveReconnectRequiredError("Google Drive authorization expired or was revoked.");
      }
      throw new Error(`Google token refresh failed (${response.status}). Please reconnect Google Drive.`);
    }
    accessTokens.set(workspaceId, {
      token: result.access_token,
      expiresAt: Date.now() + Math.max(60, result.expires_in ?? 3600) * 1000,
    });
    return result.access_token;
  }

  app.post<{ Body: { accessToken?: unknown; expiresIn?: unknown; scope?: unknown } }>('/api/cloud/drive/token', async (request, reply) => {
    if (!allowFrontend(request, reply) || !allowMutationOrigin(request, reply)) return;
    const principal = await requireWorkspace(request, reply);
    if (!principal) return;
    if (!requireRestrictedDriveAccess(principal, reply)) return;
    if (!linkedConfigured) return reply.code(503).send({ success: false, error: "Google OAuth is not configured." });
    const accessToken = typeof request.body?.accessToken === 'string' ? request.body.accessToken.trim() : '';
    const scope = typeof request.body?.scope === 'string' ? request.body.scope : '';
    const expiresIn = Number(request.body?.expiresIn);
    if (!/^[A-Za-z0-9._~-]{20,4096}$/.test(accessToken) ||
        !scope.split(/\s+/).some(value => driveScopes.has(value)) ||
        !Number.isFinite(expiresIn) || expiresIn < 60 || expiresIn > 86_400) {
      return reply.code(400).send({ success: false, error: "Invalid Google Drive access token." });
    }
    try {
      const userinfo = await fetch("https://openidconnect.googleapis.com/v1/userinfo", {
        headers: { Authorization: `Bearer ${accessToken}` },
        signal: AbortSignal.timeout(12_000),
      });
      if (!userinfo.ok) return reply.code(401).send({ success: false, error: "Google token verification failed." });
      const profile = (await userinfo.json()) as { email?: string };
      const email = normalizedGoogleEmail(profile.email ?? '');
      if (!email) return reply.code(401).send({ success: false, error: "Google account email is unavailable." });
      const driveCheck = await fetch(`${GOOGLE_DRIVE_API}?pageSize=1&fields=files(id)`, {
        headers: { Authorization: `Bearer ${accessToken}` },
        signal: AbortSignal.timeout(15_000),
      });
      if (!driveCheck.ok) return reply.code(403).send({ success: false, error: "Google Drive read permission was not granted." });
      browserTokens.set(principal.workspaceId, {
        token: accessToken,
        expiresAt: Date.now() + expiresIn * 1000,
        email,
      });
      return reply.header('Cache-Control', 'no-store').send({ success: true, connected: true, email });
    } catch (error) {
      request.log.warn({ err: error }, 'Google Drive browser token validation failed');
      return reply.code(502).send({ success: false, error: "Could not verify Google Drive access." });
    }
  });

  app.get("/api/cloud/drive/status", async (request, reply) => {
    if (!allowFrontend(request, reply)) return;
    const principal = await requireWorkspace(request, reply);
    if (!principal) return;
    const restrictedAccess = resolveDriveRestrictedAccess(process.env, principal.userId);
    if (!restrictedAccess.allowed) {
      reply.header("Cache-Control", "no-store");
      return {
        success: true,
        configured: Boolean(configured || linkedConfigured),
        configurationCode,
        available: false,
        connected: false,
        email: null,
        browserClientId: linkedClientId || null,
        code: "GOOGLE_DRIVE_RESTRICTED_ACCESS_DISABLED",
        restrictedAccess: {
          approved: restrictedAccess.approved,
          controlledVerification: restrictedAccess.controlledVerification,
          reason: restrictedAccess.reason,
        },
      };
    }
    if (!configured && !linkedConfigured) {
      return {
        success: true,
        configured: false,
        connected: false,
        email: null,
        configurationCode,
        browserClientId: linkedClientId || null,
      };
    }
    const browserToken = await browserAccessToken(principal.workspaceId);
    if (browserToken) {
      const stored = browserTokens.get(principal.workspaceId);
      return {
        success: true,
        configured: true,
        connected: true,
        reconnectRequired: false,
        email: stored?.email ?? null,
        browserClientId: linkedClientId || null,
      };
    }
    try {
      if (linkedConfigured) {
        const linked = await linkedAccount(principal.userId);
        if (linked) {
          try {
            await linkedAccessToken(linked);
            return {
              success: true,
              configured: true,
              connected: true,
              reconnectRequired: false,
              email: linked.email,
              browserClientId: linkedClientId || null,
            };
          } catch (error) {
            if (error instanceof DriveReconnectRequiredError || !linked.refreshToken) {
              return {
                success: true,
                configured: true,
                connected: false,
                reconnectRequired: true,
                email: null,
                code: "GOOGLE_DRIVE_RECONNECT_REQUIRED",
                browserClientId: linkedClientId || null,
              };
            }
            throw error;
          }
        }
      }
      const record = await requireUniqueDriveRecord(principal.workspaceId);
      if (record) {
        try {
          await refreshAccessToken(record, principal.workspaceId);
        } catch (error) {
          if (error instanceof DriveReconnectRequiredError) {
            return {
              success: true,
              configured: true,
              connected: false,
              reconnectRequired: true,
              email: null,
              code: error.code,
              browserClientId: linkedClientId || null,
            };
          }
          throw error;
        }
      }
      if (!record && linkedConfigured) {
        return {
          success: true,
          configured: true,
          connected: false,
          reconnectRequired: true,
          email: null,
          code: "GOOGLE_DRIVE_RECONNECT_REQUIRED",
          browserClientId: linkedClientId || null,
        };
      }
      return {
        success: true,
        configured: true,
        connected: Boolean(record),
        email: record?.email ?? null,
        browserClientId: linkedClientId || null,
      };
    } catch (error) {
      if (error instanceof Error && error.message === "GOOGLE_DRIVE_IDENTITY_CONFLICT") {
        return reply.code(409).send({ success: false, connected: false, code: "GOOGLE_DRIVE_IDENTITY_CONFLICT", error: "This Google account is connected to another workspace. Disconnect duplicate connections and reconnect separately." });
      }
      request.log.error({ err: error }, "Google Drive credential storage could not be read");
      return reply.code(500).send({ success: false, error: "Google Drive credentials could not be decrypted. Check the encryption key." });
    }
  });

  app.get("/api/cloud/drive/compliance", async (request, reply) => {
    if (!allowFrontend(request, reply)) return;
    const principal = await requireWorkspace(request, reply);
    if (!principal) return;
    reply.header("Cache-Control", "no-store");
    const status = resolveGeminiComplianceStatus(process.env);
    const restrictedAccess = resolveDriveRestrictedAccess(process.env, principal.userId);
    return {
      success: true,
      googleDriveBrowsing: restrictedAccess.allowed,
      restrictedAccess: {
        approved: restrictedAccess.approved,
        controlledVerification: restrictedAccess.controlledVerification,
        reason: restrictedAccess.reason,
      },
      driveGeminiProcessing: {
        approved: status.driveProcessingApproved,
        reason: status.reason,
        serviceTier: status.serviceTier,
        dataProcessingTermsVerified: status.dataProcessingTermsVerified,
      },
    };
  });

  app.get("/api/cloud/drive/connect", async (request, reply) => {
    // Browser navigation; still requires a valid server session and Workspace.
    if (!allowFrontend(request, reply)) return;
    const principal = await requireWorkspace(request, reply);
    if (!principal) return;
    if (!requireRestrictedDriveAccess(principal, reply)) return;
    if (!configured) {
      return reply.code(503).send({
        success: false,
        code: configurationCode,
        error: "Google Drive OAuth configuration is invalid.",
      });
    }
    const state = base64url(randomBytes(32));
    const verifier = base64url(randomBytes(32));
    const challenge = createHash("sha256").update(verifier).digest("base64url");
    pendingStates.set(state, { verifier, expiresAt: Date.now() + 10 * 60 * 1000, userId: principal.userId, workspaceId: principal.workspaceId });
    // Clean expired entries in this process without background timers.
    for (const [key, value] of pendingStates) {
      if (value.expiresAt < Date.now()) pendingStates.delete(key);
    }
    const url = new URL(GOOGLE_OAUTH_URL);
    url.searchParams.set("client_id", clientId);
    url.searchParams.set("redirect_uri", redirectUri);
    url.searchParams.set("response_type", "code");
    url.searchParams.set("scope", `openid email ${DRIVE_SCOPE}`);
    url.searchParams.set("access_type", "offline");
    url.searchParams.set("prompt", "consent");
    url.searchParams.set("state", state);
    url.searchParams.set("code_challenge", challenge);
    url.searchParams.set("code_challenge_method", "S256");
    reply.header("Set-Cookie", cookieHeader(STATE_COOKIE, state, 600));
    return reply.redirect(url.toString());
  });

  app.get("/api/cloud/drive/oauth/callback", async (request, reply) => {
    const query = request.query as { state?: string; code?: string; error?: string };
    const localState = parseCookie(request, STATE_COOKIE);
    reply.header("Cache-Control", "no-store");
    reply.header("Set-Cookie", cookieHeader(STATE_COOKIE, "", 0));
    const principal = await requireWorkspace(request, reply);
    if (!principal) return;
    if (!resolveDriveRestrictedAccess(process.env, principal.userId).allowed) {
      return reply.redirect(`${frontendUrl}/cloud-storage?drive=restricted_access_unavailable`);
    }
    if (query.error) {
      return reply.redirect(`${frontendUrl}/cloud-storage?drive=authorization_denied`);
    }
    const pending = query.state ? pendingStates.get(query.state) : undefined;
    if (query.state) pendingStates.delete(query.state);
    if (!query.code || !query.state || !localState ||
        !sameHash(query.state, localState) || !pending || pending.expiresAt < Date.now() ||
        pending.userId !== principal.userId || pending.workspaceId !== principal.workspaceId) {
      return reply.redirect(`${frontendUrl}/cloud-storage?drive=invalid_state`);
    }
    try {
      const response = await fetch(GOOGLE_TOKEN_URL, {
        method: "POST",
        body: new URLSearchParams({
          code: query.code,
          client_id: clientId,
          client_secret: clientSecret,
          redirect_uri: redirectUri,
          code_verifier: pending.verifier,
          grant_type: "authorization_code",
        }),
        signal: AbortSignal.timeout(20_000),
      });
      const result = (await response.json()) as GoogleTokens;
      if (!response.ok || !result.refresh_token || !result.access_token) {
        throw new Error(`Google authorization code exchange failed with HTTP ${response.status}.`);
      }
      let email = "Google Drive account";
      try {
        const userinfo = await fetch("https://openidconnect.googleapis.com/v1/userinfo", {
          headers: { Authorization: `Bearer ${result.access_token}` },
          signal: AbortSignal.timeout(12_000),
        });
        if (userinfo.ok) {
          const profile = (await userinfo.json()) as { email?: string };
          if (profile.email) email = profile.email;
        }
      } catch {
        // Account email display is optional; Drive file access still works.
      }
      // The email is returned by Google userinfo, never by the browser.
      // Without verified identity, do not create a cloud connection.
      if (!normalizedGoogleEmail(email) || await driveIdentityConflicts(principal.workspaceId, email)) {
        return reply.redirect(`${frontendUrl}/cloud-storage?drive=identity_conflict`);
      }
      // Atomic filesystem claim also blocks concurrent callbacks for the same identity.
      const identityHash = createHash("sha256").update(email.trim().toLowerCase()).digest("hex");
      const claimDir = path.join(storageRoot, "drive-identity-claims", identityHash);
      await mkdir(path.dirname(claimDir), { recursive: true, mode: 0o700 });
      let newlyClaimed = false;
      try {
        await mkdir(claimDir, { mode: 0o700 });
        newlyClaimed = true;
        await writeFile(path.join(claimDir, "workspace"), principal.workspaceId, { mode: 0o600, flag: "wx" });
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
        const owner = await readFile(path.join(claimDir, "workspace"), "utf8").catch(() => "");
        if (owner.trim() !== principal.workspaceId) return reply.redirect(`${frontendUrl}/cloud-storage?drive=identity_conflict`);
      }
      try {
        if (await driveIdentityConflicts(principal.workspaceId, email)) {
          if (newlyClaimed) await rm(claimDir, { recursive: true, force: true });
          return reply.redirect(`${frontendUrl}/cloud-storage?drive=identity_conflict`);
        }
        await saveStoredAuth(principal.workspaceId, {
          workspaceId: principal.workspaceId,
          refreshToken: result.refresh_token,
          email,
          connectedAt: new Date().toISOString(),
        });
      } catch (error) {
        if (newlyClaimed) await rm(claimDir, { recursive: true, force: true }).catch(() => {});
        throw error;
      }
      accessTokens.set(principal.workspaceId, {
        token: result.access_token,
        expiresAt: Date.now() + Math.max(60, result.expires_in ?? 3600) * 1000,
      });
      return reply.redirect(`${frontendUrl}/cloud-storage?drive=connected`);
    } catch (error) {
      request.log.error({ err: error }, "Google Drive OAuth callback failed");
      return reply.redirect(`${frontendUrl}/cloud-storage?drive=callback_error`);
    }
  });

  app.get("/api/cloud/drive/files", async (request, reply) => {
    if (!allowFrontend(request, reply)) return;
    const principal = await requireWorkspace(request, reply);
    if (!principal) return;
    if (!requireRestrictedDriveAccess(principal, reply)) return;
    if (!configured && !linkedConfigured) return reply.code(503).send({ success: false, error: "Google Drive is not configured." });
    let accessToken: string | null = await browserAccessToken(principal.workspaceId);
    if (!accessToken && linkedConfigured) {
      const linked = await linkedAccount(principal.userId);
      if (linked) accessToken = await linkedAccessToken(linked);
    }
    if (!accessToken) {
      let record: StoredGoogleAuth | null;
      try { record = await requireUniqueDriveRecord(principal.workspaceId); }
      catch (error) {
        if (error instanceof Error && error.message === "GOOGLE_DRIVE_IDENTITY_CONFLICT") {
          return reply.code(409).send({ success: false, code: "GOOGLE_DRIVE_IDENTITY_CONFLICT" });
        }
        request.log.error({ err: error }, "Drive identity validation failed");
        return reply.code(503).send({ success: false, code: "DRIVE_IDENTITY_CHECK_FAILED" });
      }
      if (record) accessToken = await refreshAccessToken(record, principal.workspaceId);
    }
    if (!accessToken) {
      return reply.code(401).send({
        success: false,
        code: "GOOGLE_DRIVE_RECONNECT_REQUIRED",
        error: "Connect Google Drive for this workspace.",
      });
    }
    const query = request.query as { folderId?: string; pageSize?: string; pageToken?: string };
    const folderId = query.folderId || "root";
    if (!/^[a-zA-Z0-9_-]{1,256}$/.test(folderId)) {
      return reply.code(400).send({ success: false, error: "Invalid folder ID." });
    }
    const pageSize = Math.max(1, Math.min(100, Number(query.pageSize) || 100));
    if (query.pageToken && query.pageToken.length > 2048) {
      return reply.code(400).send({ success: false, error: "Invalid pagination token." });
    }
    try {
      const token = accessToken;
      const url = new URL(GOOGLE_DRIVE_API);
      url.searchParams.set("q", `'${folderId}' in parents and trashed = false`);
      url.searchParams.set("pageSize", String(pageSize));
      url.searchParams.set("fields", "nextPageToken,files(id,name,mimeType,description,modifiedTime,size,webViewLink,iconLink,thumbnailLink)");
      url.searchParams.set("orderBy", "folder,name");
      if (query.pageToken) url.searchParams.set("pageToken", query.pageToken);
      const response = await fetch(url, {
        headers: { Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(25_000),
      });
      const result = (await response.json()) as {
        files?: unknown[]; nextPageToken?: string; error?: { message?: string };
      };
      if (!response.ok) {
        request.log.warn({ status: response.status }, "Google Drive files.list failed");
        return reply.code(response.status === 401 ? 401 : 502).send({
          success: false,
          error: result.error?.message ?? `Google Drive file listing failed (${response.status}).`,
        });
      }
      return {
        success: true,
        files: Array.isArray(result.files) ? result.files : [],
        nextPageToken: result.nextPageToken ?? null,
      };
    } catch (error) {
      if (error instanceof DriveReconnectRequiredError) {
        return reply.code(401).send({
          success: false,
          code: error.code,
          error: "Google Drive authorization expired. Reconnect the account.",
        });
      }
      request.log.error({ err: error }, "Google Drive list error");
      return reply.code(502).send({ success: false, error: errorText(error) });
    }
  });

  // V3: download a SELECTED passport photo into the browser's existing OCR flow.
  // No Drive file is modified and nothing is persisted until the user confirms Review.
  app.get("/api/cloud/drive/files/:fileId/content", async (request, reply) => {
    if (!allowFrontend(request, reply)) return;
    const principal = await requireWorkspace(request, reply);
    if (!principal) return;
    if (!requireRestrictedDriveAccess(principal, reply)) return;
    const geminiCompliance = resolveGeminiComplianceStatus(process.env);
    if (!geminiCompliance.driveProcessingApproved) {
      return reply.code(409).send({
        success: false,
        code: "DRIVE_GEMINI_PROCESSING_DISABLED",
        reason: geminiCompliance.reason,
        error: "Google Drive import is paused until the Gemini service tier and Drive processing terms are verified.",
      });
    }
    if (!configured && !linkedConfigured) {
      return reply.code(503).send({ success: false, error: "Google Drive is not configured." });
    }
    let accessToken: string | null = await browserAccessToken(principal.workspaceId);
    if (!accessToken && linkedConfigured) {
      const linked = await linkedAccount(principal.userId);
      if (linked) accessToken = await linkedAccessToken(linked);
    }
    if (!accessToken) {
      let record: StoredGoogleAuth | null;
      try { record = await requireUniqueDriveRecord(principal.workspaceId); }
      catch (error) {
        if (error instanceof Error && error.message === "GOOGLE_DRIVE_IDENTITY_CONFLICT") {
          return reply.code(409).send({ success: false, code: "GOOGLE_DRIVE_IDENTITY_CONFLICT" });
        }
        request.log.error({ err: error }, "Drive identity validation failed");
        return reply.code(503).send({ success: false, code: "DRIVE_IDENTITY_CHECK_FAILED" });
      }
      if (record) accessToken = await refreshAccessToken(record, principal.workspaceId);
    }
    if (!accessToken) return reply.code(401).send({ success: false, code: "GOOGLE_DRIVE_RECONNECT_REQUIRED", error: "Connect Google Drive first." });
    const { fileId } = request.params as { fileId: string };
    if (!/^[a-zA-Z0-9_-]{1,256}$/.test(fileId)) {
      return reply.code(400).send({ success: false, error: "Invalid Google Drive file ID." });
    }
    const maxBytes = 14 * 1024 * 1024; // Lower than /api/ocr multipart limit (15 MiB).
    const accepted = new Set(["image/jpeg", "image/png", "image/webp"]);
    try {
      const token = accessToken;
      const metaUrl = new URL(`${GOOGLE_DRIVE_API}/${encodeURIComponent(fileId)}`);
      metaUrl.searchParams.set("fields", "id,name,mimeType,size,trashed");
      const metadataResponse = await fetch(metaUrl, {
        headers: { Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(20_000),
      });
      if (!metadataResponse.ok) {
        return reply.code(metadataResponse.status === 404 ? 404 : 502).send({
          success: false,
          error: `Google Drive file information unavailable (${metadataResponse.status}).`,
        });
      }
      const metadata = (await metadataResponse.json()) as {
        id?: string; name?: string; mimeType?: string; size?: string; trashed?: boolean;
      };
      if (metadata.id !== fileId || metadata.trashed || !metadata.mimeType || !accepted.has(metadata.mimeType)) {
        return reply.code(415).send({
          success: false,
          error: "Passport import currently supports JPG, PNG and WEBP images only.",
        });
      }
      if (metadata.size && (Number(metadata.size) > maxBytes || !Number.isFinite(Number(metadata.size)))) {
        return reply.code(413).send({ success: false, error: "This image is too large (14 MB maximum)." });
      }

      const mediaUrl = new URL(`${GOOGLE_DRIVE_API}/${encodeURIComponent(fileId)}`);
      mediaUrl.searchParams.set("alt", "media");
      const mediaResponse = await fetch(mediaUrl, {
        headers: { Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(30_000),
      });
      if (!mediaResponse.ok || !mediaResponse.body) {
        return reply.code(502).send({
          success: false,
          error: `Could not download image from Google Drive (${mediaResponse.status}).`,
        });
      }
      const contentLength = Number(mediaResponse.headers.get("content-length") ?? "0");
      if (contentLength > maxBytes) {
        await mediaResponse.body.cancel().catch(() => undefined);
        return reply.code(413).send({ success: false, error: "This image is too large (14 MB maximum)." });
      }
      const parts: Uint8Array[] = [];
      let total = 0;
      const reader = mediaResponse.body.getReader();
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          total += value.length;
          if (total > maxBytes) {
            await reader.cancel().catch(() => undefined);
            return reply.code(413).send({ success: false, error: "Image exceeds the 14 MB import limit." });
          }
          parts.push(value);
        }
      } finally {
        reader.releaseLock();
      }
      const image = Buffer.concat(parts.map((part) => Buffer.from(part)), total);
      const signatureOk = metadata.mimeType === "image/jpeg"
        ? image.length >= 3 && image[0] === 0xff && image[1] === 0xd8 && image[2] === 0xff
        : metadata.mimeType === "image/png"
          ? image.length >= 8 && image.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10]))
          : image.length >= 12 && image.toString("ascii",0,4) === "RIFF" && image.toString("ascii",8,12) === "WEBP";
      if (!signatureOk) {
        return reply.code(415).send({ success: false, error: "File data does not match its image format." });
      }
      const secret = process.env.BETTER_AUTH_SECRET || "";
      if (secret.length < 32) {
        return reply.code(503).send({ success: false, code: "DRIVE_IMPORT_GRANT_UNAVAILABLE" });
      }
      const grant = createDriveImportGrant({
        secret,
        workspaceId: principal.workspaceId,
        fileId,
        bytes: image,
      });
      reply.header("Cache-Control", "private, no-store");
      reply.header("X-Content-Type-Options", "nosniff");
      reply.header("X-Scanviora-Drive-Import-Token", grant);
      reply.header("Access-Control-Expose-Headers", "X-Scanviora-Drive-Import-Token");
      reply.header("Content-Disposition", 'attachment; filename="docscan-drive-passport-image"');
      return reply.type(metadata.mimeType).send(image);
    } catch (error) {
      if (error instanceof DriveReconnectRequiredError) {
        return reply.code(401).send({
          success: false,
          code: error.code,
          error: "Google Drive authorization expired. Reconnect the account.",
        });
      }
      request.log.error({ err: error }, "Google Drive passport photo download error");
      return reply.code(502).send({ success: false, error: "Could not import photo from Google Drive." });
    }
  });

  app.post("/api/cloud/drive/disconnect", async (request, reply) => {
    if (!allowFrontend(request, reply) || !allowMutationOrigin(request, reply)) return;
    const principal = await requireWorkspace(request, reply);
    if (!principal) return;
    const current = await readStoredAuth(principal.workspaceId);
    const linked = await linkedAccount(principal.userId);
    const browser = browserTokens.get(principal.workspaceId);
    const inMemory = accessTokens.get(principal.workspaceId);
    const revokeCandidates = new Set<string>();
    if (current?.refreshToken) revokeCandidates.add(current.refreshToken);
    if (linked?.refreshToken) revokeCandidates.add(linked.refreshToken);
    if (browser?.token) revokeCandidates.add(browser.token);
    if (inMemory?.token) revokeCandidates.add(inMemory.token);
    if (linked?.accessToken) revokeCandidates.add(linked.accessToken);
    const revocationResults = await Promise.all(
      [...revokeCandidates].map(token => revokeGoogleOAuthToken(token)),
    );
    const revocationSucceeded = revocationResults.some(Boolean);
    await unlink(workspaceAuthFile(principal.workspaceId)).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== "ENOENT") throw error;
    });
    accessTokens.delete(principal.workspaceId);
    browserTokens.delete(principal.workspaceId);
    if (linked) {
      const remainingScopes = linked.scope.split(",").filter(scope => !driveScopes.has(scope));
      await authPool.query(
        `UPDATE auth.account
            SET "accessToken"=NULL, "refreshToken"=NULL, scope=$1, "updatedAt"=NOW()
          WHERE "userId"=$2 AND "providerId"='google'`,
        [remainingScopes.join(",") || null, principal.userId],
      );
    }
    if (current && normalizedGoogleEmail(current.email)) {
      const hash = createHash("sha256").update(current.email.trim().toLowerCase()).digest("hex");
      const claimDir = path.join(storageRoot, "drive-identity-claims", hash);
      const owner = await readFile(path.join(claimDir, "workspace"), "utf8").catch(() => "");
      if (owner.trim() === principal.workspaceId) await rm(claimDir, { recursive: true, force: true });
    }
    return {
      success: true,
      connected: false,
      googleRevocationAttempted: revokeCandidates.size > 0,
      googleRevoked: revocationSucceeded,
    };
  });
}
