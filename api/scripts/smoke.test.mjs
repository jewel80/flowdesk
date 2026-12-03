// Runtime smoke test against a running API. Uses only Node built-ins so it can
// run inside the production image (no devDependencies):
//
//   node --test scripts/smoke.test.mjs
//
// The API may be on this host (inside the api container) or on another
// container of the compose network, so the base URL is resolved by probing,
// in order, until one answers GET /health with 200:
//   $BASE_URL, http://localhost:$PORT/api/v1, http://127.0.0.1:$PORT/api/v1,
//   http://api:$PORT/api/v1   (PORT defaults to 3000)
//
// Env: BASE_URL, PORT, SMOKE_EMAIL / SMOKE_PASSWORD (default: seeded demo sales user).
import { test } from 'node:test';
import assert from 'node:assert/strict';

const PORT = process.env.PORT || 3000;
const CANDIDATES = [
  ...new Set(
    [
      process.env.BASE_URL,
      `http://localhost:${PORT}/api/v1`,
      `http://127.0.0.1:${PORT}/api/v1`,
      `http://api:${PORT}/api/v1`,
    ]
      .filter(Boolean)
      .map((url) => url.replace(/\/+$/, '')),
  ),
];
const EMAIL = process.env.SMOKE_EMAIL ?? 'sales@flowdesk.dev';
const PASSWORD = process.env.SMOKE_PASSWORD ?? 'password123';
const HEALTH_TIMEOUT_MS = 30_000;
const RETRY_INTERVAL_MS = 1_000;
const PROBE_TIMEOUT_MS = 2_000;
const REQUEST_TIMEOUT_MS = 5_000;

let baseUrl; // set by the health test to the first healthy candidate

const request = (path, init = {}) =>
  fetch(baseUrl + path, { ...init, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });

/** Returns null if `url` answers /health with 200, else a short failure reason. */
async function probe(url) {
  try {
    const res = await fetch(`${url}/health`, { signal: AbortSignal.timeout(PROBE_TIMEOUT_MS) });
    return res.status === 200 ? null : `HTTP ${res.status}`;
  } catch (err) {
    return err?.cause?.code ?? err?.name ?? String(err);
  }
}

let token;

test('GET /health becomes healthy within 30s', async () => {
  const deadline = Date.now() + HEALTH_TIMEOUT_MS;
  const lastResult = new Map();
  while (Date.now() < deadline) {
    for (const url of CANDIDATES) {
      const failure = await probe(url);
      if (failure === null) {
        baseUrl = url;
        console.log(`smoke: using API at ${baseUrl}`);
        const res = await request('/health');
        assert.equal(res.status, 200);
        const body = await res.json();
        assert.equal(body.status, 'ok');
        return;
      }
      lastResult.set(url, failure);
    }
    await new Promise((r) => setTimeout(r, RETRY_INTERVAL_MS));
  }
  const tried = CANDIDATES.map((url) => `  ${url}/health -> ${lastResult.get(url) ?? 'not tried'}`);
  assert.fail(
    `No healthy API after ${HEALTH_TIMEOUT_MS / 1000}s. Candidates tried:\n${tried.join('\n')}`,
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
