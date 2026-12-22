import type { FastifyInstance, FastifyRequest } from 'fastify';
import { fromNodeHeaders } from 'better-auth/node';
import { Pool } from 'pg';
import { auth } from './auth';
import { GeminiApiError, GeminiConfigurationError } from '../ai/geminiProvider';
import { resolveGeminiComplianceStatus } from '../compliance/geminiCompliance';
import {
  GEMINI_REQUIRED_RELEASE_CONFIGURATION,
  geminiDocumentProcessingUnavailableReason,
  resolveGeminiDocumentProcessing,
} from '../compliance/featureReleaseGates';
import { verifyDriveImportGrant } from '../cloud/driveImportGrant';
import { recognizeDocumentWithGemini } from '../local-ai/geminiOcrCore';
import {
  InvalidDocumentError,
  MAX_DOCUMENT_BYTES,
  SUPPORTED_DOCUMENT_MIMES,
} from '../ocr/documentMedia';

// Workspace-scoped recognition. Source bytes are not persisted by this route.
const db = new Pool({ connectionString: process.env.DATABASE_URL, options: '-c search_path=auth', max: 4 });

function allowedOrigin(origin: unknown): boolean {
  if (typeof origin !== 'string') return false;
  return (process.env.SCANVIORA_AUTH_TRUSTED_ORIGINS || 'http://127.0.0.1:5173')
    .split(',').map(s => s.trim()).filter(Boolean).includes(origin);
}

async function principal(request: FastifyRequest) {
  const session = await auth.api.getSession({
    headers: fromNodeHeaders(request.headers), query: { disableCookieCache: true }
  });
  if (!session?.session || !session.user?.id ||
      (process.env.SCANVIORA_REQUIRE_EMAIL_VERIFICATION === '1' && session.user.emailVerified !== true)) return null;
  const match = await db.query(`SELECT wm."workspaceId", wm.role FROM auth.workspace_member wm
    INNER JOIN auth.workspace w ON w.id=wm."workspaceId" WHERE wm."userId"=$1 LIMIT 2`, [session.user.id]);
  if (match.rowCount !== 1) return null;
  return match.rows[0] as { workspaceId: string; role: string };
}

export function registerScanvioraWorkspaceGeminiOcrRoutes(app: FastifyInstance): void {
  app.post('/api/workspace/ocr/recognize', async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    if (process.env.SCANVIORA_AUTH_PHASE1 !== '1') return reply.code(503).send({ code: 'AUTH_DISABLED' });
    if (!allowedOrigin(request.headers.origin)) return reply.code(403).send({ code: 'ORIGIN_DENIED' });
    let scope;
    try { scope = await principal(request); }
    catch { return reply.code(503).send({ code: 'WORKSPACE_LOOKUP_UNAVAILABLE' }); }
    if (!scope) return reply.code(401).send({ code: 'UNAUTHENTICATED_OR_NO_WORKSPACE' });
    if (scope.role !== 'owner') return reply.code(403).send({ code: 'FORBIDDEN' });
    if (!request.isMultipart()) return reply.code(415).send({ code: 'MULTIPART_REQUIRED' });
    try {
      const part = await request.file({ limits: { files: 1, fileSize: MAX_DOCUMENT_BYTES } });
      if (!part || part.fieldname !== 'document') return reply.code(400).send({ code: 'DOCUMENT_REQUIRED' });
      if (!(SUPPORTED_DOCUMENT_MIMES as readonly string[]).includes(part.mimetype)) {
        return reply.code(415).send({ code: 'UNSUPPORTED_DOCUMENT' });
      }
      const buffer = await part.toBuffer();
      if (buffer.length < 16 || buffer.length > MAX_DOCUMENT_BYTES || part.file.truncated) {
        return reply.code(413).send({ code: 'DOCUMENT_TOO_LARGE_OR_INVALID' });
      }
      const driveGrant = request.headers['x-scanviora-drive-import-token'];
      if (driveGrant !== undefined) {
        const compliance = resolveGeminiComplianceStatus(process.env);
        const granted = verifyDriveImportGrant({
          token: driveGrant,
          secret: process.env.BETTER_AUTH_SECRET || '',
          workspaceId: scope.workspaceId,
          bytes: buffer,
        });
        if (!granted.valid || !compliance.driveProcessingApproved) {
          return reply.code(403).send({
            code: granted.valid ? 'DRIVE_GEMINI_PROCESSING_DISABLED' : 'DRIVE_IMPORT_GRANT_INVALID',
          });
        }
      }
      return reply.code(200).send(await recognizeDocumentWithGemini(buffer, {
        workspaceId: scope.workspaceId,
        expectedMimeType: part.mimetype,
      }));
    } catch (e) {
      // Never send upstream request bodies, extracted text or tokens to logs or browser.
      if (e instanceof InvalidDocumentError) {
        return reply.code(e.code === 'DOCUMENT_TOO_LARGE' ? 413 : 415).send({ code: e.code });
      }
      if (e instanceof GeminiApiError) {
        return reply.code(e.status === 429 ? 429 : 502).send({
          code: e.category === 'RATE_LIMIT'
            ? 'GEMINI_RATE_LIMIT'
            : e.category === 'BUDGET' ? 'GEMINI_BUDGET' : 'GEMINI_UNAVAILABLE',
        });
      }
      if (e instanceof GeminiConfigurationError
          && e.code === 'GEMINI_DOCUMENT_PROCESSING_DISABLED') {
        const decision = resolveGeminiDocumentProcessing(process.env);
        return reply.code(503).send({
          code: 'GEMINI_DOCUMENT_PROCESSING_DISABLED',
          message: e.reason ?? geminiDocumentProcessingUnavailableReason(decision),
          reason: decision.reason,
          requiredConfiguration: [...GEMINI_REQUIRED_RELEASE_CONFIGURATION],
        });
      }
      if (e instanceof GeminiConfigurationError && e.code === 'GEMINI_API_KEY_MISSING') {
        return reply.code(503).send({
          code: e.code,
          message: 'Gemini OCR is enabled but GEMINI_API_KEY is missing.',
          requiredConfiguration: ['GEMINI_API_KEY'],
        });
      }
      if (/too large|file size|limitinputpixels/i.test(String((e as Error).message))) return reply.code(413).send({ code: 'IMAGE_TOO_LARGE' });
      request.log.warn('Workspace OCR request failed');
      return reply.code(502).send({ code:'WORKSPACE_GEMINI_OCR_FAILED' });
    }
  });
}
