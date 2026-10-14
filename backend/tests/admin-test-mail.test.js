// POST /admin/test-mail: an admin mails a sample of one email template to THEIR OWN address and nobody else's.
// sendMail is stubbed (no SMTP); the real emailTemplates run, so the sample content is what the founder would receive.
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'admin-test-mail-'));
process.env.QA_SQLITE_FILE = path.join(scratch, 'qa.sqlite');
process.env.JWT_SECRET = 'x'; process.env.JWT_REFRESH_SECRET = 'y';
process.env.FRONTEND_URL = 'http://localhost:3000';
require('./sqlite-db.js');
require('./llm-stub.js');
const express = require('express');
const jwt = require('jsonwebtoken');
// Routes destructure sendMail at require time, so it is replaced before the router loads.
const mailed = []; let outcome = { sent: true };
require('../utils/email').sendMail = async (m) => { mailed.push(m); if (outcome instanceof Error) throw outcome; return outcome; };
const M = require('../models');
const { adminRouter } = require('../routes/misc');

const TEMPLATES = ['otp', 'welcome', 'results', 'examReminder', 'invoice', 'resetPassword', 'accountDeleted'];
let server, base, n = 0;
const rnd = () => 1 + crypto.randomInt(250);
const call = async (token, body) => {
  const r = await fetch(`${base}/admin/test-mail`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': `10.${rnd()}.${rnd()}.${rnd()}`, ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body ?? {}) });
  const text = await r.text(); let json = null; try { json = JSON.parse(text); } catch {}
  return { status: r.status, json };
};
const mk = async (role, extra = {}) => { n++; const email = `${role}${n}-${crypto.randomBytes(3).toString('hex')}@example.test`; const u = await M.User.create({ name: `Priya Sharma ${n}`, email, password_hash: 'x', role, ...extra }); return { id: u.id, email, token: jwt.sign({ id: u.id }, process.env.JWT_SECRET, { expiresIn: '5m' }) }; };
const reset = () => { mailed.length = 0; outcome = { sent: true }; };

before(async () => {
  await M.sequelize.sync({ force: true });
  const app = express(); app.set('trust proxy', 1); app.use(express.json()); app.use('/api/admin', adminRouter);
  server = await new Promise(r => { const s = app.listen(0, () => r(s)); });
  base = `http://127.0.0.1:${server.address().port}/api`;
});
after(async () => { server.close(); await M.sequelize.close(); try { fs.rmSync(scratch, { recursive: true, force: true }); } catch {} });

test('no token -> 401, a student -> 403, and nothing is sent', async () => {
  reset(); const s = await mk('student');
  assert.strictEqual((await call(null, { template: 'results' })).status, 401);
  assert.strictEqual((await call(s.token, { template: 'results' })).status, 403);
  assert.strictEqual(mailed.length, 0);
});

test('admin and superadmin can send every template, each to their own address only, subject prefixed [TEST] ', async () => {
  for (const role of ['admin', 'superadmin']) {
    const a = await mk(role);
    for (const template of TEMPLATES) {
      reset();
      const r = await call(a.token, { template });
      assert.strictEqual(r.status, 200, `${role}/${template}`);
      assert.deepStrictEqual(r.json, { sent: true });
      assert.strictEqual(mailed.length, 1);
      assert.strictEqual(mailed[0].to, a.email);
      assert.ok(mailed[0].subject.startsWith('[TEST] ') && !mailed[0].subject.startsWith('[TEST] [TEST]'), mailed[0].subject);
      assert.ok(mailed[0].html && mailed[0].text, 'html and text parts');
    }
  }
});

test('a recipient in the body is ignored: the mail still goes only to the admin', async () => {
  reset(); const a = await mk('admin');
  for (const extra of [{ to: 'victim@example.com' }, { email: 'victim@example.com' }, { recipient: 'victim@example.com', cc: 'v@example.com', bcc: 'v@example.com' }]) {
    const r = await call(a.token, { template: 'welcome', ...extra });
    assert.strictEqual(r.status, 200);
  }
  assert.strictEqual(mailed.length, 3);
  for (const m of mailed) { assert.strictEqual(m.to, a.email); assert.deepStrictEqual(Object.keys(m).sort(), ['html', 'subject', 'text', 'to']); assert.ok(!JSON.stringify(m).includes('victim@')); }
});

test('missing, non-string, array and unknown template -> 400 and nothing is sent', async () => {
  reset(); const a = await mk('admin');
  for (const body of [{}, { template: 5 }, { template: ['otp'] }, { template: { $ne: 1 } }, { template: 'nope' }, { template: '' }, { template: '__proto__' }, { template: 'constructor' }, { template: 'toString' }]) {
    const r = await call(a.token, body);
    assert.strictEqual(r.status, 400, JSON.stringify(body));
    assert.ok(r.json.error);
  }
  assert.strictEqual(mailed.length, 0);
});

test('samples are obviously fake: dummy OTP and reset token, TEST-0001 invoice, and the account row is never touched', async () => {
  reset(); const a = await mk('admin', { reset_token: 'REAL-RESET-TOKEN-123', refresh_token: 'REAL-REFRESH-TOKEN-456' });
  const before = (await M.User.findByPk(a.id)).get({ plain: true });
  const got = {};
  for (const template of TEMPLATES) { await call(a.token, { template }); got[template] = mailed[mailed.length - 1]; }
  const all = JSON.stringify(got);
  for (const real of ['REAL-RESET-TOKEN-123', 'REAL-REFRESH-TOKEN-456', a.token]) assert.ok(!all.includes(real), real);
  assert.ok(got.resetPassword.html.includes('token=sample-token-not-valid') && got.resetPassword.text.includes('token=sample-token-not-valid'));
  assert.ok(got.otp.text.includes('000000'));
  assert.ok(got.invoice.html.includes('TEST-0001') && got.invoice.subject.includes('TEST-0001'));
  assert.ok(got.results.html.includes('JEE Main Mock Test'));
  assert.ok(got.welcome.html.includes('SAMPLE-CODE'));
  assert.ok(got.results.html.includes('/my-tests') && !/\/results\//.test(got.results.html), 'result button must not link to a real attempt');
  const afterRow = (await M.User.findByPk(a.id)).get({ plain: true });
  assert.deepStrictEqual(afterRow, before, 'sending test mails changes nothing on the user row');
  assert.strictEqual(await M.GeneratedExam.count(), 0);
});

test('not configured is surfaced honestly, a thrown SMTP error is a 502 with no error text', async () => {
  reset(); const a = await mk('admin');
  outcome = { sent: false, reason: 'not_configured' };
  let r = await call(a.token, { template: 'otp' });
  assert.strictEqual(r.status, 200); assert.deepStrictEqual(r.json, { sent: false, reason: 'not_configured' });
  outcome = new Error('535 auth failed for secret-user@gmail.com');
  r = await call(a.token, { template: 'otp' });
  assert.strictEqual(r.status, 502); assert.deepStrictEqual(r.json, { sent: false, reason: 'send_failed' });
});

test('each send leaves an audit row naming the template and nothing about the recipient', async () => {
  reset(); const a = await mk('admin');
  await call(a.token, { template: 'invoice' });
  const rows = await M.AdminAuditLog.findAll({ where: { actor_id: a.id } });
  assert.strictEqual(rows.length, 1);
  assert.strictEqual(rows[0].action, 'mail.test'); assert.strictEqual(rows[0].target_type, 'test_mail');
  assert.deepStrictEqual(rows[0].changes, { template: [null, 'invoice'] });
  assert.ok(!JSON.stringify(rows[0].toJSON()).includes(a.email));
});

test('rate limit: 10 per hour per admin, the 11th is 429 and sends nothing; another admin is unaffected', async () => {
  reset(); const a = await mk('admin'), b = await mk('admin');
  for (let i = 0; i < 10; i++) assert.strictEqual((await call(a.token, { template: 'otp' })).status, 200, `send ${i + 1}`);
  const r = await call(a.token, { template: 'otp' });
  assert.strictEqual(r.status, 429); assert.strictEqual(r.json.reason, 'rate_limited');
  assert.strictEqual(mailed.length, 10);
  assert.strictEqual((await call(b.token, { template: 'otp' })).status, 200);
});
