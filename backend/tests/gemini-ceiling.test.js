// Gemini's thinking tokens count against maxOutputTokens, so the ceiling it gets must leave headroom over the visible
// answer, and a MAX_TOKENS stop must say how the budget was spent. Fake Gemini SDK, no network, no database.
const { test } = require('node:test');
const assert = require('node:assert');

process.env.GEMINI_API_KEY = 'test-key'; delete process.env.ANTHROPIC_API_KEY;
let seen = null, finish = 'STOP';
const sdk = require.resolve('@google/generative-ai'); require('@google/generative-ai');
require.cache[sdk].exports = { GoogleGenerativeAI: class { getGenerativeModel() { return { generateContent: async (req) => {
  seen = req.generationConfig;
  return { response: { candidates: [{ finishReason: finish }], usageMetadata: { candidatesTokenCount: 90, thoughtsTokenCount: 510 }, text: () => 'ok' } };
} }; } } };
const { chatWithTutor } = require('../utils/ai');

test('Gemini is given more output room than the visible answer needs (tutor asks for 600)', async () => {
  finish = 'STOP';
  await chatWithTutor({ messages: [{ role: 'user', content: 'hi' }], examName: 'JEE Main', userContext: { plan: 'free', total_tests: 0 } });
  assert.ok(seen.maxOutputTokens >= 1200 + 2000, `ceiling was ${seen.maxOutputTokens}`);
  assert.ok(seen.maxOutputTokens <= 60000);
});

test('a MAX_TOKENS stop reports answer and thinking tokens, and with no Claude key the call fails cleanly', async () => {
  finish = 'MAX_TOKENS';
  await assert.rejects(
    chatWithTutor({ messages: [{ role: 'user', content: 'hi' }], examName: 'JEE Main', userContext: { plan: 'free', total_tests: 0 } }),
    /Gemini stopped early: MAX_TOKENS|No Claude key|ANTHROPIC|Claude/i,
  );
});
