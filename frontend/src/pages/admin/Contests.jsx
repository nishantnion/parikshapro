import { useState, useEffect, useRef } from 'react';
import { adminAPI } from '../../api';
import toast from 'react-hot-toast';

// ── CONTESTS ADMIN ────────────────────────────────────────────────────────────
// List: GET /admin/contests. Create: POST /admin/contests (sets the entry fee once). Edit: PUT /admin/contests/:id, which only
// accepts title, exam, start time, duration, status and max participants. The fee, the generated exam and results_published are
// not editable (the fee is money for people already enrolled; the other two are set by the contest flow itself).
const LIMIT = 20;
// Deliberately NOT the catalogue: contests are switched off (contests_enabled) and this admin form creates them for the
// original eight exams only. Widen the <select> below when contests return.
const EXAMS = ['jee', 'neet', 'upsc', 'ibps', 'ssc', 'gate', 'nda', 'rrb'];
const STATUSES = [['upcoming', 'Upcoming'], ['registration_open', 'Registration open'], ['live', 'Live'], ['completed', 'Completed'], ['cancelled', 'Cancelled']];
const STATUS_BADGE = { upcoming: 'badge-blue', registration_open: 'badge-gold', live: 'badge-green', completed: 'badge-gray', cancelled: 'badge-red' };
const BLANK = { title: '', exam_category_id: 'jee', scheduled_at: '', duration_minutes: 60, enrollment_fee: 11, status: 'upcoming', max_participants: 10000 };
const pad = (n) => String(n).padStart(2, '0');
// ISO from the server -> the "YYYY-MM-DDTHH:mm" a datetime-local input wants, in the admin's own time zone.
const toLocalInput = (iso) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? '' : `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const when = (iso) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? 'No date' : d.toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }); };
const errMsg = (e) => e.response?.data?.error || (e.response ? 'Something went wrong' : 'Could not reach the server. Check your connection.');

export default function AdminContests() {
  const [editing, setEditing] = useState(null);   // null | 'new' | the contest being edited
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState(BLANK);
  const [page, setPage] = useState(1);
  const [nonce, setNonce] = useState(0);          // bumped after a save and by "Try again"
  const [res, setRes] = useState({ key: null, contests: [], total: 0, error: '' });
  const formRef = useRef(null);
  const set = (k, v) => setForm(f => ({ ...f, [k]: v }));
  const key = `${page}|${nonce}`;

  useEffect(() => {
    let live = true;
    adminAPI.contests({ page, limit: LIMIT })
      .then(r => { if (live) setRes({ key, contests: Array.isArray(r.data.contests) ? r.data.contests : [], total: Number(r.data.total) || 0, error: '' }); })
      .catch(e => { if (live) setRes(old => ({ ...old, key, error: errMsg(e) })); });
    return () => { live = false; };
  }, [key, page]);
  const loading = res.key !== key;
  const pages = Math.max(1, Math.ceil(res.total / LIMIT));

  const openNew = () => { setForm(BLANK); setEditing('new'); setTimeout(() => formRef.current?.scrollIntoView({ block: 'start', behavior: 'smooth' }), 0); };
  const openEdit = (c) => {
    setForm({ title: c.title || '', exam_category_id: c.exam_category_id || 'jee', scheduled_at: toLocalInput(c.scheduled_at), duration_minutes: c.duration_minutes ?? 60, status: c.status || 'upcoming', max_participants: c.max_participants ?? 10000, enrollment_fee: c.enrollment_fee ?? 0 });
    setEditing(c);
    setTimeout(() => formRef.current?.scrollIntoView({ block: 'start', behavior: 'smooth' }), 0);
  };
  const close = () => { if (!busy) setEditing(null); };

  const save = async () => {
    if (busy) return;
    const isNew = editing === 'new';
    const title = form.title.trim(), mins = Number(form.duration_minutes), max = Number(form.max_participants), fee = Number(form.enrollment_fee);
    if (!title) return toast.error('Enter a title');
    if (!form.scheduled_at || Number.isNaN(new Date(form.scheduled_at).getTime())) return toast.error('Pick a start date and time');
    if (!Number.isInteger(mins) || mins < 1 || mins > 600) return toast.error('Duration must be a whole number from 1 to 600 minutes');
    if (isNew && (!Number.isInteger(fee) || fee < 0 || fee > 100000)) return toast.error('Entry fee must be a whole number of rupees, 0 or more');
    if (!isNew && (!Number.isInteger(max) || max < 1 || max > 1000000)) return toast.error('Max participants must be a whole number from 1 to 1,000,000');
    const scheduled_at = new Date(form.scheduled_at).toISOString();
    setBusy(true);
    try {
      if (isNew) await adminAPI.createContest({ title, exam_category_id: form.exam_category_id, scheduled_at, duration_minutes: mins, enrollment_fee: fee });
      else {
        // Only what the admin changed: the list may be stale (the minute cron moves a contest from registration_open to live), so a
        // full-form save would put an old status or a minute-rounded start time back.
        const was = editing, body = {};
        if (title !== was.title) body.title = title;
        if (form.exam_category_id !== was.exam_category_id) body.exam_category_id = form.exam_category_id;
        if (new Date(was.scheduled_at).toISOString().slice(0, 16) !== scheduled_at.slice(0, 16)) body.scheduled_at = scheduled_at;
        if (mins !== was.duration_minutes) body.duration_minutes = mins;
        if (form.status !== was.status) body.status = form.status;
        if (max !== was.max_participants) body.max_participants = max;
        if (!Object.keys(body).length) { toast('No changes'); setEditing(null); return; }
        await adminAPI.updateContest(editing.id, body);
      }
      toast.success(isNew ? 'Contest created' : 'Contest updated');
      setEditing(null); setPage(1); setNonce(n => n + 1);
    } catch (err) { toast.error(errMsg(err)); }
    finally { setBusy(false); }
  };

  const isNew = editing === 'new';
  // An existing contest may belong to an exam outside the create list; keep its value selectable so saving does not change it.
  const examOpts = EXAMS.includes(form.exam_category_id) ? EXAMS : [form.exam_category_id, ...EXAMS];

  return (
    <div>
      <div className="flex-between mb-16" style={{ flexWrap: 'wrap', gap: 12 }}>
        <div className="text-muted text-sm">Contests are seeded automatically. Status also updates by itself every minute.</div>
        <button className="btn btn-primary btn-sm" onClick={openNew}>+ New contest</button>
      </div>

      {editing && (
        <div className="card mb-16" ref={formRef}>
          <div className="bold mb-16">{isNew ? 'Create contest' : 'Edit contest'}</div>
          <div className="form-group"><label className="label" htmlFor="ct-title">Title</label><input id="ct-title" className="input" placeholder="JEE Sunday Grand Contest" maxLength={200} value={form.title} onChange={e => set('title', e.target.value)} /></div>
          <div className="grid-2">
            <div className="form-group">
              <label className="label" htmlFor="ct-exam">Exam</label>
              <select id="ct-exam" className="input select" value={form.exam_category_id} onChange={e => set('exam_category_id', e.target.value)}>
                {examOpts.map(e => <option key={e} value={e}>{e.toUpperCase()}</option>)}
              </select>
            </div>
            <div className="form-group"><label className="label" htmlFor="ct-when">Starts at</label><input id="ct-when" className="input" type="datetime-local" value={form.scheduled_at} onChange={e => set('scheduled_at', e.target.value)} /></div>
            <div className="form-group"><label className="label" htmlFor="ct-mins">Duration (mins)</label><input id="ct-mins" className="input" type="number" min={1} max={600} value={form.duration_minutes} onChange={e => set('duration_minutes', e.target.value)} /></div>
            {isNew ? (
              <div className="form-group"><label className="label" htmlFor="ct-fee">Entry fee (₹)</label><input id="ct-fee" className="input" type="number" min={0} value={form.enrollment_fee} onChange={e => set('enrollment_fee', e.target.value)} /><div className="text-muted text-xs mt-4">Set once. It cannot be changed after creation.</div></div>
            ) : (
              <>
                <div className="form-group">
                  <label className="label" htmlFor="ct-status">Status</label>
                  <select id="ct-status" className="input select" value={form.status} onChange={e => set('status', e.target.value)}>
                    {STATUSES.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
                  </select>
                </div>
                <div className="form-group"><label className="label" htmlFor="ct-max">Max participants</label><input id="ct-max" className="input" type="number" min={1} value={form.max_participants} onChange={e => set('max_participants', e.target.value)} /></div>
                <div className="form-group"><label className="label">Entry fee</label><div className="text-sm">₹{form.enrollment_fee} <span className="text-muted">(not editable)</span></div></div>
              </>
            )}
          </div>
          <div className="flex gap-8">
            <button className="btn btn-primary" onClick={save} disabled={busy}>{busy ? 'Saving…' : isNew ? 'Create' : 'Save changes'}</button>
            <button className="btn btn-secondary" onClick={close} disabled={busy}>Cancel</button>
          </div>
        </div>
      )}

      {res.error && !loading ? (
        <div className="card" role="alert"><div className="bold mb-4">Contests unavailable</div><div className="text-muted text-sm">{res.error}</div><button className="btn btn-secondary btn-sm mt-12" onClick={() => setNonce(n => n + 1)}>Try again</button></div>
      ) : loading && !res.contests.length ? (
        <div className="loading-center" style={{ minHeight: 120 }}><div className="spinner" /></div>
      ) : !res.contests.length ? (
        <div className="card text-muted text-sm" role="status">No contests yet. Use &ldquo;New contest&rdquo; to add one.</div>
      ) : (
        <div className="card" aria-busy={loading} style={loading ? { opacity: 0.6 } : undefined}>
          <div className="text-muted text-sm mb-12">{res.total} {res.total === 1 ? 'contest' : 'contests'}</div>
          <ul className="ct-list">
            {res.contests.map(c => (
              <li key={c.id} className="ct-row">
                <div className="ct-when text-xs text-muted">{when(c.scheduled_at)}</div>
                <div className="ct-what">
                  <div className="bold text-sm">{c.title}</div>
                  <div className="text-xs text-muted">{(c.exam_category_id || '').toUpperCase()} · {c.duration_minutes} min · ₹{c.enrollment_fee} entry · {c.participant_count ?? 0}/{c.max_participants} joined</div>
                </div>
                <div className="ct-act"><span className={`badge ${STATUS_BADGE[c.status] || 'badge-gray'}`}>{(STATUSES.find(s => s[0] === c.status) || [0, c.status])[1]}</span><button className="btn btn-secondary btn-sm" onClick={() => openEdit(c)} aria-label={`Edit ${c.title}`}>Edit</button></div>
              </li>
            ))}
          </ul>
          <div className="flex gap-8 mt-16" style={{ alignItems: 'center' }}>
            <button className="btn btn-secondary btn-sm" onClick={() => setPage(p => Math.max(1, p - 1))} disabled={page === 1 || loading}>← Prev</button>
            <span className="text-muted text-sm">Page {page} of {pages}</span>
            <button className="btn btn-secondary btn-sm" onClick={() => setPage(p => p + 1)} disabled={page >= pages || loading}>Next →</button>
          </div>
        </div>
      )}
    </div>
  );
}
