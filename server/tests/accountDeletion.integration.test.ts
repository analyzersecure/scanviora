import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  AccountDeletionError,
  executeAccountDeletion,
  type AccountContext,
  type AccountDeletionStore,
  type AccountDeletionTransaction,
  type HeldContract,
  type RetainedContract,
} from '../account/accountDeletion';

const OWNED_WORKSPACE = '11111111-1111-4111-8111-111111111111';
const SHARED_MEMBER_WORKSPACE = '22222222-2222-4222-8222-222222222222';
const OTHER_TENANT_WORKSPACE = '33333333-3333-4333-8333-333333333333';

type FakeState = {
  context: AccountContext;
  held: Record<string, HeldContract[]>;
  retained: RetainedContract[];
  deletedWorkspaceIds: string[];
  removedMembershipIds: string[];
  deletedUserIds: string[];
  transactions: number;
};

function createFakeStore(state: FakeState): AccountDeletionStore {
  const transaction: AccountDeletionTransaction = {
    async loadContext() {
      return state.context.memberships.length > 0 && state.deletedUserIds.length === 0
        ? structuredClone(state.context)
        : null;
    },
    async loadHeldContracts(workspaceId) {
      return structuredClone(state.held[workspaceId] ?? []);
    },
    async retainContract(contract) {
      state.retained.push(structuredClone(contract));
    },
    async deleteWorkspaceData(workspaceId) {
      state.deletedWorkspaceIds.push(workspaceId);
    },
    async deleteWorkspace(workspaceId) {
      if (!state.deletedWorkspaceIds.includes(workspaceId)) {
        state.deletedWorkspaceIds.push(workspaceId);
      }
    },
    async deleteMembership(_userId, workspaceId) {
      state.removedMembershipIds.push(workspaceId);
    },
    async deleteUser(_userId, _email) {
      state.deletedUserIds.push('target-user');
    },
  };
  return {
    async loadContext(userId) {
      if (userId !== 'target-user' || state.deletedUserIds.length) return null;
      return structuredClone({ ...state.context, email: 'target-user@example.test' });
    },
    async transaction(work) {
      state.transactions += 1;
      return work(transaction);
    },
  };
}

async function exists(file: string): Promise<boolean> {
  return stat(file).then(() => true).catch(() => false);
}

test('account deletion removes only the sole owner tenant and preserves legal-retention copies', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'scanviora-delete-'));
  const owned = path.join(root, 'workspaces', OWNED_WORKSPACE);
  const sharedMember = path.join(root, 'workspaces', SHARED_MEMBER_WORKSPACE);
  const otherTenant = path.join(root, 'workspaces', OTHER_TENANT_WORKSPACE);
  await mkdir(path.join(owned, 'scans'), { recursive: true });
  await mkdir(path.join(owned, 'contracts', 'held-contract'), { recursive: true });
  await mkdir(path.join(owned, 'remote-drafts'), { recursive: true });
  await writeFile(path.join(owned, 'scans', 'private.jpg'), 'owned-private-file');
  await writeFile(path.join(owned, 'contracts', 'held-contract', 'signed.pdf'), 'retained-contract');
  await writeFile(path.join(owned, 'remote-drafts', 'held-contract.json'), '{"title":"retained draft"}');
  await mkdir(path.join(sharedMember, 'scans'), { recursive: true });
  await writeFile(path.join(sharedMember, 'scans', 'shared-tenant.jpg'), 'other-user-data');
  await mkdir(path.join(otherTenant, 'scans'), { recursive: true });
  await writeFile(path.join(otherTenant, 'scans', 'unrelated.jpg'), 'unrelated-user-data');
  const ownedClaim = path.join(root, 'drive-identity-claims', 'owned-claim');
  const otherClaim = path.join(root, 'drive-identity-claims', 'other-claim');
  await mkdir(ownedClaim, { recursive: true });
  await mkdir(otherClaim, { recursive: true });
  await writeFile(path.join(ownedClaim, 'workspace'), OWNED_WORKSPACE);
  await writeFile(path.join(otherClaim, 'workspace'), OTHER_TENANT_WORKSPACE);

  const state: FakeState = {
    context: {
      email: 'target-user@example.test',
      hasPassword: true,
      googleTokens: ['refresh-token-1', 'access-token-1'],
      memberships: [
        {
          workspaceId: OWNED_WORKSPACE,
          role: 'owner',
          memberCount: 1,
          otherOwnerCount: 0,
        },
        {
          workspaceId: SHARED_MEMBER_WORKSPACE,
          role: 'member',
          memberCount: 2,
          otherOwnerCount: 1,
        },
      ],
    },
    held: {
      [OWNED_WORKSPACE]: [{
        id: 'held-contract',
        contractType: 'employment',
        status: 'complete',
        data: { title: 'Signed contract', legalHold: true },
        outputFilePath: `workspaces/${OWNED_WORKSPACE}/contracts/held-contract/signed.pdf`,
        retentionReason: 'Statutory contract-retention obligation',
        retainUntil: '2099-12-31',
      }],
    },
    retained: [],
    deletedWorkspaceIds: [],
    removedMembershipIds: [],
    deletedUserIds: [],
    transactions: 0,
  };
  const revoked: string[] = [];
  const revokedWorkspaceTokens: string[] = [];
  try {
    const result = await executeAccountDeletion({
      userId: 'target-user',
      email: 'target-user@example.test',
      storageRoot: root,
      store: createFakeStore(state),
      revokeToken: async token => {
        revoked.push(token);
        return true;
      },
      revokeWorkspaceDrive: async workspaceId => {
        revokedWorkspaceTokens.push(workspaceId);
        return true;
      },
      now: new Date('2026-11-14T00:00:00.000Z'),
    });

    assert.deepEqual(result, {
      deleted: true,
      deletedWorkspaceCount: 1,
      removedMembershipCount: 1,
      retainedContractCount: 1,
      googleRevocationAttempted: true,
      googleRevocationConfirmed: true,
    });
    assert.equal(await exists(owned), false);
    assert.equal(await exists(path.join(sharedMember, 'scans', 'shared-tenant.jpg')), true);
    assert.equal(await exists(path.join(otherTenant, 'scans', 'unrelated.jpg')), true);
    assert.equal(await exists(ownedClaim), false);
    assert.equal(await exists(otherClaim), true);
    assert.deepEqual(state.deletedWorkspaceIds, [OWNED_WORKSPACE]);
    assert.deepEqual(state.removedMembershipIds, [SHARED_MEMBER_WORKSPACE]);
    assert.deepEqual(state.deletedUserIds, ['target-user']);
    assert.deepEqual(revoked.sort(), ['access-token-1', 'refresh-token-1']);
    assert.deepEqual(revokedWorkspaceTokens, [OWNED_WORKSPACE]);
    assert.equal(state.retained.length, 1);
    const retainedFile = path.join(root, state.retained[0].storedPath, 'contract', 'signed.pdf');
    assert.equal(await readFile(retainedFile, 'utf8'), 'retained-contract');
    assert.equal(state.retained[0].retentionReason, 'Statutory contract-retention obligation');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('shared workspace owners cannot delete another user tenant', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'scanviora-delete-blocked-'));
  const shared = path.join(root, 'workspaces', OTHER_TENANT_WORKSPACE);
  await mkdir(shared, { recursive: true });
  await writeFile(path.join(shared, 'protected.txt'), 'other-owner-data');
  const state: FakeState = {
    context: {
      email: 'owner@example.test',
      hasPassword: true,
      googleTokens: ['must-not-be-revoked-before-policy-check'],
      memberships: [{
        workspaceId: OTHER_TENANT_WORKSPACE,
        role: 'owner',
        memberCount: 2,
        otherOwnerCount: 1,
      }],
    },
    held: {},
    retained: [],
    deletedWorkspaceIds: [],
    removedMembershipIds: [],
    deletedUserIds: [],
    transactions: 0,
  };
  let revoked = false;
  try {
    await assert.rejects(
      executeAccountDeletion({
        userId: 'target-user',
        email: 'target-user@example.test',
        storageRoot: root,
        store: createFakeStore(state),
        revokeToken: async () => {
          revoked = true;
          return true;
        },
      }),
      (error: unknown) =>
        error instanceof AccountDeletionError
        && error.code === 'WORKSPACE_OWNERSHIP_ACTION_REQUIRED',
    );
    assert.equal(state.transactions, 0);
    assert.equal(revoked, false);
    assert.equal(await exists(path.join(shared, 'protected.txt')), true);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('a legal hold without a documented reason blocks deletion', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'scanviora-delete-hold-'));
  const state: FakeState = {
    context: {
      email: 'target-user@example.test',
      hasPassword: true,
      googleTokens: [],
      memberships: [{
        workspaceId: OWNED_WORKSPACE,
        role: 'owner',
        memberCount: 1,
        otherOwnerCount: 0,
      }],
    },
    held: {
      [OWNED_WORKSPACE]: [{
        id: 'held-without-reason',
        contractType: 'employment',
        status: 'complete',
        data: { legalHold: true },
        outputFilePath: null,
        retentionReason: '',
        retainUntil: null,
      }],
    },
    retained: [],
    deletedWorkspaceIds: [],
    removedMembershipIds: [],
    deletedUserIds: [],
    transactions: 0,
  };
  try {
    await assert.rejects(
      executeAccountDeletion({
        userId: 'target-user',
        email: 'target-user@example.test',
        storageRoot: root,
        store: createFakeStore(state),
        revokeWorkspaceDrive: async () => false,
      }),
      (error: unknown) =>
        error instanceof AccountDeletionError
        && error.code === 'LEGAL_HOLD_METADATA_INCOMPLETE',
    );
    assert.deepEqual(state.deletedUserIds, []);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
