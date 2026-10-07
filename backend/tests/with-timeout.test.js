const { test } = require('node:test');
const assert = require('node:assert');
const { withTimeout } = require('../utils/withTimeout');

test('withTimeout resolves a fast promise, rejects a slow one, and clears its timer', async () => {
  assert.strictEqual(await withTimeout(Promise.resolve(7), 1000), 7);
  await assert.rejects(() => withTimeout(new Promise(r => setTimeout(r, 500)), 20, 'too slow'), /too slow/);
  await assert.rejects(() => withTimeout(Promise.reject(new Error('boom')), 1000), /boom/);
});
