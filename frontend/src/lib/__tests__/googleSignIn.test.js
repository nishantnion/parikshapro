// Run: npm run test:unit --prefix frontend   (node --test, no extra dependency)
import test from 'node:test';
import assert from 'node:assert/strict';
import { googleEnabled, buttonWidth, googleErrorMessage, GSI_SCALE } from '../googleSignIn.js';

test('googleEnabled: needs a client id and the web; the native app never shows it', () => {
  assert.equal(googleEnabled('abc.apps.googleusercontent.com', false), true);
  for (const id of [undefined, null, '', '   ', 5]) assert.equal(googleEnabled(id, false), false, String(id));
  assert.equal(googleEnabled('abc.apps.googleusercontent.com', true), false);
});

test('buttonWidth: within Google\'s 200..400, and the scaled button never overflows its row on a 360px phone', () => {
  assert.equal(buttonWidth(1000), 400);
  assert.equal(buttonWidth(100), 200);
  const row = 360 - 40 - 2 * 24; // viewport - page padding - card padding
  assert.ok(buttonWidth(row) * GSI_SCALE <= row + 0.001, `${buttonWidth(row)} x ${GSI_SCALE} > ${row}`);
  assert.equal(40 * GSI_SCALE, 44, 'tap target is 44px');
});

test('googleErrorMessage: server text when there is one, a network message when there is none, silence on 429', () => {
  assert.equal(googleErrorMessage({ response: { status: 503, data: { error: 'Google sign-in is not set up' } } }), 'Google sign-in is not set up');
  assert.equal(googleErrorMessage({ response: { status: 401, data: { error: 'Google sign-in failed. Please try again.' } } }), 'Google sign-in failed. Please try again.');
  const purchase = 'This email already has an account with a purchase. Verify it with the code we emailed, or use Forgot password, or write to support.';
  assert.equal(googleErrorMessage({ response: { status: 409, data: { error: purchase, reason: 'account_has_purchase' } } }), purchase, 'the 409 for an account with a purchase is shown as the server wrote it');
  assert.equal(googleErrorMessage({ response: { status: 403, data: { error: 'This Google account uses an email Google cannot vouch for. Please sign up with your email and password instead.' } } }), 'This Google account uses an email Google cannot vouch for. Please sign up with your email and password instead.');
  assert.match(googleErrorMessage({ message: 'Network Error' }), /connection/);
  assert.equal(googleErrorMessage({ response: { status: 429, data: { error: 'Too many auth attempts' } } }), null);
  assert.match(googleErrorMessage({ response: { status: 500, data: {} } }), /failed/);
  assert.match(googleErrorMessage({ response: { status: 502, data: '<html>' } }), /failed/);
});
