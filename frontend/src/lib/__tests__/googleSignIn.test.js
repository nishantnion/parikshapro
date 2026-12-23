// Run: npm run test:unit --prefix frontend   (node --test, no extra dependency)
import test from 'node:test';
import assert from 'node:assert/strict';
import { googleEnabled, buttonWidth, googleErrorMessage, GSI_SCALE, idTokenFrom, nativeGoogleErrorMessage, NO_ID_TOKEN } from '../googleSignIn.js';

test('googleEnabled: needs a client id built in, on the web and in the Android app alike', () => {
  assert.equal(googleEnabled('abc.apps.googleusercontent.com'), true);
  for (const id of [undefined, null, '', '   ', 5]) assert.equal(googleEnabled(id), false, String(id));
});

test('idTokenFrom: the plugin answer must carry a non-empty string idToken under result', () => {
  assert.equal(idTokenFrom({ provider: 'google', result: { idToken: 'a.b.c', accessToken: null, responseType: 'online' } }), 'a.b.c');
  for (const res of [undefined, null, {}, { result: null }, { result: {} }, { result: { idToken: null } }, { result: { idToken: '' } }, { result: { idToken: '  ' } }, { result: { idToken: 5 } }, { idToken: 'top.level.token' }, { result: { responseType: 'offline', serverAuthCode: 'x' } }]) {
    assert.equal(idTokenFrom(res), null, JSON.stringify(res));
  }
});

test('nativeGoogleErrorMessage: closing the chooser says nothing; everything else gets a short honest line', () => {
  // cancel: by the plugin's code, or by its text
  assert.equal(nativeGoogleErrorMessage({ message: 'Google Sign-In cancelled by user', code: 'USER_CANCELLED' }), null);
  assert.equal(nativeGoogleErrorMessage({ message: 'Google Sign-In cancelled by user' }), null);
  assert.equal(nativeGoogleErrorMessage({ code: 'USER_CANCELLED' }), null);
  // no Google account on the phone
  assert.match(nativeGoogleErrorMessage({ message: 'Google Sign-In failed: No credentials available' }), /No Google account/);
  assert.match(nativeGoogleErrorMessage({ message: 'Google Sign-In failed: During begin sign in, failure response from one tap: 16: Cannot find a matching credential.' }), /No Google account/);
  // Play services missing / old
  assert.match(nativeGoogleErrorMessage({ message: 'Google Sign-In failed: Google Play services is out of date' }), /Play services/);
  assert.match(nativeGoogleErrorMessage({ message: 'Google Sign-In failed: SERVICE_VERSION_UPDATE_REQUIRED' }), /Play services/);
  // the real androidx texts when no Credential Manager provider (Google Play services) is there
  assert.match(nativeGoogleErrorMessage({ message: 'Google Sign-In failed: getCredentialAsync no provider dependencies found - please ensure the desired provider dependencies are added' }), /Play services/);
  assert.match(nativeGoogleErrorMessage({ message: 'Google Sign-In failed: No Credential Manager provider found' }), /Play services/);
  // [16] Account reauth failed (the plugin's own text after its one retry): the account is not allowed, e.g. not a test user
  const reauth = nativeGoogleErrorMessage({ message: 'Google Sign-In failed: [16] Account reauth failed. The plugin cleared Credential Manager credential-selection state and retried once. If this affects only some users, check OAuth consent screen (External vs Internal, test users in Testing mode), Family Link accounts (ensure filterByAuthorizedAccounts is not set to true), and whether the user disabled Sign in with Google for your app. See Logcat tag GoogleProvider for package, signingSha1, and webClientId.' });
  assert.match(reauth, /test user/);
  assert.doesNotMatch(reauth, /Logcat|Family Link|not set up/);
  // network
  assert.match(nativeGoogleErrorMessage({ message: 'Google Sign-In failed: A network error (such as timeout, interrupted connection or unreachable host) has occurred.' }), /connection/);
  assert.match(nativeGoogleErrorMessage({ message: 'Unable to resolve host "accounts.google.com"' }), /connection/);
  // the build's signing key / package is not registered with Google (developer error 10 / 28444): not the student's fault, and no raw text shown
  const notSetUp = nativeGoogleErrorMessage({ message: 'Google Sign-In failed: Google Cloud OAuth is not configured for this installed build ([28444] Developer console is not set up correctly.). Check Logcat tag GoogleProvider' });
  assert.match(notSetUp, /not set up/);
  assert.doesNotMatch(notSetUp, /Logcat|28444/);
  assert.match(nativeGoogleErrorMessage({ message: '10: ' }), /not set up/);
  // no idToken in the answer
  assert.match(nativeGoogleErrorMessage({ code: NO_ID_TOKEN, message: 'no id token' }), /did not send/);
  // anything else, including values that are not errors at all
  for (const e of [{ message: 'Google Sign-In failed: something odd' }, new Error('boom'), 'string', undefined, null, {}]) assert.match(nativeGoogleErrorMessage(e), /Google sign-in failed/, String(e));
});

test('nativeGoogleErrorMessage: never echoes the raw plugin text (it could name accounts or quote Android internals)', () => {
  const raw = 'Google Sign-In failed: someone@example.com eyJhbGciOiJSUzI1NiJ9.payload.sig';
  assert.doesNotMatch(nativeGoogleErrorMessage({ message: raw }), /someone@example\.com|eyJ/);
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
