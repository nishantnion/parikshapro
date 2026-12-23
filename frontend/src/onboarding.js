// Has this device finished first-run onboarding?
//
// localStorage first, with an in-memory fallback. If storage throws on write but
// not on read (full, or an old private-mode Safari), finishing onboarding used
// to be forgotten at once and the redirect to /welcome sent the student straight
// back, forever. The memory flag outlives the click even when storage will not.
let inMemory = false;
const KEY = 'pp_onboarded';

export const hasOnboarded = () => {
  if (inMemory) return true;
  try { return localStorage.getItem(KEY) === '1'; } catch { return true; } // unreadable: never trap anyone
};

export const markOnboarded = () => {
  inMemory = true;
  try { localStorage.setItem(KEY, '1'); } catch { /* the memory flag covers this session */ }
};
