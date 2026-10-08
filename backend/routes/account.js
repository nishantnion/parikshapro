// ── DELETE MY ACCOUNT ─────────────────────────────────────────────────────────
// DELETE /api/user/account  { password }   (Google Play: in-app deletion; the Privacy page promises it)
//
// 200 { deleted: true, retained, note }          the account is gone (also for a retry: already: true)
// 400 { error }                                  password missing / not a string (never echoes the value)
// 401 { error, reason: 'wrong_password' }        nothing was changed
// 403 { error, reason: 'not_student' }           admin accounts are removed by the founder, not here
// 429 { error, reason: 'delete_rate_limited' }   5 per user per 15 min, 20 per IP per hour
//
// The user row is ANONYMISED, not deleted, because transactions and subscriptions must be kept for
// accounting and still point at it. Everything else the student created is DELETED. The marker is
// the placeholder email (middleware/auth.js isDeleted) — no schema change. All writes are one
// transaction: either the whole account goes or nothing does.
//
//   users              row kept: name 'Deleted user', email deleted-<keyed email tag>-<random>@deleted.invalid
//                      (middleware/auth.js deletedEmailFor: lets /register spot a returning address), random
//                      password hash, avatar/state/referral code/referred_by/google_id/otp/refresh and
//                      reset tokens cleared, credits and plan zeroed, rank_hidden on
//   transactions       KEPT (accounting): ids, amounts, GST, status, invoice number, Razorpay order and
//                      payment ids. metadata cut down to plan_id / contest_id / description (the
//                      Razorpay invoice link, which shows name and email, is dropped from our copy).
//                      A `pending` one becomes `failed` (bookkeeping only). A late capture is kept
//                      off this row by isDeleted + the conditional credit in routes/payments.js,
//                      which marks it refund_due instead.
//                      Razorpay keeps its own record of every payment; that is outside our control.
//   subscriptions      KEPT (accounting): no personal fields; an active one is marked cancelled
//   exam_attempts, scheduled_exams, generated_exams (theirs), contest_enrollments, forum posts with
//   every reply and vote under them, their replies and votes elsewhere (counters corrected),
//   study_notes created_by them, notifications, device_tokens, mentor_requests, question_flags,
//   user_badges, referrals (either side), usage_counters (scope = their id)   DELETED
const router = require('express').Router();
const bcrypt = require('bcryptjs');
const { v4: uuidv4 } = require('uuid');
const { Op } = require('sequelize');
const { body, validationResult } = require('express-validator');
const M = require('../models');
const { authAllowDeleted, isDeleted, deletedEmailFor } = require('../middleware/auth');
const { deleteAccountUserLimiter, deleteAccountIpLimiter } = require('../middleware/limiters');
const { sendMail } = require('../utils/email');
const { clearRankingCache } = require('./rankings');
const { settleFlags } = require('./olympiad');

const BCRYPT_ROUNDS = Number(process.env.BCRYPT_ROUNDS) || 10;
// A password-less row (none can be created through the API today; only a hand-inserted one) is
// treated exactly like a wrong password, at the same cost: such an account must email support.
let dummy; const dummyHash = () => (dummy ||= bcrypt.hashSync('no-password-timing-guard', BCRYPT_ROUNDS));

const RETAINED = {
  retained: ['transactions', 'subscriptions'],
  note: 'In our own records, payment records are kept for accounting without your name or email. A one-way keyed fingerprint of your email is also kept, so the sign-up offer cannot be claimed twice. The payment processor (Razorpay) keeps its own record of the payment. Everything else has been deleted.',
};
// gst_rate is the rate charged on that order (PR #32): the receipt and the books need it.
// refund_due / refund_due_at / refund_reason (routes/payments.js) are kept so a refund owed is never erased. plan_tests / plan_validity_days /
// plan_price / plan_name are the terms charged on the order (no personal data): kept for the books, and so a late capture on a deleted account
// is still recognised as a deleted account rather than an order without terms.
const KEEP_META = ['plan_id', 'plan_tests', 'plan_validity_days', 'plan_price', 'plan_name', 'contest_id', 'description', 'gst_rate', 'refund_due', 'refund_due_at', 'refund_reason'];

// Tables added by a hand-run migration may not exist on an older database. A missing table holds
// none of this user's data, so skipping it is correct; any other error still aborts the transaction.
const optional = (p) => p.catch((e) => { if (e?.parent?.errno === 1146 || /no such table/i.test(e?.parent?.message || '')) return 0; throw e; });
// Floor at 0: counters are not guaranteed to agree with the vote/reply rows they summarise.
const minus = (col, n) => M.sequelize.literal(`CASE WHEN ${col} > ${Number(n)} THEN ${col} - ${Number(n)} ELSE 0 END`);
const tally = (rows, key) => rows.reduce((m, r) => m.set(r[key], (m.get(r[key]) || 0) + 1), new Map());

router.delete('/account', deleteAccountIpLimiter, deleteAccountUserLimiter, authAllowDeleted, [
  // No upper cap: /register has none, so any password someone signed up with must work here. bcrypt
  // compares only the first 72 bytes, exactly as it did when the hash was made at sign-up.
  body('password').isString().bail().isLength({ min: 1 }),
], async (req, res) => {
  // Idempotent: a retry after a lost 200 must not look like a failure. The JWT proves who they were.
  if (isDeleted(req.user)) return res.json({ deleted: true, already: true, ...RETAINED });
  if (!validationResult(req).isEmpty()) return res.status(400).json({ error: 'Enter your current password.' });
  if (req.user.role !== 'student') return res.status(403).json({ error: 'Admin accounts cannot be deleted from the app.', reason: 'not_student' });
  const uid = req.user.id;
  try {
    const row = await M.User.findByPk(uid, { attributes: ['id', 'name', 'email', 'password_hash'] });
    const ok = await bcrypt.compare(req.body.password, row?.password_hash || dummyHash());
    if (!row || !row.password_hash || !ok) return res.status(401).json({ error: 'That password is not right.', reason: 'wrong_password' });
    // Captured before the row is overwritten; the mail goes out only after the commit, so nobody is
    // ever told their account is gone when the transaction rolled back.
    const oldEmail = row.email;
    const scrambled = await bcrypt.hash(uuidv4() + uuidv4(), BCRYPT_ROUNDS);

    let flaggedBank = []; // question_bank ids the user had flagged, recounted after commit
    const run = () => M.sequelize.transaction(async (transaction) => {
      const t = { transaction };
      const u = await M.User.findByPk(uid, { ...t, lock: transaction.LOCK.UPDATE, attributes: ['id', 'email'] });
      if (!u || isDeleted(u)) return true; // a concurrent double-tap already did it

      // Exams. Flags first: they point at the attempts.
      flaggedBank = ((await optional(M.QuestionFlag.findAll({ where: { user_id: uid }, attributes: ['bank_question_id'], raw: true, ...t }))) || []).map(f => f.bank_question_id);
      await optional(M.QuestionFlag.destroy({ where: { user_id: uid }, ...t }));
      await M.ContestEnrollment.destroy({ where: { user_id: uid }, ...t });
      await M.ExamAttempt.destroy({ where: { user_id: uid }, ...t });
      const sched = (await M.ScheduledExam.findAll({ where: { user_id: uid }, attributes: ['id'], raw: true, ...t })).map(s => s.id);
      if (sched.length) await M.GeneratedExam.destroy({ where: { scheduled_exam_id: sched }, ...t });
      await M.ScheduledExam.destroy({ where: { user_id: uid }, ...t });

      // Forum. Their posts go with everything under them; their replies and votes on other people's
      // posts go too, and those posts' counters come down by exactly what was removed.
      const posts = (await M.ForumPost.findAll({ where: { user_id: uid }, attributes: ['id'], raw: true, ...t })).map(p => p.id);
      const replies = await M.ForumReply.findAll({ where: { [Op.or]: [{ user_id: uid }, ...(posts.length ? [{ post_id: posts }] : [])] }, attributes: ['id', 'post_id'], raw: true, ...t });
      const goneTargets = new Set([...posts, ...replies.map(r => r.id)]);
      const myVotes = (await M.ForumVote.findAll({ where: { user_id: uid }, attributes: ['target_id', 'target_type', 'vote'], raw: true, ...t })).filter(v => !goneTargets.has(v.target_id));
      for (const [id, n] of tally(myVotes.filter(v => v.target_type === 'post' && v.vote === 'up'), 'target_id')) await M.ForumPost.update({ upvotes: minus('upvotes', n) }, { where: { id }, ...t });
      for (const [id, n] of tally(myVotes.filter(v => v.target_type === 'post' && v.vote === 'down'), 'target_id')) await M.ForumPost.update({ downvotes: minus('downvotes', n) }, { where: { id }, ...t });
      for (const [id, n] of tally(myVotes.filter(v => v.target_type === 'reply'), 'target_id')) await M.ForumReply.update({ upvotes: minus('upvotes', n) }, { where: { id }, ...t });
      for (const [id, n] of tally(replies.filter(r => !posts.includes(r.post_id)), 'post_id')) await M.ForumPost.update({ reply_count: minus('reply_count', n) }, { where: { id }, ...t });
      await M.ForumVote.destroy({ where: { [Op.or]: [{ user_id: uid }, ...(goneTargets.size ? [{ target_id: [...goneTargets] }] : [])] }, ...t });
      if (replies.length) await M.ForumReply.destroy({ where: { id: replies.map(r => r.id) }, ...t });
      await M.ForumPost.destroy({ where: { user_id: uid }, ...t });

      // Everything else that is theirs.
      await M.StudyNote.destroy({ where: { created_by: uid }, ...t });
      await M.Notification.destroy({ where: { user_id: uid }, ...t });
      await M.UserBadge.destroy({ where: { user_id: uid }, ...t });
      await M.Referral.destroy({ where: { [Op.or]: [{ referrer_id: uid }, { referee_id: uid }] }, ...t });
      await optional(M.DeviceToken.destroy({ where: { user_id: uid }, ...t }));
      await optional(M.MentorRequest.destroy({ where: { user_id: uid }, ...t }));
      await optional(M.UsageCounter.destroy({ where: { scope: uid }, ...t }));

      // Payments: kept for accounting, detached from the person. An order still open in another tab
      // is marked failed so the books say it never completed. That flip is NOT what stops a late
      // capture being credited (a capture still claims a failed order): the protection is the
      // marker email written below plus the conditional credit in routes/payments.js (PAID AFTER
      // DELETION), which credits only a live row and otherwise writes metadata.refund_due.
      await M.Transaction.update({ status: 'failed' }, { where: { user_id: uid, status: 'pending' }, ...t });
      for (const tx of await M.Transaction.findAll({ where: { user_id: uid }, attributes: ['id', 'metadata'], ...t })) {
        let meta = tx.metadata; if (typeof meta === 'string') { try { meta = JSON.parse(meta); } catch { meta = {}; } }
        const kept = Object.fromEntries(KEEP_META.filter(k => meta && meta[k] !== undefined).map(k => [k, meta[k]]));
        await M.Transaction.update({ metadata: kept }, { where: { id: tx.id }, ...t });
      }
      await M.Subscription.update({ status: 'cancelled' }, { where: { user_id: uid, status: 'active' }, ...t });

      // The row itself. The email is what auth checks, so it is written last, with everything else.
      await M.User.update({
        name: 'Deleted user', email: deletedEmailFor(oldEmail), password_hash: scrambled,
        avatar_url: null, state: null, rank_hidden: true, referral_code: null, referred_by: null, google_id: null,
        otp: null, otp_expires: null, refresh_token: null, reset_token: null, reset_token_expires: null,
        target_exams: [], plan_type: 'free', plan_expiry: null, free_tests_expire_at: null, tests_remaining: 0, contest_credits: 0,
        is_verified: false, test_mode: false, streak: 0, total_tests: 0,
      }, { where: { id: uid }, ...t });
      return false;
    });
    // A double-tap sends two of these at once. On MySQL/TiDB the row lock above serialises them, but a
    // deadlock (1213) or lock-wait timeout (1205) is still possible, and SQLite answers the second
    // writer with SQLITE_BUSY. Each is a rolled-back transaction, so retrying is safe, and the retry
    // re-reads the row under the lock and answers "already deleted".
    const lockError = (e) => e?.name === 'SequelizeTimeoutError' || [1205, 1213].includes(e?.parent?.errno);
    let already;
    for (let i = 1; ; i++) {
      try { already = await run(); break; }
      catch (e) { if (i >= 3 || !lockError(e)) throw e; await new Promise(r => setTimeout(r, 50 * i + Math.random() * 100)); }
    }

    clearRankingCache(); // their attempts are gone; the cached top lists must not show them for another minute
    // question_bank.flag_count means "counting open flags"; theirs are gone, so recount with the same
    // helper the flag routes use. After commit (it reads outside this transaction), best-effort: the
    // next flag or admin action on that question recounts anyway.
    if (!already) for (const id of new Set(flaggedBank)) await settleFlags(id).catch(() => console.error(`[account] flag recount failed for question ${id}`));
    if (!already) {
      console.log(`[account] deleted user ${uid}`);
      sendMail({
        to: oldEmail,
        subject: 'ParikshaPro — your account has been deleted',
        html: '<div style="font-family:sans-serif;padding:24px;"><h2>Your ParikshaPro account has been deleted</h2><p>Your profile, tests, answers, notes and forum posts have been removed. In our own records, payment records are kept for accounting without your name or email. A one-way keyed fingerprint of your email is also kept, so the sign-up offer cannot be claimed twice. The payment processor (Razorpay) keeps its own record of the payment.</p><p>If you did not do this, reply to this email.</p></div>',
      }).catch(() => console.error(`[account] deletion email failed for user ${uid}`));
    }
    res.json({ deleted: true, ...(already ? { already: true } : {}), ...RETAINED });
  } catch (err) {
    // err.message can carry an email (a unique-constraint value); the id and the error class are enough.
    console.error(`[account/delete] user ${uid} failed: ${err?.name} ${err?.parent?.code || ''}`);
    res.status(500).json({ error: 'Could not delete your account right now. Please try again; a retry is safe.' });
  }
});

module.exports = router;
module.exports.optional = optional; // for tests
