// Vite plugin: (1) fills __SITE_URL__ in index.html from VITE_SITE_URL (default https://rankdeskai.in), in dev and build;
// (2) after a build writes dist/sitemap.xml, dist/robots.txt and one head-only variant per public route (dist/pricing.html ...), which
// vercel.json serves for those exact paths so crawlers that do not run JavaScript still read the right title, description and canonical.
// While VITE_MAINTENANCE=true (src/lib/maintenance.js) the head and the no-JavaScript text of index.html say "launching 1 January 2027", every public route
// serves that same page, and the sitemap lists only the home page.
import fs from 'node:fs';
import path from 'node:path';
import { loadEnv } from 'vite';
import { siteUrl, PUBLIC_PATHS } from '../src/seo/pages.js';
import { sitemapXml, robotsTxt, pageHtml, maintenanceHtml } from '../src/seo/render.js';
import { maintenanceOn, MAINTENANCE_TITLE, MAINTENANCE_DESCRIPTION } from '../src/lib/maintenance.js';

export default function seo() {
  let site = siteUrl(), out = 'dist', maintenance = false;
  return {
    name: 'rankdesk-seo',
    configResolved(c) {
      const env = loadEnv(c.mode, c.envDir || c.root, 'VITE_');
      site = siteUrl(process.env.VITE_SITE_URL || env.VITE_SITE_URL); out = path.resolve(c.root, c.build.outDir);
      maintenance = maintenanceOn(process.env.VITE_MAINTENANCE || env.VITE_MAINTENANCE);
    },
    transformIndexHtml: { order: 'pre', handler: html => { const h = html.replaceAll('__SITE_URL__', site); return maintenance ? maintenanceHtml(h, MAINTENANCE_TITLE, MAINTENANCE_DESCRIPTION) : h; } },
    closeBundle() {
      if (!fs.existsSync(path.join(out, 'index.html'))) return;
      const index = fs.readFileSync(path.join(out, 'index.html'), 'utf8');
      fs.writeFileSync(path.join(out, 'sitemap.xml'), sitemapXml(site, maintenance ? ['/'] : PUBLIC_PATHS));
      fs.writeFileSync(path.join(out, 'robots.txt'), robotsTxt(site));
      for (const p of PUBLIC_PATHS) if (p !== '/') fs.writeFileSync(path.join(out, p.slice(1) + '.html'), maintenance ? index : pageHtml(index, site, p));
    },
  };
}
