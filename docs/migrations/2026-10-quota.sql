-- AI daily quota (PR #8). Counters are keyed by (scope, metric, day).
-- The UNIQUE index is load-bearing: reserve() uses findOrCreate and depends on
-- a unique-constraint error to resolve a race on the first request of the day.
CREATE TABLE IF NOT EXISTS usage_counters (
  id          CHAR(36) BINARY NOT NULL,
  scope       VARCHAR(64) NOT NULL,
  metric      VARCHAR(32) NOT NULL,
  day         DATE        NOT NULL,
  count       INT         NOT NULL DEFAULT 0,
  created_at  DATETIME    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at  DATETIME    NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY usage_counters_scope_metric_day (scope, metric, day)
);
