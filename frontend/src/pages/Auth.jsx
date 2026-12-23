import { useState, useEffect } from 'react';
import { useNavigate, Navigate, Link, useSearchParams } from 'react-router-dom';
import { Capacitor } from '@capacitor/core';
import { useAuth } from '../hooks/useAuth';
import toast from 'react-hot-toast';
import { authAPI } from '../api';
import { examLabel } from './shared';
import ExamSelect from '../components/ExamSelect';
import LegalLinks from '../legal/LegalLinks';
import GoogleButton from '../components/GoogleButton';

const Eye = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/>
  </svg>
);
const EyeOff = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M17.94 17.94A10.07 10.07 0 0112 20c-7 0-11-8-11-8a18.45 18.45 0 015.06-5.94M9.9 4.24A9.12 9.12 0 0112 4c7 0 11 8 11 8a18.5 18.5 0 01-2.16 3.19m-6.72-1.07a3 3 0 11-4.24-4.24"/><line x1="1" y1="1" x2="23" y2="23"/>
  </svg>
);

// The eight popular exams are one-tap chips. Every other exam in the catalogue is added from the
// grouped select under them, so nothing is unreachable and the row does not grow to 80 chips.
const EXAMS = [
  { id: 'jee', icon: '⚙️', name: 'JEE' },
  { id: 'neet', icon: '⚕️', name: 'NEET' },
  { id: 'upsc', icon: '🏛️', name: 'UPSC' },
  { id: 'ibps', icon: '🏦', name: 'IBPS' },
  { id: 'ssc', icon: '📋', name: 'SSC' },
  { id: 'gate', icon: '💻', name: 'GATE' },
  { id: 'nda', icon: '⚔️', name: 'NDA' },
  { id: 'rrb', icon: '🚂', name: 'RRB' },
];

// Where to go after sign-in when a page sent us here (the route guard, Pricing's Buy button). Only a plain
// in-app path is accepted, so ?next= can never be used as an open redirect: one leading slash then a letter (no
// `//host`, no `/\`, no scheme), path characters limited to letters, digits, `/` and `-`, and at most a simple
// query (/test-instructions?exam=<id>). Screens that need state from the flow that opened them (the exam, the
// generating screen, onboarding) and the auth screens themselves (incl. verify-email, whose own ?back= would otherwise carry a second hop) are never a destination. A UX guard, not a security boundary: the server enforces access.
const safeNext = (n) => (typeof n === 'string' && /^\/(?!(?:exam|generating|welcome|login|register|forgot-password|reset-password|verify-email|intro)(?:[/?]|$))[a-z][a-z0-9/-]*(?:\?[a-z0-9_=&.%-]*)?$/i.test(n) ? n : null);

// Home for a signed-in account. On web an admin lands in the admin panel; native never routes there (the APK has no admin routes).
const homeFor = (u) => (!Capacitor.isNativePlatform() && ['admin', 'superadmin'].includes(u?.role) ? '/admin' : '/dashboard');

// ── LOGIN ─────────────────────────────────────────────────────────────────────
export function Login() {
  const { user, loading: authLoading, login } = useAuth();
  const [params] = useSearchParams();
  const [form, setForm] = useState({ email: '', password: '' });
  const [showPw, setShowPw] = useState(false);
  // On by default: this is a mock-test app people come back to daily, and the native app always keeps the session anyway. Unticked = short session.
  const [remember, setRemember] = useState(true);
  const [loading, setLoading] = useState(false);
  const set = (k, v) => setForm(f => ({ ...f, [k]: v }));

  const handleSubmit = async (e) => {
    e?.preventDefault();
    setLoading(true);
    try {
      await login(form.email, form.password, Capacitor.isNativePlatform() || remember); // the app always keeps the session
      toast.success('Welcome back! 👋');
      // No navigate() here: login() has set the user, and the redirect below takes them on (replace, so Back never returns to this form).
    } catch (err) {
      toast.error(err.response?.data?.error || 'Login failed');
    }
    setLoading(false);
  };

  // Someone already signed in has no business here (Back from the dashboard used to land on this form). Replace, never push.
  if (authLoading) return <div style={{ minHeight: '100vh', background: 'var(--bg)' }} />;
  if (user) return <Navigate to={safeNext(params.get('next')) || homeFor(user)} replace />;

  return (
    <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--bg)', padding: 'calc(20px + var(--safe-top)) 20px calc(20px + var(--safe-bottom))' }}>
      <div style={{ width: '100%', maxWidth: 420 }}>
        <div style={{ textAlign: 'center', marginBottom: 32 }}>
          <div style={{ fontWeight: 700, letterSpacing: -0.3, fontSize: 26, color: 'var(--accent)', letterSpacing: 3 }}>RANK<span style={{ color: 'var(--text)' }}>DESK</span></div>
          <div style={{ color: 'var(--muted)', fontSize: 14 }}>India's AI-Powered Exam Prep Platform</div>
        </div>

        <div className="card">
          <div style={{ fontWeight: 700, letterSpacing: -0.3, fontSize: 20, marginBottom: 24, letterSpacing: 1 }}>SIGN IN</div>

          <GoogleButton consent />

          <form onSubmit={handleSubmit} method="post">
          <div className="form-group">
            <label className="label" htmlFor="login-email">Email</label>
            <input className="input" id="login-email" name="email" type="email" inputMode="email" autoComplete="username" autoCapitalize="off" autoCorrect="off" spellCheck={false} placeholder="you@example.com" value={form.email} onChange={e => set('email', e.target.value)} />
          </div>
          <div className="form-group">
            <label className="label" htmlFor="login-password">Password</label>
            <div style={{ position: 'relative' }}>
              <input className="input" id="login-password" name="password" type={showPw ? 'text' : 'password'} autoComplete="current-password" autoCapitalize="off" autoCorrect="off" spellCheck={false} placeholder="Your password" value={form.password} onChange={e => set('password', e.target.value)} style={{ paddingRight: 40 }} />
              <button type="button" onClick={() => setShowPw(v => !v)} style={{ position: 'absolute', right: 12, top: '50%', transform: 'translateY(-50%)', background: 'none', border: 'none', cursor: 'pointer', color: 'var(--muted)', padding: 0, display: 'flex', alignItems: 'center' }}>
                {showPw ? <EyeOff /> : <Eye />}
              </button>
            </div>
          </div>

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, marginBottom: 16 }}>
            <div>
              {!Capacitor.isNativePlatform() && <>
              <label htmlFor="login-remember" style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 14, cursor: 'pointer' }}>
                <input id="login-remember" name="remember" type="checkbox" checked={remember} onChange={e => setRemember(e.target.checked)} /> Keep me signed in
              </label>
              <div style={{ color: 'var(--muted)', fontSize: 12, marginTop: 4 }}>Keep me signed in on this device. Use only on your own phone or laptop.</div>
              </>}
            </div>
            <Link to="/forgot-password" style={{ color: 'var(--accent)', fontSize: 13, textDecoration: 'none', whiteSpace: 'nowrap' }}>Forgot password?</Link>
          </div>

          <button type="submit" className="btn btn-primary btn-full btn-lg" disabled={loading}>
            {loading ? '⏳ Signing in...' : '🚀 Sign In'}
          </button>
          </form>

          <div style={{ textAlign: 'center', marginTop: 20, fontSize: 14, color: 'var(--muted)' }}>
            Don't have an account? <Link to="/register" style={{ color: 'var(--accent)', fontWeight: 600, textDecoration: 'none' }}>Register →</Link>
          </div>
        </div>
        <LegalLinks newTab />
      </div>
    </div>
  );
}

// ── REGISTER DRAFT ────────────────────────────────────────────────────────────
// On the web a policy link opens in a new tab, so the form is never left. In the Android WebView
// there are no tabs, so the half-filled form is kept in sessionStorage and restored when Back
// returns here. The password is never written down: the student types it again. Cleared once the
// account exists.
const DRAFT_KEY = 'pp_register_draft';
const MAX_EXAMS = 20;
const BLANK_FORM = { name: '', email: '', password: '', target_exams: ['jee'], referral_code: '' };
const readDraft = () => {
  if (!Capacitor.isNativePlatform()) return BLANK_FORM;
  try {
    const d = JSON.parse(sessionStorage.getItem(DRAFT_KEY));
    if (!d || typeof d !== 'object') return BLANK_FORM;
    const exams = Array.isArray(d.target_exams) ? d.target_exams.filter(x => typeof x === 'string') : [];
    return {
      name: typeof d.name === 'string' ? d.name : '', email: typeof d.email === 'string' ? d.email : '', password: '',
      target_exams: exams.length ? exams : BLANK_FORM.target_exams,
      referral_code: typeof d.referral_code === 'string' ? d.referral_code : '',
    };
  } catch { return BLANK_FORM; }
};
const writeDraft = (f) => { try { sessionStorage.setItem(DRAFT_KEY, JSON.stringify({ name: f.name, email: f.email, target_exams: f.target_exams, referral_code: f.referral_code })); } catch { /* storage unavailable */ } };
const clearDraft = () => { try { sessionStorage.removeItem(DRAFT_KEY); } catch { /* storage unavailable */ } };

// ── REGISTER ──────────────────────────────────────────────────────────────────
export function Register() {
  const { user, loading: authLoading, register } = useAuth();
  const navigate = useNavigate();
  const [step, setStep] = useState(1);
  const [verifyEmail, setVerifyEmail] = useState('');
  const [emailSent, setEmailSent] = useState(undefined);
  const [form, setForm] = useState(readDraft);
  const [showPw, setShowPw] = useState(false);
  const [loading, setLoading] = useState(false);
  const set = (k, v) => setForm(f => ({ ...f, [k]: v }));
  const newTab = Capacitor.isNativePlatform() ? undefined : '_blank';

  useEffect(() => { if (Capacitor.isNativePlatform() && step === 1) writeDraft(form); }, [form, step]);

  const toggleExam = (id) => {
    if (!form.target_exams.includes(id) && form.target_exams.length >= MAX_EXAMS) { toast.error('You can pick up to ' + MAX_EXAMS + ' exams'); return; } // the server refuses more
    setForm(f => ({
      ...f,
      target_exams: f.target_exams.includes(id)
        ? f.target_exams.filter(e => e !== id)
        : [...f.target_exams, id],
    }));
  };

  const handleRegister = async () => {
    if (!form.name || !form.email || !form.password) { toast.error('Fill all required fields'); return; }
    if (form.password.length < 6) { toast.error('Password must be 6+ characters'); return; }
    if (form.target_exams.length === 0) { toast.error('Select at least one exam'); return; }
    setLoading(true);
    try {
      const data = await register(form);
      clearDraft();
      toast.success('Account created');
      // The server normalises the address (case, Gmail dots, +tags) and that is the form it
      // looks up when verifying, so take it from the response rather than from what was typed.
      setVerifyEmail(data?.user?.email || form.email);
      setEmailSent(data?.email_sent);
      setStep(2); // OTP verification step
    } catch (err) {
      toast.error(err.response?.data?.error || 'Registration failed');
    }
    setLoading(false);
  };

  // Already signed in when they arrived: back to the app, as for /login. register() itself signs the new account in, so
  // this must not fire while the call is in flight (`loading`) or once the code step is showing (`step` 2).
  if (authLoading) return <div style={{ minHeight: '100vh', background: 'var(--bg)' }} />;
  if (user && step === 1 && !loading) return <Navigate to={homeFor(user)} replace />;

  if (step === 2) return <OTPVerify email={verifyEmail || form.email} initialSent={emailSent} onSuccess={() => navigate('/dashboard', { replace: true })} />;

  return (
    <div className="reg-page" style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--bg)', padding: 'calc(20px + var(--safe-top)) 20px calc(20px + var(--safe-bottom))' }}>
      <div className="reg-wrap" style={{ width: '100%', maxWidth: 480 }}>
        <div className="reg-head" style={{ textAlign: 'center', marginBottom: 32 }}>
          <div style={{ fontWeight: 700, letterSpacing: -0.3, fontSize: 26, color: 'var(--accent)', letterSpacing: 3 }}>RANK<span style={{ color: 'var(--text)' }}>DESK</span></div>
          <div style={{ color: 'var(--muted)', fontSize: 14 }}>Start your free exam prep today</div>
        </div>

        <div className="card reg-card">
          <div className="reg-title" style={{ fontWeight: 700, letterSpacing: -0.3, fontSize: 20, marginBottom: 24, letterSpacing: 1 }}>CREATE ACCOUNT</div>

          <GoogleButton referralCode={form.referral_code} targetExams={form.target_exams} />

          <div className="grid-2">
            <div className="form-group">
              <label className="label">Full Name *</label>
              <input className="input" id="reg-name" name="name" autoComplete="name" placeholder="Rahul Kumar" value={form.name} onChange={e => set('name', e.target.value)} />
            </div>
            <div className="form-group">
              <label className="label">Email *</label>
              <input className="input" id="reg-email" name="email" type="email" inputMode="email" autoComplete="username" autoCapitalize="off" autoCorrect="off" spellCheck={false} placeholder="rahul@example.com" value={form.email} onChange={e => set('email', e.target.value)} />
            </div>
          </div>
          <div className="grid-2">
            <div className="form-group">
              <label className="label">Password *</label>
              <div style={{ position: 'relative' }}>
                <input className="input" id="reg-password" name="password" type={showPw ? 'text' : 'password'} autoComplete="new-password" autoCapitalize="off" autoCorrect="off" spellCheck={false} placeholder="Min 6 chars" value={form.password} onChange={e => set('password', e.target.value)} style={{ paddingRight: 40 }} />
                <button type="button" onClick={() => setShowPw(v => !v)} style={{ position: 'absolute', right: 12, top: '50%', transform: 'translateY(-50%)', background: 'none', border: 'none', cursor: 'pointer', color: 'var(--muted)', padding: 0, display: 'flex', alignItems: 'center' }}>
                  {showPw ? <EyeOff /> : <Eye />}
                </button>
              </div>
            </div>
            <div className="form-group">
              <label className="label">Referral Code (optional)</label>
              <input className="input" placeholder="e.g. PP1234" value={form.referral_code} onChange={e => set('referral_code', e.target.value.toUpperCase())} />
            </div>
          </div>

          <div className="form-group">
            <label className="label">Target Exams * (select all that apply)</label>
            <div className="flex gap-8 wrap reg-chips">
              {EXAMS.map(e => (
                <button key={e.id} className={`btn btn-sm ${form.target_exams.includes(e.id) ? 'btn-primary' : 'btn-secondary'}`} onClick={() => toggleExam(e.id)} type="button">
                  {e.icon} {e.name}
                </button>
              ))}
            </div>
            {/* Exams added from the select below, shown as chips so they can be taken off again. On a laptop this list scrolls
                inside the card (see .reg-extra) so a long pick never pushes the Create button off the screen. */}
            {form.target_exams.some(id => !EXAMS.some(e => e.id === id)) && (
              <div className="flex gap-8 wrap reg-extra" style={{ marginTop: 8 }}>
                {form.target_exams.filter(id => !EXAMS.some(e => e.id === id)).map(id => (
                  <button key={id} className="btn btn-sm btn-primary" onClick={() => toggleExam(id)} type="button" aria-label={'Remove ' + examLabel(id)}>
                    {examLabel(id)} &times;
                  </button>
                ))}
              </div>
            )}
            <div className="reg-select" style={{ marginTop: 10 }}>
              <ExamSelect all allLabel="Another exam…" aria-label="Add another exam" className="input select" value="" onChange={id => { if (id && !form.target_exams.includes(id)) toggleExam(id); }} />
            </div>
          </div>

          <div className="reg-free" style={{ background: 'rgba(37,99,235,0.08)', border: '1px solid rgba(37,99,235,0.2)', borderRadius: 8, padding: '10px 14px', fontSize: 13, color: 'var(--muted)', marginBottom: 20 }}>
            🎁 Free: 5 mock tests • AI study notes • Forum access
          </div>

          <button className="btn btn-primary btn-full btn-lg" onClick={handleRegister} disabled={loading}>
            {loading ? '⏳ Creating account...' : '🚀 Create Free Account'}
          </button>

          <div className="reg-terms" style={{ textAlign: 'center', marginTop: 12, fontSize: 13, color: 'var(--muted)' }}>
            By creating an account you agree to our <Link to="/terms" target={newTab} rel="noopener" style={{ color: 'var(--accent)' }}>Terms</Link> and <Link to="/privacy" target={newTab} rel="noopener" style={{ color: 'var(--accent)' }}>Privacy Policy</Link>.
          </div>

          <div className="reg-signin" style={{ textAlign: 'center', marginTop: 16, fontSize: 14, color: 'var(--muted)' }}>
            Already have an account? <Link to="/login" style={{ color: 'var(--accent)', fontWeight: 600, textDecoration: 'none' }}>Sign In →</Link>
          </div>
        </div>
        <LegalLinks newTab />
      </div>
    </div>
  );
}

// ── OTP VERIFICATION ──────────────────────────────────────────────────────────
// `initialSent` is what /auth/register reported: true if the code mail went out, false if it
// could not (no mail service, or it timed out), undefined when the caller does not know. When
// it is false the screen says so up front instead of claiming "we sent a code" for a code that
// was never sent.
export function OTPVerify({ email, onSuccess, initialSent }) {
  const navigate = useNavigate();
  const { refreshUser } = useAuth();
  const [otp, setOtp] = useState('');
  const [loading, setLoading] = useState(false);
  const [resending, setResending] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const [notSent, setNotSent] = useState(initialSent === false);

  // One tick a second while a cooldown runs. The server allows one new code per minute per address (and 5 an hour); this matches the minute,
  // so the button re-enables exactly when the server would accept another request.
  useEffect(() => {
    if (cooldown <= 0) return undefined;
    const t = setTimeout(() => setCooldown(c => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  const verify = async () => {
    if (otp.length !== 6) { toast.error('Enter 6-digit OTP'); return; }
    setLoading(true);
    try {
      await authAPI.verifyEmail({ email, otp });
      toast.success('✅ Email verified!');
      // The signed-in copy of the user was taken at register() with is_verified false, and nothing else ever updates it,
      // so every screen that reads it kept treating this account as unverified until a full reload. Refresh it here,
      // for every caller, before moving on. The server is the gate, so a failed refresh must not block the student.
      try { await refreshUser(); } catch { /* stale copy is harmless; the next load fixes it */ }
      if (onSuccess) onSuccess();
      else navigate('/dashboard', { replace: true });
    } catch (err) {
      toast.error(err.response?.data?.error || 'Invalid OTP');
    }
    setLoading(false);
  };

  const resend = async () => {
    setResending(true);
    try {
      await authAPI.resendOTP({ email });
      setNotSent(false);
      setCooldown(60);
      toast.success('Code sent. Check your inbox and spam folder.');
    } catch (err) {
      // The signed-in student is told the truth: 503 (and the code they already hold still works) when the mail server is down. A stranger always gets 200, so this
      // message only ever reaches the owner. 429 carries the real wait.
      if (err.response?.status === 429) setCooldown(Number(err.response.headers?.['retry-after']) || 60);
      toast.error(err.response?.data?.error || 'Could not send the code. Try again in a minute.');
    }
    setResending(false);
  };

  return (
    <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--bg)', padding: 'calc(20px + var(--safe-top)) 20px calc(20px + var(--safe-bottom))' }}>
      <div style={{ width: '100%', maxWidth: 400 }}>
        <div className="card" style={{ textAlign: 'center' }}>
          <div style={{ fontSize: 48, marginBottom: 16 }}>📧</div>
          <div style={{ fontWeight: 700, letterSpacing: -0.3, fontSize: 20, marginBottom: 8 }}>VERIFY EMAIL</div>
          <div style={{ color: 'var(--muted)', fontSize: 14, marginBottom: notSent ? 12 : 24 }}>
            {notSent ? 'Enter the 6-digit code for ' : 'We sent a 6-digit code to '}<strong style={{ color: 'var(--text)' }}>{email}</strong>
          </div>
          {notSent && (
            <div role="alert" style={{ marginBottom: 20, padding: '10px 14px', borderRadius: 8, fontSize: 13, lineHeight: 1.5, textAlign: 'left', background: 'var(--warn-soft)', border: '1px solid var(--line)', color: 'var(--ink)' }}>
              We couldn&apos;t send the code just now. Tap <strong>Resend code</strong> below.
            </div>
          )}
          <input
            className="input"
            style={{ textAlign: 'center', fontSize: 28, letterSpacing: 8, fontFamily: "'JetBrains Mono'", fontWeight: 700, marginBottom: 20 }}
            maxLength={6}
            placeholder="000000"
            value={otp}
            onChange={e => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
            onKeyDown={e => e.key === 'Enter' && verify()}
            autoFocus
          />
          <button className="btn btn-primary btn-full btn-lg" onClick={verify} disabled={loading || otp.length !== 6}>
            {loading ? '⏳ Verifying...' : '✅ Verify Email'}
          </button>
          <button className="btn btn-ghost btn-sm" style={{ marginTop: 16 }} onClick={resend} disabled={resending || cooldown > 0}>
            {resending ? 'Sending...' : cooldown > 0 ? 'Resend code in ' + cooldown + 's' : 'Resend code'}
          </button>
          <div style={{ marginTop: 12, fontSize: 13, color: 'var(--muted)' }}>
            OTP valid for 10 minutes. Check spam folder too.
          </div>
        </div>
      </div>
    </div>
  );
}

// ── RESET PASSWORD ────────────────────────────────────────────────────────────
export function ResetPassword() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const token = searchParams.get('token');
  const [form, setForm] = useState({ password: '', confirm: '' });
  const [showPw, setShowPw] = useState(false);
  const [loading, setLoading] = useState(false);
  const [done, setDone] = useState(false);

  const handleSubmit = async () => {
    if (!token) { toast.error('Invalid or missing reset token'); return; }
    if (form.password.length < 8) { toast.error('Password must be at least 8 characters'); return; }
    if (form.password !== form.confirm) { toast.error('Passwords do not match'); return; }
    setLoading(true);
    try {
      await authAPI.resetPassword({ token, password: form.password });
      setDone(true);
      toast.success('Password reset successfully!');
    } catch (err) {
      toast.error(err.response?.data?.error || 'Reset failed. The link may have expired.');
    }
    setLoading(false);
  };

  if (!token) {
    return (
      <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--bg)', padding: 'calc(20px + var(--safe-top)) 20px calc(20px + var(--safe-bottom))' }}>
        <div className="card" style={{ textAlign: 'center', maxWidth: 400, width: '100%' }}>
          <div style={{ fontSize: 48, marginBottom: 16 }}>❌</div>
          <div style={{ fontWeight: 700, letterSpacing: -0.3, fontSize: 20, marginBottom: 8 }}>INVALID LINK</div>
          <div style={{ color: 'var(--muted)', fontSize: 14, marginBottom: 20 }}>This reset link is invalid or has expired.</div>
          <Link to="/forgot-password" className="btn btn-primary btn-full">Request a new link</Link>
        </div>
      </div>
    );
  }

  return (
    <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--bg)', padding: 'calc(20px + var(--safe-top)) 20px calc(20px + var(--safe-bottom))' }}>
      <div style={{ width: '100%', maxWidth: 400 }}>
        <div style={{ textAlign: 'center', marginBottom: 32 }}>
          <div style={{ fontWeight: 700, letterSpacing: -0.3, fontSize: 26, color: 'var(--accent)', letterSpacing: 3 }}>RANK<span style={{ color: 'var(--text)' }}>DESK</span></div>
        </div>
        <div className="card" style={{ textAlign: 'center' }}>
          <div style={{ fontSize: 48, marginBottom: 16 }}>🔐</div>
          <div style={{ fontWeight: 700, letterSpacing: -0.3, fontSize: 20, marginBottom: 8 }}>RESET PASSWORD</div>
          {done ? (
            <>
              <div style={{ color: 'var(--green)', fontSize: 15, margin: '16px 0' }}>✅ Password updated successfully!</div>
              <button className="btn btn-primary btn-full" onClick={() => navigate('/login')}>Go to Login →</button>
            </>
          ) : (
            <>
              <div style={{ color: 'var(--muted)', fontSize: 14, marginBottom: 20 }}>Enter your new password below</div>
              <form onSubmit={(e) => { e.preventDefault(); handleSubmit(); }} method="post">
              <div className="form-group" style={{ textAlign: 'left' }}>
                <label className="label" htmlFor="reset-password">New Password</label>
                <div style={{ position: 'relative' }}>
                  <input className="input" id="reset-password" name="new-password" type={showPw ? 'text' : 'password'} autoComplete="new-password" autoCapitalize="off" autoCorrect="off" spellCheck={false} placeholder="Min 8 characters" value={form.password} onChange={e => setForm(f => ({ ...f, password: e.target.value }))} style={{ paddingRight: 40 }} />
                  <button type="button" onClick={() => setShowPw(v => !v)} style={{ position: 'absolute', right: 12, top: '50%', transform: 'translateY(-50%)', background: 'none', border: 'none', cursor: 'pointer', color: 'var(--muted)', padding: 0, display: 'flex', alignItems: 'center' }}>
                    {showPw ? <EyeOff /> : <Eye />}
                  </button>
                </div>
              </div>
              <div className="form-group" style={{ textAlign: 'left' }}>
                <label className="label" htmlFor="reset-confirm">Confirm New Password</label>
                <input className="input" id="reset-confirm" name="confirm-password" type={showPw ? 'text' : 'password'} autoComplete="new-password" autoCapitalize="off" autoCorrect="off" spellCheck={false} placeholder="Repeat password" value={form.confirm} onChange={e => setForm(f => ({ ...f, confirm: e.target.value }))} />
              </div>
              <button type="submit" className="btn btn-primary btn-full btn-lg" disabled={loading || !form.password || !form.confirm} style={{ marginTop: 8 }}>
                {loading ? '⏳ Resetting...' : '🔐 Reset Password'}
              </button>
              </form>
              <div style={{ marginTop: 16 }}><Link to="/login" style={{ color: 'var(--muted)', fontSize: 13, textDecoration: 'none' }}>← Back to login</Link></div>
            </>
          )}
        </div>
        <LegalLinks newTab />
      </div>
    </div>
  );
}

// ── FORGOT PASSWORD ───────────────────────────────────────────────────────────
export function ForgotPassword() {
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [loading, setLoading] = useState(false);

  const send = async () => {
    setLoading(true);
    try {
      await authAPI.forgotPassword({ email });
      setSent(true);
      // The API deliberately doesn't reveal whether the account exists, so
      // don't promise a mail that may never have been sent.
      toast.success('If this email is registered, the reset link is on its way');
    } catch { toast.error('Failed'); }
    setLoading(false);
  };

  return (
    <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--bg)', padding: 'calc(20px + var(--safe-top)) 20px calc(20px + var(--safe-bottom))' }}>
      <div style={{ width: '100%', maxWidth: 400 }}>
        <div className="card" style={{ textAlign: 'center' }}>
          <div style={{ fontSize: 48, marginBottom: 16 }}>🔑</div>
          <div style={{ fontWeight: 700, letterSpacing: -0.3, fontSize: 20, marginBottom: 8 }}>FORGOT PASSWORD</div>
          {sent ? (
            <>
              <div style={{ color: 'var(--green)', fontSize: 15, margin: '16px 0' }}>✅ Reset link sent! Check your inbox.</div>
              <Link to="/login" className="btn btn-secondary">Back to Login</Link>
            </>
          ) : (
            <>
              <div style={{ color: 'var(--muted)', fontSize: 14, marginBottom: 20 }}>Enter your email to receive a reset link</div>
              <input className="input" id="forgot-email" name="email" type="email" inputMode="email" autoComplete="username" autoCapitalize="off" autoCorrect="off" spellCheck={false} placeholder="your@email.com" value={email} onChange={e => setEmail(e.target.value)} style={{ marginBottom: 16 }} />
              <button className="btn btn-primary btn-full" onClick={send} disabled={loading || !email}>{loading ? '⏳ Sending...' : 'Send Reset Link'}</button>
              <div style={{ marginTop: 16 }}><Link to="/login" style={{ color: 'var(--muted)', fontSize: 13, textDecoration: 'none' }}>← Back to login</Link></div>
            </>
          )}
        </div>
        <LegalLinks newTab />
      </div>
    </div>
  );
}
