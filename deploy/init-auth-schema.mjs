import { readFile } from 'node:fs/promises';
import pg from 'pg';

const { Pool } = pg;
const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  throw new Error('DATABASE_URL is required');
}

const baselineSql = await readFile(new URL('./postgres/auth-baseline.sql', import.meta.url), 'utf8');
const accountDeletionSql = await readFile(new URL('./postgres/account-deletion.sql', import.meta.url), 'utf8');
const pool = new Pool({
  connectionString,
  connectionTimeoutMillis: 5000,
  max: 1,
});

try {
  await pool.query(baselineSql);
  await pool.query(accountDeletionSql);
  console.log('[deploy] auth and account-deletion schema are current');
} finally {
  await pool.end();
}
