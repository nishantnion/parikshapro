import { useState, useEffect } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';
import { userAPI } from '../api';
import { BILLING_VISIBLE } from '../config';
import { PLAN_NAMES, tutorAllowed, packExpired, testsLeft } from '../legal/facts';
import usePlans from '../hooks/usePlans';
import useContestsEnabled from '../hooks/useContestsEnabled';
import { useLogoutConfirm } from '../hooks/useLogoutConfirm';

const NAV = [
  { label: 'Main', items: [
    { path: '/dashboard', icon: '⚡', label: 'Dashboard' },
    { path: '/schedule', icon: '🚀', label: 'New Test' },
    { path: '/my-tests', icon: '📋', label: 'My Tests' },
    { path: '/contests', icon: '🏆', label: 'Contests' },
  ]},
  { label: 'Learn', items: [
    { path: '/study', icon: '📚', label: 'Study Notes' },
    { path: '/ai-tutor', icon: '🤖', label: 'AI Tutor' },
    { path: '/forum', icon: '💬', label: 'Forum' },
  ]},
  { label: 'Account', items: [
    { path: '/notifications', icon: '🔔', label: 'Notifications', badge: true },
    ...(!BILLING_VISIBLE ? [] : [{ path: '/billing', icon: '💳', label: 'Billing' }]),
    { path: '/profile', icon: '👤', label: 'Profile' },
  ]},
];

export default function Sidebar({ theme, toggleTheme, open = false, onNavigate }) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [unread, setUnread] = useState(0);
  const plans = usePlans();   // the tutor entry shows a lock when the plan table says this account does not have it
  const contestsOn = useContestsEnabled();   // Contests stay out of the menu while the flag is off, like on the dashboard

  useEffect(() => {
    if (!user) return;

    const refresh = () => userAPI.notifications()
      .then(({ data }) => setUnread(data.notifications.filter(n => !n.is_read).length))
      .catch(() => {});

    refresh();

    // Every 2 minutes, and only while the tab is visible. At 30s this alone
    // burned a third of the request budget with the app sitting idle.
    const interval = setInterval(() => { if (!document.hidden) refresh(); }, 120000);

    // The notifications page fires this after marking read, so the badge
    // clears immediately instead of waiting for the next poll.
    window.addEventListener('pp-notifications-read', refresh);

    return () => {
      clearInterval(interval);
      window.removeEventListener('pp-notifications-read', refresh);
    };
  }, [user]);

  // On mobile the sidebar is a drawer — every navigation must close it
  const go = (path) => { navigate(path); onNavigate?.(); };

  const { askLogout, logoutDialog } = useLogoutConfirm();

  return (
    <div className={`sidebar${open ? ' sidebar-open' : ''}`}>
      <div className="sidebar-logo" onClick={() => go('/dashboard')}>
        Rank<span>Desk</span>
      </div>

      {/* User mini-card */}
      {user && (
        <div style={{ padding: '12px 16px', borderBottom: '1px solid var(--border)', display: 'flex', alignItems: 'center', gap: 10 }}>
          <div style={{ width: 36, height: 36, borderRadius: '50%', background: 'linear-gradient(135deg,var(--accent),var(--accent2))', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 700, fontSize: 14, color: '#000', flexShrink: 0 }}>
            {user.name?.[0]?.toUpperCase()}
          </div>
          <div style={{ overflow: 'hidden', flex: 1 }}>
            <div style={{ fontWeight: 600, fontSize: 13, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{user.name}</div>
            <div className="text-xs text-muted">{(packExpired(user) ? 'Free' : (PLAN_NAMES[user.plan_type] || user.plan_type))?.toUpperCase()} • {testsLeft(user)} tests</div>
          </div>
        </div>
      )}

      {/* Nav */}
      {NAV.map(section => (
        <div key={section.label}>
          <div className="nav-section">{section.label}</div>
          {section.items.filter(item => item.path !== '/contests' || contestsOn).map(item => (
            <button
              key={item.path}
              className={`nav-item ${pathname === item.path || pathname.startsWith(item.path + '/') ? 'active' : ''}`}
              onClick={() => go(item.path)}
            >
              <span style={{ fontSize: 16 }}>{item.icon}</span>
              <span style={{ flex: 1 }}>{item.label}</span>
              {item.path === '/ai-tutor' && !tutorAllowed(user, plans) && <span aria-label="Not in your plan" title="Not in your plan" style={{ fontSize: 12 }}>🔒</span>}
              {item.badge && unread > 0 && (
                <span style={{ background: 'var(--red)', color: '#fff', borderRadius: 10, padding: '1px 6px', fontSize: 10, fontWeight: 700 }}>{unread}</span>
              )}
            </button>
          ))}
        </div>
      ))}

      {/* Admin link */}
      {user?.role && ['admin', 'superadmin'].includes(user.role) && (
        <>
          <div className="nav-section">Admin</div>
          <button className={`nav-item ${pathname.startsWith('/admin') ? 'active' : ''}`} onClick={() => go('/admin')}>
            <span>🛡️</span> Admin Panel
          </button>
        </>
      )}

      {/* Bottom actions */}
      <div className="sidebar-bottom">
        <button className="btn btn-ghost btn-sm" style={{ width: '100%', justifyContent: 'flex-start', marginBottom: 4 }} onClick={toggleTheme}>
          {theme === 'dark' ? '☀️ Light Mode' : '🌙 Dark Mode'}
        </button>
        <button className="btn btn-secondary btn-sm" style={{ width: '100%' }} onClick={askLogout}>
          🚪 Log out
        </button>
      </div>
      {logoutDialog}
    </div>
  );
}
