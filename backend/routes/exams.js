const router = require('express').Router();
const { auth } = require('../middleware/auth');
const { sequelize, User, ExamCategory, ScheduledExam, GeneratedExam, ExamAttempt, QuestionBank } = require('../models');
const { body, param, validationResult } = require('express-validator');
const { olympiadEnabled } = require('../utils/settings');
const { SERIES, patternFor, categoryEntries, seriesAvailability, assembleFromBank, NotEnoughQuestions } = require('../utils/olympiad');
const { withTimeout } = require('../utils/withTimeout');
const { generateExamPaper, translateToHindi, analyzePerformance, getAIDifficulty, chunkCalls, MAX_PARALLEL_CHUNKS } = require('../utils/ai');
const { notify } = require('../utils/notify');
const { notifyExamReady, when: istWhen } = require('../utils/notifyJobs');
const { Op } = require('sequelize');
const { reserve, release, nextReset } = require('../utils/quota');
const { startLimiter, beginLimiter } = require('../middleware/limiters');
const { paidActive, freeTestsExpired, paymentsLive } = require('./payments');
const { packExpired, packLive } = require('../utils/packTests');
const { rawScoreOf, attachRaw } = require('../utils/rawScore');

// Paper size: one size for everyone. PAPER_QUESTIONS_CAP caps every non-olympiad paper at that many questions; UNSET (or empty, or not a number) means
// 15, the test-paper size, because a real-size paper costs several times as much (see DEPLOYMENT.md): real size has to be asked for with an explicit
// PAPER_QUESTIONS_CAP=0, which means "no cap, the exam's REAL size from config/examCatalogue.js". Read on every call, so a restart is all it takes.
const DEFAULT_PAPER_CAP = 15;
const paperCap = () => { const raw = process.env.PAPER_QUESTIONS_CAP; if (raw === undefined || String(raw).trim() === '') return DEFAULT_PAPER_CAP; const n = Math.floor(Number(raw)); return Number.isFinite(n) && n >= 0 ? n : DEFAULT_PAPER_CAP; };
const capped = (n) => (paperCap() ? Math.min(paperCap(), n) : n);
const paperSizeFor = (config) => capped(totalQuestions(config));

// Every generation chunk is one provider request, and the free tier is roughly
// 500/day. 400 leaves headroom, because that figure is third-party and
// unverified. At the ceiling generation stops; nothing else does.
const GLOBAL_DAILY_AI = Number(process.env.GLOBAL_DAILY_AI) || 400;

// A paper being built holds its scheduled row at status 'generating' (see /:id/start). A claim older than START_CLAIM_MS is a crashed
// server's, not a live request, and a retry may take it over.
//
// INVARIANT: START_CLAIM_MS > the longest generation timeout, with margin. If a live request could outlast the claim, a retry would take
// the row over, build a second paper and charge a second credit. Generation used to be cut at 150s inside a 5 min claim; real-size papers
// are 12-23 provider calls, 5 at a time, so the timeout now scales with the call count (generationTimeoutMs) up to GENERATION_TIMEOUT_MAX_MS,
// and the claim window is 10 min (utils/sweeps.js releases a stuck row at the same 10 min, after the claim has already lapsed).
const START_CLAIM_MS = 10 * 60 * 1000;
const GENERATION_TIMEOUT_MAX_MS = 8 * 60 * 1000;
// Wave estimate, NOT measured against a real provider: calls run MAX_PARALLEL_CHUNKS at a time, a wave is allowed 75s (a 15-question chunk is
// ~30s, and each chunk may retry once), plus 45s for stitching/cache. Never below the old 150s. (Adaptive adds nothing: its level is a plain average, no provider call.)
const generationTimeoutMs = (calls) => Math.min(GENERATION_TIMEOUT_MAX_MS, Math.max(150 * 1000, 45 * 1000 + Math.ceil(calls / MAX_PARALLEL_CHUNKS) * 75 * 1000));

const FREE_EXPIRED_MSG = 'Your free tests expired. Pick a pack to continue.';
// A pack's tests are valid for the pack's period only (payments.js packExpired). 403 + reason, like the free expiry, so the client can tell it from 402 "none left".
const PACK_EXPIRED_MSG = 'Your pack has expired, so its remaining tests ended. Pick a pack to continue.';
const packExpiredBody = { error: PACK_EXPIRED_MSG, reason: 'pack_expired' };
// Free accounts (no active paid plan) take Easy papers only; Medium, Hard and Adaptive need a pack. Olympiad bank papers are exempt: their
// difficulty is a property of the series, not a choice. 403 so the client can tell it from "no tests left" (402).
const EASY_ONLY_MSG = 'Free accounts can take Easy papers. Pick a pack to unlock Medium, Hard and Adaptive.';
const needsPack = (user, difficulty) => !paidActive(user) && difficulty !== 'Easy';

// Tukka Meter: how sure the student says they were, per answered question. p = Pakka (sure), h = 50-50, g = Tukka (guess). Optional, self-reported,
// and it never touches scoring. While in progress it lives in the answers column as `__conf`; submit copies it onto each scored row as `conf`.
const CONF = new Set(['p', 'h', 'g']);
// Only real question keys that have an answer (a tag on an unanswered question means nothing), only the three values, so the result is never bigger
// than the answers it rides on.
const cleanConf = (raw, answered) => {
  const out = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const [k, v] of Object.entries(raw)) if (/^\d+-\d+$/.test(k) && answered[k] && CONF.has(v)) out[k] = v;
  return out;
};
const storedConf = (attempt) => { const raw = attempt.answers; return raw && !Array.isArray(raw) && typeof raw === 'object' ? raw.__conf : undefined; };

// Autosaved progress, unpacked. The raw answer map shares the `answers` column with three bookkeeping keys. There is no resume: a test that
// was left is finished from this (finishAttempt with saved: true), never handed back to the student.
const savedProgress = (attempt) => {
  const raw = attempt.answers;
  if (!raw || Array.isArray(raw) || typeof raw !== 'object') return { answers: {}, marked: {}, confidence: {}, time_left_seconds: null };
  const { __marked, __time_left, __conf, ...answers } = raw;
  return { answers, marked: __marked || {}, confidence: __conf || {}, time_left_seconds: __time_left ?? null };
};

// The paper as the candidate is allowed to see it. The stored exam_data carries
// the answer and the worked solution for every question; sending those to the
// browser at start time put the whole key in the network tab before the first
// question was read, which made the rest of the anti-cheat decoration. Scoring
// happens server-side, so nothing needs them until the results screen.
//
// Allow-listed rather than deny-listed. The first version stripped `correct`
// and `solution` and shipped `solution_hi` — the Hindi worked solution, which
// names the right option — straight through on any paper generated with
// language: 'hi'. A field added to the generator later would leak the same way.
const CANDIDATE_FIELDS = ['id', 'type', 'question', 'question_hi', 'options', 'options_hi', 'topic', 'difficulty', 'marks', 'negative'];

// What the instructions screen needs before the paper is delivered: title, totals, section names and each question's marks. No question text, options or topic.
const outlineOf = (examData, olympiad) => ({
  olympiad: !!olympiad, exam_title: examData.exam_title, total_marks: examData.total_marks, duration_minutes: examData.duration_minutes,
  sections: (examData.sections || []).map(sec => ({ name: sec.name, questions: (sec.questions || []).map(q => ({ marks: q.marks, negative: q.negative })) })),
});

const forCandidate = (examData) => ({
  ...examData,
  sections: (examData.sections || []).map(section => ({
    ...section,
    questions: (section.questions || []).map(q =>
      Object.fromEntries(CANDIDATE_FIELDS.filter(k => k in q).map(k => [k, q[k]]))),
  })),
});

// The catalogue (config/examCatalogue.js) is the one list of exams: pattern, group and caveat. Same shape the
// inline EXAM_CONFIGS had, so /start, /schedule and the paper builder read it unchanged.
const { GROUPS, EXAMS: EXAM_CONFIGS, LEGACY_IDS, scaleSections, totalQuestions } = require('../config/examCatalogue');

// Which catalogue exams the app offers. A new exam needs its exam_categories row (rankings and mentors read that
// table), and prod runs DB_SYNC=none, so the rows exist only once the founder has run
// docs/migrations/2026-10-exam-catalogue.sql. Code deployed before that SQL must not 500 on /schedule, so:
//   - a row exists and is active        -> offered (is_active = 0 hides it; that is the kill switch, legacy ids included)
//   - no row, a new catalogue exam      -> not offered
//   - no row, one of the legacy eleven  -> offered (they worked before there was any such check)
// A failed read fails OPEN: the last list that loaded, else the legacy eleven, so the picker is never empty.
// is_active is a nullable column with DEFAULT 1 (models/index.js), so NULL means "never switched off" and counts as active;
// anything else is active only if it is true / 1. 60s cache (10s after a failure).
let listed = { at: 0, ttl: 0, ids: null };
const listedIds = async () => {
  if (listed.ids && Date.now() - listed.at < listed.ttl) return listed.ids;
  try {
    const rows = await ExamCategory.findAll({ attributes: ['id', 'is_active'], raw: true });
    const byId = new Map(rows.map(r => [r.id, r]));
    const active = (r) => r.is_active === null || r.is_active === undefined || r.is_active === true || Number(r.is_active) === 1;
    listed = { at: Date.now(), ttl: 60 * 1000, ids: new Set(Object.keys(EXAM_CONFIGS).filter(id => (byId.has(id) ? active(byId.get(id)) : LEGACY_IDS.includes(id)))) };
  } catch (err) {
    console.error('[exams] exam_categories read failed, keeping the last list (else legacy exams):', err.message);
    listed = { at: Date.now(), ttl: 10 * 1000, ids: listed.ids || new Set(LEGACY_IDS) };
  }
  return listed.ids;
};

// ── GET CATEGORIES ────────────────────────────────────────────────────────────
// Field names here must match what the UI reads (total_questions /
// duration_minutes / marking_scheme) — a mismatch renders blank cards.
// `group` is a GROUPS id; `groups` is the ordered headings (only groups that have a listed exam). `caveat` is the
// honest limitation of the mock or null; `verified` is 'official' | 'secondary'.
router.get('/categories', async (req, res) => {
  const ids = await listedIds();
  const competitive = Object.entries(EXAM_CONFIGS).filter(([id]) => ids.has(id)).map(([id, cfg]) => ({
    id,
    name: cfg.name,
    family: 'competitive',
    group: cfg.group,
    sections: cfg.sections,
    total_questions: cfg.sections.reduce((a, s) => a + s.count, 0),
    duration_minutes: cfg.duration,
    // What a generated paper will really have (the real size, or PAPER_QUESTIONS_CAP) and its time, scaled exactly as /start scales it.
    paper_questions: paperSizeFor(cfg),
    paper_duration_minutes: Math.max(10, Math.round(cfg.duration * paperSizeFor(cfg) / totalQuestions(cfg))),
    marking_scheme: cfg.marking,
    caveat: cfg.caveat,
    verified: cfg.verified,
  }));
  const groups = GROUPS.filter(g => competitive.some(c => c.group === g.id));
  // Olympiad series exist only while the flag is on (docs/olympiad-design.md §6.1). Each carries `availability`
  // { <variant>: { <class>: 'ready' | 'building' | 'unavailable' } } so the picker can say which classes have a paper
  // before the student taps one; if that read fails the field is left off and the picker falls back to the spec call.
  const olympiad = (await olympiadEnabled()) ? await Promise.all(categoryEntries().map(async (e) => { try { return { ...e, availability: await seriesAvailability(e.id) }; } catch (err) { console.error('[exams] olympiad availability read failed:', err.message); return e; } })) : [];
  res.json({ categories: [...competitive, ...olympiad], groups });
});

// ── SCHEDULE EXAM ─────────────────────────────────────────────────────────────
router.post('/schedule', auth, [
  body('difficulty').optional({ values: 'null' }).isString().withMessage('Invalid difficulty'),
  body('language').optional({ values: 'null' }).isString().isIn(['en', 'hi']).withMessage('Invalid language'),
  body('exam_category_id').isString().withMessage('Invalid exam category'),
  body('scheduled_at').optional({ values: 'null' }).isString().isISO8601().withMessage('Invalid scheduled_at'),
  body('class_level').optional({ nullable: true }).isInt({ min: 1, max: 12 }).withMessage('class_level must be 1-12'),
  body('paper_variant').optional({ nullable: true }).isString().matches(/^[a-z0-9_]{1,30}$/).withMessage('Bad paper_variant'),
], async (req, res) => {
  try {
    const { exam_category_id, difficulty, num_questions, language, scheduled_at } = req.body;
    const user = req.user;
    const ve = validationResult(req);
    if (!ve.isEmpty()) return res.status(400).json({ error: ve.array()[0].msg });

    if (user.tests_remaining <= 0) {
      return res.status(402).json({ error: 'No tests remaining. Please upgrade your plan.' });
    }
    if (packExpired(user)) return res.status(403).json(packExpiredBody);
    if (freeTestsExpired(user)) return res.status(403).json({ error: FREE_EXPIRED_MSG, reason: 'free_tests_expired' });

    // With olympiad_enabled off, an olympiad series is indistinguishable from a category that does not exist.
    const series = (Object.prototype.hasOwnProperty.call(SERIES, exam_category_id) && (await olympiadEnabled())) ? SERIES[exam_category_id] : null;
    // A catalogue exam is schedulable only once it is listed (its exam_categories row exists), same as /categories shows.
    const config = series ? { name: series.name } : ((await listedIds()).has(exam_category_id) ? EXAM_CONFIGS[exam_category_id] : undefined);
    if (!config) return res.status(400).json({ error: 'Invalid exam category' });

    // Olympiad papers come from the approved question bank (docs/olympiad-design.md §6.3): class and variant are
    // parameters, the paper is the series' real size (exempt from PAPER_QUESTIONS_CAP, since it
    // costs no AI call), and adaptive difficulty / Hindi do not apply.
    let oly = null;
    if (series) {
      if (req.body.class_level === undefined || req.body.class_level === null || req.body.class_level === '') return res.status(400).json({ error: 'class_level is required for olympiad papers' });
      const variant = req.body.paper_variant || 'level1';
      if (!series.variants.some(v => v.id === variant)) return res.status(400).json({ error: 'Unknown paper_variant' });
      if (difficulty === 'AI-Based') return res.status(400).json({ error: 'Adaptive difficulty does not apply to olympiad papers' });
      if (language === 'hi') return res.status(400).json({ error: 'Hindi is not available for olympiad papers yet' });
      const pattern = patternFor(exam_category_id, Number(req.body.class_level), variant);
      if (!pattern) return res.status(400).json({ error: `${exam_category_id} does not serve class ${req.body.class_level}` });
      oly = { class_level: pattern.class_level, paper_variant: variant, num_questions: pattern.total_questions };
    }
    // Server-side, so a hand-built request cannot skip the lock the schedule screen shows. A missing difficulty defaults to Medium below, so it is refused too.
    if (!series && needsPack(user, difficulty || 'Medium')) return res.status(403).json({ error: EASY_ONLY_MSG, reason: 'plan_required' });
    if (!series && difficulty != null && !['Easy', 'Medium', 'Hard', 'AI-Based'].includes(difficulty)) return res.status(400).json({ error: 'Invalid difficulty' }); // after the plan gate, so a free account still hears plan_required

    const scheduledDate = new Date(scheduled_at || Date.now());
    const expiresAt = new Date(scheduledDate.getTime() + 2 * 60 * 60 * 1000); // 2hr grace

    const scheduled = await ScheduledExam.create({
      user_id: user.id,
      exam_category_id,
      // Olympiad difficulty is a property of the series/variant, not a slider: stored as Medium, ignored.
      difficulty: oly ? 'Medium' : (difficulty || 'Medium'),
      class_level: oly ? oly.class_level : null,
      paper_variant: oly ? oly.paper_variant : null,
      // The exam's real size, or PAPER_QUESTIONS_CAP when that is set.
      num_questions: oly ? oly.num_questions : paperSizeFor(config),
      language: language || 'en',
      scheduled_at: scheduledDate,
      expires_at: expiresAt,
      // Derived from scheduledDate, not the raw field. With no scheduled_at
      // the raw value is undefined, new Date(undefined) is Invalid Date, and
      // every comparison against it is false — so a "start now" exam was filed
      // as pending until the 5-minute cron noticed.
      status: scheduledDate <= new Date() ? 'active' : 'pending',
    });

    // If scheduled in future, send reminder notification
    if (scheduledDate > new Date()) {
      await notify({
        user_id: user.id,
        type: 'exam_reminder',
        title: `📅 ${config.name} scheduled`,
        body: `Your ${config.name} mock test is scheduled for ${istWhen(scheduledDate)}`,
        metadata: { scheduled_exam_id: scheduled.id },
      });
    }

    res.status(201).json({ scheduled_exam: scheduled });
  } catch (err) {
    (console.error('[exams]', err), res.status(500).json({ error: 'Something went wrong' }));
  }
});

// ── GET SCHEDULED EXAMS ───────────────────────────────────────────────────────
router.get('/scheduled', auth, async (req, res) => {
  try {
    const where = { user_id: req.user.id, status: { [Op.in]: ['pending', 'active'] } };
    if (!(await olympiadEnabled())) where.exam_category_id = { [Op.notIn]: Object.keys(SERIES) };   // flag off: olympiad does not exist
    const exams = await ScheduledExam.findAll({
      where,
      order: [['scheduled_at', 'ASC']],
    });
    res.json({ exams });
  } catch (err) {
    (console.error('[exams]', err), res.status(500).json({ error: 'Something went wrong' }));
  }
});

// ── DELETE SCHEDULED EXAM ─────────────────────────────────────────────────────
router.delete('/scheduled/:id', auth, async (req, res) => {
  try {
    const exam = await ScheduledExam.findOne({ where: { id: req.params.id, user_id: req.user.id } });
    if (!exam) return res.status(404).json({ error: 'Not found' });
    await exam.destroy();
    res.json({ message: 'Scheduled exam cancelled' });
  } catch (err) {
    (console.error('[exams]', err), res.status(500).json({ error: 'Something went wrong' }));
  }
});

// ── GENERATE & START EXAM ─────────────────────────────────────────────────────
// The limiter is on the ROUTE, not a path pattern mounted in server.js: a mount regex can be sidestepped (/start/, /START, /Exams/...), the route cannot.
router.post('/:id/start', startLimiter, auth, async (req, res) => {
  let reservations = [], restore = null;
  try {
    const user = await User.findByPk(req.user.id);

    const scheduled = await ScheduledExam.findOne({ where: { id: req.params.id, user_id: user.id } });
    if (!scheduled) return res.status(404).json({ error: 'Scheduled exam not found' });
    if (scheduled.status === 'completed') return res.status(400).json({ error: 'Exam already completed' });
    if (scheduled.status === 'expired') return res.status(400).json({ error: 'Exam has expired' });

    // One start per paper at a time. A retry that arrives while the first request is still building the paper (a 30s+
    // wait on a phone, "Try again" after a timeout, Home's Start on a paper that is still being made) used to find no
    // paper yet, generate a second one, and take a second test credit. The claim is a conditional UPDATE to
    // status 'generating', so exactly one request wins; a claim older than START_CLAIM_MS belongs to a crashed server.
    // `restore` puts the status back when this request ends without having set a new one (a refusal, a failure).
    // A pure resume (paper built, attempt open) creates and charges nothing, so it needs no claim and is never made to wait.
    // A paper with an attempt in progress is already paid for, so it resumes even with no credits left; anything else needs one.
    const genWhere = () => ({ where: { scheduled_exam_id: scheduled.id } });
    const openCount = (g) => (g ? ExamAttempt.count({ where: { user_id: user.id, generated_exam_id: g.id, status: 'in_progress' } }) : 0);
    // Check if already generated
    let generated = await GeneratedExam.findOne(genWhere());
    let paidFor = await openCount(generated);
    if (!paidFor) {
      const [claimed] = await ScheduledExam.update({ status: 'generating' }, { where: { id: scheduled.id, [Op.or]: [{ status: { [Op.in]: ['pending', 'active'] } }, { status: 'generating', updated_at: { [Op.lt]: new Date(Date.now() - START_CLAIM_MS) } }] } });
      if (!claimed) return res.status(409).json({ error: 'This test is already being prepared. Give it a minute, then try again.', reason: 'already_starting' });
      restore = scheduled.status === 'generating' ? 'active' : scheduled.status;
      // The request that held the claim before us may have finished since the read above.
      generated = await GeneratedExam.findOne(genWhere());
      paidFor = await openCount(generated);
    }
    if (!paidFor && user.tests_remaining <= 0) return res.status(402).json({ error: 'No tests remaining' });
    // Checked before anything is generated, so an expired free account costs no AI call. A paper already in progress (paidFor) still resumes.
    if (!paidFor && packExpired(user)) return res.status(403).json(packExpiredBody);
    if (!paidFor && freeTestsExpired(user)) return res.status(403).json({ error: FREE_EXPIRED_MSG, reason: 'free_tests_expired' });

    // Quota applies to GENERATION only. Resuming an exam already paid for, or
    // reopening one whose paper exists, must never be refused — the student has
    // already spent the credit and may be mid-attempt.
    // Olympiad papers are assembled from the approved question bank and never reach generateExamPaper.
    // With the flag off this is the kill switch for NEW papers only (checked in the !generated branch
    // below): a paper that already exists is paid for, so a student mid-attempt can still resume it.
    const series = Object.prototype.hasOwnProperty.call(SERIES, scheduled.exam_category_id) ? SERIES[scheduled.exam_category_id] : null;
    const config = series ? null : (Object.prototype.hasOwnProperty.call(EXAM_CONFIGS, scheduled.exam_category_id) ? EXAM_CONFIGS[scheduled.exam_category_id] : null);
    // Deliberately NOT checked against listedIds(): hiding an exam (is_active = 0) stops new schedules, but a paper already
    // scheduled keeps working, and a paper already generated must always resume, even if its id were ever removed from the
    // catalogue, so the config is only required when there is a paper to build.
    if (!series && !config && !generated) return res.status(400).json({ error: 'Unknown exam category' });
    // An old row or a manual edit can carry num_questions of 0 / NULL; scaling to 0 would build an empty paper and still charge a
    // test credit, so fall back to the exam's paper size before anything is reserved. PAPER_QUESTIONS_CAP also bounds a row scheduled
    // before it was set. Unused for olympiad (the bank paper has its own size).
    const paperSize = capped(scheduled.num_questions >= 1 ? scheduled.num_questions : (config ? totalQuestions(config) : 0));
    // A free account's Easy-only rule also holds for a row scheduled earlier (or by hand). A paper already in progress still resumes.
    // Not a refusal for a paper that has not been built: a row scheduled before this rule (Medium, Hard, Adaptive) must not dead-end the student, so it is
    // clamped to Easy IN MEMORY here and persisted only where the paper is actually generated (below), so a start that is refused later (unverified email,
    // ceiling, ...) never rewrites the row. A paper that ALREADY exists was built at the old level: it cannot be recorded as Easy, and rebuilding it would be a
    // second paid generation, so a free account is refused for that one (403 plan_required) and it stays as it was. (/schedule refuses non-Easy outright.)
    if (!paidFor && !series && needsPack(user, scheduled.difficulty)) {
      if (generated) return res.status(403).json({ error: EASY_ONLY_MSG, reason: 'plan_required' });
      scheduled.difficulty = 'Easy';
    }

    let assembled = null;
    if (!generated) {
      if (series && !(await olympiadEnabled())) return res.status(400).json({ error: 'Unknown exam category' });
      // Generation is the only thing in this product that costs real money per
      // request, and /auth/register hands out a working token before the email
      // is verified. Without this, a script can register throwaway accounts and
      // drain the whole day's provider budget — which is the job the test_mode
      // allow-list was quietly doing before these quotas replaced it. Everything
      // else, including resuming a paper already generated, stays open.
      if (!user.is_verified) {
        return res.status(403).json({
          error: 'Please verify your email first. We sent a code to your inbox.',
          reason: 'email_unverified',
        });
      }

      // Olympiad: build the paper first. It is a pure DB read, so a bank that is too thin costs
      // the student nothing — no daily-cap unit is taken for a paper they never get — and there is
      // NO fallback: not enough APPROVED questions is a 409, never a live-generation top-up.
      if (series) {
        const pattern = patternFor(scheduled.exam_category_id, scheduled.class_level, scheduled.paper_variant || 'level1');
        if (!pattern) return res.status(400).json({ error: 'Unknown exam category' });
        try {
          assembled = await assembleFromBank({ pattern, userId: user.id, seed: scheduled.id });
        } catch (e) {
          if (e instanceof NotEnoughQuestions) return res.status(409).json({ error: `Class ${pattern.class_level} papers are being prepared. Not available yet.`, reason: 'bank_not_ready', class_level: pattern.class_level });
          throw e;
        }
      }

      // There is no per-user daily cap: a student may use every test they have in one day. What stops one account draining the shared
      // budget is the test balance itself, the per-minute aiLimiter, and the global ceiling below. The one thing the old cap also covered
      // is a credit being charged only AFTER generation, so many papers started at once on a single credit would each be generated
      // (real money) and all but one refused at the charge. So: at most one paper more than the credits left may be in flight (strict > so two
      // starts racing on the last credit are not both refused: one is charged, the other gets the 402 as before).
      if (!series) {
        const building = await ScheduledExam.count({ where: { user_id: user.id, status: 'generating', id: { [Op.ne]: scheduled.id }, updated_at: { [Op.gte]: new Date(Date.now() - START_CLAIM_MS) } } });
        if (building > user.tests_remaining) return res.status(409).json({ error: 'Another of your tests is still being prepared. Give it a minute, then try again.', reason: 'already_starting' });
      }

      // One unit per PROVIDER CALL, not one per paper. generateExamPaper issues
      // a call per chunk (ceil(count / AI_CHUNK_SIZE) per section of the SCALED paper, so a
      // 25-question single-section exam is 2, not 1). An AI-Based paper adds none: its level is
      // a plain average of recent scores (getAIDifficulty), not a provider call. Reserving 1 here
      // undercounted by 3-5x, so the free tier would be exhausted around reservation 130 and a
      // ceiling of 400 would never once trip.
      //
      // Olympiad makes no AI call, so it must NOT draw on the global ceiling — it would eat the
      // budget live generation needs, for a paper that costs nothing.
      if (!series) {
        const aiCalls = chunkCalls(scaleSections(config.sections, paperSize));
        const global = await reserve({ scope: 'global', metric: 'ai_requests', cap: GLOBAL_DAILY_AI, amount: aiCalls });
        if (!global.ok) {
          return res.status(503).json({
            error: 'Many students are taking tests right now. Please try again in a little while.',
            reason: 'global_ceiling',
            retry_at: nextReset(),
          });
        }
        reservations.push({ scope: 'global', metric: 'ai_requests', amount: aiCalls, day: global.day });
      }
    }

    // Olympiad: write the assembled paper. Frozen from here on — the existing findOne guard above means a
    // retry reuses this row, and answers are keyed "<section>-<question>" so it must never be re-assembled.
    if (!generated && series) {
      // A concurrent start for this exam may have created the paper while we were assembling.
      generated = await GeneratedExam.findOne({ where: { scheduled_exam_id: scheduled.id } });
      if (generated) {
        for (const r of reservations) await release(r).catch(() => {});
      } else {
        const paper = assembled.exam_data;
        generated = await GeneratedExam.create({
          scheduled_exam_id: scheduled.id,
          exam_data: paper,
          total_marks: paper.total_marks,
          total_questions: paper.sections.reduce((s, sec) => s + sec.questions.length, 0),
          source: 'bank',
        });
        await scheduled.update({ generated_at: new Date() }); restore = 'active';   // the claim is held until the attempt exists and is charged (released in finally)
        await QuestionBank.increment('times_served', { by: 1, where: { id: assembled.bank_ids } }).catch(() => {});
      }
      reservations = [];
    }

    // !series is the whole guarantee: nothing olympiad can ever reach generateExamPaper.
    if (!generated && !series) {
      // Adaptive: the last five SUBMITTED percentages (a DB read; an abandoned attempt is 0% and would drag the level down). getAIDifficulty is a plain average, no provider call.
      const adaptive = scheduled.difficulty === 'AI-Based';
      const recentPct = adaptive
        ? (await ExamAttempt.findAll({ where: { user_id: user.id, exam_category_id: scheduled.exam_category_id, status: 'submitted' }, order: [['created_at', 'DESC']], limit: 5, attributes: ['percentage'] })).map(a => a.percentage)
        : [];

      // Weak topics, from finished papers only. `answers` holds the scored array
      // after submit but a raw answer map while an attempt is still open, so an
      // unfinished attempt here used to throw and 500 every later start in this
      // category — permanently, since it fails before anything is written.
      const allAttempts = await ExamAttempt.findAll({
        where: { user_id: user.id, exam_category_id: scheduled.exam_category_id, status: 'submitted' },
        attributes: ['answers'], limit: 10,
      });
      const weakTopics = [];
      allAttempts.forEach(attempt => {
        const scored = Array.isArray(attempt.answers) ? attempt.answers : [];
        scored.filter(a => !a.isCorrect && a.answered).forEach(a => {
          if (a.topic && !weakTopics.includes(a.topic)) weakTopics.push(a.topic);
        });
      });

      // Adjust sections for mini/half tests
      const totalDefault = config.sections.reduce((a, s) => a + s.count, 0);
      const sections = scaleSections(config.sections, paperSize);

      await scheduled.update({ status: 'generating', difficulty: scheduled.difficulty });   // persists the Easy clamp, only now that a paper is really being built

      // From here a provider call may be (or has been) made, and it is billed whether or not this request lives to see the answer: a timeout drops
      // the RESULT, not the call (it cannot be cancelled), and a retry will generate again. So the global AI reservation is no longer refundable:
      // clearing `reservations` is what stops the catch below from releasing it. It is released only when a start fails BEFORE this point
      // (a refusal, a bank that is not ready, a DB error), when no provider call was ever started.
      reservations = [];
      const examData = await withTimeout((async () => {
        const difficulty = adaptive ? await getAIDifficulty(recentPct) : scheduled.difficulty;
        return generateExamPaper({
          examName: config.name,
          sections,
          difficulty,
          markingScheme: config.marking,
          weakTopics: weakTopics.slice(0, 5),
          language: scheduled.language,
        });
      })(), generationTimeoutMs(chunkCalls(sections)), 'paper generation timed out');

      const totalQ = examData.sections.reduce((s, sec) => s + sec.questions.length, 0);
      const totalMarks = examData.total_marks;

      // Override AI-returned duration — scale it proportionally to actual question count
      examData.duration_minutes = Math.max(10, Math.round(config.duration * (totalQ / totalDefault)));

      // Another request may have stored a paper while this one was generating: use it, never build a second one.
      generated = (await GeneratedExam.findOne(genWhere())) || await GeneratedExam.create({
        scheduled_exam_id: scheduled.id,
        exam_data: examData,
        total_marks: totalMarks,
        total_questions: totalQ,
      });

      await scheduled.update({ generated_at: new Date() }); restore = 'active';   // the claim is held until the attempt exists and is charged (released in finally)

      // The paper is committed, so the AI calls really did happen. Anything that
      // throws from here on must NOT refund them: the retry finds `generated`
      // already present, skips the whole reserve block, and the student would
      // get a full paper for nothing.
      reservations = [];

      // Paper ready: the generating screen tells the student they can leave while this runs (~30s),
      // so this is what brings them back. Runs before the attempt row below exists; never throws.
      await notifyExamReady({ user_id: user.id, scheduled_exam_id: scheduled.id, exam_name: config.name, usedNote: paymentsLive() });
    }

    // Resume rather than restart. A double-click, or a retry after a slow
    // response, used to create a second attempt and charge a second test while
    // abandoning the first one as in_progress forever.
    let attempt = await ExamAttempt.findOne({
      where: { user_id: user.id, generated_exam_id: generated.id, status: 'in_progress' },
      order: [['created_at', 'DESC']],
    });

    // No resume. An attempt that autosave has touched belongs to a session that was left: it is finished with the answers saved so far
    // (the app does the same on its next cold start, POST /active/abandon). One touched in the last minute may be live on another
    // device, so it is not closed from under that student. An attempt autosave never touched is this same request retried (double tap).
    if (attempt && await closedGate(attempt, Number(generated.exam_data.duration_minutes) * 60, res)) return;

    if (!attempt) {
      // Already sat and submitted, with the scheduled row left behind (the "mark completed" step after a submit did not land,
      // or the row is older than that step). Starting it again would charge a second credit for a paper already taken.
      const sat = await ExamAttempt.findOne({ where: { user_id: user.id, generated_exam_id: generated.id, status: 'submitted' }, attributes: ['id'], order: [['submitted_at', 'DESC']] });
      if (sat) {
        await ScheduledExam.update({ status: 'completed' }, { where: { id: scheduled.id } });
        return res.status(400).json({ error: 'Exam already completed', attempt_id: sat.id });
      }

      attempt = await ExamAttempt.create({
        user_id: user.id,
        generated_exam_id: generated.id,
        exam_category_id: scheduled.exam_category_id,
        exam_name: generated.exam_data.exam_title,
        difficulty: scheduled.difficulty,
        class_level: scheduled.class_level,
        paper_variant: scheduled.paper_variant,
        started_at: new Date(),
        // exam_data holds the exact total; the GeneratedExam column is an INTEGER and rounds NDA's x.5
        max_score: generated.exam_data?.total_marks ?? generated.total_marks,
        total_questions: generated.total_questions,
        status: 'in_progress',
      });

      // The credit is taken AFTER the attempt exists, and only if one is really there. The order used to be charge first,
      // create second: an attempt that failed to write cost a credit, and the retry (no attempt yet) charged again. The
      // conditional UPDATE is the lock: two different papers started together with one credit left cannot both pass the
      // read at the top. If the charge fails the attempt is withdrawn, so the student is never out a credit for nothing.
      let charged = 0;
      try {
        // Same conditional UPDATE, one more predicate: an unpaid account whose free window closed during generation is not charged either.
        // (A purchase NULLs free_tests_expire_at, so paying mid-start still passes.)
        const live = !paymentsLive() || paidActive(user) ? {} : { [Op.or]: [{ free_tests_expire_at: null }, { free_tests_expire_at: { [Op.gt]: new Date() } }] };
        // And one more, for a pack: its tests end with plan_expiry (payments.js packExpired). Folded into the SAME statement as the decrement, from the
        // row's own columns (not from `user`, loaded before generation), so a pack that ends mid-generation, or two starts racing on the last credit
        // of an ended pack, cannot spend a dead test: the WHERE matches nothing, `charged` is 0, and the attempt is withdrawn below.
        [charged] = await User.update({ tests_remaining: sequelize.literal('tests_remaining - 1'), total_tests: sequelize.literal('COALESCE(total_tests, 0) + 1') }, { where: { [Op.and]: [{ id: user.id, tests_remaining: { [Op.gt]: 0 } }, live, packLive()] } });
      } catch (e) { await attempt.destroy().catch(() => {}); throw e; }
      if (!charged) {
        await attempt.destroy();
        const fresh = await User.findByPk(user.id, { attributes: ['id', 'plan_type', 'plan_expiry', 'tests_remaining', 'free_tests_expire_at'] });
        if (fresh && fresh.tests_remaining > 0 && packExpired(fresh)) return res.status(403).json(packExpiredBody);
        return fresh && fresh.tests_remaining > 0 && freeTestsExpired(fresh) ? res.status(403).json({ error: FREE_EXPIRED_MSG, reason: 'free_tests_expired' }) : res.status(402).json({ error: 'No tests remaining' });
      }
    }

    const dur = Number(generated.exam_data.duration_minutes) * 60;
    // defer_paper (new clients, the generating call): attempt meta only. No questions leave the server and the clock does not start;
    // POST /attempts/:id/begin delivers the paper when the student presses Start Test. Without the flag (old clients) this hands the paper over but does not start the clock (see below).
    if (req.body && req.body.defer_paper === true) {
      return res.json({ attempt_id: attempt.id, scheduled_exam_id: scheduled.id, deferred: true, outline: outlineOf(generated.exam_data, generated.source === 'bank'), started_at: attempt.started_at, duration_minutes: generated.exam_data.duration_minutes, time_left_seconds: dur > 0 ? timeLeftSeconds(attempt, dur) : null });   // full duration while the clock has not started; not authoritative, begin returns the real one
    }
    // Plain /start (old clients) does NOT start the clock: an installed APK calls it when the paper is generated, long before the student presses
    // Start Test. Its clock starts at its first autosave (/progress), which the old room sends within 15 s of mounting. /begin and /translate stamp it too.
    res.json({
      attempt_id: attempt.id,
      scheduled_exam_id: scheduled.id,   // which Scheduled row this test is, so Home can offer Return to test on that row only
      exam_data: forCandidate(generated.exam_data),
      started_at: attempt.started_at,
      duration_minutes: generated.exam_data.duration_minutes,
      time_left_seconds: timeLeftSeconds(attempt, dur),   // from the server's opened_at once it exists: a second /start never restarts the clock; before that, the full duration
    });
  } catch (err) {
    console.error('[exams/start]', err);
    // Generation failed, so the quota it reserved was never actually spent.
    // Without this a provider outage would quietly cost the student their
    // paper for the day.
    for (const r of reservations) await release(r).catch(() => {});
    res.status(500).json({ error: 'Could not start the exam' });
  } finally {
    // Hand the row back so a retry is not told to wait for a request that is over. Only if still 'generating':
    // a paper that was built set 'active' itself, and a completed row must stay completed.
    if (restore) await ScheduledExam.update({ status: restore }, { where: { id: req.params.id, status: 'generating' } }).catch(() => {});
  }
});

// ── BEGIN: DELIVER THE PAPER AND START THE CLOCK ──────────────────────────────
// For clients that sent defer_paper to /start. The paper (same shape /start returns) is handed out here, when the student presses Start Test,
// and opened_at is stamped once. Idempotent: a second call returns the paper again with the time left on the EXISTING clock, never a new one.
// Past the deadline it finishes the attempt like /start. Owner only (someone else's id is a 404).
router.post('/attempts/:id/begin', beginLimiter, auth, [param('id').isUUID()], async (req, res) => {
  if (!validationResult(req).isEmpty()) return res.status(400).json({ error: 'Invalid attempt id' });
  try {
    const attempt = await ExamAttempt.findOne({ where: { id: req.params.id, user_id: req.user.id } });
    if (!attempt) return res.status(404).json({ error: 'Attempt not found' });
    if (attempt.status !== 'in_progress') return res.status(400).json({ error: 'Exam already completed', attempt_id: attempt.id });
    const generated = await GeneratedExam.findByPk(attempt.generated_exam_id);
    if (!generated) return res.status(404).json({ error: 'Exam not found' });
    const examData = typeof generated.exam_data === 'string' ? JSON.parse(generated.exam_data) : generated.exam_data;
    const dur = Number(examData.duration_minutes) * 60;
    if (await closedGate(attempt, dur, res)) return;
    await openClock(attempt);
    const scheduled = await ScheduledExam.findOne({ where: { id: generated.scheduled_exam_id, user_id: req.user.id }, attributes: ['id'] });
    res.json({
      attempt_id: attempt.id,
      scheduled_exam_id: scheduled ? scheduled.id : generated.scheduled_exam_id,
      exam_data: forCandidate(examData),
      started_at: attempt.started_at,
      duration_minutes: examData.duration_minutes,
      time_left_seconds: timeLeftSeconds(attempt, dur),
    });
  } catch (err) {
    console.error('[exams/begin]', err);
    res.status(500).json({ error: 'Could not open the exam' });
  }
});

// ── AUTOSAVE PROGRESS ─────────────────────────────────────────────────────────
// The exam UI kept answers only in router state, so a refresh, an Android back
// gesture, or the OS killing a backgrounded WebView lost the lot — and the test
// credit was already spent. Cheap enough to call every few seconds: one indexed
// lookup and one JSON write, no scoring.
router.patch('/attempts/:id/progress', auth, async (req, res) => {
  try {
    const { answers, marked, confidence, time_left_seconds, tab_switches } = req.body;
    if (!answers || typeof answers !== 'object' || Array.isArray(answers)) {
      return res.status(400).json({ error: 'answers must be an object' });
    }

    const attempt = await ExamAttempt.findOne({ where: { id: req.params.id, user_id: req.user.id } });
    if (!attempt) return res.status(404).json({ error: 'Attempt not found' });
    if (attempt.status === 'submitted') return res.status(400).json({ error: 'Already submitted' });
    // An autosave from an attempt whose paper was never recorded as delivered (an old or odd client): the clock starts now, so it always exists once answers do.
    await openClock(attempt);
    // Past the deadline nothing more is saved: the last autosave before it is what gets scored.
    if (pastDeadline(attempt, await durationSeconds(attempt.generated_exam_id))) return res.status(400).json({ error: 'The time for this exam is over', reason: 'time_over' });

    // Only real question keys, and never more than the paper has. Without this
    // one account could push a multi-megabyte blob of junk keys into the JSON
    // column on every call — cheap storage and request-unit burn on a free DB.
    const clean = {};
    for (const [k, v] of Object.entries(answers)) {
      if (/^\d+-\d+$/.test(k) && typeof v === 'string' && v.length <= 8) clean[k] = v;
    }
    if (Object.keys(clean).length > (attempt.total_questions || 0)) {
      return res.status(400).json({ error: 'Too many answers for this paper' });
    }
    // A payload that had keys but none of them usable is a malformed client,
    // not an empty answer sheet. Saving it would replace real saved progress
    // with nothing.
    if (Object.keys(answers).length && !Object.keys(clean).length) {
      return res.status(400).json({ error: 'No valid answer keys in the payload' });
    }
    const cleanMarked = {};
    for (const [k, v] of Object.entries(marked || {})) {
      if (/^\d+-\d+$/.test(k) && v === true) cleanMarked[k] = true;
    }

    // A client that sends no `confidence` at all (an old APK) leaves the saved tags alone; one that sends it, even empty, replaces them.
    const conf = cleanConf(confidence === undefined ? storedConf(attempt) : confidence, clean);

    // While in progress this column holds the raw answer map; submit replaces it
    // with the scored array.
    // Conditional write: an autosave that lands after the attempt was closed (a submit or an abandon won) must not overwrite the scored rows.
    // A static update also stamps updated_at on every call, which is what the idle guards read.
    const [saved] = await ExamAttempt.update({
      answers: { ...clean, __marked: cleanMarked, ...(Object.keys(conf).length ? { __conf: conf } : {}), __time_left: time_left_seconds },
      ...(Number.isInteger(tab_switches) ? { tab_switches: Math.max(0, tab_switches) } : {}),
    }, { where: { id: attempt.id, user_id: req.user.id, status: 'in_progress' } });
    if (!saved) {
      // Defensive guard: mysql2 normally reports matched rows (FOUND_ROWS), so 0 means the attempt was closed or deleted since the read above. If a
      // driver setting ever reports CHANGED rows instead, an identical autosave also lands here and must still succeed. Only a closed or gone attempt is an error.
      const now = await ExamAttempt.findOne({ where: { id: attempt.id, user_id: req.user.id }, attributes: ['id', 'status'] });
      if (!now) return res.status(404).json({ error: 'Attempt not found' });
      if (now.status !== 'in_progress') return res.status(400).json({ error: 'Already submitted' });
    }

    res.json({ saved: true });
  } catch (err) {
    console.error('[exams/progress]', err);
    res.status(500).json({ error: 'Could not save progress' });
  }
});

// ── SCORE AND CLOSE ONE ATTEMPT ───────────────────────────────────────────────
// Shared by /submit and /active/abandon so both score, notify and badge identically. opts.saved: use the progress autosave stored (answers,
// confidence, tab switches, time left) instead of a request body. Returns the result, or null if the attempt was no longer in_progress.
// The close is a conditional UPDATE on status 'in_progress': when a real submit and an abandon (or two submits) race, exactly one wins,
// and only the winner notifies, mails and awards badges.
const IDLE_ABANDON_MS = 60 * 1000;
// Autosave has touched it: the student was in the room. A paper never opened (answers still NULL) is NOT a left test.
const hasSavedProgress = (attempt) => !!attempt.answers && typeof attempt.answers === 'object' && !Array.isArray(attempt.answers);
const isIdle = (attempt) => Date.now() - new Date(attempt.updated_at).getTime() >= IDLE_ABANDON_MS;
// The server owns the exam clock. It starts when the question paper is FIRST DELIVERED to a client (opened_at), not when the attempt row is
// created: a paper can be generated and left waiting under Scheduled for hours, and the instructions screen is not exam time. It is stamped once
// (openClock) by /attempts/:id/begin (new clients), /translate, and the first autosave (/progress), which is how the old protocol's clock starts:
// an installed APK calls plain /start at generation, so /start itself stamps nothing. Accepted gap: a scripted client on the plain protocol that
// never autosaves has no deadline. opened_at NULL = never
// delivered = no deadline: it is never closed by pastDeadline or by the abandon sweep's deadline rule.
// Hard deadline = opened_at + the paper's duration + EXAM_GRACE_SECONDS (network latency and clock skew). Past it nothing the client sends
// counts: /progress is refused, /submit scores only what autosave stored, /start, /begin and /active/abandon close the attempt without the idle wait.
const EXAM_GRACE_SECONDS = 90;
const durCache = new Map();   // generated_exam_id -> seconds; a paper's duration never changes once stored
const durationSeconds = async (generatedId) => {
  if (durCache.has(generatedId)) return durCache.get(generatedId);
  const g = await GeneratedExam.findByPk(generatedId, { attributes: ['id', 'exam_data'] });
  const raw = g && g.exam_data, d = typeof raw === 'string' ? JSON.parse(raw) : raw;
  const sec = Math.round(Number(d && d.duration_minutes) * 60);
  const out = Number.isFinite(sec) && sec > 0 ? sec : 0;   // 0: unknown, no deadline is enforced
  if (out) { if (durCache.size > 500) durCache.clear(); durCache.set(generatedId, out); }
  return out;
};
const elapsedSeconds = (attempt) => attempt.opened_at ? Math.max(0, Math.round((Date.now() - new Date(attempt.opened_at).getTime()) / 1000)) : 0;
// Time on the paper for the stored time_taken. A never-clocked attempt (plain protocol, nothing autosaved, e.g. an offline student) has no opened_at; it
// falls back to started_at (the generation time: an upper bound, clamped to the paper length by the callers) rather than recording 0:00. Not used for any deadline.
const workedSeconds = (attempt) => elapsedSeconds(attempt.opened_at ? attempt : { opened_at: attempt.started_at });
const timeLeftSeconds = (attempt, dur) => dur > 0 ? Math.max(0, dur - elapsedSeconds(attempt)) : null;
const pastDeadline = (attempt, dur) => dur > 0 && !!attempt.opened_at && Date.now() > new Date(attempt.opened_at).getTime() + (dur + EXAM_GRACE_SECONDS) * 1000;
// Start the clock, once. Conditional on opened_at IS NULL, so a second delivery (retry, second window) never moves it; if another request won, its
// value is read back. silent: the idle guards read updated_at and a delivery is not an autosave.
const openClock = async (attempt) => {
  if (attempt.opened_at) return;
  const now = new Date();
  const [n] = await ExamAttempt.update({ opened_at: now }, { where: { id: attempt.id, opened_at: null, status: 'in_progress' }, silent: true });
  if (n) { attempt.opened_at = now; return; }
  const cur = await ExamAttempt.findByPk(attempt.id, { attributes: ['id', 'opened_at'] });
  if (cur) attempt.opened_at = cur.opened_at;
};
// The gate every delivery goes through (/start, /begin) before the paper is handed out. Returns true if it already answered.
// Past the deadline: finished here with what autosave stored. Autosaved progress: there is no resume (see savedProgress), so a live other window
// gets 409 and an idle one is finished.
const closedGate = async (attempt, dur, res) => {
  if (pastDeadline(attempt, dur)) {
    await finishAttempt(attempt, { saved: true });
    res.status(400).json({ error: 'Exam already completed', attempt_id: attempt.id });   // attempt_id: the app can open its result
    return true;
  }
  if (hasSavedProgress(attempt)) {
    if (!isIdle(attempt)) { res.status(409).json({ error: 'This test is open in another window or was just left. Open it there, or wait a minute and it will be submitted with your saved answers.', reason: 'attempt_open' }); return true; }
    await finishAttempt(attempt, { saved: true });
    res.status(400).json({ error: 'Exam already completed', attempt_id: attempt.id });
    return true;
  }
  return false;
};
const finishAttempt = async (attempt, opts) => {
  const generated = await GeneratedExam.findByPk(attempt.generated_exam_id);
  const rawExamData = generated.exam_data;
  const examData = typeof rawExamData === 'string' ? JSON.parse(rawExamData) : rawExamData;
  // A submit that arrives after the deadline is scored from the autosave, never from its body (nor its tab count or confidence tags).
  const dur = Number(examData.duration_minutes) * 60;
  const late = !opts.saved && pastDeadline(attempt, dur);
  const saved = opts.saved || late ? savedProgress(attempt) : null;
  const answers = saved ? saved.answers : opts.answers;
  const confidence = saved ? saved.confidence : opts.confidence;
  // time_taken_seconds is server time: since opened_at (the exam clock; started_at if it was never clocked), clamped to the paper's length.
  // The client's number is accepted for compatibility but never read.
  let tabSwitches = opts.tab_switches || 0, timeTaken = dur > 0 ? Math.min(dur, workedSeconds(attempt)) : workedSeconds(attempt);
  if (saved) {
    // Time actually worked: the paper's length less the clock the last autosave saw; else time since the paper was opened, never more than the paper allows. (The autosaved clock is the client's own number: it only sets this display
    // figure, never the score or the deadline.)
    tabSwitches = attempt.tab_switches || 0;
    const left = Number(saved.time_left_seconds), elapsed = workedSeconds(attempt);
    timeTaken = dur > 0 ? (saved.time_left_seconds != null && Number.isFinite(left) ? Math.min(dur, Math.max(0, Math.round(dur - left))) : Math.min(dur, elapsed)) : elapsed;
  }

  // Calculate score
  let score = 0;
  let correct = 0, wrong = 0, skipped = 0;
  const processedAnswers = [];
  // Only a short string is an answer, the same rule /progress applies: an object or a number in the body must not reach the stored row.
  const ans = {};
  for (const [k, v] of Object.entries(answers)) if (/^\d+-\d+$/.test(k) && typeof v === 'string' && v.length <= 8) ans[k] = v;
  // Confidence tags: the ones sent with the submit, else the last autosaved. Metadata beside the score, never an input to it.
  const conf = cleanConf(confidence === undefined ? storedConf(attempt) : confidence, ans);

  examData.sections.forEach((section, si) => {
    section.questions.forEach((q, qi) => {
      const key = `${si}-${qi}`;
      const userAnswer = ans[key];
      const isAnswered = !!userAnswer;
      const isCorrect = isAnswered && userAnswer === q.correct;

      if (isCorrect) { score += q.marks; correct++; }
      else if (isAnswered) { score += (q.negative || 0); wrong++; }
      else skipped++;

      processedAnswers.push({
        questionId: q.id, userAnswer, correctAnswer: q.correct,
        isCorrect, answered: isAnswered, topic: q.topic,
        section: section.name, marks: q.marks,
        bankId: q.bank_id, // olympiad papers only: what flagging and anti-repeat selection key on
        ...(isAnswered && conf[key] ? { conf: conf[key] } : {}),
      });
    });
  });

  // Rounded: -0.83 and -1.33 do not add up exactly in floating point (0.33999999999999986).
  const rawScore = Math.round(score * 100) / 100;
  // score / percentage are STORED floored at 0: rankings (AVG percentage), badges, the dashboard average and the adaptive level read them.
  // The student is told rawScore / rawPercentage (the notification and push, the result screen).
  score = Math.max(0, rawScore);
  const percentage = attempt.max_score > 0 ? Math.round((score / attempt.max_score) * 100) : 0;
  const rawPercentage = attempt.max_score > 0 ? Math.round((rawScore / attempt.max_score) * 100) || 0 : 0;

  const [closed] = await ExamAttempt.update({
    answers: processedAnswers,
    score, percentage,
    answered_questions: correct + wrong,
    correct_count: correct, wrong_count: wrong, skipped_count: skipped,
    submitted_at: new Date(),
    status: 'submitted',
    tab_switches: tabSwitches,
    time_taken_seconds: timeTaken,
  }, { where: { id: attempt.id, status: 'in_progress' } });
  if (!closed) return null;

  // Mark scheduled exam as completed
  const scheduled = await ScheduledExam.findOne({ where: { id: { [Op.ne]: null } }, include: [{ model: GeneratedExam, where: { id: generated.id } }] });
  if (scheduled) await scheduled.update({ status: 'completed' });

  // Notification
  await notify({
    user_id: attempt.user_id,
    type: 'result_ready',
    title: `📊 ${attempt.exam_name} Results Ready`,
    body: `You scored ${rawPercentage}% (${rawScore}/${attempt.max_score}). View your detailed analysis now!`,
    metadata: { attempt_id: attempt.id },
  });

  // Check badges (olympiad practice papers are never ranked, and do not earn badges either)
  if (!Object.prototype.hasOwnProperty.call(SERIES, attempt.exam_category_id)) await checkAndAwardBadges(attempt.user_id, percentage);

  return {
    attempt_id: attempt.id,
    score, raw_score: rawScore, max_score: attempt.max_score, percentage, raw_percentage: rawPercentage,
    correct, wrong, skipped,
    total_questions: attempt.total_questions,
    ...(late ? { late: true } : {}),
  };
};

// ── SUBMIT EXAM ───────────────────────────────────────────────────────────────
router.post('/attempts/:id/submit', auth, async (req, res) => {
  try {
    const { answers, confidence, tab_switches, time_taken_seconds } = req.body;
    // A missing or non-object answers field used to either throw (leaving the
    // attempt stuck in_progress) or, for a string, quietly close a real attempt
    // at zero. Neither is recoverable for the student.
    if (answers === null || answers === undefined || typeof answers !== 'object' || Array.isArray(answers)) {
      return res.status(400).json({ error: 'answers must be an object keyed by "<section>-<question>"' });
    }

    const attempt = await ExamAttempt.findOne({ where: { id: req.params.id, user_id: req.user.id } });
    if (!attempt) return res.status(404).json({ error: 'Attempt not found' });
    if (attempt.status === 'submitted') return res.status(400).json({ error: 'Already submitted' });

    const out = await finishAttempt(attempt, { answers, confidence, tab_switches, time_taken_seconds });
    if (!out) return res.status(400).json({ error: 'Already submitted' });
    res.json(out);
  } catch (err) {
    console.error(err);
    (console.error('[exams]', err), res.status(500).json({ error: 'Something went wrong' }));
  }
});

// ── LEAVING A TEST ENDS IT ────────────────────────────────────────────────────
// There is no resume. The app calls this on its next cold start (before any screen renders): the caller's own left test is finished with
// the answers autosave stored and scored like a normal submit. Two guards, both server-side so no client can skip them:
//   - IDLE: nothing that autosave touched in the last IDLE_ABANDON_MS is closed. The room autosaves every 15s, so a test live in another tab
//     or on another device is never closed by someone's cold start.
//   - With attempt_id (the one this device last opened): that attempt, if idle and its paper was delivered (opened_at) or autosave touched it. Without
//     it: only attempts autosave has touched (hasSavedProgress) that are idle. A paper that was generated but never delivered (Generating says "you can
//     leave, it will wait under Scheduled"; opened_at NULL, no autosave) is never closed here.
//   - DEADLINE: an attempt past opened_at + duration + EXAM_GRACE_SECONDS is closed with no idle wait, even if autosave never touched it. Its
//     clock exists only because the paper was delivered, so this can never close a paper the student has not seen.
// Always the caller's own rows (user_id from the token); someone else's id matches nothing, so it is an indistinguishable no-op.
// Idempotent: nothing to close -> 200 { abandoned: 0 }.
router.post('/active/abandon', auth, [body('attempt_id').optional({ nullable: true }).isUUID()], async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return res.status(400).json({ error: 'Invalid attempt id' });
  try {
    // Never-delivered papers (no opened_at, no autosave) can never be closed here, so they are kept out of the batch where they could fill the limit.
    const where = { user_id: req.user.id, status: 'in_progress', [Op.or]: [{ opened_at: { [Op.ne]: null } }, { answers: { [Op.ne]: null } }] };
    if (req.body.attempt_id) where.id = req.body.attempt_id;
    const open = [];
    for (const a of await ExamAttempt.findAll({ where, order: [['created_at', 'ASC']], limit: 20 })) {
      if (pastDeadline(a, await durationSeconds(a.generated_exam_id)) || (isIdle(a) && (hasSavedProgress(a) || (req.body.attempt_id && a.opened_at)))) open.push(a);
      if (open.length >= 5) break;
    }
    const ids = [];
    for (const attempt of open) if (await finishAttempt(attempt, { saved: true })) ids.push(attempt.id);
    res.json({ abandoned: ids.length, attempt_ids: ids });
  } catch (err) {
    console.error('[exams/abandon]', err);
    res.status(500).json({ error: 'Something went wrong' });
  }
});

// ── GET ATTEMPT RESULTS ───────────────────────────────────────────────────────
router.get('/attempts/:id/results', auth, async (req, res) => {
  try {
    const attempt = await ExamAttempt.findOne({
      where: { id: req.params.id, user_id: req.user.id },
    });
    if (!attempt) return res.status(404).json({ error: 'Not found' });
    // This response carries the full paper including every correct answer and
    // worked solution. Reaching it mid-exam would be the answer key.
    if (attempt.status !== 'submitted') return res.status(409).json({ error: 'Exam is still in progress' });

    const generated = await GeneratedExam.findByPk(attempt.generated_exam_id);

    // No peer data this product can stand behind: analytics keeps its two keys (APKs built 2026-09-24..10-02 read analytics.national_avg
    // directly and would crash without them) but they are always null. It used to average every submitted attempt of the category on each view.
    const attemptJson = attempt.toJSON();
    const parseJson = (v) => { try { return typeof v === 'string' ? JSON.parse(v) : (v || null); } catch { return null; } };
    res.json({
      attempt: {
        ...attemptJson,
        answers: parseJson(attemptJson.answers) || [],
        exam_data: parseJson(generated.exam_data) || { sections: [] },
        raw_score: rawScoreOf(parseJson(generated.exam_data), parseJson(attemptJson.answers)),
      },
      analytics: { national_avg: null, better_than_percent: null },
    });
  } catch (err) {
    (console.error('[exams]', err), res.status(500).json({ error: 'Something went wrong' }));
  }
});

// ── TRANSLATE A PAPER TO HINDI (on demand) ────────────────────────────────────
// Papers are generated in English. The Hindi version is produced the first time
// someone asks for it and stored back on the paper, so it is a one-off cost per
// paper rather than doubling the cost of every generation.
router.post('/attempts/:id/translate', auth, async (req, res) => {
  try {
    const attempt = await ExamAttempt.findOne({ where: { id: req.params.id, user_id: req.user.id } });
    if (!attempt) return res.status(404).json({ error: 'Attempt not found' });

    const generated = await GeneratedExam.findByPk(attempt.generated_exam_id);
    if (!generated) return res.status(404).json({ error: 'Exam not found' });
    // translateToHindi is a paid LLM call; no olympiad request path may reach one (design §7, §13).
    if (generated.source === 'bank') return res.status(400).json({ error: 'Hindi is not available for olympiad papers yet' });

    // Deep-copy before mutating. Sequelize diffs a JSON column by reference, so
    // editing generated.exam_data in place and passing the same object back to
    // update() looked unchanged and was silently never written — which is why
    // every "Show in Hindi" paid for a fresh translation.
    const parseJson = (v) => { try { return typeof v === 'string' ? JSON.parse(v) : (v ? JSON.parse(JSON.stringify(v)) : null); } catch { return null; } };
    const examData = parseJson(generated.exam_data) || { sections: [] };
    const questions = examData.sections.flatMap(s => s.questions || []);
    if (!questions.length) return res.status(400).json({ error: 'Nothing to translate' });

    // The answer key stays hidden until the paper has been submitted, same as
    // at /start — otherwise switching to Hindi mid-exam would hand it over.
    const visible = (data) => attempt.status === 'submitted' ? data : forCandidate(data);
    if (attempt.status === 'in_progress') await openClock(attempt);   // this hands the questions out too: delivery always starts the clock

    // Already done — never pay for the same paper twice
    if (questions.every(q => q.question_hi)) return res.json({ exam_data: visible(examData), cached: true });

    const translated = await translateToHindi(questions.map(q => ({
      id: q.id, question: q.question, options: q.options, solution: q.solution,
    })));

    let applied = 0;
    for (const section of examData.sections) {
      for (const q of section.questions || []) {
        const t = translated[q.id];
        if (!t) continue;
        q.question_hi = t.question_hi;
        q.options_hi = t.options_hi;
        q.solution_hi = t.solution_hi;
        applied++;
      }
    }
    if (!applied) return res.status(502).json({ error: 'Translation returned nothing usable' });

    generated.set('exam_data', examData);
    generated.changed('exam_data', true);
    await generated.save();

    res.json({ exam_data: visible(examData), cached: false, translated: applied });
  } catch (err) {
    console.error('[exams/translate]', err);
    res.status(500).json({ error: 'Could not translate this paper' });
  }
});

// ── AI ANALYSIS FOR ATTEMPT ───────────────────────────────────────────────────
router.post('/attempts/:id/analyze', auth, async (req, res) => {
  try {
    const attempt = await ExamAttempt.findOne({ where: { id: req.params.id, user_id: req.user.id } });
    if (!attempt) return res.status(404).json({ error: 'Not found' });
    if (attempt.status !== 'submitted') return res.status(400).json({ error: 'Finish the exam first' });
    // analyzePerformance is a paid LLM call; like /translate, no olympiad request path may reach one.
    const gen = await GeneratedExam.findByPk(attempt.generated_exam_id, { attributes: ['id', 'source'] });
    if (gen && gen.source === 'bank') return res.status(400).json({ error: 'AI analysis is not available for olympiad papers' });

    // The analysis is stored on the attempt and was never read back, so every
    // visit to the AI Analysis tab paid for a fresh one. There is deliberately
    // no client-facing way to force a regeneration: an attempt's inputs never
    // change once submitted, so a second opinion would cost money for the same
    // answer. (The ?refresh=true escape hatch this replaces let any caller turn
    // this into an unmetered LLM endpoint.)
    if (attempt.ai_analysis) {
      return res.json({ analysis: attempt.ai_analysis, cached: true });
    }

    const answers = Array.isArray(attempt.answers) ? attempt.answers : [];
    const weakTopics = [...new Set(answers.filter(a => !a.isCorrect && a.answered).map(a => a.topic))];
    const strongTopics = [...new Set(answers.filter(a => a.isCorrect).map(a => a.topic))];

    const analysis = await analyzePerformance({
      examName: attempt.exam_name,
      attempts: { correct: attempt.correct_count, wrong: attempt.wrong_count, skipped: attempt.skipped_count, total: attempt.total_questions },
      weakTopics, strongTopics,
    });

    await attempt.update({ ai_analysis: analysis });
    res.json({ analysis, cached: false });
  } catch (err) {
    console.error('[exams/analyze]', err);
    res.status(500).json({ error: 'Could not analyse this attempt' });
  }
});

// ── GET ALL ATTEMPTS ──────────────────────────────────────────────────────────
router.get('/attempts', auth, async (req, res) => {
  try {
    const { page = 1, limit = 10, exam_id } = req.query;
    const where = { user_id: req.user.id, status: 'submitted' };
    if (exam_id) where.exam_category_id = exam_id;
    const pageSize = Math.min(100, Math.max(1, parseInt(limit) || 10));

    const attempts = await ExamAttempt.findAndCountAll({
      where, order: [['submitted_at', 'DESC']],
      limit: pageSize, offset: (Math.max(1, parseInt(page) || 1) - 1) * pageSize,
      attributes: { exclude: ['answers', 'ai_analysis'] },
    });
    // raw_score / raw_percentage: the signed marks (the stored score / percentage are floored at 0 for rankings); null if unreadable, then use the stored ones.
    res.json({ attempts: await attachRaw(attempts.rows.map(r => r.toJSON())), total: attempts.count, page: Math.max(1, parseInt(page) || 1) });
  } catch (err) {
    (console.error('[exams]', err), res.status(500).json({ error: 'Something went wrong' }));
  }
});

// ── HELPER: Award badges ──────────────────────────────────────────────────────
async function checkAndAwardBadges(userId, percentage) {
  const { UserBadge, ExamAttempt: EA } = require('../models');
  try {
    const attempts = await EA.findAll({ where: { user_id: userId, status: 'submitted' }, attributes: ['percentage'] });
    const badges = await UserBadge.findAll({ where: { user_id: userId }, attributes: ['badge_type'] });
    const existing = badges.map(b => b.badge_type);

    if (percentage >= 90 && !existing.includes('topper')) {
      await UserBadge.create({ user_id: userId, badge_type: 'topper' });
      await notify({ user_id: userId, type: 'badge_earned', title: '🏆 Badge Earned: Topper!', body: 'You scored 90%+ in a mock test. You are a true topper!', metadata: { badge_type: 'topper' } });
    }
    if (attempts.length >= 10 && !existing.includes('consistent')) {
      await UserBadge.create({ user_id: userId, badge_type: 'consistent' });
      await notify({ user_id: userId, type: 'badge_earned', title: '🎯 Badge Earned: Consistent!', body: 'You have completed 10+ mock tests. Keep it up!', metadata: { badge_type: 'consistent' } });
    }
    if (percentage === 100 && !existing.includes('perfectionist')) {
      await UserBadge.create({ user_id: userId, badge_type: 'perfectionist' });
    }
  } catch (err) { console.error('Badge error:', err.message); }
}

module.exports = router;
module.exports.generationTimeoutMs = generationTimeoutMs; module.exports.START_CLAIM_MS = START_CLAIM_MS; module.exports.GENERATION_TIMEOUT_MAX_MS = GENERATION_TIMEOUT_MAX_MS; // for tests
