import { useState, useEffect, useCallback, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bell, ChevronRight, ArrowRight, ArrowUp, ArrowDown, Minus, Plus, WifiOff, CircleAlert, RefreshCw, LoaderCircle, ClipboardList, Sparkles, BookOpen, MessagesSquare, Trophy, UsersRound, Milestone } from 'lucide-react';
import useRankSummary from '../hooks/useRankSummary';
import toast from 'react-hot-toast';
import { useAuth } from '../hooks/useAuth';
import { examAPI, userAPI } from '../api';
import { EXAM_LABELS, openExamState } from './shared';
import '../styles/screens-home.css';

// Home (design-system-v2 section 2). Every element is bound to a field the
// dashboard endpoint actually returns; what the mockup shows but the backend
// cannot produce (weekly goal, per-subject scores, streak) is left out.

const ACTIVE_EXAM = 'pp_active_exam';
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

const readActiveExam = () => {
  try { return JSON.parse(localStorage.getItem(ACTIVE_EXAM) || 'null'); } catch { return null; }
};

const greeting = () => { const h = new Date().getHours(); return h < 12 ? 'Good morning,' : h < 17 ? 'Good afternoon,' : 'Good evening,'; };
const examLabel = (id) => EXAM_LABELS[id] || (id ? String(id).toUpperCase() : 'Exam');
const pct = (n) => Math.round(Number(n) || 0);

// "in 3 days", "2 hours ago" without a date library.
const relative = (iso) => {
  if (!iso) return '';
  const diff = new Date(iso).getTime() - Date.now();
  const mins = Math.round(Math.abs(diff) / 60000);
  let v;
  if (mins < 1) return 'now';
  if (mins < 60) v = `${mins} min`;
  else if (mins < 60 * 24) { const h = Math.round(mins / 60); v = `${h} hour${h > 1 ? 's' : ''}`; }
  else if (mins < 60 * 24 * 30) { const d = Math.round(mins / 1440); v = `${d} day${d > 1 ? 's' : ''}`; }
  else return new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
  return diff > 0 ? `in ${v}` : `${v} ago`;
};

const useOnline = () => {
  const [online, setOnline] = useState(() => (typeof navigator === 'undefined' ? true : navigator.onLine));
  useEffect(() => {
    const on = () => setOnline(true), off = () => setOnline(false);
    window.addEventListener('online', on); window.addEventListener('offline', off);
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off); };
  }, []);
  return online;
};

// This week = the last 7 days, taken from recent_attempts (the endpoint returns
// at most 10). If all 10 fall inside the window the true count may be higher,
// so it is shown as "10+" rather than as a number we cannot vouch for.
// The score is the average of the attempts' score percentages — the same number
// the result screen, the rankings and the leaderboard use. This used to show
// correct-of-attempted and call it "accuracy", so the same test read 100% here
// and 89% everywhere else, on one screen.
function weekStats(attempts) {
  const since = Date.now() - WEEK_MS;
  const wk = attempts.filter(a => a.submitted_at && new Date(a.submitted_at).getTime() >= since);
  return {
    count: wk.length,
    capped: attempts.length >= 10 && wk.length >= 10,
    score: wk.length ? Math.round(wk.reduce((n, a) => n + (Number(a.percentage) || 0), 0) / wk.length) : null,
  };
}

// One row per exam. The delta is latest vs the previous attempt of the SAME
// exam, in percentage points; with only one attempt there is nothing to compare
// and no delta is returned. recent_attempts arrives newest first.
function perExam(attempts) {
  const rows = new Map();
  for (const a of attempts) {
    const r = rows.get(a.exam_category_id);
    if (!r) rows.set(a.exam_category_id, { id: a.exam_category_id, latest: a, prev: null });
    else if (!r.prev) r.prev = a;
  }
  return [...rows.values()].map(r => ({
    ...r,
    delta: r.prev ? pct(r.latest.percentage) - pct(r.prev.percentage) : null,
  }));
}

function Skeleton({ w = '100%', h = 16, r }) {
  return <span className="ui-sk" style={{ width: w, height: h, ...(r ? { borderRadius: r } : null) }} aria-hidden="true" />;
}

function HomeSkeleton() {
  return (
    <div className="hm-stack" role="status" aria-label="Loading your dashboard">
      <div className="ui-card hm-sk-card">
        <Skeleton w="40%" h={20} />
        <div className="hm-stats" style={{ marginTop: 0 }}>
          <Skeleton h={76} r="12px" /><Skeleton h={76} r="12px" />
        </div>
      </div>
      <div className="ui-card hm-sk-card">
        <Skeleton w="55%" h={20} />
        {[0, 1, 2].map(i => (
          <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <Skeleton w={28} h={28} r="999px" /><Skeleton w="50%" h={16} /><span style={{ flex: 1 }} /><Skeleton w={40} h={16} />
          </div>
        ))}
      </div>
    </div>
  );
}

function StatePanel({ offline, onRetry, title, sub }) {
  const Icon = offline ? WifiOff : CircleAlert;
  return (
    <div className="ui-card">
      <div className="ui-state" role="alert">
        <div className="ui-state-icon warn"><Icon size={24} strokeWidth={1.8} /></div>
        <div className="ui-state-title">{title || (offline ? "You're offline" : "Couldn't load this")}</div>
        <div className="ui-state-sub">{sub || (offline ? 'Connect to the internet to see your progress.' : 'Something went wrong on our side. Please try again.')}</div>
        <button type="button" className="ui-btn" onClick={onRetry}><RefreshCw size={18} /> Retry</button>
      </div>
    </div>
  );
}

function ResumeCard({ session, now, onResume }) {
  const total = (session.examData?.sections || []).reduce((n, s) => n + (s.questions?.length || 0), 0);
  const msLeft = (session.deadline || 0) - now;
  const timeUp = msLeft <= 0;
  const mins = Math.max(1, Math.ceil(msLeft / 60000));
  const sections = (session.examData?.sections || []).map(s => s.name).filter(Boolean).join(' · ');
  return (
    <button type="button" className="hm-resume" onClick={onResume}>
      <div className="hm-resume-title">Continue Test</div>
      <div className="hm-resume-line">{session.examData?.exam_title || 'Your test'}</div>
      {sections && <div className="hm-resume-line">{sections}</div>}
      <div className="hm-resume-foot">
        <div className="hm-resume-meta">
          {total > 0 && `${total} question${total === 1 ? '' : 's'}`}
          {total > 0 && ' · '}
          {timeUp ? 'Time is up' : `${mins} min left`}
        </div>
        <span className="hm-resume-cta">{timeUp ? 'Submit' : 'Resume'} <ArrowRight size={18} aria-hidden="true" /></span>
      </div>
    </button>
  );
}

function Delta({ value }) {
  if (value === null) return null;
  if (value === 0) return <span className="hm-delta flat" aria-label="No change"><Minus size={12} aria-hidden="true" />0</span>;
  const up = value > 0;
  const Icon = up ? ArrowUp : ArrowDown;
  return (
    <span className={`hm-delta ${up ? 'up' : 'down'}`} aria-label={`${up ? 'Up' : 'Down'} ${Math.abs(value)} points since the previous test`}>
      <Icon size={12} strokeWidth={2.5} aria-hidden="true" />{Math.abs(value)} pts
    </span>
  );
}

export default function Dashboard() {
  const { user, refreshUser } = useAuth();
  const navigate = useNavigate();
  const online = useOnline();
  const [data, setData] = useState(null);
  const [failed, setFailed] = useState(false);
  const [starting, setStarting] = useState(null);
  const [active, setActive] = useState(readActiveExam);
  const [now, setNow] = useState(() => Date.now());
  const ranks = useRankSummary();

  const load = useCallback(() => {
    return userAPI.dashboard()
      .then(r => { setData(r.data); setFailed(false); })
      // Never swallowed: an offline student must not be shown "0 tests, 0%" as fact.
      .catch(() => setFailed(true));
  }, []);

  useEffect(() => {
    load();
    // A phone backgrounds the app constantly; refetching on resume is what
    // keeps the Continue card correct after coming back from another app.
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return;
      load(); setActive(readActiveExam()); setNow(Date.now());
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [load]);

  // Coming back online refetches; the first render already did.
  const wasOnline = useRef(online);
  useEffect(() => {
    if (online && !wasOnline.current) load();
    wasOnline.current = online;
  }, [online, load]);

  useEffect(() => {
    if (!active?.attemptId) return undefined;
    const t = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(t);
  }, [active?.attemptId]);

  const startScheduled = async (id) => {
    if (starting) return;
    setStarting(id);
    // Starting generates the paper, which takes up to a minute.
    const toastId = toast.loading('Preparing your paper. This can take up to a minute.');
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

  const me = data?.user || user;
  const firstName = me?.name?.split(' ')[0] || 'there';
  const attempts = data?.recent_attempts || [];
  const pending = (data?.scheduled_exams || []).filter(s => s.status === 'pending' || s.status === 'active');
  const target = Array.isArray(me?.target_exams) ? me.target_exams[0] : null;
  const testsLeft = me?.tests_remaining ?? 0;
  const unread = data?.unread_notifications || 0;
  const week = weekStats(attempts);
  const rows = perExam(attempts).slice(0, 5);
  const hasSession = !!(active?.attemptId && active?.examData);

  const showSkeleton = !data && !failed;
  const showBlocking = !data && failed;
  const showStaleBanner = data && failed;

  return (
    <div className="ui-screen">
      <div className="ui-wrap hm-stack">
        <header className="hm-head">
          <div>
            <div className="hm-hello">{greeting()}</div>
            <div className="hm-name">{firstName}</div>
          </div>
          <button
            type="button"
            className="hm-bell"
            aria-label={unread ? `Notifications, ${unread} unread` : 'Notifications'}
            onClick={() => navigate('/notifications')}
          >
            <Bell size={22} strokeWidth={1.8} />
            {unread > 0 && <span className="hm-bell-dot" aria-hidden="true" />}
          </button>
        </header>

        {target && (
          <div className="hm-chip-row">
            <button type="button" className="hm-chip" onClick={() => navigate('/profile')}>
              Target: {examLabel(target)} <ChevronRight size={16} aria-hidden="true" />
            </button>
          </div>
        )}
        {/* Only when actually ranked. A rank among ParikshaPro students, and labelled so. */}
        {(() => {
          const r = (ranks || []).find(x => x.all);
          return r ? (
            <div className="hm-chip-row">
              <button type="button" className="hm-chip" aria-label={`${examLabel(r.exam)}: rank ${r.all.rank} of ${r.all.total} ParikshaPro students. Open rankings.`} onClick={() => navigate('/rankings')}>
                <Trophy size={16} aria-hidden="true" /> Rank {r.all.rank} of {r.all.total} on ParikshaPro · {examLabel(r.exam)}
              </button>
            </div>
          ) : null;
        })()}
        <div className="hm-cheer">Keep going. One test at a time.</div>

        {/* Local state, so it shows offline too, and only when a test truly is in progress. */}
        {hasSession && (
          <ResumeCard
            session={active}
            now={now}
            // No router state on purpose: ExamRoom falls back to its own stored
            // copy, which is fresher than anything rebuilt here.
            onResume={() => navigate('/exam')}
          />
        )}

        {showStaleBanner && (
          <div className="ui-banner" role="status">
            <span>{online ? "Couldn't refresh. Showing your last results." : "You're offline. Showing your last results."}</span>
            <button type="button" onClick={load}>Retry</button>
          </div>
        )}

        {showSkeleton && <HomeSkeleton />}
        {showBlocking && <StatePanel offline={!online} onRetry={load} />}

        {data && pending.length > 0 && (
          <section className="ui-card" aria-label="Scheduled tests">
            <div className="ui-card-title">Scheduled</div>
            {pending.slice(0, 3).map((s, i) => (
              <div key={s.id || i} className={`hm-sched${i === 0 ? ' first' : ''}`}>
                <div className="hm-row-main">
                  <div className="hm-row-title">{examLabel(s.exam_category_id)}</div>
                  <div className="hm-row-sub">{relative(s.scheduled_at)} · {s.difficulty}</div>
                </div>
                <button type="button" className="ui-btn-outline" disabled={!!starting || !s.id} onClick={() => startScheduled(s.id)}>
                  {starting === s.id ? <LoaderCircle size={18} className="ui-spin" aria-label="Preparing" /> : 'Start'}
                </button>
              </div>
            ))}
          </section>
        )}

        {/* A brand-new account has no attempts and nothing scheduled, so without
            this the home screen is a greeting, one button and a lot of nothing.
            It shows what the app can actually do — and only things that really
            work for a free account today, each as a live entry point rather
            than a description. It disappears the moment there is real activity
            to show instead. */}
        {data && attempts.length === 0 && (
          <section className="ui-card" aria-label="Start here">
            <div className="ui-card-title">Start here</div>

            <ul className="hm-start">
              <li>
                <button type="button" className="hm-start-row" onClick={() => navigate('/schedule')}>
                  <span className="hm-start-icon"><ClipboardList size={20} strokeWidth={1.8} /></span>
                  <span className="hm-start-text">
                    <span className="hm-start-title">Take a mock test</span>
                    <span className="hm-start-sub">
                      A fresh paper in about 30 seconds, scored the way your real exam scores it
                      {testsLeft > 0 ? ` · ${testsLeft} free left` : ''}
                    </span>
                  </span>
                  <ChevronRight size={18} className="hm-start-chev" />
                </button>
              </li>
              <li>
                <button type="button" className="hm-start-row" onClick={() => navigate('/ai-tutor')}>
                  <span className="hm-start-icon"><Sparkles size={20} strokeWidth={1.8} /></span>
                  <span className="hm-start-text">
                    <span className="hm-start-title">Ask the AI tutor</span>
                    <span className="hm-start-sub">Any doubt, any subject. Free, and it does not use a test.</span>
                  </span>
                  <ChevronRight size={18} className="hm-start-chev" />
                </button>
              </li>
              <li>
                <button type="button" className="hm-start-row" onClick={() => navigate('/study')}>
                  <span className="hm-start-icon"><BookOpen size={20} strokeWidth={1.8} /></span>
                  <span className="hm-start-text">
                    <span className="hm-start-title">Study notes on any topic</span>
                    <span className="hm-start-sub">Name a topic and get a summary, the formulas and practice questions.</span>
                  </span>
                  <ChevronRight size={18} className="hm-start-chev" />
                </button>
              </li>
              <li>
                <button type="button" className="hm-start-row" onClick={() => navigate('/roadmap')}>
                  <span className="hm-start-icon"><Milestone size={20} strokeWidth={1.8} /></span>
                  <span className="hm-start-text">
                    <span className="hm-start-title">Exam roadmap</span>
                    <span className="hm-start-sub">Subjects and topics to study, in order, as a checklist you tick off.</span>
                  </span>
                  <ChevronRight size={18} className="hm-start-chev" />
                </button>
              </li>
              {data?.contests_enabled && (
                <li>
                  <button type="button" className="hm-start-row" onClick={() => navigate('/contests')}>
                    <span className="hm-start-icon"><Trophy size={20} strokeWidth={1.8} /></span>
                    <span className="hm-start-text">
                      <span className="hm-start-title">Contests</span>
                      <span className="hm-start-sub">Compete against other aspirants on the same paper.</span>
                    </span>
                    <ChevronRight size={18} className="hm-start-chev" />
                  </button>
                </li>
              )}
              {data?.mentorship_enabled && (
                <li>
                  <button type="button" className="hm-start-row" onClick={() => navigate('/mentors')}>
                    <span className="hm-start-icon"><UsersRound size={20} strokeWidth={1.8} /></span>
                    <span className="hm-start-text">
                      <span className="hm-start-title">Mentors</span>
                      <span className="hm-start-sub">Send a short request to someone who has cleared your exam.</span>
                    </span>
                    <ChevronRight size={18} className="hm-start-chev" />
                  </button>
                </li>
              )}
              <li>
                <button type="button" className="hm-start-row" onClick={() => navigate('/forum')}>
                  <span className="hm-start-icon"><MessagesSquare size={20} strokeWidth={1.8} /></span>
                  <span className="hm-start-text">
                    <span className="hm-start-title">Community</span>
                    <span className="hm-start-sub">Ask other aspirants, or answer one.</span>
                  </span>
                  <ChevronRight size={18} className="hm-start-chev" />
                </button>
              </li>
            </ul>

            <div className="hm-start-foot">
              Your scores, weak topics and progress appear here once you finish your first test.
            </div>
          </section>
        )}

        {data && attempts.length > 0 && (
          <>
            <section className="ui-card" aria-label="Your preparation">
              <div className="hm-prep-head">
                <div className="ui-card-title">Your preparation</div>
                <div className="ui-sub">This week</div>
              </div>
              <div className="hm-stats">
                <div className="hm-stat">
                  <div className="hm-stat-num">{week.count}{week.capped ? '+' : ''}</div>
                  <div className="hm-stat-label">Tests completed</div>
                </div>
                <div className="hm-stat">
                  <div className="hm-stat-num">{week.score === null ? '-' : `${week.score}%`}</div>
                  <div className="hm-stat-label">Average score</div>
                </div>
              </div>
              <div className="hm-prep-foot">Across your last {attempts.length} test{attempts.length === 1 ? '' : 's'}: {pct(data.avg_score)}% average</div>
            </section>

            <section className="ui-card" aria-label="Recent performance">
              <div className="ui-card-title">Recent performance</div>
              <ul className="hm-rows">
                {rows.map(r => (
                  <li key={r.id}>
                    <button type="button" className="hm-row" onClick={() => navigate(`/results/${r.latest.id}`)}>
                      <span className="hm-badge" aria-hidden="true">{examLabel(r.id).charAt(0)}</span>
                      <span className="hm-row-main">
                        <span className="hm-row-title">{examLabel(r.id)}</span>
                        <span className="hm-row-sub">{relative(r.latest.submitted_at)}</span>
                      </span>
                      <span className="hm-row-pct">{pct(r.latest.percentage)}%</span>
                      <Delta value={r.delta} />
                    </button>
                  </li>
                ))}
              </ul>
            </section>

            {/* Once a student has a test behind them, "Start here" is gone — and
                it was the only place Tutor, Study Notes and Community were
                reachable from in this shell. The redesign dropped the Learn tab,
                so without this they simply vanished after the first test. */}
            <section className="ui-card" aria-label="Learn and practise">
              <div className="ui-card-title">Learn</div>
              <ul className="hm-start">
                <li>
                  <button type="button" className="hm-start-row" onClick={() => navigate('/roadmap')}>
                    <span className="hm-start-icon"><Milestone size={20} strokeWidth={1.8} /></span>
                    <span className="hm-start-text">
                      <span className="hm-start-title">Exam roadmap</span>
                      <span className="hm-start-sub">What to study, in what order, with a checklist</span>
                    </span>
                    <ChevronRight size={18} className="hm-start-chev" />
                  </button>
                </li>
                <li>
                  <button type="button" className="hm-start-row" onClick={() => navigate('/ai-tutor')}>
                    <span className="hm-start-icon"><Sparkles size={20} strokeWidth={1.8} /></span>
                    <span className="hm-start-text">
                      <span className="hm-start-title">Ask the AI tutor</span>
                      <span className="hm-start-sub">Any doubt, any subject</span>
                    </span>
                    <ChevronRight size={18} className="hm-start-chev" />
                  </button>
                </li>
                <li>
                  <button type="button" className="hm-start-row" onClick={() => navigate('/study')}>
                    <span className="hm-start-icon"><BookOpen size={20} strokeWidth={1.8} /></span>
                    <span className="hm-start-text">
                      <span className="hm-start-title">Study notes</span>
                      <span className="hm-start-sub">A summary, formulas and practice questions for any topic</span>
                    </span>
                    <ChevronRight size={18} className="hm-start-chev" />
                  </button>
                </li>
                <li>
                  <button type="button" className="hm-start-row" onClick={() => navigate('/forum')}>
                    <span className="hm-start-icon"><MessagesSquare size={20} strokeWidth={1.8} /></span>
                    <span className="hm-start-text">
                      <span className="hm-start-title">Community</span>
                      <span className="hm-start-sub">Ask other aspirants, or answer one</span>
                    </span>
                    <ChevronRight size={18} className="hm-start-chev" />
                  </button>
                </li>
                {data?.mentorship_enabled && (
                  <li>
                    <button type="button" className="hm-start-row" onClick={() => navigate('/mentors')}>
                      <span className="hm-start-icon"><UsersRound size={20} strokeWidth={1.8} /></span>
                      <span className="hm-start-text">
                        <span className="hm-start-title">Mentors</span>
                        <span className="hm-start-sub">Ask for a session with someone who has done it</span>
                      </span>
                      <ChevronRight size={18} className="hm-start-chev" />
                    </button>
                  </li>
                )}
                {data?.contests_enabled && (
                  <li>
                    <button type="button" className="hm-start-row" onClick={() => navigate('/contests')}>
                      <span className="hm-start-icon"><Trophy size={20} strokeWidth={1.8} /></span>
                      <span className="hm-start-text">
                        <span className="hm-start-title">Contests</span>
                        <span className="hm-start-sub">Compete on the same paper</span>
                      </span>
                      <ChevronRight size={18} className="hm-start-chev" />
                    </button>
                  </li>
                )}
              </ul>
            </section>
          </>
        )}

        {/* With no tests left, a dead button is worse than a route to get more. */}
        {testsLeft > 0 ? (
          <button type="button" className="ui-btn" onClick={() => navigate('/schedule')}>
            <Plus size={20} aria-hidden="true" /> Generate New Test
          </button>
        ) : (
          <div className="hm-stack" style={{ gap: 8 }}>
            <button type="button" className="ui-btn" onClick={() => navigate('/billing')}>Get more tests</button>
            {data && <div className="ui-sub" style={{ textAlign: 'center' }}>You have no tests left right now.</div>}
          </div>
        )}
      </div>
    </div>
  );
}
