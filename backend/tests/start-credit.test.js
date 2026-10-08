// POST /exams/:id/start takes exactly one test credit per paper actually sat, once, and never for a paper that was not delivered:
// no double charge when a retry overlaps the first request, none when the attempt cannot be written, none for a paper already submitted.
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const f = require('./exam-fixture');
f.install(before, after);
const { M, ctl, newUser, paid, sched, start, submit, left, answersOf } = f;
const { bucketDay } = require('../utils/quota');

test('start charges exactly one credit; a retry (resume) charges nothing more', async () => {
  const { u, token } = await newUser();
  const s = await sched(u);
  assert.strictEqual((await start(token, s.id)).status, 200);
  assert.strictEqual(await left(u), 4);
  assert.strictEqual((await start(token, s.id)).status, 200);
  assert.strictEqual(await left(u), 4, 'resuming the in-progress attempt is free');
  assert.strictEqual((await M.User.findByPk(u.id)).total_tests, 1);
});

test('the last credit is spent by starting; reopening that paper afterwards still works (it is already paid for)', async () => {
  const { u, token } = await newUser({ tests_remaining: 1 });
  const s = await sched(u);
  assert.strictEqual((await start(token, s.id)).status, 200);
  assert.strictEqual(await left(u), 0);
  assert.strictEqual((await start(token, s.id)).status, 200, 'resume with 0 left');
  const other = await start(token, (await sched(u)).id);
  assert.strictEqual(other.status, 402, 'but a new paper needs a credit');
  assert.strictEqual(await left(u), 0);
});

test('a failed generation consumes no credit, and the retry still works', async () => {
  const { u, token } = await newUser();
  const s = await sched(u);
  ctl.failNext = true;
  assert.strictEqual((await start(token, s.id)).status, 500);
  assert.strictEqual(await left(u), 5);
  assert.strictEqual((await M.ScheduledExam.findByPk(s.id)).status, 'active', 'the row is startable again, not stuck on generating');
  const r = await start(token, s.id);
  assert.strictEqual(r.status, 200, JSON.stringify(r.json));
  assert.strictEqual(await left(u), 4);
});

test('if the attempt cannot be written, no credit is taken (it used to be taken first, then charged again on the retry)', async () => {
  const { u, token } = await newUser();
  const s = await sched(u);
  const real = M.ExamAttempt.create; let boom = true;
  M.ExamAttempt.create = async (...a) => { if (boom) { boom = false; throw new Error('db hiccup'); } return real.apply(M.ExamAttempt, a); };
  try {
    assert.strictEqual((await start(token, s.id)).status, 500);
    assert.strictEqual(await left(u), 5, 'nothing was charged for an attempt that does not exist');
    assert.strictEqual((await start(token, s.id)).status, 200);
    assert.strictEqual(await left(u), 4, 'one credit for one test, not two');
  } finally { M.ExamAttempt.create = real; }
});

test('if the charge itself fails, the attempt is withdrawn and nothing is taken', async () => {
  const { u, token } = await newUser();
  const s = await sched(u);
  const real = M.User.update; let boom = true;
  M.User.update = async (...a) => { if (boom) { boom = false; throw new Error('db hiccup'); } return real.apply(M.User, a); };
  try {
    assert.strictEqual((await start(token, s.id)).status, 500);
    assert.strictEqual(await M.ExamAttempt.count({ where: { user_id: u.id } }), 0, 'no free attempt left behind');
    assert.strictEqual(await left(u), 5);
    assert.strictEqual((await start(token, s.id)).status, 200);
    assert.strictEqual(await left(u), 4);
  } finally { M.User.update = real; }
});

test('a paper already submitted is not started (and charged) again, even if its scheduled row was left active', async () => {
  const { u, token } = await newUser();
  const s = await sched(u);
  const st = await start(token, s.id);
  await submit(token, st.json.attempt_id, answersOf({ right: 3, wrong: 0 }));
  await M.ScheduledExam.update({ status: 'active' }, { where: { id: s.id } });   // the "mark completed" step after submit never landed
  const again = await start(token, s.id);
  assert.strictEqual(again.status, 400);
  assert.strictEqual(await left(u), 4, 'one credit for the one test taken');
  assert.strictEqual(await M.ExamAttempt.count({ where: { user_id: u.id } }), 1);
  assert.strictEqual((await M.ScheduledExam.findByPk(s.id)).status, 'completed', 'and the stale row is closed so Home stops offering it');
});

test('two overlapping starts of the same paper: one generation, one attempt, one credit; the second is told to wait', async () => {
  const { u, token } = await paid();
  const s = await sched(u);
  const before = ctl.aiCalls;
  let open; ctl.gate = new Promise(r => { open = r; });
  const first = start(token, s.id);
  await new Promise(r => setTimeout(r, 150));                 // the first is now inside generation
  setTimeout(() => open(), 400);                              // generation finishes shortly, whatever the second request does
  const second = await start(token, s.id);
  open(); ctl.gate = null;
  const a = await first;
  assert.strictEqual(a.status, 200, JSON.stringify(a.json));
  assert.strictEqual(second.status, 409, JSON.stringify(second.json));
  assert.strictEqual(second.json.reason, 'already_starting');
  assert.strictEqual(ctl.aiCalls - before, 1, 'the provider was called once');
  assert.strictEqual(await M.GeneratedExam.count({ where: { scheduled_exam_id: s.id } }), 1);
  assert.strictEqual(await M.ExamAttempt.count({ where: { user_id: u.id } }), 1);
  assert.strictEqual(await left(u), 4);
  assert.strictEqual((await start(token, s.id)).status, 200, 'and a later retry resumes');
  assert.strictEqual(await left(u), 4);
});

test('a resume is never made to wait behind another request for the same paper', async () => {
  const { u, token } = await newUser();
  const s = await sched(u);
  await start(token, s.id);
  const both = await Promise.all([start(token, s.id), start(token, s.id), start(token, s.id)]);
  assert.deepStrictEqual(both.map(r => r.status), [200, 200, 200]);
  assert.strictEqual(await left(u), 4);
});

test('a start claim abandoned by a crashed server (generating for over the claim window) can be taken over; a fresh one cannot', async () => {
  const { u, token } = await newUser();
  const s = await sched(u);
  await M.ScheduledExam.update({ status: 'generating' }, { where: { id: s.id } });
  assert.strictEqual((await start(token, s.id)).status, 409, 'fresh claim: wait');
  assert.strictEqual(await left(u), 5);
  await M.sequelize.query('UPDATE scheduled_exams SET updated_at = :t WHERE id = :id', { replacements: { t: new Date(Date.now() - 12 * 60 * 1000).toISOString().replace('T', ' ').replace('Z', ' +00:00'), id: s.id } });
  const r = await start(token, s.id);
  assert.strictEqual(r.status, 200, JSON.stringify(r.json));
  assert.strictEqual(await left(u), 4);
});

test('the last credit cannot be spent twice by two different papers started together', async () => {
  const { u, token } = await paid();
  await u.update({ tests_remaining: 1 });
  const s1 = await sched(u), s2 = await sched(u);
  // Rows the quota would otherwise findOrCreate concurrently (SQLite locks on that, MySQL does not): not what this test is about.
  await M.UsageCounter.findOrCreate({ where: { scope: u.id, metric: 'papers', day: bucketDay() }, defaults: { count: 0 } });
  await M.UsageCounter.findOrCreate({ where: { scope: 'global', metric: 'ai_requests', day: bucketDay() }, defaults: { count: 0 } });
  const [a, b] = await Promise.all([start(token, s1.id), start(token, s2.id)]);
  assert.deepStrictEqual([a.status, b.status].sort(), [200, 402], JSON.stringify([a.json, b.json]));
  assert.strictEqual(await left(u), 0, 'never negative');
  assert.strictEqual(await M.ExamAttempt.count({ where: { user_id: u.id } }), 1, 'the refused paper has no attempt');
});

test('a second /start while the first is between its attempt lookup and its insert is refused (409), so one paper is never charged twice', async () => {
  const { u, token } = await paid();
  const s = await sched(u);
  const real = M.ExamAttempt.create; let n = 0, open, entered;
  const gate = new Promise(r => { open = r; }); const inA = new Promise(r => { entered = r; });
  M.ExamAttempt.create = async (...a) => { if (n++ === 0) { entered(); await gate; } return real.apply(M.ExamAttempt, a); };
  try {
    const first = start(token, s.id);
    await inA;
    assert.strictEqual((await M.ScheduledExam.findByPk(s.id)).status, 'generating');   // the claim is still held mid-start
    const b = await start(token, s.id);
    open();
    const a = await first;
    assert.strictEqual(b.status, 409); assert.strictEqual(b.json.reason, 'already_starting');
    assert.strictEqual(a.status, 200);
    assert.strictEqual(await M.ExamAttempt.count({ where: { user_id: u.id, status: 'in_progress' } }), 1);
    assert.strictEqual((await M.ScheduledExam.findByPk(s.id)).status, 'active');          // released after the charge
  } finally { M.ExamAttempt.create = real; }
});
