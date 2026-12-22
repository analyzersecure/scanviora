/**
 * DOC SCAN Dual Edit V2.
 * Contract override changes only Contract.data, never Person / PersonDocument / Scan.
 * Canonical correction changes Person + one linked PersonDocument + selected Scan,
 * and intentionally does not rewrite any existing contract snapshots or signed PDFs.
 */
import type { FastifyInstance } from "fastify";
import { db } from "../../src/prisma/db";
import { Temporal } from "temporal-polyfill";

const ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;
const EDITABLE = new Set(["draft", "generated", "pending_signature"]);
const LIMITS = { firstName: 120, lastName: 120, birthDate: 10, sex: 40,
  nationality: 64, documentType: 64, documentNumber: 120, issueDate: 10,
  validUntil: 10, issuingCountry: 64, mrz: 1200 } as const;
type FieldName = keyof typeof LIMITS;
type Fields = Record<FieldName, string>;
const FIELDS = Object.keys(LIMITS) as FieldName[];

const obj = (x: unknown): Record<string, unknown> =>
  x && typeof x === "object" && !Array.isArray(x) ? x as Record<string, unknown> : {};
const str = (x: unknown) => x == null ? "" : String(x);
function choose(...xs: unknown[]): string {
  for (const x of xs) if (x !== null && x !== undefined && x !== "") return str(x);
  return "";
}
function idFrom(input: unknown): string | null {
  return typeof input === "string" && ID_RE.test(input) ? input : null;
}
function readFields(input: unknown): Fields {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("Invalid fields.");
  const raw = input as Record<string, unknown>;
  const fields = {} as Fields;
  for (const field of FIELDS) {
    const value = raw[field];
    if (typeof value !== "string" || value.trim().length > LIMITS[field]) {
      throw new Error(`Invalid value: ${field}`);
    }
    fields[field] = value.trim();
  }
  if (!fields.firstName || !fields.lastName) throw new Error("Name and surname are required.");
  for (const field of ["birthDate", "issueDate", "validUntil"] as const) {
    if (fields[field]) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(fields[field])) throw new Error(`Invalid date: ${field}`);
      try { Temporal.PlainDate.from(fields[field]); }
      catch { throw new Error(`Invalid date: ${field}`); }
    }
  }
  return fields;
}
const plainDate = (s: string) => s ? Temporal.PlainDate.from(s) : null;
const privateReply = (reply: { header(name: string, value: string): unknown }) => {
  reply.header("Cache-Control", "private, no-store, max-age=0");
  reply.header("X-Content-Type-Options", "nosniff");
};
function authorizedOrigin(origin: string | undefined) {
  // Mutating requests from the WEB UI must have an explicitly allowed origin.
  const configured = (process.env.GOOGLE_DRIVE_FRONTEND_URL || "http://127.0.0.1:5173").replace(/\/$/, "");
  return Boolean(origin && [configured, "http://127.0.0.1:5173", "http://localhost:5173"].includes(origin));
}
function fieldsFrom(person: any, doc: any, scan: any, snapshot: Record<string, unknown>, contractFirst: boolean): Fields {
  const extracted = obj(scan?.extractedData);
  const source: Fields = {
    firstName: choose(person?.firstName, extracted.firstName),
    lastName: choose(person?.lastName, extracted.lastName),
    birthDate: choose(person?.birthDate, extracted.birthDate),
    sex: choose(person?.sex, extracted.sex),
    nationality: choose(person?.nationality, extracted.nationality),
    documentType: choose(doc?.documentType, extracted.documentType, "passport"),
    documentNumber: choose(doc?.documentNumber, extracted.documentNumber),
    issueDate: choose(doc?.issueDate, extracted.issueDate),
    validUntil: choose(doc?.validUntil, extracted.validUntil),
    issuingCountry: choose(doc?.issuingCountry, extracted.issuingCountry),
    mrz: choose(doc?.mrz, extracted.mrz),
  };
  if (!contractFirst) return source;
  return Object.fromEntries(FIELDS.map((f) => [f, choose(snapshot[f], source[f])])) as Fields;
}

export function registerSavedDocumentEditorRoutes(app: FastifyInstance): void {
  // Read fields for one contract. Snapshot values take precedence over canonical data.
  app.get("/api/contracts/:contractId/edit-context", async (request, reply) => {
    privateReply(reply);
    const contractId = idFrom((request.params as { contractId?: unknown }).contractId);
    if (!contractId) return reply.code(400).send({ success: false, error: "Invalid contract ID." });
    try {
      const contract = await db.orm.public.Contract.where({ id: contractId }).first();
      if (!contract) return reply.code(404).send({ success: false, error: "Contract not found." });
      const person = await db.orm.public.Person.where({ id: contract.personId }).first();
      if (!person) return reply.code(404).send({ success: false, error: "Person not found." });
      const scan = contract.scanId ? await db.orm.public.Scan.where({ id: contract.scanId }).first() : null;
      if (scan && scan.personId !== person.id) return reply.code(409).send({ success: false, error: "Scan belongs to another person." });
      const doc = scan?.personDocumentId ? await db.orm.public.PersonDocument.where({ id: scan.personDocumentId }).first() : null;
      if (doc && doc.personId !== person.id) return reply.code(409).send({ success: false, error: "Document belongs to another person." });
      return { success: true, mode: "contract", contractId, contractType: contract.contractType,
        status: contract.status, editable: EDITABLE.has(contract.status), personId: person.id,
        scanId: scan?.id ?? null, originalFileName: scan?.originalFileName ?? null,
        imageUrl: scan ? `/api/scans/${encodeURIComponent(scan.id)}/image` : null,
        fields: fieldsFrom(person, doc, scan, obj(contract.data), true) };
    } catch (error) {
      request.log.error({ err: error }, "Contract edit context failed");
      return reply.code(500).send({ success: false, error: "Could not load saved contract." });
    }
  });

  // ONLY this contract snapshot: never write Person, document or scan.
  app.patch("/api/contracts/:contractId/personal-details", async (request, reply) => {
    privateReply(reply);
    if (!authorizedOrigin(request.headers.origin)) return reply.code(403).send({ success: false, error: "Unexpected frontend origin." });
    const contractId = idFrom((request.params as { contractId?: unknown }).contractId);
    if (!contractId) return reply.code(400).send({ success: false, error: "Invalid contract ID." });
    let fields: Fields;
    try { fields = readFields((request.body as { fields?: unknown } | null)?.fields); }
    catch (error) { return reply.code(400).send({ success: false, error: (error as Error).message }); }
    try {
      const contract = await db.orm.public.Contract.where({ id: contractId }).first();
      if (!contract) return reply.code(404).send({ success: false, error: "Contract not found." });
      if (!EDITABLE.has(contract.status)) return reply.code(409).send({ success: false, error: "Closed contract cannot be edited." });
      await db.orm.public.Contract.where({ id: contractId }).update({
        data: { ...obj(contract.data), ...fields,
          localOverrideAt: new Date().toISOString(), localOverrideScope: "contract_only" },
        status: "draft", outputFilePath: null,
      });
      return { success: true, mode: "contract", contractId, status: "draft",
        personId: contract.personId, scanId: contract.scanId, pdfNeedsRegeneration: true,
        globalPersonUnchanged: true, siblingContractsUnchanged: true };
    } catch (error) {
      request.log.error({ err: error }, "Contract-only override failed");
      return reply.code(500).send({ success: false, error: "Could not save changes to this contract." });
    }
  });

  // Canonical source correction accessed from a person/scan, independent of any contract.
  app.get("/api/person/:personId/scans/:scanId/edit-context", async (request, reply) => {
    privateReply(reply);
    const params = request.params as { personId?: unknown; scanId?: unknown };
    const personId = idFrom(params.personId);
    const scanId = idFrom(params.scanId);
    if (!personId || !scanId) return reply.code(400).send({ success: false, error: "Invalid person or scan ID." });
    try {
      const person = await db.orm.public.Person.where({ id: personId }).first();
      const scan = await db.orm.public.Scan.where({ id: scanId }).first();
      if (!person || !scan || scan.personId !== person.id) return reply.code(404).send({ success: false, error: "Linked person and scan not found." });
      const doc = scan.personDocumentId ? await db.orm.public.PersonDocument.where({ id: scan.personDocumentId }).first() : null;
      if (doc && doc.personId !== person.id) return reply.code(409).send({ success: false, error: "Document belongs to another person." });
      return { success: true, mode: "global", contractId: null, contractType: null,
        status: "source_record", editable: true, personId, scanId,
        originalFileName: scan.originalFileName,
        imageUrl: `/api/scans/${encodeURIComponent(scanId)}/image`,
        fields: fieldsFrom(person, doc, scan, {}, false) };
    } catch (error) {
      request.log.error({ err: error }, "Canonical edit context failed");
      return reply.code(500).send({ success: false, error: "Could not load canonical scanned document." });
    }
  });

  app.patch("/api/person/:personId/scans/:scanId/corrected-fields", async (request, reply) => {
    privateReply(reply);
    if (!authorizedOrigin(request.headers.origin)) return reply.code(403).send({ success: false, error: "Unexpected frontend origin." });
    const params = request.params as { personId?: unknown; scanId?: unknown };
    const personId = idFrom(params.personId); const scanId = idFrom(params.scanId);
    if (!personId || !scanId) return reply.code(400).send({ success: false, error: "Invalid person or scan ID." });
    let fields: Fields;
    try { fields = readFields((request.body as { fields?: unknown } | null)?.fields); }
    catch (error) { return reply.code(400).send({ success: false, error: (error as Error).message }); }
    try {
      const result = await db.transaction(async (tx) => {
        const person = await tx.orm.public.Person.where({ id: personId }).first();
        const scan = await tx.orm.public.Scan.where({ id: scanId }).first();
        if (!person || !scan || scan.personId !== person.id) return { code: 404, error: "Linked person/scan not found." };
        const doc = scan.personDocumentId ? await tx.orm.public.PersonDocument.where({ id: scan.personDocumentId }).first() : null;
        if (doc && doc.personId !== person.id) return { code: 409, error: "Document belongs to another person." };
        if (doc && (!fields.documentType || !fields.documentNumber)) return { code: 400, error: "Document type and number are required." };
        await tx.orm.public.Person.where({ id: personId }).update({
          firstName: fields.firstName, lastName: fields.lastName,
          birthDate: plainDate(fields.birthDate), sex: fields.sex || null,
          nationality: fields.nationality || null,
        });
        if (doc) await tx.orm.public.PersonDocument.where({ id: doc.id }).update({
          documentType: fields.documentType, documentNumber: fields.documentNumber,
          issuingCountry: fields.issuingCountry || null,
          issueDate: plainDate(fields.issueDate), validUntil: plainDate(fields.validUntil),
          mrz: fields.mrz || null,
        });
        await tx.orm.public.Scan.where({ id: scanId }).update({
          extractedData: { ...obj(scan.extractedData), ...fields,
            manualCorrectedAt: new Date().toISOString(), manualCorrectionSource: "person_scan_global" },
        });
        return { code: 200 };
      });
      if (result.code !== 200) return reply.code(result.code).send({ success: false, error: result.error });
      return { success: true, mode: "global", personId, scanId,
        sourceUpdated: true, historicalContractsUnchanged: true,
        originalImageAndRawOcrPreserved: true };
    } catch (error) {
      request.log.error({ err: error }, "Global correction failed");
      const message = error instanceof Error ? error.message : "";
      return reply.code(/unique|duplicate|constraint/i.test(message) ? 409 : 500).send({ success: false,
        error: /unique|duplicate|constraint/i.test(message) ? "Another document already has these identity values." : "Could not save source correction." });
    }
  });
}
