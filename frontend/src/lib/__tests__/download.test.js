// Run: npm run test:unit --prefix frontend
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { APK, MIN_ANDROID, UNAVAILABLE_TEXT, apkReady } from '../../legal/apk.js';
import { PAGES, PUBLIC_PATHS } from '../../seo/pages.js';
import { sitemapXml } from '../../seo/render.js';
import { isPublicPath } from '../../publicPaths.js';

const read = p => fs.readFileSync(new URL(p, import.meta.url), 'utf8');

test('/download is a public, sitemapped page with a description', () => {
  assert.ok(PUBLIC_PATHS.includes('/download'));
  assert.match(PAGES['/download'].title, /Download RankDesk for Android/);
  assert.ok(sitemapXml('https://x.test').includes('https://x.test/download</loc>'));
  assert.ok(isPublicPath('/download'));
});

test('the route is registered and vercel serves its head-only html', () => {
  assert.match(read('../../routes.jsx'), /path="\/download" element=\{<Download \/>\}/);
  const v = JSON.parse(read('../../../vercel.json'));
  assert.ok(v.rewrites.some(r => r.source === '/download' && r.destination === '/download.html'));
});

test('apk data file has the expected shape and ships unavailable', () => {
  assert.deepEqual(Object.keys(APK).sort(), ['available', 'builtOn', 'sha256', 'sizeMb', 'url', 'version']);
  assert.equal(APK.url, '/downloads/rankdesk.apk');
  if (!APK.available) assert.equal(apkReady(), false);
  assert.match(UNAVAILABLE_TEXT, /not published yet/);
});

test('apkReady needs every field and a 64-hex sha256', () => {
  const ok = { available: true, version: 'abc1234', sizeMb: 14.2, builtOn: '2026-12-26', sha256: 'a'.repeat(64) };
  assert.equal(apkReady(ok), true);
  assert.equal(apkReady({ ...ok, sha256: 'xyz' }), false);
  assert.equal(apkReady({ ...ok, version: null }), false);
  assert.equal(apkReady({ ...ok, available: false }), false);
});

test('minimum Android matches variables.gradle', () => {
  const sdk = Number(read('../../../android/variables.gradle').match(/minSdkVersion\s*=\s*(\d+)/)[1]);
  assert.equal(MIN_ANDROID.sdk, sdk);
});

test('vercel.json serves .apk as a download with the required headers and keeps the CSP', () => {
  const v = JSON.parse(read('../../../vercel.json'));
  const h = Object.fromEntries(v.headers.find(x => x.source.includes('.apk')).headers.map(x => [x.key, x.value]));
  assert.equal(h['Content-Type'], 'application/vnd.android.package-archive');
  assert.equal(h['Content-Disposition'], 'attachment; filename="rankdesk.apk"');
  assert.equal(h['X-Content-Type-Options'], 'nosniff');
  assert.match(h['Cache-Control'], /max-age=300/);
  assert.ok(v.headers.some(x => x.headers.some(y => y.key === 'Content-Security-Policy')));
});

test('landing footer links to /download and the page hides the button in the native app', () => {
  assert.match(read('../../pages/Landing.jsx'), /to="\/download"/);
  assert.match(read('../../legal/Download.jsx'), /IS_NATIVE\) return[^\n]*already have the app/);
});
