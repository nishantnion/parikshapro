// DELETE /api/user/account against the SQLite harness. Fake @example.test users only.
//
// Foreign keys are ON here, but Sequelize gives every non-null association FK `ON DELETE CASCADE`
// (generated_exams -> scheduled_exams, forum_replies -> forum_posts), and production has no FK
// constraints at all. So a passing count here does not prove the route deletes those children itself:
// the full-deletion test asserts the explicit destroy calls directly instead of trusting the cascade.
//
// Every request goes out with its own random X-Forwarded-For (trust proxy 1, as server.js), so the
// per-IP delete limit is exercised only where a test pins one IP on purpose.
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'account-delete-'));
process.env.QA_SQLITE_FILE = path.join(scratch, 'qa.sqlite');
process.env.JWT_SECRET = 'x'; process.env.JWT_REFRESH_SECRET = 'y';
process.env.BCRYPT_ROUNDS = '4'; process.env.EMAIL_USER = ''; process.env.EMAIL_PASS = '';
// Payments: mock orders (no Razorpay keys) and a webhook secret we can sign with.
process.env.ALLOW_MOCK_PAYMENTS = 'true'; process.env.RAZORPAY_WEBHOOK_SECRET = 'whsec-test';
delete process.env.RAZORPAY_KEY_ID; delete process.env.RAZORPAY_KEY_SECRET;
require('./sqlite-db.js');
const M = require('../models');
const express = require('express');
const crypto = require('node:crypto');
// Every route destructures sendMail at require time, so it is replaced before any route loads.
const mailed = [];
require('../utils/email').sendMail = async ({ subject }) => { mailed.push(subject); return { sent: false, reason: 'test' }; };

let server, base, n = 0;
const rnd = () => 1 + crypto.randomInt(250);
const call = async (method, url, { token, body, ip } = {}) => {
  const r = await fetch(base + url, { method, headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': ip || `10.${rnd()}.${rnd()}.${rnd()}`, ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text();
  let json = null; try { json = JSON.parse(text); } catch {}
  return { status: r.status, json, text };
};
const del = (token, body) => call('DELETE', '/user/account', { token, body });
// A real account through /register, so the password hash is a real bcrypt hash.
const signup = async (password = 'correct-horse-1') => {
  n++;
  const email = `student${n}@example.test`;
  const r = await call('POST', '/auth/register', { body: { name: `Test Student${'abcdefghij'[n % 10]}`, email, password } });
  assert.strictEqual(r.status, 201, r.text);
  return { id: r.json.user.id, email, password, access: r.json.tokens.access, refresh: r.json.tokens.refresh };
};
const attempt = async (uid, pct) => {
  const s = await M.ScheduledExam.create({ user_id: uid, exam_category_id: 'jee', scheduled_at: new Date(), status: 'completed' });
  const g = await M.GeneratedExam.create({ scheduled_exam_id: s.id, exam_data: { sections: [] }, total_marks: 4, total_questions: 1 });
  const a = await M.ExamAttempt.create({ user_id: uid, generated_exam_id: g.id, exam_category_id: 'jee', status: 'submitted', percentage: pct, submitted_at: new Date(), answers: { '0-0': 'A' } });
  return { s, g, a };
};
const counts = async (uid) => ({
  scheduled: await M.ScheduledExam.count({ where: { user_id: uid } }),
  attempts: await M.ExamAttempt.count({ where: { user_id: uid } }),
  enrolments: await M.ContestEnrollment.count({ where: { user_id: uid } }),
  posts: await M.ForumPost.count({ where: { user_id: uid } }),
  replies: await M.ForumReply.count({ where: { user_id: uid } }),
  votes: await M.ForumVote.count({ where: { user_id: uid } }),
  notes: await M.StudyNote.count({ where: { created_by: uid } }),
  notifications: await M.Notification.count({ where: { user_id: uid } }),
  devices: await M.DeviceToken.count({ where: { user_id: uid } }),
  mentor: await M.MentorRequest.count({ where: { user_id: uid } }),
  flags: await M.QuestionFlag.count({ where: { user_id: uid } }),
  badges: await M.UserBadge.count({ where: { user_id: uid } }),
  referrals: await M.Referral.count({ where: { referrer_id: uid } }) + await M.Referral.count({ where: { referee_id: uid } }),
  usage: await M.UsageCounter.count({ where: { scope: uid } }),
});

before(async () => {
  await M.sequelize.sync();
  await M.ExamCategory.create({ id: 'jee', name: 'JEE Main' });
  const app = express();
  app.set('trust proxy', 1);
  app.use('/api/payments/webhook', express.raw({ type: 'application/json' })); // as server.js: signed raw bytes
  app.use(express.json());
  app.use('/api/auth', require('../routes/auth'));
  app.use('/api/payments', require('../routes/payments'));
  app.use('/api/user', require('../routes/account'));
  app.use('/api/rankings', require('../routes/rankings').router);
  app.use('/api/admin', require('../routes/misc').adminRouter);
  server = await new Promise(r => { const s = app.listen(0, () => r(s)); });
  base = `http://127.0.0.1:${server.address().port}/api`;
});
after(async () => { server.close(); await M.sequelize.close(); try { fs.rmSync(scratch, { recursive: true, force: true }); } catch {} });

test('wrong password is 401 wrong_password and changes nothing', async () => {
  const c = await signup();
  const post = await M.ForumPost.create({ user_id: c.id, title: 't', body: 'b' });
  await attempt(c.id, 50);
  const before1 = await counts(c.id);
  const r = await del(c.access, { password: 'not-my-password' });
  assert.strictEqual(r.status, 401, r.text);
  assert.strictEqual(r.json.reason, 'wrong_password');
  const u = await M.User.findByPk(c.id);
  assert.strictEqual(u.email, c.email);
  assert.notStrictEqual(u.name, 'Deleted user');
  assert.ok(u.refresh_token);
  assert.ok(await M.ForumPost.findByPk(post.id));
  assert.deepStrictEqual(await counts(c.id), before1);
  const me = await call('GET', '/auth/me', { token: c.access });
  assert.strictEqual(me.status, 200, 'still signed in');
  assert.ok(me.json.user.free_tests_expire_at, '/auth/me carries the free-test deadline');
  const li = await call('POST', '/auth/login', { body: { email: c.email, password: c.password } });
  assert.strictEqual(new Date(li.json.user.free_tests_expire_at).getTime(), new Date(me.json.user.free_tests_expire_at).getTime(), 'and so does login');
});

test('password that is an array, an object, missing or empty is 400 and is never echoed back', async () => {
  const c = await signup();
  for (const password of [[c.password, 'x'], { $ne: 1 }, undefined, '']) {
    const r = await del(c.access, password === undefined ? {} : { password });
    assert.strictEqual(r.status, 400, `${JSON.stringify(password)} -> ${r.text}`);
    assert.ok(!r.text.includes(c.password), 'the submitted value must not be in the response');
  }
  assert.strictEqual((await M.User.findByPk(c.id)).email, c.email);
});

test('no token is 401; an admin account is refused with 403', async () => {
  assert.strictEqual((await del(null, { password: 'x' })).status, 401);
  const a = await signup();
  await M.User.update({ role: 'admin' }, { where: { id: a.id } });
  const r = await del(a.access, { password: a.password });
  assert.strictEqual(r.status, 403, r.text);
  assert.strictEqual((await M.User.findByPk(a.id)).email, a.email);
});

test('correct password: anonymised, data deleted, payments kept without personal fields, sessions dead, rankings exclude, idempotent', async () => {
  const a = await signup();
  const b = await signup();
  await M.User.update({ state: 'Delhi', avatar_url: 'https://example.test/a.png' }, { where: { id: a.id } });
  const oldCode = (await M.User.findByPk(a.id)).referral_code;

  // Exams + rankings: both students ranked in JEE.
  const ea = await attempt(a.id, 90);
  const eb = await attempt(b.id, 40);
  const r0 = await call('GET', '/rankings?exam=jee', { token: b.access });
  assert.strictEqual(r0.status, 200, r0.text);
  const t0 = r0.json.total; // earlier tests' students are ranked too
  assert.ok(r0.json.top.some(t => t.score === 90), 'A (the only 90%) is ranked before');

  // Forum: A's post with B's reply and B's vote under it; A's reply and votes on B's post.
  const pA = await M.ForumPost.create({ user_id: a.id, title: 'A post', body: 'A body', reply_count: 1, upvotes: 1 });
  const rB1 = await M.ForumReply.create({ post_id: pA.id, user_id: b.id, body: 'B on A' });
  await M.ForumVote.create({ user_id: b.id, target_id: pA.id, target_type: 'post', vote: 'up' });
  await M.ForumVote.create({ user_id: b.id, target_id: rB1.id, target_type: 'reply', vote: 'up' });
  const pB = await M.ForumPost.create({ user_id: b.id, title: 'B post', body: 'B body', reply_count: 2, upvotes: 1, downvotes: 0 });
  const rA1 = await M.ForumReply.create({ post_id: pB.id, user_id: a.id, body: 'A on B' });
  const rB2 = await M.ForumReply.create({ post_id: pB.id, user_id: b.id, body: 'B on B', upvotes: 1 });
  await M.ForumVote.create({ user_id: a.id, target_id: pB.id, target_type: 'post', vote: 'up' });
  await M.ForumVote.create({ user_id: a.id, target_id: rB2.id, target_type: 'reply', vote: 'up' });
  const pB3 = await M.ForumPost.create({ user_id: b.id, title: 'B post 2', body: 'B body 2', upvotes: 0, downvotes: 2 });
  await M.ForumVote.create({ user_id: a.id, target_id: pB3.id, target_type: 'post', vote: 'down' });

  // Everything else that is A's.
  const contest = await M.Contest.create({ title: 'C' });
  await M.ContestEnrollment.create({ contest_id: contest.id, user_id: a.id, attempt_id: ea.a.id, score: 10 });
  await M.StudyNote.create({ topic: 'Optics', created_by: a.id, is_public: false });
  await M.DeviceToken.create({ user_id: a.id, token: 'fcm-token-a', platform: 'android' });
  const mentor = await M.Mentor.create({ name: 'Mentor' });
  await M.MentorRequest.create({ user_id: a.id, mentor_id: mentor.id, message: 'hello, my school is ...', pending_key: `${a.id}:${mentor.id}` });
  // A question both A and B answered and flagged: 2 counting flags. A's goes, B's stays -> flag_count 1.
  const q = await M.QuestionBank.create({ series_id: 'imo', class_level: 5, section_name: 'Maths', question: 'q?', correct: 'A', content_hash: crypto.randomUUID(), review_status: 'approved', flag_count: 2 });
  await M.ExamAttempt.update({ answers: [{ bankId: q.id, answered: true }] }, { where: { id: [ea.a.id, eb.a.id] } });
  await M.QuestionFlag.create({ bank_question_id: q.id, user_id: a.id, attempt_id: ea.a.id, reason: 'wrong_answer', note: 'my note' });
  await M.QuestionFlag.create({ bank_question_id: q.id, user_id: b.id, attempt_id: eb.a.id, reason: 'wrong_answer' });
  await M.UserBadge.create({ user_id: a.id, badge_type: 'helper' });
  await M.Referral.create({ referrer_id: a.id, referee_id: b.id });
  await M.UsageCounter.create({ scope: a.id, metric: 'ai_requests', day: '2026-10-05', count: 2 });
  const tx = await M.Transaction.create({ user_id: a.id, razorpay_order_id: 'order_TEST1', razorpay_payment_id: 'pay_TEST1', amount: 49, amount_with_gst: 57.82, status: 'success', invoice_number: 'PP-1', metadata: { plan_id: 'monthly', description: 'Monthly Pro', gst_rate: 0.18, razorpay_invoice_url: 'https://rzp.example.test/i/1', email: a.email } });
  const sub = await M.Subscription.create({ user_id: a.id, plan_type: 'monthly', razorpay_subscription_id: 'sub_TEST1', status: 'active', amount_paid: 49 });
  const bBefore = await counts(b.id);

  // Record the explicit child deletes: the SQLite CASCADE would hide a missing one, production has none.
  const destroyed = { gen: [], reply: [] };
  const realGen = M.GeneratedExam.destroy, realReply = M.ForumReply.destroy;
  M.GeneratedExam.destroy = function (o) { destroyed.gen.push(o.where); return realGen.call(this, o); };
  M.ForumReply.destroy = function (o) { destroyed.reply.push(o.where); return realReply.call(this, o); };
  let r;
  try { r = await del(a.access, { password: a.password }); } finally { M.GeneratedExam.destroy = realGen; M.ForumReply.destroy = realReply; }
  assert.strictEqual(r.status, 200, r.text);
  assert.ok(destroyed.gen.some(w => [].concat(w.scheduled_exam_id).includes(ea.s.id)), 'generated exams deleted explicitly, by scheduled id');
  assert.ok(destroyed.reply.some(w => [].concat(w.id).includes(rB1.id) && [].concat(w.id).includes(rA1.id)), 'replies (under A\'s post and A\'s own) deleted explicitly');
  assert.ok(await M.GeneratedExam.findByPk(eb.g.id), 'B\'s generated exam is untouched');
  assert.strictEqual(r.json.deleted, true);
  assert.ok(!r.json.already);
  assert.deepStrictEqual(r.json.retained, ['transactions', 'subscriptions']);
  assert.ok(!r.text.includes(a.email));

  // The row: anonymised, not deleted.
  const u = await M.User.findByPk(a.id);
  assert.strictEqual(u.name, 'Deleted user');
  assert.match(u.email, /^deleted-[0-9a-f]{32}-[0-9a-f]{12}@deleted\.invalid$/);
  assert.ok(!u.email.includes(a.email.split('@')[0]), 'the old address is not readable in the placeholder');
  for (const k of ['avatar_url', 'state', 'referral_code', 'refresh_token', 'otp', 'reset_token', 'google_id', 'google_sub']) assert.strictEqual(u[k], null, k);
  assert.strictEqual(u.rank_hidden, true);
  assert.strictEqual(u.tests_remaining, 0);
  assert.strictEqual(u.free_tests_expire_at, null, 'the free-test deadline is reset with the rest of the placeholder');
  assert.strictEqual(await M.User.count({ where: { referral_code: oldCode } }), 0, 'referral code released');

  // A's data: all gone.
  for (const [k, v] of Object.entries(await counts(a.id))) assert.strictEqual(v, 0, k);
  assert.strictEqual(await M.GeneratedExam.count({ where: { scheduled_exam_id: ea.s.id } }), 0);

  // Forum: A's post took B's reply and votes with it; B's own post lost exactly A's reply and votes.
  assert.strictEqual(await M.ForumPost.findByPk(pA.id), null);
  assert.strictEqual(await M.ForumReply.findByPk(rB1.id), null);
  assert.strictEqual(await M.ForumVote.count({ where: { target_id: [pA.id, rB1.id] } }), 0);
  assert.strictEqual(await M.ForumReply.findByPk(rA1.id), null);
  const pB2 = await M.ForumPost.findByPk(pB.id); const rB2b = await M.ForumReply.findByPk(rB2.id);
  assert.strictEqual(pB2.reply_count, 1);
  assert.strictEqual(pB2.upvotes, 0);
  assert.strictEqual(rB2b.upvotes, 0);
  assert.strictEqual((await M.ForumPost.findByPk(pB3.id)).downvotes, 1, 'A\'s downvote came off');
  const q2 = await M.QuestionBank.findByPk(q.id);
  assert.strictEqual(q2.flag_count, 1, 'recounted without A\'s flag');
  assert.strictEqual(q2.review_status, 'approved');

  // Payments kept, detached.
  const tx2 = await M.Transaction.findByPk(tx.id);
  assert.ok(tx2, 'transaction kept');
  assert.strictEqual(tx2.razorpay_order_id, 'order_TEST1');
  assert.strictEqual(tx2.razorpay_payment_id, 'pay_TEST1');
  assert.strictEqual(tx2.amount, 49);
  assert.strictEqual(tx2.invoice_number, 'PP-1');
  const meta = typeof tx2.metadata === 'string' ? JSON.parse(tx2.metadata) : tx2.metadata;
  assert.deepStrictEqual(meta, { plan_id: 'monthly', description: 'Monthly Pro', gst_rate: 0.18 });
  const sub2 = await M.Subscription.findByPk(sub.id);
  assert.ok(sub2, 'subscription kept');
  assert.strictEqual(sub2.status, 'cancelled');
  assert.strictEqual(sub2.razorpay_subscription_id, 'sub_TEST1');

  // B untouched apart from the referral row that linked them to A.
  const bAfter = await counts(b.id);
  assert.deepStrictEqual({ ...bAfter, referrals: 0, votes: 0, replies: 0 }, { ...bBefore, referrals: 0, votes: 0, replies: 0 });
  assert.ok(await M.ExamAttempt.findByPk(eb.a.id));

  // Sessions: the old access JWT, the old refresh token and the old password are all dead.
  assert.strictEqual((await call('GET', '/auth/me', { token: a.access })).status, 401);
  assert.strictEqual((await call('POST', '/auth/refresh', { body: { refresh_token: a.refresh } })).status, 401);
  assert.strictEqual((await call('POST', '/auth/login', { body: { email: a.email, password: a.password } })).status, 401);
  assert.strictEqual((await call('POST', '/auth/register', { body: { name: 'Sneaky', email: 'deleted-x@deleted.invalid', password: 'whatever1' } })).status, 400, 'nobody can register into the marker domain');

  // Rankings: A is gone at once (the 60s cache is cleared), B is still there.
  const r1 = await call('GET', '/rankings?exam=jee', { token: b.access });
  assert.strictEqual(r1.status, 200, r1.text);
  assert.strictEqual(r1.json.total, t0 - 1);
  assert.ok(!r1.json.top.some(t => t.score === 90), 'A is no longer listed');
  assert.ok(r1.json.top.some(t => t.is_you), 'B still is');

  // Idempotent: a retry with the same session is a 200, and changes nothing.
  const emailAfter = u.email;
  const again = await del(a.access, { password: a.password });
  assert.strictEqual(again.status, 200, again.text);
  assert.strictEqual(again.json.already, true);
  assert.strictEqual((await M.User.findByPk(a.id)).email, emailAfter);
  assert.ok(await M.Transaction.findByPk(tx.id));

  // The email address is free again.
  const reuse = await call('POST', '/auth/register', { body: { name: 'Fresh Start', email: a.email, password: 'another-pass-2' } });
  assert.strictEqual(reuse.status, 201, reuse.text);
});

test('delete + re-register with the same address: a working account with no free tests, no contest credit, no referral bonus', async () => {
  const referrer = await signup();
  const r0 = await M.User.findByPk(referrer.id);
  const x = await signup();
  assert.strictEqual((await del(x.access, { password: x.password })).status, 200);

  // Same address, typed differently (case): normalised the same way as at sign-up.
  const back = await call('POST', '/auth/register', { body: { name: 'Back Again', email: x.email.toUpperCase(), password: 'back-again-1', referral_code: r0.referral_code } });
  assert.strictEqual(back.status, 201, back.text);
  assert.strictEqual(back.json.user.tests_remaining, 0);
  const xb = await M.User.findByPk(back.json.user.id);
  assert.strictEqual(xb.tests_remaining, 0);
  assert.strictEqual(xb.contest_credits, 0);
  assert.strictEqual(xb.free_tests_expire_at, null, 'no gift, so no free-test window either');
  assert.strictEqual(xb.referred_by, null, 'referral code not applied');
  assert.strictEqual(await M.Referral.count({ where: { referee_id: xb.id } }), 0);
  assert.strictEqual((await M.User.findByPk(referrer.id)).tests_remaining, r0.tests_remaining, 'referrer not credited');

  // The same address can delete again: the placeholder stays unique.
  assert.strictEqual((await del(back.json.tokens.access, { password: 'back-again-1' })).status, 200);
  const tag = (await M.User.findByPk(x.id)).email.split('-')[1];
  assert.strictEqual(await M.User.count({ where: { email: { [require('sequelize').Op.startsWith]: `deleted-${tag}-` } } }), 2);

  // A different, never-deleted address still gets the normal gift and the referral.
  const fresh = await call('POST', '/auth/register', { body: { name: 'New Person', email: `never-deleted-${n}@example.test`, password: 'new-person-1', referral_code: r0.referral_code } });
  assert.strictEqual(fresh.status, 201, fresh.text);
  assert.strictEqual(fresh.json.user.tests_remaining, 7);
  // The whole free balance (the 2 referral tests included) lasts 30 days from registration, and the client is told when.
  const exp = new Date(fresh.json.user.free_tests_expire_at).getTime();
  assert.ok(Math.abs(exp - (Date.now() + 30 * 86400000)) < 60000, String(fresh.json.user.free_tests_expire_at));
  assert.strictEqual(new Date((await M.User.findByPk(fresh.json.user.id)).free_tests_expire_at).getTime(), exp);
  assert.strictEqual(await M.Referral.count({ where: { referee_id: fresh.json.user.id, referrer_id: referrer.id } }), 1);
});

test('a row deleted before the tag existed (deleted-<uuid>) does not block anyone', async () => {
  const old = await signup();
  await M.User.update({ email: `deleted-${crypto.randomUUID()}@deleted.invalid`, name: 'Deleted user' }, { where: { id: old.id } });
  const again = await call('POST', '/auth/register', { body: { name: 'Old Address', email: old.email, password: 'old-address-1' } });
  assert.strictEqual(again.status, 201, again.text);
  assert.strictEqual(again.json.user.tests_remaining, 5, 'nothing links an untagged row to an address');
});

test('atomic: a failure late in the transaction rolls everything back, and the 500 does not leak err.message', async () => {
  const c = await signup();
  const post = await M.ForumPost.create({ user_id: c.id, title: 't', body: 'b' });
  const ex = await attempt(c.id, 70);
  await M.Subscription.create({ user_id: c.id, plan_type: 'monthly', status: 'active', amount_paid: 49 });
  const real = M.Subscription.update;
  M.Subscription.update = async () => { throw new Error(`boom for ${c.email}`); };
  let r;
  try { r = await del(c.access, { password: c.password }); } finally { M.Subscription.update = real; }
  assert.strictEqual(r.status, 500, r.text);
  assert.ok(!r.text.includes('boom') && !r.text.includes(c.email));
  assert.strictEqual((await M.User.findByPk(c.id)).email, c.email);
  assert.ok(await M.ForumPost.findByPk(post.id), 'forum post restored by rollback');
  assert.ok(await M.ExamAttempt.findByPk(ex.a.id), 'attempt restored by rollback');
  assert.strictEqual((await call('GET', '/auth/me', { token: c.access })).status, 200);
});

test('a payment captured after deletion is claimed but credits nothing: pending order -> failed, webhook 200, no plan/subscription/notification/invoice mail, refund log line', async () => {
  const c = await signup();
  const order = await call('POST', '/payments/create-order', { token: c.access, body: { type: 'plan_purchase', plan_id: 'monthly' } });
  assert.strictEqual(order.status, 200, order.text);
  assert.strictEqual((await M.Transaction.findByPk(order.json.transaction_id)).status, 'pending');

  assert.strictEqual((await del(c.access, { password: c.password })).status, 200);
  const tx = await M.Transaction.findByPk(order.json.transaction_id);
  assert.strictEqual(tx.status, 'failed', 'the open order is marked failed by the deletion');

  const mailedBefore = mailed.length;
  const errors = []; const realError = console.error;
  console.error = (...a) => { errors.push(a.join(' ')); };
  let hook;
  try {
    const raw = JSON.stringify({ event: 'payment.captured', payload: { payment: { entity: { id: 'pay_LATE1', order_id: order.json.order_id } } } });
    const sig = crypto.createHmac('sha256', process.env.RAZORPAY_WEBHOOK_SECRET).update(raw).digest('hex');
    const r = await fetch(`${base}/payments/webhook`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-razorpay-signature': sig }, body: raw });
    hook = { status: r.status, text: await r.text() };
  } finally { console.error = realError; }
  assert.strictEqual(hook.status, 200, hook.text);

  const tx2 = await M.Transaction.findByPk(tx.id);
  assert.strictEqual(tx2.status, 'success', 'claimed: the money was really captured');
  assert.strictEqual(tx2.razorpay_payment_id, 'pay_LATE1');
  const u = await M.User.findByPk(c.id);
  assert.strictEqual(u.plan_type, 'free');
  assert.strictEqual(u.tests_remaining, 0);
  assert.strictEqual(await M.Subscription.count({ where: { user_id: c.id } }), 0);
  assert.strictEqual(await M.Notification.count({ where: { user_id: c.id } }), 0);
  assert.deepStrictEqual(mailed.slice(mailedBefore).filter(s => /payment|invoice/i.test(s)), [], 'no invoice mail');
  const line = errors.find(l => l.includes('[payments] payment for deleted account'));
  assert.ok(line, `refund log line: ${JSON.stringify(errors)}`);
  assert.ok(line.includes(tx.id) && line.includes('needs manual refund') && !line.includes('@'), line);

  // A replay of the same capture is a no-op 200.
  const raw2 = JSON.stringify({ event: 'payment.captured', payload: { payment: { entity: { id: 'pay_LATE1', order_id: order.json.order_id } } } });
  const sig2 = crypto.createHmac('sha256', process.env.RAZORPAY_WEBHOOK_SECRET).update(raw2).digest('hex');
  assert.strictEqual((await fetch(`${base}/payments/webhook`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-razorpay-signature': sig2 }, body: raw2 })).status, 200);
  assert.strictEqual(await M.Subscription.count({ where: { user_id: c.id } }), 0);
});

test('activatePlan itself refuses a deleted account (a deletion landing between claim and activation)', async () => {
  const c = await signup();
  const order = await call('POST', '/payments/create-order', { token: c.access, body: { type: 'plan_purchase', plan_id: 'monthly' } });
  const tx = await M.Transaction.findByPk(order.json.transaction_id);
  const stale = await M.User.findByPk(c.id);      // the row a request loaded before the deletion
  await M.User.update({ email: `deleted-${crypto.randomUUID()}@deleted.invalid` }, { where: { id: c.id } });
  const realError = console.error; console.error = () => {};
  let out;
  try { out = await require('../routes/payments').activatePlan({ user: stale, transaction: tx, metadata: { plan_id: 'monthly' }, paymentId: 'pay_RACE', isMock: true }); } finally { console.error = realError; }
  assert.strictEqual(out.skipped, true);
  assert.strictEqual(await M.Subscription.count({ where: { user_id: c.id } }), 0);
  assert.strictEqual((await M.User.findByPk(c.id)).plan_type, 'free');
});

test('harness check: SQLite enforces foreign keys here (children deleted before parents, or the delete fails)', async () => {
  // Only the ordering is proven by this; that the children are deleted at all is asserted directly
  // in the full-deletion test, because these FKs also CASCADE (see the header).
  const [row] = await M.sequelize.query('PRAGMA foreign_keys', { type: require('sequelize').QueryTypes.SELECT });
  assert.strictEqual(Number(row.foreign_keys), 1, JSON.stringify(row));
});

test('double DELETE at the same moment: both 200, exactly one did the work', async () => {
  const c = await signup();
  const [r1, r2] = await Promise.all([del(c.access, { password: c.password }), del(c.access, { password: c.password })]);
  assert.strictEqual(r1.status, 200, r1.text);
  assert.strictEqual(r2.status, 200, r2.text);
  assert.strictEqual([r1, r2].filter(r => !r.json.already).length, 1, JSON.stringify([r1.json, r2.json]));
  assert.match((await M.User.findByPk(c.id)).email, /@deleted\.invalid$/);
});

test('admin: total_users, plan distribution, the user list and broadcasts leave deleted accounts out', async () => {
  const admin = await signup();
  await M.User.update({ role: 'superadmin' }, { where: { id: admin.id } });
  const gone = await signup();
  assert.strictEqual((await del(gone.access, { password: gone.password })).status, 200);
  const live = await M.User.count({ where: { email: { [require('sequelize').Op.notLike]: '%@deleted.invalid' } } });
  assert.ok(live < await M.User.count(), 'there are deleted rows to leave out');

  const stats = await call('GET', '/admin/stats', { token: admin.access });
  assert.strictEqual(stats.status, 200, stats.text);
  assert.strictEqual(stats.json.total_users, live);
  const an = await call('GET', '/admin/analytics', { token: admin.access });
  assert.strictEqual(an.status, 200, an.text);
  const liveStudents = await M.User.count({ where: { role: 'student', email: { [require('sequelize').Op.notLike]: '%@deleted.invalid' } } });
  assert.ok(liveStudents < live, 'the admin is a live user but not a customer');
  assert.strictEqual(an.json.plan_distribution.reduce((s, p) => s + Number(p.count), 0), liveStudents, 'plan distribution counts live students only');
  const list = await call('GET', '/admin/users?limit=100', { token: admin.access });
  assert.strictEqual(list.status, 200, list.text);
  assert.strictEqual(list.json.total, live);
  assert.ok(list.json.users.every(u => !u.email.endsWith('@deleted.invalid')));
  const search = await call('GET', '/admin/users?search=deleted', { token: admin.access });
  assert.ok(search.json.users.every(u => !u.email.endsWith('@deleted.invalid')), 'search cannot pull them back in');
  const b = await call('POST', '/admin/notifications/broadcast', { token: admin.access, body: { title: 'Hi', body: 'All' } });
  assert.strictEqual(b.status, 200, b.text);
  assert.strictEqual(b.json.sent, live);
  assert.strictEqual(await M.Notification.count({ where: { user_id: gone.id } }), 0);
});

test('a long password (300 characters, accepted by /register) can delete the account', async () => {
  const long = 'Ab1-'.repeat(75);
  const c = await signup(long);
  const r = await del(c.access, { password: long });
  assert.strictEqual(r.status, 200, r.text);
  assert.ok(!r.json.already);
});

test('optional(): a missing table is skipped (MySQL 1146, SQLite "no such table"); any other error is rethrown', async () => {
  const { optional } = require('../routes/account');
  const fail = (parent) => Promise.reject(Object.assign(new Error('db'), { parent }));
  assert.strictEqual(await optional(fail({ errno: 1146, message: "Table 'pp.mentor_requests' doesn't exist" })), 0);
  assert.strictEqual(await optional(fail({ errno: 1, message: 'SQLITE_ERROR: no such table: mentor_requests' })), 0);
  await assert.rejects(optional(fail({ errno: 1054, message: "Unknown column 'user_id'" })), /db/);
  await assert.rejects(optional(Promise.reject(new Error('no parent at all'))), /no parent/);
  assert.strictEqual(await optional(Promise.resolve(3)), 3);
});

test('per-user limit: the 6th attempt in 15 minutes is 429 delete_rate_limited, even with the right password', async () => {
  const c = await signup();
  for (let i = 0; i < 5; i++) assert.strictEqual((await del(c.access, { password: 'wrong' })).status, 401);
  const r = await del(c.access, { password: c.password });
  assert.strictEqual(r.status, 429, r.text);
  assert.strictEqual(r.json.reason, 'delete_rate_limited');
  assert.strictEqual((await M.User.findByPk(c.id)).email, c.email, 'not deleted');
});

test('per-IP limit: fresh accounts from one IP get exactly 20 attempts an hour', async () => {
  // Every other request in this file comes from its own random IP; this one IP is used only here.
  const ip = '10.200.200.200';
  let allowed = 0, limited = null;
  for (let k = 0; k < 8 && !limited; k++) {
    const c = await signup();
    for (let i = 0; i < 3 && !limited; i++) { const r = await call('DELETE', '/user/account', { token: c.access, body: { password: 'wrong' }, ip }); if (r.status === 429) limited = r; else { assert.strictEqual(r.status, 401); allowed++; } }
  }
  assert.strictEqual(allowed, 20);
  assert.ok(limited, 'the IP limit was reached');
  assert.strictEqual(limited.json.reason, 'delete_rate_limited');
});
