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

test('an active pack unlocks every level; a lapsed pack cannot schedule at all (its tests ended with it: 403 pack_expired, any level); Starter counts as a pack', async () => {
  for (const [extra, want] of [[{ plan_type: 'monthly', plan_expiry: new Date(Date.now() + day) }, 201], [{ plan_type: 'starter', plan_expiry: new Date(Date.now() + day) }, 201], [{ plan_type: 'monthly', plan_expiry: new Date(Date.now() - 1000) }, 403]]) {
    const { token } = await newUser(extra);
    for (const difficulty of ['Easy', 'Medium', 'Hard', 'AI-Based']) assert.strictEqual((await schedule(token, { exam_category_id: 'jee', difficulty })).status, want, `${extra.plan_type} ${difficulty}`);
  }
});

test('/start CLAMPS the older Medium/Hard/Adaptive row to Easy instead of dead-ending it (/schedule is where non-Easy is refused); an Easy row and a paid account are untouched; a paper in progress resumes', async () => {
  const { u, token } = await newUser();
  for (const difficulty of ['Medium', 'Hard', 'AI-Based']) {
    const row = await sched(u); await row.update({ difficulty });
    const r = await start(token, row.id);
    assert.strictEqual(r.status, 200, `${difficulty}: ${JSON.stringify(r.json)}`);
    assert.strictEqual((await M.ScheduledExam.findByPk(row.id)).difficulty, 'Easy', `${difficulty} row is now Easy`);
    assert.strictEqual((await M.ExamAttempt.findOne({ where: { user_id: u.id, generated_exam_id: (await M.GeneratedExam.findOne({ where: { scheduled_exam_id: row.id } })).id } })).difficulty, 'Easy', 'and so is the attempt');
  }
  assert.strictEqual(await left(u), 2, 'each was charged one credit like any other paper');
  const p = await paid(); const pm = await sched(p.u); await pm.update({ difficulty: 'Hard' });
  assert.strictEqual((await start(p.token, pm.id)).status, 200);
  assert.strictEqual((await M.ScheduledExam.findByPk(pm.id)).difficulty, 'Hard', 'a paid account keeps its level');
  // in progress: started as Easy, then the row is edited to Medium by hand; resuming is still free and does not touch it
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

test('the start limiter is on the REAL route: /x/start, /x/start/, /X/START and /API/Exams/... all draw from one budget, the 11th is 429 rate_limited, another user is not throttled', async () => {
  const a = await newUser(), b = await newUser();
  const variants = (id) => [`${urls.exams}/${id}/start`, `${urls.exams}/${id}/start/`, `${urls.exams}/${id}/START`, urls.exams.replace('/api/exams', '/API/Exams') + `/${id}/start`, urls.exams.replace('/api/exams', '/API/EXAMS') + `/${id}/Start/`];
  const hit = (tok, url) => fetch(url, { method: 'POST', headers: { Authorization: `Bearer ${tok}` } });
  const urlsA = variants('00000000-0000-4000-8000-000000000000');
  for (let i = 0; i < 10; i++) assert.notStrictEqual((await hit(a.token, urlsA[i % urlsA.length])).status, 429, `request ${i + 1} (${urlsA[i % urlsA.length]})`);
  for (const u of urlsA) { const r = await hit(a.token, u); assert.strictEqual(r.status, 429, u); assert.strictEqual((await r.json()).reason, 'rate_limited'); }
  assert.notStrictEqual((await hit(b.token, urlsA[0])).status, 429, 'another user has their own budget');
});

test('a start that fails BEFORE any provider call gives its global AI reservation back; one that fails AFTER generation began (timeout or error) does not, because the call was made and billed', async () => {
  const globalCount = async () => ((await M.UsageCounter.findOne({ where: { scope: 'global', metric: 'ai_requests' } })) || { count: 0 }).count;
  const { u, token } = await newUser();
  // before: the weak-topics read throws after the reservation was taken, before generateExamPaper is called
  let s = await sched(u); let c0 = await globalCount(); const calls = ctl.aiCalls;
  const real = M.ExamAttempt.findAll; M.ExamAttempt.findAll = async () => { throw new Error('db hiccup'); };
  try { assert.strictEqual((await start(token, s.id)).status, 500); } finally { M.ExamAttempt.findAll = real; }
  assert.strictEqual(ctl.aiCalls, calls, 'no provider call'); assert.strictEqual(await globalCount(), c0, 'released: nothing was spent');
  // after: the provider call was started and then failed
  c0 = await globalCount(); ctl.failNext = true;
  assert.strictEqual((await start(token, s.id)).status, 500);
  assert.ok(ctl.aiCalls > calls); assert.strictEqual(await globalCount(), c0 + 3, 'NOT released: JEE at 15 questions is 3 provider calls, made and billed');
  // and the timeout path is the same code: the reservation list is emptied before the timed span, so the catch has nothing to release
  const src = require('node:fs').readFileSync(require.resolve('../routes/exams'), 'utf8');
  assert.ok(/reservations = \[\];\s+const examData = await withTimeout\(/.test(src), 'reservations are cleared right before the timed provider span');
});

test('the limiter keys by user for ANY scheme word auth accepts (`Authorization: x <jwt>`), so changing the scheme cannot dodge the per-user budget', async () => {
  const a = await newUser();
  const hit = (scheme) => fetch(`${urls.exams}/00000000-0000-4000-8000-000000000001/start`, { method: 'POST', headers: { Authorization: `${scheme} ${a.token}` } });
  const schemes = ['Bearer', 'x', 'Token', 'bearer', 'JWT'];
  for (let i = 0; i < 10; i++) assert.notStrictEqual((await hit(schemes[i % schemes.length])).status, 429, `request ${i + 1}`);
  for (const sc of schemes) assert.strictEqual((await hit(sc)).status, 429, `${sc}: one shared per-user budget`);
  const { limiterKey } = require('../middleware/limiters');
  assert.strictEqual(limiterKey({ headers: { authorization: `x ${a.token}` }, ip: '1.2.3.4' }), `u:${a.u.id}`);
  assert.strictEqual(limiterKey({ headers: { authorization: `Bearer ${a.token}` }, ip: '1.2.3.4' }), `u:${a.u.id}`);
});

test('a free account restarting a paper that already exists at Medium (e.g. after a timed_out attempt) is refused 403 plan_required, and the row, the attempt list and the credits are untouched', async () => {
  const { u, token } = await newUser();
  const row = await sched(u); await row.update({ difficulty: 'Medium', status: 'active' });
  const g = await M.GeneratedExam.create({ scheduled_exam_id: row.id, exam_data: { exam_title: 'T', duration_minutes: 10, total_marks: 4, sections: [{ name: 'S', questions: [{ id: 1, type: 'MCQ', question: 'q', options: ['A) a'], correct: 'A', marks: 4, negative: -1 }] }] }, total_marks: 4, total_questions: 1 });
  await M.ExamAttempt.create({ user_id: u.id, generated_exam_id: g.id, exam_category_id: 'jee', status: 'timed_out', started_at: new Date(), max_score: 4, total_questions: 1 });
  const before = await M.ExamAttempt.count({ where: { user_id: u.id } });
  const r = await start(token, row.id);
  assert.strictEqual(r.status, 403, JSON.stringify(r.json)); assert.strictEqual(r.json.reason, 'plan_required');
  assert.strictEqual((await M.ScheduledExam.findByPk(row.id)).difficulty, 'Medium', 'not rewritten to Easy');
  assert.strictEqual(await M.ExamAttempt.count({ where: { user_id: u.id } }), before); assert.strictEqual(await left(u), 5);
  assert.strictEqual((await M.ScheduledExam.findByPk(row.id)).status, 'active');
});

test('the Easy clamp is persisted only when a paper is really generated: a start refused afterwards (unverified email) leaves the row at its old level', async () => {
  const { u, token } = await newUser({ is_verified: false });
  const row = await sched(u); await row.update({ difficulty: 'Hard' });
  const r = await start(token, row.id);
  assert.strictEqual(r.status, 403); assert.strictEqual(r.json.reason, 'email_unverified');
  assert.strictEqual((await M.ScheduledExam.findByPk(row.id)).difficulty, 'Hard');
  await u.update({ is_verified: true });
  assert.strictEqual((await start(token, row.id)).status, 200);
  assert.strictEqual((await M.ScheduledExam.findByPk(row.id)).difficulty, 'Easy', 'persisted once the paper was built');
});
