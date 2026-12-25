// What search engines and link previews see for each PUBLIC route. Plain ESM with no JSX and no import.meta.env on purpose: the
// React pages (via usePageMeta), the Vite build plugin (scripts/vite-seo.mjs) and the unit tests all read this one file.
// Nothing here may promise marks, ranks or selection, or state a number the product cannot produce (no ratings, no user counts).
import { BUSINESS as B } from '../legal/business.js';

// The domain is planned and not bought yet, so it is never hardcoded in markup: VITE_SITE_URL decides (frontend/.env.example).
export const DEFAULT_SITE_URL = 'https://rankdeskai.in';
export const siteUrl = v => { const s = String(v || '').trim().replace(/\/+$/, ''); return /^https?:\/\/[^\s"'<>]+$/.test(s) ? s : DEFAULT_SITE_URL; };

// `h1` feeds the no-JavaScript fallback only. Descriptions stay under 160 characters (unit-tested).
// The other six reuse the heading each page shows (LegalPage title), so the no-JavaScript fallback and the page agree.
const legal = (h1, description) => ({ title: `${h1} | ${B.brand}`, description, h1 });
export const PAGES = {
  '/': { title: `${B.brand}: AI mock tests for JEE, NEET, SSC, UPSC and more`, description: `${B.brand} AI makes mock tests for JEE, NEET, UPSC, SSC and more with a timer and negative marking. See where your marks went. Free to start.` },
  '/pricing': legal('Pricing', `What a free ${B.brand} account includes, what each paid pack adds, how long it lasts and the refund conditions.`),
  '/about': legal('About Us', `${B.brand} is an exam-practice platform run by ${B.legalName}. It does not promise marks, ranks or selection and is not affiliated with NTA, UPSC or SSC.`),
  '/contact': legal('Contact Us', `How to reach ${B.legalName}, who runs ${B.brand}, for a question about a payment, your account or the app.`),
  '/privacy': legal('Privacy Policy', `What ${B.brand} collects, why, who it is shared with, and the choices you have, including deleting your account.`),
  '/terms': legal('Terms & Conditions', `The terms for using ${B.brand}: AI-written practice papers, accounts, payments, and what we do not promise.`),
  '/download': legal(`Download ${B.brand} for Android`, `Download the ${B.brand} Android app (APK) directly, with install steps and a SHA-256 to check the file. A Google Play release is coming.`),
  '/refund': legal('Refund & Cancellation Policy', `When ${B.brand} gives money back for a paid pack, how to ask, and how long a refund takes.`),
};
export const PUBLIC_PATHS = Object.keys(PAGES);

// Signed-in or per-user screens. robots.txt asks crawlers to stay out; they are not in the sitemap either. /login and /register are
// public but have nothing to index, so they are simply not listed.
export const PRIVATE_PATHS = ['/admin', '/dashboard', '/exam', '/results', '/schedule', '/my-tests', '/study', '/forum', '/ai-tutor', '/profile', '/notifications',
  '/analysis', '/roadmap', '/rankings', '/mistakes', '/welcome', '/verify-email', '/generating', '/test-instructions', '/contests', '/mentors', '/billing',
  '/reset-password', '/forgot-password', '/intro', '/api'];
