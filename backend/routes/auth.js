const router = require('express').Router();
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { v4: uuidv4 } = require('uuid');
const { body, validationResult } = require('express-validator');
const { User, Referral } = require('../models');
const { sendMail, emailTemplates } = require('../utils/email');
const { notify } = require('../utils/notify');
const { auth, isDeleted, DELETED_DOMAIN, deletedBefore } = require('../middleware/auth');
const { maskName } = require('./rankings');
const { FREE_TEST_DAYS, paymentsLive, reopenedDeadline, userView, testsLeft, packExpired } = require('./payments');

// bcryptjs is pure JS and runs on the event loop: cost 12 measured at ~594ms
// per hash, which caps logins at under 2/sec per core. 10 is the OWASP floor
// and ~4x faster. Existing hashes keep their own cost — bcrypt stores it.
const BCRYPT_ROUNDS = Number(process.env.BCRYPT_ROUNDS) || 10;

// Unknown-email logins must cost the same as a wrong-password one, or the response
// time leaks whether an email is registered. Hashed once at boot, never a real password.
const DUMMY_HASH = bcrypt.hashSync('no-such-user-timing-guard', BCRYPT_ROUNDS);

// One string for both branches of /forgot-password.
const RESET_SENT = 'If that email is registered, a reset link is on its way.';

const generateTokens = (user) => {
  const access = jwt.sign({ id: user.id, role: user.role }, process.env.JWT_SECRET, { expiresIn: process.env.JWT_EXPIRES_IN || '1h' });
  const refresh = jwt.sign({ id: user.id }, process.env.JWT_REFRESH_SECRET, { expiresIn: process.env.JWT_REFRESH_EXPIRES_IN || '30d' });
  return { access, refresh };
};

const generateReferralCode = () => 'PP' + Math.random().toString(36).slice(2, 7).toUpperCase();
const generateOTP = () => Math.floor(100000 + Math.random() * 900000).toString();

// ── REGISTER ──────────────────────────────────────────────────────────────────
// Every email field below is `.isString()` BEFORE `.isEmail()`, and that order is a
// security control, not tidiness. express-validator validates an ARRAY element by element
// and accepts ["victim@x.com", "attacker@evil.com"]; Sequelize turns an array in `where`
// into `email IN (...)`, so the lookup finds the victim; and nodemailer happily mails an
// array of recipients. Together that mailed a victim's password-reset link to the attacker
// as well, which is a full account takeover from one unauthenticated request.
router.post('/register', [
  body('name').trim().isLength({ min: 2, max: 100 }),
  body('email').isString().isEmail().normalizeEmail(),
  body('password').isLength({ min: 6 }),
], async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });

  try {
    const { name, email, password, target_exams, referral_code } = req.body;
    // The deleted-account marker (middleware/auth.js). A live account must never carry it.
    if (String(email).toLowerCase().endsWith(DELETED_DOMAIN)) return res.status(400).json({ error: 'Use a real email address.' });

    const existing = await User.findOne({ where: { email } });
    if (existing) return res.status(409).json({ error: 'Email already registered' });

    const password_hash = await bcrypt.hash(password, BCRYPT_ROUNDS);
    const otp = generateOTP();
    const referralCodeNew = generateReferralCode();

    // An address that deleted an account before (middleware/auth.js deletedBefore) gets a working
    // account but no sign-up gift: no free tests, no contest credit, and its referral code is not
    // applied, so nobody is paid twice for the same person. Delete-and-re-register is not a refill.
    const returning = await deletedBefore(email);

    // Look the referrer up first — a made-up code must not grant the bonus.
    const referrer = referral_code && !returning ? await User.findOne({ where: { referral_code } }) : null;

    const user = await User.create({
      name, email, password_hash,
      target_exams: target_exams || ['jee'],
      referral_code: referralCodeNew,
      otp,
      otp_expires: new Date(Date.now() + 10 * 60 * 1000),
      tests_remaining: returning ? 0 : referrer ? 7 : 5, // +2 bonus for a real referral
      free_tests_expire_at: returning ? null : new Date(Date.now() + FREE_TEST_DAYS * 86400000), // the whole free balance, bonus included, lasts 30 days
      ...(returning ? { contest_credits: 0 } : {}),
    });

    if (referrer) {
      await Referral.create({ referrer_id: referrer.id, referee_id: user.id, status: 'pending' });
      user.referred_by = referrer.id;
      await user.save();
    }

    // Send welcome + OTP email in the background — a slow/unreachable SMTP
    // server must not fail signup or delete the account. resend-otp covers it.
    // Not to a returning address: the template promises "5 Free Mock Tests activated".
    if (!returning) sendMail({ to: email, ...emailTemplates.welcome(name, referralCodeNew) }).catch(e => console.error('[auth] welcome email failed:', e.message));

    // The code is the one mail the student is waiting on, so wait for it — briefly — and
    // tell the client whether it went. Without that the verify screen says "we sent a code"
    // whether or not one was ever sent. A slow SMTP server still must not fail signup, so
    // this gives up after 6s and reports "not sent" rather than blocking.
    const emailSent = await Promise.race([
      sendMail({ to: email, ...emailTemplates.otp(name, otp) }).then(r => !!r?.sent).catch(e => { console.error('[auth] otp email failed:', e.message); return false; }),
      new Promise(resolve => setTimeout(() => resolve(false), 6000)),
    ]);

    // Notification
    await notify({ user_id: user.id, type: 'system', title: 'Welcome to RankDesk! 🎉', body: returning ? 'Pick a plan to start your mock tests.' : `You have ${user.tests_remaining} free mock tests${paymentsLive() ? `, valid for ${FREE_TEST_DAYS} days` : ''}. Start your exam prep today!` });

    const { access, refresh } = generateTokens(user);
    await User.update({ refresh_token: refresh }, { where: { id: user.id } });

    res.status(201).json({
      message: 'Account created. Please verify your email.',
      user: { id: user.id, name, email, role: user.role, plan_type: user.plan_type, tests_remaining: user.tests_remaining, free_tests_expire_at: user.free_tests_expire_at, referral_code: referralCodeNew, is_verified: false },
      email_sent: emailSent,
      tokens: { access, refresh },
    });
  } catch (err) {
    console.error(err);
    console.error('[auth/register]', err);
    res.status(500).json({ error: 'Registration failed. Please try again.' });
  }
});

// ── VERIFY OTP ────────────────────────────────────────────────────────────────
// normalizeEmail() here is the fix for "the mail came, but verifying says User not found".
// Register, login, resend-otp and forgot-password all normalise the address (lowercase, and
// for Gmail strip dots and +tags), so that is how it is STORED: First.Last+tag@gmail.com
// lives in the table as firstlast@gmail.com. This was the one email route that looked
// the raw string up as typed, which found nobody for any address with a capital letter, a
// dot in a Gmail name, or a +tag — most Gmail users — while the code itself had been sent to
// the right place by the routes that did normalise.
router.post('/verify-email', [
  body('email').isString().isEmail().normalizeEmail(),
  body('otp').isString().trim().isLength({ min: 4, max: 10 }),
], async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array(), error: 'Enter the 6-digit code from your email.' });
  try {
    const { email, otp } = req.body;
    const user = await User.findOne({ where: { email } });
    if (!user) return res.status(404).json({ error: 'User not found' });
    if (user.is_verified) return res.json({ message: 'Email already verified', is_verified: true });
    if (!user.otp || user.otp !== otp) return res.status(400).json({ error: 'Invalid OTP' });
    if (new Date() > user.otp_expires) return res.status(400).json({ error: 'OTP expired' });

    await user.update({ is_verified: true, otp: null, otp_expires: null });

    // Complete referral bonus
    if (user.referred_by) {
      const referral = await Referral.findOne({ where: { referee_id: user.id, status: 'pending' } });
      if (referral) {
        await referral.update({ status: 'completed', bonus_credited_at: new Date() });
        // The bonus must be a test the referrer can USE. An ended pack's tests are dead: nothing is added and the notice says so.
        // A free window that already closed (payments live) is reopened for 30 days with ONLY this bonus test: the unused free tests ended with it, they are not revived.
        const ref = await User.findByPk(user.referred_by, { attributes: ['id', 'plan_type', 'plan_expiry', 'free_tests_expire_at'] });
        const reopen = reopenedDeadline(ref);
        let bonus = 'added';
        if (ref && packExpired(ref)) bonus = 'pack_ended';
        else if (reopen && paymentsLive()) await User.update({ tests_remaining: 1, free_tests_expire_at: reopen }, { where: { id: user.referred_by } });
        else { await User.increment('tests_remaining', { by: 1, where: { id: user.referred_by } }); if (reopen) await User.update({ free_tests_expire_at: reopen }, { where: { id: user.referred_by } }); }
        await notify({ user_id: user.referred_by, type: 'referral_bonus', title: '🎁 Referral Bonus!', body: bonus === 'pack_ended' ? `${maskName(user.name)} joined using your code. Your pack has ended, so the bonus test could not be added.` : `${maskName(user.name)} joined using your code. +1 free test added to your account!` });
      }
    }

    res.json({ message: 'Email verified successfully', is_verified: true });
  } catch (err) {
    (console.error('[auth]', err), res.status(500).json({ error: 'Something went wrong' }));
  }
});

// ── RESEND OTP ────────────────────────────────────────────────────────────────
router.post('/resend-otp', [body('email').isString().isEmail().normalizeEmail()], async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });
  try {
    const { email } = req.body;
    const user = await User.findOne({ where: { email } });
    if (!user) return res.status(404).json({ error: 'User not found' });
    const otp = generateOTP();
    await user.update({ otp, otp_expires: new Date(Date.now() + 10 * 60 * 1000) });
    let result;
    try {
      result = await sendMail({ to: email, ...emailTemplates.otp(user.name, otp) });
    } catch (e) {
      console.error('[auth] resend otp failed:', e.message);
      result = { sent: false, reason: 'smtp_error' };
    }
    // 503, not a 200 that says "OTP sent". A student waiting on a code that was never
    // going to arrive used to be told it was on its way.
    if (!result?.sent) {
      return res.status(503).json({ error: 'We could not send the email right now. Please try again in a minute.', reason: 'email_unavailable' });
    }
    res.json({ message: 'OTP sent' });
  } catch (err) {
    (console.error('[auth]', err), res.status(500).json({ error: 'Something went wrong' }));
  }
});

// ── LOGIN ─────────────────────────────────────────────────────────────────────
router.post('/login', [
  body('email').isString().isEmail().normalizeEmail(),
  body('password').notEmpty(),
], async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });

  try {
    const { email, password } = req.body;
    const user = await User.findOne({ where: { email } });
    const valid = await bcrypt.compare(password, user ? user.password_hash : DUMMY_HASH);
    if (!user || !valid) return res.status(401).json({ error: 'Invalid credentials' });

    // Update streak
    const lastActive = new Date(user.last_active);
    const now = new Date();
    const diffDays = Math.floor((now - lastActive) / (1000 * 60 * 60 * 24));
    let streak = user.streak;
    if (diffDays === 1) streak += 1;
    else if (diffDays > 1) streak = 1;

    await user.update({ last_active: now, streak });

    const { access, refresh } = generateTokens(user);
    await user.update({ refresh_token: refresh });

    res.json({
      user: {
        id: user.id, name: user.name, email: user.email,
        plan_type: user.plan_type, plan_expiry: user.plan_expiry,
        tests_remaining: testsLeft(user), pack_expired: packExpired(user), tests_expired: packExpired(user) ? user.tests_remaining : 0, free_tests_expire_at: user.free_tests_expire_at, contest_credits: user.contest_credits,
        referral_code: user.referral_code, is_verified: user.is_verified,
        role: user.role, streak, target_exams: user.target_exams,
        preferred_language: user.preferred_language, total_tests: user.total_tests,
        avatar_url: user.avatar_url,
      },
      tokens: { access, refresh },
    });
  } catch (err) {
    (console.error('[auth]', err), res.status(500).json({ error: 'Something went wrong' }));
  }
});

// ── REFRESH TOKEN ─────────────────────────────────────────────────────────────
router.post('/refresh', async (req, res) => {
  try {
    const { refresh_token } = req.body;
    if (!refresh_token) return res.status(401).json({ error: 'No refresh token' });
    const decoded = jwt.verify(refresh_token, process.env.JWT_REFRESH_SECRET);
    const user = await User.findByPk(decoded.id);
    if (!user || isDeleted(user) || user.refresh_token !== refresh_token) return res.status(401).json({ error: 'Invalid refresh token' });
    const { access, refresh } = generateTokens(user);
    await user.update({ refresh_token: refresh });
    res.json({ tokens: { access, refresh } });
  } catch (err) {
    res.status(401).json({ error: 'Invalid refresh token' });
  }
});

// ── LOGOUT ────────────────────────────────────────────────────────────────────
router.post('/logout', auth, async (req, res) => {
  await req.user.update({ refresh_token: null });
  res.json({ message: 'Logged out' });
});

// ── FORGOT PASSWORD ───────────────────────────────────────────────────────────
router.post('/forgot-password', [body('email').isString().isEmail().normalizeEmail()], async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });
  try {
    const { email } = req.body;
    const user = await User.findOne({ where: { email } });
    if (!user) {
      // Same response either way, so the API can't be used to discover who has
      // an account — but log it, or "the reset mail never arrived" is
      // impossible to debug.
      console.warn(`[auth] password reset requested for unregistered email: ${email}`);
      return res.json({ message: RESET_SENT });
    }
    const token = uuidv4();
    await user.update({ reset_token: token, reset_token_expires: new Date(Date.now() + 3600000) });
    const resetUrl = `${process.env.FRONTEND_URL}/reset-password?token=${token}`;
    await sendMail({
      to: email,
      subject: 'RankDesk — Reset Your Password',
      html: `<div style="font-family:sans-serif;padding:32px;background:#0a0a0f;color:#e8e8f0;border-radius:12px;"><h1 style="color:#f7b731;">RankDesk</h1><h2>Reset your password</h2><p>Click below to reset your password. Link valid for 1 hour.</p><a href="${resetUrl}" style="background:#f7b731;color:#000;padding:12px 24px;border-radius:8px;text-decoration:none;font-weight:700;">Reset Password →</a></div>`
    });
    // Byte-identical to the unknown-email branch: a different wording is a
    // free "does this person have an account?" oracle.
    res.json({ message: RESET_SENT });
  } catch (err) {
    (console.error('[auth]', err), res.status(500).json({ error: 'Something went wrong' }));
  }
});

// ── RESET PASSWORD ────────────────────────────────────────────────────────────
router.post('/reset-password', async (req, res) => {
  try {
    const { token, password } = req.body;
    // Without the non-null guard a body of {"token": null} matches
    // `reset_token IS NULL`, i.e. every account that never asked for a reset.
    if (!token || typeof token !== 'string') return res.status(400).json({ error: 'Invalid or expired reset token' });
    if (!password || String(password).length < 8) return res.status(400).json({ error: 'Password must be at least 8 characters' });
    const user = await User.findOne({ where: { reset_token: token } });
    if (!user || !user.reset_token_expires || new Date() > user.reset_token_expires) return res.status(400).json({ error: 'Invalid or expired reset token' });
    const password_hash = await bcrypt.hash(password, BCRYPT_ROUNDS);
    await user.update({ password_hash, reset_token: null, reset_token_expires: null });
    res.json({ message: 'Password reset successfully' });
  } catch (err) {
    (console.error('[auth]', err), res.status(500).json({ error: 'Something went wrong' }));
  }
});

// ── GET ME ────────────────────────────────────────────────────────────────────
router.get('/me', auth, (req, res) => res.json({ user: userView(req.user) }));

module.exports = router;
