import { useState, useEffect } from 'react';
import { useOutletContext, Link } from 'react-router-dom';
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts';
import { adminAPI } from '../../api';

// Admin home (docs/admin-portal.md §4.0). Leads with app analytics. Only fields the backend already produces:
// /admin/stats and /admin/analytics, plus the health probe the layout already made. Each block fails on its
// own and shows the error, never a zero.
const errMsg = (e) => e.response?.data?.error || e.message || 'Request failed';

function Unavailable({ what, error }) {
  return <div className="card"><div className="bold mb-4">{what} unavailable</div><div className="text-muted text-sm">{error}</div><button className="btn btn-secondary btn-sm mt-12" onClick={() => window.location.reload()}>Retry</button></div>;
}

export default function AdminDashboard() {
  const { health } = useOutletContext() || {};
  const [stats, setStats] = useState(null);
  const [statsErr, setStatsErr] = useState(null);
  const [data, setData] = useState(null);
  const [dataErr, setDataErr] = useState(null);

  useEffect(() => {
    adminAPI.stats().then(r => setStats(r.data)).catch(e => setStatsErr(errMsg(e)));
    adminAPI.analytics().then(r => setData(r.data)).catch(e => setDataErr(errMsg(e)));
  }, []);

  const signups = (data?.daily_signups || []).map(d => ({ date: d.date, count: parseInt(d.count) }));
  const plans = (data?.plan_distribution || []).map(d => ({ name: d.plan_type?.toUpperCase(), value: parseInt(d.count) }));
  const cards = stats && [
    { label: 'Users', val: stats.total_users, sub: `+${stats.new_users_today} today`, color: 'var(--accent)' },
    { label: 'Tests submitted', val: stats.total_attempts, sub: `${stats.attempts_today} today`, color: 'var(--green)' },
    { label: 'Revenue', val: `₹${Math.round(stats.total_revenue || 0)}`, sub: 'all time, total paid by customers, excl. refund-due', color: '#ff6b35' },
  ];

  return (
    <div className="page-container" style={{ maxWidth: '100%' }}>
      <h1 className="adm-h">Dashboard</h1>

      {statsErr ? <div className="mb-16"><Unavailable what="Stats" error={statsErr} /></div>
        : !stats ? <div className="loading-center" style={{ minHeight: 120, padding: 20 }}><div className="spinner" /></div>
        : (
          <div className="grid-3 mb-16">
            {cards.map(s => (
              <div key={s.label} className="stat-card">
                <div className="stat-label">{s.label}</div>
                <div className="stat-val" style={{ color: s.color, fontSize: 32 }}>{s.val}</div>
                <div className="stat-sub">{s.sub}</div>
              </div>
            ))}
          </div>
        )}

      <div className="grid-2 mb-16">
        {dataErr ? <Unavailable what="Analytics" error={dataErr} /> : (
          <div className="card">
            <div className="bold mb-16">Daily signups (last 30 days)</div>
            {!data ? <div className="loading-center" style={{ minHeight: 160, padding: 20 }}><div className="spinner" /></div> : signups.length === 0 ? <div className="text-muted text-sm">No signups in the last 30 days.</div> : (
              <ResponsiveContainer width="100%" height={200}>
                <LineChart data={signups}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                  <XAxis dataKey="date" stroke="var(--muted)" fontSize={10} tickFormatter={d => d?.slice(5)} />
                  <YAxis stroke="var(--muted)" fontSize={11} allowDecimals={false} />
                  <Tooltip contentStyle={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 8 }} />
                  <Line type="monotone" dataKey="count" stroke="var(--accent)" strokeWidth={2} dot={false} />
                </LineChart>
              </ResponsiveContainer>
            )}
          </div>
        )}

        {dataErr ? null : (
          <div className="card">
            <div className="bold mb-8">Users by plan</div>
            {!data ? <div className="loading-center" style={{ minHeight: 160, padding: 20 }}><div className="spinner" /></div>
              : plans.length === 0 ? <div className="text-muted text-sm">No data yet</div>
              : plans.map(p => (
                <div key={p.name} className="flex-between" style={{ padding: '8px 0', borderBottom: '1px solid var(--border)' }}>
                  <div className="text-sm">{p.name}</div><div className="font-mono bold">{p.value}</div>
                </div>
              ))}
            <Link className="btn btn-secondary btn-sm mt-16" to="/admin/analytics">More charts</Link>
          </div>
        )}
      </div>

      <div className="card">
        <div className="bold mb-4">System status</div>
        {health === null && <div className="text-muted text-sm">Checking…</div>}
        {health === false && <div className="text-sm" style={{ color: 'var(--red)' }}>● API unreachable</div>}
        {health && [
          ['API', health.status === 'ok' ? 'Reachable' : health.status],
          ['Database', health.db === 'up' ? 'Connected' : health.db === undefined ? 'Not reported' : health.db],
          ['Environment', `${health.env} / ${health.app_env}`],
          ['Uptime', `${Math.floor((health.uptime_s || 0) / 3600)}h ${Math.floor(((health.uptime_s || 0) % 3600) / 60)}m`],
        ].map(([service, status]) => (
          <div key={service} className="flex-between" style={{ padding: '10px 0', borderBottom: '1px solid var(--border)' }}>
            <div className="text-sm">{service}</div>
            <span className={`badge ${/ok|Reachable|Connected/i.test(status) ? 'badge-green' : 'badge-gold'}`}>● {status}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
