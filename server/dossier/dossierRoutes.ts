/** Read-only document library over existing PersonDocument/Scan, with optional
 * operator classification of unlinked Scans. No new database tables or migrations.
 * Development only: private personal data; protect with authenticated RBAC before deployment.
 */
import type {FastifyInstance} from 'fastify';
import {db} from '../../src/prisma/db';

const ID=/^[A-Za-z0-9_-]{1,128}$/;
const CATEGORIES=['passport','visa','national_id','residence_permit','registration','insurance','contract_document','bank_document','other'] as const;
type Type=typeof CATEGORIES[number];
function classify(raw:unknown):Type {
 const s=String(raw??'').trim().toLowerCase().replace(/[\s-]/g,'_');
 if(s.includes('passport'))return 'passport';
 if(s.includes('visa')||s.includes('vizum'))return 'visa';
 if(s.includes('residence')||s.includes('permit')||s.includes('pobyt')||s.includes('zamestnanecka'))return 'residence_permit';
 if(s.includes('national')||s.includes('identity')||s.includes('id_card'))return 'national_id';
 if(s.includes('registration')||s.includes('address'))return 'registration';
 if(s.includes('insurance')||s.includes('pojist'))return 'insurance';
 if(s.includes('contract')||s.includes('smlouva'))return 'contract_document';
 if(s.includes('bank'))return 'bank_document';
 return 'other';
}
function obj(raw:unknown):Record<string,unknown>{return raw&&typeof raw==='object'&&!Array.isArray(raw)?raw as Record<string,unknown>:{};}
function allowOrigin(origin:unknown){if(!origin)return true;const front=(process.env.GOOGLE_DRIVE_FRONTEND_URL||'http://127.0.0.1:5173').replace(/\/$/,'');return typeof origin==='string'&&[front,'http://127.0.0.1:5173','http://localhost:5173'].includes(origin);}
function protect(reply:any){reply.header('Cache-Control','private, no-store').header('X-Content-Type-Options','nosniff');}
export function registerDossierRoutes(app:FastifyInstance,isUnavailable:(id:string)=>boolean){
 app.get('/api/person/:personId/document-library',async(request,reply)=>{
  protect(reply);
  const id=(request.params as {personId:string}).personId;
  if(!ID.test(id))return reply.code(400).send({success:false,error:'Invalid person ID'});
  if(isUnavailable(id))return reply.code(410).send({success:false,error:'Карточка в архиве'});
  const person=await db.orm.public.Person.where({id}).first();
  if(!person)return reply.code(404).send({success:false,error:'Person not found'});
  const [documents,scans]=await Promise.all([db.orm.public.PersonDocument.where({personId:id}).all(),db.orm.public.Scan.where({personId:id}).all()]);
  const byId=new Map(documents.map(d=>[d.id,d]));
  const entries=scans.map(scan=>{
    const parent=scan.personDocumentId?byId.get(scan.personDocumentId):null;
    const extracted=obj(scan.extractedData);
    const documentType=classify(parent?.documentType||extracted.documentType);
    return {id:scan.id,scanId:scan.id,personDocumentId:parent?.id??null,
      documentType,documentNumber:parent?.documentNumber||String(extracted.documentNumber??''),
      fileName:scan.originalFileName,createdAt:String(scan.createdAt),
      issuingCountry:parent?.issuingCountry??String(extracted.issuingCountry??''),
      validUntil:parent?.validUntil?String(parent.validUntil):String(extracted.validUntil??''),
      side:String(extracted.documentSide??''),note:String(extracted.classificationNote??''),
      extractionPending:Boolean(extracted.extractionPending)||!parent,
      manuallyClassified:Boolean(extracted.classifiedAt),hasImage:Boolean(scan.filePath),
      groupId:String(extracted.batchGroupId??''),source:String(extracted.source??'')};
  }).sort((a,b)=>b.createdAt.localeCompare(a.createdAt));
  return {success:true,personId:id,entries,totals:{scans:scans.length,officialDocuments:documents.length}};
 });
 app.patch('/api/person/:personId/document-library/:scanId',async(request,reply)=>{
  protect(reply);
  if(!allowOrigin(request.headers.origin))return reply.code(403).send({success:false,error:'Origin not allowed'});
  const {personId,scanId}=request.params as {personId:string;scanId:string};
  if(!ID.test(personId)||!ID.test(scanId))return reply.code(400).send({success:false,error:'Invalid ID'});
  if(isUnavailable(personId))return reply.code(410).send({success:false,error:'Card is unavailable'});
  const scan=await db.orm.public.Scan.where({id:scanId}).first();
  if(!scan||scan.personId!==personId)return reply.code(404).send({success:false,error:'Scan is not linked to this person'});
  if(scan.personDocumentId)return reply.code(409).send({success:false,error:'Document has an official record. Change identity fields through source editor.'});
  const body=(request.body??{}) as {documentType?:unknown;side?:unknown;note?:unknown};
  if(typeof body.documentType!=='string'||!CATEGORIES.includes(body.documentType as Type))return reply.code(400).send({success:false,error:'Choose valid document type'});
  const side=body.side==null?'':String(body.side).trim();
  if(!['','front','back','visa_page','other_page'].includes(side))return reply.code(400).send({success:false,error:'Invalid document side'});
  const note=body.note==null?'':String(body.note).trim();
  if(note.length>600)return reply.code(400).send({success:false,error:'Note is too long'});
  await db.orm.public.Scan.where({id:scanId}).update({extractedData:{...obj(scan.extractedData),documentType:body.documentType,
     documentSide:side,classificationNote:note,classifiedAt:new Date().toISOString(),classificationSource:'dossier_operator'}});
  return {success:true,scanId,documentType:body.documentType};
 });
}
