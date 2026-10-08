// GST is off until the business is registered: rate 0 charges exactly the listed price, GST_RATE switches it on, and
// every path (create-order, verify, webhook, receipt email, Razorpay invoice) reads the same helper.
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'gst-'));
process.env.QA_SQLITE_FILE = path.join(scratch, 'qa.sqlite');
process.env.JWT_SECRET = 'x'; process.env.JWT_REFRESH_SECRET = 'y';
process.env.RAZORPAY_KEY_ID = 'rzp_test_fake'; process.env.RAZORPAY_KEY_SECRET = 'sec'; process.env.RAZORPAY_WEBHOOK_SECRET = 'whsec';
delete process.env.GST_RATE;
require('./sqlite-db.js');

// Fake razorpay SDK: records what the server asks Razorpay to charge and to invoice.
const orders = [], invoices = []; let seq = 0;
const rzpPath = require.resolve('razorpay');
require.cache[rzpPath] = { id: rzpPath, filename: rzpPath, loaded: true, exports: class { constructor() {
  this.orders = { create: async (o) => { orders.push(o); return { id: `order_${++seq}`, amount: o.amount, currency: o.currency }; } };
  this.invoices = { create: async (i) => { invoices.push(i); return { short_url: 'https://rzp.test/i' }; } };
} } };

const email = require('../utils/email');
const sent = [];
email.sendMail = async (m) => { sent.push(m); };

const { gstRate, amountWithTax, taxOf } = require('../utils/tax');
const M = require('../models');
const jwt = require('jsonwebtoken');
const express = require('express');
const { PLANS } = require('../routes/payments');

const PRICES = { starter: 19, monthly: 59, plus: 89, semester: 299, annual: 699 };
let server, base, n = 0;
const newUser = async () => { n++; const u = await M.User.create({ name: 'T', email: `g${n}@example.test`, password_hash: 'x', is_verified: true, tests_remaining: 0, referral_code: `G${n}` }); return { u, token: jwt.sign({ id: u.id }, process.env.JWT_SECRET) }; };
const post = async (url, token, body, headers = {}) => { const r = await fetch(`${base}${url}`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers }, body: typeof body === 'string' ? body : JSON.stringify(body) }); return { status: r.status, json: await r.json() }; };
const get = async (url, token) => { const r = await fetch(`${base}${url}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} }); return { status: r.status, json: await r.json() }; };
const order = (token, plan_id) => post('/create-order', token, { type: 'plan_purchase', plan_id });
const sign = (oid, pid) => crypto.createHmac('sha256', 'sec').update(`${oid}|${pid}`).digest('hex');
const tick = () => new Promise(r => setTimeout(r, 50)); // activatePlan fires the email without awaiting it

before(async () => {
  await M.sequelize.sync();
  const app = express();
  app.use('/webhook', express.raw({ type: '*/*' })); // server.js mounts the raw body for the webhook path
  app.use(express.json());
  app.use('/', require('../routes/payments'));
  server = await new Promise(r => { const s = app.listen(0, () => r(s)); });
  base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => { delete process.env.GST_RATE; server.close(); await M.sequelize.close(); try { fs.rmSync(scratch, { recursive: true, force: true }); } catch {} });

test('plan prices are the listed ones', () => { for (const [id, p] of Object.entries(PRICES)) assert.strictEqual(PLANS[id].price, p); });

test('plan table shape: five finite packs, elite retired, `semester` id kept as the 3 Month Pack', () => {
  assert.deepStrictEqual(Object.keys(PLANS), ['starter', 'monthly', 'plus', 'semester', 'annual']);
  assert.deepStrictEqual(Object.values(PLANS).map(p => [p.tests, p.validity_days, p.tutor]), [[5, 30, false], [20, 30, false], [21, 30, true], [45, 90, true], [120, 365, true]]);
  assert.strictEqual(PLANS.semester.name, '3 Month Pack'); assert.strictEqual(PLANS.plus.name, 'Monthly Plus');
  assert.ok(Object.values(PLANS).every(p => p.tests > 0 && p.tests < 1000), 'no uncapped pack');
});

test('create-order: the retired elite plan (and any unknown id) is refused', async () => {
  const { token } = await newUser();
  for (const id of ['elite', 'free', 'nope']) { const r = await order(token, id); assert.strictEqual(r.status, 400, id); assert.strictEqual(r.json.error, 'Invalid plan'); }
});

test('rate 0 (unset, empty, "0"): customer pays exactly the price', () => {
  for (const v of [undefined, '', '  ', '0']) {
    if (v === undefined) delete process.env.GST_RATE; else process.env.GST_RATE = v;
    assert.strictEqual(gstRate(), 0, JSON.stringify(v));
    for (const p of Object.values(PRICES)) assert.strictEqual(amountWithTax(p), p);
  }
});

test('rate 0.18: Math.round(price * 1.18) -> 22 / 70 / 105 / 353 / 825', () => {
  process.env.GST_RATE = '0.18';
  assert.strictEqual(gstRate(), 0.18);
  assert.deepStrictEqual([19, 59, 89, 299, 699].map(amountWithTax), [22, 70, 105, 353, 825]);
  process.env.GST_RATE = '0.28'; assert.strictEqual(gstRate(), 0.28);
});

test('invalid GST_RATE falls back to 0 and logs once per bad value', () => {
  const errs = []; const orig = console.error; console.error = (...a) => errs.push(a.join(' '));
  try {
    for (const bad of ['abc', '-0.1', '0.29', '18', 'NaN', 'Infinity', '0x', '1e9']) {
      process.env.GST_RATE = bad;
      assert.strictEqual(gstRate(), 0, bad); assert.strictEqual(gstRate(), 0, bad); assert.strictEqual(amountWithTax(499), 499, bad);
    }
  } finally { console.error = orig; }
  assert.strictEqual(errs.length, 8, 'one log per distinct bad value, not per call');
  assert.ok(errs.every(e => e.includes('[tax]')));
});

test('GET /plans reports gst_rate 0 by default and the configured rate once set', async () => {
  delete process.env.GST_RATE;
  let r = await get('/plans'); assert.strictEqual(r.status, 200); assert.strictEqual(r.json.gst_rate, 0);
  process.env.GST_RATE = '0.18';
  r = await get('/plans'); assert.strictEqual(r.json.gst_rate, 0.18);
  process.env.GST_RATE = 'junk';
  const orig = console.error; console.error = () => {}; try { r = await get('/plans'); } finally { console.error = orig; }
  assert.strictEqual(r.json.gst_rate, 0);
});

test('rate 0: create-order charges price*100 paise, stores no tax; verify sends a receipt with no GST wording and no GST line', async () => {
  delete process.env.GST_RATE;
  for (const [plan, price] of Object.entries(PRICES)) {
    const { u, token } = await newUser();
    orders.length = 0; invoices.length = 0; sent.length = 0;
    const o = await order(token, plan);
    assert.strictEqual(o.status, 200);
    assert.strictEqual(o.json.amount, price * 100, plan);
    assert.strictEqual(orders[0].amount, price * 100, `${plan}: amount sent to Razorpay`);
    const tx = await M.Transaction.findByPk(o.json.transaction_id);
    assert.strictEqual(tx.amount, price); assert.strictEqual(tx.amount_with_gst, price);

    const pid = `pay_${plan}`;
    const v = await post('/verify', token, { razorpay_order_id: o.json.order_id, razorpay_payment_id: pid, razorpay_signature: sign(o.json.order_id, pid), transaction_id: tx.id });
    assert.strictEqual(v.status, 200, JSON.stringify(v.json)); assert.strictEqual(v.json.success, true);
    await tick();

    assert.strictEqual(invoices.length, 1);
    assert.strictEqual(invoices[0].line_items.length, 1, 'no GST line item');
    assert.strictEqual(invoices[0].line_items[0].amount, price * 100);
    assert.strictEqual(invoices[0].description, 'Payment receipt');
    assert.ok(!/gst|tax/i.test(JSON.stringify(invoices[0].line_items)));

    assert.strictEqual(sent.length, 1);
    assert.ok(!/gst|tax/i.test(sent[0].subject + sent[0].html), `${plan}: receipt mentions GST/tax`);
    assert.ok(/Receipt/.test(sent[0].subject));
    assert.ok(sent[0].html.includes(`₹${price}`));

    const inv = await get(`/invoice/${tx.id}`, token);
    assert.strictEqual(inv.json.invoice.gst, 0); assert.strictEqual(inv.json.invoice.total, price); assert.strictEqual(inv.json.invoice.amount, price);
    assert.strictEqual((await M.User.findByPk(u.id)).plan_type, plan);
  }
});

test('rate 0.18: order is rounded-up price, receipt becomes an invoice with a GST line, Razorpay invoice total equals the charge', async () => {
  process.env.GST_RATE = '0.18';
  const want = { starter: 22, monthly: 70, plus: 105, semester: 353, annual: 825 };
  for (const [plan, total] of Object.entries(want)) {
    const { token } = await newUser();
    orders.length = 0; invoices.length = 0; sent.length = 0;
    const o = await order(token, plan);
    assert.strictEqual(o.json.amount, total * 100, plan); assert.strictEqual(orders[0].amount, total * 100);
    const tx = await M.Transaction.findByPk(o.json.transaction_id);
    assert.strictEqual(tx.amount, PRICES[plan]); assert.strictEqual(tx.amount_with_gst, total);
    const pid = `pay_t_${plan}`;
    await post('/verify', token, { razorpay_order_id: o.json.order_id, razorpay_payment_id: pid, razorpay_signature: sign(o.json.order_id, pid), transaction_id: tx.id });
    await tick();
    assert.strictEqual(invoices[0].line_items.reduce((s, l) => s + l.amount, 0), total * 100, `${plan}: invoice total must equal what was charged`);
    assert.strictEqual(invoices[0].description, 'Tax invoice');
    // whole-rupee rounding means the tax is not exactly 18% of the price: the amount is shown, the percentage is not claimed
    assert.ok(/>GST<\/td>/.test(sent[0].html), `${plan}: GST row without a percentage`); assert.ok(!/GST \(/.test(sent[0].html)); assert.ok(/Invoice/.test(sent[0].subject));
    assert.ok(sent[0].html.includes(`₹${total - PRICES[plan]}`));
    assert.strictEqual(tx.metadata.gst_rate, 0.18);
    const inv = await get(`/invoice/${tx.id}`, token);
    assert.strictEqual(inv.json.invoice.gst, total - PRICES[plan]); assert.strictEqual(inv.json.invoice.total, total);
  }
});

test('a rate change between order and payment cannot mismatch: verify and webhook use the stored amount, not the live rate', async () => {
  // Order created at 0%, GST switched on before the webhook lands.
  delete process.env.GST_RATE;
  const a = await newUser(); orders.length = 0; sent.length = 0; invoices.length = 0;
  const o = await order(a.token, 'monthly');
  assert.strictEqual(o.json.amount, 5900);
  process.env.GST_RATE = '0.18';
  const payload = JSON.stringify({ event: 'payment.captured', payload: { payment: { entity: { id: 'pay_wh1', order_id: o.json.order_id, amount: 4900 } } } });
  const wh = await post('/webhook', null, payload, { 'x-razorpay-signature': crypto.createHmac('sha256', 'whsec').update(payload).digest('hex') });
  assert.strictEqual(wh.status, 200);
  await tick();
  const tx = await M.Transaction.findByPk(o.json.transaction_id);
  assert.strictEqual(tx.status, 'success'); assert.strictEqual(tx.amount_with_gst, 59);
  assert.ok(!/gst|tax/i.test(sent[0].html), 'receipt for a 0% order stays GST-free even after the rate is switched on');
  assert.strictEqual(invoices[0].line_items.length, 1);
  assert.strictEqual((await M.User.findByPk(a.u.id)).plan_type, 'monthly');

  // Reverse: order at 18%, rate back to 0 before /verify.
  const b = await newUser(); sent.length = 0; invoices.length = 0;
  process.env.GST_RATE = '0.18';
  const o2 = await order(b.token, 'monthly'); assert.strictEqual(o2.json.amount, 7000);
  delete process.env.GST_RATE;
  const pid = 'pay_rev';
  const v = await post('/verify', b.token, { razorpay_order_id: o2.json.order_id, razorpay_payment_id: pid, razorpay_signature: sign(o2.json.order_id, pid), transaction_id: o2.json.transaction_id });
  assert.strictEqual(v.status, 200); await tick();
  assert.strictEqual(invoices[0].line_items.reduce((s, l) => s + l.amount, 0), 7000);
  assert.ok(/>GST<\/td>.*₹11</s.test(sent[0].html), 'the 18% order keeps its own GST figure (Rs 11)');
  assert.strictEqual((await M.Transaction.findByPk(o2.json.transaction_id)).metadata.gst_rate, 0.18);
  assert.strictEqual((await M.Transaction.findByPk(o.json.transaction_id)).metadata.gst_rate, 0);
});

test('the receipt names the rate charged on the ORDER, never today\'s env rate', async () => {
  // Make the rounding exact (Rs 50 + Rs 9 = 18%... no: 50 x 0.18 = 9) so the percentage is printable, then move the env rate.
  process.env.GST_RATE = '0.18';
  const { token } = await newUser(); sent.length = 0; invoices.length = 0;
  const o = await order(token, 'monthly');
  await M.Transaction.update({ amount: 50, amount_with_gst: 59 }, { where: { id: o.json.transaction_id } });
  process.env.GST_RATE = '0.28';
  const pid = 'pay_label';
  const v = await post('/verify', token, { razorpay_order_id: o.json.order_id, razorpay_payment_id: pid, razorpay_signature: sign(o.json.order_id, pid), transaction_id: o.json.transaction_id });
  assert.strictEqual(v.status, 200); await tick();
  assert.ok(sent[0].html.includes('GST (18%)'), 'label comes from the order, not the env');
  assert.ok(!sent[0].html.includes('28%'));
  // An order with no stored rate (a row from before this change) never claims a percentage.
  const w = await newUser(); sent.length = 0;
  const o2 = await order(w.token, 'monthly');
  await M.Transaction.update({ amount: 50, amount_with_gst: 59, metadata: { plan_id: 'monthly', plan_tests: 20, plan_validity_days: 30, plan_price: 59, plan_name: 'Monthly Pro' } }, { where: { id: o2.json.transaction_id } });
  const pid2 = 'pay_nolabel';
  await post('/verify', w.token, { razorpay_order_id: o2.json.order_id, razorpay_payment_id: pid2, razorpay_signature: sign(o2.json.order_id, pid2), transaction_id: o2.json.transaction_id });
  await tick();
  assert.ok(/>GST<\/td>/.test(sent[0].html) && !/GST \(/.test(sent[0].html));
});

test('receipt template: percentage only when the GST amount is exactly rate x amount', () => {
  const html = (inv) => email.emailTemplates.invoice('A', { number: 'PP-1', date: new Date(), description: 'x', testsAdded: 1, validTill: 'z', paymentId: 'p', ...inv }).html;
  assert.ok(html({ amount: 100, gst: 18, gstRate: 0.18, total: 118 }).includes('GST (18%)'));
  assert.ok(html({ amount: 100, gst: 5, gstRate: 0.05, total: 105 }).includes('GST (5%)'));
  assert.ok(/>GST<\/td>/.test(html({ amount: 49, gst: 9, gstRate: 0.18, total: 58 })));
  assert.ok(!/GST \(/.test(html({ amount: 49, gst: 9, gstRate: 0.18, total: 58 })));
  assert.ok(!/GST \(/.test(html({ amount: 100, gst: 18, gstRate: 0, total: 118 })), 'no stored rate, no percentage');
  assert.ok(!/gst|tax/i.test(html({ amount: 49, gst: 0, gstRate: 0, total: 49 })));
});

test('taxOf reads the stored row: null/missing total is no tax, a total below the price is no tax, otherwise the difference', () => {
  assert.strictEqual(taxOf({ amount: 49, amount_with_gst: 58 }), 9);
  assert.strictEqual(taxOf({ amount: 49, amount_with_gst: 49 }), 0);
  assert.strictEqual(taxOf({ amount: 49, amount_with_gst: null }), 0);
  assert.strictEqual(taxOf({ amount: 49 }), 0);
  assert.strictEqual(taxOf({ amount: 49, amount_with_gst: 40 }), 0, 'never negative');
  assert.strictEqual(taxOf({ amount: 0, amount_with_gst: 0 }), 0);
  assert.strictEqual(taxOf({ amount: '49', amount_with_gst: '58' }), 9);
});

test('create-order for a contest (flag on) charges the fee through the same helper and stores the rate', async () => {
  await M.AppSetting.create({ key: 'contests_enabled', value: 'true' });
  const contest = await M.Contest.create({ title: 'Weekly', enrollment_fee: 11 });
  const { token } = await newUser();
  const contestOrder = (tok) => post('/create-order', tok, { type: 'contest_enrollment', contest_id: contest.id });
  delete process.env.GST_RATE;
  let r = await contestOrder(token);
  assert.strictEqual(r.status, 200, JSON.stringify(r.json)); assert.strictEqual(r.json.amount, 1100);
  let tx = await M.Transaction.findByPk(r.json.transaction_id);
  assert.strictEqual(tx.amount, 11); assert.strictEqual(tx.amount_with_gst, 11); assert.strictEqual(tx.metadata.gst_rate, 0);
  process.env.GST_RATE = '0.18';
  r = await contestOrder(token);
  assert.strictEqual(r.json.amount, 1300);
  tx = await M.Transaction.findByPk(r.json.transaction_id);
  assert.strictEqual(tx.amount, 11); assert.strictEqual(tx.amount_with_gst, 13); assert.strictEqual(tx.metadata.gst_rate, 0.18);
  delete process.env.GST_RATE;
});

test('an out-of-range GST_RATE is reported loudly at boot and charges no GST; a valid or unset one is silent', () => {
  const { spawnSync } = require('node:child_process');
  const run = (v) => spawnSync(process.execPath, ['-e', "const t=require('./utils/tax');console.log(t.gstRate(),t.amountWithTax(499))"], { cwd: path.join(__dirname, '..'), env: { ...process.env, GST_RATE: v }, encoding: 'utf8' });
  const bad = run('18');
  assert.strictEqual(bad.stdout.trim(), '0 499');
  assert.ok(/\[tax\] ERROR: GST_RATE="18"/.test(bad.stderr), bad.stderr);
  assert.strictEqual((bad.stderr.match(/\[tax\]/g) || []).length, 1, 'once, even though gstRate() ran twice');
  for (const ok of ['', '0.18']) { const r = run(ok); assert.strictEqual(r.stderr.trim(), ''); }
  assert.strictEqual(run('0.18').stdout.trim(), '0.18 589');
});

test('verify: a signature from another paid order cannot redeem this transaction (order id must match the stored one)', async () => {
  const { u, token } = await newUser();
  const cheap = await order(token, 'starter'), dear = await order(token, 'annual');
  const pid = 'pay_cross';
  // Genuine triple for the cheap order, aimed at the annual transaction.
  const x = await post('/verify', token, { razorpay_order_id: cheap.json.order_id, razorpay_payment_id: pid, razorpay_signature: sign(cheap.json.order_id, pid), transaction_id: dear.json.transaction_id });
  assert.strictEqual(x.status, 400);
  const tx = await M.Transaction.findByPk(dear.json.transaction_id);
  assert.strictEqual(tx.status, 'pending'); // nothing claimed, nothing credited
  assert.strictEqual((await M.User.findByPk(u.id)).tests_remaining, 0);
  // Missing order id is refused too; the right triple still works.
  const m = await post('/verify', token, { razorpay_payment_id: pid, razorpay_signature: sign('undefined', pid), transaction_id: dear.json.transaction_id });
  assert.strictEqual(m.status, 400);
  const ok = await post('/verify', token, { razorpay_order_id: dear.json.order_id, razorpay_payment_id: 'pay_real', razorpay_signature: sign(dear.json.order_id, 'pay_real'), transaction_id: dear.json.transaction_id });
  assert.strictEqual(ok.status, 200); assert.strictEqual(ok.json.success, true);
});

// ── plan terms are snapshotted at order time; an order that cannot be activated is refund_due, never a 500 or a free plan ──
const verifyOf = (token, o, pid) => post('/verify', token, { razorpay_order_id: o.json.order_id, razorpay_payment_id: pid, razorpay_signature: sign(o.json.order_id, pid), transaction_id: o.json.transaction_id });
const refundDue = async (id) => { const t = await M.Transaction.findByPk(id); const m = typeof t.metadata === 'string' ? JSON.parse(t.metadata) : t.metadata; return { status: t.status, due: !!m.refund_due, reason: m.refund_reason }; };

test('create-order stores the terms charged (id, tests, validity, price, name) on the transaction', async () => {
  delete process.env.GST_RATE;
  const { token } = await newUser();
  const o = await order(token, 'semester');
  const m = (await M.Transaction.findByPk(o.json.transaction_id)).metadata;
  assert.deepStrictEqual([m.plan_id, m.plan_tests, m.plan_validity_days, m.plan_price, m.plan_name], ['semester', 45, 90, 299, '3 Month Pack']);
});

test('an order paid AFTER the plan table changed is activated on the terms it was bought on, not those of the changed table', async () => {
  delete process.env.GST_RATE;
  const { u, token } = await newUser();
  const o = await order(token, 'semester');   // bought at 299 for 45 tests / 90 days
  const was = { ...PLANS.semester }; Object.assign(PLANS.semester, { tests: 7, validity_days: 5, price: 999, name: 'Changed' });
  try { const v = await verifyOf(token, o, 'pay_snap1'); assert.strictEqual(v.status, 200); assert.strictEqual(v.json.activated, true); } finally { Object.assign(PLANS.semester, was); }
  await tick();
  const row = await M.User.findByPk(u.id);
  assert.strictEqual(row.plan_type, 'semester'); assert.strictEqual(row.tests_remaining, 45);
  assert.ok(Math.abs(new Date(row.plan_expiry).getTime() - (Date.now() + 90 * 86400000)) < 60000, 'validity from the snapshot');
  assert.strictEqual((await M.Subscription.findOne({ where: { user_id: u.id } })).tests_included, 45);
});

test('a plan id that has no snapshot (an elite order, or any order created before snapshots) is refund_due: 200, nothing credited, no retry loop', async () => {
  for (const meta of [{ plan_id: 'elite' }, { plan_id: 'monthly' }, { plan_id: 'monthly', plan_tests: 0, plan_validity_days: 30, plan_price: 59 }]) {
    const { u, token } = await newUser();
    const tx = await M.Transaction.create({ user_id: u.id, razorpay_order_id: `order_ns_${Math.random()}`, amount: 59, amount_with_gst: 59, type: 'plan_purchase', status: 'pending', metadata: meta, invoice_number: `PP-NS${Math.random()}` });
    const o = { json: { order_id: tx.razorpay_order_id, transaction_id: tx.id } };
    const real = console.error; console.error = () => {}; let v; try { v = await verifyOf(token, o, 'pay_ns'); } finally { console.error = real; }
    assert.strictEqual(v.status, 200, JSON.stringify(v.json)); assert.strictEqual(v.json.activated, false); assert.strictEqual(v.json.refund_due, true);
    assert.deepStrictEqual(await refundDue(tx.id), { status: 'success', due: true, reason: 'no_plan_snapshot' });
    const row = await M.User.findByPk(u.id); assert.strictEqual(row.plan_type, 'free'); assert.strictEqual(row.tests_remaining, 0);
    assert.strictEqual(await M.Subscription.count({ where: { user_id: u.id } }), 0);
    const again = await verifyOf(token, o, 'pay_ns'); assert.strictEqual(again.status, 200, 'a replay is a no-op, not a second attempt');
  }
});

test('plus bought BEFORE the ENUM migration (the write is rejected): refund_due, 200, no partial credit, no subscription row', async () => {
  delete process.env.GST_RATE;
  const { u, token } = await newUser();
  const o = await order(token, 'plus');
  const real = M.User.update; M.User.update = async (vals, ...rest) => { if (vals && vals.plan_type === 'plus') throw new Error("Data truncated for column 'plan_type'"); return real.call(M.User, vals, ...rest); };
  const log = console.error; console.error = () => {}; let v;
  try { v = await verifyOf(token, o, 'pay_plus'); } finally { M.User.update = real; console.error = log; }
  assert.strictEqual(v.status, 200, JSON.stringify(v.json)); assert.strictEqual(v.json.activated, false);
  assert.deepStrictEqual(await refundDue(o.json.transaction_id), { status: 'success', due: true, reason: 'activation_failed' });
  const row = await M.User.findByPk(u.id); assert.strictEqual(row.plan_type, 'free'); assert.strictEqual(row.tests_remaining, 0);
  assert.strictEqual(await M.Subscription.count({ where: { user_id: u.id } }), 0);
});

test('the credit and the subscription row are one DB transaction: a failing subscription write rolls the credit back too', async () => {
  const { u, token } = await newUser();
  const o = await order(token, 'monthly');
  const real = M.Subscription.create; M.Subscription.create = async () => { throw new Error('disk full'); };
  const log = console.error; console.error = () => {}; let v;
  try { v = await verifyOf(token, o, 'pay_sub'); } finally { M.Subscription.create = real; console.error = log; }
  assert.strictEqual(v.status, 200); assert.strictEqual(v.json.activated, false);
  const row = await M.User.findByPk(u.id); assert.strictEqual(row.tests_remaining, 0); assert.strictEqual(row.plan_type, 'free');
  assert.strictEqual((await refundDue(o.json.transaction_id)).reason, 'activation_failed');
});

test('/verify after the webhook already claimed an order it could not activate does NOT say "Already verified": activated:false, refund_due:true; a normally activated one still does', async () => {
  const mk = async (meta) => { const { u, token } = await newUser(); const tx = await M.Transaction.create({ user_id: u.id, razorpay_order_id: `order_av_${Math.random()}`, amount: 59, amount_with_gst: 59, type: 'plan_purchase', status: 'success', metadata: meta, invoice_number: `PP-AV${Math.random()}` }); return post('/verify', token, { razorpay_order_id: tx.razorpay_order_id, razorpay_payment_id: 'pay_av', razorpay_signature: 'x', transaction_id: tx.id }); };
  const due = await mk({ plan_id: 'monthly', refund_due: true, refund_reason: 'activation_failed' });
  assert.strictEqual(due.status, 200); assert.strictEqual(due.json.activated, false); assert.strictEqual(due.json.refund_due, true);
  assert.ok(/could not be activated/.test(due.json.message) && due.json.message !== 'Already verified');
  const ok = await mk({ plan_id: 'monthly', plan_tests: 20, plan_validity_days: 30, plan_price: 59 });
  assert.strictEqual(ok.json.message, 'Already verified'); assert.strictEqual(ok.json.activated, true); assert.strictEqual(ok.json.refund_due, false);
});
