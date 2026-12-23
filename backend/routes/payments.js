const router = require('express').Router();
const crypto = require('crypto');
const { body, validationResult } = require('express-validator');
const { auth, DELETED_DOMAIN } = require('../middleware/auth');
const { paymentLimiter } = require('../middleware/limiters');
const { Op } = require('sequelize');
const { sequelize, User, Transaction, Subscription, ContestEnrollment, Contest } = require('../models');
const { sendMail, emailTemplates } = require('../utils/email');
const { notify } = require('../utils/notify');
const { contestsEnabled } = require('../utils/settings');
const { gstRate, amountWithTax, taxOf } = require('../utils/tax');
const { packExpired, testsLeft, userView, packLive, PLAN_RANK } = require('../utils/packTests');

const getRazorpay = () => {
  if (!process.env.RAZORPAY_KEY_ID || process.env.RAZORPAY_KEY_ID === 'your_razorpay_key_id') {
    return null; // Mock mode
  }
  const Razorpay = require('razorpay');
  return new Razorpay({ key_id: process.env.RAZORPAY_KEY_ID, key_secret: process.env.RAZORPAY_KEY_SECRET });
};

// Whether this server is allowed to hand out plans without a real payment.
// Decided here, from the environment — never from the request body. A client
// that could ask for mock mode could buy anything for free.
//
// Opt-in rather than inferred. Keying it off `NODE_ENV !== 'production'` works
// only because the Dockerfile sets NODE_ENV — a plain `node server.js` on a new
// host would have reopened /mock-complete by default.
const isMockMode = () => process.env.ALLOW_MOCK_PAYMENTS === 'true' && !getRazorpay();

// What each plan buys. `tests` is the total it adds to the balance; `tutor` is whether the AI Tutor is part of it (GET /payments/plans
// sends it, and the frontend reads it: nothing client-side hard-codes which plan has the tutor). `elite` is retired from sale but stays
// in the users.plan_type ENUM so old rows stay valid; it has no PLANS row, see paidActive / tutorAllowed for how such a user is treated.
const PLANS = {
  starter:  { tests: 5,   validity_days: 30,   price: 19,  name: 'Starter Pack',     tutor: false },
  monthly:  { tests: 20,  validity_days: 30,   price: 59,  name: 'Monthly Pro',      tutor: false },
  plus:     { tests: 21,  validity_days: 30,   price: 89,  name: 'Monthly Plus',     tutor: true }, // needs 'plus' in the users.plan_type ENUM (docs/migrations/2026-10-plan-plus.sql)
  semester: { tests: 45,  validity_days: 90,   price: 299, name: '3 Month Pack',     tutor: true }, // id kept: the DB enum and old rows say `semester`
  annual:   { tests: 120, validity_days: 365,  price: 699, name: 'Annual Pro',       tutor: true },
};

// A paid plan is active until its expiry; no expiry (an admin-set plan, or the retired elite) counts as active.
const paidActive = (user) => !!user && user.plan_type && user.plan_type !== 'free' && (!user.plan_expiry || new Date(user.plan_expiry) > new Date());

// Pack tests expire with the pack: packExpired / testsLeft / userView / packLive / PLAN_RANK live in utils/packTests.js (no route imports, so notifyJobs can use them).

// Free tests last 30 days from registration (users.free_tests_expire_at). Once it is in the past, and no paid plan is
// active, the balance is unusable. Buying any pack clears the column (activatePlan); from then on the whole balance lives and dies with the pack (packExpired); a free window that had already closed is NOT reopened by buying (activatePlan).
const FREE_TEST_DAYS = 30;
// Mirrors the frontend's PAYMENTS_LIVE (frontend/src/config.js; set both together). Until purchases are open nobody can buy a pack, so an expiring
// free balance would be a countdown to a dead end: while this is false the expiry is NOT enforced (free_tests_expire_at is still stamped at
// registration). Default off. See docs/migrations/README.md for the go-live step that refreshes everyone's deadline.
const paymentsLive = () => process.env.PAYMENTS_LIVE === 'true';
// AI Tutor: while payments are not live, open to everyone (as before; nothing can be bought, so nothing is taken away). Once live: an active plan
// that has tutor:true (a retired plan with no PLANS row keeps it, it was the top tier), or a FREE account (plan_type 'free', never bought) whose free
// window is still open or has no deadline at all (NULL = legacy / backfill skipped = no expiry). Starter and Monthly Pro do not get it, and a lapsed
// pack does not fall back to the free window (plan_type stays on the pack, and buying cleared the deadline).
const tutorAllowed = (user) => {
  if (!paymentsLive()) return true;
  if (paidActive(user)) return PLANS[user.plan_type] ? !!PLANS[user.plan_type].tutor : true;
  return !!user && user.plan_type === 'free' && (!user.free_tests_expire_at || new Date(user.free_tests_expire_at) > new Date());
};
// NULL means "no expiry" (a legacy row, a skipped backfill, a returning address): tests stay usable.
const freeTestsExpired = (user) => paymentsLive() && !!(user && user.free_tests_expire_at && new Date(user.free_tests_expire_at) <= new Date() && !paidActive(user));
// A free account whose window already closed and who is then given tests anyway (referral bonus, admin grant) must not be handed dead credits:
// the new deadline, or null when nothing needs reopening (not free, no deadline, still open).
const reopenedDeadline = (user) => (user && user.plan_type === 'free' && user.free_tests_expire_at && new Date(user.free_tests_expire_at) <= new Date() ? new Date(Date.now() + FREE_TEST_DAYS * 86400000) : null);

// Flip the transaction to success and report whether THIS call was the one that
// did it. Reading the status and then writing it leaves a window where two
// concurrent requests both see `pending` and both activate — /verify racing the
// webhook is the likeliest pair, since they are triggered by the same payment.
// The conditional UPDATE is the lock.
//
// Only `pending` or `failed` can be claimed (a failed attempt followed by a captured retry is normal).
// Never `success` (already done) and never `refunded`: a replayed capture must not re-open a closed
// order. That is also how a refund_due row is closed: after refunding it by hand in the Razorpay
// dashboard, the founder sets it refunded, e.g.
//   UPDATE transactions SET status = 'refunded' WHERE id = '<txn id>';
// (/admin/transactions?refund_due=true lists them; the refund_due marker stays in metadata as history.)
const claimTransaction = async (transaction, paymentId) => {
  const [rows] = await Transaction.update(
    { status: 'success', razorpay_payment_id: paymentId },
    { where: { id: transaction.id, status: { [Op.in]: ['pending', 'failed'] } } }
  );
  return rows === 1;
};

// metadata comes back as a string on some dialects and an object on others
const readMeta = (row) => {
  const raw = row && row.metadata;
  return typeof raw === 'string' ? JSON.parse(raw) : (raw || {});
};

// ── PAID AFTER DELETION ───────────────────────────────────────────────────────
// A payment captured AFTER the account was deleted (routes/account.js): checkout left open in another
// tab, a late webhook. The money is real, so the caller still claims the transaction (`success` with
// its payment id, which accounting and the refund need), but nothing is credited to the anonymised row.
//
// A read-then-credit check is not enough: a deletion committing in between would still be credited.
// So the CREDIT ITSELF is the check: a conditional write on the user row that only matches a live
// account. On MySQL/TiDB it waits for the deletion's row lock and re-evaluates after commit. If it
// matches nothing, the transaction gets a durable refund marker and nothing else happens.
const LIVE = { email: { [Op.notLike]: `%${DELETED_DOMAIN}` } };
const markRefundDue = async (transaction, paymentId, userId, reason) => {
  const fresh = await Transaction.findByPk(transaction.id, { attributes: ['id', 'metadata'] });
  await Transaction.update({ metadata: { ...readMeta(fresh), refund_due: true, refund_due_at: new Date().toISOString(), ...(reason ? { refund_reason: reason } : {}) } }, { where: { id: transaction.id } });
  console.error(reason
    ? `[payments] paid but not activated (${reason}), transaction ${transaction.id} (payment ${paymentId}, user ${userId}), needs manual refund`
    : `[payments] payment for deleted account ${transaction.id} (payment ${paymentId}, user ${userId}), needs manual refund`);
};

// The plan terms the customer was SHOWN and CHARGED for, written onto the transaction by create-order. activatePlan credits from this, never
// from today's PLANS: a price or test count changed between order and payment (or a plan retired) must not give the buyer different terms
// than the amount they paid. Null for an order created before snapshots existed.
const planSnapshot = (m) => {
  const tests = Number(m && m.plan_tests), validity_days = Number(m && m.plan_validity_days), price = Number(m && m.plan_price);
  if (!m || !m.plan_id || !(Number.isInteger(tests) && tests > 0) || !(Number.isInteger(validity_days) && validity_days > 0) || !Number.isFinite(price)) return null;
  return { tests, validity_days, price, name: String(m.plan_name || m.plan_id) };
};

// Contest entry, conditional the same way: the live-row lock and the insert are one transaction, so a
// deletion either runs first (no enrolment, refund marker) or after (and deletes the enrolment).
const enrolIfLive = async ({ user, transaction, metadata, paymentId }) => {
  const ok = await sequelize.transaction(async (t) => {
    const live = await User.findOne({ where: { id: user.id, ...LIVE }, attributes: ['id'], lock: t.LOCK.UPDATE, transaction: t });
    if (!live) return false;
    await ContestEnrollment.findOrCreate({ where: { contest_id: metadata.contest_id, user_id: user.id }, defaults: { payment_id: paymentId }, transaction: t });
    return true;
  });
  if (!ok) await markRefundDue(transaction, paymentId, user.id);
  return ok;
};

// Create a Razorpay invoice for a completed payment and return its short_url.
// Falls back gracefully if Razorpay keys are absent (mock mode).
const createRazorpayInvoice = async ({ user, transaction, plan, expiresAt, paymentId }) => {
  const razorpay = getRazorpay();
  if (!razorpay) return null; // mock mode — skip

  try {
    const invoice = await razorpay.invoices.create({
      type: 'invoice',
      date: Math.floor(Date.now() / 1000),
      receipt: transaction.invoice_number,
      customer: {
        name: user.name,
        email: user.email,
        contact: user.phone || '',
      },
      // Plain receipt while unregistered; the GST line exists only when GST was actually charged on this transaction,
      // so the invoice total always equals what the customer paid.
      description: taxOf(transaction) > 0 ? 'Tax invoice' : 'Payment receipt',
      line_items: [
        {
          name: plan.name,
          description: `${plan.tests} mock tests, valid ${plan.validity_days} days`,
          amount: transaction.amount * 100, // paise, pre-tax
          currency: 'INR',
          quantity: 1,
        },
        ...(taxOf(transaction) > 0 ? [{ name: 'GST', amount: Math.round(taxOf(transaction) * 100), currency: 'INR', quantity: 1 }] : []),
      ],
      tax_id: null,
      sms_notify: 0,
      email_notify: 0, // we send our own branded email
      currency: 'INR',
      payment_id: paymentId && !paymentId.startsWith('MOCK') ? paymentId : undefined,
      notes: {
        invoice_number: transaction.invoice_number,
        plan: plan.name,
        valid_till: istDate(expiresAt),
      },
    });

    return invoice.short_url || null;
  } catch (err) {
    console.error('[Razorpay invoice]', err.message);
    return null;
  }
};

// Activate a plan, send invoice email, and optionally create a Razorpay invoice.
//
// Never throws for "cannot activate": the transaction is already claimed (success), so a 500 would only make Razorpay retry a webhook that can
// never succeed while the customer is out the money. Every such case (no snapshot, a plan id the enum rejects, a write that throws, a deleted
// account) marks the transaction refund_due, credits NOTHING (the credit and the subscription row are one DB transaction) and returns
// { skipped: true, reason }. /admin/transactions?refund_due=true lists them for a manual refund.
// How many times activatePlan re-reads and retries when the row changed under its compare-and-swap (a second purchase / admin edit at the same moment).
const ACTIVATION_TRIES = 6;
// A date as an Indian student reads it (the frontend formats in the reader's zone, which is India); never the server's own zone.
const istDate = (d, opts) => d.toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', ...opts });
const activatePlan = async ({ user, transaction, metadata, paymentId, isMock }) => {
  const fail = async (reason, plan = null) => { await markRefundDue(transaction, paymentId, user.id, reason === 'deleted' ? undefined : reason); return { plan, expiresAt: null, razorpayInvoiceUrl: null, skipped: true, reason }; };
  const plan = planSnapshot(metadata);
  if (!plan) return fail('no_plan_snapshot');

  const expiresAt = new Date();
  expiresAt.setDate(expiresAt.getDate() + plan.validity_days);

  // The credit first, and only onto a live row (see PAID AFTER DELETION). Incremented in SQL rather
  // than from the possibly stale instance the caller loaded; COALESCE because NULL + N is NULL.
  //
  // `credited` is MySQL's affected-rows count, which by default means rows CHANGED, not matched. This
  // relies on the SET always changing a live row: plan_expiry is a fresh timestamp and tests_remaining
  // grows by plan.tests. A plan with 0 tests bought twice within the same second could match and change
  // nothing, read as 0, and be mistaken for a deleted account. planSnapshot refuses 0 tests.
  //
  // STACKING (pack tests expire with the pack, see packExpired). The row is read first and the new values are worked out in JS, NOT in one UPDATE
  // full of CASE expressions: MySQL/TiDB evaluate SET assignments left to right on the already-updated columns, SQLite does not, so a plan_expiry
  // expression that reads plan_type would behave differently per dialect. The write is a compare-and-swap on the columns the decision read
  // (plan_type, plan_expiry, free_tests_expire_at): if any changed meanwhile (a second purchase, an admin edit) nothing is written, the row is read
  // again and the decision redone (a few tries with a short random pause). The tests themselves are still added in SQL, so a concurrent /start charge is never lost.
  // "Running" or "ended" is judged at the moment the student BOUGHT (the order's created_at, but never more than an hour before now): a payment made
  // just before the pack ended whose verify / webhook lands just after still stacks. Dead tests (an ended pack's, or a closed free window's) are NEVER revived:
  //   - a pack still running: the expiry is the LATER of its own and this one (never shortened; no expiry = never expires, stays so), tests add up;
  //     a bigger running pack keeps its plan_type (tutor, levels) ONLY if it lasts at least as long as the new one, otherwise the new pack's type applies;
  //   - a pack that already ended, or a free window that already closed (once payments are live): the leftover tests are dead, the balance restarts from this pack's tests;
  //   - free with the window still open (or not enforced yet): the free tests ride on this pack's period.
  const created = Number(new Date(transaction.created_at || transaction.createdAt));
  const boughtAt = new Date(Number.isFinite(created) ? Math.min(Date.now(), Math.max(created, Date.now() - 3600000)) : Date.now());
  const before = (d, at) => !!d && new Date(d) <= at;
  let credited = 0, effective = expiresAt, noExpiry = false;
  try {
    for (let attempt = 0; attempt < ACTIVATION_TRIES && credited !== 1; attempt++) {
      if (attempt) await new Promise(r => setTimeout(r, 10 + Math.random() * 40 * attempt));
      const cur = await User.findOne({ where: { id: user.id, ...LIVE }, attributes: ['id', 'plan_type', 'plan_expiry', 'tests_remaining', 'free_tests_expire_at'] });
      if (!cur) { credited = 0; break; } // deleted
      const paid = cur.plan_type && cur.plan_type !== 'free';
      const ended = paid && before(cur.plan_expiry, boughtAt), running = paid && !ended;
      const freeClosed = !paid && paymentsLive() && before(cur.free_tests_expire_at, boughtAt);
      const dead = ended || freeClosed;
      const outlasts = running && (!cur.plan_expiry || new Date(cur.plan_expiry) >= expiresAt); // the running pack ends no earlier than the new one
      const keepType = outlasts && (PLAN_RANK[cur.plan_type] || 0) > (PLAN_RANK[metadata.plan_id] || 0);
      const expiry = running && !cur.plan_expiry ? null : outlasts ? new Date(cur.plan_expiry) : expiresAt;
      credited = await sequelize.transaction(async (t) => {
        const [n] = await User.update({
          plan_type: keepType ? cur.plan_type : metadata.plan_id,
          plan_expiry: expiry,
          free_tests_expire_at: null, // from here the whole balance lives and dies with the pack (packExpired), no longer with the free window
          tests_remaining: dead ? plan.tests : sequelize.literal(`COALESCE(tests_remaining, 0) + ${plan.tests}`),
        }, { where: { id: user.id, ...LIVE, plan_type: cur.plan_type, plan_expiry: cur.plan_expiry, free_tests_expire_at: cur.free_tests_expire_at }, transaction: t });
        if (n !== 1) return n;
        effective = expiry || expiresAt; noExpiry = !expiry;
        await Subscription.create({
          user_id: user.id, plan_type: metadata.plan_id,
          starts_at: new Date(), expires_at: expiresAt,
          tests_included: plan.tests, tests_used: 0,
          status: 'active', amount_paid: transaction.amount,
        }, { transaction: t });
        return n;
      });
      // n === 0 here is either a deletion (the next read finds no live row and ends the loop) or a changed row (the next read sees it)
    }
    if (credited !== 1 && await User.count({ where: { id: user.id, ...LIVE } })) throw new Error('plan changed concurrently');
  } catch (err) {
    // e.g. 'plus' missing from the users.plan_type ENUM (docs/migrations/2026-10-plan-plus.sql not applied): the write is rolled back whole.
    console.error('[payments] activation write failed:', err.message);
    return fail('activation_failed', plan);
  }
  if (credited !== 1) return fail('deleted', plan);

  try {
    await notify({
      user_id: user.id, type: 'system',
      title: `✅ ${plan.name} Activated!`,
      body: noExpiry ? `${plan.tests} tests added to your account.` : `${plan.tests} tests added to your account. Valid till ${istDate(effective)}. Tests left when it ends expire.`,
      metadata: { plan_id: metadata.plan_id },
    });
  } catch (err) { console.error('[payments] activation notice failed:', err.message); }

  // Create Razorpay invoice (skipped in mock mode)
  const razorpayInvoiceUrl = isMock
    ? null
    : await createRazorpayInvoice({ user, transaction, plan, expiresAt: effective, paymentId });

  // Persist the Razorpay invoice URL on the transaction for later retrieval
  if (razorpayInvoiceUrl) {
    const raw = transaction.metadata;
    const meta = typeof raw === 'string' ? JSON.parse(raw) : (raw || {});
    await transaction.update({ metadata: { ...meta, razorpay_invoice_url: razorpayInvoiceUrl } });
  }

  const invoiceData = {
    number: transaction.invoice_number,
    date: transaction.created_at,
    description: plan.name,
    testsAdded: plan.tests,
    validTill: noExpiry ? 'No end date' : istDate(effective, { day: '2-digit', month: 'short', year: 'numeric' }),
    amount: transaction.amount,
    gst: taxOf(transaction),
    gstRate: Number(readMeta(transaction).gst_rate) || 0, // the rate charged on this order, not today's env
    total: transaction.amount_with_gst ?? transaction.amount,
    paymentId,
    razorpayInvoiceUrl,
  };

  sendMail({ to: user.email, ...emailTemplates.invoice(user.name, invoiceData) })
    .catch(e => console.error('[Invoice email]', e.message));

  return { plan, expiresAt: effective, razorpayInvoiceUrl };
};

// ── CREATE ORDER ──────────────────────────────────────────────────────────────
// isString() first: an object or array in plan_id / contest_id must be a 400, never a lookup key (PLANS['constructor'] is truthy; an object in a where is an operator).
const orderRules = [body('type').isString().withMessage('Invalid order type'), body('plan_id').optional({ values: 'null' }).isString().isLength({ max: 40 }), body('contest_id').optional({ values: 'null' }).isString().isLength({ max: 64 })];
router.post('/create-order', auth, paymentLimiter, orderRules, async (req, res) => {
  try {
    if (!validationResult(req).isEmpty()) return res.status(400).json({ error: 'Invalid order request' });
    const { type, plan_id, contest_id } = req.body;
    let amount, description, metadata = {};

    if (type === 'plan_purchase') {
      const plan = Object.prototype.hasOwnProperty.call(PLANS, plan_id) ? PLANS[plan_id] : null;
      if (!plan) return res.status(400).json({ error: 'Invalid plan' });
      amount = plan.price;
      description = plan.name;
      // The terms shown and charged, kept on the transaction: activatePlan credits from this snapshot, not from a PLANS table that may have changed by payment time.
      metadata = { plan_id, plan_tests: plan.tests, plan_validity_days: plan.validity_days, plan_price: plan.price, plan_name: plan.name };
    } else if (type === 'contest_enrollment') {
      // The money path is the one that must never outlive the flag. While
      // contests are off nobody can be charged for one, which matters because
      // there is still no endpoint that serves a contest paper or records a
      // score — a payment taken today would be a refund, not a sale.
      if (!(await contestsEnabled())) return res.status(403).json({ error: 'Contests are not available right now' });

      // The contest was never looked up, so you could pay to enter a contest
      // that does not exist, and a contest with a custom enrollment_fee still
      // only charged the default 11.
      const contest = await Contest.findByPk(contest_id);
      if (!contest) return res.status(404).json({ error: 'Contest not found' });
      amount = Number(contest.enrollment_fee) || 11;
      description = `Contest: ${contest.title}`;
      metadata = { contest_id: contest.id };
    } else {
      return res.status(400).json({ error: 'Invalid order type' });
    }

    const rate = gstRate(); // stored on the order so the receipt names the rate that was charged, not today's
    const amountWithGST = amountWithTax(amount); // equals amount while the business is unregistered (GST_RATE unset)
    const invoiceNumber = `PP-${Date.now()}-${req.user.id.slice(0, 6).toUpperCase()}`;

    const razorpay = getRazorpay();

    // A production deploy with no Razorpay keys used to drop silently into mock
    // mode and hand out plans for free. Refuse instead — a payment page that
    // errors is recoverable, one that gives the product away is not.
    if (!razorpay && !isMockMode()) {
      console.error('[payments] RAZORPAY_KEY_ID is not configured on a production server');
      return res.status(503).json({ error: 'Payments are temporarily unavailable. Please try again later.' });
    }

    // Mock mode (no Razorpay keys, non-production only)
    if (!razorpay) {
      const mockOrderId = `order_mock_${Date.now()}`;
      const transaction = await Transaction.create({
        user_id: req.user.id,
        razorpay_order_id: mockOrderId,
        amount, amount_with_gst: amountWithGST,
        type, status: 'pending',
        metadata: { ...metadata, description, gst_rate: rate },
        invoice_number: invoiceNumber,
      });
      return res.json({
        order_id: mockOrderId,
        amount: amountWithGST * 100,
        currency: 'INR',
        key_id: 'MOCK_MODE',
        transaction_id: transaction.id,
        mock_mode: true,
      });
    }

    const order = await razorpay.orders.create({
      amount: amountWithGST * 100,
      currency: 'INR',
      receipt: invoiceNumber,
      notes: { user_id: req.user.id, type, ...metadata },
    });

    const transaction = await Transaction.create({
      user_id: req.user.id,
      razorpay_order_id: order.id,
      amount, amount_with_gst: amountWithGST,
      type, status: 'pending',
      metadata: { ...metadata, description, gst_rate: rate },
      invoice_number: invoiceNumber,
    });

    res.json({
      order_id: order.id,
      amount: order.amount,
      currency: order.currency,
      key_id: process.env.RAZORPAY_KEY_ID,
      transaction_id: transaction.id,
    });
  } catch (err) {
    console.error('[payments/create-order]', err);
    res.status(500).json({ error: 'Could not create the order' });
  }
});

// The answer for a transaction somebody else (the webhook, an earlier call) already claimed. It must not read as "activated" when that other path
// could not activate the plan and marked the transaction refund_due: same shape as the failure answer, so the client says so honestly.
const alreadyVerified = async (transaction) => {
  const fresh = (await Transaction.findByPk(transaction.id)) || transaction;
  const m = readMeta(fresh);
  const due = !!m.refund_due;
  return { success: true, message: due ? 'Payment received but the plan could not be activated. It will be refunded.' : 'Already verified', activated: !due, refund_due: due, invoice: fresh.invoice_number, razorpay_invoice_url: m.razorpay_invoice_url || null };
};

// ── VERIFY PAYMENT ────────────────────────────────────────────────────────────
router.post('/verify', auth, paymentLimiter, [body('transaction_id').optional().isString().isLength({ max: 64 }), body(['razorpay_order_id', 'razorpay_payment_id', 'razorpay_signature']).optional().isString().isLength({ max: 200 })], async (req, res) => {
  try {
    if (!validationResult(req).isEmpty()) return res.status(400).json({ error: 'Payment verification failed' });
    const { razorpay_order_id, razorpay_payment_id, razorpay_signature, transaction_id } = req.body;
    if (!transaction_id) return res.status(400).json({ error: 'transaction_id required' });

    const transaction = await Transaction.findOne({ where: { id: transaction_id, user_id: req.user.id } });
    if (!transaction) return res.status(404).json({ error: 'Transaction not found' });

    // One payment, one activation. The Razorpay signature is a deterministic
    // HMAC, not a one-time nonce, so without this a captured request body could
    // be replayed for another plan's worth of tests — and the client's own
    // retry-on-timeout would do it by accident.
    if (transaction.status === 'success') {
      return res.json(await alreadyVerified(transaction));
    }

    // Signature check. Mock mode is decided by the server, never by the caller.
    const isMock = isMockMode();
    if (!isMock) {
      if (!process.env.RAZORPAY_KEY_SECRET) {
        console.error('[payments] RAZORPAY_KEY_SECRET is not configured — cannot verify');
        return res.status(503).json({ error: 'Payments are temporarily unavailable. Please try again later.' });
      }
      // The signature must be over THIS transaction's own Razorpay order. Hashing the client's order id let one paid
      // (order, payment, signature) triple redeem any other pending order the same user owned (Rs 19 paid, annual activated).
      if (!transaction.razorpay_order_id || razorpay_order_id !== transaction.razorpay_order_id) return res.status(400).json({ error: 'Payment verification failed' });
      const body = transaction.razorpay_order_id + '|' + razorpay_payment_id;
      const expectedSig = crypto.createHmac('sha256', process.env.RAZORPAY_KEY_SECRET).update(body).digest('hex');
      const given = Buffer.from(String(razorpay_signature || ''));
      const want = Buffer.from(expectedSig);
      if (given.length !== want.length || !crypto.timingSafeEqual(given, want)) {
        // Only a still-pending order. A bad-signature request racing a good one used to flip a
        // `success` back to `failed`, and the client's retry of the good one activated the plan again.
        await Transaction.update({ status: 'failed' }, { where: { id: transaction.id, status: 'pending' } });
        return res.status(400).json({ error: 'Payment verification failed' });
      }
    }

    const paymentId = razorpay_payment_id || 'MOCK';
    if (!await claimTransaction(transaction, paymentId)) {
      return res.json(await alreadyVerified(transaction));
    }

    const user = await User.findByPk(req.user.id);
    const metadata = readMeta(transaction);

    // auth already refuses a deleted account; activatePlan / enrolIfLive cover a deletion racing this request.
    let razorpayInvoiceUrl = null, refundDue = false, why = null;

    if (transaction.type === 'plan_purchase') {
      const result = await activatePlan({ user, transaction, metadata, paymentId, isMock });
      razorpayInvoiceUrl = result.razorpayInvoiceUrl;
      refundDue = !!result.skipped; why = result.reason || null;
    }

    if (transaction.type === 'contest_enrollment' && metadata.contest_id) {
      refundDue = !(await enrolIfLive({ user, transaction, metadata, paymentId }));
    }

    res.json({
      success: true,
      // success stays true (the payment itself is recorded and nothing will retry); `activated: false` is what says the plan was NOT given.
      message: !refundDue ? 'Payment verified' : (why === 'deleted' ? 'Payment recorded for a deleted account; it will be refunded' : 'Payment received but the plan could not be activated. It will be refunded.'),
      activated: !refundDue, refund_due: refundDue,
      invoice: transaction.invoice_number,
      razorpay_invoice_url: razorpayInvoiceUrl,
    });
  } catch (err) {
    console.error('[payments/verify]', err);
    res.status(500).json({ error: 'Payment verification failed' });
  }
});

// ── RAZORPAY WEBHOOK ──────────────────────────────────────────────────────────
router.post('/webhook', async (req, res) => {
  try {
    // server.js mounts express.raw() for this path, so req.body is a Buffer.
    // Razorpay signs the exact bytes it sent — hashing JSON.stringify(<Buffer>)
    // produced '{"type":"Buffer","data":[...]}' and could never match, which is
    // why no webhook has ever verified.
    const secret = process.env.RAZORPAY_WEBHOOK_SECRET;
    // Fail closed. This handler activates plans, so an unconfigured secret must
    // refuse the request, not wave it through — skipping the check when the var
    // was absent turned a missing env var into a free-plan endpoint.
    if (!secret || secret === 'your_razorpay_webhook_secret') {
      console.error('[payments] RAZORPAY_WEBHOOK_SECRET is not configured — refusing webhook');
      return res.status(503).json({ error: 'Webhook not configured' });
    }

    const signature = req.headers['x-razorpay-signature'];
    const rawBody = Buffer.isBuffer(req.body) ? req.body : Buffer.from(JSON.stringify(req.body));

    const expectedSig = crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
    const given = Buffer.from(String(signature || ''));
    const want = Buffer.from(expectedSig);
    if (given.length !== want.length || !crypto.timingSafeEqual(given, want)) {
      return res.status(400).json({ error: 'Invalid signature' });
    }

    let body;
    try { body = JSON.parse(rawBody.toString('utf8')); } catch { return res.status(400).json({ error: 'Invalid payload' }); }

    const event = body.event;
    const payment = body.payload?.payment?.entity;
    const order = body.payload?.order?.entity;
    const orderId = payment?.order_id || order?.id;

    // Only a pending order can fail. Webhooks arrive out of order and a failed attempt can precede a
    // successful retry on the same order: flipping a `success` back to `failed` let the next capture
    // or /verify claim it again and activate the plan a second time.
    if (event === 'payment.failed' && orderId) {
      await Transaction.update({ status: 'failed' }, { where: { razorpay_order_id: orderId, status: 'pending' } });
    }

    // The client calls /verify after checkout closes, but if the tab dies first
    // the money is captured and nothing is credited. This is the path that
    // makes the user whole, and it shares /verify's idempotency guard.
    if ((event === 'payment.captured' || event === 'order.paid') && orderId) {
      const transaction = await Transaction.findOne({ where: { razorpay_order_id: orderId } });
      if (transaction && transaction.status !== 'success') {
        const user = await User.findByPk(transaction.user_id);
        const metadata = readMeta(transaction);
        const paymentId = payment?.id || 'WEBHOOK';
        if (!await claimTransaction(transaction, paymentId)) return res.json({ received: true });

        // A deleted account is not credited and gets a refund marker (PAID AFTER DELETION); Razorpay
        // still gets 200 so it stops retrying. The refund itself is manual.
        if (user && transaction.type === 'plan_purchase') {
          await activatePlan({ user, transaction, metadata, paymentId, isMock: false });
        }
        if (user && transaction.type === 'contest_enrollment' && metadata.contest_id) {
          await enrolIfLive({ user, transaction, metadata, paymentId });
        }
      }
    }

    res.json({ received: true });
  } catch (err) {
    console.error('[payments/webhook]', err);
    res.status(500).json({ error: 'Webhook processing failed' });
  }
});

// ── MOCK PAYMENT (for testing without Razorpay) ───────────────────────────────
router.post('/mock-complete', auth, paymentLimiter, async (req, res) => {
  try {
    // This route hands out a paid plan for nothing. It exists so the checkout
    // flow can be exercised without Razorpay keys, and it must never be
    // reachable anywhere a real user is. Two requests used to buy the ₹499
    // plan for ₹0 on production.
    if (!isMockMode()) return res.status(404).json({ error: 'Not found' });

    const { transaction_id } = req.body;
    if (!transaction_id) return res.status(400).json({ error: 'transaction_id required' });

    const transaction = await Transaction.findOne({ where: { id: transaction_id, user_id: req.user.id } });
    if (!transaction) return res.status(404).json({ error: 'Not found' });

    const user = await User.findByPk(req.user.id);
    if (transaction.status === 'success') {
      const already = await User.findByPk(user.id, { attributes: { exclude: ['password_hash', 'otp', 'refresh_token'] } });
      return res.json({ success: true, user: userView(already) });
    }

    const paymentId = 'MOCK_' + Date.now();
    if (!await claimTransaction(transaction, paymentId)) {
      const already = await User.findByPk(user.id, { attributes: { exclude: ['password_hash', 'otp', 'refresh_token'] } });
      return res.json({ success: true, user: userView(already) });
    }

    const metadata = readMeta(transaction);

    let activated = true;
    if (transaction.type === 'plan_purchase') {
      activated = !(await activatePlan({ user, transaction, metadata, paymentId, isMock: true })).skipped;
    }

    if (transaction.type === 'contest_enrollment' && metadata.contest_id) {
      await enrolIfLive({ user, transaction, metadata, paymentId });
    }

    const updatedUser = await User.findByPk(user.id, { attributes: { exclude: ['password_hash', 'otp', 'refresh_token'] } });
    res.json({ success: true, user: userView(updatedUser), activated });
  } catch (err) {
    console.error('[payments/mock-complete]', err);
    res.status(500).json({ error: 'Mock payment failed' });
  }
});

// ── PAYMENT HISTORY ───────────────────────────────────────────────────────────
router.get('/history', auth, async (req, res) => {
  try {
    const transactions = await Transaction.findAll({
      where: { user_id: req.user.id },
      order: [['created_at', 'DESC']],
      limit: 50,
    });
    res.json({ transactions });
  } catch (err) {
    console.error('[payments/history]', err);
    res.status(500).json({ error: 'Could not load payment history' });
  }
});

// ── GET INVOICE ───────────────────────────────────────────────────────────────
router.get('/invoice/:id', auth, async (req, res) => {
  try {
    const transaction = await Transaction.findOne({ where: { id: req.params.id, user_id: req.user.id, status: 'success' } });
    if (!transaction) return res.status(404).json({ error: 'Invoice not found' });
    const user = await User.findByPk(req.user.id);
    const meta = transaction.metadata || {};
    res.json({
      invoice: {
        number: transaction.invoice_number,
        date: transaction.created_at,
        user: { name: user.name, email: user.email },
        amount: transaction.amount,
        gst: taxOf(transaction),
        total: transaction.amount_with_gst ?? transaction.amount,
        description: meta.description,
        payment_id: transaction.razorpay_payment_id,
        razorpay_invoice_url: meta.razorpay_invoice_url || null,
      }
    });
  } catch (err) {
    console.error('[payments/invoice]', err);
    res.status(500).json({ error: 'Could not load the invoice' });
  }
});

// ── GET PLANS ─────────────────────────────────────────────────────────────────
router.get('/plans', (req, res) => {
  res.json({ plans: PLANS, gst_rate: gstRate() });
});

module.exports = router;
module.exports.PLANS = PLANS;
module.exports.tutorAllowed = tutorAllowed;
module.exports.paidActive = paidActive;
module.exports.packExpired = packExpired;
module.exports.testsLeft = testsLeft;
module.exports.userView = userView;
module.exports.packLive = packLive;
module.exports.freeTestsExpired = freeTestsExpired;
module.exports.FREE_TEST_DAYS = FREE_TEST_DAYS;
module.exports.paymentsLive = paymentsLive;
module.exports.reopenedDeadline = reopenedDeadline;
module.exports.activatePlan = activatePlan; // for tests
