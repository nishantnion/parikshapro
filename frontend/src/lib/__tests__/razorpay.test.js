// Run: npm run test:unit --prefix frontend   (node --test, no extra dependency)
import test from 'node:test';
import assert from 'node:assert/strict';
import { checkoutOptions } from '../razorpay.js';

const base = { key: 'k', amount: 100, currency: 'INR', order_id: 'o', handler() {} };

test('web: the options object is returned as is', () => {
  assert.equal(checkoutOptions(base, false), base);
  assert.equal('webview_intent' in base, false);
});

test('native: only webview_intent is added, the input is not mutated', () => {
  const o = checkoutOptions(base, true);
  assert.deepEqual({ ...o, webview_intent: undefined }, { ...base, webview_intent: undefined });
  assert.equal(o.webview_intent, true);
  assert.equal(o.handler, base.handler);
  assert.equal('webview_intent' in base, false);
});
