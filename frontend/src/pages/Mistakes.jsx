import { useState, useEffect, useRef, useCallback } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { ChevronLeft, Check, X, CircleAlert, WifiOff, LoaderCircle, Target, PartyPopper, ArrowRight } from 'lucide-react';
import toast from 'react-hot-toast';
import { userAPI } from '../api';
import MathText from '../components/MathText';
import { excludeParam, dueKeys, recordPractice, dropScheduled } from '../lib/mistakes';
import '../styles/screens-home.css';
import '../styles/screens-mistakes.css';

// Practise your mistakes: the wrong answers of the student's own recent papers, ten at a time, untimed, with the answer and the
// worked solution the moment an option is picked. Nothing is spent and nothing is graded: no test credit, no attempt, no AI
// (GET /user/mistakes only reads what /submit already stored). A question answered right is remembered as fixed on THIS DEVICE
// (lib/mistakes.js) and comes back for revision 1, 3, 7 and 21 days later (a wrong answer at review resets it to day 1); a wrong one in
// the first pass stays in the pool. No timer, no score ranking. The revision dates live in this device's storage only, and the screen says so.

const SET = 10;
const LETTERS = ['A', 'B', 'C', 'D', 'E', 'F'];
const bare = (o) => String(o).replace(/^[A-F]\)\s*/, '');
const noun = (n) => `${n} question${n === 1 ? '' : 's'}`;
const when = (days) => (days === 1 ? 'tomorrow' : `in ${days} days`);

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
  const [mode, setMode] = useState('new');         // new = first pass over mistakes; rev = revision of ones answered right before
  const [dueN, setDueN] = useState(0);             // revisions due today that the server still returns as mistakes
  const [dueQs, setDueQs] = useState([]);          // the first of them, read together with the count
  const [sched, setSched] = useState(null);        // what recordPractice said about the question just answered
  const head = useRef(null);

  const back = () => (navKey !== 'default' ? navigate(-1) : navigate('/dashboard', { replace: true }));
  const fetchSet = useCallback(async (t, seen = []) => (await userAPI.mistakes({ limit: SET, topic: t || undefined, exclude: excludeParam(seen) })).data, []);

  // Due revisions, exactly: the server keeps only the due keys (only=), so the count and the questions are the same set and one read gives both. null when
  // the server did not apply it (an older one): the revision card is then left out rather than guessed at. When every due key came back, one that did not is
  // no longer a mistake (answered right in a later paper, or aged out of the papers read) and is forgotten.
  const fetchDue = useCallback(async (limit) => {
    const keys = dueKeys(); if (!keys.length) return { questions: [], n: 0 };
    const d = (await userAPI.mistakes({ limit, only: keys.join(',') })).data;
    if (d.only !== true) return null;
    const got = new Set(d.questions.map(x => x.key));
    if (d.questions.length === d.total_wrong) dropScheduled(keys.filter(k => !got.has(k)));
    return { questions: d.questions, n: Number(d.total_wrong) || 0 };
  }, []);

  // The revision read is optional: if it fails (a 429, a hiccup) the screen still loads, just without the card.
  const load = useCallback((alive = () => true) => {
    Promise.all([fetchSet(null), fetchDue(SET).catch(() => null)])
      .then(([d, dd]) => { if (!alive()) return; const n = dd?.n || 0; setInfo(d); setDueQs(dd?.questions || []); setDueN(n); setPhase(d.total_wrong > 0 || n > 0 ? 'topics' : 'empty'); })
      .catch(err => { if (!alive()) return; setOffline(!err.response && navigator.onLine === false); setPhase('error'); });
  }, [fetchSet, fetchDue]);
  useEffect(() => { let on = true; load(() => on); return () => { on = false; }; }, [load]);

  // A new question or screen: put the reader at its heading, not on a button that has just disappeared.
  useEffect(() => { if (phase === 'play' || phase === 'done') head.current?.focus({ preventScroll: true }); }, [phase, idx]);

  const play = (qs, m = 'new') => { setMode(m); setSet(qs); setIdx(0); setPicked(null); setSched(null); setResults([]); setPhase('play'); };

  // Today's revisions. The set already read with the screen is played as it is; "Revise more" reads again (what was just answered is no longer due).
  const reviseNow = async (fresh = false) => {
    if (busy) return;
    if (!fresh && dueQs.length) return play(dueQs.slice(0, SET), 'rev');
    setBusy(true);
    try {
      const dd = await fetchDue(SET);
      if (dd?.questions.length) { setDueQs(dd.questions); setDueN(dd.n); play(dd.questions, 'rev'); }
      else { setDueQs([]); setDueN(0); toast('Nothing is due for revision right now.'); }
    } catch { toast.error('Could not load your revision. Check your connection and try again.'); }
    setBusy(false);
  };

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
    setSched(recordPractice(q.key, ok));
    if (ok) setEverFixed(true);
  };
  const next = () => {
    if (idx + 1 < set.length) { setIdx(idx + 1); setPicked(null); setSched(null); return; }
    if (mode === 'rev') { setDueN(n => Math.max(0, n - results.length)); setDueQs([]); }
    setPhase('done');
  };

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
        {dueN > 0 && (
          <section className="ui-card mk-rev" aria-label="Revision due today">
            <div className="ui-card-title">Aaj revise karne ke liye {dueN} sawal</div>
            <p className="mk-note">Galtiyon ki revision: questions you fixed come back four times, after 1, 3, 7 and 21 days. A wrong answer starts that question again from day 1. Your progress is saved on this device only.</p>
            <button type="button" className="ui-btn" disabled={busy} onClick={() => reviseNow()}>
              {busy ? <><LoaderCircle size={18} className="ui-spin" aria-hidden="true" /> Loading</> : <>Revise {noun(Math.min(SET, dueN))} <ArrowRight size={18} aria-hidden="true" /></>}
            </button>
          </section>
        )}
        {info.total_wrong > 0 && <>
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
        <p className="mk-note">Questions you get right are marked fixed and come back four times for revision: after 1, 3, 7 and 21 days. That is remembered on this device only, so a new phone or cleared app data starts the list again.</p>
        </>}
      </div></div>
    );
  }

  if (phase === 'done') {
    const fixed = results.filter(r => r.ok).length, still = results.filter(r => !r.ok);
    return (
      <div className="ui-screen"><div className="ui-wrap mk-stack">
        <Top onBack={back} title="Set complete" />
        <section className="ui-card mk-sum" aria-label="Summary">
          <div className="mk-sum-n" ref={head} tabIndex={-1}>{mode === 'rev' ? `${fixed} of ${results.length} right again` : `${fixed} of ${results.length} fixed`}</div>
          <div className="ui-sub">{mode === 'rev'
            ? (still.length ? `${still.length} slipped. They start again from day 1 and come back tomorrow.` : 'Every one of these moves to its next revision.')
            : (still.length ? `${still.length} still wrong. They stay in your list.` : 'Every one of these is fixed.')}</div>
        </section>
        {still.length > 0 && (
          <section className="ui-card" aria-label="Still wrong">
            <div className="ui-card-title">{mode === 'rev' ? 'Slipped' : 'Still wrong'}</div>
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
          {mode === 'rev' && dueN > 0 && (
            <button type="button" className="ui-btn" disabled={busy} onClick={() => reviseNow(true)}>
              {busy ? <><LoaderCircle size={18} className="ui-spin" aria-hidden="true" /> Loading</> : `Revise ${dueN > SET ? 'more' : `${dueN} more`}`}
            </button>
          )}
          {mode === 'new' && (
            <button type="button" className="ui-btn" disabled={busy} onClick={more}>
              {busy ? <><LoaderCircle size={18} className="ui-spin" aria-hidden="true" /> Loading</> : 'Practise more'}
            </button>
          )}
          <button type="button" className="ui-btn-outline" onClick={back}>Back</button>
        </div>
        <p className="mk-note">Fixed questions and their revision dates are remembered on this device only.</p>
      </div></div>
    );
  }

  // play
  const right = picked === q.correct;
  // What the screen says about the answer just given. "Comes back" is said only when the date was really saved on this device; a failed save says so.
  const saved = sched && !sched.failed ? sched : null, failed = !!sched?.failed;
  const NOSAVE = 'Progress could not be saved on this device, so no revision date was set.';
  const feedback = right
    ? (mode === 'rev'
      ? (failed ? `Correct. ${NOSAVE}` : saved?.graduated ? 'Correct. You have revised this 4 times, so it will not come back.' : saved ? `Correct. Next revision ${when(saved.days)}.` : 'Correct.')
      : `Correct. This one is fixed${saved ? `; it comes back for a quick revision ${when(saved.days)}` : ''}.${failed ? ` ${NOSAVE}` : ''}`)
    : `Not quite. The correct answer is ${q.correct}.${mode === 'rev' ? (saved ? ' It comes back tomorrow.' : failed ? ` ${NOSAVE}` : '') : ''}`;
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
                {feedback}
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
