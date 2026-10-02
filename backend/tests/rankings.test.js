// Pure-function checks for rankings: the name mask (no PII leaves the server) and the state allow-list.
// The ordering/scope/hidden-user behaviour is exercised against the SQLite harness (see the PR notes).
const { test } = require('node:test');
const assert = require('node:assert');
const { maskName } = require('../routes/rankings');
const { REGIONS, canonicalRegion } = require('../utils/regions');

test('maskName shows first name and last initial only', () => {
  assert.strictEqual(maskName('Nishant Sisodiya'), 'Nishant S.');
  assert.strictEqual(maskName('  bob   kumar verma '), 'bob V.');
  assert.strictEqual(maskName('Farid'), 'Farid');
  assert.strictEqual(maskName('Priya शर्मा'), 'Priya श.');
});

test('maskName never leaks an email-shaped name', () => {
  assert.strictEqual(maskName('kid@example.com'), 'Student');
  assert.strictEqual(maskName('Asha kid@example.com'), 'Student');
  assert.strictEqual(maskName(''), 'Student');
  assert.strictEqual(maskName(null), 'Student');
});

test('regions: 28 states + 8 UTs, all fit users.state VARCHAR(40), canonical lookup', () => {
  assert.strictEqual(REGIONS.length, 36);
  assert.ok(REGIONS.every(r => r.length <= 40));
  assert.strictEqual(canonicalRegion('  delhi '), 'Delhi');
  assert.strictEqual(canonicalRegion('Atlantis'), null);
  assert.strictEqual(canonicalRegion({ $ne: 1 }), null);
  assert.strictEqual(canonicalRegion(null), null);
});
