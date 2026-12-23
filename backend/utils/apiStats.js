// Read side of the API metrics (GET /api/admin/api-stats). Few aggregate queries over api_metrics_hourly, every one bounded by LIMIT.
const { sequelize } = require('../models');
const { QueryTypes } = require('sequelize');
const { EDGES, hourOf } = require('../middleware/apiMetrics');

const RANGES = { '1d': 24, '7d': 168, '30d': 720 };
const SUMS = 'SUM(count) AS hits, SUM(CASE WHEN status BETWEEN 400 AND 499 THEN count ELSE 0 END) AS e4, SUM(CASE WHEN status >= 500 THEN count ELSE 0 END) AS e5, SUM(total_ms) AS ms, MAX(max_ms) AS mx, SUM(b_lt100) AS b0, SUM(b_lt300) AS b1, SUM(b_lt1000) AS b2, SUM(b_lt3000) AS b3, SUM(b_lt10000) AS b4, SUM(b_ge10000) AS b5';

// Approximate percentile from the six latency buckets: find the bucket holding the rank, interpolate inside it. The open last bucket
// is bounded by the observed max. Never above max. It is an ESTIMATE: precision is the bucket width.
const pct = (b, max, q = 0.95) => {
  const n = b.reduce((a, x) => a + x, 0); if (!n) return 0;
  const rank = q * n; let acc = 0;
  for (let i = 0; i < b.length; i++) {
    if (b[i] && acc + b[i] >= rank) {
      const lo = i ? EDGES[i - 1] : 0, hi = i < EDGES.length ? EDGES[i] : Math.max(max, lo);
      return Math.min(max, Math.round(lo + (hi - lo) * ((rank - acc) / b[i])));
    }
    acc += b[i];
  }
  return max;
};
const shape = (r) => {
  const hits = Number(r.hits) || 0, e4 = Number(r.e4) || 0, e5 = Number(r.e5) || 0, max = Number(r.mx) || 0;
  const b = [r.b0, r.b1, r.b2, r.b3, r.b4, r.b5].map(x => Number(x) || 0);
  return { requests: hits, errors_4xx: e4, errors_5xx: e5, error_rate: hits ? Math.round(((e4 + e5) / hits) * 10000) / 100 : 0, avg_ms: hits ? Math.round((Number(r.ms) || 0) / hits) : 0, p95_ms: pct(b, max), max_ms: max };
};
// mysql2 returns Date for DATETIME/DATE, sqlite returns text; both are UTC.
const iso = (v) => (v instanceof Date ? v.toISOString() : new Date(String(v).includes('T') ? String(v) : String(v).replace(' ', 'T') + (String(v).length <= 10 ? 'T00:00:00' : '') + 'Z').toISOString());

const stats = async (range) => {
  const hours = RANGES[range], since = hourOf(Date.now() - hours * 3600000), perHour = range === '1d';
  const q = (sql) => sequelize.query(sql, { replacements: [since], type: QueryTypes.SELECT });
  const [tot, routes, series] = await Promise.all([
    q(`SELECT ${SUMS} FROM api_metrics_hourly WHERE hour_start >= ?`),
    q(`SELECT method, route, ${SUMS} FROM api_metrics_hourly WHERE hour_start >= ? GROUP BY method, route ORDER BY hits DESC LIMIT 500`),
    q(`SELECT ${perHour ? 'hour_start' : 'DATE(hour_start)'} AS t, SUM(count) AS hits, SUM(CASE WHEN status >= 400 THEN count ELSE 0 END) AS errs, SUM(total_ms) AS ms FROM api_metrics_hourly WHERE hour_start >= ? GROUP BY t ORDER BY t ASC LIMIT 800`),
  ]);
  return {
    range, hours, granularity: perHour ? 'hour' : 'day',
    totals: shape(tot[0] || {}),
    routes: routes.map(r => ({ method: r.method, route: r.route, ...shape(r) })),
    series: series.map(r => { const h = Number(r.hits) || 0; return { t: iso(r.t), requests: h, errors: Number(r.errs) || 0, avg_ms: h ? Math.round((Number(r.ms) || 0) / h) : 0 }; }),
  };
};
module.exports = { stats, pct, shape, RANGES };
