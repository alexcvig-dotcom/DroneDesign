import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MODELS } from '../js/data/models.js';
import { designReport, defaultSelection } from '../js/build.js';
import { buildQuiz } from '../js/quiz.js';

test('每個機型都能產生有效題目', () => {
  for (const m of MODELS) {
    const q = buildQuiz(m, designReport(m, defaultSelection(m)), { seed: 3 });
    assert.equal(q.length, 8);
    for (const item of q) {
      assert.ok(item.options.length >= 2, item.q);
      assert.equal(new Set(item.options).size, item.options.length, `重複選項：${item.q}`);
      assert.ok(item.answer >= 0 && item.answer < item.options.length);
      assert.ok(item.explain);
    }
  }
});
