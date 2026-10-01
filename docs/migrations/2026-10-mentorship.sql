-- Mentorship: two new tables. Purely additive — no existing table or enum is touched
-- (notifications.type is NOT extended; mentorship notifications reuse type 'system').
-- Production runs DB_SYNC=none, so run this by hand BEFORE deploying the code that
-- reads these tables. Safe to re-run (IF NOT EXISTS). Dev/test DBs on DB_SYNC=alter
-- create the same tables from backend/models/index.js and need nothing.
--
-- No FOREIGN KEY constraints, on purpose: the models declare their associations with
-- constraints:false, so schema and code agree, and a mentor/user can be removed without
-- a cascade surprise. user_id / mentor_id are plain indexed columns.

CREATE TABLE IF NOT EXISTS mentors (
  id          CHAR(36) BINARY NOT NULL,
  name        VARCHAR(100)    NOT NULL,
  headline    VARCHAR(160)             DEFAULT '',
  bio         TEXT,
  exams       JSON,                          -- array of exam_categories.id, e.g. ["jee","neet"]
  languages   JSON,                          -- array of strings, e.g. ["English","Hindi"]
  experience  VARCHAR(200)             DEFAULT '',  -- free text written by the admin, not verified
  is_active   TINYINT(1)               DEFAULT 1,
  photo_url   VARCHAR(500)             DEFAULT NULL,
  created_at  DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at  DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS mentor_requests (
  id          CHAR(36) BINARY NOT NULL,
  user_id     CHAR(36) BINARY NOT NULL,
  mentor_id   CHAR(36) BINARY NOT NULL,
  message     TEXT            NOT NULL,
  status      ENUM('pending','accepted','declined','completed') NOT NULL DEFAULT 'pending',
  admin_note  TEXT                     DEFAULT NULL,   -- private to admins, never sent to students
  -- "<user_id>:<mentor_id>" while status = 'pending', NULL otherwise. The UNIQUE index below
  -- is the guard against two pending requests for the same (student, mentor) pair, even under
  -- a double-tap race. (MySQL/TiDB have no partial unique index; NULLs never collide.)
  pending_key VARCHAR(80)              DEFAULT NULL,
  created_at  DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at  DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_mentor_requests_pending (pending_key),
  KEY ix_mentor_requests_user (user_id),
  KEY ix_mentor_requests_status (status)
);

-- The feature flag lives in app_settings (created by the contests migration). There is
-- nothing to insert: a missing row means OFF. To turn mentorship on, once at least one
-- real mentor exists:
--   INSERT INTO app_settings (`key`, `value`) VALUES ('mentorship_enabled', 'true')
--     ON DUPLICATE KEY UPDATE `value` = 'true';
-- and to turn it off again:
--   UPDATE app_settings SET `value` = 'false' WHERE `key` = 'mentorship_enabled';
