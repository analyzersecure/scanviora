/** HPP named template library. Stores ONLY company/work terms and legal text, never employee identity/signatures. */
import type {FastifyInstance, FastifyRequest} from 'fastify';
import {randomUUID} from 'node:crypto';
import {mkdir, readdir, readFile, rename, writeFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {cleanHppLegalDoc} from './hppLegalEdit';

const ROOT=path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../storage/hpp-templates');
const LIMIT=100;
const FIELDS=['employerName','employerIco','employerAddress','employerRepresentative','jobTitle','placeOfWork','employmentTerm','weeklyHours','grossMonthlySalary','salaryPaymentDay','probationMonths','isManager','notes'] as const;
type Values=Partial<Record<typeof FIELDS[number],string|number|boolean>>;
type Revision={version:number,createdAt:string,values:Values,legalDoc:ReturnType<typeof cleanHppLegalDoc>};
type Template={id:string,name:string,createdAt:string,versions:Revision[]};
const plain=(v:unknown):Record<string,unknown>=>v!==null&&typeof v==='object'&&!Array.isArray(v)?v as Record<string,unknown>:{};
const local=(req:FastifyRequest)=>['127.0.0.1','::1'].includes(req.ip.replace(/^::ffff:/,''));
const summary=(t:Template)=>({id:t.id,name:t.name,version:t.versions.at(-1)?.version||1,updatedAt:t.versions.at(-1)?.createdAt||t.createdAt});
const target=(id:string)=>path.join(ROOT,id+'.json');
const idOk=(id:string)=>/^[a-f0-9-]{36}$/.test(id);
let queue:Promise<unknown>=Promise.resolve();
function lock<T>(task:()=>Promise<T>):Promise<T>{const next=queue.then(task,task);queue=next.catch(()=>{});return next;}
async function readOne(id:string):Promise<Template|null>{
  if(!idOk(id))return null;
  try{return JSON.parse(await readFile(target(id),'utf8')) as Template;}
  catch(err){if((err as NodeJS.ErrnoException).code==='ENOENT')return null;throw err;}
}
async function writeOne(t:Template){
  await mkdir(ROOT,{recursive:true});
  const tmp=target(t.id)+'.'+randomUUID()+'.tmp';
  await writeFile(tmp,JSON.stringify(t,null,2),{flag:'wx',mode:0o600});
  await rename(tmp,target(t.id));
}
function validate(raw:unknown){
  const d=plain(raw);
  const name=typeof d.name==='string'?d.name.trim().slice(0,100):'';
  if(name.length<2)throw Error('Название шаблона должно содержать минимум 2 символа');
  const source=plain(d.values);
  // Reject unexpectedly supplied sensitive employee fields: even accidental PII must not enter template storage.
  for(const key of Object.keys(source))if(!FIELDS.includes(key as typeof FIELDS[number]))throw Error('Шаблон содержит недопустимое поле: '+key);
  const values:Values={};
  for(const k of FIELDS){
    if(source[k]===undefined)continue;
    const value=source[k];
    if(k==='isManager'){
      if(typeof value!=='boolean')throw Error('Invalid boolean '+k);
    }else if(['weeklyHours','grossMonthlySalary','salaryPaymentDay','probationMonths'].includes(k)){
      if(typeof value!=='number'||!Number.isFinite(value)||value<0||value>100000000)throw Error('Invalid number '+k);
    }else if(typeof value!=='string'||value.length>1200)throw Error('Invalid text '+k);
    (values as Record<string,unknown>)[k]=value;
  }
  const legalDoc=cleanHppLegalDoc(d.legalDoc);
  if(JSON.stringify({values,legalDoc}).length>80000)throw Error('Template too large');
  return {name,values,legalDoc};
}
export function registerHppTemplateRoutes(app:FastifyInstance){
  app.addHook('onRequest',async(req,reply)=>{
    if(req.url.startsWith('/api/hpp-templates')&&!local(req))return reply.code(403).send({success:false,error:'Local development only'});
  });
  app.get('/api/hpp-templates',async(_req,reply)=>{
    await mkdir(ROOT,{recursive:true});
    const files=(await readdir(ROOT)).filter(x=>idOk(x.slice(0,-5))&&x.endsWith('.json')).slice(0,LIMIT);
    const result:Array<ReturnType<typeof summary>>=[];
    for(const f of files){const t=await readOne(f.slice(0,-5));if(t?.versions?.length)result.push(summary(t));}
    return reply.header('Cache-Control','no-store').send({success:true,templates:result.sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt))});
  });
  app.get<{Params:{id:string}}>('/api/hpp-templates/:id',async(req,reply)=>{
    const t=await readOne(req.params.id);
    if(!t)return reply.code(404).send({success:false,error:'Template not found'});
    return reply.header('Cache-Control','no-store').send({success:true,template:{...summary(t),revision:t.versions.at(-1)}});
  });
  app.post<{Body:unknown}>('/api/hpp-templates',{bodyLimit:95000},async(req,reply)=>{
    let data:ReturnType<typeof validate>;
    try{data=validate(req.body);}catch(e){return reply.code(400).send({success:false,error:(e as Error).message});}
    try{
      const item=await lock(async()=>{
        await mkdir(ROOT,{recursive:true});
        if((await readdir(ROOT)).filter(x=>x.endsWith('.json')).length>=LIMIT)throw Error('Лимит библиотеки: 100 шаблонов');
        const at=new Date().toISOString();
        const t:Template={id:randomUUID(),name:data.name,createdAt:at,versions:[{version:1,createdAt:at,values:data.values,legalDoc:data.legalDoc}]};
        await writeOne(t);return t;
      });
      return reply.code(201).send({success:true,template:summary(item)});
    }catch(e){return reply.code(409).send({success:false,error:(e as Error).message});}
  });
  app.post<{Params:{id:string};Body:unknown}>('/api/hpp-templates/:id/revisions',{bodyLimit:95000},async(req,reply)=>{
    let data:ReturnType<typeof validate>;
    try{data=validate(req.body);}catch(e){return reply.code(400).send({success:false,error:(e as Error).message});}
    const expected=plain(req.body).expectedVersion;
    try{
      const t=await lock(async()=>{
        const previous=await readOne(req.params.id);
        if(!previous)throw Error('Template not found');
        const version=previous.versions.at(-1)!.version;
        if(expected!==version)throw Error('Версия была изменена в другом окне. Обнови список.');
        if(previous.versions.length>=40)throw Error('У шаблона достигнут лимит редакций');
        previous.name=data.name;
        previous.versions.push({version:version+1,createdAt:new Date().toISOString(),values:data.values,legalDoc:data.legalDoc});
        await writeOne(previous);return previous;
      });
      return {success:true,template:summary(t)};
    }catch(e){return reply.code(409).send({success:false,error:(e as Error).message});}
  });
}
