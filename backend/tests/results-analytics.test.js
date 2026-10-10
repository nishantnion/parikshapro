// GET /exams/attempts/:id/results: `analytics` keeps both keys (APKs built 2026-09-24..10-02 read analytics.national_avg directly and would
// crash without them) but they are always null: the backend has no peer data it can stand behind, and no longer reads every submitted attempt
// of the category to fake one. The rest of the response is unchanged.
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const f = require('./exam-fixture');
f.install(before, after);
const { M, newUser, sched, start, submit, results, answersOf } = f;

test('analytics is { national_avg: null, better_than_percent: null }, and the results read never scans the category', async () => {
  const other = await newUser();   // someone else's submitted attempts used to feed the average
  for (let i = 0; i < 3; i++) await M.ExamAttempt.create({ user_id: other.u.id, generated_exam_id: 1, exam_category_id: 'jee', exam_name: 'x', status: 'submitted', percentage: 90 });
  const { u, token } = await newUser();
  const a = await start(token, (await sched(u)).id);
  assert.strictEqual(a.status, 200, JSON.stringify(a.json));
  assert.strictEqual((await submit(token, a.json.attempt_id, answersOf({ right: 15, wrong: 0 }))).status, 200);

  const real = M.ExamAttempt.findAll; const scans = [];   // findOne goes through findAll too, so look at what was asked, not at how often
  M.ExamAttempt.findAll = (...x) => { scans.push(x[0]?.where); return real.apply(M.ExamAttempt, x); };
  let r;
  try { r = await results(token, a.json.attempt_id); } finally { M.ExamAttempt.findAll = real; }
  assert.strictEqual(r.status, 200, JSON.stringify(r.json));
  assert.deepStrictEqual(r.json.analytics, { national_avg: null, better_than_percent: null });
  assert.ok(scans.every(w => w && w.id !== undefined && w.exam_category_id === undefined), `no read over the category: ${JSON.stringify(scans)}`);
  assert.deepStrictEqual(Object.keys(r.json).sort(), ['analytics', 'attempt']);
  for (const k of ['exam_data', 'answers', 'raw_score', 'percentage', 'status']) assert.ok(k in r.json.attempt, k);
  assert.strictEqual(r.json.attempt.percentage, 100);
});
