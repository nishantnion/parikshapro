// Adaptive (AI-Based) papers: the level is a plain average of the last five SUBMITTED scores; abandoned attempts do not count.
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const f = require('./exam-fixture');
f.install(before, after);
const { M, ctl, paid, start } = f;
const { chunkCalls } = require('../utils/ai');
const { EXAMS, scaleSections } = require('../config/examCatalogue');

const adaptiveRow = (u) => M.ScheduledExam.create({ user_id: u.id, exam_category_id: 'jee', difficulty: 'AI-Based', num_questions: 15, language: 'en', scheduled_at: new Date(), expires_at: new Date(Date.now() + 7200000), status: 'active' });
const globalCalls = async () => { const r = await M.UsageCounter.findOne({ where: { scope: 'global', metric: 'ai_requests' } }); return r ? r.count : 0; };
const attempt = (u, status, percentage) => M.ExamAttempt.create({ user_id: u.id, generated_exam_id: 1, exam_category_id: 'jee', exam_name: 'x', status, percentage });

test('abandoned (in_progress) 0% attempts do not drag the adaptive level down', async () => {
  const { u, token } = await paid();
  await attempt(u, 'submitted', 80); await attempt(u, 'submitted', 90);
  for (let i = 0; i < 4; i++) await attempt(u, 'in_progress', 0);   // four abandoned starts: unfiltered, the last five average 34% -> Easy
  const r = await start(token, (await adaptiveRow(u)).id);
  assert.strictEqual(r.status, 200, JSON.stringify(r.json));
  assert.strictEqual(ctl.lastDifficulty, 'Hard', 'avg of the two submitted scores (85) is Hard');
});

test('no submitted attempt yet: Medium, whatever abandoned starts exist', async () => {
  const { u, token } = await paid();
  await attempt(u, 'in_progress', 0);
  assert.strictEqual((await start(token, (await adaptiveRow(u)).id)).status, 200);
  assert.strictEqual(ctl.lastDifficulty, 'Medium');
});

test('an AI-Based paper reserves the same units as any other: one per chunk, none for the (non-existent) difficulty call', async () => {
  const { u, token } = await paid();
  const before1 = await globalCalls();
  assert.strictEqual((await start(token, (await adaptiveRow(u)).id)).status, 200);
  assert.strictEqual(await globalCalls() - before1, chunkCalls(scaleSections(EXAMS.jee.sections, 15)));
});

test('the generation timeout has no adaptive surcharge and still sits inside the claim window', () => {
  const { generationTimeoutMs, START_CLAIM_MS, GENERATION_TIMEOUT_MAX_MS } = require('../routes/exams');
  assert.strictEqual(generationTimeoutMs(3, true), generationTimeoutMs(3), 'a second argument changes nothing');
  assert.strictEqual(generationTimeoutMs(12), 45000 + 3 * 75000);
  assert.ok(START_CLAIM_MS - GENERATION_TIMEOUT_MAX_MS >= 60000);
});
