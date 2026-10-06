import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { userAPI } from '../api';
import { ChevronRight } from 'lucide-react';
import { notificationDestination } from '../config';

// ── NOTIFICATIONS ─────────────────────────────────────────────────────────────
export default function Notifications() {
  const [notifs, setNotifs] = useState([]);
  const navigate = useNavigate();

  useEffect(() => { userAPI.notifications().then(r => setNotifs(r.data.notifications)); }, []);

  // The sidebar polls every 2 minutes — tell it now, so the bell badge clears
  // as soon as something is read instead of lingering.
  const announceRead = () => window.dispatchEvent(new Event('pp-notifications-read'));

  const markRead = async (id) => {
    await userAPI.markRead(id);
    setNotifs(ns => ns.map(n => n.id === id ? { ...n, is_read: true } : n));
    announceRead();
  };

  const markAll = async () => {
    await userAPI.markAllRead();
    setNotifs(ns => ns.map(n => ({ ...n, is_read: true })));
    announceRead();
  };

  // Every notification is about something — tapping it should open that thing

  // Navigate first, mark read in the background: a slow or failed PUT must not hold the tap hostage.
  const open = (n, to) => {
    if (!n.is_read) markRead(n.id).catch(() => {});
    navigate(to);
  };

  const ICONS = { exam_reminder: '⏰', result_ready: '📊', contest_result: '🏆', plan_expiry: '⚠', referral_bonus: '🎁', badge_earned: '🏅', system: 'ℹ️' };

  return (
    <div className="page-container">
      <div className="flex-between mb-24">
        <div><div className="page-title">🔔 NOTIFICATIONS</div><div className="page-sub">{notifs.filter(n => !n.is_read).length} unread</div></div>
        {notifs.some(n => !n.is_read) && <button className="btn btn-secondary btn-sm" onClick={markAll}>Mark all read</button>}
      </div>
      {notifs.length === 0 ? (
        <div className="card text-center" style={{ padding: 60 }}><div style={{ fontSize: 48 }}>🔔</div><div className="text-muted mt-12">No notifications yet</div></div>
      ) : notifs.map(n => {
        // Shared with push-notification taps — see config.js. null = nowhere to go, so it is not made to look tappable.
        const to = notificationDestination(n.type, n.metadata || {});
        const tap = to ? { role: 'link', tabIndex: 0, onClick: () => open(n, to), onKeyDown: e => { if (e.key === 'Enter') open(n, to); } } : {};
        return (
        <div key={n.id} className="card mb-8" style={{ borderColor: !n.is_read ? 'var(--accent)' : 'var(--border)', opacity: n.is_read ? 0.7 : 1, cursor: to ? 'pointer' : 'default' }} {...tap}>
          <div className="flex gap-12">
            <span style={{ fontSize: 24, flexShrink: 0 }}>{ICONS[n.type] || 'ℹ️'}</span>
            <div style={{ flex: 1 }}>
              <div className="bold text-sm">{n.title}</div>
              <div className="text-muted text-sm mt-4">{n.body}</div>
              <div className="text-xs text-muted mt-8">{new Date(n.created_at).toLocaleString('en-IN')}</div>
            </div>
            {!n.is_read && <div style={{ width: 8, height: 8, borderRadius: '50%', background: 'var(--accent)', flexShrink: 0, marginTop: 6 }} />}
            {to && <ChevronRight size={18} className="text-muted" style={{ flexShrink: 0, marginTop: 2 }} aria-hidden="true" />}
          </div>
        </div>
        );
      })}
    </div>
  );
}
