// The welcome mail goes out once the address is VERIFIED, not at sign-up. No network: sendMail is stubbed, Google ID tokens are signed locally.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'welcome-verify-'));
process.env.QA_SQLITE_FILE = path.join(scratch, 'qa.sqlite');
process.env.JWT_SECRET = 'x'; process.env.JWT_REFRESH_SECRET = 'y';
process.env.GOOGLE_CLIENT_ID = 'test-client.apps.googleusercontent.com';
process.env.BCRYPT_ROUNDS = '4';
require('./sqlite-db.js');
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const express = require('express');
const jwt = require('jsonwebtoken');
const { OAuth2Client } = require('google-auth-library');
const mailed = [];
require('../utils/email').sendMail = async (m) => { mailed.push(m); return { sent: true }; };
const M = require('../models');
const { deletedEmailFor } = require('../middleware/auth');

const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const pubPem = publicKey.export({ type: 'spki', format: 'pem' });
OAuth2Client.prototype.getFederatedSignonCertsAsync = async function () { return { certs: { k1: pubPem }, format: 'PEM' }; };
const AUD = process.env.GOOGLE_CLIENT_ID;
let seq = 0;
const idToken = (email, sub) => { seq++; return jwt.sign({ iss: 'https://accounts.google.com', aud: AUD, sub: sub || `2000${seq}`, email, email_verified: true, name: 'Asha Verma', hd: 'example.test' }, privateKey, { algorithm: 'RS256', keyid: 'k1', expiresIn: '1h' }); };

let srv, base;
before(async () => {
  await M.sequelize.sync();
  const app = express(); app.use(express.json());
  app.use('/api/auth', require('../routes/auth'));
  srv = await new Promise(r => { const s = app.listen(0, () => r(s)); });
  base = `http://127.0.0.1:${srv.address().port}/api/auth`;
});
after(async () => { srv.close(); await M.sequelize.close(); try { fs.rmSync(scratch, { recursive: true, force: true }); } catch {} });

const post = async (p, body) => { const r = await fetch(`${base}${p}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); return { status: r.status, json: await r.json() }; };
const to = (addr) => mailed.filter(m => m.to === addr);
const welcomes = (addr) => to(addr).filter(m => m.subject === 'Welcome to RankDesk');
const otps = (addr) => to(addr).filter(m => /Verify your email/.test(m.subject));
const register = (addr) => post('/register', { name: 'Test Student', email: addr, password: 'secret123' });
const otpOf = async (addr) => (await M.User.findOne({ where: { email: addr } })).otp;

test('register sends exactly one mail, the verification code, and no welcome', async () => {
  const a = 'reg1@example.test';
  assert.strictEqual((await register(a)).status, 201);
  assert.strictEqual(to(a).length, 1); assert.strictEqual(otps(a).length, 1); assert.strictEqual(welcomes(a).length, 0);
  assert.ok(otps(a)[0].text.includes('verify your email address'), 'the code mail says what to do');
});

test('resend-otp sends a code and never a welcome', async () => {
  const a = 'reg2@example.test'; await register(a);
  assert.strictEqual((await post('/resend-otp', { email: a })).status, 200);
  assert.strictEqual(otps(a).length, 2); assert.strictEqual(welcomes(a).length, 0);
});

test('verify-email sends exactly one welcome; a wrong code sends none; a second verify sends none', async () => {
  const a = 'ver1@example.test'; await register(a);
  assert.strictEqual((await post('/verify-email', { email: a, otp: '0000000' })).status, 400); assert.strictEqual(welcomes(a).length, 0);
  const otp = await otpOf(a);
  const r = await post('/verify-email', { email: a, otp }); assert.strictEqual(r.status, 200);
  assert.strictEqual(welcomes(a).length, 1);
  const w = welcomes(a)[0]; assert.ok(/email is verified/.test(w.text) && /free mock tests/.test(w.text));
  assert.ok(!/guarantee/i.test(w.text));
  const again = await post('/verify-email', { email: a, otp }); assert.strictEqual(again.status, 200); assert.strictEqual(again.json.message, 'Email already verified');
  assert.strictEqual(welcomes(a).length, 1);
});

test('three verify-email requests racing: still one welcome', async () => {
  const a = 'ver2@example.test'; await register(a); const otp = await otpOf(a);
  const rs = await Promise.all([post('/verify-email', { email: a, otp }), post('/verify-email', { email: a, otp }), post('/verify-email', { email: a, otp })]);
  assert.ok(rs.every(r => r.status === 200));
  assert.strictEqual(welcomes(a).length, 1);
});

test('a returning address (deleted an account before) gets no welcome, before or after verifying', async () => {
  const a = 'back@example.test';
  await M.User.create({ name: 'Old', email: deletedEmailFor(a), password_hash: 'x', referral_code: 'OLD1', is_verified: true });
  await register(a); assert.strictEqual(welcomes(a).length, 0);
  assert.strictEqual((await post('/verify-email', { email: a, otp: await otpOf(a) })).status, 200);
  assert.strictEqual(welcomes(a).length, 0); assert.strictEqual(otps(a).length, 1);
});

test('Google: a new account gets one welcome; signing in again sends none', async () => {
  const a = 'gnew@example.test';
  assert.strictEqual((await post('/google', { credential: idToken(a, 'sub-gnew') })).status, 200);
  assert.strictEqual(welcomes(a).length, 1); assert.strictEqual(otps(a).length, 0);
  assert.strictEqual((await post('/google', { credential: idToken(a, 'sub-gnew') })).status, 200);
  assert.strictEqual(welcomes(a).length, 1);
});

test('Google linking an existing verified account sends the googleLinked mail, not a second welcome', async () => {
  const a = 'glink@example.test'; await register(a); await post('/verify-email', { email: a, otp: await otpOf(a) });
  assert.strictEqual(welcomes(a).length, 1);
  assert.strictEqual((await post('/google', { credential: idToken(a) })).status, 200);
  assert.strictEqual(welcomes(a).length, 1, 'still just the one from verifying');
  assert.strictEqual(to(a).filter(m => /Google sign-in linked/.test(m.subject)).length, 1);
});

test('Google on an address with an unverified sign-up: one welcome, from the new verified account', async () => {
  const a = 'gstale@example.test'; await register(a); assert.strictEqual(welcomes(a).length, 0);
  assert.strictEqual((await post('/google', { credential: idToken(a) })).status, 200);
  assert.strictEqual(welcomes(a).length, 1);
});
