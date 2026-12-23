import { test } from 'node:test';
import assert from 'node:assert/strict';
import { receiptRows, receiptText, gstLabel } from '../receipt.js';

const base = { number: 'PP-1-ABC123', date: '2026-11-05T03:36:00Z', user: { name: 'Asha' }, description: 'Starter Pack', amount: 100, gst: 0, total: 100, payment_id: 'pay_X1' };
const v = (rows, k) => rows.find(r => r.k === k)?.v;

test('receipt date is IST with the year', () => {
  assert.match(v(receiptRows(base), 'Date'), /5 Nov 2026.*9:06 am IST/i);
});
test('no GST line when no GST was charged; plain "Payment receipt"', () => {
  const rows = receiptRows(base);
  assert.equal(rows.some(r => r.k === 'GST'), false);
  assert.equal(v(rows, 'Total paid'), '₹100');
  assert.equal(gstLabel(base), 'Payment receipt');
});
test('GST line and the pre-tax amount appear only when GST was charged', () => {
  const inv = { ...base, gst: 18, total: 118 };
  const rows = receiptRows(inv);
  assert.equal(v(rows, 'GST'), '₹18');
  assert.equal(v(rows, 'Amount before GST'), '₹100');
  assert.equal(v(rows, 'Total paid'), '₹118');
  assert.equal(gstLabel(inv), 'Tax invoice');
});
test('missing fields are left out, never printed as undefined', () => {
  const t = receiptText({ number: 'PP-2', amount: 50 });
  assert.doesNotMatch(t, /undefined|null|NaN/);
  assert.match(t, /Nion Group/);
  assert.match(t, /support@/);
});
