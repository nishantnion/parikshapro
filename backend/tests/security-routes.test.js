// Route inventory: every route that is NOT behind auth must be on this short, reviewed list. A new route added without auth fails this test
// until someone decides, in this file, that it is meant to be public. (The admin routers have their own 401/403 matrix in admin-api.test.js.)
process.env.JWT_SECRET = 'x'; process.env.JWT_REFRESH_SECRET = 'y';
require('./sqlite-db.js');
const { test, after } = require('node:test');
const assert = require('node:assert');
const M = require('../models');
const misc = require('../routes/misc');
const routers = {
  auth: ['/api/auth', require('../routes/auth')], exams: ['/api/exams', require('../routes/exams')], olympiad: ['/api/exams', require('../routes/olympiad').studentRouter],
  payments: ['/api/payments', require('../routes/payments')], user: ['/api/user', misc.userRouter], account: ['/api/user', require('../routes/account')],
  contests: ['/api/contests', misc.contestRouter], forum: ['/api/forum', misc.forumRouter], study: ['/api/study', misc.studyRouter], tutor: ['/api/tutor', misc.tutorRouter],
  admin: ['/api/admin', misc.adminRouter], mentors: ['/api/mentors', require('../routes/mentors').mentorRouter], mentorAdmin: ['/api/admin', require('../routes/mentors').mentorAdminRouter],
  rankings: ['/api/rankings', require('../routes/rankings').router], olympiadAdmin: ['/api/admin', require('../routes/olympiad').adminRouter],
};
after(() => M.sequelize.close());
const A = require('../middleware/auth');
const GUARDS = new Set([A.auth, A.adminAuth, A.superadminAuth, A.authAllowDeleted]); // by identity: the guards are anonymous functions
// Public on purpose. Each is either credentials in, a webhook with its own HMAC, static catalogue data, or read-only data that optionalAuth trims.
const PUBLIC = new Set([
  'POST /api/auth/register', 'POST /api/auth/verify-email', 'POST /api/auth/resend-otp', 'POST /api/auth/login', 'POST /api/auth/google', 'POST /api/auth/refresh',
  'POST /api/auth/forgot-password', 'POST /api/auth/reset-password',          // all on authLimiter in server.js
  'GET /api/exams/categories', 'GET /api/payments/plans',                     // catalogue
  'POST /api/payments/webhook',                                               // Razorpay HMAC over the raw body
  'GET /api/contests/', 'GET /api/contests/:id', 'GET /api/study/notes',      // optionalAuth: public rows only without a token
]);
const all = Object.values(routers).flatMap(([prefix, r]) => r.stack.filter(l => l.route).flatMap(l => Object.keys(l.route.methods).map(m => ({
  key: `${m.toUpperCase()} ${prefix}${l.route.path}`, guarded: l.route.stack.some(h => GUARDS.has(h.handle)), optional: l.route.stack.some(h => h.handle === A.optionalAuth),
}))));

test('every route is behind auth unless it is on the reviewed public list', () => {
  assert.ok(all.length > 80, 'the inventory found the routes: ' + all.length);
  const open = all.filter(r => !r.guarded).map(r => r.key);
  assert.deepStrictEqual(open.filter(k => !PUBLIC.has(k)), [], 'unguarded routes that are not on the public list');
  assert.deepStrictEqual([...PUBLIC].filter(k => !open.includes(k)), [], 'the public list names a route that is gone or now guarded: tidy it');
});

test('the public optionalAuth routes really use it (not a bare handler that reads req.user)', () => {
  for (const k of ['GET /api/contests/', 'GET /api/contests/:id', 'GET /api/study/notes']) assert.ok(all.find(r => r.key === k)?.optional, k);
});
