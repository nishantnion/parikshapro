import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { armExam, isArmed, readStore, writeStore, clearStore, abandonLeftTest, liveTest, examDeadline } from '../examSession.js';

const mk = () => { const m = new Map(); return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k), _m: m }; };
const ID = '3f2b8c1e-5d4a-4b7e-9c10-0a1b2c3d4e5f';
beforeEach(() => { globalThis.localStorage = mk(); clearStore(); });

test('only an armed attempt may open the room; a reload (fresh memory) is not armed', () => {
  assert.equal(isArmed(ID), false);
  armExam(ID);
  assert.equal(isArmed(ID), true);
  assert.equal(isArmed('another'), false);
  assert.equal(isArmed(undefined), false);
  writeStore({ attemptId: ID, answers: { '0-0': 'A' } });
  assert.deepEqual(readStore().answers, { '0-0': 'A' });
  clearStore();
  assert.equal(isArmed(ID), false);
  assert.equal(localStorage.getItem('pp_exam_open'), null);
});

test('arming writes only the attempt id to disk, never answers', () => {
  armExam(ID); writeStore({ attemptId: ID, answers: { '0-0': 'A' } });
  assert.deepEqual([...localStorage._m.entries()], [['pp_exam_open', ID]]);
});

test('cold start sends the marked attempt, clears the marker on success, drops the old resumable copy', async () => {
  armExam(ID); localStorage.setItem('pp_active_exam', '{"x":1}');
  const calls = [];
  assert.equal(await abandonLeftTest({ abandon: async (b) => { calls.push(b); return { data: { abandoned: 1 } }; } }), true);
  assert.deepEqual(calls, [{ attempt_id: ID }]);
  assert.equal(localStorage.getItem('pp_exam_open'), null);
  assert.equal(localStorage.getItem('pp_active_exam'), null);
});

test('armExam for the attempt already in memory keeps its answers and clock', () => {
  armExam(ID); writeStore({ attemptId: ID, answers: { '0-0': 'A' }, deadline: 123, examData: { sections: [] }, duration: 10 });
  armExam(ID);
  assert.deepEqual(readStore().answers, { '0-0': 'A' });
  assert.deepEqual(liveTest(), { attemptId: ID, examData: { sections: [] }, duration: 10, scheduledId: undefined });
  armExam(ID, 'sched-1'); writeStore({ attemptId: ID, examData: { sections: [] }, duration: 10 });
  assert.equal(liveTest().scheduledId, 'sched-1', 'a room write keeps the link to its Scheduled row');
  armExam('3f2b8c1e-5d4a-4b7e-9c10-0a1b2c3d4e5e');
  assert.equal(readStore().answers, undefined, 'a different attempt starts clean');
  assert.equal(liveTest(), null);
});

test('the server saying 0 closed (the test is live elsewhere) keeps the marker', async () => {
  armExam(ID);
  assert.equal(await abandonLeftTest({ abandon: async () => ({ data: { abandoned: 0 } }) }), true);
  assert.equal(localStorage.getItem('pp_exam_open'), ID);
});

test('no marker: still asks (the server sweeps idle attempts) with an empty body; a junk marker is never sent', async () => {
  const calls = [];
  const api = { abandon: async (b) => { calls.push(b); return {}; } };
  await abandonLeftTest(api);
  localStorage.setItem('pp_exam_open', 'not-a-uuid; drop table');
  await abandonLeftTest(api);
  assert.deepEqual(calls, [{}, {}]);
});

test('a failure or a slow network keeps the marker (retried next start) and never throws or hangs', async () => {
  armExam(ID);
  assert.equal(await abandonLeftTest({ abandon: async () => { throw new Error('offline'); } }), false);
  assert.equal(localStorage.getItem('pp_exam_open'), ID);
  assert.equal(await abandonLeftTest({ abandon: () => new Promise(() => {}) }, 20), false);
  assert.equal(localStorage.getItem('pp_exam_open'), ID);
});

test('examDeadline: the server remaining time wins, an old response falls back to the full duration', () => {
  assert.equal(examDeadline(1000, 60, 600), 1000 + 600 * 1000, 'a second /start returns 600s left, not 60 min');
  assert.equal(examDeadline(1000, 60, 0), 1000, 'zero left is a deadline of now');
  assert.equal(examDeadline(1000, 60, undefined), 1000 + 3600 * 1000, 'old API response');
  assert.equal(examDeadline(1000, 60, null), 1000 + 3600 * 1000);
  assert.equal(examDeadline(1000, 60, -5), 1000 + 3600 * 1000, 'nonsense is not trusted');
  assert.equal(examDeadline(1000, 60, 'abc'), 1000 + 3600 * 1000);
  assert.equal(examDeadline(1000, undefined, undefined), 1000 + 3600 * 1000, 'no duration either: 60 min');
});

test('examDeadline: a deadline kept in memory is never extended, only shortened', () => {
  assert.equal(examDeadline(1000, 60, 600, 500000), 500000, 'kept is earlier than 601000');
  assert.equal(examDeadline(1000, 60, 600, 9e9), 601000, 'kept is later, the server figure wins');
  assert.equal(examDeadline(1000, 60, undefined, 500000), 500000);
});
