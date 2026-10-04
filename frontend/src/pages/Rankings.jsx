import { useState, useEffect, useRef, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { ChevronLeft, Trophy, WifiOff, CircleAlert, RefreshCw, LoaderCircle } from 'lucide-react';
import toast from 'react-hot-toast';
import { useAuth } from '../hooks/useAuth';
import { rankingsAPI, userAPI } from '../api';
import ExamSelect from '../components/ExamSelect';
import '../styles/screens-home.css';
import '../styles/screens-rankings.css';

// Rankings. A rank here is ONLY a rank among ParikshaPro students — there is no real-exam
// rank and no peer data for one, so nothing on this screen may read like one. "Everyone"
// means everyone on ParikshaPro. The honest note from the server ("Only 41 students are
// ranked so far") is always on screen, and a percentile appears only when the server sends
// one (N >= 20).

const useOnline = () => {
  const [online, setOnline] = useState(() => (typeof navigator === 'undefined' ? true : navigator.onLine !== false));
  useEffect(() => {
    const on = () => setOnline(true), off = () => setOnline(false);
    window.addEventListener('online', on); window.addEventListener('offline', off);
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off); };
  }, []);
  return online;
};

function Skeleton() {
  return (
    <div className="rk-stack" role="status" aria-label="Loading rankings">
      <div className="ui-card rk-sk-you"><span className="ui-sk" style={{ width: '40%', height: 16 }} /><span className="ui-sk" style={{ width: '55%', height: 36 }} /><span className="ui-sk" style={{ width: '70%', height: 14 }} /></div>
      <div className="ui-card rk-sk-list">
        {[0, 1, 2, 3, 4].map(i => <span key={i} className="ui-sk" style={{ height: 40 }} />)}
      </div>
    </div>
  );
}

// Shown in place of the list when "My state" is chosen and no state is saved yet.
function StatePicker() {
  const { refreshUser } = useAuth();
  const [states, setStates] = useState([]);
  const [value, setValue] = useState('');
  const [saving, setSaving] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);

  const loadStates = useCallback(() => {
    setLoadFailed(false);
    rankingsAPI.states().then(r => setStates(r.data.states || [])).catch(() => setLoadFailed(true));
  }, []);
  useEffect(loadStates, [loadStates]);

  const save = async () => {
    if (!value || saving) return;
    setSaving(true);
    try {
      await userAPI.updateProfile({ state: value });
      // The screen reloads on its own once user.state is set.
      await refreshUser();
    } catch (err) {
      toast.error(err.response?.data?.error || 'Could not save your state. Please try again.');
      setSaving(false);
    }
  };

  return (
    <section className="ui-card rk-picker" aria-label="Choose your state">
      <div className="ui-card-title">Which state are you in?</div>
      <div className="ui-sub">We use it only to rank you among ParikshaPro students in the same state. You can change it any time in Me.</div>
      {loadFailed ? (
        <div className="rk-inline-err">Couldn&apos;t load the list. <button type="button" onClick={loadStates}>Retry</button></div>
      ) : (
        <>
          <label className="rk-label" htmlFor="rk-state">State or union territory</label>
          <select id="rk-state" className="rk-select" value={value} onChange={e => setValue(e.target.value)}>
            <option value="">Choose…</option>
            {states.map(s => <option key={s} value={s}>{s}</option>)}
          </select>
          <button type="button" className="ui-btn" disabled={!value || saving} onClick={save}>
            {saving ? <LoaderCircle size={18} className="ui-spin" aria-label="Saving" /> : 'Save and show my state ranking'}
          </button>
        </>
      )}
    </section>
  );
}

function YouCard({ data, onTest }) {
  const { you, total, scope, state, exam_name: name } = data;
  const where = scope === 'state' ? `ParikshaPro students in ${state}` : 'ParikshaPro students';
  if (!you) {
    const need = data.min_attempts > 1 ? `Finish ${data.min_attempts} ${name} tests to get ranked` : `Finish a ${name} test to get ranked`;
    return (
      <section className="ui-card rk-you rk-you-empty" aria-label="Your rank">
        <div className="rk-you-label">You</div>
        <div className="rk-you-nudge">{need}</div>
        <div className="ui-sub">Your rank is your average score across your finished tests, among {where}.</div>
        <button type="button" className="ui-btn" onClick={onTest}>Take a test</button>
      </section>
    );
  }
  return (
    <section className="ui-card rk-you" aria-label="Your rank">
      <div className="rk-you-label">You</div>
      <div className="rk-you-main">
        <span className="rk-you-rank">Rank {you.rank}</span>
        <span className="rk-you-of">of {total}</span>
      </div>
      <div className="rk-you-meta">
        <span><b>{you.score}%</b> average</span>
        <span><b>{you.attempts}</b> test{you.attempts === 1 ? '' : 's'}</span>
      </div>
      {you.percentile !== null && you.percentile !== undefined && (
        <div className="rk-you-pct">Ahead of {you.percentile}% of {where}</div>
      )}
    </section>
  );
}

export default function Rankings() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const online = useOnline();

  // The student's own target exams first, then every exam in the catalogue (ExamSelect),
  // so a ranking can be opened for any exam, not just the original eleven.
  const targets = Array.isArray(user?.target_exams) ? user.target_exams : [];

  const [exam, setExam] = useState(targets[0] || 'jee');
  const [scope, setScope] = useState('all');
  const [data, setData] = useState(null);
  const [status, setStatus] = useState('loading'); // loading | ready | error
  const [offlineFail, setOfflineFail] = useState(false);
  const [noBoard, setNoBoard] = useState(false);   // the server does not rank this exam id (400)
  const seq = useRef(0);

  const needState = scope === 'state' && !user?.state;

  const load = useCallback(() => {
    if (needState) { setStatus('ready'); return; }
    const mine = ++seq.current;
    setStatus('loading');
    setOfflineFail(false);
    setNoBoard(false);
    rankingsAPI.list({ exam, scope })
      .then(r => { if (mine === seq.current) { setData(r.data); setStatus('ready'); } })
      .catch(err => {
        if (mine !== seq.current) return;
        setOfflineFail(!err.response && navigator.onLine === false);
        // Only the server's "Unknown exam" means there is no board for this id. Another 400 (a state
        // scope with no state saved, say) keeps the ordinary error and its Retry.
        setNoBoard(err.response?.status === 400 && /unknown exam/i.test(String(err.response?.data?.error || '')));
        setStatus('error');
      });
  }, [exam, scope, needState]);

  useEffect(() => { load(); }, [load]);

  // Coming back online retries a failed load.
  const wasOnline = useRef(online);
  useEffect(() => {
    if (online && !wasOnline.current && status === 'error') load();
    wasOnline.current = online;
  }, [online, status, load]);

  const stateName = user?.state;
  const showData = status === 'ready' && !needState && data && data.exam === exam && data.scope === scope;

  return (
    <div className="ui-screen">
      <div className="ui-wrap rk-stack">
        <header className="rk-head">
          <button type="button" className="rk-back" aria-label="Back" onClick={() => navigate(-1)}>
            <ChevronLeft size={24} strokeWidth={2} />
          </button>
          <div>
            <h1 className="rk-title">Rankings</h1>
            <div className="ui-sub">Among ParikshaPro students</div>
          </div>
        </header>

        <div className="rk-controls">
          <label className="rk-label" htmlFor="rk-exam">Exam</label>
          <ExamSelect id="rk-exam" className="rk-select" value={exam} onChange={setExam} pinned={targets} />

          <div className="rk-seg" role="group" aria-label="Who to rank against">
            <button type="button" className={scope === 'all' ? 'on' : ''} aria-pressed={scope === 'all'} onClick={() => setScope('all')}>Everyone</button>
            <button type="button" className={scope === 'state' ? 'on' : ''} aria-pressed={scope === 'state'} onClick={() => setScope('state')}>
              My state
            </button>
          </div>
          <div className="rk-scope-note">
            {scope === 'all' ? 'Everyone = all ParikshaPro students. Not a real exam rank.' : stateName ? `Students on ParikshaPro in ${stateName}.` : 'Ranked against students in your state.'}
          </div>
        </div>

        {!online && status !== 'error' && (
          <div className="ui-banner" role="status"><span>You&apos;re offline. This may be out of date.</span></div>
        )}

        {needState && <StatePicker />}

        {!needState && status === 'loading' && <Skeleton />}

        {!needState && status === 'error' && (
          <div className="ui-card">
            <div className="ui-state" role="alert">
              <div className="ui-state-icon warn">{offlineFail ? <WifiOff size={24} strokeWidth={1.8} /> : <CircleAlert size={24} strokeWidth={1.8} />}</div>
              <div className="ui-state-title">{offlineFail ? "You're offline" : noBoard ? 'No ranking for this exam' : "Couldn't load rankings"}</div>
              <div className="ui-state-sub">{offlineFail ? 'Connect to the internet to see where you stand.' : noBoard ? 'Rankings are not kept for this exam. Pick another exam above.' : 'Something went wrong on our side. Please try again.'}</div>
              {!noBoard && <button type="button" className="ui-btn" onClick={load}><RefreshCw size={18} /> Retry</button>}
            </div>
          </div>
        )}

        {showData && (
          <>
            <YouCard data={data} onTest={() => navigate('/schedule')} />
            <p className="rk-note" role="note">{data.note}</p>

            <section className="ui-card rk-list-card" aria-label="Top students">
              <div className="ui-card-title">Top {Math.min(20, Math.max(data.top.length, 1))} on ParikshaPro</div>
              {data.top.length === 0 ? (
                <div className="rk-empty">
                  <Trophy size={24} strokeWidth={1.8} aria-hidden="true" />
                  <div className="rk-empty-title">Nobody is ranked in this exam yet — you could be first</div>
                </div>
              ) : (
                <ol className="rk-list">
                  {data.top.map(r => (
                    <li key={r.rank} className={`rk-row${r.is_you ? ' you' : ''}`} aria-current={r.is_you ? 'true' : undefined}>
                      <span className="rk-pos">{r.rank}</span>
                      <span className="rk-who">
                        <span className="rk-name">{r.name}{r.is_you && <span className="rk-you-tag">You</span>}</span>
                        <span className="rk-meta">{r.attempts} test{r.attempts === 1 ? '' : 's'}</span>
                      </span>
                      <span className="rk-score">{r.score}%</span>
                    </li>
                  ))}
                </ol>
              )}
              {data.you && data.you.rank > data.top.length && data.top.length > 0 && (
                <div className="rk-below">You are ranked {data.you.rank} of {data.total}, below this list.</div>
              )}
              {data.you && user?.rank_hidden && (
                <div className="rk-below">You&apos;re hidden from leaderboards, so you only see your own rank. Change it in Me.</div>
              )}
            </section>
          </>
        )}
      </div>
    </div>
  );
}
