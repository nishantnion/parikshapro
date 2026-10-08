// School Olympiad mocks — series config, the structural quality gate, and paper
// assembly. Design: docs/olympiad-design.md.
//
// THE RULE THIS FILE EXISTS TO KEEP: a question reaches a student only while its
// review_status is 'approved'. Nothing in here calls an LLM. assembleFromBank is
// a database read; if the bank is short it THROWS NotEnoughQuestions, and the
// caller answers 409. There is deliberately no fallback to live generation.
const crypto = require('crypto');
const { Op, fn } = require('sequelize');

// ── SERIES (data, not code) ───────────────────────────────────────────────────
// Adding a series or class band is an entry here plus a bank build. Pattern for
// SOF IMO Level 1, classes 5-12 (design §2.1): 50 Q, 60 marks, 60 min, no
// negative marking. v1 serves classes 6-10 only (design §1, §4, §10.1).
//
// `exemplar` is hand-checked style guidance for the draft prompt, never a
// question that gets served. `style` is what makes the section olympiad-style.
const MATHS_5_12 = [
  { name: 'Logical Reasoning', count: 15, marking: { correct: 1, wrong: 0 },
    style: 'Number/letter series, coding-decoding, odd-one-out, ranking, simple logical deduction. All text; no figures.',
    exemplar: { question: 'Find the next number: 2, 6, 12, 20, 30, ?', options: ['A) 40', 'B) 42', 'C) 44', 'D) 38'], correct: 'B', solution: 'The differences are 4, 6, 8, 10, so the next difference is 12 and 30 + 12 = 42.' } },
  { name: 'Mathematical Reasoning', count: 20, marking: { correct: 1, wrong: 0 },
    style: 'Concept-based school-syllabus mathematics that needs one real idea, not a formula lookup.',
    exemplar: { question: 'The sum of three consecutive odd numbers is 75. What is the largest of them?', options: ['A) 25', 'B) 27', 'C) 29', 'D) 23'], correct: 'B', solution: 'Let the numbers be n-2, n, n+2. Their sum is 3n = 75, so n = 25 and the largest is 27.' } },
  { name: 'Everyday Mathematics', count: 10, marking: { correct: 1, wrong: 0 },
    style: 'Money, time, measurement, percentages and ratios in a realistic everyday setting.',
    exemplar: { question: 'A shopkeeper marks a shirt 25% above its cost and then allows a 20% discount on the marked price. His profit percent is', options: ['A) 5%', 'B) 0%', 'C) 10%', 'D) 2%'], correct: 'B', solution: 'Take cost = 100. Marked price = 125. After a 20% discount the price is 100, the same as cost, so there is no profit.' } },
  { name: 'Achievers Section', count: 5, marking: { correct: 3, wrong: 0 },
    style: 'Olympiad-grade: needs an insight or a non-obvious construction (invariants, counting arguments, working backwards, parity, pigeonhole, casework). NOT a textbook question with bigger numbers; reject any question whose full solution is a single formula substitution.',
    exemplar: { question: 'Among any 13 people, at least how many must have their birthday in the same month?', options: ['A) 1', 'B) 2', 'C) 3', 'D) 12'], correct: 'B', solution: 'There are 12 months for 13 people. By the pigeonhole principle some month is shared by at least 2 people, and 13 people can be spread so that no month has 3.' } },
];

const SERIES = {
  sof_imo: {
    name: 'SOF IMO', subject: 'Mathematics',
    variants: [{ id: 'level1', label: 'Level 1' }],
    patterns: [{ variant: 'level1', classes: [6, 7, 8, 9, 10], duration: 60, sections: MATHS_5_12 }],
    syllabus: (c) => `Use only concepts from the NCERT/CBSE class ${c} mathematics syllabus and below. No trigonometry, calculus or coordinate geometry unless it is in class ${c}.`,
  },
};

const seriesClasses = (s) => [...new Set(s.patterns.flatMap(p => p.classes))].sort((a, b) => a - b);

// The resolved paper definition for (series, class, variant), or null if the
// series does not serve it.
const patternFor = (seriesId, classLevel, variant = 'level1') => {
  const s = SERIES[seriesId];
  const p = s && s.patterns.find(x => x.variant === variant && x.classes.includes(Number(classLevel)));
  if (!p) return null;
  const v = s.variants.find(x => x.id === variant);
  const total = p.sections.reduce((a, x) => a + x.count, 0);
  return {
    series_id: seriesId, class_level: Number(classLevel), variant, name: `${s.name} ${v.label} — Class ${classLevel}`,
    sections: p.sections.map(({ name, count, marking }) => ({ name, count, marking })),
    section_defs: p.sections, syllabus: s.syllabus(classLevel),
    total_questions: total, total_marks: p.sections.reduce((a, x) => a + x.count * x.marking.correct, 0), duration_minutes: p.duration,
  };
};

// `marking_scheme` for the category card: the modal per-question value (design
// §6.1). sections[].marking carries the truth.
const modalMarking = (sections) => {
  const tally = new Map();
  for (const s of sections) { const k = `${s.marking.correct}/${s.marking.wrong}`; tally.set(k, (tally.get(k) || 0) + s.count); }
  const [best] = [...tally.entries()].sort((a, b) => b[1] - a[1])[0];
  const [correct, wrong] = best.split('/').map(Number);
  return { correct, wrong };
};

// Entries appended to GET /exams/categories while the flag is on.
const categoryEntries = () => Object.entries(SERIES).map(([id, s]) => {
  const classes = seriesClasses(s);
  const p = patternFor(id, classes[0], s.variants[0].id);
  return {
    id, name: s.name, family: 'olympiad', subject: s.subject, classes, variants: s.variants,
    sections: p.sections, total_questions: p.total_questions, duration_minutes: p.duration_minutes,
    marking_scheme: modalMarking(p.sections),
  };
});

// ── GATE 1: structural check (design §10) — reject, do not repair ─────────────
const LETTERS = ['A', 'B', 'C', 'D'];
const FIGURE_REF = /\b(in|from|by|see|using) the (given |above |following |adjacent )?(figure|diagram|picture|image)\b|\bshown (below|above)\b|\b(figure|diagram) (below|above)\b|\bas shown\b/i;

const balanced = (t) => {
  const s = String(t).replace(/\\[{}$]/g, '');
  if ((s.match(/\$/g) || []).length % 2) return false;
  if ((s.match(/\\\(/g) || []).length !== (s.match(/\\\)/g) || []).length) return false;
  if ((s.match(/\\\[/g) || []).length !== (s.match(/\\\]/g) || []).length) return false;
  let d = 0;
  for (const ch of s) { if (ch === '{') d++; else if (ch === '}' && --d < 0) return false; }
  return d === 0;
};

const contentHash = (question) => crypto.createHash('sha256').update(String(question).toLowerCase().trim()).digest('hex');

// Options must be four distinct strings. A model that already prefixed them
// "A) " in order keeps that; bare ones get the prefix. A mix is rejected. That
// is formatting, not repair: the content is never touched.
const normaliseOptions = (opts) => {
  if (!Array.isArray(opts) || opts.length !== 4 || opts.some(o => typeof o !== 'string')) return null;
  const pre = opts.map((o, i) => new RegExp(`^\\s*${LETTERS[i]}\\s*[\\).:]\\s*`).test(o));
  if (pre.some(Boolean) && !pre.every(Boolean)) return null;
  const bare = opts.map((o, i) => (pre[i] ? o.replace(new RegExp(`^\\s*${LETTERS[i]}\\s*[\\).:]\\s*`), '') : o).trim());
  if (bare.some(b => !b || b.length > 200)) return null;
  if (new Set(bare.map(b => b.toLowerCase())).size !== 4) return null;
  return bare.map((b, i) => `${LETTERS[i]}) ${b}`);
};

// Used on a model's raw output AND on an admin edit / approval, so a malformed
// row cannot be approved by any route. Returns { q } or { reason }.
const validateQuestion = (raw) => {
  if (!raw || typeof raw !== 'object') return { reason: 'not an object' };
  const question = typeof raw.question === 'string' ? raw.question.trim() : '';
  if (question.length < 15 || question.length > 1500) return { reason: 'question length' };
  const options = normaliseOptions(raw.options);
  if (!options) return { reason: 'options must be 4 distinct strings' };
  const correct = typeof raw.correct === 'string' ? raw.correct.trim().toUpperCase() : '';
  if (!LETTERS.includes(correct)) return { reason: 'correct must be A-D' };
  const solution = typeof raw.solution === 'string' ? raw.solution.trim() : '';
  if (solution.length < 40) return { reason: 'solution missing or under 40 chars' };
  if (solution.length > 4000) return { reason: 'solution too long' };
  if ([question, ...options, solution].some(t => !balanced(t))) return { reason: 'unbalanced LaTeX or braces' };
  if (FIGURE_REF.test(question)) return { reason: 'refers to a figure (platform is text-only)' };
  const topic = typeof raw.topic === 'string' ? raw.topic.trim().slice(0, 120) : null;
  return { q: { question, options, correct, solution, topic: topic || null } };
};

// ── ASSEMBLY ──────────────────────────────────────────────────────────────────
class NotEnoughQuestions extends Error {
  constructor(short) { super('not enough approved questions'); this.name = 'NotEnoughQuestions'; this.short = short; }
}

const hashOrder = (seed, id) => crypto.createHash('sha256').update(`${seed}:${id}`).digest('hex');

// Pure, so it is testable without a DB. Deterministic for a given (candidates,
// seen, weak, seed): unseen before seen, weak topics first, then a seeded hash
// order. Returns the chosen candidates, or fewer than `count` if short.
const pickQuestions = (cands, count, { seen = new Set(), weak = new Set(), seed = '' } = {}) => {
  const key = (c) => [seen.has(c.id) ? 1 : 0, c.topic && weak.has(c.topic) ? 0 : 1, hashOrder(seed, c.id)];
  const sorted = [...cands].sort((a, b) => { const x = key(a), y = key(b); return x[0] - y[0] || x[1] - y[1] || (x[2] < y[2] ? -1 : x[2] > y[2] ? 1 : 0); });
  return sorted.slice(0, count);
};

const approvedWhere = (p, sectionName) => ({
  series_id: p.series_id, class_level: p.class_level, variant: p.variant, language: 'en',
  ...(sectionName ? { section_name: sectionName } : {}), review_status: 'approved',
});

// Readiness from approved counts per section: ready only when EVERY section has enough (a surplus in one cannot cover another).
const availabilityOf = (p, have) => {
  const short = p.sections.filter(s => (have[s.name] || 0) < s.count).map(s => s.name);
  const approved = p.sections.reduce((a, s) => a + (have[s.name] || 0), 0);
  return { status: !short.length ? 'ready' : approved > 0 ? 'building' : 'unavailable', approved_questions: approved, required: p.total_questions, short_sections: short, by_section: have };
};

// How many approved questions exist per section, vs what the paper needs.
const bankAvailability = async (p) => {
  const { QuestionBank } = require('../models');
  const rows = await QuestionBank.findAll({ attributes: ['section_name', [fn('COUNT', '*'), 'n']], where: approvedWhere(p), group: ['section_name'], raw: true });
  return availabilityOf(p, Object.fromEntries(rows.map(r => [r.section_name, Number(r.n)])));
};

// Readiness of EVERY (variant, class) of a series in one grouped read, for the picker: { level1: { 6: 'ready', 7: 'building', 8: 'unavailable' } }.
// Public (it rides on GET /exams/categories) and cached 30s so the picker cannot turn into a query per visit. Informational only:
// /start re-checks the bank itself and stays the one gate.
const AVAIL_TTL_MS = 30 * 1000;
const availCache = new Map();
const clearAvailabilityCache = () => availCache.clear();
// Concurrent misses share one in-flight query, and a failed read is remembered for a few seconds (as 'no availability') so a database
// problem cannot turn every anonymous request into its own query.
const AVAIL_FAIL_TTL_MS = 5 * 1000;
const seriesAvailability = (seriesId) => {
  const hit = availCache.get(seriesId);
  if (hit && Date.now() - hit.at < (hit.failed ? AVAIL_FAIL_TTL_MS : AVAIL_TTL_MS)) return hit.failed ? Promise.reject(hit.err) : Promise.resolve(hit.value);
  if (hit && hit.pending) return hit.pending;
  const pending = loadAvailability(seriesId).then((value) => { availCache.set(seriesId, { at: Date.now(), value }); return value; }, (err) => { availCache.set(seriesId, { at: Date.now(), failed: true, err }); throw err; });
  availCache.set(seriesId, { at: 0, pending });
  return pending;
};
const loadAvailability = async (seriesId) => {
  const { QuestionBank } = require('../models');
  const rows = await QuestionBank.findAll({ attributes: ['class_level', 'variant', 'section_name', [fn('COUNT', '*'), 'n']], where: { series_id: seriesId, language: 'en', review_status: 'approved' }, group: ['class_level', 'variant', 'section_name'], raw: true });
  const have = {};
  for (const r of rows) (have[`${r.variant}|${r.class_level}`] ||= {})[r.section_name] = Number(r.n);
  const value = {};
  for (const pat of SERIES[seriesId].patterns) for (const c of pat.classes) (value[pat.variant] ||= {})[c] = availabilityOf(patternFor(seriesId, c, pat.variant), have[`${pat.variant}|${c}`] || {}).status;
  return value;
};

// Build the exam_data a paper is stored as — the exact shape generateExamPaper
// returns, so scoring, resume and results are unchanged. Throws
// NotEnoughQuestions when the bank cannot fill every section; never calls an LLM.
const assembleFromBank = async ({ pattern: p, userId, seed }) => {
  const { QuestionBank, ExamAttempt } = require('../models');

  // Questions this student has already seen, and topics they keep getting wrong,
  // both read from their finished papers in this series. bankId is written by /submit.
  const prior = await ExamAttempt.findAll({ where: { user_id: userId, exam_category_id: p.series_id, status: 'submitted' }, order: [['submitted_at', 'DESC']], limit: 10, attributes: ['answers'] });
  const seen = new Set(), weak = new Set();
  prior.forEach((a, i) => (Array.isArray(a.answers) ? a.answers : []).forEach(x => {
    if (i < 5 && x.bankId) seen.add(x.bankId);
    if (x.answered && !x.isCorrect && x.topic) weak.add(x.topic);
  }));

  const picked = [], short = [];
  for (const s of p.sections) {
    const cands = await QuestionBank.findAll({ where: approvedWhere(p, s.name), attributes: ['id', 'topic'], raw: true });
    if (cands.length < s.count) { short.push(s.name); continue; }
    picked.push({ section: s, ids: pickQuestions(cands, s.count, { seen, weak, seed }).map(c => c.id) });
  }
  if (short.length) throw new NotEnoughQuestions(short);

  // Re-assert 'approved' on the fetch itself: a question suspended between the
  // pick and now simply is not returned, and the count check below turns that
  // into a 409 rather than a short paper.
  const rows = await QuestionBank.findAll({ where: { id: { [Op.in]: picked.flatMap(x => x.ids) }, review_status: 'approved' } });
  const byId = new Map(rows.map(r => [r.id, r]));
  let nextId = 1, totalMarks = 0;
  const sections = picked.map(({ section, ids }) => {
    const missing = ids.filter(id => !byId.has(id));
    if (missing.length) throw new NotEnoughQuestions([section.name]);
    return {
      name: section.name,
      questions: ids.map(id => byId.get(id)).sort((a, b) => (hashOrder(seed, a.id) < hashOrder(seed, b.id) ? -1 : 1)).map(r => {
        if (r.review_status !== 'approved') throw new Error('invariant: unapproved question reached assembly');
        totalMarks += r.marks;
        return { id: nextId++, bank_id: r.id, type: r.q_type, question: r.question, options: r.options, correct: r.correct, topic: r.topic, difficulty: 'Olympiad', solution: r.solution, marks: r.marks, negative: r.negative };
      }),
    };
  });
  // bank_ids is returned BESIDE exam_data, not in it: forCandidate spreads the top level of exam_data.
  return { exam_data: { exam_title: `${p.name} Mock`, total_marks: totalMarks, duration_minutes: p.duration_minutes, sections }, bank_ids: picked.flatMap(x => x.ids) };
};

module.exports = { SERIES, patternFor, seriesClasses, categoryEntries, modalMarking, validateQuestion, normaliseOptions, contentHash, pickQuestions, bankAvailability, seriesAvailability, clearAvailabilityCache, assembleFromBank, approvedWhere, NotEnoughQuestions, LETTERS };
