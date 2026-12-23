// activatePlan details: "ended" is judged when the student BOUGHT (the order's created_at), dead tests are never revived (pack or free window),
// the activation notice is honest and in IST, and a purchase whose compare-and-swap loses re-reads and still credits.
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const f = require('./exam-fixture');
f.install(before, after);
const { M, newUser } = f;
const payments = require('../routes/payments');
const day = 86400000;
const past = (ms = 1000) => new Date(Date.now() - ms);
let k = 0;
const snap = (id) => { const p = payments.PLANS[id]; return { plan_id: id, plan_tests: p.tests, plan_validity_days: p.validity_days, plan_price: p.price, plan_name: p.name }; };
// createdAt: when the student started the purchase (the order's created_at); the activation itself lands "now"
const buy = async (u, plan_id, createdAt) => {
  k++;
  const price = payments.PLANS[plan_id].price;
  const tx = await M.Transaction.create({ user_id: u.id, razorpay_order_id: `order_PA${k}`, amount: price, amount_with_gst: price, type: 'plan_purchase', status: 'success', metadata: snap(plan_id), invoice_number: `PP-PA${k}`, ...(createdAt ? { created_at: createdAt } : {}) });
  const mail = require('../utils/email'); const send = mail.sendMail; mail.sendMail = async () => ({ sent: false });
  try { return await payments.activatePlan({ user: await M.User.findByPk(u.id), transaction: tx, metadata: snap(plan_id), paymentId: 'pay_PA', isMock: true }); } finally { mail.sendMail = send; }
};
const near = (d, ms) => Math.abs(new Date(d).getTime() - ms) < 60000;
const tests = async (u) => (await M.User.findByPk(u.id)).tests_remaining;
const quiet = async (fn) => { const real = console.error; console.error = () => {}; try { return await fn(); } finally { console.error = real; } };

test('a payment made 10 minutes BEFORE the pack ended, activated 2 minutes after it ended: still stacks (tests add up)', async () => {
  const { u } = await newUser({ plan_type: 'monthly', plan_expiry: past(2 * 60000), tests_remaining: 7 });
  await buy(u, 'starter', new Date(Date.now() - 10 * 60000));
  const row = await M.User.findByPk(u.id);
  assert.strictEqual(row.tests_remaining, 7 + payments.PLANS.starter.tests); assert.ok(near(row.plan_expiry, Date.now() + 30 * day));
});

test('a payment started AFTER the pack ended is a fresh start (leftovers dead); an order pending for hours cannot back-date itself', async () => {
  const a = await newUser({ plan_type: 'monthly', plan_expiry: past(2 * 60000), tests_remaining: 7 });
  await buy(a.u, 'starter', new Date(Date.now() - 60000));
  assert.strictEqual(await tests(a.u), 5);
  const b = await newUser({ plan_type: 'monthly', plan_expiry: past(3 * 3600000), tests_remaining: 7 });
  await buy(b.u, 'starter', new Date(Date.now() - 5 * 3600000));
  assert.strictEqual(await tests(b.u), 5);
});

test('the same judgement for the free window (payments live): closed before the purchase = dead, closed after it was started = kept', async () => {
  const was = process.env.PAYMENTS_LIVE; process.env.PAYMENTS_LIVE = 'true';
  try {
    const a = await newUser({ tests_remaining: 4, free_tests_expire_at: past(60000) });
    await buy(a.u, 'starter'); assert.strictEqual(await tests(a.u), 5, 'closed free tests are not revived');
    const b = await newUser({ tests_remaining: 4, free_tests_expire_at: past(60000) });
    await buy(b.u, 'starter', new Date(Date.now() - 10 * 60000)); assert.strictEqual(await tests(b.u), 9, 'paid before it closed');
    const c = await newUser({ tests_remaining: 4, free_tests_expire_at: new Date(Date.now() + 5 * day) });
    await buy(c.u, 'starter'); assert.strictEqual(await tests(c.u), 9, 'window still open: the free tests ride on the pack');
  } finally { if (was === undefined) delete process.env.PAYMENTS_LIVE; else process.env.PAYMENTS_LIVE = was; }
});

test('payments not live: the free window is not enforced, so nothing is dead and buying adds as before', async () => {
  delete process.env.PAYMENTS_LIVE;
  const a = await newUser({ tests_remaining: 4, free_tests_expire_at: past(60000) });
  await buy(a.u, 'starter'); assert.strictEqual(await tests(a.u), 9);
});

test('the activation notice: IST date and the expiry sentence for a pack; no "valid till" for a plan with no expiry', async () => {
  const a = await newUser({ tests_remaining: 0 });
  const r = await buy(a.u, 'starter');
  const n = await M.Notification.findOne({ where: { user_id: a.u.id, type: 'system' } });
  const want = new Date(r.expiresAt).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata' });
  assert.ok(n.body.includes('Valid till ' + want + '.') && /Tests left when it ends expire/.test(n.body), n.body);
  const b = await newUser({ plan_type: 'plus', plan_expiry: null, tests_remaining: 0 });
  await buy(b.u, 'starter');
  const nb = await M.Notification.findOne({ where: { user_id: b.u.id, type: 'system' } });
  assert.ok(!/valid till|expire/i.test(nb.body), nb.body);
});

test('a purchase that loses the compare-and-swap (the row changes under it) re-reads and still credits, once', async () => {
  const real = M.User.update; let sabotage = 3;
  const { u } = await newUser({ plan_type: 'monthly', plan_expiry: new Date(Date.now() + 40 * day), tests_remaining: 3 });
  M.User.update = async function (values, opts) {
    if (sabotage > 0 && values && 'plan_type' in values && 'tests_remaining' in values) { sabotage--; await real.call(this, { plan_expiry: new Date(Date.now() + (41 + sabotage) * day) }, { where: { id: u.id } }); }
    return real.call(this, values, opts);
  };
  try {
    const r = await quiet(() => buy(u, 'starter'));
    assert.ok(!r.skipped, JSON.stringify(r)); assert.strictEqual(sabotage, 0, 'it really lost three times first');
    const row = await M.User.findByPk(u.id);
    assert.strictEqual(row.tests_remaining, 8); assert.strictEqual(row.plan_type, 'monthly'); assert.strictEqual(await M.Subscription.count({ where: { user_id: u.id } }), 1);
  } finally { M.User.update = real; }
});

test('a purchase that loses EVERY try ends cleanly as activation_failed: nothing credited, no half state, refund marker', async () => {
  const real = M.User.update;
  const { u } = await newUser({ plan_type: 'monthly', plan_expiry: new Date(Date.now() + 40 * day), tests_remaining: 3 });
  M.User.update = async function (values, opts) {
    if (values && 'plan_type' in values && 'tests_remaining' in values) await real.call(this, { plan_expiry: new Date(Date.now() + (41 + Math.random()) * day) }, { where: { id: u.id } });
    return real.call(this, values, opts);
  };
  try {
    const r = await quiet(() => buy(u, 'starter'));
    assert.strictEqual(r.skipped, true); assert.strictEqual(r.reason, 'activation_failed');
    assert.strictEqual(await tests(u), 3); assert.strictEqual(await M.Subscription.count({ where: { user_id: u.id } }), 0);
    const tx = await M.Transaction.findOne({ where: { user_id: u.id } });
    const m = typeof tx.metadata === 'string' ? JSON.parse(tx.metadata) : tx.metadata;
    assert.strictEqual(m.refund_due, true);
  } finally { M.User.update = real; }
});
