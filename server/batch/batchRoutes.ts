import { createHash, randomUUID } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { mkdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { fromNodeHeaders } from 'better-auth/node';
import { Pool } from 'pg';
import { auth } from '../auth/auth';
import {
  inspectDocument,
  InvalidDocumentError,
  MAX_DOCUMENT_BYTES,
  safeOriginalName,
  SUPPORTED_DOCUMENT_MIMES,
  type SupportedDocumentMime,
} from '../ocr/documentMedia';
import { BatchRepository } from './batchRepository';
import { BatchStorage } from './batchStorage';
import { BatchWorker } from './batchWorker';
import { commitBatch } from './batchCommit';
import {
  BatchDomainError,
  cleanText,
  fieldsFromUnknown,
  isDocumentType,
  publicErrorMessage,
  specialtyFromUnknown,
  type ReviewData,
} from './batchTypes';

type ScopedRequest = FastifyRequest & {
  batchWorkspaceId?: string;
  batchUserId?: string;
};

function allowedOrigin(origin: unknown): boolean {
  if (!origin) return true;
  if (typeof origin !== 'string') return false;
  const configured = (process.env.SCANVIORA_AUTH_TRUSTED_ORIGINS
    || 'http://127.0.0.1:5173,http://localhost:5173')
    .split(',')
    .map(value => value.trim())
    .filter(Boolean);
  return configured.includes(origin);
}

function privateResponse(reply: FastifyReply): void {
  reply.header('Cache-Control', 'private, no-store');
  reply.header('X-Content-Type-Options', 'nosniff');
}

function requireUuid(value: unknown, field: string): string {
  if (typeof value !== 'string'
      || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)) {
    throw new BatchDomainError(400, 'INVALID_ID', `Invalid ${field}`);
  }
  return value;
}

function sendError(
  request: FastifyRequest,
  reply: FastifyReply,
  error: unknown,
): FastifyReply {
  if (error instanceof BatchDomainError) {
    return reply.code(error.statusCode).send({
      success: false,
      code: error.code,
      error: error.message,
      ...error.details,
    });
  }
  if (error instanceof InvalidDocumentError) {
    const messages: Partial<Record<InvalidDocumentError['code'], string>> = {
      DOCUMENT_EMPTY: 'File is empty',
      DOCUMENT_TOO_LARGE: 'File is too large',
      DOCUMENT_FORMAT_UNSUPPORTED: 'Only JPG, PNG, WEBP and PDF are supported',
      DOCUMENT_SIGNATURE_INVALID: 'File contents do not match the declared format',
      PDF_INVALID: 'PDF is damaged or invalid',
      PDF_ENCRYPTED: 'Password-protected PDF is not supported',
      PDF_PAGE_LIMIT: 'PDF has too many pages',
      IMAGE_DIMENSIONS_INVALID: 'Image dimensions are invalid',
    };
    return reply.code(error.code === 'DOCUMENT_TOO_LARGE' ? 413 : 415).send({
      success: false,
      code: error.code,
      error: messages[error.code] ?? 'Invalid document',
    });
  }
  request.log.warn(
    { code: error instanceof Error ? error.name : 'UNKNOWN' },
    'Batch request failed',
  );
  return reply.code(503).send({
    success: false,
    code: 'BATCH_UNAVAILABLE',
    error: publicErrorMessage(error),
  });
}

export async function registerBatchImportRoutes(
  parent: FastifyInstance,
  storageRoot: string,
): Promise<void> {
  const repositoryPool = new Pool({
    connectionString: process.env.DATABASE_URL,
    connectionTimeoutMillis: 3_000,
    max: 8,
  });
  const authPool = new Pool({
    connectionString: process.env.DATABASE_URL,
    options: '-c search_path=auth',
    connectionTimeoutMillis: 3_000,
    max: 2,
  });
  const repository = new BatchRepository(repositoryPool);
  const storage = new BatchStorage(storageRoot);
  const worker = new BatchWorker(repository, storage, parent.log);

  await parent.register(async app => {
    app.addHook('onRequest', async (request, reply) => {
      try {
        const session = await auth.api.getSession({
          headers: fromNodeHeaders(request.headers),
          query: { disableCookieCache: true },
        });
        if (!session?.session || !session.user?.id
            || (process.env.SCANVIORA_REQUIRE_EMAIL_VERIFICATION === '1'
              && session.user.emailVerified !== true)) {
          return reply.code(401).send({ success: false, code: 'AUTH_REQUIRED', error: 'Authentication required' });
        }
        const result = await authPool.query<{ workspaceId: string; role: string }>(
          `SELECT wm."workspaceId", wm.role
             FROM auth.workspace_member wm
             JOIN auth.workspace w ON w.id = wm."workspaceId"
            WHERE wm."userId" = $1
            LIMIT 2`,
          [session.user.id],
        );
        if (result.rowCount !== 1 || result.rows[0].role !== 'owner') {
          return reply.code(403).send({ success: false, code: 'WORKSPACE_FORBIDDEN', error: 'Workspace access denied' });
        }
        (request as ScopedRequest).batchWorkspaceId = String(result.rows[0].workspaceId);
        (request as ScopedRequest).batchUserId = session.user.id;
      } catch {
        return reply.code(503).send({ success: false, code: 'WORKSPACE_UNAVAILABLE', error: 'Workspace unavailable' });
      }
    });

    const workspaceOf = (request: FastifyRequest): string => {
      const value = (request as ScopedRequest).batchWorkspaceId;
      if (!value) throw new BatchDomainError(401, 'AUTH_REQUIRED', 'Authentication required');
      return value;
    };
    const userOf = (request: FastifyRequest): string => {
      const value = (request as ScopedRequest).batchUserId;
      if (!value) throw new BatchDomainError(401, 'AUTH_REQUIRED', 'Authentication required');
      return value;
    };
    const requireMutationOrigin = (request: FastifyRequest): void => {
      if (!allowedOrigin(request.headers.origin)) {
        throw new BatchDomainError(403, 'ORIGIN_DENIED', 'Origin not allowed');
      }
    };

    app.get('/api/batch-imports', async (request, reply) => {
      privateResponse(reply);
      try {
        return {
          success: true,
          batches: await repository.listBatches(workspaceOf(request)),
        };
      } catch (error) {
        return sendError(request, reply, error);
      }
    });

    app.post('/api/batch-imports', async (request, reply) => {
      privateResponse(reply);
      requireMutationOrigin(request);
      try {
        const workspaceId = workspaceOf(request);
        const body = request.body && typeof request.body === 'object'
          ? request.body as Record<string, unknown>
          : {};
        const header = request.headers['idempotency-key'];
        const requestedKey = Array.isArray(header) ? header[0] : header;
        const key = cleanText(requestedKey || body.idempotencyKey || randomUUID(), 128);
        const batch = await repository.createBatch(workspaceId, userOf(request), key);
        return reply.code(201).send({ success: true, batch });
      } catch (error) {
        return sendError(request, reply, error);
      }
    });

    app.get('/api/batch-imports/worker-health', async (request, reply) => {
      privateResponse(reply);
      try {
        return {
          success: true,
          worker: {
            ...worker.health(),
            counts: await repository.getQueueCounts(workspaceOf(request)),
          },
          gemini: {
            configured: Boolean(process.env.GEMINI_API_KEY?.trim()),
            model: process.env.GEMINI_MODEL?.trim() || 'default',
          },
        };
      } catch (error) {
        return sendError(request, reply, error);
      }
    });

    app.post('/api/batch-imports/:batchId/auto-assign', async (request, reply) => {
      privateResponse(reply);
      requireMutationOrigin(request);
      try {
        const { batchId } = request.params as { batchId: string };
        const result = await repository.autoAssignRecognizedItems(
          workspaceOf(request),
          requireUuid(batchId, 'batch ID'),
        );
        return { success: true, ...result };
      } catch (error) {
        return sendError(request, reply, error);
      }
    });

    app.get('/api/batch-imports/people', async (request, reply) => {
      privateResponse(reply);
      try {
        const result = await repositoryPool.query<{
          id: string;
          firstName: string;
          lastName: string;
          birthDate: string | null;
        }>(
          `SELECT p.id, p."firstName", p."lastName", p."birthDate"::text AS "birthDate"
             FROM public.person p
            WHERE p."workspaceId" = $1
              AND NOT EXISTS (
                SELECT 1 FROM public.scanviora_person_trash t
                 WHERE t."personId" = p.id::text AND t."workspaceId" = p."workspaceId"::text
              )
            ORDER BY p."lastName", p."firstName"
            LIMIT 5000`,
          [workspaceOf(request)],
        );
        return {
          success: true,
          people: result.rows.map(person => ({
            id: person.id,
            firstName: person.firstName,
            lastName: person.lastName,
            birthDate: person.birthDate ?? '',
          })),
        };
      } catch (error) {
        return sendError(request, reply, error);
      }
    });

    app.get('/api/batch-imports/:batchId', async (request, reply) => {
      privateResponse(reply);
      try {
        const { batchId } = request.params as { batchId: string };
        return {
          success: true,
          batch: await repository.getBatch(workspaceOf(request), requireUuid(batchId, 'batch ID')),
        };
      } catch (error) {
        return sendError(request, reply, error);
      }
    });

    app.post('/api/batch-imports/:batchId/items', async (request, reply) => {
      privateResponse(reply);
      requireMutationOrigin(request);
      const workspaceId = workspaceOf(request);
      const { batchId: rawBatchId } = request.params as { batchId: string };
      const batchId = requireUuid(rawBatchId, 'batch ID');
      const token = randomUUID();
      let tempPath: string | null = null;
      let finalPath: string | null = null;
      try {
        await repository.getBatch(workspaceId, batchId);
        await storage.ensureBatch(workspaceId, batchId);
        const part = await request.file();
        if (!part) throw new BatchDomainError(400, 'FILE_REQUIRED', 'Choose a document file');
        if (part.fieldname !== 'file' && part.fieldname !== 'document') {
          throw new BatchDomainError(400, 'FILE_FIELD_INVALID', 'Use the file field for uploads');
        }
        if (!(SUPPORTED_DOCUMENT_MIMES as readonly string[]).includes(part.mimetype)) {
          throw new InvalidDocumentError('DOCUMENT_FORMAT_UNSUPPORTED');
        }
        tempPath = storage.tempPath(workspaceId, batchId, token);
        await mkdir(path.dirname(tempPath), { recursive: true, mode: 0o700 });
        await pipeline(part.file, createWriteStream(tempPath, { flags: 'wx', mode: 0o600 }));
        if (part.file.truncated) throw new InvalidDocumentError('DOCUMENT_TOO_LARGE');
        const fileStat = await stat(tempPath);
        if (fileStat.size < 16 || fileStat.size > MAX_DOCUMENT_BYTES) {
          throw new InvalidDocumentError(fileStat.size < 16 ? 'DOCUMENT_EMPTY' : 'DOCUMENT_TOO_LARGE');
        }
        const bytes = await readFile(tempPath);
        const inspected = await inspectDocument(bytes, part.mimetype);
        const sha256 = createHash('sha256').update(bytes).digest('hex');
        const itemId = randomUUID();
        finalPath = storage.originalPath(workspaceId, batchId, itemId, inspected.mimeType);
        await storage.moveUploaded(
          workspaceId,
          batchId,
          token,
          itemId,
          inspected.mimeType,
        );
        tempPath = null;
        const registered = await repository.registerItem({
          workspaceId,
          batchId,
          itemId,
          originalName: safeOriginalName(part.filename),
          mimeType: inspected.mimeType,
          sizeBytes: fileStat.size,
          sha256,
        });
        if (registered.duplicate) {
          await storage.removeOriginal(workspaceId, batchId, itemId, inspected.mimeType);
          finalPath = null;
          return reply.code(200).send({
            success: true,
            duplicate: true,
            batchId,
            itemId: registered.item.id,
            item: registered.item,
          });
        }
        finalPath = null;
        worker.wake();
        return reply.code(201).send({ success: true, duplicate: false, item: registered.item });
      } catch (error) {
        if (tempPath) await storage.removeTemp(tempPath).catch(() => undefined);
        if (finalPath) {
          const extension = finalPath.slice(finalPath.lastIndexOf('.'));
          const mime = extension === '.pdf'
            ? 'application/pdf'
            : extension === '.png'
              ? 'image/png'
              : extension === '.webp'
                ? 'image/webp'
                : 'image/jpeg';
          await storage.removeOriginal(
            workspaceId,
            batchId,
            path.basename(finalPath, extension),
            mime as SupportedDocumentMime,
          ).catch(() => undefined);
        }
        return sendError(request, reply, error);
      }
    });

    app.get('/api/batch-imports/:batchId/items/:itemId/image', async (request, reply) => {
      privateResponse(reply);
      try {
        const { batchId, itemId } = request.params as { batchId: string; itemId: string };
        const workspaceId = workspaceOf(request);
        const normalizedBatchId = requireUuid(batchId, 'batch ID');
        const normalizedItemId = requireUuid(itemId, 'file ID');
        const item = await repository.getItem(
          workspaceId,
          normalizedBatchId,
          normalizedItemId,
        );
        if (!await storage.fileExists(
          workspaceId,
          normalizedBatchId,
          normalizedItemId,
          item.mimeType,
        )) {
          throw new BatchDomainError(410, 'SOURCE_GONE', 'Original file was cleaned after successful save');
        }
        reply.type(item.mimeType);
        reply.header('Content-Security-Policy', "default-src 'none'; sandbox");
        reply.header(
          'Content-Disposition',
          `inline; filename*=UTF-8''${encodeURIComponent(item.originalName)}`,
        );
        return reply.send(storage.createOriginalReadStream(
          workspaceId,
          normalizedBatchId,
          normalizedItemId,
          item.mimeType,
        ));
      } catch (error) {
        return sendError(request, reply, error);
      }
    });

    app.patch('/api/batch-imports/:batchId/items/:itemId', async (request, reply) => {
      privateResponse(reply);
      requireMutationOrigin(request);
      try {
        const { batchId, itemId } = request.params as { batchId: string; itemId: string };
        const workspaceId = workspaceOf(request);
        const normalizedBatchId = requireUuid(batchId, 'batch ID');
        const normalizedItemId = requireUuid(itemId, 'file ID');
        const current = await repository.getItem(workspaceId, normalizedBatchId, normalizedItemId);
        if (current.status !== 'review' && current.status !== 'completed') {
          throw new BatchDomainError(409, 'REVIEW_NOT_AVAILABLE', 'Item is not ready for review');
        }
        const body = request.body && typeof request.body === 'object'
          ? request.body as Record<string, unknown>
          : {};
        if (!isDocumentType(body.documentType)) {
          throw new BatchDomainError(400, 'DOCUMENT_TYPE_INVALID', 'Choose a valid document type');
        }
        const review: ReviewData = {
          documentType: body.documentType,
          fields: fieldsFromUnknown(body.fields, true),
          specialtyData: specialtyFromUnknown(body.specialtyData),
          rejectedPersonIds: Array.isArray(body.rejectedPersonIds)
            ? body.rejectedPersonIds.filter((value): value is string => typeof value === 'string').slice(0, 30)
            : [],
          notes: cleanText(body.notes, 500),
        };
        const candidates = await repository.findMatchCandidates(
          workspaceId,
          review.fields,
          review.documentType,
          review.specialtyData,
        );
        const item = await repository.updateItemReview({
          workspaceId,
          batchId: normalizedBatchId,
          itemId: normalizedItemId,
          review,
          candidates,
        });
        return { success: true, item };
      } catch (error) {
        return sendError(request, reply, error);
      }
    });

    app.post('/api/batch-imports/:batchId/items/:itemId/reject-match', async (request, reply) => {
      privateResponse(reply);
      requireMutationOrigin(request);
      try {
        const { batchId, itemId } = request.params as { batchId: string; itemId: string };
        const body = request.body && typeof request.body === 'object'
          ? request.body as Record<string, unknown>
          : {};
        if (typeof body.personId !== 'string' || !body.personId) {
          throw new BatchDomainError(400, 'PERSON_REQUIRED', 'Choose a candidate to reject');
        }
        return {
          success: true,
          item: await repository.rejectCandidate(
            workspaceOf(request),
            requireUuid(batchId, 'batch ID'),
            requireUuid(itemId, 'file ID'),
            cleanText(body.personId, 100),
          ),
        };
      } catch (error) {
        return sendError(request, reply, error);
      }
    });

    app.post('/api/batch-imports/:batchId/groups', async (request, reply) => {
      privateResponse(reply);
      requireMutationOrigin(request);
      try {
        const { batchId } = request.params as { batchId: string };
        const body = request.body && typeof request.body === 'object'
          ? request.body as Record<string, unknown>
          : {};
        if (body.kind !== 'existing' && body.kind !== 'new') {
          throw new BatchDomainError(400, 'GROUP_KIND_INVALID', 'Choose existing or new person');
        }
        const group = await repository.createGroup({
          workspaceId: workspaceOf(request),
          batchId: requireUuid(batchId, 'batch ID'),
          kind: body.kind,
          personId: typeof body.personId === 'string' ? body.personId : null,
          firstName: cleanText(body.firstName, 120),
          lastName: cleanText(body.lastName, 120),
          birthDate: cleanText(body.birthDate, 10),
        });
        return reply.code(201).send({ success: true, group });
      } catch (error) {
        return sendError(request, reply, error);
      }
    });

    app.post('/api/batch-imports/:batchId/groups/assign', async (request, reply) => {
      privateResponse(reply);
      requireMutationOrigin(request);
      try {
        const { batchId } = request.params as { batchId: string };
        const body = request.body && typeof request.body === 'object'
          ? request.body as Record<string, unknown>
          : {};
        if (typeof body.groupId !== 'string' || !Array.isArray(body.itemIds)) {
          throw new BatchDomainError(400, 'ASSIGNMENT_INVALID', 'Choose an owner and files');
        }
        const workspaceId = workspaceOf(request);
        const normalizedBatchId = requireUuid(batchId, 'batch ID');
        await repository.assignGroup(
          workspaceId,
          normalizedBatchId,
          requireUuid(body.groupId, 'group ID'),
          body.itemIds.map(value => requireUuid(value, 'file ID')),
        );
        return { success: true, batch: await repository.getBatch(workspaceId, normalizedBatchId) };
      } catch (error) {
        return sendError(request, reply, error);
      }
    });

    app.post('/api/batch-imports/:batchId/items/:itemId/retry', async (request, reply) => {
      privateResponse(reply);
      requireMutationOrigin(request);
      try {
        const { batchId, itemId } = request.params as { batchId: string; itemId: string };
        const item = await repository.retryItem(
          workspaceOf(request),
          requireUuid(batchId, 'batch ID'),
          requireUuid(itemId, 'file ID'),
        );
        worker.wake();
        return { success: true, item };
      } catch (error) {
        return sendError(request, reply, error);
      }
    });

    app.post('/api/batch-imports/:batchId/resume', async (request, reply) => {
      privateResponse(reply);
      requireMutationOrigin(request);
      try {
        const { batchId } = request.params as { batchId: string };
        const body = request.body && typeof request.body === 'object'
          ? request.body as Record<string, unknown>
          : {};
        const workspaceId = workspaceOf(request);
        const normalizedBatchId = requireUuid(batchId, 'batch ID');
        const result = await repository.resumeBatch(
          workspaceId,
          normalizedBatchId,
          body.retryFailed === true,
        );
        worker.wake();
        return {
          success: true,
          ...result,
          batch: await repository.getBatch(workspaceId, normalizedBatchId),
        };
      } catch (error) {
        return sendError(request, reply, error);
      }
    });

    app.post('/api/batch-imports/:batchId/auto-start', async (request, reply) => {
      privateResponse(reply);
      requireMutationOrigin(request);
      try {
        const { batchId } = request.params as { batchId: string };
        const workspaceId = workspaceOf(request);
        const normalizedBatchId = requireUuid(batchId, 'batch ID');
        const result = await repository.resumeBatch(workspaceId, normalizedBatchId, false);
        worker.wake();
        return {
          success: true,
          ...result,
          batch: await repository.getBatch(workspaceId, normalizedBatchId),
        };
      } catch (error) {
        return sendError(request, reply, error);
      }
    });

    app.post('/api/batch-imports/:batchId/cancel', async (request, reply) => {
      privateResponse(reply);
      requireMutationOrigin(request);
      try {
        const { batchId } = request.params as { batchId: string };
        const workspaceId = workspaceOf(request);
        const normalizedBatchId = requireUuid(batchId, 'batch ID');
        const current = await repository.getBatch(workspaceId, normalizedBatchId);
        await repository.cancelBatch(workspaceId, normalizedBatchId);
        for (const item of current.items) {
          worker.cancelItem(workspaceId, normalizedBatchId, item.id);
        }
        return {
          success: true,
          batch: await repository.getBatch(workspaceId, normalizedBatchId),
        };
      } catch (error) {
        return sendError(request, reply, error);
      }
    });

    app.post('/api/batch-imports/:batchId/commit', async (request, reply) => {
      privateResponse(reply);
      requireMutationOrigin(request);
      try {
        const { batchId } = request.params as { batchId: string };
        const workspaceId = workspaceOf(request);
        const batch = await commitBatch(
          repository,
          storage,
          workspaceId,
          requireUuid(batchId, 'batch ID'),
        );
        return { success: true, batch };
      } catch (error) {
        return sendError(request, reply, error);
      }
    });

    app.addHook('onClose', async () => {
      await worker.stop();
      await Promise.all([authPool.end(), repositoryPool.end()]);
    });
  });

  worker.start();
  parent.log.info('PostgreSQL batch import v2 and Gemini worker registered');
}
