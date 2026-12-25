// PUT /api/auth/change-password. No network: sendMail is stubbed. bcrypt cost 4.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'change-password-'));
process.env.QA_SQLITE_FILE = path.join(scratch, 'qa.sqlite');
process.env.JWT_SECRET = 'x'; process.env.JWT_REFRESH_SECRET = 'y';
process.env.BCRYPT_ROUNDS = '4';
process.env.FRONTEND_URL = 'https://app.example.test';
require('./sqlite-db.js');
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const sha = (v) => require('node:crypto').createHash('sha256').update(v).digest('hex'); // reset tokens are stored hashed
const mailed = []; let mailFails = false;
require('../utils/email').sendMail = async (m) => { if (mailFails) throw new Error('smtp down'); mailed.push(m); return { sent: true }; };
const M = require('../models');

let srv, base, seq = 0;
before(async () => {
  await M.sequelize.sync();
  const app = express(); app.use(express.json());
  app.use('/api/auth', require('../routes/auth'));
  srv = await new Promise(r => { const s = app.listen(0, () => r(s)); });
  base = `http://127.0.0.1:${srv.address().port}/api/auth`;
});
after(async () => { srv.close(); await M.sequelize.close(); try { fs.rmSync(scratch, { recursive: true, force: true }); } catch {} });

const call = async (method, p, body, token) => { const r = await fetch(`${base}${p}`, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) }); return { status: r.status, json: await r.json() }; };
const change = (token, body) => call('PUT', '/change-password', body, token);
const OLD = 'old-secret-1';
// A signed-in user: a row, then a real /login so the stored refresh token and the class are exactly what login makes.
const mkUser = async ({ remember = true, google = false } = {}) => {
  seq++; const email = `cp${seq}@example.test`;
  const u = await M.User.create({ name: 'Asha', email, password_hash: await bcrypt.hash(google ? 'random-nobody-knows-' + seq : OLD, 4), is_verified: true, referral_code: `CP${seq}X`, tests_remaining: 5, ...(google ? { google_sub: `g-${seq}` } : {}) });
  // a Google-created account cannot log in with a password: sign its tokens the way startSession does
  if (google) { const access = jwt.sign({ id: u.id, role: u.role }, 'x', { expiresIn: '1h' }); const refresh = jwt.sign({ id: u.id, rem: true }, 'y', { expiresIn: '60d' }); await u.update({ refresh_token: refresh }); return { u, email, access, refresh }; }
  const l = await call('POST', '/login', { email, password: OLD, remember });
  assert.strictEqual(l.status, 200);
  return { u, email, access: l.json.tokens.access, refresh: l.json.tokens.refresh };
};
const hashOf = async (id) => (await M.User.findByPk(id)).password_hash;
const life = (t) => { const d = jwt.decode(t); return d.exp - d.iat; };
const DAY = 86400;
const refreshWith = (rt) => call('POST', '/refresh', { refresh_token: rt });

test('needs a signed-in user', async () => {
  assert.strictEqual((await change(null, { current_password: OLD, new_password: 'brand-new-pw' })).status, 401);
  assert.strictEqual((await change('junk', { current_password: OLD, new_password: 'brand-new-pw' })).status, 401);
});

test('success: new tokens, the new password logs in, the old one does not, other sessions are revoked', async () => {
  const a = await mkUser();
  const other = (await call('POST', '/login', { email: a.email, password: OLD, remember: true })).json.tokens; // a second device: the stored token is now THIS one
  const r = await change(other.access, { current_password: OLD, new_password: 'brand-new-pw' });
  assert.strictEqual(r.status, 200, JSON.stringify(r.json));
  assert.ok(r.json.tokens.access && r.json.tokens.refresh && jwt.verify(r.json.tokens.access, 'x').id === a.u.id);
  assert.ok(!('password_hash' in r.json) && !JSON.stringify(r.json).includes('brand-new-pw'));
  assert.strictEqual((await refreshWith(a.refresh)).status, 401, 'the first device\'s refresh token is dead');
  assert.strictEqual((await refreshWith(other.refresh)).status, 401, 'so is the one the change was made with');
  assert.strictEqual((await refreshWith(r.json.tokens.refresh)).status, 200, 'the new one refreshes');
  assert.strictEqual((await call('POST', '/login', { email: a.email, password: 'brand-new-pw' })).status, 200);
  assert.strictEqual((await call('POST', '/login', { email: a.email, password: OLD })).status, 401);
});

test('the lifetime class is kept: a remember:false session stays 1 day, a long one stays 60 days, an old no-claim token stays long', async () => {
  const s = await mkUser({ remember: false });
  const r1 = await change(s.access, { current_password: OLD, new_password: 'brand-new-pw' });
  assert.strictEqual(r1.status, 200); assert.strictEqual(life(r1.json.tokens.refresh), DAY); assert.strictEqual(jwt.decode(r1.json.tokens.refresh).rem, false);
  const l = await mkUser({ remember: true });
  const r2 = await change(l.access, { current_password: OLD, new_password: 'brand-new-pw' });
  assert.strictEqual(life(r2.json.tokens.refresh), 60 * DAY); assert.strictEqual(jwt.decode(r2.json.tokens.refresh).rem, true);
  const o = await mkUser(); await o.u.update({ refresh_token: jwt.sign({ id: o.u.id }, 'y', { expiresIn: '60d' }) }); // issued before the class existed
  const r3 = await change(o.access, { current_password: OLD, new_password: 'brand-new-pw' });
  assert.strictEqual(life(r3.json.tokens.refresh), 60 * DAY);
  const n = await mkUser(); await M.User.update({ refresh_token: null }, { where: { id: n.u.id } }); // signed out elsewhere, access token still valid: the safer short class
  const r4 = await change(n.access, { current_password: OLD, new_password: 'brand-new-pw' });
  assert.strictEqual(r4.status, 200); assert.strictEqual(life(r4.json.tokens.refresh), DAY);
});

test('the class comes from the stored token, never from the client', async () => {
  const s = await mkUser({ remember: false });
  const r = await change(s.access, { current_password: OLD, new_password: 'brand-new-pw', remember: true, rem: true });
  assert.strictEqual(r.status, 200); assert.strictEqual(life(r.json.tokens.refresh), DAY);
});

test('wrong current password: 401 wrong_password, generic, nothing changes; the limiter stops the 6th attempt even with the right password', async () => {
  const a = await mkUser(); const h = await hashOf(a.u.id);
  for (let i = 0; i < 5; i++) {
    const r = await change(a.access, { current_password: 'not-it-' + i, new_password: 'brand-new-pw' });
    assert.strictEqual(r.status, 401); assert.strictEqual(r.json.reason, 'wrong_password');
    assert.ok(!JSON.stringify(r.json).includes('not-it-'));
  }
  assert.strictEqual(await hashOf(a.u.id), h);
  const r6 = await change(a.access, { current_password: OLD, new_password: 'brand-new-pw' });
  assert.strictEqual(r6.status, 429); assert.strictEqual(r6.json.reason, 'change_password_rate_limited');
  assert.strictEqual(await hashOf(a.u.id), h, 'the right password does not get through while limited');
  assert.strictEqual((await refreshWith(a.refresh)).status, 200, 'and the session was not touched');
  const b = await mkUser(); // another user has their own budget
  assert.strictEqual((await change(b.access, { current_password: OLD, new_password: 'brand-new-pw' })).status, 200);
});

test('successes are not counted against the limiter', async () => {
  const a = await mkUser(); let pw = OLD, token = a.access;
  for (let i = 0; i < 7; i++) { const next = 'rotating-pw-' + i; const r = await change(token, { current_password: pw, new_password: next }); assert.strictEqual(r.status, 200, `change ${i}`); pw = next; token = r.json.tokens.access; }
});

test('new == current is a 400 and changes nothing', async () => {
  const a = await mkUser(); const h = await hashOf(a.u.id);
  const r = await change(a.access, { current_password: OLD, new_password: OLD });
  assert.strictEqual(r.status, 400); assert.strictEqual(r.json.reason, 'same_password');
  assert.strictEqual(await hashOf(a.u.id), h); assert.strictEqual((await refreshWith(a.refresh)).status, 200);
});

test('weak and odd inputs are a 400 with no state change and the value never echoed', async () => {
  const a = await mkUser();
  const bad = [
    { current_password: OLD, new_password: ['brand-new-pw', 'x'] },
    { current_password: [OLD], new_password: 'brand-new-pw' },
    { current_password: OLD, new_password: { $ne: 1 } },
    { current_password: { a: 1 }, new_password: 'brand-new-pw' },
    { current_password: OLD, new_password: '' },
    { current_password: '', new_password: 'brand-new-pw' },
    { current_password: OLD, new_password: 'short7!' },
    { current_password: OLD, new_password: 'a'.repeat(129) },
    { current_password: OLD, new_password: 12345678 },
    { current_password: OLD },
    { new_password: 'brand-new-pw' },
    {},
  ];
  // Failed attempts (a 400 included) count against the limiter, 5 per user: a fresh user takes each batch of 4, and each is checked untouched.
  const users = [a];
  for (const [i, b] of bad.entries()) { if (i && i % 4 === 0) users.push(await mkUser()); const u = users[users.length - 1]; const r = await change(u.access, b); assert.strictEqual(r.status, 400, JSON.stringify(b).slice(0, 60)); assert.ok(!JSON.stringify(r.json).includes('brand-new-pw') && !JSON.stringify(r.json).includes('short7!')); }
  for (const u of users) { assert.ok(await bcrypt.compare(OLD, await hashOf(u.u.id))); assert.strictEqual(mailed.filter(m => m.to === u.email).length, 0); assert.strictEqual(await M.Notification.count({ where: { user_id: u.u.id } }), 0); assert.strictEqual((await refreshWith(u.refresh)).status, 200); }
  // 8 and 128 characters are the edges that are allowed
  const ok = await change(a.access, { current_password: OLD, new_password: 'a'.repeat(128) });
  assert.strictEqual(ok.status, 200);
  const ok8 = await change(ok.json.tokens.access, { current_password: 'a'.repeat(128), new_password: '12345678' });
  assert.strictEqual(ok8.status, 200);
});

test('a Google-only account: 400 pointing at Forgot password, nothing changes', async () => {
  const g = await mkUser({ google: true }); const h = await hashOf(g.u.id);
  const r = await change(g.access, { current_password: 'whatever-i-guess', new_password: 'brand-new-pw' });
  assert.strictEqual(r.status, 400); assert.strictEqual(r.json.reason, 'google_account'); assert.match(r.json.error, /Forgot password/);
  assert.strictEqual(await hashOf(g.u.id), h); assert.strictEqual((await refreshWith(g.refresh)).status, 200);
  assert.strictEqual(mailed.filter(m => m.to === g.email).length, 0);
});

test('an account with no password hash at all is refused like a wrong password', async () => {
  const a = await mkUser(); await a.u.update({ password_hash: null });
  const r = await change(a.access, { current_password: OLD, new_password: 'brand-new-pw' });
  assert.strictEqual(r.status, 401); assert.strictEqual(await hashOf(a.u.id), null);
});

test('other users are unaffected', async () => {
  const a = await mkUser(), b = await mkUser(); const hb = await hashOf(b.u.id);
  assert.strictEqual((await change(a.access, { current_password: OLD, new_password: 'brand-new-pw' })).status, 200);
  assert.strictEqual(await hashOf(b.u.id), hb); assert.strictEqual((await refreshWith(b.refresh)).status, 200);
  assert.strictEqual((await call('POST', '/login', { email: b.email, password: OLD })).status, 200);
  assert.strictEqual(await M.Notification.count({ where: { user_id: b.u.id } }), 0);
  assert.strictEqual(mailed.filter(m => m.to === b.email).length, 0);
});

test('one email and one notification per change, no password in either, and a pending reset link dies', async () => {
  const a = await mkUser(); await a.u.update({ reset_token: sha('pending-reset-token'), reset_token_expires: new Date(Date.now() + 3600000) });
  const r = await change(a.access, { current_password: OLD, new_password: 'brand-new-pw' });
  assert.strictEqual(r.status, 200);
  const mine = mailed.filter(m => m.to === a.email);
  assert.strictEqual(mine.length, 1); assert.match(mine[0].subject, /password was changed/);
  assert.ok(mine[0].html.includes('https://app.example.test/forgot-password'));
  assert.ok(![mine[0].subject, mine[0].html, mine[0].text].join('').match(/brand-new-pw|old-secret-1|token=/));
  await new Promise(res => setTimeout(res, 50)); // the bell is written in the background
  const ns = await M.Notification.findAll({ where: { user_id: a.u.id } });
  assert.strictEqual(ns.length, 1); assert.strictEqual(ns[0].title, 'Your password was changed');
  assert.ok(!JSON.stringify(ns[0].toJSON()).match(/brand-new-pw|old-secret-1/));
  const row = await M.User.findByPk(a.u.id); assert.strictEqual(row.reset_token, null);
});

test('a failed mail does not fail the change', async () => {
  const a = await mkUser(); mailFails = true;
  const log = console.error; const lines = []; console.error = (...x) => lines.push(x.join(' '));
  let r; try { r = await change(a.access, { current_password: OLD, new_password: 'brand-new-pw' }); await new Promise(res => setTimeout(res, 20)); } finally { console.error = log; mailFails = false; }
  assert.strictEqual(r.status, 200); assert.ok(lines.some(l => /password-changed email failed/.test(l)));
});

test('two racing changes with the same current password: one wins, one is told to retry, one mail', async () => {
  const a = await mkUser();
  const [x, y] = await Promise.all([change(a.access, { current_password: OLD, new_password: 'first-new-pw' }), change(a.access, { current_password: OLD, new_password: 'second-new-pw' })]);
  assert.deepStrictEqual([x.status, y.status].sort(), [200, 409]);
  assert.strictEqual(mailed.filter(m => m.to === a.email).length, 1);
});

test('passwords never reach the logs, success or failure', async () => {
  const a = await mkUser(); const seen = [];
  const keep = {}; for (const k of ['log', 'info', 'warn', 'error']) { keep[k] = console[k]; console[k] = (...x) => seen.push(x.map(v => (typeof v === 'string' ? v : JSON.stringify(v))).join(' ')); }
  try {
    await change(a.access, { current_password: 'guess-secret-77', new_password: 'logged-new-pw' });
    await change(a.access, { current_password: OLD, new_password: 'logged-new-pw' });
    await change(a.access, { current_password: 'logged-new-pw', new_password: ['logged-array-pw'] });
    const real = M.User.update; M.User.update = async () => { throw Object.assign(new Error('boom logged-new-pw'), { name: 'SequelizeDatabaseError', sql: 'UPDATE users SET password_hash = $1' }); };
    try { await change(a.access, { current_password: 'logged-new-pw', new_password: 'logged-newer-pw' }); } finally { M.User.update = real; }
  } finally { Object.assign(console, keep); }
  const all = seen.join('\n');
  assert.ok(!/guess-secret-77|logged-new-pw|logged-array-pw|logged-newer-pw|old-secret-1|\$2[aby]\$/.test(all), all);
});

const pvOf = (t) => jwt.decode(t).pv;

test('refresh tokens carry pv, a one-way fingerprint that is not the hash', async () => {
  const a = await mkUser(); const hash = await hashOf(a.u.id);
  const pv = pvOf(a.refresh);
  assert.match(pv, /^[0-9a-f]{16}$/); assert.ok(!hash.includes(pv));
  const r = await change(a.access, { current_password: OLD, new_password: 'brand-new-pw' });
  assert.notStrictEqual(pvOf(r.json.tokens.refresh), pv, 'the new pair is minted from the new password');
  assert.notStrictEqual(r.json.tokens.refresh, a.refresh, 'so it differs from the old token even in the same second');
});

test('an old token forced back into the stored column after the change is still refused (the racing /refresh case)', async () => {
  const a = await mkUser();
  const r = await change(a.access, { current_password: OLD, new_password: 'brand-new-pw' }); assert.strictEqual(r.status, 200);
  await M.User.update({ refresh_token: a.refresh }, { where: { id: a.u.id } }); // what a slow /refresh would have written
  assert.strictEqual((await M.User.findByPk(a.u.id)).refresh_token, a.refresh);
  assert.notStrictEqual(pvOf(a.refresh), pvOf(r.json.tokens.refresh));
  assert.strictEqual((await refreshWith(a.refresh)).status, 401);
  await M.User.update({ refresh_token: r.json.tokens.refresh }, { where: { id: a.u.id } });
  assert.strictEqual((await refreshWith(r.json.tokens.refresh)).status, 200, 'the new pair is fine');
});

test('/reset-password kills tokens from the old password the same way', async () => {
  const a = await mkUser();
  await M.User.update({ reset_token: sha('pv-reset-token'), reset_token_expires: new Date(Date.now() + 3600000) }, { where: { id: a.u.id } });
  assert.strictEqual((await call('POST', '/reset-password', { token: 'pv-reset-token', password: 'reset-new-pw' })).status, 200);
  await M.User.update({ refresh_token: a.refresh }, { where: { id: a.u.id } });
  assert.strictEqual((await refreshWith(a.refresh)).status, 401);
  const l = await call('POST', '/login', { email: a.email, password: 'reset-new-pw' });
  assert.notStrictEqual(pvOf(l.json.tokens.refresh), pvOf(a.refresh));
  assert.strictEqual((await refreshWith(l.json.tokens.refresh)).status, 200);
});

test('a legacy token with no pv still refreshes (and the new one carries pv)', async () => {
  const a = await mkUser(); const legacy = jwt.sign({ id: a.u.id, rem: true }, 'y', { expiresIn: '60d' });
  await M.User.update({ refresh_token: legacy }, { where: { id: a.u.id } });
  const r = await refreshWith(legacy); assert.strictEqual(r.status, 200); assert.match(pvOf(r.json.tokens.refresh), /^[0-9a-f]{16}$/);
});

test('parallel /refresh with one token all succeed with the same token, nobody is signed out', async () => {
  const a = await mkUser();
  const rs = await Promise.all([refreshWith(a.refresh), refreshWith(a.refresh), refreshWith(a.refresh)]);
  assert.deepStrictEqual(rs.map(r => r.status), [200, 200, 200]);
  const stored = (await M.User.findByPk(a.u.id)).refresh_token;
  // Tokens are deterministic per second, so the three usually match. Calls straddling a second boundary can differ (two tabs can still race there:
  // accepted), so only assert that nobody was refused and that what is stored is one of the tokens handed out, which still refreshes.
  assert.ok(rs.some(r => r.json.tokens.refresh === stored), 'the stored token is one the callers received');
  assert.strictEqual((await refreshWith(stored)).status, 200);
});

test('the same-password rule looks at the first 72 bytes, the part bcrypt uses', async () => {
  const long = 'a'.repeat(72) + 'tail-one'; assert.strictEqual(long.length, 80);
  seq++; const email = `cp${seq}@example.test`;
  const u = await M.User.create({ name: 'Asha', email, password_hash: await bcrypt.hash(long, 4), is_verified: true, referral_code: `CP${seq}X`, tests_remaining: 5 });
  const l = await call('POST', '/login', { email, password: long }); assert.strictEqual(l.status, 200);
  const r = await change(l.json.tokens.access, { current_password: long, new_password: 'a'.repeat(72) + 'tail-two' });
  assert.strictEqual(r.status, 400); assert.strictEqual(r.json.reason, 'same_password');
  assert.ok(await bcrypt.compare(long, await hashOf(u.id)), 'unchanged');
  assert.strictEqual((await change(l.json.tokens.access, { current_password: long, new_password: 'b' + 'a'.repeat(71) + 'tail-two' })).status, 200, 'a difference inside the first 72 bytes is fine');
});

test('a failing notification write does not turn a committed change into a 500', async () => {
  const a = await mkUser(); const real = M.Notification.create; M.Notification.create = async () => { throw new Error('db blip'); };
  const log = console.error; console.error = () => {};
  let r; try { r = await change(a.access, { current_password: OLD, new_password: 'brand-new-pw' }); await new Promise(res => setTimeout(res, 30)); } finally { console.error = log; M.Notification.create = real; }
  assert.strictEqual(r.status, 200); assert.ok(r.json.tokens.refresh);
  assert.strictEqual((await refreshWith(r.json.tokens.refresh)).status, 200);
});
