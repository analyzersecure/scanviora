import 'dotenv/config';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import pg from 'pg';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const prismaCli = path.join(root, 'node_modules', 'prisma-next', 'dist', 'prisma.js');

if (!process.env.DATABASE_URL) {
  throw new Error('DATABASE_URL is required');
}
if (process.env.NODE_ENV === 'production'
    && process.env.SCANVIORA_CONFIRM_MIGRATE !== '1') {
  throw new Error('Set SCANVIORA_CONFIRM_MIGRATE=1 for an explicit production migration');
}

function runPrisma(label, args) {
  console.log(`[migration] ${label}`);
  const result = spawnSync(process.execPath, [prismaCli, ...args], {
    cwd: root,
    env: process.env,
    stdio: 'inherit',
  });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(`Migration command failed: ${label}`);
  }
}

function runNode(label, script) {
  console.log(`[migration] ${label}`);
  const result = spawnSync(process.execPath, [script], {
    cwd: root,
    env: process.env,
    stdio: 'inherit',
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`Migration step failed: ${label}`);
}

async function tenantStageDurable() {
  const pool = new pg.Pool({
    connectionString: process.env.DATABASE_URL,
    connectionTimeoutMillis: 5_000,
    max: 1,
  });
  try {
    const result = await pool.query(
      `SELECT EXISTS (
         SELECT 1 FROM prisma_contract.ledger
          WHERE destination_core_hash = 'f13718f796fa43acd2767f1413ef4da44f1bf649e9feb626e9c2ab95ef18392c'
       ) AS durable`,
    ).catch(() => ({ rows: [] }));
    return result.rows[0]?.durable === true;
  } finally {
    await pool.end();
  }
}

runPrisma('validate migration graph', ['migration', 'check']);
runPrisma('show current migration state', ['migration', 'status']);
runNode('initialize auth baseline idempotently', path.join(root, 'deploy', 'init-auth-schema.mjs'));
if (!await tenantStageDurable()) {
  runPrisma('ensure historical tenant migrations are durable', [
    'db',
    'migrate',
    '--to',
    '20261101T0400_workspace_tenant_columns',
    '--yes',
    '--no-interactive',
  ]);
}
runPrisma('apply pending contract migrations', ['db', 'migrate', '--yes', '--no-interactive']);
runPrisma('verify final migration state', ['migration', 'status']);
console.log('[migration] complete');
