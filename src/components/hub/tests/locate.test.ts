/**
 * [내 위치에서 가까운 센터] 단추를 그릴지(locate.ts, 방문자 점검 2026-12-19 가1) 시험. 실행: node --test src/components/hub/tests/locate.test.ts
 * 빌드 HTML 에 단추가 없는 것(가짜 센터는 좌표 없음)은 hub.e2e.mjs 가 본다.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canLocate, hasCoord } from '../locate.ts';

test('canLocate: 좌표가 있는 센터가 하나도 없으면 false(단추를 그리지 않음), 하나라도 있으면 true', () => {
  assert.equal(canLocate([]), false);
  assert.equal(canLocate([{ lat: null, lng: null }, { lat: null, lng: null }]), false);
  assert.equal(canLocate([{ lat: 37.39, lng: null }, { lat: null, lng: 126.64 }]), false, '한쪽만 있는 센터는 셈하지 않음');
  assert.equal(canLocate([{ lat: null, lng: null }, { lat: 37.39, lng: 126.64 }]), true);
  assert.equal(hasCoord({ lat: Number.NaN, lng: 126.64 }), false);
  assert.equal(hasCoord({}), false);
});
