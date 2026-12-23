// API request metrics collector (docs/admin-portal.md §4.5). Table: api_metrics_hourly, docs/migrations/2026-10-api-metrics.sql.
// Per request it only bumps an in-memory counter on `finish`; a timer flushes the counters to the DB every ~60 s with an ADDITIVE
// upsert. It must never throw into a request, never block one, and never store anything but: hour, method, ROUTE TEMPLATE, status, ms.
// No URL with real ids, query string, body, header, token, email or IP is read or kept.
const { sequelize } = require('../models');
const { QueryTypes } = require('sequelize');

const ENABLED = () => process.env.API_METRICS_ENABLED !== 'false';
const MAX_KEYS = 2000;           // distinct (hour, method, route, status) kept in memory; new keys past this are dropped, never grown
const EDGES = [100, 300, 1000, 3000, 10000];   // b_lt100, b_lt300, b_lt1000, b_lt3000, b_lt10000, b_ge10000
const METHODS = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS']);
const SKIP = /^\/api\/(health|admin\/api-stats)(\/|\?|$)/i;
const ID_SEG = /^(?:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|\d{3,}|[0-9a-f]{16,})$/i;

let buf = new Map();
let dropped = 0, lastWarn = 0, lastDropWarn = 0, lastPurge = 0;

// "/api/exams" + "/:id/start" -> "/api/exams/:id/start". Only a matched route has a template; everything else is ONE label so a scanner cannot grow the table.
// 429 from the rate limiter has no matched route: its own label so a flood is visible as such, not buried in 'unmatched'.
const routeOf = (req, status) => {
  const p = req.route && req.route.path;
  if (typeof p !== 'string') return status === 429 ? 'rate-limited' : 'unmatched';
  // lower-cased: Express matches mount paths case-insensitively, so /API/Exams must not become a second key
  const base = typeof req.baseUrl === 'string' ? req.baseUrl.toLowerCase() : '';
  // a mount path with a real id in it (app.use('/x/42', r)) would leak it: any id-looking segment becomes :id
  const full = (base + (p === '/' ? '' : p)).split('/').map(s => (ID_SEG.test(s) ? ':id' : s)).join('/') || '/';
  return full.slice(0, 191);
};
const bucketOf = (ms) => { let i = 0; while (i < EDGES.length && ms >= EDGES[i]) i++; return i; };
const hourOf = (t) => new Date(Math.floor(t / 3600000) * 3600000).toISOString().slice(0, 13).replace('T', ' ') + ':00:00';

const record = (method, route, status, ms, now = Date.now()) => {
  try {
    if (!(status >= 100 && status <= 599) || !Number.isFinite(ms)) return;
    method = METHODS.has(method) ? method : 'OTHER';
    const k = `${hourOf(now)}|${method}|${route}|${status}`;
    let e = buf.get(k);
    if (!e) {
      if (buf.size >= MAX_KEYS) { dropped++; return; }
      e = { hour: hourOf(now), method, route, status, count: 0, total_ms: 0, max_ms: 0, b: [0, 0, 0, 0, 0, 0] };
      buf.set(k, e);
    }
    const d = Math.max(0, Math.round(ms));
    e.count++; e.total_ms += d; if (d > e.max_ms) e.max_ms = d; e.b[bucketOf(d)]++;
  } catch { /* metrics never break a request */ }
};

const middleware = (req, res, next) => {
  if (!ENABLED() || req.method === 'OPTIONS') return next();   // CORS preflights would only inflate the counts
  const t0 = process.hrtime.bigint();
  let done = false;
  // 'close' fires after 'finish' on a normal response and alone when the client hangs up first: count that one too, as 499.
  const end = () => {
    if (done) return; done = true;
    try {
      if (SKIP.test(req.originalUrl || req.url || '')) return;
      const status = res.writableFinished ? res.statusCode : 499;
      record(req.method, routeOf(req, status), status, Number(process.hrtime.bigint() - t0) / 1e6);
    } catch { /* ignore */ }
  };
  res.once('finish', end); res.once('close', end);
  next();
};

const isSqlite = () => sequelize.getDialect() === 'sqlite';
const COLS = '(hour_start, method, route, status, count, total_ms, max_ms, b_lt100, b_lt300, b_lt1000, b_lt3000, b_lt10000, b_ge10000)';
const ADD = ['count', 'total_ms', 'b_lt100', 'b_lt300', 'b_lt1000', 'b_lt3000', 'b_lt10000', 'b_ge10000'];
const upsertSql = (n) => {
  const vals = Array(n).fill('(?,?,?,?,?,?,?,?,?,?,?,?,?)').join(',');
  if (isSqlite()) return `INSERT INTO api_metrics_hourly ${COLS} VALUES ${vals} ON CONFLICT(hour_start, method, route, status) DO UPDATE SET ${ADD.map(c => `${c} = ${c} + excluded.${c}`).join(', ')}, max_ms = MAX(max_ms, excluded.max_ms)`;
  return `INSERT INTO api_metrics_hourly ${COLS} VALUES ${vals} ON DUPLICATE KEY UPDATE ${ADD.map(c => `${c} = ${c} + VALUES(${c})`).join(', ')}, max_ms = GREATEST(max_ms, VALUES(max_ms))`;
};

// Swap the buffer out first so requests keep counting while the DB write is in flight. A failed write DROPS that batch
// (re-queuing could grow without bound while the table is missing). Logged by name/code only, at most once per 10 min.
let flushing = null;
const flush = () => {
  if (flushing) return flushing;
  if (!buf.size) return Promise.resolve(0);
  const rows = [...buf.values()]; buf = new Map();
  flushing = (async () => {
    try {
      for (let i = 0; i < rows.length; i += 100) {
        const part = rows.slice(i, i + 100);
        await sequelize.query(upsertSql(part.length), { replacements: part.flatMap(r => [r.hour, r.method, r.route, r.status, r.count, r.total_ms, r.max_ms, ...r.b]), type: QueryTypes.INSERT, retry: { max: 0 } });   // no driver retry: a retried additive upsert could count twice
      }
      if (dropped && Date.now() - lastDropWarn > 600000) { lastDropWarn = Date.now(); console.warn(`[api-metrics] key cap ${MAX_KEYS} reached: ${dropped} new keys dropped`); dropped = 0; }
      return rows.length;
    } catch (err) {
      if (Date.now() - lastWarn > 600000) { lastWarn = Date.now(); dropped = 0; console.error(`[api-metrics] flush failed, ${rows.length} rows dropped (${dropped} over the key cap since last report): ${err && err.name}${err && err.parent && err.parent.code ? ' ' + err.parent.code : ''}`); }
      return 0;
    } finally { flushing = null; }
  })();
  return flushing;
};

let timer = null;
// Retention rides the same timer (once a day, first run ~1 min after boot) so a cron-less staging (ENABLE_CRON=false) cannot grow forever.
const start = () => {
  if (timer) return;
  timer = setInterval(() => {
    if (ENABLED()) flush().catch(() => {});
    if (Date.now() - lastPurge > 86400000) { lastPurge = Date.now(); purge().catch(() => {}); }
  }, 60000);
  timer.unref();
};

// Daily retention: small batches so one run never holds a long lock on a free-tier DB.
const purge = async (days = Number(process.env.API_METRICS_RETENTION_DAYS) || 40) => {
  const cut = hourOf(Date.now() - Math.max(2, days) * 86400000); let total = 0;
  try {
    for (let i = 0; i < 100; i++) {
      const sql = isSqlite() ? 'DELETE FROM api_metrics_hourly WHERE id IN (SELECT id FROM api_metrics_hourly WHERE hour_start < ? LIMIT 2000)' : 'DELETE FROM api_metrics_hourly WHERE hour_start < ? LIMIT 2000';
      const n = await sequelize.query(sql, { replacements: [cut], type: QueryTypes.BULKDELETE });
      total += Number(n) || 0; if ((Number(n) || 0) < 2000) break;
    }
  } catch (err) { console.error(`[api-metrics] purge failed: ${err && err.name}`); }
  return total;
};

const _reset = () => { buf = new Map(); dropped = 0; lastWarn = 0; lastDropWarn = 0; };
module.exports = { middleware, record, routeOf, flush, start, purge, hourOf, bucketOf, EDGES, MAX_KEYS, _reset, _size: () => buf.size, _dropped: () => dropped };
