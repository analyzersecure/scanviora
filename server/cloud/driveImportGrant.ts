import { createHash, createHmac, timingSafeEqual } from "node:crypto";

const MAX_TTL_MS = 10 * 60 * 1000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const FILE_ID = /^[a-zA-Z0-9_-]{1,256}$/;

type GrantPayload = {
  v: 1;
  w: string;
  f: string;
  h: string;
  e: number;
};

export type DriveImportGrantInput = {
  secret: string;
  workspaceId: string;
  fileId: string;
  bytes: Buffer;
  now?: number;
  ttlMs?: number;
};

function signature(payload: string, secret: string): string {
  return createHmac("sha256", secret).update(payload).digest("base64url");
}

export function sha256Hex(bytes: Buffer): string {
  return createHash("sha256").update(bytes).digest("hex");
}

/** Bind a Drive-origin image to one workspace, one file ID and exact bytes. */
export function createDriveImportGrant(input: DriveImportGrantInput): string {
  if (!input.secret || input.secret.length < 32
      || !UUID.test(input.workspaceId)
      || !FILE_ID.test(input.fileId)) {
    throw new Error("INVALID_DRIVE_IMPORT_GRANT_INPUT");
  }
  const now = input.now ?? Date.now();
  const ttlMs = Math.max(1_000, Math.min(input.ttlMs ?? MAX_TTL_MS, MAX_TTL_MS));
  const payload: GrantPayload = {
    v: 1,
    w: input.workspaceId,
    f: input.fileId,
    h: sha256Hex(input.bytes),
    e: now + ttlMs,
  };
  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  return `${encoded}.${signature(encoded, input.secret)}`;
}

export function verifyDriveImportGrant(input: {
  token: unknown;
  secret: string;
  workspaceId: string;
  bytes: Buffer;
  now?: number;
}): { valid: boolean; fileId?: string } {
  if (typeof input.token !== "string" || input.token.length < 40 || input.token.length > 2_048
      || !input.secret) {
    return { valid: false };
  }
  const separator = input.token.lastIndexOf(".");
  if (separator < 1) return { valid: false };
  const encoded = input.token.slice(0, separator);
  const supplied = input.token.slice(separator + 1);
  const expected = signature(encoded, input.secret);
  const left = Buffer.from(supplied, "utf8");
  const right = Buffer.from(expected, "utf8");
  if (left.length !== right.length || !timingSafeEqual(left, right)) {
    return { valid: false };
  }
  let payload: GrantPayload;
  try {
    payload = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")) as GrantPayload;
  } catch {
    return { valid: false };
  }
  const now = input.now ?? Date.now();
  if (payload.v !== 1
      || payload.w !== input.workspaceId
      || !UUID.test(payload.w)
      || !FILE_ID.test(payload.f)
      || !/^[0-9a-f]{64}$/.test(payload.h)
      || !Number.isSafeInteger(payload.e)
      || payload.e <= now
      || payload.e > now + MAX_TTL_MS
      || payload.h !== sha256Hex(input.bytes)) {
    return { valid: false };
  }
  return { valid: true, fileId: payload.f };
}
