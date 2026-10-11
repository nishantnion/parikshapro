// The tests that come with a paid pack are valid only for the pack's period (plan_expiry): 30 days for Starter / Monthly / Plus, 90 for the
// 3 Month pack, 365 for Annual. After that the leftover balance is unusable (403 pack_expired), shown as 0 everywhere, and not revived by buying again.
// A paid plan with NO expiry (admin-granted) never expires. Free accounts keep free-expiry.test.js's rule.
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const f = require('./exam-fixture');
f.install(before, after);
const { M, ctl, newUser, paid, sched, start, left, call, dashboard, urls } = f;
const express = require('express');
const payments = require('../routes/payments');
const { packExpired, testsLeft, userView } = require('../utils/packTests');
const { runPlanExpiry } = require('../utils/notifyJobs');
const day = 86400000;
const past = (ms = 1000) => new Date(Date.now() - ms);
const MSG = 'Your pack has expired, so its remaining tests ended. Pick a pack to continue.';
const ended = (extra = {}) => newUser({ plan_type: 'monthly', plan_expiry: past(), tests_remaining: 7, ...extra });
let k = 0;
const snap = (id) => { const p = payments.PLANS[id]; return { plan_id: id, plan_tests: p.tests, plan_validity_days: p.validity_days, plan_price: p.price, plan_name: p.name }; };
// createdAt: when the student started the purchase (the order's created_at); the activation itself lands "now"
const buy = async (u, plan_id, createdAt) => {
  k++;
  const price = payments.PLANS[plan_id].price;
  const tx = await M.Transaction.create({ user_id: u.id, razorpay_order_id: `order_PX${k}`, amount: price, amount_with_gst: price, type: 'plan_purchase', status: 'success', metadata: snap(plan_id), invoice_number: `PP-PX${k}`, ...(createdAt ? { created_at: createdAt } : {}) });
  const mail = require('../utils/email'); const send = mail.sendMail; mail.sendMail = async () => ({ sent: false });
  try { return await payments.activatePlan({ user: await M.User.findByPk(u.id), transaction: tx, metadata: snap(plan_id), paymentId: 'pay_PX', isMock: true }); } finally { mail.sendMail = send; }
};
const near = (d, ms) => Math.abs(new Date(d).getTime() - ms) < 60000;

test('an ended pack cannot start: 403 pack_expired with the exact message, no AI call, no credit taken, no attempt, row not stuck', async () => {
  const { u, token } = await ended();
  const s = await sched(u); const calls = ctl.aiCalls;
  const r = await start(token, s.id);
  assert.strictEqual(r.status, 403); assert.strictEqual(r.json.error, MSG); assert.strictEqual(r.json.reason, 'pack_expired');
  assert.strictEqual(ctl.aiCalls, calls, 'refused before generation');
  assert.strictEqual(await left(u), 7, 'stored balance untouched (kept for support)');
  assert.strictEqual(await M.ExamAttempt.count({ where: { user_id: u.id } }), 0);
  assert.strictEqual((await M.ScheduledExam.findByPk(s.id)).status, 'active');
});

test('an ended pack cannot schedule either; with a zero balance it is the plain 402, not the expiry message', async () => {
  const { token } = await ended();
  const r = await call(token, 'POST', `${urls.exams}/schedule`, { exam_category_id: 'jee', difficulty: 'Easy', num_questions: 15, language: 'en' });
  assert.strictEqual(r.status, 403); assert.strictEqual(r.json.reason, 'pack_expired');
  const z = await ended({ tests_remaining: 0 });
  assert.strictEqual((await start(z.token, (await sched(z.u)).id)).status, 402);
});

test('an active pack starts and is charged; a paid plan with NO expiry (admin-granted) never expires', async () => {
  const a = await paid();
  assert.strictEqual((await start(a.token, (await sched(a.u)).id)).status, 200); assert.strictEqual(await left(a.u), 4);
  const n = await newUser({ plan_type: 'annual', plan_expiry: null, tests_remaining: 3 });
  assert.strictEqual((await start(n.token, (await sched(n.u)).id)).status, 200); assert.strictEqual(await left(n.u), 2);
  const e = await newUser({ plan_type: 'elite', plan_expiry: null, tests_remaining: 9999 });
  assert.strictEqual((await start(e.token, (await sched(e.u)).id)).status, 200);
});

test('boundary: the instant of plan_expiry is already expired (same as paidActive); one second ahead is not', () => {
  const t = new Date(); // by the time packExpired runs, now >= t
  assert.strictEqual(packExpired({ plan_type: 'monthly', plan_expiry: t }), true);
  assert.strictEqual(packExpired({ plan_type: 'monthly', plan_expiry: new Date(Date.now() + 2000) }), false);
  assert.strictEqual(payments.paidActive({ plan_type: 'monthly', plan_expiry: t }), false, 'the two helpers agree');
  assert.strictEqual(packExpired({ plan_type: 'free', plan_expiry: past() }), false, 'free is never a pack');
  assert.strictEqual(packExpired({ plan_type: 'monthly', plan_expiry: null }), false);
  assert.strictEqual(packExpired(null), false);
  assert.strictEqual(testsLeft({ plan_type: 'monthly', plan_expiry: t, tests_remaining: 9 }), 0);
  assert.strictEqual(testsLeft({ plan_type: 'free', tests_remaining: 4 }), 4);
  assert.strictEqual(testsLeft({ plan_type: 'free', tests_remaining: -3 }), 0, 'never negative');
});

test('boundary in the SQL predicate the charge uses: plan_expiry == now is refused, one millisecond later is allowed', async () => {
  const { Op } = require('sequelize'); const { packLive } = require('../utils/packTests');
  const T = new Date(Date.now() + 60000);
  const { u } = await newUser({ plan_type: 'plus', plan_expiry: T, tests_remaining: 2 });
  const charge = (now) => M.User.update({ tests_remaining: M.sequelize.literal('tests_remaining - 1') }, { where: { [Op.and]: [{ id: u.id, tests_remaining: { [Op.gt]: 0 } }, packLive(now)] } }).then(r => r[0]);
  assert.strictEqual(await charge(T), 0, 'now == plan_expiry: expired');
  assert.strictEqual(await charge(new Date(T.getTime() + 1)), 0, 'after: expired');
  assert.strictEqual(await left(u), 2, 'nothing was spent');
  assert.strictEqual(await charge(new Date(T.getTime() - 1)), 1, 'one ms before: live');
  assert.strictEqual(await left(u), 1);
});

test('the race: two parallel /start on one credit of an ended pack (expiry flips while both generate) never both succeed, and never overspend', async () => {
  const { u, token } = await newUser({ plan_type: 'monthly', plan_expiry: new Date(Date.now() + day), tests_remaining: 1 });
  const a = await sched(u), b = await sched(u);
  let open; ctl.gate = new Promise(r => { open = r; });
  const pa = start(token, a.id), pb = start(token, b.id);
  await new Promise(r => setTimeout(r, 200));
  await M.User.update({ plan_expiry: past() }, { where: { id: u.id } });
  ctl.gate = null; open();
  const rs = await Promise.all([pa, pb]);
  assert.strictEqual(rs.filter(r => r.status === 200).length, 0, JSON.stringify(rs.map(r => [r.status, r.json.reason])));
  assert.strictEqual(await left(u), 1); assert.strictEqual(await M.ExamAttempt.count({ where: { user_id: u.id } }), 0);
});

test('the same race on a LIVE pack with one credit: exactly one wins, the balance never goes below 0', async () => {
  const { u, token } = await newUser({ plan_type: 'monthly', plan_expiry: new Date(Date.now() + day), tests_remaining: 1 });
  const a = await sched(u), b = await sched(u);
  const rs = await Promise.all([start(token, a.id), start(token, b.id)]);
  assert.strictEqual(rs.filter(r => r.status === 200).length, 1, JSON.stringify(rs.map(r => [r.status, r.json.reason || r.json.error])));
  assert.strictEqual(await left(u), 0);
});

test('an attempt already in progress still resumes after the pack ends (it was paid for); a new paper is refused', async () => {
  const { u, token } = await newUser({ plan_type: 'monthly', plan_expiry: new Date(Date.now() + day), tests_remaining: 3 });
  const s = await sched(u);
  assert.strictEqual((await start(token, s.id)).status, 200);
  await M.User.update({ plan_expiry: past() }, { where: { id: u.id } });
  assert.strictEqual((await start(token, s.id)).status, 200); assert.strictEqual(await left(u), 2);
  assert.strictEqual((await start(token, (await sched(u)).id)).status, 403);
});

// ── buying ──
test('validity per pack: Starter / Monthly / Plus 30 days, 3 Month 90, Annual 365, counted from purchase', async () => {
  for (const [id, days] of [['starter', 30], ['monthly', 30], ['plus', 30], ['semester', 90], ['annual', 365]]) {
    const { u } = await newUser({ tests_remaining: 0 });
    await buy(u, id);
    const row = await M.User.findByPk(u.id);
    assert.ok(near(row.plan_expiry, Date.now() + days * day), `${id} ${days} days`); assert.strictEqual(row.tests_remaining, payments.PLANS[id].tests);
  }
});

test('stacking: a running pack + another pack: the LATER expiry wins, tests add up', async () => {
  const soon = Date.now() + 10 * day;
  const { u } = await newUser({ plan_type: 'monthly', plan_expiry: new Date(soon), tests_remaining: 3 });
  const r = await buy(u, 'annual');
  const row = await M.User.findByPk(u.id);
  assert.ok(near(row.plan_expiry, Date.now() + 365 * day)); assert.strictEqual(row.tests_remaining, 3 + 120); assert.strictEqual(row.plan_type, 'annual');
  assert.ok(near(r.expiresAt, Date.now() + 365 * day));
});

test('stacking never shortens: buying a 30-day pack on top of a running annual keeps the annual end date AND the annual plan (tutor, levels)', async () => {
  const far = Date.now() + 300 * day;
  const { u } = await newUser({ plan_type: 'annual', plan_expiry: new Date(far), tests_remaining: 10 });
  await buy(u, 'starter');
  const row = await M.User.findByPk(u.id);
  assert.ok(near(row.plan_expiry, far)); assert.strictEqual(row.tests_remaining, 15); assert.strictEqual(row.plan_type, 'annual');
  assert.strictEqual(await M.Subscription.count({ where: { user_id: u.id, plan_type: 'starter' } }), 1, 'the purchase itself is still recorded');
});

test('a bigger pack that ENDS BEFORE the new one does not keep its plan: Starter on a nearly-ended Plus gives Starter (no tutor) for the new period', async () => {
  const { u } = await newUser({ plan_type: 'plus', plan_expiry: new Date(Date.now() + 2 * day), tests_remaining: 4 });
  await buy(u, 'starter');
  const row = await M.User.findByPk(u.id);
  assert.strictEqual(row.plan_type, 'starter'); assert.ok(near(row.plan_expiry, Date.now() + 30 * day)); assert.strictEqual(row.tests_remaining, 9);
  const was = process.env.PAYMENTS_LIVE; process.env.PAYMENTS_LIVE = 'true';
  try { assert.strictEqual(payments.tutorAllowed(row), false, 'Starter has no tutor'); } finally { if (was === undefined) delete process.env.PAYMENTS_LIVE; else process.env.PAYMENTS_LIVE = was; }
});

test('a bigger pack that lasts at least as long as the new one keeps its plan; one that ends earlier does not', async () => {
  const a = await newUser({ plan_type: 'plus', plan_expiry: new Date(Date.now() + 30 * day + 5000), tests_remaining: 1 });
  await buy(a.u, 'starter'); assert.strictEqual((await M.User.findByPk(a.u.id)).plan_type, 'plus');
  const b = await newUser({ plan_type: 'plus', plan_expiry: new Date(Date.now() + 29 * day), tests_remaining: 1 });
  await buy(b.u, 'starter'); assert.strictEqual((await M.User.findByPk(b.u.id)).plan_type, 'starter');
});

test('stacking: a smaller running pack is replaced by a bigger one, and a same-size pack extends it', async () => {
  const a = await newUser({ plan_type: 'starter', plan_expiry: new Date(Date.now() + 2 * day), tests_remaining: 1 });
  await buy(a.u, 'plus'); assert.strictEqual((await M.User.findByPk(a.u.id)).plan_type, 'plus');
  const b = await newUser({ plan_type: 'monthly', plan_expiry: new Date(Date.now() + 5 * day), tests_remaining: 1 });
  await buy(b.u, 'monthly'); const row = await M.User.findByPk(b.u.id);
  assert.ok(near(row.plan_expiry, Date.now() + 30 * day)); assert.strictEqual(row.tests_remaining, 21);
});

test('an ENDED pack: its leftover tests are not revived by buying again; the balance restarts from the new pack', async () => {
  const { u, token } = await ended({ tests_remaining: 7 });
  assert.strictEqual((await start(token, (await sched(u)).id)).status, 403);
  await buy(u, 'starter');
  const row = await M.User.findByPk(u.id);
  assert.strictEqual(row.tests_remaining, payments.PLANS.starter.tests, '5, not 7 + 5'); assert.ok(near(row.plan_expiry, Date.now() + 30 * day)); assert.strictEqual(row.plan_type, 'starter');
  assert.strictEqual((await start(token, (await sched(u)).id)).status, 200);
});

test('a paid plan with NO expiry that buys a pack is not shortened: it stays without an expiry', async () => {
  const { u } = await newUser({ plan_type: 'plus', plan_expiry: null, tests_remaining: 2 });
  await buy(u, 'starter');
  const row = await M.User.findByPk(u.id);
  assert.strictEqual(row.plan_expiry, null); assert.strictEqual(row.tests_remaining, 7); assert.strictEqual(row.plan_type, 'plus');
});

test('two purchases at once on one account: both credited, expiry and balance consistent', async () => {
  const { u } = await newUser({ tests_remaining: 0 });
  await Promise.all([buy(u, 'starter'), buy(u, 'monthly')]);
  const row = await M.User.findByPk(u.id);
  assert.strictEqual(row.tests_remaining, 25); assert.ok(near(row.plan_expiry, Date.now() + 30 * day)); assert.strictEqual(await M.Subscription.count({ where: { user_id: u.id } }), 2);
});

// ── what the client sees ──
test('payloads carry the EFFECTIVE balance in tests_remaining (old apps) plus pack_expired / tests_expired; admin lists keep the stored number', async () => {
  const { u, token } = await ended({ tests_remaining: 7 });
  const d = (await dashboard(token)).json.user;
  assert.strictEqual(d.tests_remaining, 0); assert.strictEqual(d.pack_expired, true); assert.strictEqual(d.tests_expired, 7);
  const p = (await call(token, 'GET', `${urls.user}/profile`)).json.user;
  assert.strictEqual(p.tests_remaining, 0); assert.strictEqual(p.pack_expired, true);
  assert.strictEqual(p.password_hash, undefined);
  const live = await paid();
  const dl = (await dashboard(live.token)).json.user;
  assert.strictEqual(dl.tests_remaining, 5); assert.strictEqual(dl.pack_expired, false); assert.strictEqual(dl.tests_expired, 0);
  const fr = (await dashboard((await newUser()).token)).json.user;
  assert.strictEqual(fr.tests_remaining, 5); assert.strictEqual(fr.pack_expired, false);
  assert.strictEqual((await M.User.findByPk(u.id)).tests_remaining, 7, 'serialising never writes');
  assert.strictEqual(userView(await M.User.findByPk(u.id)).tests_remaining, 0);
});

test('GET /auth/me and POST /auth/login show 0 for an ended pack', async () => {
  const app = express(); app.use(express.json()); app.use('/api/auth', require('../routes/auth'));
  const srv = await new Promise(r => { const s = app.listen(0, () => r(s)); });
  try {
    const base = `http://127.0.0.1:${srv.address().port}/api/auth`;
    const bcrypt = require('bcryptjs');
    const { u, token } = await ended({ tests_remaining: 7, password_hash: await bcrypt.hash('Passw0rd!x', 4) });
    const me = (await call(token, 'GET', `${base}/me`)).json.user;
    assert.strictEqual(me.tests_remaining, 0); assert.strictEqual(me.pack_expired, true); assert.strictEqual(me.tests_expired, 7);
    const lg = await fetch(`${base}/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: u.email, password: 'Passw0rd!x' }) });
    const j = await lg.json();
    assert.strictEqual(lg.status, 200, JSON.stringify(j)); assert.strictEqual(j.user.tests_remaining, 0); assert.strictEqual(j.user.pack_expired, true);
  } finally { srv.close(); }
});

// ── the reminder ──
test('the plan-expiring notice says how many tests will expire (effective balance, no extra personal data)', async () => {
  const { u } = await newUser({ plan_type: 'monthly', plan_expiry: new Date(Date.now() + 2 * day), tests_remaining: 4 });
  const z = await newUser({ plan_type: 'monthly', plan_expiry: new Date(Date.now() + 2 * day), tests_remaining: 0 });
  await runPlanExpiry();
  const n = await M.Notification.findOne({ where: { user_id: u.id, type: 'plan_expiry' } });
  assert.match(n.body, /The 4 tests you have left expire with it\. Renew before then to keep them\./);
  assert.ok(!n.body.includes('@'));
  const nz = await M.Notification.findOne({ where: { user_id: z.u.id, type: 'plan_expiry' } });
  assert.ok(nz && !/expire with it/.test(nz.body), 'no balance, no sentence about tests');
});
