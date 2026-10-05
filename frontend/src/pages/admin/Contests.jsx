import { useState } from 'react';
import { adminAPI } from '../../api';
import toast from 'react-hot-toast';

// ── CONTESTS ADMIN ────────────────────────────────────────────────────────────
export default function AdminContests() {
  const [creating, setCreating] = useState(false);
  const [creatingBusy, setCreatingBusy] = useState(false);
  // Deliberately NOT the catalogue: contests are switched off (contests_enabled) and this admin form
  // creates them for the original eight exams only. Widen the <select> below when contests return.
  const [form, setForm] = useState({ title: '', exam_category_id: 'jee', scheduled_at: '', duration_minutes: 60, enrollment_fee: 11 });
  const set = (k, v) => setForm(f => ({ ...f, [k]: v }));

  const create = async () => {
    if (creatingBusy) return;
    if (!form.title || !form.scheduled_at) { toast.error('Fill all fields'); return; }
    setCreatingBusy(true);
    try {
      await adminAPI.createContest({ ...form, scheduled_at: new Date(form.scheduled_at).toISOString() });
      toast.success('Contest created!');
      setCreating(false);
      setForm({ title: '', exam_category_id: 'jee', scheduled_at: '', duration_minutes: 60, enrollment_fee: 11 });
    } catch (err) { toast.error(err.response?.data?.error || 'Failed'); }
    finally { setCreatingBusy(false); }
  };

  return (
    <div>
      <div className="flex-between mb-16">
        <div className="bold">Contest Management</div>
        <button className="btn btn-primary btn-sm" onClick={() => setCreating(true)}>+ New Contest</button>
      </div>

      {creating && (
        <div className="card mb-16">
          <div className="bold mb-16">Create Contest</div>
          <div className="form-group"><label className="label">Title</label><input className="input" placeholder="JEE Sunday Grand Contest" value={form.title} onChange={e => set('title', e.target.value)} /></div>
          <div className="grid-2">
            <div className="form-group">
              <label className="label">Exam</label>
              <select className="input select" value={form.exam_category_id} onChange={e => set('exam_category_id', e.target.value)}>
                {['jee', 'neet', 'upsc', 'ibps', 'ssc', 'gate', 'nda', 'rrb'].map(e => <option key={e} value={e}>{e.toUpperCase()}</option>)}
              </select>
            </div>
            <div className="form-group"><label className="label">Scheduled At</label><input className="input" type="datetime-local" value={form.scheduled_at} onChange={e => set('scheduled_at', e.target.value)} /></div>
            <div className="form-group"><label className="label">Duration (mins)</label><input className="input" type="number" value={form.duration_minutes} onChange={e => set('duration_minutes', parseInt(e.target.value))} /></div>
            <div className="form-group"><label className="label">Entry Fee (₹)</label><input className="input" type="number" value={form.enrollment_fee} onChange={e => set('enrollment_fee', parseInt(e.target.value))} /></div>
          </div>
          <div className="flex gap-8">
            <button className="btn btn-primary" onClick={create} disabled={creatingBusy}>{creatingBusy ? 'Creating…' : 'Create'}</button>
            <button className="btn btn-secondary" onClick={() => setCreating(false)}>Cancel</button>
          </div>
        </div>
      )}

      <div className="card">
        <div className="text-muted text-sm">Contests are seeded automatically. You can create additional ones above.</div>
        <div className="text-muted text-sm mt-8">Status auto-updates via cron job every minute.</div>
      </div>
    </div>
  );
}
