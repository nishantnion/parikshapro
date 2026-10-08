import { useState, useEffect, useRef, useCallback } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { ChevronLeft, Check, X, CircleAlert, WifiOff, LoaderCircle, Target, PartyPopper, ArrowRight } from 'lucide-react';
import toast from 'react-hot-toast';
import { userAPI } from '../api';
import MathText from '../components/MathText';
import { markFixed, excludeParam } from '../lib/mistakes';
import '../styles/screens-home.css';
import '../styles/screens-mistakes.css';

// Practise your mistakes: the wrong answers of the student's own recent papers, ten at a time, untimed, with the answer and the
// worked solution the moment an option is picked. Nothing is spent and nothing is graded: no test credit, no attempt, no AI
// (GET /user/mistakes only reads what /submit already stored). A question answered right is remembered as fixed on THIS DEVICE
// (lib/mistakes.js) and is not offered again; a wrong one stays in the pool. No timer, no score ranking.

const SET = 10;
const LETTERS = ['A', 'B', 'C', 'D', 'E', 'F'];
const bare = (o) => String(o).replace(/^[A-F]\)\s*/, '');
const noun = (n) => `${n} question${n === 1 ? '' : 's'}`;

function Top({ onBack, title, sub }) {
  return (
    <header className="mk-top">
      <button type="button" className="mk-back" aria-label="Back" onClick={onBack}><ChevronLeft size={24} strokeWidth={2} /></button>
      <div>
        <h1 className="mk-title">{title}</h1>
        {sub && <div className="ui-sub">{sub}</div>}
      </div>
    </header>
  );
}

function Skeleton() {
  return (
    <div className="mk-stack" aria-busy="true" aria-label="Loading your mistakes">
      <span className="ui-sk" style={{ height: 28, width: '60%' }} />
      <span className="ui-sk" style={{ height: 120 }} />
      <span className="ui-sk" style={{ height: 52 }} />
    </div>
  );
}

export default function Mistakes() {
  const navigate = useNavigate();
  const { key: navKey } = useLocation();
  const [phase, setPhase] = useState('loading');   // loading | error | empty | topics | play | done
  const [offline, setOffline] = useState(false);
  const [info, setInfo] = useState(null);          // the last response: { questions, total_wrong, topics }
  const [topic, setTopic] = useState(null);        // null = all topics
  const [set, setSet] = useState([]);
  const [idx, setIdx] = useState(0);
  const [picked, setPicked] = useState(null);
  const [results, setResults] = useState([]);      // [{ q, picked, ok }] for this set
  const [busy, setBusy] = useState(false);
  const [everFixed, setEverFixed] = useState(false);
  const head = useRef(null);

  const back = () => (navKey !== 'default' ? navigate(-1) : navigate('/dashboard', { replace: true }));
  const fetchSet = useCallback(async (t, seen = []) => (await userAPI.mistakes({ limit: SET, topic: t || undefined, exclude: excludeParam(seen) })).data, []);

  const load = useCallback((alive = () => true) => {
    fetchSet(null).then(d => { if (!alive()) return; setInfo(d); setPhase(d.total_wrong > 0 ? 'topics' : 'empty'); })
      .catch(err => { if (!alive()) return; setOffline(!err.response && navigator.onLine === false); setPhase('error'); });
  }, [fetchSet]);
  useEffect(() => { let on = true; load(() => on); return () => { on = false; }; }, [load]);

  // A new question or screen: put the reader at its heading, not on a button that has just disappeared.
  useEffect(() => { if (phase === 'play' || phase === 'done') head.current?.focus({ preventScroll: true }); }, [phase, idx]);

  const play = (qs) => { setSet(qs); setIdx(0); setPicked(null); setResults([]); setPhase('play'); };

  const start = async () => {
    if (busy) return;
    if (!topic) return play(info.questions);
    setBusy(true);
    try {
      const d = await fetchSet(topic);
      if (!d.questions.length) { setInfo(d); setTopic(null); toast('Those are all fixed now.'); } else play(d.questions);
    } catch { toast.error('Could not load questions. Check your connection and try again.'); }
    setBusy(false);
  };

  const more = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const seen = results.map(r => r.q.key);
      let d = await fetchSet(topic, seen);
      if (!d.questions.length) d = await fetchSet(topic);   // only the ones just seen are left: offer those again
      setInfo(d);
      if (d.questions.length) play(d.questions);
      else { setTopic(null); setPhase(d.total_wrong > 0 ? 'topics' : 'empty'); }
    } catch { toast.error('Could not load more questions. Check your connection and try again.'); }
    setBusy(false);
  };

  const q = phase === 'play' ? set[idx] : null;
  const pick = (letter) => {
    if (picked || !q) return;
    const ok = letter === q.correct;
    setPicked(letter);
    setResults(r => [...r, { q, picked: letter, ok }]);
    if (ok) { markFixed([q.key]); setEverFixed(true); }
  };
  const next = () => { if (idx + 1 < set.length) { setIdx(idx + 1); setPicked(null); } else setPhase('done'); };

  if (phase === 'loading') return <div className="ui-screen"><div className="ui-wrap"><Top onBack={back} title="Practise your mistakes" /><Skeleton /></div></div>;

  if (phase === 'error') return (
    <div className="ui-screen"><div className="ui-wrap">
      <Top onBack={back} title="Practise your mistakes" />
      <div className="ui-state" role="alert">
        <span className="ui-state-icon warn">{offline ? <WifiOff size={24} aria-hidden="true" /> : <CircleAlert size={24} aria-hidden="true" />}</span>
        <div className="ui-state-title">{offline ? 'You are offline' : 'Could not load your mistakes'}</div>
        <div className="ui-state-sub">{offline ? 'Reconnect and try again.' : 'Something went wrong on our side.'}</div>
        <button type="button" className="ui-btn" onClick={() => { setPhase('loading'); load(); }}>Retry</button>
      </div>
    </div></div>
  );

  if (phase === 'empty') return (
    <div className="ui-screen"><div className="ui-wrap">
      <Top onBack={back} title="Practise your mistakes" />
      <div className="ui-state">
        <span className="ui-state-icon">{everFixed ? <PartyPopper size={24} aria-hidden="true" /> : <Target size={24} aria-hidden="true" />}</span>
        <div className="ui-state-title">{everFixed ? 'All mistakes fixed' : 'No mistakes to practise yet'}</div>
        <div className="ui-state-sub">{everFixed ? 'Well done. Wrong answers from your next tests will appear here.' : 'Take a test first; your wrong answers will appear here.'}</div>
        <button type="button" className="ui-btn" onClick={() => navigate('/schedule')}>Take a test</button>
      </div>
    </div></div>
  );

  if (phase === 'topics') {
    const topics = info.topics || [];
    const n = Math.min(SET, topic ? (topics.find(t => t.topic === topic)?.count ?? info.total_wrong) : info.total_wrong);
    return (
      <div className="ui-screen"><div className="ui-wrap mk-stack">
        <Top onBack={back} title="Practise your mistakes" sub={`${info.total_wrong} to fix · untimed · uses no test credit`} />
        <section className="ui-card" aria-label="Choose a topic">
          <div className="ui-card-title">Topic</div>
          <div className="mk-chips">
            <button type="button" className={`mk-chip${!topic ? ' on' : ''}`} aria-pressed={!topic} onClick={() => setTopic(null)}>All topics <b>{info.total_wrong}</b></button>
            {topics.map(t => (
              <button key={t.topic} type="button" className={`mk-chip${topic === t.topic ? ' on' : ''}`} aria-pressed={topic === t.topic} onClick={() => setTopic(t.topic)}>
                <MathText>{t.topic}</MathText> <b>{t.count}</b>
              </button>
            ))}
          </div>
        </section>
        <button type="button" className="ui-btn" disabled={busy} onClick={start}>
          {busy ? <><LoaderCircle size={18} className="ui-spin" aria-hidden="true" /> Loading</> : <>Start {noun(n)} <ArrowRight size={18} aria-hidden="true" /></>}
        </button>
        <p className="mk-note">Questions you get right are marked fixed and are not shown again. That is remembered on this device only, so a new phone or cleared app data starts the list again.</p>
      </div></div>
    );
  }

  if (phase === 'done') {
    const fixed = results.filter(r => r.ok).length, still = results.filter(r => !r.ok);
    return (
      <div className="ui-screen"><div className="ui-wrap mk-stack">
        <Top onBack={back} title="Set complete" />
        <section className="ui-card mk-sum" aria-label="Summary">
          <div className="mk-sum-n" ref={head} tabIndex={-1}>{fixed} of {results.length} fixed</div>
          <div className="ui-sub">{still.length ? `${still.length} still wrong. They stay in your list.` : 'Every one of these is fixed.'}</div>
        </section>
        {still.length > 0 && (
          <section className="ui-card" aria-label="Still wrong">
            <div className="ui-card-title">Still wrong</div>
            {still.map(({ q: s }) => (
              <div key={s.key} className="mk-still">
                <div className="mk-topic"><MathText>{s.topic}</MathText></div>
                <div className="mk-clamp"><MathText>{s.question}</MathText></div>
                <div className="ui-sub">Right answer: {s.correct}) <MathText>{bare(s.options[LETTERS.indexOf(s.correct)] ?? '')}</MathText></div>
              </div>
            ))}
          </section>
        )}
        <div className="mk-actions">
          <button type="button" className="ui-btn" disabled={busy} onClick={more}>
            {busy ? <><LoaderCircle size={18} className="ui-spin" aria-hidden="true" /> Loading</> : 'Practise more'}
          </button>
          <button type="button" className="ui-btn-outline" onClick={back}>Back</button>
        </div>
        <p className="mk-note">Fixed questions are remembered on this device only.</p>
      </div></div>
    );
  }

  // play
  const right = picked === q.correct;
  return (
    <div className="ui-screen"><div className="ui-wrap mk-stack">
      <Top onBack={back} title="Practise your mistakes" />
      <div className="mk-prog" role="progressbar" aria-valuemin={1} aria-valuemax={set.length} aria-valuenow={idx + 1} aria-label={`Question ${idx + 1} of ${set.length}`}>
        <span style={{ width: `${((idx + (picked ? 1 : 0)) / set.length) * 100}%` }} />
      </div>
      <article className="ui-card mk-q" aria-labelledby="mk-qh">
        <h2 className="mk-qh" id="mk-qh" ref={head} tabIndex={-1}>Question {idx + 1} of {set.length}<span className="mk-topic"><MathText>{q.topic}</MathText></span></h2>
        <div className="mk-text"><MathText>{q.question}</MathText></div>
        <div className="mk-opts" role="group" aria-label="Options">
          {q.options.map((o, i) => {
            const L = LETTERS[i], isRight = q.correct === L, isMine = picked === L;
            const cls = picked ? (isRight ? ' is-correct' : isMine ? ' is-wrong' : ' dim') : '';
            return (
              <button key={i} type="button" className={`mk-opt${cls}`} disabled={!!picked} aria-disabled={!!picked} onClick={() => pick(L)}>
                <span className="mk-opt-l">{picked && isRight ? <Check size={14} strokeWidth={3} aria-hidden="true" /> : picked && isMine ? <X size={14} strokeWidth={3} aria-hidden="true" /> : L}</span>
                <span className="mk-opt-t"><MathText>{bare(o)}</MathText></span>
                {picked && (isRight || isMine) && <span className="mk-opt-tag">{isRight ? 'Correct answer' : 'Your answer'}</span>}
              </button>
            );
          })}
        </div>
        <div role="status" aria-live="polite">
          {picked && (
            <>
              <div className={`mk-res ${right ? 'good' : 'bad'}`}>
                {right ? <Check size={18} aria-hidden="true" /> : <X size={18} aria-hidden="true" />}
                {right ? 'Correct. This one is fixed.' : `Not quite. The correct answer is ${q.correct}.`}
              </div>
              {q.solution && <div className="mk-why"><div className="mk-why-l">Why</div><p><MathText steps>{q.solution}</MathText></p></div>}
            </>
          )}
        </div>
      </article>
      {picked && (
        <div className="mk-foot">
          <button type="button" className="ui-btn" onClick={next}>{idx + 1 < set.length ? 'Next' : 'See summary'} <ArrowRight size={18} aria-hidden="true" /></button>
        </div>
      )}
    </div></div>
  );
}
