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
const mailed = []; let outcome = { sent: true }, hang = false;
require('../utils/email').sendMail = async (m) => { mailed.push(m); if (hang) return new Promise(() => {}); if (outcome instanceof Error) throw outcome; return outcome; };
const M = require('../models');
const { adminRouter } = require('../routes/misc');

const TEMPLATES = ['otp', 'welcome', 'results', 'examReminder', 'invoice', 'resetPassword', 'accountDeleted', 'googleLinked'];
let server, base, n = 0;
const rnd = () => 1 + crypto.randomInt(250);
const call = async (token, body) => {
  const r = await fetch(`${base}/admin/test-mail`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': `10.${rnd()}.${rnd()}.${rnd()}`, ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body ?? {}) });
  const text = await r.text(); let json = null; try { json = JSON.parse(text); } catch {}
  return { status: r.status, json };
};
const mk = async (role, extra = {}) => { n++; const email = `${role}${n}-${crypto.randomBytes(3).toString('hex')}@example.test`; const u = await M.User.create({ name: `Priya Sharma ${n}`, email, password_hash: 'x', role, ...extra }); return { id: u.id, email, token: jwt.sign({ id: u.id }, process.env.JWT_SECRET, { expiresIn: '5m' }) }; };
delete process.env.TEST_MAIL_TO;   // a developer's shell must not change what these tests mean
const maskOf = (e) => { const [l, d] = e.split('@'); return `${l[0]}*****${l.length > 2 ? l[l.length - 1] : ''}@${d}`; };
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
      assert.deepStrictEqual(r.json, { sent: true, to: maskOf(a.email) });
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
  reset();
  // One fresh admin per batch: the limiter counts rejected requests too, so a long list on one admin would hit the 10/hour cap.
  const batches = [[{}, { template: 5 }, { template: ['otp'] }, { template: { $ne: 1 } }, { template: 'nope' }], [{ template: '' }, { template: '__proto__' }, { template: 'constructor' }, { template: 'toString' }]];
  for (const batch of batches) {
    const a = await mk('admin');
    for (const body of batch) {
      const r = await call(a.token, body);
      assert.strictEqual(r.status, 400, JSON.stringify(body));
      assert.ok(r.json.error);
    }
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
  assert.strictEqual(r.status, 200); assert.deepStrictEqual(r.json, { sent: false, reason: 'not_configured', to: maskOf(a.email) });
  outcome = new Error('535 auth failed for secret-user@gmail.com');
  r = await call(a.token, { template: 'otp' });
  assert.strictEqual(r.status, 502); assert.deepStrictEqual(r.json, { sent: false, reason: 'send_failed', to: maskOf(a.email) });
});

test('each send leaves an audit row naming the template and nothing about the recipient', async () => {
  reset(); const a = await mk('admin');
  await call(a.token, { template: 'invoice' });
  const rows = await M.AdminAuditLog.findAll({ where: { actor_id: a.id } });
  assert.strictEqual(rows.length, 1);
  assert.strictEqual(rows[0].action, 'mail.test'); assert.strictEqual(rows[0].target_type, 'test_mail');
  assert.deepStrictEqual(rows[0].changes, { template: [null, 'invoice'], outcome: [null, 'sent'] });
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

test('the audit row is written after the send and records what happened, not just the request', async () => {
  reset(); const a = await mk('admin');
  outcome = { sent: false, reason: 'not_configured' }; await call(a.token, { template: 'otp' });
  outcome = new Error('boom'); await call(a.token, { template: 'welcome' });
  const rows = await M.AdminAuditLog.findAll({ where: { actor_id: a.id }, order: [['created_at', 'ASC']] });
  assert.deepStrictEqual(rows.map(r => r.changes), [{ template: [null, 'otp'], outcome: [null, 'not_configured'] }, { template: [null, 'welcome'], outcome: [null, 'send_failed'] }]);
});

test('the admin full name is passed to the template, like the real mails', async () => {
  reset(); const a = await mk('admin', { name: 'Priya Kumari Sharma' });
  await call(a.token, { template: 'results' });
  assert.ok(mailed[0].text.includes('Hi Priya Kumari Sharma,'), mailed[0].text.slice(0, 80));
});

test('invoice sample follows GST_RATE: 0.18 -> Invoice with a GST (18%) line, unset -> Receipt with no GST line', async () => {
  const a = await mk('admin'); const prev = process.env.GST_RATE;
  try {
    reset(); delete process.env.GST_RATE;
    await call(a.token, { template: 'invoice' });
    const plain = mailed[0];
    assert.ok(plain.html.includes('Receipt no.') && plain.text.includes('Receipt no.'));
    assert.ok(!/GST|Invoice no\./.test(plain.html + plain.text), 'no GST line on an untaxed receipt');
    reset(); process.env.GST_RATE = '0.18';
    await call(a.token, { template: 'invoice' });
    const taxed = mailed[0];
    assert.ok(taxed.html.includes('Invoice no.') && taxed.text.includes('Invoice no.'));
    assert.ok(taxed.html.includes('GST (18%)') && taxed.text.includes('GST (18%)'));
    assert.ok(taxed.text.includes('Total paid: ₹118'), taxed.text);
  } finally { if (prev === undefined) delete process.env.GST_RATE; else process.env.GST_RATE = prev; }
});

test('an SMTP error that quotes the mail account and password is redacted before it is logged', async () => {
  reset(); const a = await mk('admin'); const prev = [process.env.EMAIL_USER, process.env.EMAIL_PASS], log = console.error, lines = [];
  process.env.EMAIL_USER = 'founder-mail@example.test'; process.env.EMAIL_PASS = 'hunter2-app-password';
  console.error = (...x) => lines.push(x.join(' '));
  try {
    outcome = new Error('535 Username and Password not accepted for founder-mail@example.test with hunter2-app-password');
    const r = await call(a.token, { template: 'otp' });
    assert.strictEqual(r.status, 502); assert.deepStrictEqual(r.json, { sent: false, reason: 'send_failed', to: maskOf(a.email) });
  } finally { console.error = log; for (const [k, v] of [['EMAIL_USER', prev[0]], ['EMAIL_PASS', prev[1]]]) { if (v === undefined) delete process.env[k]; else process.env[k] = v; } }
  const logged = lines.join('|');
  assert.ok(logged.includes('[test-mail] otp') && logged.includes('***'), logged);
  assert.ok(!logged.includes('founder-mail@example.test') && !logged.includes('hunter2-app-password'), logged);
});

test('an SMTP host that never answers: 502 send_failed after about 10 s, audited as send_failed', async () => {
  reset(); const a = await mk('admin'); const log = console.error; console.error = () => {};
  hang = true;
  const t0 = Date.now();
  try {
    const r = await call(a.token, { template: 'otp' });
    assert.strictEqual(r.status, 502); assert.deepStrictEqual(r.json, { sent: false, reason: 'send_failed', to: maskOf(a.email) });
  } finally { hang = false; console.error = log; }
  const ms = Date.now() - t0;
  assert.ok(ms >= 9500 && ms < 15000, `took ${ms} ms`);
  const rows = await M.AdminAuditLog.findAll({ where: { actor_id: a.id } });
  assert.deepStrictEqual(rows.map(r => r.changes), [{ template: [null, 'otp'], outcome: [null, 'send_failed'] }]);
});

// ── TEST_MAIL_TO: one fixed inbox, decided by the server's environment only ───────────────────────────────────────────────
const FIXED = 'founder.inbox@example.test';
const withTo = async (value, fn) => { const prev = process.env.TEST_MAIL_TO; if (value === undefined) delete process.env.TEST_MAIL_TO; else process.env.TEST_MAIL_TO = value; try { return await fn(); } finally { if (prev === undefined) delete process.env.TEST_MAIL_TO; else process.env.TEST_MAIL_TO = prev; } };

test('TEST_MAIL_TO set: the mail goes only there, even if the request names another recipient; the response masks it', async () => {
  reset(); const a = await mk('admin');
  await withTo(FIXED, async () => {
    const r = await fetch(`${base}/admin/test-mail?to=victim@example.com`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '10.9.9.9', 'X-Test-Mail-To': 'victim@example.com', Authorization: `Bearer ${a.token}` }, body: JSON.stringify({ template: 'otp', to: 'victim@example.com', recipient: 'victim@example.com' }) });
    const json = await r.json();
    assert.strictEqual(r.status, 200);
    assert.deepStrictEqual(json, { sent: true, to: 'f*****x@example.test' });
    assert.ok(!JSON.stringify(json).includes(FIXED));
  });
  assert.strictEqual(mailed.length, 1); assert.strictEqual(mailed[0].to, FIXED);
  assert.ok(!JSON.stringify(mailed[0]).includes('victim@'));
});

test('TEST_MAIL_TO unset or empty: the admin own email, as before', async () => {
  const a = await mk('admin');
  for (const v of [undefined, '']) { reset(); await withTo(v, async () => { assert.strictEqual((await call(a.token, { template: 'otp' })).status, 200); }); assert.strictEqual(mailed[0].to, a.email); }
});

test('TEST_MAIL_TO set but malformed: nothing is sent anywhere, 500 bad_test_mail_to, no address in the answer', async () => {
  const log = console.error; const lines = [];
  for (const bad of ['a@example.test,b@example.test', 'a@example.test b@example.test', 'a@example.test\n', 'a@example.test\nBcc: v@example.test', 'a @example.test', 'a@exa mple.test', 'a@example.test\t\n', 'founder.example.test', 'a@b', '<a@example.test>', 'a@example.test;b@example.test', '@example.test', 'a@@example.test']) {
    reset(); const a = await mk('admin'); console.error = (...x) => lines.push(x.join(' '));
    try { await withTo(bad, async () => { const r = await call(a.token, { template: 'otp' }); assert.strictEqual(r.status, 500, JSON.stringify(bad)); assert.deepStrictEqual(r.json, { sent: false, reason: 'bad_test_mail_to' }); }); } finally { console.error = log; }
    assert.strictEqual(mailed.length, 0, JSON.stringify(bad));
    const rows = await M.AdminAuditLog.findAll({ where: { actor_id: a.id } });
    assert.deepStrictEqual(rows.map(r => r.changes), [{ template: [null, 'otp'], outcome: [null, 'bad_test_mail_to'] }]);
  }
  assert.ok(lines.some(l => l.includes('TEST_MAIL_TO')) && !lines.join('|').includes('example.test'), lines.join('|'));
});

test('neither the audit row nor the server log carries the full address (an SMTP error quoting it is redacted)', async () => {
  reset(); const a = await mk('admin'); const log = console.error, lines = [];
  console.error = (...x) => lines.push(x.join(' '));
  try { await withTo(FIXED, async () => { outcome = new Error(`550 5.1.1 <${FIXED}> recipient rejected`); assert.strictEqual((await call(a.token, { template: 'welcome' })).status, 502); }); } finally { console.error = log; }
  assert.ok(lines.some(l => l.includes('[test-mail] welcome') && l.includes('***')), lines.join('|'));
  assert.ok(!lines.join('|').includes(FIXED));
  const rows = await M.AdminAuditLog.findAll({ where: { actor_id: a.id } });
  assert.ok(rows.length === 1 && !JSON.stringify(rows[0].toJSON()).includes('founder.inbox') && !JSON.stringify(rows[0].toJSON()).includes(a.email));
});

test('the mask never reveals the whole address, including very short local parts', async () => {
  for (const [addr, want] of [['n@x.test', 'n*****@x.test'], ['ab@x.test', 'a*****@x.test'], ['nishant@gmail.com', 'n*****t@gmail.com']]) {
    reset(); const a = await mk('admin');
    const r = await withTo(addr, () => call(a.token, { template: 'otp' }));
    assert.strictEqual(r.json.to, want); assert.notStrictEqual(r.json.to, addr);
  }
});

test('TEST_MAIL_TO: spaces or tabs around a pasted value are ignored, a blank value counts as unset', async () => {
  for (const v of [`  ${FIXED}`, `${FIXED}  `, ` ${FIXED} `, `\t${FIXED}\t`]) {
    reset(); const a = await mk('admin');
    const r = await withTo(v, () => call(a.token, { template: 'otp' }));
    assert.strictEqual(r.status, 200, JSON.stringify(v)); assert.strictEqual(r.json.to, 'f*****x@example.test');
    assert.strictEqual(mailed[0].to, FIXED, JSON.stringify(v));
  }
  reset(); const a = await mk('admin');
  await withTo('   ', () => call(a.token, { template: 'otp' }));
  assert.strictEqual(mailed[0].to, a.email);
});

test('the recipient is redacted from the error log whatever case the SMTP server echoes it in', async () => {
  reset(); const a = await mk('admin'); const log = console.error, lines = [];
  console.error = (...x) => lines.push(x.join(' '));
  try { await withTo('Founder.Inbox+x@example.test', async () => { outcome = new Error('550 <FOUNDER.INBOX+X@EXAMPLE.TEST> rejected; founder.inbox+x@example.test unknown'); assert.strictEqual((await call(a.token, { template: 'otp' })).status, 502); }); } finally { console.error = log; }
  const logged = lines.join('|');
  assert.ok(logged.includes('[test-mail] otp') && logged.includes('***'), logged);
  assert.ok(!/founder\.inbox/i.test(logged), logged);
});
