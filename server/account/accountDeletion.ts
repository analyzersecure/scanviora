import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { fromNodeHeaders } from 'better-auth/node';
import { createHash, randomUUID } from 'node:crypto';
import { cp, lstat, mkdir, readFile, readdir, rename, rm } from 'node:fs/promises';
import path from 'node:path';
import { Pool, type PoolClient } from 'pg';
import { auth, authSessionFromNodeHeaders } from '../auth/auth';
import {
  revokeGoogleOAuthToken,
  revokeWorkspaceDriveCredential,
} from '../cloud/googleDrive';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const CONFIRMATION = 'DELETE MY ACCOUNT';
const GOOGLE_REAUTH_MAX_AGE_MS = 10 * 60 * 1000;
const AUTH_ATTEMPTS = new Map<string, { failures: number; resetAt: number }>();

export type MembershipSummary = {
  workspaceId: string;
  role: string;
  memberCount: number;
  otherOwnerCount: number;
};

export type AccountContext = {
  email: string;
  hasPassword: boolean;
  googleTokens: string[];
  memberships: MembershipSummary[];
};

export type HeldContract = {
  id: string;
  contractType: string;
  status: string;
  data: Record<string, unknown> | null;
  outputFilePath: string | null;
  retentionReason: string;
  retainUntil: string | null;
};

export type RetainedContract = {
  id: string;
  sourceContractId: string;
  workspaceFingerprint: string;
  contractType: string;
  status: string;
  data: Record<string, unknown> | null;
  outputFilePath: string | null;
  retentionReason: string;
  retainUntil: string | null;
  storedPath: string;
};

export type AccountDeletionTransaction = {
  loadContext(userId: string, lock?: boolean): Promise<AccountContext | null>;
  loadHeldContracts(workspaceId: string): Promise<HeldContract[]>;
  retainContract(contract: RetainedContract): Promise<void>;
  deleteWorkspaceData(workspaceId: string): Promise<void>;
  deleteWorkspace(workspaceId: string): Promise<void>;
  deleteMembership(userId: string, workspaceId: string): Promise<void>;
  deleteUser(userId: string, email: string): Promise<void>;
};

export type AccountDeletionStore = {
  loadContext(userId: string): Promise<AccountContext | null>;
  transaction<T>(work: (tx: AccountDeletionTransaction) => Promise<T>): Promise<T>;
};

export type AccountDeletionBlockers = {
  sharedWorkspaceOwnership: boolean;
  details: Array<{ code: string; workspaceIndex: number }>;
};

export type AccountDeletionPlan = {
  deleteWorkspaceIds: string[];
  removeMembershipIds: string[];
  blockers: AccountDeletionBlockers;
};

export class AccountDeletionError extends Error {
  constructor(
    public readonly statusCode: number,
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'AccountDeletionError';
  }
}

export class PgAccountDeletionTransaction implements AccountDeletionTransaction {
  constructor(private readonly client: PoolClient) {}

  async loadContext(userId: string, lock = false): Promise<AccountContext | null> {
    const user = await this.client.query(
      `SELECT u.email,
              EXISTS (
                SELECT 1 FROM auth.account a
                 WHERE a."userId"=u.id AND a."providerId"='credential'
              ) AS "hasPassword"
         FROM auth."user" u
        WHERE u.id=$1
        ${lock ? 'FOR UPDATE' : ''}`,
      [userId],
    );
    const row = user.rows[0];
    if (!row || typeof row.email !== 'string') return null;
    const [tokens, memberships] = await Promise.all([
      this.client.query(
        `SELECT "accessToken", "refreshToken"
           FROM auth.account
          WHERE "userId"=$1 AND "providerId"='google'`,
        [userId],
      ),
      this.client.query(
        `SELECT w.id AS "workspaceId", wm.role,
                (SELECT COUNT(*)::int FROM auth.workspace_member x
                  WHERE x."workspaceId"=w.id) AS "memberCount",
                (SELECT COUNT(*)::int FROM auth.workspace_member x
                  WHERE x."workspaceId"=w.id
                    AND x.role='owner'
                    AND x."userId"<>$1) AS "otherOwnerCount"
           FROM auth.workspace_member wm
           JOIN auth.workspace w ON w.id=wm."workspaceId"
          WHERE wm."userId"=$1
          ORDER BY w.id`,
        [userId],
      ),
    ]);
    const googleTokens = [...new Set(tokens.rows.flatMap(account => [
      account.accessToken,
      account.refreshToken,
    ]).filter((value): value is string => typeof value === 'string' && value.length > 0))];
    return {
      email: row.email,
      hasPassword: row.hasPassword === true,
      googleTokens,
      memberships: memberships.rows.map(value => ({
        workspaceId: String(value.workspaceId),
        role: String(value.role),
        memberCount: Number(value.memberCount),
        otherOwnerCount: Number(value.otherOwnerCount),
      })),
    };
  }

  async loadHeldContracts(workspaceId: string): Promise<HeldContract[]> {
    const result = await this.client.query(
      `SELECT id, "contractType", status, data, "outputFilePath",
              COALESCE(data::jsonb, '{}'::jsonb)->>'retentionReason' AS "retentionReason",
              COALESCE(data::jsonb, '{}'::jsonb)->>'retainUntil' AS "retainUntil"
         FROM public.contract
        WHERE "workspaceId"=$1
          AND LOWER(COALESCE(data::jsonb, '{}'::jsonb)->>'legalHold')='true'`,
      [workspaceId],
    );
    return result.rows.map(row => ({
      id: String(row.id),
      contractType: String(row.contractType),
      status: String(row.status),
      data: row.data && typeof row.data === 'object' ? row.data as Record<string, unknown> : null,
      outputFilePath: typeof row.outputFilePath === 'string' ? row.outputFilePath : null,
      retentionReason: typeof row.retentionReason === 'string' ? row.retentionReason.trim() : '',
      retainUntil: typeof row.retainUntil === 'string' ? row.retainUntil : null,
    }));
  }

  async retainContract(contract: RetainedContract): Promise<void> {
    await this.client.query(
      `INSERT INTO public.scanviora_retained_contract
        (id, "sourceContractId", "workspaceFingerprint", "contractType", status,
         data, "outputFilePath", "retentionReason", "retainUntil", "storedPath")
       VALUES ($1,$2,$3,$4,$5,$6::json,$7,$8,$9::date,$10)`,
      [
        contract.id,
        contract.sourceContractId,
        contract.workspaceFingerprint,
        contract.contractType,
        contract.status,
        JSON.stringify(contract.data ?? {}),
        contract.outputFilePath,
        contract.retentionReason,
        contract.retainUntil,
        contract.storedPath,
      ],
    );
  }

  async deleteWorkspaceData(workspaceId: string): Promise<void> {
    // Every statement is tenant-scoped. The workspace FK is deliberately
    // removed later so one tenant's deletion can never cascade into another.
    for (const table of [
      'scanviora_batch_event',
      'scanviora_batch_item',
      'scanviora_batch_group',
      'scanviora_batch',
      'scanviora_ocr_cache',
      'scanviora_imported_file',
      'scanviora_gemini_daily_usage',
      'scanviora_person_trash',
      'contract',
      'scan',
      '"personDocument"',
      'person',
    ]) {
      await this.client.query(
        `DELETE FROM public.${table} WHERE "workspaceId"=$1`,
        [workspaceId],
      );
    }
  }

  async deleteWorkspace(workspaceId: string): Promise<void> {
    await this.client.query(
      `DELETE FROM auth.workspace_member WHERE "workspaceId"=$1`,
      [workspaceId],
    );
    await this.client.query(
      `DELETE FROM auth.workspace WHERE id=$1`,
      [workspaceId],
    );
  }

  async deleteMembership(userId: string, workspaceId: string): Promise<void> {
    await this.client.query(
      `DELETE FROM auth.workspace_member WHERE "userId"=$1 AND "workspaceId"=$2`,
      [userId, workspaceId],
    );
  }

  async deleteUser(userId: string, email: string): Promise<void> {
    await this.client.query(`DELETE FROM auth.session WHERE "userId"=$1`, [userId]);
    await this.client.query(`DELETE FROM auth.account WHERE "userId"=$1`, [userId]);
    await this.client.query(
      `DELETE FROM auth.verification WHERE identifier=$2 OR value=$1`,
      [userId, email],
    );
    await this.client.query(`DELETE FROM auth.workspace_member WHERE "userId"=$1`, [userId]);
    await this.client.query(`DELETE FROM auth."user" WHERE id=$1`, [userId]);
  }
}

class PgAccountDeletionStore implements AccountDeletionStore {
  constructor(private readonly pool: Pool) {}

  async loadContext(userId: string): Promise<AccountContext | null> {
    const client = await this.pool.connect();
    try {
      return await new PgAccountDeletionTransaction(client).loadContext(userId);
    } finally {
      client.release();
    }
  }

  async transaction<T>(work: (tx: AccountDeletionTransaction) => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const result = await work(new PgAccountDeletionTransaction(client));
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }
}

export function buildAccountDeletionPlan(
  memberships: MembershipSummary[],
): AccountDeletionPlan {
  const seen = new Set<string>();
  const details: AccountDeletionBlockers['details'] = [];
  const deleteWorkspaceIds: string[] = [];
  const removeMembershipIds: string[] = [];
  memberships.forEach((membership, workspaceIndex) => {
    if (!UUID.test(membership.workspaceId) || seen.has(membership.workspaceId)) {
      details.push({ code: 'INVALID_OR_DUPLICATE_WORKSPACE', workspaceIndex });
      return;
    }
    seen.add(membership.workspaceId);
    if (membership.role === 'owner') {
      if (membership.memberCount !== 1 || membership.otherOwnerCount !== 0) {
        details.push({ code: 'SHARED_WORKSPACE_OWNERSHIP', workspaceIndex });
      } else {
        deleteWorkspaceIds.push(membership.workspaceId);
      }
      return;
    }
    removeMembershipIds.push(membership.workspaceId);
  });
  return {
    deleteWorkspaceIds,
    removeMembershipIds,
    blockers: {
      sharedWorkspaceOwnership: details.length > 0,
      details,
    },
  };
}

function workspaceFingerprint(workspaceId: string): string {
  return createHash('sha256').update(`scanviora-account-deletion\0${workspaceId}`).digest('hex');
}

function retainable(contract: HeldContract, now: Date): boolean {
  if (!contract.retentionReason) {
    throw new AccountDeletionError(
      409,
      'LEGAL_HOLD_METADATA_INCOMPLETE',
      'A contract is marked as legally retained but has no retention reason.',
    );
  }
  if (!contract.retainUntil) return true;
  const until = Date.parse(`${contract.retainUntil}T23:59:59.999Z`);
  if (!Number.isFinite(until)) {
    throw new AccountDeletionError(
      409,
      'LEGAL_HOLD_METADATA_INCOMPLETE',
      'A retained contract has an invalid retainUntil value.',
    );
  }
  return until >= now.getTime();
}

function containedPath(root: string, candidate: string): boolean {
  const relative = path.relative(root, candidate);
  return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
}

async function copyRetainedFiles(
  storageRoot: string,
  workspaceId: string,
  contractId: string,
  retentionId: string,
): Promise<string> {
  const retentionRoot = path.join(storageRoot, 'legal-retention');
  const destination = path.join(retentionRoot, retentionId);
  if (!containedPath(retentionRoot, destination)) throw new Error('UNSAFE_RETENTION_PATH');
  const workspaceRoot = path.join(storageRoot, 'workspaces', workspaceId);
  const contractDirectory = path.join(workspaceRoot, 'contracts', contractId);
  const draftFile = path.join(workspaceRoot, 'remote-drafts', `${contractId}.json`);
  await mkdir(destination, { recursive: true, mode: 0o700 });
  await cp(contractDirectory, path.join(destination, 'contract'), {
    recursive: true,
    force: false,
    errorOnExist: true,
  }).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== 'ENOENT') throw error;
  });
  await cp(draftFile, path.join(destination, 'remote-draft.json'), {
    force: false,
    errorOnExist: true,
  }).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== 'ENOENT') throw error;
  });
  return path.relative(storageRoot, destination).split(path.sep).join('/');
}

async function stageWorkspace(
  storageRoot: string,
  workspaceId: string,
): Promise<{ original: string; staged: string } | null> {
  if (!UUID.test(workspaceId)) throw new Error('INVALID_WORKSPACE_ID');
  const workspacesRoot = path.join(storageRoot, 'workspaces');
  const original = path.join(workspacesRoot, workspaceId);
  if (!containedPath(workspacesRoot, original)) throw new Error('UNSAFE_WORKSPACE_PATH');
  let metadata;
  try {
    metadata = await lstat(original);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  }
  if (!metadata.isDirectory() || metadata.isSymbolicLink()) {
    throw new Error('UNSAFE_WORKSPACE_PATH');
  }
  const pendingRoot = path.join(storageRoot, 'account-deletion-pending');
  await mkdir(pendingRoot, { recursive: true, mode: 0o700 });
  const staged = path.join(pendingRoot, `${workspaceId}-${randomUUID()}`);
  await rename(original, staged);
  return { original, staged };
}

async function stageDriveIdentityClaims(
  storageRoot: string,
  workspaceIds: string[],
): Promise<Array<{ original: string; staged: string }>> {
  const targets = new Set(workspaceIds);
  if (!targets.size) return [];
  const claimRoot = path.join(storageRoot, 'drive-identity-claims');
  const entries = await readdir(claimRoot, { withFileTypes: true }).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return [];
    throw error;
  });
  const pendingRoot = path.join(storageRoot, 'account-deletion-pending');
  await mkdir(pendingRoot, { recursive: true, mode: 0o700 });
  const staged: Array<{ original: string; staged: string }> = [];
  for (const entry of entries) {
    if (!entry.isDirectory() || entry.isSymbolicLink()) continue;
    const original = path.join(claimRoot, entry.name);
    const owner = await readFile(path.join(original, 'workspace'), 'utf8').catch(() => '');
    if (!targets.has(owner.trim())) continue;
    const target = path.join(pendingRoot, `claim-${entry.name}-${randomUUID()}`);
    await rename(original, target);
    staged.push({ original, staged: target });
  }
  return staged;
}

export type ExecuteAccountDeletionInput = {
  userId: string;
  email: string;
  storageRoot: string;
  store: AccountDeletionStore;
  revokeToken?: (token: string) => Promise<boolean>;
  revokeWorkspaceDrive?: (workspaceId: string) => Promise<boolean>;
  now?: Date;
};

export type ExecuteAccountDeletionResult = {
  deleted: true;
  deletedWorkspaceCount: number;
  removedMembershipCount: number;
  retainedContractCount: number;
  googleRevocationAttempted: boolean;
  googleRevocationConfirmed: boolean;
};

export async function executeAccountDeletion(
  input: ExecuteAccountDeletionInput,
): Promise<ExecuteAccountDeletionResult> {
  const now = input.now ?? new Date();
  const initialContext = await input.store.loadContext(input.userId);
  if (!initialContext) {
    throw new AccountDeletionError(401, 'ACCOUNT_NOT_FOUND', 'The account no longer exists.');
  }
  const initialPlan = buildAccountDeletionPlan(initialContext.memberships);
  if (initialPlan.blockers.sharedWorkspaceOwnership) {
    throw new AccountDeletionError(
      409,
      'WORKSPACE_OWNERSHIP_ACTION_REQUIRED',
      'Transfer ownership or remove other members before deleting this account.',
    );
  }

  const tokens = new Set(initialContext.googleTokens);
  const revokeToken = input.revokeToken ?? revokeGoogleOAuthToken;
  const revokeWorkspaceDrive = input.revokeWorkspaceDrive
    ?? ((workspaceId: string) => revokeWorkspaceDriveCredential(workspaceId, input.storageRoot));
  const revocationResults: boolean[] = [];
  for (const token of tokens) {
    revocationResults.push(await revokeToken(token).catch(() => false));
  }
  for (const workspaceId of initialPlan.deleteWorkspaceIds) {
    revocationResults.push(await revokeWorkspaceDrive(workspaceId).catch(() => false));
  }

  const staged: Array<{ original: string; staged: string }> = [];
  const retentionDirectories: string[] = [];
  let result: ExecuteAccountDeletionResult | null = null;
  try {
    result = await input.store.transaction(async tx => {
      const context = await tx.loadContext(input.userId, true);
      if (!context || context.email !== input.email) {
        throw new AccountDeletionError(409, 'ACCOUNT_CHANGED', 'The account changed; sign in again.');
      }
      const plan = buildAccountDeletionPlan(context.memberships);
      if (plan.blockers.sharedWorkspaceOwnership) {
        throw new AccountDeletionError(
          409,
          'WORKSPACE_OWNERSHIP_ACTION_REQUIRED',
          'Transfer ownership or remove other members before deleting this account.',
        );
      }

      let retainedContractCount = 0;
      for (const workspaceId of plan.deleteWorkspaceIds) {
        const held = await tx.loadHeldContracts(workspaceId);
        for (const contract of held) {
          if (!retainable(contract, now)) continue;
          const retentionId = randomUUID();
          const storedPath = await copyRetainedFiles(
            input.storageRoot,
            workspaceId,
            contract.id,
            retentionId,
          );
          retentionDirectories.push(path.join(input.storageRoot, 'legal-retention', retentionId));
          await tx.retainContract({
            id: retentionId,
            sourceContractId: contract.id,
            workspaceFingerprint: workspaceFingerprint(workspaceId),
            contractType: contract.contractType,
            status: contract.status,
            data: contract.data,
            outputFilePath: contract.outputFilePath,
            retentionReason: contract.retentionReason,
            retainUntil: contract.retainUntil,
            storedPath,
          });
          retainedContractCount += 1;
        }
      }

      staged.push(...await stageDriveIdentityClaims(
        input.storageRoot,
        plan.deleteWorkspaceIds,
      ));
      for (const workspaceId of plan.deleteWorkspaceIds) {
        const stagedWorkspace = await stageWorkspace(input.storageRoot, workspaceId);
        if (stagedWorkspace) staged.push(stagedWorkspace);
        await tx.deleteWorkspaceData(workspaceId);
        await tx.deleteWorkspace(workspaceId);
      }
      for (const workspaceId of plan.removeMembershipIds) {
        await tx.deleteMembership(input.userId, workspaceId);
      }
      await tx.deleteUser(input.userId, context.email);
      return {
        deleted: true as const,
        deletedWorkspaceCount: plan.deleteWorkspaceIds.length,
        removedMembershipCount: plan.removeMembershipIds.length,
        retainedContractCount,
        googleRevocationAttempted: revocationResults.length > 0,
        googleRevocationConfirmed: revocationResults.some(Boolean),
      };
    });
  } catch (error) {
    for (const item of staged.reverse()) {
      await rename(item.staged, item.original).catch(() => undefined);
    }
    await Promise.all(retentionDirectories.map(directory =>
      rm(directory, { recursive: true, force: true }).catch(() => undefined),
    ));
    throw error;
  }

  const cleanup = await Promise.allSettled(staged.map(item =>
    rm(item.staged, { recursive: true, force: true }),
  ));
  if (cleanup.some(item => item.status === 'rejected')) {
    throw new AccountDeletionError(
      503,
      'ACCOUNT_DELETION_CLEANUP_INCOMPLETE',
      'The account was invalidated but staged file cleanup did not complete. Contact privacy support with the request time.',
    );
  }
  if (!result) throw new AccountDeletionError(503, 'ACCOUNT_DELETION_FAILED', 'Deletion did not complete.');
  return result;
}

function trustedOrigin(origin: unknown): boolean {
  if (typeof origin !== 'string') return false;
  return (process.env.SCANVIORA_AUTH_TRUSTED_ORIGINS || 'http://127.0.0.1:5173')
    .split(',').map(value => value.trim()).filter(Boolean).includes(origin);
}

function noStore(reply: FastifyReply) {
  return reply.header('Cache-Control', 'no-store')
    .header('Pragma', 'no-cache')
    .header('Referrer-Policy', 'no-referrer');
}

function authAttemptBlocked(userId: string, now = Date.now()): boolean {
  const entry = AUTH_ATTEMPTS.get(userId);
  if (!entry || entry.resetAt <= now) {
    AUTH_ATTEMPTS.delete(userId);
    return false;
  }
  return entry.failures >= 5;
}

function recordAuthFailure(userId: string, now = Date.now()): void {
  const current = AUTH_ATTEMPTS.get(userId);
  if (!current || current.resetAt <= now) {
    AUTH_ATTEMPTS.set(userId, { failures: 1, resetAt: now + 15 * 60 * 1000 });
    return;
  }
  current.failures += 1;
}

async function requestSession(request: FastifyRequest) {
  const session = await authSessionFromNodeHeaders(request.headers);
  if (!session?.session || !session.user?.id) return null;
  if (process.env.SCANVIORA_REQUIRE_EMAIL_VERIFICATION === '1'
      && session.user.emailVerified !== true) return null;
  return session;
}

function clearAuthCookies(reply: FastifyReply): void {
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  const names = [
    'better-auth.session_token',
    '__Secure-better-auth.session_token',
    'better-auth.session_data',
    '__Secure-better-auth.session_data',
    'better-auth.account_data',
    '__Secure-better-auth.account_data',
  ];
  reply.header(
    'Set-Cookie',
    names.map(name => `${name}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax${secure}`),
  );
}

export function registerAccountDeletionRoutes(
  app: FastifyInstance,
  storageRoot: string,
): void {
  const store = new PgAccountDeletionStore(new Pool({
    connectionString: process.env.DATABASE_URL,
    options: '-c search_path=auth',
    max: 3,
  }));

  app.get('/api/account/deletion/status', async (request, reply) => {
    noStore(reply);
    if (process.env.SCANVIORA_AUTH_PHASE1 !== '1') {
      return reply.code(503).send({ success: false, code: 'AUTH_DISABLED' });
    }
    try {
      const session = await requestSession(request);
      if (!session) return reply.code(401).send({ success: false, code: 'UNAUTHENTICATED' });
      const context = await store.loadContext(session.user.id);
      if (!context) return reply.code(401).send({ success: false, code: 'UNAUTHENTICATED' });
      const plan = buildAccountDeletionPlan(context.memberships);
      const sessionAge = Date.now() - new Date(session.session.createdAt).getTime();
      return {
        success: true,
        authenticated: true,
        email: context.email,
        hasPassword: context.hasPassword,
        reauthMethod: context.hasPassword ? 'password' : 'recent_google_sign_in',
        reauthenticated: context.hasPassword ? false : sessionAge <= GOOGLE_REAUTH_MAX_AGE_MS,
        canDelete: !plan.blockers.sharedWorkspaceOwnership,
        blocker: plan.blockers.sharedWorkspaceOwnership ? 'WORKSPACE_OWNERSHIP_ACTION_REQUIRED' : null,
        workspaceCount: context.memberships.length,
        workspacesToDelete: plan.deleteWorkspaceIds.length,
        membershipsToRemove: plan.removeMembershipIds.length,
        confirmationPhrase: CONFIRMATION,
        retentionPolicy: 'Contracts with data.legalHold=true, a retentionReason and an unexpired retainUntil are copied to a restricted legal-retention store before eligible workspace data is removed.',
      };
    } catch (error) {
      request.log.error({ err: error }, 'Account deletion status failed');
      return reply.code(503).send({ success: false, code: 'ACCOUNT_DELETION_STATUS_UNAVAILABLE' });
    }
  });

  app.post('/api/account/delete', async (request, reply) => {
    noStore(reply);
    if (process.env.SCANVIORA_AUTH_PHASE1 !== '1') {
      return reply.code(503).send({ success: false, code: 'AUTH_DISABLED' });
    }
    if (!trustedOrigin(request.headers.origin)) {
      return reply.code(403).send({ success: false, code: 'ORIGIN_DENIED' });
    }
    let session;
    try {
      session = await requestSession(request);
    } catch {
      return reply.code(503).send({ success: false, code: 'SESSION_CHECK_FAILED' });
    }
    if (!session) return reply.code(401).send({ success: false, code: 'UNAUTHENTICATED' });
    const userId = session.user.id;
    if (authAttemptBlocked(userId)) {
      return reply.code(429).send({ success: false, code: 'REAUTHENTICATION_RATE_LIMITED' });
    }

    const body = request.body && typeof request.body === 'object'
      ? request.body as Record<string, unknown>
      : {};
    if (body.confirmation !== CONFIRMATION || body.acknowledgeRetention !== true) {
      return reply.code(400).send({ success: false, code: 'EXPLICIT_CONFIRMATION_REQUIRED' });
    }
    const context = await store.loadContext(userId).catch(() => null);
    if (!context) return reply.code(401).send({ success: false, code: 'UNAUTHENTICATED' });
    if (context.hasPassword) {
      if (typeof body.password !== 'string' || body.password.length < 1) {
        return reply.code(428).send({ success: false, code: 'PASSWORD_REAUTHENTICATION_REQUIRED' });
      }
      try {
        const verified = await auth.api.verifyPassword({
          headers: fromNodeHeaders(request.headers),
          body: { password: body.password },
        });
        if (!verified.status) throw new Error('INVALID_PASSWORD');
      } catch {
        recordAuthFailure(userId);
        return reply.code(401).send({ success: false, code: 'REAUTHENTICATION_FAILED' });
      }
    } else {
      const sessionAge = Date.now() - new Date(session.session.createdAt).getTime();
      if (!Number.isFinite(sessionAge) || sessionAge > GOOGLE_REAUTH_MAX_AGE_MS) {
        return reply.code(428).send({ success: false, code: 'SIGN_IN_AGAIN_WITH_GOOGLE' });
      }
    }
    AUTH_ATTEMPTS.delete(userId);

    try {
      const result = await executeAccountDeletion({
        userId,
        email: context.email,
        storageRoot,
        store,
      });
      clearAuthCookies(reply);
      return reply.send({
        success: true,
        ...result,
        signedOut: true,
        message: 'Account deleted. Google access revocation was attempted where tokens were available.',
      });
    } catch (error) {
      if (error instanceof AccountDeletionError) {
        return reply.code(error.statusCode).send({
          success: false,
          code: error.code,
          message: error.message,
        });
      }
      request.log.error({ err: error }, 'Account deletion failed');
      return reply.code(503).send({
        success: false,
        code: 'ACCOUNT_DELETION_FAILED',
        message: 'Account deletion did not complete. No completion is being claimed.',
      });
    }
  });
}
