import { useState, useEffect, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { ChevronLeft, ChevronRight, Check, Info, X, WifiOff, TriangleAlert, CalendarClock } from 'lucide-react';
import { useAuth } from '../hooks/useAuth';
import { examAPI } from '../api';
import toast from 'react-hot-toast';
import { MULTI_LANGUAGE } from '../config';
import { EXAM_COLORS, TEST_MODE_CAP } from './shared';
import '../styles/screens-create.css';

// Create a test — design-system-v2 §3.
//
// Two controls from the mockup are deliberately not here, both for the same
// reason: the API ignores them, and a control that silently does nothing is
// worse than no control.
//
//  * Number of questions (20/30/40/50). POST /exams/schedule overwrites
//    num_questions with the server's own cap — see exams.js — so every paper
//    comes back the same size whatever is picked. The real size is stated in
//    the info panel instead, and the exact figure is shown on the instructions
//    screen once the paper exists.
//  * Choose subject. /schedule takes exam_category_id only; the generator
//    always produces every section of the exam. The subject row is rendered as
//    read-only chips naming what the paper will contain, not as a filter.
//
// Difficulty is real: it is a ScheduledExam ENUM and goes into the generation
// prompt. The mockup's "Moderate" is the enum's "Medium"; the label is the
// mockup's, the value is the column's.
const DIFFICULTIES = [
  { value: 'Easy', label: 'Easy' },
  { value: 'Medium', label: 'Moderate' },
  { value: 'Hard', label: 'Hard' },
  // Not in the mockup, but it is a working feature — the server reads the last
  // five attempts and picks a level. Dropping it to match a picture would be
  // deleting something that works.
  { value: 'AI-Based', label: 'Adaptive' },
];

const SUBJECT_COLOURS = [
  [/phys/i, 'var(--subj-physics)'],
  [/chem/i, 'var(--subj-chemistry)'],
  [/math|quant|aptitude|data interp/i, 'var(--subj-maths)'],
  [/bio|botany|zoo/i, 'var(--subj-biology)'],
];
const subjectColour = (name = '') => SUBJECT_COLOURS.find(([re]) => re.test(name))?.[1] || 'var(--ink-faint)';

// datetime-local wants local wall-clock time. toISOString() is UTC, so in IST
// the old "min" sat five and a half hours in the past and let you schedule a
// test for this morning.
const localMin = () => {
  const d = new Date(Date.now() + 60000);
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 16);
};

const initials = (name = '') => name.replace(/[^A-Za-z ]/g, '').trim().slice(0, 2).toUpperCase() || '?';

// EXAM_COLORS is the pre-redesign palette and half of it is yellow/teal, where
// white text is unreadable. Pick the badge's text colour from the fill instead
// of assuming white.
const onColour = (hex) => {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || '');
  if (!m) return '#FFFFFF';
  const [r, g, b] = [0, 2, 4].map(i => parseInt(m[1].slice(i, i + 2), 16) / 255)
    .map(c => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.32 ? '#0F172A' : '#FFFFFF';
};

function ScheduleForm() {
  const { user } = useAuth();
  const navigate = useNavigate();

  const [categories, setCategories] = useState(null);   // null = not loaded yet
  const [catError, setCatError] = useState(null);       // 'offline' | 'failed'
  const [examId, setExamId] = useState(() => user?.target_exams?.[0] || 'jee');
  const [difficulty, setDifficulty] = useState('Medium');
  const [lang, setLang] = useState('en');
  const [picker, setPicker] = useState(false);
  const [later, setLater] = useState(false);
  const [minAt, setMinAt] = useState('');
  const [scheduledAt, setScheduledAt] = useState('');
  const [scheduling, setScheduling] = useState(false);
  const [online, setOnline] = useState(() => navigator.onLine !== false);

  // Free of synchronous setState so the mount effect can call it directly; the
  // retry button resets the loading/error state itself first.
  const fetchCategories = () => examAPI.categories()
    .then(r => { setCategories(r.data.categories || []); setCatError(null); })
    .catch(() => { setCategories([]); setCatError(navigator.onLine === false ? 'offline' : 'failed'); });

  useEffect(() => { fetchCategories(); }, []);

  const retryCategories = () => { setCategories(null); setCatError(null); fetchCategories(); };

  useEffect(() => {
    const up = () => { setOnline(true); if (catError === 'offline') fetchCategories(); };
    const down = () => setOnline(false);
    window.addEventListener('online', up);
    window.addEventListener('offline', down);
    return () => { window.removeEventListener('online', up); window.removeEventListener('offline', down); };
  }, [catError]);

  // Derived, not synced through an effect: a stored target exam that the server
  // no longer offers falls back to the first row instead of rendering a blank
  // card, and nothing re-renders twice to get there.
  const exam = useMemo(() => {
    const list = categories || [];
    return list.find(e => e.id === examId) || list[0] || null;
  }, [categories, examId]);

  const testsLeft = user?.tests_remaining ?? 0;
  const loading = categories === null;
  const blocked = !online || loading || !exam || testsLeft <= 0;

  const toggleLater = () => {
    if (!later) setMinAt(localMin());
    setLater(v => !v);
  };

  const generate = () => {
    if (blocked) return;
    // The paper is created on the next screen, which owns the whole wait and
    // every one of its failure modes. Nothing is posted from here.
    navigate('/generating', {
      state: {
        examId: exam.id,
        examName: exam.name,
        difficulty,
        language: lang,
        sections: exam.sections || [],
        durationMinutes: exam.duration_minutes,
      },
    });
  };

  const scheduleLater = async () => {
    if (!exam) return;
    if (!scheduledAt) { toast.error('Pick a date and time'); return; }
    const when = new Date(scheduledAt);
    if (Number.isNaN(when.getTime()) || when.getTime() <= Date.now()) { toast.error('Pick a time in the future'); return; }
    setScheduling(true);
    try {
      await examAPI.schedule({
        exam_category_id: exam.id,
        difficulty,
        // Sent for completeness; the server sets the real size (see the note above).
        num_questions: TEST_MODE_CAP,
        language: lang,
        scheduled_at: when.toISOString(),
      });
      toast.success('Scheduled. We will remind you before it starts.');
      navigate('/dashboard');
    } catch (err) {
      toast.error(err.response?.data?.error || 'Could not schedule this test.');
    }
    setScheduling(false);
  };

  return (
    <div className="cs-screen">
      <header className="cs-head">
        {/* navigate(-1) leaves the app when this was the first screen in the
            history stack — a deep link, or a push notification. */}
        <button type="button" className="cs-back" aria-label="Go back" onClick={() => (window.history.state?.idx > 0 ? navigate(-1) : navigate('/dashboard', { replace: true }))}>
          <ChevronLeft size={24} strokeWidth={2} />
        </button>
        <div className="cs-title">Create a test</div>
      </header>

      <div className="cs-body">
        {!online && (
          <div className="cs-banner warn" role="status">
            <WifiOff size={18} />
            <div className="cs-banner-body">You are offline. A test can only be generated with a connection.</div>
          </div>
        )}

        {catError === 'failed' && (
          <div className="cs-banner bad" role="alert">
            <TriangleAlert size={18} />
            <div className="cs-banner-body">
              Could not load the exam list.
              <button type="button" className="cs-banner-retry" onClick={retryCategories}>Retry</button>
            </div>
          </div>
        )}

        {testsLeft <= 0 && (
          <div className="cs-banner warn" role="status">
            <TriangleAlert size={18} />
            <div className="cs-banner-body">
              No tests left on your plan.
              <button type="button" className="cs-banner-retry" onClick={() => navigate('/billing')}>See plans</button>
            </div>
          </div>
        )}

        {/* ── Exam ─────────────────────────────────────────────────────────── */}
        <section>
          <div className="cs-label">Exam</div>
          {loading ? (
            <div className="ct-skel ct-skel-shimmer" />
          ) : !exam ? (
            <div className="cs-banner">
              <Info size={18} />
              <div className="cs-banner-body">No exams are available right now.</div>
            </div>
          ) : (
            <button type="button" className="ct-exam" onClick={() => setPicker(true)}>
              <span className="ct-exam-badge" style={{ background: EXAM_COLORS[exam.id] || '#64748B', color: onColour(EXAM_COLORS[exam.id]) }}>
                {initials(exam.name)}
              </span>
              <span className="ct-exam-main">
                <span className="ct-exam-name">{exam.name}</span>
                <span className="ct-exam-sub">{(exam.sections || []).length} sections · {exam.duration_minutes} min full paper</span>
              </span>
              <ChevronRight size={20} className="ct-exam-chev" />
            </button>
          )}
        </section>

        {/* ── Sections (read-only — see the note at the top of this file) ───── */}
        {exam?.sections?.length > 0 && (
          <section>
            <div className="cs-label">Sections in this paper</div>
            <div className="ct-chips">
              {exam.sections.map(s => (
                <span key={s.name} className="ct-chip">
                  <span className="ct-chip-dot" style={{ background: subjectColour(s.name) }} />
                  {s.name}
                </span>
              ))}
            </div>
          </section>
        )}

        {/* ── Difficulty ───────────────────────────────────────────────────── */}
        <section>
          <div className="cs-label">Difficulty</div>
          <div className="ct-pills">
            {DIFFICULTIES.map(d => (
              <button
                key={d.value}
                type="button"
                className="ct-pill"
                aria-pressed={difficulty === d.value}
                onClick={() => setDifficulty(d.value)}
              >
                {d.label}
              </button>
            ))}
          </div>
          {difficulty === 'AI-Based' && (
            <div className="cs-label" style={{ marginTop: 'var(--s2)', marginBottom: 0, color: 'var(--ink-3)', fontWeight: 'var(--w-reg)' }}>
              Picked from your last five attempts in this exam.
            </div>
          )}
        </section>

        {MULTI_LANGUAGE && (
          <section>
            <div className="cs-label">Language</div>
            <div className="ct-pills">
              {[{ value: 'en', label: 'English' }, { value: 'hi', label: 'Hindi + English' }].map(l => (
                <button key={l.value} type="button" className="ct-pill" aria-pressed={lang === l.value} onClick={() => setLang(l.value)}>
                  {l.label}
                </button>
              ))}
            </div>
          </section>
        )}

        {/* ── Info panel ───────────────────────────────────────────────────── */}
        <div className="ct-info">
          <Info size={18} />
          <div>
            <div className="ct-info-title">AI-generated</div>
            <p>Fresh questions based on your selected exam &amp; difficulty.</p>
            <p>
              Every paper is {TEST_MODE_CAP} questions right now, drawn from the full syllabus for this exam.
              You will see the exact paper before the timer starts.
            </p>
            <p>Estimated generation: ~30 sec</p>
          </div>
        </div>

        {later && (
          <section className="ct-when">
            <div className="cs-label">Start at</div>
            <input
              type="datetime-local"
              value={scheduledAt}
              min={minAt}
              onChange={e => setScheduledAt(e.target.value)}
            />
            <button type="button" className="cs-btn cs-btn-ghost" disabled={scheduling || !online} onClick={scheduleLater}>
              <CalendarClock size={18} />
              {scheduling ? 'Scheduling…' : 'Schedule it'}
            </button>
          </section>
        )}
      </div>

      <footer className="cs-foot">
        <button type="button" className="cs-btn cs-btn-primary" disabled={blocked} onClick={generate}>
          Generate Test <ChevronRight size={18} />
        </button>
        <button type="button" className="cs-textbtn" onClick={toggleLater}>
          {later ? 'Cancel scheduling' : 'Schedule for later instead'}
        </button>
      </footer>

      {picker && (
        <div className="ct-sheet-scrim" role="dialog" aria-modal="true" aria-label="Choose an exam" onClick={() => setPicker(false)}>
          <div className="ct-sheet" onClick={e => e.stopPropagation()}>
            <div className="ct-sheet-head">
              <div className="ct-sheet-title">Choose an exam</div>
              <button type="button" className="ct-sheet-close" aria-label="Close" onClick={() => setPicker(false)}>
                <X size={22} />
              </button>
            </div>
            <div className="ct-sheet-list">
              {(categories || []).map(e => (
                <button
                  key={e.id}
                  type="button"
                  className="ct-sheet-row"
                  aria-current={e.id === exam?.id ? 'true' : undefined}
                  onClick={() => { setExamId(e.id); setPicker(false); }}
                >
                  <span className="ct-exam-badge" style={{ background: EXAM_COLORS[e.id] || '#64748B', color: onColour(EXAM_COLORS[e.id]) }}>{initials(e.name)}</span>
                  <span className="ct-exam-main">
                    <span className="ct-exam-name">{e.name}</span>
                    <span className="ct-exam-sub">{(e.sections || []).map(s => s.name).join(' · ')}</span>
                  </span>
                  {e.id === exam?.id && <Check size={20} className="ct-sheet-tick" />}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// A paper in progress lives in localStorage (pp_active_exam), and starting another
// overwrites it: the first attempt's local answers and the Resume card are gone, with
// the credit already spent. Home hides its start button during a live test, but this
// screen is one tap from the sidebar, the roadmap, the rankings, results and more, so
// the guard belongs here — in front of the form, not on each way in.
const hasLiveSession = () => {
  try {
    const v = JSON.parse(localStorage.getItem('pp_active_exam') || 'null');
    return !!(v && v.attemptId && v.examData);
  } catch { return false; }
};

export default function ScheduleExam() {
  const navigate = useNavigate();
  if (!hasLiveSession()) return <ScheduleForm />;
  return (
    <div className="cs-screen">
      <div style={{ padding: 'calc(env(safe-area-inset-top) + 24px) 16px 16px' }}>
        <div style={{ background: 'var(--card)', border: '1px solid var(--line)', borderRadius: 'var(--rad-lg)', padding: 16 }}>
          <div style={{ fontSize: 'var(--f-h2)', fontWeight: 700, color: 'var(--ink)' }}>You have a test in progress</div>
          <div style={{ marginTop: 6, fontSize: 'var(--f-sub)', color: 'var(--ink-3)', lineHeight: 1.5 }}>
            Starting another paper would replace it and your answers so far would be lost.
            Finish or submit it first.
          </div>
          <button
            type="button"
            onClick={() => navigate('/exam')}
            style={{ marginTop: 14, width: '100%', minHeight: 48, border: 'none', borderRadius: 'var(--rad)', background: 'var(--blue)', color: 'var(--blue-ink)', font: 'inherit', fontWeight: 600, cursor: 'pointer' }}
          >
            Resume test
          </button>
        </div>
      </div>
    </div>
  );
}
