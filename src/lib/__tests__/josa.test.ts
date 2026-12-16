/**
 * 조사 고르기 시험. 실행: node --test src/lib/__tests__/josa.test.ts
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { eulReul, eunNeun, euroRo, iGa } from '../josa.ts';

test('을/를: 하위 목록 이름', () => {
  assert.equal(eulReul('설명회·공지'), '를');
  assert.equal(eulReul('수강후기'), '를');
  assert.equal(eulReul('내신분석 글'), '을');
  assert.equal(eulReul('시간표'), '를');
  assert.equal(eulReul('강좌 목록'), '을');
});

test('으로/로: 전화번호·자리표시', () => {
  assert.equal(euroRo('032-123-4567'), '로'); // 칠
  assert.equal(euroRo('032-123-4560'), '으로'); // 영
  assert.equal(euroRo('032-123-4563'), '으로'); // 삼
  assert.equal(euroRo('032-123-4566'), '으로'); // 육
  assert.equal(euroRo('032-123-4568'), '로'); // 팔
  assert.equal(euroRo('032-123-4562'), '로'); // 이
  assert.equal(euroRo('[송도센터 전화번호]'), '로');
  assert.equal(euroRo('센터 전화'), '로');
  assert.equal(euroRo('서울'), '로'); // ㄹ 받침
  assert.equal(euroRo('본점'), '으로');
});

test('이/가: AI 대표 이미지 불합격 까닭', () => {
  assert.equal(iGa('글자'), '가');
  assert.equal(iGa('사람'), '이');
  assert.equal(iGa('로고'), '가');
  assert.equal(iGa('네이비가 아닌 바탕'), '이');
  assert.equal(iGa('맞지 않는 크기 · 비율'), '이');
  assert.equal(iGa('글자 · 사람'), '이');
  assert.equal(iGa('사람 · 글자'), '가');
});

test('판단할 수 없는 글자는 두 조사를 함께', () => {
  assert.equal(iGa('WEIZ'), '이(가)');
  assert.equal(eulReul('WEIZ'), '을(를)');
  assert.equal(euroRo(''), '(으)로');
  assert.equal(eunNeun('WEIZ'), '은(는)');
});

test('은/는: 소식지 목록 이름(post-newsletter.ts 개수 상한 글)', () => {
  assert.equal(eunNeun('주차'), '는');
  assert.equal(eunNeun('공휴일'), '은');
  assert.equal(eunNeun('주요 일정'), '은');
  assert.equal(eunNeun('소식 카드'), '는');
});
