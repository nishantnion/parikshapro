// The cron sweep that returns scheduled exams stuck in 'generating' (a crashed /start) to 'active'.
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'sweep-gen-'));
process.env.QA_SQLITE_FILE = path.join(scratch, 'qa.sqlite');
process.env.JWT_SECRET = 'x'; process.env.JWT_REFRESH_SECRET = 'y';
require('./sqlite-db.js');
const M = require('../models');
const { releaseStuckGenerating } = require('../utils/sweeps');

let u;
const row = async (status, minutesAgo, extra = {}) => {
  const r = await M.ScheduledExam.create({ user_id: u.id, exam_category_id: 'jee', scheduled_at: new Date(), expires_at: new Date(Date.now() + 7200000), status, ...extra });
  await M.sequelize.query('UPDATE scheduled_exams SET updated_at = :t WHERE id = :id', { replacements: { t: new Date(Date.now() - minutesAgo * 60000).toISOString().replace('T', ' ').replace('Z', ' +00:00'), id: r.id } });   // raw: Sequelize would stamp updated_at itself; same text format it stores on SQLite
  return r.id;
};
const status = async (id) => (await M.ScheduledExam.findByPk(id)).status;

before(async () => {
  await M.sequelize.sync({ force: true });
  u = await M.User.create({ name: 'Sweep Student', email: 'sweep@example.test', password_hash: 'x', is_verified: true, referral_code: 'SWP1' });
});
after(async () => { await M.sequelize.close(); try { fs.rmSync(scratch, { recursive: true, force: true }); } catch {} });

test('a row stuck in generating for over 10 minutes goes back to active; a recent claim and other statuses are untouched', async () => {
  const stuck = await row('generating', 11), recent = await row('generating', 3), pending = await row('pending', 60), done = await row('completed', 60), active = await row('active', 60);
  assert.strictEqual(await releaseStuckGenerating(), 1);
  assert.strictEqual(await status(stuck), 'active');
  assert.strictEqual(await status(recent), 'generating', 'a live /start (under 10 minutes) must not be taken from it');
  assert.strictEqual(await status(pending), 'pending'); assert.strictEqual(await status(done), 'completed'); assert.strictEqual(await status(active), 'active');
  assert.strictEqual(await releaseStuckGenerating(), 0, 'running it again changes nothing');
});

test('a stuck row whose paper was already stored also goes to active (the next start reuses the stored paper)', async () => {
  const id = await row('generating', 30);
  await M.GeneratedExam.create({ scheduled_exam_id: id, exam_data: { questions: [] }, total_marks: 0 });
  assert.strictEqual(await releaseStuckGenerating(), 1);
  assert.strictEqual(await status(id), 'active');
  assert.strictEqual(await M.GeneratedExam.count({ where: { scheduled_exam_id: id } }), 1, 'the stored paper is kept');
});

test('the boundary is the injected clock: exactly 10 minutes is not yet stuck', async () => {
  const id = await row('generating', 10);
  assert.strictEqual(await releaseStuckGenerating(new Date(Date.now() - 60000)), 0);
  assert.strictEqual(await status(id), 'generating');
  assert.strictEqual(await releaseStuckGenerating(new Date(Date.now() + 60000)), 1);
});

test('the sweep never fires inside the /start claim window: STUCK_GENERATING_MS >= START_CLAIM_MS (and the claim outlives the longest generation)', () => {
  const { STUCK_GENERATING_MS } = require('../utils/sweeps');
  const { START_CLAIM_MS, GENERATION_TIMEOUT_MAX_MS } = require('../routes/exams');
  assert.ok(STUCK_GENERATING_MS >= START_CLAIM_MS, `${STUCK_GENERATING_MS} < ${START_CLAIM_MS}`);
  assert.ok(START_CLAIM_MS > GENERATION_TIMEOUT_MAX_MS);
});
