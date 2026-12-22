import assert from 'node:assert/strict';
import { extractAresRepresentative } from '../contracts/aresRepresentative.ts';

const duplicateHistoricalAddress = {
  zaznamy: [{
    statutarniOrgany: [{
      typOrganu: 'STATUTARNI_ORGAN',
      clenoveOrganu: [
        {
          fyzickaOsoba: { jmeno: 'VOLODYMYR', prijmeni: 'SOROKOLET' },
          clenstvi: { funkce: { nazev: 'Jednatel', vznikFunkce: '2025-10-27' } },
        },
        {
          fyzickaOsoba: { jmeno: 'VOLODYMYR', prijmeni: 'SOROKOLET' },
          clenstvi: { funkce: { nazev: 'Jednatel', vznikFunkce: '2025-10-27' } },
        },
      ],
    }],
  }],
};

const one = extractAresRepresentative(duplicateHistoricalAddress);
assert.equal(one.representativeName, 'Volodymyr Sorokolet');
assert.equal(one.representativeTitle, 'jednatelem společnosti');
assert.deepEqual(one.representativeCandidates, ['Volodymyr Sorokolet']);

const multiple = extractAresRepresentative({
  zaznamy: [{
    statutarniOrgany: [{
      typOrganu: 'STATUTARNI_ORGAN',
      clenoveOrganu: [
        { fyzickaOsoba: { jmeno: 'ANNA', prijmeni: 'NOVÁK' }, clenstvi: { funkce: { nazev: 'Jednatel' } } },
        { fyzickaOsoba: { jmeno: 'JAN', prijmeni: 'NOVÁK' }, clenstvi: { funkce: { nazev: 'Jednatel' } } },
      ],
    }],
  }],
});
assert.equal(multiple.representativeName, '');
assert.equal(multiple.representativeTitle, '');
assert.equal(multiple.representativeCandidates.length, 2);

console.log('PASS: ARES VR representative is normalized only when the statutory person is unambiguous');
