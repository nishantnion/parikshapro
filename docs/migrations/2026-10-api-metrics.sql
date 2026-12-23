-- API monitoring: per-route hourly request metrics (docs/admin-portal.md §4.5). ADDITIVE.
-- Production runs DB_SYNC=none, so this is applied by hand: test cluster first, then prod.
--
-- Apply this BEFORE deploying the collector PR (a later PR; it does not exist yet). Nothing in
-- the app reads or writes this table today, so running it early is harmless. The collector is
-- designed to never throw into a request: if this table is missing, a flush fails, the error is
-- logged and the metrics are dropped. The admin API-monitoring screen would just show no data.
--
-- What a row is: one (hour, method, route pattern, status) bucket, aggregated in memory by the
-- collector and flushed every ~60 s. The route is the PATTERN (/api/exams/:id/start), never the
-- real URL, query string, user id, IP, body or header. Requests that match no route share one
-- route value, 'unmatched'. No PII is stored or derivable from this table.
--
-- Why UNIQUE (hour_start, method, route, status): the flush is an ADDITIVE upsert, so several
-- instances and restarts add to the same bucket instead of double-counting or overwriting.
-- The unique key is load-bearing, exactly like usage_counters: without it every flush inserts a
-- new row and the counts are split across duplicates. Shape of the flush statement, for the
-- collector PR (a row in the bulk VALUES list per bucket):
--   INSERT INTO api_metrics_hourly (hour_start, method, route, status, count, total_ms, max_ms,
--                                   b_lt100, b_lt300, b_lt1000, b_lt3000, b_lt10000, b_ge10000)
--   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
--   ON DUPLICATE KEY UPDATE count = count + VALUES(count), total_ms = total_ms + VALUES(total_ms),
--     max_ms = GREATEST(max_ms, VALUES(max_ms)), b_lt100 = b_lt100 + VALUES(b_lt100), ... (same for the other five)
--
-- Retention: the collector PR adds a daily cron that deletes rows with hour_start older than
-- API_METRICS_RETENTION_DAYS (default 30 in the spec; the collector defaults to 40). That env var is used by the later collector PR and is
-- NOT added to .env.example / DEPLOYMENT.md by this docs-only change.
--
-- Conventions copied from 2026-10-olympiad.sql / 2026-10-quota.sql:
--  * utf8mb4 / utf8mb4_unicode_ci, InnoDB.
--  * One CREATE TABLE IF NOT EXISTS with the keys inline: re-running it is a no-op (a standalone
--    CREATE INDEX would fail the second time with "Duplicate key name").
--  * No created_at / updated_at: rows are counters keyed by hour_start, and the model in the
--    collector PR will set timestamps: false.
--
-- Backfill: none. Counts start from the moment the collector is deployed. Rollback is at the bottom.

-- hour_start is the start of the hour in UTC (the Sequelize mysql dialect writes UTC), truncated
-- by the collector. method is the HTTP verb. route is capped at 191 chars so the unique key stays
-- well under the 3072-byte index limit with utf8mb4 (the collector truncates, never errors).
-- status is the HTTP status code (100-599), stored exactly: 4xx and 5xx counts come from it.
-- count / total_ms / max_ms: avg = total_ms / count. p50 / p95 are ESTIMATES from the six buckets.
-- Latency buckets (ms): b_lt100 < 100, b_lt300 < 300, b_lt1000 < 1000, b_lt3000 < 3000,
-- b_lt10000 < 10000, b_ge10000 >= 10000. Each request lands in exactly one.
CREATE TABLE IF NOT EXISTS api_metrics_hourly (
  id         BIGINT UNSIGNED   NOT NULL AUTO_INCREMENT,
  hour_start DATETIME          NOT NULL,
  method     VARCHAR(10)       NOT NULL,
  route      VARCHAR(191)      NOT NULL,
  status     SMALLINT UNSIGNED NOT NULL,
  count      INT UNSIGNED      NOT NULL DEFAULT 0,
  total_ms   BIGINT UNSIGNED   NOT NULL DEFAULT 0,
  max_ms     INT UNSIGNED      NOT NULL DEFAULT 0,
  b_lt100    INT UNSIGNED      NOT NULL DEFAULT 0,
  b_lt300    INT UNSIGNED      NOT NULL DEFAULT 0,
  b_lt1000   INT UNSIGNED      NOT NULL DEFAULT 0,
  b_lt3000   INT UNSIGNED      NOT NULL DEFAULT 0,
  b_lt10000  INT UNSIGNED      NOT NULL DEFAULT 0,
  b_ge10000  INT UNSIGNED      NOT NULL DEFAULT 0,
  PRIMARY KEY (id),
  UNIQUE KEY uq_apim_bucket (hour_start, method, route, status),
  KEY ix_apim_hour (hour_start)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
-- ix_apim_hour is for the retention DELETE (WHERE hour_start < ?). The leading column of
-- uq_apim_bucket is also hour_start, so the optimizer may use either; the narrow index is
-- the cheaper scan and the table is small, so both stay.

-- ── VERIFY ────────────────────────────────────────────────────────────────────
-- SHOW TABLES LIKE 'api_metrics_hourly';
-- SHOW COLUMNS FROM api_metrics_hourly;                           -- 14 columns
-- SHOW INDEX FROM api_metrics_hourly WHERE Key_name = 'uq_apim_bucket';   -- unique (hour_start, method, route, status), 4 rows
-- SHOW INDEX FROM api_metrics_hourly WHERE Key_name = 'ix_apim_hour';

-- ── ROLLBACK ──────────────────────────────────────────────────────────────────
-- The data is disposable (30 days of counters, no user data), so dropping loses nothing that
-- cannot be re-collected. Take the collector code back out first (or at least set it off), then:
-- DROP TABLE api_metrics_hourly;
