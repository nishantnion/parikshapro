import { useState, useEffect, useCallback, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { examAPI, bankAPI } from '../../api';
import { FALLBACK_SERIES, apiError } from './bankUtil';
import BankBuild from './BankBuild';
import BankBuildAll from './BankBuildAll';
import BankReadiness from './BankReadiness';
import BankReview, { BankFlags } from './BankReview';
import '../../styles/screens-bank.css';

// Admin-only. Mounted lazily at /admin/bank behind AdminRoute (routes.jsx), so a student's
// bundle never contains it. Backend: backend/routes/olympiad.js (admin endpoints are NOT behind the
// student flag, because the bank is built and reviewed before launch).

// Olympiad series come from the catalogue, which lists them only while the student flag is on.
function useSeries() {
  const [state, setState] = useState({ loading: true, series: FALLBACK_SERIES, fallback: true });
  useEffect(() => {
    let dead = false;
    examAPI.categories().then(({ data }) => {
      const found = (data.categories || []).filter(c => c.family === 'olympiad' && Array.isArray(c.classes) && c.classes.length);
      if (!dead) setState(found.length ? { loading: false, series: found, fallback: false } : { loading: false, series: FALLBACK_SERIES, fallback: true });
    }).catch(() => { if (!dead) setState({ loading: false, series: FALLBACK_SERIES, fallback: true }); });
    return () => { dead = true; };
  }, []);
  return state;
}

export default function QuestionBank() {
  const navigate = useNavigate();
  const { series, fallback, loading: seriesLoading } = useSeries();
  const [seriesId, setSeriesId] = useState(null);
  const [variant, setVariant] = useState(null);
  const [tab, setTab] = useState('coverage');
  const [cls, setCls] = useState(null);          // class the Build and Review tabs work on
  const [section, setSection] = useState('');    // section chosen there ('' = every section, Review only)
  const [revStatus, setRevStatus] = useState('draft');
  const [flagCount, setFlagCount] = useState(null);
  const [reviewBusy, setReviewBusy] = useState(false);   // a review action or refresh is in flight: the pickers hold still
  const dirty = useRef(false);                   // the bank changed since Coverage last loaded
  const [cov, setCov] = useState({});            // class -> { loading, error, data }
  const [budget, setBudget] = useState(null);    // what a build run may still spend today (GET /admin/bank/budget); null until it loads

  const cur = series.find(s => s.id === seriesId) || series[0];
  const curClass = cur.classes.includes(cls) ? cls : cur.classes[0];
  const curVariant = (cur.variants || []).find(v => v.id === variant) ? variant : (cur.variants?.[0]?.id || 'level1');

  // Coverage for every class of the series. One request per class: the endpoint is per (series, class, variant).
  const reqRef = useRef(0);
  const loadCoverage = useCallback(async (s = cur, v = curVariant) => {
    const mine = ++reqRef.current;      // an answer for a series/level the admin has since left is dropped
    await Promise.all(s.classes.map(async c => {
      let next;
      try { next = { data: (await bankAPI.coverage({ series_id: s.id, class_level: c, variant: v })).data }; }
      catch (e) { const err = apiError(e); next = err.status === 400 ? { notServed: true } : { error: err.message }; }
      if (mine === reqRef.current) setCov(m => ({ ...m, [c]: next }));
    }));
  }, [cur, curVariant]);

  useEffect(() => { if (!seriesLoading) loadCoverage(); }, [seriesLoading, cur.id, curVariant]); // eslint-disable-line react-hooks/exhaustive-deps

  // A class with no answer yet reads as loading; a refresh or a change of series clears the old answers first.
  const reset = () => { reqRef.current++; setCov({}); };
  const refresh = () => { setCov({}); loadCoverage(); };
  const openTab = (t) => { if (t === 'coverage' && dirty.current) { dirty.current = false; loadCoverage(); } setTab(t); };
  const go = (t, c, s = '', st = 'draft') => { setCls(c); setSection(s); setRevStatus(st); openTab(t); };
  // Each review action changes the counts; Coverage reloads once when the admin goes back to it, not after every click.
  const changed = () => { dirty.current = true; };
  const loadFlagCount = useCallback(() => { bankAPI.flags({ status: 'open', page: 1, limit: 1 }).then(({ data }) => setFlagCount(data.total || 0)).catch(() => {}); }, []);
  useEffect(() => { loadFlagCount(); }, [loadFlagCount]);
  const loadBudget = useCallback(() => { bankAPI.budget().then(({ data }) => setBudget(data)).catch(() => {}); }, []);
  useEffect(() => { loadBudget(); }, [loadBudget]);
  const secs = cov[curClass]?.data?.sections.map(x => x.name) || [];
  const secsError = cov[curClass]?.error || (cov[curClass]?.notServed ? 'This series does not offer this class.' : '');

  return (
    <div className="page-container">
      <div className="qb">
        <div className="qb-head">
          <div>
            <div className="qb-title">Question bank</div>
            <div className="qb-sub">Fill and review the olympiad bank. AI writes drafts; only a question you approve can reach a student.</div>
          </div>
          <button className="btn btn-secondary" onClick={() => navigate('/admin')}>← Admin panel</button>
        </div>

        {seriesLoading ? <div className="loading-center"><div className="spinner" /></div> : (
          <>
            <div className="qb-pickers">
              <div>
                <label className="label" htmlFor="qb-series">Series</label>
                <select id="qb-series" className="input select" disabled={reviewBusy} value={cur.id} onChange={e => { reset(); setSeriesId(e.target.value); setVariant(null); setCls(null); setSection(''); }}>
                  {series.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
              </div>
              {(tab === 'build' || tab === 'review') && (
                <div>
                  <label className="label" htmlFor="qb-class">Class</label>
                  <select id="qb-class" className="input select" disabled={reviewBusy} value={curClass} onChange={e => { setCls(Number(e.target.value)); setSection(''); }}>
                    {cur.classes.map(c => <option key={c} value={c}>Class {c}</option>)}
                  </select>
                </div>
              )}
              {(cur.variants || []).length > 1 && (
                <div>
                  <label className="label" htmlFor="qb-variant">Level</label>
                  <select id="qb-variant" className="input select" disabled={reviewBusy} value={curVariant} onChange={e => { reset(); setVariant(e.target.value); }}>
                    {cur.variants.map(v => <option key={v.id} value={v.id}>{v.label}</option>)}
                  </select>
                </div>
              )}
            </div>
            {fallback && <div className="qb-note mb-16">The student app lists olympiad series only while the olympiad flag is on, so this screen is showing the built-in series list. Coverage and sections below still come from the server.</div>}

            <BankReadiness classes={cur.classes} cov={cov} studentsOn={!fallback} onBuild={() => openTab('build')} />

            <div className="qb-tabs" role="tablist">
              <button role="tab" aria-selected={tab === 'coverage'} className={`qb-tab ${tab === 'coverage' ? 'active' : ''}`} onClick={() => openTab('coverage')}>Coverage</button>
              <button role="tab" aria-selected={tab === 'build'} className={`qb-tab ${tab === 'build' ? 'active' : ''}`} onClick={() => openTab('build')}>Build</button>
              <button role="tab" aria-selected={tab === 'review'} className={`qb-tab ${tab === 'review' ? 'active' : ''}`} onClick={() => { setRevStatus('draft'); openTab('review'); }}>Review</button>
              <button role="tab" aria-selected={tab === 'flags'} className={`qb-tab ${tab === 'flags' ? 'active' : ''}`} onClick={() => openTab('flags')}>Flags{flagCount > 0 && <span className="qb-tab-n">{flagCount}</span>}</button>
            </div>

            {tab === 'coverage' && <Coverage classes={cur.classes} cov={cov} onReload={refresh} onGo={go} />}
            {/* Kept mounted (hidden) so a running build's progress survives a change of tab. */}
            <BankBuild hidden={tab !== 'build'} series={cur} variant={curVariant} cls={curClass} sections={secs} sectionsError={secsError}
              section={secs.includes(section) ? section : ''} setSection={setSection} onBuilt={loadCoverage} onReview={(c, sec) => go('review', c, sec)} />
            <BankBuildAll hidden={tab !== 'build'} series={cur} variant={curVariant} cls={curClass} classes={cur.classes} cov={cov} budget={budget} onBuilt={loadCoverage} reloadBudget={loadBudget} />
            {tab === 'review' && <BankReview series={cur} cls={curClass} sections={secs} section={secs.includes(section) ? section : ''} setSection={setSection} initialStatus={revStatus} onChanged={changed} onBusy={setReviewBusy} goFlags={() => openTab('flags')} />}
            {tab === 'flags' && <BankFlags onChanged={() => { changed(); loadFlagCount(); }} goReview={(c, sec) => go('review', c, sec, 'suspended')} />}
          </>
        )}
      </div>
    </div>
  );
}

// ── COVERAGE ─────────────────────────────────────────────────────────────────
// ready / not ready is the server's own bankAvailability(): the same check the student's Start button uses.
const MISSING_SHOWN = 6;
const STATUS_WORDS = { ready: 'Ready', building: 'Building (not enough approved questions yet)', unavailable: 'Unavailable (nothing approved yet)' };
function Coverage({ classes, cov, onReload, onGo }) {
  const [all, setAll] = useState(false);
  const loaded = classes.filter(c => cov[c]?.data);
  const pending = classes.some(c => !cov[c]);
  const failed = classes.filter(c => cov[c]?.error).length;
  const missing = loaded.flatMap(c => cov[c].data.sections.filter(s => s.approved < s.required).map(s => ({ cls: c, ...s })));
  const readyCount = loaded.filter(c => cov[c].data.availability?.status === 'ready').length;

  return (
    <div>
      <div className="flex-between mb-12">
        <div className="text-muted text-sm">{loaded.length ? `${readyCount} of ${loaded.length} classes ready for students` : pending ? 'Loading coverage…' : 'Coverage could not be loaded. Press Refresh to try again.'}{loaded.length > 0 && failed > 0 && ` ${failed} class${failed === 1 ? '' : 'es'} failed to load.`}</div>
        <button className="btn btn-secondary btn-sm" onClick={onReload}>Refresh</button>
      </div>

      {loaded.length > 0 && (
        <div className="mb-16">
          <div className="bold mb-8">What is missing</div>
          {missing.length === 0 ? <div className="qb-note good"><b>Nothing.</b> Every section of every class has enough approved questions.</div> : (
            <ul className="qb-miss">
              {(all ? missing : missing.slice(0, MISSING_SHOWN)).map(m => {
                const need = m.required - m.approved;
                return (
                  <li key={`${m.cls}|${m.name}`}>
                    <div className="qb-miss-text">
                      <b>Class {m.cls} · {m.name}</b>: needs {need} more approved ({m.approved} of {m.required}).{' '}
                      {m.draft >= need ? `${m.draft} drafts are waiting for review.` : m.draft > 0 ? `${m.draft} drafts are waiting; build at least ${need - m.draft} more too.` : `Build at least ${need} more.`}
                      {m.suspended > 0 && ` ${m.suspended} suspended.`}
                    </div>
                    <div className="qb-miss-acts">
                      {onGo && m.draft > 0 && <button className="btn btn-secondary btn-sm" onClick={() => onGo('review', m.cls, m.name)}>Review {m.draft}</button>}
                      {onGo && m.draft < need && <button className="btn btn-primary btn-sm" onClick={() => onGo('build', m.cls, m.name)}>Build</button>}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
          {missing.length > MISSING_SHOWN && <button className="btn btn-ghost btn-sm mt-8" onClick={() => setAll(a => !a)}>{all ? 'Show fewer' : `Show all ${missing.length}`}</button>}
        </div>
      )}

      <div className="qb-classes">
        {classes.map(c => <ClassCard key={c} cls={c} st={cov[c] || { loading: true }} />)}
      </div>
    </div>
  );
}

function ClassCard({ cls, st }) {
  if (st.loading) return <div className="card qb-class"><div className="qb-class-name">Class {cls}</div><div className="text-muted text-sm">Loading…</div></div>;
  if (st.notServed) return <div className="card qb-class"><div className="qb-class-name">Class {cls}</div><div className="text-muted text-sm">This series does not offer this class at this level.</div></div>;
  if (st.error) return <div className="card qb-class"><div className="qb-class-name">Class {cls}</div><div className="qb-note bad">{st.error}</div></div>;
  const { sections, availability: a } = st.data;
  const ready = a.status === 'ready';
  const required = sections.reduce((n, s) => n + s.required, 0);
  const counted = sections.reduce((n, s) => n + Math.min(s.approved, s.required), 0);   // surplus in one section cannot cover a gap in another
  return (
    <div className="card qb-class">
      <div className="qb-class-top">
        <div>
          <div className="qb-class-name">Class {cls}</div>
          <div className="text-muted text-sm">{counted} of {required} approved</div>
        </div>
        <span className={`qb-status ${ready ? 'ready' : 'not'}`}>{ready ? 'Ready' : 'Not ready'}</span>
      </div>
      {!ready && <div className="text-muted text-sm">Students get "paper not ready" until every section is full. Student app status: <b>{STATUS_WORDS[a.status] || a.status}</b>.</div>}
      {sections.map(s => {
        const full = s.approved >= s.required;
        return (
          <div className="qb-sec" key={s.name}>
            <div className="qb-sec-top">
              <span className="qb-sec-name">{s.name}</span>
              <span className={`qb-sec-n ${full ? 'full' : 'short'}`}>{s.approved} / {s.required}</span>
            </div>
            <div className="qb-bar" role="img" aria-label={`${s.approved} of ${s.required} approved`}><span className={full ? 'full' : ''} style={{ width: `${Math.min(100, Math.round(s.approved / s.required * 100))}%` }} /></div>
            <div className="qb-chips">
              <span>{s.draft} drafts</span><span>{s.suspended} suspended</span><span>{s.rejected} rejected</span>
            </div>
          </div>
        );
      })}
    </div>
  );
}
