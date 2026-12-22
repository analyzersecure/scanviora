import { Pool } from 'pg';
import type { GeminiUsage } from '../ai/geminiProvider';

let pool: Pool | null = null;

function requestBudget(): number {
  const value = Number(process.env.GEMINI_MAX_REQUESTS_PER_DAY?.trim() || 2_000);
  return Number.isInteger(value) ? Math.max(1, Math.min(value, 100_000)) : 2_000;
}

function quotaPool(): Pool | null {
  if (process.env.GEMINI_QUOTA_DISABLED === '1') return null;
  if (!process.env.DATABASE_URL) return null;
  pool ??= new Pool({
    connectionString: process.env.DATABASE_URL,
    connectionTimeoutMillis: 3_000,
    max: 2,
  });
  return pool;
}

/** Reserve a durable request slot before contacting Gemini. A missing quota
 * table fails closed in production so a release cannot silently overspend.
 */
export async function reserveGeminiRequest(workspaceId?: string): Promise<boolean> {
  const db = quotaPool();
  if (!db) return process.env.NODE_ENV !== 'production';
  if (!workspaceId) return process.env.NODE_ENV !== 'production';
  const max = requestBudget();
  try {
    const result = await db.query<{ requests: number }>(
      `INSERT INTO public.scanviora_gemini_daily_usage
         ("day", "workspaceId", requests)
       VALUES (CURRENT_DATE, $1, 1)
       ON CONFLICT ("day", "workspaceId") DO UPDATE
         SET requests = public.scanviora_gemini_daily_usage.requests + 1,
             "updatedAt" = now()
       WHERE public.scanviora_gemini_daily_usage.requests < $2
       RETURNING requests`,
      [workspaceId, max],
    );
    return (result.rowCount ?? 0) === 1;
  } catch {
    return false;
  }
}

export async function recordGeminiUsage(
  workspaceId: string | undefined,
  usage: GeminiUsage,
): Promise<void> {
  const db = quotaPool();
  if (!db || !workspaceId) return;
  try {
    await db.query(
      `UPDATE public.scanviora_gemini_daily_usage
          SET "inputTokens" = "inputTokens" + $2,
              "outputTokens" = "outputTokens" + $3,
              "totalTokens" = "totalTokens" + $4,
              "updatedAt" = now()
        WHERE "day" = CURRENT_DATE AND "workspaceId" = $1`,
      [
        workspaceId,
        usage.inputTokens ?? 0,
        usage.outputTokens ?? 0,
        usage.totalTokens ?? 0,
      ],
    );
  } catch {
    // Metering must never turn a successful recognition into a data-loss event.
  }
}

export async function closeGeminiQuotaPool(): Promise<void> {
  if (!pool) return;
  const current = pool;
  pool = null;
  await current.end();
}
