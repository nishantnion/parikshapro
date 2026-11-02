-- "Continue with Google" (feat/google-login). Production runs DB_SYNC=none, so this is applied by hand:
-- TEST CLUSTER FIRST, then production.
--
-- !! ORDER MATTERS: APPLY BOTH STATEMENTS BEFORE DEPLOYING THE CODE. !!
-- Sequelize lists every model attribute in every SELECT, and the auth middleware loads the user on every request.
-- The User model now carries google_sub, so a deploy that lands before this file returns "Unknown column" and
-- 500s EVERY authenticated route, login included.
--
-- google_sub is the Google account id (the `sub` of the ID token). NULL for every existing user and for anyone who never uses Google.
-- Nothing is backfilled. The unique index is load-bearing: it is what stops two accounts from owning one Google identity.
-- (MySQL / TiDB allow many NULLs in a unique index.) The old, never-written `google_id` column is left alone.

-- One statement per ALTER (TiDB). ADD COLUMN IF NOT EXISTS is TiDB syntax and makes a re-run a no-op; on plain
-- MySQL drop the "IF NOT EXISTS" and a second run fails with "Duplicate column name", which is harmless.
-- ── 1. The column ─────────────────────────────────────────────────────────────
ALTER TABLE users ADD COLUMN IF NOT EXISTS google_sub VARCHAR(64) NULL DEFAULT NULL;

-- ── 2. The unique index (run AFTER statement 1; a second run fails with "Duplicate key name", which is harmless) ──
CREATE UNIQUE INDEX uq_users_google_sub ON users (google_sub);

-- ── Verify ────────────────────────────────────────────────────────────────────
--   SHOW COLUMNS FROM users LIKE 'google_sub';                  -- varchar(64), Null YES, Default NULL
--   SHOW INDEX FROM users WHERE Key_name = 'uq_users_google_sub';   -- Non_unique 0
--   SELECT COUNT(*) FROM users WHERE google_sub IS NOT NULL;    -- 0 right after the migration

-- ── ROLLBACK ──────────────────────────────────────────────────────────────────
-- Take the code back out first (the model selects the column), then:
-- DROP INDEX uq_users_google_sub ON users;
-- ALTER TABLE users DROP COLUMN google_sub;
-- Accounts created through Google keep working with a password once they use "Forgot password"; until then their stored password is a random hash nobody knows.
