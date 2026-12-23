import { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import { ChevronRight } from 'lucide-react';
import { userAPI } from '../api';
import { useAuth } from '../hooks/useAuth';
import { notificationDestination } from '../config';
import Sheet from '../components/Sheet';
import '../styles/screens-home.css';

// The last list shown, per account. Reopening the screen paints it at once and refreshes underneath,
// instead of an empty screen for as long as the request takes on a bad connection.
let cache = { uid: null, list: null };

// The button in the detail sheet names where it goes, so the tap is a choice and never a surprise.
const goLabel = (to) => (to.startsWith('/results/') ? 'Open result' : to.startsWith('/test-instructions') ? 'Open test' : to.startsWith('/forum') ? 'Open post'
  : { '/my-tests': 'Open my tests', '/dashboard': 'Go to Home', '/billing': 'Open plans & billing', '/contests': 'Open contests', '/mentors': 'Open mentors', '/profile': 'Open my profile' }[to] || 'Open');
// Always IST: the times the server writes into the text are IST, so the row's own time must agree with them whatever the phone's zone is.
const istFull = (d) => new Date(d).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true }) + ' IST';

// Same footprint as a real row (card, 24px icon, two lines of text), so nothing jumps when the data lands.
function ListSkeleton() {
  return (
    <div role="status" aria-label="Loading notifications">
      {[0, 1, 2, 3].map(i => (
        <div key={i} className="card mb-8" aria-hidden="true">
          <div className="flex gap-12">
            <span className="ui-sk" style={{ width: 24, height: 24, borderRadius: 999, flexShrink: 0 }} />
            <div style={{ flex: 1 }}>
              <span className="ui-sk" style={{ width: '55%', height: 14, marginBottom: 10 }} />
              <span className="ui-sk" style={{ width: '90%', height: 12, marginBottom: 10 }} />
              <span className="ui-sk" style={{ width: '35%', height: 10 }} />
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

// ── NOTIFICATIONS ─────────────────────────────────────────────────────────────
export default function Notifications() {
  const { user } = useAuth();
  const uid = user?.id;
  const [notifs, setNotifs] = useState(cache.uid === uid ? cache.list : null); // null = nothing to show yet
  const [failed, setFailed] = useState(false);
  const [detail, setDetail] = useState(null); // the notification open in the sheet
  const readIds = useRef(new Set()); // read here but possibly not yet on the server: a slow GET must not undo it
  const navigate = useNavigate();

  const show = (list) => { cache = { uid, list }; setNotifs(list); };
  const fetchList = () => userAPI.notifications()
    .then(r => show(r.data.notifications.map(n => readIds.current.has(n.id) ? { ...n, is_read: true } : n)))
    .catch(() => setFailed(true));
  useEffect(() => { fetchList(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const retry = () => { setFailed(false); fetchList(); };

  // The sidebar polls every 2 minutes — tell it now, so the bell badge clears
  // as soon as something is read instead of lingering.
  const announceRead = () => window.dispatchEvent(new Event('pp-notifications-read'));

  // Optimistic: the UI changes first and the request follows. If it fails the same ids go back to unread.
  const setRead = (ids, read) => {
    ids.forEach(id => (read ? readIds.current.add(id) : readIds.current.delete(id)));
    show((cache.list || []).map(n => ids.includes(n.id) ? { ...n, is_read: read } : n));
  };

  const markAll = () => {
    const ids = (notifs || []).filter(n => !n.is_read).map(n => n.id);
    if (!ids.length) return;
    setRead(ids, true);
    userAPI.markAllRead().then(announceRead).catch(() => { setRead(ids, false); toast.error('Could not mark them as read. Try again.', { id: 'notif-read' }); });
  };

  // Tapping a row reads it in place (a sheet); it never leaves the screen by itself. The sheet's own button goes to the related screen.
  // Mark read in the background: a slow or failed PUT must not hold the tap hostage.
  const open = (n) => {
    if (!n.is_read) {
      setRead([n.id], true);
      userAPI.markRead(n.id).then(announceRead).catch(() => setRead([n.id], false));
    }
    setDetail(n);
  };

  const ICONS = { exam_reminder: '⏰', result_ready: '📊', contest_result: '🏆', plan_expiry: '⚠', referral_bonus: '🎁', badge_earned: '🏅', system: 'ℹ️' };

  // Shared with push-notification taps — see config.js. null = nowhere to go: the sheet then has only Close.
  const detailTo = detail ? notificationDestination(detail.type, detail.metadata || {}) : null;

  return (
    <div className="page-container">
      <div className="flex-between mb-24">
        <div><div className="page-title">🔔 NOTIFICATIONS</div><div className="page-sub">{notifs ? `${notifs.filter(n => !n.is_read).length} unread` : ' '}</div></div>
        {notifs?.some(n => !n.is_read) && <button className="btn btn-secondary btn-sm" onClick={markAll}>Mark all read</button>}
      </div>
      {notifs === null ? (
        failed ? (
          <div className="card text-center" style={{ padding: 40 }} role="alert">
            <div style={{ fontSize: 40 }}>📡</div>
            <div className="bold mt-12">Could not load notifications</div>
            <div className="text-muted text-sm mt-4">Check your connection and try again.</div>
            <button className="btn btn-secondary btn-sm mt-12" onClick={retry}>Retry</button>
          </div>
        ) : <ListSkeleton />
      ) : notifs.length === 0 ? (
        <div className="card text-center" style={{ padding: 60 }}><div style={{ fontSize: 48 }}>🔔</div><div className="text-muted mt-12">No notifications yet</div></div>
      ) : notifs.map(n => (
        // Read rows look normal (full opacity); UNREAD rows carry the accent border and a dot.
        <div key={n.id} className="card mb-8" role="button" tabIndex={0} aria-label={`${n.is_read ? '' : 'Unread. '}${n.title}`}
          style={{ borderColor: n.is_read ? 'var(--border)' : 'var(--accent)', borderWidth: n.is_read ? 1 : 2, cursor: 'pointer' }}
          onClick={() => open(n)} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(n); } }}>
          <div className="flex gap-12">
            <span style={{ fontSize: 24, flexShrink: 0 }}>{ICONS[n.type] || 'ℹ️'}</span>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div className="bold text-sm">{n.title}</div>
              <div className="text-muted text-sm mt-4" style={{ display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>{n.body}</div>
              <div className="text-xs text-muted mt-8">{istFull(n.created_at)}</div>
            </div>
            {!n.is_read && <div aria-hidden="true" style={{ width: 10, height: 10, borderRadius: '50%', background: 'var(--accent)', flexShrink: 0, marginTop: 5 }} />}
            <span style={{ width: 18, flexShrink: 0, marginTop: 2 }}><ChevronRight size={18} className="text-muted" aria-hidden="true" /></span>
          </div>
        </div>
      ))}

      {detail && (
        <Sheet title={detail.title} onClose={() => setDetail(null)} label="Notification">
          <div className="text-xs text-muted">{istFull(detail.created_at)}</div>
          <div style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', lineHeight: 1.5 }}>{detail.body}</div>
          <div className="pp-sheet-actions">
            {detailTo && <button type="button" className="pp-btn pp-btn-primary" onClick={() => { setDetail(null); navigate(detailTo); }}>{goLabel(detailTo)}</button>}
            <button type="button" className={`pp-btn ${detailTo ? 'pp-btn-ghost' : 'pp-btn-primary'}`} onClick={() => setDetail(null)}>Close</button>
          </div>
        </Sheet>
      )}
    </div>
  );
}
