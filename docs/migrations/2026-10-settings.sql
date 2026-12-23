-- Runtime switches the founder flips with one statement, no redeploy.
-- Read through backend/utils/settings.js: 60s cache, and a missing row or an
-- unreachable database means OFF, so a database problem can never switch a
-- feature on by accident.
CREATE TABLE IF NOT EXISTS app_settings (
  `key`       VARCHAR(64)  NOT NULL,
  `value`     VARCHAR(255) NOT NULL,
  created_at  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`key`)
);

-- Everything starts OFF. Rows are optional (no row == off) but make the state visible.
INSERT IGNORE INTO app_settings (`key`, `value`) VALUES
  ('contests_enabled',   'false'),
  ('mentorship_enabled', 'false');

-- To switch one on (takes effect within ~60 seconds):
--   UPDATE app_settings SET `value` = 'true' WHERE `key` = 'contests_enabled';
