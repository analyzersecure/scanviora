#!/usr/bin/env node
/**
 * DOC SCAN Recognition Lab V0.2. CLI only; no PostgreSQL, no Batch Import changes.
 * Default: one Azure prebuilt-layout + KV extraction per UNIQUE jpg/png/webp.
 * Optionally routes likely passport/ID candidates to prebuilt-idDocument.
 */
import {createHash} from 'node:crypto';
import {readFile, readdir, mkdir, writeFile, rename, stat, access} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {recognizeWithAzure} from '../ocr/recognitionPipeline.mjs';
import {prepareAzureImage, validateEndpoint} from '../ocr/azureReader.mjs';
import {planLiveDossiers} from '../engine/liveDossierPlanner.mjs';

const labDir=path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const projectDir=path.resolve(labDir,'..');
const VALID_EXT=new Set(['.jpg','.jpeg','.png','.webp']);
const help=`DOC SCAN Recognition Lab V0.2 (Azure)
Usage: node cli/run-azure-lab.mjs --input samples [--check | --dry-run]
  --input DIR        local folder with photographs; default ./samples
  --limit N          max photos per run (1-100, default 30)
  --check            verify Azure variables exist in project .env (no network)
  --dry-run          list local files and exact SHA duplicates (no network)
  --no-id            only Azure Layout, do not call prebuilt-idDocument
  --save-ocr         include full OCR TEXT in private output JSON for debugging
  --out DIR          output directory; default ./output
  --help             display this help
IMPORTANT: Real images are sent to YOUR Azure Document Intelligence resource,
and charged according to your Azure plan. NO PostgreSQL writes.
`;
function getArgs(argv){
 const p={input:'samples',out:'output',limit:30,check:false,dryRun:false,withId:true,saveOcr:false};
 for(let i=0;i<argv.length;i++){
   const a=argv[i];
   if(a==='--help'||a==='-h')p.help=true;
   else if(a==='--check')p.check=true;
   else if(a==='--dry-run')p.dryRun=true;
   else if(a==='--no-id')p.withId=false;
   else if(a==='--save-ocr')p.saveOcr=true;
   else if(a==='--input'||a==='--out'||a==='--limit'){
     if(i+1>=argv.length)throw Error(`Missing ${a} argument`);
     p[a.slice(2)]=argv[++i];
   } else throw Error(`Unknown argument: ${a}`);
 }
 p.limit=Number(p.limit);if(!Number.isInteger(p.limit)||p.limit<1||p.limit>100)throw Error('limit must be between 1 and 100');
 return p;
}
async function loadEnv(){
 const envPath=path.join(projectDir,'.env');
 try {
   await access(envPath);
   if(typeof process.loadEnvFile==='function')process.loadEnvFile(envPath);
   else {const {default:dotenv}=await import('dotenv');dotenv.config({path:envPath});}
 } catch(e){if(e?.code!=='ENOENT')throw e;}
 return {endpoint:process.env.DOCUMENT_INTELLIGENCE_ENDPOINT,apiKey:process.env.DOCUMENT_INTELLIGENCE_API_KEY};
}
async function fileList(dir,limit){
 const entries=await readdir(dir,{withFileTypes:true});
 const supported=entries.filter(e=>e.isFile()&&VALID_EXT.has(path.extname(e.name).toLowerCase()))
  .sort((a,b)=>a.name.localeCompare(b.name,'en'));
 if(supported.length>limit)console.log(`Only first ${limit} of ${supported.length} supported images will be processed. Raise --limit to change.`);
 const rows=[];
 for(const entry of supported.slice(0,limit)){
   const file=path.join(dir,entry.name); const info=await stat(file);
   if(info.size<100||info.size>15*1024*1024){rows.push({name:entry.name,path:file,error:'SIZE_OUT_OF_RANGE',size:info.size});continue;}
   const buffer=await readFile(file);
   rows.push({name:entry.name,path:file,size:buffer.length,sha256:createHash('sha256').update(buffer).digest('hex'),ext:path.extname(file).toLowerCase()});
 }
 return rows;
}
const writePrivate=async(p,obj)=>{
  const tmp=p+'.tmp';await writeFile(tmp,JSON.stringify(obj,null,2),{mode:0o600});await rename(tmp,p);
};
function safeReport(rows,saveOcr){
 return rows.map(r=>({id:r.id,fileName:r.fileName,sha256:r.sha256,size:r.size,
   classification:r.classification,ownerCandidates:r.ownerCandidates,
   fields:r.fields,documentNumber:r.documentNumber,needsReview:r.needsReview,
   flags:r.flags, warning:r.warning,error:r.error,pages:r.pages,keyValuePairsCount:r.keyValuePairsCount,
   ...(saveOcr?{ocrText:r.ocrText,ocrLines:r.ocrLines}: {})}));
}
function markdownReport(plan){
 const a=['# DOC SCAN Recognition Lab V0.2 — локальный отчёт',
   '',`Обработано файлов: **${plan.stats.received}**. Предложено групп людей: **${plan.stats.people}**. Документов сгруппировано: **${plan.stats.assigned}**. Исключений: **${plan.stats.unresolved}**. Точных дублей: **${plan.stats.duplicates}**.`,
   '', '> Все результаты — ПРЕДЛОЖЕНИЯ для проверки. База DOC SCAN не изменялась. Файл содержит персональные данные; не публикуйте его.',''];
 for(const [i,g] of plan.groups.entries()){
   a.push(`## ${i+1}. ${g.identity.firstName} ${g.identity.lastName} — ${g.identity.birthDate}`);
   if(g.existingPersonId)a.push(`Существующая карточка (из переданного списка): ${g.existingPersonId}`);
   for(const d of g.documents)a.push(`- ${d.file}: ${d.documentType} (${d.subtype??'-'}), роль: ${d.role}`);
   a.push('');
 }
 if(plan.exceptions.length){a.push('## Не удалось надёжно распределить');for(const e of plan.exceptions)a.push(`- ${e.file}: ${e.reason}`);a.push('');}
 if(plan.duplicates.length){a.push('## Точные дубликаты');for(const d of plan.duplicates)a.push(`- ${d.file} → ${d.duplicateOf}`);a.push('');}
 return a.join('\n')+'\n';
}
export async function main(argv=process.argv.slice(2)){
 const args=getArgs(argv);if(args.help){console.log(help);return;}
 const input=path.resolve(labDir,args.input);const output=path.resolve(labDir,args.out);
 const credentials=await loadEnv();
 if(args.check){
   console.log(`Config: endpoint ${credentials.endpoint?'PRESENT':'MISSING'}, API key ${credentials.apiKey?'PRESENT':'MISSING'}; no request sent.`);
   if(credentials.endpoint)validateEndpoint(credentials.endpoint);
   return;
 }
 const files=await fileList(input,args.limit);if(!files.length)throw Error(`No JPG/PNG/WEBP in ${input}`);
 const hashes=new Map();const result=[];
 if(args.dryRun)console.log(`DRY RUN — ${files.length} photos, NO Azure request and NO database writes`);
 else {
   if(!credentials.endpoint||!credentials.apiKey)throw Error('Configure DOCUMENT_INTELLIGENCE_ENDPOINT and DOCUMENT_INTELLIGENCE_API_KEY in project .env');
   validateEndpoint(credentials.endpoint);
   await mkdir(output,{recursive:true,mode:0o700});
   console.log(`OCR processing ${files.length} files sequentially. Each unique image may be billed by Azure.`);
 }
 for(const f of files){
   if(f.error){console.log(`SKIP ${f.name} (${f.error})`);result.push({id:f.name,fileName:f.name,error:f.error});continue;}
   if(hashes.has(f.sha256)){
     console.log(`DUPLICATE ${f.name} (byte-identical to ${hashes.get(f.sha256)})`);
     result.push({id:f.name,fileName:f.name,sha256:f.sha256,size:f.size});continue;
   }
   hashes.set(f.sha256,f.name);
   if(args.dryRun){console.log(`OK ${f.name} (${f.size} bytes)`);continue;}
   try{
     const image=await prepareAzureImage(f.path,f.ext);
     const recognized=await recognizeWithAzure(image,credentials,{withId:args.withId});
     const {ocr,...info}=recognized;
     result.push({id:f.name,fileName:f.name,size:f.size,sha256:f.sha256,...info,
       pages:ocr.pages,keyValuePairsCount:ocr.keyValuePairs.length,ocrText:ocr.text,ocrLines:ocr.lines});
     console.log(`OCR OK ${f.name}: ${info.classification.type} (${info.ownerCandidates.length} owner candidate)`);
   }catch(e){
     const message=e instanceof Error?e.message:'Unexpected processing error';
     console.log(`OCR FAILED ${f.name}: ${message}`);
     result.push({id:f.name,fileName:f.name,size:f.size,sha256:f.sha256,error:message});
   }
   // Crash-safe incremental checkpoint after every item. Local-only; no database writes.
   await writePrivate(path.join(output,'checkpoint.json'),safeReport(result,args.saveOcr));
 }
 if(args.dryRun){console.log('No files uploaded. To analyze, run again without --dry-run.');return;}
 const proposal=planLiveDossiers(result);
 const report={labVersion:'0.2',runAt:new Date().toISOString(),model:'prebuilt-layout',
   inputCount:files.length, stats:proposal.stats, groupProposals:proposal.groups,
   exceptions:proposal.exceptions,duplicates:proposal.duplicates,
   files:safeReport(result,args.saveOcr)};
 await writePrivate(path.join(output,'report.json'),report);
 await writeFile(path.join(output,'report.md'),markdownReport(proposal),{mode:0o600});
 console.log(`DONE — ${proposal.stats.people} provisional people, ${proposal.stats.assigned} assigned, ${proposal.stats.unresolved} exceptions, ${proposal.stats.duplicates} byte duplicates.`);
 console.log(`Local results: ${path.join(output,'report.md')} and report.json. Nothing was saved to DOC SCAN database.`);
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 main().catch(err=>{console.error('ERROR:',err.message);process.exitCode=1;});
}
