import { useState, useEffect } from 'react';
import { bankAPI } from '../../api';
import { apiError, buildErrorText, TOPIC_RE, TOPIC_HELP, DEFAULT_MAX_COUNT, CHUNK, plannedCalls } from './bankUtil';

// Build panel: ask the server for DRAFTS, then follow the job until it ends. Nothing here can make
// a question visible to a student; approval is a separate human act in the Review tab.
// The job lives in server memory and the server reports nothing until it finishes, so the progress
// shown is honest: a running clock, never a made-up percentage.

const SESSION_KEY = 'pp_bank_job';   // { id, planned, started, label }: so a refresh does not lose a running build
const readSaved = () => { try { return JSON.parse(sessionStorage.getItem(SESSION_KEY) || 'null'); } catch { return null; } };
const save = (v) => { try { v ? sessionStorage.setItem(SESSION_KEY, JSON.stringify(v)) : sessionStorage.removeItem(SESSION_KEY); } catch { /* private mode: the build still runs */ } };

const REJECT_LABEL = {
  structural: 'Badly formed (options, length, LaTeX, mentions a figure)',
  self_check: "The model's own re-solve disagreed with its key",
  duplicate: 'Already in the bank, or repeated in the batch',
  verifier: 'The second AI answered differently from the key',
};

export default function BankBuild({ series, variant, cls, sections, sectionsError, section, setSection, onBuilt, onReview, hidden }) {
  const [saved] = useState(readSaved);
  const [topic, setTopic] = useState('');
  const [count, setCount] = useState('10');
  const [maxCount, setMaxCount] = useState(DEFAULT_MAX_COUNT);
  const [showBypass, setShowBypass] = useState(false);
  const [bypass, setBypass] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [phase, setPhase] = useState(saved ? 'running' : 'idle');   // idle | starting | running | done | failed | lost
  const [err, setErr] = useState(null);
  const [jobId, setJobId] = useState(saved ? saved.id : null);
  const [meta, setMeta] = useState(saved || null);                   // { planned, started, label }
  const [job, setJob] = useState(null);
  const [lostWhy, setLostWhy] = useState('');
  const [pollKey, setPollKey] = useState(0);
  const [now, setNow] = useState(() => Date.now());

  const verify = !(showBypass && bypass);
  const n = Number(count);
  const topicTrim = topic.trim();
  const topicOk = topicTrim.length >= 3 && topicTrim.length <= 120 && TOPIC_RE.test(topicTrim);
  const countOk = Number.isInteger(n) && n >= 1 && n <= maxCount;
  const busy = phase === 'starting' || phase === 'running';
  const canBuild = !!section && topicOk && countOk && !busy;

  // Poll the job. Stops on a final state, a 404 (server restarted) or five failed checks in a row.
  useEffect(() => {
    if (phase !== 'running' || !jobId) return undefined;
    let stop = false, timer, fails = 0;
    const tick = async () => {
      try {
        const { data } = await bankAPI.job(jobId);
        if (stop) return;
        fails = 0;
        if (data.job.status === 'running') { timer = setTimeout(tick, 2500); return; }
        setJob(data.job); setPhase(data.job.status === 'done' ? 'done' : 'failed'); save(null); setJobId(null);
        onBuilt();
      } catch (e) {
        if (stop) return;
        const er = apiError(e);
        if (er.status === 404) { setPhase('lost'); setLostWhy('The server no longer knows this job; it keeps jobs in memory and forgets them when it restarts.'); save(null); setJobId(null); return; }
        if (++fails >= 5) { setPhase('lost'); setLostWhy('Lost contact while checking on the build. It may well still be running on the server.'); return; }
        timer = setTimeout(tick, 4000);
      }
    };
    timer = setTimeout(tick, 1500);
    return () => { stop = true; clearTimeout(timer); };
  }, [phase, jobId, pollKey, onBuilt]);

  useEffect(() => {
    if (phase !== 'running') return undefined;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [phase]);

  const start = async () => {
    if (!canBuild) return;
    setConfirming(false); setErr(null); setJob(null); setPhase('starting');
    const label = `Class ${cls} · ${section} · "${topicTrim}" × ${n}`;
    try {
      const body = { series_id: series.id, class_level: cls, variant, section_name: section, topic: topicTrim, count: n };
      if (!verify) body.allow_unverified = true;
      const { data } = await bankAPI.build(body);
      const m = { id: data.job_id, planned: data.planned_provider_calls, started: Date.now(), label, cls, section };
      save(m); setMeta(m); setNow(Date.now()); setJobId(data.job_id); setPhase('running');
    } catch (e) {
      const er = apiError(e);
      const lim = /count must be 1-(\d+)/.exec(er.message);
      if (lim) setMaxCount(Number(lim[1]));      // the server's real ceiling (OLYMPIAD_BUILD_MAX)
      if (er.reason === 'verifier_unavailable') setShowBypass(true);
      setErr(buildErrorText(er)); setPhase('idle');
    }
  };

  const dismiss = () => { setPhase('idle'); setJob(null); setJobId(null); setMeta(null); setErr(null); save(null); };
  const r = job && job.result;
  const elapsed = meta ? Math.max(0, Math.round((now - meta.started) / 1000)) : 0;

  return (
    <div hidden={hidden}>
      <div className="card mb-16">
        <div className="bold mb-4">Build drafts with AI</div>
        <div className="text-muted text-sm mb-16">One provider writes the questions, then a second independent one solves them cold; any question where the two disagree is dropped. What survives is saved as a <b>draft</b>. Drafts are never shown to students.</div>

        <fieldset disabled={busy} style={{ border: 'none', minWidth: 0 }}>
          <div className="qb-form">
            <div className="form-group wide">
              <label className="label" htmlFor="qb-b-sec">Section (Class {cls})</label>
              <select id="qb-b-sec" className="input select" value={section} onChange={e => setSection(e.target.value)} disabled={!sections.length}>
                <option value="">{sections.length ? 'Choose a section' : sectionsError ? 'Sections unavailable' : 'Loading sections…'}</option>
                {sections.map(s => <option key={s} value={s}>{s}</option>)}
              </select>
              {sectionsError && <div className="error-text">{sectionsError}</div>}
            </div>
            <div className="form-group wide">
              <label className="label" htmlFor="qb-b-topic">Topic</label>
              <input id="qb-b-topic" className={`input ${topic && !topicOk ? 'input-error' : ''}`} value={topic} maxLength={120} placeholder="e.g. Number series with two alternating rules" onChange={e => setTopic(e.target.value)} aria-describedby="qb-b-topic-h" />
              <div id="qb-b-topic-h" className={`qb-hint ${topic && !topicOk ? 'text-red' : ''}`}>{TOPIC_HELP}</div>
            </div>
            <div className="form-group">
              <label className="label" htmlFor="qb-b-count">How many questions</label>
              <input id="qb-b-count" className={`input ${count && !countOk ? 'input-error' : ''}`} type="number" inputMode="numeric" min={1} max={maxCount} value={count} onChange={e => setCount(e.target.value)} aria-describedby="qb-b-count-h" />
              <div id="qb-b-count-h" className="qb-hint">Usually 1 to {maxCount} per build. If the server's limit is lower it tells you, and this updates. Asked from the provider in batches of {CHUNK}.</div>
            </div>
            <div className="form-group">
              <label className="label">Provider calls</label>
              <div className="qb-note" style={{ minHeight: 'var(--tap)' }}>{countOk ? <>About <b>{plannedCalls(n, verify)}</b> ({Math.ceil(n / CHUNK)} to write{verify ? `, ${Math.ceil(n / CHUNK)} to check` : ', no checking'}). Counts against today's shared AI budget.</> : 'Enter a valid count.'}</div>
            </div>
          </div>

          {err && <div className="qb-note bad mb-16" role="alert">{err}</div>}
          {showBypass && (
            <div className="qb-note bad mb-16">
              <label className="qb-check">
                <input type="checkbox" checked={bypass} onChange={e => setBypass(e.target.checked)} />
                <span><b>Build WITHOUT the second-AI check (risky).</b> These drafts will not have been cross-checked, so you must verify every answer key yourself before approving. Leave this off unless you accept that.</span>
              </label>
            </div>
          )}
        </fieldset>


        {!confirming && phase !== 'running' && (
          <button className="btn btn-primary btn-full" disabled={!canBuild} onClick={() => setConfirming(true)}>
            {phase === 'starting' ? 'Starting…' : verify ? 'Build drafts' : 'Build unverified drafts'}
          </button>
        )}
        {confirming && (
          <div className="qb-note warn" role="alertdialog" aria-label="Confirm build">
            <div className="mb-8">This will ask the AI for <b>{n}</b> Class {cls} <b>{section}</b> questions on "{topicTrim}" using about <b>{plannedCalls(n, verify)}</b> provider calls and <b>1</b> of the daily builds. {verify ? 'Survivors are saved as drafts.' : 'There is NO second-AI check on this build.'} Nothing goes to students until you approve it.</div>
            <div className="flex gap-8">
              <button className="btn btn-primary" onClick={start}>Start build</button>
              <button className="btn btn-secondary" onClick={() => setConfirming(false)}>Cancel</button>
            </div>
          </div>
        )}
      </div>

      {phase === 'starting' && <div className="card"><div className="qb-run"><div className="spinner" /><div>Sending the request…</div></div></div>}

      {phase === 'running' && meta && (
        <div className="card" aria-live="polite">
          <div className="qb-run">
            <div className="spinner" />
            <div>
              <div className="bold">Building… {elapsed}s</div>
              <div className="text-muted text-sm">{meta.label}</div>
            </div>
          </div>
          <div className="qb-note info mt-12">Planned provider calls: <b>{meta.planned}</b>. Each call can take 30 to 60 seconds, so expect up to a few minutes. The server only reports when the whole build is finished, so there is no percentage. You can leave this tab or refresh; the build keeps running and this page picks it up again.</div>
        </div>
      )}

      {phase === 'lost' && (
        <div className="card">
          <div className="qb-note warn mb-12" role="alert">{lostWhy} Whatever it already saved is in the Review tab.</div>
          <div className="flex gap-8">
            {jobId && <button className="btn btn-primary" onClick={() => { setPhase('running'); setPollKey(k => k + 1); }}>Check again</button>}
            <button className="btn btn-secondary" onClick={() => { onBuilt(); onReview(meta?.cls ?? cls, meta?.section ?? section); }}>Open Review</button>
            <button className="btn btn-ghost" onClick={dismiss}>Dismiss</button>
          </div>
        </div>
      )}

      {(phase === 'done' || phase === 'failed') && job && r && (
        <div className="card" aria-live="polite">
          <div className={`qb-note ${phase === 'failed' ? 'bad' : r.inserted > 0 ? 'good' : 'warn'}`}>
            {phase === 'failed'
              ? <><b>The build crashed on the server.</b> {job.error || ''} What was saved before that is below.</>
              : r.inserted > 0 ? <><b>{r.inserted} new draft{r.inserted === 1 ? '' : 's'} saved.</b> They are not live: review and approve them.</> : <><b>Nothing was added.</b> Every question failed a check or the provider returned errors.</>}
          </div>
          {r.unverified && <div className="qb-note bad mt-12"><b>This build was NOT cross-checked by a second AI.</b> Verify every key yourself.</div>}
          <div className="qb-stats">
            <div className="qb-stat"><b>{r.requested}</b><span>asked for</span></div>
            <div className="qb-stat"><b>{r.generated}</b><span>written by the AI</span></div>
            <div className="qb-stat"><b>{r.inserted}</b><span>saved as drafts</span></div>
            <div className="qb-stat"><b>{r.calls}</b><span>provider calls</span></div>
          </div>
          <div className="bold mb-4">Dropped by the quality checks</div>
          <ul className="qb-list">
            {Object.keys(REJECT_LABEL).map(k => <li key={k}><b>{(r.rejected && r.rejected[k]) || 0}</b> · {REJECT_LABEL[k]}</li>)}
          </ul>
          {r.status_note && <div className="qb-note warn mt-12">{r.status_note}</div>}
          {r.errors && r.errors.length > 0 && (
            <div className="mt-12"><div className="bold">Errors</div><ul className="qb-list">{r.errors.map((x, i) => <li key={i}>{x}</li>)}</ul></div>
          )}
          {r.samples && r.samples.length > 0 && (
            <div className="mt-12"><div className="bold">Why some were dropped (up to 10)</div><ul className="qb-list">{r.samples.map((x, i) => <li key={i}>{x}</li>)}</ul></div>
          )}
          <div className="flex gap-8 mt-16">
            {r.inserted > 0 && <button className="btn btn-primary" onClick={() => onReview(meta?.cls ?? cls, meta?.section ?? section)}>Review the new drafts</button>}
            <button className="btn btn-secondary" onClick={dismiss}>Build another</button>
          </div>
        </div>
      )}
    </div>
  );
}
