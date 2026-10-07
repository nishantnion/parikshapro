import { useEffect, useMemo, useSyncExternalStore } from 'react';
import { layoutMath, texToPlain } from '../lib/mathSplit';
import { loadKatex, getKatex, subscribeKatex, renderTex } from '../lib/katexLoader';
import '../styles/math.css';

// Renders AI/bank text with its formulas typeset. Text stays React text (escaped). The only HTML set below is KaTeX's own output
// for a formula (trust:false), never the text around it. Props: `children` or `text` (a string), `steps` (a worked solution: one
// sentence per line), `formula` (bare TeX with no $ delimiters is still a formula).
export default function MathText({ children, text, steps = false, formula = false }) {
  const raw = text ?? children;
  const src = typeof raw === 'string' ? raw : raw == null ? '' : String(raw);
  const lay = useMemo(() => layoutMath(src, { steps, formula }), [src, steps, formula]);
  const K = useSyncExternalStore(subscribeKatex, getKatex);
  useEffect(() => { if (lay.hasMath && !K) loadKatex(); }, [lay.hasMath, K]);
  return useMemo(() => {
    const seg = (g, i) => {
      if (g.t === 'text') return g.v;
      const html = K ? renderTex(K, g.src, g.d) : null;
      const cls = g.d ? 'mt-d' : 'mt-i';
      return html
        ? <span key={i} className={cls} dangerouslySetInnerHTML={{ __html: html }} />
        : <span key={i} className={`${cls} mt-raw`}>{texToPlain(g.src)}</span>;
    };
    if (!lay.hasMath || lay.lines.length <= 1) return <>{(lay.lines[0] || []).map(seg)}</>;
    return <>{lay.lines.map((l, k) => <span key={k} className="mt-step">{l.map(seg)}</span>)}</>;
  }, [lay, K]);
}
