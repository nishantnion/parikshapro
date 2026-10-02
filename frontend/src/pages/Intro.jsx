import { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import examShot from '../assets/intro/exam.jpg';
import resultShot from '../assets/intro/result.jpg';
import rankShot from '../assets/intro/rank.jpg';
import roadmapShot from '../assets/intro/roadmap.jpg';
import '../styles/screens-intro.css';

// What a brand-new install sees BEFORE login: four real screens from the app, in
// a phone frame, each with one line on what it does. Shown once, native only.
//
// The screenshots are the real UI rendered with sample data (fake students, a
// paper written for the purpose with every answer checked) and the slides say
// "sample" rather than passing them off as a real user. Re-take them when a
// screen changes — they are plain files in src/assets/intro/.
//
// Every claim is something the code does:
//   exam    — timed paper, the exam's own marking, answers saved on every tap
//   result  — score, per-section breakdown, a stored AI analysis (/results, /analyze)
//   rank    — a rank among ParikshaPro students, labelled that way (routes/rankings.js)
//   roadmap — a per-exam topic checklist (data/roadmaps.js)
// The rank slide only holds once the rankings backend and its migration are live;
// until then the screen it advertises will not load. Do not add a slide for
// contests, mentors or olympiads before the feature behind it is switched on.

const SLIDES = [
  {
    shot: examShot, bar: '#ffffff',
    alt: 'A mock test question with four options and a countdown timer',
    title: 'Practice like the real exam',
    body: 'Timed papers with your exam’s own negative marking. Answers save as you tap.',
  },
  {
    shot: resultShot, bar: '#0b1220',
    alt: 'A result screen with a score ring, correct and incorrect counts and a section breakdown',
    title: 'See exactly where you lost marks',
    body: 'Your score, a section-by-section breakdown and an AI analysis after every test.',
  },
  {
    shot: rankShot, bar: '#f5f7fa',
    alt: 'A leaderboard showing the student ranked 2 of 6 among ParikshaPro students',
    title: 'Know where you stand',
    body: 'See your rank among other ParikshaPro students — across everyone, or in your state.',
  },
  {
    shot: roadmapShot, bar: '#ffffff',
    alt: 'A Physics roadmap with topics to tick off',
    title: 'Know what to study next',
    body: 'A topic-by-topic roadmap for your exam, with a checklist that is yours to tick.',
  },
];

export const INTRO_KEY = 'pp_intro_seen';
const SWIPE_PX = 48;

export default function Intro() {
  const navigate = useNavigate();
  const [i, setI] = useState(0);
  const last = i === SLIDES.length - 1;
  const touchX = useRef(null);

  const done = (to) => {
    try { localStorage.setItem(INTRO_KEY, '1'); } catch { /* private mode */ }
    navigate(to, { replace: true });
  };

  // Hardware back steps back through the slides. On the first slide a fresh
  // install has no history, so back is left alone and leaves the app as usual.
  useEffect(() => {
    const onBack = (e) => { if (i > 0) { e.preventDefault?.(); setI(s => s - 1); } };
    window.addEventListener('pp-android-back', onBack);
    return () => window.removeEventListener('pp-android-back', onBack);
  }, [i]);

  const onTouchStart = (e) => { touchX.current = e.touches[0].clientX; };
  const onTouchEnd = (e) => {
    if (touchX.current === null) return;
    const dx = e.changedTouches[0].clientX - touchX.current;
    touchX.current = null;
    if (dx <= -SWIPE_PX) setI(s => Math.min(SLIDES.length - 1, s + 1));
    else if (dx >= SWIPE_PX) setI(s => Math.max(0, s - 1));
  };

  return (
    <div className="in" onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}>
      {!last && <button type="button" className="in-skip" onClick={() => setI(SLIDES.length - 1)}>Skip</button>}

      <div className="in-track" style={{ transform: `translateX(-${i * 100}%)` }}>
        {SLIDES.map((s, n) => (
          <section key={s.title} className="in-slide" aria-hidden={n !== i} aria-label={`${n + 1} of ${SLIDES.length}`}>
            <div className="in-copy">
              <h1 className="in-h1">{s.title}</h1>
              <p className="in-p">{s.body}</p>
              <div className="in-sample">Sample screen</div>
            </div>

            <div className="in-phone">
              <div className="in-phone-screen" style={{ background: s.bar }}>
                <img src={s.shot} alt={s.alt} className="in-shot" draggable="false" loading={n === 0 ? 'eager' : 'lazy'} />
              </div>
            </div>
          </section>
        ))}
      </div>

      <div className="in-foot">
        <div className="in-dots" role="presentation">
          {SLIDES.map((s, n) => <span key={s.title} className={n === i ? 'on' : ''} />)}
        </div>
        {last ? (
          <>
            <button type="button" className="in-btn in-btn-primary" onClick={() => done('/register')}>Get started</button>
            <button type="button" className="in-btn in-btn-ghost" onClick={() => done('/login')}>I already have an account</button>
          </>
        ) : (
          <button type="button" className="in-btn in-btn-primary" onClick={() => setI(s => s + 1)}>Next</button>
        )}
      </div>
    </div>
  );
}
