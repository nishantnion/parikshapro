import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { examAPI } from '../api';
import { EXAM_ICONS, bandColor } from './shared';

// ── MY TESTS ──────────────────────────────────────────────────────────────────
export default function MyTests() {
  const navigate = useNavigate();
  const [attempts, setAttempts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState('all');

  useEffect(() => {
    examAPI.attempts({ limit: 50 }).then(r => { setAttempts(r.data.attempts); setLoading(false); }).catch(() => setLoading(false));
  }, []);

  const filtered = filter === 'all' ? attempts : attempts.filter(a => a.exam_category_id === filter);

  if (loading) return <div className="loading-center"><div className="spinner" /></div>;

  return (
    <div className="page-container">
      <div className="flex-between mb-24">
        <div><div className="page-title">MY TESTS</div><div className="page-sub">{attempts.length} tests taken</div></div>
        <select className="input select" style={{ width: 160 }} value={filter} onChange={e => setFilter(e.target.value)}>
          <option value="all">All Exams</option>
          {[...new Set(attempts.map(a => a.exam_category_id))].map(id => <option key={id} value={id}>{id?.toUpperCase()}</option>)}
        </select>
      </div>

      {filtered.length === 0 ? (
        <div className="card text-center" style={{ padding: 60 }}>
          <div style={{ fontSize: 48 }}>📝</div>
          <div style={{ fontSize: 20, fontWeight: 700, marginTop: 12 }}>NO TESTS YET</div>
          <button className="btn btn-primary mt-16" onClick={() => navigate('/schedule')}>Take First Test →</button>
        </div>
      ) : filtered.map(a => (
        <div key={a.id} className="card mb-12 flex gap-16" style={{ alignItems: 'center' }}>
          <div style={{ fontSize: 36 }}>{EXAM_ICONS[a.exam_category_id] || '📝'}</div>
          <div style={{ flex: 1 }}>
            <div className="bold">{a.exam_name}</div>
            <div className="text-muted text-xs mt-4">
              {new Date(a.submitted_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })} • {a.total_questions}Q • {a.difficulty}
            </div>
            <div className="flex gap-8 mt-8">
              <span className="badge badge-green">{a.correct_count} correct</span>
              <span className="badge badge-red">{a.wrong_count} wrong</span>
              <span className="badge badge-gray">{a.skipped_count} skipped</span>
            </div>
          </div>
          <div className="text-center">
            <div style={{ fontSize: 28, fontWeight: 700, color: bandColor(a.percentage), lineHeight: 1 }}>{a.percentage}%</div>
            <div className="text-muted text-xs">{a.score}/{a.max_score}</div>
            <button className="btn btn-secondary btn-sm mt-8" onClick={() => navigate(`/results/${a.id}`)}>View Results →</button>
          </div>
        </div>
      ))}
    </div>
  );
}
