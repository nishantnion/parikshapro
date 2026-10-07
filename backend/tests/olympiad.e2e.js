// End-to-end test of the olympiad backend on the SQLite harness with the LLM stubbed.
//   cd backend && npm run qa:olympiad
// Not named *.test.js on purpose: it boots the real server three times, so it stays out of `npm test`.
//
// It spawns server.js (with tests/sqlite-db.js + tests/llm-stub.js preloaded) against a scratch file.
// The flag is read through a 60s cache, so flipping olympiad_enabled means restarting the server:
//   phase A  flag OFF  - olympiad does not exist; admin builds DRAFTS
//   phase B  flag ON   - the whole student/admin flow
//   phase C  flag OFF again - the kill switch
const { spawn } = require('node:child_process');
const assert = require('node:assert');
const net = require('node:net');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const backendDir = path.join(__dirname, '..');
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'olympiad-e2e-'));
const SQLITE = path.join(scratch, 'qa.sqlite');
const LLMLOG = path.join(scratch, 'llm.log');
fs.writeFileSync(LLMLOG, '');
process.env.QA_SQLITE_FILE = SQLITE;
process.env.JWT_SECRET = 'x'; process.env.JWT_REFRESH_SECRET = 'y';
require('./sqlite-db.js');                       // same DB as the server, for setup and for asserting on rows
const M = require('../models');
const { bucketDay } = require('../utils/quota');

let failed = 0, passed = 0;
const check = async (name, fn) => {
  try { await fn(); passed++; console.log(`PASS  ${name}`); }
  catch (e) { failed++; console.log(`FAIL  ${name}\n        ${String(e.message).split('\n').join('\n        ')}`); }
};
const llmCalls = () => fs.readFileSync(LLMLOG, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l));
const llmCount = (kind) => llmCalls().filter(c => !kind || c.kind === kind).length;

const freePort = () => new Promise(r => { const s = net.createServer().listen(0, () => { const p = s.address().port; s.close(() => r(p)); }); });
let server, BASE, serverOut = '';
const startServer = async () => {
  const PORT = await freePort(); BASE = `http://127.0.0.1:${PORT}`; serverOut = '';
  server = spawn(process.execPath, ['-r', './tests/sqlite-db.js', '-r', './tests/llm-stub.js', 'server.js'], {
    cwd: backendDir, stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, PORT: String(PORT), QA_SQLITE_FILE: SQLITE, LLM_STUB_LOG: LLMLOG, FREE_DAILY_CAP: '3', BANK_BUILD_RATE_LIMIT_MAX: '100', DB_SYNC: 'sync' },
  });
  server.stdout.on('data', d => { serverOut += d; }); server.stderr.on('data', d => { serverOut += d; });
  const deadline = Date.now() + 30000;
  for (;;) {
    try { const r = await fetch(`${BASE}/api/health/deep`); if (r.ok) return; } catch {}
    if (Date.now() > deadline) throw new Error('server did not start\n' + serverOut);
    await new Promise(r => setTimeout(r, 250));
  }
};
const stopServer = () => new Promise(r => { if (!server) return r(); server.once('exit', () => r()); server.kill(); });

const api = async (method, p, { token, body } = {}) => {
  const res = await fetch(`${BASE}/api${p}`, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  let json = null; try { json = await res.json(); } catch {}
  return { status: res.status, json };
};
const eq = (a, b, m) => assert.strictEqual(a, b, m);

const register = async (name, email) => {
  const r = await api('POST', '/auth/register', { body: { name, email, password: 'secret123' } });
  eq(r.status, 201, 'register ' + JSON.stringify(r.json));
  return { id: r.json.user.id, token: r.json.tokens.access };
};

const ctx = {};
const buildAndWait = async (body) => {
  const r = await api('POST', '/admin/bank/build', { token: ctx.admin.token, body: { series_id: 'sof_imo', class_level: 7, ...body } });
  if (r.status !== 202) return { start: r };
  for (let i = 0; i < 100; i++) {
    const j = await api('GET', `/admin/bank/jobs/${r.json.job_id}`, { token: ctx.admin.token });
    if (j.json.job.status !== 'running') return { start: r, job: j.json.job };
    await new Promise(r => setTimeout(r, 100));
  }
  throw new Error('build job never finished');
};
const SECTIONS = { 'Logical Reasoning': 15, 'Mathematical Reasoning': 20, 'Everyday Mathematics': 10, 'Achievers Section': 5 };
const listDrafts = async (section, status = 'draft') => (await api('GET', `/admin/bank?series_id=sof_imo&class_level=7&section_name=${encodeURIComponent(section)}&review_status=${status}&limit=50`, { token: ctx.admin.token })).json.questions;
const approve = async (q) => api('PATCH', `/admin/bank/${q.id}`, { token: ctx.admin.token, body: { review_status: 'approved' } });
const paperOf = async (scheduledId) => { const g = await M.GeneratedExam.findOne({ where: { scheduled_exam_id: scheduledId } }); return g && (typeof g.exam_data === 'string' ? JSON.parse(g.exam_data) : g.exam_data); };
const bankIdsOf = (paper) => paper.sections.map(s => s.questions.map(q => q.bank_id));
const counter = async (scope, metric) => { const r = await M.UsageCounter.findOne({ where: { scope, metric, day: bucketDay() } }); return r ? r.count : 0; };
const schedule = async (user, extra = {}) => api('POST', '/exams/schedule', { token: user.token, body: { exam_category_id: 'sof_imo', class_level: 7, ...extra } });
const start = (user, scheduledId) => api('POST', `/exams/${scheduledId}/start`, { token: user.token });

(async () => {
  // ═══ PHASE A: flag OFF ═════════════════════════════════════════════════════
  console.log('\n── Phase A: olympiad_enabled is OFF (no app_settings row at all) ──');
  await startServer();
  ctx.admin = await register('Admin Tester', 'admin.e2e@example.test');
  ctx.s1 = await register('Student One', 's1.e2e@example.test');
  ctx.s2 = await register('Student Two', 's2.e2e@example.test');
  ctx.s3 = await register('Student Unverified', 's3.e2e@example.test');
  await M.User.update({ role: 'admin', is_verified: true }, { where: { id: ctx.admin.id } });
  await M.User.update({ is_verified: true }, { where: { id: ctx.s1.id } });
  await M.User.update({ is_verified: true }, { where: { id: ctx.s2.id } });

  await check('A1 flag defaults OFF and is on the dashboard payload as olympiad_enabled:false', async () => {
    const r = await api('GET', '/user/dashboard', { token: ctx.s1.token });
    eq(r.status, 200); eq(r.json.olympiad_enabled, false);
  });
  await check('A2 categories: no olympiad series; every category has family + numeric marking_scheme', async () => {
    const r = await api('GET', '/exams/categories');
    assert.ok(!r.json.categories.some(c => c.id === 'sof_imo'));
    for (const c of r.json.categories) { eq(c.family, 'competitive'); eq(typeof c.marking_scheme.correct, 'number'); eq(typeof c.marking_scheme.wrong, 'number'); }
  });
  await check('A3 spec behaves as if nonexistent (404)', async () => {
    eq((await api('GET', '/exams/olympiad/spec?series_id=sof_imo&class_level=7', { token: ctx.s1.token })).status, 404);
  });
  await check('A4 schedule an olympiad paper -> 400 "Invalid exam category", same as an unknown one', async () => {
    const off = await schedule(ctx.s1); const unknown = await api('POST', '/exams/schedule', { token: ctx.s1.token, body: { exam_category_id: 'nope' } });
    eq(off.status, 400); eq(off.json.error, unknown.json.error);
  });
  await check('A5 admin endpoints are NOT behind the flag: a bank can be built before launch', async () => {
    eq((await api('GET', '/admin/bank', { token: ctx.admin.token })).status, 200);
  });
  await check('A6 admin endpoints refuse anonymous (401) and non-admin (403)', async () => {
    eq((await api('GET', '/admin/bank')).status, 401);
    eq((await api('GET', '/admin/bank', { token: ctx.s1.token })).status, 403);
    eq((await api('POST', '/admin/bank/build', { token: ctx.s1.token, body: {} })).status, 403);
    eq((await api('PATCH', `/admin/bank/${ctx.s1.id}`, { token: ctx.s1.token, body: { review_status: 'approved' } })).status, 403);
    eq((await api('GET', '/admin/flags', { token: ctx.s1.token })).status, 403);
  });
  await check('A7 build validation: bad series / class / section / count / topic are 400, and cost nothing', async () => {
    const before = llmCount();
    eq((await buildAndWait({ series_id: 'nope', section_name: 'Logical Reasoning', topic: 'Series', count: 5 })).start.status, 400);
    eq((await buildAndWait({ class_level: 4, section_name: 'Logical Reasoning', topic: 'Series', count: 5 })).start.status, 400);
    eq((await buildAndWait({ section_name: 'Physics', topic: 'Series', count: 5 })).start.status, 400);
    eq((await buildAndWait({ section_name: 'Logical Reasoning', topic: 'Series', count: 999 })).start.status, 400);
    eq((await buildAndWait({ section_name: 'Logical Reasoning', topic: 'x<script>', count: 5 })).start.status, 400);
    eq((await buildAndWait({ section_name: 'Logical Reasoning', topic: 'Series', count: [5] })).start.status, 400, 'count as an array');
    eq((await buildAndWait({ section_name: 'Logical Reasoning', topic: 'Series', count: 5, class_level: [7] })).start.status, 400, 'class_level as an array');
    eq((await buildAndWait({ section_name: 'Logical Reasoning', topic: 'Series', count: 5, allow_unverified: 'yes' })).start.status, 400, 'allow_unverified must be a real boolean');
    eq(llmCount(), before, 'no LLM call may happen for a rejected request');
    eq(await counter('global', 'bank_builds'), 0);
  });

  await check('A8 build "mixed": every quality gate fires, only clean drafts are inserted', async () => {
    const b = await buildAndWait({ section_name: 'Logical Reasoning', topic: 'mixed gate test', count: 10 });
    eq(b.start.status, 202); eq(b.job.status, 'done');
    const r = b.job.result;
    console.log('        result:', JSON.stringify({ ...r, samples: undefined }), '\n        samples:', r.samples.join(' | '));
    eq(r.generated, 10); eq(r.rejected.structural, 1); eq(r.rejected.self_check, 1); eq(r.rejected.duplicate, 1); eq(r.rejected.verifier, 1);
    eq(r.inserted, 6); eq(r.verified, 6); eq(r.calls, 2);
    const rows = await M.QuestionBank.findAll({ where: { topic: 'mixed gate test' } });
    eq(rows.length, 6);
    assert.ok(rows.every(q => q.review_status === 'draft' && q.verifier_ok === true && q.reviewed_by === null), 'inserts are drafts, verified, unreviewed');
    assert.ok(rows.every(q => q.marks === 1 && q.negative === 0), 'marking comes from the section, not the model');
  });
  await check('A9 gate 3 used the OTHER provider: generated on gemini, verified on claude', async () => {
    const c = llmCalls(); eq(c[0].provider, 'gemini'); eq(c[0].kind, 'generate'); eq(c[1].provider, 'claude'); eq(c[1].kind, 'verify');
  });

  // The rest of the bank, all as drafts: LR 20 more, MR 30, EM 20, Achievers 10.
  for (const [section, n] of [['Logical Reasoning', 20], ['Mathematical Reasoning', 20], ['Mathematical Reasoning', 10], ['Everyday Mathematics', 10], ['Everyday Mathematics', 10], ['Achievers Section', 10]]) {
    await check(`A10 build ${n} drafts for ${section}`, async () => {
      const b = await buildAndWait({ section_name: section, topic: `clean ${section} ${Math.random().toString(36).slice(2, 7)}`, count: n });
      eq(b.job.status, 'done'); eq(b.job.result.inserted, n); eq(b.job.result.rejected.structural + b.job.result.rejected.verifier, 0);
    });
  }
  await check('A11 quota accounting: global ai_requests == provider calls actually made; one bank_build per build', async () => {
    const made = llmCount();
    eq(await counter('global', 'ai_requests'), made, `counter ${await counter('global', 'ai_requests')} vs ${made} calls in the stub log`);
    eq(await counter('global', 'bank_builds'), 7);
  });
  await check('A12 the bank holds exactly the 86 clean drafts and nothing is approved', async () => {
    eq(await M.QuestionBank.count(), 86);   // 6 + 20 + 20 + 10 + 10 + 10 + 10 - 0, minus nothing: LR 26, MR 30, EM 20, Ach 10
    eq(await M.QuestionBank.count({ where: { review_status: 'draft' } }), 86);
  });
  await stopServer();

  // ═══ PHASE B: flag ON ══════════════════════════════════════════════════════
  console.log('\n── Phase B: olympiad_enabled = true ──');
  await M.AppSetting.upsert({ key: 'olympiad_enabled', value: 'true' });
  await startServer();

  await check('B1 dashboard says olympiad_enabled:true; categories now lists SOF IMO with the new fields', async () => {
    eq((await api('GET', '/user/dashboard', { token: ctx.s1.token })).json.olympiad_enabled, true);
    const r = await api('GET', '/exams/categories');
    const imo = r.json.categories.find(c => c.id === 'sof_imo');
    eq(imo.family, 'olympiad'); assert.deepStrictEqual(imo.classes, [6, 7, 8, 9, 10]); eq(imo.total_questions, 50); eq(imo.duration_minutes, 60);
    for (const c of r.json.categories) { eq(typeof c.marking_scheme.correct, 'number'); eq(typeof c.marking_scheme.wrong, 'number'); }
    assert.ok(r.json.categories.filter(c => c.id !== 'sof_imo').every(c => c.family === 'competitive'));
  });
  await check('B2 spec: real shape, total_marks 60, and availability "unavailable" while only DRAFTS exist', async () => {
    const r = await api('GET', '/exams/olympiad/spec?series_id=sof_imo&class_level=7&variant=level1', { token: ctx.s1.token });
    eq(r.status, 200); eq(r.json.total_questions, 50); eq(r.json.total_marks, 60); eq(r.json.duration_minutes, 60);
    eq(r.json.name, 'SOF IMO Level 1 — Class 7'); eq(r.json.availability.status, 'unavailable'); eq(r.json.availability.approved_questions, 0); eq(r.json.availability.required, 50);
    assert.ok(!JSON.stringify(r.json).includes('exemplar'));
  });
  await check('B3 spec errors: unknown series, class not served, class 4, bad class', async () => {
    eq((await api('GET', '/exams/olympiad/spec?series_id=nope&class_level=7', { token: ctx.s1.token })).status, 400);
    const r11 = await api('GET', '/exams/olympiad/spec?series_id=sof_imo&class_level=11', { token: ctx.s1.token });
    eq(r11.status, 400); eq(r11.json.error, 'sof_imo does not serve class 11');
    eq((await api('GET', '/exams/olympiad/spec?series_id=sof_imo&class_level=4', { token: ctx.s1.token })).status, 400);
    eq((await api('GET', '/exams/olympiad/spec?series_id=sof_imo&class_level=abc', { token: ctx.s1.token })).status, 400);
    eq((await api('GET', '/exams/olympiad/spec?series_id=sof_imo&class_level=7')).status, 401);
    // prototype keys are not series; arrays are not ids
    for (const sid of ['constructor', '__proto__', 'toString', 'hasOwnProperty']) eq((await api('GET', `/exams/olympiad/spec?series_id=${sid}&class_level=7`, { token: ctx.s1.token })).status, 400, sid);
    eq((await api('GET', '/exams/olympiad/spec?series_id=sof_imo&series_id=sof_imo&class_level=7', { token: ctx.s1.token })).status, 400, 'series_id twice');
    eq((await api('GET', '/exams/olympiad/spec?series_id=sof_imo&class_level=7&class_level=8', { token: ctx.s1.token })).status, 400, 'class_level twice');
  });
  await check('B4 schedule validation: class required, class 4 refused, AI-Based refused, Hindi refused, junk refused', async () => {
    const noClass = await api('POST', '/exams/schedule', { token: ctx.s1.token, body: { exam_category_id: 'sof_imo' } });
    eq(noClass.status, 400); eq(noClass.json.error, 'class_level is required for olympiad papers');
    eq((await schedule(ctx.s1, { class_level: 4 })).status, 400);
    const ai = await schedule(ctx.s1, { difficulty: 'AI-Based' });
    eq(ai.status, 400); eq(ai.json.error, 'Adaptive difficulty does not apply to olympiad papers');
    eq((await schedule(ctx.s1, { language: 'hi' })).status, 400);
    eq((await schedule(ctx.s1, { paper_variant: 'level2' })).status, 400);
    eq((await schedule(ctx.s1, { class_level: 'seven' })).status, 400);
    eq((await schedule(ctx.s1, { paper_variant: 'Level 1; drop' })).status, 400);
  });
  await check('B5 schedule OK: class 7 stored, full 50 questions (exempt from the FREE_QUESTIONS cap)', async () => {
    const r = await schedule(ctx.s1);
    eq(r.status, 201); eq(r.json.scheduled_exam.class_level, 7); eq(r.json.scheduled_exam.paper_variant, 'level1'); eq(r.json.scheduled_exam.num_questions, 50);
    ctx.sched1 = r.json.scheduled_exam.id;
  });

  // ── THE CENTRAL SAFETY PROPERTY ──
  await check('B6 DRAFTS ARE NEVER SERVED: with ~100 drafts and 0 approved, /start is 409, with no side effects', async () => {
    const drafts = await M.QuestionBank.count({ where: { review_status: 'draft' } });
    eq(drafts, 86, 'a draft bank bigger than one paper, none of it approved');
    const callsBefore = llmCount(), aiBefore = await counter('global', 'ai_requests'), papersBefore = await counter(ctx.s1.id, 'papers');
    const r = await start(ctx.s1, ctx.sched1);
    eq(r.status, 409); eq(r.json.reason, 'bank_not_ready'); assert.ok(/Class \d+ papers are being prepared\. Not available yet\./.test(r.json.error) && !/reviewed|soon/i.test(r.json.error));
    eq(llmCount(), callsBefore, 'NO live-generation top-up: the LLM must not be called');
    eq(await counter('global', 'ai_requests'), aiBefore, 'no global AI reservation');
    eq(await counter(ctx.s1.id, 'papers'), papersBefore, 'the student keeps their daily paper');
    eq(await M.GeneratedExam.count({ where: { scheduled_exam_id: ctx.sched1 } }), 0, 'no paper row written');
    eq(await M.QuestionCache.count(), 0, 'question_cache gains zero rows');
    eq((await M.User.findByPk(ctx.s1.id)).tests_remaining, 5, 'no test credit consumed');
  });

  // Approve exactly one short of a full paper: 14/15 Logical Reasoning, everything else complete.
  await check('B7 approve via the admin API: records who approved and when', async () => {
    ctx.approved = [];
    for (const [section, n] of Object.entries(SECTIONS)) {
      const take = section === 'Logical Reasoning' ? n - 1 : n;
      for (const q of (await listDrafts(section)).slice(0, take)) { const r = await approve(q); eq(r.status, 200); ctx.approved.push(q.id); }
    }
    const row = await M.QuestionBank.findByPk(ctx.approved[0]);
    eq(row.review_status, 'approved'); eq(row.reviewed_by, ctx.admin.id); assert.ok(row.reviewed_at);
    eq(ctx.approved.length, 49);
  });
  await check('B8 TOO FEW APPROVED -> 409: one section one question short is enough, drafts do not fill the gap', async () => {
    const spec = await api('GET', '/exams/olympiad/spec?series_id=sof_imo&class_level=7', { token: ctx.s1.token });
    eq(spec.json.availability.status, 'building'); eq(spec.json.availability.approved_questions, 49);
    const callsBefore = llmCount();
    const r = await start(ctx.s1, ctx.sched1);
    eq(r.status, 409); eq(r.json.reason, 'bank_not_ready');
    eq(llmCount(), callsBefore); eq(await M.GeneratedExam.count(), 0);
    const cov = await api('GET', '/admin/bank/coverage?series_id=sof_imo&class_level=7', { token: ctx.admin.token });
    const lr = cov.json.sections.find(s => s.name === 'Logical Reasoning');
    eq(lr.approved, 14); eq(lr.required, 15); assert.ok(lr.draft >= 10);
  });
  await check('B9 approving the last needed question makes the bank "ready"', async () => {
    const lr = (await listDrafts('Logical Reasoning'))[0]; eq((await approve(lr)).status, 200); ctx.approved.push(lr.id);
    const spec = await api('GET', '/exams/olympiad/spec?series_id=sof_imo&class_level=7', { token: ctx.s1.token });
    eq(spec.json.availability.status, 'ready'); eq(spec.json.availability.approved_questions, 50);
  });

  await check('B10 unverified email is refused (403 email_unverified) even for olympiad', async () => {
    const s = await schedule(ctx.s3); eq(s.status, 201);
    const r = await start(ctx.s3, s.json.scheduled_exam.id); eq(r.status, 403); eq(r.json.reason, 'email_unverified');
  });

  let first;   // the first assembled paper, kept for later checks
  await check('B11 /start assembles a paper from approved questions ONLY (and every one of them)', async () => {
    const callsBefore = llmCount(), aiBefore = await counter('global', 'ai_requests');
    const r = await start(ctx.s1, ctx.sched1);
    eq(r.status, 200, JSON.stringify(r.json));
    ctx.attempt1 = r.json.attempt_id; ctx.start1 = r.json;
    const paper = await paperOf(ctx.sched1); first = paper;
    const ids = bankIdsOf(paper).flat();
    eq(ids.length, 50); eq(new Set(ids).size, 50);
    assert.deepStrictEqual([...ids].sort(), [...ctx.approved].sort(), 'the paper is exactly the approved set: every draft was left out');
    const rows = await M.QuestionBank.findAll({ where: { id: ids } });
    assert.ok(rows.every(q => q.review_status === 'approved'), 'every served question is approved');
    assert.ok(rows.every(q => q.times_served === 1));
    eq(llmCount(), callsBefore, 'serving a paper makes zero LLM calls');
    eq(await counter('global', 'ai_requests'), aiBefore, 'serving does NOT reserve against the global AI ceiling');
    eq(await M.QuestionCache.count(), 0);
    eq(await counter(ctx.s1.id, 'papers'), 1, 'but it DOES spend the per-user daily paper');
  });
  await check('B12 exam_data shape + total_marks is the SUM of marks (60), duration 60, renumbered 1..50', async () => {
    const paper = first;
    eq(paper.total_marks, 60); eq(paper.duration_minutes, 60);
    assert.deepStrictEqual(paper.sections.map(s => [s.name, s.questions.length]), Object.entries(SECTIONS));
    assert.deepStrictEqual(paper.sections.flatMap(s => s.questions.map(q => q.id)), Array.from({ length: 50 }, (_, i) => i + 1));
    assert.ok(paper.sections[3].questions.every(q => q.marks === 3) && paper.sections[0].questions.every(q => q.marks === 1));
    const g = await M.GeneratedExam.findOne({ where: { scheduled_exam_id: ctx.sched1 } });
    eq(g.total_marks, 60); eq(g.total_questions, 50); eq(g.source, 'bank');
    const a = await M.ExamAttempt.findByPk(ctx.attempt1); eq(a.max_score, 60); eq(a.class_level, 7); eq(a.paper_variant, 'level1');
  });
  await check('B13 THE ANSWER KEY DOES NOT REACH THE CANDIDATE', async () => {
    const wire = JSON.stringify(ctx.start1);
    const qs = ctx.start1.exam_data.sections.flatMap(s => s.questions);
    eq(qs.length, 50);
    for (const q of qs) for (const k of ['correct', 'solution', 'solution_hi', 'bank_id', 'answer_check']) assert.ok(!(k in q), `question carries "${k}"`);
    for (const k of ['bank_ids', 'bank_id', 'correct']) assert.ok(!(k in ctx.start1.exam_data), `exam_data carries "${k}"`);
    // and not hiding anywhere else in the payload: no stored solution text, no bank uuid, no "correct" key
    const stored = first.sections.flatMap(s => s.questions);
    for (const q of stored.slice(0, 50)) { assert.ok(!wire.includes(q.solution), 'a stored solution appears in the response'); assert.ok(!wire.includes(q.bank_id), 'a bank id appears in the response'); }
    assert.ok(!/"correct"/.test(wire) && !/"solution/.test(wire), 'response contains a correct/solution key');
    eq(qs[0].marks, 1); assert.ok(Array.isArray(qs[0].options) && qs[0].options.length === 4);
  });
  await check('B14 starting again RESUMES: same attempt, same paper, not re-assembled, no second daily unit', async () => {
    const r = await start(ctx.s1, ctx.sched1);
    eq(r.status, 200); eq(r.json.attempt_id, ctx.attempt1);
    eq(await M.GeneratedExam.count({ where: { scheduled_exam_id: ctx.sched1 } }), 1);
    eq(await counter(ctx.s1.id, 'papers'), 1);
    assert.deepStrictEqual(r.json.exam_data.sections.map(s => s.questions.map(q => q.question)), ctx.start1.exam_data.sections.map(s => s.questions.map(q => q.question)));
  });
  await check('B15 Hindi translate on an olympiad paper is refused and spends no LLM call', async () => {
    const before = llmCount();
    const r = await api('POST', `/exams/attempts/${ctx.attempt1}/translate`, { token: ctx.s1.token });
    eq(r.status, 400); eq(llmCount(), before);
  });
  await check('B16 flagging BEFORE submit is refused (an answer-key probe)', async () => {
    const bankId = first.sections[0].questions[0].bank_id;
    eq((await api('POST', `/exams/attempts/${ctx.attempt1}/flag`, { token: ctx.s1.token, body: { bank_id: bankId, reason: 'wrong_answer' } })).status, 403);
  });
  await check('B17 progress autosave accepts bank-paper keys and submit scores through the EXISTING loop', async () => {
    const answers = {};
    first.sections.forEach((s, si) => s.questions.forEach((q, qi) => {
      if (si === 0) answers[`${si}-${qi}`] = q.correct;                       // 15 right
      else if (si === 1 && qi < 10) answers[`${si}-${qi}`] = q.correct;       // 10 right
      else if (si === 3 && qi < 2) answers[`${si}-${qi}`] = q.correct;        // 2 right x3 marks
      else if (si === 3 && qi === 2) answers[`${si}-${qi}`] = ['A', 'B', 'C', 'D'].find(l => l !== q.correct);   // 1 wrong, no negative
    }));
    eq((await api('PATCH', `/exams/attempts/${ctx.attempt1}/progress`, { token: ctx.s1.token, body: { answers } })).status, 200);
    const r = await api('POST', `/exams/attempts/${ctx.attempt1}/submit`, { token: ctx.s1.token, body: { answers, time_taken_seconds: 1800 } });
    eq(r.status, 200, JSON.stringify(r.json));
    console.log('        submit:', JSON.stringify(r.json));
    eq(r.json.score, 15 + 10 + 6); eq(r.json.max_score, 60); eq(r.json.percentage, Math.round(31 / 60 * 100));
    eq(r.json.correct, 27); eq(r.json.wrong, 1); eq(r.json.skipped, 22);
  });
  await check('B18 results carry bank_id per question and bankId per answer (what the Report link needs)', async () => {
    const r = await api('GET', `/exams/attempts/${ctx.attempt1}/results`, { token: ctx.s1.token });
    eq(r.status, 200);
    assert.ok(r.json.attempt.exam_data.sections.flatMap(s => s.questions).every(q => /^[0-9a-f-]{36}$/.test(q.bank_id) && q.correct && q.solution));
    assert.ok(r.json.attempt.answers.every(a => /^[0-9a-f-]{36}$/.test(a.bankId)));
  });

  await check('B18b analyze on an olympiad attempt is 400 before any LLM call (like translate)', async () => {
    const before = llmCount();
    const r = await api('POST', `/exams/attempts/${ctx.attempt1}/analyze`, { token: ctx.s1.token });
    eq(r.status, 400); eq(r.json.error, 'AI analysis is not available for olympiad papers');
    eq(llmCount(), before, 'no LLM call'); eq((await M.ExamAttempt.findByPk(ctx.attempt1)).ai_analysis, null);
  });
  await check("B18c results comparison is scoped to the attempt's class: class-8 attempts do not move class-7 national_avg", async () => {
    const mk = (cls, pct) => M.ExamAttempt.create({ user_id: ctx.s2.id, generated_exam_id: ctx.attempt1, exam_category_id: 'sof_imo', class_level: cls, paper_variant: 'level1', status: 'submitted', percentage: pct, max_score: 60 });
    for (let i = 0; i < 5; i++) await mk(8, 100);
    const r = await api('GET', `/exams/attempts/${ctx.attempt1}/results`, { token: ctx.s1.token });
    eq(r.status, 200); eq(r.json.analytics.national_avg, 52, 'only class-7 submitted attempts count (just this one so far)');
    eq(r.json.analytics.better_than_percent, 0);
    await M.ExamAttempt.destroy({ where: { class_level: 8 } });
  });

  // Make the bank bigger than one paper so selection has a choice: approve every remaining draft.
  await check('B19 approve the remaining drafts (bank now bigger than one paper)', async () => {
    for (const section of Object.keys(SECTIONS)) for (const q of await listDrafts(section)) { eq((await approve(q)).status, 200); ctx.approved.push(q.id); }
    const cov = (await api('GET', '/admin/bank/coverage?series_id=sof_imo&class_level=7', { token: ctx.admin.token })).json;
    ctx.cov = Object.fromEntries(cov.sections.map(s => [s.name, s.approved]));
    console.log('        approved per section:', JSON.stringify(ctx.cov));
  });
  await check('B20 ANTI-REPEAT: paper 2 takes every question the student has not seen, repeats only what the bank forces', async () => {
    const s = await schedule(ctx.s1); ctx.sched2 = s.json.scheduled_exam.id;
    const r = await start(ctx.s1, ctx.sched2); eq(r.status, 200, JSON.stringify(r.json)); ctx.attempt2 = r.json.attempt_id;
    const second = await paperOf(ctx.sched2), a = bankIdsOf(first), b = bankIdsOf(second);
    Object.keys(SECTIONS).forEach((name, i) => {
      const overlap = b[i].filter(id => a[i].includes(id)).length;
      const forced = Math.max(0, SECTIONS[name] - (ctx.cov[name] - SECTIONS[name]));
      eq(overlap, forced, `${name}: ${overlap} repeats, bank forces ${forced}`);
    });
    ctx.second = second;
  });
  await check('B21 selection is not the same paper twice (different scheduled exam, different seed)', async () => {
    assert.notDeepStrictEqual(bankIdsOf(ctx.second), bankIdsOf(first));
  });

  // Flags: two DISTINCT users on one question auto-suspend it.
  let flagged;
  await check('B22 student 2 takes and submits a paper', async () => {
    const s = await schedule(ctx.s2); const r = await start(ctx.s2, s.json.scheduled_exam.id); eq(r.status, 200);
    ctx.attempt3 = r.json.attempt_id; ctx.sched3 = s.json.scheduled_exam.id;
    const all = {}; (await paperOf(ctx.sched3)).sections.forEach((s, si) => s.questions.forEach((q, qi) => { all[`${si}-${qi}`] = 'A'; }));   // answered (right or wrong) is what lets a flag count
    eq((await api('POST', `/exams/attempts/${ctx.attempt3}/submit`, { token: ctx.s2.token, body: { answers: all } })).status, 200);
  });
  await check('B23 flag endpoint: validation, ownership, 409 on repeat, 400 for a question not in the paper', async () => {
    const paper3 = await paperOf(ctx.sched3);
    const a1 = (await M.ExamAttempt.findByPk(ctx.attempt1)).answers; ctx.answered1 = new Set((typeof a1 === 'string' ? JSON.parse(a1) : a1).filter(a => a.answered).map(a => a.bankId));
    const inBoth = bankIdsOf(first).flat().filter(id => bankIdsOf(paper3).flat().includes(id) && ctx.answered1.has(id));
    assert.ok(inBoth.length > 0, 'papers share at least one question both students answered'); flagged = inBoth[0];
    const notInPaper = bankIdsOf(first).flat().find(id => !bankIdsOf(paper3).flat().includes(id));
    eq((await api('POST', `/exams/attempts/${ctx.attempt1}/flag`, { token: ctx.s1.token, body: { bank_id: flagged, reason: 'nonsense' } })).status, 400);
    eq((await api('POST', `/exams/attempts/${ctx.attempt1}/flag`, { token: ctx.s1.token, body: { bank_id: 'not-a-uuid', reason: 'typo' } })).status, 400);
    eq((await api('POST', `/exams/attempts/${ctx.attempt1}/flag`, { token: ctx.s1.token, body: { bank_id: '11111111-1111-4111-8111-111111111111', reason: 'typo' } })).status, 400);
    eq((await api('POST', `/exams/attempts/${ctx.attempt3}/flag`, { token: ctx.s1.token, body: { bank_id: flagged, reason: 'typo' } })).status, 404);   // someone else's attempt
    eq((await api('POST', `/exams/attempts/${ctx.attempt3}/flag`, { token: ctx.s2.token, body: { bank_id: notInPaper, reason: 'typo' } })).status, 400);
    eq((await api('POST', `/exams/attempts/${ctx.attempt1}/flag`, { token: ctx.s1.token, body: { bank_id: flagged, reason: 'wrong_answer', note: 'key looks wrong' } })).status, 201);
    const dup = await api('POST', `/exams/attempts/${ctx.attempt1}/flag`, { token: ctx.s1.token, body: { bank_id: flagged, reason: 'typo' } });
    eq(dup.status, 409); eq(dup.json.error, 'Already flagged');
    eq((await api('POST', `/exams/attempts/${ctx.attempt2}/flag`, { token: ctx.s1.token, body: { bank_id: flagged, reason: 'typo' } })).status, 403, 'attempt 2 is not submitted yet');
  });
  await check('B23b flag validation: array / non-string reason and bank_id are 400 and write nothing', async () => {
    const before = await M.QuestionFlag.count(), post = (body) => api('POST', `/exams/attempts/${ctx.attempt3}/flag`, { token: ctx.s2.token, body });
    eq((await post({ bank_id: flagged, reason: ['typo'] })).status, 400, 'reason as array');
    eq((await post({ bank_id: flagged, reason: { $ne: 'x' } })).status, 400, 'reason as object');
    eq((await post({ bank_id: [flagged], reason: 'typo' })).status, 400, 'bank_id as array');
    eq(await M.QuestionFlag.count(), before);
  });
  await check('B24 one user cannot suspend a question alone: still approved after 1 flag (and after a repeat)', async () => {
    const q = await M.QuestionBank.findByPk(flagged); eq(q.review_status, 'approved'); eq(q.flag_count, 1);
  });
  await check('B25 the SECOND distinct user auto-suspends it, instantly', async () => {
    eq((await api('POST', `/exams/attempts/${ctx.attempt3}/flag`, { token: ctx.s2.token, body: { bank_id: flagged, reason: 'wrong_answer' } })).status, 201);
    const q = await M.QuestionBank.findByPk(flagged); eq(q.review_status, 'suspended'); eq(q.flag_count, 2);
  });
  await check('B26 a suspended question is not served: paper 3 for student 1 does not contain it', async () => {
    const s = await schedule(ctx.s1); const r = await start(ctx.s1, s.json.scheduled_exam.id); eq(r.status, 200, JSON.stringify(r.json));
    const paper = await paperOf(s.json.scheduled_exam.id);
    assert.ok(!bankIdsOf(paper).flat().includes(flagged));
    ctx.sched4 = s.json.scheduled_exam.id; ctx.attempt4 = r.json.attempt_id;
  });
  await check('B27 admin sees the flags per question, with the question and its key', async () => {
    const r = await api('GET', `/admin/flags?status=open&bank_question_id=${flagged}`, { token: ctx.admin.token });
    eq(r.status, 200); eq(r.json.total, 2); assert.ok(r.json.flags.every(f => f.question && f.question.correct && f.question.id === flagged));
    assert.ok(!JSON.stringify(r.json).includes('@example.test'), 'no reporter email in the payload');
    ctx.flagIds = r.json.flags.map(f => f.id);
    const q = (await api('GET', '/admin/bank?review_status=suspended', { token: ctx.admin.token })).json.questions.find(x => x.id === flagged);
    eq(q.flag_count, 2);
  });
  await check('B28 a suspended question cannot be re-approved while its flags are open; resolving them allows it', async () => {
    const r = await approve({ id: flagged }); eq(r.status, 409); eq(r.json.reason, 'open_flags');
    eq((await api('PATCH', `/admin/flags/${ctx.flagIds[0]}`, { token: ctx.admin.token, body: { status: 'dismissed' } })).status, 200);
    eq((await api('PATCH', `/admin/flags/${ctx.flagIds[1]}`, { token: ctx.admin.token, body: { status: 'dismissed' } })).status, 200);
    eq((await approve({ id: flagged })).status, 200);
    eq((await M.QuestionBank.findByPk(flagged)).review_status, 'approved');
  });
  await check('B29 upholding a flag suspends the question straight away', async () => {
    const victim = bankIdsOf(first).flat().filter(id => id !== flagged && ctx.answered1.has(id))[5];
    ctx.s1Flagged = new Set([flagged, victim]);
    eq((await api('POST', `/exams/attempts/${ctx.attempt1}/flag`, { token: ctx.s1.token, body: { bank_id: victim, reason: 'ambiguous' } })).status, 201);
    const f = (await api('GET', `/admin/flags?bank_question_id=${victim}`, { token: ctx.admin.token })).json.flags[0];
    eq((await api('PATCH', `/admin/flags/${f.id}`, { token: ctx.admin.token, body: { status: 'upheld' } })).status, 200);
    eq((await M.QuestionBank.findByPk(victim)).review_status, 'suspended');
  });

  await check('B29b flags on a question the flagger SKIPPED are recorded but never count: two such users do not suspend it', async () => {
    const s = await schedule(ctx.s2), r = await start(ctx.s2, s.json.scheduled_exam.id); eq(r.status, 200, JSON.stringify(r.json));
    eq((await api('POST', `/exams/attempts/${ctx.attempt4}/submit`, { token: ctx.s1.token, body: { answers: {} } })).status, 200);
    eq((await api('POST', `/exams/attempts/${r.json.attempt_id}/submit`, { token: ctx.s2.token, body: { answers: {} } })).status, 200);
    const p1 = bankIdsOf(await paperOf(ctx.sched4)).flat(), p2 = bankIdsOf(await paperOf(s.json.scheduled_exam.id)).flat();
    const z = p1.find(id => p2.includes(id) && !ctx.s1Flagged.has(id)); assert.ok(z, 'a question both papers share');
    eq((await api('POST', `/exams/attempts/${ctx.attempt4}/flag`, { token: ctx.s1.token, body: { bank_id: z, reason: 'wrong_answer' } })).status, 201);
    eq((await api('POST', `/exams/attempts/${r.json.attempt_id}/flag`, { token: ctx.s2.token, body: { bank_id: z, reason: 'wrong_answer' } })).status, 201);
    eq(await M.QuestionFlag.count({ where: { bank_question_id: z, status: 'open' } }), 2, 'both reports are on file for the reviewer');
    const q = await M.QuestionBank.findByPk(z); eq(q.review_status, 'approved', 'but they did not suspend it'); eq(q.flag_count, 0);
  });

  await check('B30 review rules: reject needs a reason; edit of a live question pulls it back to draft; malformed edit/approve refused', async () => {
    const [d] = (await M.QuestionBank.findAll({ where: { review_status: 'approved', section_name: 'Everyday Mathematics' }, limit: 1 }));
    eq((await api('PATCH', `/admin/bank/${d.id}`, { token: ctx.admin.token, body: { review_status: 'rejected' } })).status, 400);
    eq((await api('PATCH', `/admin/bank/${d.id}`, { token: ctx.admin.token, body: { options: ['A) 1', 'B) 1', 'C) 2', 'D) 3'] } })).status, 400);
    eq((await api('PATCH', `/admin/bank/${d.id}`, { token: ctx.admin.token, body: { correct: 'Z' } })).status, 400);
    const e = await api('PATCH', `/admin/bank/${d.id}`, { token: ctx.admin.token, body: { solution: 'A corrected worked solution that is certainly longer than forty characters.' } });
    eq(e.status, 200); eq(e.json.question.review_status, 'draft'); eq(e.json.question.reviewed_by, null); eq(e.json.question.verifier_ok, false);
    const rj = await api('PATCH', `/admin/bank/${d.id}`, { token: ctx.admin.token, body: { review_status: 'rejected', reject_reason: 'wrong key' } });
    eq(rj.status, 200); eq(rj.json.question.review_status, 'rejected'); eq(rj.json.question.reject_reason, 'wrong key');
    // a row that bypassed the build job and is malformed can never be approved
    const bad = await M.QuestionBank.create({ series_id: 'sof_imo', class_level: 7, variant: 'level1', section_name: 'Logical Reasoning', question: 'Malformed row inserted by hand, no solution', options: ['A) 1', 'B) 2'], correct: 'A', content_hash: 'f'.repeat(64) });
    const ap = await approve(bad); eq(ap.status, 400); assert.ok(/Cannot approve/.test(ap.json.error));
    eq((await M.QuestionBank.findByPk(bad.id)).review_status, 'draft');
  });

  await check('B31 daily cap still applies: free cap is 3, student 1 has taken 3, the 4th /start is 429 and writes nothing', async () => {
    eq(await counter(ctx.s1.id, 'papers'), 3);
    const s = await schedule(ctx.s1); const before = await M.GeneratedExam.count();
    const r = await start(ctx.s1, s.json.scheduled_exam.id);
    eq(r.status, 429); eq(r.json.reason, 'daily_cap');
    eq(await M.GeneratedExam.count(), before);
    ctx.sched5 = s.json.scheduled_exam.id;
  });
  await check('B32 an olympiad build in flight cannot be duplicated (identical concurrent build -> 409)', async () => {
    const body = { series_id: 'sof_imo', class_level: 7, section_name: 'Achievers Section', topic: 'concurrent twin', count: 20 };
    const [x, y] = await Promise.all([api('POST', '/admin/bank/build', { token: ctx.admin.token, body }), api('POST', '/admin/bank/build', { token: ctx.admin.token, body })]);
    const codes = [x.status, y.status].sort();
    console.log('        concurrent twins ->', codes.join(', '));
    assert.deepStrictEqual(codes, [202, 409]);
    const jobId = (x.status === 202 ? x : y).json.job_id;
    for (let i = 0; i < 100; i++) { if ((await api('GET', `/admin/bank/jobs/${jobId}`, { token: ctx.admin.token })).json.job.status !== 'running') break; await new Promise(r => setTimeout(r, 100)); }
  });
  await check('B33 the whole of phase B made no student-path LLM call: every call in the log came from a build', async () => {
    const builds = await counter('global', 'bank_builds');
    const calls = llmCalls();
    assert.ok(calls.every(c => c.kind === 'generate' || c.kind === 'verify'), 'only build calls');
    eq(await counter('global', 'ai_requests'), calls.length, 'global counter == calls made');
    console.log(`        ${calls.length} LLM calls total across ${builds} builds; 0 from student requests`);
  });
  await stopServer();

  // ═══ PHASE C: flag OFF again — the kill switch ═════════════════════════════
  console.log('\n── Phase C: olympiad_enabled = false again ──');
  await M.AppSetting.upsert({ key: 'olympiad_enabled', value: 'false' });
  await startServer();
  await check('C1 kill switch: /start on an existing olympiad exam is "Unknown exam category"; list hides it; spec 404', async () => {
    eq((await start(ctx.s1, ctx.sched5)).status, 400);   // a NEW paper (none generated yet) is refused
    const list = await api('GET', '/exams/scheduled', { token: ctx.s1.token });
    assert.ok(!list.json.exams.some(e => e.exam_category_id === 'sof_imo'));
    const dash = await api('GET', '/user/dashboard', { token: ctx.s1.token });
    eq(dash.json.olympiad_enabled, false); assert.ok(!dash.json.scheduled_exams.some(e => e.exam_category_id === 'sof_imo'));
    eq((await api('GET', '/exams/olympiad/spec?series_id=sof_imo&class_level=7', { token: ctx.s1.token })).status, 404);
    eq((await schedule(ctx.s1)).status, 400);
  });
  await check('C1b flag off: RESUMING an in-progress attempt on an existing paper still works (it is paid for); a NEW start is refused', async () => {
    const callsBefore = llmCount(), papersBefore = await counter(ctx.s1.id, 'papers');
    const r = await start(ctx.s1, ctx.sched2);
    eq(r.status, 200, JSON.stringify(r.json)); eq(r.json.attempt_id, ctx.attempt2);
    assert.ok(!('correct' in r.json.exam_data.sections[0].questions[0]), 'resume still hides the key');
    eq(await M.GeneratedExam.count({ where: { scheduled_exam_id: ctx.sched2 } }), 1);
    eq(llmCount(), callsBefore); eq(await counter(ctx.s1.id, 'papers'), papersBefore, 'no extra daily unit');
    const fresh = await M.ScheduledExam.create({ user_id: ctx.s1.id, exam_category_id: 'sof_imo', class_level: 7, paper_variant: 'level1', num_questions: 50, scheduled_at: new Date() });
    const n = await start(ctx.s1, fresh.id); eq(n.status, 400); eq(n.json.error, 'Unknown exam category');
    eq(await M.GeneratedExam.count({ where: { scheduled_exam_id: fresh.id } }), 0);
  });
  await check('C2 results of a finished attempt still open, and reporting a bad question still works with the flag off', async () => {
    eq((await api('GET', `/exams/attempts/${ctx.attempt1}/results`, { token: ctx.s1.token })).status, 200);
    const q = bankIdsOf(first).flat().find(id => !ctx.s1Flagged.has(id));
    eq((await api('POST', `/exams/attempts/${ctx.attempt1}/flag`, { token: ctx.s1.token, body: { bank_id: q, reason: 'typo' } })).status, 201);
  });
  await check('C3 at most 3 flags per attempt: the 4th is 429 flag_cap and writes nothing', async () => {
    eq(await M.QuestionFlag.count({ where: { attempt_id: ctx.attempt1 } }), 3);
    const q = bankIdsOf(first).flat().find(id => !ctx.s1Flagged.has(id) && id !== bankIdsOf(first).flat().find(x => !ctx.s1Flagged.has(x)));
    const r = await api('POST', `/exams/attempts/${ctx.attempt1}/flag`, { token: ctx.s1.token, body: { bank_id: q, reason: 'typo' } });
    eq(r.status, 429); eq(r.json.reason, 'flag_cap'); eq(await M.QuestionFlag.count({ where: { attempt_id: ctx.attempt1 } }), 3);
  });
  await stopServer();

  console.log(`\n${passed} passed, ${failed} failed`);
  await M.sequelize.close().catch(() => {});
  try { fs.rmSync(scratch, { recursive: true, force: true }); } catch { console.log(`(scratch left at ${scratch})`); }
  process.exit(failed ? 1 : 0);
})().catch(async (e) => { console.error('E2E CRASHED:', e); console.error(serverOut.slice(-3000)); await stopServer(); process.exit(2); });
