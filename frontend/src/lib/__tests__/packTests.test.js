import test from 'node:test';
import assert from 'node:assert/strict';
import { packExpired, testsLeft, paidActive, PACK_TESTS_NOTE, VALIDITY_NOTE, FREE_EXPIRY_NOTE, FREE_EXPIRY_SENTENCE } from '../../legal/facts.js';
import { planFeatures } from '../../legal/planFeatures.js';

const ago = (ms = 1000) => new Date(Date.now() - ms).toISOString();
const ahead = (ms = 60000) => new Date(Date.now() + ms).toISOString();

test('an ended pack shows 0 tests, never the stale balance', () => {
  assert.equal(testsLeft({ plan_type: 'monthly', plan_expiry: ago(), tests_remaining: 7 }), 0);
  assert.equal(packExpired({ plan_type: 'monthly', plan_expiry: ago(), tests_remaining: 7 }), true);
});

test('a running pack, a plan with no expiry and a free account show their balance', () => {
  assert.equal(testsLeft({ plan_type: 'monthly', plan_expiry: ahead(), tests_remaining: 7 }), 7);
  assert.equal(testsLeft({ plan_type: 'annual', plan_expiry: null, tests_remaining: 3 }), 3);
  assert.equal(testsLeft({ plan_type: 'free', plan_expiry: ago(), tests_remaining: 4 }), 4);
});

test('the instant of the expiry is already ended, and the two helpers agree', () => {
  const t = new Date().toISOString();
  const u = { plan_type: 'plus', plan_expiry: t, tests_remaining: 2 };
  assert.equal(packExpired(u), true); assert.equal(paidActive(u), false); assert.equal(testsLeft(u), 0);
});

test('bad input never throws or goes negative', () => {
  assert.equal(testsLeft(null), 0); assert.equal(testsLeft(undefined), 0); assert.equal(packExpired(null), false);
  assert.equal(testsLeft({ plan_type: 'free', tests_remaining: -2 }), 0);
  assert.equal(testsLeft({ plan_type: 'free', tests_remaining: 'x' }), 0);
  assert.equal(testsLeft({ plan_type: 'free' }), 0);
});

test('no copy still promises tests that never expire', () => {
  const bad = /do(es)? not expire|never expire|stops? expiring|permanent|no longer expires/i;
  const plan = { name: 'P', tests: 20, validity_days: 30, price: 59, tutor: false };
  const all = [PACK_TESTS_NOTE, VALIDITY_NOTE, FREE_EXPIRY_NOTE, FREE_EXPIRY_SENTENCE, ...planFeatures(plan).map(f => f.text)];
  for (const t of all) assert.doesNotMatch(t, bad, t);
  assert.match(PACK_TESTS_NOTE, /Tests left when the period ends expire/);
  assert.match(planFeatures(plan)[0].text, /^20 AI-generated mock tests, valid for 30 days$/);
});

import { planCta, PLAN_RANK, PLAN_ORDER } from '../../legal/facts.js';

test('plan buttons: while a pack runs every pack is buyable (same = renew, other = add); free = buy; closed purchases = nothing buyable', () => {
  for (const id of PLAN_ORDER) {
    assert.equal(planCta('free', id, true), 'buy');
    assert.equal(planCta('annual', id, true), id === 'annual' ? 'renew' : 'add', id);
    assert.equal(planCta('starter', id, true), id === 'starter' ? 'renew' : 'add', id);
    assert.equal(planCta('monthly', id, false), id === 'monthly' ? 'current' : 'soon', id);
    assert.equal(planCta('free', id, false), 'soon');
  }
});

test('PLAN_RANK follows the order the pricing screens use and puts free below and elite above every pack', () => {
  const ranks = PLAN_ORDER.map(id => PLAN_RANK[id]);
  assert.deepEqual(ranks, [...ranks].sort((a, b) => a - b)); assert.ok(PLAN_RANK.free < ranks[0]); assert.ok(PLAN_RANK.elite > ranks[ranks.length - 1]);
});

test('free-test copy: unused free tests end with the free period, and nothing says buying revives them', () => {
  for (const t of [FREE_EXPIRY_NOTE, FREE_EXPIRY_SENTENCE]) { assert.match(t, /[Uu]nused free tests (will )?end with (the free|that) period/, t); assert.doesNotMatch(t, /stops? expiring|no longer expires|permanent/i, t); }
});
