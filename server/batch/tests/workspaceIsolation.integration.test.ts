import assert from 'node:assert/strict';
import test from 'node:test';
import 'dotenv/config';
import { randomUUID, createHash } from 'node:crypto';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { Pool } from 'pg';
import sharp from 'sharp';
import { BatchRepository } from '../batchRepository';
import { BatchStorage } from '../batchStorage';
import { commitBatch } from '../batchCommit';
import type { ItemRecognition } from '../batchTypes';

const connectionString = process.env.SCANVIORA_TEST_DATABASE_URL
  ?? process.env.DATABASE_URL;

test('two workspaces cannot read each other batches, cache, people or items', {
  skip: process.env.SCANVIORA_TEST_SKIP_DATABASE === '1' || !connectionString,
}, async () => {
  process.env.GEMINI_QUOTA_DISABLED = '1';
  const pool = new Pool({ connectionString });
  const repository = new BatchRepository(pool);
  const workspaceA = `test_ws_a_${randomUUID()}`;
  const workspaceB = `test_ws_b_${randomUUID()}`;
  const storageRoot = path.join(process.cwd(), '.runtime', `batch-test-${randomUUID()}`);
  const storage = new BatchStorage(storageRoot);
  try {
    for (const workspaceId of [workspaceA, workspaceB]) {
      await pool.query(
        `INSERT INTO auth.workspace (id, name)
         VALUES ($1, $2)`,
        [workspaceId, workspaceId],
      );
    }
    const batchA = await repository.createBatch(workspaceA, 'synthetic-user-a', `key_a_${randomUUID()}`);
    const batchB = await repository.createBatch(workspaceB, 'synthetic-user-b', `key_b_${randomUUID()}`);
    const restartItemId = randomUUID();
    await repository.registerItem({
      workspaceId: workspaceB,
      batchId: batchB.id,
      itemId: restartItemId,
      originalName: 'restart-synthetic.jpg',
      mimeType: 'image/jpeg',
      sizeBytes: 128,
      sha256: createHash('sha256').update('restart-synthetic').digest('hex'),
    });
    await pool.query(
      `UPDATE public.scanviora_batch_item
          SET status = 'processing', "startedAt" = now() - interval '20 minutes',
              "lockToken" = $1
        WHERE "workspaceId" = $2 AND "batchId" = $3 AND id = $4`,
      [randomUUID(), workspaceB, batchB.id, restartItemId],
    );
    assert.equal(await repository.recoverExpiredLeases(workspaceB), 1);
    const recovered = await repository.getItem(workspaceB, batchB.id, restartItemId);
    assert.equal(recovered.status, 'queued');
    const bytes = await sharp({
      create: { width: 80, height: 100, channels: 3, background: '#ffffff' },
    }).jpeg().toBuffer();
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    const itemId = randomUUID();
    await storage.ensureBatch(workspaceA, batchA.id);
    const registered = await repository.registerItem({
      workspaceId: workspaceA,
      batchId: batchA.id,
      itemId,
      originalName: 'synthetic.jpg',
      mimeType: 'image/jpeg',
      sizeBytes: bytes.length,
      sha256,
    });
    await writeFile(
      storage.originalPath(workspaceA, batchA.id, itemId, 'image/jpeg'),
      bytes,
      { mode: 0o600 },
    );
    assert.equal(registered.duplicate, false);
    const duplicateBatch = await repository.createBatch(
      workspaceA,
      'synthetic-user-a',
      `duplicate_${randomUUID()}`,
    );
    await assert.rejects(
      repository.registerItem({
        workspaceId: workspaceA,
        batchId: duplicateBatch.id,
        itemId: randomUUID(),
        originalName: 'synthetic-copy.jpg',
        mimeType: 'image/jpeg',
        sizeBytes: bytes.length,
        sha256,
      }),
      (error: never) => {
        const duplicate = error as {
          code?: string;
          details?: { duplicate?: boolean; batchId?: string; itemId?: string };
        };
        return duplicate.code === 'DUPLICATE_BATCH_FILE'
          && duplicate.details?.duplicate === true
          && duplicate.details.batchId === batchA.id
          && duplicate.details.itemId === itemId;
      },
    );
    const emptyBatch = await repository.createBatch(
      workspaceA,
      'synthetic-user-a',
      `empty_${randomUUID()}`,
    );
    await repository.resumeBatch(workspaceA, emptyBatch.id, false);
    assert.equal((await repository.getBatch(workspaceA, emptyBatch.id)).status, 'queued');

    await assert.rejects(
      repository.getBatch(workspaceB, batchA.id),
      (error: never) => (error as { code?: string }).code === 'BATCH_NOT_FOUND',
    );
    await assert.rejects(
      repository.getItem(workspaceB, batchA.id, itemId),
      (error: never) => (error as { code?: string }).code === 'ITEM_NOT_FOUND',
    );

    const recognition: ItemRecognition = {
      documentType: 'national_id',
      fields: {
        firstName: 'SYNTHETIC',
        lastName: 'PERSON',
        birthDate: '1990-03-05',
        sex: 'F',
        nationality: 'CZE',
        documentNumber: 'SYNTHETIC123' + randomUUID().slice(0, 8),
        issueDate: '2020-01-01',
        validUntil: '2030-01-01',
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
      holderRole: 'document holder',
      mrzRead: null,
      sourceFields: {
        firstName: '', lastName: '', birthDate: '', sex: '', nationality: '',
        documentNumber: '', issueDate: '', validUntil: '', issuingCountry: '',
        placeOfBirth: '', issuingAuthority: '', insuranceNumber: '', address: '', mrz: '',
      },
      pages: null,
    };
    await repository.cacheRecognition(workspaceA, sha256, 'image/jpeg', recognition, 'synthetic-gemini');
    assert.ok(await repository.getCachedRecognition(workspaceA, sha256));
    assert.equal(await repository.getCachedRecognition(workspaceB, sha256), null);

    await pool.query(
      `UPDATE public.scanviora_batch_item
          SET status = 'processing', "lockToken" = $1, "startedAt" = now()
        WHERE "workspaceId" = $2 AND "batchId" = $3 AND id = $4`,
      [randomUUID(), workspaceA, batchA.id, itemId],
    );
    const candidates = await repository.findMatchCandidates(
      workspaceA,
      recognition.fields,
      recognition.documentType,
      recognition.specialtyData,
    );
    await repository.markRecognition({
      workspaceId: workspaceA,
      batchId: batchA.id,
      itemId,
      recognition,
      match: candidates,
    });
    const group = await repository.createGroup({
      workspaceId: workspaceA,
      batchId: batchA.id,
      kind: 'new',
      firstName: 'SYNTHETIC',
      lastName: 'PERSON',
      birthDate: '1990-03-05',
    });
    await repository.assignGroup(workspaceA, batchA.id, group.id, [itemId]);

    await assert.rejects(
      repository.createGroup({
        workspaceId: workspaceB,
        batchId: batchB.id,
        kind: 'existing',
        personId: 'does-not-belong-to-b',
        firstName: 'X',
        lastName: 'Y',
        birthDate: '',
      }),
      (error: never) => (error as { code?: string }).code === 'PERSON_NOT_FOUND',
    );

    const committed = await commitBatch(repository, storage, workspaceA, batchA.id);
    assert.equal(committed.status, 'completed');
    assert.equal(committed.items[0].status, 'completed');
    assert.ok(committed.items[0].personId);
    assert.ok(committed.items[0].scanId);
    const visible = await pool.query<{
      personId: string;
      scanId: string;
      documentId: string | null;
    }>(
      `SELECT s."personId", s.id AS "scanId", s."personDocumentId" AS "documentId"
         FROM public.scan s
         JOIN public.person p ON p.id = s."personId" AND p."workspaceId" = s."workspaceId"
         LEFT JOIN public."personDocument" d ON d.id = s."personDocumentId"
           AND d."workspaceId" = s."workspaceId" AND d."deletedAt" IS NULL
        WHERE s."workspaceId" = $1 AND s.id = $2 AND s."deletedAt" IS NULL
          AND (s."personDocumentId" IS NULL OR d.id IS NOT NULL)`,
      [workspaceA, committed.items[0].scanId],
    );
    assert.equal(visible.rowCount, 1);
    assert.equal(visible.rows[0].personId, committed.items[0].personId);
    await assert.rejects(
      storage.fileBuffer(workspaceA, batchA.id, itemId, 'image/jpeg'),
      /ENOENT|no such file/i,
    );

    const again = await commitBatch(repository, storage, workspaceA, batchA.id);
    assert.equal(again.status, 'completed');
    const foreignCandidates = await repository.findMatchCandidates(
      workspaceB,
      recognition.fields,
      recognition.documentType,
      recognition.specialtyData,
    );
    assert.equal(foreignCandidates.candidates.length, 0);
    await repository.cancelBatch(workspaceB, batchB.id);
    assert.equal((await repository.getBatch(workspaceB, batchB.id)).status, 'cancelled');
  } finally {
    await pool.query('DELETE FROM auth.workspace WHERE id = ANY($1::text[])', [[workspaceA, workspaceB]])
      .catch(() => undefined);
    await pool.end();
    await rm(storageRoot, { recursive: true, force: true }).catch(() => undefined);
    await mkdir(path.join(process.cwd(), '.runtime'), { recursive: true }).catch(() => undefined);
  }
});
