// Smoke test: the server boots, every router mounts, health responds, and CORS lets the
// configured frontend through while rejecting everything else. Catches most deploy breakage.
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const { spawn } = require('node:child_process');
const path = require('path');

// Random high port — a fixed one fails the whole suite when something else
// (a stray dev server, a previous run) already holds it.
const PORT = 5100 + Math.floor(Math.random() * 400);
const BASE = `http://127.0.0.1:${PORT}`;
const ALLOWED = 'https://parikshapro.vercel.app';
const backendDir = path.join(__dirname, '..');

let server;
let serverOutput = '';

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
      CORS_EXTRA_ORIGINS: 'https://parikshapro.in, https://www.parikshapro.in, https://rankdeskai.in, https://www.rankdeskai.in',
      ALLOW_VERCEL_PREVIEWS: 'false',
      ALLOW_LAN_ORIGINS: 'true',
      JWT_SECRET: 'smoke-test-access-secret-0123456789abcdef', JWT_REFRESH_SECRET: 'smoke-test-refresh-secret-0123456789abcdef', // production refuses to boot without real ones
      GOOGLE_CLIENT_ID: '',        // a developer's .env must not change what these tests mean (dotenv never overrides a variable that is set)
      AUTH_RATE_LIMIT_MAX: '',     // '' = the built-in 10 per window, shared by every /api/auth route below: keep this file under it (it uses 8)
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  // Keep the server's own output so a startup failure says why
  server.stdout.on('data', d => { serverOutput += d; });
  server.stderr.on('data', d => { serverOutput += d; });

  // Poll until it answers, rather than sleeping a fixed amount
  const deadline = Date.now() + 20000;
  for (;;) {
    try {
      await fetch(`${BASE}/api/health`);
      return;
    } catch {
      if (Date.now() > deadline) {
        throw new Error(`server did not start within 20s on port ${PORT}\n--- server output ---\n${serverOutput}`);
      }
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

test('extra origins from CORS_EXTRA_ORIGINS are allowed', async () => {
  const origin = 'https://www.parikshapro.in';
  const res = await fetch(`${BASE}/api/health`, { headers: { Origin: origin } });
  assert.strictEqual(res.headers.get('access-control-allow-origin'), origin);
});

test('the rankdeskai.in origins are allowed next to the old parikshapro.in ones', async () => {
  for (const origin of ['https://rankdeskai.in', 'https://www.rankdeskai.in']) {
    const res = await fetch(`${BASE}/api/health`, { headers: { Origin: origin } });
    assert.strictEqual(res.headers.get('access-control-allow-origin'), origin);
  }
});

test('local-network origin is allowed when ALLOW_LAN_ORIGINS is on', async () => {
  const origin = 'http://192.168.1.7:8081';
  const res = await fetch(`${BASE}/api/health`, { headers: { Origin: origin } });
  assert.strictEqual(res.headers.get('access-control-allow-origin'), origin);
});

test('a public IP-shaped origin is not mistaken for a local one', async () => {
  const res = await fetch(`${BASE}/api/health`, { headers: { Origin: 'http://172.67.1.1' } });
  assert.strictEqual(res.headers.get('access-control-allow-origin'), null);
});

test("this project's own Vercel deployment URL is allowed", async () => {
  // Vercel's dashboard links to the per-deploy hostname, not the stable domain
  const origin = 'https://parikshapro-oqljd0r4a-nishants-projects-54721e18.vercel.app';
  const res = await fetch(`${BASE}/api/health`, { headers: { Origin: origin } });
  assert.strictEqual(res.headers.get('access-control-allow-origin'), origin);
});

test("another project's Vercel app is still refused", async () => {
  const res = await fetch(`${BASE}/api/health`, { headers: { Origin: 'https://someone-else-app.vercel.app' } });
  assert.strictEqual(res.headers.get('access-control-allow-origin'), null);
});

test('unknown origin gets no CORS grant', async () => {
  const res = await fetch(`${BASE}/api/health`, { headers: { Origin: 'https://evil-site.com' } });
  assert.strictEqual(res.headers.get('access-control-allow-origin'), null);
});

test('rate limiter applies to API routes behind a proxy', async () => {
  const res = await fetch(`${BASE}/api/exams/categories`, { headers: { 'X-Forwarded-For': '49.36.1.1' } });
  assert.ok(res.headers.get('x-ratelimit-limit'), 'rate limit headers should be present');
});

test('health is exempt from the rate limiter', async () => {
  // The uptime monitor polls this every few minutes; it must not consume a
  // real user's budget.
  const res = await fetch(`${BASE}/api/health`);
  assert.strictEqual(res.headers.get('x-ratelimit-limit'), null);
});

test('unmatched route does not fall through to a frontend build', async () => {
  const res = await fetch(`${BASE}/api/does-not-exist`);
  assert.strictEqual(res.status, 404);
});


// The push diagnostics report whether FCM is configured and can fire a real
// push. Both are admin-only, and nothing else in the suite would notice if a
// refactor dropped adminAuth from one of them.
test('push diagnostics refuse an anonymous caller', async () => {
  for (const [method, path] of [['GET', '/api/admin/push/status'], ['POST', '/api/admin/push/test']]) {
    const res = await fetch(`${BASE}${path}`, { method });
    assert.strictEqual(res.status, 401, `${method} ${path} should be 401 without a token`);
  }
});

test('push diagnostics refuse a forged token', async () => {
  // Signed with the wrong secret: must fail verification rather than being
  // trusted for its claims, admin role included.
  const forged = require('jsonwebtoken').sign({ id: 1, role: 'superadmin' }, 'not-the-real-secret');
  for (const [method, path] of [['GET', '/api/admin/push/status'], ['POST', '/api/admin/push/test']]) {
    const res = await fetch(`${BASE}${path}`, { method, headers: { Authorization: `Bearer ${forged}` } });
    assert.strictEqual(res.status, 401, `${method} ${path} should reject a forged token`);
  }
});

// A reset link must never be mailed to an address the caller chose. An ARRAY of emails
// used to pass validation (each element is checked), find the victim through `IN (...)`,
// and send the reset link to every recipient in it. Each route has to refuse a non-string
// before it touches the database, which is why these run against the stub-db server.
test('email routes refuse an array of addresses', async () => {
  const body = JSON.stringify({ email: ['victim@example.com', 'attacker@evil.example'], password: 'Testing@123', name: 'Eve' });
  for (const path of ['/api/auth/forgot-password', '/api/auth/resend-otp', '/api/auth/login', '/api/auth/register']) {
    const res = await fetch(`${BASE}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body });
    assert.strictEqual(res.status, 400, `${path} should reject an array, got ${res.status}`);
  }
});

// POST /api/auth/google is mounted, validates before anything else, answers 503 when GOOGLE_CLIENT_ID is unset (it is not in this server's env) and sits behind the auth limiter.
test('google sign-in route: 400 on an array credential, 503 when not set up, rate limited like the other auth routes (2 requests: the auth limiter budget is shared)', async () => {
  const post = (b) => fetch(`${BASE}/api/auth/google`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) });
  assert.strictEqual((await post({ credential: ['a', 'b'] })).status, 400);
  const ok = await post({ credential: 'a.b.c' });
  assert.strictEqual(ok.status, 503); assert.deepStrictEqual(await ok.json(), { error: 'Google sign-in is not set up' });
  assert.strictEqual(ok.headers.get('x-ratelimit-limit'), '10', 'the auth limiter (10 per window), not the global one (1000), is mounted on this path');
});

test('email routes refuse an object in place of an address', async () => {
  const body = JSON.stringify({ email: { $ne: null }, password: 'x' });
  for (const path of ['/api/auth/forgot-password', '/api/auth/login']) {
    const res = await fetch(`${BASE}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body });
    assert.strictEqual(res.status, 400, `${path} should reject an object, got ${res.status}`);
  }
});

// NDA's Maths and GAT papers carry different marks (+2.5/-0.83 and +4/-1.33, a third of the
// question's marks); CUET is 50 compulsory questions per paper at +5/-1. The list the app
// shows has to say so.
test('categories report the official NDA and CUET marking', async () => {
  const { categories } = await (await fetch(`${BASE}/api/exams/categories`)).json();
  const nda = categories.find(c => c.id === 'nda');
  assert.deepStrictEqual(nda.sections.map(s => [s.name, s.count, s.marking.correct, s.marking.wrong]),
    [['Mathematics', 120, 2.5, -0.83], ['General Ability Test', 150, 4, -1.33]]);
  const cuet = categories.find(c => c.id === 'cuet');
  assert.deepStrictEqual(cuet.sections.map(s => s.count), [50, 50, 50]);
  assert.deepStrictEqual(cuet.marking_scheme, { correct: 5, wrong: -1 });
  assert.strictEqual(cuet.duration_minutes, 180);
});
