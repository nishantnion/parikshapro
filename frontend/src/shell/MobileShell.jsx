import { useEffect, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { House, ClipboardList, BookOpen, User } from 'lucide-react';

// The native shell: a bottom tab bar instead of the hamburger drawer.
//
// The drawer is the single biggest reason the app reads as a web admin panel —
// a menu you have to open to find out where you are. Four destinations, always
// visible, each one thumb-reachable (spec docs/app-redesign.md §3.1).
const TABS = [
  { to: '/dashboard', label: 'Home',    Icon: House },
  { to: '/my-tests',  label: 'Tests',   Icon: ClipboardList },
  { to: '/study',     label: 'Learn',   Icon: BookOpen },
  { to: '/profile',   label: 'Profile', Icon: User },
];

// Screens that own the whole viewport. The exam player in particular must never
// show a way out: a tab bar during a timed test is an invitation to lose marks.
const BARELESS = ['/exam', '/login', '/register', '/forgot-password', '/reset-password', '/welcome'];

export default function MobileShell({ children }) {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const mainRef = useRef(null);

  // Dark is the only theme on native. The light palette has never been
  // contrast-checked and there is no toggle to reach it here anyway.
  useEffect(() => { document.documentElement.setAttribute('data-theme', 'dark'); }, []);

  const showBar = !BARELESS.some(p => pathname.startsWith(p));

  const onTab = (to) => {
    // Tabs are peers, not a history stack. Without `replace`, Home -> Tests ->
    // Learn -> Home leaves three entries for the hardware back button to walk
    // back through, which feels like a browser, not an app.
    if (pathname === to) {
      mainRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    navigate(to, { replace: true });
  };

  return (
    <div className={`mobile-shell${showBar ? ' has-tabbar' : ''}`}>
      <div className="mobile-main" ref={mainRef}>{children}</div>

      {showBar && (
        <nav className="tabbar" role="navigation" aria-label="Main">
          {TABS.map(({ to, label, Icon }) => {
            const active = pathname === to || pathname.startsWith(to + '/');
            return (
              <button
                key={to}
                type="button"
                className={`tabbar-item${active ? ' active' : ''}`}
                aria-current={active ? 'page' : undefined}
                onClick={() => onTab(to)}
              >
                <Icon size={24} strokeWidth={active ? 2.4 : 1.8} aria-hidden="true" />
                <span>{label}</span>
              </button>
            );
          })}
        </nav>
      )}
    </div>
  );
}
