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
require('./sqlite-db.js');
const M = require('../models');
const jwt = require('jsonwebtoken');
const express = require('express');
const ai = require('../utils/ai');
const { EXAMS, scaleSections } = require('../config/examCatalogue');

// Replace the one paid call before the router destructures it. Records what the route asked for.
const asked = [];
ai.generateExamPaper = async ({ examName, sections }) => {
  asked.push({ examName, counts: sections.map(s => s.count) });
  return { exam_title: `${examName} Mock Test`, total_marks: 0, duration_minutes: 0, sections: sections.map(s => ({ name: s.name, questions: Array.from({ length: s.count }, (_, i) => ({ type: 'MCQ', question: `q${i}`, options: ['A) a', 'B) b', 'C) c', 'D) d'], correct: 'A', topic: 't', solution: 's', marks: 1, negative: 0 })) })) };
};

let server, base, n = 0;
const globalCalls = async () => { const r = await M.UsageCounter.findOne({ where: { scope: 'global', metric: 'ai_requests' } }); return r ? r.count : 0; };
const newUser = async () => { n++; const u = await M.User.create({ name: 'T', email: `t${n}@example.test`, password_hash: 'x', is_verified: true, tests_remaining: 5, referral_code: `T${n}` }); return { u, token: jwt.sign({ id: u.id }, process.env.JWT_SECRET) }; };
const scheduleRow = (u, exam_category_id, num_questions) => M.ScheduledExam.create({ user_id: u.id, exam_category_id, difficulty: 'Medium', num_questions, language: 'en', scheduled_at: new Date(), expires_at: new Date(Date.now() + 7200000), status: 'active' });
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

test('a scheduled row with num_questions 0 (the column default) gets the normal paper size, not an empty paper', async () => {
  const { u, token } = await newUser();
  const before1 = await globalCalls();
  const s = await scheduleRow(u, 'ssc', 0);
  const r = await start(token, s.id);
  assert.strictEqual(r.status, 200, JSON.stringify(r.json));
  assert.strictEqual(asked.at(-1).counts.reduce((a, b) => a + b, 0), 15, 'the free paper size, from questionsFor()');
  assert.strictEqual(await globalCalls() - before1, 4);                  // 4 sections, one chunk each
  assert.strictEqual(r.json.exam_data.sections.reduce((a, x) => a + x.questions.length, 0), 15);
  assert.strictEqual((await M.User.findByPk(u.id)).tests_remaining, 4, 'one credit for a real paper');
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
