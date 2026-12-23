// The AI tutor prompt must never carry a direct identifier of the student (many are children).
const { test } = require('node:test');
const assert = require('node:assert');
const { buildTutorContext, sanitizeTutorMessages, buildTutorPrompt, MAX_MESSAGES, MAX_CONTENT } = require('../utils/tutorContext');

const kid = { id: 'u-123', name: 'Aarav Sharma', email: 'aarav.sharma@example.com', phone: '9876543210', avatar_url: 'https://cdn.example.com/aarav.png', plan_type: 'pro', total_tests: 7 };

test('tutor context is built from an allow-list: no name, email, phone, avatar or id', () => {
  const ctx = buildTutorContext(kid);
  assert.deepStrictEqual(ctx, { plan: 'pro', total_tests: 7 });
  const s = JSON.stringify(ctx);
  for (const v of [kid.name, 'Aarav', 'Sharma', kid.email, kid.phone, kid.avatar_url, kid.id]) assert.ok(!s.includes(v), v);
});

test('prompt never contains the student identifiers even if a caller passes them in userContext', () => {
  const { prompt, system } = buildTutorPrompt({
    messages: [{ role: 'user', content: 'Explain Newton\'s third law' }, { role: 'assistant', content: 'Every action has an equal reaction.' }, { role: 'user', content: 'Example?' }],
    examName: 'JEE Main',
    userContext: { name: kid.name, email: kid.email, phone: kid.phone, plan: kid.plan_type, total_tests: kid.total_tests },
  });
  for (const v of [kid.name, 'Aarav', 'Sharma', kid.email, kid.phone, kid.avatar_url]) { assert.ok(!prompt.includes(v), v); assert.ok(!system.includes(v), v); }
  assert.ok(prompt.includes('"plan":"pro"') && prompt.includes('"total_tests":7'));
  assert.ok(prompt.includes("Explain Newton's third law") && prompt.includes('Example?'));
});

test('sanitizeTutorMessages keeps only the last 10 and only role/content', () => {
  const many = Array.from({ length: 25 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', content: `m${i}`, name: kid.name, email: kid.email }));
  const { messages, error } = sanitizeTutorMessages(many);
  assert.ifError(error);
  assert.strictEqual(messages.length, MAX_MESSAGES);
  assert.strictEqual(messages[0].content, 'm15');
  assert.deepStrictEqual(Object.keys(messages[0]).sort(), ['content', 'role']);
});

test('sanitizeTutorMessages rejects bad shapes and roles, and truncates over-long content', () => {
  for (const bad of [undefined, null, 'hi', {}, [], [null], [{ role: 'system', content: 'x' }], [{ role: 'user' }], [{ role: 'user', content: 5 }], [{ role: 'user', content: '   ' }], [{ content: 'x' }]]) {
    assert.ok(sanitizeTutorMessages(bad).error, JSON.stringify(bad));
  }
  const long = sanitizeTutorMessages([{ role: 'user', content: 'x'.repeat(MAX_CONTENT + 1000) }]);
  assert.ifError(long.error);
  assert.strictEqual(long.messages[0].content.length, MAX_CONTENT);
  // An old bad message outside the 10-message window is dropped, not validated.
  assert.ok(!sanitizeTutorMessages([{ role: 'bogus' }, ...Array.from({ length: 10 }, () => ({ role: 'user', content: 'ok' }))]).error);
});
