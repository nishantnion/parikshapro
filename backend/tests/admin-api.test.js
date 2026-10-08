// Admin API hardening (docs/admin-portal.md P1-P3, P5) against the SQLite harness. Fake @example.test users only.
// 1) authz matrix: EVERY route of the three admin routers answers 401 with no token and 403 for a student.
// 2) PATCH /admin/users/:id, mass-assignment, pagination and broadcast checks.
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'admin-api-'));
process.env.QA_SQLITE_FILE = path.join(scratch, 'qa.sqlite');
process.env.JWT_SECRET = 'x'; process.env.JWT_REFRESH_SECRET = 'y';
process.env.EMAIL_USER = ''; process.env.EMAIL_PASS = '';
require('./sqlite-db.js');
const M = require('../models');
const express = require('express');
const jwt = require('jsonwebtoken');
const { DELETED_DOMAIN } = require('../middleware/auth');
const routers = { misc: require('../routes/misc').adminRouter, mentors: require('../routes/mentors').mentorAdminRouter, olympiad: require('../routes/olympiad').adminRouter };

let server, base, n = 0;
const rnd = () => 1 + crypto.randomInt(250);
const call = async (method, url, { token, body } = {}) => {
  const r = await fetch(base + url, { method, headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': `10.${rnd()}.${rnd()}.${rnd()}`, ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text(); let json = null; try { json = JSON.parse(text); } catch {}
  return { status: r.status, json, text };
};
const mk = async (role = 'student', extra = {}) => { n++; const u = await M.User.create({ name: `Test ${role} ${n}`, email: `${role}${n}-${crypto.randomBytes(3).toString('hex')}@example.test`, password_hash: 'x', role, ...extra }); return { id: u.id, token: jwt.sign({ id: u.id }, process.env.JWT_SECRET, { expiresIn: '5m' }) }; };
const fresh = (id) => M.User.findByPk(id);
let S, A, SA, SA2;

before(async () => {
  await M.sequelize.sync({ force: true });
  const app = express(); app.set('trust proxy', 1); app.use(express.json());
  app.use('/api/admin', routers.misc); app.use('/api/admin', routers.mentors); app.use('/api/admin', routers.olympiad);
  server = await new Promise(r => { const s = app.listen(0, () => r(s)); });
  base = `http://127.0.0.1:${server.address().port}/api`;
  S = await mk('student'); A = await mk('admin'); SA = await mk('superadmin'); SA2 = await mk('superadmin');
});
after(async () => { server.close(); await M.sequelize.close(); try { fs.rmSync(scratch, { recursive: true, force: true }); } catch {} });

// ── authz matrix ─────────────────────────────────────────────────────────────
const routes = () => Object.values(routers).flatMap(r => r.stack.filter(l => l.route).flatMap(l => Object.keys(l.route.methods).map(m => [m.toUpperCase(), l.route.path.replace(/:\w+/g, crypto.randomUUID())])));
test('authz matrix: every admin route is 401 without a token and 403 for a student', async () => {
  const all = routes();
  assert.ok(all.length >= 27, `expected the full route list, got ${all.length}`);
  assert.ok(all.some(([m, p]) => m === 'GET' && p === '/audit'), 'GET /admin/audit must be in the matrix');   // PR feat/admin-audit
  assert.ok(all.some(([m, p]) => m === 'GET' && p === '/contests'), 'GET /admin/contests must be in the matrix');
  for (const [method, p] of all) {
    const body = method === 'GET' ? undefined : {};
    const none = await call(method, `/admin${p}`, { body });
    assert.strictEqual(none.status, 401, `${method} ${p} without token -> ${none.status}`);
    const stu = await call(method, `/admin${p}`, { token: S.token, body });
    assert.strictEqual(stu.status, 403, `${method} ${p} as student -> ${stu.status}`);
  }
});
test('authz matrix: a forged token and a deleted admin are 401', async () => {
  assert.strictEqual((await call('GET', '/admin/users', { token: jwt.sign({ id: A.id, role: 'superadmin' }, 'not-the-secret') })).status, 401);
  const d = await mk('admin', { email: `deleted-aa-bb${DELETED_DOMAIN}` });
  assert.strictEqual((await call('GET', '/admin/users', { token: d.token })).status, 401);
});
test('superadmin-only routes refuse an admin with 403 superadmin_required', async () => {
  const r = await call('POST', '/admin/notifications/broadcast', { token: A.token, body: { title: 'Hi', body: 'There' } });
  assert.strictEqual(r.status, 403); assert.strictEqual(r.json.reason, 'superadmin_required');
});

// ── PATCH /admin/users/:id ───────────────────────────────────────────────────
const patch = (id, token, body) => call('PATCH', `/admin/users/${id}`, { token, body });
test('admin cannot grant superadmin or any role; the row is unchanged', async () => {
  const t = await mk('student');
  for (const role of ['superadmin', 'admin']) { const r = await patch(t.id, A.token, { role }); assert.strictEqual(r.status, 403); assert.strictEqual(r.json.reason, 'superadmin_required'); }
  assert.strictEqual((await fresh(t.id)).role, 'student');
  const self = await patch(A.id, A.token, { role: 'superadmin' });
  assert.strictEqual(self.status, 403); assert.strictEqual((await fresh(A.id)).role, 'admin');
});
test('admin cannot change plan_type but can adjust tests_remaining and is_verified', async () => {
  const t = await mk('student');
  const p = await patch(t.id, A.token, { plan_type: 'elite' });
  assert.strictEqual(p.status, 403); assert.strictEqual((await fresh(t.id)).plan_type, 'free');
  const ok = await patch(t.id, A.token, { tests_remaining: 7, is_verified: true });
  assert.strictEqual(ok.status, 200); assert.strictEqual(ok.json.user.tests_remaining, 7); assert.strictEqual(ok.json.user.is_verified, true);
  assert.ok(!('password_hash' in ok.json.user) && !('refresh_token' in ok.json.user));
});
test('a credit grant to a free account whose free window already closed reopens it for 30 days (no dead credit); other accounts are not touched', async () => {
  const day = 86400000, soon = new Date(Date.now() + 3 * day), gone = new Date(Date.now() - day);
  const exp = await mk('student', { free_tests_expire_at: gone, tests_remaining: 0 });
  assert.strictEqual((await patch(exp.id, A.token, { tests_remaining: 5 })).status, 200);
  const e = await fresh(exp.id); assert.strictEqual(e.tests_remaining, 5);
  assert.ok(Math.abs(new Date(e.free_tests_expire_at).getTime() - (Date.now() + 30 * day)) < 60000, 'reopened to now + 30 days');
  const open = await mk('student', { free_tests_expire_at: soon, tests_remaining: 0 });
  await patch(open.id, A.token, { tests_remaining: 5 }); assert.strictEqual(new Date((await fresh(open.id)).free_tests_expire_at).getTime(), soon.getTime(), 'a window still open is left alone');
  const paid = await mk('student', { plan_type: 'monthly', plan_expiry: new Date(Date.now() + day), free_tests_expire_at: gone, tests_remaining: 0 });
  await patch(paid.id, A.token, { tests_remaining: 5 }); assert.strictEqual(new Date((await fresh(paid.id)).free_tests_expire_at).getTime(), gone.getTime(), 'not a free account: untouched');
});
test('the edit form sending unchanged role/plan back does not need superadmin', async () => {
  const t = await mk('student');
  const r = await patch(t.id, A.token, { plan_type: 'free', role: 'student', tests_remaining: 3, is_verified: false });
  assert.strictEqual(r.status, 200); assert.strictEqual((await fresh(t.id)).tests_remaining, 3);
});
test('superadmin can set plan_type and role on another user', async () => {
  const t = await mk('student');
  const r = await patch(t.id, (await mk('superadmin')).token, { plan_type: 'annual', role: 'admin' });
  assert.strictEqual(r.status, 200); const u = await fresh(t.id); assert.strictEqual(u.plan_type, 'annual'); assert.strictEqual(u.role, 'admin');
});
test('self-demotion is blocked and at least one superadmin always remains', async () => {
  const r = await patch(SA.id, SA.token, { role: 'student' });
  assert.strictEqual(r.status, 403); assert.strictEqual(r.json.reason, 'own_role');
  assert.strictEqual((await fresh(SA.id)).role, 'superadmin');
  assert.strictEqual((await patch(SA2.id, SA.token, { role: 'admin' })).status, 200); // another superadmin may be demoted while SA remains
  assert.strictEqual((await patch(SA.id, SA2.token, { role: 'admin' })).status, 403);  // SA2 is now an admin and cannot touch roles
  assert.strictEqual((await fresh(SA.id)).role, 'superadmin'); assert.strictEqual((await fresh(SA2.id)).role, 'admin');
  await M.User.update({ role: 'superadmin' }, { where: { id: SA2.id } });
});
test('validation: unknown plan/role, out-of-range or non-integer credits, non-boolean, arrays, empty body', async () => {
  const t = await mk('student');
  for (const b of [{ plan_type: 'platinum' }, { role: 'owner' }, { tests_remaining: -1 }, { tests_remaining: 10001 }, { tests_remaining: 1.5 }, { tests_remaining: 'abc' }, { tests_remaining: [1] }, { is_verified: 'yes' }, { is_verified: 1 }, { plan_type: ['free'] }, { role: { $ne: 1 } }, {}, { name: 'x', password_hash: 'x' }]) {
    const r = await patch(t.id, (await mk('superadmin')).token, b); assert.strictEqual(r.status, 400, JSON.stringify(b) + ' -> ' + r.status);
  }
  assert.strictEqual((await patch('not-a-uuid', (await mk('superadmin')).token, { tests_remaining: 1 })).status, 400);
});
test('mass-assignment: fields outside the allow-list are ignored', async () => {
  const t = await mk('student');
  const r = await patch(t.id, (await mk('superadmin')).token, { tests_remaining: 4, email: 'owned@example.test', password_hash: 'pwn', name: 'Pwned', refresh_token: 'rt', total_tests: 999 });
  assert.strictEqual(r.status, 200);
  const u = await fresh(t.id); assert.strictEqual(u.tests_remaining, 4); assert.notStrictEqual(u.email, 'owned@example.test'); assert.strictEqual(u.password_hash, 'x'); assert.notStrictEqual(u.name, 'Pwned'); assert.notStrictEqual(u.refresh_token, 'rt');
});
test('deleted accounts are refused with 409 account_deleted and stay untouched; unknown id is 404', async () => {
  const d = await mk('student', { email: `deleted-cc-dd${DELETED_DOMAIN}`, name: 'Deleted user', tests_remaining: 0 });
  const r = await patch(d.id, (await mk('superadmin')).token, { tests_remaining: 50, plan_type: 'elite' });
  assert.strictEqual(r.status, 409); assert.strictEqual(r.json.reason, 'account_deleted');
  const u = await fresh(d.id); assert.strictEqual(u.tests_remaining, 0); assert.strictEqual(u.plan_type, 'free');
  assert.strictEqual((await patch(crypto.randomUUID(), (await mk('superadmin')).token, { tests_remaining: 1 })).status, 404);
});
test('the old PUT /admin/users/:id is gone (410) and changes nothing', async () => {
  const t = await mk('student');
  const r = await call('PUT', `/admin/users/${t.id}`, { token: A.token, body: { role: 'superadmin' } });
  assert.strictEqual(r.status, 410); assert.strictEqual((await fresh(t.id)).role, 'student');
});

// ── lists (P3) ───────────────────────────────────────────────────────────────
test('GET /admin/users: limit is capped, bad page/limit are 400, LIKE wildcards are literal', async () => {
  for (const q of ['limit=100000', 'limit=101', 'limit=0', 'limit=abc', 'page=0', 'page=10001', 'page=x', 'limit[]=5', 'search[]=a']) assert.strictEqual((await call('GET', `/admin/users?${q}`, { token: A.token })).status, 400, q);
  const ok = await call('GET', '/admin/users?limit=100&page=1', { token: A.token });
  assert.strictEqual(ok.status, 200); assert.ok(ok.json.users.length <= 100);
  await mk('student', { name: 'Zed 100% Real' }); await mk('student', { name: 'Zed 100x Real' }); await mk('student', { name: 'under_score' }); await mk('student', { name: 'underXscore' });
  const pct = await call('GET', `/admin/users?search=${encodeURIComponent('100%')}`, { token: A.token });
  assert.deepStrictEqual(pct.json.users.map(u => u.name), ['Zed 100% Real']);
  const und = await call('GET', `/admin/users?search=${encodeURIComponent('under_score')}`, { token: A.token });
  assert.deepStrictEqual(und.json.users.map(u => u.name), ['under_score']);
  assert.strictEqual((await call('GET', `/admin/users?search=${encodeURIComponent('%')}`, { token: A.token })).json.total, 1); // only the name with a literal % in it
  assert.strictEqual((await call('GET', `/admin/users?search=${encodeURIComponent("'; DROP TABLE users;--")}`, { token: A.token })).status, 200);
});
test('GET /admin/transactions: status is whitelisted, limit capped', async () => {
  for (const q of ['status=bogus', 'status[]=success', 'limit=100000', 'page=0', 'refund_due=yes']) assert.strictEqual((await call('GET', `/admin/transactions?${q}`, { token: A.token })).status, 400, q);
  for (const q of ['status=success', 'status=refunded', 'limit=100', 'refund_due=true', '']) assert.strictEqual((await call('GET', `/admin/transactions?${q}`, { token: A.token })).status, 200, q);
});

// ── contests / forum (P2) ────────────────────────────────────────────────────
test('PUT /admin/contests/:id only writes allow-listed fields', async () => {
  const c = await M.Contest.create({ title: 'Orig', scheduled_at: new Date(), enrollment_fee: 11 });
  const r = await call('PUT', `/admin/contests/${c.id}`, { token: A.token, body: { title: 'New title', enrollment_fee: 0, generated_exam_id: crypto.randomUUID(), results_published: true, id: crypto.randomUUID() } });
  assert.strictEqual(r.status, 200);
  const u = await M.Contest.findByPk(c.id); assert.strictEqual(u.title, 'New title'); assert.strictEqual(u.enrollment_fee, 11); assert.strictEqual(u.generated_exam_id, null); assert.strictEqual(u.results_published, false);
  assert.strictEqual((await call('PUT', `/admin/contests/${c.id}`, { token: A.token, body: { status: 'pin' } })).status, 400);
  assert.strictEqual((await call('PUT', `/admin/contests/${c.id}`, { token: A.token, body: { duration_minutes: -5 } })).status, 400);
  assert.strictEqual((await call('PUT', `/admin/contests/${crypto.randomUUID()}`, { token: A.token, body: { title: 'x' } })).status, 404);
});
test('GET /admin/contests: validated, paginated, newest start first, with participant counts', async () => {
  for (const q of ['status=bogus', 'status[]=live', 'limit=100000', 'limit=0', 'page=0', 'page[]=1']) assert.strictEqual((await call('GET', `/admin/contests?${q}`, { token: A.token })).status, 400, q);
  const mkc = (title, days, status) => M.Contest.create({ title, scheduled_at: new Date(Date.now() + days * 864e5), status });
  const old = await mkc('Old one', -30, 'completed'), mid = await mkc('Mid one', 5, 'upcoming'), far = await mkc('Far one', 40, 'cancelled');
  await M.ContestEnrollment.create({ contest_id: mid.id, user_id: S.id }); await M.ContestEnrollment.create({ contest_id: mid.id, user_id: A.id });
  const all = await call('GET', '/admin/contests?limit=100', { token: A.token });
  assert.strictEqual(all.status, 200); assert.strictEqual(all.json.page, 1); assert.strictEqual(all.json.limit, 100);
  const ids = all.json.contests.map(c => c.id); assert.ok(ids.indexOf(far.id) < ids.indexOf(mid.id) && ids.indexOf(mid.id) < ids.indexOf(old.id), 'newest start first');
  assert.strictEqual(all.json.contests.find(c => c.id === mid.id).participant_count, 2); assert.strictEqual(all.json.contests.find(c => c.id === far.id).participant_count, 0);
  const cancelled = await call('GET', '/admin/contests?status=cancelled', { token: A.token });
  assert.ok(cancelled.json.contests.length >= 1 && cancelled.json.contests.every(c => c.status === 'cancelled') && cancelled.json.total === cancelled.json.contests.length);
  const p1 = await call('GET', '/admin/contests?limit=1&page=2', { token: A.token }); assert.strictEqual(p1.json.contests.length, 1); assert.ok(p1.json.total >= 3);
  assert.strictEqual((await call('GET', '/admin/contests', { token: S.token })).status, 403); assert.strictEqual((await call('GET', '/admin/contests')).status, 401);
});
test('POST /admin/contests validates and ignores extra fields', async () => {
  const when = new Date(Date.now() + 864e5).toISOString();
  assert.strictEqual((await call('POST', '/admin/contests', { token: A.token, body: { scheduled_at: when } })).status, 400);
  assert.strictEqual((await call('POST', '/admin/contests', { token: A.token, body: { title: ['a'], scheduled_at: when } })).status, 400);
  const r = await call('POST', '/admin/contests', { token: A.token, body: { title: 'Mock', scheduled_at: when, exam_category_id: 'jee', status: 'completed', results_published: true, generated_exam_id: crypto.randomUUID() } });
  assert.strictEqual(r.status, 201); const u = await M.Contest.findByPk(r.json.contest.id);
  assert.strictEqual(u.status, 'upcoming'); assert.strictEqual(u.results_published, false); assert.strictEqual(u.generated_exam_id, null);
});
test('GET /admin/forum/posts lists pinned posts first, then newest', async () => {
  const au = await mk('student');
  const old = await M.ForumPost.create({ user_id: au.id, title: 'Old pinned', body: 'B', is_pinned: true, created_at: new Date(Date.now() - 9e8) });
  const fresh1 = await M.ForumPost.create({ user_id: au.id, title: 'Fresh unpinned', body: 'B', created_at: new Date() });
  const ids = (await call('GET', '/admin/forum/posts', { token: A.token })).json.posts.map(p => p.id);
  assert.ok(ids.indexOf(old.id) !== -1 && ids.indexOf(old.id) < ids.indexOf(fresh1.id), 'pinned before newer unpinned');
});
test('PUT /admin/forum/posts/:id only writes status and is_pinned', async () => {
  const author = await mk('student');
  const p = await M.ForumPost.create({ user_id: author.id, title: 'T', body: 'B', upvotes: 1 });
  const other = await mk('student');
  const r = await call('PUT', `/admin/forum/posts/${p.id}`, { token: A.token, body: { status: 'removed', is_pinned: true, user_id: other.id, upvotes: 9999, title: 'Hijacked', reply_count: 50 } });
  assert.strictEqual(r.status, 200);
  const u = await M.ForumPost.findByPk(p.id);
  assert.strictEqual(u.status, 'removed'); assert.strictEqual(u.is_pinned, true); assert.strictEqual(u.user_id, author.id); assert.strictEqual(u.upvotes, 1); assert.strictEqual(u.title, 'T'); assert.strictEqual(u.reply_count, 0);
  assert.strictEqual((await call('PUT', `/admin/forum/posts/${p.id}`, { token: A.token, body: { status: 'pin' } })).status, 400);
});

// ── broadcast (P5) ───────────────────────────────────────────────────────────
test('broadcast: superadmin only, validated, and writes nothing when invalid', async () => {
  const before = await M.Notification.count();
  for (const b of [{}, { title: 'x' }, { title: 'x'.repeat(101), body: 'b' }, { title: 't', body: 'b'.repeat(501) }, { title: ['t'], body: 'b' }, { title: 't', body: { a: 1 } }, { title: 't', body: 'b', type: 'bogus' }, { title: 't', body: 'b', user_filter: { plan: 'platinum' } }, { title: 't', body: 'b', user_filter: 'all' }, { title: '   ', body: 'b' }]) {
    const r = await call('POST', '/admin/notifications/broadcast', { token: (await mk('superadmin')).token, body: b }); assert.strictEqual(r.status, 400, JSON.stringify(b));
  }
  assert.strictEqual(await M.Notification.count(), before);
  const ok = await call('POST', '/admin/notifications/broadcast', { token: SA.token, body: { title: 'Hello', body: 'World', type: 'system', user_filter: { plan: 'annual' } } });
  assert.strictEqual(ok.status, 200); assert.ok(ok.json.sent >= 1);
  assert.strictEqual(await M.Notification.count(), before + ok.json.sent);
});
test('broadcast: a failing device-token lookup still delivers the in-app rows once and answers 200 (push_skipped)', async () => {
  const before = await M.Notification.count(); const orig = M.DeviceToken.findAll;
  M.DeviceToken.findAll = async () => { throw new Error('Table device_tokens does not exist'); };
  try {
    const r = await call('POST', '/admin/notifications/broadcast', { token: SA.token, body: { title: 'Hi', body: 'There', type: 'system' } });
    assert.strictEqual(r.status, 200); assert.strictEqual(r.json.push_skipped, true); assert.ok(r.json.sent >= 1);
    assert.strictEqual(await M.Notification.count(), before + r.json.sent);
  } finally { M.DeviceToken.findAll = orig; }
});
test('admin writes are rate limited per user (10/min)', async () => {
  const t = await mk('student'); const tok = (await mk('admin')).token;
  const codes = []; for (let i = 0; i < 12; i++) codes.push((await patch(t.id, tok, { tests_remaining: i })).status);
  assert.deepStrictEqual(codes.slice(0, 10).filter(c => c !== 200), []); assert.deepStrictEqual(codes.slice(10), [429, 429]);
});

test('a plain admin grants at most 500 credits and never to their own account; superadmin is not capped', async () => {
  const A = await mk('admin'), S = await mk('superadmin'), t = await mk('student', { tests_remaining: 0 });
  const before = (await fresh(A.id)).tests_remaining;
  const own = await patch(A.id, A.token, { tests_remaining: 9000 });
  assert.strictEqual(own.status, 403); assert.strictEqual(own.json.reason, 'own_credits'); assert.strictEqual((await fresh(A.id)).tests_remaining, before);
  const big = await patch(t.id, A.token, { tests_remaining: 501 });
  assert.strictEqual(big.status, 403); assert.strictEqual((await fresh(t.id)).tests_remaining, 0);
  assert.strictEqual((await patch(t.id, A.token, { tests_remaining: 500 })).status, 200);
  assert.strictEqual((await patch(t.id, S.token, { tests_remaining: 9000 })).status, 200);
  assert.strictEqual((await fresh(t.id)).tests_remaining, 9000);
});
