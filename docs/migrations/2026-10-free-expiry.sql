-- Free tests expire 30 days after registration (feat/pricing-v2). Production runs DB_SYNC=none, so this is
-- applied by hand: test cluster first, then prod.
--
-- !! ORDER MATTERS: APPLY STATEMENT 1 BEFORE DEPLOYING THE CODE. !!
-- Sequelize lists every model attribute in every SELECT, and the auth middleware loads the user on every request.
-- The User model now carries free_tests_expire_at, so a deploy that lands before this file returns
-- "Unknown column" and 500s EVERY authenticated route, including login.
--
-- NULL means "no expiry". That is the safe default in both directions: an old user who is somehow not backfilled
-- is never cut off, and a user who buys a pack has the column set back to NULL by the code (payments.js
-- activatePlan), so purchased tests never expire.

-- ── 1. The column ─────────────────────────────────────────────────────────────
-- One statement per ALTER (TiDB). ADD COLUMN IF NOT EXISTS is TiDB syntax and makes a re-run a no-op; on plain
-- MySQL drop the "IF NOT EXISTS" and a second run fails with "Duplicate column name", which is harmless.
ALTER TABLE users ADD COLUMN IF NOT EXISTS free_tests_expire_at DATETIME NULL DEFAULT NULL;

-- ── 2. Backfill the existing free users (data; run AFTER statement 1) ─────────
-- Gives every existing free account 30 days from NOW, so the beta users are not cut off the moment this deploys.
-- Only rows with no value yet, so a re-run never moves a deadline that was already set, and only plan_type = 'free':
-- anyone who has bought a pack keeps NULL (never expires). Deleted-account placeholders (plan_type free, 0 tests)
-- get a date too, which is harmless: they hold nothing to spend.
-- Run it once, right before or right after the deploy; running it long before shortens the window.
UPDATE users SET free_tests_expire_at = NOW() + INTERVAL 30 DAY WHERE plan_type = 'free' AND free_tests_expire_at IS NULL;

-- ── Verify ────────────────────────────────────────────────────────────────────
--   SHOW COLUMNS FROM users LIKE 'free_tests_expire_at';
--   SELECT COUNT(*) FROM users WHERE plan_type = 'free' AND free_tests_expire_at IS NULL;   -- 0 right after step 2
--   SELECT COUNT(*) FROM users WHERE plan_type <> 'free' AND free_tests_expire_at IS NOT NULL;  -- 0: paid never expires

-- ── ROLLBACK ──────────────────────────────────────────────────────────────────
-- Take the code back out first (the model selects the column), then:
-- ALTER TABLE users DROP COLUMN free_tests_expire_at;
-- To lift the expiry without removing the column (everyone's free tests become permanent again):
-- UPDATE users SET free_tests_expire_at = NULL;
