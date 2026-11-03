// No resume: a test that was left is finished with the answers autosave stored, scored like a normal submit, exactly once.
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const f = require('./exam-fixture');
f.install(before, after);
const { M, urls, newUser, sched, start, submit, call, answersOf, left, dashboard } = f;

const progress = (token, id, answers, extra = {}) => call(token, 'PATCH', `${urls.exams}/attempts/${id}/progress`, { answers, marked: {}, ...extra });
const abandon = (token, body) => call(token, 'POST', `${urls.exams}/active/abandon`, body);
const notes = (u) => M.Notification.count({ where: { user_id: u.id, type: 'result_ready' } });
const statusOf = async (id) => (await M.ExamAttempt.findByPk(id)).status;
// autosave stamps updated_at; age it so the attempt reads as left a while ago
const age = (id, ms = 5 * 60 * 1000) => M.sequelize.query('UPDATE exam_attempts SET updated_at = :t WHERE id = :id', { replacements: { t: new Date(Date.now() - ms).toISOString().replace('T', ' ').replace('Z', ' +00:00'), id } });
const open = async (extra) => { const { u, token } = await newUser(extra); const st = await start(token, (await sched(u)).id); assert.strictEqual(st.status, 200, JSON.stringify(st.json)); return { u, token, id: st.json.attempt_id }; };

test('/start no longer hands saved progress back (nothing to resume)', async () => {
  const fresh = await newUser(); const st = await start(fresh.token, (await sched(fresh.u)).id);
  for (const k of ['answers', 'marked', 'confidence', 'time_left_seconds']) assert.ok(!(k in st.json), `${k} must not be in the /start response`);
  assert.ok(st.json.attempt_id && st.json.exam_data);
  assert.strictEqual(st.json.scheduled_exam_id, (await M.ScheduledExam.findOne({ where: { user_id: fresh.u.id } })).id, 'the Scheduled row this test is, for Return to test');
});

test('abandon with the attempt id finishes an idle attempt with the saved answers and scores them (negative marks included)', async () => {
  const { u, token, id } = await open();
  await progress(token, id, answersOf({ right: 2, wrong: 13 }), { time_left_seconds: 100, tab_switches: 2 });
  await age(id);
  const r = await abandon(token, { attempt_id: id });
  assert.strictEqual(r.status, 200, JSON.stringify(r.json));
  assert.deepStrictEqual(r.json, { abandoned: 1, attempt_ids: [id] });
  const a = await M.ExamAttempt.findByPk(id);
  assert.strictEqual(a.status, 'submitted');
  assert.strictEqual(a.correct_count, 2); assert.strictEqual(a.wrong_count, 13);
  assert.strictEqual(a.score, 0, 'stored score floored'); assert.strictEqual(a.percentage, 0);
  assert.strictEqual(a.tab_switches, 2);
  const dur = (await M.GeneratedExam.findByPk(a.generated_exam_id)).exam_data.duration_minutes * 60;
  assert.ok(a.submitted_at);
  assert.strictEqual(a.time_taken_seconds, Math.min(dur, dur - 100), 'paper length less the clock the last autosave saw');
  assert.strictEqual((await f.results(token, id)).json.attempt.raw_score, -5);
  assert.strictEqual(await notes(u), 1);
  assert.strictEqual((await M.ScheduledExam.findOne({ where: { user_id: u.id } })).status, 'completed');
  assert.strictEqual(await left(u), 4, 'no extra charge, no refund');
});

test('a never-autosaved paper is NOT a left test: the empty-body sweep leaves it alone, fresh or aged (the credit and the paper wait under Scheduled)', async () => {
  const { u, token, id } = await open();
  assert.strictEqual((await abandon(token, {})).json.abandoned, 0);
  await age(id);
  assert.strictEqual((await abandon(token, {})).json.abandoned, 0);
  assert.strictEqual(await statusOf(id), 'in_progress');
  assert.strictEqual(await notes(u), 0);
  const sx = await M.ScheduledExam.findOne({ where: { user_id: u.id } });
  const again = await call(token, 'POST', `${urls.exams}/${sx.id}/start`);
  assert.strictEqual(again.status, 200); assert.strictEqual(again.json.attempt_id, id, 'Start still opens the same untouched paper');
});

test('sweep: autosaved + idle is finished; autosaved + live is not', async () => {
  const { token, id } = await open();
  await progress(token, id, answersOf({ right: 1, wrong: 0 }));
  assert.strictEqual((await abandon(token, {})).json.abandoned, 0, 'just autosaved');
  await age(id);
  assert.deepStrictEqual((await abandon(token, {})).json.attempt_ids, [id]);
  assert.strictEqual(await statusOf(id), 'submitted');
});

test('id path obeys the same idle guard: a live autosave is not closed by anyone\'s cold start, an idle one is', async () => {
  const { u, token, id } = await open();
  await progress(token, id, answersOf({ right: 3, wrong: 0 }), { time_left_seconds: 500 });
  const live = await abandon(token, { attempt_id: id });
  assert.strictEqual(live.status, 200); assert.strictEqual(live.json.abandoned, 0);
  assert.strictEqual(await statusOf(id), 'in_progress'); assert.strictEqual(await notes(u), 0);
  await progress(token, id, answersOf({ right: 4, wrong: 0 }), { time_left_seconds: 400 });   // the live tab keeps saving
  assert.strictEqual((await abandon(token, { attempt_id: id })).json.abandoned, 0);
  await age(id);
  assert.strictEqual((await abandon(token, { attempt_id: id })).json.abandoned, 1);
  assert.strictEqual((await M.ExamAttempt.findByPk(id)).score, 16);
});

test('abandon is idempotent and a no-op with nothing open', async () => {
  const { u, token, id } = await open();
  await progress(token, id, answersOf({ right: 4, wrong: 0 }));
  await age(id);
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
    await age(id);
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
  await progress(token, id, answersOf({ right: 1, wrong: 0 }));
  await age(id);
  const rs = await Promise.all([abandon(token, { attempt_id: id }), abandon(token, { attempt_id: id })]);
  assert.strictEqual(rs[0].json.abandoned + rs[1].json.abandoned, 1);
  assert.strictEqual(await notes(u), 1);
});

test('an autosave after the attempt was closed gets 400 Already submitted and never overwrites the scored rows (also under a race with abandon)', async () => {
  const { token, id } = await open();
  await progress(token, id, answersOf({ right: 2, wrong: 0 }));
  await age(id);
  assert.strictEqual((await abandon(token, { attempt_id: id })).json.abandoned, 1);
  const late = await progress(token, id, answersOf({ right: 9, wrong: 0 }));
  assert.strictEqual(late.status, 400); assert.match(late.json.error, /already submitted/i);
  const row = await M.ExamAttempt.findByPk(id);
  assert.ok(Array.isArray(row.answers) && row.answers.length === 15, 'scored array intact');
  assert.strictEqual(row.score, 8);
  for (let i = 0; i < 5; i++) {
    const b = await open();
    await progress(b.token, b.id, answersOf({ right: 1, wrong: 0 }));
    await age(b.id);
    await Promise.all([abandon(b.token, { attempt_id: b.id }), progress(b.token, b.id, answersOf({ right: 5, wrong: 0 }))]);
    const r = await M.ExamAttempt.findByPk(b.id);
    assert.strictEqual(r.status, 'submitted');
    assert.ok(Array.isArray(r.answers) && r.answers.length === 15, 'never a half-written answer map on a closed attempt');
  }
});

test("another user's attempt is never touched, with or without its id", async () => {
  const a = await open(); const b = await open();
  await progress(a.token, a.id, answersOf({ right: 1, wrong: 0 }));
  await progress(b.token, b.id, answersOf({ right: 3, wrong: 0 }));
  await age(a.id); await age(b.id);
  const byId = await abandon(a.token, { attempt_id: b.id });
  assert.strictEqual(byId.status, 200); assert.strictEqual(byId.json.abandoned, 0);
  const sweep = await abandon(a.token, {});
  assert.deepStrictEqual(sweep.json.attempt_ids, [a.id]);
  assert.strictEqual(await statusOf(b.id), 'in_progress');
  assert.strictEqual(await notes(b.u), 0);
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
  assert.match(live.json.error, /open in another window|just left/);
  assert.strictEqual(await statusOf(id), 'in_progress');
  await age(id);
  const gone = await call(token, 'POST', `${urls.exams}/${sx.id}/start`);
  assert.strictEqual(gone.status, 400); assert.strictEqual(gone.json.attempt_id, id, 'names the finished attempt so the app can open its result');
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

test('history carries the signed marks: dashboard recent_attempts and /attempts list raw_score / raw_percentage, stored values stay floored', async () => {
  const { token, id } = await open();
  await submit(token, id, answersOf({ right: 2, wrong: 13 }));   // -5 of 60
  const d = await dashboard(token);
  const row = d.json.recent_attempts.find(a => a.id === id);
  assert.strictEqual(row.percentage, 0); assert.strictEqual(row.score, 0);
  assert.strictEqual(row.raw_score, -5); assert.strictEqual(row.raw_percentage, -8);
  const list = await call(token, 'GET', `${urls.exams}/attempts`);
  const li = list.json.attempts.find(a => a.id === id);
  assert.strictEqual(li.raw_score, -5); assert.strictEqual(li.raw_percentage, -8); assert.strictEqual(li.percentage, 0);
  const pos = await open(); await submit(pos.token, pos.id, answersOf({ right: 10, wrong: 2 }));
  const p = (await dashboard(pos.token)).json.recent_attempts[0];
  assert.strictEqual(p.raw_score, 38); assert.strictEqual(p.raw_percentage, 63);
  const zero = await open(); await submit(zero.token, zero.id, answersOf({ right: 0, wrong: 0 }));
  const z = (await dashboard(zero.token)).json.recent_attempts[0];
  assert.strictEqual(z.raw_score, 0); assert.strictEqual(z.raw_percentage, 0);
});

test('the /progress 0-rows guard: a still-open attempt is a success, a closed one 400, one deleted mid-request 404', async () => {
  const { token, id } = await open();
  const real = M.ExamAttempt.update;
  M.ExamAttempt.update = async () => [0];   // FOUND_ROWS off: identical content reports 0 changed
  try {
    const live = await progress(token, id, answersOf({ right: 1, wrong: 0 }));
    assert.strictEqual(live.status, 200); assert.deepStrictEqual(live.json, { saved: true });
    await M.ExamAttempt.sequelize.query("UPDATE exam_attempts SET status = 'submitted' WHERE id = :id", { replacements: { id } });
    const closed = await progress(token, id, answersOf({ right: 1, wrong: 0 }));
    assert.strictEqual(closed.status, 400); assert.match(closed.json.error, /already submitted/i);
  } finally { M.ExamAttempt.update = real; }
  // deleted between the first read and the write: the update reports 0 and the re-read finds nothing
  const gone = await open();
  M.ExamAttempt.update = async () => { await M.ExamAttempt.destroy({ where: { id: gone.id } }); return [0]; };
  try { assert.strictEqual((await progress(gone.token, gone.id, answersOf({ right: 1, wrong: 0 }))).status, 404); } finally { M.ExamAttempt.update = real; }
});

test('/attempts clamps limit (max 100) and page: abc is not a 500, huge is capped, page -3 is page 1', async () => {
  const { u, token } = await newUser();
  const st = await start(token, (await sched(u)).id);
  const gid = (await M.ExamAttempt.findByPk(st.json.attempt_id)).generated_exam_id;
  await M.ExamAttempt.destroy({ where: { user_id: u.id } });
  const now = Date.now();
  await M.ExamAttempt.bulkCreate(Array.from({ length: 101 }, (_, i) => ({ user_id: u.id, generated_exam_id: gid, exam_category_id: 'jee', exam_name: 'x', status: 'submitted', score: 0, percentage: 0, max_score: 60, wrong_count: 0, submitted_at: new Date(now - i * 1000) })));
  const get = (q) => call(token, 'GET', `${urls.exams}/attempts?${q}`);
  for (const q of ['limit=abc', 'limit=0', 'limit=-5', 'page=abc']) { const r = await get(q); assert.strictEqual(r.status, 200, q); assert.ok(r.json.attempts.length >= 1 && r.json.attempts.length <= 10, q); }
  assert.strictEqual((await get('limit=100000')).json.attempts.length, 100);
  assert.strictEqual((await get('limit=100')).json.attempts.length, 100);
  const neg = await get('page=-3&limit=100');
  assert.strictEqual(neg.status, 200); assert.strictEqual(neg.json.page, 1); assert.strictEqual(neg.json.attempts.length, 100);
  assert.strictEqual((await get('page=2&limit=100')).json.attempts.length, 1);
});
