// Forum reads are for signed-in students only and never carry a full name or an avatar of someone else.
// Runs the real forum router against the SQLite harness.
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'forum-privacy-'));
process.env.QA_SQLITE_FILE = path.join(scratch, 'qa.sqlite');
process.env.JWT_SECRET = 'x'; process.env.JWT_REFRESH_SECRET = 'y';
require('./sqlite-db.js');
const M = require('../models');
const jwt = require('jsonwebtoken');
const express = require('express');

let server, base, n = 0, post, asha, ravi, kid, meera;
const mk = async (name) => { n++; const u = await M.User.create({ name, email: `f${n}@example.test`, password_hash: 'x', is_verified: true, referral_code: `F${n}`, avatar_url: `https://cdn.example.test/a${n}.png` }); return { u, token: jwt.sign({ id: u.id }, process.env.JWT_SECRET) }; };
const get = async (p, token) => { const r = await fetch(`${base}${p}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} }); return { status: r.status, text: await r.text() }; };

before(async () => {
  await M.sequelize.sync();
  const app = express(); app.use(express.json()); app.use('/api/forum', require('../routes/misc').forumRouter);
  server = await new Promise(r => { const s = app.listen(0, () => r(s)); });
  base = `http://127.0.0.1:${server.address().port}/api/forum`;
  asha = await mk('Asha Verma'); ravi = await mk('Ravi Kumar Singh'); kid = await mk('kid@example.com'); meera = await mk('Meera Joshi');
  post = await M.ForumPost.create({ user_id: asha.u.id, title: 'Doubt in optics', body: 'Why does light bend?' });
  await M.ForumReply.create({ post_id: post.id, user_id: ravi.u.id, body: 'Refraction.' });
  await M.ForumReply.create({ post_id: post.id, user_id: kid.u.id, body: 'Speed changes.' });
  await M.ForumReply.create({ post_id: post.id, user_id: asha.u.id, body: 'Thanks!' });
});
after(async () => { server.close(); await M.sequelize.close(); try { fs.rmSync(scratch, { recursive: true, force: true }); } catch {} });

test('unauthenticated forum reads are 401 and leak nothing', async () => {
  for (const p of ['/posts', `/posts/${post.id}`]) {
    const r = await get(p);
    assert.strictEqual(r.status, 401, p);
    assert.ok(!/Asha|Verma|Ravi|Kumar|Singh|avatar|cdn\.example/.test(r.text), p);
  }
  assert.strictEqual((await get('/posts', 'not-a-token')).status, 401);
});

test('authenticated list masks post authors, keeps the field names, drops avatars', async () => {
  const r = await get('/posts', meera.token);
  assert.strictEqual(r.status, 200);
  const { posts } = JSON.parse(r.text);
  assert.strictEqual(posts.length, 1);
  assert.deepStrictEqual(posts[0].User, { name: 'Asha V.' });
  assert.ok(!/Verma|avatar|cdn\.example/.test(r.text));
});

test('post detail masks every reply author for a non-owner (and email-shaped names become "Student")', async () => {
  const r = await get(`/posts/${post.id}`, meera.token);
  assert.strictEqual(r.status, 200);
  const { post: p } = JSON.parse(r.text);
  assert.strictEqual(p.User.name, 'Asha V.');
  const names = p.ForumReplies.map(x => x.User.name).sort();
  assert.deepStrictEqual(names, ['Asha V.', 'Ravi S.', 'Student']);
  assert.ok(!/Verma|Kumar|Singh|kid@|avatar|cdn\.example|@example/.test(r.text));
});

test('a student sees their own full name on their own post and replies, others stay masked', async () => {
  const { post: p } = JSON.parse((await get(`/posts/${post.id}`, asha.token)).text);
  assert.strictEqual(p.User.name, 'Asha Verma');
  const byUser = Object.fromEntries(p.ForumReplies.map(x => [x.user_id, x.User.name]));
  assert.strictEqual(byUser[asha.u.id], 'Asha Verma');
  assert.strictEqual(byUser[ravi.u.id], 'Ravi S.');
  const list = JSON.parse((await get('/posts', asha.token)).text);
  assert.strictEqual(list.posts[0].User.name, 'Asha Verma');
});

test('the reply notification embeds a masked name, not the full one', async () => {
  const r = await fetch(`${base}/posts/${post.id}/reply`, { method: 'POST', headers: { Authorization: `Bearer ${ravi.token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ body: 'One more point' }) });
  assert.strictEqual(r.status, 201);
  const note = await M.Notification.findOne({ where: { user_id: asha.u.id, title: '💬 New reply on your post' } });
  assert.ok(note, 'notification created');
  assert.ok(note.body.startsWith('Ravi S. replied to'), note.body);
  assert.ok(!note.body.includes('Kumar') && !note.body.includes('Singh'));
});

test('removed and flagged posts are 404 for other students, still open for the author and admins', async () => {
  const admin = await mk('Admin Person'); await admin.u.update({ role: 'admin' });
  for (const status of ['removed', 'flagged']) {
    const p = await M.ForumPost.create({ user_id: asha.u.id, title: `Moderated ${status}`, body: 'x', status });
    assert.strictEqual((await get(`/posts/${p.id}`, meera.token)).status, 404, `${status} as other student`);
    assert.strictEqual((await get(`/posts/${p.id}`)).status, 401, `${status} unauthenticated`);
    assert.strictEqual((await get(`/posts/${p.id}`, asha.token)).status, 200, `${status} as author`);
    assert.strictEqual((await get(`/posts/${p.id}`, admin.token)).status, 200, `${status} as admin`);
    assert.ok(!(await get('/posts', meera.token)).text.includes(`Moderated ${status}`), 'not in the list either');
  }
  assert.strictEqual((await get(`/posts/${post.id}`, meera.token)).status, 200, 'active post still readable');
});

const send = async (p, token, body) => (await fetch(`${base}${p}`, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) })).status;

test('reply and both vote endpoints are 404 on a removed/flagged post (and its replies) for non-admins', async () => {
  const admin = await mk('Admin Two'); await admin.u.update({ role: 'admin' });
  for (const status of ['removed', 'flagged']) {
    const p = await M.ForumPost.create({ user_id: asha.u.id, title: `Closed ${status}`, body: 'x', status });
    const rep = await M.ForumReply.create({ post_id: p.id, user_id: ravi.u.id, body: 'y' });
    for (const t of [meera.token, asha.token]) { // the author is not exempt from writes either
      assert.strictEqual(await send(`/posts/${p.id}/reply`, t, { body: 'hi' }), 404, `${status} reply`);
      assert.strictEqual(await send(`/posts/${p.id}/vote`, t, { vote: 'up' }), 404, `${status} post vote`);
      assert.strictEqual(await send(`/replies/${rep.id}/vote`, t), 404, `${status} reply vote`);
    }
    assert.strictEqual(await M.ForumReply.count({ where: { post_id: p.id } }), 1, 'no reply was written');
    assert.strictEqual(await send(`/posts/${p.id}/reply`, admin.token, { body: 'mod note' }), 201, `${status} admin reply`);
  }
  // a removed reply on an active post cannot be voted on either
  const gone = await M.ForumReply.create({ post_id: post.id, user_id: ravi.u.id, body: 'spam', status: 'removed' });
  assert.strictEqual(await send(`/replies/${gone.id}/vote`, meera.token), 404);
  // active still works
  assert.strictEqual(await send(`/posts/${post.id}/vote`, meera.token, { vote: 'up' }), 200);
  assert.strictEqual(await send(`/posts/${post.id}/reply`, meera.token, { body: 'fine' }), 201);
});
