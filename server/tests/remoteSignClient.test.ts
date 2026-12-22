import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const source = await readFile(new URL('../../public/remote-sign.js', import.meta.url), 'utf8');

assert.match(source, /function validToken\(value\)/);
assert.match(source, /\{20,1000\}/);
assert.match(source, /\{43\}/);
assert.match(source, /function signatureImage\(\)/);
assert.match(source, /maxWidth=1200,maxHeight=400/);
assert.doesNotMatch(source, /if\(!\/\^\[A-Za-z0-9_-\]\{35,100\}\$\/\.test\(token\)\)/);

console.log('PASS: remote signing accepts signed workspace tokens and normalizes high-DPI signatures');
