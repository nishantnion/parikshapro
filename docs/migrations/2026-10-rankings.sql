-- Rankings (feat/rankings). Production runs DB_SYNC=none, so this is applied by hand.
-- MySQL / TiDB. Run once per cluster (test first). Safe on a live table: both columns are
-- added with a default, and the index build is online.

ALTER TABLE users
  ADD COLUMN state VARCHAR(40) NULL DEFAULT NULL,
  ADD COLUMN rank_hidden BOOLEAN NOT NULL DEFAULT 0;

CREATE INDEX ix_exam_attempts_exam_status ON exam_attempts (exam_category_id, status);

-- Rollback, if ever needed:
--   DROP INDEX ix_exam_attempts_exam_status ON exam_attempts;
--   ALTER TABLE users DROP COLUMN state, DROP COLUMN rank_hidden;
