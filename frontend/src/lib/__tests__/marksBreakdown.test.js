import test from 'node:test';
import assert from 'node:assert/strict';
import { marksBreakdown, guessRule } from '../marksBreakdown.js';

const q = (marks = 4, negative = -1) => ({ marks, negative });
const right = { answered: true, isCorrect: true }, wrong = { answered: true, isCorrect: false }, skip = { answered: false, isCorrect: false };

test('+4/-1, 15 questions: 6 right, 5 wrong, 4 skipped -> 60 max, -16 not attempted, -20 wrong, -5 penalty, 19 score', () => {
  const rows = [...Array(6).fill(right), ...Array(5).fill(wrong), ...Array(4).fill(skip)];
  const b = marksBreakdown(rows, rows.map(() => q()), { maxScore: 60, rawScore: 19 });
  assert.deepEqual(b, { max: 60, notAttempted: 16, wrongLost: 20, penalty: 5, score: 19, right: 6, wrong: 5, skipped: 4, wrongCost: 25, hasNegative: true });
  assert.equal(b.max - b.notAttempted - b.wrongLost - b.penalty, b.score);
});

test('a paper that came to less than zero keeps its true (negative) marks; the caller decides how to show the floor', () => {
  const rows = [wrong, wrong, wrong, wrong];
  const b = marksBreakdown(rows, rows.map(() => q()), { maxScore: 16, rawScore: -4 });
  assert.equal(b.score, -4); assert.equal(b.penalty, 4); assert.equal(b.wrongLost, 16);
});

test('no negative marking: penalty 0 and hasNegative false', () => {
  const rows = [right, wrong, skip];
  const b = marksBreakdown(rows, rows.map(() => q(2, 0)), { maxScore: 6, rawScore: 2 });
  assert.equal(b.penalty, 0); assert.equal(b.hasNegative, false); assert.equal(b.wrongLost, 2); assert.equal(b.wrongCost, 2);
  assert.equal(marksBreakdown(rows, rows.map(() => ({ marks: 2 })))?.hasNegative, false, 'a missing negative field is no negative marking');
});

test('mixed per-section marking adds up without float noise (2.5/-0.83 and 4/-1.33)', () => {
  const qs = [q(2.5, -0.83), q(2.5, -0.83), q(4, -1.33), q(4, -1.33)];
  const b = marksBreakdown([right, wrong, wrong, skip], qs, { maxScore: 13, rawScore: 2.5 - 0.83 - 1.33 });
  assert.equal(b.penalty, 2.16); assert.equal(b.score, 0.34); assert.equal(b.notAttempted, 4); assert.equal(b.wrongLost, 6.5);
});

test('anything that does not add up gives null (the block is hidden, not wrong)', () => {
  const qs = [q(), q()];
  assert.equal(marksBreakdown([right, wrong], [{ negative: -1 }, q()]), null, 'marks missing');
  assert.equal(marksBreakdown([right], qs), null, 'rows and paper do not line up');
  assert.equal(marksBreakdown([], []), null);
  assert.equal(marksBreakdown(null, qs), null);
  assert.equal(marksBreakdown([right, wrong], qs, { maxScore: 9 }), null, 'stored max disagrees');
  assert.equal(marksBreakdown([right, wrong], qs, { rawScore: 7 }), null, 'stored score disagrees (3 expected)');
  assert.ok(marksBreakdown([right, wrong], qs, { maxScore: 8, rawScore: 3 }));
});

test('guessRule: x/(m+x) from the paper own marking, whole percent', () => {
  const sec = (name, ...qs) => ({ name, questions: qs });
  assert.equal(guessRule([sec('P', q(4, -1), q(4, -1)), sec('C', q(4, -1))]), 'Break-even accuracy for a guess in this exam is 20%: guess only if you are more sure than that.');
  assert.match(guessRule([sec('GS', q(2, -0.67))]), /is 25%:/);
  assert.match(guessRule([sec('Q', q(1, -0.25))]), /is 20%:/);
  assert.match(guessRule([sec('Q', q(3, -1))]), /is 25%:/);
});

test('guessRule: no negative marking says attempt everything; missing marks says nothing', () => {
  assert.equal(guessRule([{ name: 'A', questions: [q(1, 0), q(1, 0)] }]), 'This exam has no negative marking: attempt every question.');
  assert.equal(guessRule([{ name: 'A', questions: [{ marks: 1 }] }]), 'This exam has no negative marking: attempt every question.');
  assert.equal(guessRule([{ name: 'A', questions: [{ negative: -1 }] }]), null);
  assert.equal(guessRule([]), null); assert.equal(guessRule(undefined), null);
});

test('guessRule: sections with different schemes get one clause each, never a blended number', () => {
  const r = guessRule([{ name: 'Mathematics', questions: [q(2.5, -0.83)] }, { name: 'General Ability Test', questions: [q(4, -1.33)] }, { name: 'Viva', questions: [q(1, 0)] }]);
  assert.equal(r, 'Break-even accuracy for a guess depends on the section: Mathematics 25%, General Ability Test 25%, Viva no penalty. Guess only if you are more sure than the break-even.');
});

test('guessRule: every section penalty-free but with different marks (MHT CET 1/0 and 2/0) is still "attempt every question", never a break-even', () => {
  const r = guessRule([{ name: 'Physics and Chemistry', questions: [q(1, 0), q(1, 0)] }, { name: 'Mathematics', questions: [q(2, 0)] }]);
  assert.equal(r, 'This exam has no negative marking: attempt every question.');
  assert.doesNotMatch(r, /[Bb]reak-even/);
});

test('guessRule: one penalty-free section next to a penalised one still names each section', () => {
  assert.match(guessRule([{ name: 'A', questions: [q(1, 0)] }, { name: 'B', questions: [q(3, -1)] }]), /A no penalty, B 25%/);
});
