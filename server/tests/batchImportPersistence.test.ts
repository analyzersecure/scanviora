import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  ACTIVE_BATCH_STORAGE_KEY,
  chooseBatchToRestore,
  readActiveBatchId,
  rememberActiveBatchId,
} from '../../src/pages/batchImportPersistence.ts';

const values = new Map<string, string>();
const storage = {
  getItem(key: string) {
    return values.get(key) ?? null;
  },
  setItem(key: string, value: string) {
    values.set(key, value);
  },
};

const batches = [
  { id: 'newest-batch' },
  { id: 'previous-batch' },
];

assert.equal(readActiveBatchId(storage), null);
rememberActiveBatchId(storage, 'previous-batch');
assert.equal(values.get(ACTIVE_BATCH_STORAGE_KEY), 'previous-batch');
assert.equal(readActiveBatchId(storage), 'previous-batch');
assert.equal(chooseBatchToRestore(batches, 'previous-batch'), 'previous-batch');
assert.equal(chooseBatchToRestore(batches, 'deleted-batch'), 'newest-batch');
assert.equal(chooseBatchToRestore([], 'previous-batch'), null);

const unavailableStorage = {
  getItem() {
    throw new Error('Storage disabled');
  },
  setItem() {
    throw new Error('Storage disabled');
  },
};
assert.equal(readActiveBatchId(unavailableStorage), null);
assert.doesNotThrow(() => rememberActiveBatchId(unavailableStorage, 'batch-id'));

const page = await readFile(new URL('../../src/pages/BatchImport.tsx', import.meta.url), 'utf8');
assert.match(page, /readActiveBatchId\(window\.sessionStorage\)/);
assert.match(page, /rememberActiveBatchId\(window\.sessionStorage/);
assert.match(page, /chooseBatchToRestore\(batchResult\.value, rememberedId\)/);
assert.match(page, /async function startNewBatch\(\)/);
assert.match(page, /await api<\{ batch: Batch \}>\('\/api\/batch-imports'/);
assert.match(page, /DUPLICATE_BATCH_FILE/);
assert.match(page, /class ApiRequestError/);
assert.match(page, /duplicateBatchIds/);
assert.match(page, /loadBatch\(duplicateBatchId\)/);
assert.doesNotMatch(page, /setBatch\(null\);\s*setSelectedId\(null\)/);
assert.match(page, /data-batch-commit-dialog/);
assert.match(page, /aria-modal="true"/);
assert.match(page, /setCommitDialogOpen\(true\)/);
assert.doesNotMatch(page, /window\.confirm\(\s*`Сохранить/);

console.log('PASS: batch import restores batches and uses a styled commit dialog');
