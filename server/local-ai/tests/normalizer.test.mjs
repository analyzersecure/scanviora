/** node --experimental-strip-types server/local-ai/tests/normalizer.test.mjs */
import assert from 'node:assert/strict';
import {resolvePrintedLabel, normalizeDate, normalizeDocumentResult, parsePassportMrz} from '../documentNormalizer.ts';
let pass=0;
function test(label,fn){try{fn();pass++;console.log(`PASS ${pass}: ${label}`)}catch(e){console.error(`FAIL: ${label}`);throw e}}
test('Given Names / First Name / Ім’я / Имя / Jméno map to firstName',()=>{
 for(const a of ['Given Names','First Name','Ім’я','Имя','Jméno'])assert.equal(resolvePrintedLabel(a),'firstName');
});
test('Surname / Last Name / Прізвище / Фамилия / Příjmení',()=>{
 for(const a of ['Surname','Last Name','Прізвище','Фамилия','Příjmení'])assert.equal(resolvePrintedLabel(a),'lastName');
});
test('Name alone never silently becomes firstName',()=>{
 for(const a of ['Name','Names','Full Name'])assert.equal(resolvePrintedLabel(a),null);
});
test('nationality vs issuing country vs place of birth separate',()=>{
 assert.equal(resolvePrintedLabel('Nationality'),'nationality');
 assert.equal(resolvePrintedLabel('Country of Issue'),'issuingCountry');
 assert.equal(resolvePrintedLabel('Place of Birth'),'placeOfBirth');
});
test('ISO, dotted and Ukrainian/Russian month normalize',()=>{
 assert.equal(normalizeDate('2008-01-30','birthDate').value,'2008-01-30');
 assert.equal(normalizeDate('30.01.2008','birthDate').value,'2008-01-30');
 assert.equal(normalizeDate('21 ЛЮТ/ФЕВ 24','issueDate').value,'2024-02-21');
 assert.equal(normalizeDate('21 ЛЮТ/ФЕВ 34','validUntil').value,'2034-02-21');
 assert.equal(normalizeDate('30 СІЧ/ЯН 08','birthDate').value,null);
});
test('invalid date rejected',()=>{assert.equal(normalizeDate('31.02.2024','birthDate').value,null)});
test('translated document fields normalized and ambiguous Name ignored',()=>{
 const data=normalizeDocumentResult({documentType:'passport',fields:{
  'Given Name':'ADA','Surname':'LOVELACE','Name':'WRONG NAME','DOB':'10.12.1990',
  'Passport No.':'AB123456','Authority':'XYZ','Date of Issue':'21 ЛЮТ/ФЕВ 24',
  'Date of Expiry':'21 ЛЮТ/ФЕВ 34','Place of Birth':'LONDON'}});
 assert.equal(data.fields.firstName,'ADA');assert.equal(data.fields.lastName,'LOVELACE');
 assert.equal(data.fields.birthDate,'1990-12-10');assert.equal(data.fields.issueDate,'2024-02-21');
 assert.equal(data.fields.validUntil,'2034-02-21');assert.equal(data.fields.placeOfBirth,'LONDON');
 assert.equal(data.fields.documentNumber,'AB123456');
 assert.equal(data.status,'needs_review');
});
test('document with unknown names remains unresolved',()=>{
 const data=normalizeDocumentResult({documentType:'insurance',fields:{Name:'UNKNOWN','číslo pojištěnce':'12345678'}});
 assert.equal(data.fields.firstName,null);assert.equal(data.fields.lastName,null);
 assert.ok(data.warnings.includes('OWNER_NAME_INCOMPLETE'));
});
test('MRZ parser rejects incorrectly formatted passport MRZ',()=>{
 assert.equal(parsePassportMrz('P<UTODOE<<JOHN\n111'),null);
});
test('contradictory canonical name aliases raise warning',()=>{
 const data=normalizeDocumentResult({documentType:'passport',fields:{firstName:'ADA','Given Name':'EVA',lastName:'LOVELACE'}});
 assert.ok(data.warnings.includes('CONFLICTING_VALUES:firstName'));
});
test('valid TD3 passport MRZ yields independent checked identity',()=>{
 const lines=['P<UTOERIKSSON<<ANNA<MARIA<<<<<<<<<<<<<<<<<<<',
  'L898902C36UTO7408122F1204159ZE184226B<<<<<10'];
 const mrz=parsePassportMrz(lines.join('\n'));
 assert.ok(mrz);assert.deepEqual(mrz.flags,[]);
 assert.equal(mrz.firstName,'ANNA MARIA');assert.equal(mrz.lastName,'ERIKSSON');
 assert.equal(mrz.birthDate,'1974-08-12');assert.equal(mrz.documentNumber,'L898902C3');
});
test('verified MRZ may fill missing passport fields, preserving the source values',()=>{
 const lines=['P<UTOERIKSSON<<ANNA<MARIA<<<<<<<<<<<<<<<<<<<',
 'L898902C36UTO7408122F1204159ZE184226B<<<<<10'];
 const data=normalizeDocumentResult({documentType:'passport',mrz:lines.join('\n'),fields:{
    'Date of Birth':'12.08.74'}});
 assert.equal(data.fields.birthDate,'1974-08-12');
 assert.equal(data.fields.firstName,'ANNA MARIA');
 assert.equal(data.fields.documentNumber,'L898902C3');
 assert.equal(data.sourceFields.birthDate,'12.08.74');
});

const td3Example=['P<UTOERIKSSON<<ANNA<MARIA<<<<<<<<<<<<<<<<<<<',
  'L898902C36UTO7408122F1204159ZE184226B<<<<<10'];

test('Latin-only passport names prefer verified MRZ over Cyrillic visual fields',()=>{
 const parsed=normalizeDocumentResult({documentType:'passport',mrz:td3Example.join('\n'),fields:{
   firstName:'АННА',lastName:'ЭРИКССОН',birthDate:'12.08.74',
   nationality:'УКРАЇНА/UKRAINE',sex:'Ж/F',
   placeOfBirth:'МОСКВА/UTO',documentNumber:'L898902C3',
 }});
 assert.equal(parsed.fields.firstName,'ANNA MARIA');
 assert.equal(parsed.fields.lastName,'ERIKSSON');
 assert.equal(parsed.fields.birthDate,'1974-08-12');
 assert.equal(parsed.fields.sex,'F');
 assert.equal(parsed.fields.nationality,'UTO');
 assert.equal(parsed.fields.placeOfBirth,'MOSKVA');
 assert.ok(parsed.warnings.includes('PLACE_OF_BIRTH_TRANSLITERATED_REVIEW'));
 assert.equal(parsed.sourceFields.firstName,'АННА');
 assert.equal(parsed.sourceFields.lastName,'ЭРИКССОН');
 assert.ok(parsed.warnings.includes('BIRTH_DATE_FROM_CHECKED_MRZ'));
 assert.ok(!parsed.warnings.includes('MRZ_NOT_VERIFIED'));
});

test('bilingual Latin passport name fallback with no trustworthy MRZ',()=>{
 const parsed=normalizeDocumentResult({documentType:'passport',fields:{
   firstName:'ГЛІБ/HLIB',lastName:'МИЦИК/MYTSYK',birthDate:'30 СІЧ/ЯН 08',
   nationality:'УКРАЇНА/UKRAINE',placeOfBirth:'М.ДНІПРОПЕТРОВСЬК/UKR'
 }});
 assert.equal(parsed.fields.firstName,'HLIB');
 assert.equal(parsed.fields.lastName,'MYTSYK');
 assert.equal(parsed.fields.birthDate,null);
 assert.equal(parsed.fields.nationality,'UKRAINE');
 assert.equal(parsed.fields.placeOfBirth,'DNIPROPETROVSK, UKRAINE');
 assert.ok(parsed.warnings.includes('MRZ_NOT_VERIFIED'));
});

test('MRZ check digit failure prevents untrusted birthday and Cyrillic fields stay null',()=>{
 const wrong=td3Example[1].slice(0,19)+'3'+td3Example[1].slice(20);
 const parsed=normalizeDocumentResult({documentType:'passport',mrz:[td3Example[0],wrong].join('\n'),fields:{
  firstName:'АННА',lastName:'ЭРИКССОН',birthDate:'12.08.74'
 }});
 assert.equal(parsed.fields.birthDate,null);
 assert.equal(parsed.fields.firstName,null);
 assert.equal(parsed.fields.lastName,null);
 assert.ok(parsed.warnings.includes('MRZ_NOT_VERIFIED'));
});

test('a confirmed MRZ birth date is blocked when it contradicts explicit printed date',()=>{
 const parsed=normalizeDocumentResult({documentType:'passport',mrz:td3Example.join('\n'),fields:{
   firstName:'ANNA',lastName:'ERIKSSON',birthDate:'13.08.1974'
 }});
 assert.equal(parsed.fields.birthDate,null);
 assert.ok(parsed.warnings.includes('PRINTED_MRZ_BIRTH_DATE_CONFLICT'));
});

test('two-digit Ukrainian printed birth date can be resolved using the checked MRZ date',()=>{
 const first=td3Example[0];
 let second=td3Example[1].replace('7408122','0801300');
 const d=(text)=>[...text].reduce((sum,ch,i)=>{
   const value=ch==='<'?0:/\d/.test(ch)?+ch:ch.charCodeAt(0)-55;
   return sum+value*[7,3,1][i%3];
 },0)%10;
 const composite=d(second.slice(0,10)+second.slice(13,20)+second.slice(21,43));
 second=second.slice(0,43)+composite;
 assert.equal(parsePassportMrz(first+'\n'+second)?.flags.length,0);
 const parsed=normalizeDocumentResult({documentType:'passport',mrz:first+'\n'+second,fields:{
  firstName:'АННА/ANNA MARIA',lastName:'ЭРИКССОН/ERIKSSON',birthDate:'30 СІЧ/ЯН 08'
 }});
 assert.equal(parsed.fields.birthDate,'2008-01-30');
 assert.equal(parsed.fields.firstName,'ANNA MARIA');
 assert.equal(parsed.fields.lastName,'ERIKSSON');
});


// Regression from V0.5: short first MRZ line joined to the second line;
// the model swapped first/last names and hallucinated 2008 into issue/expiry.
// All fixtures are fabricated, not actual personal documents.
function checkDigit(v){
  return [...v].reduce((sum,ch,i)=>{
    const x=ch==='<'?0:/[0-9]/.test(ch)?Number(ch):ch.charCodeAt(0)-55;
    return sum+x*[7,3,1][i%3];
  },0)%10;
}
function syntheticPassportMrz(){
  const nameLine='P<UTOADAMS<<MIA'.padEnd(44,'<');
  const no='AX765432<',dob='080130',exp='340221',opt='0'.repeat(14);
  const l2first=`${no}${checkDigit(no)}UTO${dob}${checkDigit(dob)}M${exp}${checkDigit(exp)}${opt}0`;
  const second=l2first+checkDigit(l2first.slice(0,10)+l2first.slice(13,20)+l2first.slice(21,43));
  assert.equal(nameLine.length,44);assert.equal(second.length,44);
  return {nameLine,second};
}
function regressionCase(mrz){
  return {documentType:'passport',holderRole:'document holder',mrz,
    fields:{firstName:'АДАМС',lastName:'АДАМС',birthDate:'2008-01-08',
      sex:'4/M',documentNumber:'AX765432',issueDate:'2008-01-21',
      validUntil:'2008-01-21',nationality:'УКРАЇНА',issuingAuthority:'1211'},
    evidence:[
      {field:'firstName',printedLabel:'Прізвище/ Surname',printedValue:'АДАМС/ADAMS'},
      {field:'lastName',printedLabel:"Ім’я/ Given Names",printedValue:'МИА/MIA'},
      {field:'birthDate',printedLabel:'Дата народження/ Date of birth',printedValue:'30 СІЧ/JAN 08'},
      {field:'issueDate',printedLabel:'Дата видачі/ Date of issue',printedValue:'21 ЛЮТ/FEB 24'},
      {field:'validUntil',printedLabel:'Дата закінчення строку дії/ Date of expiry',printedValue:'21 ЛЮТ/FEB 34'},
    ]
  };
}
test('REGRESSION: 87-char joined MRZ, model hallucinated dates and swapped Cyrillic name labels',()=>{
  const {nameLine,second}=syntheticPassportMrz();
  const truncated=nameLine.slice(0,43)+second;
  const mrz=parsePassportMrz(truncated);
  assert.ok(mrz);assert.deepEqual(mrz.flags,['MRZ_FIRST_LINE_INCOMPLETE']);
  const data=normalizeDocumentResult(regressionCase(truncated));
  assert.equal(data.fields.firstName,'MIA');
  assert.equal(data.fields.lastName,'ADAMS');
  assert.equal(data.evidence[0].field,'lastName');
  assert.equal(data.evidence[1].field,'firstName');
  assert.equal(data.fields.birthDate,'2008-01-30');
  assert.equal(data.fields.issueDate,'2024-02-21');
  assert.equal(data.fields.validUntil,'2034-02-21');
  assert.equal(data.fields.nationality,'UTO');
  assert.equal(data.fields.documentNumber,'AX765432');
  assert.ok(data.warnings.includes('MODEL_EVIDENCE_CONFLICT:issueDate'));
  assert.ok(data.warnings.includes('MRZ_FIRST_LINE_INCOMPLETE'));
  assert.ok(!data.warnings.includes('MRZ_NOT_VERIFIED'));
  assert.equal(data.status,'needs_review');
});
test('REGRESSION: bad MRZ checksum cannot establish birth year',()=>{
  const {nameLine,second}=syntheticPassportMrz();
  const corrupt=second.slice(0,19)+(second[19]==='0'?'1':'0')+second.slice(20);
  const data=normalizeDocumentResult(regressionCase(nameLine+'\n'+corrupt));
  assert.equal(data.fields.birthDate,null);
  assert.equal(data.fields.issueDate,'2024-02-21');
  assert.equal(data.fields.validUntil,'2034-02-21');
  assert.ok(data.warnings.includes('MRZ_NOT_VERIFIED'));
});
test('REGRESSION: checksum-valid DOB survives unrelated expiry/MRZ damage',()=>{
  const {nameLine,second}=syntheticPassportMrz();
  const damaged=second.slice(0,27)+(second[27]==='0'?'1':'0')+second.slice(28);
  const mrz=parsePassportMrz(nameLine+'\n'+damaged);
  assert.ok(mrz);
  assert.ok(!mrz.flags.includes('MRZ_BIRTH_DATE_CHECK_FAILED'));
  assert.ok(!mrz.flags.includes('MRZ_DOCUMENT_NUMBER_CHECK_FAILED'));
  const data=normalizeDocumentResult(regressionCase(nameLine+'\n'+damaged));
  assert.equal(data.fields.birthDate,'2008-01-30');
  assert.ok(data.warnings.includes('BIRTH_DATE_FROM_CHECKED_MRZ'));
  assert.ok(data.warnings.includes('MRZ_NOT_VERIFIED'));
});
test('REGRESSION: explicit printed birth date conflicts with checksum-verified MRZ',()=>{
  const {nameLine,second}=syntheticPassportMrz();
  const testData=regressionCase(nameLine+'\n'+second);
  testData.evidence[2].printedValue='31 СІЧ/JAN 08';
  const data=normalizeDocumentResult(testData);
  assert.equal(data.fields.birthDate,null);
  assert.ok(data.warnings.includes('PRINTED_MRZ_BIRTH_DATE_CONFLICT'));
});


test('REGRESSION: bilingual damaged month TPA/MAY is understood but birth century is not guessed',()=>{
 const d=normalizeDate('29 TPA/MAY 08','birthDate');
 assert.equal(d.value,null);
 assert.equal(d.warning,'AMBIGUOUS_TWO_DIGIT_BIRTH_YEAR');
 assert.equal(normalizeDate('09 СІЧ/JAN 25','issueDate').value,'2025-01-09');
 assert.equal(normalizeDate('09 СІЧ/JAN 35','validUntil').value,'2035-01-09');
});
test('REGRESSION: damaged bilingual month disagreements cannot overwrite a checked MRZ DOB',()=>{
 assert.equal(normalizeDate('29 MAR/MAY 08','birthDate').warning,'CONFLICTING_BILINGUAL_MONTHS');
});
test('REGRESSION: passport joined MRZ with two EXTRA name padding characters checks correctly',()=>{
 const {nameLine,second}=syntheticPassportMrz();
 const padded=nameLine+'<<'+second;
 const mrz=parsePassportMrz(padded);
 assert.ok(mrz);
 assert.deepEqual(mrz.flags,['MRZ_FIRST_LINE_PADDING_EXTRA']);
 assert.equal(mrz.birthDate,'2008-01-30');
});
test('REGRESSION: two excess fillers, printed May DOB, place region and country -> canonical passport',()=>{
 const {nameLine}=syntheticPassportMrz();
 const no='AB765432<',dob='080529',exp='350109',opt='0'.repeat(14);
 const pre=`${no}${checkDigit(no)}UTO${dob}${checkDigit(dob)}F${exp}${checkDigit(exp)}${opt}0`;
 const mrz=nameLine+'<<'+pre+checkDigit(pre.slice(0,10)+pre.slice(13,20)+pre.slice(21,43));
 const data=normalizeDocumentResult({documentType:'passport',mrz,
   fields:{firstName:'МАЙЯ',lastName:'АДАМС',birthDate:'29 TPA/MAY 08',
     placeOfBirth:'ЗАКАРПАТСЬКА ОБЛ./UKR',nationality:'УКРАЇНА/UKRAINE',
     issuingCountry:'UKRAINE',issueDate:'2025-01-09',validUntil:'2035-01-09',sex:'F'},
   evidence:[{field:'birthDate',printedLabel:'Дата народження/ Date of birth',printedValue:'29 TPA/MAY 08'},
      {field:'placeOfBirth',printedLabel:'Місце народження/ Place of birth',printedValue:'ЗАКАРПАТСЬКА ОБЛ./UKR'}],
 });
 assert.ok(data.mrzIdentity);
 assert.equal(data.fields.birthDate,'2008-05-29');
 assert.equal(data.fields.firstName,'MIA');
 assert.equal(data.fields.lastName,'ADAMS');
 assert.equal(data.fields.nationality,'UTO');
 assert.equal(data.fields.issuingCountry,'UTO');
 assert.equal(data.fields.placeOfBirth,'ZAKARPATTIA OBLAST, UKRAINE');
 assert.equal(data.fields.issueDate,'2025-01-09');
 assert.equal(data.fields.validUntil,'2035-01-09');
 assert.equal(data.sourceFields.birthDate,'29 TPA/MAY 08');
 assert.ok(data.warnings.includes('MRZ_FIRST_LINE_PADDING_EXTRA'));
 assert.ok(!data.warnings.includes('MRZ_NOT_VERIFIED'));
});
test('REGRESSION: PPUKR OCR filler loss recovers checksum-verified passport DOB',()=>{
 const raw='PPUKROVCHAR<<DIANA<<<<<<<<<<<<<<<<<<<<<<<<<<\nGN733237<2UKR0907279F36032392009072711649<28';
 const mrz=parsePassportMrz(raw);
 assert.ok(mrz);
 assert.equal(mrz.firstName,'DIANA');
 assert.equal(mrz.lastName,'OVCHAR');
 assert.equal(mrz.birthDate,'2009-07-27');
 assert.equal(mrz.validUntil,'2036-03-23');
 assert.ok(mrz.flags.includes('MRZ_ISSUER_FILLER_REPAIRED'));
 const data=normalizeDocumentResult({documentType:'passport',mrz:raw,
   fields:{firstName:'DIANA',lastName:'OVCHAR',birthDate:'',documentNumber:'GN733237',
     issueDate:'2026-03-23',validUntil:'2036-03-23',issuingCountry:'UKR',nationality:'UKR'},evidence:[]});
 assert.equal(data.fields.birthDate,'2009-07-27');
 assert.ok(data.warnings.includes('BIRTH_DATE_FROM_CHECKED_MRZ'));
 assert.ok(!data.warnings.includes('MRZ_NOT_VERIFIED'));
});
test('REGRESSION: space-joined PPUKR MRZ keeps checked DOB stable',()=>{
 const raw='PPUKROVCHAR<<DIANA<<<<<<<<<<<<<<<<<<<<<<<<<<< GN733237<2UKR0907279F36032392009072711649<28';
 const mrz=parsePassportMrz(raw);
 assert.ok(mrz);
 assert.equal(mrz.birthDate,'2009-07-27');
 assert.equal(mrz.validUntil,'2036-03-23');
 assert.ok(mrz.flags.includes('MRZ_ISSUER_FILLER_REPAIRED'));
 const data=normalizeDocumentResult({documentType:'passport',mrz:raw,
   fields:{firstName:'DIANA',lastName:'OVCHAR',birthDate:null,documentNumber:'GN733237',
     issueDate:'2026-03-23',validUntil:'2036-03-23',issuingCountry:'UKR'},evidence:[]});
 assert.equal(data.fields.birthDate,'2009-07-27');
});
test('REGRESSION: unverified MRZ cannot accept a model-only birth date',()=>{
 const raw='PPUKROVCHAR<<DIANA<<<<<<<<<<<<<<<<<<<<<<<<<<<\nGN733237<2UKR0907279F3603239200907272711649<28';
 const data=normalizeDocumentResult({documentType:'passport',mrz:raw,
   fields:{firstName:'DIANA',lastName:'OVCHAR',birthDate:'2009-07-27',documentNumber:'GN733237',
     issueDate:'2026-03-23',validUntil:'2036-03-23'},evidence:[]});
 assert.equal(data.fields.birthDate,null);
 assert.ok(data.warnings.includes('BIRTH_DATE_MODEL_ONLY'));
 assert.ok(data.warnings.includes('BIRTH_DATE_NOT_VERIFIED'));
});

console.log(`PASS: ${pass} deterministic multilingual normalization scenarios`);
