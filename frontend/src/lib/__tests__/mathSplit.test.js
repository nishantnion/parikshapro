// Run: npm run test:unit --prefix frontend   (node --test, no extra dependency)
import test from 'node:test';
import assert from 'node:assert/strict';
import { splitMath, layoutMath, texToPlain, plainText, chainParts, breakChain, decodeEntities } from '../mathSplit.js';

const kinds = (s) => splitMath(s).map((g) => (g.t === 'text' ? `T:${g.v}` : `${g.d ? 'D' : 'M'}:${g.src}`));
const joinText = (segs) => segs.filter((g) => g.t === 'text').map((g) => g.v).join('');

const Q = 'A body of mass $2 \\text{ kg}$ makes an elastic collision with another body at rest and continues to move in the original direction with one-fourth of its original speed. The mass of the second body is:';
const SOL = 'For a 1D elastic collision where the second body is initially at rest, the final velocity of the first body is given by $v_1 = \\left(\\frac{m_1 - m_2}{m_1 + m_2}\\right)u_1$. Given $v_1 = \\frac{u_1}{4}$ and $m_1 = 2 \\text{ kg}$. Substituting these values: $\\frac{u_1}{4} = \\left(\\frac{2 - m_2}{2 + m_2}\\right)u_1 \\implies 2 + m_2 = 4(2 - m_2) \\implies 2 + m_2 = 8 - 4m_2 \\implies 5m_2 = 6 \\implies m_2 = 1.2 \\text{ kg}$.';

test('founder example: question', () => {
  const r = kinds(Q);
  assert.equal(r.length, 3);
  assert.equal(r[1], 'M:2 \\text{ kg}');
  assert.ok(r[0].startsWith('T:A body of mass '));
  assert.ok(r[2].endsWith('The mass of the second body is:'));
});

test('founder example: options are one inline formula each', () => {
  for (const o of ['$1.0 \\text{ kg}$', '$1.2 \\text{ kg}$', '$1.5 \\text{ kg}$', '$1.8 \\text{ kg}$']) {
    const r = splitMath(o);
    assert.equal(r.length, 1); assert.equal(r[0].t, 'math'); assert.equal(r[0].d, false);
  }
});

test('founder example: solution has 4 formulas and no stray dollar signs', () => {
  const segs = splitMath(SOL);
  assert.equal(segs.filter((g) => g.t === 'math').length, 4);
  assert.ok(!joinText(segs).includes('$'));
});

test('founder example: solution becomes steps, the long chain a display block of aligned rows', () => {
  const { lines, hasMath } = layoutMath(SOL, { steps: true });
  assert.ok(hasMath);
  assert.ok(lines.length >= 4, `expected several steps, got ${lines.length}`);
  const disp = lines.flat().filter((g) => g.d);
  assert.equal(disp.length, 1);
  assert.match(disp[0].src, /^\\begin\{aligned\}&.*\\\\&\\implies .*\\end\{aligned\}$/);
  assert.equal((disp[0].src.match(/\\implies/g) || []).length, 4);
  // the full stop that closed the chain does not become a line of its own
  assert.ok(!lines.some((l) => l.length === 1 && l[0].t === 'text' && /^[.,;:]+$/.test(l[0].v)));
  // no step starts or ends with stray whitespace
  for (const l of lines) { if (l[0].t === 'text') assert.equal(l[0].v, l[0].v.trimStart()); if (l.at(-1).t === 'text') assert.equal(l.at(-1).v, l.at(-1).v.trimEnd()); }
});

test('steps: one sentence stays one line; no math never splits', () => {
  assert.equal(layoutMath('So $x = 2$.', { steps: true }).lines.length, 1);
  assert.equal(layoutMath('First this. Then that. Done.', { steps: true }).lines.length, 1);
});

test('steps: abbreviations and decimals are not sentence ends', () => {
  const { lines } = layoutMath('Use e.g. $x = 1.5$ here. Then $y = 2$.', { steps: true });
  assert.equal(lines.length, 2);
  assert.ok(lines[0].some((g) => g.t === 'text' && g.v.includes('e.g.')));
});

test('currency: $5 and ₹50 are text', () => {
  assert.deepEqual(kinds('It costs $5 today'), ['T:It costs $5 today']);
  assert.deepEqual(kinds('Pay $5 or $6.'), ['T:Pay $5 or $6.']);
  assert.deepEqual(kinds('₹50 off'), ['T:₹50 off']);
  assert.deepEqual(kinds('$5'), ['T:$5']);
  assert.deepEqual(kinds('between $5-$6 inclusive'), ['T:between $5-$6 inclusive']);
});

test('currency next to real math', () => {
  assert.deepEqual(kinds('Pay $5 and $x$ now'), ['T:Pay $5 and ', 'M:x', 'T: now']);
});

test('unbalanced dollar is text', () => {
  assert.deepEqual(kinds('a $ b'), ['T:a $ b']);
  assert.deepEqual(kinds('$x + 1'), ['T:$x + 1']);
  assert.deepEqual(kinds('x + 1$'), ['T:x + 1$']);
  assert.deepEqual(kinds('$'), ['T:$']);
  assert.deepEqual(kinds('$ x $'), ['T:$ x $']);
});

test('escaped dollar is a literal dollar, also inside math', () => {
  assert.deepEqual(kinds('costs \\$5 and \\$6'), ['T:costs $5 and $6']);
  assert.deepEqual(kinds('$a \\$ b$'), ['M:a \\$ b']);
});

test('display math: $$ and \\[ \\]', () => {
  assert.deepEqual(kinds('so $$x^2 + y^2 = z^2$$ done'), ['T:so ', 'D:x^2 + y^2 = z^2', 'T: done']);
  assert.deepEqual(kinds('\\[\\int_0^1 x\\,dx = \\frac12\\]'), ['D:\\int_0^1 x\\,dx = \\frac12']);
  assert.deepEqual(kinds('$$a$$$$b$$').length, 2);
  assert.deepEqual(kinds('$$unclosed'), ['T:$$unclosed']);
  assert.deepEqual(kinds('$$ $$'), ['T:$$ $$']);   // a blank display never becomes an empty formula
});

test('inline \\( \\)', () => {
  assert.deepEqual(kinds('Let \\(a_1 = 3\\) and \\(b\\).'), ['T:Let ', 'M:a_1 = 3', 'T: and ', 'M:b', 'T:.']);
  assert.deepEqual(kinds('open \\( never closes'), ['T:open \\( never closes']);
});

test('nested braces and \\left \\right survive intact', () => {
  const tex = '\\frac{\\sqrt{a_{1}^{2}+{b}}}{\\left(\\frac{c}{d}\\right)}';
  assert.deepEqual(kinds(`x $${tex}$ y`), ['T:x ', `M:${tex}`, 'T: y']);
});

test('HTML-looking text stays text, untouched', () => {
  const s = 'a <script>alert(1)</script> <b>bold</b> $x < y$ and <img src=x onerror=alert(1)>';
  const segs = splitMath(s);
  assert.equal(joinText(segs), 'a <script>alert(1)</script> <b>bold</b>  and <img src=x onerror=alert(1)>');
  assert.deepEqual(segs.filter((g) => g.t === 'math').map((g) => g.src), ['x < y']);
});

test('math containing < > and entities', () => {
  assert.deepEqual(kinds('$a &lt; b$'), ['M:a < b']);
  assert.deepEqual(kinds('if $x &gt; 0$ &amp; $y &lt; 1$'), ['T:if ', 'M:x > 0', 'T: & ', 'M:y < 1']);
  assert.equal(decodeEntities('&amp;lt;'), '&lt;');
  assert.equal(decodeEntities('R&D &copy;'), 'R&D &copy;');
});

test('newlines and unicode', () => {
  assert.deepEqual(kinds('line1\nline2 $x\n+ 1$ λ → é'), ['T:line1\nline2 ', 'M:x + 1', 'T: λ → é']);
  assert.deepEqual(kinds('para $x\n\ny$ end'), ['T:para $x\n\ny$ end']);   // a blank line ends the paragraph; never pair across it
  assert.deepEqual(kinds('$\\text{कि.मी.}$'), ['M:\\text{कि.मी.}']);
});

test('JSON-mangled TeX is repaired: form-feed, tab, double backslash', () => {
  assert.deepEqual(kinds('$\frac{1}{2}$'), ['M:\\frac{1}{2}']);
  assert.deepEqual(kinds('$2 \text{ kg}$'), ['M:2 \\text{ kg}']);
  assert.deepEqual(kinds('$\\\\frac{a}{b}$'), ['M:\\frac{a}{b}']);
  assert.deepEqual(kinds('$a \\\\ b$'), ['M:a \\\\ b']);   // a real row break is left alone
});

test('very long input is bounded and does not lose text', () => {
  const big = 'word $x$ '.repeat(10000);                         // over the parse cap: plain text
  assert.deepEqual(splitMath(big), [{ t: 'text', v: big }]);
  const t0 = Date.now();
  const many = 'a $x$ '.repeat(3000);                            // under the cap but over the formula cap
  const segs = splitMath(many);
  assert.equal(segs.filter((g) => g.t === 'math').length, 400);
  assert.equal(segs.map((g) => (g.t === 'text' ? g.v : `$${g.src}$`)).join(''), many);
  const dollars = '$'.repeat(20000);                             // pathological: no quadratic blow-up
  splitMath(dollars); splitMath('$a'.repeat(9000)); splitMath('\\('.repeat(9000));
  assert.ok(Date.now() - t0 < 3000, 'must stay fast');
});

test('a formula over the length cap is text, not math', () => {
  const s = `$${'x+'.repeat(400)}1$`;
  assert.ok(!splitMath(s).some((g) => g.t === 'math'));
});

test('empty / null / non-string', () => {
  for (const v of ['', null, undefined, 0, 5, {}, []]) assert.deepEqual(splitMath(v), []);
  assert.deepEqual(layoutMath(null), { hasMath: false, lines: [] });
  assert.deepEqual(layoutMath('plain'), { hasMath: false, lines: [[{ t: 'text', v: 'plain' }]] });
});

test('blank lines around a display formula are dropped, prose newlines are kept', () => {
  const { lines } = layoutMath('Energy is\n\n$$E = mc^2$$\n\nSo done.\nNext line');
  assert.deepEqual(lines[0].map((g) => (g.t === 'text' ? g.v : g.d ? 'D' : 'M')), ['Energy is', 'D', 'So done.\nNext line']);
});

test('formula mode wraps bare TeX, leaves prose alone', () => {
  assert.equal(layoutMath('F = \\frac{GMm}{r^2}', { formula: true }).lines[0][0].t, 'math');
  assert.equal(layoutMath('F = ma', { formula: true }).hasMath, false);
  assert.equal(layoutMath('$F = ma$', { formula: true }).lines[0][0].src, 'F = ma');
  assert.equal(layoutMath('v = u + at', { formula: true }).hasMath, false);
});

test('chain splitting only at the top level', () => {
  assert.equal(chainParts('a \\implies b \\implies c').length, 3);
  assert.equal(chainParts('\\left( a \\implies b \\right) = c').length, 1);
  assert.equal(chainParts('\\text{a \\implies b}').length, 1);
  assert.equal(chainParts('\\implies b').length, 1);
  assert.equal(breakChain('x = 1 \\implies y'), 'x = 1 \\implies y');   // short: left inline
});

test('plain-text fallback is readable', () => {
  assert.equal(texToPlain('2 \\text{ kg}'), '2 kg');
  assert.equal(texToPlain('\\frac{u_1}{4} \\implies m_2'), '(u_1)/(4) ⟹ m_2');
  assert.equal(texToPlain('\\text{H}_2\\text{SO}_4'), 'H_2SO_4');
  assert.equal(texToPlain('\\alpha + \\beta \\leq \\pi'), 'α + β ≤ π');
  assert.equal(texToPlain('\\badcommand{x}'), 'badcommandx');
  assert.equal(plainText('Mass $2 \\text{ kg}$ and \\$5'), 'Mass 2 kg and $5');
});

test('steps mode stays fast on a long unbroken run followed by many sentence breaks (no quadratic scan)', () => {
  const t0 = Date.now();
  layoutMath('$x$ ' + 'a'.repeat(14000) + '. a'.repeat(5000), { steps: true });
  assert.ok(Date.now() - t0 < 2000, `took ${Date.now() - t0} ms`);
});
