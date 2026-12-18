/**
 * 예약함 찾기 · 기간(Item 166 가-6 · 가-7) 순수 규칙: 글자 찾기(이름 · 연락처 뒤 4자리 · 학교) · 접수 기간 · 희망 날짜 · 설명회 or 조건 · 이번 달 범위.
 * 네트워크 없음. 화면 흐름(찾기 · 거르기 · 늦은 응답 · 0건 · 읽기 실패 · 신청자 보기)은 inquiry-find.e2e.mjs 가 본다.
 * 실행: node --test src/lib/admin/__tests__/inquiry-find.test.ts
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dayRangeToTimes, FIND_TEXT, kstMonthRange, matchesFind, receivedDays, tidyFind, visitDays, visitOrFilter } from '../inquiry-find.ts';

const ROW = { student_name: '김민수', school: '송도 중학교', parent_phone: '010-1234-5678' };
/** 2026-12-18 10:00 한국 시간(01:00Z) */
const NOW = Date.parse('2026-12-18T01:00:00Z');

test('찾기: 연락처는 숫자만 비교 — 뒤 4자리 · 가운데 · 하이픈 섞은 전체 번호', () => {
  assert.equal(matchesFind(ROW, '5678'), true);
  assert.equal(matchesFind(ROW, '1234'), true);
  assert.equal(matchesFind(ROW, '010-1234-5678'), true);
  assert.equal(matchesFind(ROW, '01012345678'), true);
  assert.equal(matchesFind(ROW, '9999'), false);
  // 저장된 번호가 하이픈 없는 꼴이어도
  assert.equal(matchesFind({ ...ROW, parent_phone: '01098765432' }, '5432'), true);
  // 숫자 찾기는 이름 · 학교를 보지 않는다
  assert.equal(matchesFind({ ...ROW, school: '제2중 5678' }, '5678'), true);
  assert.equal(matchesFind({ ...ROW, parent_phone: '010-0000-0000', school: '제2중 5678' }, '5678'), false);
});

test('찾기: 이름 · 학교는 공백을 빼고 일부만 맞아도(대소문자 무시)', () => {
  assert.equal(matchesFind(ROW, '민수'), true);
  assert.equal(matchesFind(ROW, '김 민수'), true);
  assert.equal(matchesFind(ROW, '송도중'), true);
  assert.equal(matchesFind(ROW, '청라'), false);
  assert.equal(matchesFind({ ...ROW, school: 'Global Academy' }, 'global'), true);
  // 연락처는 글자 찾기에서 보지 않는다(010 은 숫자 찾기)
  assert.equal(matchesFind({ student_name: '가', school: null, parent_phone: '010' }, '가나'), false);
});

test('찾기: 빈 글 · 공백만이면 모두 맞음, 다듬기는 앞뒤 공백 · 겹친 공백', () => {
  assert.equal(matchesFind(ROW, ''), true);
  assert.equal(matchesFind(ROW, '   '), true);
  assert.equal(tidyFind('  김   민수 '), '김 민수');
  // 빈 칸이 없는 줄(학교 없음)도 오류 없이
  assert.equal(matchesFind({ student_name: '가짜둘', school: null, parent_phone: '01098765432' }, '가짜중'), false);
});

test('접수 기간: 오늘 · 최근 7일 · 30일 · 이번 달 · 직접 선택(한쪽만 · 거꾸로 · 꼴 틀림)', () => {
  assert.deepEqual(receivedDays('', NOW), { from: null, to: null });
  assert.deepEqual(receivedDays('today', NOW), { from: '2026-12-18', to: '2026-12-18' });
  assert.deepEqual(receivedDays('7d', NOW), { from: '2026-12-12', to: '2026-12-18' });
  assert.deepEqual(receivedDays('30d', NOW), { from: '2026-11-19', to: '2026-12-18' });
  assert.deepEqual(receivedDays('month', NOW), { from: '2026-12-01', to: '2026-12-18' });
  assert.deepEqual(receivedDays('custom', NOW, '2026-11-01', ''), { from: '2026-11-01', to: null });
  assert.deepEqual(receivedDays('custom', NOW, '2026-12-10', '2026-12-01'), { error: FIND_TEXT.rangeOrder });
  assert.deepEqual(receivedDays('custom', NOW, '2026-13-40', ''), { error: FIND_TEXT.rangeError });
});

test('한국 날짜 경계: 오늘 밤 23시(14:00Z)도 오늘, 시각 조건은 0시 ~ 다음 날 0시 전', () => {
  assert.deepEqual(receivedDays('today', Date.parse('2026-12-18T14:59:00Z')), { from: '2026-12-18', to: '2026-12-18' });
  assert.deepEqual(receivedDays('today', Date.parse('2026-12-18T15:00:00Z')), { from: '2026-12-19', to: '2026-12-19' });
  assert.deepEqual(dayRangeToTimes({ from: '2026-12-18', to: '2026-12-18' }), { gte: '2026-12-17T15:00:00.000Z', lt: '2026-12-18T15:00:00.000Z' });
  assert.deepEqual(dayRangeToTimes({ from: null, to: '2026-12-31' }), { gte: null, lt: '2026-12-31T15:00:00.000Z' });
});

test('희망 날짜: 오늘 · 내일 · 오늘부터 7일(달 넘김)', () => {
  assert.deepEqual(visitDays('today', NOW), { from: '2026-12-18', to: '2026-12-18' });
  assert.deepEqual(visitDays('tomorrow', NOW), { from: '2026-12-19', to: '2026-12-19' });
  assert.deepEqual(visitDays('next7', Date.parse('2026-12-28T01:00:00Z')), { from: '2026-12-28', to: '2027-01-03' });
  assert.deepEqual(visitDays('', NOW), { from: null, to: null });
});

test('희망 날짜 or 조건: 날짜 범위 또는 그 기간 일정의 신청. 일정이 없으면 null(날짜 조건만 따로)', () => {
  const r = { from: '2026-12-18', to: '2026-12-18' };
  assert.equal(visitOrFilter(r, ['ev-1', 'ev-2']), 'and(preferred_date.gte.2026-12-18,preferred_date.lte.2026-12-18),event_id.in.(ev-1,ev-2)');
  assert.equal(visitOrFilter({ from: '2026-12-18', to: null }, ['ev-1']), 'preferred_date.gte.2026-12-18,event_id.in.(ev-1)');
  assert.equal(visitOrFilter(r, []), null);
  // id 꼴이 아니면 싣지 않는다(조건 글 깨짐 방지)
  assert.equal(visitOrFilter(r, ['a,b)']), null);
});

test('이번 달: 한국 시간 1일 0시 ~ 다음 달 1일 0시, 12월은 다음 해로', () => {
  assert.deepEqual(kstMonthRange(NOW), { gte: '2026-11-30T15:00:00.000Z', lt: '2026-12-31T15:00:00.000Z', label: '2026년 12월' });
  // 12월 31일 밤 23시 59분(한국)은 아직 12월
  assert.equal(kstMonthRange(Date.parse('2026-12-31T14:59:00Z')).label, '2026년 12월');
  assert.equal(kstMonthRange(Date.parse('2026-12-31T15:00:00Z')).label, '2027년 1월');
  assert.equal(kstMonthRange(Date.parse('2027-03-05T00:00:00Z')).lt, '2027-03-31T15:00:00.000Z');
});

test('찾기: 점으로 나눈 번호(010.1234.5678)도 연락처로(PR #253 채점 권고 #4)', () => {
  assert.equal(matchesFind(ROW, '010.1234.5678'), true);
  assert.equal(matchesFind(ROW, '1234.5678'), true);
  assert.equal(matchesFind(ROW, '010.9999.0000'), false);
});
