// "Where did my marks go?" and the guessing rule. Pure arithmetic over what the results screen already has: the scored rows (answered / isCorrect) and the
// paper's own marks and negative per question. Nothing is estimated, and when the numbers do not add up the caller gets null and shows nothing.
const r2 = (n) => Math.round(n * 100) / 100;
const num = (v) => typeof v === 'number' && Number.isFinite(v);
const EPS = 0.011;

// rows: attempt.answers (scored rows, paper order). questions: the paper's questions flattened in the same order. opts.maxScore / opts.rawScore are the
// attempt's stored figures, used only to CHECK the sum (a mismatch means something about this attempt is off, so the block is hidden rather than wrong).
// max = every question right; notAttempted = marks of the unanswered; wrongLost = the +marks the wrong answers did not earn; penalty = the negative marking
// on them; score = max - notAttempted - wrongLost - penalty, which is the paper's true marks before the floor at 0 (the stored score is floored).
// Returns null if any question has no numeric marks, rows and paper do not line up, or the sum disagrees with the stored max / raw score.
export const marksBreakdown = (rows, questions, { maxScore, rawScore } = {}) => {
  if (!Array.isArray(rows) || !Array.isArray(questions) || !questions.length || rows.length !== questions.length) return null;
  if (questions.some(q => !q || !num(q.marks))) return null;
  let max = 0, notAttempted = 0, wrongLost = 0, penalty = 0, right = 0, wrong = 0, skipped = 0;
  questions.forEach((q, i) => {
    const row = rows[i] || {}; const m = q.marks; const x = Math.abs(num(q.negative) ? q.negative : 0);
    max += m;
    if (!row.answered) { notAttempted += m; skipped++; } else if (row.isCorrect) right++; else { wrongLost += m; penalty += x; wrong++; }
  });
  const score = max - notAttempted - wrongLost - penalty;
  if (num(maxScore) && Math.abs(maxScore - max) > EPS) return null;
  if (num(rawScore) && Math.abs(rawScore - score) > EPS) return null;
  return {
    max: r2(max), notAttempted: r2(notAttempted), wrongLost: r2(wrongLost), penalty: r2(penalty), score: r2(score),
    right, wrong, skipped,
    // Total marks the wrong answers cost against getting them right, and how much of it was the penalty.
    wrongCost: r2(wrongLost + penalty),
    hasNegative: questions.some(q => num(q.negative) && q.negative < 0),
  };
};

const pct = (m, x) => Math.round((x / (m + x)) * 100);
// One line for the instructions screen. sections: [{ name, questions }] as the paper has them. Break-even accuracy for a guess is x / (m + x): the chance of
// being right at which the expected marks are zero. null if any question has no numeric marks.
export const guessRule = (sections) => {
  const per = []; // [{ name, m, x }] per section, in order
  for (const s of sections || []) {
    const qs = s?.questions || [];
    if (!qs.length) continue;
    if (qs.some(q => !q || !num(q.marks) || q.marks <= 0)) return null;
    const pairs = [...new Set(qs.map(q => `${q.marks}/${Math.abs(num(q.negative) ? q.negative : 0)}`))];
    pairs.forEach(p => { const [m, x] = p.split('/').map(Number); per.push({ name: s.name, m, x }); });
  }
  if (!per.length) return null;
  // No penalty in ANY section (MHT CET: 1/0 and 2/0): there is nothing to break even against, whatever the marks per question.
  if (per.every(p => p.x === 0)) return 'This exam has no negative marking: attempt every question.';
  const keys = [...new Set(per.map(p => `${p.m}/${p.x}`))];
  if (keys.length === 1) {
    const { m, x } = per[0];
    return x > 0 ? `Break-even accuracy for a guess in this exam is ${pct(m, x)}%: guess only if you are more sure than that.` : 'This exam has no negative marking: attempt every question.';
  }
  // The scheme differs between sections (NDA): one clause per section, so the number is never a blend that is right for none of them.
  const parts = per.map(p => `${p.name} ${p.x > 0 ? `${pct(p.m, p.x)}%` : 'no penalty'}`);
  return `Break-even accuracy for a guess depends on the section: ${parts.join(', ')}. Guess only if you are more sure than the break-even.`;
};
