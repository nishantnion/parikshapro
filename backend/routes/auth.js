const router = require('express').Router();
const crypto = require('crypto');
const { OAuth2Client } = require('google-auth-library');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { body, validationResult } = require('express-validator');
const { User, Referral, sequelize } = require('../models');
const { sendMail, emailTemplates } = require('../utils/email');
const { notify } = require('../utils/notify');
const { changePasswordLimiter } = require('../middleware/limiters');
const { attempts } = require('../utils/attempts');
const { ipKeyGenerator } = require('express-rate-limit');
const { tokenOf, verifyAccess } = require('../utils/bearer');
const { auth, isDeleted, DELETED_DOMAIN, deletedBefore, retiredEmail } = require('../middleware/auth');
const { wipeAccount } = require('../utils/wipeAccount');
const { maskName, clearRankingCache } = require('./rankings');
const { settleFlags } = require('./olympiad');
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

// Two refresh-token lifetime classes. "Keep me signed in" (and Google sign-in, register, the native app) gets the long one; an
// unticked login gets the short one. The class rides in the signed refresh JWT as `rem` (true/false) and /refresh keeps it on rotation, so no
// column is needed. A signed token with NO claim predates this change and keeps the LONG class; a present `rem` that is not exactly `true` is short.
const REFRESH_LONG = '60d';
const REFRESH_SHORT = '1d';
// `pv` (password version): a short fingerprint of the CURRENT password hash rides in every refresh token. /refresh refuses a token whose pv no longer matches,
// so after a password change or reset every token minted from the old password is dead, even one a racing /refresh wrote back into the column. It is a
// one-way prefix (16 hex of sha256), the hash itself is never exposed. A token with no pv is legacy and still accepted (it must equal the stored one, as before).
const pvOf = (hash) => (typeof hash === 'string' && hash ? crypto.createHash('sha256').update(hash).digest('hex').slice(0, 16) : undefined);
const generateTokens = (user, remember = false) => {
  const access = jwt.sign({ id: user.id, role: user.role }, process.env.JWT_SECRET, { expiresIn: process.env.JWT_EXPIRES_IN || '1h' });
  const refresh = jwt.sign({ id: user.id, rem: remember === true, pv: pvOf(user.password_hash) }, process.env.JWT_REFRESH_SECRET, { expiresIn: remember === true ? REFRESH_LONG : REFRESH_SHORT });
  return { access, refresh };
};
// Optional on every route that takes it: absent means the long class (a client from before this change never sent it and always got a
// persistent session); anything present must be a real boolean, so 'true', 1, [] and {} are a 400 rather than guessed at.
const rememberRule = body('remember').optional().custom(v => typeof v === 'boolean').withMessage('remember must be true or false');

// crypto, not Math.random: an OTP guessed from a predictable generator is a verified account.
const generateReferralCode = () => 'PP' + crypto.randomBytes(5).toString('base64url').replace(/[^A-Za-z0-9]/g, '').slice(0, 5).toUpperCase().padEnd(5, '0');
const generateOTP = () => String(crypto.randomInt(100000, 1000000));
// Brakes per ACCOUNT and per ACCOUNT+IP (the route limiters are per IP only), all counted BEFORE the first await so parallel requests cannot slip under the line.
//  login: 10 wrong per address+IP per 15 min (429). Past 100 wrong per address (a botnet) the address is NEVER shut for everybody: every IP is cut to 2 tries per 15 min,
//  and an IP that signed in successfully to this address in the last 30 days (a bounded map) keeps the normal allowance. So an outsider can only lock their own IP out; under
//  a distributed attack the owner on a clean IP still gets 2 tries, and on a usual IP the full 10. Cleared by a successful login and by a password reset.
//  OTP guesses: 5 per address+IP (429, the code stays), 30 per code (the code is burnt), 100 per address per 24h that a new code does NOT clear (then verification answers
//  with the generic 400 for that address, except to the owner's own signed-in session). New codes: 1/min and 5/h per address (a signed-in owner has their own budget);
//  a send that FAILED is given back. Reset mails: 5/h.
const loginFailsIp = attempts(10, 15 * 60 * 1000), loginFailsAll = attempts(100, 15 * 60 * 1000), loginFailsHard = attempts(2, 15 * 60 * 1000), loginTrusted = attempts(1, 30 * 24 * 3600 * 1000);
const otpFailsIp = attempts(5, 10 * 60 * 1000), otpFails = attempts(30, 10 * 60 * 1000), otpDaily = attempts(100, 24 * 3600 * 1000);
const otpSends = attempts(5, 60 * 60 * 1000), otpCooldown = attempts(1, 60 * 1000), resetSends = attempts(5, 60 * 60 * 1000);
const ipOf = (req) => ipKeyGenerator(req.ip || ''); // IPv6 collapsed to its /56, like the route limiters
const callerId = (req) => { try { const t = tokenOf(req); return t ? verifyAccess(t).id : null; } catch { return null; } }; // who is asking, if they hold a valid access token
const clearLogin = (email, ip) => { loginFailsAll.reset(email); loginFailsHard.resetPrefix(email + '|'); if (ip) { loginFailsIp.reset(email + '|' + ip); loginTrusted.hit(email + '|' + ip); } else loginFailsIp.resetPrefix(email + '|'); };
const sha256 = (v) => crypto.createHash('sha256').update(String(v)).digest('hex');
const sameStr = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };
// An email is logged as a***@host, never whole.
const maskMail = (e) => String(e || '').replace(/^(.).*(@.*)$/, '$1***$2');

// The one copy of "this student's address just became verified": pays the referrer. Used by /verify-email (the OTP) and /google (Google
// proved the address). The pending row is CLAIMED with a conditional UPDATE (`status = 'pending'` in the WHERE) and only the caller whose
// update changed exactly one row pays, so two verifications racing each other pay once. `t` is an optional { transaction }.
// Returns the referrer's notification (the caller sends it, after its own commit) or null when nothing was paid.
const completeReferral = async (user, t = {}) => {
  if (!user.referred_by) return null;
  const referral = await Referral.findOne({ where: { referee_id: user.id, status: 'pending' }, ...t });
  if (!referral) return null;
  const [claimed] = await Referral.update({ status: 'completed', bonus_credited_at: new Date() }, { where: { id: referral.id, status: 'pending' }, ...t });
  if (claimed !== 1) return null;
  {
    // The bonus must be a test the referrer can USE. An ended pack's tests are dead: nothing is added and the notice says so.
    // A free window that already closed (payments live) is reopened for 30 days with ONLY this bonus test: the unused free tests ended with it, they are not revived.
    const ref = await User.findByPk(user.referred_by, { attributes: ['id', 'plan_type', 'plan_expiry', 'free_tests_expire_at'], ...t });
    const reopen = reopenedDeadline(ref);
    let bonus = 'added';
    if (ref && packExpired(ref)) bonus = 'pack_ended';
    else if (reopen && paymentsLive()) await User.update({ tests_remaining: 1, free_tests_expire_at: reopen }, { where: { id: user.referred_by }, ...t });
    else { await User.increment('tests_remaining', { by: 1, where: { id: user.referred_by }, ...t }); if (reopen) await User.update({ free_tests_expire_at: reopen }, { where: { id: user.referred_by }, ...t }); }
    return { user_id: user.referred_by, type: 'referral_bonus', title: '🎁 Referral Bonus!', body: bonus === 'pack_ended' ? `${maskName(user.name)} joined using your code. Your pack has ended, so the bonus test could not be added.` : `${maskName(user.name)} joined using your code. +1 free test added to your account!` };
  }
};

// Streak, tokens and the stored refresh token, then the body /login answers with. /google answers with the very same object.
const startSession = async (user, remember = true) => {
  const lastActive = new Date(user.last_active);
  const now = new Date();
  const diffDays = Math.floor((now - lastActive) / (1000 * 60 * 60 * 24));
  let streak = user.streak;
  if (diffDays === 1) streak += 1;
  else if (diffDays > 1) streak = 1;

  await user.update({ last_active: now, streak });

  const { access, refresh } = generateTokens(user, remember);
  await user.update({ refresh_token: refresh });

  return {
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
  };
};

// ── REGISTER ──────────────────────────────────────────────────────────────────
// Every email field below is `.isString()` BEFORE `.isEmail()`, and that order is a
// security control, not tidiness. express-validator validates an ARRAY element by element
// and accepts ["victim@x.com", "attacker@evil.com"]; Sequelize turns an array in `where`
// into `email IN (...)`, so the lookup finds the victim; and nodemailer happily mails an
// array of recipients. Together that mailed a victim's password-reset link to the attacker
// as well, which is a full account takeover from one unauthenticated request.
router.post('/register', [
  body('name').isString().trim().isLength({ min: 2, max: 100 }).withMessage('Name must be 2 to 100 characters.'),
  body('email').isString().isEmail().normalizeEmail().withMessage('Enter a valid email address.'),
  body('password').isString().isLength({ min: 6, max: 1024 }).withMessage('Password must be at least 6 characters.'),
  // A code that is too long or not text is simply not a code: sign-up goes ahead without a referral (a pasted typo must not block it).
  body('referral_code').customSanitizer(v => (typeof v === 'string' && v.length >= 1 && v.length <= 20 ? v : undefined)),
  body('target_exams').optional({ values: 'null' }).isArray({ min: 1, max: 20 }).withMessage('Choose 1 to 20 exams.'),
  body('target_exams.*').isString().isLength({ min: 1, max: 30 }).withMessage('Choose 1 to 20 exams.'),
], async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array(), error: errors.array()[0].msg });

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

    // Only the verification code goes out by mail; the welcome is the in-app notification below (no welcome mail).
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

    const { access, refresh } = generateTokens(user, true);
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
    const caller = callerId(req);
    const dailyOver = otpDaily.over(email); // per ADDRESS, counted whether or not it is registered, so unknown / verified / unverified behave the same
    const user = await User.findOne({ where: { email } });
    const owner = !!user && caller === user.id;
    if (!user || (dailyOver && !owner)) { otpDaily.hit(email); return res.status(400).json({ error: 'Invalid OTP' }); } // same as a wrong code: not an "is this address registered" oracle
    // "Already verified" is only said to the account's own signed-in session; anybody else gets the answer a wrong code gets (no oracle on verified addresses).
    if (user.is_verified && !owner) otpDaily.hit(email);
    if (user.is_verified) return owner ? res.json({ message: 'Email already verified', is_verified: true }) : res.status(400).json({ error: 'Invalid OTP' });
    // Per address+IP first (an outsider can only lock themselves out); the address-wide ceiling burns the code, which is what stops a botnet.
    otpDaily.hit(email); // a guess until proven otherwise (undone on success); this counter survives a resend
    const kIp = user.id + '|' + ipOf(req);
    if (otpFails.over(user.id)) { await User.update({ otp: null, otp_expires: null }, { where: { id: user.id, is_verified: false } }); return res.status(429).json({ error: 'Too many wrong codes. Request a new code.', reason: 'otp_attempts' }); }
    if (otpFailsIp.over(kIp)) { res.set('Retry-After', String(otpFailsIp.wait(kIp))); return res.status(429).json({ error: 'Too many wrong codes. Wait a few minutes, or request a new code.', reason: 'otp_attempts' }); }
    if (!user.otp || !sameStr(user.otp, otp)) { otpFails.hit(user.id); otpFailsIp.hit(kIp); return res.status(400).json({ error: 'Invalid OTP' }); }
    if (new Date() > user.otp_expires) return res.status(400).json({ error: 'OTP expired' });

    // The state transition false -> true is CLAIMED with a conditional UPDATE (like completeReferral): of two verifications racing, one changes
    // the row, the other is told it is already verified. Only the winner goes on to the referral bonus.
    otpFails.reset(user.id); otpFailsIp.resetPrefix(user.id + '|'); otpDaily.reset(email);
    const [won] = await User.update({ is_verified: true, otp: null, otp_expires: null }, { where: { id: user.id, is_verified: false, otp } });
    if (won !== 1) return res.json({ message: 'Email already verified', is_verified: true });

    // Complete referral bonus
    const paid = await completeReferral(user);
    if (paid) await notify(paid);

    res.json({ message: 'Email verified successfully', is_verified: true });
  } catch (err) {
    (console.error('[auth] failed:', err?.name, err?.parent?.code), res.status(500).json({ error: 'Something went wrong' }));
  }
});

// ── RESEND OTP ────────────────────────────────────────────────────────────────
router.post('/resend-otp', [body('email').isString().isEmail().normalizeEmail()], async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });
  try {
    const { email } = req.body;
    const caller = callerId(req);
    const user = await User.findOne({ where: { email } });
    // A signed-in owner of THIS address has a budget of their own, so a stranger hammering the address cannot take the owner's resend away.
    const key = user && caller === user.id ? 'own:' + user.id : email;
    // Same limits and same answers for every address, registered or not. Two different messages, each with the real wait.
    if (otpCooldown.over(key)) { res.set('Retry-After', String(otpCooldown.wait(key))); return res.status(429).json({ error: `Please wait ${otpCooldown.wait(key)} seconds before asking for another code.`, reason: 'otp_cooldown' }); }
    if (otpSends.over(key)) { const s = otpSends.wait(key); res.set('Retry-After', String(s)); return res.status(429).json({ error: `Too many codes requested for this address. Try again in ${Math.ceil(s / 60)} minutes.`, reason: 'otp_hourly_cap' }); }
    otpCooldown.hit(key); otpSends.hit(key);
    if (!user || isDeleted(user) || user.is_verified) return res.json({ message: 'OTP sent' }); // no oracle, and nothing to send
    const otp = generateOTP();
    otpFails.reset(user.id); otpFailsIp.resetPrefix(user.id + '|'); // the per-code counters only: otpDaily is NOT cleared, so resending does not reset the per-address guess budget
    const prev = { otp: user.otp, otp_expires: user.otp_expires };
    await user.update({ otp, otp_expires: new Date(Date.now() + 10 * 60 * 1000) });
    // The signed-in OWNER is told the truth: the send is awaited (6s at most), and if it fails the code they already hold is put back and they get a 503.
    if (caller === user.id) {
      const sent = await Promise.race([sendMail({ to: email, ...emailTemplates.otp(user.name, otp) }).then(r => !!r?.sent).catch(e => { console.error('[auth] resend otp failed:', e.message); return false; }), new Promise(r => setTimeout(() => r(false), 6000))]);
      if (!sent) {
        await User.update(prev, { where: { id: user.id, otp } }).catch(() => {});
        otpCooldown.unhit(key); otpSends.unhit(key);
        return res.status(503).json({ error: 'We could not send the email right now. Your last code still works. Please try again in a minute.', reason: 'email_unavailable' });
      }
      return res.json({ message: 'OTP sent' });
    }
    // A stranger: not awaited, the answer and its timing are the same whether or not a mail goes out. A send that fails is logged and given back, so it does not use up the allowance.
    const giveBack = () => { otpCooldown.unhit(key); otpSends.unhit(key); };
    sendMail({ to: email, ...emailTemplates.otp(user.name, otp) }).then(r => { if (!r?.sent) giveBack(); }).catch(e => { console.error('[auth] resend otp failed:', e.message); giveBack(); });
    res.json({ message: 'OTP sent' });
  } catch (err) {
    (console.error('[auth] failed:', err?.name, err?.parent?.code), res.status(500).json({ error: 'Something went wrong' }));
  }
});

// ── LOGIN ─────────────────────────────────────────────────────────────────────
router.post('/login', [
  body('email').isString().isEmail().normalizeEmail(),
  body('password').isString().isLength({ min: 1, max: 1024 }),
  rememberRule,
], async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });

  try {
    const { email, password } = req.body;
    const kIp = email + '|' + ipOf(req);
    // Past the address-wide ceiling nobody is shut out: every IP that has not signed in to this address before is cut to 2 tries per window.
    const crowded = loginFailsAll.over(email) && !loginTrusted.over(kIp);
    if (loginFailsIp.over(kIp) || (crowded && loginFailsHard.over(kIp))) { res.set('Retry-After', String(Math.max(loginFailsIp.wait(kIp), loginFailsHard.wait(kIp)))); return res.status(429).json({ error: 'Too many failed sign-in attempts. Try again in a few minutes, or reset your password.', reason: 'login_locked' }); }
    loginFailsIp.hit(kIp); loginFailsAll.hit(email); if (crowded) loginFailsHard.hit(kIp); // counted NOW, before any await: parallel guesses all land in the count; a success below clears it
    const user = await User.findOne({ where: { email } });
    const valid = await bcrypt.compare(password, user ? user.password_hash : DUMMY_HASH);
    if (!user || !valid || isDeleted(user)) return res.status(401).json({ error: 'Invalid credentials' });
    clearLogin(email, ipOf(req));

    res.json(await startSession(user, req.body.remember !== false)); // streak, tokens, stored refresh token
  } catch (err) {
    (console.error('[auth] failed:', err?.name, err?.parent?.code), res.status(500).json({ error: 'Something went wrong' }));
  }
});

// ── GOOGLE SIGN-IN (web, Google Identity Services ID token) ───────────────────
// POST /api/auth/google { credential, referral_code?, target_exams? } -> exactly what /login answers with.
// The browser gets `credential` (an ID token JWT) from Google's button; there is no redirect URI and no client secret.
// 400 bad body | 401 token rejected / email not verified by Google | 403 admin account, other Google account, or an address Google cannot vouch for
// 409 race | 503 not set up / Google unreachable
//
// Matching, in order:
//  1. google_sub of an existing account -> log that account in (students only).
//  2. otherwise the address must be one Google vouches for (@gmail.com / @googlemail.com, or a Workspace domain: payload.hd). `email_verified`
//     on any other address only says the domain's mail server accepted it, which anyone can arrange, so such a token touches no account.
//  3. a VERIFIED account with that address -> LINK google_sub (and mail the owner).
//  4. an UNVERIFIED account with that address has no proven owner (anyone can pre-register someone else's address with a password they know),
//     so it is RETIRED, not linked: wiped exactly like a deleted account (its access tokens 401 at once, its tests, referrals and device
//     tokens go), but under a placeholder that does NOT enter the returning-address registry, and the real owner gets a fresh account.
//  5. no account -> a new verified account.
const googleClient = new OAuth2Client();
const { GaxiosError } = require('google-auth-library').gaxios;
const vouchedByGoogle = (payload) => /@(gmail|googlemail)\.com$/i.test(payload.email) || (typeof payload.hd === 'string' && payload.hd.trim() !== '');
const GOOGLE_FAIL = 'Google sign-in failed. Please try again.';
// Same normalisation as `body('email').normalizeEmail()` (lowercase, Gmail dots and +tags), by running that very chain.
const normEmail = async (raw) => { const r = { body: { email: raw } }; await body('email').isString().isEmail().normalizeEmail().run(r); return validationResult(r).isEmpty() && typeof r.body.email === 'string' ? r.body.email : null; };
router.post('/google', [
  body('credential').isString().isLength({ min: 1, max: 4096 }),
  body('referral_code').customSanitizer(v => (typeof v === 'string' && v.length >= 1 && v.length <= 20 ? v : undefined)), // unusable code = no code, never a blocked sign-in
  body('target_exams').optional({ values: 'null' }).isArray({ min: 1, max: 20 }), // only used for a NEW account
  body('target_exams.*').isString().isLength({ min: 1, max: 30 }),
], async (req, res) => {
  // Not errors.array(): each entry echoes the rejected value, and here that is a token (possibly megabytes of one).
  const errors = validationResult(req);
  if (!errors.isEmpty()) return res.status(400).json({ error: 'Invalid Google sign-in request', fields: errors.array().map(e => e.path) });
  const clientId = process.env.GOOGLE_CLIENT_ID;
  if (!clientId) return res.status(503).json({ error: 'Google sign-in is not set up' });

  try {
    const { credential, referral_code, target_exams } = req.body;
    let payload;
    try {
      // Checks signature, expiry, issuer (accounts.google.com) and that the audience is OUR client id.
      payload = (await googleClient.verifyIdToken({ idToken: credential, audience: clientId })).getPayload();
    } catch (e) {
      // Never log e.message: the library quotes the token in several of its errors.
      if (e instanceof GaxiosError) { console.error('[auth/google] could not reach Google for its signing keys'); return res.status(503).json({ error: 'Could not reach Google to check your sign-in. Please try again.' }); }
      console.warn('[auth/google] id token rejected');
      return res.status(401).json({ error: GOOGLE_FAIL });
    }
    if (!payload || payload.aud !== clientId) return res.status(401).json({ error: GOOGLE_FAIL });
    const sub = payload.sub;
    if (payload.email_verified !== true || typeof sub !== 'string' || !/^[\w.-]{1,64}$/.test(sub) || typeof payload.email !== 'string') return res.status(401).json({ error: 'Google has not confirmed this email address.' });

    // 1. Already linked: the same Google account signs in, whatever address Google shows today.
    let user = await User.findOne({ where: { google_sub: sub } });
    let linked = false, stale = null, notice = null;
    if (user) {
      if (isDeleted(user)) return res.status(401).json({ error: GOOGLE_FAIL });
      if (user.role !== 'student') return res.status(403).json({ error: 'Admin accounts sign in with a password.' });
    } else {
      // 2. From here on the ADDRESS is what decides who this is, so Google has to vouch for it.
      if (!vouchedByGoogle(payload)) return res.status(403).json({ error: 'This Google account uses an email Google cannot vouch for. Please sign up with your email and password instead.' });
      const email = await normEmail(payload.email);
      if (!email || email.length > 150) return res.status(400).json({ error: 'Use a real email address.' });
      // The deleted-account marker (middleware/auth.js). A live account must never carry it.
      if (email.toLowerCase().endsWith(DELETED_DOMAIN)) return res.status(400).json({ error: 'Use a real email address.' });

      const existing = await User.findOne({ where: { email } });
      // Never touched by e-mail match: a privileged account (it signs in with its password), or one tied to a different Google account (a recycled Workspace address).
      if (existing && existing.role !== 'student') return res.status(403).json({ error: 'Admin accounts sign in with a password.' });
      if (existing && existing.google_sub) return res.status(403).json({ error: 'This email is already linked to a different Google account.' });

      if (existing && existing.is_verified) {
        // 3. LINK. Its owner proved the address earlier, and Google proves it now; the password stays as it is.
        user = existing;
        await user.update({ google_sub: sub });
        linked = true;
      } else {
        // 4./5. A NEW verified account. An unverified row on this address (stale) is retired in the SAME transaction, so a failure leaves it as it was.
        stale = existing;
        const given = String(payload.name || '').trim();
        const local = email.split('@')[0].slice(0, 100);
        const name = given.length >= 2 && given.length <= 100 ? given : local.length >= 2 ? local : 'Student';
        const password_hash = await bcrypt.hash(crypto.randomBytes(32).toString('hex'), BCRYPT_ROUNDS); // nobody knows it; forgot-password can set a real one
        const scrambled = stale ? await bcrypt.hash(crypto.randomBytes(32).toString('hex'), BCRYPT_ROUNDS) : null;
        const referralCodeNew = generateReferralCode();
        // Same sign-up gift rules as /register: a returning address (it deleted an account before) gets no tests, no credit, no referral.
        // Retiring a stale row does NOT make the address "returning" (retiredEmail carries no tag), so its real owner still gets the normal gift.
        const returning = await deletedBefore(email);
        let referrer = referral_code && !returning ? await User.findOne({ where: { referral_code } }) : null;
        if (referrer && stale && referrer.id === stale.id) referrer = null; // the row being retired is not a referrer
        let flagged = [];
        user = await sequelize.transaction(async (transaction) => {
          const t = { transaction };
          if (stale) {
            // Re-checked under the row lock: still unverified, still this address, and it has never paid (see utils/wipeAccount.js hasPaid). Otherwise abort: nothing is retired.
            const r = await wipeAccount(stale.id, transaction, { email: retiredEmail(), password_hash: scrambled, expect: { email } });
            if (r.blocked) throw Object.assign(new Error('retire blocked'), { retireBlocked: r.blocked });
            flagged = r.flaggedBank;
          }
          const created = await User.create({
            name, email, password_hash, google_sub: sub, is_verified: true,
            target_exams: Array.isArray(target_exams) && target_exams.length ? target_exams : ['jee'],
            referral_code: referralCodeNew,
            ...(referrer ? { referred_by: referrer.id } : {}),
            tests_remaining: returning ? 0 : referrer ? 7 : 5,
            free_tests_expire_at: returning ? null : new Date(Date.now() + FREE_TEST_DAYS * 86400000),
            ...(returning ? { contest_credits: 0 } : {}),
          }, t);
          if (referrer) { await Referral.create({ referrer_id: referrer.id, referee_id: created.id, status: 'pending' }, t); notice = await completeReferral(created, t); }
          return created;
        });
        if (stale) { clearRankingCache(); for (const id of new Set(flagged)) await settleFlags(id).catch(() => console.error(`[auth/google] flag recount failed for question ${id}`)); }
        if (notice) await notify(notice); // the referrer's "bonus" notification, after the commit
        await notify({ user_id: user.id, type: 'system', title: 'Welcome to RankDesk! 🎉', body: returning ? 'Pick a plan to start your mock tests.' : `You have ${user.tests_remaining} free mock tests${paymentsLive() ? `, valid for ${FREE_TEST_DAYS} days` : ''}. Start your exam prep today!` });
      }
    }

    if (linked) {
      sendMail({ to: user.email, ...emailTemplates.googleLinked(user.name) }).catch(e => console.error('[auth] google-linked email failed:', e.message)); // tells the owner, in case it was not them
      await notify({ user_id: user.id, type: 'system', title: 'Google sign-in linked', body: 'You can now sign in with Google as well as your password.' });
    }

    res.json(await startSession(user));
  } catch (err) {
    // The unverified row on this address cannot be retired: it holds a purchase (never destroyed), or it changed since it was read. Nothing was written.
    if (err?.retireBlocked === 'purchase') return res.status(409).json({ error: 'This email already has an account with a purchase. Verify it with the code we emailed, or use Forgot password, or write to support.', reason: 'account_has_purchase' });
    if (err?.retireBlocked) return res.status(409).json({ error: 'This account just changed. Please try again.', reason: 'account_changed' });
    if (err?.name === 'SequelizeUniqueConstraintError') return res.status(409).json({ error: 'Sign-in clashed with another request. Please try again.' });
    // NOT console.error(err): a Sequelize error carries sql and parameters (email, name, google_sub, password hash), and its message can quote a value.
    // Class, driver code and the stack FRAMES only (no message line), like DELETE /user/account.
    console.error(`[auth/google] failed: ${err?.name} ${err?.parent?.code || ''}\n${String(err?.stack || '').split('\n').filter(l => /^\s+at /.test(l)).slice(0, 10).join('\n')}`);
    res.status(500).json({ error: 'Something went wrong' });
  }
});


// ── REFRESH TOKEN ─────────────────────────────────────────────────────────────
router.post('/refresh', async (req, res) => {
  try {
    const { refresh_token } = req.body;
    if (!refresh_token || typeof refresh_token !== 'string') return res.status(401).json({ error: 'No refresh token' });
    const decoded = jwt.verify(refresh_token, process.env.JWT_REFRESH_SECRET, { algorithms: ['HS256'] });
    const user = await User.findByPk(decoded.id);
    if (!user || isDeleted(user) || user.refresh_token !== refresh_token) return res.status(401).json({ error: 'Invalid refresh token' });
    if (decoded.pv !== undefined && decoded.pv !== pvOf(user.password_hash)) return res.status(401).json({ error: 'Invalid refresh token' }); // minted from a password that has since changed
    const { access, refresh } = generateTokens(user, decoded.rem === undefined || decoded.rem === true); // class survives rotation; no claim = a pre-change session = long; any other value = short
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
      console.warn(`[auth] password reset requested for unregistered email: ${maskMail(email)}`);
      return res.json({ message: RESET_SENT });
    }
    // Five links an hour per address, the same silent answer past that: a victim's inbox is not a target. Deleted accounts get none.
    if (isDeleted(user) || resetSends.over(email)) return res.json({ message: RESET_SENT });
    resetSends.hit(email);
    // 256 random bits, and only their SHA-256 is stored: a read of the table (backup, injection, a curious query) yields no usable link.
    const token = crypto.randomBytes(32).toString('hex');
    await user.update({ reset_token: sha256(token), reset_token_expires: new Date(Date.now() + 3600000) });
    // Not awaited, so a known and an unknown address answer alike and in the same time; a failure is logged (the student asks again).
    sendMail({ to: email, ...emailTemplates.resetPassword(user.name, token) }).catch(e => console.error('[auth] reset mail failed:', e.message)); // the template builds /reset-password?token= from FRONTEND_URL
    // Byte-identical to the unknown-email branch: a different wording is a
    // free "does this person have an account?" oracle.
    res.json({ message: RESET_SENT });
  } catch (err) {
    (console.error('[auth] failed:', err?.name, err?.parent?.code), res.status(500).json({ error: 'Something went wrong' }));
  }
});

// ── RESET PASSWORD ────────────────────────────────────────────────────────────
router.post('/reset-password', async (req, res) => {
  try {
    const { token, password } = req.body;
    // Without the non-null guard a body of {"token": null} matches
    // `reset_token IS NULL`, i.e. every account that never asked for a reset.
    if (!token || typeof token !== 'string') return res.status(400).json({ error: 'Invalid or expired reset token' });
    if (!password || typeof password !== 'string' || password.length < 8 || password.length > 128) return res.status(400).json({ error: 'Password must be 8 to 128 characters' });
    if (token.length > 200) return res.status(400).json({ error: 'Invalid or expired reset token' });
    const user = await User.findOne({ where: { reset_token: sha256(token) } });
    if (!user || !user.reset_token_expires || new Date() > user.reset_token_expires) return res.status(400).json({ error: 'Invalid or expired reset token' });
    const password_hash = await bcrypt.hash(password, BCRYPT_ROUNDS);
    await user.update({ password_hash, reset_token: null, reset_token_expires: null, refresh_token: null }); // a reset signs out every device
    clearLogin(user.email); // the owner just proved the mailbox: any failed-login lock on this address ends here
    res.json({ message: 'Password reset successfully' });
  } catch (err) {
    (console.error('[auth] failed:', err?.name, err?.parent?.code), res.status(500).json({ error: 'Something went wrong' }));
  }
});

// ── CHANGE PASSWORD (signed in) ───────────────────────────────────────────────
// PUT /api/auth/change-password { current_password, new_password } -> { message, tokens: { access, refresh } } (the shape /login answers with, minus `user`)
// 400 bad input / same password / Google-only account | 401 { reason: 'wrong_password' } | 429 { reason: 'change_password_rate_limited' } | 409 raced
// Both fields are `.isString()` BEFORE any length check (an array would be validated element by element). The new password has the rule /reset-password
// has (8+; /register still takes 6, which is older) and at most 128. The current one must prove itself with the same bcrypt compare as /login, at the
// same cost for an odd account (DUMMY_HASH). A stolen session therefore cannot plant a password: no current password, no change.
// Success revokes every other session: the stored refresh token is replaced, so every older refresh token fails /refresh. THIS device gets a new pair
// of the same lifetime class (`rem` read from the stored token, which is our own signed JWT; never from the client). Access tokens already issued
// to other devices live out their JWT_EXPIRES_IN (default 1h), as after /reset-password.
const MIN_PASSWORD = 8, MAX_PASSWORD = 128;
router.put('/change-password', changePasswordLimiter, auth, [
  body('current_password').isString().bail().isLength({ min: 1, max: 1024 }),
  body('new_password').isString().bail().isLength({ min: MIN_PASSWORD, max: MAX_PASSWORD }),
], async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return res.status(400).json({ error: `Enter your current password and a new one of ${MIN_PASSWORD} to ${MAX_PASSWORD} characters.`, fields: errors.array().map(e => e.path) }); // not errors.array(): entries echo the rejected value
  const { current_password, new_password } = req.body;
  // bcrypt only reads the first 72 bytes, so two passwords equal up to there ARE the same password.
  const b72 = (x) => Buffer.from(x, 'utf8').subarray(0, 72);
  if (b72(new_password).equals(b72(current_password))) return res.status(400).json({ error: 'The new password must be different from your current one.', reason: 'same_password' });
  try {
    const row = await User.findByPk(req.user.id, { attributes: ['id', 'name', 'email', 'role', 'password_hash', 'refresh_token', 'google_sub'] }); // auth strips the secrets from req.user
    const valid = await bcrypt.compare(current_password, row?.password_hash || DUMMY_HASH);
    if (!row || isDeleted(row) || !row.password_hash || !valid) {
      // A Google-created account has a random hash nobody knows, so its owner can never pass the compare. We cannot tell that from a typo (an account that
      // LINKED Google keeps its real password), so the answer covers both and sends them to the email reset, which proves the mailbox. It is the
      // owner's own session being told this, so nothing is revealed to a third party.
      if (row?.google_sub) return res.status(400).json({ error: 'That is not your current password. If you signed up with Google and never set a password, use "Forgot password" to set one first.', reason: 'google_account' });
      return res.status(401).json({ error: 'That is not your current password.', reason: 'wrong_password' });
    }
    // Lifetime class SOURCE: the stored refresh token, our own signed JWT, so its `rem` claim is trustworthy; the client never says.
    // Class of THIS session: from the stored refresh token (signature checked, expiry ignored: an expired short session stays short). No stored token
    // (signed out elsewhere) or one that does not verify -> the short class, the safer default. No claim = a pre-change session = long, like /refresh.
    let remember = false;
    try { const d = jwt.verify(row.refresh_token || '', process.env.JWT_REFRESH_SECRET, { ignoreExpiration: true }); remember = d.id === row.id && (d.rem === undefined || d.rem === true); } catch { /* short */ }
    const password_hash = await bcrypt.hash(new_password, BCRYPT_ROUNDS);
    const { access, refresh } = generateTokens({ id: row.id, role: row.role, password_hash }, remember); // pv of the NEW hash: every older refresh token fails /refresh from now on
    // Conditional on the hash we verified: of two racing changes only one lands (and sends the mail), the other is told to retry.
    const [changed] = await User.update({ password_hash, refresh_token: refresh, reset_token: null, reset_token_expires: null }, { where: { id: row.id, password_hash: row.password_hash } });
    if (changed !== 1) return res.status(409).json({ error: 'Your password just changed. Please try again.', reason: 'account_changed' });
    sendMail({ to: row.email, ...emailTemplates.passwordChanged(row.name) }).catch(e => console.error('[auth] password-changed email failed:', e.message)); // so the owner hears of it even if it was not them
    // Not awaited: the change is committed, so a DB blip on the bell must not turn it into a 500 that loses the new tokens.
    notify({ user_id: row.id, type: 'system', title: 'Your password was changed', body: 'If this was not you, reset your password now from the login page and contact support.' }).catch(e => console.error('[auth] password-changed notification failed:', e.message));
    res.json({ message: 'Password changed', tokens: { access, refresh } });
  } catch (err) {
    console.error('[auth/change-password] failed:', err?.name); // never the error object: a Sequelize error carries sql parameters (the hash)
    res.status(500).json({ error: 'Something went wrong' });
  }
});

// ── GET ME ────────────────────────────────────────────────────────────────────
router.get('/me', auth, (req, res) => res.json({ user: userView(req.user) }));

module.exports = router;
module.exports.completeReferral = completeReferral; // for tests
