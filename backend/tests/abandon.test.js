// No resume: a test that was left is finished with the answers autosave stored, scored like a normal submit, exactly once.
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const f = require('./exam-fixture');
f.install(before, after);
const { M, urls, newUser, sched, start, submit, call, answersOf, left } = f;

const progress = (token, id, answers, extra = {}) => call(token, 'PATCH', `${urls.exams}/attempts/${id}/progress`, { answers, marked: {}, ...extra });
const abandon = (token, body) => call(token, 'POST', `${urls.exams}/active/abandon`, body);
const notes = (u) => M.Notification.count({ where: { user_id: u.id, type: 'result_ready' } });
// autosave stamps updated_at; age it so the attempt reads as left a while ago
const age = (id, ms = 5 * 60 * 1000) => M.sequelize.query('UPDATE exam_attempts SET updated_at = :t WHERE id = :id', { replacements: { t: new Date(Date.now() - ms).toISOString().replace('T', ' ').replace('Z', ' +00:00'), id } });
const open = async (extra) => { const { u, token } = await newUser(extra); const st = await start(token, (await sched(u)).id); assert.strictEqual(st.status, 200, JSON.stringify(st.json)); return { u, token, id: st.json.attempt_id }; };

test('/start no longer hands saved progress back (nothing to resume)', async () => {
  const fresh = await newUser(); const st = await start(fresh.token, (await sched(fresh.u)).id);
  for (const k of ['answers', 'marked', 'confidence', 'time_left_seconds']) assert.ok(!(k in st.json), `${k} must not be in the /start response`);
  assert.ok(st.json.attempt_id && st.json.exam_data);
});

test('abandon with the attempt id finishes it with the saved answers and scores them (negative marks included)', async () => {
  const { u, token, id } = await open();
  await progress(token, id, answersOf({ right: 2, wrong: 13 }), { time_left_seconds: 100, tab_switches: 2 });
  const r = await abandon(token, { attempt_id: id });
  assert.strictEqual(r.status, 200, JSON.stringify(r.json));
  assert.deepStrictEqual(r.json, { abandoned: 1, attempt_ids: [id] });
  const a = await M.ExamAttempt.findByPk(id);
  assert.strictEqual(a.status, 'submitted');
  assert.strictEqual(a.correct_count, 2); assert.strictEqual(a.wrong_count, 13);
  assert.strictEqual(a.score, 0, 'stored score floored'); assert.strictEqual(a.percentage, 0);
  assert.strictEqual(a.tab_switches, 2);
  assert.ok(a.submitted_at && a.time_taken_seconds >= 0);
  assert.strictEqual((await f.results(token, id)).json.attempt.raw_score, -5);
  assert.strictEqual(await notes(u), 1);
  assert.strictEqual((await M.ScheduledExam.findOne({ where: { user_id: u.id } })).status, 'completed');
  assert.strictEqual(await left(u), 4, 'no extra charge, no refund');
});

test('abandon with no autosave at all scores the whole paper as unanswered (0, not an error)', async () => {
  const { u, token, id } = await open();
  assert.strictEqual((await abandon(token, { attempt_id: id })).json.abandoned, 1);
  const a = await M.ExamAttempt.findByPk(id);
  assert.strictEqual(a.status, 'submitted'); assert.strictEqual(a.skipped_count, 15); assert.strictEqual(a.score, 0);
  assert.strictEqual(await notes(u), 1);
});

test('abandon is idempotent and a no-op with nothing open', async () => {
  const { u, token, id } = await open();
  await progress(token, id, answersOf({ right: 4, wrong: 0 }));
  assert.strictEqual((await abandon(token, { attempt_id: id })).json.abandoned, 1);
  const again = await abandon(token, { attempt_id: id });
  assert.strictEqual(again.status, 200); assert.strictEqual(again.json.abandoned, 0);
  assert.strictEqual((await abandon(token, {})).json.abandoned, 0);
  assert.strictEqual(await notes(u), 1);
  assert.strictEqual((await M.ExamAttempt.findByPk(id)).score, 16);
  const nobody = await newUser();
  const none = await abandon(nobody.token);
  assert.strictEqual(none.status, 200); assert.strictEqual(none.json.abandoned, 0);
});

test('race: a real submit and an abandon at once give one submission and one notification', async () => {
  for (let i = 0; i < 5; i++) {
    const { u, token, id } = await open();
    await progress(token, id, answersOf({ right: 1, wrong: 0 }));
    const [a, s] = await Promise.all([abandon(token, { attempt_id: id }), submit(token, id, answersOf({ right: 10, wrong: 0 }))]);
    assert.strictEqual(a.status, 200);
    assert.ok(s.status === 200 || s.status === 400, 'the loser is told Already submitted');
    assert.strictEqual(a.json.abandoned + (s.status === 200 ? 1 : 0), 1, `exactly one winner (abandon=${a.json.abandoned}, submit=${s.status})`);
    assert.strictEqual(await notes(u), 1);
    assert.strictEqual(await M.ExamAttempt.count({ where: { id, status: 'submitted' } }), 1);
  }
});

test('race: two submits at once give one submission and one notification', async () => {
  const { u, token, id } = await open();
  const rs = await Promise.all([submit(token, id, answersOf({ right: 5, wrong: 0 })), submit(token, id, answersOf({ right: 5, wrong: 0 }))]);
  assert.deepStrictEqual(rs.map(r => r.status).sort(), [200, 400]);
  assert.strictEqual(await notes(u), 1);
});

test('race: two abandons at once give one submission and one notification', async () => {
  const { u, token, id } = await open();
  const rs = await Promise.all([abandon(token, { attempt_id: id }), abandon(token, { attempt_id: id })]);
  assert.strictEqual(rs[0].json.abandoned + rs[1].json.abandoned, 1);
  assert.strictEqual(await notes(u), 1);
});

test("another user's attempt is never touched, with or without its id", async () => {
  const a = await open(); const b = await open();
  await progress(b.token, b.id, answersOf({ right: 3, wrong: 0 }));
  await age(a.id); await age(b.id);
  const byId = await abandon(a.token, { attempt_id: b.id });
  assert.strictEqual(byId.status, 200); assert.strictEqual(byId.json.abandoned, 0);
  const sweep = await abandon(a.token, {});
  assert.deepStrictEqual(sweep.json.attempt_ids, [a.id]);
  assert.strictEqual((await M.ExamAttempt.findByPk(b.id)).status, 'in_progress');
  assert.strictEqual(await notes(b.u), 0);
});

test('without an id only attempts left for a while are closed (a test live on another device is spared)', async () => {
  const { token, id } = await open();
  await progress(token, id, answersOf({ right: 1, wrong: 0 }));
  assert.strictEqual((await abandon(token, {})).json.abandoned, 0, 'just autosaved');
  assert.strictEqual((await M.ExamAttempt.findByPk(id)).status, 'in_progress');
  await age(id);
  assert.strictEqual((await abandon(token, {})).json.abandoned, 1);
  assert.strictEqual((await M.ExamAttempt.findByPk(id)).status, 'submitted');
});

test('validation and auth: bad id 400, no token 401', async () => {
  const { token } = await newUser();
  assert.strictEqual((await abandon(token, { attempt_id: 'nope' })).status, 400);
  assert.strictEqual((await abandon(token, { attempt_id: null })).status, 200);
  const r = await fetch(`${urls.exams}/active/abandon`, { method: 'POST' });
  assert.strictEqual(r.status, 401);
});

test('/start on a paper whose attempt was left finishes it (no resume), and spares one touched in the last minute', async () => {
  const { u, token, id } = await open();
  const sx = await M.ScheduledExam.findOne({ where: { user_id: u.id } });
  await progress(token, id, answersOf({ right: 2, wrong: 0 }));
  const live = await call(token, 'POST', `${urls.exams}/${sx.id}/start`);
  assert.strictEqual(live.status, 409); assert.strictEqual(live.json.reason, 'attempt_open');
  assert.strictEqual((await M.ExamAttempt.findByPk(id)).status, 'in_progress');
  await age(id);
  const gone = await call(token, 'POST', `${urls.exams}/${sx.id}/start`);
  assert.strictEqual(gone.status, 400); assert.ok(!gone.json.attempt_id);
  const a = await M.ExamAttempt.findByPk(id);
  assert.strictEqual(a.status, 'submitted'); assert.strictEqual(a.score, 8);
  assert.strictEqual(await notes(u), 1);
});

test('a double-tapped /start (nothing autosaved yet) still returns the same attempt', async () => {
  const { u, token, id } = await open();
  const sx = await M.ScheduledExam.findOne({ where: { user_id: u.id } });
  const again = await call(token, 'POST', `${urls.exams}/${sx.id}/start`);
  assert.strictEqual(again.status, 200); assert.strictEqual(again.json.attempt_id, id);
  assert.strictEqual(await left(u), 4);
});
