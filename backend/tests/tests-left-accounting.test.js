// Credit accounting end to end, in the order of a real beta tester's history: 5 free tests, three kinds of start (instant, generate-leave-return,
// schedule-now), a Starter pack bought with free tests still unspent, a fourth paper. Exactly one credit per PAPER STARTED (not per submit), and
// the number every endpoint shows (dashboard) is the stored balance while the pack is live.
process.env.PAYMENTS_LIVE = 'true';
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const f = require('./exam-fixture');
f.install(before, after);
const { M, newUser, sched, start, submit, call, urls, dashboard, left, answersOf } = f;
const payments = require('../routes/payments');
const { userView, testsLeft } = require('../utils/packTests');
const day = 86400000;
const snap = (id) => { const p = payments.PLANS[id]; return { plan_id: id, plan_tests: p.tests, plan_validity_days: p.validity_days, plan_price: p.price, plan_name: p.name }; };
const buy = async (u, id) => {
  const price = payments.PLANS[id].price;
  const tx = await M.Transaction.create({ user_id: u.id, razorpay_order_id: 'order_TL1', amount: price, amount_with_gst: price, type: 'plan_purchase', status: 'success', metadata: snap(id), invoice_number: 'PP-TL1' });
  const mail = require('../utils/email'); const send = mail.sendMail; mail.sendMail = async () => ({ sent: false });
  try { return await payments.activatePlan({ user: await M.User.findByPk(u.id), transaction: tx, metadata: snap(id), paymentId: 'pay_TL', isMock: true }); } finally { mail.sendMail = send; }
};
const shown = async (token) => (await dashboard(token)).json.user.tests_remaining;

test('5 free -> instant, generate+leave+return, schedule-now -> Starter -> 4th paper: one credit per paper started, dashboard agrees at every step', async () => {
  await M.ExamCategory.create({ id: 'jee', name: 'JEE Main' });
  const { u, token } = await newUser({ free_tests_expire_at: new Date(Date.now() + 30 * day) });
  assert.strictEqual(await shown(token), 5);

  // 1. instant: start + submit
  const s1 = await sched(u); const a1 = await start(token, s1.id);
  assert.strictEqual(a1.status, 200); assert.strictEqual(await left(u), 4);
  assert.strictEqual((await submit(token, a1.json.attempt_id, answersOf({ right: 3, wrong: 0 }))).status, 200);
  assert.strictEqual(await left(u), 4, 'submitting takes nothing more'); assert.strictEqual(await shown(token), 4);

  // 2. generate, leave, come back through Home's Start (same row, resume), then submit
  const s2 = await sched(u); const a2 = await start(token, s2.id);
  assert.strictEqual(await left(u), 3);
  assert.strictEqual((await start(token, s2.id)).status, 200); assert.strictEqual(await left(u), 3, 'returning to the paper is free');
  await submit(token, a2.json.attempt_id, answersOf({ right: 1, wrong: 2 }));
  assert.strictEqual(await left(u), 3); assert.strictEqual(await shown(token), 3);

  // 3. schedule "start now" through the real route: scheduling charges nothing, the start charges once
  const sc = await call(token, 'POST', `${urls.exams}/schedule`, { exam_category_id: 'jee', difficulty: 'Easy', num_questions: 15, language: 'en' });
  assert.strictEqual(sc.status, 201, JSON.stringify(sc.json)); assert.strictEqual(await left(u), 3, 'scheduling is free');
  const a3 = await start(token, sc.json.scheduled_exam.id);
  assert.strictEqual(a3.status, 200); assert.strictEqual(await left(u), 2);
  await submit(token, a3.json.attempt_id, answersOf({ right: 5, wrong: 0 }));
  assert.strictEqual(await left(u), 2); assert.strictEqual(await shown(token), 2);

  // Starter with 2 free tests unspent: they ride on the pack, 2 + 5 = 7, and the dashboard shows 7
  await buy(u, 'starter');
  const row = await M.User.findByPk(u.id);
  assert.strictEqual(row.tests_remaining, 2 + payments.PLANS.starter.tests); assert.strictEqual(row.free_tests_expire_at, null);
  assert.strictEqual(testsLeft(row), 7); assert.strictEqual(userView(row).tests_remaining, 7); assert.strictEqual(await shown(token), 7);

  // 4th paper
  const s4 = await sched(u);
  const a4 = await start(token, s4.id);
  assert.strictEqual(a4.status, 200); assert.strictEqual(await left(u), 6);
  await submit(token, a4.json.attempt_id, answersOf({ right: 0, wrong: 5 }));
  assert.strictEqual(await left(u), 6); assert.strictEqual(await shown(token), 6, '5 free + 5 pack - 4 papers = 6');
  assert.strictEqual((await M.User.findByPk(u.id)).total_tests, 4);
  assert.strictEqual(await M.ExamAttempt.count({ where: { user_id: u.id, status: 'submitted' } }), 4);
});

test('a paper started and never finished still costs its credit (the "extra" test a student does not see in Tests completed)', async () => {
  const { u, token } = await newUser({ plan_type: 'starter', plan_expiry: new Date(Date.now() + 30 * day), tests_remaining: 7 });
  const done = await start(token, (await sched(u)).id); await submit(token, done.json.attempt_id, answersOf({ right: 2, wrong: 0 }));
  await start(token, (await sched(u)).id);   // generated, "ready", never opened or submitted
  assert.strictEqual(await left(u), 5); assert.strictEqual(await shown(token), 5);
  assert.strictEqual(await M.ExamAttempt.count({ where: { user_id: u.id, status: 'submitted' } }), 1, 'only one completed');
});
