// Run: npm run test:unit --prefix frontend   (node --test, no extra dependency)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { maintenanceOn, MAINTENANCE_TITLE, MAINTENANCE_DESCRIPTION } from '../maintenance.js';
import { maintenanceHtml, sitemapXml } from '../../seo/render.js';

test('maintenanceOn: off unless the flag is exactly "true" (any case, trimmed)', () => {
  for (const v of [undefined, null, '', 'false', 'FALSE', '0', '1', 'yes', 'on', 'truee', 1, false])assert.equal(maintenanceOn(v), false, String(v));
  for (const v of ['true', 'TRUE', 'True', ' true ']) assert.equal(maintenanceOn(v), true, v);
});

test('maintenanceOn: the native Android app ignores the flag', () => {
  assert.equal(maintenanceOn('true', true), false);
  assert.equal(maintenanceOn('true', false), true);
  assert.equal(maintenanceOn('false', true), false);
});

test('maintenanceHtml: title, description, share tags and the no-JavaScript text say "almost ready"; Razorpay is not loaded', () => {
  const index = fs.readFileSync(new URL('../../../index.html', import.meta.url), 'utf8').replaceAll('__SITE_URL__', 'https://example.test');
  assert.match(index, /checkout\.razorpay\.com/);
  const h = maintenanceHtml(index, MAINTENANCE_TITLE, MAINTENANCE_DESCRIPTION);
  assert.equal(MAINTENANCE_TITLE, 'RankDesk: your desk is almost ready');
  assert.match(h, /<title>RankDesk: your desk is almost ready<\/title>/);
  assert.ok(h.includes(`<meta name="description" content="${MAINTENANCE_DESCRIPTION}" />`));
  for (const t of ['og:title', 'twitter:title']) assert.ok(h.includes(`content="${MAINTENANCE_TITLE}"`) && h.includes(t), t);
  assert.ok(!h.includes('checkout.razorpay.com'));
  assert.ok(!/Free accounts take Easy papers|Tukka Meter/.test(h), 'the home page text is gone from <noscript>');
  assert.match(h, /<noscript data-seo>[\s\S]*almost ready[\s\S]*<\/noscript>/);
  assert.match(h, /<script type="module" src="\/src\/main\.jsx"><\/script>/, 'the app entry is still there (the native app runs the real app)');
  assert.doesNotMatch(MAINTENANCE_DESCRIPTION + MAINTENANCE_TITLE, /guarantee|rank \d|\d+ ?(students|users)/i);
});

test('sitemapXml: a custom path list (home only while in maintenance)', () => {
  assert.deepEqual([...sitemapXml('https://example.test', ['/']).matchAll(/<loc>([^<]+)<\/loc>/g)].map(m => m[1]), ['https://example.test/']);
});
