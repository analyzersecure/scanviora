import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { Pool } from 'pg';
import { PgAccountDeletionTransaction } from '../account/accountDeletion';

const enabled = Boolean(process.env.DATABASE_URL);

test('PostgreSQL deletion statements are tenant-scoped and roll back in the test', {
  skip: process.env.SCANVIORA_TEST_SKIP_DATABASE === '1' || !enabled,
}, async () => {
  const pool = new Pool({
    connectionString: process.env.DATABASE_URL,
    max: 1,
    connectionTimeoutMillis: 5_000,
  });
  const client = await pool.connect();
  const ownerId = `delete-test-owner-${randomUUID()}`;
  const otherId = `delete-test-other-${randomUUID()}`;
  const ownerEmail = `${ownerId}@example.test`;
  const otherEmail = `${otherId}@example.test`;
  const ownedWorkspace = randomUUID();
  const otherWorkspace = randomUUID();
  try {
    await client.query('BEGIN');
    await client.query(
      `INSERT INTO auth."user"
        (id,name,email,"emailVerified","firstName","lastName",role)
       VALUES
        ($1,'Delete Test Owner',$2,true,'Owner','Test','user'),
        ($3,'Other Tenant Owner',$4,true,'Other','Owner','user')`,
      [ownerId, ownerEmail, otherId, otherEmail],
    );
    await client.query(
      `INSERT INTO auth.workspace (id,name) VALUES ($1,'Delete test workspace'),($2,'Other tenant workspace')`,
      [ownedWorkspace, otherWorkspace],
    );
    await client.query(
      `INSERT INTO auth.workspace_member (id,"workspaceId","userId",role)
       VALUES ($1,$2,$3,'owner'),($4,$5,$6,'owner')`,
      [
        randomUUID(), ownedWorkspace, ownerId,
        randomUUID(), otherWorkspace, otherId,
      ],
    );
    await client.query(
      `INSERT INTO auth.session
        (id,"expiresAt",token,"createdAt","updatedAt","userId")
       VALUES
        ($1,NOW() + INTERVAL '1 day',$2,NOW(),NOW(),$3),
        ($4,NOW() + INTERVAL '1 day',$5,NOW(),NOW(),$3),
        ($6,NOW() + INTERVAL '1 day',$7,NOW(),NOW(),$8)`,
      [
        `delete-session-a-${randomUUID()}`, `delete-token-a-${randomUUID()}`, ownerId,
        `delete-session-b-${randomUUID()}`, `delete-token-b-${randomUUID()}`,
        `other-session-${randomUUID()}`, `other-token-${randomUUID()}`, otherId,
      ],
    );
    await client.query(
      `INSERT INTO auth.account
        (id,"accountId","providerId","userId","accessToken","refreshToken","createdAt","updatedAt")
       VALUES
        ($1,$2,'credential',$3,NULL,NULL,NOW(),NOW()),
        ($4,$5,'google',$3,'delete-access-token','delete-refresh-token',NOW(),NOW()),
        ($6,$7,'credential',$8,NULL,NULL,NOW(),NOW())`,
      [
        `delete-credential-${randomUUID()}`, ownerId, ownerId,
        `delete-google-${randomUUID()}`, ownerId,
        `other-credential-${randomUUID()}`, otherId, otherId,
      ],
    );
    await client.query(
      `INSERT INTO auth.verification
        (id,identifier,value,"expiresAt","createdAt","updatedAt")
       VALUES
        ($1,$2,$2,NOW() + INTERVAL '1 hour',NOW(),NOW()),
        ($3,$4,$4,NOW() + INTERVAL '1 hour',NOW(),NOW())`,
      [
        `delete-verification-${randomUUID()}`, ownerEmail,
        `other-verification-${randomUUID()}`, otherEmail,
      ],
    );
    await client.query(
      `INSERT INTO public.person (id,"workspaceId","firstName","lastName","updatedAt")
       VALUES ('delete-owner-person',$1,'Owner','Person',NOW()),
              ('delete-other-person',$2,'Other','Person',NOW())`,
      [ownedWorkspace, otherWorkspace],
    );
    await client.query(
      `INSERT INTO public.contract
        (id,"workspaceId","personId","contractType",status,data,"createdAt","updatedAt")
       VALUES ('delete-owner-contract',$1,'delete-owner-person','employment','draft','{}'::json,NOW(),NOW()),
              ('delete-other-contract',$2,'delete-other-person','employment','draft','{}'::json,NOW(),NOW())`,
      [ownedWorkspace, otherWorkspace],
    );

    const tx = new PgAccountDeletionTransaction(client);
    const context = await tx.loadContext(ownerId, true);
    assert.equal(context?.email, ownerEmail);
    assert.deepEqual(context?.memberships.map(value => value.workspaceId), [ownedWorkspace]);

    await tx.deleteWorkspaceData(ownedWorkspace);
    await tx.deleteWorkspace(ownedWorkspace);
    await tx.deleteUser(ownerId, ownerEmail);

    const ownerData = await client.query(
      `SELECT
        (SELECT COUNT(*)::int FROM auth."user" WHERE id=$1) AS users,
        (SELECT COUNT(*)::int FROM auth.workspace WHERE id=$2) AS workspaces,
        (SELECT COUNT(*)::int FROM auth.session WHERE "userId"=$1) AS sessions,
        (SELECT COUNT(*)::int FROM auth.account WHERE "userId"=$1) AS accounts,
        (SELECT COUNT(*)::int FROM auth.verification WHERE identifier=$3) AS verifications,
        (SELECT COUNT(*)::int FROM auth.workspace_member WHERE "userId"=$1) AS memberships,
        (SELECT COUNT(*)::int FROM public.person WHERE "workspaceId"=$2) AS people,
        (SELECT COUNT(*)::int FROM public.contract WHERE "workspaceId"=$2) AS contracts`,
      [ownerId, ownedWorkspace, ownerEmail],
    );
    assert.deepEqual(ownerData.rows[0], {
      users: 0,
      workspaces: 0,
      sessions: 0,
      accounts: 0,
      verifications: 0,
      memberships: 0,
      people: 0,
      contracts: 0,
    });
    const otherData = await client.query(
      `SELECT
        (SELECT COUNT(*)::int FROM auth."user" WHERE id=$1) AS users,
        (SELECT COUNT(*)::int FROM auth.workspace WHERE id=$2) AS workspaces,
        (SELECT COUNT(*)::int FROM auth.session WHERE "userId"=$1) AS sessions,
        (SELECT COUNT(*)::int FROM auth.account WHERE "userId"=$1) AS accounts,
        (SELECT COUNT(*)::int FROM auth.verification WHERE identifier=$3) AS verifications,
        (SELECT COUNT(*)::int FROM auth.workspace_member WHERE "userId"=$1) AS memberships,
        (SELECT COUNT(*)::int FROM public.person WHERE "workspaceId"=$2) AS people,
        (SELECT COUNT(*)::int FROM public.contract WHERE "workspaceId"=$2) AS contracts`,
      [otherId, otherWorkspace, otherEmail],
    );
    assert.deepEqual(otherData.rows[0], {
      users: 1,
      workspaces: 1,
      sessions: 1,
      accounts: 1,
      verifications: 1,
      memberships: 1,
      people: 1,
      contracts: 1,
    });
  } finally {
    await client.query('ROLLBACK').catch(() => undefined);
    client.release();
    await pool.end();
  }
});
