import { useState, useEffect, useRef, useCallback } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { examAPI } from '../api';
import toast from 'react-hot-toast';
import { Bookmark, ChevronLeft, ChevronRight, LayoutGrid, X } from 'lucide-react';
import { setExamScreenGuard } from '../native';
import MathText from '../components/MathText';
import { plainText } from '../lib/mathSplit';
import { CONF_LEVELS, pickAnswer } from '../lib/confidence';
import { readStore, writeStore, clearStore, isArmed, examDeadline } from '../lib/examSession';

// An exam does NOT survive a reload or a closed app: leaving a test ends it. The working copy (paper, deadline, answers) lives in memory only
// (lib/examSession.js), so moving around the app keeps it, and the server copy (autosave below) is what the next cold start finishes and
// scores (POST /exams/active/abandon, called at app init).
// A tag only means something on an answered question; what is sent is trimmed to that (the server checks again).
const onlyAnswered = (conf, answers) => Object.fromEntries(Object.entries(conf || {}).filter(([k]) => answers?.[k]));

export default function ExamRoom() {
  const navigate = useNavigate();
  const { state } = useLocation();

  // Router state from /start, and only while this attempt is armed in memory (openExamState arms it).
  //
  // location.state SURVIVES a reload — React Router reads it back from window.history.state.usr — but memory does not. So after a reload
  // or a cold start the attempt is not armed, there is no session, and the screen below says the test has ended: no way back in.
  // (The server finishes it; see the effect that sends the student on.) Within a session the in-memory copy wins over the router state,
  // which only holds the empty answers the test started with.
  const [session] = useState(() => {
    if (state?.attemptId && state?.examData && isArmed(state.attemptId)) {
      const saved = readStore();
      const resumed = saved && saved.attemptId === state.attemptId ? saved : null;
      const s = {
        attemptId: state.attemptId,
        examData: state.examData,
        duration: state.duration,
        // Absolute deadline, so the clock cannot be reset by reloading and does
        // not drift while the tab is backgrounded.
        deadline: examDeadline(Date.now(), state.duration, state.timeLeft, resumed?.deadline),   // the server's remaining time wins (it owns the clock)
        startedAt: resumed?.startedAt || Date.now(),
        answers: resumed?.answers || {},
        marked: resumed?.marked || {},
        confidence: resumed?.confidence || {},
      };
      writeStore(s);
      return s;
    }
    return null;
  });

  const attemptId = session?.attemptId;
  const examData = session?.examData;

  // No armed test (a reload, a Back from Results onto this entry): nothing to show here. The server has finished any left test; go Home.
  useEffect(() => { if (!session) navigate('/dashboard', { replace: true }); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const [paletteOpen, setPaletteOpen] = useState(false);
  const [answers, setAnswers] = useState(session?.answers || {});
  const [marked, setMarked] = useState(session?.marked || {});
  // Confidence Meter: key -> 'p' | 'h' | 'g'. Optional, self-reported, never part of the score.
  const [confidence, setConfidence] = useState(session?.confidence || {});
  const [currentSection, setCurrentSection] = useState(0);
  const [currentQ, setCurrentQ] = useState(0);
  const [timeLeft, setTimeLeft] = useState(() =>
    session ? Math.max(0, Math.round((session.deadline - Date.now()) / 1000)) : 0);
  const [tabSwitches, setTabSwitches] = useState(0);
  const [showSubmitModal, setShowSubmitModal] = useState(false);
  // Set when a submit could not reach the server. The answers are still on this screen, so this is "not sent yet", never "lost" - and the
  // student is told so, because a bare error toast reads as the opposite.
  const [submitFailed, setSubmitFailed] = useState(false);
  // Frozen the first time a submit is attempted. It used to be computed when the
  // request was SENT, so a submit that failed offline and was retried an hour
  // later recorded a one-hour test.
  const frozenTimeTaken = useRef(null);
  const [submitting, setSubmitting] = useState(false);
  const [antiCheatWarnings, setAntiCheatWarnings] = useState(0);
  const startTime = useRef(session?.startedAt || Date.now());
  const timerRef = useRef(null);

  // The timer effect runs once, so anything it calls must be read through a ref
  // or it sees the values from the very first render. Auto-submit used to post
  // an empty answers object for exactly this reason.
  const latest = useRef({});
  latest.current = { answers, marked, confidence, tabSwitches, timeLeft, submitting, showSubmitModal, paletteOpen };
  const submitRef = useRef(null);

  // Anti-cheat: detect tab switches
  useEffect(() => {
    const handleVisibility = () => {
      if (document.hidden) {
        setTabSwitches(t => {
          const next = t + 1;
          if (next <= 3) toast.error(`⚠ Warning ${next}/3: Do not switch tabs!`, { duration: 4000 });
          if (next > 3) toast.error('🚨 Multiple violations detected! Your attempt is flagged.', { duration: 5000 });
          return next;
        });
        setAntiCheatWarnings(w => w + 1);
      }
    };

    const handleContextMenu = (e) => { e.preventDefault(); toast.error('Right-click disabled during exam'); };
    const handleCopy = (e) => { e.preventDefault(); };
    const handleKeyDown = (e) => {
      if ((e.ctrlKey || e.metaKey) && ['c', 'v', 'a', 'p'].includes(e.key.toLowerCase())) { e.preventDefault(); }
      if (e.key === 'F12') { e.preventDefault(); }
    };

    document.addEventListener('visibilitychange', handleVisibility);
    document.addEventListener('contextmenu', handleContextMenu);
    document.addEventListener('copy', handleCopy);
    document.addEventListener('keydown', handleKeyDown);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      document.removeEventListener('contextmenu', handleContextMenu);
      document.removeEventListener('copy', handleCopy);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  // Timer, driven by the absolute deadline rather than by counting ticks.
  useEffect(() => {
    if (!session) return undefined;
    timerRef.current = setInterval(() => {
      const left = Math.max(0, Math.round((session.deadline - Date.now()) / 1000));
      setTimeLeft(prev => {
        if (prev > 300 && left <= 300) toast.error('⏰ 5 minutes remaining!');
        if (prev > 60 && left <= 60) toast.error('⏰ 1 minute remaining!');
        return left;
      });
      if (left <= 0) { clearInterval(timerRef.current); submitRef.current?.(true); }
    }, 1000);
    return () => clearInterval(timerRef.current);
  }, [session]);

  // Keep the in-memory copy current, so leaving this screen and coming back inside the same session loses nothing.
  useEffect(() => {
    if (!session) return;
    writeStore({ ...session, answers, marked, confidence });
  }, [session, answers, marked, confidence]);

  // Autosave to the server: every 15s while answers are changing, and
  // immediately when the app is backgrounded, which on Android is the moment
  // before it may be killed.
  useEffect(() => {
    if (!attemptId) return undefined;
    let id;
    const save = () => {
      const { answers: a, marked: m, confidence: c, tabSwitches: t, timeLeft: tl, submitting: s } = latest.current;
      if (s) return;
      examAPI.progress(attemptId, { answers: a, marked: m, confidence: onlyAnswered(c, a), time_left_seconds: tl, tab_switches: t })
        .catch((err) => {
          // Autosave is best-effort for a network blip, but not for this: the server says the attempt is closed (it was submitted from another
          // window, or finished after this one went idle). Stop the clock and the autosave, say so, and show the result.
          const status = err.response?.status;
          if (status === 400 && err.response?.data?.reason === 'time_over') { submitRef.current?.(true); return; }   // the server's deadline passed: submit now, it scores the last autosave
          if (status !== 404 && !(status === 400 && /already submitted/i.test(err.response?.data?.error || ''))) return;
          clearInterval(id); clearInterval(timerRef.current); clearStore();
          setSubmitting(true);
          if (status === 404) { toast.error('This attempt is no longer available.'); navigate('/dashboard', { replace: true }); return; }
          toast.error('This test was already submitted, so it has ended here. Showing your result.', { duration: 6000 });
          navigate(`/results/${attemptId}`, { replace: true });
        });
    };
    id = setInterval(save, 15000);
    const onHide = () => { if (document.hidden) save(); };
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('pagehide', save);
    return () => { clearInterval(id); document.removeEventListener('visibilitychange', onHide); window.removeEventListener('pagehide', save); };
  }, [attemptId, navigate]);

  // Block screenshots and screen recording for as long as this screen is open,
  // and release it on the way out so results stay shareable.
  useEffect(() => {
    setExamScreenGuard(true);
    return () => { setExamScreenGuard(false); };
  }, []);

  // Android hardware back. native.js dispatches this on /exam; without a
  // listener the button silently did nothing mid-exam.
  useEffect(() => {
    const onBack = () => {
      if (latest.current.paletteOpen) { setPaletteOpen(false); return; }
      if (!latest.current.submitting) setShowSubmitModal(true);
    };
    window.addEventListener('android-back-during-exam', onBack);
    return () => window.removeEventListener('android-back-during-exam', onBack);
  }, []);

  // Browser back / a back swipe on mobile web would leave the room with no warning. A flagged dummy history entry sits on top of the real one
  // (pushed once: the flag stops React StrictMode or a remount stacking a second): Back pops it, the room stays mounted, the guard is put
  // back, and the same submit confirmation the Android back button opens is shown (already open: it simply stays open).
  // LIMIT of plain web: some browsers (Chrome's history-manipulation intervention) skip entries added without a tap, so two quick Backs
  // before any interaction can still pop past the guard. That is a same-document navigation (a popstate to the previous in-app route), not a
  // page unload, so beforeunload does NOT fire and there is no prompt. The test stays safe anyway: the room is still in memory with its clock
  // running, and Home shows Return to test on its Scheduled row. Only a real unload (reload, closed tab) ends it, via the cold-start abandon.
  useEffect(() => {
    if (!attemptId) return undefined;
    const guard = () => { if (!window.history.state?.examGuard) window.history.pushState({ ...(window.history.state || {}), examGuard: true }, ''); };
    guard();
    const onPop = () => {
      if (window.location.pathname !== '/exam') return;   // already navigated elsewhere: nothing to guard
      guard();
      if (latest.current.paletteOpen) { setPaletteOpen(false); return; }
      if (!latest.current.submitting) setShowSubmitModal(true);
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, [attemptId]);

  // Warn before a refresh or a tab close, so it takes a deliberate confirmation.
  useEffect(() => {
    const onUnload = (e) => { if (!latest.current.submitting) { e.preventDefault(); e.returnValue = ''; } };
    window.addEventListener('beforeunload', onUnload);
    return () => window.removeEventListener('beforeunload', onUnload);
  }, []);

  // Declared above the early return below: every hook in this component has to
  // run on every render, and this one is a useCallback.
  const handleSubmit = useCallback(async (auto = false) => {
    const cur = latest.current;
    if (cur.submitting) return;
    if (!auto && !cur.showSubmitModal) { setShowSubmitModal(true); return; }
    clearInterval(timerRef.current);
    setSubmitting(true);
    try {
      // Clamped at the deadline. The ref only lives for one mount and "Submit
      // later" unmounts by design, so a test that timed out offline and was
      // reopened next morning used to record now - startedAt: a 14-hour test.
      if (frozenTimeTaken.current === null) {
        const end = Math.min(Date.now(), session?.deadline || Date.now());
        frozenTimeTaken.current = Math.max(0, Math.floor((end - startTime.current) / 1000));
      }
      const timeTaken = frozenTimeTaken.current;
      const sub = await examAPI.submit(attemptId, { answers: cur.answers, confidence: onlyAnswered(cur.confidence, cur.answers), tab_switches: cur.tabSwitches, time_taken_seconds: timeTaken });
      clearStore();
      setSubmitFailed(false);
      if (sub?.data?.late) toast('The time was over; your saved answers were scored.', { duration: 6000 }); else toast.success('Exam submitted');
      navigate(`/results/${attemptId}`, { replace: true });
    } catch (err) {
      const msg = err.response?.data?.error || err.message;
      const status = err.response?.status;
      // Already submitted: the answers are in, so show them. Gone or not ours:
      // this attempt can never be submitted from here, and the screen has no
      // exit of its own.
      if (status === 404 || (status === 400 && /already submitted/i.test(msg))) {
        clearStore();
        if (status === 404) toast.error('This attempt is no longer available.');
        navigate(status === 404 ? '/dashboard' : `/results/${attemptId}`, { replace: true });
        return;
      }
      // Network failure, timeout or a 5xx: nothing the student did wrong and
      // nothing lost while this screen stays open. Keep the answers and say so plainly, with a way to retry. If the app is
      // closed instead, the server finishes the test from the last autosave.
      setSubmitFailed(true);
      setSubmitting(false);
      setShowSubmitModal(true);
    }
  }, [attemptId, navigate]);

  submitRef.current = handleSubmit;

  if (!attemptId || !examData) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', height: '100vh', gap: 16, padding: 24, textAlign: 'center' }}>
        <div style={{ fontSize: 48 }}>❌</div>
        <div style={{ fontWeight: 700, letterSpacing: -0.3, fontSize: 20 }}>NO EXAM OPEN</div>
        <div className="text-muted" style={{ maxWidth: 360 }}>
          A test cannot be reopened once you leave it. If you left one, it will be submitted with the answers saved so far: its result appears under My Tests. Start a new one from your dashboard.
        </div>
        <button className="btn btn-primary" onClick={() => navigate('/dashboard')}>Go to Dashboard</button>
      </div>
    );
  }

  const sections = examData.sections || [];
  const section = sections[currentSection];
  const questions = section?.questions || [];
  const question = questions[currentQ];
  const totalQ = sections.reduce((a, s) => a + s.questions.length, 0);
  const answeredCount = Object.keys(answers).length;
  const markedCount = Object.keys(marked).filter(k => marked[k]).length;

  const formatTime = (s) => {
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const sec = s % 60;
    return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}` : `${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
  };

  const timerClass = timeLeft <= 60 ? 'exam-timer danger' : timeLeft <= 300 ? 'exam-timer warn' : 'exam-timer';

  const getKey = (si, qi) => `${si}-${qi}`;
  const currentKey = getKey(currentSection, currentQ);

  // A tag belongs to the answer it was given for: a different option starts untagged (pickAnswer). Both maps move together so autosave never sees them apart.
  const selectAnswer = (opt) => {
    const next = pickAnswer(answers, confidence, currentKey, opt);
    setAnswers(next.answers); setConfidence(next.confidence);
  };

  const clearAnswer = () => {
    setAnswers(a => { const n = { ...a }; delete n[currentKey]; return n; });
    setConfidence(c => { if (!(currentKey in c)) return c; const n = { ...c }; delete n[currentKey]; return n; });
  };

  // Tapping the chip that is already on clears it.
  const setSure = (id) => setConfidence(c => { const n = { ...c }; if (n[currentKey] === id) delete n[currentKey]; else n[currentKey] = id; return n; });

  const toggleMark = () => {
    setMarked(m => ({ ...m, [currentKey]: !m[currentKey] }));
  };

  const goTo = (si, qi) => { setCurrentSection(si); setCurrentQ(qi); setPaletteOpen(false); };

  const getQStatus = (si, qi) => {
    const key = getKey(si, qi);
    if (marked[key]) return 'marked';
    if (answers[key]) return 'answered';
    return 'unanswered';
  };

  let flatIndex = 0;
  const flatMap = [];
  sections.forEach((s, si) => s.questions.forEach((q, qi) => flatMap.push({ si, qi, flat: flatIndex++ })));

  const goPrev = () => {
    if (currentQ > 0) setCurrentQ(q => q - 1);
    else if (currentSection > 0) { setCurrentSection(s => s - 1); setCurrentQ(sections[currentSection - 1].questions.length - 1); }
  };

  const goNext = () => {
    if (currentQ < questions.length - 1) setCurrentQ(q => q + 1);
    else if (currentSection < sections.length - 1) { setCurrentSection(s => s + 1); setCurrentQ(0); }
  };

  const flatCurrent = flatMap.find(f => f.si === currentSection && f.qi === currentQ)?.flat || 0;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100dvh', minHeight: 0, background: 'var(--bg)' }}>
      {/* Header */}
      <div className="exam-header">
        <div className="exam-header-title">{examData.exam_title}</div>
        <div className="exam-header-meta">
          <div className="exam-header-count">{answeredCount}/{totalQ} answered</div>
          {tabSwitches > 0 && <span className="badge badge-red">⚠ {tabSwitches} violations</span>}
          <div className={timerClass}>{formatTime(timeLeft)}</div>
          <button className="btn btn-danger btn-sm" onClick={() => setShowSubmitModal(true)} disabled={submitting}>Submit Exam</button>
        </div>
      </div>

      {/* Section tabs */}
      <div className="section-tabs">
        {sections.map((s, i) => {
          const sAnswered = s.questions.filter((_, qi) => answers[getKey(i, qi)]).length;
          return (
            <button key={i} className={`section-tab ${currentSection === i ? 'active' : ''}`} onClick={() => { setCurrentSection(i); setCurrentQ(0); }}>
              {s.name} ({sAnswered}/{s.questions.length})
            </button>
          );
        })}
      </div>

      {/* Main content + palette */}
      {/* Class, not an inline grid — an inline style beats the mobile media
          query, which left the question column 135px wide on a phone. */}
      <div className="exam-body" style={{ flex: 1, minHeight: 0 }}>
        {/* Question column: the paper scrolls, the controls do not.
            The action bar used to sit INSIDE this scroll container, so a long
            comprehension question pushed Next, Prev and Mark below the fold and
            the candidate had to scroll to find them mid-test. */}
        <div className="exam-col">
        <div className="exam-scroll">
          <div className="flex-between mb-16">
            <div style={{ fontSize: 13, color: 'var(--muted)' }}>
              Question <strong style={{ color: 'var(--text)' }}>{flatCurrent + 1}</strong>/{totalQ} • <span className="text-accent"><MathText>{question?.topic || section?.name}</MathText></span>
            </div>
            <div className="flex gap-8">
              <span className="badge badge-gold">+{question?.marks}</span>
              <span className="badge badge-red">{question?.negative || 0}</span>
            </div>
          </div>

          <div style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 12, padding: 24, marginBottom: 20, fontSize: 16, lineHeight: 1.8 }}>
            <MathText>{question?.question}</MathText>
          </div>

          {(question?.options || []).map((opt, oi) => {
            const label = ['A', 'B', 'C', 'D'][oi];
            const selected = answers[currentKey] === label;
            return (
              <div key={oi} className={`option ${selected ? 'selected' : ''}`} onClick={() => selectAnswer(label)}>
                <div className="option-label">{label}</div>
                <div style={{ fontSize: 15, lineHeight: 1.6, minWidth: 0 }}><MathText>{opt.replace(/^[A-D]\)\s*/, '')}</MathText></div>
              </div>
            );
          })}

          {/* Confidence Meter. Only once an option is picked, optional, and kept out of the pinned bar so Next/Prev/Mark and the timer do not move. */}
          {answers[currentKey] && (
            <div className="exam-sure" role="group" aria-label="How sure are you about this answer? Optional.">
              <span className="exam-sure-q">How sure? <span className="exam-sure-opt">optional</span></span>
              <div className="exam-sure-chips">
                {CONF_LEVELS.map(l => (
                  <button key={l.id} type="button" className={`exam-sure-chip${confidence[currentKey] === l.id ? ' on' : ''}`} aria-pressed={confidence[currentKey] === l.id} onClick={() => setSure(l.id)}>{l.label}</button>
                ))}
              </div>
            </div>
          )}

        </div>

          {/* Pinned. Always reachable, whatever the question's length. */}
          <div className="exam-actions">
            <button type="button" className="exam-act" onClick={clearAnswer} disabled={!answers[currentKey]}>Clear</button>
            <button
              type="button"
              className={`exam-act exam-act-mark${marked[currentKey] ? ' on' : ''}`}
              aria-pressed={!!marked[currentKey]}
              onClick={toggleMark}
            >
              <Bookmark size={16} fill={marked[currentKey] ? 'currentColor' : 'none'} aria-hidden="true" />
              {marked[currentKey] ? 'Marked' : 'Mark'}
            </button>
            <button
              type="button"
              className="exam-act exam-palette-btn"
              onClick={() => setPaletteOpen(true)}
              aria-label="Open question palette"
            >
              <LayoutGrid size={16} aria-hidden="true" />
              {flatCurrent + 1}/{totalQ}
            </button>
            <div className="exam-actions-spacer" />
            <button type="button" className="exam-act" onClick={goPrev} disabled={flatCurrent === 0} aria-label="Previous question">
              <ChevronLeft size={18} aria-hidden="true" />
            </button>
            <button type="button" className="exam-act exam-act-next" onClick={goNext} disabled={flatCurrent === totalQ - 1}>
              Next <ChevronRight size={18} aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Question palette. Unchanged on desktop; on a phone the same panel is
            a sheet, because a 240px column on a 360px screen leaves the paper
            unreadable and stacking it under the question buries it. */}
        {paletteOpen && <div className="exam-sheet-backdrop" onClick={() => setPaletteOpen(false)} />}
        <div className={`palette-panel${paletteOpen ? ' open' : ''}`}>
          <div style={{ padding: '16px 12px' }}>
            <div className="palette-head">
              <div className="bold text-sm">Question Palette</div>
              <button type="button" className="palette-close" onClick={() => setPaletteOpen(false)} aria-label="Close">
                <X size={18} />
              </button>
            </div>
            {/* Legend */}
            <div style={{ marginBottom: 12 }}>
              {[['var(--green)', 'Answered'], ['var(--purple)', 'Marked'], ['var(--surface2)', 'Not Visited']].map(([bg, label]) => (
                <div key={label} className="flex gap-6 mb-4 text-xs text-muted">
                  <div style={{ width: 12, height: 12, borderRadius: 3, background: bg, flexShrink: 0 }} /> {label}
                </div>
              ))}
            </div>
            {sections.map((s, si) => (
              <div key={si} style={{ marginBottom: 12 }}>
                <div className="text-xs text-muted mb-6" style={{ fontWeight: 600 }}>{s.name}</div>
                <div className="palette-grid">
                  {s.questions.map((q, qi) => {
                    const key = getKey(si, qi);
                    const status = getQStatus(si, qi);
                    const isCurrent = si === currentSection && qi === currentQ;
                    return (
                      <button key={qi} className={`palette-btn ${status === 'answered' ? 'answered' : status === 'marked' ? 'marked' : ''} ${isCurrent ? 'current' : ''}`} onClick={() => goTo(si, qi)} title={`Q${qi + 1}: ${plainText(q.topic || '')}`}>
                        {qi + 1}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
            <div className="divider" />
            <div className="grid-2" style={{ gap: 8, fontSize: 12 }}>
              <div style={{ background: 'var(--surface2)', padding: '6px 8px', borderRadius: 6, textAlign: 'center' }}><div style={{ fontWeight: 700, color: 'var(--green)' }}>{answeredCount}</div><div className="text-muted" style={{ fontSize: 10 }}>Answered</div></div>
              <div style={{ background: 'var(--surface2)', padding: '6px 8px', borderRadius: 6, textAlign: 'center' }}><div style={{ fontWeight: 700, color: 'var(--muted)' }}>{totalQ - answeredCount}</div><div className="text-muted" style={{ fontSize: 10 }}>Remaining</div></div>
            </div>
            <button className="btn btn-primary btn-sm btn-full mt-12" onClick={() => setShowSubmitModal(true)} disabled={submitting}>
              {submitting ? '⏳ Submitting...' : '📤 Submit Exam'}
            </button>
          </div>
        </div>
      </div>

      {/* Submit confirmation modal */}
      {showSubmitModal && (
        <div className="modal-overlay">
          <div className="modal" style={{ maxWidth: 400 }}>
            <div className="modal-title">Submit Exam?</div>
            <div style={{ marginBottom: 20, lineHeight: 1.7 }}>
              <div className="flex gap-16 mb-12">
                <div className="stat-card card-sm" style={{ flex: 1, textAlign: 'center' }}><div className="stat-label">Answered</div><div style={{ fontWeight: 700, letterSpacing: -0.3, fontSize: 22, color: 'var(--green)' }}>{answeredCount}</div></div>
                <div className="stat-card card-sm" style={{ flex: 1, textAlign: 'center' }}><div className="stat-label">Skipped</div><div style={{ fontWeight: 700, letterSpacing: -0.3, fontSize: 22, color: 'var(--muted)' }}>{totalQ - answeredCount}</div></div>
                <div className="stat-card card-sm" style={{ flex: 1, textAlign: 'center' }}><div className="stat-label">Marked</div><div style={{ fontWeight: 700, letterSpacing: -0.3, fontSize: 22, color: 'var(--purple)' }}>{markedCount}</div></div>
              </div>
              {totalQ - answeredCount > 0 && <div style={{ background: 'rgba(255,71,87,0.08)', border: '1px solid rgba(255,71,87,0.2)', borderRadius: 8, padding: '10px 14px', fontSize: 13, color: 'var(--red)' }}>⚠ You have {totalQ - answeredCount} unanswered questions. Once submitted, you cannot go back.</div>}
              {tabSwitches > 0 && <div style={{ marginTop: 10, background: 'rgba(255,140,0,0.08)', border: '1px solid rgba(255,140,0,0.2)', borderRadius: 8, padding: '10px 14px', fontSize: 13, color: '#ff8c00' }}>⚠ {tabSwitches} anti-cheat violation(s) recorded.</div>}
            </div>
            {submitFailed && (
              <div role="alert" style={{ marginBottom: 14, padding: '10px 14px', borderRadius: 8, fontSize: 13, lineHeight: 1.5, background: 'var(--blue-soft)', border: '1px solid var(--line)', color: 'var(--ink)' }}>
                <strong>Couldn&apos;t submit right now.</strong> Check your connection and try again straight away: once the exam time is over (a short grace after the timer), only the answers already saved are scored, not the ones on this screen.
                If you go to Home, the test stays open and the clock keeps running: tap Return to test there. If you close the app instead, the test ends and is submitted with the answers saved so far.
              </div>
            )}
            <div className="flex gap-10">
              <button className="btn btn-primary" style={{ flex: 1 }} onClick={() => handleSubmit(false)} disabled={submitting}>
                {submitting ? 'Submitting...' : submitFailed ? 'Try again' : 'Yes, Submit'}
              </button>
              {submitFailed ? (
                // The room stays in memory and its clock keeps running; Home offers Return to test. If the app is closed, the marker (lib/examSession.js)
                // lets the next cold start finish it from the last autosave.
                <button className="btn btn-secondary" onClick={() => navigate('/dashboard', { replace: true })} disabled={submitting}>Go to Home</button>
              ) : (
                <button className="btn btn-secondary" onClick={() => setShowSubmitModal(false)} disabled={submitting}>Continue Exam</button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
