// Run: npm run test:unit --prefix frontend   (node --test, no extra dependency)
import test from 'node:test';
import assert from 'node:assert/strict';
import { classStatus, readiness } from '../olympiadClasses.js';

const exam = { classes: [6, 7, 8], availability: { level1: { 6: 'ready', 7: 'building', 8: 'unavailable' } } };

test('classStatus reads the catalogue, and a fresher spec answer wins for its class', () => {
  assert.equal(classStatus(exam, 'level1', 6), 'ready');
  assert.equal(classStatus(exam, 'level1', 7), 'building');
  assert.equal(classStatus(exam, 'level1', 7, 'ready'), 'ready');
});

test('classStatus is null (unknown), not "not ready", when the server sent no availability', () => {
  assert.equal(classStatus({ classes: [6] }, 'level1', 6), null);
  assert.equal(classStatus(exam, 'level2', 6), null);
  assert.equal(classStatus(null, 'level1', 6), null);
});

test('readiness lists the classes that can start, and says so in words', () => {
  const r = readiness(exam.classes, c => classStatus(exam, 'level1', c));
  assert.deepEqual(r.ready, [6]);
  assert.equal(r.noneReady, false);
  assert.equal(r.availableNow, 'Available now: Class 6.');
});

test('readiness: nothing to announce when every class is available', () => {
  const all = { availability: { level1: { 6: 'ready', 7: 'ready' } } };
  const r = readiness([6, 7], c => classStatus(all, 'level1', c));
  assert.deepEqual(r.ready, [6, 7]);
  assert.equal(r.availableNow, '');
  assert.equal(r.noneReady, false);
});

test('readiness: nothing ready is "none ready" only when every class is known', () => {
  const off = { availability: { level1: { 6: 'building', 7: 'unavailable' } } };
  assert.equal(readiness([6, 7], c => classStatus(off, 'level1', c)).noneReady, true);
  assert.equal(readiness([6, 7], c => classStatus(off, 'level1', c)).availableNow, '');
  // one class unknown: do not claim the whole series is unavailable
  assert.equal(readiness([6, 7, 8], c => classStatus(off, 'level1', c)).noneReady, false);
  assert.equal(readiness([], () => null).noneReady, false);
});
