// Run: npm run test:unit --prefix frontend   (node --test, no extra dependency)
import test from 'node:test';
import assert from 'node:assert/strict';
import { targetFor, askFor, planGaps, estimate, daysNeeded, topicFor, classReadiness, MAX_ROUNDS } from '../bankPlan.js';

const sec = (name, required, approved, draft = 0) => ({ name, required, approved, draft });
const cls = (...s) => ({ data: { sections: s, availability: { status: s.every(x => x.approved >= x.required) ? 'ready' : 'building' } } });

test('targetFor: the spare is 20% with a floor of 2, and can be switched off', () => {
  assert.deepEqual([15, 20, 10, 5].map(r => targetFor(r)), [18, 24, 12, 7]);
  assert.deepEqual([15, 20, 10, 5].map(r => targetFor(r, false)), [15, 20, 10, 5]);
  assert.equal(targetFor(1), 3);
});

test('askFor: more than the gap (drafts get rejected), never above the server ceiling, never a pointless tiny build', () => {
  assert.equal(askFor(20, 20), 20);
  assert.equal(askFor(8, 20), 12);
  assert.equal(askFor(1, 20), 5);
  assert.equal(askFor(30, 20), 20);
  assert.equal(askFor(40, 40), 40);
});

test('planGaps: only what is below target, per class and section; a full class with its spare needs nothing', () => {
  const cov = { 6: cls(sec('A', 15, 18), sec('B', 20, 24)), 7: cls(sec('A', 15, 10), sec('B', 20, 20)), 8: { loading: true } };
  assert.deepEqual(planGaps([6, 7, 8], cov), [
    { cls: 7, section: 'A', required: 15, approved: 10, target: 18, need: 8 },
    { cls: 7, section: 'B', required: 20, approved: 20, target: 24, need: 4 },
  ]);
  assert.deepEqual(planGaps([7], cov, false), [{ cls: 7, section: 'A', required: 15, approved: 10, target: 15, need: 5 }]);
});

test('estimate: min builds assume no rejections, the worst case uses every round', () => {
  const gaps = [{ need: 18 }, { need: 24 }, { need: 12 }, { need: 7 }];
  assert.deepEqual(estimate(gaps, 20), { sections: 4, minBuilds: 1 + 2 + 1 + 1, worstBuilds: 4 * MAX_ROUNDS });
  assert.deepEqual(estimate([], 20), { sections: 0, minBuilds: 0, worstBuilds: 0 });
});

test('daysNeeded: days with builds to run; today counts only if it has builds left', () => {
  assert.equal(daysNeeded(0, 10), 0);
  assert.equal(daysNeeded(10, 10), 1);
  assert.equal(daysNeeded(11, 10), 2);
  assert.equal(daysNeeded(10, 10, 4), 2);       // 6 left today, 4 tomorrow
  assert.equal(daysNeeded(6, 10, 4), 1);
  assert.equal(daysNeeded(25, 10), 3);
  assert.equal(daysNeeded(15, 5, 5), 3);        // nothing left today: three days of 5, starting after the reset
  assert.equal(daysNeeded(5, 5, 9), 1);         // used past the cap (cap lowered later): still left = 0
  assert.equal(daysNeeded(5, 0), Infinity);
});

test('topicFor: rotates through sub-topics, always passes the server topic rule', () => {
  const seen = new Set(Array.from({ length: 6 }, (_, i) => topicFor('Logical Reasoning', i)));
  assert.equal(seen.size, 6);
  assert.equal(topicFor('Logical Reasoning', 6), topicFor('Logical Reasoning', 0));
  assert.equal(topicFor('Logical Reasoning', -1), topicFor('Logical Reasoning', 5));
  for (const s of ['Logical Reasoning', 'Mathematical Reasoning', 'Everyday Mathematics', 'Achievers Section', 'Some New Section!', '??']) {
    for (let i = 0; i < 8; i++) assert.match(topicFor(s, i), /^[\p{L}\p{N} ,.'&()/+:-]{3,120}$/u, `${s} #${i}`);
  }
});

test('classReadiness: ready with spare, ready with none, short by how much, and the non-data states', () => {
  assert.deepEqual(classReadiness(cls(sec('A', 15, 18), sec('B', 20, 22))).spare, 2);
  assert.equal(classReadiness(cls(sec('A', 15, 15), sec('B', 20, 22))).spare, 0);
  const short = classReadiness(cls(sec('A', 15, 12, 2), sec('B', 20, 30)));
  assert.equal(short.state, 'building');
  assert.deepEqual(short.short, [{ name: 'A', by: 3, approved: 12, required: 15, draft: 2 }]);
  assert.equal(short.approvedTotal, 12 + 20);      // surplus in one section cannot cover a gap in another
  assert.equal(classReadiness(undefined).state, 'loading');
  assert.equal(classReadiness({ error: 'x' }).state, 'error');
  assert.equal(classReadiness({ notServed: true }).state, 'notServed');
});
