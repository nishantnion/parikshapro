// Android App Links: turns a verified https link (an email button, a shared
// URL) into the in-app path it should open. Pure — no React, no Capacitor — so
// the node test in scripts/deeplink.test.mjs can import it directly.
//
// The OS decides which links reach the app (the intent-filter in
// AndroidManifest.xml); this is the second check. The result becomes
// window.location.href inside the WebView, so nothing is trusted: a host
// allow-list, a route allow-list, and a character check on every segment.

// Hosts we serve the app from and have proven to Android in assetlinks.json.
// Add a custom domain here AND in the manifest AND in public/.well-known only
// once it is live (docs/android-app-links.md).
export const APP_LINK_HOSTS = ['parikshapro.vercel.app'];

// The screens a link may open, spelled the way the intent-filter in
// AndroidManifest.xml spells them (the test reads the manifest and fails if the
// two drift). Exact paths only, so "/dashboard-evil" is not "/dashboard".
// Public pages (/privacy, /terms, /refund, /contact, /about, /pricing), /api,
// /admin and the payment screens are absent on purpose: they stay in the browser.
export const APP_LINK_EXACT = [
  '/dashboard', '/schedule', '/my-tests', '/study', '/forum', '/notifications',
  '/roadmap', '/rankings', '/verify-email', '/test-instructions', '/mentors',
];
// Routes that take a parameter: "/results/<id>", "/results/<id>/analysis", "/roadmap/<exam>".
export const APP_LINK_PREFIXES = ['/results/', '/roadmap/'];
// A link the web serves (an email says ${FRONTEND_URL}/results) that the app
// has no screen for: send it to the nearest one. There is no bare /results route.
export const APP_LINK_ALIASES = { '/results': '/my-tests' };

const SEGMENT = /^[A-Za-z0-9_-]+$/;       // ids are uuids, exam slugs are a-z0-9-
const QUERY = /^\?[A-Za-z0-9_.~=&,+-]*$/; // test-instructions?exam=<uuid>

// Returns '/path?query' for a link the app should open, or null for anything
// else (wrong scheme or host, not one of our screens, anything odd-looking).
export function deepLinkToPath(raw) {
  if (typeof raw !== 'string' || raw.length > 1024) return null;
  // Backslashes and whitespace/control characters are how "https://host\@evil"
  // and header-splitting tricks get past a parser that is lenient about them.
  if (/[\\\s]/.test(raw) || [...raw].some((c) => c.charCodeAt(0) < 0x20 || c.charCodeAt(0) === 0x7f)) return null;

  let u;
  try { u = new URL(raw); } catch { return null; }

  if (u.protocol !== 'https:') return null;
  if (u.username || u.password || u.port) return null;
  if (!APP_LINK_HOSTS.includes(u.hostname)) return null;

  // No percent-escapes in the path at all: "%2e%2e", "%2f", "%5c" are the
  // traversal and open-redirect spellings, and no real route needs one.
  if (u.pathname.includes('%')) return null;

  // new URL() has already collapsed "/./" and "/../"; an empty segment is
  // "//", which in a path that becomes location.href is a protocol-relative URL.
  const parts = u.pathname.replace(/\/$/, '').split('/').slice(1);
  if (parts.length === 0) return '/dashboard'; // the site root, e.g. "Start Preparing"
  if (!parts.every((p) => SEGMENT.test(p))) return null;
  const path = `/${parts.join('/')}`;
  const ok = APP_LINK_EXACT.includes(path) || Object.hasOwn(APP_LINK_ALIASES, path) ||
    (parts.length > 1 && APP_LINK_PREFIXES.includes(`/${parts[0]}/`));
  if (!ok) return null;

  // A query is kept only when it is plainly benign; otherwise the screen
  // still opens, just without it.
  const search = QUERY.test(u.search) && u.search !== '?' ? u.search : '';
  return `${APP_LINK_ALIASES[path] ?? path}${search}`;
}
