/**
 * PR 328 채점 감점 −2(reviews/328/wyDJs0MjEhuDRdK.md) — 총괄 지시 msg_e85e09679016 1번.
 *   1. "3/6원어치" · "3.5원어치" · "1.5원어치" · "3/6원정도" · "3/6원어치를"이 날짜로 읽혔다(WON_AMOUNT 조사 목록에 어치 · 정도 없음).
 *   3. 끝 날짜 줄(asEnd)이 먼저 오고 같은 범위의 시작 줄이 이름만 달리 뒤에 오면("휴원" · "설 연휴 휴원") 범위 줄이 두 번 남았다(A11).
 * 화면 원본(memo-parse.ts)과 서버 복사본(memo-rules.ts) 둘 다 본다. 고치기 전 코드에서는 단언으로 떨어진다.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readMemo as serverRead } from './memo-rules.ts';
import { readMemo as screenRead } from '../../../src/lib/admin/memo-parse.ts';
import { verifyExtract } from './verify.ts';
import { emptyEvent, reply } from './test-fixtures.mjs';

const BASE = '2026-12-22';
const ranges = (read, s) => read(s, { base: BASE, limit: 999 }).dates.map((d) => [d.value.start, d.value.end]);
const both = (s, want) => {
  for (const [copy, read] of [['화면', screenRead], ['서버', serverRead]]) assert.deepEqual(ranges(read, s), want, `${copy} ${s}`);
};

test('PR 328 채점 −1: "원어치" · "원정도"는 금액이다 — 날짜가 아니다(화면 · 서버 복사본 같음)', () => {
  for (const s of ['간식 3/6원어치 구매', '간식 3.5원어치', '1.5원어치', '3/6원정도', '3/6원어치를 샀다', '3/6원정도의 비용']) both(s, []);
});

test('PR 328 채점 −1 이웃: 범위 뒤 낱말 · 다른 금액 꼴은 그대로', () => {
  both('3/2~3/6 원서접수 마감', [['2027-03-02', '2027-03-06']]);
  both('2/9~2/11 원어민 수업', [['2027-02-09', '2027-02-11']]);
  both('교재비 3/4 납부 45,000원', [['2027-03-04', '']]);
  for (const s of ['보상 3.5원짜리 스티커', '3/6원만', '3/6원 어치']) both(s, []);
});

const M1 = '[가짜] 2월 소식\n2/9~2/11 설 연휴 휴원\n2/20 진단 평가';
const Q = '2/9~2/11 설 연휴 휴원';
const rows = (dates) =>
  verifyExtract(reply({ kind_suggest: 'newsletter', facts: { classes: [], event: emptyEvent(), dates } }), { source: 'memo', text: M1, base: BASE, ourNames: [] })
    .extracted.facts.dates.map((d) => [d.date.value, d.end_date.value, d.label.value]);

test('PR 328 채점 −1(A11): 끝 날짜 줄 뒤에 같은 범위의 시작 줄이 이름만 달리 오면 범위 줄은 하나(시작 줄 이름)', () => {
  assert.deepEqual(rows([{ date: '2027-02-11', label: '휴원', quote: Q }, { date: '2027-02-09', label: '설 연휴 휴원', quote: Q }]), [['2027-02-09', '2027-02-11', '설 연휴 휴원']]);
  // 순서가 반대(시작 줄 먼저 · 이름 다름)도 하나
  assert.deepEqual(rows([{ date: '2027-02-09', label: '설 연휴 휴원', quote: Q }, { date: '2027-02-11', label: '휴원', quote: Q }]), [['2027-02-09', '2027-02-11', '설 연휴 휴원']]);
});

test('PR 328 채점 −1(A11) 이웃: 끝 줄만 · 다른 일정은 그대로', () => {
  assert.deepEqual(rows([{ date: '2027-02-11', label: '휴원', quote: Q }]), [['2027-02-09', '2027-02-11', '휴원']]);
  assert.deepEqual(rows([{ date: '2027-02-11', label: '휴원', quote: Q }, { date: '2027-02-20', label: '진단 평가', quote: '2/20 진단 평가' }]), [
    ['2027-02-09', '2027-02-11', '휴원'],
    ['2027-02-20', '', '진단 평가'],
  ]);
  // 같은 범위를 이름이 다른 두 일정으로 준 바꾸지 않은 줄 둘은 그대로 둔다(빼기는 바꾼 줄만 본다)
  assert.equal(rows([{ date: '2027-02-09', label: '휴원', quote: Q }, { date: '2027-02-09', label: '보강', quote: Q }]).length, 2);
});
