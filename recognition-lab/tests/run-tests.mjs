import assert from 'node:assert/strict';
import {analyzeOcrText, classifyText} from '../engine/documentRecognitionCore.mjs';
// These are SYNTHETIC OCR texts, not Azure output and not real people's data.
const vzp=`VŠEOBECNÁ ZDRAVOTNÍ POJIŠŤOVNA ČESKÉ REPUBLIKY
Náhradní průkaz pojištěnce
Příjmení: NOVAKOVA
Jméno: ANNA
Datum narození: 03/07/1982
Číslo pojištěnce: 8257534549
Číslo průkazu: 802031111223344556
Doba platnosti: od: 01/01/2026
Do: 31/03/2027`;
const accommodation=`DOKLAD (POTVRZENÍ) O ZAJIŠTĚNÍ UBYTOVÁNÍ
Já, ubytovatel (jméno a příjmení): PETR HOST
cizinci:
jméno a příjmení: ANNA NOVAKOVA
datum narození: 03.07.1982
cestovní doklad: AB123456`;
const rent=`Dodatek č. 1 ke Smlouvě o nájmu bytu
Smluvní strany:
PETR LANDLORD
narozen: 16.03.1958
na straně jedné jako pronajímatel
a
Anna Novakova
narozena: 03.07.1982
trvale bytem: Example Street
na straně druhé jako nájemce
příslušníci domácnosti ... JANA ...`;
const back=`VZP\nV případě problémů volejte\nPři nálezu prosím vraťte\nCard verification`;
const a=analyzeOcrText(vzp); assert.equal(a.classification.subtype,'vzp_temporary_certificate');
assert.equal(a.ownerCandidates[0]?.firstName,'ANNA');assert.equal(a.ownerCandidates[0]?.lastName,'NOVAKOVA');assert.equal(a.ownerCandidates[0]?.birthDate,'1982-07-03');
assert.equal(a.fields.insuranceNumber?.value,'8257534549');
const b=analyzeOcrText(accommodation);assert.equal(b.ownerCandidates[0]?.role,'accommodated_person');assert.equal(b.ownerCandidates[0]?.firstName,'ANNA'); assert.equal(b.ownerCandidates[0]?.lastName,'NOVAKOVA');
assert.equal(b.ownerCandidates[0]?.birthDate,'1982-07-03');
const c=analyzeOcrText(rent);assert.equal(c.ownerCandidates[0]?.role,'tenant');assert.equal(c.ownerCandidates[0]?.firstName,'Anna');assert.equal(c.ownerCandidates[0]?.lastName,'Novakova');
const d=analyzeOcrText(back);assert.equal(d.classification.subtype,'vzp_card_back');assert.equal(d.ownerCandidates.length,0);assert(d.flags.some(x=>x.startsWith('BACK_SIDE')));
const e=analyzeOcrText('random invoice without identity fields');assert.equal(e.classification.type,'unknown');assert.equal(e.ownerCandidates.length,0);
assert.equal(classifyText('Náhradní průkaz pojištěnce VZP').subtype,'vzp_temporary_certificate');
assert.equal(analyzeOcrText('Náhradní průkaz pojištěnce VZP\nPříjmení: NOVAK\nJméno: JAN').ownerCandidates.length,0);
console.log('PASS: 7 scenarios: VZP fields, accommodation recipient, tenant role, anonymous reverse side, unknown document, Czech heading, missing DOB');
import {planDossierGroups} from '../engine/dossierPlanner.mjs';
const vzpOther=vzp.replace('NOVAKOVA','MALY').replace('ANNA','DAVID').replace('03/07/1982','30/01/2008');
const auto=planDossierGroups([
 {id:'a1',sha256:'aa',ocrText:vzp},{id:'a2',sha256:'ab',ocrText:accommodation},
 {id:'a3',sha256:'ac',ocrText:vzpOther},{id:'a4',sha256:'ad',ocrText:back},
 {id:'a5',sha256:'aa',ocrText:vzp},{id:'a6',sha256:'ae',ocrText:'unrecognized personal paper'}
]);
assert.equal(auto.stats.input,6);assert.equal(auto.stats.groups,2);assert.equal(auto.stats.assigned,3);assert.equal(auto.stats.unresolved,2);assert.equal(auto.stats.duplicates,1);
assert(auto.groups.some(g=>g.items.length===2&&g.items.some(x=>x.subtype==='accommodation_confirmation')));
const known=planDossierGroups([{id:'a1',ocrText:vzp}], [{id:'person100',firstName:'Anna',lastName:'Novakova',birthDate:'1982-07-03'}]);
assert.equal(known.groups[0].existingPersonId,'person100');
const ambiguous=planDossierGroups([{id:'a1',ocrText:vzp}], [
 {id:'person100',firstName:'Anna',lastName:'Novakova',birthDate:'1982-07-03'},
 {id:'person101',firstName:'Anna',lastName:'Novakova',birthDate:'1982-07-03'}
]);
assert.equal(ambiguous.stats.assigned,0);assert.equal(ambiguous.exceptions[0].reason,'AMBIGUOUS_PERSON_DATABASE_MATCH');
console.log('PASS: grouping — 2 provisional people; VZP+housing linked; distinct person separate; SHA dedup; backside unresolved; existing match and ambiguity safe');
