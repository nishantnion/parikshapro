// The exam catalogue: its data is internally consistent, the legacy ids kept their meaning, the migration SQL is
// not stale, and /exams/categories + /exams/schedule only offer a new exam once its exam_categories row exists
// (and fail open to the eleven legacy exams when that table cannot be read). No real database, no LLM: the models
// are stubbed in-process, like marking.test.js.
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

process.env.JWT_SECRET = 'catalogue-test-secret';
const cat = require('../config/examCatalogue');
const { GROUPS, EXAMS, LEGACY_IDS, EXCLUDED, categoryRow, totalQuestions } = cat;

const isNum = (n) => typeof n === 'number' && Number.isFinite(n);
const SECONDARY = 'Pattern confirmed from secondary sources. Check the official notification.';
const marksOf = (e) => e.sections.reduce((a, s) => { const m = s.marking || e.marking; return a + s.count * m.correct; }, 0);

test('every catalogue exam is well formed', () => {
  const groupIds = new Set(GROUPS.map(g => g.id));
  assert.strictEqual(groupIds.size, GROUPS.length, 'group ids are unique');
  const ids = Object.keys(EXAMS);
  assert.strictEqual(new Set(ids).size, ids.length, 'exam ids are unique');
  for (const [id, e] of Object.entries(EXAMS)) {
    assert.match(id, /^[a-z0-9_]{1,30}$/, `${id}: id fits exam_categories.id (30) and the schedule routes`);
    assert.ok(typeof e.name === 'string' && e.name.length >= 2 && e.name.length <= 100, `${id}: name`);
    assert.ok(groupIds.has(e.group), `${id}: unknown group ${e.group}`);
    assert.ok(['official', 'secondary'].includes(e.verified), `${id}: only verified exams belong here`);
    assert.ok(e.caveat === null || (typeof e.caveat === 'string' && e.caveat.length > 10), `${id}: caveat is a string or null`);
    if (e.verified === 'secondary') assert.ok(e.caveat && e.caveat.includes(SECONDARY), `${id}: a secondary-sourced exam says so`);
    assert.ok(Number.isInteger(e.duration) && e.duration > 0, `${id}: duration`);
    assert.ok(isNum(e.marking.correct) && e.marking.correct > 0, `${id}: marking.correct is numeric`);
    assert.ok(isNum(e.marking.wrong) && e.marking.wrong <= 0, `${id}: marking.wrong is numeric and a penalty (<= 0)`);
    assert.ok(Array.isArray(e.sections) && e.sections.length > 0, `${id}: sections`);
    // generateExamPaper keys sections by name, so two with the same name would merge into one.
    assert.strictEqual(new Set(e.sections.map(s => s.name)).size, e.sections.length, `${id}: section names are unique`);
    for (const s of e.sections) {
      assert.ok(typeof s.name === 'string' && s.name.length > 0 && s.name.length <= 120, `${id}/${s.name}: section name`);
      assert.ok(Number.isInteger(s.count) && s.count > 0, `${id}/${s.name}: count`);
      if (s.marking) {                                             // (b) per-section marking, where present
        assert.ok(isNum(s.marking.correct) && s.marking.correct > 0, `${id}/${s.name}: section marking.correct is numeric`);
        assert.ok(isNum(s.marking.wrong) && s.marking.wrong <= 0, `${id}/${s.name}: section marking.wrong is numeric and <= 0`);
      }
    }
    const row = categoryRow(id);                                   // what the seed and the SQL store
    assert.strictEqual(row.total_questions, totalQuestions(e));
    assert.strictEqual(row.total_questions, e.sections.reduce((a, s) => a + s.count, 0), `${id}: sections sum to the total`);
    assert.strictEqual(row.duration_minutes, e.duration);
    assert.ok(isNum(row.marking_scheme.correct) && isNum(row.marking_scheme.wrong), `${id}: stored marking_scheme is numeric`);
    assert.ok(row.name_hi && row.icon && row.color && row.subject, `${id}: card fields are filled`);
    assert.ok(row.icon.length <= 10 && row.color.length <= 20 && row.subject.length <= 50 && row.name_hi.length <= 100, `${id}: fits the exam_categories columns`);
  }
  assert.ok(ids.length >= 55, `expected the full catalogue, got ${ids.length}`);
});

test('nothing excluded is in the catalogue, and every excluded exam has a reason', () => {
  for (const x of EXCLUDED) { assert.ok(!(x.id in EXAMS), `${x.id} is excluded but present`); assert.ok(x.why.length > 20, `${x.id}: reason`); }
});

test('the eleven legacy ids are still here with their meaning', () => {
  assert.deepStrictEqual([...LEGACY_IDS].sort(), ['cat', 'cuet', 'gate', 'ibps', 'jee', 'jee_adv', 'nda', 'neet', 'rrb', 'ssc', 'upsc']);
  for (const id of LEGACY_IDS) assert.ok(EXAMS[id], `${id} missing`);
  // NDA: marking sits on the sections (a third of THAT question's marks); CUET: 50 questions x 3 papers at +5/-1.
  assert.deepStrictEqual(EXAMS.nda.sections.map(s => [s.name, s.count, s.marking.correct, s.marking.wrong]), [['Mathematics', 120, 2.5, -0.83], ['General Ability Test', 150, 4, -1.33]]);
  assert.strictEqual(EXAMS.nda.duration, 300);
  assert.deepStrictEqual(EXAMS.cuet.sections.map(s => s.count), [50, 50, 50]);
  assert.deepStrictEqual(EXAMS.cuet.marking, { correct: 5, wrong: -1 });
  assert.strictEqual(EXAMS.cuet.duration, 180);
  assert.strictEqual(EXAMS.upsc.sections[1].name, 'CSAT');
});

test('examName resolves catalogue exams (reminders, study notes, tutor) and never a prototype property', () => {
  assert.strictEqual(cat.examName('bitsat'), 'BITSAT');
  assert.strictEqual(cat.examName('cat'), 'CAT');
  for (const bad of ['constructor', 'toString', '__proto__', 'nope', undefined, null]) assert.strictEqual(cat.examName(bad), undefined, String(bad));
});

test('reminder emails name exams from the catalogue, then the olympiad series, and never a prototype property', () => {
  const { examNameOf } = require('../utils/notifyJobs');
  assert.strictEqual(examNameOf('bitsat'), 'BITSAT');
  assert.strictEqual(examNameOf('sof_imo'), require('../utils/olympiad').SERIES.sof_imo.name);
  for (const bad of ['constructor', 'toString', '__proto__', 'nope', undefined]) assert.strictEqual(examNameOf(bad), undefined, String(bad));
});

test('JEE Advanced is Paper 1 as 48 single-answer questions at flat +4/-1, and says how that differs from the real paper', () => {
  const e = EXAMS.jee_adv;
  assert.deepStrictEqual(e.sections.map(s => [s.name, s.count, s.marking]), [['Physics', 16, undefined], ['Chemistry', 16, undefined], ['Mathematics', 16, undefined]]);
  assert.strictEqual(totalQuestions(e), 48);
  assert.deepStrictEqual(e.marking, { correct: 4, wrong: -1 });
  assert.strictEqual(e.duration, 180);
  assert.strictEqual(marksOf(e), 192);
  assert.match(e.caveat, /192/); assert.match(e.caveat, /180/);
  assert.match(e.caveat, /numerical/i); assert.match(e.caveat, /no negative/i); assert.match(e.caveat, /partial/i); assert.match(e.caveat, /Paper 2/);
});

test('NDA is official on the strength of the UPSC notice (300 / 600 marks, 2.5 h each, one-third penalty) and says where counts come from', () => {
  const e = EXAMS.nda;
  assert.strictEqual(e.verified, 'official'); assert.ok(/^https:\/\/upsc\.gov\.in/.test(e.source)); assert.strictEqual(e.last_cycle, 2026);
  assert.strictEqual(marksOf(e), 120 * 2.5 + 150 * 4);                       // 300 + 600
  assert.match(e.caveat, /past papers/);
});

test('2026 research values on the legacy exams', () => {
  assert.strictEqual(totalQuestions(EXAMS.jee), 75);                      // 25 a subject, was 90
  assert.strictEqual(marksOf(EXAMS.jee), 300);
  assert.strictEqual(EXAMS.neet.duration, 180);                           // was 200
  assert.strictEqual(marksOf(EXAMS.neet), 720);
  assert.deepStrictEqual(EXAMS.rrb.sections.map(s => [s.name, s.count]), [['General Awareness', 40], ['Mathematics', 30], ['General Intelligence & Reasoning', 30]]);
  assert.strictEqual(totalQuestions(EXAMS.cat), 68);
  assert.ok(Math.abs(marksOf(EXAMS.ibps) - 100) < 0.5, 'IBPS PO prelims is 100 marks with fractional per-question marks');
  assert.strictEqual(marksOf(EXAMS.upsc), 400);                           // 100 x 2 + 80 x 2.5
  assert.ok(/15-minute/.test(EXAMS.ssc.caveat), 'SSC CGL says it has a sectional timer');
});

test('the migration SQL is the one the catalogue generates (run node scripts/gen-catalogue-sql.js if this fails)', () => {
  const { render, OUT } = require('../scripts/gen-catalogue-sql');
  assert.strictEqual(fs.readFileSync(OUT, 'utf8').replace(/\r\n/g, '\n'), render());
  const sql = render();
  assert.strictEqual((sql.match(/^  \('/gm) || []).length, Object.keys(EXAMS).length, 'one row per exam');
  assert.ok(!/ALTER TABLE/i.test(sql), 'data only, no schema change');
  const doc = require('../scripts/gen-catalogue-doc');
  assert.strictEqual(fs.readFileSync(doc.OUT, 'utf8').replace(/\r\n/g, '\n'), doc.render(), 'docs/exam-catalogue.md is stale: run node scripts/gen-catalogue-doc.js');
});

// ── /exams/categories and /exams/schedule against a stubbed exam_categories table ──────────────────────────────
const jwt = require('jsonwebtoken');
const express = require('express');
const modelsPath = require.resolve('../models');
const routePath = require.resolve('../routes/exams');
let findAll = async () => [];
const overrides = {
  ExamCategory: { findAll: (...a) => findAll(...a) },
  User: { findByPk: async () => ({ id: 'u1', tests_remaining: 5, plan_type: null }) },
  ScheduledExam: { create: async (r) => ({ id: 's1', ...r }) },
};
require.cache[modelsPath] = { id: modelsPath, filename: modelsPath, loaded: true, exports: new Proxy({}, { get: (_, k) => overrides[k] || {} }) };
const token = jwt.sign({ id: 'u1' }, process.env.JWT_SECRET);

// A fresh copy of the router per scenario: the listed-exams cache is module state.
const boot = async (impl) => {
  findAll = impl;
  delete require.cache[routePath];
  const app = express(); app.use(express.json()); app.use('/api/exams', require('../routes/exams'));
  const server = await new Promise(r => { const s = app.listen(0, () => r(s)); });
  const base = `http://127.0.0.1:${server.address().port}/api/exams`;
  return {
    categories: async () => (await fetch(`${base}/categories`)).json(),
    schedule: async (exam_category_id) => { const r = await fetch(`${base}/schedule`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify({ exam_category_id, difficulty: 'Easy' }) }); return { status: r.status, json: await r.json() }; },
    close: () => server.close(),
  };
};
const quiet = (fn) => async () => { const e = console.error; console.error = () => {}; try { await fn(); } finally { console.error = e; } };

test('categories: with exam_categories unreachable it fails open to the eleven legacy exams', quiet(async () => {
  const app = await boot(async () => { throw new Error('connect ETIMEDOUT'); });
  try {
    const { categories, groups } = await app.categories();
    assert.deepStrictEqual(categories.map(c => c.id).sort(), [...LEGACY_IDS].sort());
    for (const c of categories) { assert.ok(isNum(c.marking_scheme.correct) && isNum(c.marking_scheme.wrong), `${c.id}: numeric marking_scheme`); assert.ok(c.total_questions > 0 && c.duration_minutes > 0); }
    assert.ok(groups.length > 0 && groups.every(g => GROUPS.some(x => x.id === g.id) && categories.some(c => c.group === g.id)), 'groups only list headings that have an exam');
    assert.deepStrictEqual(groups.map(g => g.id), GROUPS.map(g => g.id).filter(id => groups.some(g => g.id === id)), 'groups keep the catalogue order');
  } finally { app.close(); }
}));

test('categories: the legacy list is offered even when the table is empty (code deployed before the SQL)', async () => {
  const app = await boot(async () => []);
  try {
    const { categories } = await app.categories();
    assert.deepStrictEqual(categories.map(c => c.id).sort(), [...LEGACY_IDS].sort());
    const nda = categories.find(c => c.id === 'nda');
    assert.deepStrictEqual(nda.sections.map(s => [s.name, s.count, s.marking.correct, s.marking.wrong]), [['Mathematics', 120, 2.5, -0.83], ['General Ability Test', 150, 4, -1.33]]);
    assert.strictEqual(nda.group, 'defence'); assert.strictEqual(nda.verified, 'official'); assert.ok('caveat' in nda);
  } finally { app.close(); }
});

test('categories: a new exam appears once its row exists and is active, with group, caveat and verified', async () => {
  const app = await boot(async () => [{ id: 'bitsat', is_active: 1 }, { id: 'kcet', is_active: true }, { id: 'wbjee', is_active: 0 }, { id: 'not_in_catalogue', is_active: 1 }]);
  try {
    const { categories, groups } = await app.categories();
    const ids = categories.map(c => c.id);
    assert.deepStrictEqual(ids.filter(i => !LEGACY_IDS.includes(i)).sort(), ['bitsat', 'kcet']);
    assert.ok(!ids.includes('wbjee'), 'is_active = 0 hides an exam');
    const kcet = categories.find(c => c.id === 'kcet');
    assert.strictEqual(kcet.group, 'engineering'); assert.strictEqual(kcet.verified, 'secondary'); assert.ok(kcet.caveat.includes(SECONDARY));
    assert.strictEqual(categories.find(c => c.id === 'bitsat').caveat, EXAMS.bitsat.caveat);
    assert.ok(groups.some(g => g.id === 'engineering' && g.label === 'Engineering'));
  } finally { app.close(); }
});

test('is_active = 0 hides a legacy exam too; a missing row does not; NULL counts as active', async () => {
  const app = await boot(async () => [{ id: 'jee', is_active: 0 }, { id: 'neet', is_active: false }, { id: 'ibps', is_active: '0' }, { id: 'bitsat', is_active: null }, { id: 'kcet', is_active: 1 }]);
  try {
    const { categories } = await app.categories();
    const ids = categories.map(c => c.id);
    for (const hidden of ['jee', 'neet', 'ibps']) assert.ok(!ids.includes(hidden), `${hidden} is switched off`);
    for (const legacyNoRow of ['jee_adv', 'upsc', 'ssc', 'gate', 'nda', 'rrb', 'cat', 'cuet']) assert.ok(ids.includes(legacyNoRow), `${legacyNoRow} has no row, so it is still offered`);
    assert.ok(ids.includes('bitsat'), 'NULL is_active (column default is 1) is active');
    assert.ok(ids.includes('kcet'));
    assert.strictEqual((await app.schedule('jee')).status, 400);
    assert.strictEqual((await app.schedule('neet')).json.error, 'Invalid exam category');
    assert.strictEqual((await app.schedule('cat')).status, 201);
    assert.strictEqual((await app.schedule('bitsat')).status, 201);
  } finally { app.close(); }
});

test('schedule: an unlisted catalogue exam is a 400, a listed or legacy one is accepted', async () => {
  const app = await boot(async () => [{ id: 'bitsat', is_active: 1 }]);
  try {
    assert.strictEqual((await app.schedule('bitsat')).status, 201);
    assert.strictEqual((await app.schedule('jee')).status, 201);
    const missing = await app.schedule('keam');                           // in the catalogue, no row yet
    assert.strictEqual(missing.status, 400); assert.strictEqual(missing.json.error, 'Invalid exam category');
    assert.strictEqual((await app.schedule('nope')).status, 400);
    assert.strictEqual((await app.schedule('constructor')).status, 400);
  } finally { app.close(); }
});

test('schedule: with exam_categories unreachable the legacy exams still schedule (no 500)', quiet(async () => {
  const app = await boot(async () => { throw new Error('connect ETIMEDOUT'); });
  try {
    assert.strictEqual((await app.schedule('neet')).status, 201);
    assert.strictEqual((await app.schedule('bitsat')).status, 400);
  } finally { app.close(); }
}));

test('a failed read keeps the last good list instead of dropping to the legacy eleven', quiet(async () => {
  const app = await boot(async () => [{ id: 'bitsat', is_active: 1 }]);
  const realNow = Date.now;
  try {
    assert.ok((await app.categories()).categories.some(c => c.id === 'bitsat'));
    findAll = async () => { throw new Error('cluster cold'); };
    Date.now = () => realNow() + 61 * 1000;                                // the 60s cache has expired
    assert.ok((await app.categories()).categories.some(c => c.id === 'bitsat'), 'bitsat is still offered');
  } finally { Date.now = realNow; app.close(); }
}));
