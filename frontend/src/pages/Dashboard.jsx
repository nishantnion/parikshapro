import { useState, useEffect, useCallback, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bell, ChevronRight, ArrowUp, ArrowDown, Minus, Plus, WifiOff, CircleAlert, RefreshCw, LoaderCircle, ClipboardList, Sparkles, BookOpen, Trophy, UsersRound, Milestone, Lock, GraduationCap, Target, RotateCcw } from 'lucide-react';
import useRankSummary from '../hooks/useRankSummary';
import toast from 'react-hot-toast';
import { useAuth } from '../hooks/useAuth';
import { examAPI, userAPI } from '../api';
import { examLabel, difficultyText, openExamState } from './shared';
import { useCatalogue } from '../lib/catalogue';
import { canGenerate, PAYMENTS_LIVE, CAN_BUY, BILLING_VISIBLE, MIN_RANK_COHORT } from '../config';
import { freeExpiry, formatStamp, packExpired, paidActive, testsLeft as effectiveTests } from '../legal/facts';
import { roadmapSummary } from '../lib/roadmapModel';
import { scheduleInfo } from '../lib/scheduleInfo';
import { shownPct } from '../lib/resultScore';
import { liveTest } from '../lib/examSession';
import { excludeParam, dueKeys } from '../lib/mistakes';
import MathText from '../components/MathText';
import '../styles/screens-home.css';

let lastMistakesAt = 0;   // module-level: survives Home remounts within a session

// Home (design-system-v2 section 2). Every element is bound to a field the
// dashboard endpoint actually returns; what the mockup shows but the backend
// cannot produce (weekly goal, per-subject scores, streak) is left out.

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

const greeting = () => { const h = new Date().getHours(); return h >= 5 && h < 12 ? 'Good morning,' : h >= 12 && h < 17 ? 'Good afternoon,' : h >= 17 && h < 21 ? 'Good evening,' : 'Hello,'; };   // 9 pm to 5 am is neither morning nor a greeting for the evening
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
    delta: r.prev ? shownPct(r.latest) - shownPct(r.prev) : null,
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

const LAST_NOTE = 'pp_last_note_v1';
// Per account: the record carries the uid that wrote it (Study.jsx), so a phone another student used before never shows THEIR last topic on a
// new account. A record without a matching uid (older builds wrote none) counts as no notes.
const readLastNote = (uid) => {
  try { const v = JSON.parse(localStorage.getItem(LAST_NOTE) || 'null'); return v && v.topic && uid && v.uid === uid ? v : null; } catch { return null; }
};

// A row that leads somewhere. One shape for every tool/link on Home.
function LinkRow({ icon: Icon, title, sub, onClick }) {
  return (
    <button type="button" className="hm-start-row" onClick={onClick}>
      <span className="hm-start-icon"><Icon size={20} strokeWidth={1.8} /></span>
      <span className="hm-start-text">
        <span className="hm-start-title">{title}</span>
        {sub && <span className="hm-start-sub">{sub}</span>}
      </span>
      <ChevronRight size={18} className="hm-start-chev" />
    </button>
  );
}

// A plain notice card with no button. Used when the account cannot start a paper:
// offering a start button that ends in an error is the opposite of helpful.
function NoticeCard({ icon: Icon, title, children, label }) {
  return (
    <section className="ui-card" aria-label={label}>
      <div className="hm-locked">
        <span className="hm-locked-icon"><Icon size={20} strokeWidth={1.8} /></span>
        <div>
          <div className="hm-locked-title">{title}</div>
          <div className="hm-locked-sub">{children}</div>
        </div>
      </div>
    </section>
  );
}

// The next test is the action the whole screen exists for, so it sits near the top
// rather than below the fold. Out of tests with payments not live is plain text,
// not a link to a page that cannot sell anything.
function StartCard({ first, exam, testsLeft, open, verified, onStart, onVerify, freeEnds, paperQuestions, packEnded, expiredCount, onPack }) {
  // Generation needs a verified email, and the server refuses (403) without one. Offer the
  // step that unblocks it rather than a start button that ends in an error.
  if (verified === false) {
    return (
      <section className="ui-card hm-first" aria-label="Verify your email">
        <div className="hm-first-title">Verify your email to start</div>
        <div className="hm-first-sub">We send a 6-digit code to your inbox. Tests unlock as soon as it is confirmed.</div>
        <button type="button" className="ui-btn" onClick={onVerify}>Enter verification code</button>
      </section>
    );
  }
  if (!open) {
    return (
      <NoticeCard icon={Lock} title="Mock tests aren't open on your account yet" label="Tests not open yet">
        We&apos;re switching on test generation account by account while we get the question quality
        right. Until then, the tutor and study notes below are open.
      </NoticeCard>
    );
  }
  if (packEnded) {
    return (
      <NoticeCard icon={ClipboardList} title="Your pack has expired" label="Pack expired">
        {expiredCount > 0 ? `The ${expiredCount} test${expiredCount === 1 ? '' : 's'} left on it ended with it.` : 'Its tests have ended.'}{CAN_BUY ? ' Pick a pack from the plans page to continue.' : ''}
      </NoticeCard>
    );
  }
  if (testsLeft <= 0) {
    return (
      <NoticeCard icon={ClipboardList} title="You have used your free tests" label="No tests left">
        {CAN_BUY ? 'You can get more from the plans page.' : PAYMENTS_LIVE ? 'You have used all your tests.' : 'The tutor and study notes are still open.'}
      </NoticeCard>
    );
  }
  if (freeEnds && freeEnds.expired) {
    return (
      <NoticeCard icon={ClipboardList} title="Your free tests expired" label="Free tests expired">
        {CAN_BUY ? 'Pick a pack from the plans page to continue.' : 'Your free tests have ended.'}
      </NoticeCard>
    );
  }
  const name = exam ? examLabel(exam) : 'your exam';
  return (
    <section className="ui-card hm-first" aria-label={first ? 'Your first test' : 'Take another test'}>
      <div className="hm-first-title">{first ? `Your first ${exam ? examLabel(exam) + ' ' : ''}test` : 'Take another test'}</div>
      <div className="hm-first-sub">{paperQuestions ? `${paperQuestions} questions, marked` : 'Marked'} the way {name} marks, negative marks included.</div>
      <button type="button" className="ui-btn" onClick={onStart}>
        <Plus size={20} aria-hidden="true" /> {first ? 'Start a test' : 'Start another test'}
      </button>
      <div className="hm-first-foot">{testsLeft} {onPack ? '' : 'free '}test{testsLeft === 1 ? '' : 's'} left</div>
      {freeEnds && formatStamp(freeEnds.ms) && <div className="hm-first-foot">Free tests expire on {formatStamp(freeEnds.ms)}</div>}
      {PAYMENTS_LIVE && <div className="hm-first-foot">A test is used when its paper is created, even if you leave it unfinished.</div>}
    </section>
  );
}

// The last test, and the marks it cost — the thing the first intro slide promises.
// `wrong` comes from the dashboard endpoint (answers already stored on the attempt),
// never from the AI analysis, which spends a model call.
function LastTestCard({ attempt, delta, wrong, other, onOpen, onNotes }) {
  const [all, setAll] = useState(false);
  // Every wrong answer is accounted for: the topics (most first), plus `other` (no topic tagged), add up to the wrong count
  // printed above. Three topics show first; the rest are one tap away rather than silently dropped.
  const sum = (l) => l.reduce((n, t) => n + (Number(t.wrong) || 0), 0);
  const shown = all ? wrong : wrong.slice(0, 3);
  const restTopics = wrong.length - shown.length;
  const restWrong = (all ? 0 : sum(wrong.slice(3))) + (all ? 0 : other);
  const wrongTotal = sum(wrong) + other;
  const right = attempt.correct_count || 0;
  const bad = attempt.wrong_count || 0;
  const skipped = Math.max(0, (attempt.total_questions || 0) - right - bad);
  return (
    <section className="ui-card hm-last" aria-label="Your last test">
      <button type="button" className="hm-last-main" onClick={onOpen}>
        <div className="hm-last-top">
          <div>
            <div className="hm-last-label">Your last test</div>
            <div className="hm-last-name">{attempt.exam_name || examLabel(attempt.exam_category_id)}</div>
            <div className="hm-last-when">{relative(attempt.submitted_at)}</div>
          </div>
          <div className="hm-last-score">
            <div className="hm-last-pct">{shownPct(attempt)}%</div>
            <Delta value={delta} />
          </div>
        </div>
        <div className="hm-last-bar" aria-hidden="true">
          <span style={{ flex: right, background: 'var(--good)' }} />
          <span style={{ flex: bad, background: 'var(--bad)' }} />
          <span style={{ flex: skipped, background: 'var(--line-strong)' }} />
        </div>
        <div className="hm-last-meta">{right} correct · {bad} wrong · {skipped} skipped</div>
      </button>

      {wrongTotal > 0 && (
        <div className="hm-wrong">
          <div className="hm-wrong-title">You lost marks on · {wrongTotal} wrong</div>
          {shown.map(w => (
            <div key={w.topic} className="hm-wrong-row">
              <div className="hm-wrong-text">
                <div className="hm-wrong-topic"><MathText>{w.topic}</MathText></div>
                <div className="hm-wrong-n">{w.wrong} wrong</div>
              </div>
              <button type="button" className="ui-btn-outline" onClick={() => onNotes(w.topic)}>Notes</button>
            </div>
          ))}
          {!all && restWrong > 0 && (
            <div className="hm-wrong-row">
              <div className="hm-wrong-text">
                <div className="hm-wrong-topic">{restTopics > 0 ? `${restTopics} more topic${restTopics === 1 ? '' : 's'}` : 'No topic tagged'}</div>
                <div className="hm-wrong-n">{restWrong} wrong</div>
              </div>
              {restTopics > 0 && <button type="button" className="ui-btn-outline" onClick={() => setAll(true)}>Show all</button>}
            </div>
          )}
          {all && other > 0 && (
            <div className="hm-wrong-row">
              <div className="hm-wrong-text">
                <div className="hm-wrong-topic">No topic tagged</div>
                <div className="hm-wrong-n">{other} wrong</div>
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

// Personal because it is the student's own exam and their own ticks — all data
// already in the app. With nothing ticked it says what is in the roadmap and where
// to begin, never "0 of N", which reads as failure on day one.
function RoadmapCard({ exam, onOpen, onNotes }) {
  const sum = roadmapSummary(exam);
  if (!sum || !sum.total) return null;
  const started = sum.done > 0;
  const pick = started ? sum.next : sum.first;
  return (
    <section className="ui-card hm-road" aria-label="Your roadmap">
      <button type="button" className="hm-road-main" onClick={onOpen}>
        <span className="hm-start-icon"><Milestone size={20} strokeWidth={1.8} /></span>
        <span className="hm-start-text">
          <span className="hm-start-title">{examLabel(exam)} roadmap</span>
          <span className="hm-start-sub">
            {started ? `${sum.done} of ${sum.total} ticked` : `${sum.topics} topics in ${sum.stages} stages`}
          </span>
        </span>
        <ChevronRight size={18} className="hm-start-chev" />
      </button>
      {started && (
        <div className="hm-road-bar" aria-hidden="true"><span style={{ width: `${Math.min(100, (sum.done / sum.total) * 100)}%` }} /></div>
      )}
      {pick && (
        <div className="hm-road-next">
          <div className="hm-road-next-text">
            <div className="hm-road-next-label">{started ? 'Next on your checklist' : 'Start with'}</div>
            <div className="hm-road-next-topic">{pick.subject} · {pick.name}</div>
          </div>
          <button type="button" className="ui-btn-outline" onClick={() => onNotes(pick.notes)}>Notes</button>
        </div>
      )}
      {started && !pick && (
        <div className="hm-road-next">
          <div className="hm-road-next-text">
            <div className="hm-road-next-label">Syllabus ticked</div>
            <div className="hm-road-next-topic">Practice papers and revision are what is left.</div>
          </div>
        </div>
      )}
      <div className="hm-road-fine">Order is our suggestion. Ticks are saved on this phone.</div>
    </section>
  );
}

export default function Dashboard() {
  const { user, refreshUser } = useAuth();
  const catalogue = useCatalogue();   // learns exam names, so a new exam's id never shows as a raw code; also says how long the next paper is
  const navigate = useNavigate();
  const online = useOnline();
  const [data, setData] = useState(null);
  const [failed, setFailed] = useState(false);
  const [toFix, setToFix] = useState(0);   // wrong answers not yet fixed on this device; the card shows only when > 0
  const [dueN, setDueN] = useState(0);     // revisions due today (1-3-7-21) that the server still returns as mistakes; the card shows only when > 0
  const [starting, setStarting] = useState(null);
  const [now, setNow] = useState(() => Date.now());   // ticks each minute so "Starts in 2h" stays true
  const ranks = useRankSummary();

  const load = useCallback(() => {
    // Optional extra: a failure just leaves the card out, it never blocks or flags Home.
    // The count costs the server up to 20 paper reads, and load() also runs on every tab-visible: ask at most once a minute.
    if (Date.now() - lastMistakesAt > 60000) { lastMistakesAt = Date.now(); userAPI.mistakes({ limit: 1, exclude: excludeParam() }).then(r => {
      setToFix(Number(r.data?.total_wrong) || 0);
      // Due revisions: the server keeps only those keys (only=), so its count is exactly N. An older server that ignores it says nothing, and then no card.
      if (!dueKeys().length) { setDueN(0); return undefined; }
      return userAPI.mistakes({ limit: 1, only: dueKeys().join(',') }).then(d => setDueN(d.data?.only === true ? Number(d.data.total_wrong) || 0 : 0)).catch(() => setDueN(0));
    }).catch(() => { lastMistakesAt = 0; }); }
    return userAPI.dashboard()
      .then(r => { setData(r.data); setFailed(false); })
      // Never swallowed: an offline student must not be shown "0 tests, 0%" as fact.
      .catch(() => setFailed(true));
  }, []);

  useEffect(() => {
    load();
    // A phone backgrounds the app constantly; refetching on resume keeps Home current after coming back from another app.
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return;
      load(); setNow(Date.now());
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
    const t = setInterval(() => setNow(Date.now()), 60000);
    return () => clearInterval(t);
  }, []);

  const startScheduled = async (id) => {
    if (starting) return;
    setStarting(id);
    // Starting generates the paper, which takes up to a minute.
    const toastId = toast.loading('Preparing your paper. This can take up to a minute.');
    try {
      // New protocol: generate (deferred, no clock), then begin delivers the paper and starts the server's exam clock. A server without defer
      // support answers /start with the paper itself; then there is nothing to begin.
      let res = await examAPI.start(id, { defer: true });
      await refreshUser();
      if (!res.data.exam_data) res = await examAPI.begin(res.data.attempt_id);
      toast.dismiss(toastId);
      navigate('/exam', { state: openExamState(res.data) });
    } catch (err) {
      toast.dismiss(toastId);
      // The test was already finished (sat, or left and submitted from its saved answers): refresh Home, and open its result when the server named it.
      const done = err.response?.status === 400 && /already completed/i.test(err.response?.data?.error || '');
      toast.error(err.response?.data?.error || 'Could not start this test.');
      if (done || err.response?.status === 404) load();   // gone: the list is stale
      if (done) { const rid = err.response?.data?.attempt_id; if (/^[0-9a-f-]{36}$/i.test(rid || '')) navigate(`/results/${rid}`); }
      // An olympiad paper whose bank is not ready cannot be started, and the row would sit here as
      // a Start button that always fails. Drop it, as the Generating screen does, and reload.
      if (err.response?.status === 409 && err.response?.data?.reason === 'bank_not_ready') {
        try { await examAPI.deleteScheduled(id); } catch { /* the reload below shows what is left */ }
        load();
      }
      setStarting(null);
    }
  };

  const me = data?.user || user;
  const firstName = me?.name?.split(' ')[0] || 'there';
  const attempts = data?.recent_attempts || [];
  const pending = (data?.scheduled_exams || []).filter(s => s.status === 'pending' || s.status === 'active');
  const target = Array.isArray(me?.target_exams) ? me.target_exams[0] : null;
  const testsLeft = effectiveTests(me);
  const unread = data?.unread_notifications || 0;
  const week = weekStats(attempts);
  const rows = perExam(attempts).slice(0, 5);
  const open = canGenerate(me);
  const wrongTopics = Array.isArray(data?.last_wrong_all) ? data.last_wrong_all : Array.isArray(data?.last_wrong_topics) ? data.last_wrong_topics : [];
  const wrongOther = Number(data?.last_wrong_other) || 0;   // wrong answers with no usable topic; 0 from a backend that predates the field
  const last = attempts[0] || null;
  const lastDelta = last ? (perExam(attempts).find(r => r.id === last.exam_category_id)?.delta ?? null) : null;
  const lastNote = readLastNote(user?.id);
  const examsTested = new Set(attempts.map(a => a.exam_category_id)).size;
  const rankRow = (ranks || []).find(x => x.all && x.all.total >= MIN_RANK_COHORT);
  // The exam is passed in: a topic the last test cost marks on belongs to THAT test's
  // exam, which need not be the target (target JEE, last test NEET), and framing the
  // notes for the wrong exam is worse than none.
  const goNotes = (topic, exam) => navigate('/study?exam=' + encodeURIComponent(exam || target || 'jee') + '&topic=' + encodeURIComponent(topic || ''));

  const showSkeleton = !data && !failed;
  const showBlocking = !data && failed;
  const showStaleBanner = data && failed;

  return (
    <div className="ui-screen">
      <div className="ui-wrap ui-wide hm-stack">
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

        {/* Target, plans and rank are one row of chips that wraps, not three rows. */}
        {(target || BILLING_VISIBLE || rankRow) && (
          <div className="hm-chip-row">
            {target && (
              <button type="button" className="hm-chip" onClick={() => navigate('/profile')}>
                Target: {examLabel(target)} <ChevronRight size={16} aria-hidden="true" />
              </button>
            )}
            {BILLING_VISIBLE && (
              <button type="button" className="hm-chip" onClick={() => navigate('/billing')}>
                Plans &amp; billing <ChevronRight size={16} aria-hidden="true" />
              </button>
            )}
            {/* Only with a real cohort to be ranked in, and labelled as RankDesk students.
                "Rank 1 of 1" is true and means nothing. */}
            {rankRow && (
              <button type="button" className="hm-chip" aria-label={'Rank ' + rankRow.all.rank + ' of ' + rankRow.all.total + ' RankDesk students. Open rankings.'} onClick={() => navigate('/rankings')}>
                <Trophy size={16} aria-hidden="true" /> Rank {rankRow.all.rank} of {rankRow.all.total} on RankDesk · {examLabel(rankRow.exam)}
              </button>
            )}
          </div>
        )}

        {showStaleBanner && (
          <div className="ui-banner" role="status">
            <span>{online ? "Couldn't refresh. Showing your last results." : "You're offline. Showing your last results."}</span>
            <button type="button" onClick={load}>Retry</button>
          </div>
        )}

        {showSkeleton && <HomeSkeleton />}
        {showBlocking && <StatePanel offline={!online} onRetry={load} />}

        {data && (
          <div className="hm-cols">
            <div className="hm-col hm-col-main">
            {/* HAS HISTORY: the last test and what it cost comes first. */}
            {last && (
              <LastTestCard
                attempt={last}
                delta={lastDelta}
                wrong={wrongTopics}
                other={wrongOther}
                onOpen={() => navigate('/results/' + last.id)}
                onNotes={(t) => goNotes(t, last.exam_category_id)}
              />
            )}

            {/* Own wrong answers, untimed, no credit and no AI. Nothing at all when there are none to fix. */}
            {(toFix > 0 || dueN > 0) && (
              <section className="ui-card" aria-label="Practise your mistakes">
                <ul className="hm-start">
                  {dueN > 0 && <li><LinkRow icon={RotateCcw} title={`${dueN}\u00a0question${dueN === 1 ? "" : "s"} to revise today`} sub="Mistakes revision. Progress is saved on this device." onClick={() => navigate('/mistakes')} /></li>}
                  {toFix > 0 && <li><LinkRow icon={Target} title={`Practise your mistakes · ${toFix}\u00a0to\u00a0fix`} sub="Untimed. Uses no test credit." onClick={() => navigate('/mistakes')} /></li>}
                </ul>
              </section>
            )}

            <StartCard first={!last} exam={target} testsLeft={testsLeft} packEnded={packExpired(me)} expiredCount={Number(me?.tests_expired) || 0} onPack={paidActive(me)} freeEnds={freeExpiry(me)} paperQuestions={(catalogue.categories || []).find(c => c.id === target)?.paper_questions}   /* undefined until the live response: the card then names no count */ open={open} verified={me?.is_verified} onStart={() => navigate('/schedule')} onVerify={() => navigate('/verify-email')} />

            {pending.length > 0 && (
              <section className="ui-card" aria-label="Scheduled tests">
                <div className="ui-card-title">Scheduled</div>
                {pending.slice(0, 3).map((s, i) => {
                  // Date and time in IST from scheduled_at, and the state from its status: upcoming / ready / preparing (the spinner).
                  const info = scheduleInfo(s, now, starting === s.id);
                  // The test this window is sitting (the room is still in memory) belongs to exactly one Scheduled row (its id came from /start): that row, and no other, offers Return to test.
                  const lt = liveTest(), live = lt && lt.scheduledId && lt.scheduledId === s.id ? lt : null;
                  return (
                    <div key={s.id || i} className={'hm-sched' + (i === 0 ? ' first' : '')}>
                      <div className="hm-row-main">
                        <div className="hm-row-title">{examLabel(s.exam_category_id)}</div>
                        <div className="hm-row-sub">{[info.when, difficultyText(s)].filter(Boolean).join(' · ')}</div>
                        {info.hint && <div className="hm-row-sub" role={info.state === 'preparing' ? 'status' : undefined}>{info.hint}</div>}
                      </div>
                      {live ? (
                        <button type="button" className="ui-btn-outline" onClick={() => navigate('/exam', { state: { attemptId: live.attemptId, examData: live.examData, duration: live.duration } })}>Return to test</button>
                      ) : (
                        <button type="button" className="ui-btn-outline" disabled={!!starting || !s.id} onClick={() => startScheduled(s.id)}>
                          {info.state === 'preparing' ? <LoaderCircle size={18} className="ui-spin" aria-label="Preparing your paper" /> : 'Start'}
                        </button>
                      )}
                    </div>
                  );
                })}
              </section>
            )}

            </div>
            <div className="hm-col hm-col-side">
            {target && (
              <RoadmapCard exam={target} onOpen={() => navigate('/roadmap/' + target)} onNotes={(t) => goNotes(t, target)} />
            )}

            {/* Only from a second test: with one attempt every number here repeats the
                Last test card. */}
            {attempts.length >= 2 && (
              <section className="ui-card" aria-label="Your preparation">
                <div className="hm-prep-head">
                  <div className="ui-card-title">Your preparation</div>
                  <div className="ui-sub">{week.count > 0 ? 'This week' : 'Last test ' + relative(last.submitted_at)}</div>
                </div>
                {week.count > 0 && (
                  <div className="hm-stats">
                    <div className="hm-stat">
                      <div className="hm-stat-num">{week.count}{week.capped ? '+' : ''}</div>
                      <div className="hm-stat-label">Tests completed</div>
                    </div>
                    <div className="hm-stat">
                      <div className="hm-stat-num">{week.score === null ? '-' : week.score + '%'}</div>
                      <div className="hm-stat-label">Average score</div>
                    </div>
                  </div>
                )}
                <div className="hm-prep-foot">Across your last {attempts.length} tests: {pct(data.avg_score)}% average score</div>
              </section>
            )}

            {/* Only when the student has tested in more than one exam. */}
            {examsTested >= 2 && (
              <section className="ui-card" aria-label="Recent performance">
                <div className="ui-card-title">Recent performance</div>
                <div className="ui-sub">Score on your latest test in each exam</div>
                <ul className="hm-rows">
                  {rows.map(r => (
                    <li key={r.id}>
                      <button type="button" className="hm-row" onClick={() => navigate('/results/' + r.latest.id)}>
                        <span className="hm-badge" aria-hidden="true">{examLabel(r.id).charAt(0)}</span>
                        <span className="hm-row-main">
                          <span className="hm-row-title">{examLabel(r.id)}</span>
                          <span className="hm-row-sub">{relative(r.latest.submitted_at)}</span>
                        </span>
                        <span className="hm-row-pct">{shownPct(r.latest)}%</span>
                        <Delta value={r.delta} />
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {/* Two tools, not six. Community, Mentors and Contests were rows here; the
                forum has no posts and the other two are switched off, and every extra
                row dilutes the ones that work. Each returns only when its feature is live. */}
            <section className="ui-card" aria-label="Learn">
              <div className="ui-card-title">Learn</div>
              <ul className="hm-start">
                <li><LinkRow icon={Sparkles} title="Ask the AI tutor" sub="Any doubt, any subject" onClick={() => navigate('/ai-tutor')} /></li>
                <li>
                  <LinkRow
                    icon={BookOpen}
                    title="Study notes"
                    sub={lastNote ? 'Last: ' + lastNote.topic : 'AI notes on any topic'}
                    onClick={() => navigate('/study')}
                  />
                </li>
                {/* Only while the backend flag is on. With it off nothing olympiad appears anywhere. */}
                {data.olympiad_enabled === true && (
                  <li><LinkRow icon={GraduationCap} title="School Olympiads" sub="Practice papers by class and level" onClick={() => navigate('/schedule', { state: { olympiad: true } })} /></li>
                )}
                {data.mentorship_enabled && (
                  <li><LinkRow icon={UsersRound} title="Mentors" sub="Ask for a session with someone who has done it" onClick={() => navigate('/mentors')} /></li>
                )}
                {data.contests_enabled && (
                  <li><LinkRow icon={Trophy} title="Contests" sub="Compete on the same paper" onClick={() => navigate('/contests')} /></li>
                )}
              </ul>
            </section>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
