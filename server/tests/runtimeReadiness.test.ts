import assert from 'node:assert/strict';
import Fastify from 'fastify';
import { registerHealthRoutes } from '../health.ts';
import { validateRuntimeEnvironment } from '../runtimeConfig.ts';

const base = {
  NODE_ENV: 'production',
  DATABASE_URL: 'postgresql://app:secret@db.internal:5432/doc_scan',
  BETTER_AUTH_URL: 'https://app.example.com',
  BETTER_AUTH_SECRET: 'a'.repeat(64),
  SCANVIORA_AUTH_TRUSTED_ORIGINS: 'https://app.example.com',
  SCANVIORA_AUTH_PHASE1: '1',
  SCANVIORA_REQUIRE_EMAIL_VERIFICATION: '1',
  SCANVIORA_SMTP_URL: 'smtp://user:secret@smtp.example.com:587',
  SCANVIORA_MAIL_FROM: 'no-reply@example.com',
  GEMINI_API_KEY: 'test-only-gemini-key',
  DOC_SCAN_PUBLIC_SIGNING_URL: 'https://app.example.com',
  DOC_SCAN_SIGNING_DEMO_MODE: 'false',
  SCANVIORA_API_PORT: '3001',
};

const valid = validateRuntimeEnvironment(base);
assert.equal(valid.production, true);
assert.equal(valid.host, '127.0.0.1');
assert.equal(valid.port, 3001);
assert.doesNotThrow(() => validateRuntimeEnvironment({
  ...base,
  GEMINI_API_KEY: '',
}));
assert.throws(
  () => validateRuntimeEnvironment({
    ...base,
    GEMINI_API_KEY: '',
    GEMINI_DOCUMENT_PROCESSING_RELEASE_APPROVED: '1',
  }),
  /GEMINI_API_KEY_MISSING/,
);

assert.throws(
  () => validateRuntimeEnvironment({ ...base, SCANVIORA_AUTH_PHASE1: '0' }),
  /SCANVIORA_AUTH_PHASE1_REQUIRED/,
);
assert.throws(
  () => validateRuntimeEnvironment({ ...base, BETTER_AUTH_URL: 'http://app.example.com' }),
  /MUST_USE_HTTPS/,
);
assert.throws(
  () => validateRuntimeEnvironment({ ...base, DOC_SCAN_SIGNING_DEMO_MODE: 'true' }),
  /DEMO_SIGNING_MUST_BE_DISABLED/,
);
assert.throws(
  () => validateRuntimeEnvironment({ ...base, SCANVIORA_AUTH_TRUSTED_ORIGINS: 'https://other.example.com' }),
  /BETTER_AUTH_URL_NOT_TRUSTED/,
);

const healthy = Fastify();
registerHealthRoutes(healthy, process.cwd(), {
  checkDatabase: async () => undefined,
  checkOcrConfigured: async () => undefined,
});
const live = await healthy.inject({ method: 'GET', url: '/health/live' });
assert.equal(live.statusCode, 200);
process.env.SCANVIORA_RELEASE = 'v2.1.2';
const ready = await healthy.inject({ method: 'GET', url: '/health/ready' });
assert.equal(ready.statusCode, 200);
assert.equal(ready.json().status, 'ready');
assert.equal(ready.json().release, 'v2.1.2');
assert.equal(ready.json().checks.database, 'ok');
assert.equal(ready.json().checks.storage, 'ok');
assert.equal(ready.json().checks.ocr, 'ok');
assert.equal(ready.json().capabilities.ocr.status, 'ok');
assert.ok(['configured', 'not_configured'].includes(
  ready.json().capabilities.googleLogin.status,
));
assert.ok(['approved', 'pending_verification', 'controlled_verification'].includes(
  ready.json().capabilities.googleDrive.access,
));
await healthy.close();

const unavailable = Fastify();
registerHealthRoutes(unavailable, process.cwd(), {
  checkDatabase: async () => { throw new Error('offline'); },
  checkOcrConfigured: async () => undefined,
});
const notReady = await unavailable.inject({ method: 'GET', url: '/health/ready' });
assert.equal(notReady.statusCode, 503);
assert.equal(notReady.json().checks.database, 'failed');
await unavailable.close();

console.log('PASS 12: production config validation and database/storage readiness');
