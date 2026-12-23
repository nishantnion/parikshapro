// GET /api/contests tells the UI whether contests are switched on (contests_enabled), so it can show a "not running"
// state and hide the menu entry. Off is the default and answers an empty list; on lists the public statuses only.
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'contests-flag-'));
process.env.QA_SQLITE_FILE = path.join(scratch, 'qa.sqlite');
process.env.JWT_SECRET = 'x'; process.env.JWT_REFRESH_SECRET = 'y';
require('./sqlite-db.js');
const M = require('../models');
const express = require('express');
const { invalidateSetting } = require('../utils/settings');

let server, base;
const list = async () => { const r = await fetch(`${base}/`); return { status: r.status, json: await r.json() }; };
const setFlag = async (v) => { await M.AppSetting.upsert({ key: 'contests_enabled', value: v }); invalidateSetting('contests_enabled'); };

before(async () => {
  await M.sequelize.sync({ force: true });
  const app = express(); app.use(express.json()); app.use('/api/contests', require('../routes/misc').contestRouter);
  server = await new Promise(r => { const s = app.listen(0, () => r(s)); });
  base = `http://127.0.0.1:${server.address().port}/api/contests`;
  await M.Contest.create({ title: 'Live one', scheduled_at: new Date(), status: 'live', enrollment_fee: 11 });
  await M.Contest.create({ title: 'Draft cancelled', scheduled_at: new Date(), status: 'cancelled' });
});
after(async () => { server.close(); await M.sequelize.close(); try { fs.rmSync(scratch, { recursive: true, force: true }); } catch {} });

test('flag off (the default): empty list and contests_enabled false, never the live paid contest', async () => {
  const r = await list();
  assert.strictEqual(r.status, 200); assert.deepStrictEqual(r.json, { contests: [], contests_enabled: false });
  await setFlag('false');
  assert.deepStrictEqual((await list()).json, { contests: [], contests_enabled: false });
});
test('flag on: contests_enabled true and only public statuses are listed', async () => {
  await setFlag('true');
  const r = await list();
  assert.strictEqual(r.json.contests_enabled, true);
  assert.deepStrictEqual(r.json.contests.map(c => c.title), ['Live one']);
});
