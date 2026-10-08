// Razorpay webhook / verify money paths against the SQLite harness: one payment activates exactly once,
// and a payment that lands on a deleted account credits nothing and leaves a refund marker.
// Mock orders (no Razorpay keys) plus a webhook secret we sign with. Fake @example.test users only.
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'payments-webhook-'));
process.env.QA_SQLITE_FILE = path.join(scratch, 'qa.sqlite');
process.env.JWT_SECRET = 'x'; process.env.JWT_REFRESH_SECRET = 'y';
process.env.BCRYPT_ROUNDS = '4'; process.env.EMAIL_USER = ''; process.env.EMAIL_PASS = '';
process.env.ALLOW_MOCK_PAYMENTS = 'true'; process.env.RAZORPAY_WEBHOOK_SECRET = 'whsec-test';
delete process.env.RAZORPAY_KEY_ID; delete process.env.RAZORPAY_KEY_SECRET;
require('./sqlite-db.js');
const M = require('../models');
const express = require('express');
// Routes destructure sendMail at require time, so it is replaced before any route loads.
const mailed = [];
require('../utils/email').sendMail = async ({ subject }) => { mailed.push(subject); return { sent: false, reason: 'test' }; };

let server, base, n = 0;
const call = async (method, url, { token, body } = {}) => {
  const r = await fetch(base + url, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text(); let json = null; try { json = JSON.parse(text); } catch {}
  return { status: r.status, json, text };
};
const signup = async () => {
  n++;
  const r = await call('POST', '/auth/register', { body: { name: 'Pay Tester', email: `payer${n}@example.test`, password: 'pay-pass-123' } });
  assert.strictEqual(r.status, 201, r.text);
  return { id: r.json.user.id, password: 'pay-pass-123', access: r.json.tokens.access };
};
const order = async (u) => { const r = await call('POST', '/payments/create-order', { token: u.access, body: { type: 'plan_purchase', plan_id: 'monthly' } }); assert.strictEqual(r.status, 200, r.text); return r.json; };
const hook = async (event, orderId, paymentId = 'pay_' + crypto.randomUUID().slice(0, 8)) => {
  const raw = JSON.stringify({ event, payload: { payment: { entity: { id: paymentId, order_id: orderId } } } });
  const sig = crypto.createHmac('sha256', process.env.RAZORPAY_WEBHOOK_SECRET).update(raw).digest('hex');
  const r = await fetch(`${base}/payments/webhook`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-razorpay-signature': sig }, body: raw });
  return { status: r.status, text: await r.text() };
};
const subs = (uid) => M.Subscription.count({ where: { user_id: uid } });

before(async () => {
  await M.sequelize.sync();
  const app = express();
  app.use('/api/payments/webhook', express.raw({ type: 'application/json' })); // as server.js: signed raw bytes
  app.use(express.json());
  app.use('/api/auth', require('../routes/auth'));
  app.use('/api/payments', require('../routes/payments'));
  app.use('/api/user', require('../routes/account'));
  app.use('/api/admin', require('../routes/misc').adminRouter);
  server = await new Promise(r => { const s = app.listen(0, () => r(s)); });
  base = `http://127.0.0.1:${server.address().port}/api`;
});
after(async () => { server.close(); await M.sequelize.close(); try { fs.rmSync(scratch, { recursive: true, force: true }); } catch {} });

test('a late payment.failed cannot flip a captured order back: order.paid replay and /verify replay activate nothing more', async () => {
  const u = await signup();
  const o = await order(u);
  assert.strictEqual((await hook('payment.captured', o.order_id, 'pay_OK1')).status, 200);
  assert.strictEqual(await subs(u.id), 1);
  assert.strictEqual((await hook('payment.failed', o.order_id, 'pay_FAILED_EARLIER')).status, 200);
  assert.strictEqual((await M.Transaction.findByPk(o.transaction_id)).status, 'success', 'stays success');
  assert.strictEqual((await hook('order.paid', o.order_id, 'pay_OK1')).status, 200);
  const v = await call('POST', '/payments/verify', { token: u.access, body: { transaction_id: o.transaction_id, razorpay_order_id: o.order_id, razorpay_payment_id: 'pay_OK1' } });
  assert.strictEqual(v.status, 200, v.text);
  assert.strictEqual(await subs(u.id), 1, 'activated exactly once');
  assert.strictEqual((await M.User.findByPk(u.id)).tests_remaining, 5 + 20);
});

test('a live user whose first attempt failed and whose retry was captured is activated exactly once', async () => {
  const u = await signup();
  const o = await order(u);
  await hook('payment.failed', o.order_id, 'pay_DECLINED');
  assert.strictEqual((await M.Transaction.findByPk(o.transaction_id)).status, 'failed');
  assert.strictEqual((await hook('payment.captured', o.order_id, 'pay_RETRY')).status, 200);
  assert.strictEqual((await hook('payment.captured', o.order_id, 'pay_RETRY')).status, 200);
  const tx = await M.Transaction.findByPk(o.transaction_id);
  assert.strictEqual(tx.status, 'success');
  assert.strictEqual(tx.razorpay_payment_id, 'pay_RETRY');
  assert.strictEqual(await subs(u.id), 1);
});

test('a bad-signature /verify racing a good one cannot flip success back: one activation over 30 rounds', async () => {
  // Real signature checking for this test: mock mode off, a key secret to sign with. No key id, so no
  // Razorpay API call is ever made (the invoice step returns null).
  const realMock = process.env.ALLOW_MOCK_PAYMENTS;
  process.env.ALLOW_MOCK_PAYMENTS = 'false'; process.env.RAZORPAY_KEY_SECRET = 'rzp-secret-test';
  try {
    for (let i = 0; i < 30; i++) {
      const u = await signup();
      const orderId = `order_race_${i}`, payId = `pay_race_${i}`;
      const tx = await M.Transaction.create({ user_id: u.id, razorpay_order_id: orderId, amount: 49, amount_with_gst: 49, type: 'plan_purchase', status: 'pending', metadata: { plan_id: 'monthly', plan_tests: 20, plan_validity_days: 30, plan_price: 59, plan_name: 'Monthly Pro' }, invoice_number: `PP-R${i}` });
      const good = crypto.createHmac('sha256', 'rzp-secret-test').update(`${orderId}|${payId}`).digest('hex');
      const body = (sig) => ({ transaction_id: tx.id, razorpay_order_id: orderId, razorpay_payment_id: payId, razorpay_signature: sig });
      await Promise.all([call('POST', '/payments/verify', { token: u.access, body: body(good) }), call('POST', '/payments/verify', { token: u.access, body: body('0'.repeat(64)) })]);
      await call('POST', '/payments/verify', { token: u.access, body: body(good) }); // the client's retry
      assert.strictEqual(await subs(u.id), 1, `round ${i}: activated exactly once`);
      assert.strictEqual((await M.Transaction.findByPk(tx.id)).status, 'success', `round ${i}`);
      assert.strictEqual((await M.User.findByPk(u.id)).tests_remaining, 5 + 20, `round ${i}`);
    }
  } finally { process.env.ALLOW_MOCK_PAYMENTS = realMock; delete process.env.RAZORPAY_KEY_SECRET; }
});

test('a NULL test balance is credited, not left NULL', async () => {
  const u = await signup();
  const o = await order(u);
  await M.User.update({ tests_remaining: null }, { where: { id: u.id } });
  assert.strictEqual((await hook('payment.captured', o.order_id, 'pay_NULLBAL')).status, 200);
  assert.strictEqual((await M.User.findByPk(u.id)).tests_remaining, 20);
});

test('a refunded transaction is never re-claimed by a replayed capture', async () => {
  const u = await signup();
  const o = await order(u);
  await hook('payment.captured', o.order_id, 'pay_THEN_REFUNDED');
  await M.Transaction.update({ status: 'refunded' }, { where: { id: o.transaction_id } });
  assert.strictEqual((await hook('payment.captured', o.order_id, 'pay_THEN_REFUNDED')).status, 200);
  assert.strictEqual((await M.Transaction.findByPk(o.transaction_id)).status, 'refunded');
  assert.strictEqual(await subs(u.id), 1);
});

// ── paid after deletion ──────────────────────────────────────────────────────
const meta = (tx) => (typeof tx.metadata === 'string' ? JSON.parse(tx.metadata) : tx.metadata) || {};
const del = (u) => call('DELETE', '/user/account', { token: u.access, body: { password: u.password } });
// Runs DELETE /user/account at the moment the plan credit is about to be written: after the caller
// loaded the (live) user and claimed the transaction. A read-then-credit guard passes here and credits.
const deleteMidCredit = (u) => {
  const real = M.User.update; let fired = false;
  M.User.update = async function (values, opts) {
    if (!fired && values && 'plan_type' in values && 'tests_remaining' in values) {
      fired = true; M.User.update = real;
      const r = await del(u); assert.strictEqual(r.status, 200, r.text);
    }
    return real.call(this, values, opts);
  };
  return () => { M.User.update = real; };
};
const quiet = async (fn) => { const lines = []; const real = console.error; console.error = (...a) => lines.push(a.join(' ')); try { await fn(); } finally { console.error = real; } return lines; };
const assertRefundDue = async (txId, uid, lines) => {
  const tx = await M.Transaction.findByPk(txId);
  assert.strictEqual(tx.status, 'success', 'the money was captured');
  assert.strictEqual(meta(tx).refund_due, true);
  assert.ok(!Number.isNaN(Date.parse(meta(tx).refund_due_at)));
  assert.strictEqual(await subs(uid), 0);
  const u = await M.User.findByPk(uid);
  assert.strictEqual(u.plan_type, 'free'); assert.strictEqual(u.tests_remaining, 0);
  const line = lines.find(l => l.includes('[payments] payment for deleted account'));
  assert.ok(line && line.includes(txId) && line.includes('needs manual refund') && !line.includes('@'), JSON.stringify(lines));
};

test('a deletion that commits in the middle of activation (webhook) credits nothing, sends no receipt, leaves the refund marker', async () => {
  const u = await signup();
  const o = await order(u);
  const before1 = mailed.length;
  const restore = deleteMidCredit(u);
  let h; const lines = await quiet(async () => { h = await hook('payment.captured', o.order_id, 'pay_RACE_HOOK'); });
  restore();
  assert.strictEqual(h.status, 200, h.text);
  await assertRefundDue(o.transaction_id, u.id, lines);
  assert.deepStrictEqual(mailed.slice(before1).filter(s => /payment|invoice/i.test(s)), [], 'no receipt');
  assert.strictEqual(await M.Notification.count({ where: { user_id: u.id } }), 0);
});

test('/verify racing a deletion: same outcome, and the client is told it will be refunded', async () => {
  const u = await signup();
  const o = await order(u);
  const restore = deleteMidCredit(u);
  let v; const lines = await quiet(async () => { v = await call('POST', '/payments/verify', { token: u.access, body: { transaction_id: o.transaction_id, razorpay_order_id: o.order_id, razorpay_payment_id: 'pay_RACE_VERIFY' } }); });
  restore();
  assert.strictEqual(v.status, 200, v.text);
  assert.match(v.json.message, /refunded/);
  await assertRefundDue(o.transaction_id, u.id, lines);
});

test('contest entry: a capture for a deleted account enrols nobody and leaves the refund marker; a live one enrols once', async () => {
  const contest = await M.Contest.create({ title: 'Weekly' });
  const gone = await signup();
  const t1 = await M.Transaction.create({ user_id: gone.id, razorpay_order_id: 'order_contest_gone', amount: 11, amount_with_gst: 11, type: 'contest_enrollment', status: 'pending', metadata: { contest_id: contest.id } });
  assert.strictEqual((await del(gone)).status, 200);
  assert.strictEqual((await M.Transaction.findByPk(t1.id)).status, 'failed');
  const lines = await quiet(async () => { assert.strictEqual((await hook('payment.captured', 'order_contest_gone', 'pay_C1')).status, 200); });
  assert.strictEqual(await M.ContestEnrollment.count({ where: { user_id: gone.id } }), 0);
  const tx1 = await M.Transaction.findByPk(t1.id);
  assert.strictEqual(tx1.status, 'success'); assert.strictEqual(meta(tx1).refund_due, true);
  assert.ok(lines.some(l => l.includes(t1.id) && l.includes('needs manual refund')));

  const live = await signup();
  await M.Transaction.create({ user_id: live.id, razorpay_order_id: 'order_contest_live', amount: 11, amount_with_gst: 11, type: 'contest_enrollment', status: 'pending', metadata: { contest_id: contest.id } });
  await hook('payment.captured', 'order_contest_live', 'pay_C2');
  await hook('payment.captured', 'order_contest_live', 'pay_C2');
  assert.strictEqual(await M.ContestEnrollment.count({ where: { user_id: live.id, contest_id: contest.id } }), 1);
});

test('admin: /admin/transactions flags and filters refund_due, /admin/stats revenue leaves it out', async () => {
  const a = await signup();
  await M.User.update({ role: 'admin' }, { where: { id: a.id } });
  const all = await call('GET', '/admin/transactions?limit=100', { token: a.access });
  assert.strictEqual(all.status, 200, all.text);
  const flagged = all.json.transactions.filter(t => t.refund_due);
  assert.ok(flagged.length >= 3, 'the refund-due payments from the tests above');
  assert.ok(all.json.transactions.some(t => t.refund_due === false && t.status === 'success'));
  const only = await call('GET', '/admin/transactions?refund_due=true&limit=100', { token: a.access });
  assert.strictEqual(only.status, 200, only.text);
  assert.strictEqual(only.json.total, flagged.length);
  assert.ok(only.json.transactions.every(t => t.refund_due === true));

  const rows = await M.Transaction.findAll({ where: { status: 'success' } });
  const expected = rows.filter(t => !meta(t).refund_due).reduce((s, t) => s + (t.amount_with_gst || 0), 0);
  const stats = await call('GET', '/admin/stats', { token: a.access });
  assert.strictEqual(stats.status, 200, stats.text);
  assert.strictEqual(stats.json.total_revenue, expected);
  assert.ok(expected < rows.reduce((s, t) => s + (t.amount_with_gst || 0), 0), 'refund-due amounts were really excluded');
});
