// Marking schemes: NDA scores its two papers differently, so marks live on the section and a
// paper must carry the right +/- on every question. The AI call and the cache are stubbed.
const { test } = require('node:test');
const assert = require('node:assert');
const path = require('path');

process.env.GEMINI_API_KEY = 'test-key';
const stub = (id, exports) => { require.cache[id] = { id, filename: id, loaded: true, exports }; };
stub(require.resolve('@google/generative-ai'), {
  GoogleGenerativeAI: class {
    getGenerativeModel() {
      return {
        async generateContent({ contents }) {
          const n = Number(/EXACTLY (\d+)/.exec(contents[0].parts[0].text)[1]);
          const questions = Array.from({ length: n }, (_, i) => ({ question: `q${i}`, options: ['A) a', 'B) b', 'C) c', 'D) d'], correct: 'A', topic: 't', solution: 's' }));
          return { response: { candidates: [{ finishReason: 'STOP' }], text: () => JSON.stringify({ questions }) } };
        },
      };
    }
  },
});
// No database: the cache read/write falls through (both are try/catch in ai.js).
stub(path.join(__dirname, '..', 'models', 'index.js'), {});
const { generateExamPaper } = require('../utils/ai');

test('a section with its own marking scores its questions that way, the rest use the exam default', async () => {
  const paper = await generateExamPaper({
    examName: 'NDA Marking Test',
    difficulty: 'medium',
    markingScheme: { correct: 2.5, wrong: -0.83 },
    sections: [
      { name: 'Mathematics', count: 4, marking: { correct: 2.5, wrong: -0.83 } },
      { name: 'General Ability Test', count: 3, marking: { correct: 4, wrong: -1.33 } },
    ],
  });
  const [maths, gat] = paper.sections;
  assert.ok(maths.questions.every(q => q.marks === 2.5 && q.negative === -0.83));
  assert.ok(gat.questions.every(q => q.marks === 4 && q.negative === -1.33));
  assert.strictEqual(paper.total_marks, 4 * 2.5 + 3 * 4);
});

test('without per-section marking every question uses the exam scheme', async () => {
  const paper = await generateExamPaper({
    examName: 'CUET Marking Test',
    difficulty: 'medium',
    markingScheme: { correct: 5, wrong: -1 },
    sections: [{ name: 'Language', count: 2 }, { name: 'General Test', count: 2 }],
  });
  assert.ok(paper.sections.every(s => s.questions.every(q => q.marks === 5 && q.negative === -1)));
  assert.strictEqual(paper.total_marks, 20);
});
