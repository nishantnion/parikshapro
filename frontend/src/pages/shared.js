// Constants shared across the split screen files. Pulled out of the old
// monolithic pages/index.jsx verbatim — no behaviour change.
export const EXAM_ICONS = { jee: '⚙️', jee_adv: '🔬', neet: '⚕️', upsc: '🏛️', ibps: '🏦', ssc: '📋', gate: '💻', nda: '⚔️', rrb: '🚂', cat: '📈', cuet: '🎓' };
export const EXAM_LABELS = { jee: 'JEE Main', jee_adv: 'JEE Advanced', neet: 'NEET UG', upsc: 'UPSC CSE', ibps: 'IBPS PO', ssc: 'SSC CGL', gate: 'GATE CS', nda: 'NDA', rrb: 'RRB NTPC', cat: 'CAT', cuet: 'CUET UG' };
// API's /exams/categories response has no icon/color fields — source those from
// the frontend's own maps instead of reading undefined properties off the API object.
export const EXAM_COLORS = { jee: '#f7b731', jee_adv: '#ff6b35', neet: '#00d4aa', upsc: '#a855f7', ibps: '#3b82f6', ssc: '#f7b731', gate: '#00d4aa', nda: '#ff4757', rrb: '#7070a0', cat: '#3b82f6', cuet: '#a855f7' };

// The three maps above are the original eleven. The catalogue has many more, and the
// server can add one without a frontend release, so nothing may assume an id is in them.
// Names the catalogue has told us about (lib/catalogue.js calls learnExams), then the
// static map, then a label derived from the id: an unknown exam renders as "RRB GROUP D",
// never as "undefined" and never as a crash.
const LEARNED = {};
export const learnExams = (list) => { (list || []).forEach(c => { if (c && c.id && c.name) LEARNED[c.id] = String(c.name); }); };
const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
export const examLabel = (id) => {
  if (!id) return 'Exam';
  const k = String(id);
  if (own(LEARNED, k)) return LEARNED[k];
  if (own(EXAM_LABELS, k)) return EXAM_LABELS[k];
  return k.replace(/[_-]+/g, ' ').toUpperCase();
};
// Badge colours for the old palette, with a neutral token fallback for any other exam.
export const examBadgeStyle = (id) => {
  const hex = own(EXAM_COLORS, id) ? EXAM_COLORS[id] : null;
  if (!hex) return { background: 'var(--blue-soft)', color: 'var(--blue)' };
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map(c => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return { background: hex, color: 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.32 ? 'var(--ink)' : 'var(--blue-ink)' };
};
// A marks figure for a student: at most two decimals, no float noise ("266.67999999" -> 266.68, "4.0" -> 4).
export const num2 = (n) => (Number.isFinite(Number(n)) ? Math.round(Number(n) * 100) / 100 : n);
// What goes where an exam's difficulty was shown. An olympiad paper has no difficulty (the server stores a
// placeholder Medium), so it reads 'Class 7 · Level 1' from the row's own class_level and paper_variant.
const levelLabel = (v) => (v ? String(v).replace(/^([a-z]+)(\d+)$/i, '$1 $2').replace(/^./, c => c.toUpperCase()) : '');
export const difficultyText = (r) => (r && r.class_level != null ? ['Class ' + r.class_level, levelLabel(r.paper_variant)].filter(Boolean).join(' · ') : (r && r.difficulty) || '');
export const examInitials = (name = '') => String(name).replace(/[^A-Za-z ]/g, '').trim().slice(0, 2).toUpperCase() || '?';

export const PLAN_COLORS = { free: '#7070a0', starter: '#f7b731', monthly: '#00d4aa', plus: '#14b8a6', semester: '#3b82f6', annual: '#a855f7', elite: '#ff6b35' };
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
