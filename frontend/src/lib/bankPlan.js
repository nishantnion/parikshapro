// Planning for "Build all" on the Question bank screen. Pure, so the rules are testable without a browser or a server.
// Input is what GET /admin/bank/coverage already returns per class: sections [{ name, required, approved, draft, ... }].

// A bank with exactly `required` questions per section has no margin: one reported question that gets suspended takes the
// whole class offline for every student. The run therefore builds a small spare on top, unless the admin turns it off.
export const SPARE_PCT = 0.2;
export const SPARE_MIN = 2;
export const MIN_ASK = 5;        // a build costs one of the day's builds however small it is, so do not ask for fewer than this
export const MAX_ROUNDS = 3;     // builds attempted for one section in one run before moving on

export const targetFor = (required, spare = true) => (spare ? required + Math.max(SPARE_MIN, Math.ceil(required * SPARE_PCT)) : required);

// Questions to ask for when `need` more approved ones are wanted. Some drafts never survive the checks (structure, the
// model's own re-solve, duplicates, the second model), so ask for more than the gap, up to the server's per-build ceiling.
export const askFor = (need, maxCount) => Math.min(maxCount, Math.max(MIN_ASK, Math.ceil(need * 1.5)));

// Every (class, section) that is below its target, in class order. `cov` is { [class]: { data: { sections } } }.
export const planGaps = (classes, cov, spare = true) => classes.flatMap(cls => ((cov[cls] && cov[cls].data && cov[cls].data.sections) || [])
  .map(s => ({ cls, section: s.name, required: s.required, approved: s.approved, target: targetFor(s.required, spare), need: targetFor(s.required, spare) - s.approved }))
  .filter(g => g.need > 0));

// Builds one run needs. `min` assumes every asked question survives (it never does); `worst` is every gap using all its rounds.
export const estimate = (gaps, maxCount) => ({
  sections: gaps.length,
  minBuilds: gaps.reduce((n, g) => n + Math.ceil(g.need / maxCount), 0),
  worstBuilds: gaps.length * MAX_ROUNDS,
});

// Days on which builds have to run at a daily cap (the cap resets at 06:00 IST). Today counts only if it has builds left;
// with none left the work starts after the reset.
export const daysNeeded = (builds, cap, usedToday = 0) => {
  if (!(cap > 0)) return Infinity;
  if (builds <= 0) return 0;
  const left = Math.max(0, cap - usedToday);
  if (builds <= left) return 1;
  return (left > 0 ? 1 : 0) + Math.ceil((builds - left) / cap);
};

// Sub-topics to rotate through, so repeated builds of one section do not all ask the model for the same thing (each build is an
// independent call that cannot see earlier questions, so the same topic yields near-duplicates and a lower yield).
const TOPICS = {
  'Logical Reasoning': ['Number and letter series', 'Coding and decoding', 'Odd one out and classification', 'Ranking, order and direction sense', 'Logical deduction', 'Analogies and patterns'],
  'Mathematical Reasoning': ['Integers, fractions and decimals', 'Algebra and equations', 'Ratio, proportion and percentages', 'Lines, angles and triangles', 'Area and perimeter', 'Factors, multiples and divisibility', 'Data handling and averages'],
  'Everyday Mathematics': ['Money, profit and loss', 'Time, speed and distance', 'Measurement and units', 'Percentages and discounts', 'Ratio in daily life', 'Calendar and clock problems'],
  'Achievers Section': ['Pigeonhole and counting arguments', 'Invariants and parity', 'Working backwards', 'Casework and logic puzzles', 'Number patterns and constructions'],
};
const TOPIC_OK = /^[\p{L}\p{N} ,.'&()/+:-]{3,120}$/u;   // the server's rule for a build topic
export const topicFor = (section, n = 0) => {
  const list = TOPICS[section];
  const t = list ? list[((n % list.length) + list.length) % list.length] : `${section} practice`.replace(/[^\p{L}\p{N} ,.'&()/+:-]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 120);
  return TOPIC_OK.test(t) ? t : 'General practice';
};

// One class for the readiness card: { state, short: [{ name, by, approved, required, draft }], spare, approvedTotal, requiredTotal }.
// `spare` is the smallest surplus over a section's requirement: 0 means one suspended question would take the class offline.
export const classReadiness = (entry) => {
  if (!entry) return { state: 'loading', short: [], spare: 0 };
  if (entry.error) return { state: 'error', short: [], spare: 0, error: entry.error };
  if (entry.notServed) return { state: 'notServed', short: [], spare: 0 };
  const secs = entry.data.sections;
  const short = secs.filter(s => s.approved < s.required).map(s => ({ name: s.name, by: s.required - s.approved, approved: s.approved, required: s.required, draft: s.draft || 0 }));
  return {
    state: entry.data.availability ? entry.data.availability.status : (short.length ? 'building' : 'ready'),
    short,
    spare: short.length ? 0 : Math.min(...secs.map(s => s.approved - s.required)),
    approvedTotal: secs.reduce((n, s) => n + Math.min(s.approved, s.required), 0),
    requiredTotal: secs.reduce((n, s) => n + s.required, 0),
  };
};
