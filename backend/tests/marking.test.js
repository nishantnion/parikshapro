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

// Fractional marks (CDS 0.83, UPPSC 1.33, RPSC 1.33) summed in floating point gave total_marks of 12.299999999999999 on a free
// paper, which then reached max_score and the result screen. The total is rounded to 2 decimals, section by section.
test('total_marks is rounded to two decimals for fractional-mark exams at free and paid size', async () => {
  const { EXAMS, scaleSections } = require('../config/examCatalogue');
  let unrounded = 0;
  for (const id of ['cds_ima', 'cds_ota', 'rpsc_ras', 'uppsc_pcs', 'ibps']) for (const cap of [15, 25, 100]) {
    const e = EXAMS[id], sections = scaleSections(e.sections, cap);
    const paper = await generateExamPaper({ examName: e.name, difficulty: 'medium', markingScheme: e.marking, sections });
    const expected = Math.round(sections.reduce((a, x) => a + x.count * (x.marking || e.marking).correct, 0) * 100) / 100;
    assert.strictEqual(paper.total_marks, expected, `${id} at ${cap}`);
    assert.strictEqual(paper.total_marks, Number(paper.total_marks.toFixed(2)), `${id} at ${cap}: no float noise`);
    const raw = paper.sections.reduce((a, x) => a + x.questions.reduce((b, q) => b + q.marks, 0), 0);
    if (raw !== Number(raw.toFixed(2))) unrounded++;
  }
  assert.ok(unrounded > 0, 'the sizes tried do hit float noise without rounding, so this test can fail');
});
