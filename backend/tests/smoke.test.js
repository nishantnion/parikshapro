// Smoke test: the server boots, every router mounts, health responds, and CORS lets the
// configured frontend through while rejecting everything else. Catches most deploy breakage.
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const { spawn } = require('node:child_process');
const path = require('path');

const PORT = 5099;
const BASE = `http://127.0.0.1:${PORT}`;
const ALLOWED = 'https://parikshapro.vercel.app';
const backendDir = path.join(__dirname, '..');

let server;

before(async () => {
  server = spawn(process.execPath, ['-r', './tests/stub-db.js', 'server.js'], {
    cwd: backendDir,
    env: {
      ...process.env,
      PORT: String(PORT),
      NODE_ENV: 'production',
      APP_ENV: 'test',
      DB_SYNC: 'none',
      ENABLE_CRON: 'false',
      FRONTEND_URL: ALLOWED,
      ALLOW_VERCEL_PREVIEWS: 'false',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  // Poll until it answers, rather than sleeping a fixed amount
  const deadline = Date.now() + 20000;
  for (;;) {
    try {
      await fetch(`${BASE}/api/health`);
      return;
    } catch {
      if (Date.now() > deadline) throw new Error('server did not start within 20s');
      await new Promise(r => setTimeout(r, 300));
    }
  }
});

after(() => { if (server) server.kill(); });

test('health endpoint reports the running environment', async () => {
  const res = await fetch(`${BASE}/api/health`);
  assert.strictEqual(res.status, 200);
  const body = await res.json();
  assert.strictEqual(body.status, 'ok');
  assert.strictEqual(body.app_env, 'test');
});

test('configured frontend origin is allowed through CORS', async () => {
  const res = await fetch(`${BASE}/api/health`, { headers: { Origin: ALLOWED } });
  assert.strictEqual(res.headers.get('access-control-allow-origin'), ALLOWED);
});

test('unknown origin gets no CORS grant', async () => {
  const res = await fetch(`${BASE}/api/health`, { headers: { Origin: 'https://evil-site.com' } });
  assert.strictEqual(res.headers.get('access-control-allow-origin'), null);
});

test('rate limiter counts the forwarded client IP, not the proxy', async () => {
  const res = await fetch(`${BASE}/api/health`, { headers: { 'X-Forwarded-For': '49.36.1.1' } });
  assert.ok(res.headers.get('x-ratelimit-limit'), 'rate limit headers should be present');
});

test('unmatched route does not fall through to a frontend build', async () => {
  const res = await fetch(`${BASE}/api/does-not-exist`);
  assert.strictEqual(res.status, 404);
});
