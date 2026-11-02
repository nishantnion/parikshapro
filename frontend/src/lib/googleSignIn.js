// Pure helpers for the "Continue with Google" button (components/GoogleButton.jsx). No browser or import.meta here, so node --test can load it.

export const GSI_SRC = 'https://accounts.google.com/gsi/client';

// Google draws its official button 40px tall and does not let a page restyle it. The tap target should be 44px, so the button is
// drawn at 1/GSI_SCALE of the row and scaled up (40 x 1.1 = 44).
export const GSI_SCALE = 1.1;

// Shown (on the web and in the Android app) only when a client id was built in. It is the WEB client id on both: the app asks Google for an
// ID token whose audience is that client, which is what POST /auth/google checks. The Android OAuth client is matched by package name + SHA-1 on Google's side.
export const googleEnabled = (clientId) => typeof clientId === 'string' && clientId.trim() !== '';

// Google accepts a button width of 200..400 px. `rowWidth` is the width the scaled button may occupy.
export const buttonWidth = (rowWidth) => Math.max(200, Math.min(400, Math.floor(rowWidth / GSI_SCALE)));

// What to tell the student when POST /auth/google fails. null = say nothing here (a 429 already got the app-wide "too many requests" toast).
export const googleErrorMessage = (err) => {
  if (!err?.response) return 'Could not reach RankDesk. Check your connection and try again.';
  if (err.response.status === 429) return null;
  const msg = err.response.data?.error;
  return typeof msg === 'string' && msg ? msg : 'Google sign-in failed. Please try again.';
};

// ── Android app (Credential Manager through @capgo/capacitor-social-login) ──────────────────────────────────────────────────

// The ID token out of the plugin's login() answer ({ provider, result: { idToken, ... } }), or null. Never logged.
export const idTokenFrom = (res) => {
  const t = res?.result?.idToken;
  return typeof t === 'string' && t.trim() !== '' ? t : null;
};

export const NO_ID_TOKEN = 'NO_ID_TOKEN';

// What to tell the student when the Google account chooser fails or comes back empty. null = say nothing (they closed it themselves).
// The plugin rejects with { message, code }: only the cancel has a stable code, the rest is told apart by the Android exception text.
// That text never holds a token, but it is not shown raw or logged either.
export const nativeGoogleErrorMessage = (err) => {
  const code = String(err?.code ?? '');
  const msg = String(err?.message ?? '');
  if (code === 'USER_CANCELLED' || /cancel/i.test(msg)) return null;
  if (code === NO_ID_TOKEN) return 'Google did not send a sign-in token. Please try again.';
  if (/28444|developer console|not configured for this installed build|\b10:/i.test(msg)) return 'Google sign-in is not set up for this version of the app. Use your email and password for now.';
  if (/no credentials? available|no (google )?accounts?\b|matching credential|NoCredential/i.test(msg)) return 'No Google account found on this phone. Add one in Settings, or use your email and password.';
  if (/play services|credential ?provider|provider.{0,20}(not found|unavailable|missing)|unsupported|SERVICE_(MISSING|VERSION_UPDATE_REQUIRED|DISABLED|INVALID)|API_UNAVAILABLE/i.test(msg)) return 'Google Play services is missing or out of date on this phone. Update it in the Play Store, or use your email and password.';
  if (/network|time(d)? ?out|unable to resolve|unknownhost|unreachable|connection|offline|internet/i.test(msg)) return 'Could not reach Google. Check your connection and try again.';
  return 'Google sign-in failed. Please try again.';
};
