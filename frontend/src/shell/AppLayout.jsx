import { useState, useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import Sidebar from '../components/Sidebar';

// Web shell — today's sidebar layout, moved out of App.jsx verbatim. Native
// gets MobileShell instead; routes.jsx is the only place that chooses between
// them (spec docs/app-redesign.md §2.3).
export default function AppLayout({ children }) {
  const [theme, setTheme] = useState(() => localStorage.getItem('pp_theme') || 'dark');
  // Below 768px the sidebar is off-screen, so it needs a way to be opened
  const [menuOpen, setMenuOpen] = useState(false);
  const { pathname } = useLocation();

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('pp_theme', theme);
  }, [theme]);

  // Close the drawer on any route change, including browser/Android back
  useEffect(() => { setMenuOpen(false); }, [pathname]);

  return (
    <div className="app-layout">
      <div className="mobile-topbar">
        <button className="menu-btn" onClick={() => setMenuOpen(o => !o)} aria-label="Menu" aria-expanded={menuOpen}>
          {menuOpen ? '✕' : '☰'}
        </button>
        <div className="mobile-logo">Pariksha<span>Pro</span></div>
      </div>

      {menuOpen && <div className="sidebar-overlay" onClick={() => setMenuOpen(false)} />}

      <Sidebar
        theme={theme}
        toggleTheme={() => setTheme(t => t === 'dark' ? 'light' : 'dark')}
        open={menuOpen}
        onNavigate={() => setMenuOpen(false)}
      />
      <div className="main-content">{children}</div>
    </div>
  );
}
