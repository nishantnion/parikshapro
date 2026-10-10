// /exams/:id/start against the SQLite harness with the LLM stubbed: what it reserves from the daily AI ceiling, the paper
// size it asks for, and that a paper that already exists resumes even if its exam is hidden or gone from the catalogue.
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'catalogue-start-'));
process.env.QA_SQLITE_FILE = path.join(scratch, 'qa.sqlite');
process.env.JWT_SECRET = 'x'; process.env.JWT_REFRESH_SECRET = 'y';
process.env.PAPER_QUESTIONS_CAP = '0';   // these tests schedule rows of exact sizes; the default (15) is asserted explicitly below with withCap(undefined)
require('./sqlite-db.js');
const M = require('../models');
const jwt = require('jsonwebtoken');
const express = require('express');
const ai = require('../utils/ai');
const { EXAMS, scaleSections, totalQuestions } = require('../config/examCatalogue');

// Replace the one paid call before the router destructures it. Records what the route asked for.
const asked = [];
ai.generateExamPaper = async ({ examName, sections }) => {
  asked.push({ examName, counts: sections.map(s => s.count) });
  return { exam_title: `${examName} Mock Test`, total_marks: 0, duration_minutes: 0, sections: sections.map(s => ({ name: s.name, questions: Array.from({ length: s.count }, (_, i) => ({ type: 'MCQ', question: `q${i}`, options: ['A) a', 'B) b', 'C) c', 'D) d'], correct: 'A', topic: 't', solution: 's', marks: 1, negative: 0 })) })) };
};

let server, base, n = 0;
const globalCalls = async () => { const r = await M.UsageCounter.findOne({ where: { scope: 'global', metric: 'ai_requests' } }); return r ? r.count : 0; };
const newUser = async () => { n++; const u = await M.User.create({ name: 'T', email: `t${n}@example.test`, password_hash: 'x', is_verified: true, tests_remaining: 5, referral_code: `T${n}` }); return { u, token: jwt.sign({ id: u.id }, process.env.JWT_SECRET) }; };
const scheduleRow = (u, exam_category_id, num_questions) => M.ScheduledExam.create({ user_id: u.id, exam_category_id, difficulty: 'Easy', num_questions, language: 'en', scheduled_at: new Date(), expires_at: new Date(Date.now() + 7200000), status: 'active' });
const start = async (token, id) => { const r = await fetch(`${base}/${id}/start`, { method: 'POST', headers: { Authorization: `Bearer ${token}` } }); return { status: r.status, json: await r.json() }; };

before(async () => {
  await M.sequelize.sync();
  const app = express(); app.use(express.json()); app.use('/api/exams', require('../routes/exams'));
  server = await new Promise(r => { const s = app.listen(0, () => r(s)); });
  base = `http://127.0.0.1:${server.address().port}/api/exams`;
});
after(async () => { server.close(); await M.sequelize.close(); try { fs.rmSync(scratch, { recursive: true, force: true }); } catch {} });

test('reserves one AI unit per chunk of the SCALED paper: gate (3 sections) is 3, a 25-question single-section paper is 2', async () => {
  const { u, token } = await newUser();
  const before1 = await globalCalls();
  const s1 = await scheduleRow(u, 'gate', 15);
  const r1 = await start(token, s1.id);
  assert.strictEqual(r1.status, 200, JSON.stringify(r1.json));
  assert.deepStrictEqual(asked.at(-1).counts, [2, 2, 11]);
  assert.strictEqual(await globalCalls() - before1, 3);

  const b2 = await newUser();
  const before2 = await globalCalls();
  const s2 = await scheduleRow(b2.u, 'capf_ac', 25);                     // 125 real questions, one section: a paid-size paper is 25
  const r2 = await start(b2.token, s2.id);
  assert.strictEqual(r2.status, 200, JSON.stringify(r2.json));
  assert.deepStrictEqual(asked.at(-1).counts, [25]);
  assert.strictEqual(await globalCalls() - before2, 2, 'ceil(25 / 15) = 2 provider calls, not 1');
});

test('a free paper of a many-section exam is exactly the cap long and reserves one unit per section', async () => {
  const { u, token } = await newUser();
  const before1 = await globalCalls();
  const s = await scheduleRow(u, 'nabard_grade_a', 15);                  // 8 sections
  const r = await start(token, s.id);
  assert.strictEqual(r.status, 200, JSON.stringify(r.json));
  assert.strictEqual(asked.at(-1).counts.reduce((a, b) => a + b, 0), 15);
  assert.ok(asked.at(-1).counts.every(c => c >= 1));
  assert.strictEqual(await globalCalls() - before1, 8);
  assert.strictEqual(r.json.exam_data.sections.reduce((a, x) => a + x.questions.length, 0), 15);
  assert.strictEqual(r.json.duration_minutes, Math.max(10, Math.round(EXAMS.nabard_grade_a.duration * 15 / 200)), 'duration follows the real question count');
});

const withCap = async (cap, fn) => { const was = process.env.PAPER_QUESTIONS_CAP; if (cap === undefined) delete process.env.PAPER_QUESTIONS_CAP; else process.env.PAPER_QUESTIONS_CAP = String(cap); try { return await fn(); } finally { if (was === undefined) delete process.env.PAPER_QUESTIONS_CAP; else process.env.PAPER_QUESTIONS_CAP = was; } };
const sum = (a) => a.reduce((x, y) => x + y, 0);

test('a scheduled row with num_questions 0 (the column default) gets the capped paper size, not an empty paper', () => withCap(15, async () => {
  const { u, token } = await newUser();
  const before1 = await globalCalls();
  const s = await scheduleRow(u, 'ssc', 0);
  const r = await start(token, s.id);
  assert.strictEqual(r.status, 200, JSON.stringify(r.json));
  assert.strictEqual(sum(asked.at(-1).counts), 15, 'PAPER_QUESTIONS_CAP');
  assert.strictEqual(await globalCalls() - before1, 4);                  // 4 sections, one chunk each
  assert.strictEqual(r.json.exam_data.sections.reduce((a, x) => a + x.questions.length, 0), 15);
  assert.strictEqual((await M.User.findByPk(u.id)).tests_remaining, 4, 'one credit for a real paper');
}));

test('PAPER_QUESTIONS_CAP=0 (explicit): num_questions 0 is the exam REAL size for everyone (free or paid), and every chunk is reserved', () => withCap(0, async () => {
  const { chunkCalls } = ai;
  const { u, token } = await newUser();
  const before1 = await globalCalls();
  const s = await scheduleRow(u, 'ssc', 0);
  const r = await start(token, s.id);
  assert.strictEqual(r.status, 200, JSON.stringify(r.json));
  assert.strictEqual(sum(asked.at(-1).counts), totalQuestions(EXAMS.ssc));
  assert.strictEqual(await globalCalls() - before1, chunkCalls(EXAMS.ssc.sections));
  assert.strictEqual(r.json.exam_data.sections.reduce((a, x) => a + x.questions.length, 0), totalQuestions(EXAMS.ssc));
  assert.strictEqual(r.json.duration_minutes, Math.max(10, EXAMS.ssc.duration), 'a full paper keeps the own duration of the exam');
}));

test('generation timeout scales with the provider calls and always stays well inside the claim window (a live request can never be taken over)', () => {
  const { generationTimeoutMs, START_CLAIM_MS, GENERATION_TIMEOUT_MAX_MS } = require('../routes/exams');
  const { chunkCalls, MAX_PARALLEL_CHUNKS } = ai;
  assert.strictEqual(generationTimeoutMs(1), 150000, 'a small paper keeps the old 150s');
  assert.ok(generationTimeoutMs(12) > generationTimeoutMs(6) && generationTimeoutMs(6) >= generationTimeoutMs(1));
  assert.strictEqual(generationTimeoutMs(12), 45000 + Math.ceil(12 / MAX_PARALLEL_CHUNKS) * 75000, 'NEET: 12 calls, 3 waves');
  assert.ok(START_CLAIM_MS - GENERATION_TIMEOUT_MAX_MS >= 60000, 'claim window outlives the longest timeout by a minute at least');
  for (const [id, e] of Object.entries(EXAMS)) {
    const t = generationTimeoutMs(chunkCalls(e.sections));   // was (…, true) while adaptive carried a +30s surcharge for a provider call that never existed
    assert.ok(t >= 150000 && t <= GENERATION_TIMEOUT_MAX_MS && t < START_CLAIM_MS, `${id}: ${t}`);
  }
  assert.strictEqual(generationTimeoutMs(10000), GENERATION_TIMEOUT_MAX_MS, 'capped');
});

test('a paper that already exists resumes even if its exam is hidden or no longer in the catalogue; a new paper for an unknown id is a 400', async () => {
  const { u, token } = await newUser();
  const gone = await scheduleRow(u, 'removed_from_catalogue', 10);
  await M.GeneratedExam.create({ scheduled_exam_id: gone.id, total_marks: 10, total_questions: 1, exam_data: { exam_title: 'Old Mock Test', total_marks: 10, duration_minutes: 30, sections: [{ name: 'S', questions: [{ id: 1, type: 'MCQ', question: 'q', options: ['A) a', 'B) b', 'C) c', 'D) d'], correct: 'A', marks: 1, negative: 0 }] }] } });
  const r = await start(token, gone.id);
  assert.strictEqual(r.status, 200, JSON.stringify(r.json));
  assert.strictEqual(r.json.exam_data.exam_title, 'Old Mock Test');
  assert.ok(r.json.attempt_id);
  assert.ok(!JSON.stringify(r.json.exam_data).includes('"correct"'), 'the answer key is still not sent');

  const b = await newUser();
  const fresh = await scheduleRow(b.u, 'removed_from_catalogue', 10);   // nothing generated yet: nothing to build it from
  const r2 = await start(b.token, fresh.id);
  assert.strictEqual(r2.status, 400); assert.strictEqual(r2.json.error, 'Unknown exam category');
});

test('hiding a legacy exam (is_active = 0) stops new schedules but a paper already scheduled still starts', async () => {
  await M.ExamCategory.create({ id: 'jee', name: 'JEE Main', is_active: false });
  const { u, token } = await newUser();
  const sched = await fetch(`${base}/schedule`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify({ exam_category_id: 'jee' }) });
  assert.strictEqual(sched.status, 400);
  const s = await scheduleRow(u, 'jee', 15);                             // scheduled before it was hidden
  const r = await start(token, s.id);
  assert.strictEqual(r.status, 200, JSON.stringify(r.json));
  assert.strictEqual(asked.at(-1).counts.reduce((a, b) => a + b, 0), 15);
});

test('every exam at the free (15) and paid (25) size: total equals the cap, every section keeps a question', () => {
  for (const cap of [15, 25]) for (const [id, e] of Object.entries(EXAMS)) {
    const real = e.sections.reduce((a, s) => a + s.count, 0), s = scaleSections(e.sections, cap);
    assert.strictEqual(s.reduce((a, x) => a + x.count, 0), Math.min(cap, real), `${id} at ${cap}`);
    if (cap >= e.sections.length) assert.strictEqual(s.length, e.sections.length, `${id} keeps all its sections at ${cap}`);
    assert.ok(s.every((x, i) => x.count >= 1 && x.count <= e.sections.find(o => o.name === x.name).count && (!e.sections.find(o => o.name === x.name).marking || x.marking)), `${id}: counts in range, per-section marking kept`);
  }
});

test('scaleSections edge cases: more sections than questions, exact size, and proportions', () => {
  const secs = [{ name: 'A', count: 50 }, { name: 'B', count: 30 }, { name: 'C', count: 5 }, { name: 'D', count: 5 }];
  assert.deepStrictEqual(scaleSections(secs, 2).map(s => [s.name, s.count]), [['A', 1], ['B', 1]]);   // fewer questions than sections
  assert.deepStrictEqual(scaleSections(secs, 90).map(s => s.count), [50, 30, 5, 5]);
  assert.deepStrictEqual(scaleSections(secs, 500).map(s => s.count), [50, 30, 5, 5]);
  assert.deepStrictEqual(scaleSections(secs, 9).map(s => s.count), [4, 3, 1, 1]);
  assert.deepStrictEqual(scaleSections([{ name: 'Only', count: 125 }], 25).map(s => s.count), [25]);
});

// After the hiding test: /schedule fills the 60s exam-list cache, which that test needs empty.
test('POST /exams/schedule stores the real size (or the cap, never more than real); a row scheduled earlier is bounded by the cap at /start', async () => {
  const { u, token } = await newUser();
  const post = async () => { const r = await fetch(`${base}/schedule`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify({ exam_category_id: 'neet', difficulty: 'Easy' }) }); return r.json(); };
  await withCap(0, async () => assert.strictEqual((await post()).scheduled_exam.num_questions, totalQuestions(EXAMS.neet), '0 = real size'));
  for (const unset of [undefined, '', '  ', 'abc', '-3']) await withCap(unset, async () => assert.strictEqual((await post()).scheduled_exam.num_questions, 15, `unset or unusable (${JSON.stringify(unset)}) means 15, never "no cap"`));
  await withCap(15, async () => assert.strictEqual((await post()).scheduled_exam.num_questions, 15));
  await withCap(100000, async () => assert.strictEqual((await post()).scheduled_exam.num_questions, totalQuestions(EXAMS.neet), 'a cap above the real size changes nothing'));
  await withCap(10, async () => { const s = await scheduleRow(u, 'jee', 25); assert.strictEqual((await start(token, s.id)).status, 200); assert.strictEqual(sum(asked.at(-1).counts), 10); });
  await withCap(0, async () => { const s = await scheduleRow(u, 'jee', 25); assert.strictEqual((await start(token, s.id)).status, 200); assert.strictEqual(sum(asked.at(-1).counts), 25, 'with the cap off an old 25-question row keeps its 25'); });
  await withCap(undefined, async () => { const s = await scheduleRow(u, 'jee', 75); assert.strictEqual((await start(token, s.id)).status, 200); assert.strictEqual(sum(asked.at(-1).counts), 15, 'by default a stored real-size row is bounded to 15 at /start'); });
});

test('GET /exams/categories reports the paper a student will really get (paper_questions, paper_duration_minutes), 15 by default, the cap when set, the real size only for 0', async () => {
  const get = async () => (await (await fetch(`${base}/categories`)).json()).categories.find(c => c.id === 'neet');
  await withCap(0, async () => { const c = await get(); assert.strictEqual(c.paper_questions, c.total_questions); assert.strictEqual(c.paper_duration_minutes, c.duration_minutes); });
  await withCap(undefined, async () => { const c = await get(); assert.strictEqual(c.paper_questions, 15, 'unset = 15'); assert.strictEqual(c.total_questions, totalQuestions(EXAMS.neet)); });
  await withCap(15, async () => { const c = await get(); assert.strictEqual(c.paper_questions, 15); assert.strictEqual(c.total_questions, totalQuestions(EXAMS.neet)); assert.strictEqual(c.paper_duration_minutes, Math.max(10, Math.round(EXAMS.neet.duration * 15 / totalQuestions(EXAMS.neet)))); });
});
