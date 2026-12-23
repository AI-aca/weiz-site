/**
 * PR 329 채점 감점 −1(reviews/329/5fHPw12tjh8YJX6.md 감점 1 · a12.mts) — 총괄 지시 msg_47d6235fe4ec 2번.
 * A11 고침(겹친 범위 줄 빼기)이 이름을 보지 않게 바뀌어, 서로 다른 두 일정이 같은 범위이고 AI 가 하나를 끝 날짜 줄로 주면 그 일정이 사라졌다.
 * → 같은 범위 + (같은 이름 또는 같은 근거 글)일 때만 같은 일정으로 본다. 고치기 전 코드에서는 단언으로 떨어진다.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { verifyExtract } from './verify.ts';
import { emptyEvent, reply } from './test-fixtures.mjs';

const rows = (text, dates) =>
  verifyExtract(reply({ kind_suggest: 'newsletter', facts: { classes: [], event: emptyEvent(), dates } }), { source: 'memo', text, base: '2026-12-22', ourNames: [] })
    .extracted.facts.dates.map((d) => [d.date.value, d.end_date.value, d.label.value]);

test('PR 329 채점 −1: 같은 범위의 다른 일정 둘("설 연휴 휴원" · "겨울 캠프") — 하나를 끝 날짜 줄로 줘도 둘 다 남는다', () => {
  const text = '[가짜] 2월 소식\n2/9~2/11 설 연휴 휴원\n2/9~2/11 겨울 캠프';
  assert.deepEqual(
    rows(text, [
      { date: '2027-02-09', label: '설 연휴 휴원', quote: '2/9~2/11 설 연휴 휴원' },
      { date: '2027-02-11', label: '겨울 캠프', quote: '2/9~2/11 겨울 캠프' },
    ]),
    [
      ['2027-02-09', '2027-02-11', '설 연휴 휴원'],
      ['2027-02-09', '2027-02-11', '겨울 캠프'],
    ],
  );
  // 순서가 반대(끝 날짜 줄이 먼저)도 둘
  assert.equal(
    rows(text, [
      { date: '2027-02-11', label: '겨울 캠프', quote: '2/9~2/11 겨울 캠프' },
      { date: '2027-02-09', label: '설 연휴 휴원', quote: '2/9~2/11 설 연휴 휴원' },
    ]).length,
    2,
  );
});

test('PR 329 채점 −1 이웃: 같은 일정의 시작 · 끝 줄(근거 글 같음 · 이름만 다름 — A11) · 같은 이름 · 같은 줄 둘은 그대로 하나', () => {
  const text = '[가짜] 2월 소식\n2/9~2/11 설 연휴 휴원\n2/20 진단 평가';
  const Q = '2/9~2/11 설 연휴 휴원';
  assert.deepEqual(rows(text, [{ date: '2027-02-11', label: '휴원', quote: Q }, { date: '2027-02-09', label: '설 연휴 휴원', quote: Q }]), [['2027-02-09', '2027-02-11', '설 연휴 휴원']]);
  assert.deepEqual(rows(text, [{ date: '2027-02-09', label: '설 연휴 휴원', quote: Q }, { date: '2027-02-11', label: '설 연휴 휴원', quote: Q }]), [['2027-02-09', '2027-02-11', '설 연휴 휴원']]);
  assert.deepEqual(rows(text, [{ date: '2027-02-11', label: '설 연휴 휴원', quote: Q }, { date: '2027-02-11', label: '설 연휴 휴원', quote: Q }]), [['2027-02-09', '2027-02-11', '설 연휴 휴원']]);
});
