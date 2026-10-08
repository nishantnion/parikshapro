const router = require('express').Router();
const { QueryTypes } = require('sequelize');
const { sequelize, ExamCategory } = require('../models');
const { auth } = require('../middleware/auth');
const { REGIONS } = require('../utils/regions');
const { SERIES } = require('../utils/olympiad');

// ── RANKINGS ──────────────────────────────────────────────────────────────────
// A rank here is ONLY a rank among ParikshaPro students. There is no peer data for a real
// exam rank and none is computed or implied anywhere. "all" means everyone on ParikshaPro.
//
// A student's score in an exam = AVG(percentage) over their submitted attempts in it,
// rounded to 1dp (so the number on screen is the number that was ranked). Order: higher
// score, then more attempts, then earlier first submission, then user id (so the order is
// total and the list and the "you" query can never disagree). Rank = 1 + users ahead.
//
// Hidden users (users.rank_hidden) are not part of the population at all: they never show in
// a list, and they do not move anyone else's rank or N, so nobody can infer that a hidden
// user exists from a gap. A hidden user still sees their own rank, as if slotted in.
//
// Everything is GROUP BY / AVG / COUNT in SQL — attempts are never loaded into memory.

const TOP_N = 20;
const PERCENTILE_MIN_N = 20;
const MIN_ATTEMPTS = Math.max(1, Math.floor(Number(process.env.RANK_MIN_ATTEMPTS)) || 1);
const TTL_MS = 60 * 1000;
const MAX_TARGETS = 5;

// One row per ranked student for (exam [, state]). Interpolated only with fixed fragments —
// every value goes through replacements.
const grouped = (withState) => `
  SELECT a.user_id AS user_id, u.rank_hidden AS rank_hidden,
         ROUND(AVG(a.percentage), 1) AS score, COUNT(*) AS n, MIN(a.submitted_at) AS first_at
  FROM exam_attempts a JOIN users u ON u.id = a.user_id
  WHERE a.exam_category_id = :exam AND a.status = 'submitted' AND u.role = 'student'
  ${withState ? 'AND u.state = :state' : ''}
  GROUP BY a.user_id, u.rank_hidden
  HAVING COUNT(*) >= :min`;

const sel = (sql, replacements) => sequelize.query(sql, { replacements: { min: MIN_ATTEMPTS, ...replacements }, type: QueryTypes.SELECT });

// ── caches (in-process, 60s) ─────────────────────────────────────────────────
// Only the PUBLIC part is cached: the top list and the population size. `you` is per caller
// and is always computed fresh. Cleared when a profile changes state / visibility, so a
// student who hides themselves leaves the list immediately rather than within a minute.
const topCache = new Map();
let catCache = { at: 0, ids: null };
const clearRankingCache = () => topCache.clear();

async function categories() {
  if (catCache.ids && Date.now() - catCache.at < TTL_MS) return catCache.ids;
  const rows = await ExamCategory.findAll({ attributes: ['id', 'name'], raw: true });
  // School Olympiad papers are never ranked (docs/olympiad-launch-gate.md, open item 2: a small bank is not a competition),
  // even if someone later adds an exam_categories row for a series id: it stays "Unknown exam" here and out of /summary.
  catCache = { at: Date.now(), ids: new Map(rows.filter(r => !Object.prototype.hasOwnProperty.call(SERIES, r.id)).map(r => [r.id, r.name])) };
  return catCache.ids;
}

async function publicTop(exam, state) {
  const key = `${exam}|${state || ''}`;
  const hit = topCache.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) return hit;
  const g = grouped(!!state);
  const p = { exam, ...(state ? { state } : {}) };
  const [rows, [{ c }]] = await Promise.all([
    sel(`SELECT g.user_id AS user_id, u.name AS name, g.score AS score, g.n AS n
         FROM (${g}) g JOIN users u ON u.id = g.user_id
         WHERE g.rank_hidden = 0
         ORDER BY g.score DESC, g.n DESC, g.first_at ASC, g.user_id ASC LIMIT ${TOP_N}`, p),
    sel(`SELECT COUNT(*) AS c FROM (${g}) g WHERE g.rank_hidden = 0`, p),
  ]);
  const entry = { at: Date.now(), total: Number(c), rows };
  topCache.set(key, entry);
  return entry;
}

// The caller's own standing. null when they are not ranked here (no qualifying attempts, or
// not a student). `total` counts the caller whether or not they are hidden.
async function standing(userId, exam, state) {
  const g = grouped(!!state);
  const [r] = await sel(
    `SELECT me.score AS score, me.n AS attempts,
            COALESCE(SUM(CASE WHEN p.user_id IS NOT NULL AND (
                p.score > me.score OR (p.score = me.score AND (p.n > me.n OR (p.n = me.n AND (
                  p.first_at < me.first_at OR (p.first_at = me.first_at AND p.user_id < me.user_id)))))
              ) THEN 1 ELSE 0 END), 0) AS ahead,
            COUNT(p.user_id) AS others
     FROM (${g}) me
     LEFT JOIN (${g}) p ON p.rank_hidden = 0 AND p.user_id <> me.user_id
     WHERE me.user_id = :uid
     GROUP BY me.user_id, me.score, me.n`,
    { exam, uid: userId, ...(state ? { state } : {}) });
  if (!r) return null;
  return { rank: Number(r.ahead) + 1, total: Number(r.others) + 1, score: Number(r.score), attempts: Number(r.attempts) };
}

// "First L." — first name plus the initial of the last word.
//
// This string is shown to every student in an exam, and many of them are school
// children, so it is built only from things that are recognisably a NAME. A name
// is not validated at the source (register accepts any 2-100 characters), which
// means an adult could register as "t.me/handle" or a phone number, score once
// in a thin exam, and sit in the top 20 with a way to contact children. So every
// token must be letters (any script, including combining marks — Devanagari and
// Tamil need them), with only an apostrophe or hyphen inside and at most one
// trailing dot for an initial. A digit, "/", ":", "@", "(" or an interior dot
// (which is what a domain looks like) makes the whole name "Student".
const NAME_TOKEN = /^[\p{L}\p{M}'’-]+\.?$/u;

function maskName(name) {
  let parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  // A single token like "Ravi-Sharma" / "ravi_sharma" is first+last typed without a space: treat - and _ as the
  // separator (each side at least 2 letters, so "a_b" is still refused) so the surname is not shown whole.
  if (parts.length === 1) { const seg = parts[0].split(/[-_]+/).filter(Boolean); if (seg.length > 1 && seg.every(s => Array.from(s).length >= 2)) parts = seg; }
  if (!parts.length || parts.length > 6 || !parts.every(p => NAME_TOKEN.test(p))) return 'Student';
  const first = Array.from(parts[0].replace(/\.$/, '')).slice(0, 20).join('');
  if (parts.length === 1) return first;
  return `${first} ${Array.from(parts[parts.length - 1])[0].toLocaleUpperCase()}.`;
}

const noteFor = (total, state) => {
  const who = state ? `ParikshaPro students in ${state}` : 'ParikshaPro students';
  let n = `This is a rank among ${who} only. It is not a real exam rank.`;
  if (total > 0 && total < PERCENTILE_MIN_N) n += ` Only ${total} student${total === 1 ? ' is' : 's are'} ranked so far.`;
  return n;
};

const parseTargets = (v) => {
  let a = v;
  if (typeof a === 'string') { try { a = JSON.parse(a); } catch { a = []; } }
  return Array.isArray(a) ? [...new Set(a.filter(x => typeof x === 'string'))].slice(0, MAX_TARGETS) : [];
};

// The state allow-list, so the picker never carries its own copy.
router.get('/states', auth, (req, res) => res.json({ states: REGIONS }));

router.get('/', auth, async (req, res) => {
  try {
    const exam = String(req.query.exam || '');
    const scope = req.query.scope === undefined ? 'all' : String(req.query.scope);
    if (!['all', 'state'].includes(scope)) return res.status(400).json({ error: 'scope must be "all" or "state"' });
    const cats = await categories();
    if (!cats.has(exam)) return res.status(400).json({ error: 'Unknown exam' });
    const state = scope === 'state' ? req.user.state : null;
    if (scope === 'state' && !state) return res.status(400).json({ error: 'Set your state to see your state ranking.' });

    const [pub, mine] = await Promise.all([
      publicTop(exam, state),
      req.user.role === 'student' ? standing(req.user.id, exam, state) : null,
    ]);
    // Only the caller's own standing is per-user; the cached part is shared.
    const you = mine && {
      rank: mine.rank, score: mine.score, attempts: mine.attempts,
      percentile: mine.total >= PERCENTILE_MIN_N ? Math.floor(((mine.total - mine.rank) / mine.total) * 100) : null,
    };
    const total = mine ? mine.total : pub.total;
    res.json({
      exam, exam_name: cats.get(exam), scope, state, total, min_attempts: MIN_ATTEMPTS, you,
      top: pub.rows.map((r, i) => ({ rank: i + 1, name: maskName(r.name), score: Number(r.score), attempts: Number(r.n), is_you: r.user_id === req.user.id })),
      note: noteFor(total, state),
    });
  } catch (err) { (console.error('[rankings]', err), res.status(500).json({ error: 'Something went wrong' })); }
});

router.get('/summary', auth, async (req, res) => {
  try {
    const cats = await categories();
    const exams = parseTargets(req.user.target_exams).filter(e => cats.has(e));
    const student = req.user.role === 'student';
    const pick = (s) => (s ? { rank: s.rank, total: s.total } : null);
    const out = await Promise.all(exams.map(async (exam) => {
      const [all, st] = student
        ? await Promise.all([standing(req.user.id, exam, null), req.user.state ? standing(req.user.id, exam, req.user.state) : null])
        : [null, null];
      return { exam, exam_name: cats.get(exam), all: pick(all), state: pick(st) };
    }));
    res.json({ summary: out, state: req.user.state || null });
  } catch (err) { (console.error('[rankings]', err), res.status(500).json({ error: 'Something went wrong' })); }
});

module.exports = { router, clearRankingCache, maskName };
