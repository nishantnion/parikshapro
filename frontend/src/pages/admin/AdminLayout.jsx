import { useState, useEffect, Suspense } from 'react';
import { NavLink, Link, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { LayoutDashboard, Users, CreditCard, BookOpen, Trophy, MessageSquare, Megaphone, BarChart3, Activity, ScrollText, Gauge, Menu, X, LogOut, Sun, Moon, GraduationCap } from 'lucide-react';
import { useAuth } from '../../hooks/useAuth';
import useTheme from '../../hooks/useTheme';
import { systemAPI } from '../../api';
import '../../styles/admin.css';

// Admin shell: its own sidebar + topbar, no student nav (docs/admin-portal.md §3). Mounted lazily and only
// on web (routes.jsx), behind ProtectedRoute + AdminRoute. `own` = the page draws its own heading.
const NAV = [
  { label: 'Home', items: [{ to: '/admin', end: true, icon: LayoutDashboard, text: 'Dashboard', own: true }] },
  { label: 'People', items: [{ to: '/admin/users', icon: Users, text: 'Users' }] },
  { label: 'Money', items: [{ to: '/admin/payments', icon: CreditCard, text: 'Payments' }] },
  { label: 'Content', items: [
    { to: '/admin/bank', icon: BookOpen, text: 'Question bank', own: true },
    { to: '/admin/contests', icon: Trophy, text: 'Contests' },
    { to: '/admin/forum', icon: MessageSquare, text: 'Forum' },
    { to: '/admin/broadcast', icon: Megaphone, text: 'Broadcast' },
  ] },
  { label: 'Insights', items: [{ to: '/admin/analytics', icon: BarChart3, text: 'Analytics' }] },
  { label: 'System', items: [
    { to: '/admin/system', icon: Activity, text: 'System' },
    { to: '/admin/audit', icon: ScrollText, text: 'Audit log' },
    { to: '/admin/api-logs', icon: Gauge, text: 'API Logs' },
  ] },
];
const ITEMS = NAV.flatMap(s => s.items);

export default function AdminLayout() {
  const { user, logout } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [openAt, setOpenAt] = useState(null);   // drawer is open only for the path it was opened on, so any route change closes it
  const open = openAt === pathname;
  const setOpen = v => setOpenAt((typeof v === 'function' ? v(open) : v) ? pathname : null);
  const [health, setHealth] = useState(null);   // null = loading, false = unreachable

  // app_env is the same non-secret label the old Overview already showed. One call here, shared with the dashboard.
  useEffect(() => { systemAPI.health().then(r => setHealth(r.data)).catch(() => setHealth(false)); }, []);

  // Escape closes the drawer.
  useEffect(() => { if (!open) return; const k = e => { if (e.key === 'Escape') setOpenAt(null); }; window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, [open]);

  const cur = ITEMS.find(i => (i.end ? pathname === i.to : pathname.startsWith(i.to)));
  const env = health && health.app_env;
  const handleLogout = async () => { await logout(); navigate('/login', { replace: true }); };

  return (
    <div className="adm">
      <header className="adm-top">
        <button className="adm-menu" onClick={() => setOpen(o => !o)} aria-label="Menu" aria-expanded={open}>{open ? <X size={22} /> : <Menu size={22} />}</button>
        <div className="adm-brand">Admin panel</div>
        {env && <span className={`badge ${env === 'production' ? 'badge-red' : 'badge-gold'}`} title="Environment this API reports">{env.toUpperCase()}</span>}
        <div className="adm-grow" />
        <div className="adm-user">
          <span className="adm-user-name">{user?.name}</span>
          <span className={`badge ${user?.role === 'superadmin' ? 'badge-red' : 'badge-purple'}`}>{user?.role}</span>
        </div>
        <button className="btn btn-secondary btn-sm" onClick={toggleTheme} aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}>{theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}</button>
        <Link className="btn btn-secondary btn-sm" to="/dashboard" aria-label="Open student app"><GraduationCap size={16} /><span className="adm-hide-sm">Open </span><span className="adm-hide-xs">student app</span></Link>
        <button className="btn btn-secondary btn-sm" onClick={handleLogout} aria-label="Log out"><LogOut size={16} /><span className="adm-hide-sm">Log out</span></button>
      </header>
      <div className="adm-body">
        <div className={`adm-scrim${open ? ' open' : ''}`} onClick={() => setOpen(false)} />
        <nav className={`adm-side${open ? ' open' : ''}`} aria-label="Admin sections">
          <div className="adm-who">{user?.name} <span className={`badge ${user?.role === 'superadmin' ? 'badge-red' : 'badge-purple'}`}>{user?.role}</span></div>
          {NAV.map(s => (
            <div key={s.label}>
              <div className="adm-sec">{s.label}</div>
              {s.items.map(i => (
                <NavLink key={i.to} to={i.to} end={i.end} onClick={() => setOpen(false)} className={({ isActive }) => `adm-link${isActive ? ' active' : ''}`}>
                  <i.icon size={18} /> {i.text}
                </NavLink>
              ))}
            </div>
          ))}
        </nav>
        <main className="adm-main">
          <Suspense fallback={<div className="loading-center"><div className="spinner" /></div>}>
            {cur && !cur.own
              ? <div className="page-container" style={{ maxWidth: '100%' }}><h1 className="adm-h">{cur.text}</h1><Outlet context={{ health }} /></div>
              : <Outlet context={{ health }} />}
          </Suspense>
        </main>
      </div>
    </div>
  );
}
