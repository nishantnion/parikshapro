import test from 'node:test';
import assert from 'node:assert/strict';
import { confidenceReport, confidenceLine, pickAnswer } from '../confidence.js';

const q = (marks = 4, negative = -1) => ({ marks, negative });
const row = (o) => ({ answered: true, isCorrect: false, marks: 4, ...o });

test('no tags, or rows that do not line up with the paper, give no report', () => {
  assert.equal(confidenceReport([row({ isCorrect: true })], [q()]), null);
  assert.equal(confidenceReport([row({ conf: 'g' })], [q(), q()]), null);
  assert.equal(confidenceReport(null, [q()]), null);
  assert.equal(confidenceReport([{ ...row({ conf: 'g' }), answered: false }], [q()]), null, 'a tag on an unanswered row is not counted');
  assert.equal(confidenceReport([row({ conf: 'z' })], [q()]), null, 'an unknown value is not a tag');
});

test('+4/-1: 4 of 10 guess right = 16 earned, 6 lost, +10 net, break-even 20%', () => {
  const rows = Array.from({ length: 10 }, (_, i) => row({ conf: 'g', isCorrect: i < 4 }));
  const [t] = confidenceReport(rows, rows.map(() => q()));
  assert.deepEqual(t, { id: 'g', label: 'Guess', attempted: 10, right: 4, earned: 16, lost: 6, net: 10, accuracy: 40, breakEven: 20, groups: [{ sections: [], m: 4, x: 1, attempted: 10, right: 4, breakEven: 20 }], allNoNeg: false });
  assert.equal(confidenceLine(t), 'Your Guess answers: 4 of 10 right. This exam needs 20% to break even, so your guess answers paid off by +10 marks on this paper.');
});

test('levels are separate and only levels with answers appear, in Sure, 50-50, Guess order', () => {
  const rows = [row({ conf: 'g' }), row({ conf: 'p', isCorrect: true }), row({ conf: 'p', isCorrect: true }), row({ isCorrect: true })];
  const r = confidenceReport(rows, rows.map(() => q()));
  assert.deepEqual(r.map(l => [l.id, l.attempted, l.right, l.net]), [['p', 2, 2, 8], ['g', 1, 0, -1]]);
});

test('a losing level says it cost marks; an even one says so; a tiny sample says it is a hint', () => {
  const lose = confidenceReport([row({ conf: 'g' }), row({ conf: 'g' })], [q(), q()])[0];
  assert.match(confidenceLine(lose), /^Your Guess answers: 0 of 2 right\. This exam needs 20% to break even, so your guess answers cost you 2 marks on this paper\. Only 2 answers, so take it as a hint/);
  const even = confidenceReport([row({ conf: 'h', isCorrect: true, marks: 1 }), ...Array.from({ length: 4 }, () => row({ conf: 'h', marks: 1 }))], Array(5).fill(q(1, -0.25)))[0];
  assert.equal(even.net, 0); assert.match(confidenceLine(even), /so your 50-50 answers came out even on this paper\.$/);
  assert.equal(confidenceLine({ ...lose, net: -1, attempted: 1, right: 0 }).includes('cost you 1 mark on'), true, 'singular');
});

test('a paper with no negative marking anywhere: break-even is null and the line may call the exam penalty-free', () => {
  const [l] = confidenceReport([row({ conf: 'g', isCorrect: true, marks: 1 }), row({ conf: 'g', marks: 1 })], [q(1, 0), q(1, 0)]);
  assert.equal(l.breakEven, null); assert.equal(l.net, 1); assert.equal(l.lost, 0); assert.equal(l.allNoNeg, true);
  assert.match(confidenceLine(l), /This exam has no negative marking, so a guess costs nothing here/);
  const [m] = confidenceReport([row({ conf: 'g', marks: 1 })], [{ marks: 1 }]);   // negative missing altogether
  assert.equal(m.breakEven, null);
});

const sec = (name, o) => row({ conf: 'g', section: name, ...o });

test('SSC MTS: Session I is 3/0 and Session II is 3/-1. One level spanning both is never called penalty-free and gets no single break-even', () => {
  const rows = [sec('Session I', { marks: 3, isCorrect: true }), sec('Session I', { marks: 3 }), sec('Session II', { marks: 3, isCorrect: true }), sec('Session II', { marks: 3 }), sec('Session II', { marks: 3 })];
  const [l] = confidenceReport(rows, [q(3, 0), q(3, 0), q(3, -1), q(3, -1), q(3, -1)]);
  assert.equal(l.allNoNeg, false); assert.equal(l.breakEven, null);
  assert.deepEqual(l.groups.map(g => [g.sections, g.breakEven, g.attempted, g.right]), [[['Session I'], null, 2, 1], [['Session II'], 25, 3, 1]]);
  assert.equal(l.earned, 6); assert.equal(l.lost, 2); assert.equal(l.net, 4);
  const t = confidenceLine(l);
  assert.doesNotMatch(t, /This exam has no negative marking/);
  assert.match(t, /Session I: no negative marking, guessing cost nothing there \(1 of 2 right\); Session II: needs 25% to break even \(1 of 3 right\)/);
  assert.match(t, /Overall your guess answers paid off by \+4 marks on this paper/);
});

test('only the penalty-free part of a mixed paper tagged: "these questions", not "this exam"', () => {
  const rows = [sec('Session I', { marks: 3, isCorrect: true }), sec('Session I', { marks: 3 }), { answered: false, marks: 3 }];
  const [m] = confidenceReport(rows, [q(3, 0), q(3, 0), q(3, -1)]);
  assert.equal(m.allNoNeg, false);
  assert.match(confidenceLine(m), /These questions had no negative marking, so guessing cost nothing there\./);
  assert.doesNotMatch(confidenceLine(m), /This exam/);
});

test('long section names collapse to the part before the colon, so a clause stays short', () => {
  const rows = [sec('Session-I: Numerical Ability', { marks: 3, isCorrect: true }), sec('Session-I: Reasoning', { marks: 3 }), sec('Session-II: General Awareness', { marks: 3 })];
  const [l] = confidenceReport(rows, [q(3, 0), q(3, 0), q(3, -1)]);
  assert.deepEqual(l.groups.map(g => g.sections), [['Session-I'], ['Session-II']]);
});

test('CAT: MCQ is +3/-1 and TITA is +3/0, so a level that has both gets one clause each', () => {
  const rows = [sec('VARC', { marks: 3, isCorrect: true }), sec('VARC', { marks: 3 }), sec('QA (TITA)', { marks: 3 }), sec('QA (TITA)', { marks: 3, isCorrect: true })];
  const [l] = confidenceReport(rows, [q(3, -1), q(3, -1), q(3, 0), q(3, 0)]);
  assert.equal(l.breakEven, null); assert.equal(l.allNoNeg, false);
  assert.match(confidenceLine(l), /VARC: needs 25% to break even \(1 of 2 right\); QA \(TITA\): no negative marking, guessing cost nothing there \(1 of 2 right\)/);
});

test('mixed marking with penalties everywhere (NDA: 2.5/-0.83 and 4/-1.33): one clause per section, never a blended break-even, no float noise', () => {
  const rows = [sec('Mathematics', { marks: 2.5, isCorrect: true }), sec('General Ability Test', { marks: 4 }), sec('General Ability Test', { marks: 4 })];
  const [l] = confidenceReport(rows, [q(2.5, -0.83), q(4, -1.33), q(4, -1.33)]);
  assert.equal(l.earned, 2.5); assert.equal(l.lost, 2.66); assert.equal(l.net, -0.16); assert.equal(l.breakEven, null);
  assert.deepEqual(l.groups.map(g => g.breakEven), [25, 25]);
  assert.match(confidenceLine(l), /Mathematics: needs 25% to break even \(1 of 1 right\); General Ability Test: needs 25% to break even \(0 of 2 right\)\. Overall your guess answers cost you 0\.16 marks/);
});

test('row marks win over the question, and a wrong tagged answer loses the question negative', () => {
  const [l] = confidenceReport([row({ conf: 'p', marks: 2 })], [q(4, -2)]);
  assert.equal(l.lost, 2); assert.equal(l.breakEven, 50);
});

test('a tag belongs to its answer: picking a different option clears it, picking the same one keeps it', () => {
  const a = { '0-0': 'A', '0-1': 'B' }, c = { '0-0': 'g', '0-1': 'p' };
  const same = pickAnswer(a, c, '0-0', 'A');
  assert.deepEqual(same.confidence, c); assert.deepEqual(same.answers, a);
  const diff = pickAnswer(a, c, '0-0', 'C');
  assert.deepEqual(diff.answers, { '0-0': 'C', '0-1': 'B' }); assert.deepEqual(diff.confidence, { '0-1': 'p' }, 'only that question tag went');
  const fresh = pickAnswer({}, {}, '1-2', 'D');
  assert.deepEqual(fresh, { answers: { '1-2': 'D' }, confidence: {} });
  assert.deepEqual(c, { '0-0': 'g', '0-1': 'p' }, 'inputs are not mutated');
});
