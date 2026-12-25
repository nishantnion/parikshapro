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

test('maintenanceHtml: title, description, share tags and the no-JavaScript text say "launching 1 January 2027"; Razorpay is not loaded', () => {
  const index = fs.readFileSync(new URL('../../../index.html', import.meta.url), 'utf8').replaceAll('__SITE_URL__', 'https://example.test');
  assert.match(index, /checkout\.razorpay\.com/);
  const h = maintenanceHtml(index, MAINTENANCE_TITLE, MAINTENANCE_DESCRIPTION);
  assert.equal(MAINTENANCE_TITLE, 'RankDesk: launching 1 January 2027');
  assert.match(h, /<title>RankDesk: launching 1 January 2027<\/title>/);
  assert.ok(h.includes(`<meta name="description" content="${MAINTENANCE_DESCRIPTION}" />`));
  for (const t of ['og:title', 'twitter:title']) assert.ok(h.includes(`content="${MAINTENANCE_TITLE}"`) && h.includes(t), t);
  assert.ok(!h.includes('checkout.razorpay.com'));
  assert.ok(!/Free accounts take Easy papers|Confidence Meter/.test(h), 'the home page text is gone from <noscript>');
  assert.match(h, /<noscript data-seo>[\s\S]*launching 1 January 2027[\s\S]*<\/noscript>/);
  assert.match(h, /<script type="module" src="\/src\/main\.jsx"><\/script>/, 'the app entry is still there (the native app runs the real app)');
  assert.doesNotMatch(MAINTENANCE_DESCRIPTION + MAINTENANCE_TITLE, /guarantee|rank \d|\d+ ?(students|users)/i);
});

test('sitemapXml: a custom path list (home only while in maintenance)', () => {
  assert.deepEqual([...sitemapXml('https://example.test', ['/']).matchAll(/<loc>([^<]+)<\/loc>/g)].map(m => m[1]), ['https://example.test/']);
});

test('countdownParts: days/hours/min/sec to 1 Jan 2027 IST, clamps at zero', async () => {
  const { countdownParts, LAUNCH_AT } = await import('../maintenance.js');
  assert.deepEqual(countdownParts(LAUNCH_AT - ((2 * 86400 + 3 * 3600 + 4 * 60 + 5) * 1000)), { d: 2, h: 3, m: 4, s: 5, done: false });
  assert.deepEqual(countdownParts(LAUNCH_AT), { d: 0, h: 0, m: 0, s: 0, done: true });
  assert.equal(countdownParts(LAUNCH_AT + 99999).done, true);
  assert.equal(new Date(LAUNCH_AT).toISOString(), '2026-12-31T18:30:00.000Z');
});

test('themeFor: Christmas skin until the end of 25 Dec IST, New Year skin from 26 Dec 00:00 IST, ?theme= forces one', async () => {
  const { themeFor } = await import('../maintenance.js');
  assert.equal(themeFor(Date.parse('2026-12-19T10:00:00+05:30')), 'xmas');
  assert.equal(themeFor(Date.parse('2026-12-25T23:59:59+05:30')), 'xmas');
  assert.equal(themeFor(Date.parse('2026-12-26T00:00:00+05:30')), 'ny');
  assert.equal(themeFor(Date.parse('2027-01-02T00:00:00+05:30')), 'ny');
  assert.equal(themeFor(0, 'ny'), 'ny'); assert.equal(themeFor(Date.parse('2030-01-01'), 'xmas'), 'xmas'); assert.equal(themeFor(0, 'junk'), 'xmas');
});
