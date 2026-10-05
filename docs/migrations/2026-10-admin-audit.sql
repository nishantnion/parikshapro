-- Admin audit log (docs/admin-portal.md §5, founder decision #5: keep forever). ADDITIVE.
-- Production runs DB_SYNC=none, so this is applied by hand: test cluster first, then prod.
--
-- !! ORDER MATTERS: APPLY THIS BEFORE DEPLOYING `feat/admin-audit`. !!
-- That code writes one row here for every audited admin write. Money / role / plan / credit
-- changes write the row in the SAME transaction as the change and FAIL CLOSED: if this table
-- is missing, those admin actions return 500 and change nothing. Other writes (contests, forum,
-- bank, flags, broadcast) log the error and carry on. Nothing in the app reads this table until
-- that code is deployed, so running this file early is harmless.
--
-- Append-only: no API updates or deletes a row, so there is no updated_at column. Rows hold
-- ids and field-level before/after only. NEVER names, emails, tokens or message bodies.
-- Account deletion must not touch this table.
--
-- Backfill: none. Rollback is at the bottom.

-- Conventions copied from 2026-10-olympiad.sql:
--  * ids are CHAR(36) BINARY (what Sequelize's UUID type creates for users.id etc.); a plain
--    utf8mb4_unicode_ci id mixed with a binary one gives "Illegal mix of collations" in joins.
--  * No foreign key on actor_id: the log must outlive the user row.
--  * target_id is VARCHAR(64), not CHAR(36): some targets are not UUIDs (an app_settings key).
--  * created_at is DATETIME(3): admin writes can land in the same second and the list is
--    newest-first, so milliseconds keep the order stable. Sequelize writes milliseconds already.
--  * changes is JSON: { "field": [before, after] } for changed, allow-listed fields only.
--  * Indexes are inline KEYs, so the whole file is one CREATE TABLE IF NOT EXISTS and re-runs
--    cleanly (a standalone CREATE INDEX would fail with "Duplicate key name" the second time).
CREATE TABLE IF NOT EXISTS admin_audit_log (
  id          CHAR(36) BINARY NOT NULL,
  created_at  DATETIME(3)  NOT NULL,
  actor_id    CHAR(36) BINARY NOT NULL,
  actor_role  VARCHAR(20)  NOT NULL,                  -- role at the time: admin | superadmin
  action      VARCHAR(48)  NOT NULL,                  -- user.update, contest.create, bank.review, ...
  target_type VARCHAR(32)  NOT NULL,                  -- user, contest, forum_post, bank_question, flag, broadcast, ...
  target_id   VARCHAR(64)           DEFAULT NULL,
  changes     JSON                  DEFAULT NULL,
  reason      VARCHAR(255)          DEFAULT NULL,
  PRIMARY KEY (id),
  KEY ix_audit_created (created_at),
  KEY ix_audit_actor (actor_id, created_at),
  KEY ix_audit_target (target_type, target_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ── VERIFY ────────────────────────────────────────────────────────────────────
-- SHOW TABLES LIKE 'admin_audit_log';
-- SHOW COLUMNS FROM admin_audit_log;                             -- 9 columns, no updated_at
-- SHOW INDEX FROM admin_audit_log WHERE Key_name <> 'PRIMARY';   -- ix_audit_created, ix_audit_actor (2 cols), ix_audit_target (2 cols)

-- ── ROLLBACK ──────────────────────────────────────────────────────────────────
-- Only while the code that writes here is NOT deployed. Once it is, dropping the table makes
-- every user PATCH (role / plan / credits / verified) return 500, by design. Take the code
-- back out first, then:
-- DROP TABLE admin_audit_log;
-- Audit rows are the only record of who changed what. If the table already holds rows you want
-- to keep, rename it instead:
-- RENAME TABLE admin_audit_log TO admin_audit_log_old;
