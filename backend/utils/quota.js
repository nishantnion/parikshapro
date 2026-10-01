// Daily spend controls. These replace the users.test_mode allow-list, which was
// never a quota — it was the founder personally approving every signup with a
// SQL statement, and a ceiling of exactly as many users as he had time to type.
//
// Three limits, all reset at 06:00 IST because an aspirant's day starts in the
// morning, not at midnight UTC:
//   - papers per user per day        (1 free, 3 paid — from PLANS.daily_cap)
//   - AI requests globally per day   (protects the provider's free tier)
//   - fallback spend globally per day (protects the prepaid Anthropic balance)
const { UsageCounter } = require('../models');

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
    return { ok: false, used: row.count, cap };
  }
  return { ok: true, used: row.count, cap };
};

// Give a reservation back — the work it was reserved for did not happen.
const release = async ({ scope, metric, amount = 1 }) => {
  const row = await UsageCounter.findOne({ where: { scope, metric, day: bucketDay() } });
  if (row) await row.decrement('count', { by: amount });
};

const usage = async ({ scope, metric }) => {
  const row = await UsageCounter.findOne({ where: { scope, metric, day: bucketDay() } });
  return row ? row.count : 0;
};

module.exports = { reserve, release, usage, bucketDay, nextReset };
