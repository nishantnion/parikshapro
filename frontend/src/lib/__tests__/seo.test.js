// Run: npm run test:unit --prefix frontend   (node --test, no extra dependency)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PAGES, PUBLIC_PATHS, PRIVATE_PATHS, siteUrl, DEFAULT_SITE_URL } from '../../seo/pages.js';
import { sitemapXml, robotsTxt, pageHtml } from '../../seo/render.js';

const SITE = 'https://example.test';
const index = fs.readFileSync(new URL('../../../index.html', import.meta.url), 'utf8').replaceAll('__SITE_URL__', SITE);

test('siteUrl: default, trailing slash trimmed, junk falls back to the default', () => {
  assert.equal(DEFAULT_SITE_URL, 'https://rankdeskai.in');
  assert.equal(siteUrl(''), DEFAULT_SITE_URL);
  assert.equal(siteUrl(undefined), DEFAULT_SITE_URL);
  assert.equal(siteUrl('https://www.example.test/'), 'https://www.example.test');
  assert.equal(siteUrl('javascript:alert(1)'), DEFAULT_SITE_URL);
  assert.equal(siteUrl('https://a.test/"><script>'), DEFAULT_SITE_URL);
});

test('every public page has a brand title and a description under 160 characters, and none promises a rank or marks', () => {
  assert.deepEqual(PUBLIC_PATHS, ['/', '/pricing', '/about', '/contact', '/privacy', '/terms', '/download', '/refund']);
  for (const p of PUBLIC_PATHS) {
    assert.match(PAGES[p].title, /RankDesk/, p);
    assert.ok(PAGES[p].description.length <= 160 && PAGES[p].description.length >= 50, `${p} ${PAGES[p].description.length}`);
    assert.doesNotMatch(PAGES[p].description, /guarantee|assured|top rank|\bAIR\b|\d+ ?(students|users)/i, p);
  }
  assert.equal((PAGES['/'].description.match(/RankDesk AI/g) || []).length, 1);
});

test('sitemap lists exactly the public routes and nothing private', () => {
  const x = sitemapXml(SITE);
  assert.deepEqual([...x.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m => m[1]), [`${SITE}/`, ...PUBLIC_PATHS.slice(1).map(p => SITE + p)]);
  for (const p of PRIVATE_PATHS) assert.ok(!x.includes(SITE + p), p);
});

test('robots.txt disallows the private routes, allows the rest and links the sitemap', () => {
  const r = robotsTxt(SITE);
  for (const p of ['/admin', '/dashboard', '/exam', '/results']) assert.ok(r.includes(`Disallow: ${p}\n`), p);
  for (const p of PUBLIC_PATHS) assert.ok(!r.includes(`Disallow: ${p}\n`) || p === '/', p);
  assert.ok(!/Disallow: \/\n/.test(r));
  assert.ok(r.endsWith(`Sitemap: ${SITE}/sitemap.xml\n`));
});

test('index.html carries the home tags that pages.js promises, and the JSON-LD parses with no invented ratings or offers', () => {
  assert.ok(index.includes(`<title>${PAGES['/'].title}</title>`));
  assert.ok(index.includes(`<meta name="description" content="${PAGES['/'].description}" />`));
  assert.ok(index.includes(`<link rel="canonical" href="${SITE}/" />`));
  for (const k of ['og:title', 'og:description', 'og:url', 'og:image']) assert.ok(index.includes(`property="${k}"`), k);
  assert.ok(index.includes('name="twitter:card" content="summary_large_image"') && index.includes('name="theme-color"'));
  const ld = JSON.parse(index.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);
  const types = ld['@graph'].map(n => n['@type']);
  assert.deepEqual(types, ['Organization', 'WebSite', 'SoftwareApplication']);
  for (const n of ld['@graph']) { assert.equal(n.name, 'RankDesk'); assert.ok(!('aggregateRating' in n) && !('review' in n) && !('offers' in n)); }
  assert.deepEqual(ld['@graph'][0].alternateName, ['RankDesk AI', 'RankDeskAI']);
  assert.ok(!index.includes('__SITE_URL__'));
});

test('each public route page gets its own head and the shared app scripts', () => {
  for (const p of PUBLIC_PATHS.slice(1)) {
    const h = pageHtml(index, SITE, p);
    assert.ok(h.includes(`<link rel="canonical" href="${SITE}${p}" />`), p);
    assert.ok(h.includes(`<meta property="og:url" content="${SITE}${p}" />`), p);
    assert.equal(h.match(/<title>([^<]*)<\/title>/)[1].replaceAll('&amp;', '&'), PAGES[p].title, p);
    assert.ok(h.includes('<script type="module" src="/src/main.jsx"></script>'), p);
    assert.equal((h.match(/<h1>/g) || []).length, 1, p);
    assert.ok(!h.includes('Confidence Meter'), `${p} must not carry the home text`);
  }
});

test('the landing hero names the brand once as RankDesk AI and index.html fallback matches the page text', () => {
  const landing = fs.readFileSync(new URL('../../pages/Landing.jsx', import.meta.url), 'utf8');
  const lead = landing.match(/<p className="ld-lead">([^<]+)<\/p>/)[1];
  assert.ok(index.includes(lead), 'noscript lead paragraph must equal the Landing hero paragraph');
  assert.equal((lead.match(/RankDesk AI/g) || []).length, 1);
  for (const t of ['Confidence Meter', 'Practise your mistakes']) assert.ok(landing.includes(t) && index.includes(t), t);
  assert.ok(index.includes('No promise of marks, ranks or selection.') && landing.includes('No promise of marks, ranks or selection.'));
});
