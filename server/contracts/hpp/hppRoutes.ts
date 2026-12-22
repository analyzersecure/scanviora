import type { FastifyInstance } from "fastify";
import { db } from "../../../src/prisma/db";
import { isPersonTrashed } from "../../trash/personTrash";
import { isPersonCascadePurging } from "../../admin/cascadeDeletion";
import { normalizeHpp, validateHpp, HPP_TEMPLATE_VERSION } from "./hppSchema";
import { hppFingerprint, renderHppWithSignatures, signaturesMatchData, validateSignatureImage, type HppSignatureSet } from "./hppSignatures";
import { parseAresEmployer } from "./hppCompany";
import { cleanHppLegalDoc } from "./hppLegalEdit";
import { registerHppTemplateRoutes } from "./hppTemplateRoutes";

const object = (value:unknown):Record<string,unknown> => value && typeof value === "object" && !Array.isArray(value) ? value as Record<string,unknown> : {};
const existingSignatureSet = (value: unknown): HppSignatureSet => object(value) as HppSignatureSet;
function legacyWorkspaceId(): string {
  const value = process.env.SCANVIORA_LEGACY_WORKSPACE_ID?.trim();
  if (!value) throw new Error('LEGACY_WORKSPACE_NOT_CONFIGURED');
  return value;
}

/** HPP additive module: avoids modifying existing DPP/DPČ and remote-signing routes. */
export function registerHppContractRoutes(app: FastifyInstance): void {
  registerHppTemplateRoutes(app);
  app.get("/api/hpp-contracts/health", async () => ({ ok: true, template: "HPP", version: "0.8.0" }));

  app.get<{Params:{ico:string}}>("/api/hpp-contracts/ares/:ico", async (request, reply) => {
    const ico = request.params.ico.trim();
    if (!/^\d{8}$/.test(ico)) return reply.code(400).send({success:false,error:"IČO musí obsahovat 8 číslic"});
    try {
      const response = await fetch(`https://ares.gov.cz/ekonomicke-subjekty-v-be/rest/ekonomicke-subjekty/${ico}`, {
        signal: AbortSignal.timeout(8500), headers:{Accept:"application/json"},
      });
      if (response.status===404) return reply.code(404).send({success:false,error:"Firma nebyla v ARES nalezena"});
      if (!response.ok) return reply.code(502).send({success:false,error:`ARES unavailable (HTTP ${response.status})`});
      const company = parseAresEmployer(await response.json());
      if (!company.name || company.ico !== ico) return reply.code(502).send({success:false,error:"ARES returned incomplete or mismatched company data"});
      return {success:true,company,source:"ARES (MF ČR)",verifiedAt:new Date().toISOString()};
    } catch (e) {
      request.log.warn({err:e},"ARES lookup failed");
      return reply.code(502).send({success:false,error:"Could not reach ARES"});
    }
  });

  app.get<{ Params: { id: string } }>("/api/hpp-contracts/:id", async (request, reply) => {
    const contract = await db.orm.public.Contract.where({id: request.params.id}).first();
    if (!contract || contract.contractType !== "HPP") return reply.code(404).send({success:false,error:"HPP draft not found"});
    return { success: true, contract: { id: contract.id, personId: contract.personId, status: contract.status,
      data: contract.data, updatedAt: String(contract.updatedAt) } };
  });

  app.post("/api/hpp-contracts/drafts", async (request, reply) => {
    try {
      const body = request.body as { personId?: unknown; contractId?: unknown; hpp?: unknown; legalDoc?: unknown; expectedRevision?: unknown } | null;
      const personId = typeof body?.personId === "string" ? body.personId.trim() : "";
      if (!personId || personId.length > 128) return reply.code(400).send({success:false,error:"Select a client from Person Dossier"});
      const person = await db.orm.public.Person.where({ id: personId }).first();
      if (!person) return reply.code(404).send({success:false,error:"Person not found"});
      if (isPersonTrashed(personId) || isPersonCascadePurging(personId))
        return reply.code(409).send({success:false,error:"Person is in trash or being deleted"});
      const hpp = normalizeHpp(body?.hpp);
      const checked = validateHpp(hpp);
      if (checked.errors.length) return reply.code(422).send({success:false,error:"Validation failed",issues:checked.errors});
      let legalDoc;
      try{legalDoc=cleanHppLegalDoc(body?.legalDoc);}catch(e){return reply.code(400).send({success:false,error:(e as Error).message});}
      const hash=hppFingerprint(hpp,legalDoc);
      const contractId = typeof body?.contractId === "string" ? body.contractId.trim() : "";
      let signatures: HppSignatureSet = {};
      let revision=1;
      let revisions:Array<{revision:number;createdAt:string;hpp:unknown;legalDoc:unknown;documentHash:string}>=[];
      if (contractId) {
        const existing = await db.orm.public.Contract.where({id: contractId}).first();
        if (!existing || existing.contractType !== "HPP" || existing.personId !== personId)
          return reply.code(404).send({success:false,error:"Matching HPP draft not found"});
        if (existing.status !== "draft") return reply.code(409).send({success:false,error:"Cannot modify non-draft contract"});
        const prior=object(existing.data);
        const priorLegal=cleanHppLegalDoc(prior.hppLegalDoc);
        const currentRevision=typeof prior.hppRevision==='number'?prior.hppRevision:1;
        if(body?.expectedRevision!==undefined && body.expectedRevision!==currentRevision)
          return reply.code(409).send({success:false,error:'Draft changed in another window. Reload to avoid overwriting.'});
        revisions=Array.isArray(prior.hppRevisions)?prior.hppRevisions.slice(-29) as typeof revisions:[];
        if(prior.documentHash!==hash){
          revisions.push({revision:currentRevision,createdAt:new Date().toISOString(),hpp:prior.hpp,legalDoc:priorLegal,documentHash:String(prior.documentHash||'')});
          revision=currentRevision+1;
        }else revision=currentRevision;
        signatures = existingSignatureSet(prior.hppSignatures);
        if (!signaturesMatchData(hpp,signatures,legalDoc))
          return reply.code(409).send({success:false,error:"Signed draft cannot be edited. Clear captured signatures first."});
      }
      const data = {kind:"HPP", schemaVersion:"0.8.3", hpp, hppLegalDoc:legalDoc, hppRevision:revision, hppRevisions:revisions, hppSignatures:signatures, documentHash:hash,
        renderedHtml:renderHppWithSignatures(hpp,signatures,legalDoc), reviewRequired: true, warnings: checked.warnings,
        generatedAt: new Date().toISOString()};
      if (contractId) {
        await db.orm.public.Contract.where({id: contractId}).update({data: JSON.parse(JSON.stringify(data))});
        return { success: true, id: contractId, status: "draft", documentHash:hash, revision, warnings: checked.warnings };
      }
      const contract = await db.orm.public.Contract.create({workspaceId: legacyWorkspaceId(), personId, scanId:null, contractType:"HPP",
        status:"draft", templateCode:"HPP_CZ_2026", templateVersion:HPP_TEMPLATE_VERSION,
        data: JSON.parse(JSON.stringify(data)), outputFilePath:null });
      return reply.code(201).send({success:true,id:contract.id,status:"draft",documentHash:hash,revision,warnings:checked.warnings});
    } catch (err) {
      request.log.error(err);
      return reply.code(500).send({success:false,error:"Failed to save HPP draft"});
    }
  });

  app.post<{Params:{id:string}}>("/api/hpp-contracts/:id/signature", async (request, reply) => {
    try {
      const body = request.body as {role?:unknown;image?:unknown;signedBy?:unknown;documentHash?:unknown} | null;
      if (body?.role!=="employee" && body?.role!=="employer") return reply.code(400).send({success:false,error:"Invalid signer role"});
      if (typeof body?.signedBy!=="string" || body.signedBy.trim().length<2 || body.signedBy.length>180) return reply.code(400).send({success:false,error:"Signer name required"});
      let image: string;
      try {image = validateSignatureImage(body?.image);} catch(err) {return reply.code(400).send({success:false,error:(err as Error).message});}
      const contract = await db.orm.public.Contract.where({id:request.params.id}).first();
      if (!contract || contract.contractType!=="HPP") return reply.code(404).send({success:false,error:"HPP not found"});
      if (contract.status!=="draft") return reply.code(409).send({success:false,error:"Only draft can collect graphic signatures"});
      if (isPersonTrashed(contract.personId) || isPersonCascadePurging(contract.personId)) return reply.code(409).send({success:false,error:"Person unavailable"});
      const previous = object(contract.data);
      const hpp = normalizeHpp(previous.hpp);
      if (validateHpp(hpp).errors.length) return reply.code(422).send({success:false,error:"Contract data not complete"});
      const hash = hppFingerprint(hpp,previous.hppLegalDoc);
      if (body.documentHash!==hash) return reply.code(409).send({success:false,error:"Contract changed: reload and check again"});
      const signatures = {...existingSignatureSet(previous.hppSignatures), [body.role]: {
        image, signedBy:body.signedBy.trim(), recordedAt:new Date().toISOString(), documentHash:hash,
      }};
      await db.orm.public.Contract.where({id:contract.id}).update({data:{...previous,hppSignatures:signatures,renderedHtml:renderHppWithSignatures(hpp,signatures,previous.hppLegalDoc)}});
      return {success:true,signatures,documentHash:hash,status:"draft",warning:"Graphic signature stored with draft; signer's identity is not verified"};
    } catch(err) {request.log.error(err);return reply.code(500).send({success:false,error:"Signature capture failed"});}
  });

  app.delete<{Params:{id:string}}>("/api/hpp-contracts/:id/signatures",async(request,reply)=>{
    const contract = await db.orm.public.Contract.where({id:request.params.id}).first();
    if(!contract||contract.contractType!=="HPP") return reply.code(404).send({success:false,error:"HPP draft not found"});
    if(contract.status!=="draft") return reply.code(409).send({success:false,error:"Contract is not editable"});
    const previous = object(contract.data);
    const hpp = normalizeHpp(previous.hpp);
    await db.orm.public.Contract.where({id:contract.id}).update({data:{...previous,hppSignatures:{},renderedHtml:renderHppWithSignatures(hpp,{},previous.hppLegalDoc)}});
    return {success:true};
  });
}
