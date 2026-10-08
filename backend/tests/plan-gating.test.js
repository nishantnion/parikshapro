// What a plan unlocks, server side: Easy-only for an account with no active pack, and no per-user daily cap.
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const f = require('./exam-fixture');
f.install(before, after);
const { M, ctl, newUser, paid, sched, start, left, call, urls } = f;
const day = 86400000;

const schedule = (token, body) => call(token, 'POST', `${urls.exams}/schedule`, body);
const MSG = 'Free accounts can take Easy papers. Pick a pack to unlock Medium, Hard and Adaptive.';

test('free account: /schedule accepts Easy only; Medium, Hard, Adaptive and a missing difficulty are 403 plan_required, and nothing is created', async () => {
  const { u, token } = await newUser();
  for (const difficulty of ['Medium', 'Hard', 'AI-Based', undefined, 'bogus']) {
    const r = await schedule(token, { exam_category_id: 'jee', difficulty });
    assert.strictEqual(r.status, 403, String(difficulty)); assert.strictEqual(r.json.reason, 'plan_required'); assert.strictEqual(r.json.error, MSG);
  }
  assert.strictEqual(await M.ScheduledExam.count({ where: { user_id: u.id } }), 0);
  const ok = await schedule(token, { exam_category_id: 'jee', difficulty: 'Easy' });
  assert.strictEqual(ok.status, 201, JSON.stringify(ok.json)); assert.strictEqual(ok.json.scheduled_exam.difficulty, 'Easy');
});

test('an active pack unlocks every level; a lapsed pack is a free account again; Starter counts as a pack', async () => {
  for (const [extra, want] of [[{ plan_type: 'monthly', plan_expiry: new Date(Date.now() + day) }, 201], [{ plan_type: 'starter', plan_expiry: new Date(Date.now() + day) }, 201], [{ plan_type: 'monthly', plan_expiry: new Date(Date.now() - 1000) }, 403]]) {
    const { token } = await newUser(extra);
    for (const difficulty of ['Easy', 'Medium', 'Hard', 'AI-Based']) assert.strictEqual((await schedule(token, { exam_category_id: 'jee', difficulty })).status, want === 201 || difficulty === 'Easy' ? 201 : 403, `${extra.plan_type} ${difficulty}`);
  }
});

test('/start refuses a free account on a Medium row scheduled earlier (no AI call, no credit), but an Easy row and a paid account start; a paper in progress resumes', async () => {
  const { u, token } = await newUser();
  const med = await sched(u); await med.update({ difficulty: 'Medium' });
  const calls = ctl.aiCalls;
  const r = await start(token, med.id);
  assert.strictEqual(r.status, 403); assert.strictEqual(r.json.reason, 'plan_required'); assert.strictEqual(ctl.aiCalls, calls); assert.strictEqual(await left(u), 5);
  assert.strictEqual((await M.ScheduledExam.findByPk(med.id)).status, 'active', 'not stuck on generating');
  assert.strictEqual((await start(token, (await sched(u)).id)).status, 200);
  const p = await paid(); const pm = await sched(p.u); await pm.update({ difficulty: 'Hard' });
  assert.strictEqual((await start(p.token, pm.id)).status, 200);
  // in progress: started as Easy, then the row is edited to Medium by hand; resuming is still free
  const s = await sched(u); assert.strictEqual((await start(token, s.id)).status, 200); await s.update({ difficulty: 'Medium' });
  assert.strictEqual((await start(token, s.id)).status, 200);
});

test('there is no per-user daily cap: a free account uses all 5 tests in one day, sequentially, and writes no daily counter', async () => {
  const { u, token } = await newUser();
  for (let i = 0; i < 5; i++) { const r = await start(token, (await sched(u)).id); assert.strictEqual(r.status, 200, `paper ${i + 1}: ${JSON.stringify(r.json)}`); }
  assert.strictEqual(await left(u), 0);
  assert.strictEqual((await start(token, (await sched(u)).id)).status, 402, 'the balance, not a daily cap, is what stops the sixth');
  assert.strictEqual(await M.UsageCounter.count({ where: { scope: u.id } }), 0, 'no per-user counter any more');
});

test('papers already being built are bounded by the credits left: more than credits+1 in flight is refused before any AI call', async () => {
  const { u, token } = await newUser({ tests_remaining: 1 });
  const target = await sched(u);
  for (let i = 0; i < 2; i++) await M.ScheduledExam.update({ status: 'generating' }, { where: { id: (await sched(u)).id } });   // two other papers mid-generation
  const calls = ctl.aiCalls;
  const r = await start(token, target.id);
  assert.strictEqual(r.status, 409); assert.strictEqual(r.json.reason, 'already_starting'); assert.strictEqual(ctl.aiCalls, calls);
  assert.strictEqual((await M.ScheduledExam.findByPk(target.id)).status, 'active');
  // a stale claim (older than the claim window) does not count
  await M.sequelize.query("UPDATE scheduled_exams SET updated_at = :t WHERE user_id = :u AND status = 'generating'", { replacements: { t: new Date(Date.now() - 12 * 60 * 1000).toISOString().replace('T', ' ').replace('Z', ' +00:00'), u: u.id } });
  assert.strictEqual((await start(token, target.id)).status, 200);
});

// Olympiad bank papers (stored as Medium, difficulty is the series) are exempt from the Easy-only rule on purpose: olympiad-student.test.js starts
// Medium series rows as a free account, and that is the test that would fail if the exemption broke.

test('the per-minute start limiter (what bounds a single account now): the 11th start in a minute is 429 rate_limited, per user', async () => {
  const express = require('express'); const jwt = require('jsonwebtoken');
  const { startLimiter } = require('../middleware/limiters');
  const app = express(); app.use(/^\/api\/exams\/[^/]+\/start$/, startLimiter); app.post('/api/exams/:id/start', (req, res) => res.json({ ok: true }));
  const srv = await new Promise(r => { const s = app.listen(0, () => r(s)); });
  try {
    const go = async (tok) => (await fetch(`http://127.0.0.1:${srv.address().port}/api/exams/x/start`, { method: 'POST', headers: { Authorization: `Bearer ${tok}` } }));
    const a = jwt.sign({ id: 'user-a' }, process.env.JWT_SECRET), b = jwt.sign({ id: 'user-b' }, process.env.JWT_SECRET);
    for (let i = 0; i < 10; i++) assert.strictEqual((await go(a)).status, 200);
    const r = await go(a); assert.strictEqual(r.status, 429); assert.strictEqual((await r.json()).reason, 'rate_limited');
    assert.strictEqual((await go(b)).status, 200, 'another user is not throttled');
  } finally { srv.close(); }
});
