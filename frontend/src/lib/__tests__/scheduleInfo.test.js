import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatIST, startsIn, scheduleInfo } from '../scheduleInfo.js';

const NOW = Date.parse('2026-11-03T06:00:00Z');   // 11:30 am IST
const at = (min) => new Date(NOW + min * 60000).toISOString();

test('formatIST shows IST wall-clock time, 12-hour, lowercase am/pm', () => {
  assert.equal(formatIST('2026-11-05T11:00:00Z', NOW), '5 Nov, 4:30 pm');
  assert.equal(formatIST('2026-11-05T18:30:00Z', NOW), '6 Nov, 12:00 am', 'IST midnight is the next calendar day');
  assert.equal(formatIST('2026-11-05T06:30:00Z', NOW), '5 Nov, 12:00 pm');
  assert.equal(formatIST('2026-11-05T03:35:00Z', NOW), '5 Nov, 9:05 am');
});
test('formatIST is independent of the device time zone and adds the year only when it differs', () => {
  assert.equal(formatIST('2027-01-02T00:00:00Z', NOW), '2 Jan 2027, 5:30 am');
  assert.equal(formatIST('2026-12-31T20:00:00Z', NOW), '1 Jan 2027, 1:30 am', 'IST year, not UTC year');
});
test('formatIST gives nothing for a missing or invalid date', () => {
  for (const v of [null, undefined, '', 'soon', NaN]) assert.equal(formatIST(v, NOW), '');
});
test('startsIn', () => {
  assert.equal(startsIn(at(25), NOW), 'Starts in 25 min');
  assert.equal(startsIn(at(0.2), NOW), 'Starts in 1 min');
  assert.equal(startsIn(at(120), NOW), 'Starts in 2h');
  assert.equal(startsIn(at(140), NOW), 'Starts in 2h 20m');
  assert.equal(startsIn(at(60 * 24 * 3 + 5), NOW), 'Starts in 3 days');
  assert.equal(startsIn(at(60 * 24), NOW), 'Starts in 1 day');
  assert.equal(startsIn(at(-1), NOW), '');
  assert.equal(startsIn(at(0), NOW), '');
  assert.equal(startsIn('junk', NOW), '');
});
test('a future pending row is upcoming with a countdown', () => {
  const r = scheduleInfo({ scheduled_at: at(120), status: 'pending' }, NOW);
  assert.deepEqual(r, { when: '3 Nov, 1:30 pm', state: 'upcoming', hint: 'Starts in 2h' });
});
test('an active row whose time has come is ready, with the real expiry', () => {
  const r = scheduleInfo({ scheduled_at: at(-2), status: 'active', expires_at: at(118) }, NOW);
  assert.equal(r.state, 'ready'); assert.equal(r.when, '3 Nov, 11:28 am');
  assert.equal(r.hint, 'Ready to start. Open until 1:28 pm');
});
test('a pending row past its time (cron has not flipped it yet) is also ready; no expiry means no "open until"', () => {
  assert.deepEqual(scheduleInfo({ scheduled_at: at(-1), status: 'pending' }, NOW), { when: '3 Nov, 11:29 am', state: 'ready', hint: 'Ready to start' });
});
test('preparing: while this device starts the row, or the row says generating', () => {
  assert.equal(scheduleInfo({ scheduled_at: at(-2), status: 'active' }, NOW, true).state, 'preparing');
  assert.equal(scheduleInfo({ scheduled_at: at(-2), status: 'generating' }, NOW).state, 'preparing');
  assert.match(scheduleInfo({ scheduled_at: at(-2), status: 'active' }, NOW, true).hint, /Preparing your paper/);
});
test('no usable scheduled_at: no date, no countdown, nothing invented', () => {
  for (const row of [{}, null, { scheduled_at: 'x', status: 'pending' }, { status: 'active' }]) assert.deepEqual(scheduleInfo(row, NOW), { when: '', state: 'unknown', hint: '' });
});
