import type { FastifyInstance, FastifyRequest } from 'fastify';
import { fromNodeHeaders } from 'better-auth/node';
import { Pool } from 'pg';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, lstat, link, readFile, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { auth } from './auth';
import { hasCheckedPassportMrz, parsePassportMrz } from '../local-ai/documentNormalizer';
import { matchPerson } from '../identity/personMatcher';

const db = new Pool({ connectionString: process.env.DATABASE_URL, options: '-c search_path=auth', max: 4, connectionTimeoutMillis: 5000 });
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'storage');
const MAX_BYTES = 8 * 1024 * 1024;
const TYPES = new Set(['passport', 'national_id', 'residence_permit', 'visa']);

function cleanText(value: unknown, max = 100): string | null {
  if (typeof value !== 'string') return null;
  const result = value.trim().replace(/\s+/g, ' ');
  return result && result.length <= max && !/[\u0000-\u001f\u007f]/.test(result) ? result : null;
}
function optional(value: unknown, max = 100): string | null {
  if (value === '' || value === null || value === undefined) return null;
  return cleanText(value, max);
}
function dateValue(value: unknown): string | null | undefined {
  if (value === '' || value === null || value === undefined) return null;
  if (typeof value !== 'string') return undefined;
  let date = value.trim();
  if (/^\d{2}\/\d{2}\/\d{4}$/.test(date)) {
    const [month, day, year] = date.split('/');
    date = `${year}-${month}-${day}`;
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return undefined;
  const [year, month, day] = date.split('-').map(Number);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  return parsed.getUTCFullYear() === year && parsed.getUTCMonth() === month - 1 && parsed.getUTCDate() === day ? date : undefined;
}
function stableJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`;
  if (value && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, item]) => item !== undefined)
      .sort(([a], [b]) => a.localeCompare(b));
    return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${stableJson(item)}`).join(',')}}`;
  }
  return JSON.stringify(value);
}
function deterministicScanId(workspaceId: string, key: string): string {
  const hash = createHash('sha256').update(`${workspaceId}\0${key}`).digest('hex');
  return `${hash.slice(0, 8)}-${hash.slice(8, 12)}-4${hash.slice(13, 16)}-a${hash.slice(17, 20)}-${hash.slice(20, 32)}`;
}
function trustedOrigin(origin: unknown): boolean {
  if (typeof origin !== 'string') return false;
  return (process.env.SCANVIORA_AUTH_TRUSTED_ORIGINS || 'http://127.0.0.1:5173')
    .split(',').map(value => value.trim()).filter(Boolean).includes(origin);
}
async function principal(request: FastifyRequest): Promise<{ workspaceId: string; role: string } | null> {
  const session = await auth.api.getSession({
    headers: fromNodeHeaders(request.headers),
    query: { disableCookieCache: true },
  });
  if (!session?.session || !session.user?.id) return null;
  if (process.env.SCANVIORA_REQUIRE_EMAIL_VERIFICATION === '1' && session.user.emailVerified !== true) return null;
  const result = await db.query(
    `SELECT wm."workspaceId", wm.role
       FROM auth.workspace_member wm
       JOIN auth.workspace w ON w.id = wm."workspaceId"
      WHERE wm."userId" = $1 LIMIT 2`,
    [session.user.id],
  );
  return result.rowCount === 1 ? result.rows[0] as { workspaceId: string; role: string } : null;
}
async function secureDirectory(directory: string): Promise<void> {
  const relative = path.relative(ROOT, directory);
  if (relative.startsWith('..') || path.isAbsolute(relative)) throw new Error('BAD_STORAGE_PATH');
  let current = ROOT;
  for (const segment of ['', ...relative.split(path.sep).filter(Boolean)]) {
    if (segment) current = path.join(current, segment);
    try { await mkdir(current, { mode: 0o700 }); }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error; }
    const stat = await lstat(current);
    if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error('UNSAFE_STORAGE_PATH');
  }
}
async function sameFileHash(file: string, expected: string): Promise<boolean> {
  try { return createHash('sha256').update(await readFile(file)).digest('hex') === expected; }
  catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false; throw error; }
}
function dateText(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  return typeof value === 'string' ? value.slice(0, 10) : null;
}
function sameName(left: unknown, right: unknown): boolean {
  return typeof left === 'string' && typeof right === 'string' &&
    left.trim().replace(/\s+/g, ' ').toLocaleUpperCase('en-US') ===
    right.trim().replace(/\s+/g, ' ').toLocaleUpperCase('en-US');
}

export function registerScanvioraWorkspaceDocumentConfirmRoutes(app: FastifyInstance): void {
  app.post('/api/workspace/documents/confirm', async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    if (process.env.SCANVIORA_AUTH_PHASE1 !== '1') return reply.code(503).send({ code: 'AUTH_DISABLED' });
    if (!trustedOrigin(request.headers.origin)) return reply.code(403).send({ code: 'ORIGIN_DENIED' });

    let scope: { workspaceId: string; role: string } | null;
    try { scope = await principal(request); }
    catch { return reply.code(503).send({ code: 'WORKSPACE_LOOKUP_UNAVAILABLE' }); }
    if (!scope) return reply.code(401).send({ code: 'UNAUTHENTICATED_OR_NO_WORKSPACE' });
    if (scope.role !== 'owner') return reply.code(403).send({ code: 'FORBIDDEN' });
    if (!request.isMultipart()) return reply.code(415).send({ code: 'MULTIPART_REQUIRED' });

    let payload: Record<string, unknown>;
    let bytes: Buffer;
    let mime: string;
    let ext: string;
    let originalName: string;
    try {
      const part = await request.file({ limits: { files: 1, fileSize: MAX_BYTES, fields: 1, fieldSize: 25000 } });
      if (!part || part.fieldname !== 'document') return reply.code(400).send({ code: 'DOCUMENT_REQUIRED' });
      const raw = (part.fields as Record<string, { type?: string; value?: unknown }>).payload;
      if (!raw || raw.type !== 'field' || typeof raw.value !== 'string') return reply.code(400).send({ code: 'PAYLOAD_REQUIRED' });
      const data: unknown = JSON.parse(raw.value);
      if (!data || typeof data !== 'object' || Array.isArray(data)) return reply.code(400).send({ code: 'BAD_PAYLOAD' });
      payload = data as Record<string, unknown>;
      bytes = await part.toBuffer();
      if (!bytes.length || bytes.length > MAX_BYTES || part.file.truncated) return reply.code(413).send({ code: 'FILE_SIZE_INVALID' });
      const meta = await sharp(bytes, { limitInputPixels: 24_000_000 }).metadata();
      const formats: Record<string, { mime: string; ext: string }> = {
        jpeg: { mime: 'image/jpeg', ext: 'jpg' },
        png: { mime: 'image/png', ext: 'png' },
        webp: { mime: 'image/webp', ext: 'webp' },
      };
      const format = meta.format ? formats[meta.format] : undefined;
      if (!format || format.mime !== part.mimetype) return reply.code(415).send({ code: 'IMAGE_INVALID' });
      mime = format.mime;
      ext = format.ext;
      originalName = path.basename(part.filename || 'document').slice(0, 180);
    } catch { return reply.code(400).send({ code: 'INVALID_MULTIPART_OR_IMAGE' }); }

    const source = payload.details;
    if (!source || typeof source !== 'object' || Array.isArray(source)) return reply.code(400).send({ code: 'DETAILS_REQUIRED' });
    const details = source as Record<string, unknown>;
    const firstName = cleanText(details.firstName);
    const lastName = cleanText(details.lastName);
    const documentNumber = cleanText(details.documentNumber, 90)?.toUpperCase() ?? null;
    const documentType = details.documentType;
    let birthDate = dateValue(details.birthDate);
    const issueDate = dateValue(details.issueDate);
    let validUntil = dateValue(details.validUntil);
    const nationality = optional(details.nationality);
    const sex = optional(details.sex, 20);
    const issuingCountry = optional(details.issuingCountry, 80)?.toUpperCase() ?? null;
    const mrz = optional(details.mrz, 1000);
    const requestKey = cleanText(payload.requestId, 100);
    const requestedPersonId = payload.personId === undefined || payload.personId === null || payload.personId === ''
      ? null : cleanText(payload.personId, 100);
    if (payload.personId !== undefined && payload.personId !== null && payload.personId !== '' && !requestedPersonId) {
      return reply.code(400).send({ code: 'INVALID_PERSON_ID' });
    }

    // A checksum-verified MRZ is authoritative for its own dates. This keeps
    // a blank review field from losing a reliably recognized birthday and
    // rejects a contradictory manual/OCR date before any write occurs.
    if (documentType === 'passport' && mrz) {
      const parsedMrz = parsePassportMrz(mrz);
      if (parsedMrz && hasCheckedPassportMrz(parsedMrz)) {
        if (birthDate && parsedMrz.birthDate && birthDate !== parsedMrz.birthDate) {
          return reply.code(409).send({ code: 'BIRTH_DATE_MRZ_CONFLICT' });
        }
        if (birthDate === null && parsedMrz.birthDate) birthDate = parsedMrz.birthDate;
        if (validUntil && parsedMrz.validUntil && validUntil !== parsedMrz.validUntil) {
          return reply.code(409).send({ code: 'EXPIRY_DATE_MRZ_CONFLICT' });
        }
        if (validUntil === null && parsedMrz.validUntil) validUntil = parsedMrz.validUntil;
      }
    }
    if (!firstName || !lastName || !documentNumber || typeof documentType !== 'string' || !TYPES.has(documentType) ||
        birthDate === undefined || issueDate === undefined || validUntil === undefined || !requestKey ||
        !/^[A-Za-z0-9_-]{12,100}$/.test(requestKey)) {
      return reply.code(400).send({ code: 'INVALID_DOCUMENT_FIELDS' });
    }

    const imageHash = createHash('sha256').update(bytes).digest('hex');
    const confirmedFields = {
      firstName, lastName, birthDate, sex, nationality, documentType, documentNumber,
      issuingCountry, issueDate, validUntil, mrz,
    };
    const fingerprint = createHash('sha256')
      .update(stableJson({ fields: confirmedFields, imageHash, selectedPersonId: requestedPersonId }))
      .digest('hex');
    const scanId = deterministicScanId(scope.workspaceId, requestKey);
    const folder = path.join(ROOT, 'workspaces', scope.workspaceId, 'scans');
    const fileName = `${scanId}.${ext}`;
    const destination = path.join(folder, fileName);
    const temporary = path.join(folder, `.${randomUUID()}.part`);
    const relativePath = path.posix.join('workspaces', scope.workspaceId, 'scans', fileName);

    const client = await db.connect().catch(() => null);
    if (!client) return reply.code(503).send({ code: 'DATABASE_UNAVAILABLE' });
    let committed = false;
    let wroteDestination = false;
    try {
      await client.query('BEGIN');
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [`scanviora-save:${scope.workspaceId}:${requestKey}`]);
      const prior = await client.query(
        `SELECT id, "personId", "personDocumentId", "extractedData"
           FROM public.scan WHERE id = $1 AND "workspaceId" = $2`,
        [scanId, scope.workspaceId],
      );
      if (prior.rows[0]) {
        const stored = prior.rows[0].extractedData as Record<string, unknown> | null;
        const storedFingerprint = typeof stored?.saveFingerprint === 'string' ? stored.saveFingerprint : null;
        const legacyFields = stored?.confirmedFields;
        const legacyMatch = !storedFingerprint && legacyFields && typeof legacyFields === 'object' &&
          stableJson(legacyFields) === stableJson(confirmedFields);
        if (storedFingerprint !== fingerprint && !legacyMatch) {
          await client.query('ROLLBACK');
          return reply.code(409).send({ code: 'IDEMPOTENCY_KEY_REUSED' });
        }
        await client.query('COMMIT');
        committed = true;
        return reply.code(200).send({
          personId: prior.rows[0].personId,
          documentId: prior.rows[0].personDocumentId,
          scanId,
          replayed: true,
        });
      }

      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [
        `scanviora-document:${scope.workspaceId}:${documentType}:${documentNumber}:${issuingCountry ?? ''}`,
      ]);
      const existingDocument = await client.query(
        `SELECT pd.id AS "documentId", pd."personId", pd."deletedAt",
                p."firstName", p."lastName", p."birthDate",
                (t."personId" IS NOT NULL) AS "personTrashed"
           FROM public."personDocument" pd
           INNER JOIN public.person p ON p.id = pd."personId" AND p."workspaceId" = pd."workspaceId"
           LEFT JOIN public.scanviora_person_trash t
             ON t."personId" = p.id::text AND t."workspaceId" = p."workspaceId"::text
          WHERE pd."workspaceId" = $1 AND pd."documentType" = $2 AND pd."documentNumber" = $3
            AND pd."issuingCountry" IS NOT DISTINCT FROM $4
          LIMIT 1`,
        [scope.workspaceId, documentType, documentNumber, issuingCountry],
      );

      let personId: string;
      let documentId: string;
      let matchEvidence: string | null = null;
      let personCreated = false;
      if (existingDocument.rows[0]) {
        const existing = existingDocument.rows[0];
        if (requestedPersonId && requestedPersonId !== existing.personId) {
          await client.query('ROLLBACK');
          return reply.code(409).send({ code: 'DOCUMENT_IDENTITY_CONFLICT', personId: existing.personId });
        }
        if (existing.personTrashed) {
          await client.query('ROLLBACK');
          return reply.code(409).send({ code: 'PERSON_TRASHED', personId: existing.personId });
        }
        const oldBirth = dateText(existing.birthDate);
        if (!sameName(existing.firstName, firstName) || !sameName(existing.lastName, lastName) ||
            (oldBirth && birthDate && oldBirth !== birthDate)) {
          await client.query('ROLLBACK');
          return reply.code(409).send({ code: 'DOCUMENT_IDENTITY_CONFLICT', personId: existing.personId });
        }
        personId = existing.personId;
        documentId = existing.documentId;
        matchEvidence = 'same-document';
        await client.query(
          `UPDATE public."personDocument"
              SET "deletedAt" = NULL, "issueDate" = $1, "validUntil" = $2, mrz = $3, "updatedAt" = NOW()
            WHERE id = $4 AND "workspaceId" = $5`,
          [issueDate, validUntil, mrz, documentId, scope.workspaceId],
        );
        await client.query(
          `UPDATE public.person
              SET "birthDate" = COALESCE("birthDate", $1::date),
                  sex = COALESCE(sex, $2), nationality = COALESCE(nationality, $3), "updatedAt" = NOW()
            WHERE id = $4 AND "workspaceId" = $5`,
          [birthDate, sex, nationality, personId, scope.workspaceId],
        );
      } else {
        const personLockKey = requestedPersonId
          ? `scanviora-person-id:${scope.workspaceId}:${requestedPersonId}`
          : `scanviora-person:${scope.workspaceId}:${firstName.toLocaleUpperCase('en-US')}:${lastName.toLocaleUpperCase('en-US')}:${birthDate ?? ''}`;
        await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [personLockKey]);
        let personMatch: { id: string } | null = null;
        if (requestedPersonId) {
          const selected = await client.query(
            `SELECT p.id, p."firstName", p."lastName", p."birthDate"::text AS "birthDate"
               FROM public.person p
              WHERE p.id = $1 AND p."workspaceId" = $2
                AND NOT EXISTS (
                  SELECT 1 FROM public.scanviora_person_trash t
                   WHERE t."personId" = p.id::text AND t."workspaceId" = p."workspaceId"::text
                )
              LIMIT 1`,
            [requestedPersonId, scope.workspaceId],
          );
          const selectedPerson = selected.rows[0];
          if (!selectedPerson) {
            await client.query('ROLLBACK');
            return reply.code(409).send({ code: 'PERSON_NOT_FOUND' });
          }
          if (!sameName(selectedPerson.firstName, firstName) || !sameName(selectedPerson.lastName, lastName)) {
            await client.query('ROLLBACK');
            return reply.code(409).send({ code: 'PERSON_IDENTITY_CONFLICT', personId: requestedPersonId });
          }
          personMatch = { id: requestedPersonId };
          matchEvidence = 'manual-selection';
        } else if (documentType === 'visa') {
          const peopleResult = await client.query(
            `SELECT p.id, p."firstName", p."lastName", p."birthDate"::text AS "birthDate"
               FROM public.person p
              WHERE p."workspaceId" = $1
                AND NOT EXISTS (
                  SELECT 1 FROM public.scanviora_person_trash t
                   WHERE t."personId" = p.id::text AND t."workspaceId" = p."workspaceId"::text
                )`,
            [scope.workspaceId],
          );
          const documentsResult = await client.query(
            `SELECT "personId", "documentType", "documentNumber", "issuingCountry"
               FROM public."personDocument"
              WHERE "workspaceId" = $1 AND "deletedAt" IS NULL`,
            [scope.workspaceId],
          );
          const documentsByPerson = new Map<string, Array<{ documentType: string; documentNumber: string; issuingCountry: string | null }>>();
          for (const row of documentsResult.rows) {
            const list = documentsByPerson.get(row.personId) ?? [];
            list.push({
              documentType: row.documentType,
              documentNumber: row.documentNumber,
              issuingCountry: row.issuingCountry,
            });
            documentsByPerson.set(row.personId, list);
          }
          const decision = matchPerson({
            documentType,
            firstName,
            lastName,
            birthDate,
            documentNumber,
            issuingCountry,
          }, peopleResult.rows.map(person => ({
            id: person.id,
            firstName: person.firstName,
            lastName: person.lastName,
            birthDate: person.birthDate,
            documents: documentsByPerson.get(person.id) ?? [],
          })));
          if (decision.kind === 'ambiguous') {
            await client.query('ROLLBACK');
            return reply.code(409).send({ code: 'PERSON_IDENTITY_AMBIGUOUS', candidates: decision.candidates });
          }
          if (decision.kind === 'conflict') {
            await client.query('ROLLBACK');
            return reply.code(409).send({
              code: 'PERSON_IDENTITY_CONFLICT',
              personId: decision.personId,
              candidates: decision.candidates,
            });
          }
          if (decision.kind === 'match') {
            if (!peopleResult.rows.some(person => person.id === decision.personId)) {
              await client.query('ROLLBACK');
              return reply.code(409).send({ code: 'PERSON_NOT_FOUND' });
            }
            personMatch = { id: decision.personId };
            matchEvidence = decision.evidence;
          }
        }
        if (!personMatch && birthDate) {
          const candidates = await client.query(
            `SELECT p.id AS "personId", p."firstName", p."lastName", p."birthDate"::text AS "birthDate"
               FROM public.person p
              WHERE p."workspaceId" = $1 AND p."birthDate" = $2::date
                AND lower(trim(p."firstName")) = lower($3)
                AND lower(trim(p."lastName")) = lower($4)
                AND NOT EXISTS (
                  SELECT 1 FROM public.scanviora_person_trash t
                   WHERE t."personId" = p.id::text AND t."workspaceId" = p."workspaceId"::text
                )
              LIMIT 2`,
            [scope.workspaceId, birthDate, firstName, lastName],
          );
          if ((candidates.rowCount ?? 0) > 1) {
            await client.query('ROLLBACK');
            return reply.code(409).send({ code: 'PERSON_IDENTITY_AMBIGUOUS', candidates: candidates.rows });
          }
          personMatch = candidates.rows[0] ? { id: String(candidates.rows[0].personId) } : null;
          if (personMatch) matchEvidence = 'name-and-birth-date';
        }
        documentId = randomUUID();
        if (personMatch) {
          personId = personMatch.id;
          await client.query(
            `UPDATE public.person
                SET "birthDate" = COALESCE("birthDate", $1::date),
                    sex = COALESCE(sex, $2), nationality = COALESCE(nationality, $3), "updatedAt" = NOW()
              WHERE id = $4 AND "workspaceId" = $5`,
            [birthDate, sex, nationality, personId, scope.workspaceId],
          );
        } else {
          personId = randomUUID();
          personCreated = true;
          await client.query(
            `INSERT INTO public.person (id, "workspaceId", "firstName", "lastName", "birthDate", sex, nationality, "updatedAt")
             VALUES ($1, $2, $3, $4, $5, $6, $7, NOW())`,
            [personId, scope.workspaceId, firstName, lastName, birthDate, sex, nationality],
          );
        }
        await client.query(
          `INSERT INTO public."personDocument"
             (id, "workspaceId", "personId", "documentType", "documentNumber", "issuingCountry", "issueDate", "validUntil", mrz, "updatedAt")
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, NOW())`,
          [documentId, scope.workspaceId, personId, documentType, documentNumber, issuingCountry, issueDate, validUntil, mrz],
        );
      }

      const ocr = payload.ocr && typeof payload.ocr === 'object' && !Array.isArray(payload.ocr)
        ? payload.ocr as Record<string, unknown> : {};
      const provider = optional(ocr.provider, 100) || 'gemini';
      const confidence = typeof ocr.confidence === 'number' && Number.isFinite(ocr.confidence)
        ? Math.max(0, Math.min(1, ocr.confidence)) : null;
      const ocrText = optional(ocr.text, 20000);

      // Treat the source image as part of the idempotency identity. OCR filler
      // or whitespace changes rotate the client request key, but retrying the
      // same photo for the same document must not create duplicate history rows.
      const duplicateImage = await client.query(
        `SELECT id, "createdAt"
           FROM public.scan
          WHERE "workspaceId" = $1 AND "personId" = $2 AND "personDocumentId" = $3
            AND "deletedAt" IS NULL
            AND "extractedData"->>'imageHash' = $4
          ORDER BY "createdAt" ASC
          LIMIT 1`,
        [scope.workspaceId, personId, documentId, imageHash],
      );
      let replayedScan = duplicateImage.rows[0] ?? null;
      if (!replayedScan) {
        // Existing rows created before imageHash was introduced still share the
        // same private source file. Check a bounded number of legacy rows so a
        // retry does not add one more duplicate merely because metadata predates
        // this guard. A match backfills only the non-destructive imageHash key.
        const legacy = await client.query(
          `SELECT id, "createdAt", "filePath"
             FROM public.scan
            WHERE "workspaceId" = $1 AND "personId" = $2 AND "personDocumentId" = $3
              AND "deletedAt" IS NULL AND "filePath" IS NOT NULL
              AND NOT (("extractedData"::jsonb) ? 'imageHash')
            ORDER BY "createdAt" DESC
            LIMIT 20`,
          [scope.workspaceId, personId, documentId],
        );
        for (const row of legacy.rows) {
          const fullPath = path.resolve(ROOT, row.filePath);
          if (!fullPath.startsWith(ROOT + path.sep)) continue;
          if (!await sameFileHash(fullPath, imageHash)) continue;
          replayedScan = row;
          await client.query(
            `UPDATE public.scan
                SET "extractedData" = (COALESCE("extractedData"::jsonb, '{}'::jsonb) || jsonb_build_object('imageHash', $1::text))::json
              WHERE id = $2 AND "workspaceId" = $3`,
            [imageHash, row.id, scope.workspaceId],
          );
          break;
        }
      }
      if (replayedScan) {
        const personCard = await client.query(
          `SELECT "firstName", "lastName", "birthDate"::text AS "birthDate"
             FROM public.person WHERE id = $1 AND "workspaceId" = $2 LIMIT 1`,
          [personId, scope.workspaceId],
        );
        await client.query('COMMIT');
        committed = true;
        return reply.code(200).send({
          personId,
          documentId,
          scanId: replayedScan.id,
          createdAt: replayedScan.createdAt,
          replayed: true,
          duplicateImage: true,
          person: personCard.rows[0] ?? null,
        });
      }

      await secureDirectory(folder);
      await writeFile(temporary, bytes, { flag: 'wx', mode: 0o600 });
      try {
        await link(temporary, destination);
        wroteDestination = true;
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
        if (!await sameFileHash(destination, imageHash)) {
          await unlink(destination);
          await link(temporary, destination);
          wroteDestination = true;
        }
      }
      await unlink(temporary).catch(() => {});

      const insertedScan = await client.query(
        `INSERT INTO public.scan
           (id, "workspaceId", "personId", "personDocumentId", "originalFileName", "mimeType", "filePath",
            "ocrProvider", "ocrConfidence", "rawOcrText", "extractedData")
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::json)
         RETURNING "createdAt"`,
        [scanId, scope.workspaceId, personId, documentId, originalName, mime, relativePath,
          provider, confidence, ocrText, JSON.stringify({ confirmedFields, saveFingerprint: fingerprint, requestId: requestKey, imageHash })],
      );
      const personCard = await client.query(
        `SELECT "firstName", "lastName", "birthDate"::text AS "birthDate"
           FROM public.person WHERE id = $1 AND "workspaceId" = $2 LIMIT 1`,
        [personId, scope.workspaceId],
      );
      await client.query('COMMIT');
      committed = true;
      return reply.code(201).send({
        personId,
        documentId,
        scanId,
        createdAt: insertedScan.rows[0]?.createdAt,
        replayed: false,
        matchedExistingPerson: !personCreated,
        personCreated,
        matchEvidence,
        person: personCard.rows[0] ?? null,
      });
    } catch (error) {
      if (!committed) await client.query('ROLLBACK').catch(() => {});
      if (!committed && wroteDestination) await unlink(destination).catch(() => {});
      await unlink(temporary).catch(() => {});
      if ((error as { code?: string }).code === '23505') {
        return reply.code(409).send({ code: 'DOCUMENT_CONFLICT' });
      }
      request.log.error({ code: (error as { code?: string }).code }, 'Workspace confirmation failed');
      return reply.code(503).send({ code: 'DOCUMENT_CONFIRM_UNAVAILABLE' });
    } finally { client.release(); }
  });
}
