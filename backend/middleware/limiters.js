// Rate limiters live here rather than in server.js so a route file can reach
// for one directly. The AI limiter in particular has to be applied per-route:
// mounting it on a path prefix would either miss the expensive routes or
// throttle the cheap ones sitting next to them.
const { rateLimit, ipKeyGenerator } = require('express-rate-limit');
const { tokenOf, verifyAccess } = require('../utils/bearer');

// Key by user when the request carries a valid token, by IP otherwise. Without
// this, everyone behind one NAT (a hostel, a college, a mobile carrier's CGNAT)
// shares a single budget and blocks each other. A forged token fails
// verification and falls back to the IP, so this can't be used to dodge limits.
const limiterKey = (req) => {
  const token = tokenOf(req);   // same parse as the auth middleware, whatever the scheme word
  if (token) {
    try {
      return 'u:' + verifyAccess(token).id;
    } catch { /* fall through to IP */ }
  }
  // ipKeyGenerator normalises IPv6 to its /56 prefix — keying on the raw
  // address would let an IPv6 user get a fresh budget per address.
  return ipKeyGenerator(req.ip);
};

// Configurable so limits can differ per environment and so load tests can run
// against a copy without being throttled by the limiter itself.
// 200/15min was too low for a logged-in session: the sidebar alone polls
// notifications, and every page load makes several calls.
const limiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: Number(process.env.RATE_LIMIT_MAX) || 1000,
  keyGenerator: limiterKey,
  // The uptime monitor shouldn't eat into a real user's budget
  skip: (req) => req.path === '/health',
  message: { error: 'Too many requests' },
});

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: Number(process.env.AUTH_RATE_LIMIT_MAX) || 10,
  message: { error: 'Too many auth attempts' },
});

// Every route this guards spends real money on an LLM call. Keyed per user, so
// one account cannot burn the whole day's provider quota from a loop.
const aiLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: Number(process.env.AI_RATE_LIMIT_MAX) || 5,
  keyGenerator: limiterKey,
  message: { error: 'AI rate limit exceeded' },
});

// POST /exams/:id/start builds a paper (real money) and is the route the per-user daily cap used to guard. With that cap gone this is the
// per-minute bound: a student starts a few papers a minute at most; resumes and retries count too, so it is deliberately roomier than aiLimiter.
const startLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: Number(process.env.START_RATE_LIMIT_MAX) || 10,
  keyGenerator: limiterKey,
  message: { error: 'Too many requests. Please wait a moment and try again.', reason: 'rate_limited' },
});

// POST /exams/attempts/:id/begin hands out the paper (no AI call, no credit). A retry or a second window counts; a student presses Start Test once or twice.
const beginLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: Number(process.env.START_RATE_LIMIT_MAX) || 10,
  keyGenerator: limiterKey,
  message: { error: 'Too many requests. Please wait a moment and try again.', reason: 'rate_limited' },
});

// Admin diagnostics that make a real outbound call on every request. The global
// limiter allows 1000/15min, which is far too generous for a route that signs an
// RS256 JWT and asks Google for a token each time: Google rate-limits token
// grants per service account, so a loop here would take down push delivery for
// every user, not just the caller.
const diagnosticLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: Number(process.env.DIAGNOSTIC_RATE_LIMIT_MAX) || 10,
  keyGenerator: limiterKey,
  message: { error: 'Too many diagnostic requests' },
});

// Olympiad (docs/olympiad-design.md). All keyed per user via limiterKey, applied per route.
const mk = (max, message) => rateLimit({ windowMs: 60 * 1000, max, keyGenerator: limiterKey, message: { error: message } });
// Admin batch generation spends real tokens; the daily caps in routes/olympiad.js are the
// hard ceiling, this only stops a tight loop hammering the validator and the lock.
const bankBuildLimiter = mk(Number(process.env.BANK_BUILD_RATE_LIMIT_MAX) || 3, 'Too many bank builds');
const bankAdminLimiter = mk(Number(process.env.BANK_ADMIN_RATE_LIMIT_MAX) || 120, 'Too many requests');   // a reviewer clearing a bank is one PATCH per question
const adminWriteLimiter = mk(10, 'Too many admin changes, slow down'); // user role/plan/credit edits, broadcast
// POST /admin/test-mail sends a real email on every call. Hourly and per admin, so a stolen admin session cannot turn it into a mail cannon (the mail only ever goes to that admin's own address, this bounds the volume).
const testMailLimiter = rateLimit({ windowMs: 60 * 60 * 1000, max: 10, keyGenerator: limiterKey, message: { error: 'Too many test mails, try again in an hour', reason: 'rate_limited' } });
// Money routes. Each create-order call is a Razorpay API call plus a pending transaction row, each verify an HMAC and a row lock: a human does a few a minute.
const paymentLimiter = mk(Number(process.env.PAYMENT_RATE_LIMIT_MAX) || 20, 'Too many payment requests, please wait a moment');
const mistakesLimiter = mk(30, 'Too many requests');   // GET /user/mistakes reads up to 20 stored papers per call
const forumWriteLimiter = mk(20, 'Too many forum changes, slow down');   // PUT/DELETE on your own forum posts and replies
// Creating content is capped per user per hour, separately from the 20/min edit limiter above (edits are cheap, new posts are what spam is made of). The hourly window is fixed (not sliding) and the counters are in memory: they reset on a restart and are per instance.
const FORUM_POSTS_PER_HOUR = 10, FORUM_REPLIES_PER_HOUR = 30;
const hourly = (max, message) => rateLimit({ windowMs: 60 * 60 * 1000, max, keyGenerator: limiterKey, message: { error: message, reason: 'rate_limited' } });
const forumPostLimiter = hourly(FORUM_POSTS_PER_HOUR, 'You are posting too fast. Please try again in a while.');
const forumReplyLimiter = hourly(FORUM_REPLIES_PER_HOUR, 'You are replying too fast. Please try again in a while.');
const adminReadLimiter = mk(120, 'Too many requests');   // admin read-only lists that have no limiter of their own (GET /admin/audit)
// Spec is read when the picker renders class chips; flag is a write a student triggers by hand.
const olympiadSpecLimiter = mk(30, 'Too many requests');
const flagLimiter = mk(10, 'Too many reports, slow down');

// DELETE /user/account: each attempt is a bcrypt compare, i.e. a password guess against a stolen
// access token. Both limits apply — per user so one stolen session gets a handful of guesses, per
// IP so one machine cannot spread guesses across many stolen sessions. `reason` lets the client
// show its own message instead of the generic 429 toast. Fixed numbers: deletion is rare, nobody
// needs to tune this per environment.
const deleteAccountMsg = { error: 'Too many attempts. Please wait a while and try again.', reason: 'delete_rate_limited' };
const deleteAccountUserLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 5, keyGenerator: limiterKey, message: deleteAccountMsg });
const deleteAccountIpLimiter = rateLimit({ windowMs: 60 * 60 * 1000, max: 20, keyGenerator: (req) => ipKeyGenerator(req.ip), message: deleteAccountMsg });

// PUT /auth/change-password: each failed attempt is a bcrypt guess at the current password from a (possibly stolen) session. 5 failures per
// 15 minutes per user; a success is not counted (it needed the password). Keyed by limiterKey, so an unauthenticated flood falls to the IP bucket.
// `reason` is not `wrong_password`, so the client shows its own message and does not try to refresh the token.
const changePasswordLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 5, skipSuccessfulRequests: true, keyGenerator: limiterKey, message: { error: 'Too many attempts. Please wait a few minutes and try again.', reason: 'change_password_rate_limited' } });

module.exports = { paymentLimiter, changePasswordLimiter, limiter, authLimiter, aiLimiter, startLimiter, beginLimiter, diagnosticLimiter, limiterKey, bankBuildLimiter, bankAdminLimiter, adminWriteLimiter, adminReadLimiter, testMailLimiter, mistakesLimiter, forumWriteLimiter, forumPostLimiter, forumReplyLimiter, FORUM_POSTS_PER_HOUR, FORUM_REPLIES_PER_HOUR, olympiadSpecLimiter, flagLimiter, deleteAccountUserLimiter, deleteAccountIpLimiter };
