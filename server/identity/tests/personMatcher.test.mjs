import assert from 'node:assert/strict';
import { matchPerson } from '../personMatcher.ts';

const passportOwner = {
  id: 'person-1',
  firstName: 'DIANA',
  lastName: 'OVCHAR',
  birthDate: '2009-07-27',
  documents: [
    { documentType: 'passport', documentNumber: 'GN733237', issuingCountry: 'UKR' },
  ],
};
const visa = {
  documentType: 'visa',
  firstName: 'DIANA',
  lastName: 'OVCHAR',
  birthDate: '',
  documentNumber: 'CZ1234567',
  issuingCountry: 'CZE',
};

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  console.log(`PASS ${passed}: ${name}`);
}

test('exact document stays on its owner', () => {
  const result = matchPerson({
    ...visa,
    documentType: 'passport',
    documentNumber: 'GN733237',
    issuingCountry: 'UKR',
  }, [passportOwner]);
  assert.equal(result.kind, 'match');
  assert.equal(result.evidence, 'same-document');
  assert.equal(result.personId, passportOwner.id);
});

test('visa number matching a passport number attaches to that person', () => {
  const result = matchPerson({ ...visa, documentNumber: 'GN733237' }, [passportOwner]);
  assert.equal(result.kind, 'match');
  assert.equal(result.evidence, 'document-reference');
  assert.equal(result.personId, passportOwner.id);
});

test('visa with name and DOB attaches to the existing person', () => {
  const result = matchPerson({ ...visa, birthDate: '2009-07-27' }, [passportOwner]);
  assert.equal(result.kind, 'match');
  assert.equal(result.evidence, 'name-and-birth-date');
  assert.equal(result.personId, passportOwner.id);
});

test('visa without DOB attaches when the full name is unique', () => {
  const result = matchPerson(visa, [passportOwner]);
  assert.equal(result.kind, 'match');
  assert.equal(result.evidence, 'unique-visa-name');
  assert.equal(result.personId, passportOwner.id);
});

test('visa fills a missing existing DOB from reviewed document data', () => {
  const result = matchPerson({ ...visa, birthDate: '1993-04-16' }, [
    { ...passportOwner, birthDate: '' },
  ]);
  assert.equal(result.kind, 'match');
  assert.equal(result.evidence, 'unique-visa-name');
});

test('two people with the same full name are never merged automatically', () => {
  const result = matchPerson(visa, [
    passportOwner,
    { ...passportOwner, id: 'person-2', birthDate: '1990-03-05' },
  ]);
  assert.equal(result.kind, 'ambiguous');
  assert.equal(result.candidates.length, 2);
});

test('a conflicting DOB does not create or silently merge a visa', () => {
  const result = matchPerson({ ...visa, birthDate: '2008-07-27' }, [passportOwner]);
  assert.equal(result.kind, 'conflict');
  assert.equal(result.personId, passportOwner.id);
});

test('another person name does not inherit a passport by number collision', () => {
  const result = matchPerson({ ...visa, documentNumber: 'GN733237', firstName: 'OLENA' }, [passportOwner]);
  assert.equal(result.kind, 'none');
});

test('a non-visa document with missing DOB is not matched by name alone', () => {
  const result = matchPerson({
    ...visa,
    documentType: 'national_id',
    documentNumber: 'AB1234567',
  }, [passportOwner]);
  assert.equal(result.kind, 'none');
});

test('same document number in conflicting countries is ambiguous', () => {
  const result = matchPerson({
    ...visa,
    documentType: 'passport',
    documentNumber: 'GN733237',
    issuingCountry: 'POL',
  }, [passportOwner]);
  assert.equal(result.kind, 'ambiguous');
});

console.log(`PASS: ${passed} person matching scenarios`);
