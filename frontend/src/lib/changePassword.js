// Profile -> Account -> Change password. Pure rules, so the form and the unit tests share them. Server contract: PUT /api/auth/change-password
// in backend/routes/auth.js (new password 8 to 128 characters, different from the current one). Nothing here stores or logs a password.
export const MIN_PASSWORD = 8;
export const MAX_PASSWORD = 128;

// What is still missing, in plain words, and whether the form may be sent. Lengths are counted in characters as typed (no trimming: a space is a character).
export const changePasswordCheck = ({ current = '', next = '', confirm = '' } = {}) => {
  const missing = [];
  if (!current) missing.push('your current password');
  if (!next) missing.push('a new password');
  else if (next.length < MIN_PASSWORD) missing.push(`a new password of at least ${MIN_PASSWORD} characters`);
  else if (next.length > MAX_PASSWORD) missing.push(`a new password of at most ${MAX_PASSWORD} characters`);
  else if (current && next === current) missing.push('a new password that is different from the current one');
  if (next && !confirm) missing.push('the new password typed again');
  else if (next && confirm !== next) missing.push('the two new passwords to match');
  return { ok: missing.length === 0, missing };
};

// "Enter X, Y and Z."
export const missingSentence = (missing) => (missing.length ? `Enter ${missing.length > 1 ? `${missing.slice(0, -1).join(', ')} and ${missing[missing.length - 1]}` : missing[0]}.` : '');

// An axios error from the call -> { message, forgot } (forgot: show the "Forgot password" button). The server's `reason` decides; never echoes input.
export const changePasswordError = (err) => {
  const r = err?.response;
  if (!r) return { message: "We couldn't reach RankDesk. Check your connection and try again.", forgot: false };
  const reason = r.data?.reason;
  if (reason === 'wrong_password') return { message: 'That is not your current password. Nothing was changed.', forgot: true };
  if (reason === 'google_account') return { message: 'That is not your current password. If you signed up with Google and never set a password, use "Forgot password" to set one first.', forgot: true };
  if (r.status === 429) return { message: 'Too many attempts. Please wait a few minutes and try again.', forgot: false };
  if (reason === 'same_password') return { message: 'The new password must be different from your current one.', forgot: false };
  if (reason === 'account_changed') return { message: 'Your password just changed somewhere else. Please try again.', forgot: false };
  if (r.status === 400) return { message: `Enter your current password and a new one of ${MIN_PASSWORD} to ${MAX_PASSWORD} characters.`, forgot: false };
  if (r.status === 401) return { message: 'Your session has ended. Please sign in again.', forgot: false };
  return { message: 'Something went wrong. Please try again.', forgot: false };
};
