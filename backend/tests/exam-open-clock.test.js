// The exam clock starts when the paper is first DELIVERED (opened_at), not when the attempt row is created. Both protocols:
// old clients get the paper from /start; new ones send defer_paper and get it from POST /attempts/:id/begin.
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const f = require('./exam-fixture');
f.install(before, after);
const { M, urls, newUser, sched, start, call, answersOf } = f;

const GRACE = 90;
const progress = (token, id, answers, extra = {}) => call(token, 'PATCH', `${urls.exams}/attempts/${id}/progress`, { answers, marked: {}, ...extra });
const submitRaw = (token, id, body) => call(token, 'POST', `${urls.exams}/attempts/${id}/submit`, body);
const abandon = (token, body) => call(token, 'POST', `${urls.exams}/active/abandon`, body);
const begin = (token, id) => call(token, 'POST', `${urls.exams}/attempts/${id}/begin`);
const durOf = async (id) => (await M.GeneratedExam.findByPk((await M.ExamAttempt.findByPk(id)).generated_exam_id)).exam_data.duration_minutes * 60;
const openedAt = async (id) => (await M.ExamAttempt.findByPk(id)).opened_at;
const openedAgo = (id, sec) => M.ExamAttempt.update({ opened_at: new Date(Date.now() - sec * 1000) }, { where: { id }, silent: true });
// The attempt looks generated long ago and never delivered.
const generatedAgo = (id, sec) => M.ExamAttempt.update({ opened_at: null, started_at: new Date(Date.now() - sec * 1000) }, { where: { id }, silent: true });
const oldClient = async () => { const { u, token } = await newUser(); const sx = await sched(u); const st = await start(token, sx.id); assert.strictEqual(st.status, 200, JSON.stringify(st.json)); return { u, token, sx, id: st.json.attempt_id, st }; };
const newClient = async () => { const { u, token } = await newUser(); const sx = await sched(u); const st = await call(token, 'POST', `${urls.exams}/${sx.id}/start`, { defer_paper: true }); assert.strictEqual(st.status, 200, JSON.stringify(st.json)); return { u, token, sx, id: st.json.attempt_id, st }; };

test('P0 old APK, real sequence: plain /start leaves opened_at NULL; 3 h later a second plain /start returns the paper with the full time, the sweep closes 0, the first /progress starts the clock, then the deadline applies', async () => {
  const { token, sx, id } = await oldClient();
  const dur = await durOf(id);
  assert.strictEqual(await openedAt(id), null, 'plain /start does not start the clock');
  await M.ExamAttempt.update({ created_at: new Date(Date.now() - 3 * 3600 * 1000), started_at: new Date(Date.now() - 3 * 3600 * 1000) }, { where: { id }, silent: true });
  const r = await start(token, sx.id);
  assert.strictEqual(r.status, 200, JSON.stringify(r.json)); assert.strictEqual(r.json.attempt_id, id); assert.ok(r.json.exam_data);
  assert.ok(r.json.time_left_seconds >= dur - 5, `full duration, got ${r.json.time_left_seconds}`);
  assert.strictEqual(await openedAt(id), null);
  assert.deepStrictEqual((await abandon(token, {})).json, { abandoned: 0, attempt_ids: [] });
  assert.deepStrictEqual((await abandon(token, { attempt_id: id })).json, { abandoned: 0, attempt_ids: [] });
  assert.strictEqual((await M.ExamAttempt.findByPk(id)).status, 'in_progress');
  assert.strictEqual((await progress(token, id, answersOf({ right: 1, wrong: 0 }))).status, 200);
  assert.ok(await openedAt(id), 'the first autosave starts the clock');
  await openedAgo(id, dur + GRACE + 5);
  assert.strictEqual((await progress(token, id, answersOf({ right: 9, wrong: 0 }))).json.reason, 'time_over');
  const sub = await submitRaw(token, id, { answers: answersOf({ right: 15, wrong: 0 }) });
  assert.strictEqual(sub.json.late, true); assert.strictEqual(sub.json.correct, 1, 'only the first autosave');
});

test('old APK: instructions time costs nothing: plain /start leaves opened_at NULL, the first progress 10 minutes later starts the clock then, a later progress never moves it', async () => {
  const { token, id } = await oldClient();
  await M.ExamAttempt.update({ started_at: new Date(Date.now() - 600 * 1000), created_at: new Date(Date.now() - 600 * 1000) }, { where: { id }, silent: true });
  assert.strictEqual(await openedAt(id), null, 'plain /start stamped nothing');
  await progress(token, id, answersOf({ right: 1, wrong: 0 }));
  const o = await openedAt(id);
  assert.ok(o && Date.now() - o.getTime() < 5000, 'opened at the first progress, not 10 minutes ago');
  const set = new Date(Date.now() - 300 * 1000);
  await openedAgo(id, 300);
  await progress(token, id, answersOf({ right: 2, wrong: 0 }));
  assert.ok(Math.abs((await openedAt(id)).getTime() - set.getTime()) < 2000, 'an already set opened_at is not overwritten');
  const sub = await submitRaw(token, id, { answers: answersOf({ right: 2, wrong: 0 }) });
  assert.ok(!sub.json.late); assert.strictEqual(sub.json.correct, 2);
});

test('submit of a never-clocked attempt (plain protocol, nothing autosaved, offline student): scored from the body, not late, time_taken is not 0', async () => {
  const { token, id } = await oldClient();
  await M.ExamAttempt.update({ started_at: new Date(Date.now() - 400 * 1000) }, { where: { id }, silent: true });
  const r = await submitRaw(token, id, { answers: answersOf({ right: 3, wrong: 0 }), time_taken_seconds: 1 });
  assert.strictEqual(r.status, 200); assert.strictEqual(r.json.correct, 3); assert.ok(!r.json.late);
  const t = (await M.ExamAttempt.findByPk(id)).time_taken_seconds;
  assert.ok(t >= 399 && t <= 405, `fell back to started_at, got ${t}`);
});

test('an old-protocol attempt delivered before the deploy (opened_at NULL, answers NULL) is handled sanely: no deadline, no crash, sweep leaves it, start re-serves it', async () => {
  const { token, sx, id } = await oldClient();
  await M.ExamAttempt.update({ opened_at: null, answers: null, started_at: new Date(Date.now() - 9 * 3600 * 1000) }, { where: { id }, silent: true });
  assert.strictEqual((await abandon(token, {})).json.abandoned, 0);
  const r = await start(token, sx.id);
  assert.strictEqual(r.status, 200); assert.ok(r.json.exam_data);
  assert.strictEqual((await progress(token, id, answersOf({ right: 1, wrong: 0 }))).status, 200);
  assert.ok(await openedAt(id));
});

test('never-delivered papers cannot fill the sweep batch: 25 older undelivered rows do not stop a left, autosaved test from being swept', async () => {
  const { u, token, id } = await oldClient();
  await progress(token, id, answersOf({ right: 1, wrong: 0 }));
  const gid = (await M.ExamAttempt.findByPk(id)).generated_exam_id;
  for (let i = 0; i < 25; i++) await M.ExamAttempt.create({ user_id: u.id, generated_exam_id: gid, exam_category_id: 'jee', exam_name: 'x', max_score: 60, total_questions: 15, status: 'in_progress', started_at: new Date() });
  const old = new Date(Date.now() - 3 * 3600 * 1000);
  await M.ExamAttempt.update({ created_at: old }, { where: { user_id: u.id, id: { [require('sequelize').Op.ne]: id } }, silent: true });
  await M.sequelize.query('UPDATE exam_attempts SET updated_at = :t WHERE id = :id', { replacements: { t: new Date(Date.now() - 5 * 60 * 1000).toISOString().replace('T', ' ').replace('Z', ' +00:00'), id } });
  assert.strictEqual(await M.ExamAttempt.count({ where: { user_id: u.id, status: 'in_progress' } }), 26);
  assert.deepStrictEqual((await abandon(token, {})).json, { abandoned: 1, attempt_ids: [id] });
});

test('olympiad papers say so in the deferred outline (olympiad: true), ordinary ones olympiad: false', async () => {
  const { st } = await newClient();
  assert.strictEqual(st.json.outline.olympiad, false);
  const { u, token } = await newUser(); const sx = await sched(u);
  await M.GeneratedExam.update({ source: 'bank' }, { where: { scheduled_exam_id: sx.id } }).catch(() => {});
  const gen = await call(token, 'POST', `${urls.exams}/${sx.id}/start`, { defer_paper: true });
  await M.GeneratedExam.update({ source: 'bank' }, { where: { scheduled_exam_id: sx.id } });
  const again = await call(token, 'POST', `${urls.exams}/${sx.id}/start`, { defer_paper: true });
  assert.strictEqual(gen.status, 200); assert.strictEqual(again.json.outline.olympiad, true);
});

test('P0: the same via the new protocol: begin on an attempt generated 3 h ago returns about the full duration', async () => {
  const { token, id } = await newClient();
  const dur = await durOf(id);
  await generatedAgo(id, 3 * 3600);
  assert.deepStrictEqual((await abandon(token, {})).json.abandoned, 0);
  const b = await begin(token, id);
  assert.strictEqual(b.status, 200, JSON.stringify(b.json));
  assert.ok(b.json.time_left_seconds >= dur - 5, `got ${b.json.time_left_seconds}`);
});

test('defer_paper /start: attempt meta only, no questions, no clock; the credit is charged once', async () => {
  const { u, id, st } = await newClient();
  assert.ok(!('exam_data' in st.json)); assert.strictEqual(st.json.deferred, true); assert.ok(st.json.duration_minutes > 0);
  assert.ok(!JSON.stringify(st.json).includes('"question"'));
  assert.ok(st.json.outline.sections.length && st.json.outline.sections[0].questions.every(q => Object.keys(q).every(k => ['marks', 'negative'].includes(k))), 'outline: marks only');
  assert.ok(!JSON.stringify(st.json).includes('"options"') && !JSON.stringify(st.json).includes('"correct"'));
  assert.strictEqual(await openedAt(id), null);
  assert.strictEqual((await M.User.findByPk(u.id)).tests_remaining, 4);
});

test('begin: delivers the candidate-shaped paper, stamps opened_at once, idempotent, never resets the clock', async () => {
  const { token, id } = await newClient();
  const dur = await durOf(id);
  const b1 = await begin(token, id);
  assert.strictEqual(b1.status, 200, JSON.stringify(b1.json)); assert.ok(b1.json.exam_data.sections.length);
  assert.ok(!JSON.stringify(b1.json.exam_data).includes('"correct"'), 'no answer key');
  assert.ok(b1.json.time_left_seconds >= dur - 5);
  assert.ok(await openedAt(id));
  await openedAgo(id, 400);
  const t2 = (await openedAt(id)).getTime();
  const b2 = await begin(token, id);
  assert.strictEqual(b2.status, 200); assert.ok(b2.json.exam_data);
  assert.ok(b2.json.time_left_seconds >= dur - 405 && b2.json.time_left_seconds <= dur - 395, `existing clock, got ${b2.json.time_left_seconds}`);
  assert.strictEqual((await openedAt(id)).getTime(), t2, 'a second begin does not move opened_at');
});

test('the instructions delay costs nothing: begin 10 minutes after the deferred /start still returns the full duration', async () => {
  const { token, id } = await newClient();
  const dur = await durOf(id);
  await generatedAgo(id, 600);
  const b = await begin(token, id);
  assert.strictEqual(b.status, 200);
  assert.ok(b.json.time_left_seconds >= dur - 5, `got ${b.json.time_left_seconds} of ${dur}`);
});

test('begin after the deadline finishes the attempt (400 + attempt_id), scored from the autosave; afterwards it hands out nothing', async () => {
  const { token, id } = await newClient();
  await begin(token, id);
  await progress(token, id, answersOf({ right: 2, wrong: 0 }));
  await openedAgo(id, (await durOf(id)) + GRACE + 5);
  const r = await begin(token, id);
  assert.strictEqual(r.status, 400); assert.strictEqual(r.json.error, 'Exam already completed'); assert.strictEqual(r.json.attempt_id, id);
  const a = await M.ExamAttempt.findByPk(id);
  assert.strictEqual(a.status, 'submitted'); assert.strictEqual(a.correct_count, 2);
  const again = await begin(token, id);
  assert.strictEqual(again.status, 400); assert.ok(!('exam_data' in again.json));
});

test('begin by another user is a 404 and starts nobody\'s clock; a malformed id is a 400', async () => {
  const { id } = await newClient();
  const other = await newUser();
  assert.strictEqual((await begin(other.token, id)).status, 404);
  assert.strictEqual(await openedAt(id), null);
  assert.strictEqual((await begin(other.token, 'not-a-uuid')).status, 400);
});

test('begin on an attempt that autosave has touched and is live elsewhere: 409, not a second copy of the paper', async () => {
  const { token, id } = await newClient();
  await begin(token, id);
  await progress(token, id, answersOf({ right: 1, wrong: 0 }));
  const r = await begin(token, id);
  assert.strictEqual(r.status, 409); assert.ok(!('exam_data' in r.json));
});

test('curl cheater, new protocol: begin, look answers up, submit 3 h later -> late, the empty autosave is scored', async () => {
  const { token, id } = await newClient();
  await begin(token, id);
  await openedAgo(id, 3 * 3600);
  const r = await submitRaw(token, id, { answers: answersOf({ right: 15, wrong: 0 }), time_taken_seconds: 900 });
  assert.strictEqual(r.status, 200); assert.strictEqual(r.json.late, true); assert.strictEqual(r.json.correct, 0);
  assert.strictEqual((await M.ExamAttempt.findByPk(id)).time_taken_seconds, await durOf(id));
});

test('curl cheater, old protocol: plain /start, one autosave starts the clock, submit 3 h later is late (a client that never autosaves has no deadline: documented gap)', async () => {
  const { token, id } = await oldClient();
  await progress(token, id, answersOf({ right: 1, wrong: 0 }));
  await openedAgo(id, 3 * 3600);
  const r = await submitRaw(token, id, { answers: answersOf({ right: 15, wrong: 0 }), time_taken_seconds: 900 });
  assert.strictEqual(r.json.late, true); assert.strictEqual(r.json.correct, 1);
});

test('time_taken counts from delivery, not from generation (generated 3 h ago, opened 2 minutes ago)', async () => {
  const { token, id } = await newClient();
  await begin(token, id);
  await M.ExamAttempt.update({ started_at: new Date(Date.now() - 3 * 3600 * 1000), opened_at: new Date(Date.now() - 120 * 1000) }, { where: { id }, silent: true });
  const r = await submitRaw(token, id, { answers: answersOf({ right: 1, wrong: 0 }) });
  assert.ok(!r.json.late);
  const t = (await M.ExamAttempt.findByPk(id)).time_taken_seconds;
  assert.ok(t >= 119 && t <= 125, `got ${t}`);
});

test('the first progress write stamps opened_at when nothing delivered the paper (odd client) and never moves it afterwards', async () => {
  const { token, id } = await newClient();
  assert.strictEqual(await openedAt(id), null);
  assert.strictEqual((await progress(token, id, answersOf({ right: 1, wrong: 0 }))).status, 200);
  const t = await openedAt(id); assert.ok(t);
  await progress(token, id, answersOf({ right: 2, wrong: 0 }));
  assert.strictEqual((await openedAt(id)).getTime(), t.getTime());
});

test('translate hands out the paper, so it starts the clock too', async () => {
  const { token, id } = await newClient();
  assert.strictEqual(await openedAt(id), null);
  await call(token, 'POST', `${urls.exams}/attempts/${id}/translate`);   // the answer (translation provider) does not matter, the delivery does
  assert.ok(await openedAt(id));
});

test('opened_at NULL = no deadline: a submit of an attempt that was never delivered scores the body, not late', async () => {
  const { token, id } = await newClient();
  await generatedAgo(id, 5 * 3600);
  const r = await submitRaw(token, id, { answers: answersOf({ right: 2, wrong: 0 }) });
  assert.strictEqual(r.status, 200); assert.strictEqual(r.json.correct, 2); assert.ok(!r.json.late);
});

test('a delivered attempt past its deadline is closed by the sweep with no idle wait, even if autosave never touched it', async () => {
  const { token, id } = await oldClient();
  await openedAgo(id, (await durOf(id)) + GRACE + 5);
  assert.deepStrictEqual((await abandon(token, {})).json, { abandoned: 1, attempt_ids: [id] });
});
