import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const page = await readFile(new URL('../../src/pages/CloudStorage.tsx', import.meta.url), 'utf8');
const server = await readFile(new URL('../cloud/googleDrive.ts', import.meta.url), 'utf8');
const styles = await readFile(new URL('../../src/pages/CloudStorage.css', import.meta.url), 'utf8');

assert.match(page, /accounts\.google\.com\/gsi\/client/);
assert.match(page, /initTokenClient/);
assert.match(page, /\/api\/cloud\/drive\/token/);
assert.match(page, /https:\/\/www\.googleapis\.com\/auth\/drive\.readonly/);
assert.doesNotMatch(page, /\/api\/auth\/link-social/);
assert.doesNotMatch(page, /api\/cloud\/drive\/connect/);
assert.match(server, /browserTokens/);
assert.match(server, /\/api\/cloud\/drive\/token/);
assert.match(server, /remainingScopes/);
assert.ok(
  (server.match(/browserAccessToken\(principal\.workspaceId\)/g)?.length ?? 0) >= 3,
  'status, file listing and file content must all accept the validated browser Drive token',
);
assert.doesNotMatch(page, /window\.confirm\(/);
assert.match(page, /role="alertdialog"/);
assert.match(page, /cloud-disconnect-confirm/);
assert.match(styles, /\.cloud-disconnect-dialog/);
assert.match(styles, /prefers-reduced-motion/);

console.log('PASS: Google Drive connects without redirect URI and uses a styled disconnect dialog');
