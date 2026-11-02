import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import toast from 'react-hot-toast';
import { useAuth } from '../hooks/useAuth';
import { IS_NATIVE } from '../config';
import { GSI_SRC, GSI_SCALE, googleEnabled, buttonWidth, googleErrorMessage, nativeGoogleErrorMessage } from '../lib/googleSignIn';

// "Continue with Google", ID-token flow. On the web Google Identity Services draws the button; in the Android app a button of ours opens the
// system account chooser (Credential Manager, lib/nativeGoogle.js). Both end in a Google ID token whose audience is the WEB client id, posted to
// POST /api/auth/google. No redirect, no client secret. The client id is public (VITE_GOOGLE_CLIENT_ID); unset hides all of this.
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
      {!failed && <Tail consent={consent} />}
    </div>
  );
}

// The consent line (Login only: the Register page has its own under "Create Free Account") and the "or" divider, under either button.
function Tail({ consent }) {
  return (
    <>
      {consent && (
        <div style={{ textAlign: 'center', marginTop: 10, fontSize: 12, color: 'var(--muted)' }}>
          By continuing you agree to the <Link to="/terms" target="_blank" rel="noopener" style={{ color: 'var(--accent)' }}>Terms</Link> and the <Link to="/privacy" target="_blank" rel="noopener" style={{ color: 'var(--accent)' }}>Privacy Policy</Link>
        </div>
      )}
      <div role="separator" aria-label="or" style={{ display: 'flex', alignItems: 'center', gap: 12, margin: '18px 0', fontSize: 13, color: 'var(--muted)' }}>
        <span style={rule} />or<span style={rule} />
      </div>
    </>
  );
}

// The official multicolour "G" mark (Google brand guidelines): drawn as is, never recoloured.
const GMark = () => (
  <svg width="20" height="20" viewBox="0 0 48 48" aria-hidden="true" focusable="false" style={{ flexShrink: 0 }}>
    <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
    <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
    <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
    <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
  </svg>
);

// Android app. The label is always "Continue with Google"; while the chooser or the server call is running the button is disabled and says so.
function NativeInner({ referralCode, targetExams, consent }) {
  const { googleLogin } = useAuth();
  const [busy, setBusy] = useState(false);
  const running = useRef(false); // a second tap before the first state update lands must not open a second chooser

  const start = async () => {
    if (running.current) return;
    running.current = true; setBusy(true);
    try {
      const { nativeGoogleIdToken } = await import('../lib/nativeGoogle'); // the plugin never reaches the web bundle's first load
      const idToken = await nativeGoogleIdToken(CLIENT_ID);
      await googleLogin(idToken, (referralCode || '').trim() || undefined, targetExams);
      toast.success('Welcome! 👋'); // the page's own <Navigate> takes them on, exactly as after a password sign-in
    } catch (err) {
      // axios errors come from our own server (same text as on the web); anything else is the Google side.
      const msg = err?.isAxiosError ? googleErrorMessage(err) : nativeGoogleErrorMessage(err);
      if (msg) toast.error(msg);
    }
    running.current = false; setBusy(false);
  };

  return (
    <div style={{ marginBottom: 4 }}>
      <button type="button" className="g-native-btn" onClick={start} disabled={busy} aria-busy={busy}>
        <GMark />
        <span>{busy ? 'Signing in…' : 'Continue with Google'}</span>
      </button>
      <Tail consent={consent} />
    </div>
  );
}

export default function GoogleButton({ referralCode, targetExams, consent = false }) {
  if (!googleEnabled(CLIENT_ID)) return null;
  return IS_NATIVE
    ? <NativeInner referralCode={referralCode} targetExams={targetExams} consent={consent} />
    : <Inner referralCode={referralCode} targetExams={targetExams} consent={consent} />;
}

