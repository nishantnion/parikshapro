import test from 'node:test';
import assert from 'node:assert/strict';
import { readFixed, markFixed, excludeParam, FIXED_CAP, FIXED_KEY } from '../mistakes.js';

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
