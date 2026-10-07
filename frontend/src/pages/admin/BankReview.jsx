import { useState, useEffect, useRef } from 'react';
import toast from 'react-hot-toast';
import { bankAPI } from '../../api';
import MathText from '../../components/MathText';
import { apiError, STATUS_LABEL, STATUS_BADGE, LETTERS, bareOption, isTyping, FLAG_REASON } from './bankUtil';

// Review queue: one question at a time. The answer key is shown here and nowhere else; this screen
// is admin-only (AdminRoute in routes.jsx; the endpoint also refuses anyone who is not an admin).
//
// No optimistic UI: a question leaves the queue only after the server has answered 200.

const LIMIT = 50;
const ARM_MS = 600;   // a question that has just appeared cannot be approved for this long: a held key or a double tap must not reach the next one
const STATUS_WORD = { draft: 'drafts', suspended: 'suspended', rejected: 'rejected', approved: 'approved' };
const optionsOf = (row) => { let o = row.options; if (typeof o === 'string') { try { o = JSON.parse(o); } catch { o = []; } } return Array.isArray(o) ? o : []; };

// The question, its options with the key marked, and the worked solution. Used by the review card and by flags.
export function QuestionView({ row, metaOnly }) {
  const opts = optionsOf(row);
  return (
    <div>
      <div className="qb-meta">
        <span className={`badge ${STATUS_BADGE[row.review_status] || 'badge-gray'}`}>{STATUS_LABEL[row.review_status] || row.review_status}</span>
        <span className="badge badge-gray">Class {row.class_level}</span>
        <span className="badge badge-gray">{row.section_name}</span>
        {row.topic && <span className="badge badge-gray"><MathText>{row.topic}</MathText></span>}
        {row.variant && row.variant !== 'level1' && <span className="badge badge-gray">{row.variant}</span>}
        {row.verifier_ok
          ? <span className="badge badge-green" title="A second, independent AI solved it cold and got the same answer">✓ Second AI agreed</span>
          : <span className="badge badge-gold" title="Never cross-checked, or edited after it was checked">Not cross-checked</span>}
        {row.flag_count > 0 && <span className="badge badge-red">{row.flag_count} open flag{row.flag_count === 1 ? '' : 's'}</span>}
        {row.source_model && <span className="badge badge-gray">{row.source_model}</span>}
      </div>
      {!metaOnly && <div className="qb-q"><MathText>{row.question}</MathText></div>}
      {!metaOnly && <div className="qb-opts">
        {opts.map((o, i) => {
          const key = LETTERS[i] === row.correct;
          return (
            <div key={i} className={`qb-opt ${key ? 'key' : ''}`}>
              <span className="qb-opt-l">{LETTERS[i]}</span>
              <span className="qb-opt-t"><MathText>{bareOption(o, i)}</MathText></span>
              {key && <span className="qb-keytag">KEY</span>}
            </div>
          );
        })}
      </div>}
      {!metaOnly && row.solution && <div className="qb-sol"><span className="qb-sol-h">Solution</span><MathText steps>{row.solution}</MathText></div>}
      {row.review_status === 'rejected' && row.reject_reason && <div className="qb-note bad mt-12"><b>Rejected:</b> {row.reject_reason}</div>}
    </div>
  );
}

export default function BankReview({ series, cls, sections, section, setSection, initialStatus, onChanged, onBusy, goFlags }) {
  const [status, setStatus] = useState(initialStatus || 'draft');
  const [reloadN, setReloadN] = useState(0);
  const key = `${series.id}|${cls}|${section}|${status}|${reloadN}`;
  const [res, setRes] = useState({ key: null });
  const [applied, setApplied] = useState(null);
  const [queue, setQueue] = useState([]);
  const [total, setTotal] = useState(0);
  const [mode, setMode] = useState('view');     // view | reject | edit
  const [reason, setReason] = useState('');
  const [form, setForm] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);         // { message, reason }
  const busyRef = useRef(false);
  const [skipped, setSkipped] = useState(() => new Set());   // ids skipped this session; they sit at the back of the queue
  const keyRef = useRef(key);
  useEffect(() => { keyRef.current = key; }, [key]);
  const [fetching, setFetching] = useState(false);  // fetching more rows into the queue
  const [moreErr, setMoreErr] = useState('');
  const [armedId, setArmedId] = useState(null);     // the head row that has been on screen long enough to be approved
  const [headId, setHeadId] = useState(null);
  const [armEpoch, setArmEpoch] = useState(0);
  const aHeld = useRef(false);                  // an A key is physically down (set even for presses the screen ignored)
  const aUpAt = useRef(0);                      // when A last came up

  useEffect(() => {
    let dead = false;
    bankAPI.list({ series_id: series.id, class_level: cls, ...(section ? { section_name: section } : {}), review_status: status, page: 1, limit: LIMIT })
      .then(({ data }) => { if (!dead) setRes({ key, rows: data.questions || [], total: data.total || 0 }); })
      .catch(e => { if (!dead) setRes({ key, error: apiError(e).message }); });
    return () => { dead = true; };
  }, [key, series.id, cls, section, status]);

  const loading = res.key !== key || fetching;
  // A new answer from the server replaces the local queue (adjusting state while rendering, not in an effect).
  if (!loading && applied !== res) { setApplied(res); setQueue(res.rows || []); setTotal(res.total || 0); setSkipped(new Set()); setMoreErr(''); setMode('view'); setReason(''); setForm(null); setErr(null); }

  const row = loading ? null : (queue[0] || null);
  const reload = () => { setApplied(null); setReloadN(n => n + 1); };
  const locked = busy || loading;
  // A different head row starts from a clean slate: no half-typed reason or edit carries over to it.
  if ((row ? row.id : null) !== headId) { setHeadId(row ? row.id : null); setArmedId(null); setMode('view'); setReason(''); setForm(null); }
  const armed = !!row && armedId === row.id;
  const headKey = row ? row.id : null;
  useEffect(() => {
    if (headKey === null) return undefined;
    // A row that rendered in a background tab is not armed: coming back restarts the clock (effect below).
    const t = setTimeout(() => { if (document.visibilityState === 'visible') setArmedId(headKey); }, ARM_MS);
    return () => clearTimeout(t);
  }, [headKey, armEpoch]);
  useEffect(() => {
    const rearm = () => { if (document.visibilityState === 'visible') { setArmedId(null); setArmEpoch(n => n + 1); } };
    const drop = () => { aHeld.current = false; };
    const up = (ev) => { if (ev.key && ev.key.toLowerCase() === 'a') { aHeld.current = false; aUpAt.current = Date.now(); } };
    window.addEventListener('focus', rearm); document.addEventListener('visibilitychange', rearm);
    window.addEventListener('blur', drop); window.addEventListener('keyup', up);
    return () => { window.removeEventListener('focus', rearm); document.removeEventListener('visibilitychange', rearm); window.removeEventListener('blur', drop); window.removeEventListener('keyup', up); };
  }, []);
  useEffect(() => { if (onBusy) onBusy(locked); }, [locked, onBusy]);
  useEffect(() => () => { if (onBusy) onBusy(false); }, [onBusy]);

  // Skipped rows sit at the back, so when only skipped rows remain but the server has more, fetch the next rows:
  // every loaded row is still on the server in the same order, so the unseen ones start at offset rows.length.
  const fetchMore = async (rows, tot, skp) => {
    if (tot <= rows.length || !rows.every(x => skp.has(x.id))) return;
    const k = rows.length;
    const lim = k === 0 ? LIMIT : [...Array(LIMIT)].map((_, i) => LIMIT - i).find(l => k % l === 0);
    const at = keyRef.current;
    setFetching(true); setMoreErr('');
    try {
      const { data } = await bankAPI.list({ series_id: series.id, class_level: cls, ...(section ? { section_name: section } : {}), review_status: status, page: k / lim + 1, limit: lim });
      if (keyRef.current !== at) return;
      const have = new Set(rows.map(x => x.id));
      const fresh = (data.questions || []).filter(x => !have.has(x.id));
      setQueue([...fresh, ...rows]); setTotal(data.total || tot);
      if (!fresh.length && (data.total || 0) > rows.length) setMoreErr('The next questions did not load. Press Reload.');
    } catch (e) { if (keyRef.current === at) setMoreErr(apiError(e).message); }
    finally { setFetching(false); }
  };

  // The acted-on question leaves the queue; the count follows it.
  const removeHead = (id) => {
    const rest = queue.filter(q => q.id !== id);
    setQueue(q => q.filter(x => x.id !== id)); setTotal(t => Math.max(0, t - 1)); setMode('view'); setReason(''); setForm(null); setErr(null);
    const skp = new Set(skipped); skp.delete(id); setSkipped(skp);
    onChanged();
    fetchMore(rest, total - 1, skp);
  };

  const run = async (fn) => {
    if (busyRef.current || loading || !row) return null;
    busyRef.current = true; setBusy(true); setErr(null);
    try { return await fn(); }
    catch (e) {
      const er = apiError(e);
      const message = er.reason === 'open_flags' ? 'This question was suspended because of student reports. Resolve its open flags first, then approve it.' : er.message;
      setErr({ message, reason: er.reason, status: er.status }); return null;
    }
    finally { busyRef.current = false; setBusy(false); }
  };

  const approve = async () => {
    if (!row || !armed || loading || busyRef.current || row.review_status === 'approved' || row.review_status === 'rejected') return;
    const r = await run(() => bankAPI.update(row.id, { review_status: 'approved' }));
    if (r) { toast.success('Approved. It can now appear in student papers.', { id: 'bank-act' }); removeHead(row.id); }
  };
  const reject = async () => {
    const why = reason.trim();
    if (!row || !why) return;
    const r = await run(() => bankAPI.update(row.id, { review_status: 'rejected', reject_reason: why }));
    if (r) { toast.success('Rejected. It will never be served.', { id: 'bank-act' }); removeHead(row.id); }
  };
  const skip = () => {
    if (queue.length < 2 || locked || !row) return;
    const skp = new Set(skipped).add(row.id); setSkipped(skp);
    const next = [...queue.slice(1), queue[0]];
    setQueue(next); setMode('view'); setReason(''); setErr(null);
    fetchMore(next, total, skp);
  };
  const toView = () => { setMode('view'); setReason(''); setForm(null); setErr(null); };
  const openReject = () => { if (!row || locked || row.review_status === 'rejected') return; setReason(''); setMode('reject'); setErr(null); };

  const startEdit = () => {
    if (!row || locked) return;
    setForm({ question: row.question, options: optionsOf(row).map(bareOption), correct: row.correct, solution: row.solution || '', topic: row.topic || '' });
    setMode('edit'); setErr(null);
  };
  const changed = () => {
    if (!form || !row) return {};
    const was = optionsOf(row).map(bareOption), p = {};
    if (form.question !== row.question) p.question = form.question;
    if (form.options.some((o, i) => o !== was[i])) p.options = form.options.map((o, i) => `${LETTERS[i]}) ${o.trim()}`);
    if (form.correct !== row.correct) p.correct = form.correct;
    if (form.solution !== (row.solution || '')) p.solution = form.solution;
    if (form.topic !== (row.topic || '')) p.topic = form.topic;
    return p;
  };
  const save = async (andApprove) => {
    const patch = changed();
    if (!row || (!Object.keys(patch).length)) return;
    const wasLive = row.review_status === 'approved';
    const r = await run(() => bankAPI.update(row.id, andApprove ? { ...patch, review_status: 'approved' } : patch));
    if (!r) return;
    const q = r.data.question;
    const topicOnly = Object.keys(patch).every(k => k === 'topic');
    toast.success(andApprove ? 'Saved and approved. It can now appear in student papers.' : wasLive ? 'Saved. It was live, so it is back in Draft: students no longer get it until you approve it again.' : topicOnly ? 'Saved. Only the topic changed, but any edit clears the second-AI tick.' : 'Saved. The second-AI tick is cleared because the text changed.', { id: 'bank-act' });
    if (q.review_status !== status) removeHead(row.id);
    else { setQueue(qs => qs.map(x => (x.id === q.id ? q : x))); setMode('view'); setForm(null); onChanged(); }
  };

  // Keyboard: a approve, r reject, e edit, s skip, Esc back. Ignored while typing in a field, while a
  // request or a refresh is in flight, and for auto-repeat (a held key must never approve a second question).
  useEffect(() => {
    const h = (ev) => {
      if (ev.ctrlKey || ev.metaKey || ev.altKey) return;
      const k = (ev.key || '').toLowerCase();
      // Some remote-desktop and remap tools send down/up pairs with repeat=false, so also treat a press that
      // follows a release by under 150 ms, or a press while A is already down, as a repeat. Bookkeeping runs
      // for every A press, including ones the screen ignores, so a key pressed before the row was armed
      // can never approve it.
      let fresh = true;
      if (k === 'a') { fresh = !ev.repeat && !aHeld.current && Date.now() - aUpAt.current >= 150; aHeld.current = true; }
      if (ev.key === 'Escape' && mode !== 'view') { toView(); return; }
      if (ev.repeat || isTyping(ev.target) || mode !== 'view' || busy || loading || !row) return;
      if (k === 'a') { ev.preventDefault(); if (fresh) approve(); }
      else if (k === 'r') { ev.preventDefault(); openReject(); }
      else if (k === 'e') { ev.preventDefault(); startEdit(); }
      else if (k === 's') { ev.preventDefault(); skip(); }
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  });

  const where = `Class ${cls} · ${section || 'all sections'}`;
  const patch = changed();
  const nothingChanged = Object.keys(patch).length === 0;

  return (
    <div>
      <div className="qb-pickers">
        <div>
          <label className="label" htmlFor="qb-r-sec">Section</label>
          <select id="qb-r-sec" className="input select" disabled={locked} value={section} onChange={e => setSection(e.target.value)}>
            <option value="">All sections</option>
            {sections.map(s => <option key={s} value={s}>{s}</option>)}
          </select>
        </div>
        <div>
          <label className="label" htmlFor="qb-r-status">Show</label>
          <select id="qb-r-status" className="input select" disabled={locked} value={status} onChange={e => setStatus(e.target.value)}>
            <option value="draft">Drafts to review</option>
            <option value="suspended">Suspended (flagged)</option>
            <option value="rejected">Rejected</option>
            <option value="approved">Approved (live)</option>
          </select>
        </div>
      </div>

      <div className="qb-bar-top">
        <div className="qb-counter" aria-live="polite">
          {loading ? 'Loading…' : status === 'draft' || status === 'suspended' ? `${total} ${STATUS_WORD[status]} left in ${where}` : `${total} ${STATUS_WORD[status]} in ${where}`}
        </div>
        <button className="btn btn-secondary btn-sm" onClick={reload} disabled={locked}>Reload</button>
      </div>

      {loading && <div className="loading-center"><div className="spinner" /></div>}
      {!loading && (res.error || moreErr) && (
        <div className="qb-note bad" role="alert">{res.error || moreErr} <button className="btn btn-secondary btn-sm" style={{ marginLeft: 8 }} onClick={reload}>Retry</button></div>
      )}

      {!loading && !res.error && !moreErr && !row && (
        <div className="qb-empty"><b>{status === 'draft' ? `No drafts left in ${where}.` : `Nothing ${STATUS_WORD[status]} in ${where}.`}</b>{status === 'draft' ? 'Build more drafts, or check Coverage to see what is still short.' : 'Try another filter.'}</div>
      )}

      {!loading && row && (
        <div className="card qb-card">
          <QuestionView row={row} metaOnly={mode === 'edit'} />

          {err && (
            <div className="qb-note bad mt-12" role="alert">
              {err.message}
              {err.reason === 'open_flags' && <> <button className="btn btn-secondary btn-sm" style={{ marginLeft: 8 }} onClick={goFlags}>Open flags</button></>}
              {err.status === 404 && <> <button className="btn btn-secondary btn-sm" style={{ marginLeft: 8 }} onClick={reload}>Reload list</button></>}
            </div>
          )}

          {mode === 'view' && (
            <>
              <div className="qb-acts">
                {row.review_status !== 'approved' && row.review_status !== 'rejected' && <button className="btn btn-primary qb-approve" disabled={busy || !armed} onClick={approve}>{busy ? 'Saving…' : 'Approve'}<kbd>A</kbd></button>}
                {row.review_status !== 'rejected' && <button className="btn btn-danger" disabled={busy} onClick={openReject}>Reject<kbd>R</kbd></button>}
                <button className="btn btn-secondary" disabled={busy} onClick={startEdit}>Edit<kbd>E</kbd></button>
                <button className="btn btn-ghost" disabled={busy || queue.length < 2} onClick={skip}>Skip<kbd>S</kbd></button>
              </div>
              <div className="qb-hint mt-8">
                {row.review_status === 'approved' ? 'This question is live. Rejecting takes it out of papers; editing pulls it back to Draft.' : row.review_status === 'rejected' ? 'Rejected, with the reason above. It stays out of papers. To bring it back, use Edit, then Save and approve.' : 'Approve makes this question eligible for student papers. Reject keeps it out for good, with your reason on file.'}
              </div>
            </>
          )}

          {mode === 'reject' && (
            <div className="qb-reject">
              <label className="label" htmlFor="qb-reason">Why is it being rejected? (required, kept on file)</label>
              <textarea id="qb-reason" className="input" autoFocus maxLength={255} value={reason} onChange={e => setReason(e.target.value)} onKeyDown={e => { if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') reject(); }} placeholder="e.g. Key is wrong: 12 + 30 = 42, not 40" />
              <div className="qb-reject-row">
                <button className="btn qb-btn-bad" disabled={busy || !reason.trim()} onClick={reject}>{busy ? 'Saving…' : 'Reject this question'}</button>
                <button className="btn btn-secondary" disabled={busy} onClick={toView}>Cancel</button>
              </div>
            </div>
          )}

          {mode === 'edit' && form && (
            <div className="mt-16">
              <div className={`qb-note ${row.review_status === 'approved' ? 'warn' : 'info'} mb-16`}>
                {row.review_status === 'approved'
                  ? <><b>This question is live.</b> Saving an edit pulls it back to Draft: students stop getting it until you approve it again.</>
                  : <>Saving keeps it as <b>{STATUS_LABEL[row.review_status].toLowerCase()}</b>. Any edit clears the second-AI tick, because what is stored is no longer what was checked.</>}
              </div>
              <div className="form-group">
                <label className="label" htmlFor="qb-e-q">Question</label>
                <textarea id="qb-e-q" className="input" rows={4} maxLength={1500} value={form.question} onChange={e => setForm(f => ({ ...f, question: e.target.value }))} />
              </div>
              <div className="label">Options (tap the letter to mark the correct one)</div>
              {form.options.map((o, i) => (
                <div className="qb-edit-opt" key={i}>
                  <button type="button" className={`qb-opt-l ${form.correct === LETTERS[i] ? 'on' : ''}`} aria-pressed={form.correct === LETTERS[i]} aria-label={`Option ${LETTERS[i]}: mark as correct`} onClick={() => setForm(f => ({ ...f, correct: LETTERS[i] }))}>{LETTERS[i]}</button>
                  <input className="input" aria-label={`Option ${LETTERS[i]}`} maxLength={190} value={o} onChange={e => setForm(f => ({ ...f, options: f.options.map((x, j) => (j === i ? e.target.value : x)) }))} />
                </div>
              ))}
              <div className="form-group mt-12">
                <label className="label" htmlFor="qb-e-s">Solution</label>
                <textarea id="qb-e-s" className="input" rows={4} maxLength={4000} value={form.solution} onChange={e => setForm(f => ({ ...f, solution: e.target.value }))} />
              </div>
              <div className="form-group">
                <label className="label" htmlFor="qb-e-t">Topic</label>
                <input id="qb-e-t" className="input" maxLength={120} value={form.topic} onChange={e => setForm(f => ({ ...f, topic: e.target.value }))} />
              </div>
              <div className="qb-reject-row">
                <button className="btn btn-primary" disabled={busy || nothingChanged} onClick={() => save(false)}>{busy ? 'Saving…' : row.review_status === 'approved' ? 'Save and pull back to Draft' : 'Save changes'}</button>
                {row.review_status !== 'approved' && <button className="btn btn-secondary" disabled={busy || nothingChanged} onClick={() => save(true)}>Save and approve</button>}
                <button className="btn btn-ghost" disabled={busy} onClick={toView}>Cancel</button>
              </div>
              <div className="qb-hint mt-8">Only the question, options, key, solution and topic can be edited. The server re-checks the edit like a fresh draft and refuses it if it is malformed or duplicates another question.</div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// ── FLAGS ────────────────────────────────────────────────────────────────────
const FLAG_LIMIT = 20;

export function BankFlags({ onChanged, goReview }) {
  const [page, setPage] = useState(1);
  const [reloadN, setReloadN] = useState(0);
  const key = `${page}|${reloadN}`;
  const [res, setRes] = useState({ key: null });
  const [busyId, setBusyId] = useState(null);

  useEffect(() => {
    let dead = false;
    bankAPI.flags({ status: 'open', page, limit: FLAG_LIMIT })
      .then(({ data }) => { if (!dead) setRes({ key, flags: data.flags || [], total: data.total || 0 }); })
      .catch(e => { if (!dead) setRes({ key, error: apiError(e).message }); });
    return () => { dead = true; };
  }, [key, page]);
  const loading = res.key !== key;
  const reload = () => setReloadN(n => n + 1);
  // Resolving the last flag on the last page leaves that page empty: step back to the one before it.
  if (!loading && res.flags && res.flags.length === 0 && page > 1) setPage(p => p - 1);

  const resolve = async (flag, status, was) => {
    if (busyId !== null) return;
    setBusyId(flag.id);
    try {
      await bankAPI.resolveFlag(flag.id, status);
      toast.success(status === 'upheld' ? (was === 'approved' ? 'Flag upheld. The question is suspended and out of papers.' : `Flag upheld. The question was already ${(STATUS_LABEL[was] || 'not live').toLowerCase()}, so its status did not change.`) : 'Flag dismissed. The question is left as it was.', { id: 'bank-act' });
      onChanged(); reload();
    } catch (e) { toast.error(apiError(e).message); }
    finally { setBusyId(null); }
  };

  // One card per question, the reports under it.
  const groups = [];
  if (res.flags) for (const f of res.flags) { let g = groups.find(x => x.id === f.bank_question_id); if (!g) { g = { id: f.bank_question_id, question: f.question, flags: [] }; groups.push(g); } g.flags.push(f); }
  const pages = Math.max(1, Math.ceil((res.total || 0) / FLAG_LIMIT));

  return (
    <div>
      <div className="qb-note info mb-16">A live question is <b>suspended automatically</b> once 2 different students who answered it report it (server setting, default 2). Upholding a flag suspends it at once. A suspended question can be approved again only after every open flag on it is resolved.</div>
      <div className="qb-bar-top">
        <div className="qb-counter" aria-live="polite">{loading ? 'Loading…' : `${res.total || 0} open flag${res.total === 1 ? '' : 's'}`}</div>
        <button className="btn btn-secondary btn-sm" onClick={reload} disabled={busyId !== null}>Reload</button>
      </div>

      {loading && <div className="loading-center"><div className="spinner" /></div>}
      {!loading && res.error && <div className="qb-note bad" role="alert">{res.error} <button className="btn btn-secondary btn-sm" style={{ marginLeft: 8 }} onClick={reload}>Retry</button></div>}
      {!loading && !res.error && groups.length === 0 && <div className="qb-empty"><b>No open flags.</b>Nothing is waiting on you.</div>}

      {!loading && groups.map(g => (
        <div key={g.id} className="card qb-card mb-16">
          {g.question ? <QuestionView row={g.question} /> : <div className="qb-note warn">This question no longer exists in the bank.</div>}
          <div className="bold mt-16 mb-8">{g.flags.length} open report{g.flags.length === 1 ? '' : 's'} on this page</div>
          {g.flags.map(f => (
            <div className="qb-flag" key={f.id}>
              <div className="qb-flag-top"><b>{FLAG_REASON[f.reason] || f.reason}</b><span className="text-muted text-xs">{new Date(f.created_at).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}</span></div>
              {f.note && <div className="qb-flag-note">"{f.note}"</div>}
              <div className="qb-flag-acts">
                <button className="btn qb-btn-bad" disabled={busyId !== null} onClick={() => resolve(f, 'upheld', g.question && g.question.review_status)}>{busyId === f.id ? 'Saving…' : 'Uphold: suspend the question'}</button>
                <button className="btn btn-secondary" disabled={busyId !== null} onClick={() => resolve(f, 'dismissed')}>Dismiss: report is wrong</button>
              </div>
            </div>
          ))}
          {g.question && g.question.review_status === 'suspended' && (
            <div className="qb-note warn mt-12">Suspended. Once its open flags are resolved you can bring it back from Review, under "Suspended".{' '}
              <button className="btn btn-secondary btn-sm" style={{ marginLeft: 8 }} onClick={() => goReview(g.question.class_level, g.question.section_name)}>Open in Review</button>
            </div>
          )}
        </div>
      ))}

      {!loading && pages > 1 && (
        <div className="qb-pager">
          <button className="btn btn-secondary btn-sm" disabled={page <= 1} onClick={() => setPage(p => p - 1)}>← Prev</button>
          <span>Page {page} of {pages}</span>
          <button className="btn btn-secondary btn-sm" disabled={page >= pages} onClick={() => setPage(p => p + 1)}>Next →</button>
        </div>
      )}
    </div>
  );
}
