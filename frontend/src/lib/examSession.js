// A test that is left is finished, not resumed. The exam room keeps its working copy (answers, clock) in MEMORY only: it survives
// moving around the app, and dies with a reload, a closed tab or a killed app. All that is written to disk is the id of the attempt
// that is open, so the next cold start (app init, before any route renders) can ask the server to finish exactly that attempt with
// the answers autosave saved: POST /exams/active/abandon.
let mem = null;
const OPEN = 'pp_exam_open';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ls = { get: () => { try { return localStorage.getItem(OPEN); } catch { return null; } }, set: (v) => { try { localStorage.setItem(OPEN, v); } catch { /* private mode */ } }, del: () => { try { localStorage.removeItem(OPEN); } catch { /* private mode */ } } };

export const readStore = () => mem;
export const writeStore = (v) => { mem = { scheduledId: mem?.scheduledId, ...v }; };
// The exam is over for this device (submitted, or gone): forget it.
export const clearStore = () => { mem = null; ls.del(); };
// Called when /start has just handed the paper to the room. Only an armed attempt may open the room: router state survives a reload, memory does not.
export const armExam = (attemptId, scheduledId) => { if (mem?.attemptId !== attemptId) mem = { attemptId, scheduledId }; else if (scheduledId) mem.scheduledId = scheduledId; if (UUID.test(String(attemptId))) ls.set(attemptId); };
// Absolute end of the exam on this device's clock. The server's remaining seconds (time_left_seconds, from its own opened_at clock) win, so a second
// /start or a reload cannot restart the clock; an old API response without it falls back to the full duration from now.
// `kept` is a deadline this attempt already had in memory: the earlier of the two is used, never a later one.
export const examDeadline = (now, durationMinutes, serverTimeLeft, kept) => {
  const n = serverTimeLeft === null || serverTimeLeft === '' ? NaN : Number(serverTimeLeft);
  const fresh = Number.isFinite(n) && n >= 0 ? now + n * 1000 : now + ((Number(durationMinutes) || 60) * 60 * 1000);
  return Number.isFinite(kept) && kept > 0 ? Math.min(kept, fresh) : fresh;
};
export const isArmed = (attemptId) => !!attemptId && mem?.attemptId === attemptId;
// The test this window is sitting right now (the room has run), for Home's "Return to test". null after a reload, a submit or a clear.
export const liveTest = () => (mem?.attemptId && mem.examData ? { attemptId: mem.attemptId, examData: mem.examData, duration: mem.duration, scheduledId: mem.scheduledId } : null);

// Cold start. Waits at most `wait` ms so a slow or offline network never holds the app on its splash; a failure is silent (the server
// also finishes a left test on the next /start, and the next cold start asks again because the marker is only cleared on success).
// The server closes only an attempt that autosave has not touched for a minute, so this is safe to send from a second tab or device
// while the test is live elsewhere (the marker is in localStorage because a killed app must still find it; sessionStorage would not survive that).
export const abandonLeftTest = async (api, wait = 5000) => {
  try { localStorage.removeItem('pp_active_exam'); } catch { /* private mode */ }   // the old resumable copy
  const id = ls.get();
  const body = UUID.test(String(id)) ? { attempt_id: id } : {};
  let timer;
  // 0 closed = still live elsewhere (or already closed): keep the marker, a stale id is a harmless no-op.
  const call = api.abandon(body).then((r) => { if (r?.data?.abandoned) ls.del(); return true; }, () => false);
  return Promise.race([call, new Promise(r => { timer = setTimeout(() => r(false), wait); })]).finally(() => clearTimeout(timer));
};
