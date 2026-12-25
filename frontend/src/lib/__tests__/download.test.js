// Run: npm run test:unit --prefix frontend
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createHash } from 'node:crypto';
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
  assert.match(read('../../routes.jsx'), /!IS_NATIVE && <Route path="\/download" element=\{<Download \/>\}/);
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
  assert.equal(apkReady({ ...ok, version: '27d51c6a' }), false);
  assert.equal(apkReady({ ...ok, builtOn: '2026-13-40' }), false);
  assert.equal(apkReady({ ...ok, builtOn: 'yesterday' }), false);
  assert.equal(apkReady({ ...ok, sizeMb: '7.9' }), false);
});

test('when apk.js says available, the committed file exists and matches its sha256 and size', () => {
  if (!APK.available) return;
  const f = new URL('../../../public/downloads/rankdesk.apk', import.meta.url);
  assert.ok(fs.existsSync(f), 'available:true but public/downloads/rankdesk.apk is missing');
  const b = fs.readFileSync(f);
  assert.equal(createHash('sha256').update(b).digest('hex'), APK.sha256);
  assert.ok(Math.abs(b.length / 1048576 - APK.sizeMb) <= 0.05, `size ${b.length} vs ${APK.sizeMb} MB`);
});

test('the SPA fallback rewrite leaves /downloads/ alone so a missing file is a 404', () => {
  const v = JSON.parse(read('../../../vercel.json'));
  assert.ok(v.rewrites.some(r => r.destination === '/index.html' && r.source.includes('(?!downloads/)')));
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
