import { createHash, randomUUID } from 'node:crypto';
import { rm } from 'node:fs/promises';
import type { PoolClient } from 'pg';
import type { SupportedDocumentMime } from '../ocr/documentMedia';
import { normalizeIdentityText } from '../identity/personMatcher';
import { BatchStorage } from './batchStorage';
import { BatchRepository } from './batchRepository';
import {
  BatchDomainError,
  deriveBatchStatus,
  fieldsFromUnknown,
  normalizeDocumentType,
  specialtyFromUnknown,
  type BatchGroup,
  type BatchItemStatus,
  type BatchView,
  type DocumentType,
  type Fields,
} from './batchTypes';

type CommitItem = {
  id: string;
  batchId: string;
  workspaceId: string;
  originalName: string;
  mimeType: SupportedDocumentMime;
  status: BatchItemStatus;
  documentType: string | null;
  review: unknown;
  groupId: string | null;
  scanId: string | null;
  personId: string | null;
  personDocumentId: string | null;
  recognition: unknown;
  sha256: string;
  selectedPersonId: string | null;
};

type CommitGroup = BatchGroup & {
  birthDate: string;
};

type ExistingImport = {
  scanId: string;
  personId: string;
};

type ReviewPayload = {
  documentType: DocumentType;
  fields: Fields;
  specialtyData: Record<string, string>;
};

function dateOnly(value: Date | string | null): string {
  if (!value) return '';
  return value instanceof Date ? value.toISOString().slice(0, 10) : String(value).slice(0, 10);
}

function reviewOf(item: CommitItem): ReviewPayload {
  const value = item.review && typeof item.review === 'object' && !Array.isArray(item.review)
    ? item.review as Record<string, unknown>
    : {};
  const recognition = item.recognition && typeof item.recognition === 'object'
    && !Array.isArray(item.recognition)
    ? item.recognition as Record<string, unknown>
    : {};
  return {
    documentType: normalizeDocumentType(
      value.documentType ?? item.documentType ?? recognition.documentType,
    ),
    fields: fieldsFromUnknown(value.fields ?? recognition.fields),
    specialtyData: specialtyFromUnknown(value.specialtyData ?? recognition.specialtyData),
  };
}

function sameIdentity(group: CommitGroup, fields: Fields): boolean {
  const name = normalizeIdentityText(fields.firstName) === normalizeIdentityText(group.firstName)
    && normalizeIdentityText(fields.lastName) === normalizeIdentityText(group.lastName);
  if (!name) return false;
  return !group.birthDate || !fields.birthDate || group.birthDate === fields.birthDate;
}

function identityTypes(): Set<DocumentType> {
  return new Set(['passport', 'visa', 'national_id', 'residence_permit']);
}

function deterministicScanId(batchId: string, itemId: string): string {
  return `batchv2_${createHash('sha256').update(`${batchId}:${itemId}`).digest('hex').slice(0, 40)}`;
}

async function activePerson(
  client: PoolClient,
  workspaceId: string,
  personId: string,
): Promise<{ id: string; firstName: string; lastName: string; birthDate: string; sex: string | null; nationality: string | null }> {
  const result = await client.query<{
    id: string;
    firstName: string;
    lastName: string;
    birthDate: Date | string | null;
    sex: string | null;
    nationality: string | null;
  }>(
    `SELECT p.id, p."firstName", p."lastName", p."birthDate", p.sex, p.nationality
       FROM public.person p
      WHERE p.id = $1 AND p."workspaceId" = $2
        AND NOT EXISTS (
          SELECT 1 FROM public.scanviora_person_trash t
           WHERE t."personId" = p.id::text AND t."workspaceId" = p."workspaceId"::text
        )
      LIMIT 1`,
    [personId, workspaceId],
  );
  const person = result.rows[0];
  if (!person) throw new BatchDomainError(409, 'PERSON_UNAVAILABLE', 'Selected person is unavailable');
  return {
    ...person,
    birthDate: dateOnly(person.birthDate),
  };
}

async function resolvePerson(
  client: PoolClient,
  workspaceId: string,
  group: CommitGroup,
  fields: Fields,
): Promise<string> {
  if (group.personId) {
    const owner = await activePerson(client, workspaceId, group.personId);
    if (!sameIdentity({
      ...group,
      firstName: owner.firstName,
      lastName: owner.lastName,
      birthDate: owner.birthDate,
    }, fields)) {
      throw new BatchDomainError(
        409,
        'PERSON_IDENTITY_CONFLICT',
        'Recognized identity differs from the selected card',
      );
    }
    await client.query(
      `UPDATE public.person
          SET "birthDate" = COALESCE("birthDate", $3),
              sex = COALESCE(sex, $4),
              nationality = COALESCE(nationality, $5),
              "updatedAt" = now()
        WHERE id = $1 AND "workspaceId" = $2`,
      [
        owner.id,
        workspaceId,
        fields.birthDate || null,
        fields.sex || null,
        fields.nationality || null,
      ],
    );
    return owner.id;
  }

  const lockKey = `scanviora-batch-person:${workspaceId}:${normalizeIdentityText(group.firstName)}:${normalizeIdentityText(group.lastName)}:${group.birthDate}`;
  await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [lockKey]);
  const candidates = await client.query<{
    id: string;
    firstName: string;
    lastName: string;
    birthDate: Date | string | null;
  }>(
    `SELECT p.id, p."firstName", p."lastName", p."birthDate"
       FROM public.person p
      WHERE p."workspaceId" = $1
        AND NOT EXISTS (
          SELECT 1 FROM public.scanviora_person_trash t
           WHERE t."personId" = p.id::text AND t."workspaceId" = p."workspaceId"::text
        )`,
    [workspaceId],
  );
  const exact = candidates.rows.filter(person =>
    normalizeIdentityText(person.firstName) === normalizeIdentityText(group.firstName)
    && normalizeIdentityText(person.lastName) === normalizeIdentityText(group.lastName)
    && (!group.birthDate || !person.birthDate || dateOnly(person.birthDate) === group.birthDate));
  if (exact.length > 1) {
    throw new BatchDomainError(
      409,
      'PERSON_MATCH_AMBIGUOUS',
      'Multiple cards match this identity; choose the owner manually',
    );
  }
  if (exact.length === 1) return exact[0].id;

  const id = randomUUID();
  await client.query(
    `INSERT INTO public.person
       (id, "workspaceId", "firstName", "lastName", "birthDate", sex, nationality, "updatedAt")
     VALUES ($1,$2,$3,$4,$5,$6,$7,now())`,
    [
      id,
      workspaceId,
      group.firstName,
      group.lastName,
      group.birthDate || fields.birthDate || null,
      fields.sex || null,
      fields.nationality || null,
    ],
  );
  return id;
}

async function indexDocument(
  client: PoolClient,
  workspaceId: string,
  personId: string,
  documentType: DocumentType,
  fields: Fields,
): Promise<string | null> {
  if (!identityTypes().has(documentType) || !fields.documentNumber) return null;
  const duplicates = await client.query<{
    id: string;
    personId: string;
    issuingCountry: string | null;
  }>(
    `SELECT id, "personId", "issuingCountry"
       FROM public."personDocument"
      WHERE "workspaceId" = $1 AND "documentType" = $2
        AND lower("documentNumber") = lower($3) AND "deletedAt" IS NULL`,
    [workspaceId, documentType, fields.documentNumber],
  );
  if (duplicates.rows.length > 1) {
    throw new BatchDomainError(409, 'DOCUMENT_IDENTITY_AMBIGUOUS', 'Multiple indexed documents have this number');
  }
  const existing = duplicates.rows[0];
  if (existing) {
    if (normalizeIdentityText(existing.issuingCountry) !== normalizeIdentityText(fields.issuingCountry)) {
      throw new BatchDomainError(409, 'DOCUMENT_COUNTRY_CONFLICT', 'Document number has a conflicting issuing country');
    }
    if (existing.personId !== personId) {
      throw new BatchDomainError(409, 'DOCUMENT_OWNER_CONFLICT', 'Document is already linked to another person');
    }
    await client.query(
      `UPDATE public."personDocument"
          SET "issuingCountry" = COALESCE("issuingCountry", $2),
              "issueDate" = COALESCE("issueDate", $3),
              "validUntil" = COALESCE("validUntil", $4),
              mrz = COALESCE(mrz, $5),
              "updatedAt" = now()
        WHERE id = $1`,
      [
        existing.id,
        fields.issuingCountry || null,
        fields.issueDate || null,
        fields.validUntil || null,
        fields.mrz || null,
      ],
    );
    return existing.id;
  }
  const id = randomUUID();
  await client.query(
    `INSERT INTO public."personDocument"
       (id, "workspaceId", "personId", "documentType", "documentNumber",
        "issuingCountry", "issueDate", "validUntil", mrz, "updatedAt")
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,now())`,
    [
      id,
      workspaceId,
      personId,
      documentType,
      fields.documentNumber,
      fields.issuingCountry || null,
      fields.issueDate || null,
      fields.validUntil || null,
      fields.mrz || null,
    ],
  );
  return id;
}

async function markCompleted(
  client: PoolClient,
  item: CommitItem,
  personId: string,
  documentId: string | null,
  scanId: string,
): Promise<void> {
  await client.query(
    `UPDATE public.scanviora_batch_item
        SET status = 'completed', progress = 100, "personId" = $4,
            "personDocumentId" = $5, "scanId" = $6, "errorCode" = NULL,
            "errorMessage" = NULL, "finishedAt" = now(), "lockToken" = NULL,
            "updatedAt" = now()
      WHERE "workspaceId" = $1 AND "batchId" = $2 AND id = $3`,
    [item.workspaceId, item.batchId, item.id, personId, documentId, scanId],
  );
}

export async function commitBatch(
  repository: BatchRepository,
  storage: BatchStorage,
  workspaceId: string,
  batchId: string,
): Promise<BatchView> {
  const current = await repository.getBatch(workspaceId, batchId);
  if (current.status === 'cancelled') {
    throw new BatchDomainError(409, 'BATCH_CANCELLED', 'Cancelled batch cannot be saved');
  }
  if (current.items.length && current.items.every(item => item.status === 'completed')) {
    await cleanupCompletedSources(repository, storage, workspaceId, batchId, current.items);
    return current;
  }
  if (!current.items.length) {
    throw new BatchDomainError(409, 'BATCH_EMPTY', 'Add documents before saving');
  }
  const saveable = current.items.filter(item =>
    item.status === 'completed' || (item.status === 'review' && Boolean(item.groupId)));
  if (!saveable.length) {
    throw new BatchDomainError(409, 'OWNER_NOT_CONFIRMED', 'Assign at least one document to a confirmed person');
  }

  const sources = new Map<string, Buffer>();
  for (const item of saveable) {
    if (item.status === 'completed') continue;
    sources.set(item.id, await storage.fileBuffer(
      workspaceId,
      batchId,
      item.id,
      item.mimeType as SupportedDocumentMime,
    ));
  }
  const archivePaths: string[] = [];

  try {
    await repository.transaction(async client => {
      const batch = await client.query<{ status: string }>(
        `SELECT status FROM public.scanviora_batch
          WHERE id = $1 AND "workspaceId" = $2 FOR UPDATE`,
        [batchId, workspaceId],
      );
      if (!batch.rows[0] || batch.rows[0].status === 'cancelled') {
        throw new BatchDomainError(409, 'BATCH_CANCELLED', 'Batch was cancelled');
      }
      const itemsResult = await client.query<CommitItem>(
        `SELECT id, "batchId", "workspaceId", "originalName", "mimeType",
                status, "documentType", review, "groupId", "scanId",
                "personId", "personDocumentId", recognition, sha256,
                "selectedPersonId"
           FROM public.scanviora_batch_item
          WHERE "workspaceId" = $1 AND "batchId" = $2
          ORDER BY "createdAt", id
          FOR UPDATE`,
        [workspaceId, batchId],
      );
      const items = itemsResult.rows;
      const saveableItems = items.filter(item =>
        item.status === 'completed' || (item.status === 'review' && Boolean(item.groupId)));
      if (!saveableItems.length) {
        throw new BatchDomainError(409, 'OWNER_NOT_CONFIRMED', 'No reviewed files have a confirmed owner');
      }
      const groupsResult = await client.query<{
        id: string;
        kind: 'existing' | 'new';
        personId: string | null;
        firstName: string;
        lastName: string;
        birthDate: Date | string | null;
        confirmed: boolean;
      }>(
        `SELECT id, kind, "personId", "firstName", "lastName", "birthDate", confirmed
           FROM public.scanviora_batch_group
          WHERE "workspaceId" = $1 AND "batchId" = $2
          FOR UPDATE`,
        [workspaceId, batchId],
      );
      const groups = new Map<string, CommitGroup>(groupsResult.rows.map(group => [
        group.id,
        {
          ...group,
          birthDate: dateOnly(group.birthDate),
        },
      ]));
      const resolvedPeople = new Map<string, string>();

      for (const item of items) {
        if (item.status === 'completed' && item.scanId && item.personId) continue;
        if (!item.groupId || !['review', 'completed'].includes(item.status)) continue;
        const group = groups.get(item.groupId);
        if (!group || !group.confirmed) {
          throw new BatchDomainError(409, 'OWNER_NOT_CONFIRMED', `Owner for ${item.originalName} is not confirmed`);
        }
        const review = reviewOf(item);
        if (review.fields.firstName || review.fields.lastName || review.fields.birthDate) {
          if (!sameIdentity(group, review.fields)) {
            throw new BatchDomainError(409, 'OWNER_IDENTITY_CONFLICT', `Recognized owner differs in ${item.originalName}`);
          }
        }
        await client.query(
          'SELECT pg_advisory_xact_lock(hashtextextended($1, 0))',
          [`scanviora-batch-file:${workspaceId}:${item.sha256}`],
        );
        const priorResult = await client.query<ExistingImport>(
          `SELECT "scanId", "personId"
             FROM public.scanviora_imported_file
            WHERE "workspaceId" = $1 AND sha256 = $2`,
          [workspaceId, item.sha256],
        );
        const prior = priorResult.rows[0];
        if (prior) {
          const scanExists = await client.query(
            `SELECT 1 FROM public.scan
              WHERE id = $1 AND "workspaceId" = $2 AND "personId" = $3`,
            [prior.scanId, workspaceId, prior.personId],
          );
          if (scanExists.rowCount) {
            const doc = await client.query<{ id: string | null }>(
              `SELECT "personDocumentId" AS id FROM public.scan
                WHERE id = $1 AND "workspaceId" = $2`,
              [prior.scanId, workspaceId],
            );
            await markCompleted(client, item, prior.personId, doc.rows[0]?.id ?? null, prior.scanId);
            continue;
          }
          await client.query(
            `DELETE FROM public.scanviora_imported_file
              WHERE "workspaceId" = $1 AND sha256 = $2`,
            [workspaceId, item.sha256],
          );
        }

        let personId = resolvedPeople.get(item.groupId);
        if (!personId) {
          personId = await resolvePerson(client, workspaceId, group, review.fields);
          resolvedPeople.set(item.groupId, personId);
        }
        const documentId = await indexDocument(
          client,
          workspaceId,
          personId,
          review.documentType,
          review.fields,
        );
        const scanId = deterministicScanId(batchId, item.id);
        const existingScan = await client.query<{
          id: string;
          personId: string;
          personDocumentId: string | null;
        }>(
          `SELECT id, "personId", "personDocumentId"
             FROM public.scan
            WHERE id = $1 AND "workspaceId" = $2`,
          [scanId, workspaceId],
        );
        if (existingScan.rows[0]) {
          if (existingScan.rows[0].personId !== personId) {
            throw new BatchDomainError(409, 'SCAN_OWNER_CONFLICT', 'Idempotent scan belongs to another person');
          }
          await markCompleted(client, item, personId, existingScan.rows[0].personDocumentId, scanId);
          continue;
        }

        const source = sources.get(item.id);
        if (!source) {
          throw new BatchDomainError(500, 'SOURCE_MISSING', `Source file is unavailable for ${item.originalName}`);
        }
        const archivePath = await storage.archive(
          workspaceId,
          batchId,
          item.id,
          personId,
          scanId,
          item.mimeType,
          source,
        );
        archivePaths.push(archivePath);
        const extractedData = {
          ...review.fields,
          documentType: review.documentType,
          specialtyData: review.specialtyData,
          source: 'batch_import_v2',
          sourceSha256: item.sha256,
          batchId,
          batchItemId: item.id,
          batchGroupId: group.id,
          ownerConfirmed: true,
          recognitionProvider: 'gemini',
        };
        await client.query(
          `INSERT INTO public.scan
             (id, "workspaceId", "personId", "personDocumentId", "originalFileName",
              "mimeType", "filePath", "rawOcrText", "ocrConfidence", "extractedData",
              "ocrProvider")
           VALUES ($1,$2,$3,$4,$5,$6,$7,NULL,NULL,$8::json,'gemini')`,
          [
            scanId,
            workspaceId,
            personId,
            documentId,
            item.originalName,
            item.mimeType,
            storage.scanRelativePath(workspaceId, scanId, item.mimeType as SupportedDocumentMime),
            JSON.stringify(extractedData),
          ],
        );
        await client.query(
          `INSERT INTO public.scanviora_imported_file
             ("workspaceId", sha256, "scanId", "personId", "batchId")
           VALUES ($1,$2,$3,$4,$5)
           ON CONFLICT ("workspaceId", sha256) DO NOTHING`,
          [workspaceId, item.sha256, scanId, personId, batchId],
        );
        await markCompleted(client, item, personId, documentId, scanId);
      }

      const statuses = await client.query<{ status: BatchItemStatus }>(
        `SELECT status FROM public.scanviora_batch_item
          WHERE "workspaceId" = $1 AND "batchId" = $2`,
        [workspaceId, batchId],
      );
      const nextStatus = deriveBatchStatus('review', statuses.rows);
      await client.query(
        `UPDATE public.scanviora_batch
            SET status = $3, "updatedAt" = now()
          WHERE id = $1 AND "workspaceId" = $2`,
        [batchId, workspaceId, nextStatus],
      );
      await client.query(
        `INSERT INTO public.scanviora_batch_event
           ("workspaceId", "batchId", event)
         VALUES ($1,$2,$3)`,
        [workspaceId, batchId, nextStatus === 'completed' ? 'batch.completed' : 'batch.partially_committed'],
      );
    });
  } catch (error) {
    await Promise.all(archivePaths.map(filePath => rm(filePath, { force: true }).catch(() => undefined)));
    throw error;
  }

  const updated = await repository.getBatch(workspaceId, batchId);
  await cleanupCompletedSources(
    repository,
    storage,
    workspaceId,
    batchId,
    updated.items.filter(item => item.status === 'completed'),
  );
  return updated;
}

async function cleanupCompletedSources(
  repository: BatchRepository,
  storage: BatchStorage,
  workspaceId: string,
  batchId: string,
  items: BatchView['items'],
): Promise<void> {
  for (const item of items) {
    try {
      await storage.removeOriginal(
        workspaceId,
        batchId,
        item.id,
        item.mimeType as SupportedDocumentMime,
      );
      await repository.markSourceDeleted(workspaceId, batchId, item.id);
    } catch {
      // Database commit is authoritative; the worker retries delayed cleanup.
    }
  }
}
