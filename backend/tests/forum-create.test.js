// Creating forum posts and replies (POST /posts, POST /posts/:id/reply): validation, whitelisting, per-user hourly limits, against the SQLite harness and the real router.
const { test, before, beforeEach, after } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'forum-cr-'));
process.env.QA_SQLITE_FILE = path.join(scratch, 'qa.sqlite');
process.env.JWT_SECRET = 'x'; process.env.JWT_REFRESH_SECRET = 'y';
require('./sqlite-db.js');
const M = require('../models');
const { FORUM_POSTS_PER_HOUR, FORUM_REPLIES_PER_HOUR } = require('../middleware/limiters');
const jwt = require('jsonwebtoken');
const express = require('express');

let server, base, n = 0, asha, ravi;
const mk = async (name, role = 'student') => { n++; const u = await M.User.create({ name, email: `c${n}@example.test`, password_hash: 'x', is_verified: true, referral_code: `C${n}`, role }); return { u, token: jwt.sign({ id: u.id }, process.env.JWT_SECRET) }; };
const post = async (p, token, json) => { const r = await fetch(`${base}${p}`, { method: 'POST', headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), 'Content-Type': 'application/json' }, body: JSON.stringify(json) }); const text = await r.text(); let data; try { data = JSON.parse(text); } catch { data = null; } return { status: r.status, data }; };
const put = async (p, token, json) => { const r = await fetch(`${base}${p}`, { method: 'PUT', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(json) }); return { status: r.status }; };
const ok = { title: 'Doubt', body: 'Why does this happen?' };

before(async () => {
  await M.sequelize.sync();
  const app = express(); app.use(express.json()); app.use('/api/forum', require('../routes/misc').forumRouter);
  server = await new Promise(r => { const s = app.listen(0, () => r(s)); });
  base = `http://127.0.0.1:${server.address().port}/api/forum`;
});
// Fresh users per test: the hourly limiters are keyed per user.
beforeEach(async () => { asha = await mk('Asha Verma'); ravi = await mk('Ravi Kumar'); });
after(async () => { server.close(); await M.sequelize.close(); try { fs.rmSync(scratch, { recursive: true, force: true }); } catch {} });

test('create routes need a signed-in user', async () => {
  assert.strictEqual((await post('/posts', null, ok)).status, 401);
  const p = await M.ForumPost.create({ user_id: ravi.u.id, ...ok });
  assert.strictEqual((await post(`/posts/${p.id}/reply`, null, { body: 'x' })).status, 401);
});

test('happy path: 201 { post }, trimmed, exam and tags kept, author is the caller', async () => {
  const r = await post('/posts', asha.token, { title: '  Hello  ', body: ' World ', exam_category_id: 'jee', tags: ['physics', ' doubt '] });
  assert.strictEqual(r.status, 201);
  assert.strictEqual(r.data.post.title, 'Hello'); assert.strictEqual(r.data.post.body, 'World'); assert.strictEqual(r.data.post.exam_category_id, 'jee');
  assert.deepStrictEqual(r.data.post.tags, ['physics', 'doubt']); assert.strictEqual(r.data.post.user_id, asha.u.id);
  const noTags = await post('/posts', asha.token, { ...ok, exam_category_id: '' });
  assert.strictEqual(noTags.status, 201); assert.deepStrictEqual(noTags.data.post.tags, []);
});

test('bad post inputs are 400 and create nothing', async () => {
  const cases = {
    'title missing': { body: 'b' }, 'body missing': { title: 't' }, 'title empty': { title: '', body: 'b' }, 'title blank': { title: '   ', body: 'b' },
    'title too long': { title: 'a'.repeat(301), body: 'b' }, 'body too long': { title: 't', body: 'a'.repeat(10001) },
    'title array': { title: ['t'], body: 'b' }, 'body array': { title: 't', body: ['b'] }, 'title object': { title: { a: 1 }, body: 'b' }, 'body object': { title: 't', body: { a: 1 } },
    'title number': { title: 5, body: 'b' }, 'title null': { title: null, body: 'b' },
    'title zero-width only': { title: '​‍﻿', body: 'b' }, 'body zero-width only': { title: 't', body: '⁠‌ ' },
    'title null byte': { title: 'a\u0000b', body: 'b' }, 'body null byte': { title: 't', body: 'a\u0000b' },
    'exam bad chars': { ...ok, exam_category_id: 'jee<script>' }, 'exam too long': { ...ok, exam_category_id: 'a'.repeat(31) }, 'exam array': { ...ok, exam_category_id: ['jee'] },
    'tags string': { ...ok, tags: 'physics' }, 'tags object': { ...ok, tags: { a: 1 } }, 'tags too many': { ...ok, tags: Array(11).fill('a') }, 'tag too long': { ...ok, tags: ['a'.repeat(31)] }, 'tag not text': { ...ok, tags: [1] }, 'tag empty': { ...ok, tags: [''] },
  };
  // Invalid requests count against the hourly cap too, so a fresh user takes every few cases.
  const before = await M.ForumPost.count(); let u = await mk('Case User'), used = 0;
  for (const [name, json] of Object.entries(cases)) { if (used++ === FORUM_POSTS_PER_HOUR - 1) { u = await mk('Case User'); used = 1; } const r = await post('/posts', u.token, json); assert.strictEqual(r.status, 400, name); assert.ok(typeof r.data.error === 'string', name); }
  assert.strictEqual(await M.ForumPost.count(), before);
});

test('boundary lengths are accepted (title 300, body 10000) and zero-width characters are stripped before storing', async () => {
  const r = await post('/posts', asha.token, { title: 'a'.repeat(300), body: 'b'.repeat(10000) });
  assert.strictEqual(r.status, 201);
  const z = await post('/posts', asha.token, { title: 'Hi​there', body: 'x﻿y' });
  assert.strictEqual(z.data.post.title, 'Hithere'); assert.strictEqual(z.data.post.body, 'xy');
});

test('mass assignment is ignored: a normal user cannot create a pinned / removed / pre-voted post or choose its author', async () => {
  const r = await post('/posts', asha.token, { ...ok, is_pinned: true, pinned: true, status: 'removed', user_id: ravi.u.id, upvotes: 99, downvotes: 5, reply_count: 7, created_at: '2001-01-01T00:00:00Z', id: '00000000-0000-4000-8000-000000000000' });
  assert.strictEqual(r.status, 201);
  const row = await M.ForumPost.findByPk(r.data.post.id);
  assert.strictEqual(row.is_pinned, false); assert.strictEqual(row.status, 'active'); assert.strictEqual(row.user_id, asha.u.id);
  assert.strictEqual(row.upvotes, 0); assert.strictEqual(row.downvotes, 0); assert.strictEqual(row.reply_count, 0);
  assert.notStrictEqual(row.id, '00000000-0000-4000-8000-000000000000'); assert.ok(row.created_at.getFullYear() > 2020);
  const p = await M.ForumPost.create({ user_id: ravi.u.id, ...ok });
  const rep = await post(`/posts/${p.id}/reply`, asha.token, { body: 'hi', user_id: ravi.u.id, upvotes: 50, is_accepted: true, status: 'removed', post_id: row.id });
  assert.strictEqual(rep.status, 201);
  const rr = await M.ForumReply.findByPk(rep.data.reply.id);
  assert.strictEqual(rr.user_id, asha.u.id); assert.strictEqual(rr.post_id, p.id); assert.strictEqual(rr.upvotes, 0); assert.strictEqual(rr.is_accepted, false); assert.strictEqual(rr.status, 'active');
});

test('reply happy path: 201 { reply }, counter bumped, body trimmed', async () => {
  const p = await M.ForumPost.create({ user_id: ravi.u.id, ...ok });
  const r = await post(`/posts/${p.id}/reply`, asha.token, { body: '  An answer ' });
  assert.strictEqual(r.status, 201); assert.strictEqual(r.data.reply.body, 'An answer');
  assert.strictEqual((await M.ForumPost.findByPk(p.id)).reply_count, 1);
});

test('bad reply inputs are 400 and write nothing; bad :id is 400', async () => {
  const p = await M.ForumPost.create({ user_id: ravi.u.id, ...ok });
  const cases = { missing: {}, empty: { body: '' }, long: { body: 'a'.repeat(10001) }, array: { body: ['x'] }, object: { body: { a: 1 } }, zw: { body: '​‌' }, nul: { body: 'a\u0000' }, null: { body: null } };
  for (const [name, json] of Object.entries(cases)) assert.strictEqual((await post(`/posts/${p.id}/reply`, asha.token, json)).status, 400, name);
  assert.strictEqual((await post('/posts/not-a-uuid/reply', asha.token, { body: 'x' })).status, 400);
  assert.strictEqual(await M.ForumReply.count({ where: { post_id: p.id } }), 0);
  assert.strictEqual((await M.ForumPost.findByPk(p.id)).reply_count, 0);
});

test('reply on a removed / flagged / missing post is 404 and writes nothing', async () => {
  for (const status of ['removed', 'flagged']) {
    const p = await M.ForumPost.create({ user_id: ravi.u.id, ...ok, status });
    assert.strictEqual((await post(`/posts/${p.id}/reply`, asha.token, { body: 'x' })).status, 404, status);
    assert.strictEqual((await post(`/posts/${p.id}/reply`, ravi.token, { body: 'x' })).status, 404, status + ' author');
    assert.strictEqual(await M.ForumReply.count({ where: { post_id: p.id } }), 0);
  }
  assert.strictEqual((await post('/posts/00000000-0000-4000-8000-000000000001/reply', asha.token, { body: 'x' })).status, 404);
});

test('existing posts longer than the new caps stay readable', async () => {
  const p = await M.ForumPost.create({ user_id: ravi.u.id, title: 'T', body: 'z'.repeat(20000) });
  const r = await fetch(`${base}/posts/${p.id}`, { headers: { Authorization: `Bearer ${asha.token}` } });
  assert.strictEqual(r.status, 200); assert.strictEqual((await r.json()).post.body.length, 20000);
});

test('post limiter: 429 after the hourly cap, per user, replies have their own budget', async () => {
  const spammer = await mk('Spam Mer');
  for (let i = 0; i < FORUM_POSTS_PER_HOUR; i++) assert.strictEqual((await post('/posts', spammer.token, ok)).status, 201, 'post ' + i);
  const r = await post('/posts', spammer.token, ok);
  assert.strictEqual(r.status, 429); assert.ok(r.data.error);
  assert.strictEqual(await M.ForumPost.count({ where: { user_id: spammer.u.id } }), FORUM_POSTS_PER_HOUR);
  assert.strictEqual((await post('/posts', asha.token, ok)).status, 201, 'another user is unaffected');
  const target = await M.ForumPost.create({ user_id: ravi.u.id, ...ok });
  assert.strictEqual((await post(`/posts/${target.id}/reply`, spammer.token, { body: 'still ok' })).status, 201, 'reply budget is separate');
});

test('reply limiter: 429 after the hourly cap, per user', async () => {
  const spammer = await mk('Reply Spammer');
  const target = await M.ForumPost.create({ user_id: ravi.u.id, ...ok });
  for (let i = 0; i < FORUM_REPLIES_PER_HOUR; i++) assert.strictEqual((await post(`/posts/${target.id}/reply`, spammer.token, { body: 'r' + i })).status, 201, 'reply ' + i);
  assert.strictEqual((await post(`/posts/${target.id}/reply`, spammer.token, { body: 'one more' })).status, 429);
  assert.strictEqual(await M.ForumReply.count({ where: { user_id: spammer.u.id } }), FORUM_REPLIES_PER_HOUR);
  assert.strictEqual((await post(`/posts/${target.id}/reply`, asha.token, { body: 'hello' })).status, 201, 'another user is unaffected');
});

test('a title/body made only of invisible characters is 400 on create and on edit', async () => {
  const inv = '\u00ad\u180e\u2061\u2064\u3164\u200e\u202a\u2028\u202f';
  const r = await post('/posts', asha.token, { title: inv, body: 'b' });
  assert.strictEqual(r.status, 400);
  assert.strictEqual((await post('/posts', asha.token, { title: 't', body: inv })).status, 400);
  const p = await M.ForumPost.create({ user_id: asha.u.id, ...ok });
  for (const f of ['title', 'body']) assert.strictEqual((await put(`/posts/${p.id}`, asha.token, { [f]: inv })).status, 400, f);
  const row = await M.ForumPost.findByPk(p.id); assert.strictEqual(row.title, 'Doubt'); assert.strictEqual(row.body, ok.body);
});

test('a NUL byte on PUT /posts/:id is 400 and the post is unchanged', async () => {
  const p = await M.ForumPost.create({ user_id: asha.u.id, ...ok });
  for (const f of ['title', 'body']) assert.strictEqual((await put(`/posts/${p.id}`, asha.token, { [f]: 'a\u0000b' })).status, 400, f);
  const row = await M.ForumPost.findByPk(p.id); assert.strictEqual(row.title, 'Doubt'); assert.strictEqual(row.body, ok.body);
});

test('an admin can still reply on a removed post (moderator note), a normal user cannot', async () => {
  const admin = await mk('Admin One', 'admin');
  const p = await M.ForumPost.create({ user_id: ravi.u.id, ...ok, status: 'removed' });
  assert.strictEqual((await post(`/posts/${p.id}/reply`, admin.token, { body: 'mod note' })).status, 201);
  assert.strictEqual((await post(`/posts/${p.id}/reply`, asha.token, { body: 'hi' })).status, 404);
});
