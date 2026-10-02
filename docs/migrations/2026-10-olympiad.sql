-- School Olympiad mocks — schema (docs/olympiad-design.md §5). ALL ADDITIVE.
-- Production runs DB_SYNC=none, so this is applied by hand: staging TiDB first.
--
-- !! ORDER MATTERS: APPLY THIS BEFORE DEPLOYING THE CODE. !!
-- Sequelize lists every model attribute in every SELECT. The ScheduledExam,
-- ExamAttempt and GeneratedExam models now carry the new columns, so a deploy
-- that lands before this file will 500 on every /exams route (Unknown column),
-- flag on or off. The olympiad_enabled flag does NOT protect against that.
-- server.js logs a "[schema] ... missing" line at boot if any piece is absent.
--
-- Backfill: none needed. Old rows read back as NULL / 'ai', which is the right
-- meaning ("not an olympiad paper", "live-generated").
-- Rollback (no data loss for non-olympiad rows) is at the bottom.

-- ── 1. question_bank ──────────────────────────────────────────────────────────
-- Ids are CHAR(36) BINARY, not the plain CHAR(36) of the design doc: that is what
-- Sequelize's UUID type creates for every existing table (users.id etc.), and
-- mixing a utf8mb4_unicode_ci id with a binary one is how "Illegal mix of
-- collations" errors get into joins.
-- created_at / updated_at are REQUIRED: config/database.js pins them globally.
CREATE TABLE IF NOT EXISTS question_bank (
  id             CHAR(36) BINARY NOT NULL,
  series_id      VARCHAR(30)  NOT NULL,
  class_level    TINYINT      NOT NULL,
  variant        VARCHAR(30)  NOT NULL DEFAULT 'level1',
  section_name   VARCHAR(80)  NOT NULL,
  language       VARCHAR(5)   NOT NULL DEFAULT 'en',
  q_type         VARCHAR(20)  NOT NULL DEFAULT 'MCQ',
  topic          VARCHAR(120)          DEFAULT NULL,
  question       TEXT         NOT NULL,
  question_hi    TEXT                  DEFAULT NULL,
  options        JSON                  DEFAULT NULL,
  options_hi     JSON                  DEFAULT NULL,
  correct        VARCHAR(16)  NOT NULL,
  solution       TEXT                  DEFAULT NULL,
  solution_hi    TEXT                  DEFAULT NULL,
  marks          FLOAT        NOT NULL DEFAULT 1,
  negative       FLOAT        NOT NULL DEFAULT 0,      -- signed: 0 or negative (scoring does score += negative)
  review_status  VARCHAR(20)  NOT NULL DEFAULT 'draft', -- draft|approved|rejected|suspended
  reviewed_by    CHAR(36) BINARY       DEFAULT NULL,
  reviewed_at    DATETIME              DEFAULT NULL,
  reject_reason  VARCHAR(255)          DEFAULT NULL,
  source_model   VARCHAR(50)           DEFAULT NULL,
  verifier_ok    TINYINT(1)   NOT NULL DEFAULT 0,
  content_hash   VARCHAR(64)  NOT NULL,
  times_served   INT          NOT NULL DEFAULT 0,
  flag_count     INT          NOT NULL DEFAULT 0,
  created_at     DATETIME     NOT NULL,
  updated_at     DATETIME     NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_bank_hash (content_hash),
  KEY ix_bank_pick (series_id, class_level, variant, section_name, review_status, language),
  KEY ix_bank_review (series_id, class_level, review_status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ── 2. question_flags ─────────────────────────────────────────────────────────
-- uq_flag_once is load-bearing: without it one user can flag a good question
-- into suspension alone.
CREATE TABLE IF NOT EXISTS question_flags (
  id               CHAR(36) BINARY NOT NULL,
  bank_question_id CHAR(36) BINARY NOT NULL,
  user_id          CHAR(36) BINARY NOT NULL,
  attempt_id       CHAR(36) BINARY          DEFAULT NULL,
  reason           VARCHAR(30)  NOT NULL,   -- wrong_answer|ambiguous|typo|off_syllabus|other
  note             VARCHAR(500)          DEFAULT NULL,
  status           VARCHAR(20)  NOT NULL DEFAULT 'open',  -- open|upheld|dismissed
  created_at       DATETIME     NOT NULL,
  updated_at       DATETIME     NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_flag_once (bank_question_id, user_id),
  KEY ix_flag_open (status, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ── 3. Additive columns on existing tables ────────────────────────────────────
-- Nullable or defaulted; online DDL on TiDB. Safe to re-run: ADD COLUMN IF NOT EXISTS is TiDB syntax
-- (docs.pingcap.com/tidb/stable/sql-statement-add-column). Stock MySQL 8 does NOT accept it: on a local
-- MySQL drop the "IF NOT EXISTS" and a second run then fails with "Duplicate column name", which is harmless.
ALTER TABLE scheduled_exams ADD COLUMN IF NOT EXISTS class_level   TINYINT     NULL AFTER exam_category_id;
ALTER TABLE scheduled_exams ADD COLUMN IF NOT EXISTS paper_variant VARCHAR(30) NULL AFTER difficulty;
ALTER TABLE exam_attempts   ADD COLUMN IF NOT EXISTS class_level   TINYINT     NULL AFTER exam_category_id;
ALTER TABLE exam_attempts   ADD COLUMN IF NOT EXISTS paper_variant VARCHAR(30) NULL AFTER difficulty;
ALTER TABLE generated_exams ADD COLUMN IF NOT EXISTS source        VARCHAR(20) NOT NULL DEFAULT 'ai';  -- 'ai' | 'bank'

-- ── 4. NOT applied by this change: users.class_level ──────────────────────────
-- Design §5.3 lists it, but nothing in this backend reads or writes it, and
-- adding it to the User model would put every authenticated request (the auth
-- middleware loads the user on each call) behind this migration. Run it only
-- when the profile PR that uses it lands:
--   ALTER TABLE users ADD COLUMN class_level TINYINT NULL;

-- ── 5. The feature flag ───────────────────────────────────────────────────────
-- Optional: a missing row already means OFF (utils/settings.js fails closed).
-- Do NOT set to 'true' until docs "bank readiness" in the PR description is met.
INSERT INTO app_settings (`key`, `value`, created_at, updated_at)
SELECT 'olympiad_enabled', 'false', NOW(), NOW()
WHERE NOT EXISTS (SELECT 1 FROM app_settings WHERE `key` = 'olympiad_enabled');
-- To switch on (takes effect within 60s):
--   UPDATE app_settings SET value = 'true'  WHERE `key` = 'olympiad_enabled';
-- Kill switch:
--   UPDATE app_settings SET value = 'false' WHERE `key` = 'olympiad_enabled';

-- ── ROLLBACK ──────────────────────────────────────────────────────────────────
-- Take the code back out first (or at least the models), then:
-- One DROP COLUMN per ALTER: TiDB rejects dropping several columns in one statement.
-- ALTER TABLE scheduled_exams DROP COLUMN class_level;
-- ALTER TABLE scheduled_exams DROP COLUMN paper_variant;
-- ALTER TABLE exam_attempts   DROP COLUMN class_level;
-- ALTER TABLE exam_attempts   DROP COLUMN paper_variant;
-- ALTER TABLE generated_exams DROP COLUMN source;
-- DROP TABLE question_flags;
-- DROP TABLE question_bank;
-- DELETE FROM app_settings WHERE `key` = 'olympiad_enabled';
