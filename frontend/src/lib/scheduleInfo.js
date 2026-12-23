// The Scheduled list on Home: when a test is scheduled for (IST) and what state it is in. Every label comes from the row's own fields:
// scheduled_at (what the student chose, or the creation time for "start now"), status ('pending' | 'active' | 'generating', set by
// /schedule, the 5-minute cron and /:id/start) and expires_at (scheduled_at + 2h). Nothing is guessed: a missing or bad date gives no date.
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const IST_MS = 330 * 60 * 1000;   // UTC+5:30, no daylight saving
const ms = (v) => { if (v === null || v === undefined || v === '') return null; const t = new Date(v).getTime(); return Number.isFinite(t) ? t : null; };

// "5 Nov, 4:30 pm" in IST; the year is added only when it is not the current IST year ("5 Nov 2027, 4:30 pm"). '' if the date is missing or invalid.
export const formatIST = (v, now = Date.now()) => {
  const t = ms(v);
  if (t === null) return '';
  const d = new Date(t + IST_MS), cur = new Date(now + IST_MS);
  const h = d.getUTCHours(), m = d.getUTCMinutes();
  const year = d.getUTCFullYear() === cur.getUTCFullYear() ? '' : ` ${d.getUTCFullYear()}`;
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}${year}, ${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`;
};

// "Starts in 25 min" / "Starts in 2h" / "Starts in 2h 20m" / "Starts in 3 days"; '' once the time has come or if the date is bad.
export const startsIn = (v, now = Date.now()) => {
  const t = ms(v);
  if (t === null || t <= now) return '';
  const mins = Math.ceil((t - now) / 60000);
  if (mins < 60) return `Starts in ${mins} min`;
  if (mins < 60 * 24) { const h = Math.floor(mins / 60), r = mins % 60; return `Starts in ${h}h${r ? ` ${r}m` : ''}`; }
  const days = Math.floor(mins / 1440);
  return `Starts in ${days} day${days === 1 ? '' : 's'}`;
};

// { when, state, hint } for one scheduled row.
//   upcoming  - scheduled_at is in the future            -> "Starts in 2h"
//   ready     - the time has come (status active, or a pending row the cron has not flipped yet) -> "Ready to start" (+ "open until" from expires_at)
//   preparing - this device is generating its paper right now (`starting`), or the row says status 'generating' -> "Preparing your paper"
//   unknown   - no usable scheduled_at: only the status-free text, no date and no countdown
// The paper itself is built when the student taps Start (about a minute), not at the scheduled time, so "ready" never claims a paper exists.
export const scheduleInfo = (row, now = Date.now(), starting = false) => {
  const r = row || {};
  const when = formatIST(r.scheduled_at, now);
  if (starting || r.status === 'generating') return { when, state: 'preparing', hint: 'Preparing your paper. This takes up to a minute.' };
  const at = ms(r.scheduled_at);
  if (at === null) return { when: '', state: 'unknown', hint: '' };
  if (at > now) return { when, state: 'upcoming', hint: startsIn(r.scheduled_at, now) };
  const until = ms(r.expires_at);
  // "open until 1:28 pm" when that is the same IST day as the start, else with its date.
  const end = formatIST(r.expires_at, now), closes = end.split(', ')[0] === when.split(', ')[0] ? end.split(', ').slice(1).join(', ') : end;
  return { when, state: 'ready', hint: until !== null && until > now ? `Ready to start. Open until ${closes}` : 'Ready to start' };
};
