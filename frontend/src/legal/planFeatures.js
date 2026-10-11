// ONE source of truth for what a plan card lists. Billing, Pricing and the landing page all render planFeatures() / freeFeatures(), so a bullet
// cannot appear on one screen and be missing on another. Numbers and flags come from GET /payments/plans (tests, validity_days, tutor), never typed here.
// Every line below was checked against the code it describes; add one only after doing the same (the file/route is named beside it).
//   { id, text, ok }  ok:false is a real "not included" line (the UI draws a cross and says so to screen readers).
import { FREE_TESTS, FREE_TEST_DAYS, FREE_TUTOR_PHRASE, validityText } from './facts.js';
import { PAYMENTS_LIVE } from '../config.js';

// Same on every account, free or paid (no plan check in the code behind any of them):
//   exam-style papers   routes/exams.js generateExamPaper: the exam's sections and marking; ExamRoom.jsx: timer, question palette, negative marks per question
//   analysis, solutions Results.jsx (correct answers by section, a worked solution per question), AIAnalysis.jsx via POST /exams/attempts/:id/analyze (no plan check)
//   mistakes practice   pages/Mistakes.jsx + lib/mistakes.js (revision after 1, 3, 7 and 21 days; the dates are kept on this device)
//   Tukka Meter, marks  lib/confidence.js (tags in ExamRoom, report in Results) and lib/marksBreakdown.js
//   notes, roadmaps     POST /study/ai-note and data/roadmaps.js (a checklist the student keeps)
const COMMON = [
  { id: 'pattern', text: 'Exam-style papers: timer, question palette and negative marking' },
  { id: 'analysis', text: 'Score by section, AI analysis and a solution for every question' },
  { id: 'mistakes', text: 'Meri galtiyan: practise your mistakes, with 1-3-7-21 day revision' },
  { id: 'tukka', text: 'Tukka Meter and a “Where did my marks go” breakdown' },
  { id: 'notes', text: 'AI study notes and exam roadmaps' },
];

// An olympiad paper is drawn from the question bank and uses one test from the balance (routes/exams.js /start). Listed only while the flag is on.
const OLYMPIAD = { id: 'olympiad', text: 'School Olympiad practice papers (each uses one test)' };

const tutorLine = (on, text) => ({ id: 'tutor', text, ok: !!on });

// opts.olympiad: the olympiad series are listed by GET /exams/categories (the flag is on).
const finish = (head, tutor, opts) => [...head, ...COMMON.map(c => ({ ...c, ok: true })), tutor, ...(opts && opts.olympiad ? [{ ...OLYMPIAD, ok: true }] : [])];

// plan: one value of GET /payments/plans ({ tests, validity_days, tutor }). Returns [] for a plan with no usable numbers.
export function planFeatures(plan, opts) {
  if (!plan || !Number.isFinite(plan.tests) || !Number.isFinite(plan.validity_days)) return [];
  const head = [
    { id: 'tests', text: `${plan.tests} AI-generated mock tests, valid for ${validityText(plan.validity_days)}`, ok: true },
    { id: 'levels', text: `Easy, Medium, Hard and Adaptive papers for ${validityText(plan.validity_days)}`, ok: true },
  ];
  return finish(head, tutorLine(plan.tutor, plan.tutor ? 'AI Tutor included' : 'AI Tutor not included'), opts);
}

// A free account. freeTests: data.free.tests from the API when it sends one, else facts.js. Its tests last FREE_TEST_DAYS from sign-up, but
// that is only enforced once payments are live, so until then the card says there is no end date yet (facts.js does the same).
export function freeFeatures(freeTests, opts) {
  const n = Number.isFinite(freeTests) ? freeTests : FREE_TESTS;
  const head = [
    { id: 'tests', text: PAYMENTS_LIVE ? `${n} AI-generated mock tests, valid ${FREE_TEST_DAYS} days from sign-up` : `${n} AI-generated mock tests, no end date for now`, ok: true },
    { id: 'levels', text: 'Easy papers (Medium, Hard and Adaptive need a pack)', ok: true },
  ];
  return finish(head, tutorLine(true, `AI Tutor open ${FREE_TUTOR_PHRASE}`), opts);
}
