import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';
import { examAPI, userAPI } from '../api';
import toast from 'react-hot-toast';
import { Bell, ChevronRight, MessageCircle, Sparkles } from 'lucide-react';
import { EXAM_LABELS, openExamState, bandColor } from './shared';

// Home. Rebuilt mobile-first per docs/app-redesign.md §4.1.
//
// What used to be here: a four-up stat grid, a trend chart, two side-by-side
// cards and a ten-row attempt list with a button on every row. That is a
// reporting screen — it tells a student what they have already done. A phone
// home screen should answer one question: what do I do next.

const ACTIVE_EXAM = 'pp_active_exam';
const readActiveExam = () => {
  try { return JSON.parse(localStorage.getItem(ACTIVE_EXAM) || 'null'); } catch { return null; }
};

// "2 hours ago", "in 3 days" — without pulling in a date library.
const relative = (iso) => {
  if (!iso) return '';
  const diff = new Date(iso).getTime() - Date.now();
  const abs = Math.abs(diff);
  const mins = Math.round(abs / 60000);
  const pick = () => {
    if (mins < 1) return 'just now';
    if (mins < 60) return `${mins} min`;
    const hrs = Math.round(mins / 60);
    if (hrs < 24) return `${hrs} hour${hrs > 1 ? 's' : ''}`;
    const days = Math.round(hrs / 24);
    if (days < 30) return `${days} day${days > 1 ? 's' : ''}`;
    return new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
  };
  const v = pick();
  if (v === 'just now' || /^\d+ \w+ \w+$/.test(v)) return v;
  return diff > 0 ? `in ${v}` : `${v} ago`;
};

function ResumeCard({ session, onResume }) {
  const total = (session.examData?.sections || []).reduce((n, s) => n + (s.questions?.length || 0), 0);
  const answered = Object.keys(session.answers || {}).length;
  const msLeft = (session.deadline || 0) - Date.now();
  const timeUp = msLeft <= 0;
  const mins = Math.max(0, Math.round(msLeft / 60000));

  return (
    <button type="button" className="home-resume" onClick={onResume}>
      <div className="home-resume-rail" aria-hidden="true" />
      <div className="home-resume-body">
        <div className="home-resume-label">{timeUp ? 'Time is up' : 'Test in progress'}</div>
        <div className="home-resume-title">{session.examData?.exam_title || 'Your test'}</div>
        <div className="home-resume-meta">
          {answered}/{total} answered{timeUp ? '' : ` · ${mins} min left`}
        </div>
      </div>
      <span className="home-resume-cta">{timeUp ? 'Submit' : 'Resume'}</span>
    </button>
  );
}

export default function Dashboard() {
  const { user, refreshUser } = useAuth();
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [loadError, setLoadError] = useState(false);
  const [starting, setStarting] = useState(null);
  const [active, setActive] = useState(readActiveExam);

  const load = () => {
    setLoadError(false);
    userAPI.dashboard()
      .then(r => setData(r.data))
      // This used to be `.catch(() => {})`, so an offline student was shown
      // "0 tests taken, 0% average" as though it were a fact about them.
      .catch(() => setLoadError(true));
  };

  useEffect(() => {
    load();
    setActive(readActiveExam());
    // A phone backgrounds the app constantly. Refetching on resume is what a
    // native app does instead of a polling interval, and it is what makes the
    // resume card correct after the student comes back from WhatsApp.
    const onVisible = () => { if (document.visibilityState === 'visible') { load(); setActive(readActiveExam()); } };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, []);

  const startScheduled = async (id) => {
    if (starting) return;
    setStarting(id);
    const toastId = toast.loading('Opening your test...');
    try {
      const res = await examAPI.start(id);
      await refreshUser();
      toast.dismiss(toastId);
      navigate('/exam', { state: openExamState(res.data) });
    } catch (err) {
      toast.dismiss(toastId);
      toast.error(err.response?.data?.error || 'Could not start this test.');
      setStarting(null);
    }
  };

  const firstName = user?.name?.split(' ')[0] || 'there';
  const pending = (data?.scheduled_exams || []).filter(s => s.status === 'pending' || s.status === 'active');
  const last = (data?.recent_attempts || [])[0];
  const testsLeft = user?.tests_remaining ?? 0;

  return (
    <div className="home">
      <header className="home-header">
        <div className="home-greeting">Hi, {firstName}</div>
        <button
          type="button"
          className="home-bell"
          aria-label={data?.unread_notifications ? `Notifications, ${data.unread_notifications} unread` : 'Notifications'}
          onClick={() => navigate('/notifications')}
        >
          <Bell size={22} strokeWidth={1.8} />
          {data?.unread_notifications > 0 && <span className="home-bell-dot" aria-hidden="true" />}
        </button>
      </header>

      <div className="home-body">
        {loadError && (
          <div className="home-offline" role="status">
            Couldn&apos;t load your latest activity.
            <button type="button" onClick={load}>Retry</button>
          </div>
        )}

        {/* The single most valuable thing on this screen, and it did not exist:
            a student who backgrounded a test had no route back into it. */}
        {active?.attemptId && (
          <ResumeCard
            session={active}
            // No router state on purpose. ExamRoom falls back to its own stored
            // copy, which is fresher than anything reconstructed here.
            onResume={() => navigate('/exam')}
          />
        )}

        <section className="home-start">
          <div className="home-start-text">
            <div className="home-start-title">Start a mock test</div>
            <div className="home-start-sub">
              {testsLeft > 0
                ? `${testsLeft} test${testsLeft === 1 ? '' : 's'} left`
                : 'No tests left today'}
            </div>
          </div>
          <button
            type="button"
            className="btn btn-primary home-start-btn"
            disabled={testsLeft <= 0}
            onClick={() => navigate('/schedule')}
          >
            Start
          </button>
        </section>

        {pending.length > 0 && (
          <section className="home-section">
            <h2 className="home-section-title">Scheduled</h2>
            {pending.slice(0, 2).map(s => (
              <div key={s.id} className="home-row">
                <div className="home-row-main">
                  <div className="home-row-title">{EXAM_LABELS[s.exam_category_id] || s.exam_category_id}</div>
                  <div className="home-row-sub">{relative(s.scheduled_at)} · {s.difficulty}</div>
                </div>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={starting === s.id}
                  onClick={() => startScheduled(s.id)}
                >
                  {starting === s.id ? '…' : 'Start'}
                </button>
              </div>
            ))}
            {pending.length > 2 && (
              <button type="button" className="home-more" onClick={() => navigate('/my-tests')}>
                See all {pending.length} <ChevronRight size={16} />
              </button>
            )}
          </section>
        )}

        {last && (
          <section className="home-section">
            <h2 className="home-section-title">Last result</h2>
            <button type="button" className="home-result" onClick={() => navigate(`/results/${last.id}`)}>
              <div className="home-result-top">
                <div className="home-result-name">{last.exam_name}</div>
                <div className="home-result-pct" style={{ color: bandColor(last.percentage) }}>
                  {last.percentage}%
                </div>
              </div>
              <div className="home-result-bar" aria-hidden="true">
                <span style={{ flex: last.correct_count || 0, background: 'var(--green)' }} />
                <span style={{ flex: last.wrong_count || 0, background: 'var(--red)' }} />
                <span style={{
                  flex: Math.max(0, (last.total_questions || 0) - (last.correct_count || 0) - (last.wrong_count || 0)),
                  background: 'var(--muted-dim)',
                }} />
              </div>
              <div className="home-result-meta">
                {last.correct_count} correct · {last.wrong_count} wrong · {relative(last.submitted_at)}
              </div>
            </button>
            <button type="button" className="home-more" onClick={() => navigate('/my-tests')}>
              All tests <ChevronRight size={16} />
            </button>
          </section>
        )}

        {!last && !loadError && data && (
          <section className="home-section">
            <div className="home-empty">
              <div className="home-empty-title">No tests yet</div>
              <div className="home-empty-sub">Your first paper takes about 30 seconds to generate.</div>
            </div>
          </section>
        )}

        <section className="home-section">
          <button type="button" className="home-row home-row-tap" onClick={() => navigate('/ai-tutor')}>
            <Sparkles size={20} strokeWidth={1.8} className="home-row-icon" />
            <div className="home-row-main"><div className="home-row-title">Ask the AI tutor</div></div>
            <ChevronRight size={18} className="home-row-chev" />
          </button>
          <button type="button" className="home-row home-row-tap" onClick={() => navigate('/forum')}>
            <MessageCircle size={20} strokeWidth={1.8} className="home-row-icon" />
            <div className="home-row-main"><div className="home-row-title">Community</div></div>
            <ChevronRight size={18} className="home-row-chev" />
          </button>
        </section>
      </div>
    </div>
  );
}
