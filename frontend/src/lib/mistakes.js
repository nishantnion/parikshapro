// "Practise your mistakes": which questions this DEVICE has already fixed. Only localStorage, never sent anywhere except as the
// opaque question keys in the `exclude` of GET /user/mistakes, so a fixed question is not offered again. A new phone, cleared
// app data or private mode starts again: that is said on screen. Newest last; capped so it cannot grow without bound.
//
// Revision 1-3-7-21 (device-only): a question answered right in practice is not dropped, it is SCHEDULED to come back 1, 3, 7 and 21 days after the
// student last got it right (REV_KEY: { key: [step, due] }). Not due yet = excluded from GET /user/mistakes like a fixed one; due = left out of the
// exclude, so the server (which still sees it as a wrong answer of an old paper) hands it back. A right answer at review moves it to the next step, a
// wrong one resets it to day 1, a right answer at the 21-day review graduates it into the plain fixed list. Days are local calendar days, so "due
// today" means from midnight, not 24 h after a 9 pm practice. No server table, no push: this lives and dies with the device's storage.
export const FIXED_KEY = 'pp_mistakes_fixed_v1';
// Sized so that fixed + scheduled + one visit's keys always fit MAX_EXCLUDE (340 + REV_CAP 150 + 10 shown = 500 <= 540): the exclude is never trimmed, so a count
// that depends on it is never distorted. A fixed key older than the newest 340 is forgotten and would be offered again as a plain mistake.
export const FIXED_CAP = 340;
const KEY_RE = /^[a-f0-9]{10}$/;
const store = () => { try { return globalThis.localStorage || null; } catch { return null; } };

export const readFixed = (s = store()) => {
  try { const v = JSON.parse(s?.getItem(FIXED_KEY) || '[]'); return Array.isArray(v) ? v.filter(k => typeof k === 'string' && KEY_RE.test(k)).slice(-FIXED_CAP) : []; } catch { return []; }
};

// Adds keys (a repeat moves to the end) and returns the stored list. A full or blocked storage just means it is not remembered.
export const markFixed = (keys, s = store()) => {
  const next = [...new Set([...readFixed(s).filter(k => !keys.includes(k)), ...keys.filter(k => KEY_RE.test(k))])].slice(-FIXED_CAP);
  try { s?.setItem(FIXED_KEY, JSON.stringify(next)); } catch { /* not remembered */ }
  return next;
};

// The `exclude` query value: keys fixed on this device plus any extra (a set already shown in this visit). undefined when empty.
export const excludeParam = (extra = [], s = store(), mode = 'new', now = Date.now()) => excludeKeys(extra, s, mode, now).join(',') || undefined;

// ── revision schedule ────────────────────────────────────────────────────────
export const REV_KEY = 'pp_mistakes_rev_v1';
export const INTERVALS = [1, 3, 7, 21];   // days after the last right answer; step i waits INTERVALS[i]
export const REV_CAP = 150;                // earliest due kept
// The server takes at most 6000 characters of `exclude` (11 per key with its comma): never send more keys than fit. Dropping one only means a
// question that is fixed or scheduled is offered again as a plain mistake, never an error.
export const MAX_EXCLUDE = 540;

const dayStart = (ms) => { const d = new Date(ms); d.setHours(0, 0, 0, 0); return d.getTime(); };
// Midnight, `days` local calendar days after the day of `now` (setDate keeps it midnight across a clock change).
export const dueAfter = (days, now = Date.now()) => { const d = new Date(dayStart(now)); d.setDate(d.getDate() + days); return d.getTime(); };

// { key: { step, due } }, anything malformed dropped.
export const readSchedule = (s = store()) => {
  try {
    const v = JSON.parse(s?.getItem(REV_KEY) || '{}'); if (!v || Array.isArray(v) || typeof v !== 'object') return {};
    const out = {};
    for (const [k, e] of Object.entries(v)) if (KEY_RE.test(k) && Array.isArray(e) && Number.isInteger(e[0]) && e[0] >= 0 && e[0] < INTERVALS.length && Number.isFinite(e[1])) out[k] = { step: e[0], due: e[1] };
    return out;
  } catch { return {}; }
};
const writeSchedule = (sched, s) => {
  if (!s) return false;   // no usable storage at all (blocked, private mode): nothing was saved, and nobody may be told it was
  const keep = Object.entries(sched).sort((a, b) => a[1].due - b[1].due).slice(0, REV_CAP);
  try { s?.setItem(REV_KEY, JSON.stringify(Object.fromEntries(keep.map(([k, e]) => [k, [e.step, e.due]])))); return true; } catch { return false; }
};
const keysWhere = (pred, s) => Object.entries(readSchedule(s)).filter(([, e]) => pred(e)).map(([k]) => k);
export const scheduledKeys = (s = store()) => keysWhere(() => true, s);
export const dueKeys = (now = Date.now(), s = store()) => keysWhere(e => e.due <= now, s);
export const notDueKeys = (now = Date.now(), s = store()) => keysWhere(e => e.due > now, s);

// A question was answered in practice. Returns { days, graduated } when it was saved, { failed: true } when it could not be saved on this device, and null
// when there was nothing to do.
//   right, not scheduled yet  -> scheduled for day 1
//   right, scheduled          -> next step (3, 7, 21 days); right at the 21-day step graduates it into the fixed list
//   wrong, scheduled          -> back to day 1
//   wrong, not scheduled      -> stays a plain mistake (null)
export const recordPractice = (key, ok, now = Date.now(), s = store()) => {
  if (!KEY_RE.test(key)) return null;
  const sched = readSchedule(s), cur = sched[key];
  if (!ok && !cur) return null;
  if (ok && cur && cur.step >= INTERVALS.length - 1) {
    delete sched[key];
    if (!writeSchedule(sched, s)) return { failed: true };
    markFixed([key], s);
    return { days: null, graduated: true };
  }
  const step = !ok ? 0 : cur ? cur.step + 1 : 0;
  sched[key] = { step, due: dueAfter(INTERVALS[step], now) };
  return writeSchedule(sched, s) ? { days: INTERVALS[step], graduated: false } : { failed: true };
};

// Forget scheduled keys the server no longer returns as mistakes (answered right in a later paper, or aged out of the papers it reads).
export const dropScheduled = (keys, s = store()) => { const sched = readSchedule(s); let n = 0; for (const k of keys) if (sched[k]) { delete sched[k]; n++; } if (n) writeSchedule(sched, s); return n; };

// The `exclude` for one kind of request:
//   'new' (default): fixed + EVERY scheduled key, so only mistakes never practised right come back (the original behaviour of this list).
//   'due':           fixed + scheduled keys NOT due yet, so due revisions come back as well.
// `extra` (keys already shown in this visit) is always excluded. undefined when empty. Never more than MAX_EXCLUDE keys (oldest fixed go first).
export const excludeKeys = (extra = [], s = store(), mode = 'new', now = Date.now()) =>
  [...new Set([...readFixed(s), ...(mode === 'due' ? notDueKeys(now, s) : scheduledKeys(s)), ...extra.filter(k => KEY_RE.test(k))])].slice(-MAX_EXCLUDE);
