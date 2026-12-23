// The result and the exam reminder used to be mailed. They are push + in-app only now: no sendMail call, one Notification row, and one push
// (when the user has a device token) that carries the type and ids the app uses to open the right screen. sendMail and sendPush are stubbed.
const mail = require('../utils/email'); const mailed = []; mail.sendMail = async (m) => { mailed.push(m); return { sent: true }; };
const push = require('../utils/push'); const pushed = []; push.sendPush = async (p) => { pushed.push(p); return {}; };
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const f = require('./exam-fixture');
f.install(before, after);
const { M, newUser, sched, start, submit, answersOf } = f;
const { runReminders } = require('../utils/notifyJobs');
const settle = () => new Promise(r => setTimeout(r, 100)); // notify() does not await the push

test('submitting: no result mail, one result_ready notification, one push that deep-links to the attempt with the signed score', async () => {
  const { u, token } = await newUser(); await M.DeviceToken.create({ user_id: u.id, token: 'tok-result' });
  const st = await start(token, (await sched(u)).id);
  const sub = await submit(token, st.json.attempt_id, answersOf({ right: 2, wrong: 13 })); // -5 marks
  assert.strictEqual(sub.status, 200); await settle();
  assert.strictEqual(mailed.filter(m => m.to === u.email).length, 0, 'no result mail');
  assert.strictEqual(await M.Notification.count({ where: { user_id: u.id, type: 'result_ready' } }), 1);
  const p = pushed.filter(x => x.tokens.includes('tok-result') && x.data.type === 'result_ready');
  assert.strictEqual(p.length, 1); assert.strictEqual(p[0].data.type, 'result_ready'); assert.strictEqual(p[0].data.attempt_id, st.json.attempt_id);
  assert.ok(p[0].body.includes('(-5/60)'), p[0].body);
});

test('reminder job: pushes once per tier to a device, writes the bell row for a web-only user, sends no mail, and does not repeat', async () => {
  const a = await newUser(), b = await newUser(); await M.DeviceToken.create({ user_id: a.u.id, token: 'tok-rem' });
  const mk = async (u) => { const e = await M.ScheduledExam.create({ user_id: u.id, exam_category_id: 'jee', difficulty: 'Easy', num_questions: 15, language: 'en', scheduled_at: new Date(Date.now() + 20 * 60000), expires_at: new Date(Date.now() + 7200000), status: 'pending' }); await M.ScheduledExam.update({ created_at: new Date(Date.now() - 3 * 3600000) }, { where: { id: e.id }, silent: true }); return e; };
  await mk(a.u); await mk(b.u);
  pushed.length = 0;
  await runReminders(); await settle();
  assert.strictEqual(mailed.filter(m => [a.u.email, b.u.email].includes(m.to)).length, 0, 'no reminder mail');
  for (const x of [a, b]) assert.strictEqual(await M.Notification.count({ where: { user_id: x.u.id, type: 'exam_reminder' } }), 1);
  assert.strictEqual(pushed.filter(x => x.tokens.includes('tok-rem')).length, 1);
  assert.ok(!pushed.some(x => x.tokens.some(t => t !== 'tok-rem')), 'the web-only user has no device to push to');
  await runReminders(); await settle();
  for (const x of [a, b]) assert.strictEqual(await M.Notification.count({ where: { user_id: x.u.id, type: 'exam_reminder' } }), 1, 'second run does not repeat');
  assert.strictEqual(pushed.filter(x => x.tokens.includes('tok-rem')).length, 1);
});
