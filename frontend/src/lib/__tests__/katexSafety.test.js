// The real KaTeX with the real options (lib/katexLoader.js): a hostile formula must neither inject markup nor hang.
import test from 'node:test';
import assert from 'node:assert/strict';
import katex from 'katex';
import { renderTex } from '../katexLoader.js';

test('founder formula renders', () => {
  const h = renderTex(katex, '\\frac{u_1}{4} = \\left(\\frac{2 - m_2}{2 + m_2}\\right)u_1 \\implies m_2 = 1.2 \\text{ kg}', false);
  assert.ok(h && h.includes('katex') && h.includes('<math'));
});

test('links, raw HTML hooks and images are refused (trust:false)', () => {
  for (const tex of ['\\href{javascript:alert(1)}{x}', '\\url{javascript:alert(1)}', '\\htmlClass{evil}{x}', '\\htmlId{evil}{x}', '\\htmlStyle{color:red}{x}', '\\htmlData{a=b}{x}', '\\includegraphics{http://evil/x.png}']) {
    const h = renderTex(katex, tex, false);
    assert.ok(h === null || !/<a[ >]|href=|class="evil|id="evil|<img|data-a=/.test(h), tex);
  }
});

test('markup in text stays escaped', () => {
  const h = renderTex(katex, '\\text{<script>alert(1)</script><img src=x onerror=alert(1)>}', false);
  assert.ok(h === null || (!h.includes('<script') && !h.includes('<img')));
});

test('unparsable source gives null, never error markup', () => {
  assert.equal(renderTex(katex, '\\badcommand{x}', false), null);
  assert.equal(renderTex(katex, '\\frac{1}{', false), null);
});

test('expansion bombs and giant sizes are bounded', () => {
  const t0 = Date.now();
  assert.equal(renderTex(katex, '\\def\\a{\\a\\a}\\a', false), null);
  // maxSize clamps a giant rule or kern instead of laying out a 99999em box
  for (const tex of ['\\rule{99999em}{99999em}', '\\kern{99999em}x']) assert.ok(!/(^|[^.\d])\d{3,}(\.\d+)?em/.test((renderTex(katex, tex, false) || '').replace(/<annotation[^>]*>.*?<\/annotation>/g, '')), tex);
  renderTex(katex, '{'.repeat(2000) + 'x' + '}'.repeat(2000), false);
  assert.ok(Date.now() - t0 < 3000);
});
