// Build-time renderers (used by scripts/vite-seo.mjs and the unit tests). No dependencies.
import { PAGES, PUBLIC_PATHS, PRIVATE_PATHS } from './pages.js';

export const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
export const pageUrl = (site, path) => site + (path === '/' ? '/' : path);

export const sitemapXml = (site, paths = PUBLIC_PATHS) => `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${paths.map(p => `  <url><loc>${esc(pageUrl(site, p))}</loc></url>`).join('\n')}\n</urlset>\n`;

export const robotsTxt = site => `User-agent: *\nAllow: /\n${PRIVATE_PATHS.map(p => `Disallow: ${p}`).join('\n')}\n\nSitemap: ${site}/sitemap.xml\n`;

// Every pattern must match, so a change to index.html that this no longer understands fails the build instead of shipping a route
// page that still carries the home page's tags.
const swap = (html, re, to) => { if (!re.test(html)) throw new Error(`seo: index.html has no match for ${re}`); return html.replace(re, () => to); };

// The built index.html, re-headed for one public route: the title, description, canonical and share tags a crawler reads WITHOUT running
// JavaScript, plus a short fallback in <noscript>. Users get the same single-page app (same script tags); usePageMeta sets identical values.
export const pageHtml = (index, site, path) => {
  const p = PAGES[path], url = pageUrl(site, path);
  let h = swap(index, /<title>[^<]*<\/title>/, `<title>${esc(p.title)}</title>`);
  h = swap(h, /<meta name="description" content="[^"]*" \/>/, `<meta name="description" content="${esc(p.description)}" />`);
  h = swap(h, /<link rel="canonical" href="[^"]*" \/>/, `<link rel="canonical" href="${esc(url)}" />`);
  h = swap(h, /<meta property="og:title" content="[^"]*" \/>/, `<meta property="og:title" content="${esc(p.title)}" />`);
  h = swap(h, /<meta property="og:description" content="[^"]*" \/>/, `<meta property="og:description" content="${esc(p.description)}" />`);
  h = swap(h, /<meta property="og:url" content="[^"]*" \/>/, `<meta property="og:url" content="${esc(url)}" />`);
  h = swap(h, /<meta name="twitter:title" content="[^"]*" \/>/, `<meta name="twitter:title" content="${esc(p.title)}" />`);
  h = swap(h, /<meta name="twitter:description" content="[^"]*" \/>/, `<meta name="twitter:description" content="${esc(p.description)}" />`);
  const nav = PUBLIC_PATHS.map(q => `<a href="${q}">${esc(q === '/' ? 'Home' : PAGES[q].h1)}</a>`).join(' · ');
  return swap(h, /<noscript data-seo>[\s\S]*?<\/noscript>/, `<noscript data-seo><main><h1>${esc(p.h1)}</h1><p>${esc(p.description)}</p><p>This page needs JavaScript to show its full text.</p><nav>${nav}</nav></main></noscript>`);
};

// The built index.html while VITE_MAINTENANCE=true (src/lib/maintenance.js): the head and the no-JavaScript fallback say "launching 1 January 2027", and the
// Razorpay script is not loaded for a page that cannot sell anything. Run once on index.html; every public route then serves this same page.
export const maintenanceHtml = (html, title, description) => {
  let h = swap(html, /<title>[^<]*<\/title>/, `<title>${esc(title)}</title>`);
  for (const [re, to] of [[/<meta name="description" content="[^"]*" \/>/, `<meta name="description" content="${esc(description)}" />`],
    [/<meta property="og:title" content="[^"]*" \/>/, `<meta property="og:title" content="${esc(title)}" />`], [/<meta property="og:description" content="[^"]*" \/>/, `<meta property="og:description" content="${esc(description)}" />`],
    [/<meta name="twitter:title" content="[^"]*" \/>/, `<meta name="twitter:title" content="${esc(title)}" />`], [/<meta name="twitter:description" content="[^"]*" \/>/, `<meta name="twitter:description" content="${esc(description)}" />`],
    [/[ \t]*<script src="https:\/\/checkout\.razorpay\.com\/v1\/checkout\.js"><\/script>\r?\n?/, '']]) h = swap(h, re, to);
  return swap(h, /<noscript data-seo>[\s\S]*?<\/noscript>/, `<noscript data-seo><main><h1>RankDesk by Nion Group</h1><p>${esc(title)}.</p><p>${esc(description)}</p><p>This page needs JavaScript to show its full text.</p></main></noscript>`);
};
