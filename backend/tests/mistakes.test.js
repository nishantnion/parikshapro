// GET /api/user/mistakes: the wrong answers of the student's OWN recent non-olympiad papers, served back for untimed practice.
// Read-only: no credit, no attempt, no AI call.
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const f = require('./exam-fixture');
f.install(before, after);
const { M, ctl, newUser } = f;

const mistakes = async (token, q = '') => {
  const base = f.urls.user;
  const r = await fetch(`${base}/mistakes${q}`, { headers: { Authorization: `Bearer ${token}` } });
  return { status: r.status, json: await r.json() };
};

let seq = 0;
// A submitted paper written straight to the tables: `qs` are [text, topic] pairs, `wrong` the indexes answered wrong, `right` answered right, the rest skipped.
const paper = async (u, { qs, wrong = [], right = [], at = new Date(), attempt = {}, source = 'ai', bankId = false }) => {
  seq++;
  const sch = await M.ScheduledExam.create({ user_id: u.id, exam_category_id: attempt.exam_category_id || 'jee', difficulty: 'Medium', num_questions: qs.length, language: 'en', scheduled_at: new Date(), expires_at: new Date(Date.now() + 7200000), status: 'completed' });
  const questions = qs.map(([question, topic], i) => ({ id: i + 1, type: 'MCQ', question, options: ['A) a', 'B) b', 'C) c', 'D) d'], correct: 'A', topic, solution: `why ${question}`, marks: 4, negative: -1, ...(bankId ? { bank_id: 100 + i } : {}) }));
  const gen = await M.GeneratedExam.create({ scheduled_exam_id: sch.id, exam_data: { exam_title: 't', sections: [{ name: 'S', questions }] }, total_marks: qs.length * 4, total_questions: qs.length, source });
  const answers = questions.map((q, i) => ({ questionId: q.id, userAnswer: wrong.includes(i) ? 'B' : right.includes(i) ? 'A' : undefined, correctAnswer: 'A', isCorrect: right.includes(i), answered: wrong.includes(i) || right.includes(i), topic: q.topic, section: 'S', marks: 4 }));
  return M.ExamAttempt.create({ user_id: u.id, generated_exam_id: gen.id, exam_category_id: 'jee', exam_name: 'JEE', difficulty: 'Medium', max_score: qs.length * 4, total_questions: qs.length, answers, status: 'submitted', submitted_at: at, ...attempt });
};
const Q = (n, topic = 'Kinematics') => Array.from({ length: n }, (_, i) => [`p${seq}-question ${i} $\\frac{1}{2}mv^2$`, `${topic}${i % 2 ? ' B' : ''}`]);
const days = (n) => new Date(Date.now() - n * 86400000);

test('only the wrong answers of the student own papers: not right, not skipped', async () => {
  const { u, token } = await newUser();
  await paper(u, { qs: Q(6), wrong: [0, 2], right: [1, 3], /* 4, 5 skipped */ });
  const r = await mistakes(token);
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.json.questions.length, 2);
  assert.strictEqual(r.json.total_wrong, 2);
  const q = r.json.questions[0];
  assert.deepStrictEqual(Object.keys(q).sort(), ['chosen', 'correct', 'key', 'options', 'question', 'solution', 'topic']);
  assert.match(q.key, /^[a-f0-9]{10}$/);
  assert.strictEqual(q.correct, 'A'); assert.strictEqual(q.chosen, 'B'); assert.strictEqual(q.options.length, 4); assert.match(q.solution, /^why /);
  assert.ok(q.question.includes('\\frac{1}{2}'), 'the TeX is returned untouched for MathText');
});

test('another user\'s attempt is never returned, and nothing in the body identifies anyone', async () => {
  const a = await newUser(), b = await newUser();
  await paper(a.u, { qs: Q(4), wrong: [0, 1, 2, 3] });
  const mine = await paper(b.u, { qs: Q(3), wrong: [0] });
  const r = await mistakes(b.token);
  assert.strictEqual(r.json.total_wrong, 1);
  assert.strictEqual(r.json.questions.length, 1);
  const s = JSON.stringify(r.json);
  for (const x of [a.u.id, a.u.email, mine.user_id, mine.id]) assert.ok(!s.includes(x), `leaked ${x}`);
  const none = await newUser();
  assert.deepStrictEqual((await mistakes(none.token)).json, { questions: [], total_wrong: 0, matching: 0, topics: [], scanned: 0 });
});

test('no token is a 401', async () => {
  const r = await fetch(`${f.urls.user}/mistakes`);
  assert.strictEqual(r.status, 401);
});

test('olympiad is left out: class_level, paper_variant, a series category, a bank paper, a bank question', async () => {
  const { u, token } = await newUser();
  await paper(u, { qs: Q(2), wrong: [0, 1], attempt: { class_level: 6 } });
  await paper(u, { qs: Q(2), wrong: [0, 1], attempt: { paper_variant: 'level1' } });
  await paper(u, { qs: Q(2), wrong: [0, 1], attempt: { exam_category_id: 'sof_imo' } });
  await paper(u, { qs: Q(2), wrong: [0, 1], source: 'bank' });
  await paper(u, { qs: Q(2), wrong: [0, 1], bankId: true });
  const r = await mistakes(token);
  assert.deepStrictEqual([r.json.questions.length, r.json.total_wrong, r.json.scanned], [0, 0, 2]);
  await paper(u, { qs: Q(2), wrong: [0] });
  assert.strictEqual((await mistakes(token)).json.total_wrong, 1, 'a normal paper beside them still counts');
});

test('an unsubmitted attempt is not read', async () => {
  const { u, token } = await newUser();
  await paper(u, { qs: Q(2), wrong: [0, 1], attempt: { status: 'in_progress', submitted_at: null } });
  assert.strictEqual((await mistakes(token)).json.total_wrong, 0);
});

test('the same question wrong in two papers is listed once; a newer right answer clears an older wrong one', async () => {
  const { u, token } = await newUser();
  const qs = [['same question one', 'Optics'], ['same question two', 'Optics'], ['only old', 'Optics']];
  await paper(u, { qs, wrong: [0, 1, 2], at: days(5) });
  await paper(u, { qs: qs.slice(0, 2), wrong: [0], right: [1], at: days(1) });
  const r = await mistakes(token);
  assert.deepStrictEqual(r.json.questions.map(q => q.question).sort(), ['only old', 'same question one']);
  assert.strictEqual(r.json.total_wrong, 2);
});

test('newest attempts first, and only the last 20 submitted attempts are read', async () => {
  const { u, token } = await newUser();
  await paper(u, { qs: [['oldest', 'T']], wrong: [0], at: days(60) });
  for (let i = 0; i < 20; i++) await paper(u, { qs: [[`recent ${i}`, 'T']], wrong: [0], at: days(20 - i) });
  const r = await mistakes(token, '?limit=20');
  assert.strictEqual(r.json.scanned, 20);
  assert.strictEqual(r.json.total_wrong, 20);
  assert.ok(!r.json.questions.some(q => q.question === 'oldest'));
  assert.strictEqual(r.json.questions[0].question, 'recent 19', 'newest first');
});

test('topic filter is case-insensitive; total_wrong and topics stay the whole pool, matching is the filtered count', async () => {
  const { u, token } = await newUser();
  await paper(u, { qs: [['a1', 'Kinematics'], ['a2', 'kinematics '], ['a3', 'Optics'], ['a4', ''], ['a5', 'General']], wrong: [0, 1, 2, 3, 4] });
  const all = (await mistakes(token)).json;
  assert.strictEqual(all.total_wrong, 5);
  assert.deepStrictEqual(all.topics.map(t => [t.topic.toLowerCase(), t.count]), [['general', 2], ['kinematics', 2], ['optics', 1]]);
  const k = (await mistakes(token, '?topic=KINEMATICS')).json;
  assert.deepStrictEqual([k.questions.length, k.matching, k.total_wrong, k.topics.length], [2, 2, 5, 3]);
  assert.strictEqual((await mistakes(token, '?topic=general')).json.matching, 2, 'a blank topic is General');
  assert.strictEqual((await mistakes(token, '?topic=nothing')).json.questions.length, 0);
});

test('limit: default 10, 1..20 honoured, anything else is a 400 with { error }', async () => {
  const { u, token } = await newUser();
  await paper(u, { qs: Array.from({ length: 25 }, (_, i) => [`many ${i}`, 'T']), wrong: Array.from({ length: 25 }, (_, i) => i) });
  assert.strictEqual((await mistakes(token)).json.questions.length, 10);
  assert.strictEqual((await mistakes(token, '?limit=3')).json.questions.length, 3);
  assert.strictEqual((await mistakes(token, '?limit=20')).json.questions.length, 20);
  assert.strictEqual((await mistakes(token, '?limit=20')).json.total_wrong, 25);
  for (const bad of ['?limit=0', '?limit=21', '?limit=-1', '?limit=abc', '?limit=1.5', '?limit=1&limit=2', '?topic=a&topic=b', `?topic=${'x'.repeat(81)}`, '?exclude=nope', '?exclude[]=aaaaaaaaaa', '?limit[a]=1']) {
    const r = await mistakes(token, bad);
    assert.strictEqual(r.status, 400, bad); assert.strictEqual(typeof r.json.error, 'string', bad);
  }
});

test('exclude hides the keys the device has already fixed, and total_wrong follows', async () => {
  const { u, token } = await newUser();
  await paper(u, { qs: [['e1', 'T'], ['e2', 'T'], ['e3', 'T']], wrong: [0, 1, 2] });
  const first = (await mistakes(token)).json;
  const [k1, k2] = first.questions.map(q => q.key);
  const r = (await mistakes(token, `?exclude=${k1},${k2}`)).json;
  assert.deepStrictEqual([r.total_wrong, r.questions.length], [1, 1]);
  assert.ok(![k1, k2].includes(r.questions[0].key));
  assert.strictEqual((await mistakes(token, '?exclude=')).json.total_wrong, 3, 'an empty exclude is no exclude');
});

test('a paper whose scored rows do not line up with its questions is skipped, not guessed at', async () => {
  const { u, token } = await newUser();
  const at = await paper(u, { qs: Q(3), wrong: [0, 1, 2] });
  await M.ExamAttempt.update({ answers: at.answers.slice(0, 2) }, { where: { id: at.id } });
  assert.strictEqual((await mistakes(token)).json.total_wrong, 0);
});

test('practising is free: no credit spent, no attempt or paper created, no AI call', async () => {
  const { u, token } = await newUser();
  await paper(u, { qs: Q(4), wrong: [0, 1, 2, 3] });
  const snap = async () => [await f.left(u), await M.ExamAttempt.count(), await M.GeneratedExam.count(), await M.ScheduledExam.count(), ctl.aiCalls];
  const before = await snap();
  for (let i = 0; i < 3; i++) assert.strictEqual((await mistakes(token, '?limit=5')).status, 200);
  assert.deepStrictEqual(await snap(), before);
});

test('GET /user/mistakes has its own per-user rate limit (30 per minute)', async () => {
  const { token } = await newUser();
  let last = 0; for (let i = 0; i < 32; i++) last = (await mistakes(token, '?limit=1')).status;
  assert.strictEqual(last, 429);
});

test('only keeps just the given keys: the count and the questions are exactly those, and the response says it applied; without it nothing changes', async () => {
  const { u, token } = await newUser();
  await paper(u, { qs: Array.from({ length: 30 }, (_, i) => [`o${seq}-${i}`, 'T']), wrong: Array.from({ length: 30 }, (_, i) => i) });
  const all = (await mistakes(token, '?limit=20')).json;
  assert.strictEqual(all.only, undefined, 'the shape for a client that does not ask is unchanged');
  const pool = [];
  let ex = ''; for (;;) { const r = (await mistakes(token, `?limit=20${ex}`)).json; if (!r.questions.length) break; pool.push(...r.questions.map(q => q.key)); ex = `&exclude=${pool.join(',')}`; }
  assert.strictEqual(pool.length, 30);
  const want = [pool[27], pool[3], 'ffffffffff'];   // the oldest-listed key, a middle one, and one the server does not have
  const r = (await mistakes(token, `?only=${want.join(',')}`)).json;
  assert.strictEqual(r.only, true);
  assert.deepStrictEqual([r.total_wrong, r.matching, r.questions.length], [2, 2, 2]);
  assert.deepStrictEqual(r.questions.map(q => q.key).sort(), [pool[27], pool[3]].sort());
  assert.strictEqual((await mistakes(token, `?only=${pool[0]}&limit=1`)).json.total_wrong, 1);
  assert.strictEqual((await mistakes(token, `?only=${pool[0]}&exclude=${pool[0]}`)).json.total_wrong, 0, 'exclude still applies on top');
  assert.strictEqual((await mistakes(token, '?only=')).json.total_wrong, 30, 'an empty only is no only');
  for (const bad of ['?only=nope', '?only[]=aaaaaaaaaa', `?only=${'a'.repeat(10)},${'b'.repeat(10)}x`, `?only=${Array.from({ length: 600 }, () => 'abcdef0123').join(',')}`]) assert.strictEqual((await mistakes(token, bad)).status, 400, bad);
  const other = await newUser();
  assert.deepStrictEqual((await mistakes(other.token, `?only=${pool[0]}`)).json.total_wrong, 0, 'another account cannot reach these questions by key');
});
