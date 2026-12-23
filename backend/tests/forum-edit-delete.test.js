// Owner edit / delete of forum posts and replies (PUT/DELETE /posts/:id, /replies/:id), against the SQLite harness and the real router.
const { test, before, beforeEach, after } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'forum-ed-'));
process.env.QA_SQLITE_FILE = path.join(scratch, 'qa.sqlite');
process.env.JWT_SECRET = 'x'; process.env.JWT_REFRESH_SECRET = 'y';
require('./sqlite-db.js');
const M = require('../models');
const jwt = require('jsonwebtoken');
const express = require('express');

let server, base, n = 0, asha, ravi, admin, spammer;
const mk = async (name, role = 'student') => { n++; const u = await M.User.create({ name, email: `e${n}@example.test`, password_hash: 'x', is_verified: true, referral_code: `E${n}`, role }); return { u, token: jwt.sign({ id: u.id }, process.env.JWT_SECRET) }; };
const call = async (method, p, token, json) => { const r = await fetch(`${base}${p}`, { method, headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(json ? { 'Content-Type': 'application/json' } : {}) }, body: json ? JSON.stringify(json) : undefined }); const text = await r.text(); let data; try { data = JSON.parse(text); } catch { data = null; } return { status: r.status, data, text }; };
const mkPost = (u, extra = {}) => M.ForumPost.create({ user_id: u.id, title: 'Doubt', body: 'Why?', ...extra });

before(async () => {
  await M.sequelize.sync();
  const app = express(); app.use(express.json()); app.use('/api/forum', require('../routes/misc').forumRouter);
  server = await new Promise(r => { const s = app.listen(0, () => r(s)); });
  base = `http://127.0.0.1:${server.address().port}/api/forum`;
  spammer = await mk('Spam Mer');
});
// Fresh users per test: the 20/min write limiter is keyed per user, so one busy test must not starve the next.
beforeEach(async () => { asha = await mk('Asha Verma'); ravi = await mk('Ravi Kumar'); admin = await mk('Admin One', 'admin'); });
after(async () => { server.close(); await M.sequelize.close(); try { fs.rmSync(scratch, { recursive: true, force: true }); } catch {} });

test('all four routes need a signed-in user', async () => {
  const p = await mkPost(asha.u);
  for (const [m, u] of [['PUT', `/posts/${p.id}`], ['DELETE', `/posts/${p.id}`], ['PUT', `/replies/${p.id}`], ['DELETE', `/replies/${p.id}`]]) assert.strictEqual((await call(m, u, null, { body: 'x' })).status, 401, m + u);
  assert.ok(await M.ForumPost.findByPk(p.id));
});

test('owner edits title/body/exam; response is the list shape (is_you, masked-style User, no user_id); created_at kept', async () => {
  const p = await mkPost(asha.u, { exam_category_id: 'jee' });
  const created = p.created_at.getTime();
  const r = await call('PUT', `/posts/${p.id}`, asha.token, { title: '  New title ', body: 'New body', exam_category_id: 'neet' });
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.data.post.title, 'New title'); assert.strictEqual(r.data.post.body, 'New body'); assert.strictEqual(r.data.post.exam_category_id, 'neet');
  assert.strictEqual(r.data.post.is_you, true); assert.deepStrictEqual(r.data.post.User, { name: 'Asha Verma' });
  assert.ok(!('user_id' in r.data.post));
  assert.strictEqual((await M.ForumPost.findByPk(p.id)).created_at.getTime(), created);
  const cleared = await call('PUT', `/posts/${p.id}`, asha.token, { exam_category_id: '' });
  assert.strictEqual(cleared.status, 200); assert.strictEqual(cleared.data.post.exam_category_id, null); assert.strictEqual(cleared.data.post.title, 'New title');
});

test('mass assignment: pinned / is_pinned / user_id / votes / status / created_at / reply_count in the body are ignored', async () => {
  const p = await mkPost(asha.u, { upvotes: 3 });
  const stamp = p.created_at.getTime();
  const r = await call('PUT', `/posts/${p.id}`, asha.token, { title: 'T2', pinned: true, is_pinned: true, user_id: ravi.u.id, upvotes: 999, downvotes: 5, status: 'removed', reply_count: 50, created_at: '2001-01-01T00:00:00Z', id: '00000000-0000-4000-8000-000000000000' });
  assert.strictEqual(r.status, 200);
  const row = await M.ForumPost.findByPk(p.id);
  assert.strictEqual(row.title, 'T2'); assert.strictEqual(row.is_pinned, false); assert.strictEqual(row.user_id, asha.u.id);
  assert.strictEqual(row.upvotes, 3); assert.strictEqual(row.downvotes, 0); assert.strictEqual(row.status, 'active'); assert.strictEqual(row.reply_count, 0);
  assert.strictEqual(row.created_at.getTime(), stamp);
  // a pinned post stays pinned after its author edits it
  const pin = await mkPost(asha.u, { is_pinned: true });
  await call('PUT', `/posts/${pin.id}`, asha.token, { body: 'edited', is_pinned: false });
  assert.strictEqual((await M.ForumPost.findByPk(pin.id)).is_pinned, true);
});

test('non-owner edit/delete of a post is 404 and nothing changes (also for a banned-looking id of another user)', async () => {
  const p = await mkPost(asha.u);
  assert.strictEqual((await call('PUT', `/posts/${p.id}`, ravi.token, { title: 'hijack' })).status, 404);
  assert.strictEqual((await call('DELETE', `/posts/${p.id}`, ravi.token)).status, 404);
  const row = await M.ForumPost.findByPk(p.id);
  assert.strictEqual(row.title, 'Doubt'); assert.strictEqual(row.status, 'active');
  assert.strictEqual((await call('PUT', '/posts/00000000-0000-4000-8000-000000000000', asha.token, { title: 'x' })).status, 404);
});

test('invalid input is 400: bad uuid, empty/too long/non-string fields, nothing to update, bad exam', async () => {
  const p = await mkPost(asha.u);
  for (const m of ['PUT', 'DELETE']) for (const k of ['posts', 'replies']) assert.strictEqual((await call(m, `/${k}/not-a-uuid`, asha.token, { body: 'x' })).status, 400, m + k);
  const put = (b) => call('PUT', `/posts/${p.id}`, asha.token, b);
  assert.strictEqual((await put({})).status, 400);
  assert.strictEqual((await put({ title: '   ' })).status, 400);
  assert.strictEqual((await put({ title: 'x'.repeat(301) })).status, 400);
  assert.strictEqual((await put({ title: ['a'] })).status, 400);
  assert.strictEqual((await put({ body: { $ne: 1 } })).status, 400);
  assert.strictEqual((await put({ body: 'y'.repeat(10001) })).status, 400);
  assert.strictEqual((await put({ exam_category_id: "jee'; DROP" })).status, 400);
  assert.strictEqual((await put({ exam_category_id: 5 })).status, 400);
  assert.strictEqual((await call('PUT', `/posts/${p.id}`, asha.token, { title: 'x'.repeat(300) })).status, 200);
});

test('edited text is stored as plain text exactly like create (no HTML interpretation, no execution; JSON-escaped on the wire)', async () => {
  const p = await mkPost(asha.u);
  const evil = '<img src=x onerror=alert(1)> & "q" \'s\'';
  const r = await call('PUT', `/posts/${p.id}`, asha.token, { body: evil });
  assert.strictEqual(r.status, 200); assert.strictEqual(r.data.post.body, evil);
  assert.strictEqual((await M.ForumPost.findByPk(p.id)).body, evil);
  assert.ok(/application\/json/.test((await fetch(`${base}/posts/${p.id}`, { headers: { Authorization: `Bearer ${asha.token}` } })).headers.get('content-type')));
});

test('moderated (removed / flagged) post cannot be edited or deleted by its author', async () => {
  for (const status of ['removed', 'flagged']) {
    const p = await mkPost(asha.u, { status });
    assert.strictEqual((await call('PUT', `/posts/${p.id}`, asha.token, { title: 'again' })).status, 404);
    assert.strictEqual((await call('DELETE', `/posts/${p.id}`, asha.token)).status, 404);
    assert.ok(await M.ForumPost.findByPk(p.id));
  }
});

test('owner deletes a post: its replies (anyone\'s) and every vote on post and replies go; other posts untouched', async () => {
  const p = await mkPost(asha.u), other = await mkPost(ravi.u);
  const r1 = await M.ForumReply.create({ post_id: p.id, user_id: ravi.u.id, body: 'a' }), r2 = await M.ForumReply.create({ post_id: p.id, user_id: asha.u.id, body: 'b' });
  const o1 = await M.ForumReply.create({ post_id: other.id, user_id: asha.u.id, body: 'c' });
  for (const [tid, tt] of [[p.id, 'post'], [r1.id, 'reply'], [r2.id, 'reply'], [other.id, 'post'], [o1.id, 'reply']]) await M.ForumVote.create({ user_id: ravi.u.id, target_id: tid, target_type: tt, vote: 'up' });
  const r = await call('DELETE', `/posts/${p.id}`, asha.token);
  assert.strictEqual(r.status, 200); assert.strictEqual(r.data.deleted, true);
  assert.strictEqual(await M.ForumPost.findByPk(p.id), null);
  assert.strictEqual(await M.ForumReply.count({ where: { post_id: p.id } }), 0);
  assert.strictEqual(await M.ForumVote.count({ where: { target_id: [p.id, r1.id, r2.id] } }), 0);
  assert.ok(await M.ForumPost.findByPk(other.id)); assert.ok(await M.ForumReply.findByPk(o1.id));
  assert.strictEqual(await M.ForumVote.count({ where: { target_id: [other.id, o1.id] } }), 2);
  assert.strictEqual((await call('DELETE', `/posts/${p.id}`, asha.token)).status, 404);
});

test('admin DELETE on someone else\'s post is the moderation path: status removed + audit row, content kept', async () => {
  const p = await mkPost(asha.u);
  const r = await call('DELETE', `/posts/${p.id}`, admin.token);
  assert.strictEqual(r.status, 200); assert.strictEqual(r.data.moderated, true);
  assert.strictEqual((await M.ForumPost.findByPk(p.id)).status, 'removed');
  const row = await M.AdminAuditLog.findOne({ where: { target_type: 'forum_post', target_id: p.id } });
  assert.ok(row); assert.strictEqual(row.action, 'forum.moderate'); assert.strictEqual(row.actor_id, admin.u.id);
  const list = await call('GET', '/posts', ravi.token); assert.ok(!list.text.includes(p.id));
  // an admin cannot EDIT someone else's post
  const q = await mkPost(asha.u);
  assert.strictEqual((await call('PUT', `/posts/${q.id}`, admin.token, { title: 'admin edit' })).status, 404);
});

test('reply: owner edits (body only, created_at/post_id/user_id/upvotes ignored), others cannot', async () => {
  const p = await mkPost(asha.u), rep = await M.ForumReply.create({ post_id: p.id, user_id: ravi.u.id, body: 'old', upvotes: 2 });
  const other = await mkPost(asha.u);
  assert.strictEqual((await call('PUT', `/replies/${rep.id}`, asha.token, { body: 'hijack' })).status, 404);
  assert.strictEqual((await call('PUT', `/replies/${rep.id}`, admin.token, { body: 'hijack' })).status, 404);
  assert.strictEqual((await call('PUT', `/replies/${rep.id}`, ravi.token, {})).status, 400);
  assert.strictEqual((await call('PUT', `/replies/${rep.id}`, ravi.token, { body: '  ' })).status, 400);
  assert.strictEqual((await call('PUT', `/replies/${rep.id}`, ravi.token, { body: ['x'] })).status, 400);
  const r = await call('PUT', `/replies/${rep.id}`, ravi.token, { body: ' <b>new</b> ', post_id: other.id, user_id: asha.u.id, upvotes: 99, is_accepted: true, status: 'removed', created_at: '2001-01-01' });
  assert.strictEqual(r.status, 200); assert.strictEqual(r.data.reply.body, '<b>new</b>'); assert.strictEqual(r.data.reply.is_you, true); assert.ok(!('user_id' in r.data.reply));
  const row = await M.ForumReply.findByPk(rep.id);
  assert.strictEqual(row.post_id, p.id); assert.strictEqual(row.user_id, ravi.u.id); assert.strictEqual(row.upvotes, 2); assert.strictEqual(row.is_accepted, false); assert.strictEqual(row.status, 'active');
  assert.strictEqual(row.created_at.getTime(), rep.created_at.getTime());
});

test('reply: owner delete removes it, its votes, and lowers reply_count (never below 0); non-owner 404; admin soft-removes with audit', async () => {
  const p = await mkPost(asha.u, { reply_count: 2 });
  const mine = await M.ForumReply.create({ post_id: p.id, user_id: ravi.u.id, body: 'mine' }), theirs = await M.ForumReply.create({ post_id: p.id, user_id: asha.u.id, body: 'theirs' });
  await M.ForumVote.create({ user_id: asha.u.id, target_id: mine.id, target_type: 'reply', vote: 'up' });
  assert.strictEqual((await call('DELETE', `/replies/${mine.id}`, asha.token)).status, 404);
  assert.ok(await M.ForumReply.findByPk(mine.id));
  const r = await call('DELETE', `/replies/${mine.id}`, ravi.token);
  assert.strictEqual(r.status, 200);
  assert.strictEqual(await M.ForumReply.findByPk(mine.id), null);
  assert.strictEqual(await M.ForumVote.count({ where: { target_id: mine.id } }), 0);
  assert.strictEqual((await M.ForumPost.findByPk(p.id)).reply_count, 1);
  const a = await call('DELETE', `/replies/${theirs.id}`, admin.token);
  assert.strictEqual(a.status, 200); assert.strictEqual(a.data.moderated, true);
  assert.strictEqual((await M.ForumReply.findByPk(theirs.id)).status, 'removed');
  assert.strictEqual((await M.ForumPost.findByPk(p.id)).reply_count, 0);
  assert.ok(await M.AdminAuditLog.findOne({ where: { target_type: 'forum_reply', target_id: theirs.id } }));
  assert.strictEqual((await call('DELETE', `/replies/${theirs.id}`, admin.token)).status, 404);
  const detail = await call('GET', `/posts/${p.id}`, ravi.token); assert.strictEqual(detail.data.post.ForumReplies.length, 0);
});

test('reply on a removed post cannot be edited by its author', async () => {
  const p = await mkPost(asha.u, { status: 'removed' }), rep = await M.ForumReply.create({ post_id: p.id, user_id: ravi.u.id, body: 'x' });
  assert.strictEqual((await call('PUT', `/replies/${rep.id}`, ravi.token, { body: 'y' })).status, 404);
});

test('pinned post: author edit is 403 and nothing changes', async () => {
  const p = await mkPost(asha.u, { is_pinned: true });
  const r = await call('PUT', `/posts/${p.id}`, asha.token, { title: 'x' });
  assert.strictEqual(r.status, 403); assert.strictEqual(r.data.error, 'Pinned posts cannot be edited');
  assert.strictEqual((await M.ForumPost.findByPk(p.id)).title, 'Doubt');
  assert.strictEqual((await call('PUT', `/posts/${p.id}`, ravi.token, { title: 'x' })).status, 404);
});

test('owner delete of a post with a moderator-removed reply soft-removes it and keeps replies and votes', async () => {
  const p = await mkPost(asha.u);
  const bad = await M.ForumReply.create({ post_id: p.id, user_id: ravi.u.id, body: 'abuse', status: 'removed' }), ok = await M.ForumReply.create({ post_id: p.id, user_id: ravi.u.id, body: 'fine' });
  await M.ForumVote.create({ user_id: asha.u.id, target_id: ok.id, target_type: 'reply', vote: 'up' });
  const r = await call('DELETE', `/posts/${p.id}`, asha.token);
  assert.strictEqual(r.status, 200); assert.strictEqual(r.data.deleted, true);
  assert.strictEqual((await M.ForumPost.findByPk(p.id)).status, 'removed');
  assert.ok(await M.ForumReply.findByPk(bad.id)); assert.ok(await M.ForumReply.findByPk(ok.id));
  assert.strictEqual(await M.ForumVote.count({ where: { target_id: ok.id } }), 1);
  assert.ok(!(await call('GET', '/posts', ravi.token)).text.includes(p.id));
  assert.strictEqual((await call('DELETE', `/posts/${p.id}`, asha.token)).status, 404);
});

test('owner delete of a reply is 404 when the parent post is not active', async () => {
  const p = await mkPost(asha.u, { status: 'removed' }), rep = await M.ForumReply.create({ post_id: p.id, user_id: ravi.u.id, body: 'x' });
  assert.strictEqual((await call('DELETE', `/replies/${rep.id}`, ravi.token)).status, 404);
  assert.ok(await M.ForumReply.findByPk(rep.id));
});

test('admin removing an already-removed post is 404 and writes no second audit row', async () => {
  const p = await mkPost(asha.u);
  assert.strictEqual((await call('DELETE', `/posts/${p.id}`, admin.token)).status, 200);
  assert.strictEqual((await call('DELETE', `/posts/${p.id}`, admin.token)).status, 404);
  assert.strictEqual(await M.AdminAuditLog.count({ where: { target_type: 'forum_post', target_id: p.id } }), 1);
});

test('zero-width-only title or body is 400; zero-width characters are stripped from real text', async () => {
  const p = await mkPost(asha.u), rep = await M.ForumReply.create({ post_id: p.id, user_id: asha.u.id, body: 'r' });
  const zw = '​‌‍⁠﻿';
  assert.strictEqual((await call('PUT', `/posts/${p.id}`, asha.token, { title: zw })).status, 400);
  assert.strictEqual((await call('PUT', `/posts/${p.id}`, asha.token, { body: ' ' + zw + ' ' })).status, 400);
  assert.strictEqual((await call('PUT', `/replies/${rep.id}`, asha.token, { body: zw })).status, 400);
  const r = await call('PUT', `/posts/${p.id}`, asha.token, { title: 'a' + zw + 'b' });
  assert.strictEqual(r.status, 200); assert.strictEqual(r.data.post.title, 'ab');
});

test('write limiter: more than 20 edits a minute from one user is 429 (other users unaffected)', async () => {
  const p = await mkPost(spammer.u);
  const codes = [];
  for (let i = 0; i < 24; i++) codes.push((await call('PUT', `/posts/${p.id}`, spammer.token, { title: 't' + i })).status);
  assert.strictEqual(codes.filter(c => c === 200).length, 20); assert.strictEqual(codes[23], 429);
  assert.strictEqual((await call('PUT', `/posts/${p.id}`, spammer.token, { title: 'z' })).status, 429);
  const q = await mkPost(ravi.u);
  assert.strictEqual((await call('PUT', `/posts/${q.id}`, ravi.token, { title: 'ok' })).status, 200);
});
