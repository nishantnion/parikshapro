import { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { Sparkles, BookOpen, ChevronRight } from 'lucide-react';
import { useAuth } from '../hooks/useAuth';
import { markOnboarded } from '../onboarding';
import { canGenerate } from '../config';
import '../styles/screens-welcome.css';

// First-run onboarding. Copy is verbatim from docs/onboarding-copy.md §3 —
// cmo wrote it against what the code actually does, and the one rule there is
// that nothing on these screens may promise a feature the product does not
// have. Do not "improve" a line without re-checking the code behind it.
//
// Three screens, no more: one promise the product can keep, one fear removed,
// and one that tells the truth about the locked main action. A fourth would
// have to be about contests, leaderboards or plans, none of which we can claim.

// A sample, not the list: the catalogue is longer and grows without an app release, so the row ends in 'and more'.
const EXAMS = ['JEE', 'NEET', 'UPSC', 'SSC', 'IBPS', 'GATE', 'CAT', 'CUET', 'NDA', 'RRB'];

export default function Welcome() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const [step, setStep] = useState(0);
  // Whether generation is actually open for this account. Telling a student
  // whose account IS open that tests are locked is worse than saying nothing.
  const open = canGenerate(user);

  const finish = useCallback((to) => {
    // Local only, deliberately. `users` has no onboarding column yet, and
    // PUT /user/profile would simply ignore an `onboarded` field — calling an
    // endpoint that drops the value on the floor is worse than not calling it,
    // because it reads as persistence that is not happening.
    //
    // Consequence, and it is a real one: onboarding reappears if the student
    // signs in on a second device. Fixing it needs `onboarded_at DATETIME NULL`
    // on users (docs/onboarding-copy.md §4), which is a deliberate migration —
    // production runs DB_SYNC=none. Ship it with the usage_counters one.
    markOnboarded();
    navigate(to, { replace: true });
  }, [navigate]);

  // Android hardware back: steps 2 and 3 go back a step; step 1 swallows it.
  // Without the guard, arriving here from /register makes canGoBack true and
  // back drops a brand-new account onto /login.
  useEffect(() => {
    const onBack = (e) => {
      e.preventDefault?.();
      setStep(s => (s > 0 ? s - 1 : 0));
    };
    window.addEventListener('pp-android-back', onBack);
    return () => window.removeEventListener('pp-android-back', onBack);
  }, []);

  const dots = (
    <div className="wl-dots" role="presentation">
      {[0, 1, 2].map(i => <span key={i} className={i === step ? 'on' : ''} />)}
    </div>
  );

  return (
    <div className="wl">
      {step < 2 && (
        <button type="button" className="wl-skip" onClick={() => setStep(2)}>Skip</button>
      )}

      <div className="wl-body">
        {step === 0 && (
          <>
            <h1 className="wl-h1">Find out exactly which topics cost you marks</h1>
            <p className="wl-p">
              Every paper is scored the way your real exam scores it, negative marking included.
              Then you get the breakdown — section by section, topic by topic, and a worked
              solution for every question you missed.
            </p>
            <div className="wl-chips">
              {EXAMS.map(e => <span key={e} className="wl-chip">{e}</span>)}
              <span className="wl-chip">and more</span>
            </div>
          </>
        )}

        {step === 1 && (
          <>
            <h1 className="wl-h1">Your test survives your phone</h1>
            <p className="wl-p">
              Answers save to your phone as you tap them, and to our servers every 15 seconds —
              along with the clock. If the app closes, the call comes, or the battery dies, open
              the test again and you are back on the same question with the same time left.
            </p>
          </>
        )}

        {step === 2 && (
          <>
            <h1 className="wl-h1">{open ? 'You’re all set' : 'Mock tests aren’t open on your account yet'}</h1>
            <p className="wl-p">
              {open
                ? 'Your account can generate mock tests. Start one whenever you are ready — and two things are always free:'
                : 'We’re switching on test generation account by account while we get the question quality right. When yours is on, New Test starts working.'}
            </p>
            {!open && <p className="wl-p">Two things are already open and cost you nothing:</p>}

            <button type="button" className="wl-card" onClick={() => finish('/ai-tutor')}>
              <Sparkles size={22} className="wl-card-icon" />
              <span className="wl-card-text">
                <span className="wl-card-title">Tutor</span>
                <span className="wl-card-sub">Ask anything, any time</span>
              </span>
              <ChevronRight size={18} className="wl-card-chev" />
            </button>

            <button type="button" className="wl-card" onClick={() => finish('/study')}>
              <BookOpen size={22} className="wl-card-icon" />
              <span className="wl-card-text">
                <span className="wl-card-title">Study Notes</span>
                <span className="wl-card-sub">Any topic, in seconds</span>
              </span>
              <ChevronRight size={18} className="wl-card-chev" />
            </button>
          </>
        )}
      </div>

      <div className="wl-foot">
        {dots}
        {step < 2 ? (
          <button type="button" className="wl-btn wl-btn-primary" onClick={() => setStep(s => s + 1)}>
            Next
          </button>
        ) : (
          <>
            <button type="button" className="wl-btn wl-btn-primary" onClick={() => finish('/ai-tutor')}>
              Ask the Tutor a question
            </button>
            <button type="button" className="wl-btn wl-btn-ghost" onClick={() => finish('/dashboard')}>
              Go to my dashboard
            </button>
          </>
        )}
      </div>
    </div>
  );
}
