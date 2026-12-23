// GET /user/profile tells a referred student which referral CODE they joined with: the code only, never the referrer's name or email.
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'profile-referral-'));
process.env.QA_SQLITE_FILE = path.join(scratch, 'qa.sqlite');
process.env.JWT_SECRET = 'x'; process.env.JWT_REFRESH_SECRET = 'y';
require('./sqlite-db.js');
const M = require('../models');
const jwt = require('jsonwebtoken');
const express = require('express');

let server, base, referrer, referee, loner;
const get = async (u) => { const r = await fetch(`${base}/user/profile`, { headers: { Authorization: `Bearer ${jwt.sign({ id: u.id }, process.env.JWT_SECRET)}` } }); const text = await r.text(); return { status: r.status, json: JSON.parse(text), text }; };

before(async () => {
  await M.sequelize.sync();
  const app = express(); app.use(express.json());
  app.use('/api/user', require('../routes/misc').userRouter);
  server = await new Promise(r => { const s = app.listen(0, () => r(s)); });
  base = `http://127.0.0.1:${server.address().port}/api`;
  referrer = await M.User.create({ name: 'Priya Nair', email: 'priya@example.test', password_hash: 'x', is_verified: true, referral_code: 'PRIYA1' });
  referee = await M.User.create({ name: 'Aarav Sharma', email: 'aarav@example.test', password_hash: 'x', is_verified: true, referral_code: 'AARAV1', referred_by: referrer.id });
  loner = await M.User.create({ name: 'Kabir', email: 'kabir@example.test', password_hash: 'x', is_verified: true, referral_code: 'KABIR1' });
});
after(async () => { server.close(); await M.sequelize.close(); try { fs.rmSync(scratch, { recursive: true, force: true }); } catch {} });

test('a referred student gets the referrer\'s CODE, and nothing that identifies the referrer', async () => {
  const r = await get(referee);
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.json.referred_by_code, 'PRIYA1');
  assert.ok(!r.text.includes('Priya') && !r.text.includes('Nair') && !r.text.includes('priya@'), 'no name or email of the referrer in the payload');
});

test('a student nobody referred gets null', async () => {
  const r = await get(loner);
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.json.referred_by_code, null);
});

test('the referrer does not get a code for being referred by nobody (and sees only their own)', async () => {
  const r = await get(referrer);
  assert.strictEqual(r.json.referred_by_code, null);
});

test('no token: refused', async () => {
  const r = await fetch(`${base}/user/profile`);
  assert.ok([401, 403].includes(r.status));
});
