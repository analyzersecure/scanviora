import assert from 'node:assert/strict';
import cs from '../../src/i18n/catalogs/cs.ts';
import en from '../../src/i18n/catalogs/en.ts';
import ru from '../../src/i18n/catalogs/ru.ts';

const expected = Object.keys(en).sort();
assert.equal(expected.length, 3139);
assert.deepEqual(Object.keys(cs).sort(), expected);
assert.deepEqual(Object.keys(ru).sort(), expected);
assert.ok(Object.values(en).every(value => typeof value === 'string' && value.length > 0));
assert.ok(Object.values(cs).every(value => typeof value === 'string' && value.length > 0));
assert.ok(Object.values(ru).every(value => typeof value === 'string' && value.length > 0));

console.log('PASS: EN/CS/RU catalogs contain the same 3,139 non-empty entries');
