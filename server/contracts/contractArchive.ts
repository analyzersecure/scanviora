/**
 * DOC SCAN / Contract Archive V1
 * Read-only archive listing, unsigned PDF snapshot and pending-signature status.
 * Registers standalone Fastify routes without changing OCR, scans or Google Drive.
 * PDF uses local Windows TrueType fonts to preserve Czech diacritics and Cyrillic.
 */
import type { FastifyInstance } from "fastify";
import PDFDocument from "pdfkit";
import path from "node:path";
import { existsSync } from "node:fs";
import { access, mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { db } from "../../src/prisma/db";
import { isPersonTrashed } from "../trash/personTrash";

type ContractRecord = {
  id: string;
  personId: string;
  scanId: string | null;
  contractType: string;
  status: string;
  data: unknown;
  outputFilePath: string | null;
  createdAt: unknown;
  updatedAt: unknown;
};

type PersonRecord = {
  id: string;
  firstName: string;
  lastName: string;
  birthDate: unknown;
  nationality: string | null;
};

const VALID_ID = /^[a-zA-Z0-9_-]{1,128}$/;


function asText(input: unknown, fallback = "—", limit = 160): string {
  if (typeof input !== "string" && typeof input !== "number") return fallback;
  const value = String(input).replace(/[\u0000-\u001f\u007f]/g, " ").trim();
  return value ? value.slice(0, limit) : fallback;
}

function dateText(input: unknown): string {
  if (!input) return "—";
  const value = String(input);
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  return match ? `${match[3]}.${match[2]}.${match[1]}` : asText(input, "—", 24);
}

function chooseFonts(): { normal: string; bold: string } {
  const folder = process.env.WINDIR
    ? path.join(process.env.WINDIR, "Fonts")
    : "C:\\Windows\\Fonts";
  const options = [
    { normal: process.env.DOC_SCAN_PDF_FONT, bold: process.env.DOC_SCAN_PDF_FONT_BOLD },
    { normal: path.join(folder, "arial.ttf"), bold: path.join(folder, "arialbd.ttf") },
    { normal: path.join(folder, "segoeui.ttf"), bold: path.join(folder, "segoeuib.ttf") },
    { normal: path.join(folder, "tahoma.ttf"), bold: path.join(folder, "tahomabd.ttf") },
  ];
  for (const candidate of options) {
    if (candidate.normal && existsSync(candidate.normal)) {
      return {
        normal: candidate.normal,
        bold: candidate.bold && existsSync(candidate.bold) ? candidate.bold : candidate.normal,
      };
    }
  }
  throw new Error(
    "Unicode font unavailable: set DOC_SCAN_PDF_FONT to the path of a local Unicode TTF font."
  );
}

function asObject(input: unknown): Record<string, unknown> {
  return input && typeof input === "object" && !Array.isArray(input)
    ? (input as Record<string, unknown>) : {};
}

async function renderUnsignedPdf(contract: ContractRecord, person: PersonRecord): Promise<Buffer> {
  const fonts = chooseFonts();
  const data = asObject(contract.data);
  const isDpp = contract.contractType === "DPP";
  const code = isDpp ? "DPP" : "DPČ";
  const docName = isDpp ? "Dohoda o provedení práce" : "Dohoda o pracovní činnosti";
  const firstName = asText(data.firstName ?? person.firstName);
  const lastName = asText(data.lastName ?? person.lastName);
  const fullName = `${firstName} ${lastName}`;
  const document = new PDFDocument({ size: "A4", margin: 46, autoFirstPage: true, compress: true,
    info: { Title: `${code} — pracovní náhled`, Author: "Scanviora AI", Subject: "Unsigned draft" } });
  document.registerFont("regular", fonts.normal);
  document.registerFont("bold", fonts.bold);
  const chunks: Buffer[] = [];
  const pdfReady = new Promise<Buffer>((resolve, reject) => {
    document.on("data", (chunk: Buffer) => chunks.push(chunk));
    document.on("error", reject);
    document.on("end", () => resolve(Buffer.concat(chunks)));
  });
  const pageWidth = document.page.width;
  const left = 48;
  const right = pageWidth - 48;
  const contentWidth = right - left;
  const ink = "#1f2937";
  const quiet = "#64748b";
  const line = "#d7dee8";

  document.font("bold").fontSize(12).fillColor(ink).text("Scanviora AI", left, 44);
  document.font("bold").fontSize(10).fillColor(quiet).text(code, right - 45, 45, { width: 45, align: "right" });
  document.moveTo(left, 70).lineTo(right, 70).lineWidth(0.8).strokeColor(line).stroke();
  document.font("bold").fillColor(quiet).fontSize(9).text("PRACOVNÍ DOKUMENT • NEPODEPSÁNO", left, 103, { width: contentWidth, align: "center" });
  document.font("bold").fillColor(ink).fontSize(20).text(docName, left, 123, { width: contentWidth, align: "center" });
  document.font("regular").fillColor(quiet).fontSize(9).text("Pracovní náhled dokumentu před podpisem", left, 156, { width: contentWidth, align: "center" });

  function section(title: string, y: number) {
    document.font("bold").fillColor(ink).fontSize(11).text(title, left, y);
    document.moveTo(left, y + 18).lineTo(right, y + 18).strokeColor(line).lineWidth(0.6).stroke();
  }
  function field(label: string, value: unknown, x: number, y: number, width: number) {
    document.font("regular").fillColor(quiet).fontSize(8).text(label, x, y, { width, lineBreak: false });
    document.font("bold").fillColor(ink).fontSize(10)
      .text(asText(value), x, y + 13, { width, height: 27, ellipsis: true });
  }
  section("Údaje pracovníka", 199);
  const colW = (contentWidth - 30) / 2;
  const x1 = left;
  const x2 = left + colW + 30;
  const rows: Array<[[string, unknown], [string, unknown]]> = [
    [["Jméno", firstName], ["Příjmení", lastName]],
    [["Datum narození", dateText(data.birthDate ?? person.birthDate)], ["Státní příslušnost", data.nationality ?? person.nationality]],
    [["Číslo dokladu", data.documentNumber], ["Typ dokladu", data.documentType ?? "passport"]],
    [["Datum vydání", dateText(data.issueDate)], ["Vydávající země", data.issuingCountry]],
    [["Platnost dokladu", dateText(data.validUntil)], ["", ""]],
  ];
  rows.forEach((row, index) => {
    const y = 232 + index * 42;
    field(row[0][0], row[0][1], x1, y, colW);
    if (row[1][0]) field(row[1][0], row[1][1], x2, y, colW);
  });
  section("Identifikace v systému", 452);
  field("Person ID", contract.personId, x1, 478, colW);
  field("Scan ID", contract.scanId, x2, 478, colW);

  const clauses = [
    "Tento dokument představuje pracovní náhled vytvořený systémem Scanviora AI.",
    "Osobní údaje byly převzaty z potvrzených údajů pracovníka.",
    isDpp
      ? "Zaměstnanec vykonává práci na základě dohody o provedení práce."
      : "Zaměstnanec vykonává práci na základě dohody o pracovní činnosti.",
    isDpp
      ? "Konkrétní pracovní podmínky, rozsah práce, odměna a další ustanovení budou doplněny podle finálního firemního vzoru."
      : "Konkrétní pracovní podmínky, pracovní doba, odměna a další ustanovení budou doplněny podle finálního firemního vzoru.",
  ];
  let y = 536;
  for (const clause of clauses) {
    document.font("regular").fillColor(ink).fontSize(9.5);
    const height = document.heightOfString(clause, { width: contentWidth, lineGap: 2 });
    document.text(clause, left, y, { width: contentWidth, lineGap: 2 });
    y += height + 12;
  }
  const signatureY = Math.max(692, y + 19);
  document.moveTo(x1, signatureY).lineTo(x1 + colW, signatureY).strokeColor("#374151").lineWidth(0.6).stroke();
  document.moveTo(x2, signatureY).lineTo(x2 + colW, signatureY).stroke();
  document.font("bold").fillColor(ink).fontSize(8.5).text("Zaměstnavatel", x1, signatureY + 8, { width: colW, align: "center" });
  document.text(fullName, x2, signatureY + 8, { width: colW, align: "center", height: 23, ellipsis: true });
  document.font("regular").fillColor(quiet).fontSize(7.5).text("Podpis", x1, signatureY + 22, { width: colW, align: "center" });
  document.text("Podpis pracovníka", x2, signatureY + 22, { width: colW, align: "center" });
  document.moveTo(left, 781).lineTo(right, 781).strokeColor(line).stroke();
  document.font("regular").fillColor(quiet).fontSize(7.5)
    .text("Scanviora AI • PRACOVNÍ NÁHLED • NEPODEPSÁNO", left, 793, { width: contentWidth - 45 });
  document.font("bold").fillColor(quiet).text(code, right - 45, 793, { width: 45, align: "right" });
  document.end();
  return pdfReady;
}

/**
 * Prisma ORM temporal timestamps are Temporal.Instant / Temporal.PlainDateTime,
 * not JS Date. `new Date(temporalValue)` calls Temporal.valueOf() and throws.
 * Read an explicit epoch value or parse the ISO string instead.
 */
function contractTimeMs(value: unknown): number {
  if (value == null) return 0;
  if (typeof value === "number") return Number.isFinite(value) ? value : 0;
  if (value instanceof Date) return Number.isFinite(value.getTime()) ? value.getTime() : 0;
  if (typeof value === "object" && "epochMilliseconds" in value) {
    const epoch = (value as { epochMilliseconds: unknown }).epochMilliseconds;
    if (typeof epoch === "number" && Number.isFinite(epoch)) return epoch;
  }
  const parsed = Date.parse(String(value));
  return Number.isFinite(parsed) ? parsed : 0;
}

export function registerContractArchiveRoutes(app: FastifyInstance, storageRoot: string) {
  const archiveRoot = path.join(storageRoot, "contracts");
  function contractFile(id: string): string {
    return path.join(archiveRoot, id, "contract.pdf");
  }
  function checkOrigin(origin: string | undefined): boolean {
    if (!origin) return true; // desktop CLI clients; browser cross-origin requests must match
    const configured = (process.env.GOOGLE_DRIVE_FRONTEND_URL ?? "http://127.0.0.1:5173").replace(/\/$/, "");
    return [configured, "http://127.0.0.1:5173", "http://localhost:5173"].includes(origin);
  }
  function readId(request: { params: unknown }): string | null {
    const params = request.params as { contractId?: unknown };
    const id = params.contractId;
    return typeof id === "string" && VALID_ID.test(id) ? id : null;
  }
  const setPrivateHeaders = (reply: { header(name: string, value: string): unknown }) => {
    reply.header("Cache-Control", "private, no-store, max-age=0");
    reply.header("X-Content-Type-Options", "nosniff");
  };

  async function pdfSnapshot(contract: ContractRecord): Promise<string> {
    const person = await db.orm.public.Person.where({ id: contract.personId }).first();
    if (!person) throw new Error("Person linked to contract no longer exists.");
    const buffer = await renderUnsignedPdf(contract, person);
    const destination = contractFile(contract.id);
    await mkdir(path.dirname(destination), { recursive: true });
    const temp = path.join(path.dirname(destination), `${randomUUID()}.tmp`);
    try {
      await writeFile(temp, buffer, { flag: "wx" });
      await rename(temp, destination);
    } finally {
      await rm(temp, { force: true }).catch(() => undefined);
    }
    return destination;
  }

  app.get("/api/contracts/archive", async (_request, reply) => {
    setPrivateHeaders(reply);
    try {
      const all = await db.orm.public.Contract.all();
      // Only actionable drafts belong in the active queue; signed/archived
      // history remains intact in PostgreSQL and in each person's record.
      const normalizeType = (type: string) =>
        type.trim().toUpperCase().replace(/^DPC$/, "DPČ");
      const keyOf = (item: typeof all[number]) =>
        `${item.personId}::${normalizeType(item.contractType)}::${String(item.templateCode ?? item.contractType).toUpperCase().replace(/^DPC$/, "DPČ")}::${item.templateVersion ?? "1"}`;
      const groups = new Map<string, typeof all>();
      for (const item of all) {
        if (isPersonTrashed(item.personId)) continue;
        const key = keyOf(item);
        const group = groups.get(key) ?? [];
        group.push(item);
        groups.set(key, group);
      }
      const counts = new Map<string, number>();
      const contracts = [...groups].flatMap(([, items]) => {
        // A newer archived document closes a type's prior unsigned cycle.
        // Otherwise 16 legacy draft duplicates would reappear after archiving.
        const lastArchived = items.filter((x) => x.status === "archived")
          .sort((a, b) =>
            contractTimeMs(b.updatedAt) - contractTimeMs(a.updatedAt)
          )[0];
        const active = items.filter((x) =>
          ["draft", "generated", "pending_signature"].includes(x.status)
        ).sort((a, b) =>
          Number(b.status === "pending_signature") - Number(a.status === "pending_signature") ||
          contractTimeMs(b.updatedAt) - contractTimeMs(a.updatedAt)
        );
        if (!active.length) return [];
        if (lastArchived && active.every((x) =>
          contractTimeMs(x.updatedAt) <=
          contractTimeMs(lastArchived.updatedAt)
        )) return [];
        // Ignore historical drafts from before the last archive, if any.
        const current = lastArchived
          ? active.filter((x) => contractTimeMs(x.updatedAt) >
              contractTimeMs(lastArchived.updatedAt))
          : active;
        if (!current.length) return [];
        counts.set(current[0].id, Math.max(0, items.length - 1));
        return [current[0]];
      }).sort((a, b) =>
        contractTimeMs(b.updatedAt) - contractTimeMs(a.updatedAt)
      );
      const personIds = Array.from(new Set(contracts.map(c => c.personId)));
      const personPairs = await Promise.all(personIds.map(async id =>
        [id, await db.orm.public.Person.where({ id }).first()] as const
      ));
      const persons = new Map(personPairs);
      const records = await Promise.all(contracts.map(async contract => {
        const person = persons.get(contract.personId);
        let hasPdf = false;
        if (contract.outputFilePath) {
          hasPdf = await access(contractFile(contract.id)).then(() => true, () => false);
        }
        return {
          id: contract.id,
          personId: contract.personId,
          personName: person ? `${person.firstName} ${person.lastName}`.trim() : "Unknown person",
          contractType: contract.contractType,
          remoteSigning: contract.templateCode === "DOCSCAN_REMOTE_V1",
          status: contract.status,
          pdfAvailable: hasPdf,
          olderVersions: counts.get(contract.id) ?? 0,
          createdAt: String(contract.createdAt),
          updatedAt: String(contract.updatedAt),
        };
      }));
      return { success: true, records, count: records.length };
    } catch (error) {
      app.log.error({ err: error }, "Contract archive listing failed");
      return reply.code(500).send({ success: false, error: "Could not list saved contracts." });
    }
  });

  app.post("/api/contracts/:contractId/prepare-pdf", async (request, reply) => {
    setPrivateHeaders(reply);
    if (!checkOrigin(request.headers.origin)) return reply.code(403).send({ success: false, error: "Unexpected frontend origin." });
    const id = readId(request);
    if (!id) return reply.code(400).send({ success: false, error: "Invalid contract ID." });
    try {
      const contract = await db.orm.public.Contract.where({ id }).first();
      if (!contract) return reply.code(404).send({ success: false, error: "Contract not found." });
      if (isPersonTrashed(contract.personId)) return reply.code(410).send({ success: false, error: "Клиент находится в корзине" });
      const filepath = await pdfSnapshot(contract);
      await db.orm.public.Contract.where({ id }).update({ outputFilePath: filepath });
      return { success: true, pdfUrl: `/api/contracts/${encodeURIComponent(id)}/pdf`, contractId: id };
    } catch (error) {
      app.log.error({ err: error }, "Contract PDF creation failed");
      return reply.code(500).send({ success: false, error: "Could not generate PDF. Verify the Unicode font and backend installation." });
    }
  });

  app.post("/api/contracts/:contractId/save-for-later", async (request, reply) => {
    setPrivateHeaders(reply);
    if (!checkOrigin(request.headers.origin)) return reply.code(403).send({ success: false, error: "Unexpected frontend origin." });
    const id = readId(request);
    if (!id) return reply.code(400).send({ success: false, error: "Invalid contract ID." });
    try {
      const contract = await db.orm.public.Contract.where({ id }).first();
      if (!contract) return reply.code(404).send({ success: false, error: "Contract not found." });
      if (isPersonTrashed(contract.personId)) return reply.code(410).send({ success: false, error: "Клиент находится в корзине" });
      if (!new Set(["draft", "generated", "pending_signature"]).has(contract.status)) {
        return reply.code(409).send({ success: false, error: "Only unsigned drafts can be saved for later." });
      }
      if (isPersonTrashed(contract.personId)) return reply.code(410).send({ success: false, error: "Клиент находится в корзине" });
      const filepath = await pdfSnapshot(contract);
      const updated = await db.orm.public.Contract.where({ id }).update({
        status: "pending_signature", outputFilePath: filepath,
      });
      if (!updated) return reply.code(404).send({ success: false, error: "Contract not found." });
      return {
        success: true, contract: { id, status: "pending_signature", pdfAvailable: true },
        pdfUrl: `/api/contracts/${encodeURIComponent(id)}/pdf`,
      };
    } catch (error) {
      app.log.error({ err: error }, "Saving pending contract failed");
      return reply.code(500).send({ success: false, error: "Could not save the unsigned contract." });
    }
  });

  app.get("/api/contracts/:contractId/pdf", async (request, reply) => {
    setPrivateHeaders(reply);
    const id = readId(request);
    if (!id) return reply.code(400).send({ success: false, error: "Invalid contract ID." });
    try {
      const contract = await db.orm.public.Contract.where({ id }).first();
      if (!contract || !contract.outputFilePath) {
        return reply.code(404).send({ success: false, error: "PDF not generated yet." });
      }
      if (isPersonTrashed(contract.personId)) return reply.code(410).send({ success: false, error: "Клиент находится в корзине" });
      const file = await readFile(contractFile(id)); // controlled path, not DB-supplied path
      const typeCode = contract.contractType === "DPP" ? "DPP" : "DPC";
      reply.header("Content-Type", "application/pdf");
      reply.header("Content-Disposition", `attachment; filename="DOCSCAN_${typeCode}_${id}.pdf"`);
      reply.header("Content-Length", String(file.byteLength));
      return reply.send(file);
    } catch (error) {
      app.log.error({ err: error }, "Contract PDF retrieval failed");
      return reply.code(404).send({ success: false, error: "Local PDF is not available." });
    }
  });
}
