// The directly downloadable Android app (/download). Plain ESM, no JSX, so the unit tests can read it.
// To publish a new build, update THIS file and drop the APK at public/downloads/rankdesk.apk (docs/publish-apk.md).
// While `available` is false the page shows "Coming soon" and no download button.
export const APK = {
  available: true,
  url: '/downloads/rankdesk.apk',
  version: '27d51c6',     // short git sha of the build, e.g. 'a1b2c3d'
  sizeMb: 7.9,      // number, e.g. 14.2
  builtOn: '2026-12-26',     // ISO date, e.g. '2026-12-26'
  sha256: 'bf97e662cc6890ae925408a454b1ae7e56412f580f2e0c134559dcfae5af61bf',      // 64 lowercase hex characters of rankdesk.apk
};
export const MIN_ANDROID = { sdk: 23, name: 'Android 6.0' };   // minSdkVersion in android/variables.gradle
export const UNAVAILABLE_TEXT = 'The Android app file is not published yet. Please check back soon, or use RankDesk in your phone browser.';
export const apkReady = (a = APK) => !!a.available && !!a.version && /^[0-9a-f]{64}$/.test(a.sha256 || '') && a.sizeMb > 0 && !!a.builtOn;
