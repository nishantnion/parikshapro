import { useEffect } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';
import { OTPVerify } from './Auth';

// Verify an email address at any time, for a signed-in account.
//
// This did not exist. The code screen lived only inside the register flow, so a student who
// closed the app after signing up could never verify, and since generation now requires a
// verified email, could never take a test. The Generating screen even offered to "resend the
// verification email" with nowhere to type what arrived.
//
// `?back=/path` returns to where they were headed (the test they were starting).
export default function VerifyEmail() {
  const { user, refreshUser } = useAuth();
  const navigate = useNavigate();
  const { search } = useLocation();
  const back = new URLSearchParams(search).get('back');
  // Same-origin paths only, so a crafted link cannot bounce a student off the app.
  const target = back && /^\/(?!\/)[A-Za-z0-9/_-]*$/.test(back) ? back : '/dashboard';

  useEffect(() => { if (user?.is_verified) navigate(target, { replace: true }); }, [user?.is_verified, navigate, target]);

  if (!user) return null;
  return (
    <OTPVerify
      email={user.email}
      onSuccess={async () => { try { await refreshUser(); } catch { /* the server is the gate; a stale copy is harmless */ } navigate(target, { replace: true }); }}
    />
  );
}
