import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Sun, Moon, Target, Sparkles, Clock, BarChart3, ClipboardList, BookOpen, FileText, Milestone, GraduationCap, Check, Minus, Info, ArrowRight, Smartphone, Download, ChevronDown, RefreshCw } from 'lucide-react';
import useTheme from '../hooks/useTheme';
import usePageMeta from '../hooks/usePageMeta';
import usePlanTable, { inr } from '../legal/usePlanTable';
import { useCatalogue, retryCatalogue } from '../lib/catalogue';
import LegalLinks from '../legal/LegalLinks';
import { Mail, Reach } from '../legal/parts';
import { BUSINESS as B } from '../legal/business';
import { PAYMENTS_LIVE } from '../config';
import { FREE_TESTS, FREE_VALIDITY_SHORT, FREE_EXPIRY_SENTENCE, FREE_TUTOR_PHRASE, VALIDITY_NOTE, REPLY_TIME, orderedPlans, firstTutorPlan, formatStamp, validityText } from '../legal/facts';
import '../styles/screens-landing.css';

// The public front door at "/" for a signed-out visitor on the WEB (routes.jsx; the Android app never shows it).
// Everything that can change is read, not typed: exam names from GET /exams/categories, prices, tests, validity and tutor flags
// from GET /payments/plans (legal/usePlanTable.js, the same source as /pricing), free-account wording from legal/facts.js.
// No numbers, ratings, testimonials or user counts live here on purpose.

// An optional direct-download link for the Android app (a build hosted by us). Unset: the button and every mention of an APK are absent.
const APK_URL = /^https:\/\//.test(import.meta.env.VITE_APK_URL || '') ? import.meta.env.VITE_APK_URL : '';

const STEPS = [
  { Icon: Target, t: 'Pick exam and level', d: 'Choose your exam. Free accounts take Easy papers.' },
  { Icon: Sparkles, t: 'AI builds your paper', d: 'Sections and marking follow the exam’s pattern.' },
  { Icon: Clock, t: 'Attempt it like the real thing', d: 'Timer, question palette and negative marking.' },
  { Icon: BarChart3, t: 'Learn from it', d: 'See your analysis and solutions, then practise your mistakes.' },
];

const Skel = ({ n = 3 }) => <div className="ld-skels" role="status" aria-busy="true" aria-label="Loading">{Array.from({ length: n }, (_, i) => <i key={i} />)}</div>;

function Phone() {
  const dots = [0, 0, 1, 0, 2, 0, 1, 0, 0, 3, 0, 0, 2, 0, 0];
  return (
    <div className="ld-phone" aria-hidden="true">
      <div className="ld-ph-top"><Clock size={16} strokeWidth={2} /><i className="w40" /><span /></div>
      <div className="ld-ph-q"><i className="w100" /><i className="w80" /><i className="w60" /></div>
      {['A', 'B', 'C', 'D'].map((l, i) => <div key={l} className={`ld-ph-opt${i === 1 ? ' on' : ''}`}><b>{l}</b><i className="w70" />{i === 1 && <Check size={14} strokeWidth={3} />}</div>)}
      <div className="ld-ph-pal">{dots.map((s, i) => <span key={i} className={`s${s}`} />)}</div>
      <div className="ld-ph-foot"><i /><i /></div>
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

function Pricing({ plans }) {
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
      <ul className="ld-plans">
        <li className="ld-plan free">
          <h3>Free account</h3>
          <div className="ld-price">Free</div>
          <div className="ld-psub">Easy papers</div>
          <ul>
            <li><Check size={16} aria-hidden="true" /> {freeTests} tests on sign-up</li>
            <li><Check size={16} aria-hidden="true" /> Valid: {FREE_VALIDITY_SHORT}</li>
            <li><Check size={16} aria-hidden="true" /> AI Tutor open {FREE_TUTOR_PHRASE}</li>
          </ul>
        </li>
        {rows.map(([id, p]) => (
          <li key={id} className="ld-plan">
            <h3>{p.name}</h3>
            <div className="ld-price">{inr(p.price)}</div>
            <div className="ld-psub">{gstRate > 0 ? `ex-GST · ${inr(withGst(p.price))} incl. ${Math.round(gstRate * 100)}% GST` : 'Final amount'}</div>
            <ul>
              <li><Check size={16} aria-hidden="true" /> {p.tests} tests</li>
              <li><Check size={16} aria-hidden="true" /> Valid {validityText(p.validity_days)}</li>
              <li>{p.tutor ? <><Check size={16} aria-hidden="true" /> AI Tutor included</> : <><Minus size={16} aria-hidden="true" /> No AI Tutor</>}</li>
            </ul>
          </li>
        ))}
      </ul>
      {rows.length > 0 && <p className="ld-fine"><strong>Validity.</strong> {VALIDITY_NOTE}</p>}
    </>
  );
}

const FAQ = [
  { q: 'Is it free?', a: <>Yes, to start. Sign up and get {FREE_TESTS} free mock tests at Easy level. {PAYMENTS_LIVE ? 'Paid packs are optional.' : 'Paid packs open soon.'}</> },
  { q: 'How do the free tests work?', a: <>Sign up, verify your email, then start a test. You get {FREE_TESTS} tests and free tests are Easy level. {FREE_EXPIRY_SENTENCE}</> },
  { q: 'Are the questions real past papers?', a: <>No. The AI writes fresh questions in each exam’s pattern for practice. They can contain mistakes, so check important points with official sources.</> },
  { q: 'Is my data safe? Can I delete my account?', a: <>We keep only what the app needs, as set out in the <Link to="/privacy">Privacy Policy</Link>. You can delete your account any time from Profile, or ask us to.</> },
  { q: 'Does it work on my phone?', a: <>Yes. It works in any phone browser, nothing to install.{APK_URL ? ' There is also an Android app.' : ''}</> },
  { q: 'How do I contact you?', a: <>You can <Reach />. We reply to emails within {REPLY_TIME}.</> },
];

const LIMITS = [
  'Questions are written by AI for practice and can contain errors.',
  'Not affiliated with NTA, UPSC, SSC or any exam body.',
  'Papers are not real past papers.',
  'No promise of marks, ranks or selection.',
];

export default function Landing() {
  usePageMeta(`${B.brand}: AI mock tests for Indian exams`, 'Take AI-made mock tests for JEE, NEET, UPSC, SSC, banking and more, with timer, negative marking, score analysis and solutions. Start with free tests.');
  const { theme, toggleTheme } = useTheme();
  const plans = usePlanTable();
  const cat = useCatalogue();
  const tutorPlan = firstTutorPlan(plans.data?.plans);
  const oly = cat.olympiad;
  const olyClasses = oly.flatMap(o => o.classes || []).filter(Number.isFinite);
  const olyRange = olyClasses.length ? `classes ${Math.min(...olyClasses)} to ${Math.max(...olyClasses)}` : 'school classes';

  const features = [
    { Icon: ClipboardList, t: 'Mock tests', d: 'Full papers in your exam’s pattern, with timer and marking.' },
    { Icon: BarChart3, t: 'Section-wise AI analysis', d: 'Your score by section, and an AI analysis after every test.' },
    { Icon: BookOpen, t: 'Solutions', d: 'A worked solution for every question after the test.' },
    { Icon: Sparkles, t: 'AI Tutor', d: <>Ask doubts any time. Open to a free account {FREE_TUTOR_PHRASE}. {tutorPlan ? `Included in ${tutorPlan.name} and above.` : 'Included in some paid packs.'}</> },
    { Icon: Target, t: 'Practise your mistakes', d: 'Meri galtiyan: redo the questions you got wrong. Untimed, no test used.' },
    { Icon: FileText, t: 'Study notes', d: 'AI-written notes on any topic you pick.' },
    { Icon: Milestone, t: 'Roadmaps', d: 'A topic-by-topic checklist for popular exams.' },
  ];

  return (
    <div className="ld">
      <a className="ld-skip" href="#ld-main">Skip to content</a>
      <header className="ld-head">
        <div className="ld-wrap ld-head-in">
          <Link to="/" className="ld-brand" aria-label={`${B.brand} home`}>{B.brand}</Link>
          <nav className="ld-nav" aria-label="Sections">
            <a href="#how">How it works</a><a href="#features">Features</a><a href="#exams">Exams</a><a href="#pricing">Pricing</a><a href="#faq">FAQ</a>
          </nav>
          <div className="ld-head-act">
            <button type="button" className="ld-icon" onClick={toggleTheme} aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}>
              {theme === 'dark' ? <Sun size={20} aria-hidden="true" /> : <Moon size={20} aria-hidden="true" />}
            </button>
            <Link to="/login" className="ld-btn alt sm">Log in</Link>
            <Link to="/register" className="ld-btn sm ld-hide-s">Sign up</Link>
          </div>
        </div>
      </header>

      <main id="ld-main">
        <section className="ld-hero">
          <div className="ld-wrap ld-hero-in">
            <div>
              <h1><span className="ld-h1-brand">{B.brand}</span><span className="ld-sr">: </span>AI-made mock tests for Indian exams, with score analysis</h1>
              <p className="ld-lead">Practise for JEE, NEET, UPSC, SSC, banking and more. Timer, negative marking, solutions and analysis in every test.</p>
              <div className="ld-cta">
                <Link to="/register" className="ld-btn">Take {FREE_TESTS} free mock tests <ArrowRight size={18} aria-hidden="true" /></Link>
                <Link to="/login" className="ld-btn alt">Log in</Link>
              </div>
              <p className="ld-hint">{FREE_TESTS} free tests · Easy level · works in your phone browser</p>
            </div>
            <Phone />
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

        <section className="ld-sec alt" id="features" aria-labelledby="feat-h">
          <div className="ld-wrap">
            <h2 id="feat-h">What you get</h2>
            <ul className="ld-grid">
              {features.map(({ Icon, t, d }) => <li key={t} className="ld-card"><span className="ld-ico"><Icon size={22} aria-hidden="true" /></span><h3>{t}</h3><p>{d}</p></li>)}
              {oly.length > 0 && (
                <li className="ld-card oly">
                  <span className="ld-ico"><GraduationCap size={22} aria-hidden="true" /></span>
                  <h3>School Olympiad practice</h3>
                  <p>For parents and teachers: practice papers for {olyRange} ({oly.map(o => o.name).join(', ')}). Not affiliated with any olympiad body.</p>
                </li>
              )}
            </ul>
          </div>
        </section>

        <section className="ld-sec" id="exams" aria-labelledby="ex-h">
          <div className="ld-wrap">
            <h2 id="ex-h">Exams covered</h2>
            <Exams cat={cat} />
          </div>
        </section>

        <section className="ld-sec alt" id="pricing" aria-labelledby="pr-h">
          <div className="ld-wrap">
            <h2 id="pr-h">Pricing</h2>
            <Pricing plans={plans} />
            {!PAYMENTS_LIVE && <p className="ld-soon"><strong>Paid packs open soon.</strong> Start with your free tests.</p>}
            <p className="ld-more-link"><Link to="/pricing">{PAYMENTS_LIVE ? 'See pricing and buy' : 'Full pricing details'} <ArrowRight size={16} aria-hidden="true" /></Link></p>
          </div>
        </section>

        <section className="ld-sec" id="app" aria-labelledby="app-h">
          <div className="ld-wrap ld-app">
            <span className="ld-ico"><Smartphone size={22} aria-hidden="true" /></span>
            <div>
              <h2 id="app-h">Get the app</h2>
              <p>The web app works in any phone browser. Open this site, log in, and practise. Nothing to install.</p>
              {APK_URL && <a href={APK_URL} className="ld-btn alt" rel="noopener"><Download size={18} aria-hidden="true" /> Android app</a>}
            </div>
          </div>
        </section>

        <section className="ld-wrap" aria-labelledby="lim-h">
          <div className="ld-limits">
            <h2 id="lim-h"><Info size={18} aria-hidden="true" /> Good to know</h2>
            <ul>{LIMITS.map(l => <li key={l}>{l}</li>)}</ul>
          </div>
        </section>

        <section className="ld-sec" id="faq" aria-labelledby="faq-h">
          <div className="ld-wrap ld-faq">
            <h2 id="faq-h">Questions</h2>
            {FAQ.map(({ q, a }) => <details key={q}><summary>{q}<ChevronDown size={18} aria-hidden="true" /></summary><p>{a}</p></details>)}
          </div>
        </section>
      </main>

      <footer className="ld-foot">
        <div className="ld-wrap">
          <div className="ld-brand">{B.brand}</div>
          <LegalLinks />
          <p>{B.brand} is operated by {B.legalName}{B.constitution ? ` (${B.constitution.toLowerCase()})` : ''}.{B.supportEmail && <> Contact: <Mail />.</>}</p>
        </div>
      </footer>
    </div>
  );
}
