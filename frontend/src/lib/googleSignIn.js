// Pure helpers for the "Continue with Google" button (components/GoogleButton.jsx). No browser or import.meta here, so node --test can load it.

export const GSI_SRC = 'https://accounts.google.com/gsi/client';

// Google draws its official button 40px tall and does not let a page restyle it. The tap target should be 44px, so the button is
// drawn at 1/GSI_SCALE of the row and scaled up (40 x 1.1 = 44).
export const GSI_SCALE = 1.1;

// Shown only on the web and only when a client id was built in. The Android app needs its own plugin and Android OAuth client.
export const googleEnabled = (clientId, isNative) => typeof clientId === 'string' && clientId.trim() !== '' && !isNative;

// Google accepts a button width of 200..400 px. `rowWidth` is the width the scaled button may occupy.
export const buttonWidth = (rowWidth) => Math.max(200, Math.min(400, Math.floor(rowWidth / GSI_SCALE)));

// What to tell the student when POST /auth/google fails. null = say nothing here (a 429 already got the app-wide "too many requests" toast).
export const googleErrorMessage = (err) => {
  if (!err?.response) return 'Could not reach RankDesk. Check your connection and try again.';
  if (err.response.status === 429) return null;
  const msg = err.response.data?.error;
  return typeof msg === 'string' && msg ? msg : 'Google sign-in failed. Please try again.';
};
