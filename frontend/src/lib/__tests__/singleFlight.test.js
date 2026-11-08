// Run: npm run test:unit --prefix frontend
import test from 'node:test';
import assert from 'node:assert/strict';
import { singleFlight } from '../singleFlight.js';

const gate = () => { let go; const p = new Promise(r => { go = r; }); return { p, go }; };

test('singleFlight: concurrent callers share one run and one result', async () => {
  let runs = 0; const g = gate();
  const f = singleFlight(async (x) => { runs++; await g.p; return `token-${x}`; });
  const ps = [f('a'), f('b'), f('c')];
  g.go();
  assert.deepEqual(await Promise.all(ps), ['token-a', 'token-a', 'token-a']);
  assert.equal(runs, 1);
});

test('singleFlight: cleared once it settles, so the next call runs again', async () => {
  let runs = 0; const f = singleFlight(async () => ++runs);
  assert.equal(await f(), 1); assert.equal(await f(), 2);
});

test('singleFlight: a rejection reaches every waiter and does not stick', async () => {
  let runs = 0; const g = gate();
  const f = singleFlight(async () => { runs++; await g.p; if (runs === 1) throw new Error('refresh failed'); return 'ok'; });
  const ps = [f(), f()].map(p => p.then(() => 'resolved', e => e.message));
  g.go();
  assert.deepEqual(await Promise.all(ps), ['refresh failed', 'refresh failed']);
  assert.equal(await f(), 'ok'); assert.equal(runs, 2);
});

test('singleFlight: a synchronous throw is a rejection too', async () => {
  const f = singleFlight(() => { throw new Error('boom'); });
  await assert.rejects(f(), /boom/);
});
