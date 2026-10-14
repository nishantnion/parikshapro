// POST /api/auth/google. No network: ID tokens are signed here with a throwaway RSA key and the library's fetch of Google's signing
// keys is replaced, so the REAL verifyIdToken runs (signature, audience, issuer, expiry) against tokens we control.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'google-login-'));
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
const M = require('../models');
const { deletedEmailFor } = require('../middleware/auth');

const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const pubPem = publicKey.export({ type: 'spki', format: 'pem' });
let certsFail = null;
OAuth2Client.prototype.getFederatedSignonCertsAsync = async function () { if (certsFail) throw certsFail; return { certs: { k1: pubPem }, format: 'PEM' }; };

const AUD = process.env.GOOGLE_CLIENT_ID;
let seq = 0;
const idToken = (over = {}, opts = {}) => {
  seq++;
  const claims = { iss: 'https://accounts.google.com', aud: AUD, sub: `1000${seq}`, email: `g${seq}@example.test`, email_verified: true, name: 'Asha Verma', ...over };
  for (const k of Object.keys(claims)) if (claims[k] === undefined) delete claims[k];
  return jwt.sign(claims, privateKey, { algorithm: 'RS256', keyid: 'k1', ...(claims.exp ? {} : { expiresIn: '1h' }), ...opts });
};

let srv, base;
before(async () => {
  await M.sequelize.sync();
  const app = express(); app.use(express.json());
  app.use('/api/auth', require('../routes/auth'));
  srv = await new Promise(r => { const s = app.listen(0, () => r(s)); });
  base = `http://127.0.0.1:${srv.address().port}/api/auth`;
});
after(async () => { srv.close(); await M.sequelize.close(); try { fs.rmSync(scratch, { recursive: true, force: true }); } catch {} });

const post = async (p, body) => { const r = await fetch(`${base}${p}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); return { status: r.status, json: await r.json(), text: JSON.stringify(body) }; };
const google = (credential, extra = {}) => post('/google', { credential, ...extra });
const mkUser = (extra = {}) => { seq++; return M.User.create({ name: 'Existing', email: `u${seq}@example.test`, password_hash: 'x', is_verified: true, referral_code: `R${seq}X`, tests_remaining: 5, ...extra }); };
const days = (d) => d * 86400000;

test('bad, missing, array and oversized credential: 400, and nothing is verified or logged', async () => {
  for (const credential of [undefined, null, '', 123, ['a', 'b'], { a: 1 }, 'x'.repeat(4097)]) {
    const r = await post('/google', credential === undefined ? {} : { credential });
    assert.strictEqual(r.status, 400, JSON.stringify(credential)?.slice(0, 30));
    assert.ok(!JSON.stringify(r.json).includes('xxxxxxxx'), 'the rejected value is never echoed back');
  }
  assert.strictEqual((await google(idToken(), { referral_code: ['A', 'B'] })).status, 400, 'referral_code must be a string');
});

test('GOOGLE_CLIENT_ID unset: 503 and nothing else happens', async () => {
  const before = await M.User.count();
  delete process.env.GOOGLE_CLIENT_ID;
  try {
    const r = await google(idToken());
    assert.strictEqual(r.status, 503); assert.deepStrictEqual(r.json, { error: 'Google sign-in is not set up' });
  } finally { process.env.GOOGLE_CLIENT_ID = AUD; }
  assert.strictEqual(await M.User.count(), before);
});

test('rejected tokens: wrong audience, email_verified false, expired, wrong issuer, wrong key, garbage, no sub -> 401 and no account', async () => {
  const before = await M.User.count();
  const other = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey;
  const bad = [
    idToken({ aud: 'someone-elses-client' }),
    idToken({ email_verified: false }),
    idToken({ email_verified: 'true' }),
    idToken({ email_verified: undefined }),
    idToken({ exp: Math.floor(Date.now() / 1000) - 3600, iat: Math.floor(Date.now() / 1000) - 7200 }),
    idToken({ iss: 'https://evil.example' }),
    jwt.sign({ iss: 'https://accounts.google.com', aud: AUD, sub: '777', email: 'k@example.test', email_verified: true }, other, { algorithm: 'RS256', keyid: 'k1', expiresIn: '1h' }),
    idToken({ sub: undefined }),
    idToken({ sub: 'x'.repeat(65) }),
    'not.a.jwt',
  ];
  for (const t of bad) assert.strictEqual((await google(t)).status, 401, t.slice(0, 20));
  assert.strictEqual(await M.User.count(), before);
});

test('Google unreachable while fetching its keys: 503, not a misleading "token rejected"', async () => {
  certsFail = Object.assign(new Error('getaddrinfo ENOTFOUND'), { name: 'GaxiosError' });
  try { assert.strictEqual((await google(idToken())).status, 503); } finally { certsFail = null; }
});

test('token never reaches the logs, on success or failure', async () => {
  const lines = [];
  const orig = { log: console.log, warn: console.warn, error: console.error };
  for (const k of Object.keys(orig)) console[k] = (...a) => { lines.push(a.map(x => (x && x.stack) || String(x)).join(' ')); };
  const good = idToken(); const expired = idToken({ exp: Math.floor(Date.now() / 1000) - 3600, iat: Math.floor(Date.now() / 1000) - 7200 }); const junk = 'aaa.bbb.ccc';
  try { await google(good); await google(expired); await google(junk); await google('only-one-segment'); } finally { Object.assign(console, orig); }
  const all = lines.join('\n');
  for (const t of [good, expired, junk, 'only-one-segment']) assert.ok(!all.includes(t), 'token found in logs');
  assert.ok(!all.includes(good.split('.')[1]), 'payload segment found in logs');
});

test('new user: verified at once, no OTP, 5 free tests, welcome notification, and the response shape is /login\'s', async () => {
  const r = await google(idToken({ email: 'New.Person+tag@Gmail.com', name: '  Riya Singh ' }));
  assert.strictEqual(r.status, 200, JSON.stringify(r.json));
  const u = await M.User.findOne({ where: { email: 'newperson@gmail.com' } });
  assert.ok(u, 'stored under the normalised address (lowercase, Gmail dots and +tag stripped)');
  assert.strictEqual(u.name, 'Riya Singh'); assert.strictEqual(u.is_verified, true); assert.strictEqual(u.otp, null); assert.strictEqual(u.otp_expires, null);
  assert.ok(u.google_sub); assert.strictEqual(u.tests_remaining, 5); assert.deepStrictEqual(u.target_exams, ['jee']);
  assert.ok(Math.abs(new Date(u.free_tests_expire_at).getTime() - (Date.now() + days(30))) < 60000);
  assert.match(u.referral_code, /^PP[A-Z0-9]{1,5}$/); assert.ok(u.password_hash && u.password_hash.startsWith('$2'));
  assert.strictEqual(u.refresh_token, r.json.tokens.refresh);
  assert.strictEqual(await M.Notification.count({ where: { user_id: u.id, title: 'Welcome to RankDesk! 🎉' } }), 1);
  assert.strictEqual(r.json.user.is_verified, true); assert.strictEqual(r.json.user.tests_remaining, 5);
  // same keys as /login for the same account
  await M.User.update({ password_hash: await require('bcryptjs').hash('Passw0rd!', 4) }, { where: { id: u.id } });
  const l = await post('/login', { email: 'newperson@gmail.com', password: 'Passw0rd!' });
  assert.strictEqual(l.status, 200);
  assert.deepStrictEqual(Object.keys(r.json), Object.keys(l.json));
  assert.deepStrictEqual(Object.keys(r.json.user), Object.keys(l.json.user));
  assert.deepStrictEqual(Object.keys(r.json.tokens), Object.keys(l.json.tokens));
  assert.strictEqual(jwt.verify(r.json.tokens.access, process.env.JWT_SECRET).id, u.id);
});

test('name falls back to the email local part when Google sends none or an unusable one', async () => {
  await google(idToken({ email: 'nonameperson@example.test', name: undefined }));
  assert.strictEqual((await M.User.findOne({ where: { email: 'nonameperson@example.test' } })).name, 'nonameperson');
  await google(idToken({ email: 'x1@example.test', name: 'A' }));
  assert.strictEqual((await M.User.findOne({ where: { email: 'x1@example.test' } })).name, 'x1');
});

test('referral: valid code gives 7 tests and pays the referrer exactly once, even when the same account signs in again', async () => {
  const ref = await mkUser({ tests_remaining: 2, free_tests_expire_at: new Date(Date.now() + days(5)) });
  const tok = idToken({ email: 'refd@example.test' });
  const r = await google(tok, { referral_code: ref.referral_code });
  assert.strictEqual(r.status, 200);
  const u = await M.User.findOne({ where: { email: 'refd@example.test' } });
  assert.strictEqual(u.tests_remaining, 7); assert.strictEqual(u.referred_by, ref.id);
  const row = await M.Referral.findOne({ where: { referee_id: u.id } });
  assert.strictEqual(row.status, 'completed'); assert.ok(row.bonus_credited_at);
  assert.strictEqual((await M.User.findByPk(ref.id)).tests_remaining, 3);
  assert.strictEqual(await M.Notification.count({ where: { user_id: ref.id, type: 'referral_bonus' } }), 1);
  await google(tok, { referral_code: ref.referral_code }); await google(idToken({ sub: u.google_sub, email: 'refd@example.test' }), { referral_code: ref.referral_code });
  assert.strictEqual((await M.User.findByPk(ref.id)).tests_remaining, 3, 'a second sign-in pays nothing');
  assert.strictEqual(await M.Referral.count({ where: { referee_id: u.id } }), 1);
  // and the OTP path cannot pay it again: the account is already verified
  assert.strictEqual((await post('/verify-email', { email: 'refd@example.test', otp: '123456' })).status, 200);
  assert.strictEqual((await M.User.findByPk(ref.id)).tests_remaining, 3);
});

test('an unknown referral code is ignored: 5 tests, no referral row', async () => {
  await google(idToken({ email: 'noref@example.test' }), { referral_code: 'NOSUCH' });
  const u = await M.User.findOne({ where: { email: 'noref@example.test' } });
  assert.strictEqual(u.tests_remaining, 5); assert.strictEqual(u.referred_by, null); assert.strictEqual(await M.Referral.count({ where: { referee_id: u.id } }), 0);
});

test('returning address (deleted an account before): 0 tests, no credit, no referral, no bonus paid', async () => {
  const addr = 'comeback@example.test';
  await mkUser({ email: deletedEmailFor(addr), is_verified: false });
  const ref = await mkUser({ tests_remaining: 2 });
  const r = await google(idToken({ email: addr }), { referral_code: ref.referral_code });
  assert.strictEqual(r.status, 200);
  const u = await M.User.findOne({ where: { email: addr } });
  assert.strictEqual(u.tests_remaining, 0); assert.strictEqual(u.contest_credits, 0); assert.strictEqual(u.free_tests_expire_at, null); assert.strictEqual(u.referred_by, null);
  assert.strictEqual(await M.Referral.count({ where: { referee_id: u.id } }), 0);
  assert.strictEqual((await M.User.findByPk(ref.id)).tests_remaining, 2);
  assert.strictEqual(r.json.user.tests_remaining, 0);
});

test('linking a VERIFIED account keeps its password and sets google_sub', async () => {
  const hash = await require('bcryptjs').hash('Keep-me-1', 4);
  const u = await mkUser({ email: 'linkme@gmail.com', password_hash: hash, refresh_token: 'old-refresh' });
  const r = await google(idToken({ email: 'Link.Me+promo@gmail.com' }));
  assert.strictEqual(r.status, 200); assert.strictEqual(r.json.user.id, u.id);
  const row = await M.User.findByPk(u.id);
  assert.ok(row.google_sub); assert.strictEqual(row.password_hash, hash); assert.strictEqual(row.is_verified, true);
  assert.strictEqual((await post('/login', { email: 'linkme@gmail.com', password: 'Keep-me-1' })).status, 200, 'the old password still works');
  assert.strictEqual(await M.Notification.count({ where: { user_id: u.id, title: 'Google sign-in linked' } }), 1);
  assert.strictEqual(await M.User.count({ where: { email: 'linkme@gmail.com' } }), 1, 'no second account');
});

test('linking an UNVERIFIED account (pre-registered by someone else) kills the old password, OTP, reset and refresh tokens', async () => {
  const reg = await post('/register', { name: 'Attacker', email: 'victim@example.test', password: 'attacker-pw-1' });
  assert.strictEqual(reg.status, 201);
  const attackerRefresh = reg.json.tokens.refresh;
  await M.User.update({ reset_token: 'abc', reset_token_expires: new Date(Date.now() + 3600000) }, { where: { email: 'victim@example.test' } });
  const before = await M.User.findOne({ where: { email: 'victim@example.test' } });
  assert.strictEqual(before.is_verified, false); assert.ok(before.otp);
  await new Promise(r => setTimeout(r, 1100)); // a JWT is deterministic within one second (same id, same iat): let the new refresh token differ
  const r =await google(idToken({ email: 'victim@example.test' }));
  assert.strictEqual(r.status, 200); assert.strictEqual(r.json.user.id, before.id);
  const row = await M.User.findByPk(before.id);
  assert.strictEqual(row.is_verified, true); assert.ok(row.google_sub);
  assert.strictEqual(row.otp, null); assert.strictEqual(row.otp_expires, null); assert.strictEqual(row.reset_token, null); assert.strictEqual(row.reset_token_expires, null);
  assert.notStrictEqual(row.password_hash, before.password_hash);
  assert.notStrictEqual(row.refresh_token, attackerRefresh); assert.strictEqual(row.refresh_token, r.json.tokens.refresh);
  assert.strictEqual((await post('/login', { email: 'victim@example.test', password: 'attacker-pw-1' })).status, 401, 'the attacker\'s password no longer works');
  assert.strictEqual((await post('/refresh', { refresh_token: attackerRefresh })).status, 401, 'nor does the attacker\'s refresh token');
  assert.strictEqual((await post('/reset-password', { token: 'abc', password: 'another-pw-12' })).status, 400, 'nor a reset token minted earlier');
});

test('linking an unverified account that carries a pending referral pays the referrer once', async () => {
  const ref = await mkUser({ tests_remaining: 1, free_tests_expire_at: new Date(Date.now() + days(5)) });
  const reg = await post('/register', { name: 'Pending Kid', email: 'pendingkid@example.test', password: 'secret-pw-1', referral_code: ref.referral_code });
  assert.strictEqual(reg.status, 201);
  assert.strictEqual((await M.User.findByPk(ref.id)).tests_remaining, 1);
  await google(idToken({ email: 'pendingkid@example.test' }));
  assert.strictEqual((await M.User.findByPk(ref.id)).tests_remaining, 2);
  await google(idToken({ email: 'pendingkid@example.test' }));
  assert.strictEqual((await M.User.findByPk(ref.id)).tests_remaining, 2);
});

test('an existing google_sub logs in even when the Google email changed, and creates nothing', async () => {
  const u = await mkUser({ email: 'oldmail@example.test', google_sub: 'sub-stable-1' });
  const n = await M.User.count();
  const r = await google(idToken({ sub: 'sub-stable-1', email: 'brandnew-address@example.test' }));
  assert.strictEqual(r.status, 200); assert.strictEqual(r.json.user.id, u.id); assert.strictEqual(r.json.user.email, 'oldmail@example.test');
  assert.strictEqual(await M.User.count(), n);
});

test('an email already linked to a DIFFERENT Google account is refused, not taken over', async () => {
  const u = await mkUser({ email: 'recycled@example.test', google_sub: 'sub-person-A' });
  const r = await google(idToken({ sub: 'sub-person-B', email: 'recycled@example.test' }));
  assert.strictEqual(r.status, 403);
  assert.strictEqual((await M.User.findByPk(u.id)).google_sub, 'sub-person-A');
});

test('an admin account is never linked by email match', async () => {
  const u = await mkUser({ email: 'boss@example.test', role: 'admin' });
  const r = await google(idToken({ email: 'boss@example.test' }));
  assert.strictEqual(r.status, 403); assert.strictEqual((await M.User.findByPk(u.id)).google_sub, null);
});

test('the deleted-account marker domain is rejected', async () => {
  const n = await M.User.count();
  const r = await google(idToken({ email: 'someone@deleted.invalid' }));
  assert.strictEqual(r.status, 400); assert.strictEqual(await M.User.count(), n);
});

test('a deleted account row is never signed into through a stale google_sub', async () => {
  await mkUser({ email: deletedEmailFor('gone@example.test'), google_sub: 'sub-gone' });
  assert.strictEqual((await google(idToken({ sub: 'sub-gone', email: 'gone@example.test' }))).status, 401);
});
