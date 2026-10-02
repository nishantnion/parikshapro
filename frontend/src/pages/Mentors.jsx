import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { ChevronLeft, ChevronRight, X, UsersRound, WifiOff, CircleAlert, Clock, Check, LoaderCircle, Languages, Award } from 'lucide-react';
import toast from 'react-hot-toast';
import { mentorAPI } from '../api';
import { EXAM_LABELS } from './shared';
import '../styles/screens-home.css';
import '../styles/screens-mentor.css';

// ── MENTORS ───────────────────────────────────────────────────────────────────
// A request is a short message to the founder, who arranges anything beyond it
// off the platform. There is no payment, no booking and no chat here, and the
// copy must never imply there is. Every mentor on this screen was added by hand
// by the founder; when there are none the screen says so (docs/mentorship.md).
//
// Four states, as the design system requires: loading (skeletons), empty,
// error with retry, offline.

const MIN = 10, MAX = 500, MAX_PENDING = 3;
const examLabel = (id) => EXAM_LABELS[id] || String(id).toUpperCase();
const STATUS_LABEL = { pending: 'Request sent', accepted: 'Accepted', declined: 'Not taken up', completed: 'Completed' };

const useOnline = () => {
  const [online, setOnline] = useState(() => (typeof navigator === 'undefined' ? true : navigator.onLine));
  useEffect(() => {
    const on = () => setOnline(true), off = () => setOnline(false);
    window.addEventListener('online', on); window.addEventListener('offline', off);
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off); };
  }, []);
  return online;
};

function Avatar({ mentor, size = 'md' }) {
  const [broken, setBroken] = useState(false);
  return (
    <span className={`mn-avatar mn-avatar-${size}`} aria-hidden="true">
      {mentor.photo_url && !broken
        ? <img src={mentor.photo_url} alt="" loading="lazy" onError={() => setBroken(true)} />
        : (mentor.name || '?').trim()[0]?.toUpperCase()}
    </span>
  );
}

function ListSkeleton() {
  return (
    <ul className="mn-list" role="status" aria-label="Loading mentors">
      {[0, 1, 2].map(i => (
        <li key={i} className="mn-card" style={{ cursor: 'default' }} aria-hidden="true">
          <span className="ui-sk mn-avatar mn-avatar-md" />
          <span className="mn-main">
            <span className="ui-sk" style={{ height: 16, width: '55%' }} />
            <span className="ui-sk" style={{ height: 13, width: '85%', marginTop: 8 }} />
            <span className="ui-sk" style={{ height: 24, width: '40%', marginTop: 10 }} />
          </span>
        </li>
      ))}
    </ul>
  );
}

// The sheet. Owns the draft message; everything else comes from the page.
function MentorSheet({ mentor, mine, pendingCount, online, onClose, onSent }) {
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [err, setErr] = useState('');
  const closeRef = useRef(null);

  const pending = mine.find(r => r.mentor_id === mentor.id && r.status === 'pending');
  const past = mine.filter(r => r.mentor_id === mentor.id && r.status !== 'pending');
  const len = text.trim().length;
  const atCap = pendingCount >= MAX_PENDING;
  const canSend = online && !sending && !atCap && len >= MIN && len <= MAX;

  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const send = async () => {
    if (!canSend) return;
    setSending(true); setErr('');
    try {
      const { data } = await mentorAPI.request(mentor.id, { message: text.trim() });
      toast.success('Request sent');
      onSent(data.request);
    } catch (e) {
      const s = e.response?.status, msg = e.response?.data?.error;
      if (s === 409) onSent(null);               // the server's view won: reload it
      setErr(s === 403 ? 'Mentorship is not open right now.' : msg || (e.response ? 'Could not send. Please try again.' : "Couldn't reach the server. Check your connection and try again."));
    }
    setSending(false);
  };

  return (
    <div className="mn-scrim" onClick={onClose}>
      <div className="mn-sheet" role="dialog" aria-modal="true" aria-label={mentor.name} onClick={e => e.stopPropagation()}>
        <div className="mn-sheet-head">
          <div className="mn-sheet-grab" aria-hidden="true" />
          <button type="button" ref={closeRef} className="mn-close" aria-label="Close" onClick={onClose}><X size={22} strokeWidth={1.9} /></button>
        </div>

        <div className="mn-sheet-body">
          <div className="mn-who">
            <Avatar mentor={mentor} size="lg" />
            <div className="mn-who-text">
              <h2 className="mn-name">{mentor.name}</h2>
              {mentor.headline && <div className="mn-headline">{mentor.headline}</div>}
            </div>
          </div>

          <div className="mn-chips">{mentor.exams.map(id => <span key={id} className="mn-chip">{examLabel(id)}</span>)}</div>
          {mentor.experience && <div className="mn-meta"><Award size={16} aria-hidden="true" /><span>{mentor.experience}</span></div>}
          {mentor.languages.length > 0 && <div className="mn-meta"><Languages size={16} aria-hidden="true" /><span>{mentor.languages.join(', ')}</span></div>}
          {mentor.bio && <p className="mn-bio">{mentor.bio}</p>}

          {past.length > 0 && (
            <div className="mn-past">
              {past.slice(0, 3).map(r => (
                <div key={r.id} className="mn-past-row">
                  <span className={`mn-status mn-status-${r.status}`}>{STATUS_LABEL[r.status]}</span>
                  <span className="mn-past-date">{new Date(r.updated_at || r.created_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}</span>
                </div>
              ))}
            </div>
          )}

          <div className="mn-req">
            {pending ? (
              <div className="mn-pending" role="status">
                <div className="mn-pending-title"><Clock size={18} aria-hidden="true" /> Request sent, waiting for a reply</div>
                <div className="mn-pending-msg">&ldquo;{pending.message}&rdquo;</div>
                <div className="mn-note">You&apos;ll get a notification here when it&apos;s answered.</div>
              </div>
            ) : (
              <>
                <label className="mn-label" htmlFor="mn-msg">Request a session</label>
                <textarea
                  id="mn-msg" className="mn-textarea" rows={4} maxLength={MAX} value={text}
                  placeholder="Tell them where you are with your prep and what you want help with."
                  onChange={e => { setText(e.target.value); if (err) setErr(''); }}
                />
                <div className="mn-count" aria-live="polite">{len < MIN ? `${MIN - len} more characters needed` : `${text.length}/${MAX}`}</div>
                {atCap && <div className="mn-error" role="alert">You have {MAX_PENDING} requests waiting. Wait for a reply before sending more.</div>}
                {!online && <div className="mn-error" role="alert">You&apos;re offline. Connect to send.</div>}
                {err && <div className="mn-error" role="alert">{err}</div>}
                <button type="button" className="ui-btn" disabled={!canSend} onClick={send}>
                  {sending ? <><LoaderCircle size={18} className="ui-spin" aria-hidden="true" /> Sending…</> : 'Send request'}
                </button>
                <div className="mn-note">This goes to the ParikshaPro team. Nothing is booked or charged. You&apos;ll get a notification here when it&apos;s answered.</div>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export default function Mentors() {
  const navigate = useNavigate();
  const online = useOnline();
  const [mentors, setMentors] = useState([]);
  const [mine, setMine] = useState([]);
  const [status, setStatus] = useState('loading');   // loading | ready | error
  const [filter, setFilter] = useState('all');
  const [open, setOpen] = useState(null);            // mentor id
  const wasOnline = useRef(online);

  const load = useCallback(() => {
    setStatus('loading');
    // The list is what the screen is for; the student's own requests only
    // decorate it, so their failure must not take the whole screen down.
    Promise.all([
      mentorAPI.list(),
      mentorAPI.mine().catch(() => ({ data: { requests: [] } })),
    ]).then(([m, r]) => {
      setMentors(m.data.mentors || []);
      setMine(r.data.requests || []);
      setStatus('ready');
    }).catch(() => setStatus('error'));
  }, []);

  useEffect(() => { load(); }, [load]);
  useEffect(() => { if (online && !wasOnline.current && status === 'error') load(); wasOnline.current = online; }, [online, status, load]);

  const exams = useMemo(() => [...new Set(mentors.flatMap(m => m.exams))], [mentors]);
  const shown = filter === 'all' ? mentors : mentors.filter(m => m.exams.includes(filter));
  const pendingCount = mine.filter(r => r.status === 'pending').length;
  const current = mentors.find(m => m.id === open);
  const latest = (id) => mine.find(r => r.mentor_id === id); // newest first from the API

  const afterSend = (request) => {
    if (request) setMine(rs => [request, ...rs]);
    else mentorAPI.mine().then(r => setMine(r.data.requests || [])).catch(() => {});
  };

  return (
    <div className="ui-screen">
      <div className="ui-wrap">
        <header className="mn-head">
          <button type="button" className="mn-back" aria-label="Go back" onClick={() => (window.history.state?.idx > 0 ? navigate(-1) : navigate('/profile', { replace: true }))}>
            <ChevronLeft size={24} strokeWidth={2} />
          </button>
          <h1 className="mn-title">Mentors</h1>
        </header>

        {status === 'ready' && mentors.length > 0 && (
          <p className="mn-intro">People who have been through these exams. Pick one and send a short request. We&apos;ll notify you here when it&apos;s answered.</p>
        )}

        {status === 'ready' && exams.length > 1 && (
          <div className="mn-filters" role="group" aria-label="Filter by exam">
            {['all', ...exams].map(id => (
              <button key={id} type="button" className="mn-pill" aria-pressed={filter === id} onClick={() => setFilter(id)}>
                {id === 'all' ? 'All' : examLabel(id)}
              </button>
            ))}
          </div>
        )}

        {status === 'loading' && <ListSkeleton />}

        {status === 'error' && (
          <div className="ui-card">
            <div className="ui-state" role="alert">
              <div className="ui-state-icon warn">{online ? <CircleAlert size={24} strokeWidth={1.8} /> : <WifiOff size={24} strokeWidth={1.8} />}</div>
              <div className="ui-state-title">{online ? "Couldn't load mentors" : "You're offline"}</div>
              <div className="ui-state-sub">{online ? 'Something went wrong on our side. Please try again.' : 'Connect to the internet to see mentors.'}</div>
              <button type="button" className="ui-btn" onClick={load}>Try again</button>
            </div>
          </div>
        )}

        {status === 'ready' && mentors.length === 0 && (
          <div className="ui-card">
            <div className="ui-state">
              <div className="ui-state-icon"><UsersRound size={24} strokeWidth={1.8} /></div>
              <div className="ui-state-title">Mentors are being onboarded</div>
              <div className="ui-state-sub">We&apos;ll tell you when sessions open.</div>
            </div>
          </div>
        )}

        {status === 'ready' && mentors.length > 0 && shown.length === 0 && (
          <div className="ui-card"><div className="ui-state"><div className="ui-state-title">No mentors for {examLabel(filter)} yet</div><button type="button" className="ui-btn-outline" onClick={() => setFilter('all')}>Show all</button></div></div>
        )}

        {status === 'ready' && shown.length > 0 && (
          <ul className="mn-list">
            {shown.map(m => {
              const r = latest(m.id);
              return (
                <li key={m.id}>
                  <button type="button" className="mn-card" onClick={() => setOpen(m.id)}>
                    <Avatar mentor={m} />
                    <span className="mn-main">
                      <span className="mn-name">{m.name}</span>
                      {m.headline && <span className="mn-headline">{m.headline}</span>}
                      <span className="mn-chips">{m.exams.map(id => <span key={id} className="mn-chip">{examLabel(id)}</span>)}</span>
                      {(m.experience || m.languages.length > 0) && (
                        <span className="mn-sub">{[m.experience, m.languages.join(', ')].filter(Boolean).join(' · ')}</span>
                      )}
                      {r && <span className={`mn-status mn-status-${r.status}`}>{r.status === 'pending' ? <Clock size={13} aria-hidden="true" /> : r.status === 'accepted' || r.status === 'completed' ? <Check size={13} aria-hidden="true" /> : null}{STATUS_LABEL[r.status]}</span>}
                    </span>
                    <ChevronRight size={18} className="mn-chev" aria-hidden="true" />
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {current && (
        <MentorSheet
          mentor={current} mine={mine} pendingCount={pendingCount} online={online}
          onClose={() => setOpen(null)} onSent={afterSend}
        />
      )}
    </div>
  );
}
