// GET /admin/bank/budget: what the admin screen plans a multi-class build run from. Real route over the SQLite harness, no LLM.
process.env.OLYMPIAD_BUILD_DAILY_CAP = '7'; process.env.OLYMPIAD_BUILD_MAX = '25';
const f = require('./exam-fixture');
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const express = require('express');
const setup = [], teardown = [];
f.install((fn) => setup.push(fn), (fn) => teardown.push(fn));
const { M } = f;
let url, srv;
before(async () => {
  for (const fn of setup) await fn();
  const app = express(); app.use(express.json()); app.use('/api/admin', require('../routes/olympiad').adminRouter);
  srv = await new Promise(r => { const s = app.listen(0, () => r(s)); }); url = `http://127.0.0.1:${srv.address().port}/api/admin/bank/budget`;
});
after(async () => { if (srv) srv.close(); for (const fn of teardown) await fn(); });
const get = async (token) => { const r = await fetch(url, { headers: token ? { Authorization: `Bearer ${token}` } : {} }); return { status: r.status, json: await r.json() }; };

test('budget: an admin sees the real cap, what is used, the per-build ceiling and when it resets', async () => {
  const { token } = await f.newUser({ role: 'admin' });
  const r = await get(token);
  assert.strictEqual(r.status, 200);
  assert.deepStrictEqual(r.json.builds, { cap: 7, used: 0, remaining: 7 });
  assert.strictEqual(r.json.max_per_build, 25);
  assert.strictEqual(r.json.chunk, 10);
  assert.strictEqual(typeof r.json.auto_approve, 'boolean');
  assert.ok(r.json.build_rate_per_minute >= 1);
  assert.ok(new Date(r.json.resets_at).getTime() > Date.now());
});

test('budget: it follows the counter (builds taken today), floored at zero remaining', async () => {
  const { token } = await f.newUser({ role: 'admin' });
  await M.UsageCounter.create({ scope: 'global', metric: 'bank_builds', day: require('../utils/quota').bucketDay(), count: 9 });   // past the cap, e.g. the cap was lowered after builds
  const r = await get(token);
  assert.deepStrictEqual(r.json.builds, { cap: 7, used: 9, remaining: 0 });
});

test('budget: students and anonymous callers are refused', async () => {
  const { token } = await f.newUser();
  assert.strictEqual((await get(token)).status, 403);
  assert.strictEqual((await get(null)).status, 401);
});
