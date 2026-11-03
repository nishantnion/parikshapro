-- Server-owned exam clock (fix/server-exam-deadline). Production runs DB_SYNC=none, so this is applied by hand:
-- TEST CLUSTER FIRST, then production.
--
-- !! ORDER MATTERS: APPLY THIS BEFORE DEPLOYING THE CODE. !!
-- Sequelize lists every model attribute in every SELECT. The ExamAttempt model now carries opened_at, so a deploy that lands before
-- this file returns "Unknown column" from every exam route (start, progress, submit, results, abandon, dashboard).
--
-- opened_at is the moment the question paper was FIRST DELIVERED to a client (POST /exams/:id/start for an old client, POST
-- /exams/attempts/:id/begin for a new one; a first autosave sets it too if nothing did). The exam deadline is
-- opened_at + the paper's duration + a 90 s grace. NULL = the paper was never delivered = NO deadline.
--
-- BACKFILL: none, on purpose. Every existing in_progress attempt has opened_at NULL, so it has no deadline until the next time it is
-- delivered (/start) or autosaved (/progress), which stamps opened_at = now. Submitted attempts keep NULL forever and nothing reads it.

-- One statement per ALTER (TiDB). ADD COLUMN IF NOT EXISTS is TiDB syntax and makes a re-run a no-op; on plain
-- MySQL drop the "IF NOT EXISTS" and a second run fails with "Duplicate column name", which is harmless.
ALTER TABLE exam_attempts ADD COLUMN IF NOT EXISTS opened_at DATETIME NULL DEFAULT NULL;

-- ── Verify ────────────────────────────────────────────────────────────────────
--   SHOW COLUMNS FROM exam_attempts LIKE 'opened_at';                          -- datetime, Null YES, Default NULL
--   SELECT COUNT(*) FROM exam_attempts WHERE opened_at IS NOT NULL;            -- 0 right after the migration

-- ── ROLLBACK ──────────────────────────────────────────────────────────────────
-- Take the code back out first (the model selects the column), then:
-- ALTER TABLE exam_attempts DROP COLUMN opened_at;
