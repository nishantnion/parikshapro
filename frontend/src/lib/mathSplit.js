// Pure text -> math segments. No React, no KaTeX, no DOM: the part of math rendering that can be tested with `node --test`.
//
// AI-written questions mix prose and TeX: `A body of mass $2 \text{ kg}$ ...`, `\(x^2\)`, `$$...$$`. splitMath() cuts a string
// into text and math segments; layoutMath() decides how they sit on screen (steps, display blocks). Text is never interpreted:
// the component renders it as React text nodes, so `<script>` in an AI answer stays inert. Only math source reaches KaTeX.
//
// Delimiters: $..$ and \(..\) inline, $$..$$ and \[..\] display, \$ is a literal dollar. Anything that does not close cleanly
// is text, so "costs $5 or $6" and a lone "$" print as typed.

const MAX_IN = 30000;     // longer than this: not parsed at all, shown as plain text
const MAX_SEGS = 400;     // math segments per string; the rest stays text
const MAX_INLINE = 600;   // longest inline formula
const MAX_DISP = 3000;    // longest display formula
const ENT = { '&lt;': '<', '&gt;': '>', '&quot;': '"', '&apos;': "'", '&#39;': "'", '&nbsp;': ' ', '&amp;': '&' };
// One pass, so `&amp;lt;` becomes `&lt;` and not `<`. Output only ever lands in React text nodes or KaTeX source.
export const decodeEntities = (s) => s.replace(/&(?:lt|gt|quot|apos|#39|nbsp|amp);/g, (m) => ENT[m]);

// Only a space or newline counts as whitespace next to `$`: a tab or form-feed there is a mangled `\text` or `\frac` (see fixTex).
const SP = /[ \xa0\n]/;

// Index of the first unescaped `close` at or after `from`, looking at most `limit` chars ahead. A backslash skips the next char.
const seek = (s, close, from, limit) => {
  const end = Math.min(s.length, from + limit);
  for (let j = from; j < end; j++) { if (s.startsWith(close, j)) return j; if (s[j] === '\\') j++; }
  return -1;
};

// Repairs for what models do to TeX inside JSON: `\frac` read as form-feed + "rac", `\text` as tab + "ext", `\\frac` double escaped.
/* eslint-disable no-control-regex -- the control characters ARE the point */
const fixTex = (t) => t
  .replace(/\f/g, '\\f').replace(/\t/g, '\\t').replace(/\x08/g, '\\b').replace(/\v/g, '\\v').replace(/\r/g, '\\r')
  .replace(/\n/g, ' ')
  .replace(/\\\\(?=[a-zA-Z]{2,})/g, (m, off, all) => (/\\begin|&/.test(all) ? m : '\\'))
  .trim();
/* eslint-enable no-control-regex */

export function splitMath(input) {
  if (typeof input !== 'string' || !input) return [];
  if (input.length > MAX_IN) return [{ t: 'text', v: input }];
  const s = decodeEntities(input).replace(/\r\n/g, '\n');
  const n = s.length;
  const out = [];
  let buf = '', i = 0, count = 0;
  const flush = () => { if (buf) { out.push({ t: 'text', v: buf }); buf = ''; } };
  const math = (raw, d, to) => {
    const src = fixTex(raw);
    if (!src || count >= MAX_SEGS) return false;
    flush(); out.push({ t: 'math', src, d }); count++; i = to; return true;
  };
  while (i < n) {
    const c = s[i];
    if (c === '\\') {
      const d = s[i + 1];
      if (d === '$') { buf += '$'; i += 2; continue; }
      if (d === '(' || d === '[') {
        const e = seek(s, d === '(' ? '\\)' : '\\]', i + 2, d === '(' ? MAX_INLINE : MAX_DISP);
        if (e > i + 2 && math(s.slice(i + 2, e), d === '[', e + 2)) continue;
      }
      buf += d === undefined ? c : c + d; i += d === undefined ? 1 : 2; continue;
    }
    if (c === '$') {
      if (s[i + 1] === '$') {
        const e = seek(s, '$$', i + 2, MAX_DISP);
        if (e > i + 2 && math(s.slice(i + 2, e), true, e + 2)) continue;
        buf += '$$'; i += 2; continue;
      }
      // Inline: opens before a non-space, closes after a non-space and not before a digit ("$5 and $6" is prices, not a formula).
      const o = i + 1, nx = s[o];
      if (nx !== undefined && !SP.test(nx)) {
        const e = seek(s, '$', o, MAX_INLINE);
        if (e > o && !SP.test(s[e - 1]) && !/[0-9]/.test(s[e + 1] ?? '') && !/\n\s*\n/.test(s.slice(o, e)) && math(s.slice(o, e), false, e + 1)) continue;
      }
      buf += '$'; i++; continue;
    }
    buf += c; i++;
  }
  flush();
  return out;
}

// ── plain-text fallback ────────────────────────────────────────────────────────
// What a student sees when KaTeX is still downloading or cannot parse a formula: readable, no `$`, no raw error.
const SYM = {
  implies: '⟹', Rightarrow: '⇒', Longrightarrow: '⟹', rightarrow: '→', to: '→', leftarrow: '←', leftrightarrow: '↔', times: '×', cdot: '·', div: '÷', pm: '±', mp: '∓',
  leq: '≤', le: '≤', geq: '≥', ge: '≥', neq: '≠', ne: '≠', approx: '≈', sim: '∼', equiv: '≡', infty: '∞', degree: '°', circ: '°', therefore: '∴', because: '∵',
  alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', epsilon: 'ε', varepsilon: 'ε', zeta: 'ζ', eta: 'η', theta: 'θ', lambda: 'λ', mu: 'μ', nu: 'ν', pi: 'π', rho: 'ρ', sigma: 'σ', tau: 'τ', phi: 'φ', varphi: 'φ', chi: 'χ', psi: 'ψ', omega: 'ω',
  Delta: 'Δ', Gamma: 'Γ', Theta: 'Θ', Lambda: 'Λ', Pi: 'Π', Sigma: 'Σ', Phi: 'Φ', Psi: 'Ψ', Omega: 'Ω', int: '∫', sum: 'Σ', prod: 'Π', partial: '∂', nabla: '∇', in: '∈', cup: '∪', cap: '∩', subset: '⊂', angle: '∠', perp: '⊥', parallel: '∥',
  ldots: '…', cdots: '…', dots: '…', quad: ' ', qquad: ' ', ',': ' ', ';': ' ', ':': ' ', '!': '', ' ': ' ', '%': '%', '&': '&', '#': '#', '{': '{', '}': '}', '\\': ' ',
};
export function texToPlain(tex) {
  let t = String(tex ?? '');
  for (let k = 0; k < 6; k++) {
    const p = t;
    t = t.replace(/\\(?:text|textbf|textit|mathrm|mathbf|mathit|mathbb|mathcal|operatorname|boldsymbol|vec|hat|bar|overline|ce|pu)\s*\{([^{}]*)\}/g, '$1')
      .replace(/\\[dt]?frac\s*\{([^{}]*)\}\s*\{([^{}]*)\}/g, (m, a, b) => `(${a})/(${b})`)
      .replace(/\\sqrt\s*\{([^{}]*)\}/g, '√($1)');
    if (t === p) break;
  }
  return t.replace(/\\(?:left|right|big|Big|bigg|Bigg)\b\s*/g, '').replace(/\\([a-zA-Z]+|.)/g, (m, c) => (c in SYM ? SYM[c] : c))
    .replace(/\^\{([^{}]*)\}/g, '^$1').replace(/_\{([^{}]*)\}/g, '_$1').replace(/[{}]/g, '').replace(/\s+/g, ' ').trim();
}
export const plainText = (str) => splitMath(str).map((g) => (g.t === 'text' ? g.v : texToPlain(g.src))).join('');

// ── layout ─────────────────────────────────────────────────────────────────────
// A chain `a \implies b \implies c` is one unbreakable inline box: it runs off a 360px screen. At the top level (outside braces,
// \left..\right and environments) cut it at each arrow and stack the rows, so every step is its own line.
const BR = /^\\(begin|left|end|right|implies|Rightarrow|Longrightarrow)(?![a-zA-Z])/;
export function chainParts(tex) {
  const parts = [];
  let depth = 0, last = 0;
  for (let i = 0; i < tex.length; i++) {
    const c = tex[i];
    if (c === '\\') {
      const m = BR.exec(tex.slice(i, i + 20));
      if (m) {
        if (m[1] === 'begin' || m[1] === 'left') depth++;
        else if (m[1] === 'end' || m[1] === 'right') depth--;
        else if (depth === 0 && i > last) { parts.push(tex.slice(last, i)); last = i; }
      }
      i++; continue;
    }
    if (c === '{') depth++; else if (c === '}') depth--;
  }
  parts.push(tex.slice(last));
  return parts;
}
const LONG = 45;
export const hasChain = (tex) => tex.length > LONG && chainParts(tex).length > 1;
export const breakChain = (tex) => (hasChain(tex) ? `\\begin{aligned}${chainParts(tex).map((p) => '&' + p.trim()).join('\\\\')}\\end{aligned}` : tex);

const ABBR = /^(?:e\.g|i\.e|vs|etc|fig|eq|approx|no|dr|mr|mrs|ms|cf|sec|resp|viz)$/i;
// Cut segments into lines at sentence ends ("x. Then"), newlines, and around display math.
function toLines(segs) {
  const lines = [];
  let cur = [];
  const brk = () => { if (cur.length) lines.push(cur); cur = []; };
  for (const g of segs) {
    if (g.t === 'math') { if (g.d) { brk(); lines.push([g]); } else cur.push(g); continue; }
    const text = g.v;
    const re = /([.!?])(?:\s+|$)|\n+/g;
    let from = 0, m;
    while ((m = re.exec(text))) {
      const end = m.index + m[0].length;
      let at = m.index;
      if (m[1]) {
        const word = (text.slice(Math.max(0, m.index - 40), m.index).match(/(\S+)$/) || [''])[0];
        if (ABBR.test(word)) continue;
        if (/^\d+$/.test(word) && cur.length === 0 && text.slice(0, m.index).trim() === word) continue;
        if (/^[a-z]/.test(text.slice(end, end + 1))) continue;
        at = m.index + 1;
      }
      if (at > from) cur.push({ t: 'text', v: text.slice(from, at) });
      brk(); from = end;
    }
    if (from < text.length) cur.push({ t: 'text', v: text.slice(from) });
  }
  brk();
  const clean = lines.map((l) => {
    const r = l.map((g) => ({ ...g }));
    if (r[0].t === 'text') r[0].v = r[0].v.trimStart();
    const z = r[r.length - 1];
    if (z.t === 'text') z.v = z.v.trimEnd();
    return r.filter((g) => g.t === 'math' || g.v);
  }).filter((l) => l.length);
  // A sentence full stop after a display formula belongs to the formula, not on a line of its own.
  return clean.filter((l, k) => !(k > 0 && l.length === 1 && l[0].t === 'text' && /^[.,;:]+$/.test(l[0].v) && clean[k - 1].length === 1 && clean[k - 1][0].d));
}

const TEXY = /\\[a-zA-Z]+|[_^]\s*\{|[_^][a-zA-Z0-9]/;
// layoutMath(str, { steps, formula }) -> { hasMath, lines: seg[][] } ; one line unless `steps` splits a worked solution.
//   steps:   solutions. When there is math and more than one sentence, one step per line; long \implies chains become display blocks.
//   formula: the whole string is a formula even without delimiters (study-note formula lists) when it looks like TeX.
export function layoutMath(input, { steps = false, formula = false } = {}) {
  let segs = splitMath(input);
  if (formula && !segs.some((g) => g.t === 'math') && typeof input === 'string' && TEXY.test(input) && input.length <= MAX_INLINE) segs = [{ t: 'math', src: fixTex(decodeEntities(input)), d: false }];
  const hasMath = segs.some((g) => g.t === 'math');
  if (!hasMath) return { hasMath, lines: segs.length ? [segs] : [] };
  segs = segs.map((g) => (g.t !== 'math' ? g : { ...g, d: g.d || (steps && hasChain(g.src)) })).map((g) => (g.t === 'math' && g.d ? { ...g, src: breakChain(g.src) } : g));
  // A display formula is a block of its own: the blank lines the writer put around it must not render on top of that.
  segs = segs.map((g, k) => {
    if (g.t !== 'text') return g;
    let v = g.v;
    if (segs[k - 1]?.d) v = v.trimStart();
    if (segs[k + 1]?.d) v = v.trimEnd();
    return { ...g, v };
  }).filter((g) => g.t === 'math' || g.v);
  if (steps) { const lines = toLines(segs); if (lines.length > 1) return { hasMath, lines }; }
  return { hasMath, lines: [segs] };
}
