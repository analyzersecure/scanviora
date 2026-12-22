import { randomUUID } from 'node:crypto';
import {
  GeminiApiError,
  GeminiConfigurationError,
} from '../ai/geminiProvider';
import {
  recognizeDocumentWithGemini,
} from '../local-ai/geminiOcrCore';
import { InvalidDocumentError } from '../ocr/documentMedia';
import { BatchRepository, fieldsForRecognition, type QueueClaim } from './batchRepository';
import { BatchStorage } from './batchStorage';
import {
  BatchDomainError,
  publicErrorMessage,
} from './batchTypes';

type WorkerLogger = {
  warn: (data: Record<string, unknown>, message: string) => void;
};

function workerConcurrency(): number {
  const value = Number(process.env.BATCH_WORKER_CONCURRENCY?.trim() || 2);
  return Number.isInteger(value) ? Math.max(1, Math.min(value, 4)) : 2;
}

function errorCode(error: unknown): string {
  if (error instanceof GeminiApiError) return `GEMINI_${error.category}`;
  if (error instanceof GeminiConfigurationError) return error.code;
  if (error instanceof InvalidDocumentError) return error.code;
  if (error instanceof BatchDomainError) return error.code;
  return 'OCR_FAILED';
}

function retryable(error: unknown): boolean {
  return error instanceof GeminiApiError && error.retryable;
}

export class BatchWorker {
  private readonly concurrency = workerConcurrency();
  private readonly controllers = new Map<string, AbortController>();
  private readonly active = new Map<string, Promise<void>>();
  private running = false;
  private timer: NodeJS.Timeout | null = null;
  private lastTickAt = new Date().toISOString();
  private recoveryCounter = 0;

  constructor(
    private readonly repository: BatchRepository,
    private readonly storage: BatchStorage,
    private readonly logger: WorkerLogger,
  ) {}

  start(): void {
    if (this.running) return;
    this.running = true;
    void this.tick();
  }

  wake(): void {
    if (!this.running) return;
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.tick(), 0);
    this.timer.unref();
  }

  async stop(): Promise<void> {
    this.running = false;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    for (const controller of this.controllers.values()) controller.abort();
    await Promise.allSettled([...this.active.values()]);
  }

  cancelItem(workspaceId: string, batchId: string, itemId: string): void {
    this.controllers.get(`${workspaceId}:${batchId}:${itemId}`)?.abort();
  }

  health(): {
    running: number;
    concurrency: number;
    lastTickAt: string;
    geminiConfigured: boolean;
  } {
    return {
      running: this.active.size,
      concurrency: this.concurrency,
      lastTickAt: this.lastTickAt,
      geminiConfigured: Boolean(process.env.GEMINI_API_KEY?.trim()),
    };
  }

  private async tick(): Promise<void> {
    if (!this.running) return;
    this.lastTickAt = new Date().toISOString();
    if (++this.recoveryCounter >= 30) {
      this.recoveryCounter = 0;
      await this.repository.recoverExpiredLeases().catch(() => 0);
      await this.cleanupCompletedSources().catch(() => undefined);
    }
    let claimed = false;
    while (this.running && this.active.size < this.concurrency) {
      let item: QueueClaim | null;
      try {
        item = await this.repository.claimNextItem(randomUUID());
      } catch {
        break;
      }
      if (!item) break;
      claimed = true;
      const key = `${item.workspaceId}:${item.batchId}:${item.id}`;
      const controller = new AbortController();
      this.controllers.set(key, controller);
      const task = this.process(item, controller)
        .catch(error => {
          this.logger.warn(
            { code: errorCode(error), batchId: item!.batchId, itemId: item!.id },
            'Batch OCR task failed',
          );
        })
        .finally(() => {
          this.controllers.delete(key);
          this.active.delete(key);
          this.wake();
        });
      this.active.set(key, task);
    }
    if (!this.running) return;
    this.timer = setTimeout(() => void this.tick(), claimed ? 25 : 750);
    this.timer.unref();
  }

  private async cleanupCompletedSources(): Promise<void> {
    const items = await this.repository.listPendingSourceCleanup();
    for (const item of items) {
      try {
        await this.storage.removeOriginal(
          item.workspaceId,
          item.batchId,
          item.itemId,
          item.mimeType,
        );
        await this.repository.markSourceDeleted(
          item.workspaceId,
          item.batchId,
          item.itemId,
        );
      } catch {
        // Source remains untouched and will be retried on a later cycle.
      }
    }
  }

  private async process(item: QueueClaim, controller: AbortController): Promise<void> {
    try {
      let recognition = await this.repository.getCachedRecognition(
        item.workspaceId,
        item.sha256,
      );
      if (!recognition) {
        const source = await this.storage.fileBuffer(
          item.workspaceId,
          item.batchId,
          item.id,
          item.mimeType,
        );
        const response = await recognizeDocumentWithGemini(source, {
          workspaceId: item.workspaceId,
          signal: controller.signal,
          expectedMimeType: item.mimeType,
        });
        const converted = fieldsForRecognition(response);
        recognition = converted.recognition;
        await this.repository.cacheRecognition(
          item.workspaceId,
          item.sha256,
          item.mimeType,
          recognition,
          response.model,
        );
      }
      const match = await this.repository.findMatchCandidates(
        item.workspaceId,
        recognition.fields,
        recognition.documentType,
        recognition.specialtyData,
      );
      await this.repository.markRecognition({
        workspaceId: item.workspaceId,
        batchId: item.batchId,
        itemId: item.id,
        recognition,
        match,
      });
    } catch (error) {
      if (controller.signal.aborted) {
        await this.repository.refreshBatchStatus(item.workspaceId, item.batchId).catch(() => undefined);
        return;
      }
      const status = await this.repository.markRetryableFailure({
        workspaceId: item.workspaceId,
        batchId: item.batchId,
        itemId: item.id,
        code: errorCode(error),
        message: publicErrorMessage(error),
        attempts: item.attempts,
        maxAttempts: item.maxAttempts,
        retryAllowed: retryable(error),
      });
      if (status === 'queued' && retryable(error)) this.wake();
    }
  }
}
