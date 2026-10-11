// Numbers and wording that more than one legal page repeats, kept here so the Pricing table's
// short "Refund conditions" and the full Refund policy cannot drift apart.
import { PAYMENTS_LIVE } from '../config.js';

export const ACTIVATION_FIX_DAYS = 3;         // working days support gets to fix a paid-but-not-activated pack
export const REFUND_PAYOUT = '5-7 working days';
export const REPLY_TIME = '2 working days';

// What a free account gets. There is no API for these two, so they mirror the backend:
//   FREE_TESTS     backend/routes/auth.js (tests_remaining at registration; 7 with a valid referral code)
//   FREE_TEST_DAYS backend/routes/payments.js (users.free_tests_expire_at = registration + this many days)
// If any changes there, change it here.
export const FREE_TESTS = 5;
export const FREE_TEST_DAYS = 30;
export const FREE_EXPIRY_NOTE = 'Unused free tests end with the free period. Buy a package before then and the free tests you still have last for the validity period of the package instead.';
// The tests a package comes with are valid only for its validity period, counted from the day it is bought (backend: utils/packTests.js packExpired,
// users.plan_expiry). The days differ per package and come from GET /payments/plans, so none is typed here. One sentence for every page that says so.
export const PACK_TESTS_NOTE = `Tests in a package are valid for the package's validity period, counted from the day you buy it. Tests left when the period ends expire. If you buy another package before then, its tests are added and the later end date applies.`;
// The free-test expiry is only enforced once purchases are open (backend PAYMENTS_LIVE, same switch as config.PAYMENTS_LIVE). Until then the
// copy must not promise an end date that nothing enforces, so every page takes its wording from here and is true in both states.
export const FREE_VALIDITY_SHORT = PAYMENTS_LIVE ? `${FREE_TEST_DAYS} days from sign-up` : 'No end date for now';
// Who has the AI Tutor besides the plans that include it (backend tutorAllowed): a free account inside its free window once payments are live,
// every account until then (nothing can be bought yet, so nothing is taken away).
export const FREE_TUTOR_PHRASE = PAYMENTS_LIVE ? `during its first ${FREE_TEST_DAYS} days` : 'for now';
export const FREE_EXPIRY_SENTENCE = PAYMENTS_LIVE
  ? `Free tests, and any referral bonus tests, expire ${FREE_TEST_DAYS} days after you sign up, and unused free tests end with that period. If you buy a package before then, the free tests you still have last for the package's validity period instead.`
  : `Free tests have no end date for now. Once purchases open, free tests (referral bonus tests included) will last ${FREE_TEST_DAYS} days, and unused free tests will end with that period. If you buy a package before then, the free tests you still have will last for the package's validity period instead.`;

// Short names for the plan badge (Profile, Sidebar), keyed by users.plan_type. `elite` is not sold any more but an old row can carry it;
// `semester` is the 3 Month Pack (the id is kept so old rows stay valid).
export const PLAN_NAMES = { free: 'Free', starter: 'Starter', monthly: 'Monthly', plus: 'Monthly Plus', semester: '3 Month', annual: 'Annual', elite: 'Elite' };

// Which plans the pricing screens show, and in what order. GET /payments/plans is the source of
// every number and every feature flag (tutor); this list only decides which ids are displayed (an id
// the UI has no copy for is skipped) so Pricing and Billing can never disagree about the line-up.
// Bigger number = bigger pack (mirrors backend utils/packTests.js PLAN_RANK; free = 0). `elite` is no longer sold but an old row can carry it, so it ranks above every pack.
export const PLAN_RANK = { free: 0, starter: 1, monthly: 2, plus: 3, semester: 4, annual: 5, elite: 6 };
// What a plan card's button does. While a pack is running every pack can be bought (the same one renews it, another adds its tests: backend activatePlan);
// an ended pack is a free account again. Without CAN_BUY (purchases closed, or the Play Store build) nothing is buyable: the running plan shows 'current'.
export const planCta = (activePlan, planId, canBuy) => (!canBuy ? (activePlan === planId ? 'current' : 'soon') : activePlan === planId && activePlan !== 'free' ? 'renew' : activePlan !== 'free' ? 'add' : 'buy');
export const PLAN_ORDER = ['starter', 'monthly', 'plus', 'semester', 'annual'];
const validPlan = (p) => p && typeof p.name === 'string' && Number.isFinite(p.price) && Number.isFinite(p.tests) && Number.isFinite(p.validity_days);
export const orderedPlans = (plans) => PLAN_ORDER.filter(id => validPlan(plans && plans[id])).map(id => [id, plans[id]]);

// What a paid plan's validity period actually controls (backend: payments.js paidActive). While plan_expiry is in the future the plan's
// features are on: Medium, Hard and Adaptive papers (a free account gets Easy only) and, on plans with tutor:true, the AI Tutor.
// The package's tests have the same period: tests left when it ends expire (PACK_TESTS_NOTE).
export const VALIDITY_NOTE = 'How long a package lasts: its tests, Medium, Hard and Adaptive papers, and the AI Tutor on packages that include it. Tests left when the period ends expire.';
export const EASY_ONLY_NOTE = 'Free accounts take Easy papers. A package unlocks Medium, Hard and Adaptive.';

// A paid plan that has not run out (no expiry counts as active, like the backend).
export const paidActive = (u) => !!(u && u.plan_type && u.plan_type !== 'free' && (!u.plan_expiry || new Date(u.plan_expiry).getTime() > Date.now()));
// A paid package whose validity period has ended (mirrors backend utils/packTests.js packExpired): its leftover tests are gone, and the plan ranks as free.
// No expiry (an admin-set plan) never ends. The instant of plan_expiry is already ended, like paidActive.
export const packExpired = (u) => !!(u && u.plan_type && u.plan_type !== 'free' && u.plan_expiry && new Date(u.plan_expiry).getTime() <= Date.now());
// The tests a student can really use: THE number every screen shows. The API already sends it in tests_remaining; this also covers a pack that ends while the app is open.
export const testsLeft = (u) => (packExpired(u) ? 0 : Math.max(0, Number(u && u.tests_remaining) || 0));

// Whether the AI Tutor is on for this account, from the plan table (GET /payments/plans), never from a list of plan ids here. Mirrors
// backend tutorAllowed: open to all until payments are live; then an active plan with tutor:true, or a free account whose window is open or has no deadline. `plans` not loaded yet (null): true, the
// server is the authority and answers 403 plan_required.
export const tutorAllowed = (u, plans) => {
  if (!PAYMENTS_LIVE || !u || !plans) return true;   // not live: open to everyone, like the backend
  if (paidActive(u)) return plans[u.plan_type] ? !!plans[u.plan_type].tutor : true;
  return u.plan_type === 'free' && (!u.free_tests_expire_at || new Date(u.free_tests_expire_at).getTime() > Date.now());
};
// The cheapest plan that includes the tutor, by the order the pricing screens use.
export const firstTutorPlan = (plans) => (orderedPlans(plans || {}).find(([, p]) => p.tutor) || [])[1] || null;

// The free-test deadline (users.free_tests_expire_at) of an account with no active paid package, or null when there is
// nothing to say: no deadline, or a paid package is active (the backend ignores a stale deadline then, and a purchase clears it).
// { ms, expired }: the line is only worth showing while it is still ahead (!expired). Null while payments are not live.
export const freeExpiry = (u) => {
  if (!PAYMENTS_LIVE || !u || !u.free_tests_expire_at) return null;   // nothing is enforced (or shown) until purchases are open
  const ms = new Date(u.free_tests_expire_at).getTime();
  if (!Number.isFinite(ms)) return null;
  return paidActive(u) ? null : { ms, expired: ms <= Date.now() };
};

// "5 October 2026" in the reader's own time zone (India for our users), from epoch milliseconds.
// Returns '' for anything that is not a real timestamp, so a bad cached value never prints "Invalid Date".
export const formatStamp = (ms) => {
  const d = new Date(ms);
  return Number.isFinite(ms) && !Number.isNaN(d.getTime()) ? d.toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' }) : '';
};

// 365 -> "1 year (365 days)"; anything else in days.
export const validityText = (d) => (d % 365 === 0 ? `${d / 365} year${d === 365 ? '' : 's'} (${d} days)` : `${d} days`);

export const LEGAL_LINKS = [
  { to: '/privacy', label: 'Privacy Policy' },
  { to: '/terms', label: 'Terms & Conditions' },
  { to: '/refund', label: 'Refund & Cancellation' },
  { to: '/pricing', label: 'Pricing' },
  { to: '/contact', label: 'Contact Us' },
  { to: '/about', label: 'About Us' },
];

export const formatDate = (iso) => {
  const d = new Date(`${iso}T00:00:00Z`);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
};

// A 10-digit Indian mobile is stored bare; shown as "+91 98765 43210", dialled as "+919876543210".
const digits = (p) => String(p).replace(/\D/g, '').replace(/^91(?=\d{10}$)/, '');
export const formatPhone = (p) => { const d = digits(p); return d.length === 10 ? `+91 ${d.slice(0, 5)} ${d.slice(5)}` : String(p); };
export const telHref = (p) => { const d = digits(p); return d.length === 10 ? `tel:+91${d}` : `tel:${String(p).replace(/[^\d+]/g, '')}`; };
