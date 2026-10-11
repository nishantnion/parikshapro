import { useEffect } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { ChevronLeft } from 'lucide-react';
import { BUSINESS as B } from './business';
import { formatDate } from './facts';
import LegalLinks from './LegalLinks';
import usePageMeta from '../hooks/usePageMeta';
import { PAGES } from '../seo/pages';
import '../styles/screens-legal.css';

// The shared frame for the six public pages. It sits OUTSIDE the app shell and the auth guard
// on purpose: a payment-gateway reviewer, the Play Store and a signed-out student must all be
// able to open these, in a browser or in the Android WebView, without logging in.
//
// `sections` is [{ id, title, body }]. The table of contents is built from it and only shown
// when there are enough sections to need one.
export default function LegalPage({ title, updated = true, wide = false, lead, sections = [], children }) {
  const navigate = useNavigate();
  const { key, hash, pathname } = useLocation();
  const meta = PAGES[pathname];
  // Title, description and canonical for search and link previews live in seo/pages.js (the build writes the same into this route's own HTML).
  usePageMeta(meta ? meta.title : `${title} | ${B.brand}`, meta ? meta.description : `${title} | ${B.brand}`, meta ? pathname : undefined);

  useEffect(() => {
    // A link to /privacy#ai opens at that section. LegalPage renders its sections itself, so they
    // are in the DOM by the time this effect runs, even though the route is lazy-loaded.
    let id = '';
    try { id = decodeURIComponent(hash.slice(1)); } catch { /* malformed hash: top of page */ }
    const target = id ? document.getElementById(id) : null;
    if (target) target.scrollIntoView(); else window.scrollTo(0, 0);
  }, [hash]);

  // A table-of-contents tap scrolls without touching history, so Back still leaves the page
  // instead of stepping through every section the reader jumped to.
  const jump = (e, id) => {
    const el = document.getElementById(id);
    if (!el) return;
    e.preventDefault();
    el.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
  };

  // A direct load (shared link, crawler, a fresh WebView) has no history to go back to.
  const back = () => (key === 'default' ? navigate('/', { replace: true }) : navigate(-1));

  return (
    <div className="lg">
      <header className="lg-head">
        <button type="button" className="lg-back" onClick={back} aria-label="Back">
          <ChevronLeft size={24} strokeWidth={2} aria-hidden="true" />
        </button>
        <Link to="/" className="lg-brand" aria-label={`${B.brand} home`}>Rank<span>Desk</span></Link>
      </header>

      <main className="lg-main">
        <article className={`lg-doc${wide ? ' wide' : ''}`}>
          <h1 className="lg-h1">{title}</h1>
          {updated && <p className="lg-updated">Last updated: {formatDate(B.effectiveDate)}</p>}
          {lead && <p className="lg-lead">{lead}</p>}

          {sections.length >= 5 && (
            <nav className="lg-toc" aria-label="On this page">
              <div className="lg-toc-title">On this page</div>
              <ol>{sections.map(s => <li key={s.id}><a href={`#${s.id}`} onClick={e => jump(e, s.id)}>{s.title}</a></li>)}</ol>
            </nav>
          )}

          {sections.map(s => (
            <section key={s.id} id={s.id} className="lg-sec" aria-labelledby={`${s.id}-h`}>
              <h2 id={`${s.id}-h`}>{s.title}</h2>
              {s.body}
            </section>
          ))}

          {children}
        </article>
      </main>

      <footer className="lg-foot">
        <LegalLinks />
        <p className="lg-foot-line">{B.brand} is operated by {B.legalName}{B.constitution ? ` (${B.constitution.toLowerCase()})` : ''}.</p>
      </footer>
    </div>
  );
}
