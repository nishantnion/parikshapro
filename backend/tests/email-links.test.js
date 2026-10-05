// The "results ready" email must link to a route that exists: /results/:id for this attempt, or
// /my-tests when there is no usable id. (`/results` alone is not a route and landed on the dashboard.)
const { test } = require('node:test');
const assert = require('node:assert');

process.env.FRONTEND_URL = 'https://app.example.test';
const { emailTemplates } = require('../utils/email');

const link = (id) => /href="([^"]+)"/.exec(emailTemplates.results('Asha', 'JEE Main', 120, 40, id).html)[1];

test('results email links to the attempt', () => {
  const id = '3f2b8c1e-5d4a-4b7e-9c10-0a1b2c3d4e5f';
  assert.strictEqual(link(id), `https://app.example.test/results/${id}`);
});

test('results email falls back to the finished tests list for a missing or odd id', () => {
  for (const bad of [undefined, null, '', 'not-a-uuid', '../admin', '<script>', ['x']]) {
    assert.strictEqual(link(bad), 'https://app.example.test/my-tests', `id ${JSON.stringify(bad)}`);
  }
});
