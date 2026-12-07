/**
 * 센터 페이지 표시 함수 시험(가짜 데이터). 실행: node --test src/components/center/tests/format.test.ts
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { safeHttpUrl } from '../lib/format.ts';

test('안전한 주소만 통과', () => {
  assert.equal(safeHttpUrl('javascript:alert(1)'), null);
  assert.equal(safeHttpUrl('https://map.naver.com/x'), 'https://map.naver.com/x');
  assert.equal(safeHttpUrl(''), null);
});
