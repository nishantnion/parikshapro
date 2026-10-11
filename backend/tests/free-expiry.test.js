// Free tests expire 30 days after registration (users.free_tests_expire_at); purchased tests never do.
// POST /exams/:id/start must refuse an unpaid account whose window has closed, before any paper is generated, without
// touching the balance, and a purchase must clear the column.
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const f = require('./exam-fixture');
f.install(before, after);
const { M, ctl, newUser, paid, sched, start, left } = f;
process.env.PAYMENTS_LIVE = 'true';   // the expiry is only enforced once payments are live (payments.js paymentsLive)
const payments = require('../routes/payments');
const day = 86400000;
const past = () => new Date(Date.now() - 1000);
const MSG = 'Your free tests expired. Pick a pack to continue.';
let k = 0;
const snap = (id) => { const p = payments.PLANS[id]; return { plan_id: id, plan_tests: p.tests, plan_validity_days: p.validity_days, plan_price: p.price, plan_name: p.name }; };
const buy = async (u, plan_id) => {
  k++;
  const price = payments.PLANS[plan_id].price;
  const tx = await M.Transaction.create({ user_id: u.id, razorpay_order_id: `order_FX${k}`, amount: price, amount_with_gst: price, type: 'plan_purchase', status: 'success', metadata: snap(plan_id), invoice_number: `PP-FX${k}` });
  const mail = require('../utils/email'); const send = mail.sendMail; mail.sendMail = async () => ({ sent: false });
  try { return await payments.activatePlan({ user: await M.User.findByPk(u.id), transaction: tx, metadata: snap(plan_id), paymentId: 'pay_FX', isMock: true }); } finally { mail.sendMail = send; }
};

test('an expired free account cannot start: 403 with a clear message, no AI call, no credit taken, no attempt left behind', async () => {
  const { u, token } = await newUser({ free_tests_expire_at: past() });
  const s = await sched(u); const calls = ctl.aiCalls;
  const r = await start(token, s.id);
  assert.strictEqual(r.status, 403); assert.strictEqual(r.json.error, MSG); assert.strictEqual(r.json.reason, 'free_tests_expired');
  assert.strictEqual(ctl.aiCalls, calls, 'refused before generation, so it costs no provider call');
  assert.strictEqual(await left(u), 5); assert.strictEqual(await M.ExamAttempt.count({ where: { user_id: u.id } }), 0);
  assert.strictEqual((await M.ScheduledExam.findByPk(s.id)).status, 'active', 'the row is not stuck on generating');
});

test('a free account inside its window, and one with no expiry (NULL), start and are charged as before', async () => {
  for (const free_tests_expire_at of [new Date(Date.now() + 5 * day), null]) {
    const { u, token } = await newUser({ free_tests_expire_at });
    assert.strictEqual((await start(token, (await sched(u)).id)).status, 200);
    assert.strictEqual(await left(u), 4);
  }
});

test('an attempt already in progress still resumes after the window closes (it was paid for)', async () => {
  const { u, token } = await newUser({ free_tests_expire_at: new Date(Date.now() + day) });
  const s = await sched(u);
  assert.strictEqual((await start(token, s.id)).status, 200);
  await M.User.update({ free_tests_expire_at: past() }, { where: { id: u.id } });
  assert.strictEqual((await start(token, s.id)).status, 200);
  assert.strictEqual(await left(u), 4, 'resume is free');
  assert.strictEqual((await start(token, (await sched(u)).id)).status, 403, 'a new paper is not');
});

test('the window closing DURING generation: the conditional charge refuses it, the attempt is withdrawn, the answer is 403 and the balance is intact', async () => {
  const { u, token } = await newUser({ free_tests_expire_at: new Date(Date.now() + day) });
  const s = await sched(u);
  let open; ctl.gate = new Promise(r => { open = r; });
  const p = start(token, s.id);
  await new Promise(r => setTimeout(r, 150));
  await M.User.update({ free_tests_expire_at: past() }, { where: { id: u.id } });
  ctl.gate = null; open();
  const r = await p;
  assert.strictEqual(r.status, 403, JSON.stringify(r.json)); assert.strictEqual(r.json.reason, 'free_tests_expired');
  assert.strictEqual(await left(u), 5); assert.strictEqual(await M.ExamAttempt.count({ where: { user_id: u.id } }), 0);
});

test('out of tests is still 402, expired or not (the expiry answer is only for a balance that exists)', async () => {
  const { u, token } = await newUser({ tests_remaining: 0, free_tests_expire_at: past() });
  assert.strictEqual((await start(token, (await sched(u)).id)).status, 402);
});

test('an active paid plan is never blocked by a stale free expiry (admin set the plan without clearing it)', async () => {
  const { u, token } = await paid(); await M.User.update({ free_tests_expire_at: past() }, { where: { id: u.id } });
  assert.strictEqual((await start(token, (await sched(u)).id)).status, 200);
});

test('buying a pack after the free window CLOSED: the unused free tests are dead (not revived), only the pack tests count, and the free deadline is cleared', async () => {
  const { u, token } = await newUser({ free_tests_expire_at: past() });
  assert.strictEqual((await start(token, (await sched(u)).id)).status, 403);
  await buy(u, 'starter');
  const row = await M.User.findByPk(u.id);
  assert.strictEqual(row.free_tests_expire_at, null); assert.strictEqual(row.tests_remaining, payments.PLANS.starter.tests, 'the 5 unused free tests ended with the free period: 5, not 5 + 5'); assert.strictEqual(row.plan_type, 'starter');
  assert.strictEqual((await start(token, (await sched(u)).id)).status, 200);
  // The pack's validity lapses later: its tests end with it (pack-expiry.test.js covers the rule); there is still no FREE expiry to hit, so the answer is the pack one.
  await M.User.update({ plan_expiry: past() }, { where: { id: u.id } });
  assert.strictEqual(payments.paidActive(await M.User.findByPk(u.id)), false);
  { const r = await start(token, (await sched(u)).id); assert.strictEqual(r.status, 403); assert.strictEqual(r.json.reason, 'pack_expired'); }
});

test('buying a pack while the free window is still OPEN: the free tests ride on the pack period (added to the pack tests)', async () => {
  const { u } = await newUser({ tests_remaining: 3, free_tests_expire_at: new Date(Date.now() + 5 * day) });
  await buy(u, 'starter');
  const row = await M.User.findByPk(u.id);
  assert.strictEqual(row.free_tests_expire_at, null); assert.strictEqual(row.tests_remaining, 3 + payments.PLANS.starter.tests); assert.strictEqual(row.plan_type, 'starter');
});

test('Monthly Plus: buying it adds 21 tests, sets plan_type plus for 30 days and clears the free expiry', async () => {
  const { u } = await newUser({ tests_remaining: 0, free_tests_expire_at: past() });
  await buy(u, 'plus');
  const row = await M.User.findByPk(u.id);
  assert.strictEqual(row.plan_type, 'plus'); assert.strictEqual(row.tests_remaining, 21); assert.strictEqual(row.free_tests_expire_at, null);
  assert.ok(Math.abs(new Date(row.plan_expiry).getTime() - (Date.now() + 30 * day)) < 60000);
  assert.strictEqual(payments.tutorAllowed(row), true, 'Monthly Plus includes the tutor');
});

test('freeTestsExpired / paidActive: boundaries, NULL, and a user still carrying the retired elite plan', () => {
  const { freeTestsExpired, paidActive, PLANS } = payments;
  assert.strictEqual(freeTestsExpired({ plan_type: 'free', free_tests_expire_at: null }), false);
  assert.strictEqual(freeTestsExpired({ plan_type: 'free', free_tests_expire_at: past() }), true);
  assert.strictEqual(freeTestsExpired({ plan_type: 'free', free_tests_expire_at: new Date(Date.now() + 1000) }), false);
  assert.strictEqual(freeTestsExpired({ plan_type: 'free', free_tests_expire_at: past().toISOString() }), true, 'string dates (JSON round trip)');
  assert.strictEqual(freeTestsExpired(null), false);
  assert.strictEqual(freeTestsExpired({ plan_type: 'annual', plan_expiry: new Date(Date.now() + day), free_tests_expire_at: past() }), false);
  assert.strictEqual(freeTestsExpired({ plan_type: 'annual', plan_expiry: past(), free_tests_expire_at: past() }), true, 'a lapsed plan with a stale free expiry is a free account again');
  // elite has no PLANS row: nothing throws, and it counts as an active paid plan while its expiry is open or in the future
  assert.strictEqual(PLANS.elite, undefined);
  assert.strictEqual(paidActive({ plan_type: 'elite', plan_expiry: null }), true);
  assert.strictEqual(paidActive({ plan_type: 'elite', plan_expiry: past() }), false);
  assert.strictEqual(paidActive({ plan_type: 'free' }), false); assert.strictEqual(paidActive(undefined), false);
});

test('a user carrying plan_type elite can still start a test', async () => {
  const { u, token } = await newUser({ plan_type: 'elite', plan_expiry: null, tests_remaining: 9999 });
  assert.strictEqual((await start(token, (await sched(u)).id)).status, 200);
});

test('PAYMENTS_LIVE not true: nothing is enforced (an expired deadline does not block /start); NULL deadline is no expiry either way; the column is still stamped', async () => {
  const was = process.env.PAYMENTS_LIVE; process.env.PAYMENTS_LIVE = 'false';
  try {
    assert.strictEqual(payments.paymentsLive(), false);
    assert.strictEqual(payments.freeTestsExpired({ plan_type: 'free', free_tests_expire_at: past() }), false);
    const { u, token } = await newUser({ free_tests_expire_at: past() });
    assert.strictEqual((await start(token, (await sched(u)).id)).status, 200);
    assert.strictEqual(await left(u), 4);
    delete process.env.PAYMENTS_LIVE; assert.strictEqual(payments.paymentsLive(), false, 'unset means off');
  } finally { process.env.PAYMENTS_LIVE = was; }
  assert.strictEqual(payments.freeTestsExpired({ plan_type: 'free', free_tests_expire_at: null }), false, 'NULL is no expiry while live too');
});

test('reopenedDeadline: only a free account whose deadline has passed gets a fresh 30 days', () => {
  const { reopenedDeadline } = payments;
  const near = (d) => Math.abs(d.getTime() - (Date.now() + 30 * day)) < 60000;
  assert.ok(near(reopenedDeadline({ plan_type: 'free', free_tests_expire_at: past() })));
  for (const u of [{ plan_type: 'free', free_tests_expire_at: new Date(Date.now() + day) }, { plan_type: 'free', free_tests_expire_at: null }, { plan_type: 'monthly', free_tests_expire_at: past() }, null]) assert.strictEqual(reopenedDeadline(u), null);
});
