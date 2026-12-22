import { randomUUID } from 'node:crypto';
import { Pool, type PoolClient } from 'pg';
import {
  BatchDomainError,
  batchProgress,
  blankFields,
  cleanText,
  deriveBatchStatus,
  fieldsFromUnknown,
  isDocumentType,
  itemProgress,
  normalizeDocumentType,
  specialtyFromUnknown,
  type BatchGroup,
  type BatchItem,
  type BatchItemStatus,
  type BatchView,
  type DocumentType,
  type Fields,
  type ItemRecognition,
  type MatchCandidate,
  type MatchSuggestion,
  type ReviewData,
  type SpecialtyData,
} from './batchTypes';
import { normalizeIdentityText } from '../identity/personMatcher';
import type { SupportedDocumentMime } from '../ocr/documentMedia';

type BatchRow = {
  id: string;
  workspaceId: string;
  status: BatchItemStatus;
  totalFiles: number;
  createdAt: Date | string;
  updatedAt: Date | string;
};

type ItemRow = {
  id: string;
  batchId: string;
  workspaceId: string;
  originalName: string;
  mimeType: SupportedDocumentMime;
  sizeBytes: string | number;
  sha256: string;
  status: BatchItemStatus;
  attempts: number;
  maxAttempts: number;
  documentType: string | null;
  recognition: unknown;
  review: unknown;
  matchCandidates: unknown;
  selectedPersonId: string | null;
  groupId: string | null;
  duplicateOfItemId: string | null;
  errorCode: string | null;
  errorMessage: string | null;
  personId: string | null;
  personDocumentId: string | null;
  scanId: string | null;
  createdAt: Date | string;
  updatedAt: Date | string;
};

type GroupRow = {
  id: string;
  kind: 'existing' | 'new';
  personId: string | null;
  firstName: string;
  lastName: string;
  birthDate: Date | string | null;
  confirmed: boolean;
};

type PersonWithDocuments = {
  id: string;
  firstName: string;
  lastName: string;
  birthDate: Date | string | null;
  documents: Array<{
    documentType: string;
    documentNumber: string;
    issuingCountry: string | null;
  }>;
};

export type QueueClaim = ItemRow & {
  lockToken: string;
  startedAt: Date;
};

function iso(value: Date | string | null | undefined): string {
  if (!value) return '';
  if (value instanceof Date) return value.toISOString();
  return String(value);
}

function dateOnly(value: Date | string | null | undefined): string {
  if (!value) return '';
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  return String(value).slice(0, 10);
}

function parseRecognition(
  raw: unknown,
  documentType: string | null,
): ItemRecognition | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const value = raw as Record<string, unknown>;
  const fieldsInput = value.fields && typeof value.fields === 'object'
    ? value.fields
    : value.extracted;
  const fields = fieldsFromUnknown(fieldsInput);
  const qualityInput = value.quality && typeof value.quality === 'object'
    ? value.quality as Record<string, unknown>
    : {};
  return {
    documentType: isDocumentType(value.documentType)
      ? value.documentType
      : normalizeDocumentType(documentType),
    fields,
    specialtyData: specialtyFromUnknown(value.specialtyData),
    warnings: Array.isArray(value.warnings)
      ? value.warnings.filter((item): item is string => typeof item === 'string').map(item => cleanText(item, 160))
      : [],
    quality: {
      status: 'review_required',
      missingFields: Array.isArray(qualityInput.missingFields)
        ? qualityInput.missingFields.filter((item): item is string => typeof item === 'string')
        : [],
      checks: Array.isArray(qualityInput.checks)
        ? qualityInput.checks.filter((item): item is string => typeof item === 'string')
        : [],
      confidence: null,
    },
    provider: 'gemini',
    model: typeof value.model === 'string' ? cleanText(value.model, 100) : 'gemini',
    evidence: Array.isArray(value.evidence)
      ? value.evidence.slice(0, 40).flatMap(item => {
          if (!item || typeof item !== 'object') return [];
          const entry = item as Record<string, unknown>;
          return [{
            field: cleanText(entry.field, 80),
            printedLabel: cleanText(entry.printedLabel, 100),
            printedValue: cleanText(entry.printedValue, 180),
          }];
        })
      : [],
    holderRole: typeof value.holderRole === 'string' ? cleanText(value.holderRole, 80) : null,
    mrzRead: typeof value.mrzRead === 'string' ? cleanText(value.mrzRead, 30) : null,
    sourceFields: fieldsFromUnknown(value.sourceFields),
    pages: typeof value.pages === 'number' && Number.isInteger(value.pages)
      ? value.pages
      : null,
  };
}

function reviewFrom(value: unknown, recognition: ItemRecognition | null): ReviewData {
  const source = value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
  return {
    documentType: isDocumentType(source.documentType)
      ? source.documentType
      : 'other',
    fields: fieldsFromUnknown(source.fields ?? recognition?.fields),
    specialtyData: specialtyFromUnknown(source.specialtyData ?? recognition?.specialtyData),
    rejectedPersonIds: Array.isArray(source.rejectedPersonIds)
      ? source.rejectedPersonIds.filter((item): item is string => typeof item === 'string').slice(0, 30)
      : [],
    notes: cleanText(source.notes, 500),
  };
}

function suggestionFrom(value: unknown): MatchSuggestion {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return { kind: 'none', reason: 'Нужна ручная проверка', candidates: [] };
  }
  const source = value as Record<string, unknown>;
  const candidates = Array.isArray(source.candidates)
    ? source.candidates.flatMap(item => {
        if (!item || typeof item !== 'object') return [];
        const candidate = item as Record<string, unknown>;
        if (typeof candidate.personId !== 'string') return [];
        return [{
          personId: candidate.personId,
          firstName: cleanText(candidate.firstName, 120),
          lastName: cleanText(candidate.lastName, 120),
          birthDate: cleanText(candidate.birthDate, 10),
          score: typeof candidate.score === 'number' ? candidate.score : 0,
          suggested: candidate.suggested === true,
          evidence: Array.isArray(candidate.evidence)
            ? candidate.evidence.filter((entry): entry is string => typeof entry === 'string')
            : [],
          reason: cleanText(candidate.reason, 240),
        } satisfies MatchCandidate];
      })
    : [];
  const reason = cleanText(source.reason, 240)
    || (candidates.length ? 'Найдены возможные совпадения' : 'Совпадений нет');
  if (!candidates.length) return { kind: 'none', reason, candidates: [] };
  return {
    kind: source.kind === 'ambiguous' ? 'ambiguous' : 'candidate',
    reason,
    candidates,
  };
}

function mapItem(row: ItemRow): BatchItem {
  const recognition = parseRecognition(row.recognition, row.documentType);
  const review = reviewFrom(row.review, recognition);
  const documentType: DocumentType = isDocumentType(row.documentType)
    ? row.documentType
    : recognition?.documentType ?? review.documentType;
  let match = suggestionFrom(row.matchCandidates);
  if (review.rejectedPersonIds.length && match.candidates.length) {
    const candidates = match.candidates.filter(
      candidate => !review.rejectedPersonIds.includes(candidate.personId),
    );
    if (!candidates.length) {
      match = { kind: 'none', reason: 'Все предложенные совпадения отклонены', candidates: [] };
    } else if (match.kind === 'ambiguous') {
      match = { kind: 'ambiguous', reason: match.reason, candidates };
    } else {
      match = { kind: 'candidate', reason: match.reason, candidates };
    }
  }
  return {
    id: row.id,
    fileName: row.originalName,
    mimeType: row.mimeType,
    size: Number(row.sizeBytes),
    sha256: row.sha256,
    status: row.status,
    progress: itemProgress(row.status),
    attempts: row.attempts,
    maxAttempts: row.maxAttempts,
    documentType,
    recognition,
    review,
    match,
    fields: review.fields,
    specialtyData: review.specialtyData,
    warnings: recognition?.warnings ?? [],
    ...(row.errorCode ? { error: { code: row.errorCode, message: row.errorMessage ?? 'Document processing failed' } } : {}),
    selectedPersonId: row.selectedPersonId,
    groupId: row.groupId,
    duplicateOfItemId: row.duplicateOfItemId,
    ...(row.personId ? { personId: row.personId } : {}),
    ...(row.personDocumentId ? { personDocumentId: row.personDocumentId } : {}),
    ...(row.scanId ? { scanId: row.scanId } : {}),
    createdAt: iso(row.createdAt),
    updatedAt: iso(row.updatedAt),
  };
}

function mapGroup(row: GroupRow): BatchGroup {
  return {
    id: row.id,
    kind: row.kind,
    personId: row.personId,
    firstName: row.firstName,
    lastName: row.lastName,
    birthDate: dateOnly(row.birthDate),
    confirmed: row.confirmed,
  };
}

const BATCH_SELECT = `
  SELECT id, "workspaceId", status, "totalFiles", "createdAt", "updatedAt"
    FROM public.scanviora_batch`;
const ITEM_SELECT = `
  SELECT id, "batchId", "workspaceId", "originalName", "mimeType", "sizeBytes",
         sha256, status, attempts, "maxAttempts", "documentType", recognition,
         review, "matchCandidates", "selectedPersonId", "groupId",
         "duplicateOfItemId", "errorCode", "errorMessage", "personId",
         "personDocumentId", "scanId", "createdAt", "updatedAt"
    FROM public.scanviora_batch_item`;

export class BatchRepository {
  constructor(private readonly pool: Pool) {}

  get clientPool(): Pool {
    return this.pool;
  }

  async createBatch(workspaceId: string, userId: string, idempotencyKey: string): Promise<BatchView> {
    const id = randomUUID();
    const key = cleanText(idempotencyKey, 128);
    if (!/^[a-zA-Z0-9_.:-]{8,128}$/.test(key)) {
      throw new BatchDomainError(400, 'IDEMPOTENCY_KEY_INVALID', 'Idempotency-Key must contain 8-128 safe characters');
    }
    const result = await this.pool.query<BatchRow>(
      `INSERT INTO public.scanviora_batch
         (id, "workspaceId", "createdBy", "idempotencyKey")
       VALUES ($1, $2, $3, $4)
       ON CONFLICT ("workspaceId", "idempotencyKey") DO NOTHING
       RETURNING id, "workspaceId", status, "totalFiles", "createdAt", "updatedAt"`,
      [id, workspaceId, userId, key],
    );
    const row = result.rows[0] ?? (await this.pool.query<BatchRow>(
      `${BATCH_SELECT} WHERE "workspaceId" = $1 AND "idempotencyKey" = $2`,
      [workspaceId, key],
    )).rows[0];
    if (!row) throw new BatchDomainError(503, 'BATCH_CREATE_FAILED', 'Could not create import batch');
    return this.getBatch(workspaceId, row.id);
  }

  async listBatches(workspaceId: string): Promise<Array<{
    id: string;
    status: BatchItemStatus;
    createdAt: string;
    updatedAt: string;
    items: number;
    processed: number;
    progress: number;
  }>> {
    const result = await this.pool.query<{
      id: string;
      status: BatchItemStatus;
      createdAt: Date | string;
      updatedAt: Date | string;
      items: string | number;
      processed: string | number;
      progress: string | number;
    }>(
      `SELECT b.id, b.status, b."createdAt", b."updatedAt",
              count(i.id) AS items,
              count(i.id) FILTER (WHERE i.status IN ('review','completed','failed','cancelled')) AS processed,
              COALESCE(round(avg(
                CASE i.status
                  WHEN 'processing' THEN 45
                  WHEN 'review' THEN 100
                  WHEN 'completed' THEN 100
                  WHEN 'failed' THEN 100
                  ELSE 0
                END
              )), 0) AS progress
         FROM public.scanviora_batch b
         LEFT JOIN public.scanviora_batch_item i
           ON i."batchId" = b.id AND i."workspaceId" = b."workspaceId"
        WHERE b."workspaceId" = $1
        GROUP BY b.id
        ORDER BY b."createdAt" DESC
        LIMIT 50`,
      [workspaceId],
    );
    return result.rows.map(row => ({
      id: row.id,
      status: row.status,
      createdAt: iso(row.createdAt),
      updatedAt: iso(row.updatedAt),
      items: Number(row.items),
      processed: Number(row.processed),
      progress: Number(row.progress),
    }));
  }

  async getBatch(workspaceId: string, batchId: string): Promise<BatchView> {
    const batchResult = await this.pool.query<BatchRow>(
      `${BATCH_SELECT} WHERE "workspaceId" = $1 AND id = $2`,
      [workspaceId, batchId],
    );
    const batch = batchResult.rows[0];
    if (!batch) throw new BatchDomainError(404, 'BATCH_NOT_FOUND', 'Batch not found');
    const [itemsResult, groupsResult] = await Promise.all([
      this.pool.query<ItemRow>(
        `${ITEM_SELECT} WHERE "workspaceId" = $1 AND "batchId" = $2 ORDER BY "createdAt", id`,
        [workspaceId, batchId],
      ),
      this.pool.query<GroupRow>(
        `SELECT id, kind, "personId", "firstName", "lastName", "birthDate", confirmed
           FROM public.scanviora_batch_group
          WHERE "workspaceId" = $1 AND "batchId" = $2
          ORDER BY "createdAt", id`,
        [workspaceId, batchId],
      ),
    ]);
    const items = itemsResult.rows.map(mapItem);
    return {
      id: batch.id,
      status: batch.status,
      createdAt: iso(batch.createdAt),
      updatedAt: iso(batch.updatedAt),
      totalFiles: batch.totalFiles,
      progress: batchProgress(items),
      items,
      groups: groupsResult.rows.map(mapGroup),
    };
  }

  async getItem(workspaceId: string, batchId: string, itemId: string): Promise<ItemRow> {
    const result = await this.pool.query<ItemRow>(
      `${ITEM_SELECT} WHERE "workspaceId" = $1 AND "batchId" = $2 AND id = $3`,
      [workspaceId, batchId, itemId],
    );
    if (!result.rows[0]) throw new BatchDomainError(404, 'ITEM_NOT_FOUND', 'File not found');
    return result.rows[0];
  }

  async registerItem(params: {
    workspaceId: string;
    batchId: string;
    itemId: string;
    originalName: string;
    mimeType: SupportedDocumentMime;
    sizeBytes: number;
    sha256: string;
  }): Promise<{ item: BatchItem; duplicate: boolean }> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const batchResult = await client.query<BatchRow>(
        `${BATCH_SELECT} WHERE "workspaceId" = $1 AND id = $2 FOR UPDATE`,
        [params.workspaceId, params.batchId],
      );
      const batch = batchResult.rows[0];
      if (!batch) throw new BatchDomainError(404, 'BATCH_NOT_FOUND', 'Batch not found');
      if (batch.status === 'cancelled') {
        throw new BatchDomainError(409, 'BATCH_CANCELLED', 'Batch was cancelled');
      }
      if (batch.status === 'completed') {
        throw new BatchDomainError(409, 'BATCH_COMPLETED', 'Completed batch cannot accept files');
      }
      if (batch.totalFiles >= 100) {
        throw new BatchDomainError(409, 'BATCH_LIMIT', 'Maximum 100 files per batch');
      }
      // Serialize registration and final commit for the same tenant/file.
      // This closes the race where two different batches could otherwise insert
      // the same source before either completed its cross-batch duplicate check.
      await client.query(
        'SELECT pg_advisory_xact_lock(hashtextextended($1, 0))',
        [`scanviora-batch-file:${params.workspaceId}:${params.sha256}`],
      );
      const duplicateResult = await client.query<ItemRow>(
        `${ITEM_SELECT} WHERE "batchId" = $1 AND sha256 = $2`,
        [params.batchId, params.sha256],
      );
      if (duplicateResult.rows[0]) {
        await client.query('COMMIT');
        return { item: mapItem(duplicateResult.rows[0]), duplicate: true };
      }
      const otherBatchDuplicate = await client.query<{
        batchId: string;
        itemId: string;
      }>(
        `SELECT i."batchId", i.id AS "itemId"
           FROM public.scanviora_batch_item i
           JOIN public.scanviora_batch b
             ON b.id = i."batchId" AND b."workspaceId" = i."workspaceId"
          WHERE i."workspaceId" = $1 AND i.sha256 = $2
            AND i."batchId" <> $3
          ORDER BY i."createdAt", i.id
          LIMIT 1`,
        [params.workspaceId, params.sha256, params.batchId],
      );
      if (otherBatchDuplicate.rows[0]) {
        const existing = otherBatchDuplicate.rows[0];
        throw new BatchDomainError(
          409,
          'DUPLICATE_BATCH_FILE',
          'This file already exists in another batch; open that batch instead of importing a copy',
          {
            duplicate: true,
            batchId: existing.batchId,
            itemId: existing.itemId,
          },
        );
      }
      const inserted = await client.query<ItemRow>(
        `INSERT INTO public.scanviora_batch_item
           (id, "batchId", "workspaceId", "originalName", "mimeType",
            "sizeBytes", sha256)
         VALUES ($1,$2,$3,$4,$5,$6,$7)
         RETURNING *`,
        [
          params.itemId,
          params.batchId,
          params.workspaceId,
          params.originalName,
          params.mimeType,
          params.sizeBytes,
          params.sha256,
        ],
      );
      await client.query(
        `UPDATE public.scanviora_batch
            SET "totalFiles" = "totalFiles" + 1,
                status = CASE WHEN status = 'queued' THEN 'processing' ELSE status END,
                "updatedAt" = now()
          WHERE id = $1 AND "workspaceId" = $2`,
        [params.batchId, params.workspaceId],
      );
      await client.query('COMMIT');
      const selected = await this.pool.query<ItemRow>(
        `${ITEM_SELECT} WHERE id = $1 AND "workspaceId" = $2`,
        [inserted.rows[0].id, params.workspaceId],
      );
      return { item: mapItem(selected.rows[0]), duplicate: false };
    } catch (error) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }

  async updateItemReview(params: {
    workspaceId: string;
    batchId: string;
    itemId: string;
    review: ReviewData;
    candidates: MatchSuggestion;
  }): Promise<BatchItem> {
    const result = await this.pool.query<ItemRow>(
      `UPDATE public.scanviora_batch_item
          SET review = $4::jsonb,
              "documentType" = $5,
              "matchCandidates" = $6::jsonb,
              "selectedPersonId" = (
                SELECT "personId" FROM public.scanviora_batch_group
                 WHERE id = public.scanviora_batch_item."groupId"
                   AND "workspaceId" = $1 AND "batchId" = $2
              ),
              "updatedAt" = now()
        WHERE "workspaceId" = $1 AND "batchId" = $2 AND id = $3
          AND status IN ('review','completed')
        RETURNING *`,
      [
        params.workspaceId,
        params.batchId,
        params.itemId,
        JSON.stringify(params.review),
        params.review.documentType,
        JSON.stringify(params.candidates),
      ],
    );
    if (!result.rows[0]) {
      throw new BatchDomainError(409, 'REVIEW_NOT_AVAILABLE', 'Item is not ready for review');
    }
    return mapItem(result.rows[0]);
  }

  async createGroup(params: {
    workspaceId: string;
    batchId: string;
    kind: 'existing' | 'new';
    personId?: string | null;
    firstName: string;
    lastName: string;
    birthDate: string;
  }): Promise<BatchGroup> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const batch = await client.query(
        `SELECT id FROM public.scanviora_batch
          WHERE id = $1 AND "workspaceId" = $2 AND status <> 'cancelled'
          FOR UPDATE`,
        [params.batchId, params.workspaceId],
      );
      if (!batch.rowCount) throw new BatchDomainError(404, 'BATCH_NOT_FOUND', 'Batch not found');
      let firstName = cleanText(params.firstName, 120);
      let lastName = cleanText(params.lastName, 120);
      let birthDate = cleanText(params.birthDate, 10);
      let personId: string | null = null;
      if (params.kind === 'existing') {
        if (!params.personId) {
          throw new BatchDomainError(400, 'PERSON_REQUIRED', 'Choose an existing person');
        }
        const person = await client.query<{
          id: string;
          firstName: string;
          lastName: string;
          birthDate: Date | null;
        }>(
          `SELECT p.id, p."firstName", p."lastName", p."birthDate"
             FROM public.person p
            WHERE p.id = $1 AND p."workspaceId" = $2
              AND NOT EXISTS (
                SELECT 1 FROM public.scanviora_person_trash t
                 WHERE t."personId" = p.id::text AND t."workspaceId" = p."workspaceId"::text
              )
            LIMIT 1`,
          [params.personId, params.workspaceId],
        );
        const owner = person.rows[0];
        if (!owner) throw new BatchDomainError(404, 'PERSON_NOT_FOUND', 'Person unavailable');
        firstName = owner.firstName;
        lastName = owner.lastName;
        birthDate = dateOnly(owner.birthDate);
        personId = owner.id;
      } else {
        if (!firstName || !lastName || !/^\d{4}-\d{2}-\d{2}$/.test(birthDate)) {
          throw new BatchDomainError(400, 'IDENTITY_REQUIRED', 'Name, surname and date of birth are required');
        }
      }
      const duplicate = await client.query<GroupRow>(
        `SELECT id, kind, "personId", "firstName", "lastName", "birthDate", confirmed
           FROM public.scanviora_batch_group
          WHERE "workspaceId" = $1 AND "batchId" = $2
            AND (
              ($3::text IS NOT NULL AND "personId" = $3)
              OR (
                kind = 'new'
                AND lower("firstName") = lower($4)
                AND lower("lastName") = lower($5)
                AND "birthDate" = $6::date
              )
            )
          LIMIT 1`,
        [params.workspaceId, params.batchId, personId, firstName, lastName, birthDate || null],
      );
      if (duplicate.rows[0]) {
        await client.query('COMMIT');
        return mapGroup(duplicate.rows[0]);
      }
      const group = await client.query<GroupRow>(
        `INSERT INTO public.scanviora_batch_group
           (id, "batchId", "workspaceId", kind, "personId",
            "firstName", "lastName", "birthDate", confirmed)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,true)
         RETURNING id, kind, "personId", "firstName", "lastName", "birthDate", confirmed`,
        [
          randomUUID(),
          params.batchId,
          params.workspaceId,
          params.kind,
          personId,
          firstName,
          lastName,
          birthDate || null,
        ],
      );
      await client.query(
        `UPDATE public.scanviora_batch SET "updatedAt" = now()
          WHERE id = $1 AND "workspaceId" = $2`,
        [params.batchId, params.workspaceId],
      );
      await client.query('COMMIT');
      return mapGroup(group.rows[0]);
    } catch (error) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }

  async assignGroup(
    workspaceId: string,
    batchId: string,
    groupId: string,
    itemIds: string[],
  ): Promise<void> {
    const uniqueIds = [...new Set(itemIds)];
    if (!uniqueIds.length || uniqueIds.length > 100) {
      throw new BatchDomainError(400, 'ITEMS_REQUIRED', 'Choose 1-100 reviewed files');
    }
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const group = await client.query<GroupRow>(
        `SELECT id, kind, "personId", "firstName", "lastName", "birthDate", confirmed
           FROM public.scanviora_batch_group
          WHERE id = $1 AND "batchId" = $2 AND "workspaceId" = $3`,
        [groupId, batchId, workspaceId],
      );
      if (!group.rows[0]) throw new BatchDomainError(404, 'GROUP_NOT_FOUND', 'Owner group not found');
      const items = await client.query<ItemRow>(
        `${ITEM_SELECT}
          WHERE "workspaceId" = $1 AND "batchId" = $2 AND id = ANY($3::uuid[])
          FOR UPDATE`,
        [workspaceId, batchId, uniqueIds],
      );
      if (items.rows.length !== uniqueIds.length) {
        throw new BatchDomainError(404, 'ITEM_NOT_FOUND', 'One or more files were not found');
      }
      if (items.rows.some(item => item.status !== 'review' && item.status !== 'completed')) {
        throw new BatchDomainError(409, 'ITEM_NOT_REVIEWABLE', 'Only processed files can be assigned');
      }
      const owner = mapGroup(group.rows[0]);
      for (const item of items.rows) {
        const mapped = mapItem(item);
        const fields = mapped.fields;
        if (fields.firstName && fields.lastName) {
          const nameMatches = normalizeIdentityText(fields.firstName) === normalizeIdentityText(owner.firstName)
            && normalizeIdentityText(fields.lastName) === normalizeIdentityText(owner.lastName);
          if (!nameMatches) {
            throw new BatchDomainError(409, 'OWNER_NAME_CONFLICT', `Recognized owner differs in ${item.originalName}`);
          }
        }
        if (fields.birthDate && owner.birthDate && fields.birthDate !== owner.birthDate) {
          throw new BatchDomainError(409, 'OWNER_DOB_CONFLICT', `Recognized date of birth differs in ${item.originalName}`);
        }
      }
      await client.query(
        `UPDATE public.scanviora_batch_item
            SET "groupId" = $1, "selectedPersonId" = $2, "updatedAt" = now()
          WHERE "workspaceId" = $3 AND "batchId" = $4 AND id = ANY($5::uuid[])`,
        [groupId, owner.personId, workspaceId, batchId, uniqueIds],
      );
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }

  async autoAssignRecognizedItems(
    workspaceId: string,
    batchId: string,
  ): Promise<{ assigned: number; unresolved: number; groups: number }> {
    const batch = await this.getBatch(workspaceId, batchId);
    if (batch.status === 'cancelled') {
      throw new BatchDomainError(409, 'BATCH_CANCELLED', 'Cancelled batch cannot be changed');
    }
    const people = await this.pool.query<{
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
    const groupCache = new Map<string, BatchGroup>();
    let assigned = 0;
    let unresolved = 0;

    for (const item of batch.items) {
      if (item.groupId || (item.status !== 'review' && item.status !== 'completed')) continue;
      const fields = item.fields;
      const suggested = item.match.candidates.filter(candidate => candidate.suggested);
      let owner: { kind: 'existing' | 'new'; personId?: string; firstName: string; lastName: string; birthDate: string } | null = null;

      if (suggested.length === 1) {
        const candidate = suggested[0];
        owner = {
          kind: 'existing',
          personId: candidate.personId,
          firstName: candidate.firstName,
          lastName: candidate.lastName,
          birthDate: candidate.birthDate,
        };
      } else if (suggested.length === 0 && fields.firstName && fields.lastName && fields.birthDate) {
        const firstName = normalizeIdentityText(fields.firstName);
        const lastName = normalizeIdentityText(fields.lastName);
        const exact = people.rows.filter(person =>
          normalizeIdentityText(person.firstName) === firstName
          && normalizeIdentityText(person.lastName) === lastName
          && dateOnly(person.birthDate) === fields.birthDate);
        if (exact.length === 1) {
          owner = {
            kind: 'existing',
            personId: exact[0].id,
            firstName: exact[0].firstName,
            lastName: exact[0].lastName,
            birthDate: fields.birthDate,
          };
        } else if (exact.length === 0) {
          owner = {
            kind: 'new',
            firstName: fields.firstName,
            lastName: fields.lastName,
            birthDate: fields.birthDate,
          };
        }
      }

      if (!owner) {
        unresolved += 1;
        continue;
      }

      const key = owner.kind === 'existing'
        ? `existing:${owner.personId}`
        : `new:${normalizeIdentityText(owner.firstName)}:${normalizeIdentityText(owner.lastName)}:${owner.birthDate}`;
      let group = groupCache.get(key);
      if (!group) {
        group = await this.createGroup({
          workspaceId,
          batchId,
          kind: owner.kind,
          personId: owner.personId,
          firstName: owner.firstName,
          lastName: owner.lastName,
          birthDate: owner.birthDate,
        });
        groupCache.set(key, group);
      }
      await this.assignGroup(workspaceId, batchId, group.id, [item.id]);
      assigned += 1;
    }

    return { assigned, unresolved, groups: groupCache.size };
  }

  async rejectCandidate(
    workspaceId: string,
    batchId: string,
    itemId: string,
    personId: string,
  ): Promise<BatchItem> {
    const result = await this.pool.query<ItemRow>(
      `UPDATE public.scanviora_batch_item
          SET review = jsonb_set(
                COALESCE(review, '{}'::jsonb),
                '{rejectedPersonIds}',
                (
                  SELECT to_jsonb(array_agg(DISTINCT value))
                    FROM jsonb_array_elements_text(
                      COALESCE(review->'rejectedPersonIds', '[]'::jsonb)
                      || to_jsonb(ARRAY[$4]::text[])
                    ) AS value
                )
              ),
              "updatedAt" = now()
        WHERE "workspaceId" = $1 AND "batchId" = $2 AND id = $3
        RETURNING *`,
      [workspaceId, batchId, itemId, personId],
    );
    if (!result.rows[0]) throw new BatchDomainError(404, 'ITEM_NOT_FOUND', 'File not found');
    return mapItem(result.rows[0]);
  }

  async retryItem(workspaceId: string, batchId: string, itemId: string): Promise<BatchItem> {
    const result = await this.pool.query<ItemRow>(
      `UPDATE public.scanviora_batch_item
          SET status = 'queued', progress = 0, attempts = 0,
              "nextAttemptAt" = now(), "errorCode" = NULL, "errorMessage" = NULL,
              "startedAt" = NULL, "finishedAt" = NULL, "lockToken" = NULL,
              "updatedAt" = now()
        WHERE "workspaceId" = $1 AND "batchId" = $2 AND id = $3
          AND status IN ('failed','cancelled','review')
        RETURNING *`,
      [workspaceId, batchId, itemId],
    );
    if (!result.rows[0]) {
      throw new BatchDomainError(409, 'RETRY_NOT_ALLOWED', 'This file cannot be retried');
    }
    await this.refreshBatchStatus(workspaceId, batchId);
    return mapItem(result.rows[0]);
  }

  async resumeBatch(workspaceId: string, batchId: string, retryFailed: boolean): Promise<{
    requeued: number;
    recovered: number;
  }> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const batch = await client.query<{ id: string; status: BatchItemStatus }>(
        `SELECT id, status
           FROM public.scanviora_batch
          WHERE id = $1 AND "workspaceId" = $2 AND status <> 'completed'
          FOR UPDATE`,
        [batchId, workspaceId],
      );
      if (!batch.rows[0]) throw new BatchDomainError(404, 'BATCH_NOT_FOUND', 'Batch not found');
      const itemCount = await client.query<{ count: string }>(
        `SELECT count(*) AS count
           FROM public.scanviora_batch_item
          WHERE "workspaceId" = $1 AND "batchId" = $2`,
        [workspaceId, batchId],
      );
      const hasItems = Number(itemCount.rows[0]?.count ?? 0) > 0;
      await client.query(
        `UPDATE public.scanviora_batch
            SET status = $3, "cancelledAt" = NULL, "updatedAt" = now()
          WHERE id = $1 AND "workspaceId" = $2`,
        [batchId, workspaceId, hasItems ? 'processing' : 'queued'],
      );
      const recovered = await client.query(
        `UPDATE public.scanviora_batch_item
            SET status = 'queued', progress = 0, "lockToken" = NULL,
                "nextAttemptAt" = now(), "updatedAt" = now()
          WHERE "workspaceId" = $1 AND "batchId" = $2
            AND status = 'processing'
            AND "startedAt" < now() - interval '10 minutes'
          RETURNING id`,
        [workspaceId, batchId],
      );
      const retries = await client.query(
        `UPDATE public.scanviora_batch_item
            SET status = 'queued', progress = 0, attempts = 0,
                "errorCode" = NULL, "errorMessage" = NULL,
                "nextAttemptAt" = now(), "updatedAt" = now()
          WHERE "workspaceId" = $1 AND "batchId" = $2
            AND (status = 'cancelled' OR ($3::boolean AND status = 'failed'))
          RETURNING id`,
        [workspaceId, batchId, retryFailed],
      );
      const queued = await client.query<{ count: string }>(
        `SELECT count(*) AS count FROM public.scanviora_batch_item
          WHERE "workspaceId" = $1 AND "batchId" = $2 AND status = 'queued'`,
        [workspaceId, batchId],
      );
      await client.query('COMMIT');
      return {
        requeued: Number(queued.rows[0]?.count ?? 0),
        recovered: Number(recovered.rowCount ?? 0) + Number(retries.rowCount ?? 0),
      };
    } catch (error) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }

  async cancelBatch(workspaceId: string, batchId: string): Promise<void> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const batch = await client.query(
        `UPDATE public.scanviora_batch
            SET status = 'cancelled', "cancelledAt" = now(), "updatedAt" = now()
          WHERE id = $1 AND "workspaceId" = $2 AND status <> 'completed'
          RETURNING id`,
        [batchId, workspaceId],
      );
      if (!batch.rowCount) throw new BatchDomainError(409, 'CANCEL_NOT_ALLOWED', 'Batch cannot be cancelled');
      await client.query(
        `UPDATE public.scanviora_batch_item
            SET status = 'cancelled', "lockToken" = NULL, "finishedAt" = now(),
                "updatedAt" = now()
          WHERE "workspaceId" = $1 AND "batchId" = $2
            AND status IN ('queued','processing','review')`,
        [workspaceId, batchId],
      );
      await client.query(
        `INSERT INTO public.scanviora_batch_event
           ("workspaceId", "batchId", event)
         VALUES ($1,$2,'batch.cancelled')`,
        [workspaceId, batchId],
      );
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }

  async claimNextItem(lockToken: string): Promise<QueueClaim | null> {
    const result = await this.pool.query<QueueClaim>(
      `WITH candidate AS (
         SELECT i.id
           FROM public.scanviora_batch_item i
           JOIN public.scanviora_batch b
             ON b.id = i."batchId" AND b."workspaceId" = i."workspaceId"
          WHERE i.status = 'queued'
            AND i."nextAttemptAt" <= now()
            AND b.status NOT IN ('cancelled','completed')
          ORDER BY i."nextAttemptAt", i."createdAt"
          FOR UPDATE OF i SKIP LOCKED
          LIMIT 1
       )
       UPDATE public.scanviora_batch_item i
          SET status = 'processing', progress = 45,
              attempts = i.attempts + 1, "startedAt" = now(),
              "lockToken" = $1, "updatedAt" = now()
         FROM candidate
        WHERE i.id = candidate.id
        RETURNING i.*, i."lockToken"`,
      [lockToken],
    );
    return result.rows[0] ?? null;
  }

  async recoverExpiredLeases(workspaceId?: string): Promise<number> {
    const result = await this.pool.query(
      `UPDATE public.scanviora_batch_item
          SET status = CASE WHEN attempts >= "maxAttempts" THEN 'failed' ELSE 'queued' END,
              progress = CASE WHEN attempts >= "maxAttempts" THEN 100 ELSE 0 END,
              "errorCode" = CASE WHEN attempts >= "maxAttempts" THEN 'PROCESSING_LEASE_EXPIRED' ELSE NULL END,
              "errorMessage" = CASE WHEN attempts >= "maxAttempts" THEN 'Processing was interrupted by a server restart' ELSE NULL END,
              "finishedAt" = CASE WHEN attempts >= "maxAttempts" THEN now() ELSE NULL END,
              "lockToken" = NULL,
              "nextAttemptAt" = now(),
              "updatedAt" = now()
        WHERE status = 'processing'
          AND "startedAt" < now() - interval '10 minutes'
          AND ($1::text IS NULL OR "workspaceId" = $1)
        RETURNING "batchId", "workspaceId"`,
      [workspaceId ?? null],
    );
    const batches = new Set(result.rows.map(row => `${row.workspaceId}:${row.batchId}`));
    for (const value of batches) {
      const [workspaceId, batchId] = value.split(':');
      await this.refreshBatchStatus(workspaceId, batchId);
    }
    return result.rowCount ?? 0;
  }

  async markRecognition(params: {
    workspaceId: string;
    batchId: string;
    itemId: string;
    recognition: ItemRecognition;
    match: MatchSuggestion;
  }): Promise<void> {
    const review: ReviewData = {
      documentType: normalizeDocumentType(
        params.recognition.documentType,
      ),
      fields: params.recognition.fields,
      specialtyData: params.recognition.specialtyData,
      rejectedPersonIds: [],
      notes: '',
    };
    await this.pool.query(
      `UPDATE public.scanviora_batch_item
          SET status = 'review', progress = 100,
              "documentType" = $4, recognition = $5::jsonb,
              review = $6::jsonb, "matchCandidates" = $7::jsonb,
              "errorCode" = NULL, "errorMessage" = NULL,
              "finishedAt" = now(), "lockToken" = NULL, "updatedAt" = now()
        WHERE "workspaceId" = $1 AND "batchId" = $2 AND id = $3
          AND status = 'processing' AND "lockToken" IS NOT NULL`,
      [
        params.workspaceId,
        params.batchId,
        params.itemId,
        review.documentType,
        JSON.stringify(params.recognition),
        JSON.stringify(review),
        JSON.stringify(params.match),
      ],
    );
    await this.refreshBatchStatus(params.workspaceId, params.batchId);
  }

  async markRetryableFailure(params: {
    workspaceId: string;
    batchId: string;
    itemId: string;
    code: string;
    message: string;
    attempts: number;
    maxAttempts: number;
    retryAllowed: boolean;
  }): Promise<'queued' | 'failed'> {
    const shouldRetry = params.retryAllowed && params.attempts < params.maxAttempts;
    const delaySeconds = Math.min(60, 2 ** Math.max(1, params.attempts) * 2);
    await this.pool.query(
      `UPDATE public.scanviora_batch_item
          SET status = $4, progress = $5,
              "errorCode" = CASE WHEN $4 = 'failed' THEN $6 ELSE NULL END,
              "errorMessage" = CASE WHEN $4 = 'failed' THEN $7 ELSE NULL END,
              "nextAttemptAt" = CASE WHEN $4 = 'queued' THEN now() + ($8 * interval '1 second') ELSE now() END,
              "finishedAt" = CASE WHEN $4 = 'failed' THEN now() ELSE NULL END,
              "lockToken" = NULL, "updatedAt" = now()
        WHERE "workspaceId" = $1 AND "batchId" = $2 AND id = $3
          AND status = 'processing'`,
      [
        params.workspaceId,
        params.batchId,
        params.itemId,
        shouldRetry ? 'queued' : 'failed',
        shouldRetry ? 0 : 100,
        cleanText(params.code, 80),
        cleanText(params.message, 240),
        delaySeconds,
      ],
    );
    await this.refreshBatchStatus(params.workspaceId, params.batchId);
    return shouldRetry ? 'queued' : 'failed';
  }

  async refreshBatchStatus(workspaceId: string, batchId: string): Promise<void> {
    const batch = await this.pool.query<BatchRow>(
      `${BATCH_SELECT} WHERE "workspaceId" = $1 AND id = $2`,
      [workspaceId, batchId],
    );
    if (!batch.rows[0]) return;
    const items = await this.pool.query<{ status: BatchItemStatus }>(
      `SELECT status FROM public.scanviora_batch_item
        WHERE "workspaceId" = $1 AND "batchId" = $2`,
      [workspaceId, batchId],
    );
    const next = deriveBatchStatus(batch.rows[0].status, items.rows);
    await this.pool.query(
      `UPDATE public.scanviora_batch SET status = $3, "updatedAt" = now()
        WHERE "workspaceId" = $1 AND id = $2`,
      [workspaceId, batchId, next],
    );
  }

  async getCachedRecognition(
    workspaceId: string,
    sha256: string,
  ): Promise<ItemRecognition | null> {
    const result = await this.pool.query<{
      recognition: unknown;
      documentType: string;
    }>(
      `SELECT recognition, "documentType"
         FROM public.scanviora_ocr_cache
        WHERE "workspaceId" = $1 AND sha256 = $2 AND "expiresAt" > now()`,
      [workspaceId, sha256],
    );
    if (!result.rows[0]) return null;
    return parseRecognition(
      result.rows[0].recognition,
      result.rows[0].documentType,
    );
  }

  async cacheRecognition(
    workspaceId: string,
    sha256: string,
    mimeType: SupportedDocumentMime,
    recognition: ItemRecognition,
    model: string,
  ): Promise<void> {
    await this.pool.query(
      `INSERT INTO public.scanviora_ocr_cache
         ("workspaceId", sha256, "mimeType", "documentType", recognition,
          provider, model, "expiresAt")
       VALUES ($1,$2,$3,$4,$5::jsonb,'gemini',$6,now() + interval '30 days')
       ON CONFLICT ("workspaceId", sha256) DO UPDATE
         SET "documentType" = EXCLUDED."documentType",
             recognition = EXCLUDED.recognition,
             model = EXCLUDED.model,
             "createdAt" = now(),
             "expiresAt" = now() + interval '30 days'`,
      [
        workspaceId,
        sha256,
        mimeType,
        normalizeDocumentType(
          recognition.documentType,
        ),
        JSON.stringify(recognition),
        cleanText(model, 100),
      ],
    );
  }

  async findMatchCandidates(
    workspaceId: string,
    fields: Fields,
    documentType: DocumentType,
    specialtyData: SpecialtyData,
  ): Promise<MatchSuggestion> {
    const result = await this.pool.query<PersonWithDocuments>(
      `SELECT p.id, p."firstName", p."lastName", p."birthDate",
              COALESCE(
                jsonb_agg(DISTINCT jsonb_build_object(
                  'documentType', d."documentType",
                  'documentNumber', d."documentNumber",
                  'issuingCountry', d."issuingCountry"
                )) FILTER (WHERE d.id IS NOT NULL),
                '[]'::jsonb
              ) AS documents
         FROM public.person p
         LEFT JOIN public."personDocument" d
           ON d."personId" = p.id AND d."workspaceId" = p."workspaceId"
          AND d."deletedAt" IS NULL
        WHERE p."workspaceId" = $1
          AND NOT EXISTS (
            SELECT 1 FROM public.scanviora_person_trash t
             WHERE t."personId" = p.id::text AND t."workspaceId" = p."workspaceId"::text
          )
        GROUP BY p.id
        ORDER BY p."lastName", p."firstName"
        LIMIT 5000`,
      [workspaceId],
    );
    const firstName = normalizeIdentityText(fields.firstName);
    const lastName = normalizeIdentityText(fields.lastName);
    const documentNumber = normalizeIdentityText(fields.documentNumber);
    const issuingCountry = normalizeIdentityText(fields.issuingCountry);
    const candidates: MatchCandidate[] = [];
    for (const person of result.rows) {
      const nameMatch = Boolean(firstName && lastName
        && normalizeIdentityText(person.firstName) === firstName
        && normalizeIdentityText(person.lastName) === lastName);
      const birthDate = dateOnly(person.birthDate);
      const birthMatch = Boolean(fields.birthDate && birthDate && fields.birthDate === birthDate);
      const documents = Array.isArray(person.documents) ? person.documents : [];
      const documentMatch = Boolean(documentNumber && documents.some(document =>
        normalizeIdentityText(document.documentType) === normalizeIdentityText(documentType)
        && normalizeIdentityText(document.documentNumber) === documentNumber
        && normalizeIdentityText(document.issuingCountry) === issuingCountry));
      const documentReference = Boolean(documentNumber && documentType === 'visa'
        && documents.some(document =>
          normalizeIdentityText(document.documentType) !== normalizeIdentityText(documentType)
          && normalizeIdentityText(document.documentNumber) === documentNumber));
      const insuredMatch = Boolean(
        specialtyData.insuredNumber
        && documentType === 'insurance'
        && documents.some(document =>
          normalizeIdentityText(document.documentType) === 'insurance'
          && normalizeIdentityText(document.documentNumber) === normalizeIdentityText(specialtyData.insuredNumber)),
      );
      if (!nameMatch && !documentMatch && !documentReference && !insuredMatch) continue;
      const evidence: string[] = [];
      if (nameMatch) evidence.push('ФИО совпадает');
      if (birthMatch) evidence.push('Дата рождения совпадает');
      if (documentMatch) evidence.push('Тип, номер и страна документа совпадают');
      if (documentReference) evidence.push('Номер документа указан в визе');
      if (insuredMatch) evidence.push('Номер застрахованного совпадает');
      const conflictingBirth = Boolean(fields.birthDate && birthDate && fields.birthDate !== birthDate);
      const suggested = !conflictingBirth && (
        (documentMatch && nameMatch)
        || (documentReference && nameMatch)
        || (nameMatch && birthMatch)
        || (insuredMatch && nameMatch)
      );
      const score = Number(nameMatch) + Number(birthMatch)
        + 3 * Number(documentMatch || documentReference) + 3 * Number(insuredMatch);
      candidates.push({
        personId: person.id,
        firstName: person.firstName,
        lastName: person.lastName,
        birthDate,
        score,
        suggested,
        evidence,
        reason: conflictingBirth
          ? 'ФИО совпадает, но дата рождения различается'
          : suggested
            ? 'Совпадение подтверждено несколькими признаками'
            : 'Есть частичное совпадение; выберите владельца вручную',
      });
    }
    candidates.sort((left, right) => right.score - left.score);
    const suggested = candidates.filter(candidate => candidate.suggested);
    if (suggested.length > 1) {
      return {
        kind: 'ambiguous',
        reason: 'Несколько карточек имеют сильные совпадения',
        candidates: candidates.slice(0, 10),
      };
    }
    if (candidates.length) {
      return {
        kind: 'candidate',
        reason: suggested.length === 1
          ? 'Найдена возможная существующая карточка'
          : 'Найдены частичные совпадения; окончательное решение за вами',
        candidates: candidates.slice(0, 10),
      };
    }
    return { kind: 'none', reason: 'Подходящей существующей карточки не найдено', candidates: [] };
  }

  async transaction<T>(task: (client: PoolClient) => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const result = await task(client);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }

  async getQueueCounts(workspaceId: string): Promise<Record<string, number>> {
    const result = await this.pool.query<{ status: BatchItemStatus; count: string }>(
      `SELECT status, count(*) AS count
         FROM public.scanviora_batch_item
        WHERE "workspaceId" = $1
        GROUP BY status`,
      [workspaceId],
    );
    const counts: Record<string, number> = {
      queued: 0,
      processing: 0,
      review: 0,
      completed: 0,
      failed: 0,
      cancelled: 0,
    };
    for (const row of result.rows) counts[row.status] = Number(row.count);
    return counts;
  }

  async listPendingSourceCleanup(limit = 50): Promise<Array<{
    workspaceId: string;
    batchId: string;
    itemId: string;
    mimeType: SupportedDocumentMime;
  }>> {
    const result = await this.pool.query<{
      workspaceId: string;
      batchId: string;
      id: string;
      mimeType: SupportedDocumentMime;
    }>(
      `SELECT "workspaceId", "batchId", id, "mimeType"
         FROM public.scanviora_batch_item
        WHERE status = 'completed' AND "sourceDeletedAt" IS NULL
        ORDER BY "finishedAt"
        LIMIT $1`,
      [Math.max(1, Math.min(limit, 200))],
    );
    return result.rows.map(row => ({
      workspaceId: row.workspaceId,
      batchId: row.batchId,
      itemId: row.id,
      mimeType: row.mimeType,
    }));
  }

  async markSourceDeleted(workspaceId: string, batchId: string, itemId: string): Promise<void> {
    await this.pool.query(
      `UPDATE public.scanviora_batch_item
          SET "sourceDeletedAt" = COALESCE("sourceDeletedAt", now())
        WHERE "workspaceId" = $1 AND "batchId" = $2 AND id = $3
          AND status = 'completed'`,
      [workspaceId, batchId, itemId],
    );
  }
}

export function fieldsForRecognition(
  result: import('../local-ai/geminiOcrCore').GeminiOcrResponse,
): {
  fields: Fields;
  specialtyData: SpecialtyData;
  documentType: DocumentType;
  recognition: ItemRecognition;
} {
  const fields = fieldsFromUnknown(result.result.fields);
  const specialtyData = specialtyFromUnknown(result.result.specialtyData);
  const documentType = normalizeDocumentType(result.result.documentType);
  const recognition: ItemRecognition = {
    documentType,
    fields,
    specialtyData,
    warnings: result.extractionWarnings,
    quality: result.quality,
    provider: 'gemini',
    model: result.model,
    evidence: result.result.evidence,
    holderRole: result.result.holderRole,
    mrzRead: result.mrzRead,
    sourceFields: fieldsFromUnknown(result.result.sourceFields),
    pages: result.specialData?.pages ?? null,
  };
  return { fields, specialtyData, documentType, recognition };
}

export function emptyFields(): Fields {
  return blankFields();
}
