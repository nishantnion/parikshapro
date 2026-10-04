import { Link } from 'react-router-dom';
import { LEGAL_LINKS } from './facts';
import '../styles/screens-legal.css';

// The small row of policy links under the sign-in screens and at the foot of every legal page.
// 44px tall tap targets, wraps on a 360px phone.
export default function LegalLinks({ className = '' }) {
  return (
    <nav className={`lg-links ${className}`.trim()} aria-label="Legal and policies">
      {LEGAL_LINKS.map(l => <Link key={l.to} to={l.to}>{l.label}</Link>)}
    </nav>
  );
}
