// The one place the session tokens are read or written. "Keep me signed in" (the default) keeps them in localStorage; unticked on the web
// they live in sessionStorage, so closing the browser signs the person out. The native app always keeps them (its WebView is the person's own
// phone and the server-side refresh lifetime is the long one). Tokens already in localStorage from before this existed are simply read as
// "remembered": reads look in sessionStorage first, then localStorage, and the next sign-in or rotation moves them to the right store.
// The password is never stored anywhere.
export const ACCESS_KEY = 'pp_access_token';
export const REFRESH_KEY = 'pp_refresh_token';

const safe = (f, d = null) => { try { return f(); } catch { return d; } }; // storage can throw (private mode, blocked storage)

export const createAuthStorage = ({ local, session, isNative = () => false }) => {
  const get = (k) => safe(() => (isNative() ? null : session?.getItem(k)) || local?.getItem(k) || null);
  const del = (store, k) => safe(() => store?.removeItem(k));
  const inSession = () => !isNative() && !!safe(() => session?.getItem(REFRESH_KEY));
  const put = (store, other, access, refresh) => {
    safe(() => { store.setItem(ACCESS_KEY, access); store.setItem(REFRESH_KEY, refresh); });
    del(other, ACCESS_KEY); del(other, REFRESH_KEY); // never both: a stale copy in the other store would outlive the sign-out
  };
  return {
    getAccess: () => get(ACCESS_KEY),
    getRefresh: () => get(REFRESH_KEY),
    // A sign-in. remember=false only matters on the web; native is always remembered.
    setTokens: (access, refresh, remember = true) => (remember || isNative() ? put(local, session, access, refresh) : put(session, local, access, refresh)),
    // Token rotation (the refresh interceptor): stays in whichever store the session is already in.
    rotateTokens: (access, refresh) => (inSession() ? put(session, local, access, refresh) : put(local, session, access, refresh)),
    clear: () => { for (const s of [local, session]) { del(s, ACCESS_KEY); del(s, REFRESH_KEY); } },
  };
};

// Capacitor installs window.Capacitor in the native WebView; read lazily so this file imports nothing and runs under plain node in the tests.
const win = typeof window !== 'undefined' ? window : {};
export const authStorage = createAuthStorage({
  local: safe(() => win.localStorage),
  session: safe(() => win.sessionStorage),
  isNative: () => !!safe(() => win.Capacitor?.isNativePlatform?.()),
});
