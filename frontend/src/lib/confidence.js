// Confidence Meter. The student may tag an answered question as Sure (p), 50-50 (h) or Guess (g) in the exam player. The server stores it as `conf` on each
// scored row. This turns the rows plus the paper's own marks/negative into one honest summary per level. Nothing here is a prediction: every figure is what
// happened on THIS paper, from the paper's own marking.
export const CONF_LEVELS = [{ id: 'p', label: 'Sure', hint: 'sure' }, { id: 'h', label: '50-50', hint: 'half sure' }, { id: 'g', label: 'Guess', hint: 'guess' }];
export const CONF_IDS = CONF_LEVELS.map(l => l.id);
// Fewer answers than this at a level and the line says it is only a hint.
export const CONF_MIN_SAMPLE = 5;
const r2 = (n) => Math.round(n * 100) / 100;

// The exam player's rule for a tag: it belongs to the answer it was given for, so choosing a DIFFERENT option clears it, choosing the same one keeps it.
// Returns the next { answers, confidence } maps (new objects).
export const pickAnswer = (answers, confidence, key, opt) => {
  const next = { answers: { ...answers, [key]: opt }, confidence: { ...confidence } };
  if (answers[key] !== opt) delete next.confidence[key];
  return next;
};

// rows: attempt.answers (scored rows, paper order). questions: the paper's questions flattened in the same order. Returns null when no answer carries a tag
// or the rows do not line up with the paper (the marks would be guesswork), else one entry per level that has at least one answer:
//   { id, label, attempted, right, earned, lost, net, accuracy, breakEven, groups, allNoNeg }
// A level can span questions marked differently (SSC MTS: 3/0 in one session and 3/-1 in the other; CAT: MCQ 3/-1, TITA 3/0), and one break-even for them
// would be right for none. So the marks are grouped by their own +m/-x. `groups` is [{ sections, m, x, attempted, right, breakEven }]; `breakEven` (whole
// percent, x / (m + x), the accuracy at which expected marks are zero) is set only when the level has ONE group with a penalty, else null. `allNoNeg` is true
// only when EVERY question of the paper has no negative marking, which is the only case in which the exam itself may be called penalty-free.
export const confidenceReport = (rows, questions) => {
  if (!Array.isArray(rows) || !Array.isArray(questions) || rows.length !== questions.length) return null;
  const acc = Object.fromEntries(CONF_IDS.map(id => [id, { attempted: 0, right: 0, earned: 0, lost: 0, groups: new Map() }]));
  let tagged = 0;
  rows.forEach((row, i) => {
    const a = row && row.answered && CONF_IDS.includes(row.conf) ? acc[row.conf] : null;
    if (!a) return;
    tagged++;
    const m = Number(row.marks ?? questions[i]?.marks) || 0;
    const x = Math.abs(Number(questions[i]?.negative) || 0);
    a.attempted++;
    if (row.isCorrect) { a.right++; a.earned += m; } else a.lost += x;
    const k = `${m}/${x}`;
    const g = a.groups.get(k) || { sections: [], m, x, attempted: 0, right: 0 };
    // "Session-I: Reasoning Ability" and "Session-I: Numerical Ability" are one clause: the part before the colon.
    const nm = String(row.section || '').split(':')[0].trim();
    if (nm && !g.sections.includes(nm)) g.sections.push(nm);
    g.attempted++; if (row.isCorrect) g.right++;
    a.groups.set(k, g);
  });
  if (!tagged) return null;
  const allNoNeg = questions.every(q => !(Math.abs(Number(q?.negative) || 0) > 0));
  const be = (g) => (g.x > 0 && g.m + g.x > 0 ? Math.round((g.x / (g.m + g.x)) * 100) : null);
  return CONF_LEVELS.filter(l => acc[l.id].attempted > 0).map(l => {
    const a = acc[l.id];
    const groups = [...a.groups.values()].map(g => ({ ...g, breakEven: be(g) }));
    return {
      id: l.id, label: l.label, attempted: a.attempted, right: a.right,
      earned: r2(a.earned), lost: r2(a.lost), net: r2(a.earned - a.lost),
      accuracy: Math.round((a.right / a.attempted) * 100),
      breakEven: groups.length === 1 ? groups[0].breakEven : null,
      groups, allNoNeg,
    };
  });
};

const marks = (n) => `${n} mark${Math.abs(n) === 1 ? '' : 's'}`;
const verdictOf = (l) => (l.net > 0 ? `paid off by +${marks(l.net)}` : l.net < 0 ? `cost you ${marks(-l.net)}` : 'came out even');
// The plain sentence under a level. Says "on this paper" because that is all it is; a small count says it is only a hint. It calls the EXAM penalty-free only
// when every question of the paper is; otherwise it says which questions were.
export const confidenceLine = (l) => {
  const head = `Your ${l.label} answers: ${l.right} of ${l.attempted} right.`;
  const hint = l.attempted < CONF_MIN_SAMPLE ? ` Only ${l.attempted} answer${l.attempted === 1 ? '' : 's'}, so take it as a hint, not a rule.` : '';
  if (l.groups.every(g => g.breakEven === null)) {
    const why = l.allNoNeg ? 'This exam has no negative marking, so a guess costs nothing here.' : 'These questions had no negative marking, so guessing cost nothing there.';
    return `${head} ${why}${hint}`;
  }
  if (l.groups.length === 1) return `${head} This exam needs ${l.breakEven}% to break even, so your ${l.label.toLowerCase()} answers ${verdictOf(l)} on this paper.${hint}`;
  // Mixed marking: one clause per group, then the one figure that is true whatever the marking, the net marks.
  const parts = l.groups.map(g => `${g.sections.length ? g.sections.join(' and ') : `+${g.m}/-${g.x}`}: ${g.breakEven === null ? 'no negative marking, guessing cost nothing there' : `needs ${g.breakEven}% to break even`} (${g.right} of ${g.attempted} right)`);
  return `${head} The marking differs by section, so there is no single break-even. ${parts.join('; ')}. Overall your ${l.label.toLowerCase()} answers ${verdictOf(l)} on this paper.${hint}`;
};
