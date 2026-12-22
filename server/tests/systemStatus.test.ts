import assert from 'node:assert/strict';
import { access, readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { resolveSidebarSystemStatus } from '../../src/system/systemStatus';

const base = {
  checks: { database: 'ok', storage: 'ok', ocr: 'ok' },
  capabilities: {
    ocr: { status: 'ok', reason: 'AVAILABLE' },
    googleLogin: { status: 'configured' },
    googleDrive: { configured: true, access: 'approved', reason: 'APPROVED' },
  },
};

test('sidebar reports real capability states instead of a blanket ready message', () => {
  assert.equal(resolveSidebarSystemStatus(base).title, 'Everything is ready');
  assert.equal(resolveSidebarSystemStatus({
    ...base,
    checks: { ...base.checks, ocr: 'disabled' },
  }).title, 'OCR configuration incomplete');
  assert.equal(resolveSidebarSystemStatus({
    ...base,
    capabilities: { ...base.capabilities, googleLogin: { status: 'not_configured' } },
  }).title, 'Google Login unavailable');
  assert.equal(resolveSidebarSystemStatus({
    ...base,
    capabilities: {
      ...base.capabilities,
      googleDrive: { configured: false, access: 'pending_verification', reason: 'RESTRICTED_ACCESS_NOT_APPROVED' },
    },
  }).title, 'Google Drive configuration missing');
  assert.equal(resolveSidebarSystemStatus({
    ...base,
    capabilities: {
      ...base.capabilities,
      googleDrive: { configured: true, access: 'pending_verification', reason: 'RESTRICTED_ACCESS_NOT_APPROVED' },
    },
  }).title, 'Google Drive approval pending');
  assert.equal(resolveSidebarSystemStatus({
    ...base,
    checks: { ...base.checks, database: 'failed' },
  }).title, 'Database unavailable');
});

test('sidebar and build reference the existing official logo asset', async () => {
  const workspace = path.resolve(import.meta.dirname, '..', '..');
  const layout = await readFile(path.join(workspace, 'src/components/AppLayout.tsx'), 'utf8');
  assert.match(layout, /\/branding\/scanviora-64\.png/);
  const logo = await readFile(path.join(workspace, 'public/branding/scanviora-64.png'));
  assert.ok(logo.length > 1_000);
  assert.equal(logo.subarray(1, 4).toString('ascii'), 'PNG');
  await access(path.join(workspace, 'public/scanviora-brand.css'));
});
