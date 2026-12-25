// Security audit, HTTP layer: the REAL server (server.js) on a throwaway SQLite file, in production mode, talked to over a socket.
// Headers, CORS, body limits, malformed input, error shape (no stack), query-parameter injection, auth rate limit, webhook signature on the RAW body.
// Local only (127.0.0.1); fake @example.test users.
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const { spawn } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const PORT = 5600 + Math.floor(Math.random() * 300);
const BASE = `http://127.0.0.1:${PORT}`;
const ALLOWED = 'https://app.example.test';
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'sec-http-'));
const WH = 'whsec-test-secret';
let server, out = '';

before(async () => {
  server = spawn(process.execPath, ['-r', './tests/sqlite-db.js', 'server.js'], {
    cwd: path.join(__dirname, '..'),
    env: { ...process.env, PORT: String(PORT), NODE_ENV: 'production', APP_ENV: 'test', DB_SYNC: 'sync', ENABLE_CRON: 'false', QA_SQLITE_FILE: path.join(scratch, 'qa.sqlite'),
      JWT_SECRET: 'http-test-access-secret-0123456789abcdef', JWT_REFRESH_SECRET: 'http-test-refresh-secret-0123456789abcdef', BCRYPT_ROUNDS: '4',
      FRONTEND_URL: ALLOWED, CORS_EXTRA_ORIGINS: '', ALLOW_VERCEL_PREVIEWS: 'false', ALLOW_LAN_ORIGINS: 'false', GOOGLE_CLIENT_ID: '', AUTH_RATE_LIMIT_MAX: '', RAZORPAY_WEBHOOK_SECRET: WH,
      RAZORPAY_KEY_ID: '', EMAIL_USER: '', EMAIL_PASS: '', EMAIL_HOST: '' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  server.stdout.on('data', d => { out += d; }); server.stderr.on('data', d => { out += d; });
  const deadline = Date.now() + 25000;
  for (;;) { try { await fetch(`${BASE}/api/health`); return; } catch { if (Date.now() > deadline) throw new Error('server did not start\n' + out); await new Promise(r => setTimeout(r, 300)); } }
});
after(() => { if (server) server.kill(); try { fs.rmSync(scratch, { recursive: true, force: true }); } catch {} });

let ipn = 0; const nextIp = () => `10.77.${(ipn >> 8) & 255}.${++ipn & 255}`;
const call = async (method, p, { body, raw, token, headers = {}, ip } = {}) => {
  const r = await fetch(BASE + p, { method, headers: { 'X-Forwarded-For': ip || nextIp(), ...(raw === undefined && body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers }, body: raw !== undefined ? raw : body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text(); let json = null; try { json = JSON.parse(text); } catch {}
  return { status: r.status, json, text, headers: r.headers };
};
const noLeak = (r) => { assert.ok(!/node_modules|\.js:\d+|\bat (async )?[\w.<>]+ \(|SequelizeDatabaseError|SELECT |sqlite|C:\\|\/home\//i.test(r.text), 'no stack trace or SQL in: ' + r.text.slice(0, 200)); };

test('security headers on every response: no x-powered-by, HSTS, nosniff, permissions-policy, strict CSP, no referrer', async () => {
  const r = await call('GET', '/api/health'); const h = (k) => r.headers.get(k);
  assert.strictEqual(h('x-powered-by'), null);
  assert.match(h('strict-transport-security'), /max-age=\d{7,}/);
  assert.strictEqual(h('x-content-type-options'), 'nosniff');
  assert.match(h('permissions-policy'), /camera=\(\)/); assert.match(h('permissions-policy'), /geolocation=\(\)/);
  assert.match(h('content-security-policy'), /default-src 'none'/); assert.match(h('content-security-policy'), /frame-ancestors 'none'/);
  assert.ok(h('referrer-policy'));
});

test('CORS: the configured origin is allowed with credentials, a stranger gets no CORS headers (also on a preflight), never a wildcard', async () => {
  const ok = await call('GET', '/api/health', { headers: { Origin: ALLOWED } });
  assert.strictEqual(ok.headers.get('access-control-allow-origin'), ALLOWED); assert.strictEqual(ok.headers.get('access-control-allow-credentials'), 'true');
  for (const o of ['https://evil.example', 'https://app.example.test.evil.example', 'null', 'https://parikshapro.vercel.app']) {
    const r = await call('GET', '/api/health', { headers: { Origin: o } }); assert.strictEqual(r.headers.get('access-control-allow-origin'), null, o);
    const p = await call('OPTIONS', '/api/auth/login', { headers: { Origin: o, 'Access-Control-Request-Method': 'POST' } }); assert.strictEqual(p.headers.get('access-control-allow-origin'), null, 'preflight ' + o);
  }
});

test('malformed JSON is a clean 400, an oversized body a clean 413, and neither shows a stack', async () => {
  const bad = await call('POST', '/api/auth/login', { raw: '{"email": "a@example.test", ', headers: { 'Content-Type': 'application/json' } });
  assert.strictEqual(bad.status, 400); assert.deepStrictEqual(bad.json, { error: 'Malformed JSON body' }); noLeak(bad);
  const big = await call('POST', '/api/auth/login', { raw: JSON.stringify({ email: 'a@example.test', password: 'x'.repeat(2 * 1024 * 1024) }), headers: { 'Content-Type': 'application/json' } });
  assert.strictEqual(big.status, 413); noLeak(big);
  const small = await call('POST', '/api/auth/login', { body: { email: 'a@example.test', password: 'x'.repeat(2000) } });
  assert.strictEqual(small.status, 400, 'a 2000-char password is over the 1024 cap, a 400 not a bcrypt run');
});

test('401 / 403 / 404 shapes carry a short message and nothing else', async () => {
  const none = await call('GET', '/api/user/profile'); assert.strictEqual(none.status, 401); assert.deepStrictEqual(none.json, { error: 'No token provided' });
  const bad = await call('GET', '/api/user/profile', { token: 'junk' }); assert.strictEqual(bad.status, 401); assert.deepStrictEqual(Object.keys(bad.json), ['error']); noLeak(bad);
  const admin = await call('GET', '/api/admin/users'); assert.strictEqual(admin.status, 401);
  const nf = await call('GET', '/api/nope/../../etc/passwd'); noLeak(nf);
  const dot = await call('GET', '/api/%2e%2e/%2e%2e/server.js'); noLeak(dot); assert.ok(!/require\(/.test(dot.text));
});

test('a student cannot reach any admin route; an object smuggled into a query string is just a string', async () => {
  const email = `http-${crypto.randomBytes(3).toString('hex')}@example.test`;
  const reg = await call('POST', '/api/auth/register', { body: { name: 'Http Tester', email, password: 'correct-horse-1' } });
  assert.strictEqual(reg.status, 201, reg.text); const token = reg.json.tokens.access;
  for (const p of ['/api/admin/users', '/api/admin/stats', '/api/admin/transactions', '/api/admin/audit', '/api/admin/bank']) { const r = await call('GET', p, { token }); assert.strictEqual(r.status, 403, p); assert.ok(!r.json.users && !r.json.stats); }
  for (const q of ['exam_id[$ne]=x', 'exam_id[]=a&exam_id[]=b', 'exam_id=a&exam_id=b', 'limit[$gt]=0', 'sort[a]=b&page[x]=1', 'exam_id=%27%20OR%201%3D1--']) {
    for (const p of ['/api/forum/posts', '/api/study/notes', '/api/exams/attempts']) { const r = await call('GET', `${p}?${q}`, { token }); assert.ok(r.status < 500, `${p}?${q} -> ${r.status}`); noLeak(r); }
  }
  const nosql = await call('POST', '/api/auth/login', { body: { email: { $ne: null }, password: { $ne: null } } }); assert.strictEqual(nosql.status, 400);
  const tok = await call('POST', '/api/auth/reset-password', { body: { token: null, password: 'longenough-1' } }); assert.strictEqual(tok.status, 400);
});

test('webhook: signature is checked over the RAW bytes; unsigned, wrong and re-serialised bodies are refused', async () => {
  const payload = { event: 'payment.captured', payload: { payment: { entity: { id: 'pay_x', order_id: 'order_does_not_exist' } } } };
  const bytes = JSON.stringify(payload); const sig = crypto.createHmac('sha256', WH).update(bytes).digest('hex');
  const h = { 'Content-Type': 'application/json' };
  assert.strictEqual((await call('POST', '/api/payments/webhook', { raw: bytes, headers: h })).status, 400, 'no signature');
  assert.strictEqual((await call('POST', '/api/payments/webhook', { raw: bytes, headers: { ...h, 'X-Razorpay-Signature': 'a'.repeat(64) } })).status, 400, 'wrong signature');
  assert.strictEqual((await call('POST', '/api/payments/webhook', { raw: bytes, headers: { ...h, 'X-Razorpay-Signature': 'short' } })).status, 400, 'wrong length');
  assert.strictEqual((await call('POST', '/api/payments/webhook', { raw: JSON.stringify(payload, null, 2), headers: { ...h, 'X-Razorpay-Signature': sig } })).status, 400, 'same JSON, different bytes');
  assert.strictEqual((await call('POST', '/api/payments/webhook', { raw: bytes, headers: { ...h, 'X-Razorpay-Signature': sig } })).status, 200, 'the exact bytes that were signed');
  assert.strictEqual((await call('POST', '/api/payments/webhook', { raw: bytes, headers: { ...h, 'X-Razorpay-Signature': sig.toUpperCase() } })).status, 400, 'hex case is not normalised');
});

test('mock payments are off in production: no free plan from /mock-complete', async () => {
  const reg = await call('POST', '/api/auth/register', { body: { name: 'Pay Tester', email: `pay-${crypto.randomBytes(3).toString('hex')}@example.test`, password: 'correct-horse-1' } });
  const t = reg.json.tokens.access;
  const order = await call('POST', '/api/payments/create-order', { token: t, body: { type: 'plan_purchase', plan_id: 'annual', amount: 1 } });
  assert.ok([503, 400].includes(order.status), 'no Razorpay keys on a production server refuses to create an order: ' + order.status);
  const mock = await call('POST', '/api/payments/mock-complete', { token: t, body: { transaction_id: crypto.randomUUID() } }); assert.strictEqual(mock.status, 404);
});

test('rate limit: the eleventh auth request from one IP is a 429, and a different IP is unaffected', async () => {
  const ip = '10.99.99.99'; let last;
  for (let i = 0; i < 11; i++) last = await call('POST', '/api/auth/login', { ip, body: { email: 'x@example.test', password: 'nope-nope-1' } });
  assert.strictEqual(last.status, 429); assert.deepStrictEqual(last.json, { error: 'Too many auth attempts' });
  assert.strictEqual((await call('POST', '/api/auth/login', { ip: '10.99.99.98', body: { email: 'y@example.test', password: 'nope-nope-1' } })).status, 401);
  assert.ok(last.headers.get('ratelimit-limit') || last.headers.get('retry-after'), 'the limiter says when to retry');
});

test('the server log has no stack for client mistakes and no secrets', async () => {
  assert.ok(!/JWT_SECRET|http-test-access-secret|correct-horse-1|whsec-test/.test(out), 'no secrets in the log');
  assert.ok(!/SyntaxError: Unexpected|PayloadTooLargeError/.test(out), 'client errors are not logged as stack traces');
});
