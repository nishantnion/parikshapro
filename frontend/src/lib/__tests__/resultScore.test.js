import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fmtMarks, resultFigures, shownPct } from '../resultScore.js';

test('fmtMarks keeps the sign and trims float noise', () => {
  assert.equal(fmtMarks(-0.96), '-0.96');
  assert.equal(fmtMarks(-0.9600000001), '-0.96');
  assert.equal(fmtMarks(12), '12');
  assert.equal(fmtMarks(0), '0');
  assert.equal(fmtMarks(-0.001), '0', 'never "-0"');
  assert.equal(fmtMarks(4.0), '4');
});
test('fmtMarks never prints NaN', () => {
  for (const v of [null, undefined, NaN, '', 'abc', Infinity]) assert.equal(fmtMarks(v), '0');
});
test('negative paper: the real signed marks and percentage, not the floored 0', () => {
  assert.deepEqual(resultFigures({ score: 0, percentage: 0, raw_score: -0.96, max_score: 15 }), { marks: -0.96, pct: -6, negative: true });
});
test('zero paper', () => {
  assert.deepEqual(resultFigures({ score: 0, percentage: 0, raw_score: 0, max_score: 60 }), { marks: 0, pct: 0, negative: false });
});
test('a tiny negative whose percentage rounds to -0 reads 0, not -0', () => {
  const f = resultFigures({ score: 0, percentage: 0, raw_score: -0.1, max_score: 60 });
  assert.ok(Object.is(f.pct, 0)); assert.equal(f.negative, true);
});
test('positive paper', () => {
  assert.deepEqual(resultFigures({ score: 38, percentage: 63, raw_score: 38, max_score: 60 }), { marks: 38, pct: 63, negative: false });
});
test('no raw_score (unaligned paper): falls back to the stored figures', () => {
  assert.deepEqual(resultFigures({ score: 20, percentage: 33.4, raw_score: null, max_score: 60 }), { marks: 20, pct: 33, negative: false });
});
test('list rows show the signed percentage, fall back to the stored one, never NaN', () => {
  assert.equal(shownPct({ percentage: 0, raw_percentage: -8 }), -8);
  assert.equal(shownPct({ percentage: 63.4, raw_percentage: 63 }), 63);
  assert.equal(shownPct({ percentage: 40, raw_percentage: null }), 40);
  assert.equal(shownPct({ percentage: 40 }), 40);
  assert.equal(shownPct({ raw_percentage: -0.2, percentage: 0 }) === 0, true);
  for (const v of [null, undefined, {}, { percentage: 'x' }]) assert.equal(shownPct(v), 0);
});
test('garbage and missing attempt do not produce NaN', () => {
  assert.deepEqual(resultFigures(null), { marks: 0, pct: 0, negative: false });
  assert.deepEqual(resultFigures({ score: null, percentage: undefined, raw_score: -3, max_score: 0 }), { marks: -3, pct: 0, negative: true });
});
