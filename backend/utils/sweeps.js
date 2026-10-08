// Status sweeps run by the 5-minute cron in server.js, kept here so they can be tested without starting a server.
const { Op } = require('sequelize');

// A paper being built holds its scheduled row at 'generating' (routes/exams.js /:id/start). A start request that crashed,
// timed out or lost its server never hands the row back, and a row left 'generating' is hidden from Home and Scheduled and
// is never picked up by any other sweep. /start itself treats a claim older than START_CLAIM_MS (10 min, routes/exams.js; it must stay longer
// than the longest generation, 8 min) as dead; this returns rows older than STUCK_GENERATING_MS to 'active'. It must be AT LEAST the claim window
// (tests/sweep-generating.test.js asserts it): a sweep that fired inside the window would hand a row back while its request is still building the paper so the student sees the test again and can retry. Active is right whether
// or not a GeneratedExam was already stored: /start reuses a stored paper and only builds one when none exists.
// Run before the expiry sweep, so a row whose window has also passed goes on to 'expired' in the same tick.
const STUCK_GENERATING_MS = 10 * 60 * 1000;
const releaseStuckGenerating = async (now = new Date()) => {
  const { ScheduledExam } = require('../models');
  const [n] = await ScheduledExam.update({ status: 'active' }, { where: { status: 'generating', updated_at: { [Op.lt]: new Date(now.getTime() - STUCK_GENERATING_MS) } } });
  if (n) console.log(`[cron] released ${n} scheduled exam(s) stuck in 'generating'`);
  return n;
};

module.exports = { releaseStuckGenerating, STUCK_GENERATING_MS };
