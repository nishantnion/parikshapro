import test from 'node:test';
import assert from 'node:assert/strict';
import { readFixed, markFixed, excludeParam, FIXED_CAP, FIXED_KEY, REV_KEY, REV_CAP, MAX_EXCLUDE, INTERVALS, dueAfter, readSchedule, recordPractice, dueKeys, notDueKeys, scheduledKeys, dropScheduled } from '../mistakes.js';

const mem = (seed) => { const m = new Map(seed ? [[FIXED_KEY, seed]] : []); return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, v), m }; };
const k = (n) => n.toString(16).padStart(10, '0');

test('empty, missing and garbage storage read as an empty list', () => {
  assert.deepEqual(readFixed(mem()), []);
  assert.deepEqual(readFixed(mem('not json')), []);
  assert.deepEqual(readFixed(mem('{"a":1}')), []);
  assert.deepEqual(readFixed(mem(JSON.stringify([1, 'zz', k(1)]))), [k(1)]);
  assert.deepEqual(readFixed(null), []);
});

test('markFixed adds, keeps order, and a repeat moves to the end without duplicating', () => {
  const s = mem();
  markFixed([k(1), k(2)], s); markFixed([k(3)], s);
  assert.deepEqual(readFixed(s), [k(1), k(2), k(3)]);
  assert.deepEqual(markFixed([k(1)], s), [k(2), k(3), k(1)]);
});

test('the stored list is capped at FIXED_CAP, oldest dropped', () => {
  const s = mem();
  markFixed(Array.from({ length: FIXED_CAP + 20 }, (_, i) => k(i)), s);
  const v = readFixed(s);
  assert.equal(v.length, FIXED_CAP); assert.equal(v[0], k(20)); assert.equal(v.at(-1), k(FIXED_CAP + 19));
});

test('storage that throws never throws out of here', () => {
  const bad = { getItem() { throw new Error('denied'); }, setItem() { throw new Error('full'); } };
  assert.deepEqual(readFixed(bad), []);
  assert.deepEqual(markFixed([k(1)], bad), [k(1)]);
});

test('excludeParam joins fixed and extra keys, ignores bad ones, undefined when empty', () => {
  const s = mem(); assert.equal(excludeParam([], s), undefined);
  markFixed([k(1)], s);
  assert.equal(excludeParam([k(2), 'bad', k(1)], s), `${k(1)},${k(2)}`);
});

test('a full list plus a session set still fits the server limit of 6000 characters', () => {
  const s = mem(); markFixed(Array.from({ length: FIXED_CAP }, (_, i) => k(i)), s);
  assert.ok(excludeParam(Array.from({ length: 10 }, (_, i) => k(9000 + i)), s).length <= 6000);
});

// ── revision 1-3-7-21 ────────────────────────────────────────────────────────
const at = (y, m, d, h = 12) => new Date(y, m - 1, d, h).getTime();   // local time, so the tests do not depend on the machine's zone
const empty = () => ({ getItem: () => null, setItem() {} });
const store = () => { const m = new Map(); return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, v) }; };

test('dueAfter is local midnight, n calendar days later (a 9 pm practice is due from the start of the day, not 24 h later)', () => {
  assert.equal(dueAfter(1, at(2026, 10, 10, 21)), at(2026, 10, 11, 0));
  assert.equal(dueAfter(21, at(2026, 10, 10, 1)), at(2026, 10, 31, 0));
  assert.equal(dueAfter(3, at(2026, 12, 30, 23)), at(2027, 1, 2, 0), 'across a year end');
});

test('a mistake answered right is scheduled for day 1 and is not due before then', () => {
  const s = store();
  assert.deepEqual(recordPractice(k(1), true, at(2026, 10, 10, 21), s), { days: 1, graduated: false });
  assert.deepEqual(readSchedule(s)[k(1)], { step: 0, due: at(2026, 10, 11, 0) });
  assert.deepEqual(dueKeys(at(2026, 10, 10, 23), s), []);
  assert.deepEqual(notDueKeys(at(2026, 10, 10, 23), s), [k(1)]);
  assert.deepEqual(dueKeys(at(2026, 10, 11, 0), s), [k(1)], 'due from midnight');
  assert.deepEqual(dueKeys(at(2026, 10, 15), s), [k(1)], 'and it stays due until practised');
});

test('right answers walk 1 -> 3 -> 7 -> 21 days from the day each was answered; the 21-day review graduates it to the fixed list', () => {
  const s = store(); let now = at(2026, 1, 1, 10);
  const days = [];
  for (let i = 0; i < 4; i++) { const r = recordPractice(k(1), true, now, s); days.push(r.days); if (r.graduated) break; now = readSchedule(s)[k(1)].due + 3600e3; }
  assert.deepEqual(days, [1, 3, 7, 21]);
  assert.equal(recordPractice(k(1), true, now, s).graduated, true);
  assert.deepEqual(readSchedule(s), {}); assert.deepEqual(readFixed(s), [k(1)]);
  assert.equal(excludeParam([], s, 'due', now + 1e12), k(1), 'graduated stays excluded even in due mode');
  assert.deepEqual(INTERVALS, [1, 3, 7, 21]);
});

test('a wrong answer at review resets to day 1 from that day; a wrong answer on a never-fixed mistake schedules nothing', () => {
  const s = store();
  recordPractice(k(1), true, at(2026, 3, 1), s);
  recordPractice(k(1), true, at(2026, 3, 2), s); recordPractice(k(1), true, at(2026, 3, 5), s); recordPractice(k(1), true, at(2026, 3, 12), s);
  assert.equal(readSchedule(s)[k(1)].step, 3, 'four right answers in: waiting for the 21-day review');
  assert.deepEqual(recordPractice(k(1), false, at(2026, 3, 26), s), { days: 1, graduated: false });
  assert.deepEqual(readSchedule(s)[k(1)], { step: 0, due: at(2026, 3, 27, 0) });
  assert.equal(recordPractice(k(2), false, at(2026, 3, 1), s), null);
  assert.deepEqual(Object.keys(readSchedule(s)), [k(1)]);
});

test('exclude: new mode hides every scheduled key, due mode hides only the ones not due yet; fixed keys are always hidden', () => {
  const s = store(); const now = at(2026, 5, 10);
  markFixed([k(9)], s);
  recordPractice(k(1), true, at(2026, 5, 1), s);   // due 2 May: overdue
  recordPractice(k(2), true, at(2026, 5, 10), s);  // due 11 May: not yet
  assert.deepEqual(excludeParam([], s, 'new', now).split(','), [k(9), k(1), k(2)]);
  assert.deepEqual(excludeParam([], s, 'due', now).split(','), [k(9), k(2)]);
  assert.deepEqual(excludeParam([k(3)], s, 'due', now).split(','), [k(9), k(2), k(3)], 'keys already shown this visit are excluded too');
  assert.equal(excludeParam([], store(), 'due', now), undefined);
  assert.equal(excludeParam([], s, undefined, now), excludeParam([], s, 'new', now), 'default is the original behaviour');
});

test('the exclude never exceeds the server limit even with everything full, and at the caps nothing is trimmed (so no count depends on a trimmed list)', () => {
  const s = store(); markFixed(Array.from({ length: FIXED_CAP }, (_, i) => k(i)), s);
  for (let i = 0; i < REV_CAP + 20; i++) recordPractice(k(5000 + i), true, at(2026, 5, 1 + (i % 20)), s);
  assert.equal(scheduledKeys(s).length, REV_CAP, 'schedule is capped');
  const extra = Array.from({ length: 10 }, (_, i) => k(9000 + i));
  for (const mode of ['new', 'due']) {
    const p = excludeParam(extra, s, mode, at(2026, 5, 10));
    assert.ok(p.length <= 6000, `${mode}: ${p.length}`); assert.ok(p.split(',').length <= MAX_EXCLUDE);
    assert.ok(extra.every(x => p.includes(x)), 'this visit keys are kept');
    assert.equal(p.split(',').length, readFixed(s).length + REV_CAP + 10 - (mode === 'due' ? scheduledKeys(s).length - notDueKeys(at(2026, 5, 10), s).length : 0), `${mode}: every fixed, scheduled and shown key is sent`);
    assert.ok(FIXED_CAP + REV_CAP + 10 <= MAX_EXCLUDE);
  }
});

test('dropScheduled forgets only the keys given; bad storage reads as empty and never throws', () => {
  const s = store(); recordPractice(k(1), true, at(2026, 5, 1), s); recordPractice(k(2), true, at(2026, 5, 1), s);
  assert.equal(dropScheduled([k(1), k(7)], s), 1); assert.deepEqual(scheduledKeys(s), [k(2)]);
  const bad = { getItem: () => '{"zz":[0,1],"' + k(1) + '":[9,1],"' + k(2) + '":[1,"x"],"' + k(3) + '":[2,5]}', setItem() { throw new Error('full'); } };
  assert.deepEqual(readSchedule(bad), { [k(3)]: { step: 2, due: 5 } });
  assert.deepEqual(recordPractice(k(1), true, Date.now(), bad), { failed: true }, 'a full storage means nothing was scheduled, and the caller is told so');
  assert.deepEqual(recordPractice(k(1), true, Date.now(), null), { failed: true }, 'no storage at all is a failure too, not a silent success');
  assert.deepEqual(recordPractice(k(1), false, Date.now(), null), null, 'a wrong answer on a never-fixed mistake has nothing to save, so it is not a failure');
  assert.deepEqual(readSchedule({ getItem() { throw new Error('denied'); } }), {});
  assert.deepEqual(readSchedule(empty()), {}); assert.deepEqual(readSchedule(null), {});
  assert.equal(readSchedule(store()) && REV_KEY, 'pp_mistakes_rev_v1');
});
