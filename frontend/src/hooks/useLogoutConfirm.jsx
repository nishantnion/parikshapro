import { useCallback, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from './useAuth';
import LogoutDialog from '../components/LogoutConfirm';

// One way to log out, with the same confirmation everywhere. Usage:
//   const { askLogout, logoutDialog } = useLogoutConfirm();   ...   <button onClick={askLogout}>Log out</button>   {logoutDialog}
export function useLogoutConfirm() {
  const { logout } = useAuth();
  const navigate = useNavigate();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);

  const close = useCallback(() => { if (!busy) setAsking(false); }, [busy]);
  const confirm = async () => {
    if (busy) return;
    setBusy(true);
    try { await logout(); } finally { setBusy(false); setAsking(false); }
    navigate('/login', { replace: true });
  };

  return { askLogout: () => setAsking(true), logoutDialog: asking ? <LogoutDialog busy={busy} onCancel={close} onConfirm={confirm} /> : null };
}
