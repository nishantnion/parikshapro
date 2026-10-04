// Run with `npm run test:deeplink` (node's built-in runner, no dependency).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { deepLinkToPath, APP_LINK_HOSTS, APP_LINK_EXACT, APP_LINK_PREFIXES, APP_LINK_ALIASES } from '../src/lib/deepLink.js';

const H = `https://${APP_LINK_HOSTS[0]}`;
const ID = '0b9d1c3e-5f6a-4b7c-8d9e-1a2b3c4d5e6f';

test('every email link target maps to its screen', () => {
  assert.equal(deepLinkToPath(`${H}/dashboard`), '/dashboard');
  assert.equal(deepLinkToPath(`${H}/`), '/dashboard');
  assert.equal(deepLinkToPath(H), '/dashboard');
});

test('every allowed route opens, with sub-paths only where the app has them', () => {
  for (const r of APP_LINK_EXACT) assert.equal(deepLinkToPath(`${H}${r}`), r);
  assert.equal(deepLinkToPath(`${H}/results/${ID}`), `/results/${ID}`);
  assert.equal(deepLinkToPath(`${H}/results/${ID}/analysis`), `/results/${ID}/analysis`);
  assert.equal(deepLinkToPath(`${H}/roadmap/jee-main`), '/roadmap/jee-main');
  assert.equal(deepLinkToPath(`${H}/dashboard/`), '/dashboard'); // trailing slash
});

test('/results has no screen of its own: it opens My Tests', () => {
  assert.equal(deepLinkToPath(`${H}/results`), '/my-tests');
  assert.equal(deepLinkToPath(`${H}/results/`), '/my-tests');
  assert.equal(deepLinkToPath(`${H}/results?utm_source=email`), '/my-tests?utm_source=email');
  assert.equal(deepLinkToPath(`${H}/results/..`), '/dashboard');
});

test('a sub-path under a route that takes none is refused', () => {
  for (const p of ['/dashboard/x', '/my-tests/x', '/study/x', '/forum/1', '/mentors/1', '/rankings/x', '/schedule/x'])
    assert.equal(deepLinkToPath(`${H}${p}`), null, p);
});

test('the manifest intent-filter and the mapper list the same paths', () => {
  const xml = readFileSync(new URL('../android/app/src/main/AndroidManifest.xml', import.meta.url), 'utf8')
    .replace(/<!--[\s\S]*?-->/g, '');
  const attr = (n) => [...xml.matchAll(new RegExp(`android:${n}="([^"]*)"`, 'g'))].map((m) => m[1]);
  assert.deepEqual(attr('host'), APP_LINK_HOSTS);
  assert.deepEqual(attr('path').sort(), ['/', ...APP_LINK_EXACT, ...Object.keys(APP_LINK_ALIASES)].sort());
  assert.deepEqual(attr('pathPrefix').sort(), [...APP_LINK_PREFIXES].sort());
});

test('query string is preserved, hash is dropped', () => {
  assert.equal(deepLinkToPath(`${H}/test-instructions?exam=${ID}`), `/test-instructions?exam=${ID}`);
  assert.equal(deepLinkToPath(`${H}/dashboard?utm_source=email&a=1#top`), '/dashboard?utm_source=email&a=1');
  assert.equal(deepLinkToPath(`${H}/dashboard?`), '/dashboard');
});

test('an odd query is dropped, the screen still opens', () => {
  assert.equal(deepLinkToPath(`${H}/dashboard?next=<script>`), '/dashboard');
  assert.equal(deepLinkToPath(`${H}/dashboard?next=https://evil.com`), '/dashboard');
});

test('host is matched exactly', () => {
  assert.equal(deepLinkToPath('https://evil.com/dashboard'), null);
  assert.equal(deepLinkToPath(`https://${APP_LINK_HOSTS[0]}.evil.com/dashboard`), null);
  assert.equal(deepLinkToPath(`https://evil-${APP_LINK_HOSTS[0]}/dashboard`), null);
  assert.equal(deepLinkToPath(`https://other.vercel.app/dashboard`), null);
  assert.equal(deepLinkToPath(`https://${APP_LINK_HOSTS[0]}@evil.com/dashboard`), null);
  assert.equal(deepLinkToPath(`https://evil.com@${APP_LINK_HOSTS[0]}/dashboard`), null);
  assert.equal(deepLinkToPath(`https://${APP_LINK_HOSTS[0]}:8443/dashboard`), null);
});

test('only https is accepted', () => {
  assert.equal(deepLinkToPath(`http://${APP_LINK_HOSTS[0]}/dashboard`), null);
  assert.equal(deepLinkToPath(`in.parikshapro.app://${APP_LINK_HOSTS[0]}/dashboard`), null);
  assert.equal(deepLinkToPath(`javascript:alert(1)//${APP_LINK_HOSTS[0]}/dashboard`), null);
  assert.equal(deepLinkToPath('/dashboard'), null);
  assert.equal(deepLinkToPath('//evil.com/dashboard'), null);
});

test('double slash and protocol-relative paths', () => {
  assert.equal(deepLinkToPath(`${H}//evil.com`), null);
  assert.equal(deepLinkToPath(`${H}//evil.com/dashboard`), null);
  assert.equal(deepLinkToPath(`${H}/dashboard//evil.com`), null);
  assert.equal(deepLinkToPath(`${H}///`), null);
});

test('backslashes are refused', () => {
  assert.equal(deepLinkToPath(`${H}\\evil.com`), null);
  assert.equal(deepLinkToPath(`${H}/dashboard\\..\\..\\evil`), null);
  assert.equal(deepLinkToPath(`${H}/\\evil.com`), null);
  assert.equal(deepLinkToPath(`https:\\\\${APP_LINK_HOSTS[0]}\\dashboard`), null);
});

test('encoded traversal and encoded separators are refused', () => {
  assert.equal(deepLinkToPath(`${H}/dashboard/%2e%2e/%2e%2e/evil`), null);
  assert.equal(deepLinkToPath(`${H}/dashboard%2f%2fevil.com`), null);
  assert.equal(deepLinkToPath(`${H}/dashboard%5cevil`), null);
  assert.equal(deepLinkToPath(`${H}/%2fevil.com`), null);
  assert.equal(deepLinkToPath(`${H}/results/%252e%252e`), null);
});

test('plain dot-segments cannot climb out of a route into a non-route', () => {
  // new URL() normalises these before we look, so the result is judged on what remains
  assert.equal(deepLinkToPath(`${H}/dashboard/../privacy`), null);
  assert.equal(deepLinkToPath(`${H}/dashboard/../dashboard`), '/dashboard');
  assert.equal(deepLinkToPath(`${H}/dashboard/..`), '/dashboard');
});

test('public pages, the API and web-only screens stay in the browser', () => {
  for (const p of ['privacy', 'terms', 'refund', 'contact', 'about', 'pricing', 'api/health', 'api',
    'billing', 'admin', 'login', 'register', 'reset-password', 'exam', 'unknown'])
    assert.equal(deepLinkToPath(`${H}/${p}`), null, p);
});

test('a path that only starts like a route is not that route', () => {
  assert.equal(deepLinkToPath(`${H}/resultsx`), null);
  assert.equal(deepLinkToPath(`${H}/dashboard-evil`), null);
  assert.equal(deepLinkToPath(`${H}/results-evil/${ID}`), null);
  assert.equal(deepLinkToPath(`${H}/__proto__`), null);
  assert.equal(deepLinkToPath(`${H}/constructor`), null);
  assert.equal(deepLinkToPath(`${H}/Results`), null);
  assert.equal(deepLinkToPath(`${H}/results.evil`), null);
});

test('garbage in, null out', () => {
  for (const v of [undefined, null, 42, {}, '', ' ', 'not a url', `${H}/dashboard\n`, `${H}/dashboard\u0000`, `${H}/dash\u007fboard`,`${H}/dash board`,
    `${H}/dashboard${'a'.repeat(2000)}`])
    assert.equal(deepLinkToPath(v), null);
});
