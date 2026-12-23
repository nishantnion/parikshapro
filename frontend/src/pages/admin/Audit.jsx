import { useState, useEffect } from 'react';
import { adminAPI } from '../../api';
import { useAuth } from '../../hooks/useAuth';

// Admin > Audit log. Read-only view of GET /admin/audit ({ entries, total, page, limit }), newest first. A plain admin
// sees only their own rows, a superadmin sees everyone's (backend/routes/misc.js). Everything from the server is
// rendered as React text, never as HTML: `changes` and `reason` are only ever strings here.
const LIMIT = 20;
// Every action the backend writes (utils/audit.js callers). An unknown one still shows, as its raw code.
const ACTIONS = {
  'user.role': 'Changed a user role', 'user.plan': 'Changed a user plan', 'user.update': 'Edited a user',
  'contest.create': 'Created a contest', 'contest.update': 'Edited a contest',
  'broadcast.send': 'Sent a broadcast', 'mail.test': 'Test mail', 'forum.moderate': 'Moderated a forum post',
  'mentor.create': 'Added a mentor', 'mentor.update': 'Edited a mentor', 'mentor_request.update': 'Updated a mentor request',
  'bank.build': 'Built bank questions', 'bank.review': 'Reviewed a bank question', 'bank.edit': 'Edited a bank question', 'flag.resolve': 'Resolved a question flag',
};
const TARGETS = {
  user: 'User', contest: 'Contest', forum_post: 'Forum post', broadcast: 'Broadcast', test_mail: 'Test mail', mentor: 'Mentor', mentor_request: 'Mentor request',
  bank_question: 'Bank question', bank_build: 'Bank build', flag: 'Question flag',
};
const FIELDS = {
  plan_type: 'Plan', tests_remaining: 'Tests remaining', is_verified: 'Email verified', role: 'Role', title: 'Title', exam_category_id: 'Exam',
  scheduled_at: 'Starts at', duration_minutes: 'Duration (min)', status: 'Status', max_participants: 'Max participants', enrollment_fee: 'Entry fee',
  prize_description: 'Prize text', is_pinned: 'Pinned', review_status: 'Review status', correct: 'Correct option', verifier_ok: 'Verifier OK',
  question_review_status: 'Question status', series_id: 'Series', class_level: 'Class', variant: 'Variant', section_name: 'Section', count: 'Count',
  verify: 'Verify', topic: 'Topic', type: 'Type', plan: 'Audience plan', title_len: 'Title length', body_len: 'Message length', recipients: 'Recipients',
  is_active: 'Active', exams: 'Exams', languages: 'Languages', admin_note: 'Note', template: 'Template', outcome: 'Outcome',
};
const label = (map, k) => map[k] || String(k).replace(/_/g, ' ');
const when = (iso) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? '' : d.toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }); };
// One stored value as plain text. null = the field was empty.
const val = (v) => (v === null || v === undefined || v === '' ? '(empty)' : typeof v === 'boolean' ? (v ? 'yes' : 'no') : Array.isArray(v) ? (v.length ? v.join(', ') : '(none)') : String(v));
const shortId = (id) => (typeof id === 'string' && id.length > 12 ? `${id.slice(0, 8)}…` : id || '');
const errMsg = (e) => e.response?.data?.error || (e.response ? 'Could not load the audit log.' : 'Could not reach the server. Check your connection.');

export default function AdminAudit() {
  const { user } = useAuth();
  const isSuper = user?.role === 'superadmin';
  const [action, setAction] = useState('');
  const [target, setTarget] = useState('');
  const [page, setPage] = useState(1);
  const [nonce, setNonce] = useState(0);   // bumped by "Try again"
  const key = `${page}|${action}|${target}|${nonce}`;
  const [res, setRes] = useState({ key: null, entries: [], total: 0, error: '' });   // the last answer, tagged with the request it belongs to
  useEffect(() => {
    let live = true;
    adminAPI.audit({ page, limit: LIMIT, action: action || undefined, target_type: target || undefined })
      .then(r => { if (live) setRes({ key, entries: Array.isArray(r.data.entries) ? r.data.entries : [], total: Number(r.data.total) || 0, error: '' }); })
      .catch(e => { if (live) setRes(old => ({ ...old, key, error: errMsg(e) })); });
    return () => { live = false; };
  }, [key, page, action, target]);
  const loading = res.key !== key;
  const data = res, state = loading ? 'loading' : res.error ? 'error' : 'ready', error = res.error;
  const load = () => setNonce(n => n + 1);

  const pages = Math.max(1, Math.ceil(data.total / LIMIT));
  const filtered = !!(action || target);
  const pick = (set) => (e) => { set(e.target.value); setPage(1); };

  return (
    <div>
      <div className="text-muted text-sm mb-12">{isSuper ? 'Every admin action, newest first.' : 'Your own admin actions, newest first.'} Message text and personal details are never recorded.</div>
      <div className="aud-filters mb-16">
        <select className="input select" aria-label="Filter by action" value={action} onChange={pick(setAction)}>
          <option value="">All actions</option>
          {Object.entries(ACTIONS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <select className="input select" aria-label="Filter by target type" value={target} onChange={pick(setTarget)}>
          <option value="">All targets</option>
          {Object.entries(TARGETS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        {filtered && <button className="btn btn-secondary btn-sm" onClick={() => { setAction(''); setTarget(''); setPage(1); }}>Clear filters</button>}
      </div>

      {state === 'error' ? (
        <div className="card" role="alert"><div className="bold mb-4">Audit log unavailable</div><div className="text-muted text-sm">{error}</div><button className="btn btn-secondary btn-sm mt-12" onClick={load}>Try again</button></div>
      ) : state === 'loading' && !data.entries.length ? (
        <div className="loading-center" style={{ minHeight: 120 }}><div className="spinner" /></div>
      ) : !data.entries.length ? (
        <div className="card text-muted text-sm" role="status">{filtered ? 'No entries match these filters.' : 'No admin actions have been recorded yet.'}</div>
      ) : (
        <div className="card" aria-busy={state === 'loading'} style={state === 'loading' ? { opacity: 0.6 } : undefined}>
          <div className="text-muted text-sm mb-12">{data.total} {data.total === 1 ? 'entry' : 'entries'}</div>
          <ul className="aud-list">
            {data.entries.map(e => {
              const changes = e.changes && typeof e.changes === 'object' && !Array.isArray(e.changes) ? Object.entries(e.changes) : [];
              return (
                <li key={e.id ?? `${e.created_at}-${e.action}-${e.target_id}`} className="aud-row">
                  <div className="aud-when text-xs text-muted">{when(e.created_at)}</div>
                  <div className="aud-what">
                    <div className="bold text-sm">{label(ACTIONS, e.action)}</div>
                    <div className="text-xs text-muted">
                      {label(TARGETS, e.target_type)}{e.target_id ? <> <span className="font-mono" title={e.target_id}>{shortId(e.target_id)}</span></> : ''}
                      {' · by '}{e.actor_role || 'admin'} <span className="font-mono" title={e.actor_id}>{shortId(e.actor_id)}</span>
                    </div>
                  </div>
                  <div className="aud-diff text-sm">
                    {changes.length ? changes.map(([f, pair]) => {
                      const [from, to] = Array.isArray(pair) ? pair : [null, pair];
                      return <div key={f} className="aud-change"><span className="text-muted">{label(FIELDS, f)}:</span> <span className="aud-from">{val(from)}</span> <span className="text-muted" aria-label="changed to">→</span> <span className="aud-to">{val(to)}</span></div>;
                    }) : <span className="text-muted">No field changes recorded</span>}
                    {e.reason ? <div className="aud-reason text-xs"><span className="text-muted">Reason:</span> {String(e.reason)}</div> : null}
                  </div>
                </li>
              );
            })}
          </ul>
          <div className="flex gap-8 mt-16" style={{ alignItems: 'center' }}>
            <button className="btn btn-secondary btn-sm" onClick={() => setPage(p => Math.max(1, p - 1))} disabled={page === 1 || state === 'loading'}>← Newer</button>
            <span className="text-muted text-sm">Page {page} of {pages}</span>
            <button className="btn btn-secondary btn-sm" onClick={() => setPage(p => p + 1)} disabled={page >= pages || state === 'loading'}>Older →</button>
          </div>
        </div>
      )}
    </div>
  );
}
