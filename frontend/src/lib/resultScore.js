// What the result screen shows as the score. The stored score / percentage are floored at 0 (rankings, badges and the dashboard average read them), so a
// negative paper comes with raw_score (the real signed net marks). Falls back to the stored figures when raw_score is missing (a paper that does not line up).
const fin = (v) => (typeof v === 'number' && Number.isFinite(v));
const r2 = (n) => Math.round(n * 100) / 100;
const asNum = (v) => (v !== null && v !== undefined && v !== '' && Number.isFinite(Number(v)) ? Number(v) : 0);

// "-0.96", "12", "0": at most two decimals, never "-0", never NaN. null / undefined / junk -> "0".
export const fmtMarks = (n) => { const v = r2(asNum(n)); return String(v === 0 ? 0 : v); };

// The percentage a list row (Home, My Tests) shows: the signed raw_percentage the server computed, else the stored (floored) one, else 0.
export const shownPct = (row) => (row && fin(row.raw_percentage) ? Math.round(row.raw_percentage) : Math.round(asNum(row && row.percentage))) || 0;

// { marks, pct, negative } for one attempt. pct is the signed whole-number percentage of max_score; 0 if max_score is not a positive number.
export const resultFigures = (attempt) => {
  const a = attempt || {};
  const max = Number(a.max_score);
  const marks = fin(a.raw_score) ? a.raw_score : asNum(a.score);
  const pct = fin(a.raw_score) ? (max > 0 ? Math.round((a.raw_score / max) * 100) || 0 : 0) : Math.round(asNum(a.percentage)) || 0;
  return { marks: r2(marks) || 0, pct, negative: marks < 0 };
};
