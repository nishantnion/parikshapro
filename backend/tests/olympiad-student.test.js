// What a student can see and do with the olympiad bank in each state: per-class readiness in the picker, the honest 409,
// and that olympiad never reaches the rankings. Real routes over the SQLite harness (tests/exam-fixture.js), no LLM.
const f = require('./exam-fixture');
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const express = require('express');
const o = require('../utils/olympiad');
// The fixture's own setup (sync + exams router) runs first, in this order, inside our hook: two `before`s would race the table creation.
const setup = [], teardown = [];
f.install((fn) => setup.push(fn), (fn) => teardown.push(fn));

const { M } = f;
let url, srv;
before(async () => {
  for (const fn of setup) await fn();
  await M.AppSetting.upsert({ key: 'olympiad_enabled', value: 'true' });
  const app = express(); app.use(express.json()); app.use('/api/rankings', require('../routes/rankings').router);
  srv = await new Promise(r => { const s = app.listen(0, () => r(s)); }); url = `http://127.0.0.1:${srv.address().port}/api/rankings`;
});
after(async () => { if (srv) srv.close(); for (const fn of teardown) await fn(); });

let n = 0;
// Approved questions for a class: `have` is { sectionName: count }.
const fill = async (cls, have, status = 'approved') => {
  for (const [section_name, count] of Object.entries(have)) {
    const marks = o.patternFor('sof_imo', cls).sections.find(s => s.name === section_name).marking.correct;
    await M.QuestionBank.bulkCreate(Array.from({ length: count }, () => { n++; return { series_id: 'sof_imo', class_level: cls, variant: 'level1', section_name, question: `Question number ${n} about nothing in particular`, options: ['A) 1', 'B) 2', 'C) 3', 'D) 4'], correct: 'A', solution: 'x'.repeat(50), marks, review_status: status, content_hash: `h${n}` }; }));
  }
};
const FULL = { 'Logical Reasoning': 15, 'Mathematical Reasoning': 20, 'Everyday Mathematics': 10, 'Achievers Section': 5 };
const cats = async () => (await (await fetch(`${f.urls.exams}/categories`)).json()).categories.find(c => c.id === 'sof_imo');

test('categories: each class says ready / building / unavailable, and a surplus in one section cannot cover a gap in another', async () => {
  await fill(6, FULL);                                                         // ready
  await fill(7, { ...FULL, 'Logical Reasoning': 14 });                          // one short: building
  await fill(8, { ...FULL, 'Logical Reasoning': 40, 'Mathematical Reasoning': 19 });   // 59 + 10 + 5 approved but MR short: still building
  await fill(9, FULL, 'draft');                                                // drafts are not approved: unavailable
  o.clearAvailabilityCache();
  const e = await cats();
  assert.deepStrictEqual(e.availability, { level1: { 6: 'ready', 7: 'building', 8: 'building', 9: 'unavailable', 10: 'unavailable' } });
  assert.ok(!JSON.stringify(e).includes('exemplar'));
});

test('categories: availability is the same answer the start gate gives (spec and categories agree per class)', async () => {
  const e = await cats();
  for (const c of e.classes) assert.strictEqual((await o.bankAvailability(o.patternFor('sof_imo', c))).status, e.availability.level1[c]);
});

test('a not-ready class is a 409 that names the class, promises no date and says nothing about "reviewed"; it costs the student nothing', async () => {
  const { u, token } = await f.newUser();
  const s = await M.ScheduledExam.create({ user_id: u.id, exam_category_id: 'sof_imo', difficulty: 'Medium', class_level: 7, paper_variant: 'level1', num_questions: 50, language: 'en', scheduled_at: new Date(), expires_at: new Date(Date.now() + 7200000), status: 'active' });
  const r = await f.start(token, s.id);
  assert.strictEqual(r.status, 409);
  assert.strictEqual(r.json.reason, 'bank_not_ready');
  assert.strictEqual(r.json.class_level, 7);
  assert.strictEqual(r.json.error, 'Class 7 papers are being prepared. Not available yet.');
  assert.ok(!/reviewed|soon|expert/i.test(r.json.error));
  assert.strictEqual(await f.left(u), 5, 'no test credit taken');
  assert.strictEqual(await M.GeneratedExam.count({ where: { scheduled_exam_id: s.id } }), 0);
});

test('a ready class starts: the paper is the 50 questions and 60 marks the spec promised', async () => {
  const { u, token } = await f.newUser();
  const s = await M.ScheduledExam.create({ user_id: u.id, exam_category_id: 'sof_imo', difficulty: 'Medium', class_level: 6, paper_variant: 'level1', num_questions: 50, language: 'en', scheduled_at: new Date(), expires_at: new Date(Date.now() + 7200000), status: 'active' });
  const r = await f.start(token, s.id);
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.json.exam_data.total_marks, 60);
  assert.strictEqual(r.json.exam_data.sections.reduce((a, x) => a + x.questions.length, 0), 50);
  assert.strictEqual(await f.left(u), 4);
});

test('rankings: an olympiad series is never ranked, even if an exam_categories row exists for it', async () => {
  await M.ExamCategory.upsert({ id: 'sof_imo', name: 'SOF IMO', icon: 'x', color: '#000', subject: 'Mathematics', sections_config: [], total_questions: 50, duration_minutes: 60, marking_scheme: { correct: 1, wrong: 0 }, is_active: true });
  await M.ExamCategory.upsert({ id: 'jee', name: 'JEE Main', icon: 'x', color: '#000', subject: 'x', sections_config: [], total_questions: 75, duration_minutes: 180, marking_scheme: { correct: 4, wrong: -1 }, is_active: true });
  const { u, token } = await f.newUser({ target_exams: ['sof_imo', 'jee'] });
  const get = async (p) => { const r = await fetch(url + p, { headers: { Authorization: `Bearer ${token}` } }); return { status: r.status, json: await r.json() }; };
  const olympiad = await get('/?exam=sof_imo');
  assert.strictEqual(olympiad.status, 400); assert.match(olympiad.json.error, /unknown exam/i);
  assert.strictEqual((await get('/?exam=jee')).status, 200, 'other exams still rank');
  const sum = await get('/summary');
  assert.deepStrictEqual(sum.json.summary.map(x => x.exam), ['jee'], 'the summary (Home chip) skips it too');
  assert.ok(u);
});
