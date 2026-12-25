// The directly downloadable Android app (/download). Plain ESM, no JSX, so the unit tests can read it.
// To publish a new build, update THIS file and drop the APK at public/downloads/rankdesk.apk (docs/publish-apk.md).
// While `available` is false the page shows "Coming soon" and no download button.
export const APK = {
  available: false,
  url: '/downloads/rankdesk.apk',
  version: null,     // short git sha of the build, e.g. 'a1b2c3d'
  sizeMb: null,      // number, e.g. 14.2
  builtOn: null,     // ISO date, e.g. '2026-12-26'
  sha256: null,      // 64 lowercase hex characters of rankdesk.apk
};
export const MIN_ANDROID = { sdk: 23, name: 'Android 6.0' };   // minSdkVersion in android/variables.gradle
export const UNAVAILABLE_TEXT = 'The Android app file is not published yet. Please check back soon, or use RankDesk in your phone browser.';
const isoDate = d => /^\d{4}-\d{2}-\d{2}$/.test(d || '') && Number.isFinite(Date.parse(`${d}T00:00:00Z`)) && new Date(`${d}T00:00:00Z`).toISOString().slice(0, 10) === d;
export const apkReady = (a = APK) => a.available === true && /^[0-9a-f]{7}$/.test(a.version || '') && /^[0-9a-f]{64}$/.test(a.sha256 || '') && typeof a.sizeMb === 'number' && a.sizeMb > 0 && isoDate(a.builtOn);
