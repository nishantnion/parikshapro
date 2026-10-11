// The "under construction" switch. VITE_MAINTENANCE=true (build time, default off) makes the WEB build show one static screen instead of the app.
// The native Android app ignores it: a phone that already has the app installed must keep working. Pure, so the unit test and vite-seo.mjs can use it.
export const maintenanceOn = (flag, native = false) => String(flag ?? '').trim().toLowerCase() === 'true' && !native;
export const MAINTENANCE_TITLE = 'RankDesk: your desk is almost ready';
export const MAINTENANCE_DESCRIPTION = 'RankDesk is being set up: AI mock tests for Indian exams that show you where your marks went. Coming soon.';
