// Negative marking is reported honestly: the stored score and percentage stay floored at 0 (rankings, badges and the dashboard
// average read them), and raw_score carries what the paper really came to, so the result screen can say so instead of a bare "0".
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const f = require('./exam-fixture');
f.install(before, after);
const { M, newUser, sched, start, submit, results, answersOf } = f;

test('negative marking: the submit response and /results carry the real (negative) marks next to the floored score', async () => {
  const { u, token } = await newUser();
  const st = await start(token, (await sched(u)).id);
  assert.strictEqual(st.status, 200, JSON.stringify(st.json));
  // 2 right (+8), 13 wrong (-13) = -5 marks. Stored score stays 0; the truth is raw_score.
  const sub = await submit(token, st.json.attempt_id, answersOf({ right: 2, wrong: 13 }));
  assert.strictEqual(sub.status, 200, JSON.stringify(sub.json));
  assert.strictEqual(sub.json.score, 0);
  assert.strictEqual(sub.json.percentage, 0);
  assert.strictEqual(sub.json.raw_score, -5, 'the submit response says the marks were negative');
  const res = await results(token, st.json.attempt_id);
  assert.strictEqual(res.json.attempt.raw_score, -5, '/results derives it from the stored paper, so attempts submitted before this existed get it too');
  assert.strictEqual(res.json.attempt.score, 0);
  assert.strictEqual(res.json.attempt.correct_count, 2);
});

test('a positive score has raw_score equal to score', async () => {
  const { u, token } = await newUser();
  const st = await start(token, (await sched(u)).id);
  const sub = await submit(token, st.json.attempt_id, answersOf({ right: 10, wrong: 2 }));
  assert.strictEqual(sub.json.score, 38);
  assert.strictEqual(sub.json.raw_score, 38);
  assert.strictEqual(sub.json.percentage, Math.round(38 / 60 * 100));
  assert.strictEqual((await results(token, st.json.attempt_id)).json.attempt.raw_score, 38);
});

test('an attempt with max_score 0 reports 0%, not NaN/null', async () => {
  const { u, token } = await newUser();
  const st = await start(token, (await sched(u)).id);
  await M.ExamAttempt.update({ max_score: 0 }, { where: { id: st.json.attempt_id } });
  const sub = await submit(token, st.json.attempt_id, answersOf({ right: 1, wrong: 0 }));
  assert.strictEqual(sub.json.percentage, 0);
});

test('/results raw_score is null, not a wrong number, when the stored answers do not line up with the paper', async () => {
  const { u, token } = await newUser();
  const st = await start(token, (await sched(u)).id);
  await submit(token, st.json.attempt_id, answersOf({ right: 1, wrong: 1 }));
  await M.ExamAttempt.update({ answers: [] }, { where: { id: st.json.attempt_id } });
  assert.strictEqual((await results(token, st.json.attempt_id)).json.attempt.raw_score, null);
});

test('signed shape: negative / zero / positive carry the real percentage next to the floored stored one, and the notification tells the truth', async () => {
  const cases = [
    { right: 2, wrong: 13, raw: -5, rawPct: -8, stored: 0 },   // -5 / 60
    { right: 0, wrong: 0, raw: 0, rawPct: 0, stored: 0 },
    { right: 10, wrong: 2, raw: 38, rawPct: 63, stored: 63 },
  ];
  for (const c of cases) {
    const { u, token } = await newUser();
    const st = await start(token, (await sched(u)).id);
    const sub = await submit(token, st.json.attempt_id, answersOf({ right: c.right, wrong: c.wrong }));
    assert.strictEqual(sub.json.raw_score, c.raw);
    assert.strictEqual(sub.json.raw_percentage, c.rawPct);
    assert.ok(!Object.is(sub.json.raw_percentage, -0));
    assert.strictEqual(sub.json.percentage, c.stored, 'the stored percentage (rank, badges, averages) stays floored');
    const row = await M.ExamAttempt.findByPk(st.json.attempt_id);
    assert.strictEqual(row.percentage, c.stored); assert.ok(row.score >= 0);
    const note = await M.Notification.findOne({ where: { user_id: u.id, type: 'result_ready' } });
    assert.ok(note.body.includes(`You scored ${c.rawPct}% (${c.raw}/60)`), note.body);
  }
});
