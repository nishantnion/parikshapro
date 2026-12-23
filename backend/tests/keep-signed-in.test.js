// "Keep me signed in": POST /auth/login { remember } picks the refresh lifetime class, /auth/refresh keeps it on rotation.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'keep-signed-in-'));
process.env.QA_SQLITE_FILE = path.join(scratch, 'qa.sqlite');
process.env.JWT_SECRET = 'x'; process.env.JWT_REFRESH_SECRET = 'y';
process.env.BCRYPT_ROUNDS = '4';
require('./sqlite-db.js');
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const M = require('../models');
const { deletedEmailFor } = require('../middleware/auth');

let srv, base, seq = 0;
before(async () => {
  await M.sequelize.sync();
  const app = express(); app.use(express.json());
  app.use('/api/auth', require('../routes/auth'));
  srv = await new Promise(r => { const s = app.listen(0, () => r(s)); });
  base = `http://127.0.0.1:${srv.address().port}/api/auth`;
});
after(async () => { srv.close(); await M.sequelize.close(); try { fs.rmSync(scratch, { recursive: true, force: true }); } catch {} });

const post = async (p, body, headers = {}) => { const r = await fetch(`${base}${p}`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) }); return { status: r.status, json: await r.json() }; };
const mkUser = async () => { seq++; const email = `k${seq}@example.test`; const u = await M.User.create({ name: 'Keep', email, password_hash: await bcrypt.hash('secret1', 4), is_verified: true, referral_code: `K${seq}X`, tests_remaining: 5 }); return { u, email }; };
const life = (t) => { const d = jwt.decode(t); return d.exp - d.iat; };
const DAY = 86400;
const wait = (ms) => new Promise(r => setTimeout(r, ms));

test('remember:true -> 60-day refresh token carrying rem; remember:false -> 1 day, no claim', async () => {
  const { email } = await mkUser();
  const a = await post('/login', { email, password: 'secret1', remember: true });
  assert.strictEqual(a.status, 200); assert.strictEqual(life(a.json.tokens.refresh), 60 * DAY); assert.strictEqual(jwt.decode(a.json.tokens.refresh).rem, true);
  const b = await post('/login', { email, password: 'secret1', remember: false });
  assert.strictEqual(b.status, 200); assert.strictEqual(life(b.json.tokens.refresh), DAY); assert.strictEqual(jwt.decode(b.json.tokens.refresh).rem, false);
  assert.strictEqual(life(b.json.tokens.access), 3600, 'the access token lifetime is untouched');
});

test('remember absent (older clients): long class, as those clients always had a persistent session', async () => {
  const { email } = await mkUser();
  const r = await post('/login', { email, password: 'secret1' });
  assert.strictEqual(life(r.json.tokens.refresh), 60 * DAY);
});

test('invalid remember types are a 400 and no session is issued', async () => {
  const { u, email } = await mkUser();
  for (const remember of ['true', 'false', 1, 0, null, [], [true], {}, { a: 1 }]) {
    const r = await post('/login', { email, password: 'secret1', remember });
    assert.strictEqual(r.status, 400, JSON.stringify(remember)); assert.strictEqual(r.json.tokens, undefined);
  }
  assert.strictEqual((await M.User.findByPk(u.id)).refresh_token, null);
});

test('email validation order is intact: non-string email is a 400, never a crash', async () => {
  for (const email of [['a@b.co'], { a: 1 }, 5]) assert.strictEqual((await post('/login', { email, password: 'x', remember: true })).status, 400);
});

test('the lifetime class survives /refresh rotation, both ways, and the rotated-out token is dead', async () => {
  const { email } = await mkUser();
  for (const [remember, secs] of [[true, 60 * DAY], [false, DAY]]) {
    let tok = (await post('/login', { email, password: 'secret1', remember })).json.tokens.refresh;
    for (let i = 0; i < 2; i++) {
      await wait(1100); // iat differs, so the rotated token is a different string
      const r = await post('/refresh', { refresh_token: tok });
      assert.strictEqual(r.status, 200); assert.strictEqual(life(r.json.tokens.refresh), secs, `remember=${remember} round ${i}`);
      assert.strictEqual((await post('/refresh', { refresh_token: tok })).status, 401, 'rotated-out token is rejected');
      tok = r.json.tokens.refresh;
    }
  }
});

test('legacy token with no claim rotates to LONG; rem:false, "true", 1, [true] rotate to SHORT; a forged rem fails the signature', async () => {
  const { u } = await mkUser();
  const mint = async (claims, secret = 'y') => { const t = jwt.sign({ id: u.id, ...claims }, secret, { expiresIn: '30d' }); await u.update({ refresh_token: t }); return t; };
  const legacy = await post('/refresh', { refresh_token: await mint({}) });
  assert.strictEqual(legacy.status, 200); assert.strictEqual(life(legacy.json.tokens.refresh), 60 * DAY); assert.strictEqual(jwt.decode(legacy.json.tokens.refresh).rem, true);
  for (const claims of [{ rem: false }, { rem: 'true' }, { rem: 1 }, { rem: [true] }]) {
    const r = await post('/refresh', { refresh_token: await mint(claims) });
    assert.strictEqual(r.status, 200, JSON.stringify(claims)); assert.strictEqual(life(r.json.tokens.refresh), DAY, JSON.stringify(claims));
  }
  assert.strictEqual((await post('/refresh', { refresh_token: await mint({ rem: true }, 'wrong-secret') })).status, 401);
});

test('revocation unchanged: a newer login supersedes, logout kills, deleted account and empty body are refused', async () => {
  const { email } = await mkUser();
  const l = (await post('/login', { email, password: 'secret1', remember: true })).json.tokens;
  await wait(1100);
  const l2 = (await post('/login', { email, password: 'secret1', remember: true })).json.tokens;
  assert.strictEqual((await post('/refresh', { refresh_token: l.refresh })).status, 401, 'one stored token per user: the older login is superseded');
  assert.strictEqual((await post('/logout', {}, { Authorization: `Bearer ${l2.access}` })).status, 200);
  assert.strictEqual((await post('/refresh', { refresh_token: l2.refresh })).status, 401);
  assert.strictEqual((await post('/refresh', {})).status, 401);
  const { u: d, email: de } = await mkUser();
  const t = (await post('/login', { email: de, password: 'secret1', remember: true })).json.tokens.refresh;
  await d.update({ email: deletedEmailFor(de) });
  assert.strictEqual((await post('/refresh', { refresh_token: t })).status, 401);
});

test('wrong password and unknown email still 401 whatever remember says', async () => {
  const { email } = await mkUser();
  assert.strictEqual((await post('/login', { email, password: 'nope', remember: true })).status, 401);
  assert.strictEqual((await post('/login', { email: 'nobody@example.test', password: 'nope', remember: false })).status, 401);
});

test('password reset signs out every device: an older refresh token stops working, a new login works', async () => {
  const { u, email } = await mkUser();
  const old = (await post('/login', { email, password: 'secret1', remember: true })).json.tokens.refresh;
  await u.update({ reset_token: require('node:crypto').createHash('sha256').update('reset-tok-1').digest('hex'), reset_token_expires: new Date(Date.now() + 600000) });
  assert.strictEqual((await post('/reset-password', { token: 'reset-tok-1', password: 'newsecret1' })).status, 200);
  assert.strictEqual((await M.User.findByPk(u.id)).refresh_token, null);
  assert.strictEqual((await post('/refresh', { refresh_token: old })).status, 401);
  assert.strictEqual((await post('/login', { email, password: 'secret1' })).status, 401, 'old password is gone');
  const fresh = await post('/login', { email, password: 'newsecret1', remember: false });
  assert.strictEqual(fresh.status, 200); assert.strictEqual((await post('/refresh', { refresh_token: fresh.json.tokens.refresh })).status, 200);
});
