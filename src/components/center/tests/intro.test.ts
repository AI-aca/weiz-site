/**
 * 센터 첫 화면 소개 · 센터 메인 검색 설명 글 시험. 실행: node --test src/components/center/tests/intro.test.ts
 * 기대값은 총괄 확정 문구(2026-12-17)를 글자 그대로 옮긴 것이다(오타 · 띄어쓰기까지 비교).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { centerDescription, centerIntro } from '../lib/intro.ts';

const INTRO = {
  songdo: '인천 연수구 송도 지역에서 초등·중등 수학·과학 탐구 수업을 운영하는 와이즈만 송도센터입니다.',
  cheongna: '인천 서구 청라 지역에서 초등·중등 수학·과학 탐구 수업을 운영하는 와이즈만 청라센터입니다.',
  baegot: '경기 시흥 배곧 지역에서 초등·중등 수학·과학 탐구 수업을 운영하는 와이즈만 시흥배곧센터입니다.',
  gimpo: '경기 김포 한강신도시 지역에서 초등·중등 수학·과학 탐구 수업을 운영하는 와이즈만 김포한강센터입니다.',
};

const DESCRIPTION = {
  songdo: '와이즈만 송도센터(인천 연수구 신송로)입니다. 초등 · 중등 수학 · 과학 과정과 센터 소식, 합격 실적을 안내하고 진단 테스트를 예약할 수 있습니다.',
  cheongna: '와이즈만 청라센터(인천 서구 청라루비로)입니다. 초등 · 중등 수학 · 과학 과정과 센터 소식, 합격 실적을 안내하고 진단 테스트를 예약할 수 있습니다.',
  baegot: '와이즈만 시흥배곧센터(경기 시흥시 배곧4로)입니다. 초등 · 중등 수학 · 과학 과정과 센터 소식, 합격 실적을 안내하고 진단 테스트를 예약할 수 있습니다.',
  gimpo: '와이즈만 김포한강센터(경기 김포시 김포한강11로)입니다. 초등 · 중등 수학 · 과학 과정과 센터 소식, 합격 실적을 안내하고 진단 테스트를 예약할 수 있습니다.',
};

test('센터 소개 한두 줄: 4개 센터 확정 문구 그대로', () => {
  for (const [id, text] of Object.entries(INTRO)) assert.equal(centerIntro(id), text, id);
});

test('센터 메인 검색 설명 글: 4개 센터 확정 문구 그대로', () => {
  for (const [id, text] of Object.entries(DESCRIPTION)) assert.equal(centerDescription(id), text, id);
});

test('확정 문구가 없는 센터(감춘 산본 · 모르는 id)는 null → 화면은 [자리표시]', () => {
  for (const id of ['sanbon', 'unknown', '']) {
    assert.equal(centerIntro(id), null, id);
    assert.equal(centerDescription(id), null, id);
  }
});
