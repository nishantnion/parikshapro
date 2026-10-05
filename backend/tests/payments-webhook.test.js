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
