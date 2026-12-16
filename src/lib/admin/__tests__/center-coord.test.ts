/**
 * 센터 정보 위도 · 경도 범위 검사(../center-coord.ts) — 최종 점검 2부 C 감점 1(위도 999 가 저장됨).
 * 실행: node --test src/lib/admin/__tests__/center-coord.test.ts
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { COORD_TEXT, coordCheck } from '../center-coord.ts';

test('지구 밖 좌표는 막는다(위도 -90~90 · 경도 -180~180, 끝값은 통과 범위)', () => {
  assert.deepEqual(coordCheck('lat', 999), { kind: 'error', text: COORD_TEXT.lat });
  assert.deepEqual(coordCheck('lat', -90.0001), { kind: 'error', text: COORD_TEXT.lat });
  assert.deepEqual(coordCheck('lng', 180.5), { kind: 'error', text: COORD_TEXT.lng });
  assert.deepEqual(coordCheck('lng', Number.NaN), { kind: 'error', text: COORD_TEXT.lng });
  assert.notEqual(coordCheck('lat', 90)?.kind, 'error');
  assert.notEqual(coordCheck('lng', -180)?.kind, 'error');
});

test('우리나라 밖(위도 33~39 · 경도 124~132)은 경고만, 안이면 통과', () => {
  assert.deepEqual(coordCheck('lat', 126.65), { kind: 'error', text: COORD_TEXT.lat });
  assert.deepEqual(coordCheck('lng', 37.38), { kind: 'warn', text: COORD_TEXT.korea }, '위도 · 경도를 바꿔 넣은 경우');
  assert.equal(coordCheck('lat', 37.38), null);
  assert.equal(coordCheck('lng', 126.65), null);
  assert.equal(coordCheck('lat', 0)?.kind, 'warn');
});
