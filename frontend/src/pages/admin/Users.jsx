import { useState, useEffect } from 'react';
import { adminAPI } from '../../api';
import { useAuth } from '../../hooks/useAuth';
import toast from 'react-hot-toast';

const PAGE = 20;
const PLAN_COLORS = { free: '#7070a0', starter: '#f7b731', monthly: '#00d4aa', plus: '#14b8a6', semester: '#3b82f6', annual: '#a855f7', elite: '#ff6b35' };

// ── USERS ─────────────────────────────────────────────────────────────────────
export default function AdminUsers() {
  const { user: me } = useAuth();
  const isSuper = me?.role === 'superadmin';
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');       // what is typed
  const [applied, setApplied] = useState('');     // what the list was last asked for
  const [nonce, setNonce] = useState(0);          // bumped by Search, Try again and after a save
  const [editing, setEditing] = useState(null);
  const [saving, setSaving] = useState(false);
  const [editForm, setEditForm] = useState({});
  const [res, setRes] = useState({ key: null, users: [], total: 0, error: '' });   // the last answer, tagged with the request it belongs to
  const key = `${page}|${applied}|${nonce}`;

  useEffect(() => {
    let live = true;
    adminAPI.users({ page, limit: PAGE, search: applied || undefined })
      .then(r => { if (live) setRes({ key, users: r.data.users || [], total: r.data.total || 0, error: '' }); })
      .catch(e => { if (live) setRes(old => ({ ...old, key, error: e.response?.data?.error || (e.response ? 'Something went wrong' : 'Could not reach the server. Check your connection.') })); });
    return () => { live = false; };
  }, [key, page, applied]);
  const loading = res.key !== key;
  const { users, total } = res;
  const runSearch = () => { setPage(1); setApplied(search.trim()); setNonce(n => n + 1); };
  const reload = () => setNonce(n => n + 1);

  // Own row: the server refuses a self role change, and a plain admin may not change their own credits. Role and plan are superadmin-only; a plain admin gets at most 500 credits.
  const self = !!editing && editing.id === me?.id;
  const roleLocked = !isSuper || self, creditsLocked = !isSuper && self, cap = isSuper ? 10000 : 500;

  // Send only what the admin changed against the values the form was opened with, so a stale form cannot overwrite newer server data.
  const save = async () => {
    if (saving) return;
    const diff = {};
    if (editForm.plan_type !== editing.plan_type) diff.plan_type = editForm.plan_type;
    if (editForm.role !== editing.role) diff.role = editForm.role;
    if (editForm.is_verified !== !!editing.is_verified) diff.is_verified = editForm.is_verified;
    // Compared as the string the form opened with (a NULL balance opens as ''), so an untouched credits field is never validated or sent.
    if (editForm.tests_remaining !== String(editing.tests_remaining ?? '')) {
      const tr = editForm.tests_remaining === '' ? NaN : Number(editForm.tests_remaining);
      if (!Number.isInteger(tr) || tr < 0 || tr > cap) return toast.error(`Tests remaining must be a whole number from 0 to ${cap}`);
      diff.tests_remaining = tr;
    }
    if (!Object.keys(diff).length) return setEditing(null);
    setSaving(true);
    try {
      await adminAPI.updateUser(editing.id, diff);
      toast.success('User updated');
      setEditing(null);
      reload();
    } catch (err) {
      toast.error(err.response?.data?.error || 'Failed');
      if (err.response?.data?.reason === 'account_deleted') { setEditing(null); reload(); }
    }
    finally { setSaving(false); }
  };

  const openEdit = (u) => { setEditing(u); setEditForm({ plan_type: u.plan_type, tests_remaining: String(u.tests_remaining ?? ''), role: u.role, is_verified: !!u.is_verified }); };
  const planBadge = (u) => <span className="badge" style={{ background: `${PLAN_COLORS[u.plan_type]}20`, color: PLAN_COLORS[u.plan_type] }}>{u.plan_type?.toUpperCase()}</span>;
  const roleBadge = (u) => <span className={`badge ${u.role === 'superadmin' ? 'badge-red' : u.role === 'admin' ? 'badge-purple' : 'badge-gray'}`}>{u.role}</span>;
  const joined = (u) => new Date(u.created_at).toLocaleDateString('en-IN');
  const pages = Math.max(1, Math.ceil(total / PAGE));

  return (
    <div>
      <form className="flex gap-12 mb-16" role="search" onSubmit={e => { e.preventDefault(); runSearch(); }}>
        <input className="input" type="search" aria-label="Search users" placeholder="Search by name or email..." value={search} onChange={e => setSearch(e.target.value)} style={{ flex: 1, minWidth: 0 }} />
        <button type="submit" className="btn btn-primary btn-sm">Search</button>
      </form>

      {res.error && !loading ? (
        <div className="card mb-16" role="alert"><div className="bold mb-4">Users unavailable</div><div className="text-muted text-sm">{res.error}</div><button className="btn btn-secondary btn-sm mt-12" onClick={reload}>Try again</button></div>
      ) : loading && !users.length ? (
        <div className="loading-center" style={{ minHeight: 120 }}><div className="spinner" /></div>
      ) : !users.length ? (
        <div className="card mb-16 text-muted text-sm" role="status">{applied ? <>No users match &ldquo;{applied}&rdquo;. Check the spelling or search by email.</> : 'No users yet.'}{applied && <div className="mt-8"><button className="btn btn-secondary btn-sm" onClick={() => { setSearch(''); setApplied(''); setPage(1); setNonce(n => n + 1); }}>Clear search</button></div>}</div>
      ) : (
        <div className="card" style={{ marginBottom: 16, opacity: loading ? 0.6 : 1 }} aria-busy={loading}>
          <div className="text-muted text-sm mb-12">{total} {applied ? `match${total === 1 ? '' : 'es'} for “${applied}”` : 'users total'}</div>
          <div className="table-container usr-table">
            <table className="table">
              <thead>
                <tr>
                  <th>User</th><th>Plan</th><th>Tests Left</th><th>Role</th><th>Verified</th><th>Joined</th><th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {users.map(u => (
                  <tr key={u.id}>
                    <td>
                      <div className="bold text-sm">{u.name}</div>
                      <div className="text-muted text-xs">{u.email}</div>
                    </td>
                    <td>{planBadge(u)}</td>
                    <td className="font-mono">{u.tests_remaining}{u.pack_expired && <div className="text-muted text-xs">0 usable, pack ended</div>}</td>
                    <td>{roleBadge(u)}</td>
                    <td><span className={`badge ${u.is_verified ? 'badge-green' : 'badge-red'}`}>{u.is_verified ? '✓' : '✗'}</span></td>
                    <td className="text-xs text-muted">{joined(u)}</td>
                    <td><button className="btn btn-secondary btn-sm" onClick={() => openEdit(u)}>Edit</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {/* Phones: one card per user, so Edit is always on screen (the wide table scrolls sideways). */}
          <ul className="usr-cards">
            {users.map(u => (
              <li key={u.id} className="usr-card">
                <div className="usr-card-main">
                  <div className="bold text-sm">{u.name}</div>
                  <div className="text-muted text-xs">{u.email}</div>
                  <div className="usr-card-badges">{planBadge(u)}{roleBadge(u)}<span className={`badge ${u.is_verified ? 'badge-green' : 'badge-red'}`}>{u.is_verified ? 'verified' : 'not verified'}</span></div>
                  <div className="text-muted text-xs">{u.tests_remaining} tests left{u.pack_expired ? ' (0 usable, pack ended)' : ''} • joined {joined(u)}</div>
                </div>
                <button className="btn btn-secondary btn-sm" onClick={() => openEdit(u)} aria-label={`Edit ${u.name}`}>Edit</button>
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

      {editing && (
        <div className="modal-overlay">
          <div className="modal">
            <div className="modal-title">Edit User</div>
            <div className="bold mb-4">{editing.name}</div>
            <div className="text-muted text-sm mb-20">{editing.email}</div>
            <div className="form-group">
              <label className="label">Plan</label>
              <select className="input select" value={editForm.plan_type} disabled={!isSuper} onChange={e => setEditForm(f => ({ ...f, plan_type: e.target.value }))}>
                {['free', 'starter', 'monthly', 'plus', 'semester', 'annual', 'elite'].map(p => <option key={p} value={p}>{p}</option>)}
              </select>
              {!isSuper && <div className="text-muted text-xs mt-4">Only a superadmin can change the plan.</div>}
            </div>
            <div className="form-group">
              <label className="label">Tests Remaining{editing?.pack_expired ? ' (stored; 0 usable, pack ended)' : ''}</label>
              <input className="input" type="number" min={0} max={cap} step={1} value={editForm.tests_remaining} disabled={creditsLocked} onChange={e => setEditForm(f => ({ ...f, tests_remaining: e.target.value }))} />
              {creditsLocked ? <div className="text-muted text-xs mt-4">You cannot change your own credits.</div> : !isSuper && <div className="text-muted text-xs mt-4">An admin can set up to 500 credits.</div>}
            </div>
            <div className="form-group">
              <label className="label">Role</label>
              <select className="input select" value={editForm.role} disabled={roleLocked} onChange={e => setEditForm(f => ({ ...f, role: e.target.value }))}>
                {['student', 'admin', 'superadmin'].map(r => <option key={r} value={r}>{r}</option>)}
              </select>
              {roleLocked && <div className="text-muted text-xs mt-4">{isSuper ? 'You cannot change your own role.' : 'Only a superadmin can change the role.'}</div>}
            </div>
            <div className="form-group">
              <label className="label">Email Verified</label>
              <select className="input select" value={editForm.is_verified ? 'true' : 'false'} onChange={e => setEditForm(f => ({ ...f, is_verified: e.target.value === 'true' }))}>
                <option value="true">Yes</option>
                <option value="false">No</option>
              </select>
            </div>
            <div className="flex gap-8">
              <button className="btn btn-primary" onClick={save} disabled={saving}>{saving ? 'Saving…' : 'Save'}</button>
              <button className="btn btn-secondary" onClick={() => setEditing(null)}>Cancel</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
