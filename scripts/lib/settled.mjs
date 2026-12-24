/**
 * 브라우저 시험 공용: 화면 움직임이 끝날 때까지 기다리고(최대 5초), 끝나지 않은 움직임이 있으면 그 목록으로 떨어진다.
 * 예전에는 상한 없이 기다려 끝나지 않는 움직임이 있으면 시험이 멈췄다. 상한만 두고 결과를 버리면 조용히 지나치므로 여기서 단언한다(PR 362 채점).
 * 끝이 없는(반복) 움직임은 waitAnimations 가 세지 않는다.
 */
import assert from 'node:assert/strict';
import { waitAnimations } from '../verify.mjs';

export async function settleMotion(page, where = '') {
  assert.deepEqual(await page.evaluate(waitAnimations, 5000), [], `${where || new URL(page.url()).pathname}: 화면 움직임이 5초 안에 끝나지 않음`);
}
