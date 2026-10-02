// Constants shared across the split screen files. Pulled out of the old
// monolithic pages/index.jsx verbatim — no behaviour change.
export const EXAM_ICONS = { jee: '⚙️', jee_adv: '🔬', neet: '⚕️', upsc: '🏛️', ibps: '🏦', ssc: '📋', gate: '💻', nda: '⚔️', rrb: '🚂', cat: '📈', cuet: '🎓' };
export const EXAM_LABELS = { jee: 'JEE Main', jee_adv: 'JEE Advanced', neet: 'NEET UG', upsc: 'UPSC CSE', ibps: 'IBPS PO', ssc: 'SSC CGL', gate: 'GATE CS', nda: 'NDA', rrb: 'RRB NTPC', cat: 'CAT', cuet: 'CUET UG' };
// API's /exams/categories response has no icon/color fields — source those from
// the frontend's own maps instead of reading undefined properties off the API object.
export const EXAM_COLORS = { jee: '#f7b731', jee_adv: '#ff6b35', neet: '#00d4aa', upsc: '#a855f7', ibps: '#3b82f6', ssc: '#f7b731', gate: '#00d4aa', nda: '#ff4757', rrb: '#7070a0', cat: '#3b82f6', cuet: '#a855f7' };
export const PLAN_COLORS = { free: '#7070a0', starter: '#f7b731', monthly: '#00d4aa', semester: '#3b82f6', annual: '#a855f7', elite: '#ff6b35' };
// Backend forces every generated paper to this size while the daily quota keeps
// access (keeps AI spend predictable) — mirror it here so the question-count
// picker never promises a bigger paper than what actually gets generated.
export const TEST_MODE_CAP = 15;

// What the exam player needs in router state. /start returns any progress that
// was autosaved earlier, so an exam reopened after a crash resumes with the
// answers and the clock where the student left them.
export const openExamState = (d) => ({
  attemptId: d.attempt_id,
  examData: d.exam_data,
  duration: d.duration_minutes,
  answers: d.answers || {},
  marked: d.marked || {},
  timeLeftSeconds: d.time_left_seconds ?? undefined,
});

// Score-band colour, derived from the §6.2 token set instead of each screen
// hardcoding its own 60/40 thresholds and colours.
export const bandColor = (pct) => (pct >= 60 ? 'var(--band-good)' : pct >= 40 ? 'var(--band-mid)' : 'var(--band-low)');
