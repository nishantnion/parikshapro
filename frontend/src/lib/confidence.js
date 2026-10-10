// Tukka Meter. The student may tag an answered question as Pakka (p), 50-50 (h) or Tukka (g) in the exam player. The server stores it as `conf` on each
// scored row. This turns the rows plus the paper's own marks/negative into one honest summary per level. Nothing here is a prediction: every figure is what
// happened on THIS paper, from the paper's own marking.
export const CONF_LEVELS = [{ id: 'p', label: 'Pakka', hint: 'sure' }, { id: 'h', label: '50-50', hint: 'half sure' }, { id: 'g', label: 'Tukka', hint: 'guess' }];
export const CONF_IDS = CONF_LEVELS.map(l => l.id);
// Fewer answers than this at a level and the line says it is only a hint.
export const CONF_MIN_SAMPLE = 5;
const r2 = (n) => Math.round(n * 100) / 100;

// rows: attempt.answers (scored rows, paper order). questions: the paper's questions flattened in the same order. Returns null when no answer carries a tag
// or the rows do not line up with the paper (the marks would be guesswork), else [{ id, label, attempted, right, earned, lost, net, accuracy, breakEven }]
// for the levels that have at least one answer. breakEven is a whole percent, or null when none of those questions has negative marking (guessing is free).
// It is the accuracy at which expected marks are zero: sum(negative) / (sum(marks) + sum(negative)), which is x/(m+x) for a plain +m/-x paper.
export const confidenceReport = (rows, questions) => {
  if (!Array.isArray(rows) || !Array.isArray(questions) || rows.length !== questions.length) return null;
  const acc = Object.fromEntries(CONF_IDS.map(id => [id, { attempted: 0, right: 0, earned: 0, lost: 0, gainSum: 0, lossSum: 0 }]));
  let tagged = 0;
  rows.forEach((row, i) => {
    const a = row && row.answered && CONF_IDS.includes(row.conf) ? acc[row.conf] : null;
    if (!a) return;
    tagged++;
    const m = Number(row.marks ?? questions[i]?.marks) || 0;
    const x = Math.abs(Number(questions[i]?.negative) || 0);
    a.attempted++; a.gainSum += m; a.lossSum += x;
    if (row.isCorrect) { a.right++; a.earned += m; } else a.lost += x;
  });
  if (!tagged) return null;
  return CONF_LEVELS.filter(l => acc[l.id].attempted > 0).map(l => {
    const a = acc[l.id];
    return {
      id: l.id, label: l.label, attempted: a.attempted, right: a.right,
      earned: r2(a.earned), lost: r2(a.lost), net: r2(a.earned - a.lost),
      accuracy: Math.round((a.right / a.attempted) * 100),
      breakEven: a.lossSum > 0 && a.gainSum + a.lossSum > 0 ? Math.round((a.lossSum / (a.gainSum + a.lossSum)) * 100) : null,
    };
  });
};

const marks = (n) => `${n} mark${Math.abs(n) === 1 ? '' : 's'}`;
// The plain sentence under a level. Says "on this paper" because that is all it is; a small count says it is only a hint.
export const confidenceLine = (l) => {
  const head = `Your ${l.label} answers: ${l.right} of ${l.attempted} right.`;
  const hint = l.attempted < CONF_MIN_SAMPLE ? ` Only ${l.attempted} answer${l.attempted === 1 ? '' : 's'}, so take it as a hint, not a rule.` : '';
  if (l.breakEven === null) return `${head} This exam has no negative marking, so a guess costs nothing here.${hint}`;
  const verdict = l.net > 0 ? `paid off by +${marks(l.net)}` : l.net < 0 ? `cost you ${marks(-l.net)}` : 'came out even';
  return `${head} This exam needs ${l.breakEven}% to break even, so ${l.label.toLowerCase()} ${verdict} on this paper.${hint}`;
};
