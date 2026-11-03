import { createContext, useContext, useState, useEffect } from 'react';
import { authAPI, examAPI } from '../api';
import { initPush, unregisterPush } from '../native';
import { abandonLeftTest, clearStore } from '../lib/examSession';

const AuthContext = createContext(null);

const normalize = (u) => {
  if (!u) return u;
  return {
    ...u,
    target_exams: Array.isArray(u.target_exams)
      ? u.target_exams
      : JSON.parse(u.target_exams || '["jee"]'),
  };
};

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  // True from an explicit logout until the next sign-in. The route guard uses it to send the person to a plain /login
  // instead of remembering the page they just signed out of (?next= is for a session that ran out, not a goodbye).
  const [signedOut, setSignedOut] = useState(false);

  useEffect(() => {
    const token = localStorage.getItem('pp_access_token');
    if (token) {
      authAPI.me().then(async ({ data }) => {
        // Cold start: a test left open is finished here with its saved answers (no resume), BEFORE any route renders (loading stays true).
        // Bounded and silent: offline or slow never holds the app up.
        await abandonLeftTest(examAPI);
        setUser(normalize(data.user));
        // App start with an already-signed-in user — no-ops on web / iOS.
        initPush().catch(() => {});
      }).catch(() => {
        localStorage.removeItem('pp_access_token');
        localStorage.removeItem('pp_refresh_token');
      }).finally(() => setLoading(false));
    } else {
      setLoading(false);
    }
  }, []);

  const login = async (email, password) => {
    const { data } = await authAPI.login({ email, password });
    localStorage.setItem('pp_access_token', data.tokens.access);
    localStorage.setItem('pp_refresh_token', data.tokens.refresh);
    setSignedOut(false);
    setUser(normalize(data.user));
    initPush().catch(() => {});
    return data;
  };

  // Same session set-up as login(): /auth/google answers with the very same body.
  const googleLogin = async (credential, referral_code, target_exams) => {
    const { data } = await authAPI.google(credential, referral_code, target_exams);
    localStorage.setItem('pp_access_token', data.tokens.access);
    localStorage.setItem('pp_refresh_token', data.tokens.refresh);
    setSignedOut(false);
    setUser(normalize(data.user));
    initPush().catch(() => {});
    return data;
  };

  const register = async (formData) => {
    const { data } = await authAPI.register(formData);
    localStorage.setItem('pp_access_token', data.tokens.access);
    localStorage.setItem('pp_refresh_token', data.tokens.refresh);
    setSignedOut(false);
    setUser(normalize(data.user));
    initPush().catch(() => {});
    return data;
  };

  const logout = async () => {
    // Best-effort, and must run before the tokens below are cleared — the
    // DELETE needs the (still valid) access token to identify the device row.
    try { await unregisterPush(); } catch {}
    try { await authAPI.logout(); } catch {}
    localStorage.removeItem('pp_access_token');
    localStorage.removeItem('pp_refresh_token');
    // The open-attempt marker (and the old resumable copy) must not outlive the session on a shared device.
    clearStore();
    localStorage.removeItem('pp_active_exam');
    setSignedOut(true);
    setUser(null);
  };

  const refreshUser = async () => {
    const { data } = await authAPI.me();
    setUser(normalize(data.user));
    return normalize(data.user);
  };

  return (
    <AuthContext.Provider value={{ user, setUser, login, googleLogin, register, logout, refreshUser, loading, signedOut }}>
      {children}
    </AuthContext.Provider>
  );
}

export const useAuth = () => useContext(AuthContext);
