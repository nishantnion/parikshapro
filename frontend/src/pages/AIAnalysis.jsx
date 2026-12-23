import { useState, useEffect, useRef, useMemo } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  ChevronLeft, CircleAlert, WifiOff, CircleX, Minus, Target, TriangleAlert, Sparkles,
} from 'lucide-react';
import { examAPI } from '../api';
import MathText from '../components/MathText';
import '../styles/screens-result.css';

// ── YOUR AI ANALYSIS (§10) ────────────────────────────────────────────────────
//
// Light throughout, pushed from the result screen.
//
// The analysis is stored on the attempt (`ai_analysis`) and /results already
// returns it, so this screen READS it. It only POSTs /analyze when the attempt
// carries nothing — that endpoint answers `{ analysis, cached: true }` for a
// stored one, but a POST per view was still a round trip per view and, before
// the cache read existed, a paid LLM call per view. A ref guard stops React's
// double-invoked effect from firing two generations for the same attempt.
//
// `analysis.predicted_rank` is deliberately not rendered anywhere. The model
// returns it; the product has no peer data to stand behind it.

const parse = (v) => { try { return typeof v === 'string' ? JSON.parse(v) : (v || null); } catch { return null; } };
const list = (v) => (Array.isArray(v) ? v.filter(x => typeof x === 'string' && x.trim()) : []);

function Skeleton() {
  return (
    <div className="ai-body">
      <div className="sk-box" style={{ height: 120, borderRadius: 16 }} />
      <div className="sk-box" style={{ height: 160, borderRadius: 16 }} />
      <div className="sk-box" style={{ height: 160, borderRadius: 16 }} />
    </div>
  );
}

export default function AIAnalysis({ attemptId }) {
  const params = useParams();
  const id = attemptId || params.id;
  const navigate = useNavigate();

  const [attempt, setAttempt] = useState(null);
  const [analysis, setAnalysis] = useState(null);
  const [status, setStatus] = useState('loading');  // loading | generating | ready | error
  const [failure, setFailure] = useState(null);     // offline | missing | generate | server
  const [online, setOnline] = useState(() => (typeof navigator === 'undefined' ? true : navigator.onLine !== false));
  const generating = useRef(false);

  const classify = (err) => {
    const code = err.response?.status;
    if (!err.response) return navigator.onLine === false ? 'offline' : 'server';
    return code === 404 ? 'missing' : 'server';
  };

  // One stored analysis, generated at most once.
  const generate = async () => {
    if (generating.current) return;
    generating.current = true;
    setStatus('generating');
    setFailure(null);
    try {
      const r = await examAPI.analyze(id);
      setAnalysis(parse(r.data?.analysis));
      setStatus('ready');
    } catch (err) {
      setFailure(err.response ? 'generate' : classify(err));
      setStatus('error');
    }
    generating.current = false;
  };

  const load = async () => {
    setStatus('loading');
    setFailure(null);
    try {
      const r = await examAPI.results(id);
      setAttempt(r.data.attempt);
      const stored = parse(r.data.attempt?.ai_analysis);
      if (stored) { setAnalysis(stored); setStatus('ready'); return; }
      await generate();
    } catch (err) {
      setFailure(classify(err));
      setStatus('error');
    }
  };

  useEffect(() => { load(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [id]);

  useEffect(() => {
    const up = () => setOnline(true);
    const down = () => setOnline(false);
    window.addEventListener('online', up);
    window.addEventListener('offline', down);
    return () => { window.removeEventListener('online', up); window.removeEventListener('offline', down); };
  }, []);

  // Every question that did not go right, with the paper's own explanation.
  const misses = useMemo(() => {
    if (!attempt) return [];
    const answers = Array.isArray(attempt.answers) ? attempt.answers : [];
    const rows = [];
    let n = 0;
    (attempt.exam_data?.sections || []).forEach(s => (s.questions || []).forEach(q => {
      n += 1;
      const a = answers.find(x => x.questionId === q.id);
      if (a?.isCorrect) return;
      rows.push({ number: n, q, answered: !!a?.answered, mine: a?.userAnswer, correct: q.correct, topic: q.topic || s.name });
    }));
    return rows.sort((a, b) => Number(b.answered) - Number(a.answered));
  }, [attempt]);

  const header = (
    <header className="ai-head">
      <button type="button" aria-label="Back" onClick={() => navigate(id ? `/results/${id}` : '/my-tests')}>
        <ChevronLeft size={24} strokeWidth={2} />
      </button>
      <h1>Your AI analysis</h1>
    </header>
  );

  if (status === 'loading') return <div className="ai">{header}<Skeleton /></div>;

  if (status === 'generating') {
    return (
      <div className="ai">
        {header}
        <div className="ai-body">
          <div className="ai-working" role="status">
            <Sparkles size={24} aria-hidden="true" style={{ color: 'var(--blue)' }} />
            <div className="ai-working-title">Reading your answers</div>
            <div className="ai-working-sub">This runs once per test and is saved, so it is instant next time.</div>
          </div>
          <Skeleton />
        </div>
      </div>
    );
  }

  if (status === 'error') {
    const copy = {
      offline: ['You are offline', 'The analysis lives on the server. Reconnect and try again.'],
      missing: ['Result not found', 'This attempt no longer exists, or it belongs to another account.'],
      generate: ['Could not analyse this test', 'The analysis did not come back. Nothing was charged for a failed run.'],
      server: ['Could not load this analysis', 'Something went wrong on our side.'],
    }[failure] || ['Could not load this analysis', 'Something went wrong on our side.'];
    return (
      <div className="ai">
        {header}
        <div className="ai-body">
          <div className="ai-working">
            {failure === 'offline'
              ? <WifiOff size={24} aria-hidden="true" style={{ color: 'var(--ink-3)' }} />
              : <CircleAlert size={24} aria-hidden="true" style={{ color: 'var(--ink-3)' }} />}
            <div className="ai-working-title">{copy[0]}</div>
            <div className="ai-working-sub">{copy[1]}</div>
            {failure === 'missing'
              ? <button type="button" className="ai-cta" style={{ marginTop: 16 }} onClick={() => navigate('/my-tests')}>Back to tests</button>
              : <button type="button" className="ai-cta" style={{ marginTop: 16 }} onClick={failure === 'generate' ? generate : load}>Try again</button>}
          </div>
        </div>
      </div>
    );
  }

  const weaknesses = list(analysis?.weaknesses);
  const recommendations = list(analysis?.recommendations);
  const lost = attempt?.max_score != null ? Math.max(0, Math.round(attempt.max_score - (typeof attempt.raw_score === 'number' ? attempt.raw_score : (attempt.score || 0)))) : null;
  const nothing = !analysis?.overall && !weaknesses.length && !recommendations.length && !analysis?.study_plan && misses.length === 0;

  return (
    <div className="ai">
      {header}
      <div className="ai-body">
        {!online && (
          <div className="rs-note" role="status">
            <WifiOff size={18} aria-hidden="true" />
            You are offline. Showing the copy already loaded.
          </div>
        )}

        {nothing && (
          <div className="rs-empty">
            <div className="rs-empty-title">Nothing to analyse yet</div>
            <div className="rs-empty-sub">This attempt has no answers the analysis could read.</div>
          </div>
        )}

        {/* 1 — what went wrong */}
        {(analysis?.overall || lost !== null) && (
          <section className="ai-panel ai-panel-blue">
            <div className="ai-panel-head"><TriangleAlert size={15} aria-hidden="true" /> What went wrong</div>
            {analysis?.overall && <p><MathText>{analysis.overall}</MathText></p>}
            {lost !== null && (
              <p>
                {attempt.wrong_count || 0} incorrect · {attempt.skipped_count || 0} unanswered · {lost} marks not earned.
              </p>
            )}
          </section>
        )}

        {/* 2 — question breakdown */}
        {misses.length > 0 && (
          <section>
            <h2 className="ai-section-title">Question breakdown</h2>
            {misses.map(m => (
              <article className="ai-q" key={m.number}>
                <div className="ai-q-head">
                  <span className={`rs-chip ${m.answered ? 'bad' : ''}`}>
                    {m.answered ? <CircleX size={13} aria-hidden="true" /> : <Minus size={13} aria-hidden="true" />}
                    Q{m.number} {m.answered ? 'Incorrect' : 'Unanswered'}
                  </span>
                  <span className="rs-q-topic"><MathText>{m.topic}</MathText></span>
                </div>
                <div className="ai-q-text"><MathText>{m.q.question}</MathText></div>
                <div className="ai-answers">
                  {m.answered && <div className="ai-answer mine">Your answer <b>{m.mine}</b></div>}
                  <div className="ai-answer right">Correct answer <b>{m.correct}</b></div>
                </div>
                {m.q.solution && (
                  <div className="rs-why">
                    <div className="rs-why-l">Why</div>
                    <p><MathText steps>{m.q.solution}</MathText></p>
                  </div>
                )}
              </article>
            ))}
          </section>
        )}

        {/* 3 — weak spots. Scoped to THIS test: nothing in the API carries topic
               data across attempts, so no cross-test pattern can be claimed. */}
        {weaknesses.length > 0 && (
          <section className="ai-panel ai-panel-amber">
            <div className="ai-panel-head"><TriangleAlert size={15} aria-hidden="true" /> Weak spots in this test</div>
            <ul className="ai-list">
              {weaknesses.map((w, i) => (
                <li key={i}><span className="dot" style={{ background: 'var(--warn)' }} aria-hidden="true" /><MathText>{w}</MathText></li>
              ))}
            </ul>
          </section>
        )}

        {/* 4 — recommended next step */}
        {(analysis?.next_focus || recommendations.length > 0 || analysis?.study_plan) && (
          <section className="ai-panel ai-panel-blue">
            <div className="ai-panel-head"><Target size={15} aria-hidden="true" /> Recommended next step</div>
            {analysis?.next_focus && <p><MathText>{analysis.next_focus}</MathText></p>}
            {recommendations.length > 0 && (
              <ul className="ai-list" style={{ marginTop: 12 }}>
                {recommendations.map((r, i) => (
                  <li key={i}><span className="dot" aria-hidden="true" /><MathText>{r}</MathText></li>
                ))}
              </ul>
            )}
            {analysis?.study_plan && <p><MathText>{analysis.study_plan}</MathText></p>}
          </section>
        )}

        {!nothing && (
          <button
            type="button"
            className="ai-cta"
            onClick={() => navigate('/schedule', { state: { exam_category_id: attempt?.exam_category_id, difficulty: attempt?.difficulty } })}
          >
            <Sparkles size={18} aria-hidden="true" /> Practise this weakness
          </button>
        )}
      </div>
    </div>
  );
}
