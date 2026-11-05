import { test } from 'node:test';
import assert from 'node:assert/strict';
import { duplicateIds } from '../toastDedupe.js';

const T = (id, message, createdAt, type = 'success') => ({ id, message, createdAt, type });

test('the same message raised again within the window drops the newer auto-id toast', () => {
  const seen = new Map();
  assert.deepEqual(duplicateIds([T('1', 'Saved', 1000)], seen, 2000, 1000), []);
  assert.deepEqual(duplicateIds([T('1', 'Saved', 1000), T('2', 'Saved', 1500)], seen, 2000, 1500), ['2']);
});
test('after the window the same message shows again', () => {
  const seen = new Map();
  duplicateIds([T('1', 'Saved', 1000)], seen, 2000, 1000);
  assert.deepEqual(duplicateIds([T('3', 'Saved', 4000)], seen, 2000, 4000), []);
});
test('a caller-chosen id re-raised (updated, createdAt bumped) is never removed', () => {
  const seen = new Map();
  assert.deepEqual(duplicateIds([T('notif-read', 'Could not mark', 1000, 'error')], seen, 2000, 1000), []);
  assert.deepEqual(duplicateIds([T('notif-read', 'Could not mark', 1800, 'error')], seen, 2000, 1800), []);
  assert.deepEqual(duplicateIds([T('notif-read', 'Could not mark', 2500, 'error')], seen, 2000, 2500), []);
});
test('different messages and loading toasts are untouched', () => {
  const seen = new Map();
  assert.deepEqual(duplicateIds([T('1', 'A', 1000), T('2', 'B', 1001), T('3', 'A', 1002, 'loading')], seen, 2000, 1002), []);
});
