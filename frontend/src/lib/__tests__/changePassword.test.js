// Run: npm run test:unit --prefix frontend
import test from 'node:test';
import assert from 'node:assert/strict';
import { changePasswordCheck, missingSentence, changePasswordError, MIN_PASSWORD, MAX_PASSWORD } from '../changePassword.js';

test('changePasswordCheck: a valid form is ok with nothing missing', () => {
  assert.deepEqual(changePasswordCheck({ current: 'old-secret', next: 'new-secret-1', confirm: 'new-secret-1' }), { ok: true, missing: [] });
});

test('changePasswordCheck: empty and undefined say what is missing', () => {
  assert.equal(changePasswordCheck().ok, false);
  assert.deepEqual(changePasswordCheck({}).missing, ['your current password', 'a new password']);
});

test('changePasswordCheck: length edges are 8 and 128 characters', () => {
  assert.equal(MIN_PASSWORD, 8); assert.equal(MAX_PASSWORD, 128);
  const at = (n) => changePasswordCheck({ current: 'old', next: 'a'.repeat(n), confirm: 'a'.repeat(n) });
  assert.equal(at(7).ok, false); assert.match(at(7).missing[0], /at least 8/);
  assert.equal(at(8).ok, true); assert.equal(at(128).ok, true);
  assert.equal(at(129).ok, false); assert.match(at(129).missing[0], /at most 128/);
});

test('changePasswordCheck: the new password must differ from the current one and match its confirmation', () => {
  const same = changePasswordCheck({ current: 'same-password', next: 'same-password', confirm: 'same-password' });
  assert.equal(same.ok, false); assert.match(same.missing[0], /different/);
  const mismatch = changePasswordCheck({ current: 'old', next: 'new-secret-1', confirm: 'new-secret-2' });
  assert.equal(mismatch.ok, false); assert.match(mismatch.missing[0], /match/);
  const noConfirm = changePasswordCheck({ current: 'old', next: 'new-secret-1', confirm: '' });
  assert.match(noConfirm.missing[0], /typed again/);
});

test('changePasswordCheck: spaces count as characters (no trimming)', () => {
  assert.equal(changePasswordCheck({ current: 'old', next: '        ', confirm: '        ' }).ok, true);
});

test('missingSentence: reads as a sentence', () => {
  assert.equal(missingSentence([]), '');
  assert.equal(missingSentence(['a']), 'Enter a.');
  assert.equal(missingSentence(['a', 'b']), 'Enter a and b.');
  assert.equal(missingSentence(['a', 'b', 'c']), 'Enter a, b and c.');
});

test('changePasswordError: maps the server answers to plain words and offers Forgot password only where it helps', () => {
  const e = (status, data) => ({ response: { status, data } });
  assert.equal(changePasswordError(e(401, { reason: 'wrong_password' })).forgot, true);
  assert.match(changePasswordError(e(401, { reason: 'wrong_password' })).message, /not your current password/);
  const g = changePasswordError(e(400, { reason: 'google_account' }));
  assert.equal(g.forgot, true); assert.match(g.message, /Google/); assert.match(g.message, /Forgot password/);
  assert.match(changePasswordError(e(429, { reason: 'change_password_rate_limited' })).message, /Too many attempts/);
  assert.match(changePasswordError(e(400, { reason: 'same_password' })).message, /different/);
  assert.match(changePasswordError(e(400, { fields: ['new_password'] })).message, /8 to 128/);
  assert.match(changePasswordError(e(500, {})).message, /Something went wrong/);
  assert.match(changePasswordError(new Error('Network Error')).message, /reach RankDesk/);
  assert.equal(changePasswordError(undefined).forgot, false);
  for (const x of [e(401, { reason: 'wrong_password' }), e(400, {}), e(429, {}), e(500, { error: 'secret-hash-leak' })]) assert.ok(!/secret-hash-leak/.test(changePasswordError(x).message));
});
