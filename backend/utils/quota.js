// Daily spend controls. These replace the users.test_mode allow-list, which was
// never a quota — it was the founder personally approving every signup with a
// SQL statement, and a ceiling of exactly as many users as he had time to type.
//
// Two limits, both reset at 06:00 IST because an aspirant's day starts in the
// morning, not at midnight UTC. (A third, papers per user per day, was removed:
// a student can use every test they have in one day. The 'papers' metric is no
// longer written; old rows are harmless.)
//   - AI requests globally per day   (protects the provider's free tier)
//   - fallback spend globally per day (protects the prepaid Anthropic balance)
const { Op } = require('sequelize');
const { UsageCounter, sequelize } = require('../models');

// 06:00 IST is 00:30 UTC, so a timestamp belongs to the bucket dated
// (now - 30 minutes) in UTC. At 05:59 IST that is still yesterday's quota.
const bucketDay = () => new Date(Date.now() - 30 * 60 * 1000).toISOString().slice(0, 10);

// When the current bucket ends, for the retry_at the client shows the user.
const nextReset = () => {
  const d = new Date(Date.now() - 30 * 60 * 1000);
  d.setUTCDate(d.getUTCDate() + 1);
  d.setUTCHours(0, 30, 0, 0);
  return d.toISOString();
};

// Reserve one unit against a limit, atomically.
//
// Increment first, then check — never read-then-write. Two concurrent starts
// would both read 0, both pass a cap of 1, and both generate. Incrementing
// first means the loser sees 2, puts its unit back and is refused. The same
// reason /payments/verify claims a transaction with a conditional UPDATE
// rather than checking its status and then setting it.
const reserve = async ({ scope, metric, cap, amount = 1 }) => {
  if (!Number.isFinite(cap) || cap <= 0) return { ok: false, used: 0, cap };
  const day = bucketDay();
  const [row] = await UsageCounter.findOrCreate({
    where: { scope, metric, day },
    defaults: { count: 0 },
  });
  await row.increment('count', { by: amount });
  await row.reload();
  if (row.count > cap) {
    await row.decrement('count', { by: amount });
    return { ok: false, used: row.count, cap, day };
  }
  // The caller gets the day back so a later release lands in the bucket the
  // reservation was actually made in. A generation that starts at 05:59 IST and
  // fails at 06:01 would otherwise refund a unit it never spent today, and drive
  // the fresh global counter negative.
  return { ok: true, used: row.count, cap, day };
};

// Give a reservation back — the work it was reserved for did not happen.
//
// `day` defaults to the current bucket but should be passed back from the
// matching reserve(), so a release that straddles 06:00 IST credits the bucket
// that was debited. The `count >= n` guard makes it a floor at zero: a double
// release, or a release for a bucket that has since rolled, cannot leave a
// negative counter that would silently hand out free capacity all day.
const release = async ({ scope, metric, amount = 1, day = bucketDay() }) => {
  const n = Math.max(1, Math.floor(Number(amount) || 1));
  await UsageCounter.update(
    { count: sequelize.literal(`count - ${n}`) },
    { where: { scope, metric, day, count: { [Op.gte]: n } } },
  );
};

const usage = async ({ scope, metric }) => {
  const row = await UsageCounter.findOne({ where: { scope, metric, day: bucketDay() } });
  return row ? row.count : 0;
};

module.exports = { reserve, release, usage, bucketDay, nextReset };
