import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import toast from 'react-hot-toast';
import { useAuth } from '../hooks/useAuth';
import { IS_NATIVE } from '../config';
import { GSI_SRC, GSI_SCALE, googleEnabled, buttonWidth, googleErrorMessage } from '../lib/googleSignIn';

// "Continue with Google" (Google Identity Services, ID-token flow), web only. Google draws the button; it hands back a `credential`
// that POST /api/auth/google verifies. No redirect, no client secret. The client id is public (VITE_GOOGLE_CLIENT_ID); unset hides all of this.
const CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID;

// The GIS script is fetched once, and only when one of these pages shows the button. A failed load can be retried by the next mount.
let gsiLoading = null;
const loadGsi = () => {
  if (window.google?.accounts?.id) return Promise.resolve();
  if (!gsiLoading) gsiLoading = new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = GSI_SRC; s.async = true; s.defer = true;
    s.onload = () => resolve();
    s.onerror = () => { s.remove(); gsiLoading = null; reject(new Error('gsi load failed')); };
    document.head.appendChild(s);
  });
  return gsiLoading;
};

// initialize() may only be called once per page load (a second call logs a warning), so its callback is a stable function that hands
// the credential to whichever button is on screen now.
let initialised = false;
let onCredential = null;
const initOnce = () => {
  if (initialised) return;
  window.google.accounts.id.initialize({ client_id: CLIENT_ID, callback: (r) => onCredential?.(r), auto_select: false, cancel_on_tap_outside: true });
  initialised = true;
};

const rule = { flex: 1, height: 1, background: 'var(--border)' };

function Inner({ referralCode, targetExams, consent }) {
  const { googleLogin } = useAuth();
  const rowRef = useRef(null);
  const btnRef = useRef(null);
  const referral = useRef('');
  const exams = useRef(undefined);
  const [width, setWidth] = useState(0);
  const [status, setStatus] = useState('loading'); // loading | ready | failed
  const [busy, setBusy] = useState(false);

  useEffect(() => { referral.current = (referralCode || '').trim(); exams.current = targetExams; }, [referralCode, targetExams]);

  // The button is as wide as its row (Google allows 200..400px), so it fits a 360px phone.
  useEffect(() => {
    const el = rowRef.current;
    const measure = () => { const w = buttonWidth(el.clientWidth); setWidth(prev => (Math.abs(prev - w) >= 4 ? w : prev)); };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    onCredential = async ({ credential }) => {
      if (!credential) return;
      setBusy(true);
      try {
        await googleLogin(credential, referral.current || undefined, exams.current);
        toast.success('Welcome! 👋'); // the page's own <Navigate> takes them on, exactly as after a password sign-in
      } catch (err) {
        const msg = googleErrorMessage(err);
        if (msg) toast.error(msg);
      }
      setBusy(false);
    };
    return () => { onCredential = null; };
  }, [googleLogin]);

  useEffect(() => {
    if (!width) return undefined;
    let dead = false;
    loadGsi().then(() => {
      if (dead || !btnRef.current) return;
      initOnce();
      btnRef.current.replaceChildren();
      window.google.accounts.id.renderButton(btnRef.current, { type: 'standard', theme: 'outline', size: 'large', text: 'continue_with', shape: 'rectangular', logo_alignment: 'left', width });
      setStatus('ready');
    }).catch(() => { if (!dead) setStatus('failed'); });
    return () => { dead = true; };
  }, [width]);

  // If Google's script cannot load (blocked, offline) only the note is shown: no empty box, no consent line and no "or" for a button that is not there.
  const failed = status === 'failed';
  return (
    <div style={{ marginBottom: failed ? 16 : 4 }}>
      <div ref={rowRef} role="group" aria-label="Continue with Google" aria-busy={busy} aria-hidden={failed || undefined} style={{ position: 'relative', height: failed ? 0 : 44, overflow: failed ? 'hidden' : undefined, opacity: busy ? 0.6 : 1, pointerEvents: busy ? 'none' : 'auto' }}>
        <div ref={btnRef} style={{ width, height: 40, margin: '0 auto', transform: `scale(${GSI_SCALE})`, transformOrigin: 'top center' }} />
        {status === 'loading' && <div aria-hidden="true" style={{ position: 'absolute', inset: 0, border: '1px solid var(--border)', borderRadius: 4, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 13, color: 'var(--muted)', pointerEvents: 'none' }}>Loading Google sign-in…</div>}
      </div>
      {failed && <div role="status" style={{ fontSize: 13, color: 'var(--muted)', textAlign: 'center' }}>Google sign-in could not load. Use your email and password below.</div>}
      {/* The Register page has its own consent line under "Create Free Account"; only Login needs this one. */}
      {consent && !failed && (
        <div style={{ textAlign: 'center', marginTop: 10, fontSize: 12, color: 'var(--muted)' }}>
          By continuing you agree to the <Link to="/terms" target="_blank" rel="noopener" style={{ color: 'var(--accent)' }}>Terms</Link> and the <Link to="/privacy" target="_blank" rel="noopener" style={{ color: 'var(--accent)' }}>Privacy Policy</Link>
        </div>
      )}
      {!failed && (
        <div role="separator" aria-label="or" style={{ display: 'flex', alignItems: 'center', gap: 12, margin: '18px 0', fontSize: 13, color: 'var(--muted)' }}>
          <span style={rule} />or<span style={rule} />
        </div>
      )}
    </div>
  );
}

export default function GoogleButton({ referralCode, targetExams, consent = false }) {
  return googleEnabled(CLIENT_ID, IS_NATIVE) ? <Inner referralCode={referralCode} targetExams={targetExams} consent={consent} /> : null;
}

