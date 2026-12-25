// Confidence Meter: the optional per-question "how sure" tag (p = Sure, h = 50-50, g = Guess) rides along with autosave, resume and submit,
// is validated on the server, and never changes a score. Old clients send no field and must behave exactly as before.
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const f = require('./exam-fixture');
f.install(before, after);
const { M, urls, newUser, sched, start, submit, results, call, answersOf } = f;

const progress = (token, id, body) => call(token, 'PATCH', `${urls.exams}/attempts/${id}/progress`, body);
const submitWith = (token, id, body) => call(token, 'POST', `${urls.exams}/attempts/${id}/submit`, body);
const open = async (opts) => { const { u, token } = await newUser(opts); const st = await start(token, (await sched(u)).id); return { u, token, id: st.json.attempt_id, st }; };
const rowsOf = async (id) => (await M.ExamAttempt.findByPk(id)).answers;

test('autosave stores the tags, and a left test (abandon) scores with them on the rows; /start gives nothing back', async () => {
  const { token, id } = await open();
  const a = answersOf({ right: 3, wrong: 1 });   // 0-0 0-1 0-2 right, 0-3 wrong
  const r = await progress(token, id, { answers: a, confidence: { '0-0': 'p', '0-1': 'h', '0-3': 'g' }, time_left_seconds: 100 });
  assert.strictEqual(r.status, 200);
  const stored = await rowsOf(id);
  assert.deepStrictEqual(stored.__conf, { '0-0': 'p', '0-1': 'h', '0-3': 'g' });
  await M.sequelize.query('UPDATE exam_attempts SET updated_at = :t WHERE id = :id', { replacements: { t: new Date(Date.now() - 300000).toISOString().replace('T', ' ').replace('Z', ' +00:00'), id } });
  const ab = await call(token, 'POST', `${urls.exams}/active/abandon`, { attempt_id: id });
  assert.strictEqual(ab.json.abandoned, 1);
  const rows = await rowsOf(id);
  assert.deepStrictEqual(rows.filter(x => x.conf).map(x => x.conf), ['p', 'h', 'g']);
  assert.strictEqual((await M.ExamAttempt.findByPk(id)).score, 11);   // 3 x 4 - 1
});

test('the server validates: only the three values, only real keys, only answered questions, nothing bigger than the answers', async () => {
  const { token, id } = await open();
  const junk = { '0-0': 'p', '0-1': 'x', '0-2': 'SURE', '0-4': 'g', '99-99': 'p', '__proto__': 'p', 'a-b': 'h', '0-3': { p: 1 }, '0-5': 1 };
  for (let i = 0; i < 3000; i++) junk[`7-${i}`] = 'g';
  const r = await progress(token, id, { answers: answersOf({ right: 1, wrong: 1 }), confidence: junk });   // answered: 0-0, 0-1
  assert.strictEqual(r.status, 200);
  assert.deepStrictEqual((await rowsOf(id)).__conf, { '0-0': 'p' }, '0-1 has a bad value, 0-4 is unanswered, the rest are not paper keys');
  for (const bad of ['p', ['p'], 5, null]) {
    assert.strictEqual((await progress(token, id, { answers: answersOf({ right: 1, wrong: 0 }), confidence: bad })).status, 200, 'a malformed field is dropped, it does not fail the autosave');
    assert.strictEqual((await rowsOf(id)).__conf, undefined);
  }
});

test('an old client (no confidence field) leaves saved tags alone; sending {} clears them', async () => {
  const { token, id } = await open();
  const a = answersOf({ right: 2, wrong: 0 });
  await progress(token, id, { answers: a, confidence: { '0-0': 'g' } });
  assert.strictEqual((await progress(token, id, { answers: a, marked: { '0-1': true } })).status, 200);
  assert.deepStrictEqual((await rowsOf(id)).__conf, { '0-0': 'g' });
  await progress(token, id, { answers: a, confidence: {} });
  assert.strictEqual((await rowsOf(id)).__conf, undefined);
  // un-answering a question drops its tag even if the client forgets to
  await progress(token, id, { answers: a, confidence: { '0-0': 'g' } });
  await progress(token, id, { answers: { '0-1': 'A' } });
  assert.strictEqual((await rowsOf(id)).__conf, undefined, '0-0 is no longer answered');
});

test('submit puts conf on the scored rows (answered ones only) and the score is the same with or without tags', async () => {
  const a = answersOf({ right: 4, wrong: 3 });    // 4 right, 3 wrong, 8 skipped: 16 - 3 = 13
  const plain = await open();
  const p = await submit(plain.token, plain.id, a);
  const tagged = await open();
  const t = await submitWith(tagged.token, tagged.id, { answers: a, confidence: { '0-0': 'p', '0-1': 'p', '0-2': 'h', '0-3': 'g', '1-0': 'g', '1-1': 'h', '1-2': 'x', '2-4': 'p' } });
  assert.strictEqual(t.status, 200, JSON.stringify(t.json));
  for (const k of ['score', 'raw_score', 'percentage', 'correct', 'wrong', 'skipped']) assert.strictEqual(t.json[k], p.json[k], k);
  assert.strictEqual(t.json.score, 13);
  const rows = await rowsOf(tagged.id);
  assert.strictEqual(rows.length, 15);
  assert.deepStrictEqual(rows.map(r => r.conf), ['p', 'p', 'h', 'g', undefined, 'g', 'h', undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined], 'answered rows only: 1-2 had a bad value, 2-4 was skipped');
  assert.ok((await rowsOf(plain.id)).every(r => !('conf' in r)), 'an old client submit has no conf anywhere');
  const res = await results(tagged.token, tagged.id);
  assert.strictEqual(res.json.attempt.answers[0].conf, 'p');
  assert.strictEqual(res.json.attempt.answers[3].conf, 'g');
});

test('submit without the field falls back to what autosave stored; with {} it uses nothing', async () => {
  const a = answersOf({ right: 2, wrong: 1 });
  const x = await open();
  await progress(x.token, x.id, { answers: a, confidence: { '0-0': 'p', '0-2': 'g' } });
  assert.strictEqual((await submit(x.token, x.id, a)).status, 200);
  assert.deepStrictEqual((await rowsOf(x.id)).map(r => r.conf).slice(0, 3), ['p', undefined, 'g']);
  const y = await open();
  await progress(y.token, y.id, { answers: a, confidence: { '0-0': 'p' } });
  assert.strictEqual((await submitWith(y.token, y.id, { answers: a, confidence: {} })).status, 200);
  assert.ok((await rowsOf(y.id)).every(r => !('conf' in r)));
});

test('submit stores only short string answers: an object, a number or a long string is a skipped question, and cannot carry a tag', async () => {
  const x = await open();
  const r = await submitWith(x.token, x.id, { answers: { '0-0': 'A', '0-1': { $gt: '' }, '0-2': 7, '0-3': 'ABCDEFGHIJ', '0-4': ['A'] }, confidence: { '0-0': 'p', '0-1': 'g', '0-2': 'g', '0-3': 'h' } });
  assert.strictEqual(r.status, 200, JSON.stringify(r.json));
  assert.strictEqual(r.json.correct, 1); assert.strictEqual(r.json.wrong, 0); assert.strictEqual(r.json.skipped, 14);
  const rows = await rowsOf(x.id);
  assert.ok(rows.every(row => row.userAnswer === undefined || typeof row.userAnswer === 'string'), 'nothing but strings is stored');
  assert.deepStrictEqual(rows.slice(0, 5).map(row => row.conf), ['p', undefined, undefined, undefined, undefined]);
});
