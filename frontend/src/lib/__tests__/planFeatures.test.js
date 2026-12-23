import test from 'node:test';
import assert from 'node:assert/strict';
import { planFeatures, freeFeatures } from '../../legal/planFeatures.js';

const plan = (o) => ({ name: 'Test Pack', tests: 20, validity_days: 30, price: 59, tutor: false, ...o });
const byId = (l, id) => l.find(f => f.id === id);

test('numbers and the tutor flag come from the plan, never from the helper', () => {
  const l = planFeatures(plan({ tests: 45, validity_days: 90, tutor: true }));
  assert.match(byId(l, 'tests').text, /^45 AI-generated mock tests/);
  assert.match(byId(l, 'levels').text, /90 days/);
  assert.deepEqual([byId(l, 'tutor').ok, byId(l, 'tutor').text], [true, 'AI Tutor included']);
  const n = planFeatures(plan({ tutor: false }));
  assert.deepEqual([byId(n, 'tutor').ok, byId(n, 'tutor').text], [false, 'AI Tutor not included']);
  assert.match(byId(planFeatures(plan({ validity_days: 365 })), 'levels').text, /1 year \(365 days\)/);
});

test('a plan card stays short and every line has an id, text and a boolean ok', () => {
  for (const l of [planFeatures(plan()), planFeatures(plan(), { olympiad: true }), freeFeatures(5), freeFeatures(5, { olympiad: true })]) {
    assert.ok(l.length <= 9, `at most 9 lines, got ${l.length}`);
    assert.equal(new Set(l.map(f => f.id)).size, l.length, 'ids are unique');
    for (const f of l) { assert.equal(typeof f.id, 'string'); assert.ok(f.text.length > 3); assert.equal(typeof f.ok, 'boolean'); }
  }
});

test('the olympiad line appears only when the flag is on', () => {
  assert.equal(byId(planFeatures(plan()), 'olympiad'), undefined);
  assert.equal(byId(planFeatures(plan(), { olympiad: false }), 'olympiad'), undefined);
  assert.equal(byId(planFeatures(plan(), { olympiad: true }), 'olympiad').ok, true);
  assert.equal(byId(freeFeatures(5), 'olympiad'), undefined);
  assert.ok(byId(freeFeatures(5, { olympiad: true }), 'olympiad'));
});

test('a plan with no usable numbers lists nothing instead of guessing', () => {
  assert.deepEqual(planFeatures(null), []);
  assert.deepEqual(planFeatures({}), []);
  assert.deepEqual(planFeatures({ tests: 5 }), []);
});

test('the free card is Easy only, says nothing it cannot back, and takes its test count from the caller', () => {
  const l = freeFeatures(7);
  assert.match(byId(l, 'tests').text, /^7 AI-generated mock tests/);
  assert.match(byId(l, 'levels').text, /^Easy papers/);
  assert.doesNotMatch(l.map(f => f.text).join(' | '), /Medium, Hard and Adaptive papers for/);
  assert.match(byId(freeFeatures(undefined), 'tests').text, /^5 /, 'falls back to facts.js');
  // payments are not live in this build: the card must not promise an end date that nothing enforces
  assert.match(byId(l, 'tests').text, /no end date for now/);
});

test('no line promises results or ranks', () => {
  const all = [...planFeatures(plan({ tutor: true }), { olympiad: true }), ...freeFeatures(5, { olympiad: true })].map(f => f.text).join(' | ');
  assert.doesNotMatch(all, /\b(rank|guarantee|selection|improve your score|unlimited)\b/i);
});
