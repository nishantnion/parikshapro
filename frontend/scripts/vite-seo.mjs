// Vite plugin: (1) fills __SITE_URL__ in index.html from VITE_SITE_URL (default https://rankdeskai.in), in dev and build;
// (2) after a build writes dist/sitemap.xml, dist/robots.txt and one head-only variant per public route (dist/pricing.html ...), which
// vercel.json serves for those exact paths so crawlers that do not run JavaScript still read the right title, description and canonical.
import fs from 'node:fs';
import path from 'node:path';
import { loadEnv } from 'vite';
import { siteUrl, PUBLIC_PATHS } from '../src/seo/pages.js';
import { sitemapXml, robotsTxt, pageHtml } from '../src/seo/render.js';

export default function seo() {
  let site = siteUrl(), out = 'dist';
  return {
    name: 'rankdesk-seo',
    configResolved(c) { site = siteUrl(process.env.VITE_SITE_URL || loadEnv(c.mode, c.envDir || c.root, 'VITE_').VITE_SITE_URL); out = path.resolve(c.root, c.build.outDir); },
    transformIndexHtml: { order: 'pre', handler: html => html.replaceAll('__SITE_URL__', site) },
    closeBundle() {
      if (!fs.existsSync(path.join(out, 'index.html'))) return;
      const index = fs.readFileSync(path.join(out, 'index.html'), 'utf8');
      fs.writeFileSync(path.join(out, 'sitemap.xml'), sitemapXml(site));
      fs.writeFileSync(path.join(out, 'robots.txt'), robotsTxt(site));
      for (const p of PUBLIC_PATHS) if (p !== '/') fs.writeFileSync(path.join(out, p.slice(1) + '.html'), pageHtml(index, site, p));
    },
  };
}
