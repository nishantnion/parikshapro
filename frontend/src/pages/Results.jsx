import { useState, useEffect, useMemo } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  ChevronLeft, PartyPopper, Users, Clock, Check, AlertTriangle,
  Sparkles, RotateCcw, Target, WifiOff, CircleAlert, CircleX, Minus, Flag,
} from 'lucide-react';
import { examAPI } from '../api';
import toast from 'react-hot-toast';
import ReportQuestion from '../components/ReportQuestion';
import MathText from '../components/MathText';
import { num2, difficultyText } from './shared';
import { confidenceReport, confidenceLine } from '../lib/confidence';
import { marksBreakdown } from '../lib/marksBreakdown';
import { MULTI_LANGUAGE } from '../config';
import '../styles/screens-result.css';

// ── TEST COMPLETE (§9) ────────────────────────────────────────────────────────
//
// The reveal is the dark surface; the review under it is the light one. Two
// things the old screen showed are deliberately gone:
//
//   · "Better than 55% of students" and "vs national avg". Both came from
//     /results' `analytics`, which falls back to a hardcoded 55/50 when there
//     is nothing to average — invented social proof on the screen students
//     screenshot and send to their parents.
//   · The rank. There is no peer data in this product, so the screen says
//     "Rank estimate unavailable" instead of computing something rank-shaped.
//
// Topic sections render only when the attempt actually carries topics; an
// empty "Strong areas" heading is worse than no heading.

const OPTS = ['A', 'B', 'C', 'D'];

const duration = (secs) => {
  const s = Math.max(0, Math.round(secs || 0));
  if (s < 60) return `${s}s`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m`;
  return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`;
};

// A circular arc, drawn from the real percentage and animated in once.
function ScoreRing({ pct, score, max }) {
  const R = 64;
  const len = 2 * Math.PI * R;
  const to = len * (1 - Math.min(100, Math.max(0, pct)) / 100);
  return (
    <div className="rs-ring" role="img" aria-label={`Scored ${score} marks out of ${max}, ${pct}%`}>
      <svg viewBox="0 0 150 150" aria-hidden="true">
        <circle className="rs-ring-track" cx="75" cy="75" r={R} />
        <circle className="rs-ring-arc" cx="75" cy="75" r={R} style={{ '--arc-len': len, '--arc-to': to }} />
      </svg>
      <div className="rs-ring-center" aria-hidden="true">
        <div className="rs-ring-score">{score}</div>
        <div className="rs-ring-of">of {max} marks</div>
      </div>
    </div>
  );
}

// Waterfall on a 0..max scale: each bar is the slice of the maximum that step removed, offset by what was already gone. A paper that came to less than 0
// marks is drawn down to 0 and says so; the stored score the ring shows is floored there.
function MarksWaterfall({ w }) {
  const pctOf = (v) => (w.max > 0 ? Math.min(100, Math.max(0, (v / w.max) * 100)) : 0);
  let left = w.max;
  const steps = [
    { id: 'na', label: 'Not attempted', sub: `${w.skipped} unanswered`, v: w.notAttempted, tone: 'flat' },
    { id: 'wr', label: 'Wrong answers earned nothing', sub: `${w.wrong} wrong`, v: w.wrongLost, tone: 'bad-soft' },
    ...(w.hasNegative ? [{ id: 'pen', label: 'Negative-marking penalty', sub: `${w.wrong} wrong`, v: w.penalty, tone: 'bad' }] : []),
  ].map(st => { const to = left; left -= st.v; return { ...st, from: Math.max(0, left), to: Math.max(0, to) }; });
  const m = (n) => `${num2(n)} mark${Math.abs(n) === 1 ? '' : 's'}`;
  return (
    <section className="rs-block" aria-labelledby="rs-wf-title">
      <h2 className="rs-block-title" id="rs-wf-title">Where did my marks go?</h2>
      <div className="rs-wf">
        <div className="rs-wf-row">
          <div className="rs-wf-head"><span>Maximum marks</span><b>{num2(w.max)}</b></div>
          <div className="rs-wf-track"><span className="rs-wf-fill max" style={{ left: 0, width: '100%' }} /></div>
        </div>
        {steps.map(st => (
          <div className="rs-wf-row" key={st.id}>
            <div className="rs-wf-head"><span>{st.label} <em>{st.sub}</em></span><b>{st.v ? `−${num2(st.v)}` : '0'}</b></div>
            <div className="rs-wf-track">{st.to > st.from && <span className={`rs-wf-fill ${st.tone}`} style={{ left: `${pctOf(st.from)}%`, width: `${pctOf(st.to) - pctOf(st.from)}%` }} />}</div>
          </div>
        ))}
        <div className="rs-wf-row total">
          <div className="rs-wf-head"><span>Your marks</span><b>{w.score < 0 ? `−${num2(-w.score)}` : num2(w.score)}</b></div>
          <div className="rs-wf-track">{w.score > 0 && <span className="rs-wf-fill score" style={{ left: 0, width: `${pctOf(w.score)}%` }} />}</div>
          {w.score < 0 && <div className="rs-wf-sub">These came to less than 0, so the bars stop at 0 and your score above is shown as 0.</div>}
        </div>
      </div>
      {w.hasNegative && (
        <p className="rs-wf-bill">
          <strong>Negative-marking bill.</strong>{' '}
          {w.wrong > 0
            ? `You lost ${m(w.wrongCost)} to wrong answers; ${num2(w.penalty)} of those ${w.penalty === 1 ? 'was' : 'were'} the penalty.`
            : 'You had no wrong answers, so nothing was lost to negative marking.'}
        </p>
      )}
      {!w.hasNegative && w.wrong > 0 && <p className="rs-wf-bill">This exam has no negative marking, so your {w.wrong} wrong answer{w.wrong === 1 ? '' : 's'} cost no penalty; they only earned nothing.</p>}
      <p className="rs-sure-note">Worked out from this paper&apos;s own marking.</p>
    </section>
  );
}

function Skeleton() {
  return (
    <div className="rs">
      <div className="rs-reveal sk-dark">
        <div className="rs-nav" />
        <div className="rs-hero">
          <div className="sk-box" style={{ height: 20, width: 150, margin: '0 auto' }} />
          <div className="sk-box" style={{ height: 13, width: 190, margin: '10px auto 0' }} />
        </div>
        <div className="sk-box" style={{ width: 150, height: 150, borderRadius: '50%', margin: '20px auto 12px' }} />
        <div className="sk-box" style={{ height: 15, width: 120, margin: '0 auto' }} />
        <div className="rs-tiles">
          {[0, 1, 2].map(i => <div key={i} className="sk-box" style={{ height: 68 }} />)}
        </div>
        <div className="sk-box" style={{ height: 48, marginTop: 24 }} />
      </div>
      <div className="rs-review">
        {[0, 1].map(i => <div key={i} className="sk-box" style={{ height: 140, marginBottom: 12 }} />)}
      </div>
    </div>
  );
}

export default function Results({ attemptId }) {
  const params = useParams();
  const id = attemptId || params.id;
  const navigate = useNavigate();

  const [data, setData] = useState(null);
  const [status, setStatus] = useState('loading');   // loading | ready | error
  const [failure, setFailure] = useState(null);      // offline | missing | running | server
  const [online, setOnline] = useState(() => (typeof navigator === 'undefined' ? true : navigator.onLine !== false));
  const [reviewLang, setReviewLang] = useState('en');
  const [translating, setTranslating] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const [reported, setReported] = useState({});      // bank_id -> true, for questions reported from this screen

  const load = () => {
    setStatus('loading');
    setFailure(null);
    examAPI.results(id)
      .then(r => { setData(r.data); setStatus('ready'); })
      .catch(err => {
        const code = err.response?.status;
        setFailure(!err.response ? (navigator.onLine === false ? 'offline' : 'server')
          : code === 404 ? 'missing' : code === 409 ? 'running' : 'server');
        setStatus('error');
      });
  };

  useEffect(() => { load(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [id]);

  useEffect(() => {
    const up = () => setOnline(true);
    const down = () => setOnline(false);
    window.addEventListener('online', up);
    window.addEventListener('offline', down);
    return () => { window.removeEventListener('online', up); window.removeEventListener('offline', down); };
  }, []);

  const attempt = data?.attempt;

  const derived = useMemo(() => {
    if (!attempt) return null;
    const answers = Array.isArray(attempt.answers) ? attempt.answers : [];
    const sections = attempt.exam_data?.sections || [];

    const bySection = sections.map(s => {
      const rows = answers.filter(a => a.section === s.name);
      const correct = rows.filter(a => a.isCorrect).length;
      return { name: s.name, correct, total: rows.length, pct: rows.length ? Math.round((correct / rows.length) * 100) : 0 };
    }).filter(s => s.total > 0);

    // Topic accuracy over ANSWERED questions only. A skipped question says
    // nothing about whether the topic is understood.
    const stats = {};
    answers.forEach(a => {
      if (!a.topic || !a.answered) return;
      if (!stats[a.topic]) stats[a.topic] = { correct: 0, total: 0 };
      stats[a.topic].total += 1;
      if (a.isCorrect) stats[a.topic].correct += 1;
    });
    const topics = Object.entries(stats).map(([name, t]) => ({ name, pct: Math.round((t.correct / t.total) * 100) }));

    // Tukka Meter: null (section hidden) unless the student tagged at least one answer on this attempt.
    const sure = confidenceReport(answers, sections.flatMap(s => s.questions || []));
    const untagged = sure ? answers.filter(a => a.answered && !a.conf).length : 0;

    // Where the marks went. null (block hidden) when the paper carries no marks or the sum disagrees with the stored max / score.
    const waterfall = marksBreakdown(answers, sections.flatMap(s => s.questions || []), { maxScore: Number(attempt.max_score), rawScore: attempt.raw_score });

    return {
      answers, sections, bySection, sure, untagged, waterfall,
      strong: topics.filter(t => t.pct >= 70).sort((a, b) => b.pct - a.pct).slice(0, 4),
      weak: topics.filter(t => t.pct < 50).sort((a, b) => a.pct - b.pct).slice(0, 4),
    };
  }, [attempt]);

  // Papers are generated in English; the server translates one on first ask and
  // stores it, so this is a one-off wait per paper.
  const showHindi = async () => {
    const has = (attempt?.exam_data?.sections || []).some(s => (s.questions || []).some(q => q.question_hi));
    if (has) return setReviewLang('hi');
    setTranslating(true);
    try {
      const { data: res } = await examAPI.translate(id);
      setData(d => ({ ...d, attempt: { ...d.attempt, exam_data: res.exam_data } }));
      setReviewLang('hi');
    } catch {
      toast.error('Could not translate to Hindi right now. Please try again in a little while.');
    }
    setTranslating(false);
  };

  if (status === 'loading') return <Skeleton />;

  if (status === 'error') {
    const copy = {
      offline: ['You are offline', 'This result is on the server. Reconnect and try again.'],
      missing: ['Result not found', 'This attempt no longer exists, or it belongs to another account.'],
      running: ['This test is still open', 'Finish and submit it to see the result.'],
      server: ['Could not load this result', 'Something went wrong on our side.'],
    }[failure] || ['Could not load this result', 'Something went wrong on our side.'];
    return (
      <div className="rs-fail">
        {failure === 'offline'
          ? <WifiOff size={32} className="rs-fail-icon" aria-hidden="true" />
          : <CircleAlert size={32} className="rs-fail-icon" aria-hidden="true" />}
        <div className="rs-fail-title">{copy[0]}</div>
        <div className="rs-fail-sub">{copy[1]}</div>
        {failure === 'missing'
          ? <button type="button" className="rs-btn rs-btn-ghost" onClick={() => navigate('/my-tests')}>Back to tests</button>
          : <button type="button" className="rs-btn rs-btn-primary" onClick={load}>Try again</button>}
      </div>
    );
  }

  const pct = Math.round(attempt.percentage || 0);
  const accuracy = attempt.answered_questions ? Math.round((attempt.correct_count / attempt.answered_questions) * 100) : null;
  const negative = typeof attempt.raw_score === 'number' && attempt.raw_score < 0;
  const { sections, answers, bySection, strong, weak, sure, untagged, waterfall } = derived;
  const signed = (n) => `${n > 0 ? '+' : n < 0 ? '-' : ''}${num2(Math.abs(n))}`;

  let n = 0;
  const questions = sections.flatMap((s, si) => (s.questions || []).map((q, qi) => {
    n += 1;
    return { q, section: s, number: n, key: `${si}-${qi}`, answer: answers.find(a => a.questionId === q.id) };
  }));
  const visible = showAll ? questions : questions.slice(0, 10);
  // A paper assembled from the stored question bank (the School Olympiads). The results payload has
  // no `source` field; the bank id on each question (and the class on the attempt) is what marks it.
  const fromBank = attempt.class_level != null || questions.some(x => x.q.bank_id);

  return (
    <div className="rs">
      {/* ── the reveal ─────────────────────────────────────────────────── */}
      <div className="rs-reveal">
        <div className="rs-nav">
          <button type="button" className="rs-back" aria-label="Back to tests" onClick={() => navigate('/my-tests')}>
            <ChevronLeft size={24} strokeWidth={2} />
          </button>
        </div>

        <div className="rs-hero">
          <PartyPopper size={28} className="rs-hero-glyph" aria-hidden="true" />
          <h1 className="rs-hero-title">Test complete</h1>
          <div className="rs-hero-sub">
            {attempt.exam_name}{difficultyText(attempt) ? ` · ${difficultyText(attempt)}` : ''}
          </div>
        </div>

        <ScoreRing pct={pct} score={num2(attempt.score || 0)} max={num2(attempt.max_score)} />
        {/* The ring, Home and the leaderboard all use the score percentage, so this
            must too. It used to print correct-of-attempted here and called it
            "accuracy": the same test read 100% on this screen and 89% everywhere
            else, which makes a student doubt both numbers. Accuracy over what was
            attempted is still useful, so it stays — as a plainly worded second line. */}
        <div className="rs-accuracy">{pct}% of marks</div>
        {/* The ring is MARKS (right answers add, wrong ones subtract) and the line under it is QUESTIONS. They differ whenever
            there is negative marking: 2 right of 16 attempted can be 0 marks. The stored score is floored at 0 (rankings
            read it), so when the paper really came to less than 0 the screen says so rather than showing a bare 0. */}
        {negative && (
          <div className="rs-hero-sub">Negative marking: {attempt.correct_count || 0} right and {attempt.wrong_count || 0} wrong came to {num2(attempt.raw_score)} marks. Scores are shown as 0, not below.</div>
        )}
        {accuracy !== null && (
          <div className="rs-hero-sub">{attempt.correct_count} of {attempt.answered_questions} questions attempted were correct ({accuracy}% accuracy)</div>
        )}

        {/* There is still no real-exam rank and this does not pretend there is one:
            the pill leads to the ranking among ParikshaPro students, and says so,
            which is a different and honest number. It replaces a pill that read
            "Rank estimate unavailable" once rankings existed to link to. */}
        {/* Olympiad papers are not ranked (the server has no board for them), so no rank pill: it would open a screen with nothing for this paper. */}
        {!fromBank && (
          <>
            <button type="button" className="rs-rank rs-rank-link" onClick={() => navigate('/rankings')}>
              <Users size={16} aria-hidden="true" />
              See your rank
            </button>
            <div className="rs-rank-note">Among ParikshaPro students. Not a real exam rank.</div>
          </>
        )}
        {fromBank && <div className="rs-rank-note">Practice paper. It is not ranked and is not an official olympiad score.</div>}

        <div className="rs-tiles">
          <div className="rs-tile good"><div className="rs-tile-n">{attempt.correct_count || 0}</div><div className="rs-tile-l">Correct</div></div>
          <div className="rs-tile bad"><div className="rs-tile-n">{attempt.wrong_count || 0}</div><div className="rs-tile-l">Incorrect</div></div>
          <div className="rs-tile flat"><div className="rs-tile-n">{attempt.skipped_count || 0}</div><div className="rs-tile-l">Unanswered</div></div>
        </div>

        <div className="rs-meta">
          <Clock size={18} aria-hidden="true" />
          Time taken
          <strong>{duration(attempt.time_taken_seconds)}</strong>
        </div>

        {/* Where did my marks go: every step is a sum over this paper's own questions and marking, and the last one is checked against the stored score. */}
        {waterfall && <MarksWaterfall w={waterfall} />}

        {bySection.length > 0 && (
          <section className="rs-block">
            {/* Right answers out of the section's questions. It is not the score (marks) and not accuracy (right of attempted),
                so it says what it counts instead of a bare percentage. */}
            <h2 className="rs-block-title">Correct answers by section</h2>
            {bySection.map(s => (
              <div className="rs-bar-row" key={s.name}>
                <div className="rs-bar-head">
                  <span className="rs-bar-name">{s.name}</span>
                  <span className="rs-bar-pct">{s.correct} of {s.total}</span>
                </div>
                <div className="rs-bar"><span style={{ width: `${s.pct}%` }} /></div>
              </div>
            ))}
          </section>
        )}

        {strong.length > 0 && (
          <section className="rs-block">
            <h2 className="rs-block-title">Strong areas</h2>
            <div className="rs-topics">
              {strong.map(t => (
                <div className="rs-topic good" key={t.name}>
                  <Check size={16} aria-hidden="true" />
                  <span><MathText>{t.name}</MathText> <span style={{ color: 'var(--dark-ink-2)' }}>· {t.pct}%</span></span>
                </div>
              ))}
            </div>
          </section>
        )}

        {weak.length > 0 && (
          <section className="rs-block">
            <h2 className="rs-block-title">Needs work</h2>
            <div className="rs-topics">
              {weak.map(t => (
                <div className="rs-topic bad" key={t.name}>
                  <AlertTriangle size={16} aria-hidden="true" />
                  <span><MathText>{t.name}</MathText> <span style={{ color: 'var(--dark-ink-2)' }}>· {t.pct}%</span></span>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Tukka Meter: only when the student tagged answers. Every figure is from this paper's own rows and marking; nothing is projected. */}
        {sure && (
          <section className="rs-block" aria-labelledby="rs-sure-title">
            <h2 className="rs-block-title" id="rs-sure-title">How sure were you? On this practice paper</h2>
            {sure.map(l => (
              <div className="rs-sure" key={l.id}>
                <div className="rs-bar-head">
                  <span className="rs-bar-name">{l.label}</span>
                  <span className="rs-bar-pct">{l.right} of {l.attempted} right</span>
                </div>
                <div className="rs-sure-bar" role="img" aria-label={`${l.label}: ${l.accuracy}% right${l.breakEven === null ? '' : `, break-even ${l.breakEven}%`}`}>
                  <span style={{ width: `${l.accuracy}%` }} />
                  {l.breakEven !== null && <i style={{ left: `${l.breakEven}%` }} />}
                </div>
                <div className="rs-sure-key">
                  <span>You: {l.accuracy}%</span>
                  {l.breakEven !== null && <span>Break-even: {l.breakEven}%</span>}
                </div>
                <div className="rs-sure-nums">
                  <div><b>{l.attempted}</b><span>Attempted</span></div>
                  <div><b>{l.right}</b><span>Right</span></div>
                  <div><b>{signed(l.earned)}</b><span>Earned</span></div>
                  <div><b>{l.lost ? signed(-l.lost) : '0'}</b><span>Lost</span></div>
                  <div className={l.net > 0 ? 'good' : l.net < 0 ? 'bad' : ''}><b>{signed(l.net)}</b><span>Net marks</span></div>
                </div>
                <p className="rs-sure-line">{confidenceLine(l)}</p>
              </div>
            ))}
            <p className="rs-sure-note">This is what you tagged during the test, on this one paper. It never changed your score.{untagged > 0 ? ` ${untagged} answered question${untagged === 1 ? ' was' : 's were'} not tagged.` : ''}</p>
          </section>
        )}

        <div className="rs-actions">
          {/* The analysis is an LLM call, and the server refuses it for bank papers (400). */}
          {!fromBank && (
            <button type="button" className="rs-btn rs-btn-primary" onClick={() => navigate(`/results/${id}/analysis`)}>
              <Sparkles size={18} aria-hidden="true" /> View AI analysis
            </button>
          )}
          {/* Their own wrong answers from recent papers, not this paper alone. Not for olympiad papers (left out on purpose). */}
          {!fromBank && (attempt.wrong_count || 0) > 0 && (
            <button type="button" className="rs-btn rs-btn-ghost" onClick={() => navigate('/mistakes')}>
              <Target size={18} aria-hidden="true" /> Practise these mistakes
            </button>
          )}
          <button
            type="button"
            className={`rs-btn ${fromBank ? 'rs-btn-primary' : 'rs-btn-ghost'}`}
            onClick={() => navigate('/schedule', { state: { exam_category_id: attempt.exam_category_id, difficulty: attempt.difficulty, class_level: attempt.class_level, paper_variant: attempt.paper_variant } })}
          >
            <RotateCcw size={18} aria-hidden="true" /> Retake similar test
          </button>
        </div>
      </div>

      {/* ── the review ─────────────────────────────────────────────────── */}
      <div className="rs-review">
        <div className="rs-review-head">
          <h2 className="rs-review-title">Review</h2>
          {MULTI_LANGUAGE && questions.length > 0 && (
            <div className="rs-lang">
              <button type="button" className={reviewLang === 'en' ? 'on' : ''} onClick={() => setReviewLang('en')}>English</button>
              <button type="button" className={reviewLang === 'hi' ? 'on' : ''} disabled={translating} onClick={showHindi}>
                {translating ? '…' : 'हिंदी'}
              </button>
            </div>
          )}
        </div>

        {fromBank && questions.length > 0 && (
          <div className="rs-note" style={{ marginBottom: 12 }}>
            <Flag size={18} aria-hidden="true" />
            These questions are written by AI and checked by a second AI. Found a wrong answer or a typo? Use Report this question under it.
          </div>
        )}

        {!online && (
          <div className="rs-note" role="status" style={{ marginBottom: 12 }}>
            <WifiOff size={18} aria-hidden="true" />
            You are offline. This is the copy that was already loaded.
          </div>
        )}

        {questions.length === 0 ? (
          <div className="rs-empty">
            <div className="rs-empty-title">No question review for this test</div>
            <div className="rs-empty-sub">The paper behind this attempt is no longer available.</div>
          </div>
        ) : (
          <>
            {visible.map(({ q, section, number, key, answer }) => {
              const correct = answer?.isCorrect;
              const attempted = answer?.answered;
              const options = (reviewLang === 'hi' && q.options_hi ? q.options_hi : q.options) || [];
              const solution = reviewLang === 'hi' && q.solution_hi ? q.solution_hi : q.solution;
              return (
                <article className="rs-q" key={key}>
                  <div className="rs-q-head">
                    <span className={`rs-chip ${correct ? 'good' : attempted ? 'bad' : ''}`}>
                      {correct ? <Check size={13} aria-hidden="true" /> : attempted ? <CircleX size={13} aria-hidden="true" /> : <Minus size={13} aria-hidden="true" />}
                      Q{number} {correct ? 'Correct' : attempted ? 'Incorrect' : 'Unanswered'}
                    </span>
                    <span className="rs-q-topic"><MathText>{q.topic || section.name}</MathText></span>
                  </div>

                  <div className="rs-q-text"><MathText>{reviewLang === 'hi' && q.question_hi ? q.question_hi : q.question}</MathText></div>

                  {options.map((opt, oi) => {
                    const label = OPTS[oi];
                    const isRight = q.correct === label;
                    const isMine = answer?.userAnswer === label;
                    return (
                      <div key={oi} className={`rs-opt${isRight ? ' is-correct' : isMine ? ' is-wrong' : ''}`}>
                        <span className="rs-opt-l">{label}</span>
                        <span style={{ minWidth: 0 }}><MathText>{String(opt).replace(/^[A-D]\)\s*/, '')}</MathText></span>
                        {(isRight || isMine) && (
                          <span className="rs-opt-tag">{isRight ? 'Correct' : 'Your answer'}</span>
                        )}
                      </div>
                    );
                  })}

                  {solution && (
                    <div className="rs-why">
                      <div className="rs-why-l">Why</div>
                      <p><MathText steps>{solution}</MathText></p>
                    </div>
                  )}

                  {fromBank && q.bank_id && (
                    <ReportQuestion
                      attemptId={id}
                      bankId={q.bank_id}
                      done={!!reported[q.bank_id]}
                      onDone={(b) => setReported(r => ({ ...r, [b]: true }))}
                    />
                  )}
                </article>
              );
            })}

            {!showAll && questions.length > visible.length && (
              <button type="button" className="rs-btn rs-btn-ghost" style={{ borderColor: 'var(--line)', color: 'var(--blue)', background: 'var(--card)' }} onClick={() => setShowAll(true)}>
                Show all {questions.length} questions
              </button>
            )}
          </>
        )}
      </div>
    </div>
  );
}
