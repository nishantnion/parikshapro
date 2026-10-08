// A referee is often a child: the referrer sees only "First L." in the bonus notification and the referrals list.
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'referral-privacy-'));
process.env.QA_SQLITE_FILE = path.join(scratch, 'qa.sqlite');
process.env.JWT_SECRET = 'x'; process.env.JWT_REFRESH_SECRET = 'y';
require('./sqlite-db.js');
const M = require('../models');
const jwt = require('jsonwebtoken');
const express = require('express');

let server, base, referrer, referee;

before(async () => {
  await M.sequelize.sync();
  const app = express(); app.use(express.json());
  app.use('/api/auth', require('../routes/auth')); app.use('/api/user', require('../routes/misc').userRouter);
  server = await new Promise(r => { const s = app.listen(0, () => r(s)); });
  base = `http://127.0.0.1:${server.address().port}/api`;
  referrer = await M.User.create({ name: 'Priya Nair', email: 'priya@example.test', password_hash: 'x', is_verified: true, referral_code: 'PRIYA1', tests_remaining: 1 });
  referee = await M.User.create({ name: 'Aarav Sharma', email: 'aarav@example.test', password_hash: 'x', is_verified: false, referral_code: 'AARAV1', referred_by: referrer.id, otp: '123456', otp_expires: new Date(Date.now() + 600000) });
  await M.Referral.create({ referrer_id: referrer.id, referee_id: referee.id });
});
after(async () => { server.close(); await M.sequelize.close(); try { fs.rmSync(scratch, { recursive: true, force: true }); } catch {} });

test('referral bonus notification carries the masked name only', async () => {
  const r = await fetch(`${base}/auth/verify-email`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'aarav@example.test', otp: '123456' }) });
  assert.strictEqual(r.status, 200);
  const note = await M.Notification.findOne({ where: { user_id: referrer.id, type: 'referral_bonus' } });
  assert.ok(note, 'notification created');
  assert.ok(note.body.startsWith('Aarav S. joined using your code'), note.body);
  assert.ok(!note.body.includes('Sharma'));
});

test('GET /user/referrals returns masked referee names, same shape', async () => {
  const r = await fetch(`${base}/user/referrals`, { headers: { Authorization: `Bearer ${jwt.sign({ id: referrer.id }, process.env.JWT_SECRET)}` } });
  assert.strictEqual(r.status, 200);
  const text = await r.text();
  const j = JSON.parse(text);
  assert.strictEqual(j.total, 1); assert.strictEqual(j.completed, 1);
  assert.strictEqual(j.referrals[0].referee.name, 'Aarav S.');
  assert.ok(j.referrals[0].referee.created_at);
  assert.ok(!text.includes('Sharma'));
  assert.strictEqual((await fetch(`${base}/user/referrals`)).status, 401);
});

test('a referrer whose free window already closed gets the +1 as a usable test: the window is reopened for 30 days', async () => {
  const day = 86400000;
  const ref = await M.User.create({ name: 'Old Timer', email: 'oldtimer@example.test', password_hash: 'x', is_verified: true, referral_code: 'OLDT1', tests_remaining: 0, free_tests_expire_at: new Date(Date.now() - day) });
  const kid = await M.User.create({ name: 'Ishaan Rao', email: 'ishaan@example.test', password_hash: 'x', is_verified: false, referral_code: 'ISHA1', referred_by: ref.id, otp: '654321', otp_expires: new Date(Date.now() + 600000) });
  await M.Referral.create({ referrer_id: ref.id, referee_id: kid.id });
  const r = await fetch(`${base}/auth/verify-email`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'ishaan@example.test', otp: '654321' }) });
  assert.strictEqual(r.status, 200);
  const after = await M.User.findByPk(ref.id);
  assert.strictEqual(after.tests_remaining, 1);
  assert.ok(Math.abs(new Date(after.free_tests_expire_at).getTime() - (Date.now() + 30 * day)) < 60000, String(after.free_tests_expire_at));
  // a referrer with a window still open, or no deadline, keeps what they have
  const open = new Date(Date.now() + 5 * day);
  const ref2 = await M.User.create({ name: 'Fresh Ref', email: 'freshref@example.test', password_hash: 'x', is_verified: true, referral_code: 'FRSH1', tests_remaining: 0, free_tests_expire_at: open });
  const kid2 = await M.User.create({ name: 'Tara Das', email: 'tara@example.test', password_hash: 'x', is_verified: false, referral_code: 'TARA1', referred_by: ref2.id, otp: '111222', otp_expires: new Date(Date.now() + 600000) });
  await M.Referral.create({ referrer_id: ref2.id, referee_id: kid2.id });
  await fetch(`${base}/auth/verify-email`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'tara@example.test', otp: '111222' }) });
  assert.strictEqual(new Date((await M.User.findByPk(ref2.id)).free_tests_expire_at).getTime(), open.getTime());
});
