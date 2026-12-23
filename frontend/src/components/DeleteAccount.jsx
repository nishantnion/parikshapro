import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { TriangleAlert } from 'lucide-react';
import toast from 'react-hot-toast';
import { userAPI } from '../api';
import { useAuth } from '../hooks/useAuth';
import { testsLeft } from '../legal/facts';
import { unregisterPush } from '../native';
import '../styles/delete-account.css';

// Profile → Danger zone → "Delete my account" (Google Play in-app deletion; the Privacy page
// promises exactly this path). Server contract: DELETE /api/user/account in backend/routes/account.js.
// Linkable as /profile#delete-account — the panel opens and scrolls into view.
//
// Its own file, one import + one JSX line in Profile.jsx, so other Profile work does not collide.

// Every key this app writes is `pp_`-prefixed: tokens, the open-attempt marker (pp_exam_open),
// roadmap ticks (pp_roadmap_v1_*), pp_catalogue_v1, the last exam/note, onboarding/intro flags,
// theme, the push token, and the pending start in sessionStorage. A deleted account leaves none
// of them on a shared phone.
const wipeLocal = () => {
  for (const store of [window.localStorage, window.sessionStorage]) {
    try { Object.keys(store).filter(k => k.startsWith('pp_')).forEach(k => store.removeItem(k)); } catch { /* storage unavailable */ }
  }
};

export default function DeleteAccount() {
  const { user, setUser } = useAuth();
  const navigate = useNavigate();
  const { hash } = useLocation();
  const ref = useRef(null);
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [tapped, setTapped] = useState(false);   // pressed while not valid: the message under the fields turns red

  useEffect(() => {
    if (hash === '#delete-account') { setOpen(true); ref.current?.scrollIntoView({ block: 'start' }); }
  }, [hash]);

  const pwOk = password.length > 0;
  const confirmOk = confirm.trim().toUpperCase() === 'DELETE';
  const ready = pwOk && confirmOk && !busy;
  const missing = [!pwOk && 'your current password', !confirmOk && 'the word DELETE'].filter(Boolean).join(' and ');

  const submit = async (e) => {
    e.preventDefault();
    if (!ready) { setTapped(true); return; }
    setBusy(true); setError('');
    try {
      await userAPI.deleteAccount(password);
    } catch (err) {
      const r = err.response;
      if (r?.data?.reason === 'wrong_password') { setPassword(''); setError('That password is not right. Nothing was deleted.'); }
      else if (r?.status === 429) setError(r.data?.error || 'Too many attempts. Please wait a while and try again.');
      else if (r?.data?.error) setError(r.data.error);
      // No response: the delete may or may not have happened. Trying again is safe either way.
      else setError("We couldn't reach RankDesk. Check your connection and try again.");
      setBusy(false);
      return;
    }
    // Storage first: with no pp_push_token left, unregisterPush makes no API call (the session is
    // already dead server-side, and a 401 there would hard-redirect and drop the toast); it only
    // detaches the native push listeners.
    wipeLocal();
    try { await unregisterPush(); } catch { /* best-effort */ }
    setUser(null);
    // The auth guard on any protected route picks login or the native intro, the same as a sign-out.
    navigate('/dashboard', { replace: true });
    toast.success('Your account has been deleted.');
  };

  const credits = testsLeft(user);

  // The API refuses admin accounts (403 not_student); offering them a button that cannot work is worse.
  if (user?.role !== 'student') return null;

  return (
    <section className="me-card da" id="delete-account" ref={ref} aria-labelledby="da-title">
      <h2 className="me-card-title" id="da-title">Danger zone</h2>
      {!open ? (
        <button type="button" className="me-btn me-btn-danger da-open" onClick={() => setOpen(true)}>
          Delete my account
        </button>
      ) : (
        <form className="da-form" onSubmit={submit} noValidate>
          <div className="da-warn"><TriangleAlert size={18} aria-hidden="true" /> This permanently deletes your account. It cannot be undone.</div>
          <div className="da-block">
            <div className="da-h">Deleted</div>
            <ul>
              <li>Your profile: name, email, state and referral code</li>
              <li>All your tests, answers and scores. You leave every ranking.</li>
              <li>Your notes, forum posts, replies and votes</li>
              <li>Notifications, mentor requests and question reports</li>
            </ul>
          </div>
          <div className="da-block">
            <div className="da-h">Kept</div>
            <p>In our own records, payment records (amount, date, invoice number, Razorpay payment id) are kept for accounting, without your name or email. A one-way keyed fingerprint of your email is also kept, so the sign-up offer cannot be claimed twice. The payment processor (Razorpay) keeps its own record of the payment.</p>
          </div>
          <div className="da-block">
            <div className="da-h">Lost</div>
            <p>Your remaining {credits === 1 ? 'test credit' : `${credits} test credits`} and the rest of any plan. Deleting your account is not a reason for a refund; see the <Link to="/refund">Refund policy</Link> for the cases we do refund. If you paid and the package never showed up, or you were charged twice, contact us before you delete.</p>
          </div>

          <div className="me-field">
            <label htmlFor="da-pw">Your current password</label>
            <input id="da-pw" type="password" autoComplete="current-password" value={password} disabled={busy} onChange={e => setPassword(e.target.value)} />
          </div>
          <div className="me-field">
            <label htmlFor="da-confirm">Type DELETE to confirm</label>
            <input id="da-confirm" autoComplete="off" autoCapitalize="characters" spellCheck={false} value={confirm} disabled={busy} onChange={e => setConfirm(e.target.value)} />
          </div>
          <p className="da-hint">Forgot your password? Log out and use &quot;Forgot password&quot; first. Signed up with Google? You have no password yet: choose &quot;Forgot password&quot; first to set one.</p>
          {!ready && !busy && <p className={`da-need${tapped ? ' bad' : ''}`} role={tapped ? 'alert' : undefined}>{tapped ? 'Not deleted yet. ' : ''}To delete, enter {missing}.</p>}
          {error && <div className="da-error" role="alert">{error}</div>}
          <div className="da-actions">
            <button type="button" className="me-btn" disabled={busy} onClick={() => { setOpen(false); setPassword(''); setConfirm(''); setError(''); setTapped(false); }}>Cancel</button>
            <button type="submit" className={`me-btn da-go${ready || busy ? '' : ' da-off'}`} aria-disabled={!ready} disabled={busy}>{busy ? 'Deleting…' : 'Delete forever'}</button>
          </div>
        </form>
      )}
    </section>
  );
}
