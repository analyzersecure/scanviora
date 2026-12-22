import assert from 'node:assert/strict';
import {
  LoginAttemptGuard,
  LOGIN_ATTEMPT_WINDOW_SECONDS,
  MAX_FAILED_LOGIN_ATTEMPTS,
} from '../auth/loginAttempts.ts';

const guard = new LoginAttemptGuard();
const key = '127.0.0.1:user@example.com';
let now = 1_000_000;

for (let attempt = 1; attempt < MAX_FAILED_LOGIN_ATTEMPTS; attempt += 1) {
  const result = guard.recordFailure(key, now);
  assert.equal(result.blockedFor, 0);
  assert.equal(result.remaining, MAX_FAILED_LOGIN_ATTEMPTS - attempt);
}

const blocked = guard.recordFailure(key, now);
assert.equal(blocked.remaining, 0);
assert.equal(blocked.blockedFor, LOGIN_ATTEMPT_WINDOW_SECONDS);
assert.equal(guard.retryAfter(key, now), LOGIN_ATTEMPT_WINDOW_SECONDS);

now += LOGIN_ATTEMPT_WINDOW_SECONDS * 1000;
assert.equal(guard.retryAfter(key, now), 0);

guard.recordSuccess(key);
assert.equal(guard.retryAfter(key, now), 0);

console.log('PASS: login is blocked after five failed attempts for one minute');
