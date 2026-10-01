import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { examAPI } from '../api';
import toast from 'react-hot-toast';
import { MULTI_LANGUAGE } from '../config';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Cell } from 'recharts';

// ── RESULTS ───────────────────────────────────────────────────────────────────
// Section names like "General Awareness" or "Quantitative Aptitude" don't fit
// on a phone-width axis — abbreviate to initials there. The tooltip still
// shows the full name.
const shortSection = (name = '') => {
  const words = String(name).split(/\s+/).filter(Boolean);
  if (name.length <= 12 || words.length < 2) return name;
  return words.map(w => w[0].toUpperCase()).join('');
};

export default function Results({ attemptId }) {
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [analysis, setAnalysis] = useState(null);
  const [loadingAI, setLoadingAI] = useState(false);
  const [tab, setTab] = useState('overview');
  const [reviewLang, setReviewLang] = useState('en');
  const [translating, setTranslating] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    examAPI.results(attemptId).then(r => { setData(r.data); setLoading(false); }).catch(() => setLoading(false));
  }, [attemptId]);

  // Papers are generated in English. The first time anyone asks for Hindi, the
  // server translates the paper and stores it, so this is a one-off wait.
  const showHindi = async () => {
    const sections = data?.attempt?.exam_data?.sections || [];
    const hasHindi = sections.some(s => (s.questions || []).some(q => q.question_hi));
    if (hasHindi) return setReviewLang('hi');

    setTranslating(true);
    try {
      const { data: res } = await examAPI.translate(attemptId);
      setData(d => ({ ...d, attempt: { ...d.attempt, exam_data: res.exam_data } }));
      setReviewLang('hi');
    } catch {
      toast.error('Hindi translation abhi nahi ho paayi. Thodi der baad try karo.');
    }
    setTranslating(false);
  };

  const getAI = async () => {
    setLoadingAI(true);
    try {
      const r = await examAPI.analyze(attemptId);
      setAnalysis(r.data.analysis);
      toast.success('AI analysis ready!');
    } catch { toast.error('AI analysis failed. Please try again in a moment.'); }
    setLoadingAI(false);
  };

  if (loading) return <div className="loading-center"><div className="spinner" /></div>;
  if (!data) return <div className="page-container"><div className="text-muted">Results not found</div></div>;

  const { attempt, analytics } = data;
  const pct = attempt.percentage;
  const grade = pct >= 90 ? { label: 'Excellent 🏆', color: 'var(--green)' } : pct >= 70 ? { label: 'Good 👍', color: 'var(--accent)' } : pct >= 50 ? { label: 'Average 📈', color: 'var(--amber)' } : { label: 'Needs Work 💪', color: 'var(--red)' };

  const sectionData = (attempt.exam_data?.sections || []).map(s => {
    const sAnswers = (attempt.answers || []).filter(a => a.section === s.name);
    const correct = sAnswers.filter(a => a.isCorrect).length;
    return { name: s.name, score: sAnswers.length ? Math.round(correct / sAnswers.length * 100) : 0, correct, total: sAnswers.length };
  });

  const weakTopics = [...new Set((attempt.answers || []).filter(a => !a.isCorrect && a.answered).map(a => a.topic))].filter(Boolean).slice(0, 6);
  const strongTopics = [...new Set((attempt.answers || []).filter(a => a.isCorrect).map(a => a.topic))].filter(Boolean).slice(0, 6);

  return (
    <div className="page-container">
      <div className="flex-between mb-24">
        <div><div className="page-title">📊 RESULTS</div><div className="page-sub">{attempt.exam_name} • {new Date(attempt.submitted_at).toLocaleString('en-IN')}</div></div>
        <button className="btn btn-secondary" onClick={() => navigate('/schedule')}>🔄 New Test</button>
      </div>

      {/* Score card */}
      <div className="card mb-24" style={{ background: 'linear-gradient(135deg, var(--surface) 0%, rgba(247,183,49,0.05) 100%)' }}>
        <div className="results-score-row">
          <div className="text-center">
            <div style={{ fontSize: 44, fontWeight: 700, color: grade.color, lineHeight: 1 }}>{pct}%</div>
            <div style={{ fontSize: 18, fontWeight: 700, color: grade.color }}>{grade.label}</div>
            <div className="text-muted text-sm mt-4">vs national avg: {analytics.national_avg}%</div>
            <div className="text-muted text-xs">Better than {analytics.better_than_percent}% of students</div>
          </div>
          <div className="grid-3 results-stat-grid">
            <div className="stat-card card-sm"><div className="stat-label">Score</div><div style={{ fontSize: 20, fontWeight: 700, color: 'var(--accent)' }}>{Math.round(attempt.score)}/{attempt.max_score}</div></div>
            <div className="stat-card card-sm"><div className="stat-label">Correct</div><div style={{ fontSize: 20, fontWeight: 700, color: 'var(--green)' }}>{attempt.correct_count}</div></div>
            <div className="stat-card card-sm"><div className="stat-label">Wrong</div><div style={{ fontSize: 20, fontWeight: 700, color: 'var(--red)' }}>{attempt.wrong_count}</div></div>
            <div className="stat-card card-sm"><div className="stat-label">Skipped</div><div style={{ fontSize: 20, fontWeight: 700 }}>{attempt.skipped_count}</div></div>
            <div className="stat-card card-sm"><div className="stat-label">Accuracy</div><div style={{ fontSize: 20, fontWeight: 700 }}>{attempt.answered_questions ? Math.round(attempt.correct_count / attempt.answered_questions * 100) : 0}%</div></div>
            <div className="stat-card card-sm"><div className="stat-label">Time</div><div style={{ fontSize: 20, fontWeight: 700 }}>{Math.round((attempt.time_taken_seconds || 0) / 60)}m</div></div>
          </div>
        </div>
      </div>

      <div className="tabs">
        {['overview', 'section-wise', 'review', 'ai-analysis'].map(t => (
          <button key={t} className={`tab ${tab === t ? 'active' : ''}`} onClick={() => setTab(t)}>
            {t === 'ai-analysis' ? '🤖 AI Analysis' : t === 'section-wise' ? '📊 Sections' : t === 'review' ? '🔍 Review' : '📈 Overview'}
          </button>
        ))}
      </div>

      {tab === 'overview' && (
        <div>
          <div className="card mb-16">
            <div className="bold mb-16">Section Performance</div>
            <ResponsiveContainer width="100%" height={200}>
              <BarChart data={sectionData}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                <XAxis dataKey="name" stroke="var(--muted)" fontSize={11} interval={0} tickFormatter={shortSection} />
                <YAxis stroke="var(--muted)" fontSize={12} domain={[0, 100]} />
                <Tooltip contentStyle={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 8 }} labelStyle={{ color: 'var(--text)' }} itemStyle={{ color: 'var(--text)' }} />
                <Bar dataKey="score" radius={[4, 4, 0, 0]}>
                  {sectionData.map((s, i) => <Cell key={i} fill={s.score >= 60 ? 'var(--green)' : s.score >= 40 ? 'var(--accent)' : 'var(--red)'} />)}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
          <div className="grid-2">
            <div className="card">
              <div className="bold text-red mb-12">⚠ Weak Topics</div>
              {weakTopics.length === 0 ? <div className="text-muted text-sm">No weak topics! 🎉</div> : weakTopics.map(t => <div key={t} style={{ padding: '7px 0', borderBottom: '1px solid var(--border)', fontSize: 14, color: 'var(--red)' }}>⚠ {t}</div>)}
            </div>
            <div className="card">
              <div className="bold text-green mb-12">💪 Strong Topics</div>
              {strongTopics.map(t => <div key={t} style={{ padding: '7px 0', borderBottom: '1px solid var(--border)', fontSize: 14, color: 'var(--green)' }}>✓ {t}</div>)}
            </div>
          </div>
        </div>
      )}

      {tab === 'section-wise' && (
        <div>
          {sectionData.map(s => (
            <div key={s.name} className="card mb-12">
              <div className="flex-between mb-8">
                <div className="bold">{s.name}</div>
                <div style={{ fontSize: 20, fontWeight: 700, color: s.score >= 60 ? 'var(--green)' : s.score >= 40 ? 'var(--accent)' : 'var(--red)' }}>{s.score}%</div>
              </div>
              <div className="progress-bar"><div className="progress-fill" style={{ width: `${s.score}%`, background: s.score >= 60 ? 'var(--green)' : s.score >= 40 ? 'var(--accent)' : 'var(--red)' }} /></div>
              <div className="text-muted text-sm mt-8">{s.correct}/{s.total} correct</div>
            </div>
          ))}
        </div>
      )}

      {tab === 'review' && (
        <div>
          {MULTI_LANGUAGE && (
            <div className="flex gap-8 mb-16">
              <button className={`btn btn-sm ${reviewLang === 'en' ? 'btn-primary' : 'btn-secondary'}`} onClick={() => setReviewLang('en')}>English</button>
              <button className={`btn btn-sm ${reviewLang === 'hi' ? 'btn-primary' : 'btn-secondary'}`} disabled={translating} onClick={showHindi}>
                {translating ? 'अनुवाद हो रहा है…' : 'हिंदी'}
              </button>
            </div>
          )}
          {(attempt.exam_data?.sections || []).flatMap((s, si) => s.questions.map((q, qi) => {
            const ans = (attempt.answers || []).find(a => a.questionId === q.id);
            return (
              <div key={`${si}-${qi}`} className="card mb-12" style={{ borderColor: ans?.isCorrect ? 'var(--green)' : ans?.answered ? 'var(--red)' : 'var(--border)' }}>
                <div className="flex-between mb-8">
                  <span className="text-xs text-muted font-mono">Q{si * 999 + qi + 1} | {q.topic} | {s.name}</span>
                  <span className={`badge ${ans?.isCorrect ? 'badge-green' : ans?.answered ? 'badge-red' : 'badge-gray'}`}>
                    {ans?.isCorrect ? '✓ Correct' : ans?.answered ? '✗ Wrong' : '— Skipped'}
                  </span>
                </div>
                <div style={{ fontSize: 15, lineHeight: 1.7, marginBottom: 16 }}>{reviewLang === 'hi' && q.question_hi ? q.question_hi : q.question}</div>
                {(reviewLang === 'hi' && q.options_hi ? q.options_hi : q.options || []).map((opt, oi) => {
                  const label = ['A', 'B', 'C', 'D'][oi];
                  return (
                    <div key={oi} className={`option ${q.correct === label ? 'correct' : ans?.userAnswer === label ? 'wrong' : ''}`} style={{ cursor: 'default', marginBottom: 6, fontSize: 14 }}>
                      <div className="option-label" style={{ fontSize: 12 }}>{label}</div>
                      <div>{opt.replace(/^[A-D]\)\s*/, '')}</div>
                    </div>
                  );
                })}
                <div style={{ background: 'var(--surface2)', borderRadius: 8, padding: '12px 16px', marginTop: 12, fontSize: 14 }}>
                  <div className="bold text-accent mb-4">💡 Solution</div>
                  <div className="text-muted">{reviewLang === 'hi' && q.solution_hi ? q.solution_hi : q.solution}</div>
                </div>
              </div>
            );
          }))}
        </div>
      )}

      {tab === 'ai-analysis' && (
        <div>
          {!analysis && !loadingAI && (
            <div className="card text-center" style={{ padding: 40 }}>
              <div style={{ fontSize: 48, marginBottom: 16 }}>🤖</div>
              <div style={{ fontSize: 20, fontWeight: 700, marginBottom: 8 }}>GET AI ANALYSIS</div>
              <div className="text-muted mb-16">Our AI will analyze your performance and give personalized study recommendations</div>
              <button className="btn btn-primary btn-lg" onClick={getAI}>🚀 Generate AI Analysis</button>
            </div>
          )}
          {loadingAI && <div className="loading-center"><div className="spinner" /><div className="text-muted">AI analyzing your performance...</div></div>}
          {analysis && (
            <div>
              <div className="card mb-16" style={{ borderColor: 'var(--accent)' }}>
                <div className="bold text-accent mb-8">📋 Overall</div>
                <div style={{ fontSize: 15, lineHeight: 1.7 }}>{analysis.overall}</div>
                {analysis.predicted_rank && <div style={{ marginTop: 12, padding: '8px 12px', background: 'rgba(247,183,49,0.1)', borderRadius: 8, fontSize: 14 }}>🎯 Predicted Rank: <strong className="text-accent">{analysis.predicted_rank}</strong></div>}
              </div>
              <div className="grid-2 mb-16">
                <div className="card"><div className="bold text-green mb-12">💪 Strengths</div>{(analysis.strengths || []).map((s, i) => <div key={i} style={{ padding: '6px 0', borderBottom: '1px solid var(--border)', fontSize: 14 }}>✓ {s}</div>)}</div>
                <div className="card"><div className="bold text-red mb-12">⚠ Weaknesses</div>{(analysis.weaknesses || []).map((w, i) => <div key={i} style={{ padding: '6px 0', borderBottom: '1px solid var(--border)', fontSize: 14 }}>⚠ {w}</div>)}</div>
              </div>
              <div className="card mb-16"><div className="bold text-accent mb-12">📚 Recommendations</div>{(analysis.recommendations || []).map((r, i) => <div key={i} style={{ padding: '8px 0', borderBottom: '1px solid var(--border)', fontSize: 14 }}>{i + 1}. {r}</div>)}</div>
              <div className="card"><div className="bold mb-8">📅 Study Plan</div><div style={{ fontSize: 15, lineHeight: 1.7, color: 'var(--muted)' }}>{analysis.study_plan}</div></div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
