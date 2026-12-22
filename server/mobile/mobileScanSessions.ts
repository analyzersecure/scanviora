import { randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { Pool } from 'pg';
import { authSessionFromNodeHeaders } from '../auth/auth';
import { GeminiApiError, GeminiConfigurationError } from '../ai/geminiProvider';
import {
  GEMINI_REQUIRED_RELEASE_CONFIGURATION,
  geminiDocumentProcessingUnavailableReason,
  resolveGeminiDocumentProcessing,
} from '../compliance/featureReleaseGates';
import {
  recognizeGeminiDocumentImage,
  type GeminiOcrResponse,
} from '../local-ai/geminiOcrCore';

// The QR is opened on the phone. For the USB workflow this must be the API
// loopback address exposed by `adb reverse`, not the desktop's Vite URL.
const MOBILE_PAIR_BASE = (process.env.SCANVIORA_MOBILE_PAIR_BASE_URL ||
  'http://127.0.0.1:3001').replace(/\/$/, '');
const pool = new Pool({ connectionString: process.env.DATABASE_URL, options: '-c search_path=auth', max: 4 });
const SESSION_TTL_MS = 15 * 60_000;
const PAIR_TTL_MS = 5 * 60_000;
const MAX_FILE_BYTES = 12 * 1024 * 1024;
const sessions = new Map<string, ScanSession>();
type ScanLanguage = 'en' | 'cs' | 'ru';

type ScanSession = {
  id: string;
  workspaceId: string | null;
  language: ScanLanguage;
  desktopToken: string;
  pairCode: string;
  mobileToken: string | null;
  createdAt: number;
  expiresAt: number;
  pairExpiresAt: number;
  file: Buffer | null;
  recognition?: GeminiOcrResponse | null;
  imageUpdatedAt: number | null;
  consumed: boolean;
};

function preferredLanguage(value: unknown): ScanLanguage {
  return value === 'ru' || value === 'cs' ? value : 'en';
}

const token = () => randomBytes(32).toString('base64url');
function tokenMatches(a: string | undefined, b: string | null): boolean {
  if (!a || !b) return false;
  const lhs = Buffer.from(a);
  const rhs = Buffer.from(b);
  return lhs.length === rhs.length && timingSafeEqual(lhs, rhs);
}
function getSession(id: string | undefined): ScanSession | undefined {
  if (!id) return;
  const session = sessions.get(id);
  if (!session) return;
  if (session.expiresAt <= Date.now()) {
    sessions.delete(id);
    return;
  }
  return session;
}
function cleanExpired() {
  for (const [id, session] of sessions) {
    if (session.expiresAt <= Date.now()) sessions.delete(id);
  }
}
function desktopSession(request: {headers: Record<string, any>}, id: string) {
  const session = getSession(id);
  const provided = request.headers['x-docscan-desktop-token'];
  if (!session || !tokenMatches(typeof provided === 'string' ? provided : undefined, session.desktopToken)) return null;
  return session;
}

export function registerMobileScanRoutes(app: FastifyInstance) {
  app.addContentTypeParser('image/jpeg', {parseAs: 'buffer', bodyLimit: MAX_FILE_BYTES}, (_request, body, done) => {
    done(null, body);
  });
  app.post('/api/mobile-scan/sessions', async (_request, reply) => {
    cleanExpired();
    const id = randomUUID();
    const pairCode = token();
    const desktopToken = token();
    const now = Date.now();
    sessions.set(id, {
      id, workspaceId: null, language: 'en', desktopToken, pairCode, mobileToken: null, createdAt: now,
      expiresAt: now + SESSION_TTL_MS, pairExpiresAt: now + PAIR_TTL_MS,
      file: null, imageUpdatedAt: null, consumed: false,
    });
    reply.header('Cache-Control', 'no-store');
    return {
      success: true, sessionId: id, desktopToken,
      expiresAt: new Date(now + SESSION_TTL_MS).toISOString(),
      pairUrl: `${MOBILE_PAIR_BASE}/api/mobile-scan/open?sid=${encodeURIComponent(id)}&code=${encodeURIComponent(pairCode)}`,
    };
  });

  // Android Chrome handles package-targeted intent:// links more reliably
  // than generic custom-scheme links. For QR scanners that open HTTP first,
  // this page attempts to hand off automatically and retains a tap fallback.
  // Browser autoplay restrictions mean the tap may still be required.
  app.get('/api/mobile-scan/open', async (request, reply) => {
    const { sid, code } = request.query as {sid?: string; code?: string};
    const session = getSession(sid);
    if (!session || session.pairExpiresAt < Date.now() || !tokenMatches(code, session.pairCode) || session.mobileToken) {
      return reply.code(404).send('Pairing link expired or already used.');
    }
    const params = `sid=${encodeURIComponent(session.id)}&code=${encodeURIComponent(session.pairCode)}`;
    const deepLink = `docscan://pair?${params}`;
    const intentLink = `intent://pair?${params}#Intent;scheme=docscan;package=com.docscan.scanner;end`;
    const nonce = randomBytes(18).toString('base64');
    reply.header('Cache-Control', 'no-store, max-age=0');
    reply.header('Referrer-Policy', 'no-referrer');
    reply.header('X-Content-Type-Options', 'nosniff');
    reply.header('Content-Security-Policy', `default-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}'`);
    reply.type('text/html; charset=utf-8');
    return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Open DOC SCAN</title>
  <style>
    body{background:#f5f7fd;color:#14223b;font-family:system-ui,sans-serif;margin:0;padding:20px}
    main{max-width:400px;margin:15vh auto;text-align:center;background:#fff;border:1px solid #e2e8f7;border-radius:22px;padding:32px 22px;box-shadow:0 18px 45px rgba(29,55,110,.08)}
    h1{font-size:26px}p{font-size:14px;line-height:1.5;color:#596783}
    a.primary{display:block;background:#4f73f1;color:#fff;text-decoration:none;padding:16px;border-radius:13px;font-weight:650;margin:20px 0 10px}
    a.secondary{display:inline-block;color:#5266a1;font-size:13px;margin:10px}
  </style>
</head>
<body>
 <main>
  <h1>DOC SCAN</h1>
  <p>Opening the installed scanner…</p>
  <a class="primary" id="launch" href="${intentLink}">Open DOC SCAN app</a>
  <p>If Android doesn't launch the app automatically, tap the button. You will confirm pairing inside DOC SCAN.</p>
  <a class="secondary" href="${deepLink}">Alternative app link</a>
  
 </main>
 <script nonce="${nonce}">
   // Best effort only: Chrome can block automatic external-app navigation.
   if (/Android/i.test(navigator.userAgent)) {
     window.location.href = ${JSON.stringify(intentLink)};
   }
 </script>
</body>
</html>`;
  });

  app.post('/api/mobile-scan/pair', async (request, reply) => {
    const { sessionId, pairCode } = (request.body ?? {}) as {sessionId?: string; pairCode?: string};
    const session = getSession(sessionId);
    if (!session || session.pairExpiresAt < Date.now() || !tokenMatches(pairCode, session.pairCode) || session.mobileToken) {
      return reply.code(403).send({success: false, error: 'Pairing code invalid, expired, or already used.'});
    }
    session.mobileToken = token();
    session.pairCode = ''; // One-time pairing; no token reuse.
    session.expiresAt = Date.now() + SESSION_TTL_MS;
    let context: {
      workspaceName: string;
      userName: string;
      userEmail: string;
      language: ScanLanguage;
    } | null = null;
    if (session.workspaceId) {
      try {
        const result = await pool.query(
          `SELECT w.name AS "workspaceName", u.name AS "userName", u.email AS "userEmail"
             FROM auth.workspace w
             JOIN auth.workspace_member wm ON wm."workspaceId" = w.id
             JOIN auth."user" u ON u.id = wm."userId"
            WHERE w.id = $1 AND wm.role = 'owner'
            LIMIT 1`,
          [session.workspaceId]
        );
        if (result.rows[0]) {
          context = {
            workspaceName: String(result.rows[0].workspaceName ?? ''),
            userName: String(result.rows[0].userName ?? ''),
            userEmail: String(result.rows[0].userEmail ?? ''),
            language: session.language,
          };
        }
      } catch {
        context = null;
      }
    }
    return {
      success: true,
      sessionId: session.id,
      mobileToken: session.mobileToken,
      preferredLanguage: session.language,
      context,
    };
  });

  app.get('/api/mobile-scan/sessions/:id', async (request, reply) => {
    const {id} = request.params as {id: string};
    const session = desktopSession(request, id);
    if (!session) return reply.code(403).send({success: false, error: 'Session unavailable.'});
    reply.header('Cache-Control', 'no-store');
    return {
      success: true,
      status: session.consumed ? 'complete' : session.file ? 'ready' : session.mobileToken ? 'paired' : 'waiting',
      hasImage: Boolean(session.file),
    };
  });

  app.post('/api/mobile-scan/sessions/:id/image', async (request, reply) => {
    const {id} = request.params as {id: string};
    const session = getSession(id);
    const header = request.headers['x-docscan-mobile-token'];
    if (!session || !tokenMatches(typeof header === 'string' ? header : undefined, session.mobileToken) || session.consumed) {
      return reply.code(403).send({success: false, error: 'Mobile pairing expired or invalid.'});
    }
    const mime = String(request.headers['content-type'] ?? '').split(';')[0].toLowerCase();
    if (mime !== 'image/jpeg') return reply.code(415).send({success: false, error: 'Only JPEG supported.'});
    const declaredLength = Number(request.headers['content-length'] ?? '0');
    if (declaredLength > MAX_FILE_BYTES) return reply.code(413).send({success: false, error: 'JPEG too large.'});
    const image = request.body;
    if (!Buffer.isBuffer(image)) return reply.code(400).send({success: false, error: 'JPEG body expected.'});
    if (image.length < 4 || image[0] !== 0xff || image[1] !== 0xd8 || image[image.length - 2] !== 0xff || image[image.length - 1] !== 0xd9) {
      return reply.code(400).send({success: false, error: 'Invalid JPEG image.'});
    }
    session.file = image;
    session.imageUpdatedAt = Date.now();
    return {success: true, bytes: image.length};
  });

  app.get('/api/mobile-scan/sessions/:id/image', async (request, reply) => {
    const {id} = request.params as {id: string};
    const session = desktopSession(request, id);
    if (!session) return reply.code(403).send({success: false, error: 'Session unavailable.'});
    if (!session.file) return reply.code(404).send({success: false, error: 'Image not received yet.'});
    const image = session.file;
    session.file = null;
    session.consumed = true;
    session.mobileToken = null;
    reply.header('Cache-Control', 'no-store');
    reply.type('image/jpeg');
    return reply.send(image);
  });

  app.delete('/api/mobile-scan/sessions/:id', async (request, reply) => {
    const {id} = request.params as {id: string};
    if (!desktopSession(request, id)) return reply.code(403).send({success: false});
    sessions.delete(id);
    return {success: true};
  });
}


async function workspacePrincipal(request: FastifyRequest): Promise<string | null> {
  const identity = await authSessionFromNodeHeaders(request.headers);
  if (!identity?.session || !identity.user?.id ||
      (process.env.SCANVIORA_REQUIRE_EMAIL_VERIFICATION === '1' && identity.user.emailVerified !== true)) return null;
  const memberships = await pool.query(
    'SELECT "workspaceId", role FROM auth.workspace_member WHERE "userId"=$1 LIMIT 2',
    [identity.user.id],
  );
  if (memberships.rowCount !== 1 || memberships.rows[0].role !== 'owner') return null;
  return String(memberships.rows[0].workspaceId);
}

function trustedOrigin(origin: unknown): boolean {
  return typeof origin === 'string' &&
    (process.env.SCANVIORA_AUTH_TRUSTED_ORIGINS || 'http://127.0.0.1:5173')
      .split(',').map((item) => item.trim()).filter(Boolean).includes(origin);
}

async function workspaceSession(request: FastifyRequest, id: string, mutation: boolean): Promise<{ session: ScanSession; workspaceId: string } | null> {
  if (mutation && !trustedOrigin(request.headers.origin)) return null;
  const workspaceId = await workspacePrincipal(request);
  if (!workspaceId) return null;
  const session = getSession(id);
  if (!session || session.workspaceId !== workspaceId) return null;
  const provided = request.headers['x-docscan-desktop-token'];
  if (!tokenMatches(typeof provided === 'string' ? provided : undefined, session.desktopToken)) return null;
  return { session, workspaceId };
}

export function registerWorkspaceMobileScanRoutes(app: FastifyInstance) {
  const prefix = '/api/workspace/mobile-scan';

  app.post(prefix + '/sessions', async (request, reply) => {
    if (!trustedOrigin(request.headers.origin)) return reply.code(403).send({ success: false, code: 'ORIGIN_DENIED' });
    const workspaceId = await workspacePrincipal(request).catch(() => null);
    if (!workspaceId) return reply.code(401).send({ success: false, code: 'UNAUTHENTICATED_OR_NO_WORKSPACE' });
    cleanExpired();
    const id = randomUUID();
    const pairCode = token();
    const desktopToken = token();
    const now = Date.now();
    sessions.set(id, {
      id,
      workspaceId,
      language: preferredLanguage(
        (request.body as { language?: unknown } | null)?.language
      ),
      desktopToken,
      pairCode,
      mobileToken: null,
      createdAt: now,
      expiresAt: now + SESSION_TTL_MS, pairExpiresAt: now + PAIR_TTL_MS,
      file: null, imageUpdatedAt: null, consumed: false,
    });
    reply.header('Cache-Control', 'no-store');
    return {
      success: true, sessionId: id, desktopToken,
      expiresAt: new Date(now + SESSION_TTL_MS).toISOString(),
      pairUrl: MOBILE_PAIR_BASE + '/api/mobile-scan/open?sid=' + encodeURIComponent(id) + '&code=' + encodeURIComponent(pairCode),
    };
  });

  app.get<{ Params: { id: string } }>(prefix + '/sessions/:id', async (request, reply) => {
    const found = await workspaceSession(request, request.params.id, false).catch(() => null);
    if (!found) return reply.code(403).send({ success: false, code: 'SESSION_UNAVAILABLE' });
    reply.header('Cache-Control', 'no-store');
    return {
      success: true,
      status: found.session.consumed ? 'complete'
        : found.session.file ? 'ready'
          : found.session.recognition ? 'recognized'
            : found.session.mobileToken ? 'paired' : 'waiting',
      hasImage: Boolean(found.session.file),
      hasRecognition: Boolean(found.session.recognition),
    };
  });

  app.post<{ Params: { id: string } }>(
    prefix + '/sessions/:id/recognize',
    async (request, reply) => {
      const session = getSession(request.params.id);
      const header = request.headers['x-docscan-mobile-token'];
      if (!session || !session.workspaceId ||
          !tokenMatches(typeof header === 'string' ? header : undefined,
            session.mobileToken) ||
          session.consumed) {
        return reply.code(403).send({
          success: false,
          code: 'MOBILE_SESSION_UNAVAILABLE',
        });
      }
      if (!request.isMultipart()) {
        return reply.code(415).send({
          success: false,
          code: 'MULTIPART_REQUIRED',
        });
      }
      try {
        const part = await request.file({
          limits: { files: 1, fileSize: MAX_FILE_BYTES },
        });
        if (!part || !['document', 'file'].includes(part.fieldname)) {
          return reply.code(400).send({
            success: false,
            code: 'DOCUMENT_REQUIRED',
          });
        }
        if (!['image/jpeg', 'image/png', 'image/webp'].includes(part.mimetype)) {
          return reply.code(415).send({
            success: false,
            code: 'UNSUPPORTED_IMAGE',
          });
        }
        const image = await part.toBuffer();
        if (image.length < 16 || image.length > MAX_FILE_BYTES ||
            part.file.truncated) {
          return reply.code(413).send({
            success: false,
            code: 'IMAGE_TOO_LARGE_OR_INVALID',
          });
        }
        const recognition = await recognizeGeminiDocumentImage(image, {
          workspaceId: session.workspaceId,
        });
        session.recognition = recognition;
        reply.header('Cache-Control', 'no-store');
        return recognition;
      } catch (error) {
        if (error instanceof GeminiApiError) {
          return reply
            .code(error.status === 429 ? 429 : 502)
            .send({
              success: false,
              code: error.category === 'RATE_LIMIT'
                ? 'GEMINI_RATE_LIMIT'
                : error.category === 'BUDGET' ? 'GEMINI_BUDGET' : 'GEMINI_UNAVAILABLE',
            });
        }
        if (error instanceof GeminiConfigurationError
            && error.code === 'GEMINI_DOCUMENT_PROCESSING_DISABLED') {
          const decision = resolveGeminiDocumentProcessing(process.env);
          return reply.code(503).send({
            success: false,
            code: 'GEMINI_DOCUMENT_PROCESSING_DISABLED',
            message: error.reason ?? geminiDocumentProcessingUnavailableReason(decision),
            reason: decision.reason,
            requiredConfiguration: [...GEMINI_REQUIRED_RELEASE_CONFIGURATION],
          });
        }
        request.log.warn('Mobile Gemini OCR failed');
        return reply.code(502).send({
          success: false,
          code: 'MOBILE_GEMINI_OCR_FAILED',
        });
      }
    }
  );

  app.get<{ Params: { id: string } }>(
    prefix + '/sessions/:id/recognition',
    async (request, reply) => {
      const found = await workspaceSession(
        request,
        request.params.id,
        false
      ).catch(() => null);
      if (!found) {
        return reply.code(403).send({
          success: false,
          code: 'SESSION_UNAVAILABLE',
        });
      }
      if (!found.session.recognition) {
        return reply.code(404).send({
          success: false,
          code: 'RECOGNITION_NOT_AVAILABLE',
        });
      }
      reply.header('Cache-Control', 'no-store');
      return found.session.recognition;
    }
  );

  app.get<{ Params: { id: string } }>(prefix + '/sessions/:id/image', async (request, reply) => {
    const found = await workspaceSession(request, request.params.id, false).catch(() => null);
    if (!found) return reply.code(403).send({ success: false, code: 'SESSION_UNAVAILABLE' });
    if (!found.session.file) return reply.code(404).send({ success: false, code: 'IMAGE_NOT_RECEIVED' });
    const image = found.session.file;
    found.session.file = null;
    found.session.consumed = true;
    found.session.mobileToken = null;
    reply.header('Cache-Control', 'no-store');
    reply.type('image/jpeg');
    return reply.send(image);
  });

  app.delete<{ Params: { id: string } }>(prefix + '/sessions/:id', async (request, reply) => {
    const found = await workspaceSession(request, request.params.id, true).catch(() => null);
    if (!found) return reply.code(403).send({ success: false, code: 'SESSION_UNAVAILABLE' });
    sessions.delete(request.params.id);
    return { success: true };
  });
}
