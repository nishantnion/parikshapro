// Numbers and wording that more than one legal page repeats, kept here so the Pricing table's
// short "Refund conditions" and the full Refund policy cannot drift apart.

export const ACTIVATION_FIX_DAYS = 3;         // working days support gets to fix a paid-but-not-activated pack
export const REFUND_PAYOUT = '5-7 working days';
export const REPLY_TIME = '2 working days';

// What a free account gets. There is no API for these two, so they mirror the backend:
//   FREE_TESTS     backend/routes/auth.js (tests_remaining at registration; 7 with a valid referral code)
//   FREE_TEST_DAYS backend/routes/payments.js (users.free_tests_expire_at = registration + this many days)
// If any changes there, change it here.
export const FREE_TESTS = 5;
export const FREE_TEST_DAYS = 30;
export const FREE_EXPIRY_NOTE = 'Buy any package and your whole balance, free tests included, stops expiring.';

// Short names for the plan badge (Profile, Sidebar), keyed by users.plan_type. `elite` is not sold any more but an old row can carry it;
// `semester` is the 3 Month Pack (the id is kept so old rows stay valid).
export const PLAN_NAMES = { free: 'Free', starter: 'Starter', monthly: 'Monthly', plus: 'Monthly Plus', semester: '3 Month', annual: 'Annual', elite: 'Elite' };

// Which plans the pricing screens show, and in what order. GET /payments/plans is the source of
// every number and every feature flag (tutor); this list only decides which ids are displayed (an id
// the UI has no copy for is skipped) so Pricing and Billing can never disagree about the line-up.
export const PLAN_ORDER = ['starter', 'monthly', 'plus', 'semester', 'annual'];
const validPlan = (p) => p && typeof p.name === 'string' && Number.isFinite(p.price) && Number.isFinite(p.tests) && Number.isFinite(p.validity_days);
export const orderedPlans = (plans) => PLAN_ORDER.filter(id => validPlan(plans && plans[id])).map(id => [id, plans[id]]);

// What a paid plan's validity period actually controls (backend: payments.js paidActive). While plan_expiry is in the future the plan's
// features are on: Medium, Hard and Adaptive papers (a free account gets Easy only) and, on plans with tutor:true, the AI Tutor.
// tests_remaining is never reset, so purchased tests stay in the balance.
export const VALIDITY_NOTE = 'How long the extras of a plan stay on: Medium, Hard and Adaptive papers, and the AI Tutor on plans that include it. Your tests do not expire.';
export const EASY_ONLY_NOTE = 'Free accounts take Easy papers. A package unlocks Medium, Hard and Adaptive.';

// A paid plan that has not run out (no expiry counts as active, like the backend).
export const paidActive = (u) => !!(u && u.plan_type && u.plan_type !== 'free' && (!u.plan_expiry || new Date(u.plan_expiry).getTime() > Date.now()));

// Whether the AI Tutor is on for this account, from the plan table (GET /payments/plans), never from a list of plan ids here. Mirrors
// backend tutorAllowed: an active plan with tutor:true, or a free user inside the free window. `plans` not loaded yet (null): true, the
// server is the authority and answers 403 plan_required.
export const tutorAllowed = (u, plans) => {
  if (!u || !plans) return true;
  if (paidActive(u)) return plans[u.plan_type] ? !!plans[u.plan_type].tutor : true;
  return !!(u.free_tests_expire_at && new Date(u.free_tests_expire_at).getTime() > Date.now());
};
// The cheapest plan that includes the tutor, by the order the pricing screens use.
export const firstTutorPlan = (plans) => (orderedPlans(plans || {}).find(([, p]) => p.tutor) || [])[1] || null;

// The free-test deadline (users.free_tests_expire_at) of an account with no active paid package, or null when there is
// nothing to say: no deadline, or a paid package is active (the backend ignores a stale deadline then, and a purchase clears it).
// { ms, expired }: the line is only worth showing while it is still ahead (!expired).
export const freeExpiry = (u) => {
  if (!u || !u.free_tests_expire_at) return null;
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
