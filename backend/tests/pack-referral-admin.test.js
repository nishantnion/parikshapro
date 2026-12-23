// A referral bonus must be a test the referrer can USE, and the admin Users list must show what a student can actually spend.
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const f = require('./exam-fixture');
f.install(before, after);
const { M, newUser } = f;
const express = require('express');
const jwt = require('jsonwebtoken');
const day = 86400000;
let srv, base, k = 0;
before(async () => {
  const app = express(); app.use(express.json());
  app.use('/api/auth', require('../routes/auth')); app.use('/api/admin', require('../routes/misc').adminRouter);
  srv = await new Promise(r => { const s = app.listen(0, () => r(s)); });
  base = `http://127.0.0.1:${srv.address().port}/api`;
});
after(() => srv && srv.close());

// a friend joining with the referrer's code and verifying: the bonus step
const join = async (referrer) => {
  k++;
  const kid = await M.User.create({ name: 'Aarav Sharma', email: `kid${k}@example.test`, password_hash: 'x', is_verified: false, referral_code: `KID${k}X`, referred_by: referrer.id, otp: '123456', otp_expires: new Date(Date.now() + 600000) });
  await M.Referral.create({ referrer_id: referrer.id, referee_id: kid.id });
  const r = await fetch(`${base}/auth/verify-email`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: kid.email, otp: '123456' }) });
  assert.strictEqual(r.status, 200);
  return M.Notification.findOne({ where: { user_id: referrer.id, type: 'referral_bonus' }, order: [['created_at', 'DESC']] });
};
const tests = async (u) => (await M.User.findByPk(u.id)).tests_remaining;

test('referrer with an ENDED pack: nothing is added and the notice does not claim a test was', async () => {
  const { u } = await newUser({ plan_type: 'monthly', plan_expiry: new Date(Date.now() - day), tests_remaining: 7 });
  const n = await join(u);
  assert.strictEqual(await tests(u), 7, 'no dead credit piled on');
  assert.match(n.body, /Your pack has ended, so the bonus test could not be added/); assert.ok(!/\+1 free test/.test(n.body));
  assert.ok(n.body.startsWith('Aarav S. joined using your code'), n.body);
});

test('referrer with a running pack, or a free window still open: +1 and the usual notice', async () => {
  const a = await newUser({ plan_type: 'monthly', plan_expiry: new Date(Date.now() + day), tests_remaining: 2 });
  const na = await join(a.u); assert.strictEqual(await tests(a.u), 3); assert.match(na.body, /\+1 free test added/);
  const b = await newUser({ tests_remaining: 2, free_tests_expire_at: new Date(Date.now() + day) });
  await join(b.u); assert.strictEqual(await tests(b.u), 3);
});

test('free window already closed (payments live): reopened for 30 days with ONLY the bonus test, the dead free tests are not revived', async () => {
  const was = process.env.PAYMENTS_LIVE; process.env.PAYMENTS_LIVE = 'true';
  try {
    const { u } = await newUser({ tests_remaining: 4, free_tests_expire_at: new Date(Date.now() - day) });
    const n = await join(u);
    const row = await M.User.findByPk(u.id);
    assert.strictEqual(row.tests_remaining, 1); assert.ok(Math.abs(new Date(row.free_tests_expire_at).getTime() - (Date.now() + 30 * day)) < 60000);
    assert.match(n.body, /\+1 free test added/);
  } finally { if (was === undefined) delete process.env.PAYMENTS_LIVE; else process.env.PAYMENTS_LIVE = was; }
});

test('admin Users list: tests_remaining stays the stored number, tests_usable and pack_expired say what the student can spend', async () => {
  const { u: admin } = await newUser({ role: 'admin' });
  const adminTok = jwt.sign({ id: admin.id }, process.env.JWT_SECRET);
  const ended = (await newUser({ plan_type: 'monthly', plan_expiry: new Date(Date.now() - day), tests_remaining: 7 })).u;
  const live = (await newUser({ plan_type: 'monthly', plan_expiry: new Date(Date.now() + day), tests_remaining: 6 })).u;
  const r = await fetch(`${base}/admin/users?limit=100`, { headers: { Authorization: `Bearer ${adminTok}` } });
  assert.strictEqual(r.status, 200);
  const rows = (await r.json()).users; const by = (id) => rows.find(x => x.id === id);
  assert.strictEqual(by(ended.id).tests_remaining, 7); assert.strictEqual(by(ended.id).tests_usable, 0); assert.strictEqual(by(ended.id).pack_expired, true);
  assert.strictEqual(by(live.id).tests_remaining, 6); assert.strictEqual(by(live.id).tests_usable, 6); assert.strictEqual(by(live.id).pack_expired, false);
  assert.strictEqual(by(ended.id).password_hash, undefined);
});
