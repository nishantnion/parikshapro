// The signed marks of a paper. score / percentage are STORED floored at 0 (rankings, badges and averages read them); what the student is
// shown is what the paper really came to. There is no stored raw column, so it is recomputed from the paper and the scored rows.
const { GeneratedExam, ExamAttempt } = require('../models');

const parseJson = (v) => { try { return typeof v === 'string' ? JSON.parse(v) : (v || null); } catch { return null; } };

// examData.sections[].questions[] (marks, negative) against the scored rows in paper order. null if they do not line up with the paper.
const rawScoreOf = (examData, scored) => {
  const qs = (examData?.sections || []).flatMap(s => s.questions || []);
  if (!Array.isArray(scored) || scored.length !== qs.length) return null;
  return Math.round(qs.reduce((t, q, i) => t + (scored[i]?.isCorrect ? q.marks : scored[i]?.answered ? (q.negative || 0) : 0), 0) * 100) / 100;
};

// Adds raw_score and raw_percentage to list rows (plain objects with id, score, percentage, max_score, wrong_count). Only a row stored as
// 0 with wrong answers can have come to less than 0 (the floor changes nothing else), so only those cost a paper read; every other row's
// raw value IS its stored value. A row whose paper cannot be read gets null, and the client falls back to the stored figures.
const attachRaw = async (rows) => {
  const out = rows.map(r => ({ ...r }));
  const maybe = out.filter(r => !(Number(r.score) > 0) && Number(r.wrong_count) > 0);
  out.forEach(r => { if (!maybe.includes(r)) { r.raw_score = r.score ?? null; r.raw_percentage = r.percentage ?? null; } });
  if (!maybe.length) return out;
  const full = await ExamAttempt.findAll({ where: { id: maybe.map(r => r.id) }, attributes: ['id', 'answers', 'generated_exam_id'] });
  const gens = await GeneratedExam.findAll({ where: { id: [...new Set(full.map(a => a.generated_exam_id))] }, attributes: ['id', 'exam_data'] });
  const exam = Object.fromEntries(gens.map(g => [g.id, parseJson(g.exam_data)]));
  const ans = Object.fromEntries(full.map(a => [a.id, a]));
  for (const r of maybe) {
    const a = ans[r.id];
    const raw = a ? rawScoreOf(exam[a.generated_exam_id], parseJson(a.answers)) : null;
    r.raw_score = raw;
    r.raw_percentage = raw === null ? null : (Number(r.max_score) > 0 ? Math.round((raw / r.max_score) * 100) || 0 : 0);
  }
  return out;
};

module.exports = { rawScoreOf, attachRaw };
