import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const settings = await readFile(new URL('../../src/pages/Settings.tsx', import.meta.url), 'utf8');
assert.equal(settings.includes('Phone scanner & devices'), false);
assert.equal(settings.includes('useMobileSessionStatus'), false);
assert.equal(settings.includes('USB DEVELOPMENT COMMAND'), false);

console.log('PASS: Settings no longer contains the phone scanner device block');
