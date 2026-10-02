// Preloaded with `node -r ./tests/sqlite-db.js -r ./tests/llm-stub.js server.js` so the real server
// runs against FAKE Gemini and Claude clients. No network, no cost, and every call is appended to
// $LLM_STUB_LOG so a test can prove an LLM was (or was not) called.
//
// It patches the two SDK modules in require.cache BEFORE utils/ai.js loads them.
//
// Behaviour is driven by the topic the admin asks for, so one run exercises every quality gate:
//   topic contains "mixed"  -> per chunk: q1 has 3 options (Gate 1), q2 answer_check disagrees (Gate 2),
//                              q3 is a verifier disagreement (Gate 3), q4 repeats q0 (dedupe)
//   anything else           -> all questions good
//   topic contains "nokey"  -> unused marker, reserved
const fs = require('fs');

process.env.GEMINI_API_KEY = process.env.GEMINI_API_KEY || 'stub-gemini';
process.env.ANTHROPIC_API_KEY = process.env.ANTHROPIC_API_KEY || 'stub-claude';
const LOG = process.env.LLM_STUB_LOG;
const log = (o) => { if (LOG) fs.appendFileSync(LOG, JSON.stringify(o) + '\n'); };

const L = ['A', 'B', 'C', 'D'];
let seq = 0;
const answerOf = new Map();           // question text -> the letter the generator keyed

const generation = (prompt) => {
  const n = Number(/Write EXACTLY (\d+)/.exec(prompt)[1]);
  const topic = /focused on the topic "([^"]*)"/.exec(prompt)[1];
  const mixed = /mixed/i.test(topic);
  const qs = [];
  for (let i = 0; i < n; i++) {
    seq++;
    const correct = L[seq % 4];
    const q = {
      question: `Stub question ${seq} on ${topic}: what is ${seq} plus ${seq * 2}?`,
      options: L.map((l, k) => `${l}) ${seq * 3 + k}`),
      correct, topic, answer_check: correct,
      solution: `Add ${seq} and ${seq * 2} to get ${seq * 3}; the option holding that value is the key here.`,
    };
    if (mixed && i === 1) q.options = q.options.slice(0, 3);                                   // Gate 1
    if (mixed && i === 2) q.answer_check = L[(L.indexOf(correct) + 1) % 4];                    // Gate 2
    if (mixed && i === 3) q.question += ' VERIFIER-DISAGREES';                                 // Gate 3
    if (mixed && i === 4 && qs[0]) q.question = qs[0].question;                                // duplicate
    answerOf.set(q.question, q.correct);
    qs.push(q);
  }
  return JSON.stringify({ questions: qs });
};

const verification = (prompt) => {
  const list = JSON.parse(/\n(\[\{.*\}\])\n/s.exec(prompt)[1]);
  return JSON.stringify({ answers: list.map(q => {
    const key = answerOf.get(q.question) || 'A';
    const answer = q.question.includes('VERIFIER-DISAGREES') ? L[(L.indexOf(key) + 2) % 4] : key;
    return { i: q.i, work: 'stub', answer };
  }) });
};

const respond = (provider, prompt) => {
  const kind = prompt.includes('Write EXACTLY') ? 'generate' : prompt.includes('Solve each multiple-choice question') ? 'verify' : 'other';
  log({ provider, kind });
  if (kind === 'generate') return generation(prompt);
  if (kind === 'verify') return verification(prompt);
  return '{}';
};

class FakeGemini {
  constructor() {}
  getGenerativeModel() {
    return { generateContent: async ({ contents }) => {
      const text = respond('gemini', contents[0].parts[0].text);
      return { response: { candidates: [{ finishReason: 'STOP' }], text: () => text } };
    } };
  }
}
const claudeReply = (p) => ({ stop_reason: 'end_turn', content: [{ type: 'text', text: respond('claude', p.messages[0].content) }] });
class FakeAnthropic {
  constructor() { this.messages = { create: async (p) => claudeReply(p), stream: (p) => ({ finalMessage: async () => claudeReply(p) }) }; }
}

const patch = (id, exports) => { const f = require.resolve(id); require(id); require.cache[f].exports = exports; };
patch('@google/generative-ai', { GoogleGenerativeAI: FakeGemini });
patch('@anthropic-ai/sdk', FakeAnthropic);
