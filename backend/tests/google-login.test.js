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
const { OAuth2Client, gaxios } = require('google-auth-library');
// Routes destructure sendMail at require time, so it is replaced before the router loads.
const mailed = [];
require('../utils/email').sendMail = async (m) => { mailed.push(m); return { sent: true }; };
const M = require('../models');
const { deletedEmailFor, deletedBefore } = require('../middleware/auth');

const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const pubPem = publicKey.export({ type: 'spki', format: 'pem' });
let certsFail = null;
OAuth2Client.prototype.getFederatedSignonCertsAsync = async function () { if (certsFail) throw certsFail; return { certs: { k1: pubPem }, format: 'PEM' }; };

const AUD = process.env.GOOGLE_CLIENT_ID;
let seq = 0;
const idToken = (over = {}, opts = {}) => {
  seq++;
  const claims = { iss: 'https://accounts.google.com', aud: AUD, sub: `1000${seq}`, email: `g${seq}@example.test`, email_verified: true, name: 'Asha Verma', hd: 'example.test', ...over }; // hd: a Workspace domain, so Google vouches for the (example.test) address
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
  assert.strictEqual((await google(idToken(), { referral_code: ['A', 'B'] })).status, 200, 'an unusable referral_code is ignored, it never blocks sign-in');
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

test('Google unreachable while fetching its keys: 503 (a REAL GaxiosError), not a misleading "token rejected"', async () => {
  certsFail = new gaxios.GaxiosError('Failed to retrieve verification certificates: getaddrinfo ENOTFOUND www.googleapis.com', {});
  try { assert.strictEqual((await google(idToken())).status, 503); } finally { certsFail = null; }
  // an Error that merely claims the name is not Google being down
  certsFail = Object.assign(new Error('x'), { name: 'GaxiosError' });
  try { assert.strictEqual((await google(idToken())).status, 401); } finally { certsFail = null; }
});

test('token never reaches the logs, on success or failure', async () => {
  const lines = [];
  const orig = { log: console.log, warn: console.warn, error: console.error };
  for (const k of Object.keys(orig)) console[k] = (...a) => { lines.push(a.map(x => (x && x.stack) || String(x)).join(' ')); };
  const good = idToken(); const expired = idToken({ exp: Math.floor(Date.now() / 1000) - 3600, iat: Math.floor(Date.now() / 1000) - 7200 }); const junk = 'aaa.bbb.ccc';
  const boom = idToken({ email: 'boom@example.test' }); let r500;
  // A forced DB error shaped like Sequelize's: its message, sql and parameters quote the e-mail, google_sub and password hash.
  const boomSub = boom && JSON.parse(Buffer.from(boom.split('.')[1], 'base64url')).sub;
  const realCreate = M.User.create;
  M.User.create = async () => { throw Object.assign(new Error('Duplicate entry \'boom@example.test\' for key google_sub=' + boomSub), { name: 'SequelizeDatabaseError', parent: { code: 'ER_BOOM', sql: 'INSERT INTO users (email, google_sub, password_hash) VALUES (?)', parameters: ['boom@example.test', boomSub, '$2a$04$secrethashsecrethashsecret'] }, sql: 'INSERT ... boom@example.test' }); };
  try { await google(good); await google(expired); await google(junk); await google('only-one-segment'); r500 = await google(boom); } finally { M.User.create = realCreate; Object.assign(console, orig); }
  assert.strictEqual(r500.status, 500, 'a failure after verification is a 500 ...');
  const all = lines.join('\n');
  assert.ok(all.includes('[auth/google] failed: SequelizeDatabaseError ER_BOOM') && /\n\s+at /.test(all), '... logged with its class, driver code and stack frames');
  for (const secret of ['boom@example.test', boomSub, 'secrethash', 'INSERT', 'Duplicate entry', 'parameters']) assert.ok(!all.includes(secret), `a DB error must not leak ${secret} into the logs`);
  for (const t of [good, expired, junk, boom, 'only-one-segment']) assert.ok(!all.includes(t), 'token found in logs');
  assert.ok(!all.includes(good.split('.')[1]) && !all.includes(boom.split('.')[1]), 'payload segment found in logs');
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
  assert.strictEqual((await post('/verify-email', { email: 'refd@example.test', otp: '123456' })).status, 400); // already verified: a stranger gets the wrong-code answer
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
  await new Promise(r => setTimeout(r, 50));
  const m = mailed.filter(x => x.to === 'linkme@gmail.com' && /Google sign-in linked/.test(x.subject));
  assert.strictEqual(m.length, 1, 'the owner is told, at the account\'s own address'); assert.ok(m[0].text.includes('If this was not you'));
  await google(idToken({ sub: row.google_sub, email: 'Link.Me+promo@gmail.com' }));
  await new Promise(r => setTimeout(r, 50));
  assert.strictEqual(mailed.filter(x => x.to === 'linkme@gmail.com' && /linked/.test(x.subject)).length, 1, 'signing in again does not mail again');
});

test('S1: an address Google cannot vouch for (not gmail, no hd) touches no account: no link, no new account', async () => {
  const victim = await mkUser({ email: 'ceo@corp-mail.test' });
  const n = await M.User.count();
  const r = await google(idToken({ email: 'ceo@corp-mail.test', hd: undefined }));
  assert.strictEqual(r.status, 403); assert.strictEqual(r.json.error, 'This Google account uses an email Google cannot vouch for. Please sign up with your email and password instead.');
  assert.strictEqual((await M.User.findByPk(victim.id)).google_sub, null);
  assert.strictEqual((await google(idToken({ email: 'nobody@corp-mail.test', hd: '   ' }))).status, 403, 'a blank hd is not a vouch');
  assert.strictEqual(await M.User.count(), n);
  // gmail / googlemail need no hd; a Workspace domain is vouched by hd
  assert.strictEqual((await google(idToken({ email: 'fresh.person@googlemail.com', hd: undefined }))).status, 200);
  assert.ok(await M.User.findOne({ where: { email: 'freshperson@gmail.com' } }), 'googlemail.com is stored as gmail.com, like every other route');
  assert.strictEqual((await google(idToken({ email: 'staff@school.test', hd: 'school.test' }))).status, 200);
});

test('S1: a sub-matched login of an already linked account stays allowed even when the address is no longer vouched', async () => {
  const u = await mkUser({ email: 'kept@example.test', google_sub: 'sub-novouch' });
  const r = await google(idToken({ sub: 'sub-novouch', email: 'moved@corp-mail.test', hd: undefined }));
  assert.strictEqual(r.status, 200); assert.strictEqual(r.json.user.id, u.id);
});

test('S4: a google_sub that belongs to an admin account is refused too', async () => {
  await mkUser({ email: 'boss2@example.test', role: 'superadmin', google_sub: 'sub-boss' });
  assert.strictEqual((await google(idToken({ sub: 'sub-boss' }))).status, 403);
});

test('L2: target_exams picks the exams of a NEW account only; bad shapes are 400', async () => {
  assert.strictEqual((await google(idToken({ email: 'exams1@example.test' }), { target_exams: ['neet', 'upsc'] })).status, 200);
  assert.deepStrictEqual((await M.User.findOne({ where: { email: 'exams1@example.test' } })).target_exams, ['neet', 'upsc']);
  const old = await mkUser({ email: 'exams2@example.test', target_exams: ['jee'] });
  await google(idToken({ email: 'exams2@example.test' }), { target_exams: ['gate'] });
  assert.deepStrictEqual((await M.User.findByPk(old.id)).target_exams, ['jee'], 'an existing account keeps its exams');
  for (const bad of ['neet', [], [1], [{}], Array(21).fill('jee'), ['x'.repeat(31)]]) assert.strictEqual((await google(idToken(), { target_exams: bad })).status, 400, JSON.stringify(bad));
  await google(idToken({ email: 'exams3@example.test' }), { target_exams: null });
  assert.deepStrictEqual((await M.User.findOne({ where: { email: 'exams3@example.test' } })).target_exams, ['jee'], 'null means the default');
});

test('S2: an UNVERIFIED row on the address is RETIRED, not linked: the pre-registering attacker loses everything, the real owner gets a fresh account', async () => {
  const legit = await mkUser({ tests_remaining: 2, free_tests_expire_at: new Date(Date.now() + days(5)) });          // the real owner's friend, whose code the owner uses
  const decoy = await mkUser({ tests_remaining: 2, free_tests_expire_at: new Date(Date.now() + days(5)) });         // the referrer the attacker used
  const reg = await post('/register', { name: 'Attacker', email: 'victim@example.test', password: 'attacker-pw-1', referral_code: decoy.referral_code });
  assert.strictEqual(reg.status, 201);
  const old = await M.User.findOne({ where: { email: 'victim@example.test' } });
  assert.strictEqual(old.is_verified, false); assert.ok(old.otp);
  const attackerAccess = reg.json.tokens.access, attackerRefresh = reg.json.tokens.refresh;
  await M.DeviceToken.create({ user_id: old.id, token: 'attacker-fcm-token', platform: 'android' });
  await M.Referral.create({ referrer_id: old.id, referee_id: (await mkUser()).id, status: 'pending' }); // a pending referral the attacker is the referrer of
  assert.strictEqual((await fetch(`${base}/me`, { headers: { Authorization: `Bearer ${attackerAccess}` } })).status, 200, 'the attacker\'s access token works before');
  assert.strictEqual(await M.Referral.count({ where: { referee_id: old.id, status: 'pending' } }), 1);
  await new Promise(r => setTimeout(r, 1100)); // a JWT is deterministic within one second: let the new refresh token differ

  const r = await google(idToken({ email: 'victim@example.test' }), { referral_code: legit.referral_code });
  assert.strictEqual(r.status, 200, JSON.stringify(r.json));
  assert.notStrictEqual(r.json.user.id, old.id, 'a NEW account, not the attacker\'s row');
  const fresh = await M.User.findByPk(r.json.user.id);
  assert.strictEqual(fresh.email, 'victim@example.test'); assert.strictEqual(fresh.is_verified, true); assert.ok(fresh.google_sub); assert.strictEqual(fresh.otp, null);
  assert.strictEqual(fresh.tests_remaining, 7, 'normal sign-up gift with the legit referral code: 5 + 2');
  assert.strictEqual(fresh.referred_by, legit.id);

  const row = await M.User.findByPk(old.id);
  assert.match(row.email, /^deleted-unclaimed-[0-9a-f]{16}@deleted\.invalid$/, 'on the deleted-marker domain');
  assert.strictEqual(row.name, 'Deleted user'); assert.strictEqual(row.google_sub, null);
  for (const k of ['otp', 'otp_expires', 'refresh_token', 'reset_token', 'reset_token_expires', 'referral_code', 'referred_by']) assert.strictEqual(row[k], null, k);
  assert.notStrictEqual(row.password_hash, old.password_hash); assert.strictEqual(row.tests_remaining, 0); assert.strictEqual(row.is_verified, false);
  assert.strictEqual((await fetch(`${base}/me`, { headers: { Authorization: `Bearer ${attackerAccess}` } })).status, 401, 'the already-issued access token is dead at once (isDeleted)');
  assert.strictEqual((await post('/refresh', { refresh_token: attackerRefresh })).status, 401);
  assert.strictEqual((await post('/login', { email: 'victim@example.test', password: 'attacker-pw-1' })).status, 401, 'the attacker\'s password no longer works');
  assert.strictEqual(await M.DeviceToken.count({ where: { user_id: old.id } }), 0, 'device tokens (push to the attacker\'s phone) are gone');
  assert.strictEqual(await M.Referral.count({ where: { [require('sequelize').Op.or]: [{ referee_id: old.id }, { referrer_id: old.id }] } }), 0, 'referrals either side are gone');
  assert.strictEqual((await M.User.findByPk(decoy.id)).tests_remaining, 2, 'the attacker\'s referrer is not paid');
  assert.strictEqual((await M.User.findByPk(legit.id)).tests_remaining, 3, 'the real owner\'s referrer is paid once');

  // NOT in the returning-address registry: the owner is not treated as someone who deleted an account before
  assert.strictEqual(await deletedBefore('victim@example.test'), false);
});

test('S2: retiring the stale row and creating the account are ONE transaction: a failure leaves the old row exactly as it was', async () => {
  const reg = await post('/register', { name: 'Stale', email: 'atomic@example.test', password: 'stale-pw-1' });
  assert.strictEqual(reg.status, 201);
  const before = (await M.User.findOne({ where: { email: 'atomic@example.test' } })).get({ plain: true });
  const realCreate = M.User.create; M.User.create = async () => { throw new Error('create failed'); };
  const e = console.error; console.error = () => {};
  let r; try { r = await google(idToken({ email: 'atomic@example.test' })); } finally { M.User.create = realCreate; console.error = e; }
  assert.strictEqual(r.status, 500);
  const after = (await M.User.findOne({ where: { email: 'atomic@example.test' } })).get({ plain: true });
  assert.deepStrictEqual(after, before, 'rolled back: not retired');
  assert.strictEqual((await post('/login', { email: 'atomic@example.test', password: 'stale-pw-1' })).status, 200);
});

test('S2: an unverified ADMIN row is never retired', async () => {
  const a = await mkUser({ email: 'unverified-admin@example.test', role: 'admin', is_verified: false });
  assert.strictEqual((await google(idToken({ email: 'unverified-admin@example.test' }))).status, 403);
  assert.strictEqual((await M.User.findByPk(a.id)).email, 'unverified-admin@example.test');
});

test('S2: an unverified row that is the very referrer named in the request is not paid, and the sign-up still works', async () => {
  const reg = await post('/register', { name: 'Self', email: 'selfref@example.test', password: 'self-pw-12' });
  const code = (await M.User.findOne({ where: { email: 'selfref@example.test' } })).referral_code;
  assert.ok(code); assert.strictEqual(reg.status, 201);
  const r = await google(idToken({ email: 'selfref@example.test' }), { referral_code: code });
  assert.strictEqual(r.status, 200); assert.strictEqual(r.json.user.tests_remaining, 5); assert.strictEqual(r.json.user.referral_code === code, false);
});

// Payment needs no e-mail verification, so an unverified row can own a paid pack: retiring it would destroy what the owner paid for.
const PURCHASE_ERR = 'This email already has an account with a purchase. Verify it with the code we emailed, or use Forgot password, or write to support.';
const snapshot = async (email) => { const u = await M.User.findOne({ where: { email } }); return { user: u.get({ plain: true }), tx: (await M.Transaction.findAll({ where: { user_id: u.id }, order: [['id', 'ASC']] })).map(x => x.get({ plain: true })), id: u.id }; };
const untouched = async (email, before) => { const after = await snapshot(email); assert.deepStrictEqual(after, before, 'nothing was changed'); };

test('P1: unverified row with a completed (success) payment is NOT retired and NOT linked: 409 account_has_purchase, nothing touched', async () => {
  const reg = await post('/register', { name: 'Payer', email: 'payer@example.test', password: 'payer-pw-12' });
  assert.strictEqual(reg.status, 201);
  const row = await M.User.findOne({ where: { email: 'payer@example.test' } });
  await row.update({ plan_type: 'monthly', plan_expiry: new Date(Date.now() + days(20)), tests_remaining: 30 });
  await M.Transaction.create({ user_id: row.id, amount: 59, status: 'success', razorpay_order_id: 'order_x', razorpay_payment_id: 'pay_x', invoice_number: 'INV-1' });
  const before = await snapshot('payer@example.test'); const n = await M.User.count();
  const r = await google(idToken({ email: 'payer@example.test' }));
  assert.strictEqual(r.status, 409); assert.deepStrictEqual(r.json, { error: PURCHASE_ERR, reason: 'account_has_purchase' });
  await untouched('payer@example.test', before);
  assert.strictEqual(await M.User.count(), n, 'no new account either');
  assert.strictEqual((await post('/refresh', { refresh_token: reg.json.tokens.refresh })).status, 200, 'the stored refresh token still works');
  assert.strictEqual((await post('/login', { email: 'payer@example.test', password: 'payer-pw-12' })).status, 200, 'and its owner can still sign in with the password');
});

test('P1: unverified row on a paid plan_type (no Transaction row, e.g. granted by an admin) is NOT retired: 409', async () => {
  await post('/register', { name: 'Granted', email: 'granted@example.test', password: 'granted-pw-1' });
  await M.User.update({ plan_type: 'starter' }, { where: { email: 'granted@example.test' } });
  const before = await snapshot('granted@example.test');
  const r = await google(idToken({ email: 'granted@example.test' }));
  assert.strictEqual(r.status, 409); assert.strictEqual(r.json.reason, 'account_has_purchase');
  await untouched('granted@example.test', before);
});

test('P1: refunded, refund_due and payment-id-bearing orders all count as money taken: 409', async () => {
  const cases = [['refunded', {}, null], ['failed', { refund_due: true }, null], ['failed', {}, 'pay_late']];
  let i = 0;
  for (const [status, metadata, pid] of cases) {
    const email = `paidcase${++i}@example.test`;
    await post('/register', { name: 'Case', email, password: 'case-pw-123' });
    const u = await M.User.findOne({ where: { email } });
    await M.Transaction.create({ user_id: u.id, amount: 10, status, metadata, razorpay_payment_id: pid });
    const before = await snapshot(email);
    const r = await google(idToken({ email }));
    assert.strictEqual(r.status, 409, `${status} ${JSON.stringify(metadata)} ${pid}`); assert.strictEqual(r.json.reason, 'account_has_purchase');
    await untouched(email, before);
  }
});

test('P1 decision: an unverified FREE row whose only order is an abandoned pending one (no payment id, never took money) is still retired', async () => {
  await post('/register', { name: 'Abandoner', email: 'abandon@example.test', password: 'abandon-pw-1' });
  const u = await M.User.findOne({ where: { email: 'abandon@example.test' } });
  await M.Transaction.create({ user_id: u.id, amount: 59, status: 'pending', razorpay_order_id: 'order_abandoned' });
  const r = await google(idToken({ email: 'abandon@example.test' }));
  assert.strictEqual(r.status, 200); assert.notStrictEqual(r.json.user.id, u.id);
  assert.match((await M.User.findByPk(u.id)).email, /@deleted\.invalid$/);
  assert.strictEqual((await M.Transaction.findOne({ where: { user_id: u.id } })).status, 'failed', 'the open order is closed, as in a deletion');
});

test('P3a: the row becoming verified between the read and the lock aborts the retirement: 409 account_changed, nothing written', async () => {
  await post('/register', { name: 'Racer', email: 'race@example.test', password: 'racer-pw-12' });
  const realFind = M.User.findOne; let flipped = false;
  M.User.findOne = async function (o) { const r = await realFind.call(this, o); if (!flipped && o?.where?.email === 'race@example.test' && r) { flipped = true; await M.User.update({ is_verified: true, otp: null }, { where: { id: r.id } }); } return r; };
  const n = await M.User.count(); let r;
  try { r = await google(idToken({ email: 'race@example.test' })); } finally { M.User.findOne = realFind; }
  assert.strictEqual(flipped, true);
  assert.strictEqual(r.status, 409); assert.strictEqual(r.json.reason, 'account_changed');
  const row = await M.User.findOne({ where: { email: 'race@example.test' } });
  assert.ok(row && row.is_verified === true && row.google_sub === null, 'the (now verified) row is intact and unlinked');
  assert.strictEqual(await M.User.count(), n);
  // a retry sees a VERIFIED account and links it
  const again = await google(idToken({ email: 'race@example.test' }));
  assert.strictEqual(again.status, 200); assert.strictEqual(again.json.user.id, row.id);
});

test('P3a: the address changing under the lock aborts too', async () => {
  await post('/register', { name: 'Mover', email: 'mover@example.test', password: 'mover-pw-12' });
  const realFind = M.User.findOne; let moved = false;
  M.User.findOne = async function (o) { const r = await realFind.call(this, o); if (!moved && o?.where?.email === 'mover@example.test' && r) { moved = true; await M.User.update({ email: 'mover2@example.test' }, { where: { id: r.id } }); } return r; };
  let r; try { r = await google(idToken({ email: 'mover@example.test' })); } finally { M.User.findOne = realFind; }
  assert.strictEqual(r.status, 409); assert.strictEqual(r.json.reason, 'account_changed');
  assert.strictEqual(await M.User.count({ where: { email: 'mover@example.test' } }), 0);
});

test('S3: completeReferral pays exactly once even when two verifications race', async () => {
  const { completeReferral } = require('../routes/auth');
  const ref = await mkUser({ tests_remaining: 2, free_tests_expire_at: new Date(Date.now() + days(5)) });
  const kid = await mkUser({ is_verified: false, referred_by: ref.id });
  await M.Referral.create({ referrer_id: ref.id, referee_id: kid.id, status: 'pending' });
  const got = await Promise.all([completeReferral(kid), completeReferral(kid), completeReferral(kid)]);
  assert.strictEqual(got.filter(Boolean).length, 1, 'one winner');
  assert.strictEqual((await M.User.findByPk(ref.id)).tests_remaining, 3);
  assert.strictEqual((await M.Referral.findOne({ where: { referee_id: kid.id } })).status, 'completed');
  assert.strictEqual(await completeReferral(kid), null, 'and a later call pays nothing');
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
