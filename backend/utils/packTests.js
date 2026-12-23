const { Op } = require('sequelize');

// PACK TESTS EXPIRE WITH THE PACK. The tests a pack comes with are valid only for its validity_days (30 / 90 / 365), counted from purchase = plan_expiry.
// From plan_expiry on (the boundary instant is already expired, same as paidActive) the leftover balance is unusable: not carried over, not deleted
// (tests_remaining keeps the stale number for support and for "N tests expired"), and every reader goes through testsLeft(). A paid plan with NO expiry
// (admin-granted, test accounts, the retired elite) never expires. Free accounts are NOT this: they have free_tests_expire_at (freeTestsExpired).
const packExpired = (user) => !!user && !!user.plan_type && user.plan_type !== 'free' && !!user.plan_expiry && new Date(user.plan_expiry) <= new Date();
// The balance a student can actually spend. THE one place that turns the stored number into the shown/used one.
const testsLeft = (user) => (packExpired(user) ? 0 : Math.max(0, Number(user && user.tests_remaining) || 0));
// A user as the API sends it to its owner: tests_remaining is the EFFECTIVE balance (an old app that only reads that field never shows a stale number),
// pack_expired says why it is 0 and tests_expired is what ended with the pack. Own-account payloads only; the admin lists keep the stored number.
// Never sent, whatever the caller loaded: credentials and the timestamps that say a code / reset link is outstanding.
const PRIVATE = ['password_hash', 'otp', 'otp_expires', 'refresh_token', 'reset_token', 'reset_token_expires', 'google_sub'];
const userView = (user) => { const v = user && typeof user.toJSON === 'function' ? user.toJSON() : { ...user }; for (const k of PRIVATE) delete v[k]; const dead = packExpired(user); return { ...v, tests_remaining: testsLeft(user), pack_expired: dead, tests_expired: dead ? Math.max(0, Number(user.tests_remaining) || 0) : 0 }; };
// SQL twin of packExpired for a conditional UPDATE / WHERE, so the check and the write are one statement (a race cannot spend an expired test).
// `now` is passed in so the JS and SQL sides agree on the instant. Reads: free, or no expiry, or not yet expired.
const packLive = (now = new Date()) => ({ [Op.or]: [{ plan_type: 'free' }, { plan_expiry: null }, { plan_expiry: { [Op.gt]: now } }] });
// Higher number = bigger pack. Buying a smaller pack while a bigger one is still running keeps the bigger pack's features (tutor, levels); elite is retired but outranks all.
const PLAN_RANK = { starter: 1, monthly: 2, plus: 3, semester: 4, annual: 5, elite: 6 };

module.exports = { packExpired, testsLeft, userView, packLive, PLAN_RANK };
