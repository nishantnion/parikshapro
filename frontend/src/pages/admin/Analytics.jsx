import { useState, useEffect } from 'react';
import { adminAPI } from '../../api';
import { LineChart, Line, BarChart, Bar, PieChart, Pie, Cell, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts';

const PIE_COLORS = ['#f7b731', '#00d4aa', '#3b82f6', '#a855f7', '#ff6b35', '#7070a0'];

// ── ANALYTICS ─────────────────────────────────────────────────────────────────
export default function AdminAnalytics() {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [nonce, setNonce] = useState(0);

  useEffect(() => {
    let live = true;
    adminAPI.analytics().then(r => { if (live) { setData(r.data); setError(''); } })
      .catch(e => { if (live) setError(e.response?.data?.error || (e.response ? 'Something went wrong' : 'Could not reach the server. Check your connection.')); });
    return () => { live = false; };
  }, [nonce]);

  if (error) return <div className="card" role="alert"><div className="bold mb-4">Analytics unavailable</div><div className="text-muted text-sm">{error}</div><button className="btn btn-secondary btn-sm mt-12" onClick={() => { setError(''); setNonce(n => n + 1); }}>Try again</button></div>;
  if (!data) return <div className="loading-center"><div className="spinner" /></div>;

  const signupData = (data.daily_signups || []).map(d => ({ date: d.date, count: parseInt(d.count) }));
  const planData = (data.plan_distribution || []).map(d => ({ name: d.plan_type?.toUpperCase(), value: parseInt(d.count) }));
  const examData = (data.exam_popularity || []).map(d => ({ name: d.exam_category_id?.toUpperCase(), count: parseInt(d.count) }));

  return (
    <div>
      <div className="grid-2 mb-24">
        <div className="card">
          <div className="bold mb-16">📈 Daily Signups (Last 30 Days)</div>
          {signupData.length > 0 ? <ResponsiveContainer width="100%" height={200}>
            <LineChart data={signupData}>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
              <XAxis dataKey="date" stroke="var(--muted)" fontSize={10} tickFormatter={d => d?.slice(5)} />
              <YAxis stroke="var(--muted)" fontSize={11} />
              <Tooltip contentStyle={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 8 }} />
              <Line type="monotone" dataKey="count" stroke="var(--accent)" strokeWidth={2} dot={false} />
            </LineChart>
          </ResponsiveContainer> : <div className="text-muted text-sm text-center" style={{ padding: 40 }}>No signups in the last 30 days</div>}
        </div>

        <div className="card">
          <div className="bold mb-16">🍕 Plan Distribution <span className="text-muted text-xs">(students only)</span></div>
          {planData.length > 0 ? (
            <ResponsiveContainer width="100%" height={200}>
              <PieChart>
                <Pie data={planData} cx="50%" cy="50%" outerRadius={80} dataKey="value" label={({ name, value }) => `${name}: ${value}`} labelLine={false} fontSize={11}>
                  {planData.map((_, i) => <Cell key={i} fill={PIE_COLORS[i % PIE_COLORS.length]} />)}
                </Pie>
                <Tooltip contentStyle={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 8 }} />
              </PieChart>
            </ResponsiveContainer>
          ) : <div className="text-muted text-sm text-center" style={{ padding: 40 }}>No data yet</div>}
        </div>
      </div>

      <div className="card">
        <div className="bold mb-16">🎯 Exam Popularity</div>
        {examData.length > 0 ? <ResponsiveContainer width="100%" height={200}>
          <BarChart data={examData}>
            <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
            <XAxis dataKey="name" stroke="var(--muted)" fontSize={12} />
            <YAxis stroke="var(--muted)" fontSize={11} />
            <Tooltip contentStyle={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 8 }} />
            <Bar dataKey="count" fill="var(--accent)" radius={[4, 4, 0, 0]} />
          </BarChart>
        </ResponsiveContainer> : <div className="text-muted text-sm text-center" style={{ padding: 40 }}>No tests submitted yet</div>}
      </div>
    </div>
  );
}
