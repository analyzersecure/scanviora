import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createDriveImportGrant,
  verifyDriveImportGrant,
} from '../cloud/driveImportGrant';

const workspaceId = '11111111-1111-4111-8111-111111111111';
const secret = 'synthetic-test-secret-with-at-least-32-characters';
const bytes = Buffer.from('synthetic-drive-image');

test('Drive import grants bind workspace, file ID and exact image bytes', () => {
  const now = 1_800_000_000_000;
  const token = createDriveImportGrant({
    secret,
    workspaceId,
    fileId: 'drive_file-123',
    bytes,
    now,
    ttlMs: 60_000,
  });
  assert.deepEqual(verifyDriveImportGrant({
    token,
    secret,
    workspaceId,
    bytes,
    now: now + 1,
  }), { valid: true, fileId: 'drive_file-123' });
  assert.equal(verifyDriveImportGrant({
    token,
    secret,
    workspaceId,
    bytes: Buffer.from('different-image'),
    now: now + 1,
  }).valid, false);
  assert.equal(verifyDriveImportGrant({
    token,
    secret,
    workspaceId: '22222222-2222-4222-8222-222222222222',
    bytes,
    now: now + 1,
  }).valid, false);
  assert.equal(verifyDriveImportGrant({
    token,
    secret,
    workspaceId,
    bytes,
    now: now + 60_001,
  }).valid, false);
});

test('Drive import grants reject tampering and malformed input', () => {
  const token = createDriveImportGrant({
    secret,
    workspaceId,
    fileId: 'drive_file-123',
    bytes,
  });
  const [payload, signature] = token.split('.');
  assert.equal(verifyDriveImportGrant({
    token: `${payload}A.${signature}`,
    secret,
    workspaceId,
    bytes,
  }).valid, false);
  assert.equal(verifyDriveImportGrant({
    token: 'not-a-grant',
    secret,
    workspaceId,
    bytes,
  }).valid, false);
});
