import assert from 'node:assert/strict';
import {parseVisaMrz,verifyVisaResult} from '../visaMrz';
import {normalizeDocumentResult} from '../documentNormalizer';
const weight=[7,3,1];
const chk=(s:string)=>String([...s].reduce((sum,ch,i)=>sum+((ch==='<'?0:/\d/.test(ch)?Number(ch):ch.charCodeAt(0)-55)*weight[i%3]),0)%10);
const fixture=(len:36|44)=>{
  const prefix='V<CZEIVANOV<<ANNA';
  const first=prefix.padEnd(len,'<');
  const number='CZ123456<',birth='900305',expiry='280430';
  const second=(number+chk(number)+'UKR'+birth+chk(birth)+'F'+expiry+chk(expiry)).padEnd(len,'<');
  return [first,second];
};
let count=0;
for(const len of [36,44] as const){
  const [first,second]=fixture(len);
  const p=parseVisaMrz(first+'\n'+second);
  assert.equal(p?.format,len===36?'MRV-B':'MRV-A');
  assert.deepEqual(p?.checks,{number:true,birth:true,expiry:true});
  assert.equal(p?.firstName,'ANNA');assert.equal(p?.lastName,'IVANOV');count++;
  assert.equal(parseVisaMrz(first.slice(0,-1)+second)?.checks.birth,true);count++;
  const bad=second.slice(0,19)+(second[19]==='0'?'1':'0')+second.slice(20);
  assert.equal(parseVisaMrz(first+'\n'+bad)?.checks.birth,false);count++;
  const obj=normalizeDocumentResult({documentType:'visa',holderRole:'visa holder',
    fields:{firstName:'WRONG',lastName:'WRONG',birthDate:'1990-03-05',issueDate:'2025-05-01'},
    mrz:first+'\n'+second,evidence:[{field:'birthDate',printedLabel:'Date of birth',printedValue:'05.03.1990'}]});
  const result=verifyVisaResult(obj);
  assert.equal(result.fields.firstName,'ANNA');assert.equal(result.fields.lastName,'IVANOV');
  assert.equal(result.fields.birthDate,'1990-03-05');assert.equal(result.fields.nationality,'UKR');
  assert.equal(result.fields.issuingCountry,'CZE');assert.ok(result.warnings.includes('VISA_MRZ_CHECKED'));count++;
  const partial=verifyVisaResult(normalizeDocumentResult({documentType:'visa',fields:{birthDate:'1990-03-05'},mrz:first+'\n'+second,evidence:[]}));
  assert.equal(partial.fields.birthDate,null);assert.ok(partial.warnings.includes('VISA_BIRTH_CENTURY_UNVERIFIED'));count++;
}
assert.equal(parseVisaMrz('random'),null);count++;
console.log(`PASS ${count}: MRV-A/B, joined lines, checksums, Latin owner, printed birth date, century safety`);
