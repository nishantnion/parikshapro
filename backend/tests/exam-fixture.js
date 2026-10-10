// Shared setup for the score / counter / credit tests: the real exams + user routers on an ephemeral port, over the SQLite harness,
// with the one paid call (generateExamPaper) replaced. Not a test itself. Require it FIRST in a test file: it sets the scratch DB
// and the JWT secrets before anything loads the models.
//
//   const f = require('./exam-fixture'); f.install(before, after);
//
// The fake paper is 15 questions for JEE (5 per section): 4 marks right, -1 wrong, the key is always 'A', every question has its own topic.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'exam-fixture-'));
process.env.QA_SQLITE_FILE = path.join(scratch, 'qa.sqlite');
process.env.JWT_SECRET = 'x'; process.env.JWT_REFRESH_SECRET = 'y';
require('./sqlite-db.js');
const M = require('../models');
const jwt = require('jsonwebtoken');
const express = require('express');
const ai = require('../utils/ai');

// Replaced before the router destructures it. `ctl.gate` holds generation open so a test can race a second request against it.
const ctl = { aiCalls: 0, failNext: false, gate: null, lastDifficulty: null };
ai.generateExamPaper = async ({ examName, sections, difficulty }) => {
  ctl.aiCalls++; ctl.lastDifficulty = difficulty;
  if (ctl.gate) await ctl.gate;
  if (ctl.failNext) { ctl.failNext = false; throw new Error('provider down'); }
  const total = sections.reduce((a, s) => a + s.count, 0);
  return { exam_title: `${examName} Mock Test`, total_marks: total * 4, duration_minutes: 0, sections: sections.map(s => ({ name: s.name, questions: Array.from({ length: s.count }, (_, i) => ({ type: 'MCQ', question: `q${i}`, options: ['A) a', 'B) b', 'C) c', 'D) d'], correct: 'A', topic: `${s.name} topic ${i}`, solution: 's', marks: 4, negative: -1 })) })) };
};

const urls = {};
const install = (before, after) => {
  let server;
  before(async () => {
    await M.sequelize.sync();
    const app = express(); app.use(express.json());
    app.use('/api/exams', require('../routes/exams')); app.use('/api/user', require('../routes/misc').userRouter);
    server = await new Promise(r => { const s = app.listen(0, () => r(s)); });
    urls.exams = `http://127.0.0.1:${server.address().port}/api/exams`; urls.user = `http://127.0.0.1:${server.address().port}/api/user`;
  });
  after(async () => { server.close(); await M.sequelize.close(); try { fs.rmSync(scratch, { recursive: true, force: true }); } catch {} });
};

let n = 0;
const newUser = async (extra = {}) => { n++; const u = await M.User.create({ name: 'T', email: `s${n}@example.test`, password_hash: 'x', is_verified: true, tests_remaining: 5, referral_code: `S${n}`, ...extra }); return { u, token: jwt.sign({ id: u.id }, process.env.JWT_SECRET) }; };
// An ACTIVE pack: not Easy-only, and the tutor/plan gates see a paying account. (There is no per-user daily cap any more, so this is not needed for that.)
const paid = () => newUser({ plan_type: 'monthly', plan_expiry: new Date(Date.now() + 30 * 86400000) });
const sched = (u, exam = 'jee') => M.ScheduledExam.create({ user_id: u.id, exam_category_id: exam, difficulty: 'Easy', num_questions: 15, language: 'en', scheduled_at: new Date(), expires_at: new Date(Date.now() + 7200000), status: 'active' });
const call = async (token, method, url, body) => { const r = await fetch(url, { method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: body ? JSON.stringify(body) : undefined }); return { status: r.status, json: await r.json() }; };
const start = (token, id) => call(token, 'POST', `${urls.exams}/${id}/start`);
const submit = (token, attemptId, answers) => call(token, 'POST', `${urls.exams}/attempts/${attemptId}/submit`, { answers });
const results = (token, attemptId) => call(token, 'GET', `${urls.exams}/attempts/${attemptId}/results`);
const dashboard = (token) => call(token, 'GET', `${urls.user}/dashboard`);
const left = async (u) => (await M.User.findByPk(u.id)).tests_remaining;

// Answer keys are "<section>-<question>", 5 questions per section: the first `right` are answered A (right), the next `wrong` B (wrong).
const keyOf = (i) => `${Math.floor(i / 5)}-${i % 5}`;
const answersOf = ({ right, wrong }) => { const a = {}; for (let i = 0; i < right; i++) a[keyOf(i)] = 'A'; for (let i = right; i < right + wrong; i++) a[keyOf(i)] = 'B'; return a; };

module.exports = { M, ctl, urls, install, newUser, paid, sched, call, start, submit, results, dashboard, left, answersOf };
