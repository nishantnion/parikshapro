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
const { body, validationResult } = require('express-validator');
const M = require('../models');
const { authAllowDeleted, isDeleted, deletedEmailFor } = require('../middleware/auth');
const { deleteAccountUserLimiter, deleteAccountIpLimiter } = require('../middleware/limiters');
const { sendMail, emailTemplates } = require('../utils/email');
const { clearRankingCache } = require('./rankings');
const { wipeAccount, optional } = require('../utils/wipeAccount');
const { settleFlags } = require('./olympiad');

const BCRYPT_ROUNDS = Number(process.env.BCRYPT_ROUNDS) || 10;
// A password-less row (none can be created through the API today; only a hand-inserted one) is
// treated exactly like a wrong password, at the same cost: such an account must email support.
let dummy; const dummyHash = () => (dummy ||= bcrypt.hashSync('no-password-timing-guard', BCRYPT_ROUNDS));

const RETAINED = {
  retained: ['transactions', 'subscriptions'],
  note: 'In our own records, payment records are kept for accounting without your name or email. A one-way keyed fingerprint of your email is also kept, so the sign-up offer cannot be claimed twice. The payment processor (Razorpay) keeps its own record of the payment. Everything else has been deleted.',
};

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
      const r = await wipeAccount(uid, transaction, { email: deletedEmailFor(oldEmail), password_hash: scrambled }); // utils/wipeAccount.js: the whole delete, unchanged
      if (!r.already) flaggedBank = r.flaggedBank;
      return r.already;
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
      sendMail({ to: oldEmail, ...emailTemplates.accountDeleted() }).catch(() => console.error(`[account] deletion email failed for user ${uid}`));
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
