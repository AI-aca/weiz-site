/**
 * 성능 예산 95% 알림(budget.mjs budgetWarnings) 단위 시험 — npm run check 가 통과하며 알림 줄을 내는 기준.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BUDGET, BUDGET_WARN_RATIO, budgetWarnings } from './budget.mjs';

const page = (url, v) => ({ url, js: 0, css: 0, fontBytes: 0, imageMax: 0, ...v });

test('기준은 95%, 네 예산(첫 화면 JS · 렌더를 막는 CSS · preload 글꼴 · 첫 화면 이미지)을 모두 본다', () => {
  assert.equal(BUDGET_WARN_RATIO, 0.95);
  const full = (k, limit) => budgetWarnings([page('/a', { [k]: limit })]).map((w) => w.key);
  assert.deepEqual(full('js', BUDGET.firstScreenJsGzip), ['js']);
  assert.deepEqual(full('css', BUDGET.renderBlockingCssGzip), ['css']);
  assert.deepEqual(full('fontBytes', BUDGET.preloadFontBytes), ['fontBytes']);
  assert.deepEqual(full('imageMax', BUDGET.firstScreenImageBytes), ['imageMax']);
});

test('95% 이하 · 한도 초과(실패로 따로 잡음)는 알림이 아니고, 알림은 가장 큰 쪽 주소 · 값 · 한도를 준다', () => {
  const L = BUDGET.renderBlockingCssGzip;
  assert.deepEqual(budgetWarnings([page('/a', { css: Math.floor(L * 0.95) })]), []);
  assert.deepEqual(budgetWarnings([page('/a', { css: L + 1 })]), []);
  assert.deepEqual(budgetWarnings([page('/a', { css: L - 100 }), page('/b', { css: L - 10 })]), [{ key: 'css', label: '렌더를 막는 CSS(gzip)', url: '/b', value: L - 10, limit: L }]);
});
