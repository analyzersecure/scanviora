/** DOC SCAN V0.7.6 — soft archive of individual PersonDocument and Scan rows.
 * No physical deletion, no changes to Contract data, PDFs or image files.
 * Requires deletedAt TimestamptzString? fields in Prisma 8 contract and migration.
 */
import type { FastifyInstance } from 'fastify';
import { db } from '../../src/prisma/db';

const ID=/^[A-Za-z0-9_-]{1,128}$/;
const id=(x:unknown)=>typeof x==='string'&&ID.test(x)?x:null;
const privateReply=(reply:any)=>reply.header('Cache-Control','private, no-store, max-age=0');
function allowedOrigin(origin:string|undefined){
 const configured=(process.env.GOOGLE_DRIVE_FRONTEND_URL||'http://127.0.0.1:5173').replace(/\/$/,'');
 return Boolean(origin&&[configured,'http://127.0.0.1:5173','http://localhost:5173'].includes(origin));
}
const deleted=(v:unknown)=>v!==null&&v!==undefined&&v!=='';

export function registerDocumentTrashRoutes(app:FastifyInstance):void{
 app.get('/api/person/:personId/document-trash',async(req,reply)=>{
  privateReply(reply);
  const personId=id((req.params as any).personId);
  if(!personId)return reply.code(400).send({success:false,error:'Invalid person ID'});
  try{
   const person=await db.orm.public.Person.where({id:personId}).first();
   if(!person)return reply.code(404).send({success:false,error:'Person not found'});
   const [docs,scans]=await Promise.all([
    db.orm.public.PersonDocument.where({personId}).all(),
    db.orm.public.Scan.where({personId}).all(),
   ]);
   const archivedDocs=docs.filter(d=>deleted(d.deletedAt));
   const docIds=new Set(archivedDocs.map(d=>d.id));
   // Scans inside archived documents are represented by their parent card.
   const archivedScans=scans.filter(s=>deleted(s.deletedAt)&&!docIds.has(s.personDocumentId??''));
   return {success:true,documents:archivedDocs.map(d=>({id:d.id,documentType:d.documentType,documentNumber:d.documentNumber,deletedAt:d.deletedAt,
     scans:scans.filter(s=>s.personDocumentId===d.id).length})),
    scans:archivedScans.map(s=>({id:s.id,personDocumentId:s.personDocumentId??null,fileName:s.originalFileName,deletedAt:s.deletedAt}))};
  }catch(err){req.log.error({err},'Document trash listing failed');return reply.code(500).send({success:false,error:'Could not load document trash'})}
 });

 // Archive or restore ONE logical document. Existing per-scan archived flags are preserved.
 for(const action of ['archive','restore'] as const){
  app.post(`/api/person/:personId/documents/:documentId/${action}`,async(req,reply)=>{
   privateReply(reply);
   if(!allowedOrigin(req.headers.origin))return reply.code(403).send({success:false,error:'Origin is not allowed'});
   const {personId:rawPerson,documentId:rawDoc}=req.params as any;
   const personId=id(rawPerson),documentId=id(rawDoc);
   if(!personId||!documentId)return reply.code(400).send({success:false,error:'Invalid identifier'});
   if((req.body as any)?.confirmation!==(action==='archive'?'УДАЛИТЬ':'ВОССТАНОВИТЬ'))
    return reply.code(400).send({success:false,error:'Confirmation required'});
   try{
    const doc=await db.orm.public.PersonDocument.where({id:documentId}).first();
    if(!doc||doc.personId!==personId)return reply.code(404).send({success:false,error:'Document not found'});
    if(action==='archive'&&deleted(doc.deletedAt))return {success:true,already:true};
    if(action==='restore'&&!deleted(doc.deletedAt))return {success:true,already:true};
    const scans=(await db.orm.public.Scan.where({personId}).all()).filter(s=>s.personDocumentId===documentId);
    // Archiving is soft: signed contracts, Scan IDs, snapshots and originals stay intact.
    // A document referenced by a contract may be hidden from the active client library.
    const mark=action==='archive'?new Date().toISOString():null;
    // Logical document visibility is inherited by linked scans. Keep individual
    // Scan.deletedAt untouched so restoring the parent cannot resurrect a scan
    // that was separately archived before it.
    await db.orm.public.PersonDocument.where({id:documentId}).update({deletedAt:mark});
    return {success:true,action,documentId,affectedScans:scans.length};
   }catch(err){req.log.error({err},`Document ${action} failed`);return reply.code(500).send({success:false,error:'Database operation failed'})}
  });
 }

 // Archive single scan. If it is the last active scan of a logical document,
 // the document itself remains active and may display 0 active scans.
 for(const action of ['archive','restore'] as const){
  app.post(`/api/person/:personId/scans/:scanId/${action}`,async(req,reply)=>{
   privateReply(reply);
   if(!allowedOrigin(req.headers.origin))return reply.code(403).send({success:false,error:'Origin is not allowed'});
   const {personId:rawPerson,scanId:rawScan}=req.params as any;
   const personId=id(rawPerson),scanId=id(rawScan);
   if(!personId||!scanId)return reply.code(400).send({success:false,error:'Invalid identifier'});
   if((req.body as any)?.confirmation!==(action==='archive'?'УДАЛИТЬ':'ВОССТАНОВИТЬ'))
    return reply.code(400).send({success:false,error:'Confirmation required'});
   try{
    const scan=await db.orm.public.Scan.where({id:scanId}).first();
    if(!scan||scan.personId!==personId)return reply.code(404).send({success:false,error:'Scan not found'});
    if(action==='archive'&&deleted(scan.deletedAt))return {success:true,already:true};
    if(action==='restore'&&!deleted(scan.deletedAt))return {success:true,already:true};
    if(action==='restore'&&scan.personDocumentId){
     const parent=await db.orm.public.PersonDocument.where({id:scan.personDocumentId}).first();
     if(!parent||deleted(parent.deletedAt))return reply.code(409).send({success:false,error:'Сначала восстановите родительский документ'});
    }
    // Contract-linked scans are soft-hidden, never physically deleted or unlinked.
    await db.orm.public.Scan.where({id:scanId}).update({deletedAt:action==='archive'?new Date().toISOString():null});
    return {success:true,action,scanId};
   }catch(err){req.log.error({err},`Scan ${action} failed`);return reply.code(500).send({success:false,error:'Database operation failed'})}
  });
 }
}
