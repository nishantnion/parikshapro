import { useState, useRef, useEffect } from 'react';
import { bankAPI } from '../../api';
import { apiError, buildErrorText, TOPIC_RE, DEFAULT_MAX_COUNT, plannedCalls } from './bankUtil';

// "Build all sections": runs the same server build as the Build panel once per section of the chosen class, one after
// another (the server allows one build per section at a time, a few per minute, and a daily cap). Each build uses
// the section name as its topic. Always cross-checked by the second AI: there is no unverified option here.
// Whether the survivors are saved as drafts or approved is decided by the server (OLYMPIAD_AUTO_APPROVE); this page only reports it.
const topicFor = (section) => { const t = `${section} practice`.replace(/[^\p{L}\p{N} ,.'&()/+:-]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 120); return TOPIC_RE.test(t) && t.length >= 3 ? t : 'General practice'; };
const wait = (ms) => new Promise(r => setTimeout(r, ms));
const MAX_WAIT_MS = 15 * 60 * 1000;

export default function BankBuildAll({ series, variant, cls, sections, onBuilt, hidden }) {
  const [count, setCount] = useState('20');
  const [maxCount, setMaxCount] = useState(DEFAULT_MAX_COUNT);
  const [rows, setRows] = useState([]);             // [{ name, state: waiting|running|done|failed|skipped, inserted, auto, note }]
  const [running, setRunning] = useState(false);
  const [err, setErr] = useState(null);
  const [confirming, setConfirming] = useState(false);
  const stopRef = useRef(false);
  const aliveRef = useRef(true);
  useEffect(() => { aliveRef.current = true; return () => { aliveRef.current = false; }; }, []);

  const n = Number(count);
  const countOk = Number.isInteger(n) && n >= 1 && n <= maxCount;
  const calls = sections.length * plannedCalls(countOk ? n : 0, true);
  const patch = (i, p) => aliveRef.current && setRows(rs => rs.map((r, k) => (k === i ? { ...r, ...p } : r)));

  const run = async () => {
    if (!countOk || !sections.length || running) return;
    setConfirming(false); setErr(null); stopRef.current = false; setRunning(true);
    setRows(sections.map(name => ({ name, state: 'waiting', inserted: 0, auto: 0, note: '' })));
    for (let i = 0; i < sections.length; i++) {
      if (stopRef.current) { for (let k = i; k < sections.length; k++) patch(k, { state: 'skipped', note: 'stopped' }); break; }
      patch(i, { state: 'running' });
      try {
        const { data } = await bankAPI.build({ series_id: series.id, class_level: cls, variant, section_name: sections[i], topic: topicFor(sections[i]), count: n });
        const started = Date.now(); let job = null;
        while (aliveRef.current && Date.now() - started < MAX_WAIT_MS) {
          await wait(3000);
          try { job = (await bankAPI.job(data.job_id)).data.job; } catch (e) { if (apiError(e).status === 404) { job = { status: 'lost' }; break; } continue; }
          if (job.status !== 'running') break;
        }
        const r = job && job.result;
        if (!job || job.status === 'running') patch(i, { state: 'failed', note: 'still running after 15 minutes; check the Review tab later' });
        else if (job.status === 'lost') patch(i, { state: 'failed', note: 'the server forgot this job (restart?); check the Review tab' });
        else patch(i, { state: job.status === 'done' ? 'done' : 'failed', inserted: r ? r.inserted : 0, auto: r ? r.auto_approved || 0 : 0, note: job.status === 'done' ? (r && r.errors && r.errors.length ? r.errors[0] : '') : (job.error || 'build crashed') });
        onBuilt();
      } catch (e) {
        const er = apiError(e);
        const lim = /count must be 1-(\d+)/.exec(er.message);
        if (lim) setMaxCount(Number(lim[1]));
        // Stop on the first refusal: a daily cap or a missing key will refuse every section the same way.
        patch(i, { state: 'failed', note: buildErrorText(er) });
        for (let k = i + 1; k < sections.length; k++) patch(k, { state: 'skipped', note: 'not started' });
        setErr(buildErrorText(er));
        break;
      }
    }
    if (aliveRef.current) setRunning(false);
  };

  const total = rows.reduce((s, r) => s + r.inserted, 0), auto = rows.reduce((s, r) => s + r.auto, 0);
  const icon = { waiting: '·', running: '…', done: '✓', failed: '✗', skipped: '–' };

  return (
    <div hidden={hidden}>
      <div className="card mb-16">
        <div className="bold mb-4">Build all sections of Class {cls}</div>
        <div className="text-muted text-sm mb-12">Runs one build per section, one after another, each cross-checked by the second AI. Questions the two AIs disagree on are dropped. Run it again to add more (repeats are skipped). The server decides whether what survives is saved as drafts or approved automatically.</div>
        <fieldset disabled={running} style={{ border: 'none', minWidth: 0 }}>
          <div className="form-group">
            <label className="label" htmlFor="qb-all-count">Questions per section</label>
            <input id="qb-all-count" className={`input ${count && !countOk ? 'input-error' : ''}`} type="number" inputMode="numeric" min={1} max={maxCount} value={count} onChange={e => setCount(e.target.value)} />
            <div className="qb-hint">1 to {maxCount} per section. {sections.length ? `${sections.length} section${sections.length === 1 ? '' : 's'}, about ${calls} provider calls and ${sections.length} of the daily builds.` : 'Sections are loading.'}</div>
          </div>
        </fieldset>
        {err && <div className="qb-note bad mb-12" role="alert">{err}</div>}
        {!confirming && !running && <button className="btn btn-primary btn-full" disabled={!countOk || !sections.length} onClick={() => setConfirming(true)}>Build all {sections.length} sections</button>}
        {confirming && (
          <div className="qb-note warn" role="alertdialog" aria-label="Confirm build all">
            <div className="mb-8">This starts {sections.length} builds of <b>{n}</b> questions each (about <b>{calls}</b> provider calls, and it counts {sections.length} against the daily build limit). It can take 10 to 30 minutes. Keep this page open.</div>
            <div className="flex gap-8"><button className="btn btn-primary" onClick={run}>Start</button><button className="btn btn-secondary" onClick={() => setConfirming(false)}>Cancel</button></div>
          </div>
        )}
        {running && <button className="btn btn-secondary" onClick={() => { stopRef.current = true; }}>Stop after the current section</button>}
      </div>

      {rows.length > 0 && (
        <div className="card" aria-live="polite">
          <div className="bold mb-8">{running ? 'Building…' : 'Finished'} {total > 0 && <span className="text-muted">· {total} new question{total === 1 ? '' : 's'}{auto > 0 ? `, ${auto} approved automatically` : ', saved as drafts'}</span>}</div>
          <ul className="qb-list">
            {rows.map(r => <li key={r.name}><b>{icon[r.state]}</b> {r.name}: {r.state === 'done' ? `${r.inserted} new${r.auto ? ` (${r.auto} approved)` : ''}` : r.state}{r.note ? <span className="text-muted"> — {r.note}</span> : null}</li>)}
          </ul>
        </div>
      )}
    </div>
  );
}
