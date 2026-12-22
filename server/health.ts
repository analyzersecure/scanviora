import type { FastifyInstance } from 'fastify';
import { constants as fsConstants } from 'node:fs';
import { access } from 'node:fs/promises';
import { Pool } from 'pg';
import { resolveGoogleDriveOAuthConfig } from './cloud/googleDriveConfig';
import {
  GEMINI_REQUIRED_RELEASE_CONFIGURATION,
  geminiDocumentProcessingUnavailableReason,
  resolveDriveRestrictedAccess,
  resolveGeminiDocumentProcessing,
} from './compliance/featureReleaseGates';

type HealthDependencies = {
  checkDatabase?: () => Promise<void>;
  checkOcrConfigured?: () => Promise<void>;
};

async function defaultDatabaseCheck(pool: Pool): Promise<void> {
  const result = await pool.query<{
    auth_ready: boolean;
    tenant_ready: boolean;
    batch_ready: boolean;
    gemini_budget_ready: boolean;
    account_deletion_ready: boolean;
  }>(`SELECT
    to_regclass('auth.workspace') IS NOT NULL
      AND to_regclass('auth.workspace_member') IS NOT NULL AS auth_ready,
    to_regclass('public.person') IS NOT NULL
      AND to_regclass('public."personDocument"') IS NOT NULL
      AND to_regclass('public.scan') IS NOT NULL
      AND to_regclass('public.contract') IS NOT NULL
      AND EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'person'
          AND column_name = 'workspaceId' AND is_nullable = 'NO'
      ) AS tenant_ready,
    to_regclass('public.scanviora_batch') IS NOT NULL
      AND to_regclass('public.scanviora_batch_item') IS NOT NULL
      AND to_regclass('public.scanviora_batch_group') IS NOT NULL
      AND to_regclass('public.scanviora_ocr_cache') IS NOT NULL
      AND to_regclass('public.scanviora_imported_file') IS NOT NULL
      AS batch_ready,
    to_regclass('public.scanviora_gemini_daily_usage') IS NOT NULL
      AS gemini_budget_ready,
    to_regclass('public.scanviora_retained_contract') IS NOT NULL
      AS account_deletion_ready`);
  const row = result.rows[0];
  if (!row?.auth_ready) throw new Error('AUTH_SCHEMA_NOT_READY');
  if (!row.tenant_ready) throw new Error('TENANT_SCHEMA_NOT_READY');
  if (!row.batch_ready) throw new Error('BATCH_SCHEMA_NOT_READY');
  if (!row.gemini_budget_ready) throw new Error('GEMINI_QUOTA_SCHEMA_NOT_READY');
  if (!row.account_deletion_ready) throw new Error('ACCOUNT_DELETION_SCHEMA_NOT_READY');
}

export function registerHealthRoutes(
  app: FastifyInstance,
  storageRoot: string,
  dependencies: HealthDependencies = {},
): void {
  const pool = dependencies.checkDatabase
    ? null
    : new Pool({
        connectionString: process.env.DATABASE_URL,
        connectionTimeoutMillis: 2500,
        max: 1,
      });
  const checkDatabase = dependencies.checkDatabase
    ?? (() => defaultDatabaseCheck(pool!));
  const checkOcrConfigured = dependencies.checkOcrConfigured
    ?? (async () => {
      if (!resolveGeminiDocumentProcessing(process.env).allowed) return;
      if (!process.env.GEMINI_API_KEY?.trim()) throw new Error('GEMINI_NOT_CONFIGURED');
    });

  app.get('/health', async (_request, reply) => {
    reply.header('Cache-Control', 'no-store');
    return {
      status: 'ok',
      service: 'doc-scan-api',
      release: process.env.SCANVIORA_RELEASE?.trim() || 'development',
    };
  });

  app.get('/health/live', async (_request, reply) => {
    reply.header('Cache-Control', 'no-store');
    return { status: 'ok' };
  });

  app.get('/health/ready', async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    const checks: Record<string, 'ok' | 'disabled' | 'failed'> = {
      database: 'failed',
      storage: 'failed',
      ocr: 'failed',
    };
    try {
      await checkDatabase();
      checks.database = 'ok';
    } catch (error) {
      request.log.warn({ err: error }, 'Readiness database check failed');
    }
    try {
      await access(storageRoot, fsConstants.R_OK | fsConstants.W_OK);
      checks.storage = 'ok';
    } catch (error) {
      request.log.warn({ err: error }, 'Readiness storage check failed');
    }
    try {
      await checkOcrConfigured();
      checks.ocr = resolveGeminiDocumentProcessing(process.env).allowed ? 'ok' : 'disabled';
    } catch (error) {
      request.log.warn({ err: error }, 'Readiness OCR configuration check failed');
    }
    const gemini = resolveGeminiDocumentProcessing(process.env);
    const driveOAuth = resolveGoogleDriveOAuthConfig(process.env);
    const driveAccess = resolveDriveRestrictedAccess(process.env, '');
    const ocrAvailable = checks.ocr === 'ok';
    const ocrRequiredConfiguration = !gemini.allowed
      ? [...GEMINI_REQUIRED_RELEASE_CONFIGURATION]
      : ocrAvailable
        ? []
        : ['GEMINI_API_KEY'];
    const ocrMessage = !gemini.allowed
      ? geminiDocumentProcessingUnavailableReason(gemini)
      : ocrAvailable
        ? null
        : 'Gemini document processing is enabled but GEMINI_API_KEY is missing.';
    const ready = Object.values(checks).every(value => value === 'ok' || value === 'disabled');
    return reply.code(ready ? 200 : 503).send({
      status: ready ? 'ready' : 'not_ready',
      checks,
      capabilities: {
        database: checks.database,
        storage: checks.storage,
        ocr: {
          status: checks.ocr,
          reason: ocrAvailable ? 'AVAILABLE' : gemini.allowed ? 'API_KEY_MISSING' : gemini.reason,
          message: ocrMessage,
          requiredConfiguration: ocrRequiredConfiguration,
        },
        googleLogin: {
          status: process.env.GOOGLE_CLIENT_ID?.trim() && process.env.GOOGLE_CLIENT_SECRET?.trim()
            ? 'configured'
            : 'not_configured',
        },
        googleDrive: {
          configured: driveOAuth.configured,
          configurationCode: driveOAuth.configurationCode,
          access: driveAccess.approved
            ? 'approved'
            : driveAccess.controlledVerification
              ? 'controlled_verification'
              : 'pending_verification',
          reason: driveAccess.reason,
        },
      },
      release: process.env.SCANVIORA_RELEASE?.trim() || 'development',
    });
  });

  if (pool) {
    app.addHook('onClose', async () => {
      await pool.end();
    });
  }
}
