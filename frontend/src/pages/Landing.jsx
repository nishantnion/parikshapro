import { useEffect, useState } from 'react';
import { flushSync } from 'react-dom';
import { Link } from 'react-router-dom';
import { Sun, Moon, Menu, X, Target, Sparkles, Clock, BarChart3, ClipboardList, FileText, Milestone, GraduationCap, Check, Minus, Info, ArrowRight, Smartphone, Download, ChevronDown, RefreshCw, Gauge, Scale, Repeat2, ListChecks } from 'lucide-react';
import useTheme from '../hooks/useTheme';
import usePageMeta from '../hooks/usePageMeta';
import { PAGES } from '../seo/pages';
import usePlanTable, { inr } from '../legal/usePlanTable';
import { useCatalogue, retryCatalogue } from '../lib/catalogue';
import LegalLinks from '../legal/LegalLinks';
import FeatureList from '../legal/FeatureList';
import { planFeatures, freeFeatures } from '../legal/planFeatures';
import { Mail } from '../legal/parts';
import { BUSINESS as B } from '../legal/business';
import { PAYMENTS_LIVE, IS_NATIVE } from '../config';
import { FREE_TESTS, PACK_TESTS_NOTE, FREE_EXPIRY_SENTENCE, FREE_TUTOR_PHRASE, VALIDITY_NOTE, REPLY_TIME, orderedPlans, firstTutorPlan, formatStamp } from '../legal/facts';
import imgExam from '../assets/landing/exam-player.webp';
import imgMarks from '../assets/landing/result-marks.webp';
import imgSections from '../assets/landing/result-sections.webp';
import imgTukka from '../assets/landing/tukka-meter.webp';
import imgReview from '../assets/landing/question-review.webp';
import imgMistakes from '../assets/landing/mistakes-practice.webp';
import '../styles/screens-landing.css';

// The public front door at "/" for a signed-out visitor on the WEB (routes.jsx; the Android app never shows it).
// Everything that can change is read, not typed: exam names from GET /exams/categories, prices, tests, validity and tutor flags
// from GET /payments/plans (legal/usePlanTable.js, the same source as /pricing), free-account wording from legal/facts.js.
// No ratings, testimonials or user counts live here on purpose. The screenshots are real screens from a practice paper taken with
// demo data (assets/landing, 780x1688 = 2x of a 390x844 phone), so every one is captioned as a sample.
// It carries no proprietorship details (constitution, owner name, address, phone, grievance officer): those stay on the legal pages.

// An optional direct-download link for the Android app (a build hosted by us). Unset: the button and every mention of an APK are absent.
const APK_URL = /^https:\/\//.test(import.meta.env.VITE_APK_URL || '') ? import.meta.env.VITE_APK_URL : '';

// A phone on Android gets the app first; everyone else (desktop, iPhone) still gets the website sign-up first.
const IS_ANDROID_WEB = typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent);
const APP_FIRST = !!APK_URL && IS_ANDROID_WEB;
const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

// Slides the page to `top` over ~0.5 s. Our own animation rather than the browser's `behavior: 'smooth'`, which some
// browsers and WebViews skip; a wheel, touch, click or key press stops it so it never fights the reader.
let cancelSlide = null;
function slideTo(top) {
  cancelSlide?.();   // a second click replaces the slide that is still running
  const from = window.scrollY, dist = top - from;
  if (Math.abs(dist) < 4) { window.scrollTo({ top, behavior: 'instant' }); return; }
  // Many PCs report "reduce motion" just because Windows animation effects are off, and then the jump looked broken: those readers get a short slide (0.25 s) instead of the full one.
  const dur = reducedMotion() ? 250 : Math.min(700, 350 + Math.abs(dist) / 6), t0 = performance.now();
  const EVENTS = ['wheel', 'pointerdown', 'keydown'];
  let stopped = false;
  const stop = () => { stopped = true; EVENTS.forEach(ev => window.removeEventListener(ev, stop)); if (cancelSlide === stop) cancelSlide = null; };
  cancelSlide = stop;
  EVENTS.forEach(ev => window.addEventListener(ev, stop, { passive: true }));
  const step = (now) => {
    if (stopped) return;
    const k = Math.min(1, (now - t0) / dur), e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
    window.scrollTo({ top: from + dist * e, behavior: 'instant' });
    if (k < 1) requestAnimationFrame(step); else stop();
  };
  requestAnimationFrame(step);
}

const CAPTION = 'Sample screen from a practice paper. The numbers are demo data.';
const CTA = <>Take {FREE_TESTS} free mock tests</>;

const STEPS = [
  { Icon: Target, t: 'Sign up and pick your exam', d: 'Verify your email, then choose an exam. Free accounts take Easy papers.' },
  { Icon: Sparkles, t: 'AI builds your paper', d: 'Sections and marking follow the exam’s pattern.' },
  { Icon: Clock, t: 'Attempt it like the real thing', d: 'Timer, question palette and negative marking.' },
  { Icon: BarChart3, t: 'Learn from it', d: 'See where your marks went, read the solutions, then practise your mistakes.' },
];

const WHY = [
  { Icon: Gauge, t: 'Confidence Meter', d: 'Tag an answer Sure, 50-50 or Guess as you take the test. Afterwards see how each kind did on that paper, in marks, next to the accuracy at which guessing breaks even under the exam’s negative marking.' },
  { Icon: Scale, t: 'Where did my marks go?', d: 'Your score broken down into marks not attempted, marks wrong answers did not earn, and the negative-marking penalty. Worked out from the paper’s own marking.' },
  { Icon: Repeat2, t: 'Practise your mistakes', d: 'Redo the questions you got wrong, untimed, without using a test. Questions you fix come back after 1, 3, 7 and 21 days.' },
  { Icon: ListChecks, t: 'Analysis and solutions', d: 'Right answers by section, strong and weak topics, an AI analysis, and a worked solution for every question.' },
];

const LIMITS = [
  'Questions are written by AI for practice and can contain errors. Check important points with official sources.',
  'Papers are not real past papers, and can be shorter than the real exam.',
  'Not affiliated with NTA, UPSC, SSC or any exam body. No promise of marks, ranks or selection.',
  'Free accounts take Easy papers. Medium, Hard and Adaptive need a pack.',
  'The app is in English only for now. There are no video lectures.',
  'Revision dates for your mistakes are kept on your device. A new phone starts the list again.',
  'Confidence Meter tags are what you chose during the test. They describe one paper, not a prediction.',
];

// The brand mark (the same blue rounded square with a white R as public/favicon.svg), inline so it costs no request and follows no theme.
const Mark = () => <svg className="ld-mark" viewBox="0 0 64 64" width="28" height="28" aria-hidden="true" focusable="false"><rect width="64" height="64" rx="14" fill="#2563EB" /><path fill="#fff" fillRule="evenodd" d="M20 14h15.5a11.5 11.5 0 0 1 4.2 22.2L48 50h-9.8l-7.2-12H29.8v12H20Zm9.8 8v8.5h5.4a4.25 4.25 0 0 0 0-8.5Z" /></svg>;

const Skel = ({ n = 3 }) => <div className="ld-skels" role="status" aria-busy="true" aria-label="Loading">{Array.from({ length: n }, (_, i) => <i key={i} />)}</div>;

// One screenshot row: text on one side, a real screen on the other (alternating on wide screens, text first on a phone).
function Feat({ id, flip, img, h, alt, title, children }) {
  return (
    <div className={`ld-feat${flip ? ' flip' : ''}`}>
      <div className="ld-feat-txt"><h3 id={id}>{title}</h3>{children}</div>
      <figure className="ld-shot">
        <img src={img} width="390" height={h} alt={alt} loading="lazy" decoding="async" />
        <figcaption>{CAPTION}</figcaption>
      </figure>
    </div>
  );
}

function Exams({ cat }) {
  const [open, setOpen] = useState(false);
  const { status, competitive, groups } = cat;
  const known = new Set(groups.map(g => g.id));
  const blocks = [...groups, { id: '_rest', label: 'More exams' }]
    .map(g => ({ ...g, items: competitive.filter(c => (g.id === '_rest' ? !known.has(c.group) : c.group === g.id)) }))
    .filter(g => g.items.length);
  if (status === 'loading') return <Skel n={4} />;
  if (status === 'error' || !blocks.length) return <div className="ld-note" role="status">We could not load the exam list. <button type="button" className="ld-link" onClick={retryCatalogue}><RefreshCw size={14} aria-hidden="true" /> Try again</button></div>;
  return (
    <>
      <div id="ld-exam-list" className={`ld-exams${open ? ' open' : ''}`}>
        {blocks.map(g => (
          <div key={g.id} className="ld-eg">
            <h3>{g.label}</h3>
            <ul>{g.items.map(c => <li key={c.id}>{c.name}</li>)}</ul>
          </div>
        ))}
      </div>
      <button type="button" className="ld-btn alt ld-more" aria-expanded={open} aria-controls="ld-exam-list" onClick={() => setOpen(o => !o)}>
        {open ? 'Show fewer' : `Show all ${competitive.length} exams`} <ChevronDown size={18} aria-hidden="true" className={open ? 'up' : ''} />
      </button>
    </>
  );
}

function Pricing({ plans, olympiad, tutorId }) {
  const { data, stale, status, load } = plans;
  const rows = data ? orderedPlans(data.plans) : [];
  const gstRate = Number.isFinite(data?.gst_rate) ? data.gst_rate : null;
  const freeTests = Number.isFinite(data?.free?.tests) ? data.free.tests : FREE_TESTS;
  const withGst = (price) => Math.round(price * (1 + gstRate));
  if (status === 'loading') return <Skel n={3} />;
  if (status === 'error') return <div className="ld-note" role="alert">We could not load the packages. <button type="button" className="ld-link" onClick={load}><RefreshCw size={14} aria-hidden="true" /> Try again</button></div>;
  return (
    <>
      {stale && <div className="ld-note" role="status">Showing prices as last loaded{formatStamp(data.at) ? ` on ${formatStamp(data.at)}` : ''}. They may have changed. <button type="button" className="ld-link" onClick={load}><RefreshCw size={14} aria-hidden="true" /> Refresh</button></div>}
      {rows.length > 1 && <p className="ld-swipe">Swipe sideways to see every pack.</p>}
      <ul className="ld-plans" role="region" aria-label="Packages" tabIndex={0}>
        <li className="ld-plan free">
          <div className="ld-plan-head">
            <h3>Free account</h3>
            <div className="ld-price">Free</div>
            <div className="ld-psub">Easy papers · {freeTests} tests</div>
          </div>
          <FeatureList items={freeFeatures(freeTests, { olympiad })} />
        </li>
        {rows.map(([id, p], i) => (
          <li key={id} className={`ld-plan t${Math.min(i, 3)}${id === tutorId ? ' hl' : ''}`}>
            <div className="ld-plan-head">
              <h3>{p.name}</h3>
              {id === tutorId && <span className="ld-flag">Includes AI Tutor</span>}
              <div className="ld-price">{inr(p.price)}</div>
              <div className="ld-psub">{gstRate > 0 ? `ex-GST · ${inr(withGst(p.price))} incl. ${Math.round(gstRate * 100)}% GST` : 'Final amount'}</div>
              {p.tests > 0 && <div className="ld-per">About {inr(Math.round(p.price / p.tests))} per test{gstRate > 0 ? ' (ex-GST)' : ''}</div>}
            </div>
            <FeatureList items={planFeatures(p, { olympiad })} />
          </li>
        ))}
      </ul>
      {rows.length > 0 && <p className="ld-fine"><strong>Validity.</strong> {VALIDITY_NOTE}</p>}
    </>
  );
}

// Kinds of apps, not companies. What we say about RankDesk is checked against the code; what we say about the others is hedged.
function Compare() {
  const cols = [
    { t: 'Fixed test series', b: 'A set of papers someone wrote in advance.', a: 'In the apps we looked at, the paper set is fixed and review is mostly marks and solutions.', mine: 'Papers are generated by AI when you start a test, so they can contain mistakes. They are not real past papers.' },
    { t: 'Lecture apps', b: 'Video courses with some tests attached.', a: 'In the apps we looked at, mock tests are one part of a larger course.', mine: 'No video lectures. It is only practice, analysis and revision.' },
    { t: 'Free PDFs', b: 'Free question papers you print or read on screen.', a: 'In what we looked at, there was no timer and no marking, so you check your own answers.', mine: 'It times you, marks you with the exam’s negative marking, and keeps your mistakes for practice.' },
  ];
  return (
    <>
      <ul className="ld-cmp">
        {cols.map(c => (
          <li key={c.t}>
            <h3>{c.t}</h3>
            <p>{c.b}</p>
            <p className="ld-cmp-a">{c.a}</p>
            <p className="ld-cmp-m"><strong>{B.brand}:</strong> {c.mine}</p>
          </li>
        ))}
        <li className="me">
          <h3>{B.brand}</h3>
          <p>Practice and analysis in one app.</p>
          <ul className="ld-ticks">
            <li><Check size={16} aria-hidden="true" /> Exam-style papers with timer and negative marking</li>
            <li><Check size={16} aria-hidden="true" /> Confidence Meter and a marks breakdown</li>
            <li><Check size={16} aria-hidden="true" /> Mistakes practice with 1-3-7-21 day revision</li>
            <li><Check size={16} aria-hidden="true" /> {FREE_TESTS} free tests to try it</li>
            <li><Minus size={16} aria-hidden="true" /> No real past papers, no video lectures</li>
          </ul>
        </li>
      </ul>
      <p className="ld-fine">This is a general picture of kinds of apps, not a review of any company. Features differ from app to app, so check the one you use.</p>
    </>
  );
}

export default function Landing() {
  usePageMeta(PAGES['/'].title, PAGES['/'].description, '/');
  const { theme, toggleTheme } = useTheme();
  const [menu, setMenu] = useState(false);
  const [active, setActive] = useState('');

  // Scrollspy: the nav link of the section that crosses a line a third of the way down the screen is marked as the current one.
  useEffect(() => {
    let raf = 0;
    const ids = ['features', ...(APK_URL ? ['app'] : []), 'pricing', 'faq'];
    const update = () => {
      raf = 0;
      const line = window.innerHeight * 0.35;
      const hit = ids.find(id => { const r = document.getElementById(id)?.getBoundingClientRect(); return r && r.top <= line && r.bottom > line; });
      setActive(hit || '');
    };
    const onScroll = () => { if (!raf) raf = requestAnimationFrame(update); };
    update();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    return () => { window.removeEventListener('scroll', onScroll); window.removeEventListener('resize', onScroll); if (raf) cancelAnimationFrame(raf); };
  }, []);
  const cur = id => (active === id ? { 'aria-current': 'location' } : {});
  // In-page links slide to their section (the URL still gets the #section so it can be shared) and close the phone menu.
  const jump = (e, id) => {
    const el = document.getElementById(id);
    flushSync(() => setMenu(false));   // close the phone menu first: while open it pushes the page down and would skew the target
    if (!el) return;
    e.preventDefault();
    // The gap under the sticky header is the section's own scroll-margin-top (measured, not the header, so the phone menu cannot skew it).
    slideTo(Math.max(0, el.getBoundingClientRect().top + window.scrollY - (parseFloat(getComputedStyle(el).scrollMarginTop) || 0)));
    el.setAttribute('tabindex', '-1'); el.focus({ preventScroll: true });   // the next Tab continues from the section, as a native #link would
    try { window.history.replaceState(window.history.state, '', `#${id}`); } catch { /* the slide still happened */ }
  };
  const plans = usePlanTable();
  const cat = useCatalogue();
  const tutorPlan = firstTutorPlan(plans.data?.plans);
  const firstTutorPlanId = (orderedPlans(plans.data?.plans || {}).find(([, p]) => p.tutor) || [])[0];
  const oly = cat.olympiad;
  const olyClasses = oly.flatMap(o => o.classes || []).filter(Number.isFinite);
  const olyRange = olyClasses.length ? `classes ${Math.min(...olyClasses)} to ${Math.max(...olyClasses)}` : 'school classes';
  const themeLabel = theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme';

  const faq = [
    { q: 'Is it free?', a: <>Yes, to start. Sign up and get {FREE_TESTS} free mock tests at Easy level. {PAYMENTS_LIVE ? 'Paid packs are optional.' : 'Paid packs open soon.'}</> },
    { q: 'How do the free tests and levels work?', a: <>Sign up, verify your email, then start a test. You get {FREE_TESTS} tests and free tests are Easy level. A paid pack adds more tests and unlocks Medium, Hard and Adaptive papers while it is active. {FREE_EXPIRY_SENTENCE} {PACK_TESTS_NOTE}</> },
    { q: 'Are the questions real past papers?', a: <>No. The AI writes fresh questions in each exam’s pattern for practice. They can contain mistakes, so check important points with official sources. We are not affiliated with NTA, UPSC, SSC or any exam body.</> },
    { q: 'What is the Confidence Meter?', a: <>While you take a test you can tag an answer Sure, 50-50 or Guess. After the test you see, for that paper, how each kind of answer did in marks, next to the accuracy at which guessing breaks even under the exam’s negative marking. It never changes your score and it is not a prediction.</> },
    { q: 'How does mistakes revision work?', a: <>Questions you got wrong are collected for untimed practice that uses no test. A question you then get right is marked fixed and comes back after 1, 3, 7 and 21 days. A wrong answer starts it again from day 1. The revision dates are saved on your device only.</> },
    { q: 'What does the AI Tutor do?', a: <>You can ask it doubts any time. It is open to a free account {FREE_TUTOR_PHRASE}. {tutorPlan ? `It is included in ${tutorPlan.name} and above.` : 'It is included in some paid packs.'} Like all AI, it can be wrong.</> },
    { q: 'Is my data safe? Can I delete my account?', a: <>We keep only what the app needs, as set out in the <Link to="/privacy">Privacy Policy</Link>. You can delete your account any time from Profile, or ask us to.</> },
    { q: 'Does it work on my phone?', a: <>{APK_URL ? 'Yes. The Android app is the best way to practise on a phone, and the website also works in any phone browser.' : 'Yes. It works in any phone browser, nothing to install.'}</> },
    ...(oly.length ? [{ q: 'Is there anything for school students?', a: <>Yes: Olympiad practice papers for {olyRange}, for parents and teachers to try with students. Each paper uses one test. We are not affiliated with any olympiad body.</> }] : []),
    { q: 'How do I contact you?', a: <>{B.supportEmail ? <>Write to <Mail />. We reply within {REPLY_TIME}.</> : <>Use the details on our <Link to="/contact">Contact Us page</Link>.</>}</> },
  ];

  const features = [
    { Icon: ClipboardList, t: 'Mock tests', d: 'Sections, timer and marking in your exam’s pattern.' },
    { Icon: Sparkles, t: 'AI Tutor', d: <>Ask doubts any time. Open to a free account {FREE_TUTOR_PHRASE}. {tutorPlan ? `Included in ${tutorPlan.name} and above.` : 'Included in some paid packs.'}</> },
    { Icon: FileText, t: 'Study notes', d: 'AI-written notes on any topic you pick.' },
    { Icon: Milestone, t: 'Roadmaps', d: 'A topic-by-topic checklist for popular exams.' },
  ];

  return (
    <div className="ld">
      <a className="ld-skip" href="#ld-main">Skip to content</a>
      <header className="ld-head">
        <div className="ld-wrap ld-head-in">
          <Link to="/" className="ld-brand" aria-label={`${B.brand} home`}><Mark />{B.brand}</Link>
          <nav className="ld-nav" aria-label="Sections">
            <a href="#features" onClick={e => jump(e, 'features')} {...cur('features')}>Features</a>
            <a href="#pricing" onClick={e => jump(e, 'pricing')} {...cur('pricing')}>Pricing</a>
            {APK_URL && <a href="#app" onClick={e => jump(e, 'app')} {...cur('app')}>App</a>}
            <a href="#faq" onClick={e => jump(e, 'faq')} {...cur('faq')}>FAQ</a>
          </nav>
          <div className="ld-head-act">
            <button type="button" className="ld-icon ld-hide-s" onClick={toggleTheme} aria-label={themeLabel}>
              {theme === 'dark' ? <Sun size={20} aria-hidden="true" /> : <Moon size={20} aria-hidden="true" />}
            </button>
            <Link to="/login" className="ld-login">Log in</Link>
            <Link to="/register" className="ld-btn sm ld-cta-nav"><span><span className="ld-hide-s">Take </span>{FREE_TESTS} free <span className="ld-hide-s">mock </span>tests</span></Link>
            <button type="button" className="ld-icon ld-menu-btn" onClick={() => setMenu(m => !m)} aria-expanded={menu} aria-controls="ld-menu" aria-label={menu ? 'Close menu' : 'Open menu'}>
              {menu ? <X size={22} aria-hidden="true" /> : <Menu size={22} aria-hidden="true" />}
            </button>
          </div>
        </div>
        {menu && (
          <nav id="ld-menu" className="ld-menu" aria-label="Sections">
            <div className="ld-wrap">
              <a href="#features" onClick={e => jump(e, 'features')} {...cur('features')}>Features</a>
              <a href="#pricing" onClick={e => jump(e, 'pricing')} {...cur('pricing')}>Pricing</a>
              {APK_URL && <a href="#app" onClick={e => jump(e, 'app')} {...cur('app')}>Get the app</a>}
              <a href="#faq" onClick={e => jump(e, 'faq')} {...cur('faq')}>FAQ</a>
              <button type="button" onClick={toggleTheme}>{theme === 'dark' ? <Sun size={18} aria-hidden="true" /> : <Moon size={18} aria-hidden="true" />} {themeLabel}</button>
            </div>
          </nav>
        )}
      </header>

      <main id="ld-main">
        <section className="ld-hero">
          <div className="ld-wrap ld-hero-in">
            <div>
              <h1>{B.brand}<span className="ld-co">by {B.legalName}</span></h1>
              <p className="ld-tag">AI mock tests for Indian exams that show you where your marks went.</p>
              <p className="ld-lead">With RankDesk AI you practise JEE, NEET, UPSC, SSC, banking and more in the exam’s pattern, with a timer and negative marking. Then tag your guesses, see the marks you lost, and practise your mistakes.</p>
              <div className="ld-cta">
                {APP_FIRST ? <>
                  <a href={APK_URL} className="ld-btn" rel="noopener"><Download size={18} aria-hidden="true" /> Get the Android app</a>
                  <Link to="/register" className="ld-btn alt">{FREE_TESTS} free tests on the web</Link>
                </> : <>
                  <Link to="/register" className="ld-btn">{CTA} <ArrowRight size={18} aria-hidden="true" /></Link>
                  {APK_URL ? <a href={APK_URL} className="ld-btn alt" rel="noopener"><Download size={18} aria-hidden="true" /> Android app</a> : <Link to="/login" className="ld-btn alt">Log in</Link>}
                </>}
              </div>
              <p className="ld-hint">{FREE_TESTS} free tests · Easy level · {APK_URL ? 'best on the Android app, also works in your phone browser' : 'works in your phone browser'}</p>
            </div>
            <figure className="ld-shot ld-hero-shot">
              <img src={imgExam} width="390" height="844" alt="The exam screen on a phone: a question with four options, a timer, and Sure, 50-50 and Guess buttons under the answer." decoding="async" loading="lazy" />
              <figcaption>{CAPTION}</figcaption>
            </figure>
          </div>
        </section>

        <section className="ld-sec" id="why" aria-labelledby="why-h">
          <div className="ld-wrap">
            <h2 id="why-h">What is different</h2>
            <p className="ld-sub">Your score is only the start. These four help you work out what to do next.</p>
            <ul className="ld-grid ld-grid4">
              {WHY.map(({ Icon, t, d }) => <li key={t} className="ld-card"><span className="ld-ico"><Icon size={22} aria-hidden="true" /></span><h3>{t}</h3><p>{d}</p></li>)}
            </ul>
          </div>
        </section>

        <section className="ld-sec alt" id="features" aria-labelledby="feat-h">
          <div className="ld-wrap">
            <h2 id="feat-h">See it in the app</h2>
            <p className="ld-sub">Real screens from a practice paper, taken on a phone-sized screen.</p>
            <Feat id="f1" img={imgExam} h="844" alt="The exam screen: question 4 of 15 with four options, a timer, the marks and the negative marks for the question." title="Attempt it like the real thing">
              <p>Sections follow the exam’s pattern. Each question shows its marks and its negative marks. You get a timer, a question palette and a Mark button for review.</p>
            </Feat>
            <Feat id="f2" flip img={imgMarks} h="844" alt="The result screen showing marks not attempted, marks wrong answers did not earn, the negative-marking penalty and the final marks, then correct answers by section." title="Where did my marks go?">
              <p>Your result is split into marks not attempted, marks that wrong answers did not earn, and the negative-marking penalty. Each line is worked out from the paper’s own marking, and the total is checked against your score.</p>
            </Feat>
            <Feat id="f3" img={imgSections} h="665" alt="Correct answers by section as bars, followed by strong areas and areas that need work." title="Section-wise, topic-wise">
              <p>See your correct answers in each section, and which topics went well or badly on that paper. The topics come from the questions you were asked, so a short paper shows a short list.</p>
            </Feat>
            <Feat id="f4" flip img={imgTukka} h="844" alt="The Confidence Meter report with three cards for Sure, 50-50 and Guess answers, each showing attempted, right, earned, lost and net marks." title="Confidence Meter">
              <p>Tag answers as Sure, 50-50 or Guess while you test. Afterwards see what each kind earned or lost on that paper, and the accuracy at which a guess breaks even for this exam. It never changes your score.</p>
            </Feat>
            <Feat id="f5" img={imgReview} h="844" alt="The analysis screen listing an incorrect question with your answer, the correct answer and a short explanation." title="A solution for every question">
              <p>Review every question with your answer, the correct answer and the working. AI-written solutions can contain mistakes, so check anything that looks off.</p>
            </Feat>
            <Feat id="f6" flip img={imgMistakes} h="530" alt="The Practise your mistakes screen with topic chips and a Start questions button." title="Practise your mistakes">
              <p>Your wrong answers are collected for untimed practice that uses no test. Questions you fix come back after 1, 3, 7 and 21 days. The revision dates stay on your device.</p>
            </Feat>
            <h3 className="ld-also">Also included</h3>
            <ul className="ld-grid ld-grid4">
              {features.map(({ Icon, t, d }) => <li key={t} className="ld-card"><span className="ld-ico"><Icon size={22} aria-hidden="true" /></span><h3>{t}</h3><p>{d}</p></li>)}
            </ul>
          </div>
        </section>

        <section className="ld-sec" id="how" aria-labelledby="how-h">
          <div className="ld-wrap">
            <h2 id="how-h">How it works</h2>
            <ol className="ld-steps">
              {STEPS.map(({ Icon, t, d }) => <li key={t}><span className="ld-ico"><Icon size={22} aria-hidden="true" /></span><h3>{t}</h3><p>{d}</p></li>)}
            </ol>
          </div>
        </section>

        <section className="ld-sec alt" id="exams" aria-labelledby="ex-h">
          <div className="ld-wrap">
            <h2 id="ex-h">Exams covered</h2>
            <Exams cat={cat} />
          </div>
        </section>

        <section className="ld-sec" id="pricing" aria-labelledby="pr-h">
          <div className="ld-wrap">
            <h2 id="pr-h">Pricing</h2>
            <p className="ld-sub">Start free. {PAYMENTS_LIVE ? 'Packs add more tests and the higher levels.' : 'Paid packs open soon.'}</p>
            <Pricing plans={plans} olympiad={oly.length > 0} tutorId={firstTutorPlanId} />
            {!PAYMENTS_LIVE && <p className="ld-soon"><strong>Paid packs open soon.</strong> Start with your free tests.</p>}
            <p className="ld-more-link"><Link to="/pricing">{PAYMENTS_LIVE ? 'See pricing and buy' : 'Full pricing details'} <ArrowRight size={16} aria-hidden="true" /></Link></p>
          </div>
        </section>

        <section className="ld-sec alt" id="compare" aria-labelledby="cmp-h">
          <div className="ld-wrap">
            <h2 id="cmp-h">How it fits with other ways to practise</h2>
            <Compare />
          </div>
        </section>

        <div className={`ld-wrap ld-pair${oly.length > 0 ? ' two' : ''}`}>
          {oly.length > 0 && (
            <section className="ld-sec" id="olympiad" aria-labelledby="oly-h">
              <div className="ld-card oly ld-oly">
                <span className="ld-ico"><GraduationCap size={22} aria-hidden="true" /></span>
                <div>
                  <h2 id="oly-h">School Olympiad practice</h2>
                  <p>For parents and teachers: practice papers for {olyRange} ({oly.map(o => o.name).join(', ')}). Each paper uses one test. Not affiliated with any olympiad body.</p>
                  <p><Link to="/register" className="ld-btn">Try a practice paper <ArrowRight size={18} aria-hidden="true" /></Link></p>
                </div>
              </div>
            </section>
          )}

          <section className="ld-sec" id="app" aria-labelledby="app-h">
            <div className="ld-app">
              <span className="ld-ico"><Smartphone size={22} aria-hidden="true" /></span>
              <div>
                {APK_URL ? <>
                  <h2 id="app-h">Practise in the Android app</h2>
                  <p>Built for the phone: no browser bars, your tests fill the screen. Same account and same tests as the website.</p>
                  <a href={APK_URL} className="ld-btn" rel="noopener"><Download size={18} aria-hidden="true" /> Get the Android app</a>
                  <p className="ld-hint">Direct download of the app file. Android may ask you to allow installs from your browser. No phone to hand? <Link to="/register">Use the website</Link>.</p>
                </> : <>
                  <h2 id="app-h">Works on your phone</h2>
                  <p>Open this site in any phone browser, log in, and practise. Nothing to install.</p>
                </>}
              </div>
            </div>
          </section>
        </div>

        <section className="ld-wrap" aria-labelledby="lim-h">
          <div className="ld-limits">
            <h2 id="lim-h"><Info size={18} aria-hidden="true" /> Good to know</h2>
            <ul>{LIMITS.map(l => <li key={l}>{l}</li>)}</ul>
          </div>
        </section>

        <section className="ld-sec" id="faq" aria-labelledby="faq-h">
          <div className="ld-wrap ld-faq">
            <h2 id="faq-h">Questions</h2>
            {faq.map(({ q, a }) => <details key={q}><summary>{q}<ChevronDown size={18} aria-hidden="true" /></summary><p>{a}</p></details>)}
          </div>
        </section>

        <section className="ld-wrap" aria-labelledby="end-h">
          <div className="ld-end">
            <h2 id="end-h">Try a practice paper</h2>
            <p>{FREE_TESTS} free mock tests at Easy level.</p>
            {APP_FIRST ? <a href={APK_URL} className="ld-btn" rel="noopener"><Download size={18} aria-hidden="true" /> Get the Android app</a> : <Link to="/register" className="ld-btn">{CTA} <ArrowRight size={18} aria-hidden="true" /></Link>}
          </div>
        </section>
      </main>

      <footer className="ld-foot">
        <div className="ld-wrap">
          <div className="ld-brand"><Mark />{B.brand} <span className="ld-foot-co">by {B.legalName}</span></div>
          <LegalLinks />
          {!IS_NATIVE && <p><Link to="/download">Android app</Link></p>}
          {B.supportEmail && <p>Contact: <Mail />.</p>}
          <p>Not affiliated with NTA, UPSC, SSC or any exam body. Questions are written by AI and can contain errors.</p>
        </div>
      </footer>
    </div>
  );
}
