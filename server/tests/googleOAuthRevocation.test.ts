import assert from 'node:assert/strict';
import { createCipheriv, randomBytes } from 'node:crypto';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  revokeGoogleOAuthToken,
  revokeWorkspaceDriveCredential,
} from '../cloud/googleDrive';

test('Google disconnect revocation sends the token in the request body', async () => {
  let capturedUrl = '';
  let capturedInit: RequestInit | undefined;
  const request = async (input: string | URL | Request, init?: RequestInit) => {
    capturedUrl = String(input);
    capturedInit = init;
    return new Response(null, { status: 200 });
  };

  assert.equal(await revokeGoogleOAuthToken('synthetic-token', request as typeof fetch), true);
  assert.equal(capturedUrl, 'https://oauth2.googleapis.com/revoke');
  assert.equal(capturedInit?.method, 'POST');
  assert.equal(new URLSearchParams(String(capturedInit?.body)).get('token'), 'synthetic-token');
  assert.equal(new Headers(capturedInit?.headers).has('Authorization'), false);
});

test('Google disconnect revocation fails closed without throwing', async () => {
  const request = async () => {
    throw new Error('network unavailable');
  };
  assert.equal(await revokeGoogleOAuthToken('synthetic-token', request as typeof fetch), false);
  assert.equal(await revokeGoogleOAuthToken('', request as typeof fetch), false);
});

test('account deletion revokes the encrypted workspace Drive credential', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'scanviora-drive-revoke-'));
  const workspaceId = '11111111-1111-4111-8111-111111111111';
  const keyHex = 'ab'.repeat(32);
  const previous = {
    clientId: process.env.GOOGLE_DRIVE_CLIENT_ID,
    clientSecret: process.env.GOOGLE_DRIVE_CLIENT_SECRET,
    encryptionKey: process.env.GOOGLE_DRIVE_ENCRYPTION_KEY,
  };
  try {
    process.env.GOOGLE_DRIVE_CLIENT_ID = 'synthetic-client-id';
    process.env.GOOGLE_DRIVE_CLIENT_SECRET = 'synthetic-client-secret';
    process.env.GOOGLE_DRIVE_ENCRYPTION_KEY = keyHex;
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', Buffer.from(keyHex, 'hex'), iv);
    const plain = Buffer.from(JSON.stringify({
      refreshToken: 'synthetic-stored-refresh-token',
      workspaceId,
      email: 'drive@example.test',
      connectedAt: '2026-11-14T00:00:00.000Z',
    }));
    const cipherText = Buffer.concat([cipher.update(plain), cipher.final()]);
    const authTag = cipher.getAuthTag();
    const driveDirectory = path.join(root, 'workspaces', workspaceId, 'drive');
    await mkdir(driveDirectory, { recursive: true });
    await writeFile(path.join(driveDirectory, 'credentials.enc.json'), JSON.stringify({
      v: 1,
      iv: iv.toString('hex'),
      authTag: authTag.toString('hex'),
      cipherText: cipherText.toString('hex'),
    }));
    let revokedToken = '';
    const request = async (_input: string | URL | Request, init?: RequestInit) => {
      revokedToken = new URLSearchParams(String(init?.body)).get('token') || '';
      return new Response(null, { status: 200 });
    };
    assert.equal(
      await revokeWorkspaceDriveCredential(workspaceId, root, request as typeof fetch),
      true,
    );
    assert.equal(revokedToken, 'synthetic-stored-refresh-token');
  } finally {
    if (previous.clientId === undefined) delete process.env.GOOGLE_DRIVE_CLIENT_ID;
    else process.env.GOOGLE_DRIVE_CLIENT_ID = previous.clientId;
    if (previous.clientSecret === undefined) delete process.env.GOOGLE_DRIVE_CLIENT_SECRET;
    else process.env.GOOGLE_DRIVE_CLIENT_SECRET = previous.clientSecret;
    if (previous.encryptionKey === undefined) delete process.env.GOOGLE_DRIVE_ENCRYPTION_KEY;
    else process.env.GOOGLE_DRIVE_ENCRYPTION_KEY = previous.encryptionKey;
    await rm(root, { recursive: true, force: true });
  }
});
