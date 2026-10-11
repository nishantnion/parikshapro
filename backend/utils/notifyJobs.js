// Scheduled and event-driven notifications: paper ready, unfinished test, exam
// reminders, plan expiry. Everything goes through notify()/notifyMany(), so the
// in-app row and the push can never disagree.
//
// Once-only is enforced by the Notification table itself, no extra column:
// every "did we already tell them" check is a lookup of an existing row keyed
// in its metadata, and the row is inserted BEFORE the push goes out
// (notifyMany awaits the insert). A failed insert therefore means no push and a
// retry on the next tick; a successful one means the next tick finds the row.
const { Op, literal } = require('sequelize');
const { User, ScheduledExam, GeneratedExam, ExamAttempt, Notification } = require('../models');
const { notify, notifyMany } = require('./notify');
const { sendMail, emailTemplates } = require('./email');
const { SERIES } = require('./olympiad');
const { examName } = require('../config/examCatalogue');
const { olympiadEnabled } = require('./settings');
const { testsLeft } = require('./packTests');

const MIN = 60000, HOUR = 60 * MIN;
const MAX_PAPER_MS = 6 * HOUR;       // no paper runs longer; bounds every attempt query
const UNKNOWN_PAPER_MS = 3 * HOUR;   // duration unreadable: assume the exam may still be live
const IDLE_MS = 5 * MIN;             // autosave fires every 15s while a student is in the exam
const NUDGE_MIN_LEFT_MS = 5 * MIN;   // no point nudging someone back into the last few minutes
const PLAN_NOTICE_MS = 3 * 24 * HOUR;

// Loosest first. The tightest tier an exam has crossed is the only one sent.
const REMINDERS = [
  { key: '24h', ms: 24 * HOUR }, { key: '1h', ms: HOUR }, { key: '30m', ms: 30 * MIN },
  { key: '15m', ms: 15 * MIN }, { key: '1m', ms: MIN },
];
// Own-key lookups only: an id from the database must never resolve to a prototype property.
const examNameOf = (id) => examName(id) || (Object.prototype.hasOwnProperty.call(SERIES, id) ? SERIES[id].name : undefined);
// While olympiad_enabled is off /start refuses a NEW olympiad paper, so a reminder to go and start one would open an error.
const isOlympiad = (id) => Object.prototype.hasOwnProperty.call(SERIES, id);

// Server timezone is UTC on the host; students read IST.
const ist = (d, o) => new Date(d).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', ...o });
const when = (d) => ist(d, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) + ' IST';
const left = (ms) => { const m = Math.max(1, Math.round(ms / MIN)); return m < 60 ? m + ' min' : Math.floor(m / 60) + 'h' + (m % 60 ? ' ' + (m % 60) + 'm' : ''); };

// Cron ticks and the T-1m timers can land on the same exam at the same moment;
// running them one at a time is what keeps check-then-insert from doubling up.
let chain = Promise.resolve();
const serial = (job) => { const p = chain.then(job); chain = p.catch(() => {}); return p; };

// In-progress attempts with the moment their paper runs out. duration_minutes
// lives inside the exam_data JSON; extracting just that one value avoids
// loading whole papers. JSON_EXTRACT exists in MySQL, TiDB and SQLite.
const openAttempts = async (where) => {
  const attempts = await ExamAttempt.findAll({
    where: { status: 'in_progress', started_at: { [Op.gte]: new Date(Date.now() - MAX_PAPER_MS) }, ...where },
    attributes: ['id', 'user_id', 'exam_name', 'exam_category_id', 'started_at', 'updated_at', 'generated_exam_id'], limit: 1000,
  });
  if (!attempts.length) return [];
  const gens = await GeneratedExam.findAll({ where: { id: [...new Set(attempts.map(a => a.generated_exam_id))] }, attributes: ['id', 'scheduled_exam_id', [literal("JSON_EXTRACT(exam_data, '$.duration_minutes')"), 'duration']], raw: true });
  const byId = Object.fromEntries(gens.map(g => [g.id, g]));
  return attempts.map(a => {
    const g = byId[a.generated_exam_id] || {};
    const dur = Number(g.duration);
    const started = new Date(a.started_at).getTime();
    return { id: a.id, user_id: a.user_id, exam_name: a.exam_name, exam_category_id: a.exam_category_id, scheduled_exam_id: g.scheduled_exam_id, started, active_at: new Date(a.updated_at).getTime(), ends: dur > 0 ? started + dur * MIN : null, live_until: started + (dur > 0 ? dur * MIN : UNKNOWN_PAPER_MS) };
  });
};

// Users sitting a paper right now: in_progress with time left on the paper.
// Deliberately NOT "recently active" - an exam is live until its clock runs out
// whether or not autosave happened to fire, so everything except the unfinished
// nudge is held back for these users.
const liveUserIds = async (userIds) => {
  if (!userIds.length) return new Set();
  const now = Date.now();
  return new Set((await openAttempts({ user_id: userIds })).filter(a => a.live_until > now).map(a => a.user_id));
};

// 1. Paper ready. Awaited by /start BEFORE the attempt row is created - the
// live check would otherwise see the attempt this very request is about to
// make. Never throws: a notification problem must not fail the start.
const notifyExamReady = async ({ user_id, scheduled_exam_id, exam_name }) => {
  try {
    if ((await liveUserIds([user_id])).size) return;
    // notify() does not await the push; the row insert is a single write.
    await notify({ user_id, type: 'exam_ready', title: `${exam_name} is ready`, body: 'Your paper is built and waiting. Tap to open it.', metadata: { scheduled_exam_id } });
  } catch (e) { console.error('[notifyExamReady]', e.message); }
};

// 3. Reminders. Per exam, only the tightest tier it has crossed is a candidate,
// and a tier counts only if the exam already existed when that tier began (an
// exam booked 3h out was told about at booking; a "24h" reminder would be a lie).
const pickTier = (exam, now) => {
  const at = new Date(exam.scheduled_at).getTime(), made = new Date(exam.created_at).getTime();
  const crossed = REMINDERS.filter(r => at - now <= r.ms && made <= at - r.ms);
  return crossed[crossed.length - 1];
};

const sendReminders = (exams) => serial(async () => {
  const now = Date.now();
  const olyOn = await olympiadEnabled();
  const due = exams.filter(e => olyOn || !isOlympiad(e.exam_category_id)).map(e => ({ e, tier: pickTier(e, now) })).filter(x => x.tier);
  if (!due.length) return 0;
  const userIds = [...new Set(due.map(x => x.e.user_id))];
  const [live, prior] = await Promise.all([
    liveUserIds(userIds),
    Notification.findAll({ where: { type: 'exam_reminder', user_id: userIds, created_at: { [Op.gte]: new Date(now - 26 * HOUR) } }, attributes: ['metadata'] }),
  ]);
  const sent = new Set(prior.map(n => `${n.metadata?.scheduled_exam_id}:${n.metadata?.reminder}`));
  const todo = due.filter(({ e, tier }) => !live.has(e.user_id) && !sent.has(`${e.id}:${tier.key}`));
  if (!todo.length) return 0;
  await notifyMany(todo.map(({ e, tier }) => {
    const name = examNameOf(e.exam_category_id) || 'mock test';
    return { user_id: e.user_id, type: 'exam_reminder', title: `${name} starts in ${left(new Date(e.scheduled_at).getTime() - now)}`, body: `Scheduled for ${when(e.scheduled_at)}. Open the app to start when you are ready.`, metadata: { scheduled_exam_id: e.id, reminder: tier.key } };
  }));
  // The reminder email predates push and stays on the 30-minute tier only.
  const mail = todo.filter(x => x.tier.key === '30m');
  if (mail.length) {
    const users = await User.findAll({ where: { id: mail.map(x => x.e.user_id) }, attributes: ['id', 'name', 'email'] });
    const byId = Object.fromEntries(users.map(u => [u.id, u]));
    for (const { e } of mail) {
      const u = byId[e.user_id];
      if (u) await sendMail({ to: u.email, ...emailTemplates.examReminder(u.name, examNameOf(e.exam_category_id) || 'Mock Test', e.scheduled_at) }).catch(err => console.error('[reminder email]', err.message));
    }
  }
  return todo.length;
});

// A 5-minute cron cannot land inside the last minute reliably, so a tick arms
// an in-process timer for each exam starting within the next few minutes. The
// timer runs the same sendReminders path, so the same dedup applies; a restart
// just loses the timer and the next tick falls back to whatever tier is left.
const armed = new Set();
const armOneMinute = (exam) => {
  const delay = new Date(exam.scheduled_at).getTime() - MIN - Date.now() + 1000; // +1s: a timer may fire a hair early, and the tier test is remaining <= 1 min
  if (delay <= 0 || armed.has(exam.id)) return;
  armed.add(exam.id);
  setTimeout(async () => {
    armed.delete(exam.id);
    try {
      const fresh = await ScheduledExam.findOne({ where: { id: exam.id, status: 'pending' } });
      if (fresh) await sendReminders([fresh]);
    } catch (e) { console.error('[reminders] 1m timer:', e.message); }
  }, delay).unref();
};

const runReminders = async () => {
  const now = new Date();
  // Only 'pending': completed, expired, generating and active exams never get one.
  const exams = await ScheduledExam.findAll({ where: { status: 'pending', scheduled_at: { [Op.gt]: now, [Op.lte]: new Date(now.getTime() + 24 * HOUR) } }, limit: 2000 });
  exams.forEach(e => { if (new Date(e.scheduled_at).getTime() - now.getTime() <= 7 * MIN) armOneMinute(e); });
  return sendReminders(exams);
};

// 2. Unfinished test. "Not in it" is read from autosave: ExamRoom saves every
// 15s while open, so an attempt untouched for IDLE_MS is one the student has left
// (backgrounded, killed, closed). That is the one exemption from the live-exam
// rule, and it is scoped tightly: only a user's most recent open attempt is a
// candidate, and a user who has ANY other attempt saving within IDLE_MS is
// treated as sitting that one and skipped. Once per attempt: a test_unfinished
// row carrying its attempt_id.
const runUnfinishedNudge = () => serial(async () => {
  const now = Date.now();
  const olyOn = await olympiadEnabled();
  const open = (await openAttempts({})).filter(a => a.live_until > now && (olyOn || !isOlympiad(a.exam_category_id)));
  if (!open.length) return 0;
  const byUser = {};
  open.forEach(a => { (byUser[a.user_id] = byUser[a.user_id] || []).push(a); });
  const candidates = [];
  for (const list of Object.values(byUser)) {
    if (list.some(a => now - a.active_at < IDLE_MS)) continue;
    const latest = list.sort((a, b) => b.started - a.started)[0];
    if (latest.ends && latest.ends - now >= NUDGE_MIN_LEFT_MS && latest.scheduled_exam_id) candidates.push(latest);
  }
  if (!candidates.length) return 0;
  const ids = candidates.map(a => a.user_id);
  // /start refuses these two states, so a nudge to resume would open an error.
  const [users, prior] = await Promise.all([
    // test_mode is no longer a gate (the daily quota replaced it), so requiring it left
    // every new signup out of the nudge. Credits are still required: /start refuses a resume with none.
    User.findAll({ where: { id: ids, tests_remaining: { [Op.gt]: 0 } }, attributes: ['id'] }),
    Notification.findAll({ where: { type: 'test_unfinished', user_id: ids }, attributes: ['metadata'] }),
  ]);
  const ok = new Set(users.map(u => u.id));
  const done = new Set(prior.map(n => n.metadata?.attempt_id));
  const todo = candidates.filter(a => ok.has(a.user_id) && !done.has(a.id));
  await notifyMany(todo.map(a => ({ user_id: a.user_id, type: 'test_unfinished', title: `Your ${a.exam_name || 'mock test'} is unfinished`, body: 'You still have time left on it. Pick up where you stopped.', metadata: { attempt_id: a.id, scheduled_exam_id: a.scheduled_exam_id } })));
  return todo.length;
});

// 4. Plan expiring. Once per distinct plan_expiry value, so a renewal (new
// expiry) is eligible again. Window is "within 3 days", not "exactly 3", so a
// run that skipped someone mid-exam still catches them the next day.
const runPlanExpiry = () => serial(async () => {
  const now = new Date();
  const users = await User.findAll({ where: { plan_type: { [Op.ne]: 'free' }, plan_expiry: { [Op.gt]: now, [Op.lte]: new Date(now.getTime() + PLAN_NOTICE_MS) } }, attributes: ['id', 'plan_type', 'plan_expiry', 'tests_remaining'], limit: 5000 });
  if (!users.length) return 0;
  const ids = users.map(u => u.id);
  const [live, prior] = await Promise.all([liveUserIds(ids), Notification.findAll({ where: { type: 'plan_expiry', user_id: ids }, attributes: ['user_id', 'metadata'] })]);
  const done = new Set(prior.map(n => `${n.user_id}:${n.metadata?.expires_at}`));
  const todo = users.filter(u => !live.has(u.id) && !done.has(`${u.id}:${new Date(u.plan_expiry).toISOString()}`));
  await notifyMany(todo.map(u => {
    const days = Math.max(1, Math.ceil((new Date(u.plan_expiry).getTime() - now.getTime()) / (24 * HOUR)));
    const plan = u.plan_type.charAt(0).toUpperCase() + u.plan_type.slice(1);
    const left = testsLeft(u); // the effective balance: these are the tests that end with the pack (plan_expiry is still ahead here, so it is the stored number)
    return { user_id: u.id, type: 'plan_expiry', title: `Your ${plan} plan ends in ${days} day${days === 1 ? '' : 's'}`, body: `It expires on ${ist(u.plan_expiry, { day: 'numeric', month: 'short', year: 'numeric' })}.${left > 0 ? ` The ${left} test${left === 1 ? '' : 's'} you have left expire with it. Renew before then to keep ${left === 1 ? 'it' : 'them'}.` : ''} You can renew from the RankDesk website.`, metadata: { expires_at: new Date(u.plan_expiry).toISOString(), plan_type: u.plan_type } };
  }));
  return todo.length;
});

module.exports = { examNameOf, notifyExamReady, runReminders, runUnfinishedNudge, runPlanExpiry, liveUserIds, pickTier, openAttempts };
