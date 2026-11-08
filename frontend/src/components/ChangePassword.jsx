import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Eye, EyeOff, KeyRound } from 'lucide-react';
import toast from 'react-hot-toast';
import { authAPI } from '../api';
import { authStorage } from '../lib/authStorage';
import { changePasswordCheck, missingSentence, changePasswordError, MIN_PASSWORD, MAX_PASSWORD } from '../lib/changePassword';
import '../styles/change-password.css';

// Profile -> Account -> "Change password". Server contract: PUT /api/auth/change-password (backend/routes/auth.js). On success the server has
// signed every other device out and answers with a fresh token pair for THIS one: it replaces the stored pair in whichever store the session
// already lives in (rotateTokens keeps session vs remembered). Passwords live only in this component's state and are cleared on success.
// Its own file, one import + one JSX line in Profile.jsx.
export default function ChangePassword() {
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ current: '', next: '', confirm: '' });
  const [show, setShow] = useState({ current: false, next: false, confirm: false });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);       // { message, forgot }
  const [tapped, setTapped] = useState(false);

  const { ok, missing } = changePasswordCheck(f);
  const set = (k) => (e) => { setF(v => ({ ...v, [k]: e.target.value })); setErr(null); };
  const reset = () => { setF({ current: '', next: '', confirm: '' }); setShow({ current: false, next: false, confirm: false }); setErr(null); setTapped(false); };

  const submit = async (e) => {
    e.preventDefault();
    if (busy) return;
    if (!ok) { setTapped(true); return; }
    setBusy(true); setErr(null);
    try {
      const { data } = await authAPI.changePassword(f.current, f.next);
      if (data?.tokens?.access && data?.tokens?.refresh) authStorage.rotateTokens(data.tokens.access, data.tokens.refresh);
      reset(); setOpen(false);
      toast.success('Password changed. Other devices will be signed out within the hour.');
    } catch (ex) {
      setErr(changePasswordError(ex));
      if (ex?.response?.data?.reason === 'wrong_password' || ex?.response?.data?.reason === 'google_account') setF(v => ({ ...v, current: '' }));
    }
    setBusy(false);
  };

  const field = (k, id, label, ac) => (
    <div className="me-field">
      <label htmlFor={id}>{label}</label>
      <div className="cp-wrap">
        <input id={id} name={id} type={show[k] ? 'text' : 'password'} autoComplete={ac} autoCapitalize="off" autoCorrect="off" spellCheck={false} value={f[k]} disabled={busy} onChange={set(k)} maxLength={k === 'current' ? 1024 : MAX_PASSWORD + 1} />
        <button type="button" className="cp-eye" aria-label={show[k] ? `Hide ${label.toLowerCase()}` : `Show ${label.toLowerCase()}`} aria-pressed={show[k]} onClick={() => setShow(s => ({ ...s, [k]: !s[k] }))}>
          {show[k] ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
        </button>
      </div>
    </div>
  );

  if (!open) {
    return <button type="button" className="me-btn cp-open" onClick={() => setOpen(true)}><KeyRound size={16} aria-hidden="true" /> Change password</button>;
  }
  return (
    <form className="cp-form" onSubmit={submit} noValidate>
      <div className="cp-h">Change password</div>
      {field('current', 'cp-current', 'Current password', 'current-password')}
      {field('next', 'cp-new', 'New password', 'new-password')}
      <p className="cp-hint">{MIN_PASSWORD} to {MAX_PASSWORD} characters, different from your current one.</p>
      {field('confirm', 'cp-confirm', 'Confirm new password', 'new-password')}
      {!ok && !busy && <p className={`cp-need${tapped ? ' bad' : ''}`} aria-live="polite">{missingSentence(missing)}</p>}
      {err && (
        <div className="cp-error" role="alert">
          {err.message}
          {err.forgot && <> <Link to="/forgot-password" className="cp-forgot">Forgot password</Link></>}
        </div>
      )}
      <div className="cp-actions">
        <button type="button" className="me-btn" disabled={busy} onClick={() => { reset(); setOpen(false); }}>Cancel</button>
        <button type="submit" className={`me-btn me-btn-primary${ok || busy ? '' : ' cp-off'}`} aria-disabled={!ok} disabled={busy}>{busy ? 'Changing…' : 'Change password'}</button>
      </div>
    </form>
  );
}
