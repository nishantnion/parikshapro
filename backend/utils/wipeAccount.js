// The body of "delete my account", shared by DELETE /user/account (routes/account.js) and by Google sign-in retiring an unverified row
// (routes/auth.js /google). Moved here unchanged; see the long comment at the top of routes/account.js for what is deleted and what is kept.
//
// Runs INSIDE the caller's transaction. The caller decides what the row becomes: `email` is the placeholder (deletedEmailFor for a real
// deletion, which registers the address in the returning-address registry; retiredEmail for a retirement, which does NOT) and
// `password_hash` a hash nobody knows. Returns { already, flaggedBank }: already = the row was anonymised before (a concurrent call), and
// flaggedBank = question_bank ids whose open-flag count the caller recounts after commit.
const { Op } = require('sequelize');
const M = require('../models');
const { isDeleted } = require('../middleware/auth');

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

// Has this row ever taken money, or does it hold a plan? Payment needs no e-mail verification (/payments/create-order and /verify only use
// auth), so an unverified account can own a paid pack. Money signals only (never tests_remaining, which a sign-up gift also sets):
//  - plan_type other than 'free', or a plan_expiry;
//  - a Transaction with status success or refunded, one carrying a razorpay_payment_id (a captured payment, whatever its status now),
//    or one flagged metadata.refund_due (a late capture the books owe back).
// A `pending` / `failed` order with no payment id never took money and does not count; a capture arriving for it LATER is caught by the
// PAID AFTER DELETION path in routes/payments.js (the row is on the deleted-marker domain), which marks it refund_due.
const hasPaid = async (u, t) => {
  if ((u.plan_type && u.plan_type !== 'free') || u.plan_expiry) return true;
  for (const tx of await M.Transaction.findAll({ where: { user_id: u.id }, attributes: ['status', 'razorpay_payment_id', 'metadata'], ...t })) {
    let meta = tx.metadata; if (typeof meta === 'string') { try { meta = JSON.parse(meta); } catch { meta = {}; } }
    if (['success', 'refunded'].includes(tx.status) || tx.razorpay_payment_id || (meta && meta.refund_due)) return true;
  }
  return false;
};

// `expect` (optional, used by Google sign-in retiring an UNVERIFIED row): { email } the address the caller saw. Re-checked UNDER the row lock, because
// the caller read the row earlier and a verify-email, an admin edit or a purchase may have landed since. Nothing is written unless the locked row is
// still unverified, still on that address and has never paid; otherwise it returns { blocked: 'changed' | 'purchase' } with the transaction untouched.
const wipeAccount = async (uid, transaction, { email, password_hash, expect }) => {
  const t = { transaction };
  let flaggedBank = []; // question_bank ids the user had flagged, recounted after commit
  const u = await M.User.findByPk(uid, { ...t, lock: transaction.LOCK.UPDATE, attributes: expect ? ['id', 'email', 'is_verified', 'plan_type', 'plan_expiry'] : ['id', 'email'] });
  if (!u || isDeleted(u)) return { already: true, flaggedBank }; // a concurrent double-tap already did it
  if (expect) {
    if (u.email !== expect.email || u.is_verified) return { blocked: 'changed', flaggedBank };
    if (await hasPaid(u, t)) return { blocked: 'purchase', flaggedBank };
  }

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
    name: 'Deleted user', email, password_hash,
    avatar_url: null, state: null, rank_hidden: true, referral_code: null, referred_by: null, google_id: null, google_sub: null,
    otp: null, otp_expires: null, refresh_token: null, reset_token: null, reset_token_expires: null,
    target_exams: [], plan_type: 'free', plan_expiry: null, free_tests_expire_at: null, tests_remaining: 0, contest_credits: 0,
    is_verified: false, test_mode: false, streak: 0, total_tests: 0,
  }, { where: { id: uid }, ...t });
  return { already: false, flaggedBank };
};

module.exports = { wipeAccount, optional };
