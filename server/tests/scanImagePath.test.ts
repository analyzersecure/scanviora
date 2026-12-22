import assert from 'node:assert/strict';
import path from 'node:path';
import { resolveScanImageLocation } from '../auth/scanImagePath.ts';

const storageRoot = path.resolve('.runtime', 'scan-image-test-storage');
const workspaceId = '6c7eea00-3b3f-4811-b12e-17aad1693a7b';
const personId = '26375b42-b11b-4ad4-b6a2-2a9c69029d2d';
const batchScanId = `batchv2_${'a'.repeat(40)}`;

assert.deepEqual(
  resolveScanImageLocation({
    storageRoot,
    workspaceId,
    personId,
    scanId: batchScanId,
    mimeType: 'image/jpeg',
    filePath: `workspaces/${workspaceId}/scans/${batchScanId}.jpg`,
  }),
  {
    absolutePath: path.resolve(storageRoot, 'workspaces', workspaceId, 'scans', `${batchScanId}.jpg`),
    relativePath: `workspaces/${workspaceId}/scans/${batchScanId}.jpg`,
  },
);

assert.deepEqual(
  resolveScanImageLocation({
    storageRoot,
    workspaceId,
    personId,
    scanId: batchScanId,
    mimeType: 'image/jpeg',
    filePath: path.resolve(storageRoot, 'archive', personId, batchScanId, 'document.jpg'),
  }),
  {
    absolutePath: path.resolve(storageRoot, 'archive', personId, batchScanId, 'document.jpg'),
    relativePath: null,
  },
);

assert.equal(resolveScanImageLocation({
  storageRoot,
  workspaceId,
  personId,
  scanId: 'normal-uuid',
  mimeType: 'image/jpeg',
  filePath: path.resolve(storageRoot, 'archive', personId, 'normal-uuid', 'document.jpg'),
}), null);

assert.equal(resolveScanImageLocation({
  storageRoot,
  workspaceId,
  personId,
  scanId: batchScanId,
  mimeType: 'application/pdf',
  filePath: `workspaces/${workspaceId}/scans/${batchScanId}.pdf`,
}), null);

console.log('PASS: batch scan images resolve from canonical and legacy private paths');
