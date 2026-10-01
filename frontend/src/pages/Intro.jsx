import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { ClipboardCheck, BarChart3, Smartphone } from 'lucide-react';
import '../styles/screens-welcome.css';

// The screens a brand-new install sees BEFORE login — what is actually
// different about this app. Shown once, native build only.
//
// Every line below is something the code does today, checked against it:
//   - papers are generated per exam, scored with that exam's own marking scheme
//     (EXAM_CONFIGS marking + negative marks in backend/routes/exams.js)
//   - results carry a section breakdown, a worked solution per question and a
//     stored AI analysis (/attempts/:id/results, /analyze)
//   - answers save locally on every tap and to the server every 15s, with an
//     absolute deadline, so a closed app or a call does not cost the attempt
//     (ExamRoom.jsx)
// Do NOT add a line about ranks, contests, mentors or olympiads here until the
// feature behind it is live and switched on. This product has already shipped
// promises that did not exist and had to remove them.

const SLIDES = [
  {
    Icon: ClipboardCheck,
    title: 'Mock tests that score like the real exam',
    body: 'A fresh AI-generated paper for JEE, NEET, UPSC, SSC and more — marked with the same negative marking your real exam uses.',
  },
  {
    Icon: BarChart3,
    title: 'See exactly where you lost marks',
    body: 'Section-by-section results, a worked solution for every question, and an AI analysis of what to fix first.',
  },
  {
    Icon: Smartphone,
    title: 'Built for your phone',
    body: 'Answers save as you tap. If the app closes or a call comes in, reopen the test and the clock is still right.',
  },
];

export const INTRO_KEY = 'pp_intro_seen';

export default function Intro() {
  const navigate = useNavigate();
  const [i, setI] = useState(0);
  const last = i === SLIDES.length - 1;
  const { Icon, title, body } = SLIDES[i];

  const done = (to) => {
    try { localStorage.setItem(INTRO_KEY, '1'); } catch { /* private mode */ }
    navigate(to, { replace: true });
  };

  // Hardware back steps back through the slides and never leaves the app from
  // the first one by accident — onboarding swallows it, as /welcome does.
  useEffect(() => {
    const onBack = (e) => { e.preventDefault?.(); setI(s => Math.max(0, s - 1)); };
    window.addEventListener('pp-android-back', onBack);
    return () => window.removeEventListener('pp-android-back', onBack);
  }, []);

  return (
    <div className="wl">
      {!last && <button type="button" className="wl-skip" onClick={() => setI(SLIDES.length - 1)}>Skip</button>}

      <div className="wl-body">
        <div className="wl-hero"><Icon size={34} strokeWidth={1.8} /></div>
        <h1 className="wl-h1">{title}</h1>
        <p className="wl-p">{body}</p>
      </div>

      <div className="wl-foot">
        <div className="wl-dots" role="presentation">
          {SLIDES.map((_, n) => <span key={n} className={n === i ? 'on' : ''} />)}
        </div>
        {last ? (
          <>
            <button type="button" className="wl-btn wl-btn-primary" onClick={() => done('/register')}>Get started</button>
            <button type="button" className="wl-btn wl-btn-ghost" onClick={() => done('/login')}>I already have an account</button>
          </>
        ) : (
          <button type="button" className="wl-btn wl-btn-primary" onClick={() => setI(s => s + 1)}>Next</button>
        )}
      </div>
    </div>
  );
}
