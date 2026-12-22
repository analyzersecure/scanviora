/** DOC SCAN V5 — encrypted reusable employer signatures, explicitly applied per contract.
 * A drawn signature is a reusable graphic, NOT a qualified electronic signature.
 * Admin-only local endpoints. No guest access to the signature library.
 */
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { createCipheriv, createDecipheriv, createHash, randomBytes, scryptSync } from 'node:crypto';
import { allowLocalSingleUser } from './localSingleUser';
import { mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { inflateSync, deflateSync } from 'node:zlib';
import { db } from '../../src/prisma/db';

// The user never needs to enter an access/encryption key in local development.
let vaultSecret = '';
const REMOTE_TEMPLATE = 'DOCSCAN_REMOTE_V1';
const hash = (data:Buffer)=>createHash('sha256').update(data).digest('hex');
const isId = (id:string)=>/^[a-zA-Z0-9_-]{8,128}$/.test(id);
const obj = (v:unknown):Record<string,unknown> => v !== null && typeof v === 'object' && !Array.isArray(v) ? v as Record<string,unknown> : {};
export function validEmployerSignature(raw:unknown):Buffer {
  if(typeof raw!=='string' || !/^data:image\/png;base64,[a-zA-Z0-9+/=]+$/.test(raw))throw new Error('Expected PNG signature canvas');
  const image=Buffer.from(raw.slice('data:image/png;base64,'.length),'base64');
  if(image.length<150 || image.length>350000 || image.subarray(0,8).toString('hex')!=='89504e470d0a1a0a')throw new Error('Invalid PNG');
  const w=image.readUInt32BE(16),h=image.readUInt32BE(20);
  if(w<150 || w>1600 || h<80 || h>800)throw new Error('Invalid PNG size');
  return image;
}
export type EmployerEncrypted={salt:string;iv:string;tag:string;ciphertext:string};
export function encryptEmployerSignature(image:Buffer):EmployerEncrypted {
  if(vaultSecret.length<32)throw new Error('Local signature encryption storage is not initialized');
  const salt=randomBytes(16),iv=randomBytes(12);
  const key=scryptSync(vaultSecret,salt,32);
  const cipher=createCipheriv('aes-256-gcm',key,iv);
  const data=Buffer.concat([cipher.update(image),cipher.final()]);
  return {salt:salt.toString('base64'),iv:iv.toString('base64'),tag:cipher.getAuthTag().toString('base64'),ciphertext:data.toString('base64')};
}
export function decryptEmployerSignature(blob:EmployerEncrypted):Buffer {
  if(vaultSecret.length<32)throw new Error('Local signature encryption storage is not available');
  const key=scryptSync(vaultSecret,Buffer.from(blob.salt,'base64'),32);
  const decipher=createDecipheriv('aes-256-gcm',key,Buffer.from(blob.iv,'base64'));
  decipher.setAuthTag(Buffer.from(blob.tag,'base64'));
  return Buffer.concat([decipher.update(Buffer.from(blob.ciphertext,'base64')),decipher.final()]);
}
export function employerStampPath(storageRoot:string,contractId:string):string {
  if(!isId(contractId))throw new Error('Invalid contract ID');
  return path.join(storageRoot,'remote-signing',contractId,'employer-stamp.enc.json');
}
export async function readEmployerStamp(storageRoot:string,contractId:string):Promise<Buffer|null>{
  try {const blob=JSON.parse(await readFile(employerStampPath(storageRoot,contractId),'utf8')) as EmployerEncrypted;return decryptEmployerSignature(blob)}
  catch(e:any){if(e?.code==='ENOENT')return null;throw e}
}
async function atomic(file:string,data:string|Buffer){
  await mkdir(path.dirname(file),{recursive:true,mode:0o700});
  const temporary=file+'.'+randomBytes(8).toString('hex')+'.tmp';
  await writeFile(temporary,data,{flag:'wx',mode:0o600});
  await rename(temporary,file);
}
function isAdmin(req:FastifyRequest){ return allowLocalSingleUser(req); }
const bad=(reply:any,code:number,error:string)=>reply.code(code).header('Cache-Control','no-store').send({success:false,error});
const ok=(reply:any,data:unknown)=>reply.header('Cache-Control','no-store').send({success:true,...obj(data)});

// Optional post-employee completion: requires `npm install pdf-lib` in DOC SCAN.
// This overlays the employer's graphic onto the ALREADY employee-signed PDF;
// the original signed PDF remains intact and a distinct completed.pdf is written.
export async function completeSignedPdfWithEmployerStamp(signed:Buffer, image:Buffer):Promise<Buffer>{
  const { PDFDocument }=await import('pdf-lib');
  const pdf=await PDFDocument.load(signed,{updateMetadata:false});
  const pages=pdf.getPages();
  if(pages.length!==4)throw new Error('Only four-page DPP is supported in V5');
  const sheet=pages[3],size=sheet.getSize();
  if(Math.abs(size.width-595)>4 || Math.abs(size.height-842)>4)throw new Error('PDF A4 format mismatch');
  const png=await pdf.embedPng(image);
  // Verified against V4 DOC SCAN DPP final-page Zaměstnavatel line (PDF pt).
  const fit=png.scale(1);
  const scale=Math.min(155/fit.width,43/fit.height);
  const w=fit.width*scale,h=fit.height*scale;
  sheet.drawImage(png,{x:112+(155-w)/2,y:631+(43-h)/2,width:w,height:h});
  return Buffer.from(await pdf.save());
}

/* V6: preview signature reconstructed from the embedded image of signed.pdf.
 * No additional signature image is persisted, cached, or logged.
 * This route is localhost/admin-only and shows the image in the original A4 editor.
 */
function pngChunk(type:string,data:Buffer):Buffer{
  const name=Buffer.from(type,'ascii'),bytes=Buffer.concat([name,data]);
  let crc=0xffffffff;
  for(const value of bytes){crc^=value;for(let j=0;j<8;j++)crc=(crc>>>1)^((crc&1)?0xedb88320:0)}
  const out=Buffer.alloc(12+data.length);out.writeUInt32BE(data.length,0);
  name.copy(out,4);data.copy(out,8);out.writeUInt32BE((crc^0xffffffff)>>>0,8+data.length);
  return out;
}
/* Chromium may keep transparent signature pixels black in the RGB XObject and
 * store their opacity separately in /SMask. Respect that alpha mask so the
 * editor displays only the strokes; the signed PDF itself is not changed.
 */
function decodeSignatureAlphaMask(image:any, context:any, PDFName:any, width:number, height:number):Buffer|null {
  const ref=image.dict.get(PDFName.of('SMask'));
  if(!ref)return null;
  const mask=context.lookup(ref) as any;
  if(!mask?.dict || typeof mask.getContents!=='function')throw new Error('Invalid signature alpha mask');
  const maskWidth=Number(mask.dict.lookup(PDFName.of('Width'))?.asNumber?.());
  const maskHeight=Number(mask.dict.lookup(PDFName.of('Height'))?.asNumber?.());
  const bits=Number(mask.dict.lookup(PDFName.of('BitsPerComponent'))?.asNumber?.());
  if(maskWidth!==width || maskHeight!==height || bits!==8)throw new Error('Unsupported signature alpha mask');
  const filter=String(mask.dict.get(PDFName.of('Filter'))??'');
  const encoded=Buffer.from(mask.getContents());
  const bytes=filter.includes('FlateDecode')?inflateSync(encoded):encoded;
  if(bytes.length===width*height)return bytes;
  // PNG predictor (one filter byte per scanline), occasionally emitted by PDF tools.
  if(bytes.length!==(width+1)*height)throw new Error('Unsupported signature alpha encoding');
  const result=Buffer.alloc(width*height);
  for(let y=0;y<height;y++){
    const filterType=bytes[y*(width+1)];
    if(filterType>4)throw new Error('Unsupported PNG alpha predictor');
    for(let x=0;x<width;x++){
      const a= x?result[y*width+x-1]:0;
      const b= y?result[(y-1)*width+x]:0;
      const c= x&&y?result[(y-1)*width+x-1]:0;
      let pred=0;
      if(filterType===1)pred=a;
      else if(filterType===2)pred=b;
      else if(filterType===3)pred=Math.floor((a+b)/2);
      else if(filterType===4){
        const p=a+b-c,da=Math.abs(p-a),db=Math.abs(p-b),dc=Math.abs(p-c);
        pred=da<=db&&da<=dc?a:db<=dc?b:c;
      }
      result[y*width+x]=(bytes[y*(width+1)+1+x]+pred)&255;
    }
  }
  return result;
}
function rgbToTransparentPng(raw:Buffer,width:number,height:number,channels:number,alphaMask:Buffer|null=null):Buffer{
  if(width<100||height<45||width>2500||height>1400||![1,3,4].includes(channels)||raw.length!==width*height*channels)
    throw new Error('Unsupported embedded signature image');
  if(alphaMask && alphaMask.length!==width*height)throw new Error('Invalid signature alpha length');
  const scan=Buffer.alloc(height*(1+width*4));let cursor=0,alphaIndex=0;
  for(let row=0;row<height;row++){
    let pos=row*(1+width*4);scan[pos++]=0;
    for(let col=0;col<width;col++){
      const r=raw[cursor++],g=channels>1?raw[cursor++]:r,b=channels>1?raw[cursor++]:r;
      const originalAlpha=channels===4?raw[cursor++]:255;
      const maskedAlpha=alphaMask?Math.round(originalAlpha*alphaMask[alphaIndex]/255):originalAlpha;
      alphaIndex++;
      scan[pos++]=r;scan[pos++]=g;scan[pos++]=b;
      // White matte is only stripped for old PDFs without an explicit mask.
      scan[pos++]=!alphaMask&&r>251&&g>251&&b>251?0:maskedAlpha;
    }
  }
  const ihdr=Buffer.alloc(13);ihdr.writeUInt32BE(width,0);ihdr.writeUInt32BE(height,4);ihdr[8]=8;ihdr[9]=6;
  return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),pngChunk('IHDR',ihdr),pngChunk('IDAT',deflateSync(scan)),pngChunk('IEND',Buffer.alloc(0))]);
}
async function extractEmployeeInkFromSignedPdf(pdfData:Buffer):Promise<Buffer>{
  const {PDFDocument,PDFDict,PDFArray,PDFName}=await import('pdf-lib');
  const pdf=await PDFDocument.load(pdfData,{updateMetadata:false});
  const pages=pdf.getPages();if(pages.length!==4)throw new Error('Only DPP four-page PDF supported');
  const page=pages[3],context=pdf.context;
  const resources=page.node.Resources();
  const images=resources?.lookup(PDFName.of('XObject'),PDFDict);
  if(!images)throw new Error('PDF has no embedded signature image');
  const rawContents=page.node.Contents();
  const resolvedContents=rawContents?context.lookup(rawContents):null;
  const contentItems=resolvedContents instanceof PDFArray?resolvedContents.asArray():rawContents?[rawContents]:[];
  let operators='';
  for(const ref of contentItems){
    const stream=context.lookup(ref) as any;
    if(!stream||typeof stream.getContents!=='function')continue;
    const buffer=Buffer.from(stream.getContents());
    const filter=String(stream.dict?.get(PDFName.of('Filter'))??'');
    try{operators+=(filter.includes('FlateDecode')?inflateSync(buffer):buffer).toString('latin1')+'\n'}catch{}
  }
  type Candidate={x:number;png:Buffer};const candidates:Candidate[]=[];
  for(const name of images.keys()){
    const stream=images.lookup(name) as any;
    if(!stream?.dict||typeof stream.getContents!=='function')continue;
    if(String(stream.dict.get(PDFName.of('Subtype'))) !== '/Image')continue;
    const width=Number(stream.dict.lookup(PDFName.of('Width'))?.asNumber?.());
    const height=Number(stream.dict.lookup(PDFName.of('Height'))?.asNumber?.());
    if(!Number.isFinite(width)||!Number.isFinite(height)||width<130||height<60)continue;
    const filter=String(stream.dict.get(PDFName.of('Filter'))??'');
    if(!filter.includes('FlateDecode'))continue;
    const pixels=inflateSync(Buffer.from(stream.getContents()));
    const channels=pixels.length/(width*height);
    if(![1,3,4].includes(channels))continue;
    // Chromium DPP places employee signature to the right of employer signature.
    const esc=name.asString().replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
    const doRe=new RegExp(esc+'\\s+Do','g');let match:any, x=-Infinity;
    while((match=doRe.exec(operators))){
      const preceding=operators.slice(Math.max(0,match.index-1000),match.index);
      const matrixRe=/(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s+cm/g;
      const matrices=[...preceding.matchAll(matrixRe)];
      if(matrices.length)x=Math.max(x,Number(matrices[matrices.length-1][5]));
    }
    if(!Number.isFinite(x))continue;
    const alpha=decodeSignatureAlphaMask(stream,context,PDFName,width,height);
    candidates.push({x,png:rgbToTransparentPng(pixels,width,height,channels,alpha)});
  }
  if(!candidates.length)throw new Error('Signature ink cannot be extracted from signed PDF');
  candidates.sort((a,b)=>b.x-a.x);
  if(candidates.length>1&&candidates[0].x===candidates[1].x)throw new Error('Ambiguous signature position');
  return candidates[0].png;
}

/** In local-only mode the server manages the AES vault key automatically.
 * First run copies the OLD env encryption key (if configured) into a persistent
 * 0600 file, so users can subsequently remove it from .env without losing data.
 * Never silently change an encryption key when old encrypted signatures exist.
 */
export async function initializeEmployerVault(storageRoot:string):Promise<void>{
  const folder=path.join(storageRoot,'employer-signatures');
  await mkdir(folder,{recursive:true,mode:0o700});
  const keyFile=path.join(folder,'.vault-key');
  let secret:string|undefined;
  try { secret=(await readFile(keyFile,'utf8')).trim(); }
  catch(e:any){if(e?.code!=='ENOENT')throw e;}
  if(!secret){
    const configured=(process.env.DOC_SCAN_EMPLOYER_VAULT_KEY||'').trim();
    if(configured.length>=32)secret=configured;
    else {
      const files=await readdir(folder);
      const hasLibrary=files.some(name=>/^[A-Za-z0-9_-]{8,128}\.json$/.test(name));
      let hasContractStamps=false;
      const contractsRoot=path.join(storageRoot,'remote-signing');
      try {
        const ids=await readdir(contractsRoot,{withFileTypes:true});
        for(const entry of ids){
          if(!entry.isDirectory())continue;
          try{await readFile(path.join(contractsRoot,entry.name,'employer-stamp.enc.json'));hasContractStamps=true;break;}
          catch(e:any){if(e?.code!=='ENOENT')throw e;}
        }
      }catch(e:any){if(e?.code!=='ENOENT')throw e;}
      if(hasLibrary||hasContractStamps){
        throw new Error('Existing encrypted signatures: start once with the OLD DOC_SCAN_EMPLOYER_VAULT_KEY, then remove it from .env');
      }
      secret=randomBytes(48).toString('base64url');
    }
    try{await writeFile(keyFile,secret,{flag:'wx',mode:0o600});}
    catch(e:any){if(e?.code==='EEXIST')secret=(await readFile(keyFile,'utf8')).trim();else throw e;}
  }
  if(secret.length<32)throw new Error('Invalid local signature vault key');
  vaultSecret=secret;
}

// Soft-deleted personal documents must not be reopened through signature routes.
// The delete index is separate from the PostgreSQL contract on purpose.
async function assertVisibleContract(storageRoot:string,id:string):Promise<boolean>{
  try {
    const text=await readFile(path.join(storageRoot,'remote-signing','recycled-contracts.json'),'utf8');
    const entries=JSON.parse(text) as Array<{contractId?:string}>;
    if(!Array.isArray(entries))throw new Error('Corrupt remote contract trash index');
    return !entries.some(x=>x.contractId===id);
  } catch(e:any) {
    if(e?.code==='ENOENT')return true;
    throw e; // Fail closed if the removal index is corrupted.
  }
}

export async function registerEmployerSignatureRoutes(app:FastifyInstance,storageRoot:string):Promise<void>{
  await initializeEmployerVault(storageRoot);
  const library=path.join(storageRoot,'employer-signatures');
  await mkdir(library,{recursive:true,mode:0o700});
  const stampFile=(id:string)=>{if(!isId(id))throw Error('Invalid signature ID');return path.join(library,id+'.json')};
  const auth=(req:FastifyRequest,reply:any)=>isAdmin(req)?false:bad(reply,403,'Signature management is available only on this computer in local development');
  async function list(){
    const names=(await readdir(library)).filter(f=>/^[a-zA-Z0-9_-]{8,128}\.json$/.test(f));
    const entries=[] as Array<{id:string;name:string;createdAt:string}>;
    for(const file of names){try{const x=JSON.parse(await readFile(path.join(library,file),'utf8'));entries.push({id:x.id,name:x.name,createdAt:x.createdAt})}catch{}}
    return entries.sort((a,b)=>b.createdAt.localeCompare(a.createdAt));
  }
  // Images are reconstructed in-memory from signed PDFs / encrypted per-contract
  // employer stamps. Their bytes are not saved again to disk.
  app.get<{Params:{id:string}}>('/api/remote-signing/contracts/:id/editor-state',async(req,reply)=>{
    if(auth(req,reply))return;
    try{
      const id=req.params.id;if(!isId(id))return bad(reply,400,'Invalid contract ID');
      if(!await assertVisibleContract(storageRoot,id))return bad(reply,404,'Contract not available');
      const c=await db.orm.public.Contract.where({id}).first();
      if(!c||c.templateCode!==REMOTE_TEMPLATE)return bad(reply,404,'Contract not found');
      const raw=JSON.parse(await readFile(path.join(storageRoot,'remote-signing',id,'draft.json'),'utf8'));
      return ok(reply,{draft:{values:raw.values||{},legalEdits:raw.legalEdits||{},addedClauses:raw.addedClauses||[]}});
    }catch{return bad(reply,404,'Document editor snapshot not found')}
  });
  app.get<{Params:{id:string}}>('/api/remote-signing/contracts/:id/employee-preview',async(req,reply)=>{
    if(auth(req,reply))return;
    try{
      const id=req.params.id;if(!isId(id))return bad(reply,400,'Invalid contract ID');
      if(!await assertVisibleContract(storageRoot,id))return bad(reply,404,'Contract not available');
      const c=await db.orm.public.Contract.where({id}).first();
      if(!c||c.templateCode!==REMOTE_TEMPLATE||!['employee_signed','demo_signed','complete','demo_complete'].includes(c.status))return bad(reply,409,'Employee has not signed this contract');
      const data=await readFile(path.join(storageRoot,'remote-signing',id,'signed.pdf'));
      const preview=await extractEmployeeInkFromSignedPdf(data);
      return ok(reply,{image:'data:image/png;base64,'+preview.toString('base64')});
    }catch(e){req.log.warn(e);return bad(reply,422,'Signature preview cannot be extracted from this PDF')}
  });
  app.get<{Params:{id:string}}>('/api/remote-signing/contracts/:id/employer-preview',async(req,reply)=>{
    if(auth(req,reply))return;
    try{
      const id=req.params.id;if(!isId(id))return bad(reply,400,'Invalid contract ID');
      if(!await assertVisibleContract(storageRoot,id))return bad(reply,404,'Contract not available');
      const c=await db.orm.public.Contract.where({id}).first();
      if(!c||c.templateCode!==REMOTE_TEMPLATE)return bad(reply,404,'Contract not found');
      const png=await readEmployerStamp(storageRoot,id);if(!png)return bad(reply,404,'Employer has not signed this contract');
      return ok(reply,{image:'data:image/png;base64,'+png.toString('base64')});
    }catch{return bad(reply,404,'Employer signature not found')}
  });
  app.get('/api/remote-signing/employer/signatures',async(req,reply)=>{
    if(auth(req,reply))return;return ok(reply,{signatures:await list()});
  });
  app.post<{Body:any}>('/api/remote-signing/employer/signatures',async(req,reply)=>{
    if(auth(req,reply))return;
    try{
      const b=obj(req.body),name=String(b.name??'').trim().slice(0,70);
      if(name.length<2)return bad(reply,400,'Enter signature name');
      const image=validEmployerSignature(b.signature);
      const id=randomBytes(18).toString('base64url'),createdAt=new Date().toISOString();
      await atomic(stampFile(id),JSON.stringify({id,name,createdAt,sha256:hash(image),image:encryptEmployerSignature(image)}));
      return ok(reply,{id,name,createdAt});
    }catch(e){return bad(reply,400,e instanceof Error?e.message:'Signature not saved')}
  });
  // Updating a reusable library graphic never changes a previously applied
  // per-contract stamp or an immutable signed PDF.
  app.post<{Params:{id:string};Body:any}>('/api/remote-signing/employer/signatures/:id/replace',async(req,reply)=>{
    if(auth(req,reply))return;
    try{
      const body=obj(req.body);
      if(body.confirmation!=='ЗАМЕНИТЬ')return bad(reply,400,'Explicit replacement confirmation required');
      const file=stampFile(req.params.id);
      const previous=JSON.parse(await readFile(file,'utf8'));
      const name=String(body.name??'').trim().slice(0,70);
      if(name.length<2)return bad(reply,400,'Enter signature name');
      const image=validEmployerSignature(body.signature);
      await atomic(file,JSON.stringify({id:previous.id,name,createdAt:previous.createdAt,updatedAt:new Date().toISOString(),sha256:hash(image),image:encryptEmployerSignature(image)}));
      return ok(reply,{id:previous.id,name,updated:true});
    }catch(e:any){
      if(e?.code==='ENOENT')return bad(reply,404,'Signature not found');
      return bad(reply,400,e instanceof Error?e.message:'Cannot replace signature');
    }
  });
  // Only editable drafts can have a contract-bound stamp removed.
  // Published or signed documents must be reissued as a new version.
  app.delete<{Params:{id:string};Body:any}>('/api/remote-signing/employer/contracts/:id/stamp',async(req,reply)=>{
    if(auth(req,reply))return;
    if(obj(req.body).confirmation!=='УДАЛИТЬ')return bad(reply,400,'Confirmation required');
    const id=req.params.id;
    if(!isId(id))return bad(reply,400,'Invalid contract ID');
    if(!await assertVisibleContract(storageRoot,id))return bad(reply,404,'Contract not available');
    try{
      const contract=await db.orm.public.Contract.where({id}).first();
      if(!contract||contract.templateCode!==REMOTE_TEMPLATE)return bad(reply,404,'Contract not found');
      if(contract.status!=='draft')return bad(reply,409,'Published or signed PDF is immutable. Create a new draft instead');
      await rm(employerStampPath(storageRoot,id),{force:true});
      const data={...obj(contract.data)};
      delete data.employerStampReady;
      delete data.employerSignedAt;
      await db.orm.public.Contract.where({id}).update({data: JSON.parse(JSON.stringify(data))});
      return ok(reply,{removed:true,status:'draft'});
    }catch(e){req.log.warn(e);return bad(reply,500,'Could not remove draft signature')}
  });
  app.get<{Params:{id:string}}>('/api/remote-signing/employer/signatures/:id/preview',async(req,reply)=>{
    if(auth(req,reply))return;
    try{const rec=JSON.parse(await readFile(stampFile(req.params.id),'utf8'));return ok(reply,{image:'data:image/png;base64,'+decryptEmployerSignature(rec.image).toString('base64')})}
    catch{return bad(reply,404,'Signature not found')}
  });
  app.delete<{Params:{id:string};Body:any}>('/api/remote-signing/employer/signatures/:id',async(req,reply)=>{
    if(auth(req,reply))return;
    if(obj(req.body).confirmation!=='УДАЛИТЬ')return bad(reply,400,'Confirmation required');
    try{await rm(stampFile(req.params.id));return ok(reply,{deleted:true})}catch{return bad(reply,404,'Signature not found')}
  });
  app.post<{Params:{id:string};Body:any}>('/api/remote-signing/employer/contracts/:id/apply',async(req,reply)=>{
    if(auth(req,reply))return;
    if(obj(req.body).confirmation!==true)return bad(reply,400,'Explicit approval required for this contract');
    const contractId=req.params.id;
    if(!isId(contractId))return bad(reply,400,'Invalid contract ID');
    if(!await assertVisibleContract(storageRoot,contractId))return bad(reply,404,'Contract not available');
    try{
      const contract=await db.orm.public.Contract.where({id:contractId}).first();
      if(!contract||contract.templateCode!==REMOTE_TEMPLATE)return bad(reply,404,'Personal contract not found');
      const status=String(contract.status);
      if(!['draft','employee_signed','demo_signed'].includes(status))return bad(reply,409,'Only an editable draft or employee-signed document can receive employer signature');
      const entry=JSON.parse(await readFile(stampFile(String(obj(req.body).signatureId??'')),'utf8'));
      const image=decryptEmployerSignature(entry.image as EmployerEncrypted);
      const remoteRoot=path.join(storageRoot,'remote-signing',contractId);
      if(status==='draft'){
        // Immutable encrypted copy is bound to this exact contract (library can later be deleted).
        await atomic(employerStampPath(storageRoot,contractId),JSON.stringify(encryptEmployerSignature(image)));
        await db.orm.public.Contract.where({id:contractId}).update({data:{...obj(contract.data),employerStampReady:true,employerSignedAt:new Date().toISOString()}});
        return ok(reply,{status:'draft',ready:true});
      }
      const original=await readFile(path.join(remoteRoot,'signed.pdf'));
      if(original.subarray(0,5).toString()!=='%PDF-')return bad(reply,409,'Signed PDF missing');
      const existing=await readEmployerStamp(storageRoot,contractId);
      if(existing)return bad(reply,409,'Employer signature already applied to this contract');
      const completed=await completeSignedPdfWithEmployerStamp(original,image);
      const completedPath=path.join(remoteRoot,'completed.pdf');
      await atomic(completedPath,completed);
      await atomic(employerStampPath(storageRoot,contractId),JSON.stringify(encryptEmployerSignature(image)));
      const completedAt=new Date().toISOString();
      const finalStatus=status==='demo_signed'?'demo_complete':'complete';
      await db.orm.public.Contract.where({id:contractId}).update({status:finalStatus,outputFilePath:completedPath,data:{...obj(contract.data),employerSignedAt:completedAt,completedAt,completedHash:hash(completed),priorSignedHash:hash(original)}});
      return ok(reply,{status:finalStatus,completedAt});
    }catch(e:any){
      const text= e instanceof Error?e.message:'Cannot apply employer signature';
      if(text.includes('pdf-lib'))return bad(reply,503,'For signing an already employee-signed PDF, install pdf-lib: npm install pdf-lib');
      req.log.error(e);return bad(reply,500,text);
    }
  });
}
