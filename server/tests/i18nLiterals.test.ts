import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import test from 'node:test';

test('all literal UI keys have CS and RU translations', () => {
  const workspace = path.resolve(import.meta.dirname, '..', '..');
  const result = spawnSync(process.execPath, [
    '--import',
    './tools/tsx-windows-shim.mjs',
    '--import',
    'tsx',
    'tools/audit-i18n-literals.mjs',
  ], {
    cwd: workspace,
    encoding: 'utf8',
  });
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
  assert.match(result.stdout, /PASS: all literal UI translation keys/);
});
