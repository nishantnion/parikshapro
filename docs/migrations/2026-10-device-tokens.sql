-- Push device tokens (FCM). ADDITIVE and idempotent: CREATE TABLE IF NOT EXISTS, so it is safe to run even if
-- the table already exists (e.g. it was created earlier by a DB_SYNC run). Production runs DB_SYNC=none, so this is
-- applied by hand: test cluster first, then prod.
--
-- Why this file exists: models/index.js defines DeviceToken (table device_tokens) and several routes read it, but no
-- migration created it. Without the table, device registration fails and the admin broadcast failed at its
-- DeviceToken.findAll (fixed to skip push, but push still cannot work until this table exists).
-- Nothing here turns push on by itself: it also needs the FCM env vars (see DEPLOYMENT.md push section).
--
-- Columns/keys mirror the model exactly:
--  * ids are CHAR(36) BINARY (same as users.id).
--  * token is VARCHAR(4096) with a UNIQUE prefix index of 191 chars (uq_device_tokens_token), as the model declares.
--    That is a PREFIX unique key: two tokens sharing their first 191 characters would collide. FCM tokens are
--    ~150-170 chars, so in practice the key is on the whole token; the model has the same limitation.
--  * No foreign key on user_id (account deletion removes rows explicitly).
CREATE TABLE IF NOT EXISTS device_tokens (
  id           CHAR(36) BINARY NOT NULL,
  user_id      CHAR(36) BINARY NOT NULL,
  token        VARCHAR(4096)   NOT NULL,
  platform     ENUM('android','ios','web') NOT NULL DEFAULT 'android',
  last_seen_at DATETIME                 DEFAULT NULL,
  created_at   DATETIME        NOT NULL,
  updated_at   DATETIME        NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_device_tokens_token (token(191)),
  KEY ix_device_tokens_user (user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ── VERIFY ────────────────────────────────────────────────────────────────────
-- SHOW TABLES LIKE 'device_tokens';
-- SHOW COLUMNS FROM device_tokens;                              -- 7 columns
-- SHOW INDEX FROM device_tokens WHERE Key_name <> 'PRIMARY';    -- uq_device_tokens_token (sub_part 191), ix_device_tokens_user

-- ── ROLLBACK ──────────────────────────────────────────────────────────────────
-- Rows are re-created when devices re-register, so dropping loses only the current push targets:
-- DROP TABLE device_tokens;
