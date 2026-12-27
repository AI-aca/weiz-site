/** 시험 도구 단가: 2순위 모델이 답하면 그 모델 단가로 센다. 실행: node --test scripts/trial-price.test.mjs */
import test from 'node:test';
import assert from 'node:assert/strict';
import { FALLBACK_MODEL } from '../supabase/functions/_shared/model-fallback.ts';
import { MODEL } from '../supabase/functions/ai-write/config.ts';
import { answerPrice, SECOND_FLOOR } from './trial-price.mjs';

const primary = { input_per_m: 3, output_per_m: 15, source: '[가짜]', confirmed: true };
const second = FALLBACK_MODEL[MODEL];
const file = (row) => ({ models: { [MODEL]: { input_per_m: 3, output_per_m: 15 }, ...(row ? { [second]: row } : {}) } });

test('답한 모델 단가: 2순위 줄이 있으면 그 값, 하한보다 낮으면 하한', () => {
  assert.ok(SECOND_FLOOR[second], '서버의 2순위 모델이 단가표에 있다');
  const p = answerPrice(file({ input_per_m: 1.5, output_per_m: 7.5 }), second, primary, MODEL);
  assert.deepEqual([p.model, p.input_per_m, p.output_per_m, p.source], [second, 1.5, 7.5, '[가짜]']);
  const half = answerPrice(file({ input_per_m: 0.75, output_per_m: 3.75 }), second, primary, MODEL);
  assert.deepEqual([half.input_per_m, half.output_per_m], [1.5, 7.5]);
});

test('답한 모델 단가: 파일에 없거나 값이 이상하거나 모르는 모델 · 1순위면 1순위 단가 그대로', () => {
  assert.equal(answerPrice(file(), second, primary, MODEL), primary);
  assert.equal(answerPrice(null, second, primary, MODEL), primary);
  assert.equal(answerPrice(file({ input_per_m: 0, output_per_m: 7.5 }), second, primary, MODEL), primary);
  assert.equal(answerPrice(file(), MODEL, primary, MODEL), primary);
  assert.equal(answerPrice(file(), undefined, primary, MODEL), primary);
  assert.equal(answerPrice({ models: { x: { input_per_m: 0.1, output_per_m: 0.1 } } }, 'x', primary, MODEL), primary);
});
