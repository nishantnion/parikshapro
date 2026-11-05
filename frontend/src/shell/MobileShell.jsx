import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { House, FileText, BarChart3, User } from 'lucide-react';

// The native shell. Four destinations, always visible, each thumb-reachable —
// replacing the hamburger drawer, which was the single clearest reason the app
// read as something you administer rather than something you use.
// Spec: docs/design-system-v2.md, "Global chrome".
const TABS = [
  { to: '/dashboard', label: 'Home',     Icon: House },
  { to: '/my-tests',  label: 'Tests',    Icon: FileText },
  { to: '/analysis',  label: 'Analysis', Icon: BarChart3 },
  { to: '/profile',   label: 'Me',       Icon: User },
];

// Screens that own the whole viewport. The exam player most of all: a tab bar
// during a timed test is an invitation to lose marks.
const BARELESS = ['/exam', '/login', '/register', '/forgot-password', '/reset-password', '/welcome', '/generating'];

export default function MobileShell({ children }) {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const mainRef = useRef(null);
  const [scrolled, setScrolled] = useState(false);   // the page has moved: the status-bar band turns opaque
  const [covered, setCovered] = useState(false);   // the screen has its own sticky header, which already paints the inset

  const showBar = !BARELESS.some(p => pathname.startsWith(p));

  // A pushed screen should start at the top, not inherit the scroll position of
  // the list it came from.
  useEffect(() => { mainRef.current?.scrollTo({ top: 0 }); }, [pathname]);

  const onTab = (to) => {
    if (pathname === to) {
      // Re-tapping the active tab returns to the top of its list.
      mainRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    // Tabs are peers, not a history stack. Without `replace`, Home -> Tests ->
    // Analysis -> Home leaves three entries for hardware back to walk through,
    // which is browser behaviour, not app behaviour.
    navigate(to, { replace: true });
  };

  return (
    <div className={`shell${showBar ? ' has-tabbar' : ''}`}>
      {/* The page draws under the system status bar (edge to edge), so scrolled content would run through the clock and battery icons.
          This band is exactly the inset tall and opaque once the page has scrolled; at the very top it is clear, so a dark header
          (the result reveal) keeps its own colour behind the bar. Zero height wherever there is no inset. */}
      <div className={`shell-band${scrolled && !covered ? ' on' : ''}`} aria-hidden="true" />
      <div className="shell-main" ref={mainRef} onScroll={(e) => {
        const y = e.currentTarget.scrollTop > 2;
        if (y !== scrolled) setScrolled(y);
        // Create-a-test, Analysis and the AI analysis pin a header that already covers the inset: no band over them (it showed as a white strip).
        const c = !!e.currentTarget.querySelector('.cs-head, .an-header, .ai-head');
        if (c !== covered) setCovered(c);
      }}>{children}</div>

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
                <Icon size={22} strokeWidth={active ? 2.3 : 1.8} aria-hidden="true" />
                <span>{label}</span>
              </button>
            );
          })}
        </nav>
      )}
    </div>
  );
}
