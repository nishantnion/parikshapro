import { useState, useEffect, useMemo } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { ChevronLeft, FileText, Clock, Target, Check, TriangleAlert } from 'lucide-react';
import toast from 'react-hot-toast';
import { examAPI } from '../api';
import { openExamState, num2 } from './shared';
import { guessRule } from '../lib/marksBreakdown';
import { PENDING_KEY } from './Generating';
import '../styles/screens-create.css';

// Test instructions — design-system-v2 §5.
//
// Everything on this screen is read off the paper that /start returned (or, when /start deferred the paper, its `outline`: marks per question,
// no question text). The
// mockup's "+4 / −1" is JEE's scheme; UPSC is +2/−0.67 and IBPS is +1/−0.25,
// so the tiles are derived from the questions' own marks/negative fields
// (both are in the candidate-visible allow-list in backend/routes/exams.js).
//
// The exam clock is not running while this screen is open. The server starts it when the paper is delivered: Start Test calls POST
// /exams/attempts/:id/begin and the room runs on the time_left_seconds of THAT response, so reading this costs no exam time. (A server or
// a response without defer support delivered the paper in /start; then its own time_left_seconds, from that moment, is all there is.)

const readPending = () => {
  try { return JSON.parse(sessionStorage.getItem(PENDING_KEY) || 'null'); } catch { return null; }
};

// The ScheduledExam enum values, shown the way the create screen labels them.
const DIFFICULTY_LABEL = { Easy: 'Easy', Medium: 'Moderate', Hard: 'Hard', 'AI-Based': 'Adaptive' };

// "+4", or "−1 to −0.25" when a paper mixes schemes. Never a hardcoded guess.
const signed = (n) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.round(Math.abs(n) * 100) / 100}`;
const range = (values) => {
  const nums = values.filter(v => typeof v === 'number' && Number.isFinite(v));
  if (!nums.length) return null;
  const lo = Math.min(...nums), hi = Math.max(...nums);
  return lo === hi ? signed(lo) : `${signed(lo)} to ${signed(hi)}`;
};

export default function TestInstructions() {
  const navigate = useNavigate();
  const { state, search } = useLocation();

  const [start, setStart] = useState(state?.start || null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(!state?.start);

  // A reload here (before Start Test) would otherwise strand an attempt that has already cost a
  // test credit. Re-calling /start with the scheduled id hands the same untouched paper back
  // (once the test has been sat and left, /start finishes it instead: no resume).
  // Kept free of synchronous setState so the mount effect can call it directly;
  // the retry button resets loading/error itself first.
  // Already finished (sat, or left and closed by the server): go to its result, as begin does.
  const toResult = (err) => {
    try { sessionStorage.removeItem(PENDING_KEY); } catch { /* private mode */ }
    navigate(err.response.data.attempt_id ? `/results/${err.response.data.attempt_id}` : '/dashboard', { replace: true });
  };
  const finished = (err) => err.response?.status === 400 && /already completed/i.test(err.response?.data?.error || '');
  const recover = (id) => examAPI.start(id, { defer: true })
    .then(res => { setStart(res.data); setError(null); })
    .catch(err => { if (finished(err)) toResult(err); else setError(err.response?.data?.error || 'Could not reopen this test.'); })
    .finally(() => setLoading(false));

  // Which scheduled exam this screen is for: the push link (?exam=), else the pending marker, else the one /start named. Never lost on a retry.
  const scheduledId = () => {
    const fromLink = new URLSearchParams(search).get('exam');
    return /^[0-9a-f-]{36}$/i.test(fromLink || '') ? fromLink : (readPending()?.id || start?.scheduled_exam_id || null);
  };
  const retry = () => {
    const id = scheduledId();
    if (!id) { navigate('/schedule', { replace: true }); return; }
    setLoading(true); setError(null);
    recover(id);
  };

  useEffect(() => {
    if (state?.start) return;
    // ?exam=<scheduled exam id> is how a push (exam_ready) opens a test on a cold start.
    const id = scheduledId();
    if (!id) navigate('/schedule', { replace: true });
    else recover(id);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const paper = start?.exam_data || start?.outline;
  const sections = useMemo(() => (paper?.sections || []).map(s => ({ name: s.name, count: (s.questions || []).length })), [paper]);
  const questions = useMemo(() => (paper?.sections || []).flatMap(s => s.questions || []), [paper]);
  const totalQ = questions.length;
  const minutes = start?.duration_minutes ?? paper?.duration_minutes;

  const correct = range(questions.map(q => q.marks));
  const wrong = range(questions.map(q => q.negative));
  // One honest line from this paper's own marking (x / (m + x)); null when the paper carries no marks.
  const guess = useMemo(() => guessRule(paper?.sections), [paper]);

  const examName = paper?.exam_title || state?.examName || 'Your test';
  const raw = state?.difficulty || readPending()?.difficulty;
  const difficulty = DIFFICULTY_LABEL[raw] || raw;

  const [beginning, setBeginning] = useState(false);
  const [beginError, setBeginError] = useState(null);   // a failed begin keeps the paper and Start Test: pressing it again retries
  const begin = async () => {
    if (beginning) return;
    let delivered = start;
    if (!start?.exam_data) {
      // The paper was deferred: fetch it now. This is the moment the server starts the clock.
      setBeginning(true); setBeginError(null);
      try { delivered = (await examAPI.begin(start.attempt_id)).data; }
      catch (err) {
        setBeginning(false);
        const msg = err.response?.data?.error;
        if (finished(err)) { toResult(err); return; }
        // Gone (deleted, or not this account's): retrying the same id can never work. Say so and go Home, which reloads what is really scheduled.
        if (err.response?.status === 404) { try { sessionStorage.removeItem(PENDING_KEY); } catch { /* private mode */ } toast.error(msg || 'This test is no longer available.'); navigate('/dashboard', { replace: true }); return; }
        setBeginError(msg || 'Could not open the test. Check your connection and press Start Test again.');
        return;
      }
    }
    try { sessionStorage.removeItem(PENDING_KEY); } catch { /* private mode */ }
    navigate('/exam', { replace: true, state: openExamState(delivered) });
  };

  return (
    <div className="cs-screen">
      <header className="cs-head">
        <button type="button" className="cs-back" aria-label="Go back" onClick={() => navigate('/dashboard')}>
          <ChevronLeft size={24} strokeWidth={2} />
        </button>
        <div className="cs-title">Test Instructions</div>
      </header>

      <div className="cs-body">
        {loading && (
          <>
            <div className="ct-skel ct-skel-shimmer" style={{ height: 150 }} />
            <div className="ct-skel ct-skel-shimmer" style={{ height: 88 }} />
            <div className="ct-skel ct-skel-shimmer" style={{ height: 120 }} />
          </>
        )}

        {!loading && error && (
          <div className="cs-banner bad" role="alert">
            <TriangleAlert size={18} />
            <div className="cs-banner-body">
              {error}
              <button type="button" className="cs-banner-retry" onClick={retry}>Try again</button>
            </div>
          </div>
        )}

        {!loading && !error && paper && (
          <>
            <section className="ti-card">
              <div className="ti-exam">{examName}</div>
              <div className="ti-exam-sub">
                {[sections.map(s => s.name).join(' · '), difficulty].filter(Boolean).join(' — ')}
              </div>
              <div className="ti-facts">
                <div className="ti-fact"><FileText size={20} strokeWidth={1.8} />{totalQ} Question{totalQ === 1 ? '' : 's'}</div>
                {minutes != null && <div className="ti-fact"><Clock size={20} strokeWidth={1.8} />{minutes} Minutes</div>}
                {typeof paper.total_marks === 'number' && (
                  <div className="ti-fact"><Target size={20} strokeWidth={1.8} />{num2(paper.total_marks)} Marks total</div>
                )}
              </div>
            </section>

            {sections.length > 1 && (
              <section>
                <div className="cs-label">Sections</div>
                <div className="ti-card ti-sections">
                  {sections.map(s => (
                    <div key={s.name} className="ti-section-row">
                      <span>{s.name}</span>
                      <span>{s.count} Q</span>
                    </div>
                  ))}
                </div>
              </section>
            )}

            <section>
              <div className="cs-label">Marking scheme</div>
              <div className="ti-marks">
                <div className="ti-mark good">
                  <div className="ti-mark-val">{correct ?? '—'}</div>
                  <div className="ti-mark-lab">Correct</div>
                </div>
                <div className="ti-mark bad">
                  <div className="ti-mark-val">{wrong ?? '—'}</div>
                  <div className="ti-mark-lab">Incorrect</div>
                </div>
                <div className="ti-mark zero">
                  <div className="ti-mark-val">0</div>
                  <div className="ti-mark-lab">Unattempted</div>
                </div>
              </div>
              {guess && <p className="ti-guess">{guess}</p>}
            </section>

            <section>
              <div className="cs-label">Before you start</div>
              <div className="ti-checks">
                <div className="ti-check"><Check size={18} strokeWidth={2.4} />Questions cannot be changed after submission</div>
                <div className="ti-check"><Check size={18} strokeWidth={2.4} />Timer starts immediately</div>
                <div className="ti-check"><Check size={18} strokeWidth={2.4} />Your answers are saved automatically</div>
                {/* Olympiad bank papers: the deferred outline says olympiad: true; a delivered paper carries difficulty 'Olympiad' on every question (utils/olympiad.js). */}
                {(paper.olympiad || questions.some(q => q.difficulty === 'Olympiad')) && (
                  <div className="ti-check"><Check size={18} strokeWidth={2.4} />Practice paper: written by AI and checked by a second AI. You can report a mistake after the test.</div>
                )}
              </div>
            </section>
          </>
        )}

        {!loading && !error && !paper && (
          <div className="cs-banner">
            <TriangleAlert size={18} />
            <div className="cs-banner-body">
              This test is not open any more.
              <button type="button" className="cs-banner-retry" onClick={() => navigate('/schedule')}>Create a new one</button>
            </div>
          </div>
        )}
      </div>

      {beginError && (
        <div className="cs-banner bad" role="alert" style={{ margin: '0 16px 8px' }}>
          <TriangleAlert size={18} />
          <div className="cs-banner-body">{beginError}</div>
        </div>
      )}
      <footer className="cs-foot">
        <button type="button" className="cs-btn cs-btn-primary" disabled={loading || beginning || !!error || !paper} onClick={begin}>
          Start Test
        </button>
      </footer>
    </div>
  );
}
