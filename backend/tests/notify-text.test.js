// Text the server writes into notifications: times are IST (the host runs UTC), and "paper ready" says a test is already used.
process.env.TZ = 'UTC';   // the production host's zone; on a developer machine in IST the old bug would not show
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const f = require('./exam-fixture');
f.install(before, after);
const { M, urls, newUser, call, sched, start } = f;

const lastNote = async (u, type) => (await M.Notification.findAll({ where: { user_id: u.id, type }, order: [['created_at', 'DESC']] }))[0];

test('a scheduled-test notification states the time in IST, not the server UTC', async () => {
  const { u, token } = await newUser();
  // 03:36 UTC is 09:06 IST. The old text used the host zone and said 3:36 am.
  const at = new Date(Date.now() + 3 * 86400000); at.setUTCHours(3, 36, 0, 0);
  const r = await call(token, 'POST', `${urls.exams}/schedule`, { exam_category_id: 'jee', difficulty: 'Easy', scheduled_at: at.toISOString() });
  assert.strictEqual(r.status, 201, JSON.stringify(r.json));
  const n = await lastNote(u, 'exam_reminder');
  assert.match(n.body, /9:06 am IST/, n.body);
  assert.doesNotMatch(n.body, /3:36/, n.body);
});

test('the "paper is ready" notification says the test is used when payments are live, and stays plain otherwise', async () => {
  const prev = process.env.PAYMENTS_LIVE;
  try {
    process.env.PAYMENTS_LIVE = 'true';
    const a = await newUser(); await start(a.token, (await sched(a.u)).id);
    const live = await lastNote(a.u, 'exam_ready');
    assert.match(live.body, /A test is used when its paper is created, even if you leave it unfinished\./, live.body);

    process.env.PAYMENTS_LIVE = 'false';
    const b = await newUser(); await start(b.token, (await sched(b.u)).id);
    const off = await lastNote(b.u, 'exam_ready');
    assert.doesNotMatch(off.body, /A test is used/, off.body);
    assert.match(off.body, /Tap to open it/);
  } finally { if (prev === undefined) delete process.env.PAYMENTS_LIVE; else process.env.PAYMENTS_LIVE = prev; }
});
