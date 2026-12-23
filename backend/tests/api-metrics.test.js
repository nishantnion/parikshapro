// API metrics collector + GET /admin/api-stats against the SQLite harness. Fake @example.test users only.
const { test, before, after, beforeEach, mock } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'api-metrics-'));
process.env.QA_SQLITE_FILE = path.join(scratch, 'qa.sqlite');
process.env.JWT_SECRET = 'x'; process.env.JWT_REFRESH_SECRET = 'y';
process.env.EMAIL_USER = ''; process.env.EMAIL_PASS = '';
require('./sqlite-db.js');
const M = require('../models');
const express = require('express');
const jwt = require('jsonwebtoken');
const A_ = require('../middleware/apiMetrics');
const { pct, shape } = require('../utils/apiStats');
const adminRouter = require('../routes/misc').adminRouter;

let server, base, n = 0, appServer, appBase, S, A;
const mk = async (role) => { n++; const u = await M.User.create({ name: `Test ${role} ${n}`, email: `${role}${n}-${crypto.randomBytes(3).toString('hex')}@example.test`, password_hash: 'x', role }); return { id: u.id, token: jwt.sign({ id: u.id }, process.env.JWT_SECRET, { expiresIn: '5m' }) }; };
const rnd = () => 1 + crypto.randomInt(250);
const get = async (url, token, root = base) => { const r = await fetch(root + url, { headers: { 'X-Forwarded-For': `10.${rnd()}.${rnd()}.${rnd()}`, ...(token ? { Authorization: `Bearer ${token}` } : {}) } }); const t = await r.text(); let json = null; try { json = JSON.parse(t); } catch {} return { status: r.status, json, text: t }; };
const rows = () => M.sequelize.query('SELECT * FROM api_metrics_hourly', { type: 'SELECT' });

before(async () => {
  await M.sequelize.sync({ force: true });
  const app = express(); app.set('trust proxy', 1); app.use(express.json()); app.use('/api/admin', adminRouter);
  server = await new Promise(r => { const s = app.listen(0, () => r(s)); }); base = `http://127.0.0.1:${server.address().port}/api`;
  // a second app with the collector mounted in front of a few routes, to test what the middleware really records
  const a2 = express(); a2.use(A_.middleware);
  const r = express.Router(); r.get('/:id/start', (q, s) => s.json({ ok: 1 })); r.get('/boom', (q, s) => s.status(500).json({ e: 1 })); r.get('/bad', (q, s) => s.status(404).json({ e: 1 }));
  a2.use('/api/exams', r); a2.get('/api/health', (q, s) => s.json({ ok: 1 })); a2.get('/api/admin/api-stats', (q, s) => s.json({ ok: 1 }));
  a2.use('/api/limited', (q, s) => s.status(429).end()); a2.get('/api/slow-hang', (q, s) => { /* never answers: the client hangs up */ });
  appServer = await new Promise(rs => { const s = a2.listen(0, () => rs(s)); }); appBase = `http://127.0.0.1:${appServer.address().port}`;
  S = await mk('student'); A = await mk('admin');
});
beforeEach(() => { A_._reset(); delete process.env.API_METRICS_ENABLED; });
after(async () => { server.close(); appServer.close(); await M.sequelize.close(); try { fs.rmSync(scratch, { recursive: true, force: true }); } catch {} });

test('route template: real ids never reach the buffer; 404 and unmatched share one label; health is skipped', async () => {
  const id = crypto.randomUUID();
  await get(`/api/exams/${id}/start?token=secret&email=a@b.c`, null, appBase);
  await get('/api/exams/12345/start', null, appBase);
  await get('/api/nope/1/2/3', null, appBase); await get('/api/wp-admin/x.php', null, appBase);
  await get('/api/health', null, appBase);
  await new Promise(r => setTimeout(r, 50));
  await A_.flush();
  const all = await rows(); const routes = all.map(r => r.route).sort();
  assert.deepStrictEqual([...new Set(routes)], ['/api/exams/:id/start', 'unmatched']);
  assert.strictEqual(all.find(r => r.route === '/api/exams/:id/start').count, 2);
  assert.strictEqual(all.find(r => r.route === 'unmatched').count, 2);
  const blob = JSON.stringify(all); assert.ok(!blob.includes(id) && !blob.includes('secret') && !blob.includes('12345') && !blob.includes('a@b.c'));
});
test('routeOf: an id baked into a mount path is masked, a regex route is unmatched', () => {
  assert.strictEqual(A_.routeOf({ baseUrl: `/api/x/${crypto.randomUUID()}`, route: { path: '/y' } }), '/api/x/:id/y');
  assert.strictEqual(A_.routeOf({ baseUrl: '/api', route: { path: /^\/a/ } }), 'unmatched');
  assert.strictEqual(A_.routeOf({ baseUrl: '', route: { path: '/' } }), '/');
});
test('aggregation: count, sum, max, histogram buckets, 4xx/5xx and additive upsert across flushes', async () => {
  await M.sequelize.query('DELETE FROM api_metrics_hourly'); const t = Date.now();
  for (const ms of [10, 99, 100, 299, 300, 999, 1000, 2999, 3000, 9999, 10000, 50000]) A_.record('GET', '/api/a', 200, ms, t);
  A_.record('GET', '/api/a', 404, 5, t); A_.record('GET', '/api/a', 500, 7, t); A_.record('GET', '/api/a', 503, 9, t);
  assert.strictEqual(await A_.flush(), 4);
  A_.record('GET', '/api/a', 200, 20, t); await A_.flush();
  const ok = (await rows()).find(r => r.status === 200 && r.route === '/api/a');
  assert.strictEqual(ok.count, 13); assert.strictEqual(ok.max_ms, 50000);
  assert.deepStrictEqual([ok.b_lt100, ok.b_lt300, ok.b_lt1000, ok.b_lt3000, ok.b_lt10000, ok.b_ge10000], [3, 2, 2, 2, 2, 2]);
  assert.strictEqual(Number(ok.total_ms), 10 + 99 + 100 + 299 + 300 + 999 + 1000 + 2999 + 3000 + 9999 + 10000 + 50000 + 20);
  const { stats } = require('../utils/apiStats'); const s = await stats('1d');
  assert.strictEqual(s.totals.requests, 16); assert.strictEqual(s.totals.errors_4xx, 1); assert.strictEqual(s.totals.errors_5xx, 2);
  assert.strictEqual(s.totals.error_rate, 18.75); assert.strictEqual(s.routes.length, 1); assert.strictEqual(s.routes[0].route, '/api/a');
  assert.strictEqual(s.granularity, 'hour'); assert.ok(s.series.length >= 1 && !Number.isNaN(Date.parse(s.series[0].t)));
  assert.strictEqual((await stats('30d')).granularity, 'day');
});
test('p95 estimate: inside the right bucket, never above max, 0 for no data', () => {
  assert.strictEqual(pct([0, 0, 0, 0, 0, 0], 0), 0);
  const p = pct([95, 5, 0, 0, 0, 0], 250); assert.ok(p >= 90 && p <= 100, `p95 ${p}`);
  assert.ok(pct([90, 0, 0, 0, 0, 10], 20000) >= 10000);
  assert.ok(pct([0, 0, 1, 0, 0, 0], 400) <= 400);
  assert.strictEqual(shape({ hits: 4, e4: 1, e5: 1, ms: 400, mx: 300, b0: 4 }).avg_ms, 100);
});
test('cardinality cap: new keys past MAX_KEYS are dropped, existing keys still count, memory stays bounded', () => {
  for (let i = 0; i < A_.MAX_KEYS + 500; i++) A_.record('GET', `/r${i}`, 200, 1);
  assert.strictEqual(A_._size(), A_.MAX_KEYS); assert.strictEqual(A_._dropped(), 500);
  A_.record('GET', '/r0', 200, 1); assert.strictEqual(A_._size(), A_.MAX_KEYS);
  A_.record('PURGE', '/r0', 200, 1); A_.record('GET', '/r0', 999, 1); A_.record('GET', '/r0', 200, NaN);   // odd method -> OTHER (dropped at the cap); bad status / ms ignored
});
test('collector off: API_METRICS_ENABLED=false records nothing', async () => {
  process.env.API_METRICS_ENABLED = 'false';
  await get('/api/exams/boom', null, appBase); await new Promise(r => setTimeout(r, 30));
  assert.strictEqual(A_._size(), 0);
});
test('a failing flush never throws or blocks, logs name/code only, and drops the batch', async () => {
  A_.record('GET', '/api/a', 200, 5);
  const orig = M.sequelize.query; const logs = []; const oe = console.error; console.error = (...a) => logs.push(a.join(' '));
  M.sequelize.query = async () => { const e = new Error("Table 'x.api_metrics_hourly' doesn't exist secret-sql-text"); e.name = 'SequelizeDatabaseError'; throw e; };
  try { assert.strictEqual(await A_.flush(), 0); } finally { M.sequelize.query = orig; console.error = oe; }
  assert.strictEqual(A_._size(), 0);
  assert.ok(logs.every(l => !l.includes('secret-sql-text') && !l.includes('/api/a')), logs.join('|'));
  A_.record('GET', '/api/a', 200, 5); assert.strictEqual(await A_.flush(), 1);   // recovers
});
test('retention purge deletes only rows older than the cutoff', async () => {
  await M.sequelize.query('DELETE FROM api_metrics_hourly');
  const old = A_.hourOf(Date.now() - 50 * 86400000), fresh = A_.hourOf(Date.now() - 86400000);
  for (const h of [old, fresh]) await M.sequelize.query('INSERT INTO api_metrics_hourly (hour_start, method, route, status, count) VALUES (?, ?, ?, ?, ?)', { replacements: [h, 'GET', '/api/a', 200, 1] });
  assert.strictEqual(await A_.purge(40), 1);
  assert.strictEqual((await rows()).length, 1);
});
test('GET /admin/api-stats: 401 without token, 403 student, 400 on a bad or array range, 200 for admin', async () => {
  assert.strictEqual((await get('/admin/api-stats')).status, 401);
  assert.strictEqual((await get('/admin/api-stats', S.token)).status, 403);
  for (const q of ['range=2d', 'range=', 'range[]=1d', 'range=1d&range=7d', 'range=%27%3B--']) assert.strictEqual((await get(`/admin/api-stats?${q}`, A.token)).status, 400, q);
  for (const q of ['', '?range=1d', '?range=7d', '?range=30d']) { const r = await get(`/admin/api-stats${q}`, A.token); assert.strictEqual(r.status, 200, q); assert.ok(Array.isArray(r.json.routes) && r.json.totals); }
});
test('GET /admin/api-stats on an empty table is 200 with zeros; table missing is a clean 500', async () => {
  await M.sequelize.query('DELETE FROM api_metrics_hourly');
  const r = await get('/admin/api-stats?range=7d', A.token);
  assert.strictEqual(r.status, 200); assert.strictEqual(r.json.totals.requests, 0); assert.deepStrictEqual(r.json.routes, []);
  await M.sequelize.query('ALTER TABLE api_metrics_hourly RENAME TO api_metrics_hourly_x');
  const oe = console.error; console.error = () => {};
  try { const m = await get('/admin/api-stats', A.token); assert.strictEqual(m.status, 500); assert.ok(!m.text.includes('api_metrics'), 'no SQL detail leaks'); }
  finally { console.error = oe; await M.sequelize.query('ALTER TABLE api_metrics_hourly_x RENAME TO api_metrics_hourly'); }
});

test('case variants of the mount path share one key; OPTIONS preflights are not counted; 429 without a route is rate-limited', async () => {
  await get('/api/exams/boom', null, appBase); await get('/API/EXAMS/boom', null, appBase); await get('/api/Exams/BOOM', null, appBase);
  await fetch(appBase + '/api/exams/boom', { method: 'OPTIONS' });
  await get('/api/limited', null, appBase);
  await new Promise(r => setTimeout(r, 50)); await A_.flush();
  const all = (await rows()).filter(r => r.status === 500 || r.status === 429);
  assert.deepStrictEqual(all.map(r => [r.route, r.status, r.count]).sort(), [['/api/exams/boom', 500, 3], ['rate-limited', 429, 1]]);
});
test('the skip list matches with a query string too', async () => {
  await get('/api/admin/api-stats?range=1d', null, appBase); await get('/api/health?x=1', null, appBase); await get('/api/health', null, appBase);
  await new Promise(r => setTimeout(r, 50)); assert.strictEqual(A_._size(), 0);
});
test('a client that hangs up is counted once, as 499', async () => {
  await M.sequelize.query('DELETE FROM api_metrics_hourly');
  const ac = new AbortController(); const p = fetch(appBase + '/api/slow-hang', { signal: ac.signal }).catch(() => {});
  await new Promise(r => setTimeout(r, 80)); ac.abort(); await p; await new Promise(r => setTimeout(r, 80));
  await A_.flush(); const r = (await rows()).filter(x => x.route === 'unmatched' || x.status === 499);
  assert.strictEqual(r.length, 1); assert.strictEqual(r[0].status, 499); assert.strictEqual(r[0].count, 1);
});
test('series is zero-filled: one point per hour (1d) or UTC day, gaps are visible', async () => {
  const { fill, stats } = require('../utils/apiStats');
  const now = Date.parse('2026-12-23T10:20:00Z'), since = '2026-12-22 10:00:00';
  const h = fill([{ t: '2026-12-22 12:00:00', hits: 3, errs: 1, ms: 30 }], since, true, now);
  assert.strictEqual(h.length, 25); assert.strictEqual(h[2].requests, 3); assert.strictEqual(h[3].requests, 0); assert.strictEqual(h[24].t, '2026-12-23T10:00:00.000Z');
  const d = fill([{ t: '2026-12-21', hits: 2, errs: 0, ms: 20 }], '2026-12-16 10:00:00', false, now);
  assert.deepStrictEqual(d.map(x => x.t.slice(0, 10)), ['2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19', '2026-12-20', '2026-12-21', '2026-12-22', '2026-12-23']);
  assert.strictEqual(d[5].requests, 2);
  await M.sequelize.query('DELETE FROM api_metrics_hourly'); assert.ok((await stats('30d')).series.length >= 30);
});
test('retention also runs from the collector timer (no cron needed)', async () => {
  mock.timers.enable({ apis: ['setInterval'] });
  try {
    await M.sequelize.query('DELETE FROM api_metrics_hourly');
    await M.sequelize.query('INSERT INTO api_metrics_hourly (hour_start, method, route, status, count) VALUES (?, ?, ?, ?, ?)', { replacements: [A_.hourOf(Date.now() - 90 * 86400000), 'GET', '/api/old', 200, 1] });
    A_.start(); mock.timers.tick(61000); await new Promise(r => setTimeout(r, 200));
    assert.strictEqual((await rows()).length, 0);
  } finally { mock.timers.reset(); }
});
