import { test } from 'node:test';
import assert from 'node:assert';
import { createAuthStorage, ACCESS_KEY, REFRESH_KEY } from '../authStorage.js';

const mem = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), has: (k) => m.has(k) }; };
const mk = (native = false) => { const local = mem(), session = mem(); return { local, session, s: createAuthStorage({ local, session, isNative: () => native }) }; };

test('remember=true (web): tokens go to localStorage only', () => {
  const { local, session, s } = mk();
  s.setTokens('a', 'r', true);
  assert.strictEqual(local.getItem(ACCESS_KEY), 'a'); assert.strictEqual(local.getItem(REFRESH_KEY), 'r');
  assert.ok(!session.has(ACCESS_KEY) && !session.has(REFRESH_KEY));
  assert.strictEqual(s.getAccess(), 'a'); assert.strictEqual(s.getRefresh(), 'r');
});

test('remember=false (web): tokens go to sessionStorage only, so a browser restart finds nothing', () => {
  const { local, session, s } = mk();
  s.setTokens('a', 'r', false);
  assert.strictEqual(session.getItem(REFRESH_KEY), 'r'); assert.ok(!local.has(ACCESS_KEY) && !local.has(REFRESH_KEY));
  const afterRestart = createAuthStorage({ local, session: mem() });
  assert.strictEqual(afterRestart.getRefresh(), null); assert.strictEqual(afterRestart.getAccess(), null);
});

test('default is remembered', () => {
  const { local, s } = mk(); s.setTokens('a', 'r'); assert.ok(local.has(REFRESH_KEY));
});

test('native always uses localStorage, even with remember=false, and ignores sessionStorage', () => {
  const { local, session, s } = mk(true);
  s.setTokens('a', 'r', false);
  assert.strictEqual(local.getItem(REFRESH_KEY), 'r'); assert.ok(!session.has(REFRESH_KEY));
  session.setItem(REFRESH_KEY, 'planted'); assert.strictEqual(s.getRefresh(), 'r');
  s.rotateTokens('a2', 'r2'); assert.strictEqual(local.getItem(REFRESH_KEY), 'r2');
});

test('migration: tokens already in localStorage are read as a remembered session and stay there on rotation', () => {
  const { local, session, s } = mk();
  local.setItem(ACCESS_KEY, 'old-a'); local.setItem(REFRESH_KEY, 'old-r');
  assert.strictEqual(s.getAccess(), 'old-a'); assert.strictEqual(s.getRefresh(), 'old-r');
  s.rotateTokens('n-a', 'n-r');
  assert.strictEqual(local.getItem(REFRESH_KEY), 'n-r'); assert.ok(!session.has(REFRESH_KEY));
});

test('rotation keeps a session-only login in sessionStorage (never promotes it to localStorage)', () => {
  const { local, session, s } = mk();
  s.setTokens('a', 'r', false);
  s.rotateTokens('a2', 'r2');
  assert.strictEqual(session.getItem(ACCESS_KEY), 'a2'); assert.strictEqual(session.getItem(REFRESH_KEY), 'r2'); assert.ok(!local.has(ACCESS_KEY) && !local.has(REFRESH_KEY));
});

test('signing in again moves tokens to the chosen store and leaves no copy in the other', () => {
  const { local, session, s } = mk();
  local.setItem(ACCESS_KEY, 'old-a'); local.setItem(REFRESH_KEY, 'old-r');
  s.setTokens('a', 'r', false);
  assert.ok(!local.has(ACCESS_KEY) && !local.has(REFRESH_KEY)); assert.strictEqual(session.getItem(REFRESH_KEY), 'r');
  s.setTokens('b', 's', true);
  assert.ok(!session.has(ACCESS_KEY) && !session.has(REFRESH_KEY)); assert.strictEqual(local.getItem(REFRESH_KEY), 's');
});

test('clear removes both stores; unrelated keys survive', () => {
  const { local, session, s } = mk();
  local.setItem(ACCESS_KEY, 'a'); session.setItem(REFRESH_KEY, 'r'); local.setItem('pp_theme', 'dark');
  s.clear();
  assert.strictEqual(s.getAccess(), null); assert.strictEqual(s.getRefresh(), null); assert.strictEqual(local.getItem('pp_theme'), 'dark');
});

test('storage that throws never throws out of the helper', () => {
  const boom = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); }, removeItem() { throw new Error('blocked'); } };
  const s = createAuthStorage({ local: boom, session: boom });
  assert.strictEqual(s.getAccess(), null); s.setTokens('a', 'r', false); s.rotateTokens('a', 'r'); s.clear();
});
