-- ONE-OFF DATA CLEANUP, applied by hand AFTER the privacy PR is deployed. Not a schema change.
--
-- Before that PR, two kinds of notification embedded another student's FULL name (often a child):
--   * type 'referral_bonus'            "<full name> joined using your code. +1 free test ..."
--   * type 'system', title "... New reply on your post"
--                                      "<full name> replied to "<post title>..."
-- New rows carry the masked form ("Aarav S."). The old rows cannot be reliably re-masked in SQL
-- (names are free text, in any script), so this DELETES them instead of rewriting them. The
-- cost is that a user loses a few old inbox entries; the bonus test credit itself is on the
-- user row and is not affected. Push messages already delivered to phones cannot be recalled.
--
-- Set @deployed_at to the moment the new backend went live (UTC, as stored in created_at).
-- Only rows created BEFORE that are deleted, so re-running it is harmless (idempotent) and
-- never removes a masked notification.
--
-- Preview first (read-only):
--   SELECT type, COUNT(*) FROM notifications WHERE created_at < @deployed_at AND (type = 'referral_bonus' OR (type = 'system' AND title LIKE '%New reply on your post')) GROUP BY type;
SET @deployed_at = '2026-10-05 00:00:00';   -- EDIT ME: the deploy time of the masking release

DELETE FROM notifications
 WHERE created_at < @deployed_at
   AND (type = 'referral_bonus'
        OR (type = 'system' AND title LIKE '%New reply on your post'));
