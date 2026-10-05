import { useState, useEffect } from 'react';
import { adminAPI } from '../../api';
import toast from 'react-hot-toast';

const PLAN_COLORS = { free: '#7070a0', starter: '#f7b731', monthly: '#00d4aa', semester: '#3b82f6', annual: '#a855f7', elite: '#ff6b35' };

// ── USERS ─────────────────────────────────────────────────────────────────────
export default function AdminUsers() {
  const [users, setUsers] = useState([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState(null);
  const [saving, setSaving] = useState(false);
  const [editForm, setEditForm] = useState({});

  const load = (p = 1) => {
    adminAPI.users({ page: p, limit: 20, search }).then(r => {
      setUsers(r.data.users);
      setTotal(r.data.total);
    }).catch(() => {});
  };

  useEffect(() => { load(page); }, [page]);

  const save = async () => {
    if (saving) return;
    setSaving(true);
    try {
      await adminAPI.updateUser(editing.id, editForm);
      toast.success('User updated');
      setEditing(null);
      load(page);
    } catch { toast.error('Failed'); }
    finally { setSaving(false); }
  };

  return (
    <div>
      <div className="flex gap-12 mb-16">
        <input className="input" placeholder="Search by name or email..." value={search} onChange={e => setSearch(e.target.value)} style={{ flex: 1 }} onKeyDown={e => e.key === 'Enter' && load(1)} />
        <button className="btn btn-primary btn-sm" onClick={() => load(1)}>Search</button>
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <div className="text-muted text-sm mb-12">{total} users total</div>
        <div className="table-container">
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
                  <td><span className="badge" style={{ background: `${PLAN_COLORS[u.plan_type]}20`, color: PLAN_COLORS[u.plan_type] }}>{u.plan_type?.toUpperCase()}</span></td>
                  <td className="font-mono">{u.tests_remaining}</td>
                  <td><span className={`badge ${u.role === 'superadmin' ? 'badge-red' : u.role === 'admin' ? 'badge-purple' : 'badge-gray'}`}>{u.role}</span></td>
                  <td><span className={`badge ${u.is_verified ? 'badge-green' : 'badge-red'}`}>{u.is_verified ? '✓' : '✗'}</span></td>
                  <td className="text-xs text-muted">{new Date(u.created_at).toLocaleDateString('en-IN')}</td>
                  <td>
                    <button className="btn btn-secondary btn-sm" onClick={() => { setEditing(u); setEditForm({ plan_type: u.plan_type, tests_remaining: u.tests_remaining, role: u.role, is_verified: u.is_verified }); }}>Edit</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="flex gap-8 mt-16">
          <button className="btn btn-secondary btn-sm" onClick={() => setPage(p => Math.max(1, p - 1))} disabled={page === 1}>← Prev</button>
          <span className="text-muted text-sm" style={{ lineHeight: '32px' }}>Page {page}</span>
          <button className="btn btn-secondary btn-sm" onClick={() => setPage(p => p + 1)} disabled={users.length < 20}>Next →</button>
        </div>
      </div>

      {editing && (
        <div className="modal-overlay">
          <div className="modal">
            <div className="modal-title">Edit User</div>
            <div className="bold mb-4">{editing.name}</div>
            <div className="text-muted text-sm mb-20">{editing.email}</div>
            <div className="form-group">
              <label className="label">Plan</label>
              <select className="input select" value={editForm.plan_type} onChange={e => setEditForm(f => ({ ...f, plan_type: e.target.value }))}>
                {['free', 'starter', 'monthly', 'semester', 'annual', 'elite'].map(p => <option key={p} value={p}>{p}</option>)}
              </select>
            </div>
            <div className="form-group">
              <label className="label">Tests Remaining</label>
              <input className="input" type="number" value={editForm.tests_remaining} onChange={e => setEditForm(f => ({ ...f, tests_remaining: parseInt(e.target.value) }))} />
            </div>
            <div className="form-group">
              <label className="label">Role</label>
              <select className="input select" value={editForm.role} onChange={e => setEditForm(f => ({ ...f, role: e.target.value }))}>
                {['student', 'admin', 'superadmin'].map(r => <option key={r} value={r}>{r}</option>)}
              </select>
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
