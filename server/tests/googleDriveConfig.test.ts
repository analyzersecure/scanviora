import assert from 'node:assert/strict';
import { resolveGoogleDriveOAuthConfig } from '../cloud/googleDriveConfig.ts';

const base = {
  GOOGLE_DRIVE_CLIENT_ID: 'client-id.apps.googleusercontent.com',
  GOOGLE_DRIVE_CLIENT_SECRET: 'client-secret',
  GOOGLE_DRIVE_ENCRYPTION_KEY: 'a'.repeat(64),
  GOOGLE_DRIVE_FRONTEND_URL: 'http://localhost:5173',
  GOOGLE_DRIVE_REDIRECT_URI: 'http://localhost:5173/api/cloud/drive/oauth/callback',
};

const valid = resolveGoogleDriveOAuthConfig(base);
assert.equal(valid.configured, true);
assert.equal(valid.frontendUrl, 'http://localhost:5173');
assert.equal(valid.redirectUri, 'http://localhost:5173/api/cloud/drive/oauth/callback');

const mismatch = resolveGoogleDriveOAuthConfig({
  ...base,
  GOOGLE_DRIVE_REDIRECT_URI: 'http://127.0.0.1:3001/api/cloud/drive/oauth/callback',
});
assert.equal(mismatch.configured, false);
assert.equal(mismatch.configurationCode, 'REDIRECT_ORIGIN_MISMATCH');

const missing = resolveGoogleDriveOAuthConfig({
  ...base,
  GOOGLE_DRIVE_CLIENT_SECRET: '',
});
assert.equal(missing.configured, false);
assert.equal(missing.configurationCode, 'OAUTH_CLIENT_MISSING');

console.log('PASS: Google Drive OAuth requires a same-origin localhost callback');
