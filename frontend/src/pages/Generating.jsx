import { useState, useEffect, useRef, useCallback } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { Check, TriangleAlert, Ban, Clock, WifiOff, MailWarning, RefreshCw } from 'lucide-react';
import { useAuth } from '../hooks/useAuth';
import { examAPI, authAPI } from '../api';
import toast from 'react-hot-toast';
import { BILLING_VISIBLE } from '../config';
import '../styles/screens-create.css';

// Generating — design-system-v2 §4. The ~30s the paper is actually being built.
//
// ── Why the checklist does not tick itself ───────────────────────────────────
// POST /exams/:id/start is one request. It opens, the server runs several AI
// calls, and it returns with the finished paper. There is no progress stream,
// no polling endpoint (GET /exams/scheduled filters to pending|active, so the
// 'generating' status is not even visible there), and no per-step callback.
//
// So the only two moments this screen can honestly know about are:
//   1. the ScheduledExam row was created   — POST /exams/schedule returned 201
//   2. the paper exists                    — POST /exams/:id/start returned 200
//
// The checklist is therefore a list of WHAT THE SERVER IS DOING, not a progress
// bar. Step 1 ticks when it really has happened. Steps 2-5 are shown as a group
// that is in progress together, and they all tick at once when the paper
// arrives — because that is the only point at which any of them is known to be
// finished. Nothing is driven by a timer. The ring and the elapsed counter are
// the only moving parts, and the counter is real wall-clock time.
//
// If /start ever grows a progress channel (an SSE stream, or a status endpoint
// that exposes 'generating' with a section count), STEPS can be driven from it
// one by one and the rest of this screen does not change.
const STEPS = [
  'Exam pattern selected',
  'Difficulty calibrated',
  'Generating questions',
  'Checking question quality',
  'Preparing answer key',
];

// An olympiad paper is assembled from the stored question bank with no AI call, so its list
// must not say "Generating questions" or "Difficulty calibrated". It names what really happens.
const BANK_STEPS = [
  'Exam pattern selected',
  'Class and level set',
  'Picking questions from the bank',
  'Checking the paper is complete',
  'Preparing answer key',
];

const fmt = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

// "in 4 hours", "tomorrow at 6:00 am" — for a 429's retry_at.
const whenAgain = (iso) => {
  const t = new Date(iso).getTime();
  if (!iso || Number.isNaN(t)) return null;
  const mins = Math.round((t - Date.now()) / 60000);
  if (mins <= 1) return 'in a minute';
  if (mins < 60) return `in ${mins} minutes`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `in ${hrs} hour${hrs > 1 ? 's' : ''}`;
  return `on ${new Date(t).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}`;
};

// Each failure gets its own screen. The server's own `error` string is used as
// the message wherever it sends one — it knows the cap, the ceiling and the
// plan; this file does not.
function classify(err) {
  if (!navigator.onLine || err?.code === 'ERR_NETWORK') {
    return { kind: 'offline', tone: 'warn', title: 'You are offline', message: 'Reconnect and try again — nothing has been charged.', retry: true };
  }
  if (err?.code === 'ECONNABORTED') {
    return {
      kind: 'timeout', tone: 'warn', title: 'This is taking too long',
      // /start is idempotent: it reuses an existing paper and an existing
      // in-progress attempt rather than making a second one. So retrying after
      // a timeout is safe and usually returns at once.
      message: 'The request timed out, but the paper may still be finishing on our side. Trying again will pick it up rather than start over, and you are never charged twice for one test. If it says the test is still being prepared, wait a minute and try again.',
      retry: true,
    };
  }

  const res = err?.response;
  const data = res?.data || {};
  const server = typeof data.error === 'string' ? data.error : null;
  const reason = data.reason;

  if (res?.status === 402 || reason === 'no_tests_remaining') {
    return { kind: 'plan', tone: 'warn', title: 'No tests left', message: server || 'You have used every test on your plan.', ...(!BILLING_VISIBLE ? {} : { action: { label: 'See plans', to: '/billing' } }) };
  }
  if (res?.status === 403 && reason === 'free_tests_expired') {
    return { kind: 'plan', tone: 'warn', title: 'Your free tests expired', message: !BILLING_VISIBLE ? 'Your free tests have expired.' : (server || 'Your free tests expired. Pick a pack to continue.'), ...(!BILLING_VISIBLE ? {} : { action: { label: 'See plans', to: '/billing' } }) };
  }
  if (res?.status === 403 && reason === 'pack_expired') {
    return { kind: 'plan', tone: 'warn', title: 'Your pack has expired', message: !BILLING_VISIBLE ? 'Your pack has expired, so its remaining tests ended.' : (server || 'Your pack has expired, so its remaining tests ended. Pick a pack to continue.'), ...(!BILLING_VISIBLE ? {} : { action: { label: 'See plans', to: '/billing' } }) };
  }
  if (res?.status === 403 && reason === 'plan_required') {
    // A free account asked for Medium / Hard / Adaptive (an old scheduled paper, or a hand-made request). Nothing was charged.
    return { kind: 'plan', tone: 'warn', title: 'This level needs a package', message: !BILLING_VISIBLE ? 'Free accounts can take Easy papers. Schedule an Easy paper to continue.' : (server || 'Free accounts can take Easy papers. Pick a pack to unlock Medium, Hard and Adaptive.'), ...(!BILLING_VISIBLE ? { action: { label: 'Choose another paper', to: '/schedule' } } : { action: { label: 'See plans', to: '/billing' } }) };
  }
  if (res?.status === 403 && reason === 'email_unverified') {
    return { kind: 'unverified', tone: 'warn', title: 'Verify your email first', message: server || 'Confirm your email address before generating a test.', action: { label: 'Enter verification code', to: '/verify-email?back=/schedule' } };
  }
  if (res?.status === 403) {
    // The other 403 left is a legacy allow-list message; the daily quota replaced test_mode.
    return { kind: 'forbidden', tone: 'warn', title: 'Not available on your account', message: server || 'Test generation is not enabled for this account yet.' };
  }
  if (res?.status === 409 && reason === 'already_starting') {
    // The first request for this paper is still running on the server (a retry after a timeout, or a second tap).
    // The server refuses to build and charge a second one; the paper arrives when the first finishes.
    return { kind: 'busy', tone: 'warn', title: 'Your test is still being prepared', message: server || 'This paper is still being built. Wait a minute, then try again. You will not be charged twice.', retry: true };
  }
  if (res?.status === 409 && reason === 'bank_not_ready') {
    // Not an outage and not the student's doing: this class and level has no paper yet. No date is promised.
    return { kind: 'bank', tone: 'warn', title: 'This paper is not available yet', message: server || 'Papers for this class are being prepared. Not available yet.', action: { label: 'Choose another paper', to: '/schedule' } };
  }
  if (res?.status === 429) {
    const again = whenAgain(data.retry_at);
    return {
      kind: 'cap', tone: 'warn', title: 'Too many requests',
      message: server || 'Please wait a moment, then try again.',
      meta: again ? `You can try again ${again}.` : null,
      retry: true,
    };
  }
  if (res?.status === 503) {
    return {
      kind: 'ceiling', tone: 'warn', title: 'Generation is paused',
      message: server || 'We have hit our capacity limit for now. Nothing has been charged.',
      retry: true,
    };
  }
  if (res?.status === 400 || res?.status === 404) {
    return { kind: 'bad', tone: 'bad', title: 'Could not start this test', message: server || 'This test is no longer available.' };
  }
  return { kind: 'failed', tone: 'bad', title: 'Could not create your test', message: server || 'Something went wrong on our side. Nothing has been charged.', retry: true };
}

// So a reload on the instructions screen can pick the paper back up instead of
// stranding an attempt that has already been paid for.
export const PENDING_KEY = 'pp_pending_start';

export default function Generating() {
  const navigate = useNavigate();
  const { state } = useLocation();
  const { user, refreshUser } = useAuth();

  // 'scheduling' → 'generating' → 'done' | 'error'
  const [phase, setPhase] = useState('scheduling');
  const [error, setError] = useState(null);
  const [elapsed, setElapsed] = useState(0);
  const [resending, setResending] = useState(false);
  // Mirrors scheduledId.current for rendering — the ref is what the retry path
  // reads, and a ref must not be read during render.
  const [scheduled, setScheduled] = useState(false);

  // The ScheduledExam, once it exists. A retry after a failed /start must not
  // post /schedule again — that would file a second row and pay for a second
  // paper.
  const scheduledId = useRef(null);
  const running = useRef(false);

  const run = useCallback(async () => {
    if (running.current) return;
    running.current = true;
    setError(null);
    setElapsed(0);

    try {
      if (!scheduledId.current) {
        setPhase('scheduling');
        const res = await examAPI.schedule({
          exam_category_id: state.examId,
          difficulty: state.difficulty || 'Medium',
          num_questions: 0,            // the server sets the real size
          language: state.language || 'en',
          scheduled_at: new Date().toISOString(),
          // School Olympiad only; absent for every other exam.
          ...(state.class_level ? { class_level: state.class_level, paper_variant: state.paper_variant } : {}),
        });
        scheduledId.current = res.data.scheduled_exam.id;
        setScheduled(true);
        try { sessionStorage.setItem(PENDING_KEY, JSON.stringify({ id: scheduledId.current, examName: state.examName, difficulty: state.difficultyLabel || state.difficulty })); } catch { /* private mode */ }
      }

      setPhase('generating');
      const started = await examAPI.start(scheduledId.current, { defer: true });
      await refreshUser().catch(() => {});
      setPhase('done');

      // A beat on the completed list, so the five ticks are seen rather than
      // flashing past. This is the only deliberate delay on the screen.
      setTimeout(() => {
        navigate('/test-instructions', {
          replace: true,
          state: { start: started.data, examName: state.examName, difficulty: state.difficultyLabel || state.difficulty },
        });
      }, 500);
    } catch (err) {
      const e = classify(err);
      if (e.kind === 'bank') {
        // The scheduled row is useless now and would sit on Home as a paper that cannot start.
        if (scheduledId.current) examAPI.deleteScheduled(scheduledId.current).catch(() => {});
        scheduledId.current = null;
        setScheduled(false);
        try { sessionStorage.removeItem(PENDING_KEY); } catch { /* private mode */ }
      }
      setError(e);
      setPhase('error');
    } finally {
      running.current = false;
    }
  }, [state, navigate, refreshUser]);

  // No config means this screen was opened directly. Send them to pick one.
  useEffect(() => {
    if (!state?.examId) navigate('/schedule', { replace: true });
  }, [state, navigate]);

  // Fired once. StrictMode mounts effects twice in dev and this one spends a
  // test credit, so the guard is not optional.
  const kicked = useRef(false);
  useEffect(() => {
    if (!state?.examId || kicked.current) return;
    kicked.current = true;
    run();
  }, [state, run]);

  // Real wall-clock time, the one honest number on the screen.
  useEffect(() => {
    if (phase === 'error' || phase === 'done') return;
    const t = setInterval(() => setElapsed(e => e + 1), 1000);
    return () => clearInterval(t);
  }, [phase]);

  const resendVerification = async () => {
    // There is no standalone verify route to send them to — OTPVerify only
    // exists inside the register flow — so the useful action here is to send
    // the code again and say where it went.
    if (!user?.email) { toast.error('Sign in again to resend the code.'); return; }
    setResending(true);
    try {
      await authAPI.resendOTP({ email: user.email });
      toast.success('Verification email sent. Check your inbox.');
    } catch (e) {
      toast.error(e.response?.data?.error || 'Could not send the email.');
    }
    setResending(false);
  };

  if (!state?.examId) return null;
  const bank = !!state.class_level;

  // What each row looks like right now. 'running' is a group state, not a
  // claim that an individual step is underway — see the note at the top.
  const stepState = (i) => {
    if (phase === 'done') return 'done';
    if (phase === 'error') return i === 0 && scheduled ? 'done' : 'pending';
    if (phase === 'scheduling') return i === 0 ? 'running' : 'pending';
    return i === 0 ? 'done' : 'running';
  };

  const FailIcon = error?.kind === 'offline' ? WifiOff
    : error?.kind === 'cap' ? Clock
    : error?.kind === 'unverified' ? MailWarning
    : error?.kind === 'plan' || error?.kind === 'forbidden' ? Ban
    : TriangleAlert;

  return (
    <div className="gen">
      <div className="gen-centre">
        {phase === 'error' ? (
          <div className="gen-fail" role="alert">
            <div className={`gen-fail-icon ${error.tone}`}><FailIcon size={26} /></div>
            <div className="gen-fail-title">{error.title}</div>
            <div className="gen-fail-msg">{error.message}</div>
            {error.meta && <div className="gen-fail-meta">{error.meta}</div>}

            <div className="gen-actions">
              {error.retry && (
                <button type="button" className="cs-btn cs-btn-primary" onClick={run}>
                  <RefreshCw size={18} /> Try again
                </button>
              )}
              {error.action && (
                <button type="button" className="cs-btn cs-btn-primary" onClick={() => navigate(error.action.to)}>
                  {error.action.label}
                </button>
              )}
              {error.resend && (
                <button type="button" className="cs-btn cs-btn-primary" disabled={resending} onClick={resendVerification}>
                  {resending ? 'Sending…' : 'Resend verification email'}
                </button>
              )}
              <button type="button" className="cs-btn cs-btn-ghost" onClick={() => navigate('/dashboard', { replace: true })}>
                Back to home
              </button>
            </div>
          </div>
        ) : (
          <>
            <div className="gen-top">
              <svg className={`gen-ring${phase === 'done' ? ' done' : ''}`} viewBox="0 0 100 100" aria-hidden="true">
                <circle className="track" cx="50" cy="50" r="38" />
                <circle className="arc" cx="50" cy="50" r="38" />
              </svg>
              {/* The live region is the title and sub-line only — it changes
                  twice in the whole flow. The counter below ticks every second
                  and is kept out of it. */}
              <div role="status">
                <div className="gen-title">{phase === 'done' ? 'Your test is ready' : 'Creating your test'}</div>
                <div className="gen-sub">
                  {phase === 'done' ? state.examName : bank ? `Putting together your ${state.examName || ''} paper`.trim() : `Building a fresh ${state.examName || ''} paper`.trim()}
                </div>
              </div>
              <div className="gen-elapsed" aria-hidden="true">{fmt(elapsed)} elapsed</div>
            </div>

            <div>
              {/* Deliberately "What's happening" and not "Progress". These rows
                  describe the work; they are not a measurement of it. */}
              <div className="gen-list-label">What&apos;s happening</div>
              <div className="gen-list">
                {(bank ? BANK_STEPS : STEPS).map((label, i) => {
                  const st = stepState(i);
                  return (
                    <div key={label} className={`gen-step ${st}`}>
                      <span className="gen-step-mark">{st === 'done' && <Check size={14} strokeWidth={3} />}</span>
                      <span>{label}</span>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="gen-note">
              {bank
                ? (elapsed >= 45
                  ? 'Taking longer than usual, most likely a slow connection. Please keep this screen open.'
                  : 'This usually takes a few seconds.')
                : (elapsed >= 45
                  ? 'Taking longer than usual. The paper is still being written — leaving this screen will not cancel it. A full-length paper can take several minutes.'
                  : 'A short paper takes about 30 seconds; a full-length one can take a few minutes.')}
            </div>

            {/* The mockup's line is "We'll notify you when it's ready."
                Nothing sends that notification — notify() only fires for an
                exam scheduled in the future, never when generation finishes.
                What is true is that the paper survives you leaving, because
                the server finishes the request regardless and /start is
                idempotent afterwards. */}
            <div className="gen-panel">
              {bank
                ? 'Your paper is picked from our stored questions, not written fresh. If this screen closes, open Scheduled on your home screen to carry on.'
                : 'You can leave this screen — the paper keeps building. It will be waiting under Scheduled on your home screen.'}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
