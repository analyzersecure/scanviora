#!/usr/bin/env node
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import pg from 'pg';

const { Pool } = pg;
const baseUrl = (process.env.SCANVIORA_E2E_API_URL || 'http://127.0.0.1:3001').replace(/\/$/, '');
const origin = process.env.SCANVIORA_E2E_ORIGIN || 'http://127.0.0.1:5173';
const email = `account-deletion-e2e-${randomUUID()}@example.test`;
const password = `Synthetic-${randomUUID()}-Password`;
const pool = process.env.DATABASE_URL
  ? new Pool({
      connectionString: process.env.DATABASE_URL,
      options: '-c search_path=auth',
      max: 1,
      connectionTimeoutMillis: 5_000,
    })
  : null;

function cookieHeader(response, previous = '') {
  const values = new Map();
  for (const cookie of previous.split(';').map(value => value.trim()).filter(Boolean)) {
    const separator = cookie.indexOf('=');
    if (separator > 0) values.set(cookie.slice(0, separator), cookie.slice(separator + 1));
  }
  for (const cookie of response.headers.getSetCookie()) {
    const pair = cookie.split(';', 1)[0];
    const separator = pair.indexOf('=');
    if (separator <= 0) continue;
    const name = pair.slice(0, separator);
    const value = pair.slice(separator + 1);
    if (value) values.set(name, value);
    else values.delete(name);
  }
  return [...values].map(([name, value]) => `${name}=${value}`).join('; ');
}

async function jsonRequest(path, { cookie = '', method = 'GET', body } = {}) {
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      Accept: 'application/json',
      Origin: origin,
      ...(cookie ? { Cookie: cookie } : {}),
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  let payload = null;
  try {
    payload = text ? JSON.parse(text) : null;
  } catch {
    payload = text;
  }
  return { response, payload, cookie: cookieHeader(response, cookie) };
}

let activeCookie = '';
let secondSessionCookie = '';
let completed = false;
try {
  const signUp = await jsonRequest('/api/auth/sign-up/email', {
    method: 'POST',
    body: {
      email,
      password,
      name: 'Synthetic Account Deletion Test',
      firstName: 'Synthetic',
      lastName: 'Deletion Test',
    },
  });
  assert.ok(signUp.response.ok, `sign-up failed: HTTP ${signUp.response.status}`);
  activeCookie = signUp.cookie;
  assert.ok(activeCookie, 'sign-up did not establish a session cookie');

  const status = await jsonRequest('/api/account/deletion/status', { cookie: activeCookie });
  assert.equal(status.response.status, 200);
  assert.equal(status.payload?.authenticated, true);
  assert.equal(status.payload?.email, email);

  const secondSignIn = await jsonRequest('/api/auth/sign-in/email', {
    method: 'POST',
    body: { email, password },
  });
  assert.ok(secondSignIn.response.ok, `second sign-in failed: HTTP ${secondSignIn.response.status}`);
  secondSessionCookie = secondSignIn.cookie;
  assert.ok(secondSessionCookie, 'second sign-in did not establish a session cookie');

  const wrongPassword = await jsonRequest('/api/account/delete', {
    method: 'POST',
    cookie: activeCookie,
    body: {
      password: `${password}-wrong`,
      confirmation: 'DELETE MY ACCOUNT',
      acknowledgeRetention: true,
    },
  });
  assert.equal(wrongPassword.response.status, 401);
  assert.equal(wrongPassword.payload?.code, 'REAUTHENTICATION_FAILED');

  const deleted = await jsonRequest('/api/account/delete', {
    method: 'POST',
    cookie: activeCookie,
    body: {
      password,
      confirmation: 'DELETE MY ACCOUNT',
      acknowledgeRetention: true,
    },
  });
  assert.equal(deleted.response.status, 200, JSON.stringify(deleted.payload));
  assert.equal(deleted.payload?.deleted, true);
  assert.equal(deleted.payload?.signedOut, true);
  completed = true;

  for (const [label, cookie] of [
    ['first', activeCookie],
    ['second', secondSessionCookie],
  ]) {
    const invalidated = await jsonRequest('/api/account/deletion/status', { cookie });
    assert.equal(invalidated.response.status, 401, `${label} session remained valid`);
  }

  if (pool) {
    const remaining = await pool.query(
      `SELECT COUNT(*)::int AS count FROM auth."user" WHERE email=$1`,
      [email],
    );
    assert.equal(remaining.rows[0]?.count, 0);
  }

  console.log(JSON.stringify({
    success: true,
    authenticated: true,
    wrongPasswordRejected: true,
    reauthenticationAccepted: true,
    accountDeleted: true,
    firstSessionInvalidated: true,
    secondSessionInvalidated: true,
    databaseUserRemoved: Boolean(pool),
  }, null, 2));
} finally {
  if (!completed && pool) {
    await pool.query('DELETE FROM auth."user" WHERE email=$1', [email]).catch(() => undefined);
  }
  await pool?.end();
}
