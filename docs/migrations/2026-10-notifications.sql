-- Two new notification types: "your paper is ready" and "you left a test open".
-- The model declares both; the production ENUM does not, so without this the
-- inserts fail. They are wrapped in try/catch, so nothing else breaks — the
-- pushes are simply inert until this runs.
--
-- Existing rows are untouched; nothing to backfill.
ALTER TABLE notifications MODIFY COLUMN type
  ENUM('exam_reminder','result_ready','contest_result','plan_expiry',
       'referral_bonus','badge_earned','system','exam_ready','test_unfinished')
  DEFAULT 'system';
