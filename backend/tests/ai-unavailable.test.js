// Study notes and the tutor answer 503 { error, reason: 'ai_unavailable' } when no provider key exists or the provider
// fails, instead of a bare 500. Real routes, a fake Gemini SDK that can be told to throw, no network.
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'ai-unavailable-'));
process.env.QA_SQLITE_FILE = path.join(scratch, 'qa.sqlite');
process.env.JWT_SECRET = 'x'; process.env.JWT_REFRESH_SECRET = 'y';
delete process.env.GEMINI_API_KEY; delete process.env.ANTHROPIC_API_KEY;
require('./sqlite-db.js');

let mode = 'ok';   // ok | throw
const sdk = require.resolve('@google/generative-ai'); require('@google/generative-ai');
require.cache[sdk].exports = { GoogleGenerativeAI: class { getGenerativeModel() { return { generateContent: async () => {
  if (mode === 'throw') throw new Error('429 quota exceeded');
  return { response: { candidates: [{ finishReason: 'STOP' }], text: () => JSON.stringify({ title: 'T', subject: 'Physics', summary: 'S' }) } };
} }; } } };

const M = require('../models');
const jwt = require('jsonwebtoken');
const express = require('express');
const MSG = 'AI is busy or unavailable right now. Please try again in a little while.';

let server, base, token;
const post = async (p, body) => { const r = await fetch(base + p, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify(body) }); return { status: r.status, json: await r.json() }; };

before(async () => {
  await M.sequelize.sync({ force: true });
  const { studyRouter, tutorRouter } = require('../routes/misc');
  const app = express(); app.use(express.json()); app.use('/api/study', studyRouter); app.use('/api/tutor', tutorRouter);
  server = await new Promise(r => { const s = app.listen(0, () => r(s)); });
  base = `http://127.0.0.1:${server.address().port}/api`;
  const u = await M.User.create({ name: 'Test Student', email: 'ai-unavail@example.test', password_hash: 'x', is_verified: true, referral_code: 'AIU1', free_tests_expire_at: new Date(Date.now() + 86400000) });
  token = jwt.sign({ id: u.id }, process.env.JWT_SECRET);
});
after(async () => { server.close(); await M.sequelize.close(); try { fs.rmSync(scratch, { recursive: true, force: true }); } catch {} });

test('no provider key: tutor and study notes answer 503 ai_unavailable', async () => {
  for (const [p, body] of [['/tutor/chat', { messages: [{ role: 'user', content: 'Hi' }] }], ['/study/ai-note', { topic: 'Newton laws', exam_category_id: 'jee_main' }]]) {
    const r = await post(p, body);
    assert.strictEqual(r.status, 503, p); assert.deepStrictEqual(r.json, { error: MSG, reason: 'ai_unavailable' }, p);
  }
});

test('provider throws: still 503 ai_unavailable, and no half-made study note is saved', async () => {
  process.env.GEMINI_API_KEY = 'stub'; mode = 'throw';
  const before = await M.StudyNote.count();
  for (const [p, body] of [['/tutor/chat', { messages: [{ role: 'user', content: 'Hi' }] }], ['/study/ai-note', { topic: 'Optics', exam_category_id: 'jee_main' }]]) {
    const r = await post(p, body);
    assert.strictEqual(r.status, 503, p); assert.strictEqual(r.json.reason, 'ai_unavailable', p); assert.strictEqual(r.json.error, MSG, p);
  }
  assert.strictEqual(await M.StudyNote.count(), before);
});

test('provider works: the normal 200 answers are unchanged, a bad request is still 400', async () => {
  mode = 'ok';
  assert.strictEqual((await post('/tutor/chat', { messages: [{ role: 'user', content: 'Hi' }] })).status, 200);
  const n = await post('/study/ai-note', { topic: 'Waves', exam_category_id: 'jee_main' });
  assert.strictEqual(n.status, 200); assert.strictEqual(n.json.note.topic, 'Waves');
  assert.strictEqual((await post('/study/ai-note', {})).status, 400);
});
