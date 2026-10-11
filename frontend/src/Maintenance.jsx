import { useEffect } from 'react';
import { MAINTENANCE_TITLE, MAINTENANCE_DESCRIPTION } from './lib/maintenance';
import './styles/maintenance.css';

// The one screen the web build shows while VITE_MAINTENANCE=true (main.jsx). No router, no auth, no API calls, no state: it is all static.
// The head tags are already swapped at build (scripts/vite-seo.mjs); the effect only keeps the tab title right if a script re-sets it.
export default function Maintenance() {
  useEffect(() => {
    document.title = MAINTENANCE_TITLE;
    document.querySelector('meta[name="description"]')?.setAttribute('content', MAINTENANCE_DESCRIPTION);
  }, []);
  return (
    <div className="mt">
      <div className="mt-veil" />
      <div className="mt-wrap">
        <header className="mt-head">
          <div className="mt-logo"><div className="mt-mark">R</div><div>RankDesk<small>by Nion Group</small></div></div>
          <div className="mt-chip">Mock tests for Indian exams</div>
        </header>

        <main className="mt-main">
          <section>
            <span className="mt-stamp">Under construction</span>
            <h1 className="mt-h1">Your desk is <em>almost ready.</em></h1>
            <p className="mt-lead">RankDesk is an AI mock-test desk for Indian exams. Take a test, see where your marks went, then practise your mistakes. We are still setting things up.</p>

            <div className="mt-board" aria-label="What is being set up">
              <h2>Being set up</h2>
              <div className="mt-row"><b>Mock tests in the exam's pattern</b><div className="mt-bar"><i /></div></div>
              <div className="mt-row"><b>Where did my marks go?</b><div className="mt-bar"><i /></div></div>
              <div className="mt-row"><b>Your mistakes, brought back for revision</b><div className="mt-bar"><i /></div></div>
            </div>
            <p className="mt-foot">Check back soon. Practice first, panic later.</p>
          </section>

          <aside aria-hidden="true">
            <div className="mt-paper">
              <div className="mt-ph"><span>Practice paper · Section A</span><span className="mt-timer">29:41</span></div>
              <p className="mt-q">If 3x + 5 = 20, what is the value of x?</p>
              <div className="mt-opt"><span className="mt-bub">A</span>3</div>
              <div className="mt-opt mt-pick"><span className="mt-bub">B</span>4</div>
              <div className="mt-opt"><span className="mt-bub">C</span>5<span className="mt-tag">Pakka</span></div>
              <div className="mt-opt"><span className="mt-bub">D</span>6</div>
              <div className="mt-conf">How sure? <span>Tukka</span><span>50-50</span><span className="on">Pakka</span></div>
              <div className="mt-soon">Soon</div>
            </div>
          </aside>
        </main>

        <footer className="mt-foot-note">RankDesk by Nion Group. Questions on RankDesk are written by AI for practice and can contain errors. Not affiliated with NTA, UPSC, SSC or any exam body.</footer>
      </div>
    </div>
  );
}
