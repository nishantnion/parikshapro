// maskName: a single token with an interior - or _ is first+last typed without a space.
const { test } = require('node:test');
const assert = require('node:assert');
const { maskName } = require('../routes/rankings');

test('a single hyphen/underscore-joined token is masked to "First L."', () => {
  assert.strictEqual(maskName('Ravi-Sharma'), 'Ravi S.');
  assert.strictEqual(maskName('ravi_sharma'), 'ravi S.');
  assert.strictEqual(maskName('Anne-Marie-Dubois'), 'Anne D.');
  assert.strictEqual(maskName('Ravi__Sharma'), 'Ravi S.');
  assert.strictEqual(maskName('अनिल-कुमार'), 'अनिल क.');
  assert.ok(!maskName('Ravi-Sharma').includes('Sharma'));
});

test('the separator rule is conservative: unchanged cases and still-refused cases', () => {
  assert.strictEqual(maskName('a_b'), 'Student');            // sides too short to be a first and last name
  assert.strictEqual(maskName('Ravi_s'), 'Student');
  assert.strictEqual(maskName('ravi_sharma9'), 'Student');   // a digit is still not a name
  assert.strictEqual(maskName('ravi_sharma@x'), 'Student');
  assert.strictEqual(maskName('Farid'), 'Farid');
  assert.strictEqual(maskName("Mary-Anne O'Brien"), 'Mary-Anne O.'); // multi-token names keep a hyphenated first name
});
