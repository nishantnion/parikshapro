import { useState, useEffect, useMemo, useRef } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { ChevronLeft, ChevronRight, Info, WifiOff, TriangleAlert, CalendarClock, Lock } from 'lucide-react';
import { useAuth } from '../hooks/useAuth';
import { examAPI } from '../api';
import toast from 'react-hot-toast';
import { MULTI_LANGUAGE, BILLING_VISIBLE } from '../config';
import { examBadgeStyle, examInitials, num2 } from './shared';
import { paidActive, packExpired, testsLeft as effectiveTests, EASY_ONLY_NOTE } from '../legal/facts';
import { useCatalogue, retryCatalogue, loadCatalogue, markingLine } from '../lib/catalogue';
import ExamSheet from '../components/ExamSheet';
import { classStatus, readiness } from '../lib/olympiadClasses';
import '../styles/screens-create.css';

// Create a test — design-system-v2 §3.
//
// Two controls from the mockup are deliberately not here, both for the same
// reason: the API ignores them, and a control that silently does nothing is
// worse than no control.
//
//  * Number of questions (20/30/40/50). POST /exams/schedule overwrites
//    num_questions with the server's own cap — see exams.js — so every paper
//    comes back the same size whatever is picked. The real size is stated in
//    the info panel instead, and the exact figure is shown on the instructions
//    screen once the paper exists.
//  * Choose subject. /schedule takes exam_category_id only; the generator
//    always produces every section of the exam. The subject row is rendered as
//    read-only chips naming what the paper will contain, not as a filter.
//
// Difficulty is real: it is a ScheduledExam ENUM and goes into the generation
// prompt. The mockup's "Moderate" is the enum's "Medium"; the label is the
// mockup's, the value is the column's.
//
// The exam list is the server's catalogue (lib/catalogue.js), picked in a searchable,
// grouped sheet. School Olympiads appear in it only while the backend flag is on; picking
// one swaps the difficulty control for class chips and a Level control, and every figure
// on the confirmation line comes from GET /exams/olympiad/spec, never from this file.
const DIFFICULTIES = [
  { value: 'Easy', label: 'Easy' },
  { value: 'Medium', label: 'Moderate' },
  { value: 'Hard', label: 'Hard' },
  // Not in the mockup, but it is a working feature — the server reads the last
  // five attempts and picks a level. Dropping it to match a picture would be
  // deleting something that works.
  { value: 'AI-Based', label: 'Adaptive' },
];

const LAST_EXAM = 'pp_last_exam_v1';          // the last exam picked, whatever group or search found it
const OLY_CLASS = 'pp_olympiad_class_v1';     // the last olympiad class picked
const OLY_FIRST = '@olympiad';                 // from Home's School Olympiads row: the first series the server lists
const OLY_NOTE = 'Practice papers, not affiliated with SOF/the olympiad body.';

const readLS = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const writeLS = (k, v) => { try { localStorage.setItem(k, String(v)); } catch { /* storage unavailable */ } };

const SUBJECT_COLOURS = [
  [/phys/i, 'var(--subj-physics)'],
  [/chem/i, 'var(--subj-chemistry)'],
  [/math|quant|aptitude|data interp/i, 'var(--subj-maths)'],
  [/bio|botany|zoo/i, 'var(--subj-biology)'],
];
const subjectColour = (name = '') => SUBJECT_COLOURS.find(([re]) => re.test(name))?.[1] || 'var(--ink-faint)';

// datetime-local wants local wall-clock time. toISOString() is UTC, so in IST
// the old "min" sat five and a half hours in the past and let you schedule a
// test for this morning.
const localMin = () => {
  const d = new Date(Date.now() + 60000);
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 16);
};

function ScheduleForm() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const { state: nav } = useLocation();     // "Retake similar test" arrives with the exam it came from

  const catalogue = useCatalogue();
  const { categories } = catalogue;
  const [examId, setExamId] = useState(() => nav?.exam_category_id || (nav?.olympiad ? OLY_FIRST : null) || readLS(LAST_EXAM) || user?.target_exams?.[0] || 'jee');

  // The wanted exam is not in the list we hold, and the network has not answered yet. It may be an
  // olympiad series (those are never cached), so it must NOT fall through to another exam and leave
  // Generate enabled: that would put the student in a JEE paper they never chose. Wait for the fresh
  // list; if that fails, say so.
  const wantFresh = !catalogue.fresh && (examId === OLY_FIRST || !categories.some(e => e.id === examId));
  const wantFailed = wantFresh && catalogue.failed;
  const loading = catalogue.status === 'loading' || (wantFresh && !catalogue.failed);
  const catFailed = catalogue.status === 'error' || wantFailed;
  // A free account (no active package) takes Easy only; the server enforces it (403 plan_required), the other levels are shown locked.
  const canPickLevels = paidActive(user);
  const [difficulty, setDifficulty] = useState(() => { const want = DIFFICULTIES.some(d => d.value === nav?.difficulty) ? nav.difficulty : 'Medium'; return canPickLevels || want === 'Easy' ? want : 'Easy'; });
  const [lang, setLang] = useState('en');
  const [picker, setPicker] = useState(false);
  const [later, setLater] = useState(false);
  const whenRef = useRef(null);
  const [minAt, setMinAt] = useState('');
  const [scheduledAt, setScheduledAt] = useState('');
  const [scheduling, setScheduling] = useState(false);
  const [online, setOnline] = useState(() => navigator.onLine !== false);

  // Olympiad choices. Held as picks and validated against the selected series below, so a
  // remembered class the series does not serve is ignored rather than sent.
  const [classPick, setClassPick] = useState(() => Number(nav?.class_level) || Number(readLS(OLY_CLASS)) || null);
  const [variantPick, setVariantPick] = useState(nav?.paper_variant || null);
  const [specs, setSpecs] = useState({});       // 'series|class|variant' -> { data } | { error }
  const [specTry, setSpecTry] = useState(0);

  useEffect(() => {
    // Coming back online retries a list that never loaded, and an exam that only a fresh list can hold.
    const up = () => { setOnline(true); if (catalogue.status === 'error' || wantFresh) retryCatalogue(); };
    const down = () => setOnline(false);
    window.addEventListener('online', up);
    window.addEventListener('offline', down);
    return () => { window.removeEventListener('online', up); window.removeEventListener('offline', down); };
  }, [catalogue.status, wantFresh]);

  // Derived, not synced through an effect: a stored exam that the server no longer offers
  // (an olympiad series after the flag went off, or an id that was retired) falls back to
  // the student's target exam, then to the first exam, instead of rendering a blank card.
  const exam = useMemo(() => {
    if (wantFresh) return null;
    for (const id of [examId, ...(user?.target_exams || [])]) {
      const hit = id === OLY_FIRST ? categories.find(e => e.family === 'olympiad') : categories.find(e => e.id === id);
      if (hit) return hit;
    }
    return categories.find(e => e.family !== 'olympiad') || null;
  }, [categories, examId, user, wantFresh]);

  const isOly = exam?.family === 'olympiad';
  // The paper's real size, from the live server response only (never cached, see lib/catalogue.js); null until it arrives.
  const paperQ = !isOly && Number.isFinite(exam?.paper_questions) ? exam.paper_questions : null;
  const classes = isOly ? (exam.classes || []) : [];
  const variants = isOly ? (exam.variants || []) : [];
  const variant = isOly ? (variants.find(v => v.id === variantPick)?.id || variants[0]?.id || 'level1') : null;
  // A class the catalogue says has no paper is never "picked", even if it was remembered or arrived from Retake: it would show as chosen
  // (blue) on a chip that cannot be started. An unknown status (older server) stays pickable; the spec call still gates Start.
  const notReady = (c) => { const st = classStatus(exam, variant, c, specs[`${exam?.id}|${c}|${variant}`]?.data?.availability?.status || null); return !!st && st !== 'ready'; };
  const classLevel = isOly && classes.includes(classPick) && !notReady(classPick) ? classPick : null;
  const variantLabel = variants.find(v => v.id === variant)?.label || '';

  const specKey = isOly && classLevel ? `${exam.id}|${classLevel}|${variant}` : null;
  useEffect(() => {
    if (!specKey) return undefined;
    let live = true;
    const [series_id, class_level, v] = specKey.split('|');
    examAPI.olympiadSpec({ series_id, class_level, variant: v })
      .then(r => { if (live) setSpecs(s => ({ ...s, [specKey]: { data: r.data } })); })
      .catch(err => {
        const code = err.response?.status;
        if (live) setSpecs(s => ({ ...s, [specKey]: { error: code === 404 ? 'gone' : code === 429 ? 'busy' : 'failed' } }));
        // 404 means the olympiad flag went off since the list was fetched. Refresh the list so the
        // series disappears from the picker instead of lingering.
        if (code === 404) loadCatalogue(true);
      });
    return () => { live = false; };
  }, [specKey, specTry]);

  const specEntry = specKey ? specs[specKey] : null;
  const spec = specEntry?.data || null;
  const specState = !specKey ? 'none' : !specEntry ? 'loading' : specEntry.error ? specEntry.error : 'ok';
  const ready = specState === 'ok' && spec?.availability?.status === 'ready';
  const retrySpec = () => { setSpecs(s => { const n = { ...s }; delete n[specKey]; return n; }); setSpecTry(t => t + 1); };
  // Which classes have a paper. The catalogue carries one status per class (so every chip is honest before it is tapped);
  // the spec call for the picked class is fresher and wins for that class. Start is gated by the spec alone.
  const statusOf = (c) => classStatus(exam, variant, c, (c === classLevel && specState === 'ok' ? spec?.availability?.status : specs[`${exam?.id}|${c}|${variant}`]?.data?.availability?.status) || null);
  const { noneReady, availableNow } = readiness(classes, statusOf);

  const testsLeft = effectiveTests(user);
  const blocked = !online || loading || !exam || testsLeft <= 0 || (isOly && !ready);

  // The picker opens below the fold on a short screen: bring it into view (instant for people who ask for less motion).
  useEffect(() => {
    if (!later) return;
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    whenRef.current?.scrollIntoView({ block: 'center', behavior: reduce ? 'auto' : 'smooth' });
  }, [later]);

  const toggleLater = () => {
    if (!later) setMinAt(localMin());
    setLater(v => !v);
  };

  const pick = (id) => { setExamId(id); writeLS(LAST_EXAM, id); setPicker(false); };
  const pickClass = (c) => { setClassPick(c); writeLS(OLY_CLASS, c); };
  // A tap on a class the list says has no paper does not select it, but asks the server again: the list may be stale (a paper was built
  // since it was fetched). If the fresh answer is 'ready' the class is picked; otherwise nothing changes.
  const [rechecking, setRechecking] = useState(false);
  const recheck = (c) => {
    if (rechecking || !online) return;
    setRechecking(true);
    const key = `${exam.id}|${c}|${variant}`;
    examAPI.olympiadSpec({ series_id: exam.id, class_level: c, variant })
      .then(r => { setSpecs(s => ({ ...s, [key]: { data: r.data } })); if (r.data?.availability?.status === 'ready') pickClass(c); else loadCatalogue(true); })
      .catch(() => {})
      .finally(() => setRechecking(false));
  };

  // The olympiad part of a schedule request, or nothing for every other exam.
  const olyBody = () => (isOly ? { class_level: classLevel, paper_variant: variant } : {});

  const generate = () => {
    if (blocked) return;
    writeLS(LAST_EXAM, exam.id);
    // The paper is created on the next screen, which owns the whole wait and
    // every one of its failure modes. Nothing is posted from here.
    navigate('/generating', {
      state: {
        examId: exam.id,
        examName: isOly ? spec.name : exam.name,
        // Difficulty is a property of the olympiad level, not a slider; the server stores Medium and ignores it.
        difficulty: isOly ? 'Medium' : difficulty,
        difficultyLabel: isOly ? variantLabel : undefined,
        language: isOly ? 'en' : lang,
        sections: (isOly ? spec.sections : exam.sections) || [],
        durationMinutes: isOly ? spec.duration_minutes : exam.paper_duration_minutes,
        ...olyBody(),
      },
    });
  };

  const scheduleLater = async () => {
    if (!exam || (isOly && !ready)) return;
    if (!scheduledAt) { toast.error('Pick a date and time'); return; }
    const when = new Date(scheduledAt);
    if (Number.isNaN(when.getTime()) || when.getTime() <= Date.now()) { toast.error('Pick a time in the future'); return; }
    setScheduling(true);
    try {
      await examAPI.schedule({
        exam_category_id: exam.id,
        difficulty: isOly ? 'Medium' : difficulty,
        language: isOly ? 'en' : lang,
        scheduled_at: when.toISOString(),
        ...olyBody(),
      });
      writeLS(LAST_EXAM, exam.id);
      toast.success('Scheduled. We will remind you before it starts.');
      navigate('/dashboard');
    } catch (err) {
      toast.error(err.response?.data?.error || 'Could not schedule this test.');
    }
    setScheduling(false);
  };

  // The student's own exams first, then the one they used last.
  const pinned = (() => {
    const mine = (Array.isArray(user?.target_exams) ? user.target_exams : []).slice(0, 3).map(id => ({ id, tag: 'Your exam' }));
    const last = readLS(LAST_EXAM);
    return last && !mine.some(p => p.id === last) ? [...mine, { id: last, tag: 'Last used' }] : mine;
  })();

  const negative = spec ? (spec.sections || []).some(s => Math.abs(Number(s.marking?.wrong) || 0) > 0) : false;
  const secs = (isOly ? spec?.sections : exam?.sections) || [];

  return (
    <div className="cs-screen">
      <header className="cs-head">
        {/* navigate(-1) leaves the app when this was the first screen in the
            history stack — a deep link, or a push notification. */}
        <button type="button" className="cs-back" aria-label="Go back" onClick={() => (window.history.state?.idx > 0 ? navigate(-1) : navigate('/dashboard', { replace: true }))}>
          <ChevronLeft size={24} strokeWidth={2} />
        </button>
        <div className="cs-title">Create a test</div>
      </header>

      <div className="cs-body">
        {!online && (
          <div className="cs-banner warn" role="status">
            <WifiOff size={18} />
            <div className="cs-banner-body">You are offline. A test can only be generated with a connection.</div>
          </div>
        )}

        {catFailed && online && (
          <div className="cs-banner bad" role="alert">
            <TriangleAlert size={18} />
            <div className="cs-banner-body">
              {wantFailed
                ? (examId === OLY_FIRST ? 'School Olympiads are unavailable right now.' : 'The exam you picked could not be loaded.')
                : 'Could not load the exam list.'}
              <button type="button" className="cs-banner-retry" onClick={retryCatalogue}>Retry</button>
              {wantFailed && <button type="button" className="cs-banner-retry" onClick={() => setPicker(true)}>Choose another exam</button>}
            </div>
          </div>
        )}

        {testsLeft <= 0 && (
          <div className="cs-banner warn" role="status">
            <TriangleAlert size={18} />
            <div className="cs-banner-body">
              {packExpired(user) ? 'Your pack has expired, so its remaining tests ended.' : 'No tests left on your plan.'}
              {BILLING_VISIBLE && <button type="button" className="cs-banner-retry" onClick={() => navigate('/billing')}>See plans</button>}
            </div>
          </div>
        )}

        {/* ── Exam ─────────────────────────────────────────────────────────── */}
        <section>
          <div className="cs-label">Exam</div>
          {loading ? (
            <div className="ct-skel ct-skel-shimmer" />
          ) : !exam ? (
            !catFailed && (
              <div className="cs-banner">
                <Info size={18} />
                <div className="cs-banner-body">No exams are available right now.</div>
              </div>
            )
          ) : (
            <>
              <button type="button" className="ct-exam" onClick={() => setPicker(true)}>
                <span className="ct-exam-badge" style={examBadgeStyle(exam.id)}>{examInitials(exam.name)}</span>
                <span className="ct-exam-main">
                  <span className="ct-exam-name">{exam.name}</span>
                  {isOly ? (
                    <span className="ct-exam-sub wrap">Classes {classes[0]}&ndash;{classes[classes.length - 1]}{variants.length > 1 ? ` · ${variants.map(v => v.label).join(' / ')}` : ''}</span>
                  ) : (
                    <>
                      <span className="ct-exam-sub wrap">{Number.isFinite(exam.paper_questions) ? `${paperQ < exam.total_questions ? `Your paper: ${paperQ} of ${exam.total_questions} questions` : `${paperQ} questions`} · ${exam.paper_duration_minutes} min` : 'Loading paper details…'}</span>
                      {markingLine(exam) && <span className="ct-exam-sub wrap">{markingLine(exam)}</span>}
                    </>
                  )}
                </span>
                <ChevronRight size={20} className="ct-exam-chev" />
              </button>

              {isOly && <div className="ct-note" role="note"><Info size={16} aria-hidden="true" /><div>{OLY_NOTE}</div></div>}

              {!isOly && (exam.caveat || exam.verified === 'secondary') && (
                <div className="ct-note" role="note">
                  <Info size={16} aria-hidden="true" />
                  <div>
                    {exam.verified === 'secondary' && <span className="ct-tag">From secondary sources</span>}
                    {exam.caveat && <div>{exam.caveat}</div>}
                  </div>
                </div>
              )}
            </>
          )}
        </section>

        {/* ── Olympiad: class, then level, then what the spec says ─────────── */}
        {isOly && (
          <>
            <section>
              <div className="cs-label">Class</div>
              <div className="ct-classes" role="group" aria-label="Class">
                {classes.map(c => {
                  const st = statusOf(c);
                  const off = !!st && st !== 'ready';
                  return (
                    <button key={c} type="button" className={`ct-pill${off ? ' ct-pill-off' : ''}`} aria-pressed={!off && classLevel === c} aria-disabled={off || undefined} onClick={() => (off ? recheck(c) : pickClass(c))}>
                      Class {c}{off && <span className="ct-soon">Not available yet</span>}
                    </button>
                  );
                })}
              </div>
            </section>

            {/* One variant means nothing to choose; the spec line below already names the level. */}
            {variants.length > 1 && (
              <section>
                <div className="cs-label">Level</div>
                <div className="ct-seg" role="group" aria-label="Level">
                  {variants.map(v => (
                    <button key={v.id} type="button" aria-pressed={variant === v.id} onClick={() => setVariantPick(v.id)}>{v.label}</button>
                  ))}
                </div>
              </section>
            )}

            <section aria-live="polite">
              {specState === 'none' && (noneReady
                ? <div className="ct-spec"><div className="ct-spec-line">{exam.name} practice papers are being prepared. Not available yet.</div></div>
                : <div className="ct-spec muted">Pick your class to see the paper.{availableNow ? ` ${availableNow}` : ''}</div>)}
              {specState === 'loading' && <div className="ct-skel ct-skel-shimmer" style={{ height: 64 }} />}
              {specState === 'ok' && (ready ? (
                <div className="ct-spec">
                  <div className="ct-spec-line">
                    {spec.name} &middot; {spec.total_questions} questions &middot; {spec.duration_minutes} min &middot; {num2(spec.total_marks)} marks &middot; {negative ? 'negative marking' : 'no negative marking'}
                  </div>
                </div>
              ) : (
                <div className="ct-spec" role="status">
                  <div className="ct-spec-line">Class {classLevel} papers are being prepared. Not available yet.</div>
                  {availableNow && <div className="ct-spec-soon">{availableNow}</div>}
                </div>
              ))}
              {(specState === 'failed' || specState === 'busy') && (
                <div className="cs-banner bad" role="alert">
                  <TriangleAlert size={18} />
                  <div className="cs-banner-body">
                    {specState === 'busy' ? 'Too many requests. Wait a moment, then try again.' : 'Could not check this paper.'}
                    <button type="button" className="cs-banner-retry" onClick={retrySpec}>Retry</button>
                  </div>
                </div>
              )}
              {specState === 'gone' && (
                <div className="cs-banner">
                  <Info size={18} />
                  <div className="cs-banner-body">School Olympiad papers are not available right now. Pick another exam.</div>
                </div>
              )}
            </section>
          </>
        )}

        {/* ── Sections (read-only — see the note at the top of this file) ───── */}
        {secs.length > 0 && (
          <section>
            <div className="cs-label">Sections in this paper</div>
            <div className="ct-chips">
              {secs.map(s => (
                <span key={s.name} className="ct-chip">
                  <span className="ct-chip-dot" style={{ background: subjectColour(s.name) }} />
                  {s.name}{isOly && s.count ? ` · ${s.count}` : ''}
                </span>
              ))}
            </div>
          </section>
        )}

        {/* ── Difficulty (not for olympiad: Level above replaces it) ────────── */}
        {!isOly && (
          <section>
            <div className="cs-label">Difficulty</div>
            <div className="ct-pills">
              {DIFFICULTIES.map(d => {
                const locked = !canPickLevels && d.value !== 'Easy';
                return (
                  <button
                    key={d.value}
                    type="button"
                    className="ct-pill"
                    aria-pressed={difficulty === d.value}
                    aria-disabled={locked || undefined}
                    disabled={locked}
                    title={locked ? EASY_ONLY_NOTE : undefined}
                    onClick={() => setDifficulty(d.value)}
                    style={locked ? { opacity: 0.6, cursor: 'not-allowed' } : undefined}
                  >
                    {locked && <Lock size={12} aria-hidden="true" style={{ marginRight: 4, verticalAlign: '-1px' }} />}{d.label}
                  </button>
                );
              })}
            </div>
            {!canPickLevels && (
              <div className="cs-label" style={{ marginTop: 'var(--s2)', marginBottom: 0, color: 'var(--ink-3)', fontWeight: 'var(--w-reg)' }}>
                {EASY_ONLY_NOTE}{!BILLING_VISIBLE ? '' : <> <a href="/billing" onClick={(e) => { e.preventDefault(); navigate('/billing'); }}>See packages</a>.</>}
              </div>
            )}
            {difficulty === 'AI-Based' && (
              <div className="cs-label" style={{ marginTop: 'var(--s2)', marginBottom: 0, color: 'var(--ink-3)', fontWeight: 'var(--w-reg)' }}>
                Picked from your last five attempts in this exam.
              </div>
            )}
          </section>
        )}

        {MULTI_LANGUAGE && !isOly && (
          <section>
            <div className="cs-label">Language</div>
            <div className="ct-pills">
              {[{ value: 'en', label: 'English' }, { value: 'hi', label: 'Hindi + English' }].map(l => (
                <button key={l.value} type="button" className="ct-pill" aria-pressed={lang === l.value} onClick={() => setLang(l.value)}>
                  {l.label}
                </button>
              ))}
            </div>
          </section>
        )}

        {/* ── Info panel ───────────────────────────────────────────────────── */}
        <div className="ct-info">
          <Info size={18} />
          {isOly ? (
            <div>
              <div className="ct-info-title">Practice paper</div>
              <p>The questions are written by AI and checked by a second AI. If you find a mistake, use the Report this question button under it after the test.</p>
              <p>You will see the exact paper before the timer starts.</p>
            </div>
          ) : (
            <div>
              <div className="ct-info-title">AI-generated</div>
              <p>Fresh questions based on your selected exam &amp; difficulty.</p>
              <p>
                {paperQ === null ? '' : paperQ < exam.total_questions
                  ? `This paper has ${paperQ} questions (the real ${exam.name} paper has ${exam.total_questions}), drawn from the whole syllabus. `
                  : `This paper has the full ${exam.total_questions} questions of the real ${exam.name} paper. `}
                You will see the exact paper before the timer starts.
              </p>
              <p>Estimated generation: {paperQ > 30 ? 'a few minutes for a full-length paper. You can leave this screen open.' : '~30 sec'}</p>
            </div>
          )}
        </div>

        {later && (
          <section className="ct-when" ref={whenRef}>
            <div className="cs-label">Start at</div>
            <input
              type="datetime-local"
              value={scheduledAt}
              min={minAt}
              onChange={e => setScheduledAt(e.target.value)}
            />
            <button type="button" className="cs-btn cs-btn-ghost" disabled={scheduling || !online || (isOly && !ready)} onClick={scheduleLater}>
              <CalendarClock size={18} />
              {scheduling ? 'Scheduling…' : 'Schedule it'}
            </button>
          </section>
        )}
      </div>

      <footer className="cs-foot">
        {isOly && !loading && !ready && specState !== 'loading' && !classLevel && (
          <p className="cs-foot-why" role="status">{noneReady ? 'No class has a paper yet, so this cannot be started.' : 'Pick a class that is available to start.'}</p>
        )}
        <button type="button" className="cs-btn cs-btn-primary" disabled={blocked} onClick={generate}>
          {isOly ? 'Start Paper' : 'Generate Test'} <ChevronRight size={18} />
        </button>
        <button type="button" className="cs-textbtn" onClick={toggleLater}>
          {later ? 'Cancel scheduling' : 'Schedule for later instead'}
        </button>
      </footer>

      {picker && (
        <ExamSheet
          catalogue={catalogue}
          selectedId={exam?.id}
          pinned={pinned}
          olympiadNote={OLY_NOTE}
          onPick={pick}
          onClose={() => setPicker(false)}
        />
      )}
    </div>
  );
}

// No "test in progress" guard: a test that is left is finished (lib/examSession.js), so there is never an open one to protect.
export default ScheduleForm;
