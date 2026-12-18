/**
 * 통합 검색 설명 글의 센터 이름 묶음(hubCentersPhrase, PR #264 채점 권고 1 · 다듬기 8차).
 * 실행: node --test src/lib/__tests__/center-phrase.test.ts
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hubCentersPhrase } from '../center-phrase.ts';

test('hubCentersPhrase: 보이는 센터 차례로 "송도 · 청라 · 시흥배곧 · 김포한강센터" 꼴 — 감춘 센터는 빠지고 다시 켜면 들어감', () => {
  const four = ['송도센터', '청라센터', '시흥배곧센터', '김포한강센터'];
  assert.equal(hubCentersPhrase(four), '송도 · 청라 · 시흥배곧 · 김포한강센터', '지금 확정 문구와 같은 글자');
  assert.equal(hubCentersPhrase([...four, '산본센터']), '송도 · 청라 · 시흥배곧 · 김포한강 · 산본센터', '산본을 다시 켜면 들어감');
  assert.equal(hubCentersPhrase(['송도센터', '시흥배곧센터', '김포한강센터']), '송도 · 시흥배곧 · 김포한강센터', '청라를 감추면 빠짐');
  assert.equal(hubCentersPhrase(['송도센터']), '송도센터');
  assert.equal(hubCentersPhrase([]), '');
});
