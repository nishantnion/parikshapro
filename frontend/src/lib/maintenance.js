// The pre-launch switch. VITE_MAINTENANCE=true (build time, default off) makes the WEB build show one static screen instead of the app.
// The native Android app ignores it: a phone that already has the app installed must keep working. Pure, so the unit test and vite-seo.mjs can use it.
export const maintenanceOn = (flag, native = false) => String(flag ?? '').trim().toLowerCase() === 'true' && !native;
export const MAINTENANCE_TITLE = 'RankDesk: launching 1 January 2027';
export const MAINTENANCE_DESCRIPTION = 'RankDesk launches on 1 January 2027: AI mock tests for Indian exams that show you where your marks went.';
// Launch countdown shown on the under-construction page: 1 Jan 2027, 00:00 IST. countdownParts is pure (the test passes `now`); done=true once the date has passed.
export const LAUNCH_AT = Date.parse('2027-01-01T00:00:00+05:30');
export const countdownParts = (now, at = LAUNCH_AT) => { const t = Math.max(0, Math.floor((at - now) / 1000)); return { d: Math.floor(t / 86400), h: Math.floor(t % 86400 / 3600), m: Math.floor(t % 3600 / 60), s: t % 60, done: t === 0 }; };
// Festive skin of the page: Christmas snow until the end of 25 Dec 2026 IST, New Year confetti from 26 Dec 00:00 IST. Pure (the test passes `now`).
export const XMAS_UNTIL = Date.parse('2026-12-26T00:00:00+05:30');
export const themeFor = (now, force) => (force === 'xmas' || force === 'ny') ? force : now < XMAS_UNTIL ? 'xmas' : 'ny';
