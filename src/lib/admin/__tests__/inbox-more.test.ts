/**
 * 예약함 관리자 점검 고침 2차(../inbox-more.ts) 단위 시험 — 설명회 참석 이름(B-6) · 한꺼번에 표시 계획(B-1) · 같은 연락처(A-1) · 설명회 자리 글(A-2 · B-4) · 직접 넣은 예약 처음 상태(A-4).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { INQUIRY_STATUS } from '../labels.ts';
import {
  BULK_TEXT,
  CONTACT_TEXT,
  CREATE_STATUS,
  bulkCandidates,
  bulkPlan,
  contactIndex,
  inquiryStatusLabel,
  phoneKey,
  sameContact,
  seatFilledText,
  seatFreedText,
  seatLine,
  statusOptionsFor,
} from '../inbox-more.ts';

test('B-6: 설명회 참석 예약의 완료(done)는 "참석", 진단 테스트 · 상담은 "완료" 그대로, 다른 상태는 같은 이름', () => {
  assert.equal(inquiryStatusLabel('event', 'done'), '참석');
  assert.equal(inquiryStatusLabel('test', 'done'), '완료');
  assert.equal(inquiryStatusLabel('consult', 'done'), '완료');
  assert.equal(inquiryStatusLabel('event', 'no_show'), '불참');
  assert.equal(inquiryStatusLabel('event', 'booked'), '예약확정');
  // 상태 칩: 종류를 모르면 "완료 · 참석", 설명회면 "참석", 진단이면 "완료"
  const done = (kind: string | null) => statusOptionsFor(INQUIRY_STATUS, kind).find((o) => o.value === 'done')?.label;
  assert.equal(done(null), '완료 · 참석');
  assert.equal(done('event'), '참석');
  assert.equal(done('test'), '완료');
  // 값(DB)은 그대로
  assert.deepEqual(statusOptionsFor(INQUIRY_STATUS, 'event').map((o) => o.value), INQUIRY_STATUS.map((o) => o.value));
});

test('B-1: 한꺼번에 표시 — 취소한 신청은 고르기에서 빼고, 이미 그 상태인 줄은 보내지 않고, 되돌릴 바꾸기 전 상태를 남긴다', () => {
  const rows = [
    { id: 'a', status: 'new' },
    { id: 'b', status: 'done' },
    { id: 'c', status: 'canceled' },
    { id: 'd', status: 'booked' },
  ];
  assert.deepEqual(bulkCandidates(rows).map((r) => r.id), ['a', 'b', 'd']);
  assert.deepEqual(bulkPlan(rows, new Set(['a', 'b', 'd']), 'done'), [
    { id: 'a', from: 'new' },
    { id: 'd', from: 'booked' },
  ]);
  assert.deepEqual(bulkPlan(rows, new Set(['b']), 'no_show'), [{ id: 'b', from: 'done' }]);
  assert.equal(BULK_TEXT.confirm(3, '참석'), '3명을 "참석"(으)로 표시합니다. 맞으면 [표시하기]를 누르세요.');
  assert.equal(BULK_TEXT.done(3, '불참'), '3명을 "불참"(으)로 표시했습니다.');
});

test('A-1: 같은 연락처 — 숫자만 견주고(하이픈 무시), 열린 예약끼리만, 자기 줄은 빼고, 짧은 번호는 묶지 않는다', () => {
  assert.equal(phoneKey('010-1234-5678'), '01012345678');
  assert.equal(phoneKey('1234'), '');
  assert.equal(phoneKey(null), '');
  const idx = contactIndex([
    { id: '1', parent_phone: '010-1234-5678', status: 'new' },
    { id: '2', parent_phone: '01012345678', status: 'booked' },
    { id: '3', parent_phone: '01012345678', status: 'canceled' },
    { id: '4', parent_phone: '01012345678', status: 'done' },
    { id: '5', parent_phone: '0109', status: 'new' },
    { id: '6', parent_phone: '0109', status: 'new' },
  ]);
  assert.deepEqual(sameContact(idx, '010 1234 5678', '1').map((r) => r.id), ['2']);
  assert.deepEqual(sameContact(idx, '01012345678', null).map((r) => r.id), ['1', '2']);
  assert.deepEqual(sameContact(idx, '0109', '5'), []);
  // 중복이라고 단정하지 않는 글
  assert.doesNotMatch(CONTACT_TEXT.line(2), /중복/);
  assert.match(CONTACT_TEXT.line(2), /형제 · 남매/);
});

test('A-2 · B-4: 설명회 자리 한 줄 — 정원 · 신청 수 · 마감 까닭, 자리가 난 순간 · 찬 순간 안내', () => {
  assert.equal(seatLine({ capacity: 30, count: 30, closed: true, reason: 'full' }), '정원 30명 중 30명 · 마감됨(정원이 차서 자동 마감)');
  assert.equal(seatLine({ capacity: 30, count: 12, closed: false, reason: null }), '정원 30명 중 12명 · 받는 중');
  assert.equal(seatLine({ capacity: 30, count: 30, closed: false, reason: null }), '정원 30명 중 30명 · 다 참(열려 있음)');
  assert.equal(seatLine({ capacity: null, count: 4, closed: false, reason: null }), '신청 4명 · 정원 없음 · 받는 중');
  assert.equal(seatLine({ capacity: 10, count: 3, closed: true, reason: 'manual' }), '정원 10명 중 3명 · 마감됨');
  // 자동 마감된 일정에 자리가 남: [마감 풀기] 안내 / 관리자 마감 · 아직 찬 일정은 안내 없음
  assert.match(seatFreedText({ capacity: 30, count: 29, closed: true, reason: 'full' }) ?? '', /^자리가 났습니다\(정원 30명 중 29명 · 마감됨\(정원이 차서 자동 마감\)\)\. 다시 받으려면 설명회·간담회 화면에서 \[마감 풀기\]를 누르세요\.$/);
  assert.equal(seatFreedText({ capacity: 30, count: 29, closed: true, reason: 'manual' }), null);
  assert.equal(seatFreedText({ capacity: 30, count: 30, closed: true, reason: 'full' }), null);
  assert.equal(seatFilledText({ capacity: 2, count: 2, closed: true, reason: 'full' }), '이 신청으로 정원이 찼습니다(정원 2명 중 2명 · 마감됨(정원이 차서 자동 마감)).');
  assert.equal(seatFilledText({ capacity: 2, count: 1, closed: false, reason: null }), null);
  assert.equal(seatFilledText({ capacity: null, count: 9, closed: false, reason: null }), null);
});

test('A-4: 관리자가 직접 넣는 예약의 처음 상태는 예약확정(booked — 원장님 결정 2026-12-19)', () => {
  assert.equal(CREATE_STATUS, 'booked');
  assert.equal(INQUIRY_STATUS.find((o) => o.value === CREATE_STATUS)?.label, '예약확정');
});
