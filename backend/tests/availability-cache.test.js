// The public availability read behind GET /exams/categories: concurrent cache misses share one query, and a failed read is remembered briefly.
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const f = require('./exam-fixture');
f.install(before, after);
const { M } = f;
const O = require('../utils/olympiad');

test('five concurrent misses run ONE grouped query; the result is then cached', async () => {
  O.clearAvailabilityCache();
  const real = M.QuestionBank.findAll; let n = 0;
  M.QuestionBank.findAll = async () => { n++; await new Promise(r => setTimeout(r, 30)); return []; };
  try {
    const out = await Promise.all([1, 2, 3, 4, 5].map(() => O.seriesAvailability('sof_imo')));
    assert.strictEqual(n, 1); assert.ok(out.every(v => v === out[0]));
    await O.seriesAvailability('sof_imo'); assert.strictEqual(n, 1);
  } finally { M.QuestionBank.findAll = real; O.clearAvailabilityCache(); }
});

test('a failed read is remembered for a few seconds instead of re-querying on every request', async () => {
  O.clearAvailabilityCache();
  const real = M.QuestionBank.findAll; let n = 0;
  M.QuestionBank.findAll = async () => { n++; throw new Error('db down'); };
  try {
    await assert.rejects(() => O.seriesAvailability('sof_imo'), /db down/);
    await assert.rejects(() => O.seriesAvailability('sof_imo'), /db down/);
    assert.strictEqual(n, 1);
  } finally { M.QuestionBank.findAll = real; O.clearAvailabilityCache(); }
});
