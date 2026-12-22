import assert from 'node:assert/strict';
import {azureAnalyze,normalizeAzureResult,parseAzureIdentity,validateEndpoint} from '../ocr/azureReader.mjs';
import {recognizeWithAzure,looksLikeIdentity} from '../ocr/recognitionPipeline.mjs';
import {planLiveDossiers} from '../engine/liveDossierPlanner.mjs';

const vzp = `Náhradní průkaz pojištěnce
Všeobecné zdravotní pojišťovny VZP ČR
Příjmení: BEZYK
Jméno: ANTONINA
Datum narození: 03/07/1982
Číslo pojištěnce: 123456789
Doba platnosti: od: 01/01/2026
do: 31/03/2027`;
const accommodation = `DOKLAD (POTVRZENÍ) O ZAJIŠTĚNÍ UBYTOVÁNÍ
Já, ubytovatel (jméno a příjmení): PAVEL TEST
cizinci:
jméno a příjmení: Antonina Bezyk
datum narození: 03.07.1982
cestovní doklad: AB123456`;
const vzpOther = `VZP ČR
Náhradní průkaz pojištěnce
Příjmení: NOVAK
Jméno: MARTIN
Datum narození: 12/04/1995
Číslo pojištěnce: 987654321`;
const idText = `PASSPORT
P<GBRSMITH<<JANE<<<<<<<<<<<<
Issued by Sample Authority`;
const mkResult=text=>({pages:[{pageNumber:1,lines:text.split('\n').map(content=>({content}))}], keyValuePairs:[]});
function tests(){
 assert.equal(validateEndpoint('https://example.cognitiveservices.azure.com'),'https://example.cognitiveservices.azure.com');
 assert.throws(()=>validateEndpoint('http://example.com'));
 assert.throws(()=>validateEndpoint('https://example.com/some-path'));
 assert(looksLikeIdentity(idText));assert(!looksLikeIdentity(vzp));
 const normalized=normalizeAzureResult({...mkResult('JMENO\nANTONINA'),keyValuePairs:[{key:{content:'Příjmení'},value:{content:'BEZYK'},confidence:.99}]});
 assert.match(normalized.text,/Příjmení: BEZYK/); assert.equal(normalized.keyValuePairs.length,1);
 const knownId=parseAzureIdentity({documents:[{docType:'idDocument.passport',confidence:.96, fields:{FirstName:{valueString:'JANE'},LastName:{valueString:'SMITH'},DateOfBirth:{valueDate:'1992-04-03'},DocumentNumber:{valueString:'X1234'}}}]});
 assert.equal(knownId.documentType,'passport');assert.equal(knownId.ownerCandidates[0].lastName,'SMITH');
}

async function asyncTests(){
 let calls=0; const requests=[];
 const fakeFetch=async(url,options)=>{
   calls++;requests.push({url,method:options.method,hasKey:Boolean(options.headers['Ocp-Apim-Subscription-Key'])});
   if(options.method==='POST')return {ok:true,status:202,headers:new Headers({'operation-location':'https://demo.cognitiveservices.azure.com/result/123'})};
   if(calls===2)return {ok:true,status:200,json:async()=>({status:'running'})};
   return {ok:true,status:200,json:async()=>({status:'succeeded',analyzeResult:mkResult(vzp)})};
 };
 const result=await azureAnalyze({endpoint:'https://demo.cognitiveservices.azure.com',apiKey:'SECRET',bytes:Buffer.from('bytes'),fetchFn:fakeFetch,sleepFn:async()=>{}});
 assert.equal(result.pages.length,1);assert.equal(calls,3);assert(requests.every(r=>r.hasKey));
 let rejected=false;
 try{ await azureAnalyze({endpoint:'https://demo.cognitiveservices.azure.com',apiKey:'SECRET',bytes:Buffer.from('bytes'),
  fetchFn:async()=>({ok:true,status:202,headers:new Headers({'operation-location':'https://evil.example/steal'})}),sleepFn:async()=>{}});
 }catch(e){rejected=/unexpected host/.test(e.message);}assert(rejected,'credential exfiltration prevention');
 const stubAnalyze=async({model})=>{
   if(model==='prebuilt-idDocument')return {documents:[{docType:'idDocument.passport',fields:{FirstName:{valueString:'JANE'},LastName:{valueString:'SMITH'},DateOfBirth:{valueDate:'1992-04-03'},DocumentNumber:{valueString:'X1234'}}}]};
   return model==='prebuilt-layout'?mkResult(idText):{};
 };
 const passport=await recognizeWithAzure(Buffer.from('img'),{endpoint:'https://demo.cognitiveservices.azure.com',apiKey:'fake'},{analyzeFn:stubAnalyze});
 assert.equal(passport.classification.type,'passport');assert.equal(passport.ownerCandidates[0].firstName,'JANE');
 let noSecondary=0;
 const v=await recognizeWithAzure(Buffer.from('img'),{endpoint:'https://demo.cognitiveservices.azure.com',apiKey:'fake'},
  {analyzeFn:async params=>{if(params.model==='prebuilt-idDocument')noSecondary++;return mkResult(vzp);}});
 assert.equal(noSecondary,0,'VZP should never trigger extra paid ID model');
 assert.equal(v.classification.type,'insurance');assert.equal(v.ownerCandidates[0].birthDate,'1982-07-03');
 const other=await recognizeWithAzure(Buffer.from('img'),{endpoint:'https://demo.cognitiveservices.azure.com',apiKey:'fake'},{analyzeFn:async()=>mkResult(vzpOther)});
 const accommodationResult=await recognizeWithAzure(Buffer.from('img'),{endpoint:'https://demo.cognitiveservices.azure.com',apiKey:'fake'},{analyzeFn:async()=>mkResult(accommodation)});
 const anonymous=await recognizeWithAzure(Buffer.from('img'),{endpoint:'https://demo.cognitiveservices.azure.com',apiKey:'fake'},
   {analyzeFn:async()=>mkResult('VZP ČR\nPři nálezu prosím vraťte:\nCard verification')});
 const rows=[{fileName:'vzp.jpg',sha256:'abc',...v},{fileName:'housing.jpg',sha256:'def',...accommodationResult},
    {fileName:'other.jpg',sha256:'ghi',...other},{fileName:'copy.jpg',sha256:'abc',...v},
    {fileName:'back.jpg',sha256:'kkk',...anonymous}];
 const plan=planLiveDossiers(rows);
 assert.equal(plan.stats.people,2);assert.equal(plan.stats.assigned,3);assert.equal(plan.stats.duplicates,1);assert.equal(plan.stats.unresolved,1);
 assert(plan.groups.find(g=>g.identity.lastName.toUpperCase()==='BEZYK').documents.length===2);
 const ids = planLiveDossiers([{fileName:'passport.jpg',sha256:'new',...passport}]);
 assert.equal(ids.stats.people,1);
 // A contract with an unidentified party never inherits an owner from neighbors.
 assert.equal(planLiveDossiers([{fileName:'unknown.jpg',sha256:'no',classification:{type:'unknown'},ownerCandidates:[]}]).stats.unresolved,1);
}

tests();await asyncTests();console.log('PASS: Azure REST polling + URL safety + VZP/lease role grouping + passport second model + SHA duplicates + unresolved items');
console.log('PASS: all tests are offline and use synthetic OCR results. No Azure request or PostgreSQL connection was made.');
