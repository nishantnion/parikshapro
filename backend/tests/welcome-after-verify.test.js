// There is no welcome mail any more: the welcome is an in-app notification. OTP and google-linked mails stay. No network: sendMail is stubbed, Google ID tokens are signed locally.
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
const otps = (addr) => to(addr).filter(m => /Verify your email/.test(m.subject));
const register = (addr) => post('/register', { name: 'Test Student', email: addr, password: 'secret123' });
const otpOf = async (addr) => (await M.User.findOne({ where: { email: addr } })).otp;

test('register sends exactly one mail, the verification code, and no welcome', async () => {
  const a = 'reg1@example.test';
  assert.strictEqual((await register(a)).status, 201);
  assert.strictEqual(to(a).length, 1); assert.strictEqual(otps(a).length, 1);
  assert.ok(otps(a)[0].text.includes('verify your email address'), 'the code mail says what to do');
});

test('resend-otp sends a code and never a welcome', async () => {
  const a = 'reg2@example.test'; await register(a);
  assert.strictEqual((await post('/resend-otp', { email: a })).status, 200);
  assert.strictEqual(otps(a).length, 2); assert.strictEqual(to(a).length, 2, 'two codes, nothing else');
});

const bell = async (addr) => { const u = await M.User.findOne({ where: { email: addr } }); return (await M.Notification.findAll({ where: { user_id: u.id } })).filter(n => /Welcome to RankDesk/.test(n.title)); };

test('verify-email sends no mail at all (the welcome is the in-app notification made at sign-up); a second verify changes nothing', async () => {
  const a = 'ver1@example.test'; await register(a);
  assert.strictEqual((await post('/verify-email', { email: a, otp: '0000000' })).status, 400);
  const otp = await otpOf(a);
  assert.strictEqual((await post('/verify-email', { email: a, otp })).status, 200);
  const again = await post('/verify-email', { email: a, otp }); assert.strictEqual(again.status, 400); assert.strictEqual(again.json.error, 'Invalid OTP'); // not an oracle on verified addresses
  assert.strictEqual(to(a).length, 1, 'only the OTP mail');
  assert.strictEqual((await bell(a)).length, 1, 'one welcome notification');
});

test('three verify-email requests racing: no welcome mail, still one welcome notification', async () => {
  const a = 'ver2@example.test'; await register(a); const otp = await otpOf(a);
  const rs = await Promise.all([post('/verify-email', { email: a, otp }), post('/verify-email', { email: a, otp }), post('/verify-email', { email: a, otp })]);
  assert.ok(rs.every(r => r.status === 200));
  assert.strictEqual(to(a).length, 1); assert.strictEqual((await bell(a)).length, 1);
});

test('a returning address (deleted an account before): no welcome mail, one "pick a plan" welcome notification', async () => {
  const a = 'back@example.test';
  await M.User.create({ name: 'Old', email: deletedEmailFor(a), password_hash: 'x', referral_code: 'OLD1', is_verified: true });
  await register(a); assert.strictEqual(to(a).length, 1, 'just the code');
  assert.strictEqual((await post('/verify-email', { email: a, otp: await otpOf(a) })).status, 200);
  assert.strictEqual(to(a).length, 1, 'verifying sends nothing'); assert.strictEqual(otps(a).length, 1);
  const n = await bell(a); assert.strictEqual(n.length, 1, 'the returning welcome notification is created once, at sign-up'); assert.ok(/Pick a plan/.test(n[0].body), n[0].body);
});

test('Google: a new account gets no mail, one welcome notification; signing in again adds none', async () => {
  const a = 'gnew@example.test';
  assert.strictEqual((await post('/google', { credential: idToken(a, 'sub-gnew') })).status, 200);
  assert.strictEqual(to(a).length, 0); assert.strictEqual((await bell(a)).length, 1);
  assert.strictEqual((await post('/google', { credential: idToken(a, 'sub-gnew') })).status, 200);
  assert.strictEqual(to(a).length, 0); assert.strictEqual((await bell(a)).length, 1);
});

test('Google linking an existing verified account sends only the googleLinked mail', async () => {
  const a = 'glink@example.test'; await register(a); await post('/verify-email', { email: a, otp: await otpOf(a) });
  assert.strictEqual((await post('/google', { credential: idToken(a) })).status, 200);
  assert.strictEqual(to(a).filter(m => /Google sign-in linked/.test(m.subject)).length, 1); assert.strictEqual(to(a).length, 2, 'the code and the link notice');
});
