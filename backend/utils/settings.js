// Runtime flags the founder can flip with one SQL statement, no redeploy.
//
// Deliberately a table rather than an env var: an env var change on Northflank
// means a redeploy, and the whole point of this flag is that contests can be
// switched on the moment they are ready without shipping anything.
//
// Design: docs/contest-design.md §2.
const CACHE_TTL_MS = 60 * 1000;

// key -> { value, at }. A flip takes effect within a minute, and the standing
// cost of the flag is at most one primary-key read per minute under any load.
const cache = new Map();

const getSetting = async (key, fallback) => {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) return hit.value;

  try {
    const { AppSetting } = require('../models');
    const row = await AppSetting.findByPk(key);
    const value = row ? row.value : fallback;
    cache.set(key, { value, at: Date.now() });
    return value;
  } catch (err) {
    // A cold or unreachable cluster must not decide this. Serve the last known
    // value if we have one; otherwise the caller's fallback. Every caller's
    // fallback is the OFF position, so a database problem can never switch a
    // feature on by accident — an unannounced contest going live is the one
    // failure mode worth engineering against.
    console.error(`[settings] read failed for "${key}":`, err.message);
    return hit ? hit.value : fallback;
  }
};

const contestsEnabled = async () => (await getSetting('contests_enabled', 'false')) === 'true';

// Same switch, same fail-closed rule, for mentorship (docs/mentorship.md). Off
// until the founder has added at least one real mentor and flips it:
//   INSERT INTO app_settings (`key`, `value`) VALUES ('mentorship_enabled', 'true');
const mentorshipEnabled = async () => (await getSetting('mentorship_enabled', 'false')) === 'true';

// docs/olympiad-design.md. Fails closed like contests: a missing row, a cold DB
// or any value other than the literal 'true' leaves olympiad OFF.
const olympiadEnabled = async () => (await getSetting('olympiad_enabled', 'false')) === 'true';

// Lets a write path drop its own cached value so an admin toggle is immediate
// for the process that made it, rather than waiting out the TTL.
const invalidateSetting = (key) => cache.delete(key);

module.exports = { getSetting, contestsEnabled, mentorshipEnabled, olympiadEnabled, invalidateSetting };
