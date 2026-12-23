// KaTeX is ~270 KB plus fonts. It is fetched the first time a screen actually has a formula to draw, never with the entry bundle.
// Until then (and if the download fails on a bad connection) MathText shows the readable plain-text form of each formula.

let mod = null, pending = null, failedAt = 0;
const subs = new Set();

export const getKatex = () => mod;
export const subscribeKatex = (fn) => { subs.add(fn); return () => subs.delete(fn); };

export function loadKatex() {
  if (mod || pending || Date.now() - failedAt < 10000) return;
  pending = Promise.all([import('katex'), import('katex/contrib/mhchem'), import('katex/dist/katex-swap.min.css')])
    .then(([k]) => { mod = k.default; subs.forEach((f) => f()); })
    .catch(() => { failedAt = Date.now(); })
    .finally(() => { pending = null; });
}

// KaTeX limits: a hostile or runaway string cannot ask for a huge rule/space or an exponential macro expansion.
const OPTS = { throwOnError: true, trust: false, strict: 'ignore', output: 'htmlAndMathml', maxSize: 10, maxExpand: 200 };
const cache = new Map();
// HTML for one formula, or null when KaTeX cannot parse it (the caller then shows plain text, never KaTeX's error markup).
export function renderTex(K, tex, display) {
  const key = (display ? 'D' : 'I') + tex;
  if (cache.has(key)) return cache.get(key);
  let html;
  try { html = K.renderToString(tex, { ...OPTS, displayMode: !!display }); } catch { html = null; }
  if (html && html.length > 50000) return html;   // one hostile formula can be ~470 KB of HTML: render it, but do not keep it
  if (cache.size > 800) cache.delete(cache.keys().next().value);
  cache.set(key, html);
  return html;
}
