import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import 'dotenv/config';
import { Pool } from 'pg';
import { BatchRepository } from '../batchRepository';
import { BatchStorage } from '../batchStorage';
import { commitBatch } from '../batchCommit';
import type { ItemRecognition } from '../batchTypes';

const connectionString = process.env.SCANVIORA_TEST_DATABASE_URL
  ?? process.env.DATABASE_URL;

function recognition(documentNumber: string, firstName = 'AUTO', lastName = 'OWNER'): ItemRecognition {
  return {
    documentType: 'national_id',
    fields: {
      firstName,
      lastName,
      birthDate: '1992-06-12',
      sex: '',
      nationality: '',
      documentNumber,
      issueDate: '',
      validUntil: '',
      issuingCountry: 'CZE',
      placeOfBirth: '',
      issuingAuthority: '',
      insuranceNumber: '',
      address: '',
      mrz: '',
    },
    specialtyData: {},
    warnings: [],
    quality: {
      status: 'review_required',
      missingFields: [],
      checks: [],
      confidence: null,
    },
    provider: 'gemini',
    model: 'synthetic-gemini',
    evidence: [],
    holderRole: null,
    mrzRead: null,
    sourceFields: {
      firstName: '', lastName: '', birthDate: '', sex: '', nationality: '',
      documentNumber: '', issueDate: '', validUntil: '', issuingCountry: '',
      placeOfBirth: '', issuingAuthority: '', insuranceNumber: '', address: '', mrz: '',
    },
    pages: null,
  };
}

test('batch auto-assignment groups recognized files and keeps unknown files unresolved', {
  skip: process.env.SCANVIORA_TEST_SKIP_DATABASE === '1' || !connectionString,
}, async () => {
  const pool = new Pool({ connectionString });
  const repository = new BatchRepository(pool);
  const storageRoot = path.join(process.cwd(), '.runtime', `auto-assign-${randomUUID()}`);
  const storage = new BatchStorage(storageRoot);
  const workspaceId = `test_auto_assign_${randomUUID()}`;
  try {
    await pool.query(
      `INSERT INTO auth.workspace (id, name) VALUES ($1, $1)`,
      [workspaceId],
    );
    const batch = await repository.createBatch(workspaceId, 'synthetic-user', `key_${randomUUID()}`);
    const recognized = [
      { recognition: recognition('AUTO-ID-1' + randomUUID().slice(0, 8)), name: 'auto-1.jpg' },
      { recognition: recognition('AUTO-ID-2' + randomUUID().slice(0, 8)), name: 'auto-2.jpg' },
      { recognition: recognition('', '', ''), name: 'unknown.jpg' },
    ];
    const itemIds: string[] = [];
    for (const entry of recognized) {
      const itemId = randomUUID();
      itemIds.push(itemId);
      const bytes = Buffer.from(`synthetic:${entry.name}`);
      await storage.ensureBatch(workspaceId, batch.id);
      await repository.registerItem({
        workspaceId,
        batchId: batch.id,
        itemId,
        originalName: entry.name,
        mimeType: 'image/jpeg',
        sizeBytes: bytes.length,
        sha256: createHash('sha256').update(entry.name).digest('hex'),
      });
      await writeFile(
        storage.originalPath(workspaceId, batch.id, itemId, 'image/jpeg'),
        bytes,
        { mode: 0o600 },
      );
      await pool.query(
        `UPDATE public.scanviora_batch_item
            SET status = 'processing', "lockToken" = $1, "startedAt" = now()
          WHERE "workspaceId" = $2 AND "batchId" = $3 AND id = $4`,
        [randomUUID(), workspaceId, batch.id, itemId],
      );
      await repository.markRecognition({
        workspaceId,
        batchId: batch.id,
        itemId,
        recognition: entry.recognition,
        match: { kind: 'none', reason: 'Synthetic', candidates: [] },
      });
    }
    const failedItemId = randomUUID();
    await repository.registerItem({
      workspaceId,
      batchId: batch.id,
      itemId: failedItemId,
      originalName: 'failed.jpg',
      mimeType: 'image/jpeg',
      sizeBytes: 64,
      sha256: createHash('sha256').update('failed.jpg').digest('hex'),
    });
    await pool.query(
      `UPDATE public.scanviora_batch_item
          SET status = 'failed', "errorCode" = 'SYNTHETIC_FAILURE',
              "errorMessage" = 'Synthetic recognition failure'
        WHERE "workspaceId" = $1 AND "batchId" = $2 AND id = $3`,
      [workspaceId, batch.id, failedItemId],
    );

    const assigned = await repository.autoAssignRecognizedItems(workspaceId, batch.id);
    assert.equal(assigned.assigned, 2);
    assert.equal(assigned.unresolved, 1);
    assert.equal(assigned.groups, 1);

    const loaded = await repository.getBatch(workspaceId, batch.id);
    assert.equal(loaded.items.filter(item => item.groupId).length, 2);
    assert.equal(loaded.items.filter(item => !item.groupId).length, 2);
    assert.equal(new Set(loaded.items.filter(item => item.groupId).map(item => item.groupId)).size, 1);

    const committed = await commitBatch(repository, storage, workspaceId, batch.id);
    assert.equal(committed.status, 'review');
    assert.equal(committed.items.filter(item => item.status === 'completed').length, 2);
    assert.equal(committed.items.filter(item => item.status === 'review' && !item.groupId).length, 1);
    assert.equal(committed.items.filter(item => item.status === 'failed').length, 1);
    const linked = await pool.query<{ count: string }>(
      `SELECT count(*) AS count
         FROM public.scan s
         JOIN public.person p ON p.id = s."personId" AND p."workspaceId" = s."workspaceId"
        WHERE s."workspaceId" = $1 AND s."deletedAt" IS NULL`,
      [workspaceId],
    );
    assert.equal(Number(linked.rows[0].count), 2);
    const storedPaths = await pool.query<{ filePath: string }>(
      `SELECT "filePath" FROM public.scan
        WHERE "workspaceId" = $1 AND "deletedAt" IS NULL`,
      [workspaceId],
    );
    assert.equal(storedPaths.rowCount, 2);
    assert.ok(storedPaths.rows.every(row => row.filePath.startsWith(
      `workspaces/${workspaceId}/scans/`,
    )));
  } finally {
    await pool.query('DELETE FROM auth.workspace WHERE id = $1', [workspaceId]).catch(() => undefined);
    await pool.end();
    await rm(storageRoot, { recursive: true, force: true }).catch(() => undefined);
  }
});

const serverSource = await readFile(new URL('../../index.ts', import.meta.url), 'utf8');
const routesSource = await readFile(new URL('../batchRoutes.ts', import.meta.url), 'utf8');
assert.match(serverSource, /auto-assign\|items\|groups/);
assert.match(routesSource, /\/api\/batch-imports\/:batchId\/auto-assign/);
