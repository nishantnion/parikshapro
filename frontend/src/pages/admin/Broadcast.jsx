import { useState } from 'react';
import { adminAPI } from '../../api';
import toast from 'react-hot-toast';
import { useAuth } from '../../hooks/useAuth';

// ── BROADCAST ─────────────────────────────────────────────────────────────────
// The API accepts more types than make sense to send by hand; these are the four an admin can pick, with readable names.
const TYPES = [['system', 'General announcement'], ['exam_reminder', 'Exam reminder'], ['plan_expiry', 'Plan expiry'], ['contest_result', 'Contest result']];
export default function AdminBroadcast() {
  const { user } = useAuth();
  const canSend = user?.role === 'superadmin';   // the API refuses a plain admin (403 superadmin_required)
  const [form, setForm] = useState({ title: '', body: '', type: 'system', plan_filter: '' });
  const [sending, setSending] = useState(false);
  const set = (k, v) => setForm(f => ({ ...f, [k]: v }));

  const send = async () => {
    if (!canSend) { toast.error('Only a superadmin can send broadcasts'); return; }
    if (!form.title || !form.body) { toast.error('Fill title and body'); return; }
    setSending(true);
    try {
      const payload = { title: form.title, body: form.body, type: form.type };
      if (form.plan_filter) payload.user_filter = { plan: form.plan_filter };
      const r = await adminAPI.broadcast(payload);
      toast.success(`Sent to ${r.data.sent} users!`);
      setForm({ title: '', body: '', type: 'system', plan_filter: '' });
    } catch (err) { toast.error(err.response?.data?.error || 'Failed'); }
    setSending(false);
  };

  return (
    <div style={{ maxWidth: 600 }}>
      {!canSend && <div className="card mb-16" style={{ borderColor: 'var(--warn)' }}><div className="bold">Superadmin only</div><div className="text-muted text-sm">Your account is an admin, so the server will refuse a broadcast. Ask the owner to make this account a superadmin.</div></div>}
      <div className="card">
        <div className="form-group">
          <label className="label">Notification Title</label>
          <input className="input" maxLength={100} placeholder="e.g. 🚀 New Feature Released!" value={form.title} onChange={e => set('title', e.target.value)} />
        </div>
        <div className="form-group">
          <label className="label">Message Body</label>
          <textarea className="input" rows={4} maxLength={500} placeholder="Your notification message..." value={form.body} onChange={e => set('body', e.target.value)} style={{ resize: 'vertical' }} />
        </div>
        <div className="grid-2">
          <div className="form-group">
            <label className="label">Type</label>
            <select className="input select" value={form.type} onChange={e => set('type', e.target.value)}>
              {TYPES.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
            </select>
          </div>
          <div className="form-group">
            <label className="label">Target Users (optional)</label>
            <select className="input select" value={form.plan_filter} onChange={e => set('plan_filter', e.target.value)}>
              <option value="">All Users</option>
              {['free', 'starter', 'monthly', 'plus', 'semester', 'annual', 'elite'].map(p => <option key={p} value={p}>{p.charAt(0).toUpperCase() + p.slice(1)} plan only</option>)}
            </select>
          </div>
        </div>
        <button className="btn btn-primary" onClick={send} disabled={sending || !canSend}>
          {sending ? '⏳ Sending...' : '📣 Send Notification'}
        </button>
      </div>
    </div>
  );
}
