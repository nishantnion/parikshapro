import { useState, useRef, useEffect } from 'react';
import { bankAPI } from '../../api';
import { apiError, buildErrorText, DEFAULT_MAX_COUNT, fmtWhen } from './bankUtil';
import { targetFor, askFor, planGaps, estimate, daysNeeded, topicFor, MAX_ROUNDS, SPARE_PCT, SPARE_MIN } from '../../lib/bankPlan';

// "Build all": fills what is missing, for the open class or for every class of the series, one verified build at a time.
// Each build is the same server build as the Build tab (cross-checked by the second AI; there is no unverified option here).
// A section below its target gets up to MAX_ROUNDS builds (a build keeps only drafts that pass every check, so one is rarely
// enough); a section that is already full is skipped. The run stops at the first refusal from the server (daily limit, missing
// key, budget) and says which, because every build after it would be refused the same way.
// Whether the survivors are saved as approved or as drafts is the server's choice (OLYMPIAD_AUTO_APPROVE); the page reports it.
const wait = (ms) => new Promise(r => setTimeout(r, ms));
const MAX_WAIT_MS = 15 * 60 * 1000;
const RATE_WAIT_MS = 20 * 1000;      // the per-minute build limit is a throttle, not a refusal: wait it out a few times
const RATE_TRIES = 3;
const icon = { waiting: '·', running: '…', done: '✓', short: '!', failed: '✗', skipped: '–' };

// A refusal carries the plain-words text for the screen.
class Refusal extends Error { constructor(text, err) { super(text); this.err = err; } }

// What to do about it, per reason. The text is the server's, this adds the next step.
const nextStep = (err, budget) => {
  switch (err.reason) {
    case 'build_cap': return `Run it again after the reset${err.retryAt ? ` (${fmtWhen(err.retryAt)})` : ''}: it carries on from what is already built. To build faster, set OLYMPIAD_BUILD_DAILY_CAP on the server${budget ? ` (now ${budget.builds.cap})` : ''} and restart it.`;
    case 'global_ceiling': return 'Students and bank builds share this budget (GLOBAL_DAILY_AI). Wait for the reset, or raise it on the server.';
    case 'no_provider': case 'verifier_unavailable': return 'Set GEMINI_API_KEY and ANTHROPIC_API_KEY on the server where the bank is built, then run it again.';
    case 'budget': return 'The paid second-AI check has a daily limit (FALLBACK_DAILY_PAISE). Wait for the reset, or raise it on the server.';
    default: return '';
  }
};

export default function BankBuildAll({ series, variant, cls, classes, cov, budget, onBuilt, reloadBudget, hidden }) {
  const [scope, setScope] = useState('class');       // 'class' | 'all'
  const [spare, setSpare] = useState(true);
  const [ask, setAsk] = useState(String(DEFAULT_MAX_COUNT));
  const [rows, setRows] = useState([]);              // one per (class, section) the run is filling
  const [running, setRunning] = useState(false);
  const [err, setErr] = useState(null);              // { text, step, where } of the refusal that stopped the run
  const [note, setNote] = useState('');              // a transient line: waiting out the per-minute limit
  const [summary, setSummary] = useState(null);
  const [confirming, setConfirming] = useState(false);
  const stopRef = useRef(false);
  const aliveRef = useRef(true);
  useEffect(() => { aliveRef.current = true; return () => { aliveRef.current = false; }; }, []);

  const ceiling = budget ? budget.max_per_build : DEFAULT_MAX_COUNT;     // the server's own per-build ceiling when it has said
  const n = Number(ask);
  const askOk = Number.isInteger(n) && n >= 1 && n <= ceiling;
  const scopeClasses = scope === 'all' ? classes : [cls];
  const loaded = scopeClasses.every(c => cov[c] && (cov[c].data || cov[c].notServed));
  const gaps = loaded ? planGaps(scopeClasses, cov, spare) : [];
  const est = estimate(gaps, askOk ? n : ceiling);
  const b = budget ? budget.builds : null;
  const days = b ? daysNeeded(est.minBuilds, b.cap, b.used) : null;
  const patch = (key, p) => aliveRef.current && setRows(rs => rs.map(r => (r.key === key ? { ...r, ...p } : r)));

  const readCoverage = async (c) => (await bankAPI.coverage({ series_id: series.id, class_level: c, variant })).data;

  // One build, waited for. Resolves { job } or throws Refusal (the server said no, or the job could not be followed).
  const buildOnce = async (c, section, topic, count) => {
    let started;
    for (let tries = 0; ; tries++) {
      try { started = (await bankAPI.build({ series_id: series.id, class_level: c, variant, section_name: section, topic, count })).data; break; }
      catch (e) {
        const er = apiError(e);
        if (er.reason === 'rate_limit' && tries < RATE_TRIES) {
          if (aliveRef.current) setNote(`The server limits builds per minute. Waiting ${RATE_WAIT_MS / 1000} seconds, then trying again.`);
          await wait(RATE_WAIT_MS); if (aliveRef.current) setNote(''); continue;
        }
        throw new Refusal(buildErrorText(er), er);
      }
    }
    const t0 = Date.now(); let job = null;
    while (aliveRef.current && Date.now() - t0 < MAX_WAIT_MS) {
      await wait(2000);
      try { job = (await bankAPI.job(started.job_id)).data.job; } catch (e) { if (apiError(e).status === 404) throw new Refusal('The server forgot this build (it restarted?). Check the Review tab, then run again.', {}); continue; }
      if (job.status !== 'running') break;
    }
    if (!job || job.status === 'running') throw new Refusal('A build was still running after 15 minutes. Check the Review tab later, then run again.', {});
    if (job.status !== 'done') throw new Refusal(job.error || 'The build crashed on the server. See its log.', {});
    return { job };
  };

  const run = async () => {
    if (!askOk || !gaps.length || running) return;
    setConfirming(false); setErr(null); setSummary(null); setNote(''); stopRef.current = false; setRunning(true);
    const plan = gaps;
    setRows(plan.map(g => ({ key: `${g.cls}|${g.section}`, cls: g.cls, section: g.section, required: g.required, target: g.target, from: g.approved, now: g.approved, state: 'waiting', builds: 0, note: '' })));
    let builds = 0, added = 0;
    const skipFrom = (idx, why) => plan.slice(idx).forEach(g => patch(`${g.cls}|${g.section}`, { state: 'skipped', note: why }));
    let i = 0;
    try {
      while (i < plan.length) {
        const c = plan[i].cls;
        const fresh = await readCoverage(c);       // not the screen's copy: someone else may have built since
        while (i < plan.length && plan[i].cls === c) {
          const g = plan[i], key = `${g.cls}|${g.section}`;
          let rounds = 0, cur = fresh; const base = Math.floor(Math.random() * 1000);   // a different starting sub-topic each run, so a re-run does not ask for the same questions again
          for (;;) {
            const sec = cur.sections.find(s => s.name === g.section);
            if (!sec) { patch(key, { state: 'failed', note: 'this section is not in the server pattern' }); break; }
            const target = targetFor(sec.required, spare), need = target - sec.approved;
            patch(key, { now: sec.approved, target });
            if (need <= 0) { patch(key, rounds ? { state: 'done' } : { state: 'done', note: 'already full' }); break; }
            if (rounds >= MAX_ROUNDS) { patch(key, { state: 'short', note: `still ${need} short after ${rounds} builds; run again to add more` }); break; }
            if (stopRef.current) { skipFrom(i, 'stopped'); throw Object.assign(new Error('stopped'), { stopped: true }); }
            patch(key, { state: 'running' });
            const { job } = await buildOnce(c, g.section, topicFor(g.section, base + rounds), askFor(need, askOk ? n : ceiling));
            builds++; rounds++;
            const r = job.result || {};
            const dropped = Math.max(0, (r.generated || 0) - (r.inserted || 0));
            added += r.inserted || 0;
            if (!r.inserted && r.errors && r.errors.length) {
              const rupee = /rupee ceiling/i.test(r.errors.join(' '));
              patch(key, { state: 'failed', builds: rounds, note: r.errors[0] });
              skipFrom(i + 1, 'not started');
              throw new Refusal(rupee ? 'The paid second-AI check has hit its daily limit, so nothing could be verified.' : `The build produced nothing: ${r.errors[0]}`, rupee ? { reason: 'budget' } : {});
            }
            cur = await readCoverage(c); onBuilt();
            const now = (cur.sections.find(s => s.name === g.section) || {}).approved;
            patch(key, { now, builds: rounds, note: `+${r.inserted || 0} ${r.auto_approved ? 'approved' : 'saved'}${dropped ? `, ${dropped} dropped by the checks` : ''}` });
            if (!r.inserted) { patch(key, { state: 'short', note: 'nothing new survived the checks (repeats and disagreements are dropped); try again later' }); break; }
          }
          i++;
        }
      }
    } catch (e) {
      if (e instanceof Refusal) {
        const g = plan[Math.min(i, plan.length - 1)];
        patch(`${g.cls}|${g.section}`, { state: 'failed', note: e.message });
        skipFrom(i + 1, 'not started');
        if (aliveRef.current) setErr({ text: e.message, step: nextStep(e.err || {}, budget), where: `Class ${g.cls} · ${g.section}` });
      } else if (!e.stopped) {
        const er = apiError(e);
        skipFrom(i, 'not started');
        if (aliveRef.current) setErr({ text: er.message, step: '', where: 'reading the bank' });
      }
    }
    if (aliveRef.current) { setSummary({ builds, added }); setRunning(false); setNote(''); }
    onBuilt(); if (reloadBudget) reloadBudget();
  };

  const total = rows.length, finished = rows.filter(r => r.state !== 'waiting' && r.state !== 'running').length;
  const byClass = [...new Set(rows.map(r => r.cls))];
  const sparePct = Math.round(SPARE_PCT * 100);

  return (
    <div hidden={hidden}>
      <div className="card mb-16">
        <div className="bold mb-4">Build what is missing</div>
        <div className="text-muted text-sm mb-12">Fills every section that is below its target, one build after another, each cross-checked by the second AI. Sections that are already full are skipped. Questions the two AIs disagree on, and repeats, are dropped, so a section can need more than one build; each gets up to {MAX_ROUNDS}.</div>

        <fieldset disabled={running} style={{ border: 'none', minWidth: 0, padding: 0, margin: 0 }}>
          <div className="form-group">
            <div className="label" id="qb-all-scope">What to build</div>
            <div role="radiogroup" aria-labelledby="qb-all-scope">
              <label className="qb-check"><input type="radio" name="qb-all-scope" checked={scope === 'class'} onChange={() => setScope('class')} /><span>Class {cls} only</span></label>
              <label className="qb-check"><input type="radio" name="qb-all-scope" checked={scope === 'all'} onChange={() => setScope('all')} /><span>All classes of {series.name} (Class {classes[0]} to {classes[classes.length - 1]}), one class after another</span></label>
            </div>
          </div>
          <div className="form-group">
            <label className="qb-check"><input type="checkbox" checked={spare} onChange={e => setSpare(e.target.checked)} /><span>Build a spare: {sparePct}% more than needed (at least {SPARE_MIN}) in every section. A class is only open to students while every section has enough approved questions, so with no spare, one reported question that gets suspended takes the whole class offline.</span></label>
          </div>
          <div className="form-group">
            <label className="label" htmlFor="qb-all-count">Most questions per build</label>
            <input id="qb-all-count" className={`input ${ask && !askOk ? 'input-error' : ''}`} type="number" inputMode="numeric" min={1} max={ceiling} value={ask} onChange={e => setAsk(e.target.value)} />
            <div className="qb-hint">1 to {ceiling} (the server's limit per build). Each build asks for about 1.5 times the gap, up to this.</div>
          </div>
        </fieldset>

        {/* The plan, from the same coverage the Student readiness card shows. */}
        {!loaded && !scopeClasses.some(c => cov[c] && cov[c].error) && <div className="qb-note mb-12">Loading coverage…</div>}
        {!loaded && scopeClasses.some(c => cov[c] && cov[c].error) && <div className="qb-note bad mb-12" role="alert">Coverage could not be loaded for every class in this run, so nothing can be planned. Open the Coverage tab and press Refresh.</div>}
        {!running && loaded && gaps.length === 0 && <div className="qb-note good mb-12"><b>Nothing to build.</b> {scope === 'all' ? 'Every section of every class' : `Every section of Class ${cls}`} already has {spare ? 'its target, spare included' : 'enough approved questions'}.</div>}
        {!running && loaded && gaps.length > 0 && (
          <div className="qb-note info mb-12">
            <div><b>{est.sections} section{est.sections === 1 ? '' : 's'}</b> to fill{scope === 'all' ? ` across ${[...new Set(gaps.map(g => g.cls))].length} class${[...new Set(gaps.map(g => g.cls))].length === 1 ? '' : 'es'}` : ''}: <b>at least {est.minBuilds} build{est.minBuilds === 1 ? '' : 's'}</b> if every question survived the checks, at most {est.worstBuilds}. Each build is about 4 provider calls.</div>
            {budget && <div className="mt-8">Daily build limit: <b>{b.used} of {b.cap}</b> used today ({b.remaining} left). It resets at 6:00 AM IST{budget.resets_at ? ` (${fmtWhen(budget.resets_at)})` : ''}. AI calls today: {budget.ai_requests.used} of {budget.ai_requests.cap} (students share them). Paid second-AI check: ₹{(budget.claude_paise.used / 100).toFixed(2)} of ₹{(budget.claude_paise.cap / 100).toFixed(2)}.</div>}
          </div>
        )}
        {!running && loaded && gaps.length > 0 && b && est.minBuilds > b.remaining && (
          <div className="qb-note warn mb-12" role="status">
            <b>This is more than today's limit.</b> It needs at least {est.minBuilds} builds and {b.remaining} are left today. At a limit of {b.cap} a day that is about <b>{days} day{days === 1 ? '' : 's'} of building</b>{b.remaining === 0 ? ', starting after the reset' : ''} (the run stops by itself when the limit is hit; run it again after the reset and it carries on from what is built). To do it in one day, set <code>OLYMPIAD_BUILD_DAILY_CAP={Math.max(b.cap, b.used + est.worstBuilds)}</code> on the server and restart it (this covers the worst case of {est.worstBuilds}).
          </div>
        )}
        {budget && budget.auto_approve === false && <div className="qb-note warn mb-12">The server saves builds as <b>drafts</b>: students see nothing until you approve them in the Review tab.</div>}
        {budget && budget.auto_approve === true && <div className="qb-note mb-12">The server <b>approves automatically</b> what both AIs agree on. A student's report can still suspend a question.</div>}

        {err && (
          <div className="qb-note bad mb-12" role="alert">
            <div><b>Stopped at {err.where}.</b> {err.text}</div>
            {err.step && <div className="mt-8">{err.step}</div>}
          </div>
        )}
        {note && <div className="qb-note mb-12" role="status">{note}</div>}

        {!confirming && !running && <button className="btn btn-primary btn-full" disabled={!askOk || !loaded || gaps.length === 0} onClick={() => setConfirming(true)}>{scope === 'all' ? `Build what is missing in all ${classes.length} classes` : `Build what is missing in Class ${cls}`}</button>}
        {confirming && (
          <div className="qb-note warn" role="alertdialog" aria-label="Confirm build">
            <div className="mb-8">This starts at least <b>{est.minBuilds}</b> build{est.minBuilds === 1 ? '' : 's'} (up to {est.worstBuilds}) and counts each against the daily limit. Each build takes as long as one build on the Build tab. Keep this page open; Stop ends it after the build in progress.</div>
            <div className="flex gap-8"><button className="btn btn-primary" onClick={run}>Start</button><button className="btn btn-secondary" onClick={() => setConfirming(false)}>Cancel</button></div>
          </div>
        )}
        {running && (
          <div>
            <div className="qb-run mb-8"><div className="spinner" /><div><b>{finished} of {total}</b> sections finished{rows.find(r => r.state === 'running') ? `, now Class ${rows.find(r => r.state === 'running').cls} · ${rows.find(r => r.state === 'running').section}` : ''}</div></div>
            <div className="qb-bar mb-12" role="img" aria-label={`${finished} of ${total} sections finished`}><span style={{ width: `${total ? Math.round(finished / total * 100) : 0}%` }} /></div>
            <button className="btn btn-secondary" onClick={() => { stopRef.current = true; }}>Stop after the current build</button>
          </div>
        )}
      </div>

      {rows.length > 0 && (
        <div className="card" aria-live="polite">
          <div className="bold mb-8">{running ? 'Building…' : 'Finished'}{summary && <span className="text-muted"> · {summary.builds} build{summary.builds === 1 ? '' : 's'}, {summary.added} new question{summary.added === 1 ? '' : 's'}</span>}</div>
          {byClass.map(c => (
            <div key={c} className="mb-12">
              <div className="bold text-sm mb-4">Class {c}</div>
              <ul className="qb-list">
                {rows.filter(r => r.cls === c).map(r => (
                  <li key={r.key}><b>{icon[r.state]}</b> {r.section}: <span className="qb-sec-n">{r.now} / {r.target}</span>{r.builds ? ` after ${r.builds} build${r.builds === 1 ? '' : 's'}` : ''} <span className="text-muted">({r.required} needed){r.note ? ` · ${r.note}` : r.state === 'skipped' ? ' · skipped' : ''}</span></li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
