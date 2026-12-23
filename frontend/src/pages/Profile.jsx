import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  GraduationCap, Bell, CreditCard, UserRound, LifeBuoy,
  ChevronRight, Copy, LogOut, WifiOff, CircleAlert, Trophy, UsersRound,
  ShieldCheck, FileText, Undo2, Tag, Mail, Info,
} from 'lucide-react';
import { LEGAL_LINKS, PLAN_NAMES as PLAN_LABEL, packExpired, testsLeft } from '../legal/facts';
import { useAuth } from '../hooks/useAuth';
import { userAPI, examAPI, rankingsAPI } from '../api';
import { examLabel as labelOf } from './shared';
import ExamSelect from '../components/ExamSelect';
import DeleteAccount from '../components/DeleteAccount';
import ChangePassword from '../components/ChangePassword';
import { useLogoutConfirm } from '../hooks/useLogoutConfirm';
import { useCatalogue } from '../lib/catalogue';
import { MULTI_LANGUAGE, BILLING_VISIBLE } from '../config';
import toast from 'react-hot-toast';
import '../styles/screens-result.css';
import '../styles/screens-rankings.css';

// ── ME (§13) ──────────────────────────────────────────────────────────────────
//
// A dark header block, one preparation card, and a settings list.
//
// No streak. `users.streak` only moves on a fresh login, so it is wrong on
// every screen that has ever shown it, and a wrong streak on the profile is a
// number a student will plan around.
//
// "Download settings" from the mockup is not here: there is no offline
// download in this product, and a settings row that opens nothing is the kind
// of unfinished edge the redesign exists to remove.

const LEGAL_ICON = { '/privacy': ShieldCheck, '/terms': FileText, '/refund': Undo2, '/pricing': Tag, '/contact': Mail, '/about': Info };
const LEGAL_ROWS = LEGAL_LINKS.map(l => ({ ...l, icon: LEGAL_ICON[l.to] || FileText }));

// One page is enough for every real account today; if it ever is not, the card
// says which tests the numbers cover rather than quietly under-reporting.
const PAGE = 100;

export default function Profile() {
  const { user, refreshUser } = useAuth();
  const { askLogout, logoutDialog } = useLogoutConfirm();
  useCatalogue();   // so the exam name in the header updates when the catalogue arrives
  const navigate = useNavigate();

  const [prep, setPrep] = useState(null);
  const [status, setStatus] = useState('loading');  // loading | ready | error
  const [offlineFail, setOfflineFail] = useState(false);
  const [online, setOnline] = useState(() => (typeof navigator === 'undefined' ? true : navigator.onLine !== false));
  const [open, setOpen] = useState(null);           // 'exam' | 'rank' | 'account'
  const [states, setStates] = useState([]);
  const [rk, setRk] = useState({ state: user?.state || '', hidden: !!user?.rank_hidden });
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    name: user?.name || '',
    exam: (user?.target_exams || [])[0] || 'jee',
    preferred_language: user?.preferred_language || 'en',
  });

  const load = () => {
    setStatus('loading');
    setOfflineFail(false);
    examAPI.attempts({ limit: PAGE })
      .then(({ data }) => {
        const rows = data.attempts || [];
        const answered = rows.reduce((n, a) => n + (a.answered_questions || 0), 0);
        const correct = rows.reduce((n, a) => n + (a.correct_count || 0), 0);
        setPrep({
          tests: data.total ?? rows.length,
          counted: rows.length,
          answered,
          accuracy: answered ? Math.round((correct / answered) * 100) : null,
        });
        setStatus('ready');
      })
      .catch(err => {
        setOfflineFail(!err.response && navigator.onLine === false);
        setStatus('error');
      });
  };

  useEffect(() => { load(); }, []);

  // The Mentors row only exists while the server flag is on. Fails closed: if
  // this call fails the row simply is not shown.
  const [mentorship, setMentorship] = useState(false);
  useEffect(() => { userAPI.dashboard().then(r => setMentorship(!!r.data.mentorship_enabled)).catch(() => {}); }, []);

  // The code of the friend this account signed up with, if any (GET /user/profile; the code only, never who they are).
  const [referredBy, setReferredBy] = useState(null);
  useEffect(() => { userAPI.profile().then(r => setReferredBy(r.data.referred_by_code || null)).catch(() => {}); }, []);

  useEffect(() => {
    setForm(f => ({
      ...f,
      name: user?.name || f.name,
      exam: (user?.target_exams || [])[0] || f.exam,
      preferred_language: user?.preferred_language || f.preferred_language,
    }));
  }, [user]);

  useEffect(() => { setRk({ state: user?.state || '', hidden: !!user?.rank_hidden }); }, [user]);
  // The allow-list comes from the server (single source), fetched when the panel opens.
  useEffect(() => {
    if (open === 'rank' && !states.length) rankingsAPI.states().then(r => setStates(r.data.states || [])).catch(() => {});
  }, [open, states.length]);

  const saveRank = async () => {
    if (saving) return;
    setSaving(true);
    try {
      await userAPI.updateProfile({ state: rk.state || null, rank_hidden: rk.hidden });
      await refreshUser();
      toast.success('Saved');
      setOpen(null);
    } catch (err) { toast.error(err.response?.data?.error || 'Could not save. Please try again.'); }
    setSaving(false);
  };

  useEffect(() => {
    const up = () => setOnline(true);
    const down = () => setOnline(false);
    window.addEventListener('online', up);
    window.addEventListener('offline', down);
    return () => { window.removeEventListener('online', up); window.removeEventListener('offline', down); };
  }, []);

  const save = async () => {
    if (saving) return;
    setSaving(true);
    try {
      // The other target exams are kept; only the primary one moves to the front.
      const rest = (user?.target_exams || []).filter(e => e !== form.exam);
      await userAPI.updateProfile({
        name: form.name.trim() || user?.name,
        preferred_language: form.preferred_language,
        target_exams: [form.exam, ...rest].slice(0, 20), // the server takes at most 20; an older account with more is trimmed here, not locked out
      });
      await refreshUser();
      toast.success('Saved');
      setOpen(null);
    } catch (err) { toast.error(err?.response?.data?.error || 'Could not save. Please try again.'); }
    setSaving(false);
  };

  const toggle = (key) => setOpen(o => (o === key ? null : key));
  const examLabel = labelOf(form.exam);

  const Row = ({ icon: Icon, label, onClick, expandable, expanded }) => (
    <button
      type="button"
      className="me-row"
      onClick={onClick}
      aria-expanded={expandable ? expanded : undefined}
    >
      <Icon size={19} className="me-row-icon" aria-hidden="true" />
      <span className="me-row-label">{label}</span>
      <ChevronRight size={18} className="me-row-chev" aria-hidden="true" />
    </button>
  );

  return (
    <div className="me">
      <div className="me-top">
        <div className="me-avatar" aria-hidden="true">{(user?.name || '?').trim()[0]?.toUpperCase()}</div>
        <div className="me-who">
          <div className="me-name">{user?.name || 'Your account'}</div>
          <div className="me-sub">{examLabel} · {(packExpired(user) ? 'Free' : PLAN_LABEL[user?.plan_type]) || 'Free'} plan</div>
        </div>
      </div>

      <div className="me-body">
        <div className="me-col me-col-a">
        {!online && (
          <div className="rs-note" role="status">
            <WifiOff size={18} aria-hidden="true" />
            You are offline. Settings changes won&apos;t save until you reconnect.
          </div>
        )}

        <section className="me-card">
          <h2 className="me-card-title">My preparation</h2>

          {status === 'loading' && (
            <div className="me-stats">
              {[0, 1, 2].map(i => <div key={i} className="sk-box" style={{ height: 48 }} />)}
            </div>
          )}

          {status === 'error' && (
            <div className="rs-note">
              {offlineFail ? <WifiOff size={18} aria-hidden="true" /> : <CircleAlert size={18} aria-hidden="true" />}
              {offlineFail ? "You're offline, so this is unavailable." : "Couldn't load your preparation."}
              <button type="button" onClick={load}>Retry</button>
            </div>
          )}

          {status === 'ready' && prep.tests === 0 && (
            <div className="rs-empty">
              <div className="rs-empty-title">No tests yet</div>
              <div className="rs-empty-sub">Your first mock test fills this in.</div>
            </div>
          )}

          {status === 'ready' && prep.tests > 0 && (
            <>
              <div className="me-stats">
                <div className="me-stat"><div className="me-stat-n">{prep.tests}</div><div className="me-stat-l">Tests completed</div></div>
                <div className="me-stat"><div className="me-stat-n">{prep.answered}</div><div className="me-stat-l">Questions attempted</div></div>
                <div className="me-stat"><div className="me-stat-n">{prep.accuracy === null ? '—' : `${prep.accuracy}%`}</div><div className="me-stat-l">Accuracy</div></div>
              </div>
              {prep.counted < prep.tests && (
                <div className="me-card-note">Questions and accuracy cover your last {prep.counted} tests.</div>
              )}
              {/* Two different numbers live in this app. Accuracy is right answers out of questions attempted; the score on a test
                  is marks (wrong answers subtract, floored at 0), so a test can score 0% with a non-zero accuracy. */}
              <div className="me-card-note">Accuracy is right answers out of the questions you attempted. A test&apos;s score is marks, so negative marking can make it lower.</div>
            </>
          )}
        </section>

        </div>
        <div className="me-col me-col-b">
        <div className="me-list">
          <Row icon={GraduationCap} label="Exam settings" expandable expanded={open === 'exam'} onClick={() => toggle('exam')} />
          {open === 'exam' && (
            <div className="me-panel">
              <div className="me-field">
                <label htmlFor="me-exam">Target exam</label>
                <ExamSelect id="me-exam" value={form.exam} onChange={exam => setForm(f => ({ ...f, exam }))} pinned={user?.target_exams || []} />
              </div>
              {MULTI_LANGUAGE && (
                <div className="me-field">
                  <label htmlFor="me-lang">Paper language</label>
                  <select id="me-lang" value={form.preferred_language} onChange={e => setForm(f => ({ ...f, preferred_language: e.target.value }))}>
                    <option value="en">English</option>
                    <option value="hi">हिंदी</option>
                  </select>
                </div>
              )}
              <button type="button" className="me-btn me-btn-primary" disabled={saving} onClick={save}>
                {saving ? 'Saving…' : 'Save'}
              </button>
            </div>
          )}

          <Row icon={Trophy} label="Rankings" expandable expanded={open === 'rank'} onClick={() => toggle('rank')} />
          {open === 'rank' && (
            <div className="me-panel">
              <div className="me-field">
                <label htmlFor="me-state">State</label>
                <select id="me-state" value={rk.state} onChange={e => setRk(k => ({ ...k, state: e.target.value }))}>
                  <option value="">Not set</option>
                  {/* Keep the saved value selectable while the list is still loading */}
                  {!states.length && rk.state && <option value={rk.state}>{rk.state}</option>}
                  {states.map(s => <option key={s} value={s}>{s}</option>)}
                </select>
              </div>
              <div className="rk-hint">Used only for your state ranking among RankDesk students.</div>
              <label className="rk-toggle">
                <input type="checkbox" checked={rk.hidden} onChange={e => setRk(k => ({ ...k, hidden: e.target.checked }))} />
                <span>Hide me from leaderboards</span>
              </label>
              <div className="rk-hint">You still see your own rank. Others never see you in a list.</div>
              <button type="button" className="me-btn me-btn-primary" disabled={saving} onClick={saveRank}>
                {saving ? 'Saving…' : 'Save'}
              </button>
            </div>
          )}

          <Row icon={Bell} label="Notifications" onClick={() => navigate('/notifications')} />
          {BILLING_VISIBLE && <Row icon={CreditCard} label="Plan & billing" onClick={() => navigate('/billing')} />}
          {mentorship && <Row icon={UsersRound} label="Mentors" onClick={() => navigate('/mentors')} />}

          <Row icon={UserRound} label="Account" expandable expanded={open === 'account'} onClick={() => toggle('account')} />
          {open === 'account' && (
            <div className="me-panel">
              <div className="me-field">
                <label htmlFor="me-name">Your name</label>
                <input id="me-name" value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))} />
              </div>
              <div className="me-kv"><span>Email</span><b>{user?.email}</b></div>
              <div className="me-kv"><span>Tests left</span><b>{testsLeft(user)}</b></div>
              {user?.referral_code && (
                <div className="me-kv">
                  <span>Referral code</span>
                  <button
                    type="button"
                    className="me-btn"
                    onClick={() => { navigator.clipboard?.writeText(user.referral_code); toast.success('Code copied'); }}
                  >
                    <Copy size={16} aria-hidden="true" /> {user.referral_code}
                  </button>
                </div>
              )}
              {referredBy && <div className="me-kv"><span>Joined with referral code</span><b>{referredBy}</b></div>}
              <button type="button" className="me-btn me-btn-primary" disabled={saving} onClick={save}>
                {saving ? 'Saving…' : 'Save'}
              </button>
              <ChangePassword />
            </div>
          )}

          <Row icon={LifeBuoy} label="Help & community" onClick={() => navigate('/forum')} />
        </div>
        </div>
        <div className="me-col me-col-c">
        {/* Public pages: the Play Store needs an in-app privacy link, and every one of these
            works signed out. */}
        <section aria-labelledby="me-legal">
          <h2 className="me-card-title" id="me-legal" style={{ marginBottom: 'var(--s2)' }}>Legal &amp; policies</h2>
          <div className="me-list">
            {LEGAL_ROWS.map(({ to, label, icon: Icon }) => (
              <button key={to} type="button" className="me-row" onClick={() => navigate(to)}>
                <Icon size={19} className="me-row-icon" aria-hidden="true" />
                <span className="me-row-label">{label}</span>
                <ChevronRight size={18} className="me-row-chev" aria-hidden="true" />
              </button>
            ))}
          </div>
        </section>

        <DeleteAccount />

        {/* At the very bottom, below the legal links and the Danger zone, and always behind a confirmation. The laptop sidebar has its own. */}
        <button type="button" className="me-btn me-btn-danger me-logout" onClick={askLogout}>
          <LogOut size={16} aria-hidden="true" /> Log out
        </button>
        </div>
      </div>
      {logoutDialog}
    </div>
  );
}
