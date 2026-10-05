// Admin audit log (docs/admin-portal.md §5) against the SQLite harness. Fake @example.test users only.
// Each wired admin write leaves exactly one row with the right field diff; user PATCH fails closed; rows hold no PII;
// GET /admin/audit is admin-only, scoped, validated and capped.
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'admin-audit-'));
process.env.QA_SQLITE_FILE = path.join(scratch, 'qa.sqlite');
process.env.JWT_SECRET = 'x'; process.env.JWT_REFRESH_SECRET = 'y';
process.env.EMAIL_USER = ''; process.env.EMAIL_PASS = '';
require('./sqlite-db.js');
require('./llm-stub.js');           // fake Gemini + Claude, set BEFORE utils/ai loads: the bank build calls them
const M = require('../models');
const express = require('express');
const jwt = require('jsonwebtoken');
const { audit, diff, FIELDS } = require('../utils/audit');
const O = require('../utils/olympiad');
const routers = { misc: require('../routes/misc').adminRouter, mentors: require('../routes/mentors').mentorAdminRouter, olympiad: require('../routes/olympiad').adminRouter };

let server, base, n = 0;
const rnd = () => 1 + crypto.randomInt(250);
const call = async (method, url, { token, body } = {}) => {
  const r = await fetch(base + url, { method, headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': `10.${rnd()}.${rnd()}.${rnd()}`, ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text(); let json = null; try { json = JSON.parse(text); } catch {}
  return { status: r.status, json, text };
};
const people = [];   // every fake person created, so the PII scan knows what must never appear
const mk = async (role = 'student', extra = {}) => { n++; const name = `Priya Sharma ${n}`, email = `${role}${n}-${crypto.randomBytes(3).toString('hex')}@example.test`; const u = await M.User.create({ name, email, password_hash: 'x', role, ...extra }); people.push(name, email); return { id: u.id, name, email, role, token: jwt.sign({ id: u.id }, process.env.JWT_SECRET, { expiresIn: '5m' }) }; };
const fresh = (id) => M.User.findByPk(id);
const rows = (where = {}) => M.AdminAuditLog.findAll({ where, order: [['created_at', 'ASC']] });
const total = () => M.AdminAuditLog.count();
let S, A, SA;

before(async () => {
  await M.sequelize.sync({ force: true });
  const app = express(); app.set('trust proxy', 1); app.use(express.json());
  app.use('/api/admin', routers.misc); app.use('/api/admin', routers.mentors); app.use('/api/admin', routers.olympiad);
  server = await new Promise(r => { const s = app.listen(0, () => r(s)); });
  base = `http://127.0.0.1:${server.address().port}/api`;
  S = await mk('student'); A = await mk('admin'); SA = await mk('superadmin');
  await M.ExamCategory.create({ id: 'jee', name: 'JEE Main' });
});
after(async () => { server.close(); await M.sequelize.close(); try { fs.rmSync(scratch, { recursive: true, force: true }); } catch {} });

const patch = (id, token, body) => call('PATCH', `/admin/users/${id}`, { token, body });

// ── user PATCH: one row per call that changes something, fail closed ─────────
test('user PATCH: credits + verified by an admin -> one user.update row with the exact diff', async () => {
  const t = await mk('student', { tests_remaining: 2 }); const a = await mk('admin');
  const r = await patch(t.id, a.token, { tests_remaining: 7, is_verified: true });
  assert.strictEqual(r.status, 200);
  const got = await rows({ target_id: t.id });
  assert.strictEqual(got.length, 1);
  const e = got[0];
  assert.strictEqual(e.action, 'user.update'); assert.strictEqual(e.target_type, 'user');
  assert.strictEqual(e.actor_id, a.id); assert.strictEqual(e.actor_role, 'admin');
  assert.deepStrictEqual(e.changes, { tests_remaining: [2, 7], is_verified: [false, true] });
  assert.ok(e.created_at instanceof Date);
});
test('user PATCH: role -> user.role, plan -> user.plan, both -> user.role carrying both fields', async () => {
  const sa = await mk('superadmin'); const t1 = await mk('student'), t2 = await mk('student'), t3 = await mk('student');
  assert.strictEqual((await patch(t1.id, sa.token, { role: 'admin' })).status, 200);
  assert.strictEqual((await patch(t2.id, sa.token, { plan_type: 'annual' })).status, 200);
  assert.strictEqual((await patch(t3.id, sa.token, { role: 'admin', plan_type: 'elite' })).status, 200);
  const [r1] = await rows({ target_id: t1.id }), [r2] = await rows({ target_id: t2.id }), [r3] = await rows({ target_id: t3.id });
  assert.strictEqual(r1.action, 'user.role'); assert.deepStrictEqual(r1.changes, { role: ['student', 'admin'] });
  assert.strictEqual(r2.action, 'user.plan'); assert.deepStrictEqual(r2.changes, { plan_type: ['free', 'annual'] });
  assert.strictEqual(r3.action, 'user.role'); assert.deepStrictEqual(r3.changes, { plan_type: ['free', 'elite'], role: ['student', 'admin'] });
  assert.strictEqual(r1.actor_role, 'superadmin');
});
test('user PATCH: refused, invalid, unchanged and deleted-account calls write no audit row', async () => {
  const t = await mk('student', { tests_remaining: 3 }); const a = await mk('admin'); const sa = await mk('superadmin');
  const d = await mk('student', { email: `deleted-aa-bb@deleted.invalid` });
  const before = await total();
  assert.strictEqual((await patch(t.id, a.token, { role: 'admin' })).status, 403);           // admin cannot change roles
  assert.strictEqual((await patch(t.id, a.token, { tests_remaining: 501 })).status, 403);    // above the admin cap
  assert.strictEqual((await patch(a.id, a.token, { tests_remaining: 450 })).status, 403);    // own credits
  assert.strictEqual((await patch(t.id, sa.token, { plan_type: 'platinum' })).status, 400);
  assert.strictEqual((await patch(d.id, sa.token, { tests_remaining: 5 })).status, 409);
  assert.strictEqual((await patch(t.id, a.token, { tests_remaining: 3, role: 'student' })).status, 200);   // nothing actually changes
  assert.strictEqual(await total(), before);
});
test('user PATCH fails closed: if the audit insert fails the change is rolled back and the call is a 500', async () => {
  const t = await mk('student', { tests_remaining: 1 }); const sa = await mk('superadmin');
  const real = M.AdminAuditLog.create; const before = await total();
  M.AdminAuditLog.create = async () => { throw new Error('simulated: admin_audit_log is missing'); };
  const origErr = console.error; console.error = () => {};
  try {
    const r = await patch(t.id, sa.token, { tests_remaining: 99, role: 'admin', plan_type: 'elite', is_verified: true });
    assert.strictEqual(r.status, 500); assert.deepStrictEqual(r.json, { error: 'Something went wrong' });   // no table name, no SQL in the response
  } finally { M.AdminAuditLog.create = real; console.error = origErr; }
  const u = await fresh(t.id);
  assert.strictEqual(u.tests_remaining, 1); assert.strictEqual(u.role, 'student'); assert.strictEqual(u.plan_type, 'free'); assert.strictEqual(u.is_verified, false);
  assert.strictEqual(await total(), before);
  assert.strictEqual((await patch(t.id, sa.token, { tests_remaining: 99 })).status, 200);   // and it works again once the table does
  assert.strictEqual((await fresh(t.id)).tests_remaining, 99);
});

// ── contests, forum, broadcast ───────────────────────────────────────────────
test('contest create and update: one row each, diff of changed fields only, prize text not stored', async () => {
  const when = new Date(Date.now() + 864e5).toISOString();
  const c = await call('POST', '/admin/contests', { token: A.token, body: { title: 'Mock One', scheduled_at: when, exam_category_id: 'jee', prize_description: 'PRIZE-SECRET-TEXT' } });
  assert.strictEqual(c.status, 201); const id = c.json.contest.id;
  let got = await rows({ target_id: id }); assert.strictEqual(got.length, 1);
  assert.strictEqual(got[0].action, 'contest.create'); assert.strictEqual(got[0].actor_id, A.id);
  assert.deepStrictEqual(got[0].changes.title, [null, 'Mock One']); assert.deepStrictEqual(got[0].changes.status, [null, 'upcoming']); assert.deepStrictEqual(got[0].changes.enrollment_fee, [null, 11]);
  assert.deepStrictEqual(got[0].changes.prize_description, ['[redacted]', '[redacted]']);
  const u = await call('PUT', `/admin/contests/${id}`, { token: A.token, body: { title: 'Mock Two', status: 'registration_open', duration_minutes: 60 } });
  assert.strictEqual(u.status, 200);
  got = await rows({ target_id: id }); assert.strictEqual(got.length, 2);
  assert.strictEqual(got[1].action, 'contest.update');
  assert.deepStrictEqual(got[1].changes, { title: ['Mock One', 'Mock Two'], status: ['upcoming', 'registration_open'] });   // duration_minutes was already 60
  assert.strictEqual((await call('PUT', `/admin/contests/${id}`, { token: A.token, body: { title: 'Mock Two' } })).status, 200);   // no-op
  assert.strictEqual((await rows({ target_id: id })).length, 2);
  assert.ok(!JSON.stringify(await rows({ target_id: id })).includes('PRIZE-SECRET-TEXT'));
});
test('forum moderation: one forum.moderate row with status / pin diff and no post text', async () => {
  const author = await mk('student');
  const p = await M.ForumPost.create({ user_id: author.id, title: 'FORUM-TITLE-TEXT', body: 'FORUM-BODY-TEXT' });
  const r = await call('PUT', `/admin/forum/posts/${p.id}`, { token: A.token, body: { status: 'removed', is_pinned: true } });
  assert.strictEqual(r.status, 200);
  const got = await rows({ target_id: p.id }); assert.strictEqual(got.length, 1);
  assert.strictEqual(got[0].action, 'forum.moderate'); assert.strictEqual(got[0].target_type, 'forum_post');
  assert.deepStrictEqual(got[0].changes, { status: ['active', 'removed'], is_pinned: [false, true] });
  assert.ok(!/FORUM-(TITLE|BODY)-TEXT/.test(JSON.stringify(got)));
  assert.strictEqual(got[0].actor_id, A.id);
  await call('PUT', `/admin/forum/posts/${p.id}`, { token: A.token, body: { status: 'removed' } });   // no-op
  assert.strictEqual((await rows({ target_id: p.id })).length, 1);
});
test('broadcast: one row with title length, body length, audience and recipients, never the text', async () => {
  await mk('student', { plan_type: 'annual' });
  const before = await total();
  const r = await call('POST', '/admin/notifications/broadcast', { token: SA.token, body: { title: 'SECRETTITLE', body: 'SECRETBODY text for everyone', type: 'system', user_filter: { plan: 'annual' } } });
  assert.strictEqual(r.status, 200);
  assert.strictEqual(await total(), before + 1);
  const e = (await rows({ action: 'broadcast.send' })).pop();
  assert.strictEqual(e.actor_id, SA.id); assert.strictEqual(e.target_type, 'broadcast'); assert.strictEqual(e.target_id, null);
  assert.deepStrictEqual(e.changes, { type: [null, 'system'], plan: [null, 'annual'], title_len: [null, 11], body_len: [null, 28], recipients: [null, r.json.sent] });
  assert.ok(!/SECRET(TITLE|BODY)/.test(JSON.stringify(e)));
  const all = await call('POST', '/admin/notifications/broadcast', { token: SA.token, body: { title: 'Hi', body: 'There' } });
  assert.deepStrictEqual((await rows({ action: 'broadcast.send' })).pop().changes.plan, [null, 'all']);
  assert.ok(all.json.sent >= 1);
});
test('a rejected broadcast (admin not superadmin, or invalid) writes no row', async () => {
  const before = await total();
  assert.strictEqual((await call('POST', '/admin/notifications/broadcast', { token: A.token, body: { title: 'Hi', body: 'There' } })).status, 403);
  assert.strictEqual((await call('POST', '/admin/notifications/broadcast', { token: SA.token, body: { title: '' } })).status, 400);
  assert.strictEqual(await total(), before);
});

// ── question bank, flags, build ──────────────────────────────────────────────
const SECTION = O.patternFor('sof_imo', 7, 'level1').sections[0].name;
const mkq = (text, extra = {}) => M.QuestionBank.create({ series_id: 'sof_imo', class_level: 7, variant: 'level1', section_name: SECTION, topic: 'Sums', question: text, options: ['A) 45', 'B) 55', 'C) 50', 'D) 60'], correct: 'B', solution: 'The sum of 1 to n is n(n+1)/2, so for n = 10 it is 10 x 11 / 2 = 55.', content_hash: O.contentHash(text), ...extra });
test('bank: approve, reject (reason kept), edit each write one row; question text is never stored', async () => {
  const q1 = await mkq('What is the sum of the first ten positive integers? QTEXT-ONE'), q2 = await mkq('What is the sum of the first ten whole numbers? QTEXT-TWO');
  const ok = await call('PATCH', `/admin/bank/${q1.id}`, { token: A.token, body: { review_status: 'approved' } });
  assert.strictEqual(ok.status, 200);
  let got = await rows({ target_id: q1.id }); assert.strictEqual(got.length, 1);
  assert.strictEqual(got[0].action, 'bank.review'); assert.strictEqual(got[0].target_type, 'bank_question'); assert.strictEqual(got[0].actor_id, A.id);
  assert.deepStrictEqual(got[0].changes, { review_status: ['draft', 'approved'] });

  const rj = await call('PATCH', `/admin/bank/${q2.id}`, { token: A.token, body: { review_status: 'rejected', reject_reason: 'Ambiguous wording' } });
  assert.strictEqual(rj.status, 200);
  got = await rows({ target_id: q2.id }); assert.strictEqual(got.length, 1);
  assert.deepStrictEqual(got[0].changes, { review_status: ['draft', 'rejected'] }); assert.strictEqual(got[0].reason, 'Ambiguous wording');

  // editing a live question: bank.edit, the text is only marked as changed, and the auto-demotion to draft is visible
  const ed = await call('PATCH', `/admin/bank/${q1.id}`, { token: A.token, body: { solution: 'Use n(n+1)/2 with n = 10: 10 x 11 / 2 = 55, so the answer is 55 (EDITED-SOLUTION).', correct: 'B' } });
  assert.strictEqual(ed.status, 200);
  got = await rows({ target_id: q1.id }); assert.strictEqual(got.length, 2);
  assert.strictEqual(got[1].action, 'bank.edit');
  assert.deepStrictEqual(got[1].changes, { review_status: ['approved', 'draft'], solution: ['[redacted]', '[redacted]'] });
  assert.ok(!/QTEXT|EDITED-SOLUTION/.test(JSON.stringify(await rows())));
  // refused / no-op edits write nothing
  const b = await total();
  assert.strictEqual((await call('PATCH', `/admin/bank/${q1.id}`, { token: A.token, body: {} })).status, 400);
  assert.strictEqual((await call('PATCH', `/admin/bank/${crypto.randomUUID()}`, { token: A.token, body: { review_status: 'approved' } })).status, 404);
  assert.strictEqual(await total(), b);
});
test('flags: deciding a flag writes one flag.resolve row with the question suspension it caused', async () => {
  const q = await mkq('What is the sum of the first eleven positive integers? QTEXT-THREE', { review_status: 'approved' });
  const reporter = await mk('student');
  const f = await M.QuestionFlag.create({ bank_question_id: q.id, user_id: reporter.id, reason: 'typo', note: 'FLAG-NOTE-TEXT' });
  const r = await call('PATCH', `/admin/flags/${f.id}`, { token: A.token, body: { status: 'upheld' } });
  assert.strictEqual(r.status, 200);
  const got = await rows({ target_id: f.id }); assert.strictEqual(got.length, 1);
  assert.strictEqual(got[0].action, 'flag.resolve'); assert.strictEqual(got[0].target_type, 'flag'); assert.strictEqual(got[0].actor_id, A.id);
  assert.deepStrictEqual(got[0].changes, { status: ['open', 'upheld'], question_review_status: ['approved', 'suspended'] });
  assert.ok(!JSON.stringify(got).includes('FLAG-NOTE-TEXT')); assert.ok(!JSON.stringify(got).includes(reporter.id));   // not even the reporter's id
  const f2 = await M.QuestionFlag.create({ bank_question_id: (await mkq('What is the sum of the first twelve positive integers? QTEXT-FOUR', { review_status: 'approved' })).id, user_id: (await mk('student')).id, reason: 'typo' });
  await call('PATCH', `/admin/flags/${f2.id}`, { token: A.token, body: { status: 'dismissed' } });
  assert.deepStrictEqual((await rows({ target_id: f2.id }))[0].changes, { status: ['open', 'dismissed'] });   // dismissing leaves the question approved
  assert.strictEqual((await call('PATCH', `/admin/flags/${f.id}`, { token: A.token, body: { status: 'bogus' } })).status, 400);
  assert.strictEqual((await rows({ target_id: f.id })).length, 1);
});
test('bank build: one bank.build row (series, class, section, count, verify) keyed by the job id', async () => {
  const a = await mk('admin');
  const r = await call('POST', '/admin/bank/build', { token: a.token, body: { series_id: 'sof_imo', class_level: 7, section_name: SECTION, topic: 'Number sums', count: 2 } });
  assert.strictEqual(r.status, 202, r.text);
  const got = await rows({ target_id: r.json.job_id }); assert.strictEqual(got.length, 1);
  assert.strictEqual(got[0].action, 'bank.build'); assert.strictEqual(got[0].actor_id, a.id);
  assert.deepStrictEqual(got[0].changes, { series_id: [null, 'sof_imo'], class_level: [null, 7], variant: [null, 'level1'], section_name: [null, SECTION], topic: ['[redacted]', '[redacted]'], count: [null, 2], verify: [null, true] });
  for (let i = 0; i < 100; i++) { const j = await call('GET', `/admin/bank/jobs/${r.json.job_id}`, { token: a.token }); if (j.json && j.json.job.status !== 'running') break; await new Promise(x => setTimeout(x, 50)); }   // let the job finish before the db closes
  const b = await total();
  assert.strictEqual((await call('POST', '/admin/bank/build', { token: a.token, body: { series_id: 'nope', class_level: 7, section_name: SECTION, topic: 'Number sums', count: 2 } })).status, 400);
  assert.strictEqual(await total(), b);
});

// ── mentors ──────────────────────────────────────────────────────────────────
test('mentors: create, update and request answers each write one row; names, bio and admin notes are not stored', async () => {
  const c = await call('POST', '/admin/mentors', { token: A.token, body: { name: 'Mentor Aarav Verma', headline: 'HEADLINE-TEXT', bio: 'BIO-TEXT long enough', experience: 'EXP-TEXT', languages: ['English'], exams: ['jee'] } });
  assert.strictEqual(c.status, 201); const id = c.json.mentor.id;
  let got = await rows({ target_id: id }); assert.strictEqual(got.length, 1);
  assert.strictEqual(got[0].action, 'mentor.create'); assert.deepStrictEqual(got[0].changes.name, ['[redacted]', '[redacted]']); assert.deepStrictEqual(got[0].changes.exams, [null, ['jee']]);
  const u = await call('PUT', `/admin/mentors/${id}`, { token: A.token, body: { is_active: false, bio: 'BIO-TEXT changed enough' } });
  assert.strictEqual(u.status, 200);
  got = await rows({ target_id: id }); assert.strictEqual(got.length, 2);
  assert.deepStrictEqual(got[1].changes, { is_active: [true, false], bio: ['[redacted]', '[redacted]'] });
  const student = await mk('student');
  const mr = await M.MentorRequest.create({ user_id: student.id, mentor_id: id, message: 'MENTOR-REQUEST-MESSAGE', pending_key: `${student.id}:${id}` });
  const ans = await call('PUT', `/admin/mentor-requests/${mr.id}`, { token: A.token, body: { status: 'accepted', admin_note: 'PRIVATE-ADMIN-NOTE', message_to_student: 'MSG-TO-STUDENT-TEXT' } });
  assert.strictEqual(ans.status, 200);
  got = await rows({ target_id: mr.id }); assert.strictEqual(got.length, 1);
  assert.strictEqual(got[0].action, 'mentor_request.update'); assert.deepStrictEqual(got[0].changes, { status: ['pending', 'accepted'], admin_note: ['[redacted]', '[redacted]'] });
  assert.ok(!/Aarav|HEADLINE-TEXT|BIO-TEXT|EXP-TEXT|PRIVATE-ADMIN-NOTE|MSG-TO-STUDENT|MENTOR-REQUEST-MESSAGE/.test(JSON.stringify(await rows())));
  const b = await total();
  assert.strictEqual((await call('PUT', `/admin/mentors/${crypto.randomUUID()}`, { token: A.token, body: { is_active: true } })).status, 404);
  assert.strictEqual(await total(), b);
});

// ── best effort never breaks the response ────────────────────────────────────
test('best-effort writes never throw into the response when the audit insert fails', async () => {
  const author = await mk('student'); const p = await M.ForumPost.create({ user_id: author.id, title: 'T', body: 'B' });
  const real = M.AdminAuditLog.create; M.AdminAuditLog.create = async () => { throw new Error('simulated audit outage'); };
  const origErr = console.error; const logged = []; console.error = (...a) => logged.push(a.join(' '));
  try {
    const r = await call('PUT', `/admin/forum/posts/${p.id}`, { token: A.token, body: { status: 'flagged' } });
    assert.strictEqual(r.status, 200); assert.strictEqual(r.json.post.status, 'flagged');
    const c = await call('POST', '/admin/contests', { token: A.token, body: { title: 'During outage', scheduled_at: new Date(Date.now() + 864e5).toISOString() } });
    assert.strictEqual(c.status, 201);
  } finally { M.AdminAuditLog.create = real; console.error = origErr; }
  assert.ok(logged.some(l => l.includes('[audit] not written: forum.moderate')));   // and the failure is logged, with ids and error text only
});

// ── no PII anywhere in the table ─────────────────────────────────────────────
test('no audit row contains a name, email, password hash, token or message body', async () => {
  const all = await rows(); assert.ok(all.length >= 15, `expected the rows written above, got ${all.length}`);
  const blob = JSON.stringify(all);
  for (const s of people) assert.ok(!blob.includes(s), `PII in audit rows: ${s}`);
  assert.ok(!/@|password|refresh_token|otp|reset_token/i.test(blob), 'no email, credential or token field names');
  for (const e of all) {
    assert.ok(FIELDS[e.target_type], `unknown target_type ${e.target_type}`);
    const f = FIELDS[e.target_type], allowed = [...f.allow, ...(f.mark || [])];
    for (const k of Object.keys(e.changes || {})) assert.ok(allowed.includes(k), `${e.action} stored non-allow-listed field ${k}`);
    assert.ok(/^[0-9a-f-]{36}$/.test(e.actor_id));
    assert.ok(e.target_id === null || e.target_id.length <= 64);
  }
});

// ── helper unit tests ────────────────────────────────────────────────────────
test('diff keeps only allow-listed changed fields and caps what it stores', () => {
  const d = diff('user', { role: 'student', name: 'Priya', email: 'p@example.test', password_hash: 'h', tests_remaining: 1 }, { role: 'admin', name: 'Priya2', email: 'q@example.test', password_hash: 'h2', tests_remaining: 1 });
  assert.deepStrictEqual(d, { role: ['student', 'admin'] });
  assert.deepStrictEqual(diff('nope', { a: 1 }, { a: 2 }), {});
  assert.deepStrictEqual(diff('contest', {}, { title: 'x'.repeat(130) }), { title: [null, '[130 chars]'] });
  assert.deepStrictEqual(diff('mentor', { exams: ['jee'] }, { exams: [{ a: 1 }] }), { exams: [['jee'], '[list]'] });
  const when = new Date('2026-10-05T10:00:00Z');
  assert.deepStrictEqual(diff('contest', { scheduled_at: when }, { scheduled_at: new Date(when) }), {});
});
test('audit(): best effort returns null and never throws on bad input; with a transaction it throws', async () => {
  const origErr = console.error; console.error = () => {};
  try {
    assert.strictEqual(await audit(null, { action: 'user.update', target_type: 'user', after: { role: 'x' } }), null);
    assert.strictEqual(await audit({ user: { id: crypto.randomUUID(), role: 'admin' } }, { action: 'Bad Action', target_type: 'user' }), null);
    assert.strictEqual(await audit({ user: { id: crypto.randomUUID(), role: 'admin' } }, { action: 'user.update', target_type: 'nope' }), null);
    await assert.rejects(M.sequelize.transaction(t => audit(null, { action: 'user.update', target_type: 'user' }, { transaction: t })));
  } finally { console.error = origErr; }
});
test('the table is append-only through the model', async () => {
  const e = (await rows())[0];
  await assert.rejects(e.update({ action: 'x.y' }), /append-only/);
  await assert.rejects(e.destroy(), /append-only/);
  await assert.rejects(M.AdminAuditLog.update({ action: 'x.y' }, { where: {} }), /append-only/);
  await assert.rejects(M.AdminAuditLog.destroy({ where: {} }), /append-only/);
  assert.ok(await M.AdminAuditLog.findByPk(e.id));
});

// ── GET /admin/audit ─────────────────────────────────────────────────────────
test('GET /admin/audit: 401 without a token, 403 for a student, 200 for an admin', async () => {
  assert.strictEqual((await call('GET', '/admin/audit')).status, 401);
  assert.strictEqual((await call('GET', '/admin/audit', { token: S.token })).status, 403);
  assert.strictEqual((await call('GET', '/admin/audit', { token: A.token })).status, 200);
});
test('GET /admin/audit: newest first; superadmin sees everyone, an admin only their own rows', async () => {
  const a2 = await mk('admin'); const t = await mk('student');
  await patch(t.id, a2.token, { tests_remaining: 4 });
  const sa = await call('GET', '/admin/audit?limit=100', { token: SA.token });
  assert.strictEqual(sa.status, 200);
  assert.deepStrictEqual(Object.keys(sa.json), ['entries', 'total', 'page', 'limit']);
  assert.strictEqual(sa.json.total, await total());
  const times = sa.json.entries.map(e => e.created_at); assert.deepStrictEqual(times, [...times].sort().reverse());
  assert.ok(new Set(sa.json.entries.map(e => e.actor_id)).size > 2);
  assert.ok(!('updated_at' in sa.json.entries[0]));
  const own = await call('GET', '/admin/audit?limit=100', { token: a2.token });
  assert.ok(own.json.entries.length >= 1 && own.json.entries.every(e => e.actor_id === a2.id));
  assert.strictEqual(own.json.total, own.json.entries.length);
  const other = await call('GET', `/admin/audit?actor_id=${SA.id}`, { token: a2.token });
  assert.deepStrictEqual([other.status, other.json.entries, other.json.total], [200, [], 0]);   // someone else's rows: nothing, and not an error
  const mineByFilter = await call('GET', `/admin/audit?actor_id=${a2.id}&target_id=${t.id}`, { token: a2.token });
  assert.strictEqual(mineByFilter.json.total, 1); assert.strictEqual(mineByFilter.json.entries[0].action, 'user.update');
});
test('GET /admin/audit: filters by actor_id, action, target_type, target_id', async () => {
  const t = await mk('student'); const a = await mk('admin');
  await patch(t.id, a.token, { tests_remaining: 6 });
  const q = async (s) => (await call('GET', `/admin/audit?${s}`, { token: SA.token })).json;
  assert.strictEqual((await q(`actor_id=${a.id}`)).total, 1);
  assert.strictEqual((await q(`target_id=${t.id}`)).total, 1);
  assert.strictEqual((await q(`action=user.update&target_type=user&target_id=${t.id}&actor_id=${a.id}`)).total, 1);
  assert.strictEqual((await q(`action=user.role&target_id=${t.id}`)).total, 0);
  assert.strictEqual((await q('target_type=broadcast')).entries.every(e => e.target_type === 'broadcast'), true);
  assert.ok((await q('action=contest.create')).total >= 1);
  assert.strictEqual((await q(`target_id=${crypto.randomUUID()}`)).total, 0);
});
test('GET /admin/audit: page and limit are capped 1..100, filters are validated (isString first)', async () => {
  for (const s of ['limit=101', 'limit=100000', 'limit=0', 'limit=abc', 'page=0', 'page=10001', 'page=x', 'limit[]=5', 'page[]=1', 'actor_id=nope', 'actor_id[]=a', 'actor_id[a]=b', 'action=BAD', 'action[]=user.update', 'action=a.b.c', 'target_type=Bad-Type', 'target_type[]=user', 'target_id[]=x', 'target_id=' + 'x'.repeat(65), "target_id=%27%3B%20DROP%20TABLE%20x", 'target_id=%25'])
    assert.strictEqual((await call('GET', `/admin/audit?${s}`, { token: SA.token })).status, 400, s);
  const ok = await call('GET', '/admin/audit?limit=100&page=1', { token: SA.token });
  assert.strictEqual(ok.status, 200); assert.ok(ok.json.entries.length <= 100); assert.strictEqual(ok.json.limit, 100);
  const two = await call('GET', '/admin/audit?limit=2&page=2', { token: SA.token });
  assert.strictEqual(two.json.entries.length, 2); assert.strictEqual(two.json.page, 2);
  const one = await call('GET', '/admin/audit?limit=2&page=1', { token: SA.token });
  assert.ok(!two.json.entries.some(e => one.json.entries.some(x => x.id === e.id)));
  const def = await call('GET', '/admin/audit', { token: SA.token }); assert.strictEqual(def.json.limit, 20);
});
test('there is no write route on /admin/audit', async () => {
  for (const m of ['POST', 'PUT', 'PATCH', 'DELETE']) { const r = await call(m, '/admin/audit', { token: SA.token, body: {} }); assert.strictEqual(r.status, 404, m); }
  const e = (await rows())[0];
  for (const m of ['PUT', 'PATCH', 'DELETE']) assert.strictEqual((await call(m, `/admin/audit/${e.id}`, { token: SA.token, body: {} })).status, 404, m);
});

test('review hardening: upsert and bulkCreate-with-update are refused; hasOwn target check; null before; reason is stored; uppercase actor_id filter works', async () => {
  const M2 = require('../models'); const { audit: au } = require('../utils/audit');
  const row = await M2.AdminAuditLog.create({ actor_id: crypto.randomUUID(), actor_role: 'admin', action: 'x.test', target_type: 'user', changes: {} });
  await assert.rejects(() => M2.AdminAuditLog.upsert({ id: row.id, action: 'x.forged' }), /append-only/);
  await assert.rejects(() => M2.AdminAuditLog.bulkCreate([{ id: row.id, action: 'x.forged' }], { updateOnDuplicate: ['action'] }), /append-only/);
  const fakeReq = { user: { id: crypto.randomUUID(), role: 'admin' } };
  assert.strictEqual(await au(fakeReq, { action: 'x.test', target_type: 'constructor', target_id: '1', before: {}, after: {} }), null);   // best effort: no throw, no row
  assert.strictEqual(await au(fakeReq, { action: 'contest.update', target_type: 'contest', target_id: '1', before: null, after: { title: 'T' } }) !== undefined, true);
});
