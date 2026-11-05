// Run: npm run test:unit --prefix frontend
import test from 'node:test';
import assert from 'node:assert/strict';
import { forumEditError, forumEditChanged, TITLE_MAX, BODY_MAX } from '../forumEdit.js';

test('forumEditError: post needs a title and a body, replies only a body', () => {
  assert.equal(forumEditError({ title: 'T', body: 'B' }, true), null);
  assert.equal(forumEditError({ body: 'B' }, false), null);
  assert.match(forumEditError({ title: '  ', body: 'B' }, true), /Title/);
  assert.match(forumEditError({ title: 'T', body: ' \n ' }, true), /Body/);
  assert.match(forumEditError({ body: '' }, false), /Body/);
  assert.match(forumEditError(undefined, false), /Body/);
});

test('forumEditError: limits are on the trimmed text and match the server', () => {
  assert.equal(forumEditError({ title: 'x'.repeat(TITLE_MAX) + '  ', body: 'b' }, true), null);
  assert.match(forumEditError({ title: 'x'.repeat(TITLE_MAX + 1), body: 'b' }, true), /300/);
  assert.equal(forumEditError({ body: 'y'.repeat(BODY_MAX) }, false), null);
  assert.match(forumEditError({ body: 'y'.repeat(BODY_MAX + 1) }, false), /10000/);
});

test('forumEditChanged ignores surrounding whitespace and the title for replies', () => {
  assert.equal(forumEditChanged({ title: 'A ', body: 'b' }, { title: 'A', body: 'b' }, true), false);
  assert.equal(forumEditChanged({ title: 'A2', body: 'b' }, { title: 'A', body: 'b' }, true), true);
  assert.equal(forumEditChanged({ title: 'zzz', body: 'b' }, { body: 'b' }, false), false);
  assert.equal(forumEditChanged({ body: 'c' }, { body: 'b' }, false), true);
});
