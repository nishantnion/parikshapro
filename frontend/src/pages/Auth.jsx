import { useState } from 'react';
import { useNavigate, Link, useSearchParams } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';
import toast from 'react-hot-toast';
import { authAPI } from '../api';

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

// ── LOGIN ─────────────────────────────────────────────────────────────────────
export function Login() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const [form, setForm] = useState({ email: '', password: '' });
  const [showPw, setShowPw] = useState(false);
  const [loading, setLoading] = useState(false);
  const set = (k, v) => setForm(f => ({ ...f, [k]: v }));

  const handleSubmit = async (e) => {
    e?.preventDefault();
    setLoading(true);
    try {
      await login(form.email, form.password);
      toast.success('Welcome back! 👋');
      navigate('/dashboard');
    } catch (err) {
      toast.error(err.response?.data?.error || 'Login failed');
    }
    setLoading(false);
  };

  // Demo login
  const demoLogin = async () => {
    setLoading(true);
    try {
      await login('admin@parikshapro.in', 'Admin@123');
      toast.success('Logged in as Admin! 🛡️');
      navigate('/dashboard');
    } catch (err) {
      toast.error('Demo login failed. Have you seeded the DB? Run: npm run seed');
    }
    setLoading(false);
  };

  return (
    <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--bg)', padding: 20 }}>
      <div style={{ width: '100%', maxWidth: 420 }}>
        <div style={{ textAlign: 'center', marginBottom: 32 }}>
          <div style={{ fontWeight: 700, letterSpacing: -0.3, fontSize: 26, color: 'var(--accent)', letterSpacing: 3 }}>PARIKSHA<span style={{ color: 'var(--text)' }}>PRO</span></div>
          <div style={{ color: 'var(--muted)', fontSize: 14 }}>India's AI-Powered Exam Prep Platform</div>
        </div>

        <div className="card">
          <div style={{ fontWeight: 700, letterSpacing: -0.3, fontSize: 20, marginBottom: 24, letterSpacing: 1 }}>SIGN IN</div>

          <div className="form-group">
            <label className="label">Email</label>
            <input className="input" type="email" placeholder="you@example.com" value={form.email} onChange={e => set('email', e.target.value)} onKeyDown={e => e.key === 'Enter' && handleSubmit()} />
          </div>
          <div className="form-group">
            <label className="label">Password</label>
            <div style={{ position: 'relative' }}>
              <input className="input" type={showPw ? 'text' : 'password'} placeholder="Your password" value={form.password} onChange={e => set('password', e.target.value)} onKeyDown={e => e.key === 'Enter' && handleSubmit()} style={{ paddingRight: 40 }} />
              <button type="button" onClick={() => setShowPw(v => !v)} style={{ position: 'absolute', right: 12, top: '50%', transform: 'translateY(-50%)', background: 'none', border: 'none', cursor: 'pointer', color: 'var(--muted)', padding: 0, display: 'flex', alignItems: 'center' }}>
                {showPw ? <EyeOff /> : <Eye />}
              </button>
            </div>
          </div>

          <div style={{ textAlign: 'right', marginBottom: 16 }}>
            <Link to="/forgot-password" style={{ color: 'var(--accent)', fontSize: 13, textDecoration: 'none' }}>Forgot password?</Link>
          </div>

          <button className="btn btn-primary btn-full btn-lg" onClick={handleSubmit} disabled={loading}>
            {loading ? '⏳ Signing in...' : '🚀 Sign In'}
          </button>

          <div style={{ position: 'relative', textAlign: 'center', margin: '20px 0' }}>
            <div className="divider" />
            <span style={{ position: 'absolute', top: -10, left: '50%', transform: 'translateX(-50%)', background: 'var(--surface)', padding: '0 12px', color: 'var(--muted)', fontSize: 12 }}>OR</span>
          </div>

          <button className="btn btn-secondary btn-full" onClick={demoLogin} disabled={loading}>
            🎯 Demo Login (Admin)
          </button>

          <div style={{ textAlign: 'center', marginTop: 20, fontSize: 14, color: 'var(--muted)' }}>
            Don't have an account? <Link to="/register" style={{ color: 'var(--accent)', fontWeight: 600, textDecoration: 'none' }}>Register →</Link>
          </div>
        </div>
      </div>
    </div>
  );
}

// ── REGISTER ──────────────────────────────────────────────────────────────────
export function Register() {
  const { register } = useAuth();
  const navigate = useNavigate();
  const [step, setStep] = useState(1);
  const [form, setForm] = useState({ name: '', email: '', password: '', target_exams: ['jee'], referral_code: '' });
  const [showPw, setShowPw] = useState(false);
  const [loading, setLoading] = useState(false);
  const set = (k, v) => setForm(f => ({ ...f, [k]: v }));

  const toggleExam = (id) => {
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
      toast.success('Account created! 🎉');
      setStep(2); // OTP verification step
    } catch (err) {
      toast.error(err.response?.data?.error || 'Registration failed');
    }
    setLoading(false);
  };

  if (step === 2) return <OTPVerify email={form.email} onSuccess={() => navigate('/dashboard')} />;

  return (
    <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--bg)', padding: 20 }}>
      <div style={{ width: '100%', maxWidth: 480 }}>
        <div style={{ textAlign: 'center', marginBottom: 32 }}>
          <div style={{ fontWeight: 700, letterSpacing: -0.3, fontSize: 26, color: 'var(--accent)', letterSpacing: 3 }}>PARIKSHA<span style={{ color: 'var(--text)' }}>PRO</span></div>
          <div style={{ color: 'var(--muted)', fontSize: 14 }}>Start your free exam prep today</div>
        </div>

        <div className="card">
          <div style={{ fontWeight: 700, letterSpacing: -0.3, fontSize: 20, marginBottom: 24, letterSpacing: 1 }}>CREATE ACCOUNT</div>

          <div className="grid-2">
            <div className="form-group">
              <label className="label">Full Name *</label>
              <input className="input" placeholder="Rahul Kumar" value={form.name} onChange={e => set('name', e.target.value)} />
            </div>
            <div className="form-group">
              <label className="label">Email *</label>
              <input className="input" type="email" placeholder="rahul@example.com" value={form.email} onChange={e => set('email', e.target.value)} />
            </div>
          </div>
          <div className="grid-2">
            <div className="form-group">
              <label className="label">Password *</label>
              <div style={{ position: 'relative' }}>
                <input className="input" type={showPw ? 'text' : 'password'} placeholder="Min 6 chars" value={form.password} onChange={e => set('password', e.target.value)} style={{ paddingRight: 40 }} />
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
            <div className="flex gap-8 wrap">
              {EXAMS.map(e => (
                <button key={e.id} className={`btn btn-sm ${form.target_exams.includes(e.id) ? 'btn-primary' : 'btn-secondary'}`} onClick={() => toggleExam(e.id)} type="button">
                  {e.icon} {e.name}
                </button>
              ))}
            </div>
          </div>

          <div style={{ background: 'rgba(247,183,49,0.08)', border: '1px solid rgba(247,183,49,0.2)', borderRadius: 8, padding: '10px 14px', fontSize: 13, color: 'var(--muted)', marginBottom: 20 }}>
            🎁 Free: 5 mock tests • AI study notes • Forum access • 1 contest credit
          </div>

          <button className="btn btn-primary btn-full btn-lg" onClick={handleRegister} disabled={loading}>
            {loading ? '⏳ Creating account...' : '🚀 Create Free Account'}
          </button>

          <div style={{ textAlign: 'center', marginTop: 16, fontSize: 14, color: 'var(--muted)' }}>
            Already have an account? <Link to="/login" style={{ color: 'var(--accent)', fontWeight: 600, textDecoration: 'none' }}>Sign In →</Link>
          </div>
        </div>
      </div>
    </div>
  );
}

// ── OTP VERIFICATION ──────────────────────────────────────────────────────────
export function OTPVerify({ email, onSuccess }) {
  const navigate = useNavigate();
  const [otp, setOtp] = useState('');
  const [loading, setLoading] = useState(false);
  const [resending, setResending] = useState(false);

  const verify = async () => {
    if (otp.length !== 6) { toast.error('Enter 6-digit OTP'); return; }
    setLoading(true);
    try {
      await authAPI.verifyEmail({ email, otp });
      toast.success('✅ Email verified!');
      if (onSuccess) onSuccess();
      else navigate('/dashboard');
    } catch (err) {
      toast.error(err.response?.data?.error || 'Invalid OTP');
    }
    setLoading(false);
  };

  const resend = async () => {
    setResending(true);
    try {
      await authAPI.resendOTP({ email });
      toast.success('OTP resent to your email');
    } catch { toast.error('Failed to resend'); }
    setResending(false);
  };

  return (
    <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--bg)', padding: 20 }}>
      <div style={{ width: '100%', maxWidth: 400 }}>
        <div className="card" style={{ textAlign: 'center' }}>
          <div style={{ fontSize: 48, marginBottom: 16 }}>📧</div>
          <div style={{ fontWeight: 700, letterSpacing: -0.3, fontSize: 20, marginBottom: 8 }}>VERIFY EMAIL</div>
          <div style={{ color: 'var(--muted)', fontSize: 14, marginBottom: 24 }}>
            We sent a 6-digit code to <strong style={{ color: 'var(--text)' }}>{email}</strong>
          </div>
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
          <button className="btn btn-ghost btn-sm" style={{ marginTop: 16 }} onClick={resend} disabled={resending}>
            {resending ? 'Resending...' : 'Resend OTP'}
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
    if (form.password.length < 6) { toast.error('Password must be at least 6 characters'); return; }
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
      <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--bg)', padding: 20 }}>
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
    <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--bg)', padding: 20 }}>
      <div style={{ width: '100%', maxWidth: 400 }}>
        <div style={{ textAlign: 'center', marginBottom: 32 }}>
          <div style={{ fontWeight: 700, letterSpacing: -0.3, fontSize: 26, color: 'var(--accent)', letterSpacing: 3 }}>PARIKSHA<span style={{ color: 'var(--text)' }}>PRO</span></div>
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
              <div className="form-group" style={{ textAlign: 'left' }}>
                <label className="label">New Password</label>
                <div style={{ position: 'relative' }}>
                  <input className="input" type={showPw ? 'text' : 'password'} placeholder="Min 6 characters" value={form.password} onChange={e => setForm(f => ({ ...f, password: e.target.value }))} style={{ paddingRight: 40 }} onKeyDown={e => e.key === 'Enter' && handleSubmit()} />
                  <button type="button" onClick={() => setShowPw(v => !v)} style={{ position: 'absolute', right: 12, top: '50%', transform: 'translateY(-50%)', background: 'none', border: 'none', cursor: 'pointer', color: 'var(--muted)', padding: 0, display: 'flex', alignItems: 'center' }}>
                    {showPw ? <EyeOff /> : <Eye />}
                  </button>
                </div>
              </div>
              <div className="form-group" style={{ textAlign: 'left' }}>
                <label className="label">Confirm New Password</label>
                <input className="input" type={showPw ? 'text' : 'password'} placeholder="Repeat password" value={form.confirm} onChange={e => setForm(f => ({ ...f, confirm: e.target.value }))} onKeyDown={e => e.key === 'Enter' && handleSubmit()} />
              </div>
              <button className="btn btn-primary btn-full btn-lg" onClick={handleSubmit} disabled={loading || !form.password || !form.confirm} style={{ marginTop: 8 }}>
                {loading ? '⏳ Resetting...' : '🔐 Reset Password'}
              </button>
              <div style={{ marginTop: 16 }}><Link to="/login" style={{ color: 'var(--muted)', fontSize: 13, textDecoration: 'none' }}>← Back to login</Link></div>
            </>
          )}
        </div>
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
    <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--bg)', padding: 20 }}>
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
              <input className="input" type="email" placeholder="your@email.com" value={email} onChange={e => setEmail(e.target.value)} style={{ marginBottom: 16 }} />
              <button className="btn btn-primary btn-full" onClick={send} disabled={loading || !email}>{loading ? '⏳ Sending...' : 'Send Reset Link'}</button>
              <div style={{ marginTop: 16 }}><Link to="/login" style={{ color: 'var(--muted)', fontSize: 13, textDecoration: 'none' }}>← Back to login</Link></div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
