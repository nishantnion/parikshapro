const router = require('express').Router();
const { Op } = require('sequelize');
const { body, query, param, validationResult } = require('express-validator');
const { auth, adminAuth, superadminAuth, optionalAuth, notDeleted, isDeleted } = require('../middleware/auth');
const {
  User, Contest, ContestEnrollment, ExamAttempt, GeneratedExam,
  ForumPost, ForumReply, ForumVote, StudyNote, Notification,
  UserBadge, Referral, Subscription, Transaction, DeviceToken, AdminAuditLog, sequelize
} = require('../models');
const { generateStudyNote, chatWithTutor } = require('../utils/ai');
const { sanitizeTutorMessages } = require('../utils/tutorContext');
const { examName: catalogueName } = require('../config/examCatalogue');
const { notify } = require('../utils/notify');
const { sendPush, pushDiagnostics } = require('../utils/push');
const { mailStatus, sendMail, emailTemplates, redactSecrets } = require('../utils/email');
const { withTimeout } = require('../utils/withTimeout');
const { gstRate, amountWithTax } = require('../utils/tax');
const { contestsEnabled, mentorshipEnabled, olympiadEnabled } = require('../utils/settings');
const { diagnosticLimiter, adminWriteLimiter, adminReadLimiter, testMailLimiter, mistakesLimiter, forumWriteLimiter, forumPostLimiter, forumReplyLimiter } = require('../middleware/limiters');
const { audit } = require('../utils/audit');
const { tutorAllowed, reopenedDeadline, userView } = require('./payments');
const { packExpired, testsLeft } = require('../utils/packTests');
const { canonicalRegion } = require('../utils/regions');
const { clearRankingCache, maskName } = require('./rankings');

// ════════════════════════════════════════════════════════════════════════════
// USER ROUTES
// ════════════════════════════════════════════════════════════════════════════
const userRouter = require('express').Router();

userRouter.get('/profile', auth, async (req, res) => {
  try {
    const user = req.user;
    const badges = await UserBadge.findAll({ where: { user_id: user.id } });
    const referrals = await Referral.findAll({ where: { referrer_id: user.id } });
    const subscription = await Subscription.findOne({ where: { user_id: user.id, status: 'active' }, order: [['created_at', 'DESC']] });
    // The CODE of the friend whose code this account signed up with (shown as "Joined with referral code"), never their name or email. null when nobody referred them.
    const referrer = user.referred_by ? await User.findByPk(user.referred_by, { attributes: ['referral_code'] }) : null;
    res.json({ user: userView(user), badges, referrals_count: referrals.length, subscription, referred_by_code: referrer?.referral_code || null });
  } catch (err) { (console.error('[misc]', err), res.status(500).json({ error: 'Something went wrong' })); }
});

userRouter.put('/profile', auth, [
  body('preferred_language').optional().isString().isIn(['en', 'hi']).withMessage('Language must be en or hi.'),
], async (req, res) => {
  try {
    const bad = validationResult(req); if (!bad.isEmpty()) return res.status(400).json({ errors: bad.array(), error: bad.array()[0].msg });
    const { name, preferred_language, target_exams, state, rank_hidden } = req.body;
    const patch = {};
    // Same three fields as before, but only the ones that were actually sent.
    if (name !== undefined) {
      // Register enforces a trimmed 2-100 character string; this route enforced
      // nothing, so the name could be changed to anything after signing up.
      const clean = typeof name === 'string' ? name.trim() : '';
      if (clean.length < 2 || clean.length > 100) return res.status(400).json({ error: 'Name must be 2 to 100 characters.' });
      patch.name = clean;
    }
    if (preferred_language !== undefined) patch.preferred_language = preferred_language;
    // Checked only when it CHANGES: an older account that already holds more than 20 can still save its name or language (the app trims the list when it sends it).
    if (target_exams !== undefined && JSON.stringify(target_exams) !== JSON.stringify(req.user.target_exams)) {
      if (!Array.isArray(target_exams) || target_exams.length < 1 || target_exams.length > 20 || !target_exams.every(x => typeof x === 'string' && /^[A-Za-z0-9_-]{1,30}$/.test(x))) return res.status(400).json({ error: 'Choose 1 to 20 exams.', errors: [{ path: 'target_exams', msg: 'Choose 1 to 20 exams.' }] });
      patch.target_exams = target_exams;
    }
    // Rankings. `state` must be on the allow-list (utils/regions.js) or null/'' to clear it.
    if (state !== undefined) {
      if (state === null || state === '') patch.state = null;
      else if (canonicalRegion(state)) patch.state = canonicalRegion(state);
      else return res.status(400).json({ error: 'Choose a state or union territory from the list.' });
    }
    if (rank_hidden !== undefined) {
      if (typeof rank_hidden !== 'boolean') return res.status(400).json({ error: 'rank_hidden must be true or false.' });
      patch.rank_hidden = rank_hidden;
    }
    await req.user.update(patch);
    // Leaving a list or switching state must show up now, not when the 60s cache expires.
    if ('state' in patch || 'rank_hidden' in patch) clearRankingCache();
    res.json({ user: userView(req.user) });
  } catch (err) { (console.error('[misc]', err), res.status(500).json({ error: 'Something went wrong' })); }
});

userRouter.get('/dashboard', auth, async (req, res) => {
  try {
    const user = req.user;
    const attempts = await ExamAttempt.findAll({
      where: { user_id: user.id, status: 'submitted' },
      order: [['submitted_at', 'DESC']], limit: 10,
      attributes: ['id', 'exam_name', 'exam_category_id', 'percentage', 'score', 'max_score', 'submitted_at', 'correct_count', 'wrong_count', 'total_questions', 'difficulty'],
    });
    const { ScheduledExam } = require('../models');
    const olympiadOn = await olympiadEnabled();
    const scheduledExams = await ScheduledExam.findAll({
      where: { user_id: user.id, status: { [Op.in]: ['pending', 'active'] }, ...(olympiadOn ? {} : { exam_category_id: { [Op.notIn]: Object.keys(require('../utils/olympiad').SERIES) } }) },
      order: [['scheduled_at', 'ASC']], limit: 5,
    });
    const avgScore = attempts.length ? Math.round(attempts.reduce((a, t) => a + t.percentage, 0) / attempts.length) : 0;
    const notifications = await Notification.findAll({ where: { user_id: user.id, is_read: false }, limit: 5, order: [['created_at', 'DESC']] });

    // The topics the LAST test cost the student marks on, for Home. The answers are
    // already stored on the attempt, so this is one primary-key read — no AI call,
    // no schema change. It is deliberately NOT /attempts/:id/analyze (which spends
    // an LLM call on any attempt not yet analysed) or /results (which ships the
    // whole paper). Scoped to the caller's own attempt: `attempts` was queried by
    // user_id above, so the id here can only be theirs.
    // Every wrong answer is accounted for: last_wrong_topics are the named topics (most first, up to 25),
    // last_wrong_other is what has no usable topic (blank / "General") or fell past the 25, and last_wrong_total
    // is all answered-wrong questions, so topics + other always add up to the total. This used to return only
    // the top 3 topics, so a test with 12 wrong answers listed 4 of them and the rest silently disappeared.
    // `last_wrong_topics` stays the top 3 (an installed APK bundles the old Home card, which renders every entry it gets);
    // the full list is `last_wrong_all`, read by the current Home.
    let lastWrongTopics = [], lastWrongOther = 0, lastWrongTotal = 0;
    if (attempts[0]) {
      try {
        const row = await ExamAttempt.findByPk(attempts[0].id, { attributes: ['answers', 'user_id'] });
        let scored = row && row.user_id === user.id ? row.answers : [];
        if (typeof scored === 'string') { try { scored = JSON.parse(scored); } catch { scored = []; } } // TiDB may hand JSON back as a string
        const counts = new Map();
        (Array.isArray(scored) ? scored : []).forEach((a) => {
          if (!a?.answered || a?.isCorrect) return;
          lastWrongTotal++;
          const topic = typeof a?.topic === 'string' ? a.topic.trim() : '';
          if (!topic || /^general$/i.test(topic)) { lastWrongOther++; return; }
          const k = topic.toLowerCase(); // "Kinematics" and "kinematics" are one topic
          counts.set(k, { topic, wrong: (counts.get(k)?.wrong || 0) + 1 });
        });
        const ranked = [...counts.values()].sort((x, y) => y.wrong - x.wrong || x.topic.localeCompare(y.topic));
        lastWrongTopics = ranked.slice(0, 25).map(({ topic, wrong }) => ({ topic: topic.slice(0, 80), wrong }));
        lastWrongOther += ranked.slice(25).reduce((n, t) => n + t.wrong, 0);
      } catch (err) {
        // Home must never fail because of an optional extra.
        console.error('[dashboard] last_wrong_topics:', err.message);
        lastWrongTopics = []; lastWrongOther = 0; lastWrongTotal = 0;
      }
    }

    res.json({ user: userView(user), recent_attempts: await require('../utils/rawScore').attachRaw(attempts.map(t => t.toJSON())), scheduled_exams: scheduledExams, avg_score: avgScore, unread_notifications: notifications.length, last_wrong_topics: lastWrongTopics.slice(0, 3), last_wrong_all: lastWrongTopics, last_wrong_other: lastWrongOther, last_wrong_total: lastWrongTotal, contests_enabled: await contestsEnabled(), mentorship_enabled: await mentorshipEnabled(), olympiad_enabled: olympiadOn });
  } catch (err) { (console.error('[misc]', err), res.status(500).json({ error: 'Something went wrong' })); }
});

// ── Practise your mistakes ────────────────────────────────────────────────────
// The wrong answers of the student's OWN recent papers, served back as untimed practice. Zero AI cost and no side effects: it
// reads the paper (GeneratedExam.exam_data) and the scored rows (ExamAttempt.answers) that /submit already stored, and writes
// nothing, so it cannot touch tests_remaining or create an attempt. Olympiad is left out on three counts: the attempt carries a
// class_level / paper_variant, its exam_category_id is a series, or its paper was assembled from the bank (source 'bank').
// Authorised by user_id in the WHERE, never by an id from the client. `key` is a hash of the question text, so it is the same for
// the same question in any paper; the client keeps the keys it has fixed on its device and sends them back as `exclude`.
const MISTAKE_SCAN = 20; // newest submitted attempts looked at
userRouter.get('/mistakes', auth, mistakesLimiter, [
  query('limit').optional().isString().bail().isInt({ min: 1, max: 20 }).toInt(),
  query('topic').optional().isString().bail().isLength({ max: 80 }),
  query('exclude').optional({ values: 'falsy' }).isString().bail().isLength({ max: 6000 }).matches(/^[a-f0-9]{10}(,[a-f0-9]{10})*$/).withMessage('exclude must be a comma-separated list of keys'),
  // Keep ONLY these keys (the device's revisions that are due). The count and the questions then describe exactly them, so the client never pages through
  // the whole pool looking for them. The response carries `only: true` when this applied, so a client talking to an older server can tell it did not.
  query('only').optional({ values: 'falsy' }).isString().bail().isLength({ max: 6000 }).matches(/^[a-f0-9]{10}(,[a-f0-9]{10})*$/).withMessage('only must be a comma-separated list of keys'),
], async (req, res) => {
  const bad = validationResult(req); if (!bad.isEmpty()) return res.status(400).json({ error: bad.array()[0].msg });
  try {
    const { SERIES, contentHash } = require('../utils/olympiad');
    const limit = req.query.limit || 10;
    const want = typeof req.query.topic === 'string' ? req.query.topic.trim().toLowerCase() : '';
    const skip = new Set(typeof req.query.exclude === 'string' ? req.query.exclude.split(',') : []);
    const only = typeof req.query.only === 'string' && req.query.only ? new Set(req.query.only.split(',')) : null;
    const json = (v) => { if (typeof v !== 'string') return v; try { return JSON.parse(v); } catch { return null; } }; // TiDB may hand JSON back as a string
    const attempts = await ExamAttempt.findAll({
      where: { user_id: req.user.id, status: 'submitted', class_level: null, paper_variant: null, [Op.or]: [{ exam_category_id: null }, { exam_category_id: { [Op.notIn]: Object.keys(SERIES) } }] },
      order: [['submitted_at', 'DESC']], limit: MISTAKE_SCAN, attributes: ['id', 'generated_exam_id', 'answers', 'submitted_at'],
    });
    const papers = attempts.length ? await GeneratedExam.findAll({ where: { id: attempts.map(a => a.generated_exam_id), source: { [Op.ne]: 'bank' } }, attributes: ['id', 'exam_data'] }) : [];
    const byId = new Map(papers.map(p => [p.id, p]));
    // Newest attempt first: the latest result for a question wins, so a question wrong last month and right last week is fixed, not a mistake.
    const seen = new Set(), pool = [];
    for (const at of attempts) {
      const paper = byId.get(at.generated_exam_id); if (!paper) continue;
      const qs = (json(paper.exam_data)?.sections || []).flatMap(s => s.questions || []), scored = json(at.answers);
      if (!Array.isArray(scored) || scored.length !== qs.length) continue; // does not line up with the paper: not guessing
      qs.forEach((q, i) => {
        const a = scored[i];
        if (!a?.answered || !q || q.bank_id || typeof q.question !== 'string' || !Array.isArray(q.options) || q.options.length < 2 || typeof q.correct !== 'string') return;
        const key = contentHash(q.question).slice(0, 10);
        if (seen.has(key)) return; seen.add(key);
        if (a.isCorrect || skip.has(key) || (only && !only.has(key))) return;
        pool.push({ key, question: q.question, options: q.options, topic: (typeof q.topic === 'string' && q.topic.trim() ? q.topic.trim() : 'General').slice(0, 80), correct: q.correct, solution: typeof q.solution === 'string' ? q.solution : '', chosen: a.userAnswer || null });
      });
    }
    const counts = new Map(); // "Kinematics" and "kinematics" are one topic
    pool.forEach(m => { const k = m.topic.toLowerCase(); counts.set(k, { topic: counts.get(k)?.topic || m.topic, count: (counts.get(k)?.count || 0) + 1 }); });
    const topics = [...counts.values()].sort((x, y) => y.count - x.count || x.topic.localeCompare(y.topic)).slice(0, 30);
    const matching = want ? pool.filter(m => m.topic.toLowerCase() === want) : pool;
    res.set('Cache-Control', 'no-store').json({ questions: matching.slice(0, limit), total_wrong: pool.length, matching: matching.length, topics, scanned: attempts.length, ...(only ? { only: true } : {}) });
  } catch (err) { (console.error('[misc]', err), res.status(500).json({ error: 'Something went wrong' })); }
});

userRouter.get('/referrals', auth, async (req, res) => {
  try {
    const referrals = await Referral.findAll({
      where: { referrer_id: req.user.id },
      include: [{ model: User, as: 'referee', foreignKey: 'referee_id', attributes: ['name', 'created_at'] }],
    });
    // The referee is often a child: the referrer sees "First L.", same as the leaderboards and the forum.
    const masked = referrals.map(r => { const j = r.toJSON(); if (j.referee) j.referee = { ...j.referee, name: maskName(j.referee.name) }; return j; });
    res.json({ referrals: masked, total: referrals.length, completed: referrals.filter(r => r.status === 'completed').length });
  } catch (err) { (console.error('[misc]', err), res.status(500).json({ error: 'Something went wrong' })); }
});

userRouter.get('/notifications', auth, async (req, res) => {
  try {
    const notifications = await Notification.findAll({
      where: { user_id: req.user.id },
      order: [['created_at', 'DESC']], limit: 50,
    });
    res.json({ notifications });
  } catch (err) { (console.error('[misc]', err), res.status(500).json({ error: 'Something went wrong' })); }
});

userRouter.put('/notifications/:id/read', auth, async (req, res) => {
  try {
    if (req.params.id === 'all') {
      await Notification.update({ is_read: true }, { where: { user_id: req.user.id } });
      return res.json({ success: true });
    }
    const [affected] = await Notification.update({ is_read: true }, { where: { id: req.params.id, user_id: req.user.id } });
    if (!affected) return res.status(404).json({ error: 'Not found' });
    res.json({ success: true });
  } catch (err) { (console.error('[misc]', err), res.status(500).json({ error: 'Something went wrong' })); }
});

userRouter.get('/stats', auth, async (req, res) => {
  try {
    const attempts = await ExamAttempt.findAll({
      where: { user_id: req.user.id, status: 'submitted' },
      attributes: ['percentage', 'exam_category_id', 'submitted_at', 'correct_count', 'wrong_count', 'total_questions'],
      order: [['submitted_at', 'ASC']],
    });
    const byExam = {};
    attempts.forEach(a => {
      if (!byExam[a.exam_category_id]) byExam[a.exam_category_id] = [];
      byExam[a.exam_category_id].push(a.percentage);
    });
    res.json({ total_attempts: attempts.length, attempts_trend: attempts.map(a => ({ date: a.submitted_at, percentage: a.percentage, exam: a.exam_category_id })), by_exam: byExam });
  } catch (err) { (console.error('[misc]', err), res.status(500).json({ error: 'Something went wrong' })); }
});

const MAX_DEVICES_PER_USER = 10;

// Registers/refreshes a device for push. Upsert on `token`: a re-register under
// a different user (shared phone) MOVES the row to the new owner rather than
// duplicating it — the unique index on `token` is what makes that safe.
userRouter.post('/device-token', auth, [
  body('token').isString().trim().isLength({ min: 1, max: 4096 }),
  body('platform').isString().isIn(['android', 'ios', 'web']),
], async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });
  try {
    const { token, platform } = req.body;
    let row;
    try {
      [row] = await DeviceToken.findOrCreate({
        where: { token },
        defaults: { user_id: req.user.id, platform, last_seen_at: new Date() },
      });
    } catch (e) {
      // Two concurrent registrations of the same new token race to INSERT; the
      // loser hits the unique index. Same outcome, just reached differently.
      if (e.name !== 'SequelizeUniqueConstraintError') throw e;
      row = await DeviceToken.findOne({ where: { token } });
      if (!row) throw e;
    }
    if (row.user_id !== req.user.id || row.platform !== platform) {
      await row.update({ user_id: req.user.id, platform, last_seen_at: new Date() });
    } else {
      await row.update({ last_seen_at: new Date() });
    }

    // Nobody carries more than a handful of devices, and without a cap an
    // account can write unbounded 4KB rows in a loop — roughly 4MB per fifteen
    // minutes under the general limiter, against a free-tier database.
    // Listed and sliced rather than OFFSET without LIMIT, which SQLite does not
    // accept and Sequelize quietly mangles. created_at breaks the tie when
    // several devices were last seen in the same second.
    const owned = await DeviceToken.findAll({
      where: { user_id: req.user.id },
      order: [['last_seen_at', 'DESC'], ['created_at', 'DESC']],
      attributes: ['id'],
    });
    if (owned.length > MAX_DEVICES_PER_USER) {
      await DeviceToken.destroy({ where: { id: owned.slice(MAX_DEVICES_PER_USER).map(d => d.id) } });
    }

    res.json({ saved: true });
  } catch (err) { (console.error('[misc]', err), res.status(500).json({ error: 'Something went wrong' })); }
});

// Called on logout — removes this device so a signed-out session stops receiving push.
userRouter.delete('/device-token', auth, [
  body('token').isString().trim().isLength({ min: 1, max: 4096 }),
], async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });
  try {
    await DeviceToken.destroy({ where: { token: req.body.token, user_id: req.user.id } });
    res.json({ deleted: true });
  } catch (err) { (console.error('[misc]', err), res.status(500).json({ error: 'Something went wrong' })); }
});

// ════════════════════════════════════════════════════════════════════════════
// CONTEST ROUTES
// ════════════════════════════════════════════════════════════════════════════
const contestRouter = require('express').Router();

contestRouter.get('/', optionalAuth, async (req, res) => {
  try {
    // docs/contest-design.md §2. An empty list rather than an error, so the
    // screen renders its "nothing on right now" state instead of looking broken.
    // contests_enabled lets the UI say "not running" and hide the menu entry, instead of guessing from an empty list.
    if (!(await contestsEnabled())) return res.json({ contests: [], contests_enabled: false });
    const contests = await Contest.findAll({
      where: { status: { [Op.in]: ['upcoming', 'registration_open', 'live', 'completed'] } },
      order: [['scheduled_at', 'ASC']], limit: 20,
    });
    const enriched = await Promise.all(contests.map(async c => {
      const count = await ContestEnrollment.count({ where: { contest_id: c.id } });
      let isEnrolled = false;
      if (req.user) isEnrolled = !!(await ContestEnrollment.findOne({ where: { contest_id: c.id, user_id: req.user.id } }));
      return { ...c.toJSON(), participant_count: count, is_enrolled: isEnrolled };
    }));
    res.json({ contests: enriched, contests_enabled: true });
  } catch (err) { (console.error('[misc]', err), res.status(500).json({ error: 'Something went wrong' })); }
});

contestRouter.get('/:id', optionalAuth, async (req, res) => {
  try {
    if (!(await contestsEnabled())) return res.status(404).json({ error: 'Not found' });
    const contest = await Contest.findByPk(req.params.id);
    if (!contest) return res.status(404).json({ error: 'Not found' });
    const count = await ContestEnrollment.count({ where: { contest_id: contest.id } });
    let isEnrolled = false;
    if (req.user) isEnrolled = !!(await ContestEnrollment.findOne({ where: { contest_id: contest.id, user_id: req.user.id } }));
    res.json({ contest: { ...contest.toJSON(), participant_count: count, is_enrolled: isEnrolled } });
  } catch (err) { (console.error('[misc]', err), res.status(500).json({ error: 'Something went wrong' })); }
});

// Needs a signed-in student. This used to be public and returned full names plus
// avatar URLs, so the moment contests_enabled flipped, the whole list of
// participants — many of them school children — was readable by anyone on the
// internet. It now follows the same rules as the rankings leaderboard: masked
// names, no avatars, and anyone who hid themselves is left out entirely.
contestRouter.get('/:id/leaderboard', auth, async (req, res) => {
  try {
    if (!(await contestsEnabled())) return res.status(404).json({ error: 'Not found' });
    const enrollments = await ContestEnrollment.findAll({
      where: { contest_id: req.params.id, score: { [Op.ne]: null } },
      include: [{ model: User, attributes: ['name', 'rank_hidden'], where: { rank_hidden: false } }],
      order: [['score', 'DESC']], limit: 100,
    });
    const leaderboard = enrollments.map((e, i) => ({
      rank: i + 1, name: maskName(e.User?.name), score: e.score,
    }));
    res.json({ leaderboard });
  } catch (err) { (console.error('[misc]', err), res.status(500).json({ error: 'Something went wrong' })); }
});

contestRouter.get('/my/history', auth, async (req, res) => {
  try {
    const enrollments = await ContestEnrollment.findAll({
      where: { user_id: req.user.id },
      include: [{ model: Contest, attributes: ['title', 'scheduled_at', 'exam_category_id'] }],
      order: [['created_at', 'DESC']],
    });
    res.json({ history: enrollments });
  } catch (err) { (console.error('[misc]', err), res.status(500).json({ error: 'Something went wrong' })); }
});

// ════════════════════════════════════════════════════════════════════════════
// FORUM ROUTES
// ════════════════════════════════════════════════════════════════════════════
const forumRouter = require('express').Router();

// Decrements never go below 0 (concurrent votes / stale rows can otherwise underflow a counter).
const decrementFloored = async (instance, field) => {
  await instance.decrement(field);
  await instance.reload();
  if (instance[field] < 0) await instance.update({ [field]: 0 });
};

// Forum authors are often school children. Reads need a signed-in student (they used to be public, with
// full names and avatar URLs), names go out as "First L." via the rankings maskName, and avatars are not
// sent at all (no screen shows one). Field names are unchanged: post.User.name / reply.User.name. A signed-in
// student still sees their own full name on their own posts and replies.
// The author's account id is not sent either: `is_you` says whether the reader wrote it (nothing in the UI needs the id).
const forumAuthor = (u, authorId, viewerId) => ({ name: !u ? 'Student' : authorId === viewerId ? u.name : maskName(u.name) });
const forumItemView = ({ user_id, ...rest }, viewerId) => ({ ...rest, User: forumAuthor(rest.User, user_id, viewerId), is_you: user_id === viewerId });
const forumPostView = (post, viewerId) => {
  const j = forumItemView(post.toJSON(), viewerId);
  if (Array.isArray(j.ForumReplies)) j.ForumReplies = j.ForumReplies.map(r => forumItemView(r, viewerId));
  return j;
};

// Replying or voting on a removed / flagged post is a 404 for everyone but admins (reading is also open to the author, see GET /posts/:id).
const isAdmin = (u) => ['admin', 'superadmin'].includes(u?.role);
const forumOpen = (post, user) => post.status === 'active' || isAdmin(user);

// Shared forum validators (create and edit use the same ones). Only whitelisted body fields are ever read.
const fIdParam = param('id').isString().isUUID();
const fInvalid = (req, res) => { const e = validationResult(req); if (e.isEmpty()) return false; res.status(400).json({ error: e.array()[0].msg }); return true; };
const zwStrip = (v) => v.replace(/[\u00ad\u034f\u061c\u115f\u1160\u17b4\u17b5\u180e\u200b-\u200f\u2028-\u202f\u2060-\u2064\u206a-\u206f\u3164\ufeff\uffa0]/g, '');   // zero-width characters would pass a min-length check with nothing visible
// ONE definition of the forum text rules, used by create AND edit so they cannot drift. isString() runs first (arrays / objects are a 400, never coerced), then strip + trim + length; NUL bytes are refused.
const forumText = (field, label, max, required) => { const c = required ? body(field).exists({ values: 'null' }).withMessage(label + ' required').bail() : body(field).optional(); return c.isString().withMessage(label + ' must be text').bail().customSanitizer(zwStrip).trim().custom(v => !v.includes('\u0000')).withMessage(label + ' has invalid characters').bail().isLength({ min: 1, max }).withMessage(label + ' must be 1 to ' + max + ' characters'); };
const fTitle = forumText('title', 'Title', 300), fBody = forumText('body', 'Body', 10000);
const cTitle = forumText('title', 'Title', 300, true), cBody = forumText('body', 'Body', 10000, true);
const fExam = body('exam_category_id').optional({ values: 'null' }).isString().withMessage('Invalid exam').bail().trim().matches(/^[A-Za-z0-9_-]{0,30}$/).withMessage('Invalid exam');
// Tags are optional on create: at most 10, each 1-30 chars of plain text (the UI sends a split, trimmed, non-empty list).
const cTags = body('tags').optional({ values: 'null' }).isArray({ max: 10 }).withMessage('Tags must be a list of up to 10').bail().custom(a => a.every(t => typeof t === 'string')).withMessage('Tags must be text');
const cTagItems = body('tags.*').optional().customSanitizer(t => typeof t === 'string' ? zwStrip(t).trim() : t).custom(t => typeof t === 'string' && t.length >= 1 && t.length <= 30 && !t.includes('\u0000')).withMessage('Each tag must be 1 to 30 characters');

forumRouter.get('/posts', auth, async (req, res) => {
  try {
    const { exam_id, sort = 'latest' } = req.query;
    // limit 1..50, page >= 1 — a NaN or 100000 used to reach the query as-is.
    const lim = Math.min(Math.max(parseInt(req.query.limit) || 20, 1), 50), pg = Math.min(Math.max(parseInt(req.query.page) || 1, 1), 10000);
    const where = { status: 'active' };
    if (exam_id) where.exam_category_id = exam_id;
    const order = sort === 'popular' ? [['upvotes', 'DESC']] : [['is_pinned', 'DESC'], ['created_at', 'DESC']];
    const posts = await ForumPost.findAndCountAll({
      where, order, limit: lim, offset: (pg - 1) * lim,
      include: [{ model: User, attributes: ['name'] }],
    });
    res.json({ posts: posts.rows.map(p => forumPostView(p, req.user.id)), total: posts.count });
  } catch (err) { (console.error('[misc]', err), res.status(500).json({ error: 'Something went wrong' })); }
});

forumRouter.post('/posts', auth, forumPostLimiter, [cTitle, cBody, fExam, cTags, cTagItems], async (req, res) => {
  if (fInvalid(req, res)) return;
  try {
    // Whitelist: only these four fields are ever read from the body (never is_pinned / status / user_id / votes / reply_count / created_at).
    const { title, body, exam_category_id, tags } = req.body;
    const post = await ForumPost.create({ user_id: req.user.id, title, body, exam_category_id: exam_category_id || null, tags: tags || [] });
    // Award helper badge after 5 posts
    const postCount = await ForumPost.count({ where: { user_id: req.user.id } });
    if (postCount >= 5) {
      const existing = await UserBadge.findOne({ where: { user_id: req.user.id, badge_type: 'helper' } });
      if (!existing) await UserBadge.create({ user_id: req.user.id, badge_type: 'helper' });
    }
    res.status(201).json({ post });
  } catch (err) { (console.error('[misc]', err), res.status(500).json({ error: 'Something went wrong' })); }
});

forumRouter.get('/posts/:id', auth, async (req, res) => {
  try {
    const post = await ForumPost.findByPk(req.params.id, {
      include: [
        { model: User, attributes: ['name'] },
        { model: ForumReply, where: { status: 'active' }, required: false, separate: true, include: [{ model: User, attributes: ['name'] }], order: [['created_at', 'ASC'], ['id', 'ASC']] },
      ],
    });
    if (!post) return res.status(404).json({ error: 'Not found' });
    // Removed / flagged posts are moderation decisions: only their author and admins can still open them.
    if (post.status !== 'active' && post.user_id !== req.user.id && !isAdmin(req.user)) return res.status(404).json({ error: 'Not found' });
    res.json({ post: forumPostView(post, req.user.id) });
  } catch (err) { (console.error('[misc]', err), res.status(500).json({ error: 'Something went wrong' })); }
});

forumRouter.post('/posts/:id/reply', auth, forumReplyLimiter, [fIdParam, cBody], async (req, res) => {
  if (fInvalid(req, res)) return;
  try {
    const { body } = req.body;
    const post = await ForumPost.findByPk(req.params.id);
    if (!post || !forumOpen(post, req.user)) return res.status(404).json({ error: 'Post not found' });
    const reply = await ForumReply.create({ post_id: post.id, user_id: req.user.id, body });
    await post.increment('reply_count');
    // Notify post author
    if (post.user_id !== req.user.id) {
      await notify({ user_id: post.user_id, type: 'system', title: '💬 New reply on your post', body: `${maskName(req.user.name)} replied to "${post.title.length > 50 ? post.title.slice(0, 50) + '...' : post.title}"`, metadata: { post_id: post.id } });
    }
    res.status(201).json({ reply });
  } catch (err) { (console.error('[misc]', err), res.status(500).json({ error: 'Something went wrong' })); }
});

forumRouter.post('/posts/:id/vote', auth, async (req, res) => {
  try {
    const { vote } = req.body; // 'up' or 'down'
    if (vote !== 'up' && vote !== 'down') return res.status(400).json({ error: "vote must be 'up' or 'down'" });
    const post = await ForumPost.findByPk(req.params.id);
    if (!post || !forumOpen(post, req.user)) return res.status(404).json({ error: 'Not found' });
    const existing = await ForumVote.findOne({ where: { user_id: req.user.id, target_id: post.id, target_type: 'post' } });
    if (existing) {
      if (existing.vote === vote) { await existing.destroy(); }
      else {
        await existing.update({ vote });
        await post.increment(vote === 'up' ? 'upvotes' : 'downvotes');
        await decrementFloored(post, vote === 'up' ? 'downvotes' : 'upvotes');
      }
    } else {
      await ForumVote.create({ user_id: req.user.id, target_id: post.id, target_type: 'post', vote });
      await post.increment(vote === 'up' ? 'upvotes' : 'downvotes');
    }
    await post.reload();
    res.json({ upvotes: post.upvotes, downvotes: post.downvotes });
  } catch (err) { (console.error('[misc]', err), res.status(500).json({ error: 'Something went wrong' })); }
});

forumRouter.post('/replies/:id/vote', auth, async (req, res) => {
  try {
    const reply = await ForumReply.findByPk(req.params.id);
    const parent = reply && await ForumPost.findByPk(reply.post_id);
    if (!reply || !parent || !forumOpen(parent, req.user) || (reply.status !== 'active' && !isAdmin(req.user))) return res.status(404).json({ error: 'Not found' });
    const existing = await ForumVote.findOne({ where: { user_id: req.user.id, target_id: reply.id, target_type: 'reply' } });
    if (existing) { await existing.destroy(); await decrementFloored(reply, 'upvotes'); }
    else { await ForumVote.create({ user_id: req.user.id, target_id: reply.id, target_type: 'reply', vote: 'up' }); await reply.increment('upvotes'); }
    await reply.reload();
    res.json({ upvotes: reply.upvotes });
  } catch (err) { (console.error('[misc]', err), res.status(500).json({ error: 'Something went wrong' })); }
});

// Edit / delete your own post or reply. The owner check is part of every WHERE (user_id = caller), so a lost race or a forged id changes
// nothing; the pre-read only picks the admin path. Only the whitelisted fields are ever read from the body (never pinned / user_id /
// votes / status / created_at). Content is stored raw like create does (clients render text, never HTML), with length caps that create lacks.
// Not found and not yours are both 404. Items moderators removed / flagged cannot be edited or deleted by their author (keeps the evidence).
// An admin deleting someone else's item reuses the moderation path (status 'removed' + audit log) instead of a hard delete.
const dropReplyCount = (postId, n, transaction) => ForumPost.update({ reply_count: sequelize.literal(`CASE WHEN reply_count > ${n | 0} THEN reply_count - ${n | 0} ELSE 0 END`) }, { where: { id: postId }, transaction, silent: true });

forumRouter.put('/posts/:id', auth, forumWriteLimiter, [fIdParam, fTitle, fBody, fExam], async (req, res) => {
  if (fInvalid(req, res)) return;
  try {
    const fields = ['title', 'body', 'exam_category_id'].filter(k => req.body[k] !== undefined);
    if (!fields.length) return res.status(400).json({ error: 'Nothing to update' });
    const vals = Object.fromEntries(fields.map(k => [k, k === 'exam_category_id' ? (req.body[k] || null) : req.body[k]]));
    const [n] = await ForumPost.update(vals, { where: { id: req.params.id, user_id: req.user.id, status: 'active', is_pinned: false }, fields });
    if (!n) {
      // Pinned posts are staff-curated: the author cannot change them (the pin is in the WHERE, so this is also race-safe).
      const own = await ForumPost.findOne({ where: { id: req.params.id, user_id: req.user.id, status: 'active' }, attributes: ['id'] });
      return own ? res.status(403).json({ error: 'Pinned posts cannot be edited' }) : res.status(404).json({ error: 'Not found' });
    }
    const post = await ForumPost.findByPk(req.params.id, { include: [{ model: User, attributes: ['name'] }] });
    if (!post) return res.status(404).json({ error: 'Not found' });
    res.json({ post: forumPostView(post, req.user.id) });
  } catch (err) { (console.error('[misc]', err), res.status(500).json({ error: 'Something went wrong' })); }
});

forumRouter.delete('/posts/:id', auth, forumWriteLimiter, [fIdParam], async (req, res) => {
  if (fInvalid(req, res)) return;
  try {
    const post = await ForumPost.findByPk(req.params.id);
    if (!post) return res.status(404).json({ error: 'Not found' });
    if (post.user_id !== req.user.id) {
      if (!isAdmin(req.user)) return res.status(404).json({ error: 'Not found' });
      // Conditional update + strict audit in one transaction: no audit row without a change, no change without an audit row; already removed is a 404.
      const removed = await sequelize.transaction(async (transaction) => {
        const [c] = await ForumPost.update({ status: 'removed' }, { where: { id: post.id, status: { [Op.ne]: 'removed' } }, fields: ['status'], transaction });
        if (!c) return false;
        await audit(req, { action: 'forum.moderate', target_type: 'forum_post', target_id: post.id, before: { status: post.status, is_pinned: post.is_pinned }, after: { status: 'removed', is_pinned: post.is_pinned } }, { transaction });
        return true;
      });
      return removed ? res.json({ deleted: true, moderated: true }) : res.status(404).json({ error: 'Not found' });
    }
    const done = await sequelize.transaction(async (transaction) => {
      // A reply a moderator removed is evidence: such a post is soft-removed (replies and votes kept) instead of hard-deleted. Gone from the lists either way.
      if (await ForumReply.count({ where: { post_id: post.id, status: { [Op.ne]: 'active' } }, transaction })) {
        const [c] = await ForumPost.update({ status: 'removed' }, { where: { id: post.id, user_id: req.user.id, status: 'active' }, fields: ['status'], transaction });
        return !!c;
      }
      // Reply ids first: where a foreign key cascades, destroying the post would take the replies with it and leave their votes behind.
      const replyIds = (await ForumReply.findAll({ where: { post_id: post.id }, attributes: ['id'], raw: true, transaction })).map(r => r.id);
      const n = await ForumPost.destroy({ where: { id: post.id, user_id: req.user.id, status: 'active' }, transaction });
      if (!n) return false;
      await ForumVote.destroy({ where: { target_id: [post.id, ...replyIds] }, transaction });
      await ForumReply.destroy({ where: { post_id: post.id }, transaction });
      return true;
    });
    if (!done) return res.status(404).json({ error: 'Not found' });
    res.json({ deleted: true });
  } catch (err) { (console.error('[misc]', err), res.status(500).json({ error: 'Something went wrong' })); }
});

forumRouter.put('/replies/:id', auth, forumWriteLimiter, [fIdParam, body('body').exists().withMessage('Body required'), fBody], async (req, res) => {
  if (fInvalid(req, res)) return;
  try {
    const reply = await ForumReply.findOne({ where: { id: req.params.id, user_id: req.user.id, status: 'active' } });
    const parent = reply && await ForumPost.findByPk(reply.post_id);
    if (!reply || !parent || parent.status !== 'active') return res.status(404).json({ error: 'Not found' });
    const [n] = await ForumReply.update({ body: req.body.body }, { where: { id: reply.id, user_id: req.user.id, status: 'active' }, fields: ['body'] });
    if (!n) return res.status(404).json({ error: 'Not found' });
    const fresh = await ForumReply.findByPk(reply.id, { include: [{ model: User, attributes: ['name'] }] });
    if (!fresh) return res.status(404).json({ error: 'Not found' });
    res.json({ reply: forumItemView(fresh.toJSON(), req.user.id) });
  } catch (err) { (console.error('[misc]', err), res.status(500).json({ error: 'Something went wrong' })); }
});

forumRouter.delete('/replies/:id', auth, forumWriteLimiter, [fIdParam], async (req, res) => {
  if (fInvalid(req, res)) return;
  try {
    const reply = await ForumReply.findByPk(req.params.id);
    if (!reply) return res.status(404).json({ error: 'Not found' });
    const mine = reply.user_id === req.user.id;
    if (!mine && !isAdmin(req.user)) return res.status(404).json({ error: 'Not found' });
    const done = await sequelize.transaction(async (transaction) => {
      if (mine && !(await ForumPost.count({ where: { id: reply.post_id, status: 'active' }, transaction }))) return false;   // same rule as edit
      const where = { id: reply.id, status: 'active', ...(mine ? { user_id: req.user.id } : {}) };
      const n = mine ? await ForumReply.destroy({ where, transaction }) : (await ForumReply.update({ status: 'removed' }, { where, transaction }))[0];
      if (!n) return false;
      if (mine) await ForumVote.destroy({ where: { target_id: reply.id }, transaction });
      await dropReplyCount(reply.post_id, 1, transaction);
      return true;
    });
    if (!done) return res.status(404).json({ error: 'Not found' });
    if (!mine) await audit(req, { action: 'forum.moderate', target_type: 'forum_reply', target_id: reply.id, before: { status: 'active' }, after: { status: 'removed' } });
    res.json({ deleted: true, ...(mine ? {} : { moderated: true }) });
  } catch (err) { (console.error('[misc]', err), res.status(500).json({ error: 'Something went wrong' })); }
});

// ════════════════════════════════════════════════════════════════════════════
// STUDY ROUTES
// ════════════════════════════════════════════════════════════════════════════
const studyRouter = require('express').Router();

studyRouter.get('/notes', optionalAuth, async (req, res) => {
  try {
    const { exam_id, subject, type, page = 1, limit = 20 } = req.query;
    const where = req.user ? { [Op.or]: [{ is_public: true }, { created_by: req.user.id }] } : { is_public: true };
    if (exam_id) where.exam_category_id = exam_id;
    if (subject) where.subject = subject;
    if (type) where.type = type;
    const notes = await StudyNote.findAndCountAll({
      where, order: [['created_at', 'DESC']], limit: parseInt(limit), offset: (page - 1) * parseInt(limit),
      attributes: { exclude: ['content'] },
    });
    res.json({ notes: notes.rows, total: notes.count });
  } catch (err) { (console.error('[misc]', err), res.status(500).json({ error: 'Something went wrong' })); }
});

studyRouter.get('/notes/:id', auth, async (req, res) => {
  try {
    const note = await StudyNote.findByPk(req.params.id);
    if (!note) return res.status(404).json({ error: 'Not found' });
    if (!note.is_public && note.created_by !== req.user.id) return res.status(404).json({ error: 'Not found' });
    await note.increment('views');
    res.json({ note });
  } catch (err) { (console.error('[misc]', err), res.status(500).json({ error: 'Something went wrong' })); }
});

// No provider key, or the provider failed (quota, outage, bad output): a 503 the UI can word, not a bare 500.
const AI_UNAVAILABLE = { error: 'AI is busy or unavailable right now. Please try again in a little while.', reason: 'ai_unavailable' };

// The topic goes into an LLM prompt AND a cache key: one line of plain text, 2-200 characters (newlines, quotes, backticks and control characters are
// what a prompt-injection payload is built from, so they are turned into spaces), and the exam / language are checked, not trusted.
const noteRules = [
  body('topic').isString().withMessage('Topic required').bail().customSanitizer(v => v.replace(/[\u0000-\u001f\u007f"`\\]+/g, ' ').replace(/\s+/g, ' ').trim()).isLength({ min: 2, max: 200 }).withMessage('Topic must be 2 to 200 characters'),
  body('exam_category_id').optional({ values: 'null' }).isString().matches(/^[A-Za-z0-9_-]{1,30}$/).withMessage('Invalid exam'),
  body('language').optional({ values: 'null' }).isString().isIn(['en', 'hi']).withMessage('Invalid language'),
];
studyRouter.post('/ai-note', auth, noteRules, async (req, res) => {
  try {
    const bad = validationResult(req); if (!bad.isEmpty()) return res.status(400).json({ error: bad.array()[0].msg });
    const { topic, exam_category_id, language } = req.body;

    let content;
    try { content = await generateStudyNote({ topic, examName: catalogueName(exam_category_id) || 'competitive exams', language: language || 'en' }); }
    catch (aiErr) { console.error('[misc] ai-note provider:', aiErr.message); return res.status(503).json(AI_UNAVAILABLE); }

    const note = await StudyNote.create({
      exam_category_id, topic,
      subject: content.subject || 'General',
      content, language: language || 'en',
      type: 'ai_generated', is_public: false,
      created_by: req.user.id,
    });

    res.json({ note: { ...note.toJSON(), content } });
  } catch (err) { (console.error('[misc]', err), res.status(500).json({ error: 'Something went wrong' })); }
});

// ════════════════════════════════════════════════════════════════════════════
// AI TUTOR CHAT
// ════════════════════════════════════════════════════════════════════════════
const tutorRouter = require('express').Router();

tutorRouter.post('/chat', auth, async (req, res) => {
  try {
    // Plan feature (payments.js PLANS[*].tutor): Monthly Plus and above, or a free user inside the free-test window. Before any provider call.
    if (!tutorAllowed(req.user)) return res.status(403).json({ error: 'AI Tutor is included in Monthly Plus and above', reason: 'plan_required' });
    const { messages, error } = sanitizeTutorMessages(req.body.messages);
    if (error) return res.status(400).json({ error });
    const examName = catalogueName((req.user.target_exams || [])[0]) || 'competitive exams';
    // No name/email/phone to the AI provider — see utils/tutorContext.js.
    let reply;
    try { reply = await chatWithTutor({ messages, examName, userContext: { plan: req.user.plan_type, total_tests: req.user.total_tests } }); }
    catch (aiErr) { console.error('[misc] tutor provider:', aiErr.message); return res.status(503).json(AI_UNAVAILABLE); }
    res.json({ reply });
  } catch (err) { (console.error('[misc]', err), res.status(500).json({ error: 'Something went wrong' })); }
});

// ════════════════════════════════════════════════════════════════════════════
// ADMIN ROUTES
// ════════════════════════════════════════════════════════════════════════════
const adminRouter = require('express').Router();
// metadata.refund_due is written by routes/payments.js markRefundDue. metadata is a string on some dialects.
const refundDue = (t) => { let m = t.metadata; if (typeof m === 'string') { try { m = JSON.parse(m); } catch { m = null; } } return !!(m && m.refund_due); };

adminRouter.get('/stats', adminAuth, async (req, res) => {
  try {
    const { sequelize } = require('../models');
    const today = new Date(); today.setHours(0, 0, 0, 0);
    const [totalUsers, newToday, totalAttempts, attemptsToday, activeContests, totalRevenue] = await Promise.all([
      User.count({ where: notDeleted }), // deleted (anonymised) rows are not users; new_users_today stays a signup count
      User.count({ where: { created_at: { [Op.gte]: today } } }),
      ExamAttempt.count({ where: { status: 'submitted' } }),
      ExamAttempt.count({ where: { status: 'submitted', submitted_at: { [Op.gte]: today } } }),
      Contest.count({ where: { status: { [Op.in]: ['live', 'registration_open'] } } }),
      // A payment captured after its account was deleted is owed back (routes/payments.js), not revenue.
      Transaction.findAll({ where: { status: 'success' }, attributes: ['amount_with_gst', 'metadata'] })
        .then(rows => rows.reduce((sum, t) => sum + (refundDue(t) ? 0 : (t.amount_with_gst || 0)), 0)),
    ]);
    res.json({ total_users: totalUsers, new_users_today: newToday, total_attempts: totalAttempts, attempts_today: attemptsToday, active_contests: activeContests, total_revenue: totalRevenue });
  } catch (err) { (console.error('[misc]', err), res.status(500).json({ error: 'Something went wrong' })); }
});

const aInvalid = (req, res) => { const e = validationResult(req); if (e.isEmpty()) return false; res.status(400).json({ error: e.array()[0].msg }); return true; };
const aFail = (res) => (err) => (console.error('[misc]', err), res.status(500).json({ error: 'Something went wrong' }));
const likeEsc = (v) => String(v).replace(/[!%_]/g, c => '!' + c); // `!` is the ESCAPE char: backslash means different things in MySQL and SQLite string literals

adminRouter.get('/users', adminAuth, [
  query('page').optional().not().isArray().bail().isInt({ min: 1, max: 10000 }).toInt(),
  query('limit').optional().not().isArray().bail().isInt({ min: 1, max: 100 }).toInt(),
  query('search').optional().isString().isLength({ max: 100 }),
], async (req, res) => {
  if (aInvalid(req, res)) return;
  try {
    const { sequelize } = require('../models');
    const { page = 1, limit = 20, search } = req.query;
    const where = { ...notDeleted }; // deleted accounts are not listed (they hold no person to manage)
    if (search) { const like = sequelize.escape(`%${likeEsc(search)}%`); where[Op.or] = [sequelize.literal(`name LIKE ${like} ESCAPE '!'`), sequelize.literal(`email LIKE ${like} ESCAPE '!'`)]; }
    const users = await User.findAndCountAll({
      where, order: [['created_at', 'DESC']],
      limit, offset: (page - 1) * limit,
      attributes: { exclude: ['password_hash', 'otp', 'refresh_token', 'reset_token'] },
    });
    // tests_remaining stays the STORED number (the edit form writes it back); tests_usable is what the student can actually spend (0 once a pack has ended).
    res.json({ users: users.rows.map(u => ({ ...u.toJSON(), tests_usable: testsLeft(u), pack_expired: packExpired(u) })), total: users.count });
  } catch (err) { aFail(res)(err); }
});

// Replaced by PATCH below: the PUT took role/plan_type from any admin, unvalidated, on any row.
adminRouter.put('/users/:id', adminAuth, (req, res) => res.status(410).json({ error: 'Use PATCH /api/admin/users/:id' }));

// Allow-list: plan_type, tests_remaining, is_verified, role; anything else in the body is ignored. role and plan_type are
// superadmin-only, but only when the value actually changes (the UI form sends all four fields back unchanged).
// 'elite' is retired from sale (payments.js PLANS) but stays valid here: it is still a users.plan_type value, and the edit form sends it back unchanged.
const PLANS = ['free', 'starter', 'monthly', 'plus', 'semester', 'annual', 'elite'];
adminRouter.patch('/users/:id', adminAuth, adminWriteLimiter, [
  param('id').isString().isUUID(),
  body('plan_type').optional().isString().isIn(PLANS),
  body('tests_remaining').optional().not().isArray().bail().isInt({ min: 0, max: 10000 }).toInt(),
  body('is_verified').optional().not().isArray().bail().isBoolean({ strict: true }).toBoolean(),
  body('role').optional().isString().isIn(['student', 'admin', 'superadmin']),
  body('reason').optional().isString().bail().trim().isLength({ max: 255 }),   // audit trail only; never stored on the user
], async (req, res) => {
  if (aInvalid(req, res)) return;
  try {
    const { sequelize } = require('../models');
    const fields = ['plan_type', 'tests_remaining', 'is_verified', 'role'].filter(k => req.body[k] !== undefined);
    if (!fields.length) return res.status(400).json({ error: 'Nothing to update' });
    const out = await sequelize.transaction(async (t) => {
      const user = await User.findByPk(req.params.id, { transaction: t, lock: t.LOCK.UPDATE });
      if (!user) return { code: 404, body: { error: 'Not found' } };
      if (isDeleted(user)) return { code: 409, body: { error: 'Account is deleted', reason: 'account_deleted' } };
      const changes = {}; for (const k of fields) if (user[k] !== req.body[k]) changes[k] = req.body[k];
      if (('plan_type' in changes || 'role' in changes) && req.user.role !== 'superadmin') return { code: 403, body: { error: 'Superadmin access required', reason: 'superadmin_required' } };
      // A plain admin may grant at most 500 credits, never to their own account (spec §4.3); superadmin is uncapped (10000 via validator).
      if ('tests_remaining' in changes && req.user.role !== 'superadmin') {
        if (user.id === req.user.id) return { code: 403, body: { error: 'You cannot change your own credits', reason: 'own_credits' } };
        if (changes.tests_remaining > 500) return { code: 403, body: { error: 'Superadmin access required above 500 credits', reason: 'superadmin_required' } };
      }
      if ('role' in changes) {
        if (user.id === req.user.id) return { code: 403, body: { error: 'You cannot change your own role', reason: 'own_role' } };
        if (user.role === 'superadmin') { // lock the superadmin rows so two concurrent demotions cannot leave none
          const others = (await User.findAll({ where: { role: 'superadmin', id: { [Op.ne]: user.id }, ...notDeleted }, attributes: ['id'], transaction: t, lock: t.LOCK.UPDATE })).length;
          if (!others) return { code: 409, body: { error: 'Cannot remove the last superadmin', reason: 'last_superadmin' } };
        }
      }
      if (Object.keys(changes).length) {
        // Fail closed: the audit row is inserted in THIS transaction, so if it cannot be written the change rolls back (500).
        const before = Object.fromEntries(Object.keys(changes).map(k => [k, user[k]]));
        // A credit grant to a free account whose free window already closed would be dead credit: reopen the window (30 days from now).
        const reopen = 'tests_remaining' in changes && changes.tests_remaining > user.tests_remaining ? reopenedDeadline({ ...user.get(), plan_type: changes.plan_type ?? user.plan_type }) : null;
        await user.update(changes, { transaction: t, fields: Object.keys(changes) });
        if (reopen) await user.update({ free_tests_expire_at: reopen }, { transaction: t, fields: ['free_tests_expire_at'] });
        await audit(req, { action: 'role' in changes ? 'user.role' : 'plan_type' in changes ? 'user.plan' : 'user.update', target_type: 'user', target_id: user.id, before, after: changes, reason: req.body.reason }, { transaction: t });
      }
      return { code: 200 };
    });
    if (out.code !== 200) return res.status(out.code).json(out.body);
    // Re-read without the credentials — the raw instance carries password_hash,
    // refresh_token and otp, and refresh_token is a live impersonation token.
    const safe = await User.findByPk(req.params.id, { attributes: { exclude: ['password_hash', 'otp', 'refresh_token', 'reset_token'] } });
    res.json({ user: safe });
  } catch (err) { aFail(res)(err); }
});

adminRouter.get('/transactions', adminAuth, [
  query('page').optional().not().isArray().bail().isInt({ min: 1, max: 10000 }).toInt(),
  query('limit').optional().not().isArray().bail().isInt({ min: 1, max: 100 }).toInt(),
  query('status').optional().isString().isIn(['pending', 'success', 'failed', 'refunded']),
  query('refund_due').optional().isString().isIn(['true', 'false']),
], async (req, res) => {
  if (aInvalid(req, res)) return;
  try {
    const { Transaction: Tx, sequelize } = require('../models');
    const { page = 1, limit = 20, status, refund_due } = req.query;
    const where = {};
    if (status) where.status = status;
    // ?refund_due=true: payments captured after the account was deleted, to refund by hand. Tested on
    // refund_due_at (a string) being present, which JSON_EXTRACT answers the same on MySQL, TiDB and SQLite.
    // The path is a literal: Sequelize escapes a plain '$' string to '$$', which is not a JSON path.
    if (refund_due === 'true') where[Op.and] = [sequelize.where(sequelize.fn('JSON_EXTRACT', sequelize.col('Transaction.metadata'), sequelize.literal("'$.refund_due_at'")), { [Op.ne]: null })];
    const transactions = await Tx.findAndCountAll({
      where, order: [['created_at', 'DESC']],
      limit, offset: (page - 1) * limit,
      include: [{ model: User, attributes: ['name', 'email'] }],
    });
    res.json({ transactions: transactions.rows.map(t => ({ ...t.toJSON(), refund_due: refundDue(t) })), total: transactions.count });
  } catch (err) { (console.error('[misc]', err), res.status(500).json({ error: 'Something went wrong' })); }
});

// Contest fields an admin may set. PUT leaves out enrollment_fee (money for people already enrolled), generated_exam_id and
// results_published (set by the contest flow itself); POST sets the fee once, at creation.
const contestRules = (create) => [
  body('title')[create ? 'exists' : 'optional']().isString().trim().isLength({ min: 1, max: 200 }),
  body('exam_category_id').optional().isString().isLength({ min: 1, max: 30 }),
  body('scheduled_at')[create ? 'exists' : 'optional']().isString().isISO8601(),
  body('duration_minutes').optional().not().isArray().bail().isInt({ min: 1, max: 600 }).toInt(),
  ...(create ? [body('enrollment_fee').optional().not().isArray().bail().isInt({ min: 0, max: 100000 }).toInt()] : [body('status').optional().isString().isIn(['upcoming', 'registration_open', 'live', 'completed', 'cancelled']), body('max_participants').optional().not().isArray().bail().isInt({ min: 1, max: 1000000 }).toInt()]),
  body('prize_description').optional({ nullable: true }).custom(v => typeof v === 'string' ? v.length <= 2000 : (v && typeof v === 'object' && JSON.stringify(v).length <= 2000)).withMessage('prize_description too long or invalid'),
];
adminRouter.post('/contests', adminAuth, contestRules(true), async (req, res) => {
  if (aInvalid(req, res)) return;
  try {
    const { title, exam_category_id, scheduled_at, duration_minutes, enrollment_fee, prize_description } = req.body;
    const contest = await Contest.create({ title, exam_category_id, scheduled_at, duration_minutes: duration_minutes || 60, enrollment_fee: enrollment_fee || 11, prize_description, status: 'upcoming' });
    await audit(req, { action: 'contest.create', target_type: 'contest', target_id: contest.id, before: {}, after: contest.get({ clone: true }) });
    res.status(201).json({ contest });
  } catch (err) { aFail(res)(err); }
});

// Every contest, newest start first, for the admin list (the student list hides switched-off, cancelled and draft contests).
adminRouter.get('/contests', adminAuth, adminReadLimiter, [
  query('page').optional().not().isArray().bail().isInt({ min: 1, max: 10000 }).toInt(),
  query('limit').optional().not().isArray().bail().isInt({ min: 1, max: 100 }).toInt(),
  query('status').optional().isString().bail().isIn(['upcoming', 'registration_open', 'live', 'completed', 'cancelled']),
], async (req, res) => {
  if (aInvalid(req, res)) return;
  try {
    const { page = 1, limit = 20, status } = req.query;
    const r = await Contest.findAndCountAll({ where: status ? { status } : {}, order: [['scheduled_at', 'DESC'], ['id', 'DESC']], limit, offset: (page - 1) * limit });
    const counts = r.rows.length ? await ContestEnrollment.findAll({ where: { contest_id: r.rows.map(c => c.id) }, attributes: ['contest_id', [require('../models').sequelize.fn('COUNT', '*'), 'n']], group: ['contest_id'], raw: true }) : [];
    const n = new Map(counts.map(c => [c.contest_id, Number(c.n)]));
    res.json({ contests: r.rows.map(c => ({ ...c.toJSON(), participant_count: n.get(c.id) || 0 })), total: r.count, page, limit });
  } catch (err) { aFail(res)(err); }
});

adminRouter.put('/contests/:id', adminAuth, [param('id').isString().isUUID(), ...contestRules(false)], async (req, res) => {
  if (aInvalid(req, res)) return;
  try {
    const contest = await Contest.findByPk(req.params.id);
    if (!contest) return res.status(404).json({ error: 'Not found' });
    const fields = ['title', 'exam_category_id', 'scheduled_at', 'duration_minutes', 'status', 'max_participants', 'prize_description'].filter(k => req.body[k] !== undefined);
    const before = contest.get({ clone: true });
    await contest.update(Object.fromEntries(fields.map(k => [k, req.body[k]])), { fields });
    await audit(req, { action: 'contest.update', target_type: 'contest', target_id: contest.id, before, after: contest.get({ clone: true }) });
    res.json({ contest });
  } catch (err) { aFail(res)(err); }
});

// Superadmin only: one call writes a row for, and pushes to, every user.
adminRouter.post('/notifications/broadcast', superadminAuth, adminWriteLimiter, [
  body('title').isString().trim().isLength({ min: 1, max: 100 }),
  body('body').isString().trim().isLength({ min: 1, max: 500 }),
  body('type').optional().isString().isIn(['exam_reminder', 'result_ready', 'contest_result', 'plan_expiry', 'referral_bonus', 'badge_earned', 'system', 'exam_ready', 'test_unfinished']),
  body('user_filter').optional({ nullable: true }).isObject(),
  body('user_filter.plan').optional().isString().isIn(PLANS),
], async (req, res) => {
  if (aInvalid(req, res)) return;
  try {
    const { title, body, type = 'system', user_filter } = req.body;
    const where = { ...notDeleted }; // never write notifications for deleted accounts
    if (user_filter?.plan) where.plan_type = user_filter.plan;
    const users = await User.findAll({ where, attributes: ['id'] });
    const ids = users.map(u => u.id);

    // One insert for the rows and one query for the tokens, rather than a
    // notify() per user. The old shape fired N inserts + N token lookups +
    // N*devices FCM calls concurrently against a 5-connection pool, which at
    // any real user count exhausts it and times out mid-broadcast.
    await Notification.bulkCreate(ids.map(id => ({ user_id: id, type, title, body })));
    // The in-app rows above are already committed, so a push problem (e.g. device_tokens missing on a DB_SYNC=none
    // database) must not turn into a 500: the admin would retry and every user would get the notification again.
    let push_skipped = false;
    if (ids.length) {
      try {
        const devices = await DeviceToken.findAll({ where: { user_id: ids }, attributes: ['token'] });
        if (devices.length) {
          sendPush({ tokens: devices.map(d => d.token), title, body, data: { type } })
            .catch(err => console.error('[broadcast] push failed:', err.message));
        }
      } catch (err) { push_skipped = true; console.error('[broadcast] device token lookup failed, push skipped:', err.parent?.code || err.name); }
    }
    await audit(req, { action: 'broadcast.send', target_type: 'broadcast', before: {}, after: { type, plan: user_filter?.plan || 'all', title_len: title.length, body_len: body.length, recipients: users.length } });   // lengths and audience, never the text
    res.json({ sent: users.length, ...(push_skipped ? { push_skipped: true } : {}) });
  } catch (err) { (console.error('[misc]', err), res.status(500).json({ error: 'Something went wrong' })); }
});

// Why push is or isn't working, without a shell on the production box. Push is
// best-effort everywhere it is called from — notify() fires it unawaited and
// swallows the error — so a missing env var or a bad service-account key looks
// exactly like "nobody has notifications on". This tells them apart.
// Why verification mails are or are not arriving. Sending is fire-and-forget everywhere
// else, so a revoked Gmail app password looks exactly like "the code never came". Same
// rules as /push/status: admin only, rate-limited (each call opens an SMTP connection),
// booleans and the provider's own error text, never the credentials.
adminRouter.get('/mail/status', diagnosticLimiter, adminAuth, async (req, res) => {
  try { res.json(await mailStatus()); }
  catch (err) { (console.error('[misc]', err), res.status(500).json({ error: 'Something went wrong' })); }
});

// Sample data for POST /admin/test-mail. Everything except the admin's own name is invented and obviously a sample. The OTP and the
// reset token are dummies that no flow will accept: nothing is written to any user row, and no real code or token is ever built here.
// Built per call, so the invoice follows the current GST_RATE.
const TEST_MAILS = {
  otp: (n) => emailTemplates.otp(n, '000000'),
  invoice: (n) => { const total = amountWithTax(100); return emailTemplates.invoice(n, { number: 'TEST-0001', date: new Date(), description: 'Sample plan (test mail)', testsAdded: 10, validTill: 'No end date', amount: 100, gst: total - 100, gstRate: gstRate(), total, paymentId: 'pay_SAMPLE_NOT_REAL' }); },
  resetPassword: (n) => emailTemplates.resetPassword(n, 'sample-token-not-valid'),
  accountDeleted: () => emailTemplates.accountDeleted(),
  googleLinked: (n) => emailTemplates.googleLinked(n),
  passwordChanged: (n) => emailTemplates.passwordChanged(n),
};
// Where test mails go: the one fixed inbox in TEST_MAIL_TO when it is set (the seeded admin address may not be a real inbox), else the caller's own
// address. Read from the environment per call; the request has no say in it. A set-but-malformed value yields null, so nothing is sent anywhere.
const SINGLE_ADDRESS = /^[^\s@,;:<>()[\]"'\\]+@[^\s@,;:<>()[\]"'\\]+\.[^\s@,;:<>()[\]"'\\]+$/;
const testMailTo = (user) => { const v = String(process.env.TEST_MAIL_TO ?? '').replace(/^[ \t]+|[ \t]+$/g, ''); if (v === '') return user.email; return v.length <= 254 && SINGLE_ADDRESS.test(v) ? v : null; };   // spaces/tabs around a pasted value are forgiven; a newline or inner whitespace is not
const maskTo = (a) => { const [l, d] = a.split('@'); return `${l.length > 2 ? l[0] + '*****' + l[l.length - 1] : l[0] + '*****'}@${d}`; };   // n*****a@gmail.com, never the full address
// Sends one sample mail so the founder can look at each email without taking an exam. Deliberately takes no recipient: an endpoint that mails
// arbitrary text to an arbitrary address is a spam relay (same rule as /push/test). 10 per hour per admin.
adminRouter.post('/test-mail', adminAuth, testMailLimiter, [
  body('template').isString().isIn(Object.keys(TEST_MAILS)).withMessage('Unknown template'),
], async (req, res) => {
  if (aInvalid(req, res)) return;
  const { template } = req.body;
  let out; const to = testMailTo(req.user);
  if (!to) { console.error('[test-mail] TEST_MAIL_TO is set but is not a single valid email address; nothing was sent'); out = { sent: false, reason: 'bad_test_mail_to' }; }
  else try {
    const mail = TEST_MAILS[template](req.user.name);
    const r = await withTimeout(sendMail({ to, ...mail, subject: `[TEST] ${mail.subject}` }), 10000, 'timed out after 10s');   // an SMTP host that never answers must not hang the admin
    out = r && r.sent ? { sent: true, to: maskTo(to) } : { sent: false, reason: (r && r.reason) || 'not_sent', to: maskTo(to) };
  } catch (err) { console.error('[test-mail]', template, redactSecrets(String(err && err.message)).replace(new RegExp(to.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), '***').slice(0, 200)); out = { sent: false, reason: 'send_failed', to: maskTo(to) }; }   // an SMTP error can quote the recipient
  await audit(req, { action: 'mail.test', target_type: 'test_mail', before: {}, after: { template, outcome: out.sent ? 'sent' : out.reason } });   // after the send, so the row records what happened; best effort, never throws
  res.status(out.reason === 'send_failed' ? 502 : out.reason === 'bad_test_mail_to' ? 500 : 200).json(out);
});

adminRouter.get('/push/status', diagnosticLimiter, adminAuth, async (req, res) => {
  try {
    const [diag, total, mine] = await Promise.all([
      pushDiagnostics(),
      DeviceToken.count(),
      DeviceToken.count({ where: { user_id: req.user.id } }),
    ]);
    // device_tokens.total === 0 with configured === true means the server is
    // fine and no app has ever registered — an APK built before push existed,
    // or notification permission denied on every device.
    res.json({ ...diag, device_tokens: { total, mine } });
  } catch (err) { (console.error('[misc]', err), res.status(500).json({ error: 'Something went wrong' })); }
});

// Sends a real push, end to end, to the caller's OWN devices only. Deliberately
// takes no user_id: an admin-only endpoint that pushes arbitrary text to an
// arbitrary user is a broadcast tool with no audit trail, and /notifications/
// broadcast already covers the legitimate case.
adminRouter.post('/push/test', diagnosticLimiter, adminAuth, async (req, res) => {
  try {
    const devices = await DeviceToken.findAll({ where: { user_id: req.user.id }, attributes: ['token'] });
    if (!devices.length) return res.json({ devices: 0, sent: 0, failed: [], hint: 'No device registered for this account. Open the Android app, sign in as this user, and allow notifications.' });

    const result = await sendPush({
      tokens: devices.map(d => d.token),
      title: 'RankDesk test',
      body: 'Push is working. 🎉',
      data: { type: 'system' },
    });
    // `failed` is the point of this route: without it "0 sent" is the same
    // answer for an unconfigured server, a rejected message and a thrown
    // exchange, which is what made push undiagnosable in the first place.
    res.json({ devices: devices.length, ...result });
  } catch (err) { (console.error('[misc]', err), res.status(500).json({ error: 'Something went wrong' })); }
});

adminRouter.get('/analytics', adminAuth, async (req, res) => {
  try {
    const { sequelize } = require('../models');
    const last30 = new Date(); last30.setDate(last30.getDate() - 30);
    const dailySignups = await User.findAll({
      where: { created_at: { [Op.gte]: last30 } },
      attributes: [[sequelize.fn('DATE', sequelize.col('created_at')), 'date'], [sequelize.fn('COUNT', '*'), 'count']],
      group: [sequelize.fn('DATE', sequelize.col('created_at'))],
      order: [[sequelize.fn('DATE', sequelize.col('created_at')), 'ASC']],
      raw: true,
    });
    const planDistribution = await User.findAll({
      where: { ...notDeleted, role: 'student' }, // customers only: a deleted row is reset to 'free' and would inflate it, and an admin's own 'elite' is not a sale
      attributes: ['plan_type', [sequelize.fn('COUNT', '*'), 'count']],
      group: ['plan_type'], raw: true,
    });
    const examPopularity = await ExamAttempt.findAll({
      where: { status: 'submitted' },
      attributes: ['exam_category_id', [sequelize.fn('COUNT', '*'), 'count']],
      group: ['exam_category_id'], raw: true,
    });
    res.json({ daily_signups: dailySignups, plan_distribution: planDistribution, exam_popularity: examPopularity });
  } catch (err) { (console.error('[misc]', err), res.status(500).json({ error: 'Something went wrong' })); }
});

adminRouter.get('/forum/posts', adminAuth, async (req, res) => {
  try {
    const posts = await ForumPost.findAll({
      include: [{ model: User, attributes: ['name', 'email'] }],
      order: [['is_pinned', 'DESC'], ['created_at', 'DESC']], limit: 50,   // pinned first, so a pin is never pushed off the 50
    });
    res.json({ posts });
  } catch (err) { (console.error('[misc]', err), res.status(500).json({ error: 'Something went wrong' })); }
});

// Moderation only: status and is_pinned. Author, text, votes and counts are not editable here.
adminRouter.put('/forum/posts/:id', adminAuth, [
  param('id').isString().isUUID(),
  body('status').optional().isString().isIn(['active', 'removed', 'flagged']),
  body('is_pinned').optional().not().isArray().bail().isBoolean({ strict: true }).toBoolean(),
], async (req, res) => {
  if (aInvalid(req, res)) return;
  try {
    const post = await ForumPost.findByPk(req.params.id);
    if (!post) return res.status(404).json({ error: 'Not found' });
    const fields = ['status', 'is_pinned'].filter(k => req.body[k] !== undefined);
    const before = { status: post.status, is_pinned: post.is_pinned };
    await post.update(Object.fromEntries(fields.map(k => [k, req.body[k]])), { fields });
    await audit(req, { action: 'forum.moderate', target_type: 'forum_post', target_id: post.id, before, after: post.get({ clone: true }) });
    res.json({ post });
  } catch (err) { (console.error('[misc]', err), res.status(500).json({ error: 'Something went wrong' })); }
});

// Read-only audit log, newest first. A plain admin sees only their own entries, a superadmin sees all (spec §5). No write route exists.
adminRouter.get('/audit', adminAuth, adminReadLimiter, [
  query('page').optional().not().isArray().bail().isInt({ min: 1, max: 10000 }).toInt(),
  query('limit').optional().not().isArray().bail().isInt({ min: 1, max: 100 }).toInt(),
  query('actor_id').optional().isString().bail().isUUID(),
  query('action').optional().isString().bail().isLength({ max: 48 }).matches(/^[a-z_]+\.[a-z_]+$/),
  query('target_type').optional().isString().bail().matches(/^[a-z_]{1,32}$/),
  query('target_id').optional().isString().bail().isLength({ min: 1, max: 64 }).matches(/^[A-Za-z0-9_.:-]+$/),
], async (req, res) => {
  if (aInvalid(req, res)) return;
  try {
    const { page = 1, limit = 20, actor_id, action, target_type, target_id } = req.query;
    const where = {};
    if (req.user.role !== 'superadmin') { // own rows only; asking for someone else's is an empty list, not an error that confirms they exist
      if (actor_id && actor_id.toLowerCase() !== String(req.user.id).toLowerCase()) return res.json({ entries: [], total: 0, page, limit });
      where.actor_id = req.user.id;
    } else if (actor_id) where.actor_id = actor_id.toLowerCase();   // CHAR(36) BINARY compares case-sensitively; ids are stored lowercase
    if (action) where.action = action;
    if (target_type) where.target_type = target_type;
    if (target_id) where.target_id = target_id;
    const r = await AdminAuditLog.findAndCountAll({ where, order: [['created_at', 'DESC'], ['id', 'DESC']], limit, offset: (page - 1) * limit });
    res.json({ entries: r.rows, total: r.count, page, limit });
  } catch (err) { aFail(res)(err); }
});

// API monitoring (docs/admin-portal.md 4.5): per-route hits, errors and latency from api_metrics_hourly. Read-only, counts per server instance;
// the last ~60 s may be missing and p95 is estimated from latency buckets. No user data exists in the table. Empty (not an error) while the table has no rows;
// 500 only if the table itself is missing (docs/migrations/2026-10-api-metrics.sql).
adminRouter.get('/api-stats', adminAuth, adminReadLimiter, [
  query('range').optional().isString().bail().isIn(['1d', '7d', '30d']).withMessage('range must be 1d, 7d or 30d'),
], async (req, res) => {
  if (aInvalid(req, res)) return;
  try { res.json(await require('../utils/apiStats').stats(req.query.range || '1d')); } catch (err) { aFail(res)(err); }
});

module.exports = { userRouter, contestRouter, forumRouter, studyRouter, tutorRouter, adminRouter };
