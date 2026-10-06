// "You lost marks on" (Home): every wrong answer of the last test is accounted for. It used to list only the top 3 topics, so a test
// with 12 wrong answers showed 4 of them and the rest silently disappeared.
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const f = require('./exam-fixture');
f.install(before, after);
const { M, newUser, sched, start, submit, dashboard, answersOf } = f;

const lastTest = async ({ right, wrong }, edit) => {
  const { u, token } = await newUser();
  const st = await start(token, (await sched(u)).id);
  const sub = await submit(token, st.json.attempt_id, answersOf({ right, wrong }));
  assert.strictEqual(sub.json.wrong, wrong);
  if (edit) { const a = (await M.ExamAttempt.findByPk(st.json.attempt_id)).answers.map(x => ({ ...x })); edit(a); await M.ExamAttempt.update({ answers: a }, { where: { id: st.json.attempt_id } }); }
  return (await dashboard(token)).json;
};

test('12 wrong answers on 12 different topics: all 12 are returned and add up', async () => {
  const d = await lastTest({ right: 2, wrong: 12 });
  assert.strictEqual(d.last_wrong_total, 12);
  assert.strictEqual(d.last_wrong_all.length, 12, 'every named topic, not the first 3');
  assert.strictEqual(d.last_wrong_other, 0);
  assert.strictEqual(d.last_wrong_all.reduce((n, t) => n + t.wrong, 0) + d.last_wrong_other, d.last_wrong_total);
  assert.strictEqual(d.last_wrong_total, d.recent_attempts[0].wrong_count, 'the same wrong count the Last test card prints');
});

test('wrong answers with a blank or "General" topic go in the other bucket, so the total still adds up', async () => {
  const d = await lastTest({ right: 2, wrong: 12 }, (a) => { a[2].topic = ''; a[3].topic = 'General'; a[4].topic = '  general '; });
  assert.strictEqual(d.last_wrong_total, 12);
  assert.strictEqual(d.last_wrong_all.length, 9);
  assert.strictEqual(d.last_wrong_other, 3);
  assert.strictEqual(d.last_wrong_all.reduce((n, t) => n + t.wrong, 0) + d.last_wrong_other, 12);
});

test('the same topic in different letter case is one topic, most wrong first', async () => {
  const d = await lastTest({ right: 0, wrong: 6 }, (a) => { a[0].topic = 'Kinematics'; a[1].topic = 'kinematics'; a[2].topic = 'Kinematics '; a[3].topic = 'Optics'; });
  assert.deepStrictEqual(d.last_wrong_all[0], { topic: 'Kinematics', wrong: 3 });
  assert.strictEqual(d.last_wrong_all.filter(t => /kinematics/i.test(t.topic)).length, 1);
  assert.ok(d.last_wrong_all.some(t => t.topic === 'Optics' && t.wrong === 1));
  assert.strictEqual(d.last_wrong_total, 6);
});

test('skipped and correct answers are not counted as wrong', async () => {
  const d = await lastTest({ right: 3, wrong: 0 });
  assert.deepStrictEqual([d.last_wrong_all, d.last_wrong_other, d.last_wrong_total], [[], 0, 0]);
});

test('more than 25 named topics: the rest roll into other, the total still adds up', async () => {
  // The stored rows are replaced by 30 wrong answers on 30 topics (a long paper), T0 asked twice so it sorts first.
  const d = await lastTest({ right: 0, wrong: 1 }, (a) => { a.length = 0; for (let i = 0; i < 30; i++) a.push({ answered: true, isCorrect: false, topic: `T${String(i % 29).padStart(2, '0')}` }); });
  assert.strictEqual(d.last_wrong_total, 30);
  assert.strictEqual(d.last_wrong_all.length, 25);
  assert.deepStrictEqual(d.last_wrong_all[0], { topic: 'T00', wrong: 2 });
  assert.strictEqual(d.last_wrong_other, 4, 'the 4 topics past the cap are not dropped');
  assert.strictEqual(d.last_wrong_all.reduce((n, t) => n + t.wrong, 0) + d.last_wrong_other, 30);
});

test('last_wrong_topics stays the top 3 for an installed older app; the full list is last_wrong_all', async () => {
  const d = await lastTest({ right: 2, wrong: 12 });
  assert.ok(d.last_wrong_topics.length <= 3); assert.ok(d.last_wrong_all.length > 3);
});
