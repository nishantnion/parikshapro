// Pure-logic tests for the olympiad series config, quality gate 1 and paper selection. No DB, no
// server, no LLM. The end-to-end flow (flag, draft never served, 409, answer key) is
// tests/olympiad.e2e.js, which needs the SQLite harness and is run by `npm run qa:olympiad`.
const { test } = require('node:test');
const assert = require('node:assert');
const o = require('../utils/olympiad');

const good = () => ({
  question: 'What is the sum of the first ten positive integers?',
  options: ['A) 45', 'B) 55', 'C) 50', 'D) 60'], correct: 'B',
  solution: 'The sum of 1 to n is n(n+1)/2, so for n = 10 it is 10 x 11 / 2 = 55.', topic: 'Sums',
});

test('SOF IMO class 7 is the real 50-question, 60-mark, 60-minute paper', () => {
  const p = o.patternFor('sof_imo', 7, 'level1');
  assert.strictEqual(p.total_questions, 50);
  assert.strictEqual(p.total_marks, 60);           // sum of marks, NOT 50 x 1: Achievers is 5 x 3
  assert.strictEqual(p.duration_minutes, 60);
  assert.deepStrictEqual(p.sections.map(s => s.count), [15, 20, 10, 5]);
});

test('classes and variants the series does not serve resolve to null', () => {
  assert.strictEqual(o.patternFor('sof_imo', 4, 'level1'), null);      // classes 2-5: a different product (design §4)
  assert.strictEqual(o.patternFor('sof_imo', 11, 'level1'), null);
  assert.strictEqual(o.patternFor('sof_imo', 7, 'level2'), null);      // level 2 pattern is UNVERIFIED in the design
  assert.strictEqual(o.patternFor('nsejs', 9, 'level1'), null);
});

test('the pattern handed to the client never carries prompt exemplars or answer material', () => {
  const p = o.patternFor('sof_imo', 8, 'level1');
  assert.ok(!JSON.stringify(p.sections).includes('exemplar'));
  assert.ok(!JSON.stringify(o.categoryEntries()).includes('exemplar'));
});

test('category entry keeps a numeric marking_scheme (the picker line reads it)', () => {
  for (const c of o.categoryEntries()) {
    assert.strictEqual(c.family, 'olympiad');
    assert.strictEqual(typeof c.marking_scheme.correct, 'number');
    assert.strictEqual(typeof c.marking_scheme.wrong, 'number');
    assert.ok(c.sections.every(s => typeof s.marking.correct === 'number'));
  }
});

test('every exemplar in the series config passes the structural gate', () => {
  for (const s of Object.values(o.SERIES)) for (const p of s.patterns) for (const d of p.sections) {
    const v = o.validateQuestion({ ...d.exemplar, topic: 'x' });
    assert.ok(v.q, `${d.name}: ${v.reason}`);
  }
});

test('gate 1 accepts a good question and normalises option prefixes', () => {
  const v = o.validateQuestion({ ...good(), options: ['45', '55', '50', '60'] });
  assert.deepStrictEqual(v.q.options, ['A) 45', 'B) 55', 'C) 50', 'D) 60']);
});

test('gate 1 rejects what the design says to reject', () => {
  const bad = (patch) => o.validateQuestion({ ...good(), ...patch }).reason;
  assert.ok(bad({ options: ['A) 1', 'B) 2', 'C) 3'] }));                       // not 4 options
  assert.ok(bad({ options: ['A) 1', 'B) 1', 'C) 3', 'D) 4'] }));               // duplicate option text
  assert.ok(bad({ options: ['A) 1', '2', 'C) 3', 'D) 4'] }));                  // mixed prefixes
  assert.ok(bad({ correct: 'E' }));
  assert.ok(bad({ correct: undefined }));
  assert.ok(bad({ solution: 'Too short.' }));                                  // under 40 chars
  assert.ok(bad({ question: 'Evaluate $x^{2 + 3 for x = 2, carefully now.' })); // unbalanced brace
  assert.ok(bad({ question: 'In the figure below, find the marked angle in degrees.' }));  // text-only platform
});

test('content_hash ignores case and surrounding whitespace, so a rerun cannot double-insert', () => {
  assert.strictEqual(o.contentHash('  What IS 2+2? '), o.contentHash('what is 2+2?'));
  assert.notStrictEqual(o.contentHash('what is 2+2?'), o.contentHash('what is 2+3?'));
});

const cands = Array.from({ length: 30 }, (_, i) => ({ id: `q${i}`, topic: i % 5 === 0 ? 'Geometry' : 'Number' }));

test('selection is deterministic for a given seed and differs across seeds', () => {
  const a = o.pickQuestions(cands, 10, { seed: 'exam-1' }).map(c => c.id);
  const b = o.pickQuestions(cands, 10, { seed: 'exam-1' }).map(c => c.id);
  const c = o.pickQuestions(cands, 10, { seed: 'exam-2' }).map(c => c.id);
  assert.deepStrictEqual(a, b);
  assert.notDeepStrictEqual(a, c);
  assert.strictEqual(new Set(a).size, 10);
});

test('selection avoids questions the student has seen while the bank allows', () => {
  const seen = new Set(cands.slice(0, 20).map(c => c.id));
  const picked = o.pickQuestions(cands, 10, { seed: 's', seen }).map(c => c.id);
  assert.ok(picked.every(id => !seen.has(id)), 'all 10 should come from the 10 unseen');
  // when unseen runs out it tops up with seen ones rather than returning a short paper
  const topped = o.pickQuestions(cands, 15, { seed: 's', seen }).map(c => c.id);
  assert.strictEqual(topped.length, 15);
  assert.strictEqual(topped.filter(id => !seen.has(id)).length, 10);
});

test('weak topics are preferred among unseen questions', () => {
  const picked = o.pickQuestions(cands, 6, { seed: 's', weak: new Set(['Geometry']) });
  assert.strictEqual(picked.filter(c => c.topic === 'Geometry').length, 6);    // 6 geometry questions exist
});

test('selection returns fewer than asked when the bank is short (the caller turns that into a 409)', () => {
  assert.strictEqual(o.pickQuestions(cands.slice(0, 4), 10, { seed: 's' }).length, 4);
});
