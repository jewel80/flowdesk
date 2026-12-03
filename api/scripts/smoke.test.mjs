// Runtime smoke test against a running API. Uses only Node built-ins so it can
// run inside the production image (no devDependencies):
//
//   node --test scripts/smoke.test.mjs
//
// Env: BASE_URL (default http://localhost:${PORT||3000}/api/v1),
//      SMOKE_EMAIL / SMOKE_PASSWORD (default: seeded demo sales user).
import { test } from 'node:test';
import assert from 'node:assert/strict';

const BASE_URL = (
  process.env.BASE_URL ?? `http://localhost:${process.env.PORT || 3000}/api/v1`
).replace(/\/+$/, '');
const EMAIL = process.env.SMOKE_EMAIL ?? 'sales@flowdesk.dev';
const PASSWORD = process.env.SMOKE_PASSWORD ?? 'password123';
const HEALTH_TIMEOUT_MS = 30_000;
const REQUEST_TIMEOUT_MS = 5_000;

const request = (path, init = {}) =>
  fetch(BASE_URL + path, { ...init, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });

let token;

test('GET /health becomes healthy within 30s', async () => {
  const deadline = Date.now() + HEALTH_TIMEOUT_MS;
  let lastError;
  while (Date.now() < deadline) {
    try {
      const res = await request('/health');
      if (res.status === 200) {
        const body = await res.json();
        assert.equal(body.status, 'ok');
        return;
      }
      lastError = new Error(`HTTP ${res.status}`);
    } catch (err) {
      lastError = err;
    }
    await new Promise((r) => setTimeout(r, 1_000));
  }
  assert.fail(
    `${BASE_URL}/health not healthy after ${HEALTH_TIMEOUT_MS / 1000}s: ${lastError?.message ?? lastError}`,
  );
});

test('POST /auth/login with the demo user returns an access token', async () => {
  const res = await request('/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: EMAIL, password: PASSWORD }),
  });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(typeof body.accessToken, 'string');
  assert.ok(body.accessToken.length > 0, 'accessToken is empty');
  token = body.accessToken;
});

test('GET /auth/me with the token returns 200', async () => {
  assert.ok(token, 'no token (login test failed)');
  const res = await request('/auth/me', { headers: { Authorization: `Bearer ${token}` } });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.email, EMAIL);
});

test('GET /auth/me without a token returns 401', async () => {
  const res = await request('/auth/me');
  assert.equal(res.status, 401);
});
