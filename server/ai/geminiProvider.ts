/** Scanviora's only external document-recognition transport.
 * It sends a bounded request to the explicitly configured Gemini model and
 * never logs source bytes, prompts, OCR text, identity fields or API keys.
 */
import { randomUUID } from 'node:crypto';
import { recordGeminiUsage, reserveGeminiRequest } from '../ocr/geminiQuota';
import {
  geminiDocumentProcessingUnavailableReason,
  resolveGeminiDocumentProcessing,
} from '../compliance/featureReleaseGates';

export type GeminiUsage = {
  inputTokens: number | null;
  outputTokens: number | null;
  totalTokens: number | null;
};

export type GeminiJsonResult<T = unknown> = {
  data: T;
  model: string;
  usage: GeminiUsage;
  durationMs: number;
};

export type GeminiMediaType =
  | 'image/jpeg'
  | 'image/png'
  | 'image/webp'
  | 'application/pdf';

export type GeminiRequestContext = {
  workspaceId?: string;
  operation?: 'document' | 'mrz' | 'specialty';
};

export const GEMINI_MAX_MEDIA_BYTES = 12 * 1024 * 1024;
export const GEMINI_DEFAULT_MODEL = 'gemini-3.5-flash-lite';

export class GeminiApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly category:
      | 'AUTH'
      | 'RATE_LIMIT'
      | 'UPSTREAM'
      | 'REQUEST'
      | 'NETWORK'
      | 'TIMEOUT'
      | 'CANCELLED'
      | 'BUDGET'
      | 'INVALID_RESPONSE',
    public readonly retryAfterMs: number | null = null,
  ) {
    super(`GEMINI_${category}_${status}`);
    this.name = 'GeminiApiError';
  }

  get retryable(): boolean {
    return this.category === 'RATE_LIMIT'
      || this.category === 'UPSTREAM'
      || this.category === 'NETWORK'
      || this.category === 'TIMEOUT'
      || this.category === 'INVALID_RESPONSE';
  }
}

export class GeminiConfigurationError extends Error {
  constructor(public readonly code:
    | 'GEMINI_API_KEY_MISSING'
    | 'GEMINI_MEDIA_INVALID'
    | 'GEMINI_DOCUMENT_PROCESSING_DISABLED',
    public readonly reason: string | null = null,
  ) {
    super(reason ? `${code}: ${reason}` : code);
    this.name = 'GeminiConfigurationError';
  }
}

function integerEnv(name: string, fallback: number, min: number, max: number): number {
  const parsed = Number(process.env[name]?.trim() || fallback);
  return Number.isInteger(parsed) ? Math.max(min, Math.min(max, parsed)) : fallback;
}

export function configuredGeminiModel(): string {
  const value = process.env.GEMINI_MODEL?.trim();
  return value && /^[a-zA-Z0-9._-]{3,100}$/.test(value) ? value : GEMINI_DEFAULT_MODEL;
}

function parseRetryAfter(value: string | null): number | null {
  if (!value) return null;
  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds >= 0) return Math.min(seconds * 1000, 60_000);
  const date = Date.parse(value);
  return Number.isNaN(date) ? null : Math.max(0, Math.min(date - Date.now(), 60_000));
}

/** A process-local gate prevents a batch upload from creating a request burst.
 * The PostgreSQL daily budget in geminiQuota.ts is the durable spend guard.
 */
class GeminiRequestGate {
  private active = 0;
  private waiters: Array<() => void> = [];
  private lastStartedAt = 0;
  private readonly concurrency = integerEnv('GEMINI_CONCURRENCY', 2, 1, 6);
  private readonly intervalMs = integerEnv('GEMINI_MIN_REQUEST_INTERVAL_MS', 250, 0, 10_000);

  async run<T>(task: () => Promise<T>): Promise<T> {
    await this.acquire();
    try {
      return await task();
    } finally {
      this.active -= 1;
      this.waiters.shift()?.();
    }
  }

  private async acquire(): Promise<void> {
    if (this.active >= this.concurrency) {
      await new Promise<void>(resolve => this.waiters.push(resolve));
    }
    this.active += 1;
    const wait = Math.max(0, this.lastStartedAt + this.intervalMs - Date.now());
    if (wait) await new Promise(resolve => setTimeout(resolve, wait));
    this.lastStartedAt = Date.now();
  }
}

const requestGate = new GeminiRequestGate();

function retryDelayMs(error: GeminiApiError, attempt: number): number {
  if (error.retryAfterMs !== null) return error.retryAfterMs;
  const base = Math.min(8_000, 750 * (2 ** Math.max(0, attempt - 1)));
  return base + Math.floor(Math.random() * 250);
}

async function waitForRetry(delayMs: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) throw new GeminiApiError(0, 'CANCELLED');
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(resolve, delayMs);
    const abort = () => {
      clearTimeout(timer);
      reject(new GeminiApiError(0, 'CANCELLED'));
    };
    signal?.addEventListener('abort', abort, { once: true });
  });
}

async function requestOnce<T>(params: {
  media: Buffer;
  prompt: string;
  mimeType: GeminiMediaType;
  timeoutMs?: number;
  signal?: AbortSignal;
  context?: GeminiRequestContext;
}): Promise<GeminiJsonResult<T>> {
  const releaseAccess = resolveGeminiDocumentProcessing(process.env);
  if (!releaseAccess.allowed) {
    throw new GeminiConfigurationError(
      'GEMINI_DOCUMENT_PROCESSING_DISABLED',
      geminiDocumentProcessingUnavailableReason(releaseAccess),
    );
  }
  const key = process.env.GEMINI_API_KEY?.trim();
  if (!key) throw new GeminiConfigurationError('GEMINI_API_KEY_MISSING');
  if (!Buffer.isBuffer(params.media) || params.media.length < 16
      || params.media.length > GEMINI_MAX_MEDIA_BYTES) {
    throw new GeminiConfigurationError('GEMINI_MEDIA_INVALID');
  }
  if (!params.prompt || params.prompt.length > 30_000) {
    throw new GeminiApiError(0, 'REQUEST');
  }
  if (!await reserveGeminiRequest(params.context?.workspaceId)) {
    throw new GeminiApiError(429, 'BUDGET');
  }

  const model = configuredGeminiModel();
  const timeoutMs = Math.max(1_000, Math.min(params.timeoutMs ?? 60_000, 120_000));
  const started = Date.now();
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  const abort = () => controller.abort();
  params.signal?.addEventListener('abort', abort, { once: true });

  try {
    const response = await requestGate.run(() => fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': key,
          'x-request-id': randomUUID(),
        },
        body: JSON.stringify({
          contents: [{
            role: 'user',
            parts: [
              { text: params.prompt },
              { inline_data: { mime_type: params.mimeType, data: params.media.toString('base64') } },
            ],
          }],
          generationConfig: {
            responseMimeType: 'application/json',
            temperature: 0,
          },
        }),
        signal: controller.signal,
      },
    ));

    if (!response.ok) {
      const category = response.status === 429
        ? 'RATE_LIMIT'
        : response.status === 401 || response.status === 403
          ? 'AUTH'
          : response.status >= 500
            ? 'UPSTREAM'
            : 'REQUEST';
      throw new GeminiApiError(
        response.status,
        category,
        parseRetryAfter(response.headers.get('retry-after')),
      );
    }

    const body = await response.json() as {
      candidates?: Array<{
        content?: { parts?: Array<{ text?: string }> };
        finishReason?: string;
      }>;
      usageMetadata?: {
        promptTokenCount?: number;
        candidatesTokenCount?: number;
        totalTokenCount?: number;
      };
    };
    const candidate = body.candidates?.[0];
    const responseText = candidate?.content?.parts?.map(part => part.text ?? '').join('') ?? '';
    if (!responseText || candidate?.finishReason === 'MAX_TOKENS') {
      throw new GeminiApiError(502, 'INVALID_RESPONSE');
    }
    let data: T;
    try {
      data = JSON.parse(responseText) as T;
    } catch {
      throw new GeminiApiError(502, 'INVALID_RESPONSE');
    }
    if (typeof data !== 'object' || data === null || Array.isArray(data)) {
      throw new GeminiApiError(502, 'INVALID_RESPONSE');
    }
    const usage: GeminiUsage = {
      inputTokens: body.usageMetadata?.promptTokenCount ?? null,
      outputTokens: body.usageMetadata?.candidatesTokenCount ?? null,
      totalTokens: body.usageMetadata?.totalTokenCount ?? null,
    };
    await recordGeminiUsage(params.context?.workspaceId, usage);
    return { data, model, usage, durationMs: Date.now() - started };
  } catch (error) {
    if (error instanceof GeminiApiError || error instanceof GeminiConfigurationError) throw error;
    if (params.signal?.aborted) throw new GeminiApiError(0, 'CANCELLED');
    if (timedOut) throw new GeminiApiError(0, 'TIMEOUT');
    throw new GeminiApiError(0, 'NETWORK');
  } finally {
    clearTimeout(timer);
    params.signal?.removeEventListener('abort', abort);
  }
}

/** One logical OCR operation may include a bounded transient retry. */
export async function geminiJson<T = unknown>(params: {
  media: Buffer;
  prompt: string;
  mimeType: GeminiMediaType;
  timeoutMs?: number;
  signal?: AbortSignal;
  context?: GeminiRequestContext;
  maxAttempts?: number;
}): Promise<GeminiJsonResult<T>> {
  const attempts = Math.max(1, Math.min(params.maxAttempts ?? 3, 4));
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      return await requestOnce<T>(params);
    } catch (error) {
      if (!(error instanceof GeminiApiError) || !error.retryable || attempt === attempts) {
        throw error;
      }
      await waitForRetry(retryDelayMs(error, attempt), params.signal);
    }
  }
  throw new GeminiApiError(0, 'UPSTREAM');
}

/** Compatibility for existing call sites while they migrate to geminiJson. */
export function geminiImageJson<T = unknown>(params: {
  image: Buffer;
  prompt: string;
  mimeType?: Exclude<GeminiMediaType, 'application/pdf'>;
  timeoutMs?: number;
  signal?: AbortSignal;
  context?: GeminiRequestContext;
}): Promise<GeminiJsonResult<T>> {
  return geminiJson<T>({
    media: params.image,
    prompt: params.prompt,
    mimeType: params.mimeType ?? 'image/jpeg',
    timeoutMs: params.timeoutMs,
    signal: params.signal,
    context: params.context,
  });
}
