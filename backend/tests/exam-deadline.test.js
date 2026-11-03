// The server owns the exam clock: deadline = started_at + paper duration + grace. Nothing the client says about time is trusted.
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const f = require('./exam-fixture');
f.install(before, after);
const { M, urls, newUser, sched, start, call, answersOf } = f;

const progress = (token, id, answers, extra = {}) => call(token, 'PATCH', `${urls.exams}/attempts/${id}/progress`, { answers, marked: {}, ...extra });
const submitRaw = (token, id, body) => call(token, 'POST', `${urls.exams}/attempts/${id}/submit`, body);
const abandon = (token, body) => call(token, 'POST', `${urls.exams}/active/abandon`, body);
const open = async () => { const { u, token } = await newUser(); const sx = await sched(u); const st = await start(token, sx.id); assert.strictEqual(st.status, 200, JSON.stringify(st.json)); return { u, token, sx, id: st.json.attempt_id, st }; };
const durOf = async (id) => (await M.GeneratedExam.findByPk((await M.ExamAttempt.findByPk(id)).generated_exam_id)).exam_data.duration_minutes * 60;
// Move the real start into the past (silent: leave updated_at alone, so the idle guard is not what is being tested)
const startedAgo = (id, sec) => M.ExamAttempt.update({ started_at: new Date(Date.now() - sec * 1000) }, { where: { id }, silent: true });
const GRACE = 90;

test('submit within time scores the body answers, not late, server time_taken', async () => {
  const { token, id } = await open();
  const dur = await durOf(id);
  await startedAgo(id, 120);
  const r = await submitRaw(token, id, { answers: answersOf({ right: 3, wrong: 0 }), time_taken_seconds: 1 });
  assert.strictEqual(r.status, 200, JSON.stringify(r.json));
  assert.strictEqual(r.json.correct, 3); assert.ok(!('late' in r.json));
  const a = await M.ExamAttempt.findByPk(id);
  assert.ok(a.time_taken_seconds >= 119 && a.time_taken_seconds <= 125, `server computed, got ${a.time_taken_seconds}`);
  assert.ok(a.time_taken_seconds <= dur);
});

test('client time_taken is ignored whatever it is: 1, huge, negative, string, null', async () => {
  for (const sent of [1, 999999, -50, 'abc', null]) {
    const { token, id } = await open();
    await startedAgo(id, 200);
    const r = await submitRaw(token, id, { answers: answersOf({ right: 1, wrong: 0 }), time_taken_seconds: sent });
    assert.strictEqual(r.status, 200, `${sent}: ${JSON.stringify(r.json)}`);
    const t = (await M.ExamAttempt.findByPk(id)).time_taken_seconds;
    assert.ok(t >= 199 && t <= 205, `sent ${JSON.stringify(sent)}, stored ${t}`);
  }
});

test('the curl cheat: start, look answers up for hours, submit claiming 900s -> only the (empty) autosave is scored, late', async () => {
  const { token, id } = await open();
  await startedAgo(id, 3 * 3600);
  const r = await submitRaw(token, id, { answers: answersOf({ right: 15, wrong: 0 }), time_taken_seconds: 900 });
  assert.strictEqual(r.status, 200, JSON.stringify(r.json));
  assert.strictEqual(r.json.late, true);
  assert.strictEqual(r.json.correct, 0); assert.strictEqual(r.json.score, 0); assert.strictEqual(r.json.skipped, 15);
  const a = await M.ExamAttempt.findByPk(id);
  assert.strictEqual(a.status, 'submitted'); assert.strictEqual(a.time_taken_seconds, await durOf(id), 'clamped to the paper length, never the claimed 900');
});

test('submit after the deadline scores the last autosave, ignores body answers and tab count, flags late', async () => {
  const { token, id } = await open();
  const dur = await durOf(id);
  assert.strictEqual((await progress(token, id, answersOf({ right: 4, wrong: 0 }), { time_left_seconds: 100, tab_switches: 1 })).status, 200);
  await startedAgo(id, dur + GRACE + 30);
  const r = await submitRaw(token, id, { answers: answersOf({ right: 15, wrong: 0 }), tab_switches: 0, time_taken_seconds: 5 });
  assert.strictEqual(r.status, 200, JSON.stringify(r.json));
  assert.strictEqual(r.json.late, true); assert.strictEqual(r.json.correct, 4, 'the autosaved 4, not the body 15');
  assert.strictEqual((await M.ExamAttempt.findByPk(id)).tab_switches, 1, 'saved tab count, not the body');
});

test('submit inside the grace window still scores the body', async () => {
  const { token, id } = await open();
  const dur = await durOf(id);
  await startedAgo(id, dur + 20);
  const r = await submitRaw(token, id, { answers: answersOf({ right: 6, wrong: 0 }) });
  assert.strictEqual(r.status, 200); assert.strictEqual(r.json.correct, 6); assert.ok(!r.json.late);
  assert.strictEqual((await M.ExamAttempt.findByPk(id)).time_taken_seconds, dur, 'clamped to the paper length');
});

test('/progress after the deadline is refused and saves nothing', async () => {
  const { token, id } = await open();
  const dur = await durOf(id);
  assert.strictEqual((await progress(token, id, answersOf({ right: 2, wrong: 0 }))).status, 200);
  await startedAgo(id, dur + GRACE + 5);
  const r = await progress(token, id, answersOf({ right: 15, wrong: 0 }));
  assert.strictEqual(r.status, 400); assert.strictEqual(r.json.reason, 'time_over');
  assert.strictEqual(Object.keys((await M.ExamAttempt.findByPk(id)).answers).filter(k => /^\d/.test(k)).length, 2, 'the earlier autosave is untouched');
});

test('/start on a running attempt returns the remaining time, not the full duration', async () => {
  const { token, sx, id, st } = await open();
  const dur = await durOf(id);
  assert.ok(st.json.time_left_seconds > dur - 5 && st.json.time_left_seconds <= dur, 'fresh start: about the full duration');
  await startedAgo(id, 300);
  const again = await start(token, sx.id);
  assert.strictEqual(again.status, 200, JSON.stringify(again.json)); assert.strictEqual(again.json.attempt_id, id);
  assert.ok(again.json.time_left_seconds >= dur - 305 && again.json.time_left_seconds <= dur - 295, `got ${again.json.time_left_seconds}`);
  assert.strictEqual(new Date(again.json.started_at).getTime(), new Date((await M.ExamAttempt.findByPk(id)).started_at).getTime(), 'started_at never reset');
});

test('/start after the deadline finishes the attempt (400 Exam already completed + attempt_id), scored from the save', async () => {
  const { token, sx, id } = await open();
  const dur = await durOf(id);
  await progress(token, id, answersOf({ right: 2, wrong: 0 }), { time_left_seconds: 50 });
  await startedAgo(id, dur + GRACE + 5);
  const r = await start(token, sx.id);
  assert.strictEqual(r.status, 400); assert.strictEqual(r.json.error, 'Exam already completed'); assert.strictEqual(r.json.attempt_id, id);
  const a = await M.ExamAttempt.findByPk(id);
  assert.strictEqual(a.status, 'submitted'); assert.strictEqual(a.correct_count, 2);
});

test('abandon finishes a past-deadline attempt with no idle wait, even one autosave never touched', async () => {
  const touched = await open(), untouched = await open();
  await progress(touched.token, touched.id, answersOf({ right: 1, wrong: 0 }));
  const dur = await durOf(touched.id);
  await startedAgo(touched.id, dur + GRACE + 5); await startedAgo(untouched.id, dur + GRACE + 5);
  const a = await abandon(touched.token, { attempt_id: touched.id });
  assert.deepStrictEqual(a.json, { abandoned: 1, attempt_ids: [touched.id] });
  const b = await abandon(untouched.token, {});
  assert.deepStrictEqual(b.json, { abandoned: 1, attempt_ids: [untouched.id] });
  assert.strictEqual((await M.ExamAttempt.findByPk(touched.id)).correct_count, 1);
});

test('a live attempt inside its time is still not touched by the sweep (idle guard unchanged)', async () => {
  const { token, id } = await open();
  await progress(token, id, answersOf({ right: 1, wrong: 0 }));
  assert.strictEqual((await abandon(token, { attempt_id: id })).json.abandoned, 0);
  assert.strictEqual((await M.ExamAttempt.findByPk(id)).status, 'in_progress');
});

test('race: submit and abandon after the deadline give exactly one result', async () => {
  const { u, token, id } = await open();
  const dur = await durOf(id);
  await progress(token, id, answersOf({ right: 3, wrong: 0 }));
  await startedAgo(id, dur + GRACE + 5);
  const [s, a] = await Promise.all([submitRaw(token, id, { answers: answersOf({ right: 15, wrong: 0 }) }), abandon(token, { attempt_id: id })]);
  assert.strictEqual((s.status === 200 ? 1 : 0) + a.json.abandoned, 1, JSON.stringify({ s, a }));
  assert.strictEqual(await M.Notification.count({ where: { user_id: u.id, type: 'result_ready' } }), 1);
  assert.strictEqual((await M.ExamAttempt.findByPk(id)).correct_count, 3);
});
