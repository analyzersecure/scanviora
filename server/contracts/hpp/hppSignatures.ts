import { createHash } from "node:crypto";
import { normalizeHpp, type HppContractData } from "./hppSchema";
import { cleanHppLegalDoc, renderHppLegalHtml } from "./hppLegalEdit";

export type HppSignature = {
  image: string;
  signedBy: string;
  recordedAt: string;
  documentHash: string;
};
export type HppSignatureSet = {
  employer?: HppSignature;
  employee?: HppSignature;
};

export function hppFingerprint(raw: unknown, legalRaw?:unknown): string {
  const normalized=normalizeHpp(raw);
  const legal=cleanHppLegalDoc(legalRaw);
  // Legacy drafts/signatures remain valid when no legal edits exist.
  const clean=Object.keys(legal.overrides).length===0 && legal.extras.length===0;
  const input=clean ? normalized : {hpp:normalized,legal};
  return createHash("sha256").update(JSON.stringify(input)).digest("hex");
}

export function validateSignatureImage(value: unknown): string {
  if (typeof value !== "string" || value.length > 280_000 || !/^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/.test(value)) {
    throw new Error("Signature must be a PNG data URL smaller than 210 KB");
  }
  const bytes = Buffer.from(value.substring("data:image/png;base64,".length), "base64");
  if (bytes.length < 70 || bytes.length > 210_000 || !bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])) || bytes.toString("ascii",12,16)!=="IHDR" || bytes.toString("ascii",bytes.length-8,bytes.length-4)!=="IEND") {
    throw new Error("Invalid signature PNG");
  }
  return value;
}

export function signaturesMatchData(raw: unknown, signatures: HppSignatureSet, legalRaw?:unknown): boolean {
  const hash = hppFingerprint(raw,legalRaw);
  return Object.values(signatures).every(s => !s || s.documentHash === hash);
}

function safeText(v: string) {
  return v.replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c] || c));
}

export function renderHppWithSignatures(raw: HppContractData, signatures: HppSignatureSet, legalRaw?:unknown): string {
  const original = renderHppLegalHtml(raw,legalRaw);
  const signatureBlock = (sig: HppSignature | undefined, label: string) =>
    `<div class="hpp-signed-slot">${sig ? `<img src="${sig.image}" alt="Graphic signature" width="185" height="78"/><small>${safeText(sig.signedBy)} · ${safeText(sig.recordedAt.slice(0,10))}</small>` : `<span class="hpp-sign-line">................................................</span>`}<br>${label}</div>`;
  return original.replace(/<div class="hpp-signatures">[\s\S]*?<\/div>\s*<\/article>/,
    `<div class="hpp-signatures">${signatureBlock(signatures.employer,"Zaměstnavatel")}${signatureBlock(signatures.employee,"Zaměstnanec")}</div></article>`);
}
