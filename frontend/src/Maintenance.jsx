import { useEffect, useState } from 'react';
import { MAINTENANCE_TITLE, MAINTENANCE_DESCRIPTION, countdownParts, themeFor } from './lib/maintenance';
import './styles/maintenance.css';

// The one screen the web build shows while VITE_MAINTENANCE=true (main.jsx). No router, no auth, no API calls; the only state is the launch-countdown clock.
// The head tags are already swapped at build (scripts/vite-seo.mjs); the effect only keeps the tab title right if a script re-sets it.
// Falling flakes / confetti: positions come from the index (no Math.random), so a render is stable. Pure CSS animation, hidden for reduced motion.
const FALL = Array.from({ length: 46 }, (_, i) => ({ '--x': `${(i * 37 + 11) % 100}%`, '--s': `${4 + (i * 7) % 7}px`, '--d': `${9 + (i * 13) % 10}s`, '--w': `${-((i * 17) % 14)}s`, '--dx': `${((i * 29) % 80) - 40}px` }));
const COPY = {
  xmas: { stamp: 'Merry Christmas', h1: <>Merry <em>Christmas.</em> Your desk opens soon.</> },
  ny: { stamp: 'Happy New Year 2027', h1: <>New year, new <em>rank.</em> Doors open soon.</> },
};
export default function Maintenance() {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const i = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(i); }, []);
  const theme = themeFor(now, new URLSearchParams(window.location.search).get('theme')), t = COPY[theme];
  const c = countdownParts(now), pad = n => String(n).padStart(2, '0');
  useEffect(() => {
    document.title = MAINTENANCE_TITLE;
    document.querySelector('meta[name="description"]')?.setAttribute('content', MAINTENANCE_DESCRIPTION);
  }, []);
  return (
    <div className={`mt mt-${theme}`}>
      <div className="mt-veil" />
      <div className="mt-fall" aria-hidden="true">{FALL.map((st, i) => <i key={i} style={st} />)}</div>
      {theme === 'xmas' && <div className="mt-lights" aria-hidden="true">{Array.from({ length: 24 }, (_, i) => <b key={i} style={{ '--w': `${-(i % 4) * .4}s` }} />)}</div>}
      <div className="mt-wrap">
        <header className="mt-head">
          <div className="mt-logo"><div className="mt-mark">{theme === 'xmas' && <span className="mt-hat" />}R</div><div>RankDesk<small>by Nion Group</small></div></div>
          <div className="mt-chip">Mock tests for Indian exams</div>
        </header>

        <main className="mt-main">
          <section>
            <span className="mt-stamp">{t.stamp}</span>
            <h1 className="mt-h1">{t.h1}</h1>
            <p className="mt-lead">RankDesk is an AI mock-test desk for Indian exams. Take a test, see where your marks went, then practise your mistakes.</p>

            <div className="mt-count" role="timer" aria-label="Time left until launch on 1 January 2027">
              <h2><span className="mt-dot" />{c.done ? 'Launching today' : 'Doors open 1 January 2027'}</h2>
              <div className="mt-cd">{[['Days', c.d], ['Hours', c.h], ['Minutes', c.m], ['Seconds', c.s]].map(([l, v], i) => <div key={l} className={i === 3 ? 'mt-sec' : ''}><b key={v}>{l === 'Days' ? v : pad(v)}</b><span>{l}</span></div>)}</div>
              <p className="mt-at">Midnight IST · be at your desk before the crowd</p>
            </div>

            <div className="mt-board" aria-label="What you get">
              <h2>What is waiting for you</h2>
              <div className="mt-row"><b>Mock tests in the exam's pattern</b><i className="mt-tick" aria-hidden="true">✓</i></div>
              <div className="mt-row"><b>Where did my marks go?</b><i className="mt-tick" aria-hidden="true">✓</i></div>
              <div className="mt-row"><b>Your mistakes, brought back for revision</b><i className="mt-tick" aria-hidden="true">✓</i></div>
            </div>
            <p className="mt-foot">Practice first, panic later.</p>
          </section>

          <aside aria-hidden="true">
            <div className="mt-paper">
              <div className="mt-ph"><span>Practice paper · Section A</span><span className="mt-timer">{pad(c.m)}:{pad(c.s)}</span></div>
              <p className="mt-q">If 3x + 5 = 20, what is the value of x?</p>
              <div className="mt-opt"><span className="mt-bub">A</span>3</div>
              <div className="mt-opt mt-pick"><span className="mt-bub">B</span>4</div>
              <div className="mt-opt"><span className="mt-bub">C</span>5<span className="mt-tag">Pakka</span></div>
              <div className="mt-opt"><span className="mt-bub">D</span>6</div>
              <div className="mt-conf">How sure? <span>Tukka</span><span>50-50</span><span className="on">Pakka</span></div>
              <div className="mt-soon">1 Jan</div>
            </div>
          </aside>
        </main>

        <footer className="mt-foot-note">RankDesk by Nion Group. Questions on RankDesk are written by AI for practice and can contain errors. Not affiliated with NTA, UPSC, SSC or any exam body.</footer>
      </div>
    </div>
  );
}
