// School Olympiad: the admin side of the question bank (draft generation, review,
// flags) and the student side (spec, flag). Design: docs/olympiad-design.md.
//
// Admin routes are NOT behind olympiad_enabled — the bank has to be built and
// reviewed before the flag is ever switched on. Student routes are.
//
// The rule: AI only ever writes DRAFTS. Approving one (PATCH /admin/bank/:id) is a
// human act and the only thing that makes a question servable.
const { Op, fn } = require('sequelize');
const { body, query, param, validationResult } = require('express-validator');
const { auth, adminAuth } = require('../middleware/auth');
const { bankBuildLimiter, bankAdminLimiter, olympiadSpecLimiter, flagLimiter } = require('../middleware/limiters');
const { QuestionBank, QuestionFlag, ExamAttempt, GeneratedExam } = require('../models');
const { reserve, release, usage, nextReset } = require('../utils/quota');
const { generateOlympiadDrafts, verifyAnswers, hasVerifier } = require('../utils/ai');
const { olympiadEnabled } = require('../utils/settings');
const { audit } = require('../utils/audit');
const { SERIES, patternFor, validateQuestion, contentHash, bankAvailability } = require('../utils/olympiad');

const adminRouter = require('express').Router();
const studentRouter = require('express').Router();

// First failing rule as { error }, like the rest of the API. Returns true if it answered.
const invalid = (req, res) => { const e = validationResult(req); if (e.isEmpty()) return false; res.status(400).json({ error: e.array()[0].msg }); return true; };
const fail = (res, tag) => (err) => (console.error(`[olympiad/${tag}]`, err), res.status(500).json({ error: 'Something went wrong' }));

// ── Hard caps on one batch-generation call ────────────────────────────────────
const CHUNK = 10;                                                       // questions per provider call
const BUILD_MAX = Math.min(Number(process.env.OLYMPIAD_BUILD_MAX) || 20, 40);   // questions per build, absolute ceiling 40
const BUILD_DAILY_CAP = Number(process.env.OLYMPIAD_BUILD_DAILY_CAP) || 10;     // builds per day, all admins
// Same ceiling the student path uses (routes/exams.js reads the same env var), so a bank
// build and student generation draw down ONE provider budget.
const GLOBAL_DAILY_AI = Number(process.env.GLOBAL_DAILY_AI) || 400;
// OLYMPIAD_AUTO_APPROVE=true: a draft that passed ALL the automatic gates (structure, no duplicate, and the independent second model
// answering the same key: `verify`) is stored as approved instead of waiting for a human. Never applies to allow_unverified builds.
// The safety net is the student flag (OLYMPIAD_FLAG_SUSPEND_AT auto-suspends) and the reviewer screen, which still lists everything.
const AUTO_APPROVE = /^(1|true|yes)$/i.test(process.env.OLYMPIAD_AUTO_APPROVE || '');
const FLAG_SUSPEND_AT = Number(process.env.OLYMPIAD_FLAG_SUSPEND_AT) || 2;
const FLAGS_PER_ATTEMPT = 3;      // a student reporting more than this from one paper is not reporting, it is sweeping

const inflight = new Set();     // identical builds already running (per process; the app is one instance)
const jobs = new Map();         // job_id -> status, newest 50, lost on restart (admin tool)
const newJob = () => { const id = require('crypto').randomUUID(); jobs.set(id, { id, status: 'running', started_at: new Date().toISOString() }); for (const k of jobs.keys()) { if (jobs.size <= 50) break; jobs.delete(k); } return jobs.get(id); };

// ── POST /admin/bank/build ────────────────────────────────────────────────────
// Generates DRAFTS for one (series, class, variant, section, topic). 202 + job id; poll
// GET /admin/bank/jobs/:id. Gates 1-3 of design §10 run before anything is inserted.
adminRouter.post('/bank/build', adminAuth, bankBuildLimiter, [
  body('series_id').isString().isIn(Object.keys(SERIES)).withMessage('Unknown series'),
  body('class_level').not().isArray().bail().isInt({ min: 1, max: 12 }).withMessage('class_level must be 1-12').toInt(),
  body('variant').optional().isString().matches(/^[a-z0-9_]{1,30}$/).withMessage('Bad variant'),
  body('section_name').isString().trim().isLength({ min: 1, max: 80 }).withMessage('section_name required'),
  body('topic').isString().trim().isLength({ min: 3, max: 120 }).matches(/^[\p{L}\p{N} ,.'&()/+:-]+$/u).withMessage('topic must be 3-120 plain characters'),
  body('count').not().isArray().bail().isInt({ min: 1, max: BUILD_MAX }).withMessage(`count must be 1-${BUILD_MAX}`).toInt(),
  body('allow_unverified').optional().isBoolean({ strict: true }).withMessage('allow_unverified must be true or false'),
], async (req, res) => {
  if (invalid(req, res)) return;
  const reserved = [];
  let unlock = () => {};
  try {
    const { series_id, class_level, section_name, topic, count } = req.body;
    const variant = req.body.variant || 'level1';
    const pattern = patternFor(series_id, class_level, variant);
    if (!pattern) return res.status(400).json({ error: `${series_id} does not serve class ${class_level} (${variant})` });
    if (!pattern.sections.some(s => s.name === section_name)) return res.status(400).json({ error: `Unknown section. One of: ${pattern.sections.map(s => s.name).join(', ')}` });
    if (!process.env.GEMINI_API_KEY && !process.env.ANTHROPIC_API_KEY) return res.status(503).json({ error: 'No AI provider key configured', reason: 'no_provider' });

    // Gate 3 "should never be cut for cost" (design §10): without both providers there is
    // nothing independent to verify with, so refuse unless the admin says so explicitly.
    const verify = req.body.allow_unverified !== true;     // anything but a literal true keeps verification on
    if (verify && !hasVerifier()) return res.status(503).json({ error: 'Cross-model verification needs both GEMINI_API_KEY and ANTHROPIC_API_KEY. Pass allow_unverified:true to build drafts without it.', reason: 'verifier_unavailable' });

    const key = [series_id, class_level, variant, section_name, topic.toLowerCase()].join('|');
    // Taken in the same synchronous step as the check: reserve() below awaits, so locking after
    // it would let two simultaneous identical builds both get past this line.
    if (inflight.has(key)) return res.status(409).json({ error: 'An identical build is already running', reason: 'build_in_flight' });
    inflight.add(key);
    unlock = () => inflight.delete(key);

    // Quota: one build against the daily build cap, and every provider call against the
    // GLOBAL ceiling that student generation also draws from. Reserved up front for the
    // worst case (a generation + a verification per chunk); the unused part is released.
    const chunks = Math.ceil(count / CHUNK);
    const planned = chunks * (verify ? 2 : 1);
    const b = await reserve({ scope: 'global', metric: 'bank_builds', cap: BUILD_DAILY_CAP });
    if (!b.ok) { unlock(); return res.status(429).json({ error: `Daily bank-build cap (${BUILD_DAILY_CAP}) reached`, reason: 'build_cap', retry_at: nextReset() }); }
    reserved.push({ scope: 'global', metric: 'bank_builds', day: b.day });
    const g = await reserve({ scope: 'global', metric: 'ai_requests', cap: GLOBAL_DAILY_AI, amount: planned });
    if (!g.ok) { unlock(); await release(reserved[0]); return res.status(503).json({ error: 'Provider budget for today is used up', reason: 'global_ceiling', retry_at: nextReset() }); }

    const job = newJob();
    await audit(req, { action: 'bank.build', target_type: 'bank_build', target_id: job.id, before: {}, after: { series_id, class_level, variant, section_name, topic, count, verify } });   // best effort, never throws
    res.status(202).json({ job_id: job.id, planned_provider_calls: planned });

    // ── from here on the response is sent; the job reports through GET /bank/jobs/:id ──
    const out = { requested: count, generated: 0, inserted: 0, verified: 0, auto_approved: 0, calls: 0, rejected: { structural: 0, self_check: 0, duplicate: 0, verifier: 0 }, samples: [], errors: [], unverified: !verify };
    const reject = (kind, why) => { out.rejected[kind]++; if (out.samples.length < 10) out.samples.push(`${kind}: ${why}`); };
    try {
      const secDef = pattern.section_defs.find(s => s.name === section_name);
      for (let left = count; left > 0; left -= CHUNK) {
        const n = Math.min(CHUNK, left);
        let draft;
        try { out.calls++; draft = await generateOlympiadDrafts({ pattern, section: section_name, topic, count: n }); } catch (e) { out.errors.push(`generation: ${e.message}`); continue; }
        out.generated += Math.min(draft.questions.length, n);

        // Gate 1 (structural) and Gate 2 (the model's own re-solve must agree)
        const seen = new Set(), survivors = [];
        for (const raw of draft.questions.slice(0, n)) {
          const v = validateQuestion(raw);
          if (!v.q) { reject('structural', v.reason); continue; }
          if (String(raw.answer_check || '').trim().toUpperCase().charAt(0) !== v.q.correct) { reject('self_check', 'answer_check disagrees with correct'); continue; }
          if (v.q.question.toLowerCase() === String(draft.exemplar).toLowerCase()) { reject('structural', 'copied the prompt exemplar'); continue; }
          const hash = contentHash(v.q.question);
          if (seen.has(hash)) { reject('duplicate', 'repeated within the batch'); continue; }
          seen.add(hash); survivors.push({ ...v.q, hash });
        }
        const existing = survivors.length ? await QuestionBank.findAll({ where: { content_hash: { [Op.in]: survivors.map(s => s.hash) } }, attributes: ['content_hash'], raw: true }) : [];
        const dup = new Set(existing.map(e => e.content_hash));
        const fresh = survivors.filter(s => (dup.has(s.hash) ? (reject('duplicate', 'already in the bank'), false) : true));

        // Gate 3: independent provider answers cold. Disagreement or no answer = reject.
        let keep = fresh;
        if (verify && fresh.length) {
          let answers;
          try { out.calls++; answers = await verifyAnswers(fresh, draft.provider); } catch (e) {
            out.errors.push(`verifier: ${e.message}`); out.status_note = 'verifier failed; nothing from the affected chunk was inserted';
            continue;   // never insert unverified drafts when verification was asked for
          }
          keep = fresh.filter((s, i) => (answers[i] === s.correct ? true : (reject('verifier', `verifier answered ${answers[i] || 'nothing'}, key says ${s.correct}`), false)));
        }

        if (keep.length) {
          const rows = keep.map(s => ({
            series_id, class_level, variant, section_name, language: 'en', q_type: 'MCQ', topic: s.topic || topic,
            question: s.question, options: s.options, correct: s.correct, solution: s.solution,
            marks: secDef.marking.correct, negative: secDef.marking.wrong,        // from the section, never from the model
            ...(AUTO_APPROVE && verify ? { review_status: 'approved', reviewed_at: new Date() } : { review_status: 'draft' }),
            source_model: String(draft.model).slice(0, 50), verifier_ok: verify, content_hash: s.hash,
          }));
          await QuestionBank.bulkCreate(rows, { ignoreDuplicates: true });
          // bulkCreate's return length is the rows ATTEMPTED (ignoreDuplicates hides skipped ones), so count what is stored.
          const stored = await QuestionBank.count({ where: { content_hash: { [Op.in]: keep.map(k => k.hash) } } });
          out.inserted += stored; if (verify) out.verified += stored; if (AUTO_APPROVE && verify) out.auto_approved += stored;
        }
      }
      jobs.set(job.id, { ...job, status: 'done', finished_at: new Date().toISOString(), result: out });
    } catch (e) {
      console.error('[olympiad/build]', e);
      jobs.set(job.id, { ...job, status: 'failed', finished_at: new Date().toISOString(), error: 'Build crashed; see server log', result: out });
    } finally {
      inflight.delete(key);
      // Give back provider calls that were reserved but never made.
      const unused = planned - out.calls;
      if (unused > 0) await release({ scope: 'global', metric: 'ai_requests', amount: unused, day: g.day }).catch(() => {});
      console.log(`[bank] build ${series_id}/c${class_level}/${section_name}/"${topic}" by ${req.user.id}: ${JSON.stringify({ ...out, samples: undefined })}`);
    }
  } catch (err) {
    unlock();
    for (const r of reserved) await release(r).catch(() => {});
    if (!res.headersSent) fail(res, 'build')(err); else console.error('[olympiad/build]', err);
  }
});

adminRouter.get('/bank/jobs/:id', adminAuth, bankAdminLimiter, async (req, res) => {
  const job = jobs.get(req.params.id);
  if (!job) return res.status(404).json({ error: 'No such job (jobs are kept in memory and lost on restart)' });
  res.json({ job });
});

// ── GET /admin/bank/budget — what a build run may still spend today ──────────
// Read-only. The admin screen plans a multi-class run from this (and says how many days it needs) instead of discovering the cap
// by being refused. `used` is what the counters say right now; they reset at 06:00 IST like every other daily quota.
const FALLBACK_DAILY_PAISE = Number(process.env.FALLBACK_DAILY_PAISE ?? 5000);
adminRouter.get('/bank/budget', adminAuth, bankAdminLimiter, async (req, res) => {
  try {
    const [builds, ai, paise] = await Promise.all([usage({ scope: 'global', metric: 'bank_builds' }), usage({ scope: 'global', metric: 'ai_requests' }), usage({ scope: 'global', metric: 'fallback_paise' })]);
    res.json({
      builds: { cap: BUILD_DAILY_CAP, used: builds, remaining: Math.max(0, BUILD_DAILY_CAP - builds) },
      max_per_build: BUILD_MAX, chunk: CHUNK,
      ai_requests: { cap: GLOBAL_DAILY_AI, used: ai }, claude_paise: { cap: FALLBACK_DAILY_PAISE, used: paise },
      auto_approve: AUTO_APPROVE, build_rate_per_minute: Number(process.env.BANK_BUILD_RATE_LIMIT_MAX) || 3,
      resets_at: nextReset(),
    });
  } catch (err) { fail(res, 'budget')(err); }
});

// ── GET /admin/bank — the review queue ────────────────────────────────────────
// Drafts first by default, oldest first. Carries the key and solution: this is the
// reviewer's screen and is admin-only.
adminRouter.get('/bank', adminAuth, bankAdminLimiter, [
  query('series_id').optional().isString().matches(/^[a-z0-9_]{1,30}$/),
  query('class_level').optional().not().isArray().bail().isInt({ min: 1, max: 12 }).toInt(),
  query('section_name').optional().isString().isLength({ max: 80 }),
  query('review_status').optional().isString().isIn(['draft', 'approved', 'rejected', 'suspended', 'all']),
  query('page').optional().not().isArray().bail().isInt({ min: 1, max: 10000 }).toInt(),
  query('limit').optional().not().isArray().bail().isInt({ min: 1, max: 50 }).toInt(),
], async (req, res) => {
  if (invalid(req, res)) return;
  try {
    const { series_id, class_level, section_name, review_status = 'draft', page = 1, limit = 20 } = req.query;
    const where = {};
    if (series_id) where.series_id = series_id;
    if (class_level) where.class_level = class_level;
    if (section_name) where.section_name = section_name;
    if (review_status !== 'all') where.review_status = review_status;
    const r = await QuestionBank.findAndCountAll({ where, order: [['created_at', 'ASC'], ['id', 'ASC']], limit, offset: (page - 1) * limit });
    res.json({ questions: r.rows, total: r.count, page, limit });
  } catch (err) { fail(res, 'list')(err); }
});

// ── GET /admin/bank/coverage — how close is a bank to assembling a paper ──────
adminRouter.get('/bank/coverage', adminAuth, bankAdminLimiter, [
  query('series_id').isString().isIn(Object.keys(SERIES)), query('class_level').not().isArray().bail().isInt({ min: 1, max: 12 }).toInt(),
  query('variant').optional().isString().matches(/^[a-z0-9_]{1,30}$/),
], async (req, res) => {
  if (invalid(req, res)) return;
  try {
    const p = patternFor(req.query.series_id, req.query.class_level, req.query.variant || 'level1');
    if (!p) return res.status(400).json({ error: 'Series does not serve that class' });
    const rows = await QuestionBank.findAll({ attributes: ['section_name', 'review_status', [fn('COUNT', '*'), 'n']], where: { series_id: p.series_id, class_level: p.class_level, variant: p.variant, language: 'en' }, group: ['section_name', 'review_status'], raw: true });
    const sections = p.sections.map(s => { const by = {}; rows.filter(r => r.section_name === s.name).forEach(r => { by[r.review_status] = Number(r.n); }); return { name: s.name, required: s.count, approved: by.approved || 0, draft: by.draft || 0, rejected: by.rejected || 0, suspended: by.suspended || 0 }; });
    res.json({ series_id: p.series_id, class_level: p.class_level, variant: p.variant, sections, availability: await bankAvailability(p) });
  } catch (err) { fail(res, 'coverage')(err); }
});

// ── PATCH /admin/bank/:id — approve / reject / suspend / edit ─────────────────
const EDITABLE = ['question', 'options', 'correct', 'solution', 'topic'];
adminRouter.patch('/bank/:id', adminAuth, bankAdminLimiter, [
  param('id').isString().isUUID().withMessage('Bad id'),
  body('review_status').optional().isString().isIn(['draft', 'approved', 'rejected', 'suspended']).withMessage('Bad review_status'),
  body('reject_reason').optional({ nullable: true }).isString().trim().isLength({ max: 255 }),
  body('question').optional().isString().isLength({ max: 1500 }),
  body('options').optional().isArray({ min: 4, max: 4 }),
  body('correct').optional().isString().isLength({ max: 1 }),
  body('solution').optional().isString().isLength({ max: 4000 }),
  body('topic').optional({ nullable: true }).isString().isLength({ max: 120 }),
], async (req, res) => {
  if (invalid(req, res)) return;
  try {
    const row = await QuestionBank.findByPk(req.params.id);
    if (!row) return res.status(404).json({ error: 'Not found' });
    const status = req.body.review_status;
    const patch = {};

    // A content edit is re-validated like a fresh draft, and what was verified is no longer what is stored.
    const edited = EDITABLE.filter(k => req.body[k] !== undefined);
    if (edited.length) {
      const v = validateQuestion({ question: row.question, options: row.options, correct: row.correct, solution: row.solution, topic: row.topic, ...Object.fromEntries(edited.map(k => [k, req.body[k]])) });
      if (!v.q) return res.status(400).json({ error: `Edit rejected: ${v.reason}` });
      Object.assign(patch, v.q, { content_hash: contentHash(v.q.question), verifier_ok: false });
      if (patch.content_hash !== row.content_hash && await QuestionBank.findOne({ where: { content_hash: patch.content_hash }, attributes: ['id'] })) return res.status(409).json({ error: 'Another bank question already has this text' });
    }

    if (status === 'approved') {
      // Approval re-checks the stored content, so a row that bypassed the build job (a SQL
      // insert, an old edit) still cannot be approved malformed.
      const cur = { question: row.question, options: row.options, correct: row.correct, solution: row.solution, topic: row.topic, ...patch };
      const v = validateQuestion(cur);
      if (!v.q) return res.status(400).json({ error: `Cannot approve: ${v.reason}` });
      const p = patternFor(row.series_id, row.class_level, row.variant);
      if (!p || !p.sections.some(s => s.name === row.section_name)) return res.status(400).json({ error: 'Cannot approve: this series/class/section is not in the current paper pattern' });
      // A question that was suspended on flags comes back only once a human has dealt with them.
      if (row.review_status === 'suspended' && await QuestionFlag.count({ where: { bank_question_id: row.id, status: 'open' } })) return res.status(409).json({ error: 'Resolve the open flags on this question first (PATCH /admin/flags/:id)', reason: 'open_flags' });
      Object.assign(patch, { review_status: 'approved', reviewed_by: req.user.id, reviewed_at: new Date(), reject_reason: null });
    } else if (status === 'rejected') {
      const why = (req.body.reject_reason || '').trim();
      if (!why) return res.status(400).json({ error: 'reject_reason is required to reject' });
      Object.assign(patch, { review_status: 'rejected', reviewed_by: req.user.id, reviewed_at: new Date(), reject_reason: why });
    } else if (status === 'suspended' || status === 'draft') {
      Object.assign(patch, { review_status: status, reviewed_by: req.user.id, reviewed_at: new Date() });
    } else if (edited.length && row.review_status === 'approved') {
      // Editing a live question without re-approving it in the same call pulls it
      // out of circulation: what a human approved is no longer what is stored.
      Object.assign(patch, { review_status: 'draft', reviewed_by: null, reviewed_at: null });
    }
    if (!Object.keys(patch).length) return res.status(400).json({ error: 'Nothing to change' });

    const before = row.get({ clone: true });
    await row.update(patch);
    await audit(req, { action: status !== undefined ? 'bank.review' : 'bank.edit', target_type: 'bank_question', target_id: row.id, before, after: row.get({ clone: true }), reason: status === 'rejected' ? patch.reject_reason : undefined });
    console.log(`[bank] ${patch.review_status || 'edited'} ${row.id} by ${req.user.id}`);
    res.json({ question: row });
  } catch (err) { fail(res, 'patch')(err); }
});

// ── Flags ─────────────────────────────────────────────────────────────────────
adminRouter.get('/flags', adminAuth, bankAdminLimiter, [
  query('status').optional().isString().isIn(['open', 'upheld', 'dismissed', 'all']),
  query('bank_question_id').optional().isString().isUUID(),
  query('page').optional().not().isArray().bail().isInt({ min: 1, max: 10000 }).toInt(), query('limit').optional().not().isArray().bail().isInt({ min: 1, max: 50 }).toInt(),
], async (req, res) => {
  if (invalid(req, res)) return;
  try {
    const { status = 'open', bank_question_id, page = 1, limit = 20 } = req.query;
    const where = {};
    if (status !== 'all') where.status = status;
    if (bank_question_id) where.bank_question_id = bank_question_id;
    const r = await QuestionFlag.findAndCountAll({ where, order: [['created_at', 'ASC']], limit, offset: (page - 1) * limit });
    const qs = await QuestionBank.findAll({ where: { id: { [Op.in]: [...new Set(r.rows.map(f => f.bank_question_id))] } } });
    const byId = new Map(qs.map(q => [q.id, q]));
    // user_id only — the reviewer needs the question, not the reporter's identity.
    res.json({ flags: r.rows.map(f => ({ ...f.toJSON(), question: byId.get(f.bank_question_id) || null })), total: r.count, page, limit });
  } catch (err) { fail(res, 'flags')(err); }
});

// A flag counts toward auto-suspend only if the flagger ANSWERED that question in the flagged attempt.
// Anyone can still record a flag (the reviewer sees all of them), but a skipped question is not evidence
// and two throwaway accounts must not be able to pull a live question out of circulation.
const answeredBank = (answers, bankId) => { let a = answers; if (typeof a === 'string') { try { a = JSON.parse(a); } catch { a = null; } } return Array.isArray(a) && a.some(x => x && x.bankId === bankId && x.answered === true); };
const countingFlags = async (bankId) => {
  const fl = await QuestionFlag.findAll({ where: { bank_question_id: bankId, status: 'open', attempt_id: { [Op.ne]: null } }, attributes: ['attempt_id'], raw: true });
  if (!fl.length) return 0;
  const ats = await ExamAttempt.findAll({ where: { id: { [Op.in]: fl.map(f => f.attempt_id) } }, attributes: ['id', 'answers'] });
  return ats.filter(a => answeredBank(a.answers, bankId)).length;
};

// Recount the COUNTING open flags (question_bank.flag_count means exactly that) and, if the question has
// reached the threshold while live, suspend it.
const settleFlags = async (bankId) => {
  const open = await countingFlags(bankId);
  await QuestionBank.update({ flag_count: open }, { where: { id: bankId } });
  // Conditional UPDATE: only an approved row can be suspended, and two concurrent flags cannot both win it twice.
  if (open >= FLAG_SUSPEND_AT) { const [n] = await QuestionBank.update({ review_status: 'suspended' }, { where: { id: bankId, review_status: 'approved' } }); if (n) console.log(`[bank] auto-suspended ${bankId} at ${open} open flags`); }
  return open;
};

adminRouter.patch('/flags/:id', adminAuth, bankAdminLimiter, [
  param('id').isString().isUUID(), body('status').isString().isIn(['upheld', 'dismissed']).withMessage('status must be upheld or dismissed'),
], async (req, res) => {
  if (invalid(req, res)) return;
  try {
    const flag = await QuestionFlag.findByPk(req.params.id);
    if (!flag) return res.status(404).json({ error: 'Not found' });
    const bq = await QuestionBank.findByPk(flag.bank_question_id, { attributes: ['id', 'review_status'] });
    const before = { status: flag.status, question_review_status: bq && bq.review_status };
    await flag.update({ status: req.body.status });
    // Upholding means the question really is bad: take it out of circulation now.
    if (req.body.status === 'upheld') await QuestionBank.update({ review_status: 'suspended' }, { where: { id: flag.bank_question_id, review_status: 'approved' } });
    await QuestionBank.update({ flag_count: await countingFlags(flag.bank_question_id) }, { where: { id: flag.bank_question_id } });
    const bqAfter = await QuestionBank.findByPk(flag.bank_question_id, { attributes: ['id', 'review_status'] }).catch(() => null);   // audit-only read: must not turn a committed change into a 500
    await audit(req, { action: 'flag.resolve', target_type: 'flag', target_id: flag.id, before, after: { status: flag.status, question_review_status: bqAfter && bqAfter.review_status } });
    console.log(`[bank] flag ${flag.id} ${req.body.status} by ${req.user.id}`);
    res.json({ flag });
  } catch (err) { fail(res, 'flag-patch')(err); }
});

// ═══ STUDENT SIDE ═════════════════════════════════════════════════════════════

// ── GET /exams/olympiad/spec ──────────────────────────────────────────────────
// The single source of the picker's pattern line and of whether Start may be offered
// (design §6.2). While olympiad_enabled is off this does not exist.
studentRouter.get('/olympiad/spec', auth, olympiadSpecLimiter, [
  query('series_id').isString().isIn(Object.keys(SERIES)).withMessage('Unknown series'),     // own keys only: 'constructor' / '__proto__' must 400
  query('class_level').not().isArray().bail().isInt({ min: 1, max: 12 }).withMessage('class_level must be 1-12').toInt(),
  query('variant').optional().isString().matches(/^[a-z0-9_]{1,30}$/).withMessage('Unknown variant'),
], async (req, res) => {
  try {
    if (!(await olympiadEnabled())) return res.status(404).json({ error: 'Not found' });
    if (invalid(req, res)) return;
    const { series_id, class_level } = req.query;
    const variant = req.query.variant || 'level1';
    const series = SERIES[series_id];
    if (!series) return res.status(400).json({ error: 'Unknown series' });
    if (!series.variants.some(v => v.id === variant)) return res.status(400).json({ error: 'Unknown variant' });
    const p = patternFor(series_id, class_level, variant);
    if (!p) return res.status(400).json({ error: `${series_id} does not serve class ${class_level}` });
    const a = await bankAvailability(p);
    res.json({
      series_id, class_level: p.class_level, variant, name: p.name, sections: p.sections,
      total_questions: p.total_questions, total_marks: p.total_marks, duration_minutes: p.duration_minutes,
      availability: { status: a.status, approved_questions: a.approved_questions, required: a.required },
    });
  } catch (err) { fail(res, 'spec')(err); }
});

// ── POST /exams/attempts/:id/flag ─────────────────────────────────────────────
// Deliberately NOT behind olympiad_enabled: when the flag is flipped off because a bank
// went bad, students looking at their results must still be able to say so.
studentRouter.post('/attempts/:id/flag', auth, flagLimiter, [
  param('id').isString().isUUID().withMessage('Bad attempt id'),
  body('bank_id').isString().isUUID().withMessage('bank_id must be a question id'),
  body('reason').isString().isIn(['wrong_answer', 'ambiguous', 'typo', 'off_syllabus', 'other']).withMessage('Unknown reason'),
  body('note').optional({ nullable: true }).isString().isLength({ max: 500 }).withMessage('note is at most 500 characters'),
], async (req, res) => {
  if (invalid(req, res)) return;
  try {
    const attempt = await ExamAttempt.findOne({ where: { id: req.params.id, user_id: req.user.id } });
    if (!attempt) return res.status(404).json({ error: 'Attempt not found' });
    // A flag before submit is an answer-key probe: it would confirm or deny what the key says.
    if (attempt.status !== 'submitted') return res.status(403).json({ error: 'Finish the exam before reporting a question' });
    const generated = await GeneratedExam.findByPk(attempt.generated_exam_id);
    let data = generated && generated.exam_data;
    if (typeof data === 'string') { try { data = JSON.parse(data); } catch { data = null; } }
    const inPaper = ((data && data.sections) || []).some(s => (s.questions || []).some(q => q.bank_id === req.body.bank_id));
    if (!inPaper) return res.status(400).json({ error: 'That question is not part of this attempt' });

    if (await QuestionFlag.findOne({ where: { bank_question_id: req.body.bank_id, user_id: req.user.id }, attributes: ['id'] })) return res.status(409).json({ error: 'Already flagged' });
    if (await QuestionFlag.count({ where: { attempt_id: attempt.id } }) >= FLAGS_PER_ATTEMPT) return res.status(429).json({ error: `You can report at most ${FLAGS_PER_ATTEMPT} questions per attempt`, reason: 'flag_cap' });
    try {
      await QuestionFlag.create({ bank_question_id: req.body.bank_id, user_id: req.user.id, attempt_id: attempt.id, reason: req.body.reason, note: (req.body.note || '').trim() || null });
    } catch (e) {
      if (e.name === 'SequelizeUniqueConstraintError') return res.status(409).json({ error: 'Already flagged' });   // two taps racing the check above
      throw e;
    }
    await settleFlags(req.body.bank_id);
    res.status(201).json({ flagged: true });
  } catch (err) { fail(res, 'flag')(err); }
});

module.exports = { adminRouter, studentRouter, settleFlags, inflight, jobs };
