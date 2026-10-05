import { Link } from 'react-router-dom';
import { Capacitor } from '@capacitor/core';
import { LEGAL_LINKS } from './facts';
import '../styles/screens-legal.css';

// The small row of policy links under the sign-in screens and at the foot of every legal page.
// 44px tall tap targets, wraps on a 360px phone.
//
// `newTab` is for screens that hold something the visitor would lose by leaving (the register
// form). On the web it opens the policy in a new tab so the form stays put. It is ignored in the
// Android WebView, where a new tab does not exist: there the caller keeps its own state instead.
export default function LegalLinks({ className = '', newTab = false }) {
  const extra = newTab && !Capacitor.isNativePlatform() ? { target: '_blank', rel: 'noopener' } : {};
  return (
    <nav className={`lg-links ${className}`.trim()} aria-label="Legal and policies">
      {LEGAL_LINKS.map(l => <Link key={l.to} to={l.to} {...extra}>{l.label}</Link>)}
    </nav>
  );
}
