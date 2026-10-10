import test from 'node:test';
import assert from 'node:assert/strict';
import { confidenceReport, confidenceLine } from '../confidence.js';

const q = (marks = 4, negative = -1) => ({ marks, negative });
const row = (o) => ({ answered: true, isCorrect: false, marks: 4, ...o });

test('no tags, or rows that do not line up with the paper, give no report', () => {
  assert.equal(confidenceReport([row({ isCorrect: true })], [q()]), null);
  assert.equal(confidenceReport([row({ conf: 'g' })], [q(), q()]), null);
  assert.equal(confidenceReport(null, [q()]), null);
  assert.equal(confidenceReport([{ ...row({ conf: 'g' }), answered: false }], [q()]), null, 'a tag on an unanswered row is not counted');
  assert.equal(confidenceReport([row({ conf: 'z' })], [q()]), null, 'an unknown value is not a tag');
});

test('+4/-1: 4 of 10 tukka right = 16 earned, 6 lost, +10 net, break-even 20%', () => {
  const rows = Array.from({ length: 10 }, (_, i) => row({ conf: 'g', isCorrect: i < 4 }));
  const [t] = confidenceReport(rows, rows.map(() => q()));
  assert.deepEqual(t, { id: 'g', label: 'Tukka', attempted: 10, right: 4, earned: 16, lost: 6, net: 10, accuracy: 40, breakEven: 20 });
  assert.equal(confidenceLine(t), 'Your Tukka answers: 4 of 10 right. This exam needs 20% to break even, so tukka paid off by +10 marks on this paper.');
});

test('levels are separate and only levels with answers appear, in Pakka, 50-50, Tukka order', () => {
  const rows = [row({ conf: 'g' }), row({ conf: 'p', isCorrect: true }), row({ conf: 'p', isCorrect: true }), row({ isCorrect: true })];
  const r = confidenceReport(rows, rows.map(() => q()));
  assert.deepEqual(r.map(l => [l.id, l.attempted, l.right, l.net]), [['p', 2, 2, 8], ['g', 1, 0, -1]]);
});

test('a losing level says it cost marks; an even one says so; a tiny sample says it is a hint', () => {
  const lose = confidenceReport([row({ conf: 'g' }), row({ conf: 'g' })], [q(), q()])[0];
  assert.match(confidenceLine(lose), /^Your Tukka answers: 0 of 2 right\. This exam needs 20% to break even, so tukka cost you 2 marks on this paper\. Only 2 answers, so take it as a hint/);
  const even = confidenceReport([row({ conf: 'h', isCorrect: true, marks: 1 }), ...Array.from({ length: 4 }, () => row({ conf: 'h', marks: 1 }))], Array(5).fill(q(1, -0.25)))[0];
  assert.equal(even.net, 0); assert.match(confidenceLine(even), /so 50-50 came out even on this paper\.$/);
  assert.equal(confidenceLine({ ...lose, net: -1, attempted: 1, right: 0 }).includes('cost you 1 mark on'), true, 'singular');
});

test('no negative marking: break-even is null and the line says a guess costs nothing', () => {
  const [l] = confidenceReport([row({ conf: 'g', isCorrect: true, marks: 1 }), row({ conf: 'g', marks: 1 })], [q(1, 0), q(1, 0)]);
  assert.equal(l.breakEven, null); assert.equal(l.net, 1); assert.equal(l.lost, 0);
  assert.match(confidenceLine(l), /no negative marking, so a guess costs nothing/);
  const [m] = confidenceReport([row({ conf: 'g', marks: 1 })], [{ marks: 1 }]);   // negative missing altogether
  assert.equal(m.breakEven, null);
});

test('mixed marking (NDA: 2.5/-0.83 and 4/-1.33) weights the break-even by the questions actually tagged, no float noise', () => {
  const rows = [row({ conf: 'g', marks: 2.5, isCorrect: true }), row({ conf: 'g', marks: 4 }), row({ conf: 'g', marks: 4 })];
  const [l] = confidenceReport(rows, [q(2.5, -0.83), q(4, -1.33), q(4, -1.33)]);
  assert.equal(l.earned, 2.5); assert.equal(l.lost, 2.66); assert.equal(l.net, -0.16);
  assert.equal(l.breakEven, Math.round(((0.83 + 2 * 1.33) / (2.5 + 8 + 0.83 + 2 * 1.33)) * 100));
});

test('row marks win over the question, and a wrong tagged answer loses the question negative', () => {
  const [l] = confidenceReport([row({ conf: 'p', marks: 2 })], [q(4, -2)]);
  assert.equal(l.lost, 2); assert.equal(l.breakEven, 50);
});
