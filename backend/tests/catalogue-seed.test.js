// config/seed.js on the SQLite harness: it writes one row per catalogue exam, and a re-seed refreshes only the pattern
// (never name_hi / icon / color / subject / is_active), exactly like docs/migrations/2026-10-exam-catalogue.sql.
const { test } = require('node:test');
const assert = require('node:assert');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'catalogue-seed-'));
process.env.QA_SQLITE_FILE = path.join(scratch, 'qa.sqlite');
process.env.JWT_SECRET = 'x'; process.env.JWT_REFRESH_SECRET = 'y';
require('./sqlite-db.js');
const M = require('../models');
const { EXAMS, categoryRow } = require('../config/examCatalogue');
const seed = () => { const r = spawnSync(process.execPath, ['-r', './tests/sqlite-db.js', 'config/seed.js'], { cwd: path.join(__dirname, '..'), env: process.env, encoding: 'utf8' }); assert.strictEqual(r.status, 0, r.stdout + r.stderr); };

test('seed writes every catalogue exam; a re-seed fixes a stale pattern but keeps card fields and is_active', async () => {
  seed();
  assert.strictEqual(await M.ExamCategory.count(), Object.keys(EXAMS).length);
  const jee = (await M.ExamCategory.findByPk('jee')).toJSON();
  const want = categoryRow('jee');
  assert.strictEqual(jee.total_questions, 75);
  assert.deepStrictEqual(jee.sections_config, want.sections_config);
  assert.strictEqual(jee.name_hi, want.name_hi);

  // an operator edits the card, hides the exam, and the pattern drifts (as prod's stale rows have)
  await M.ExamCategory.update({ icon: 'X', color: '#000000', subject: 'Custom', name_hi: 'कस्टम', is_active: false, total_questions: 90, duration_minutes: 200 }, { where: { id: 'jee' } });
  seed();
  const again = (await M.ExamCategory.findByPk('jee')).toJSON();
  assert.strictEqual(again.total_questions, 75); assert.strictEqual(again.duration_minutes, 180);   // pattern refreshed
  assert.deepStrictEqual([again.icon, again.color, again.subject, again.name_hi, again.is_active], ['X', '#000000', 'Custom', 'कस्टम', false]);   // left alone
  assert.strictEqual(await M.ExamCategory.count(), Object.keys(EXAMS).length);
  await M.sequelize.close();
  try { fs.rmSync(scratch, { recursive: true, force: true }); } catch {}
});
