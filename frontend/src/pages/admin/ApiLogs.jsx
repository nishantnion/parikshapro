import { useState, useEffect, useMemo } from 'react';
import { adminAPI } from '../../api';

// Admin > API Logs. Read-only view of GET /admin/api-stats: hits, errors and latency per route from the hourly counters.
// Routes are templates (/api/exams/:id/start), never real URLs. Counts are per server instance, the last minute may be
// missing, and p95 is estimated from latency buckets. Everything from the server is rendered as React text.
const RANGES = [['1d', '24 hours'], ['7d', '7 days'], ['30d', '30 days']];
const SLOW_MS = 1000, ERR_PCT = 5, MIN_HITS = 5;
const n = (v) => Number(v || 0).toLocaleString('en-IN');
const ms = (v) => (v >= 10000 ? `${(v / 1000).toFixed(1)} s` : `${n(v)} ms`);
const pctOf = (r) => (r.requests ? ((r.errors_4xx + r.errors_5xx) / r.requests) * 100 : 0);
const HINT = ' If this keeps happening, check that the api_metrics_hourly table exists (docs/migrations/2026-10-api-metrics.sql).';
const errMsg = (e) => (e.response ? ((e.response.status >= 500 ? '' : e.response.data?.error) || 'Could not load API stats.') + (e.response.status >= 500 ? HINT : '') : 'Could not reach the server. Check your connection.');
const COLS = [['route', 'Route', 'left'], ['method', 'Method', 'left'], ['requests', 'Hits', 'right'], ['errors', 'Errors (4xx / 5xx)', 'right'], ['err_pct', 'Error %', 'right'], ['avg_ms', 'Avg', 'right'], ['p95_ms', 'p95 (est.)', 'right'], ['max_ms', 'Max', 'right']];
const val = (r, k) => (k === 'errors' ? r.errors_4xx + r.errors_5xx : k === 'err_pct' ? pctOf(r) : r[k]);
const tick = (iso, hourly) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? '' : hourly ? d.toLocaleTimeString('en-IN', { hour: 'numeric' }) : d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' }); };

// Tiny inline bars: height = hits, the red part = errors (4xx + 5xx). No chart library.
function Bars({ series, hourly }) {
  if (!series.length) return null;
  const W = 600, H = 120, max = Math.max(1, ...series.map(s => s.requests)), bw = W / series.length;
  return (
    <svg viewBox={`0 0 ${W} ${H + 18}`} width="100%" role="img" aria-label="Requests over time" style={{ display: 'block' }}>
      {series.map((s, i) => {
        const h = (s.requests / max) * H, eh = Math.min(h, (s.errors / max) * H);
        return (
          <g key={s.t}>
            <title>{`${tick(s.t, hourly)}: ${s.requests} hits, ${s.errors} errors, avg ${s.avg_ms} ms`}</title>
            <rect x={i * bw + 1} y={H - h} width={Math.max(1, bw - 2)} height={h} fill="var(--accent)" opacity="0.85" />
            {eh > 0 && <rect x={i * bw + 1} y={H - eh} width={Math.max(1, bw - 2)} height={eh} fill="var(--bad)" />}
          </g>
        );
      })}
      <text x="0" y={H + 14} fontSize="10" fill="var(--muted)">{tick(series[0].t, hourly)}</text>
      <text x={W} y={H + 14} fontSize="10" fill="var(--muted)" textAnchor="end">{tick(series[series.length - 1].t, hourly)}</text>
    </svg>
  );
}

const Stat = ({ label, value, sub }) => <div className="stat-card"><div className="stat-label">{label}</div><div className="stat-val">{value}</div>{sub ? <div className="stat-sub">{sub}</div> : null}</div>;

export default function ApiLogs() {
  const [range, setRange] = useState('1d');
  const [nonce, setNonce] = useState(0);
  const [q, setQ] = useState('');
  const [sort, setSort] = useState({ k: 'requests', dir: -1 });
  const key = `${range}|${nonce}`;
  const [res, setRes] = useState({ key: null, data: null, error: '' });
  useEffect(() => {
    let live = true;
    adminAPI.apiStats({ range })
      .then(r => { if (live) setRes({ key, data: r.data, error: '' }); })
      .catch(e => { if (live) setRes(old => ({ ...old, key, error: errMsg(e) })); });
    return () => { live = false; };
  }, [key, range]);
  const loading = res.key !== key, data = res.data, error = !loading && res.error;

  const routes = useMemo(() => {
    const term = q.trim().toLowerCase();
    const list = (data?.routes || []).filter(r => !term || r.route.toLowerCase().includes(term) || r.method.toLowerCase().includes(term));
    return list.sort((a, b) => { const x = val(a, sort.k), y = val(b, sort.k); return (typeof x === 'string' ? x.localeCompare(y) : x - y) * sort.dir; });
  }, [data, q, sort]);
  const top = useMemo(() => {
    const all = (data?.routes || []).filter(r => r.requests >= MIN_HITS);
    return { slow: [...all].sort((a, b) => b.p95_ms - a.p95_ms).slice(0, 5), failing: [...(data?.routes || [])].filter(r => r.errors_4xx + r.errors_5xx > 0).sort((a, b) => (b.errors_5xx - a.errors_5xx) || (b.errors_4xx - a.errors_4xx)).slice(0, 5) };
  }, [data]);
  const sortBy = (k) => setSort(s => (s.k === k ? { k, dir: -s.dir } : { k, dir: k === 'route' || k === 'method' ? 1 : -1 }));
  const t = data?.totals;

  return (
    <div>
      <div className="text-muted text-sm mb-12">Hits, errors and speed for every API route. Counts are for this server only, the last minute may be missing, and p95 is an estimate.</div>
      <div className="aud-filters mb-16" role="group" aria-label="Time range">
        {RANGES.map(([k, l]) => <button key={k} className={`btn btn-sm ${range === k ? 'btn-primary' : 'btn-secondary'}`} aria-pressed={range === k} onClick={() => setRange(k)}>{l}</button>)}
        <button className="btn btn-secondary btn-sm" onClick={() => setNonce(x => x + 1)} disabled={loading}>Refresh</button>
      </div>

      {error ? (
        <div className="card" role="alert"><div className="bold mb-4">API logs unavailable</div><div className="text-muted text-sm">{error}</div><button className="btn btn-secondary btn-sm mt-12" onClick={() => setNonce(x => x + 1)}>Try again</button></div>
      ) : !data ? (
        <div className="loading-center" style={{ minHeight: 120 }}><div className="spinner" /></div>
      ) : !t.requests ? (
        <div className="card text-muted text-sm" role="status">No data yet. Numbers start appearing about a minute after the first requests (they are saved once a minute). If this stays empty for a long time, check that the api_metrics_hourly table has been created.</div>
      ) : (
        <div aria-busy={loading} style={loading ? { opacity: 0.6 } : undefined}>
          <div className="grid-4 mb-16">
            <Stat label="Requests" value={n(t.requests)} />
            <Stat label="Errors" value={n(t.errors_4xx + t.errors_5xx)} sub={`${n(t.errors_5xx)} server (5xx), ${n(t.errors_4xx)} client (4xx)`} />
            <Stat label="Error rate" value={`${t.error_rate}%`} />
            <Stat label="Speed" value={`${n(t.avg_ms)} ms avg`} sub={`p95 about ${n(t.p95_ms)} ms, slowest ${ms(t.max_ms)}`} />
          </div>

          {data.series.length > 0 && (
            <div className="card mb-16">
              <div className="bold mb-8">Requests {data.granularity === 'hour' ? 'per hour' : 'per day'} <span className="text-muted text-xs">(red = errors){data.granularity === 'day' ? ', days are UTC days' : ', hours in your local time'}</span></div>
              <Bars series={data.series} hourly={data.granularity === 'hour'} />
            </div>
          )}

          <div className="grid-2 mb-16">
            <div className="card">
              <div className="bold mb-8">Slowest routes <span className="text-muted text-xs">(p95, at least {MIN_HITS} hits)</span></div>
              {top.slow.map(r => <div key={r.method + r.route} className="flex text-sm mb-4" style={{ justifyContent: 'space-between', gap: 12 }}><span style={{ minWidth: 0, overflowWrap: 'anywhere' }}><span className="text-muted">{r.method}</span> {r.route}</span><b style={{ whiteSpace: 'nowrap' }}>{ms(r.p95_ms)}</b></div>)}
              {!top.slow.length && <div className="text-muted text-sm">Not enough hits yet.</div>}
            </div>
            <div className="card">
              <div className="bold mb-8">Most failing routes</div>
              {top.failing.map(r => <div key={r.method + r.route} className="flex text-sm mb-4" style={{ justifyContent: 'space-between', gap: 12 }}><span style={{ minWidth: 0, overflowWrap: 'anywhere' }}><span className="text-muted">{r.method}</span> {r.route}</span><b style={{ whiteSpace: 'nowrap' }}>{n(r.errors_5xx)} / {n(r.errors_4xx)}</b></div>)}
              {!top.failing.length && <div className="text-muted text-sm">No errors in this period.</div>}
            </div>
          </div>

          <div className="card">
            <div className="flex mb-12" style={{ gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
              <input className="input" style={{ flex: '1 1 220px', minWidth: 0 }} type="search" maxLength={100} placeholder="Search route or method" aria-label="Search routes" value={q} onChange={e => setQ(e.target.value)} />
              <span className="text-muted text-sm">{routes.length} of {data.routes.length} routes. Red = p95 over {SLOW_MS} ms, amber = errors over {ERR_PCT}%.</span>
            </div>
            <div className="table-container">
              <table className="table">
                <thead><tr>{COLS.map(([k, l, a]) => <th key={k} style={{ textAlign: a, whiteSpace: 'nowrap' }} aria-sort={sort.k === k ? (sort.dir > 0 ? 'ascending' : 'descending') : 'none'}><button type="button" style={{ all: "unset", cursor: "pointer" }} onClick={() => sortBy(k)}>{l}{sort.k === k ? (sort.dir > 0 ? ' ▲' : ' ▼') : ''}</button></th>)}</tr></thead>
                <tbody>
                  {routes.map(r => {
                    const slow = r.p95_ms > SLOW_MS && r.requests >= MIN_HITS, bad = pctOf(r) > ERR_PCT && r.requests >= MIN_HITS, ep = pctOf(r);
                    return (
                      <tr key={r.method + r.route}>
                        <td style={{ overflowWrap: 'anywhere', minWidth: 200 }} className="font-mono text-sm">{r.route}</td>
                        <td><span className="badge badge-gray">{r.method}</span></td>
                        <td style={{ textAlign: 'right' }}>{n(r.requests)}</td>
                        <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>{n(r.errors_4xx)} / <span style={r.errors_5xx ? { color: 'var(--bad-ink)', fontWeight: 600 } : undefined}>{n(r.errors_5xx)}</span></td>
                        <td style={{ textAlign: 'right', color: bad ? 'var(--warn-ink)' : undefined, fontWeight: bad ? 700 : undefined }}>{ep.toFixed(ep < 10 ? 1 : 0)}%</td>
                        <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>{ms(r.avg_ms)}</td>
                        <td style={{ textAlign: 'right', whiteSpace: 'nowrap', color: slow ? 'var(--bad-ink)' : undefined, fontWeight: slow ? 700 : undefined }}>{ms(r.p95_ms)}</td>
                        <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>{ms(r.max_ms)}</td>
                      </tr>
                    );
                  })}
                  {!routes.length && <tr><td colSpan={COLS.length} className="text-muted text-sm">No routes match this search.</td></tr>}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
