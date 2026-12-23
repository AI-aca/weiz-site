/**
 * PR 326 채점 감점 −3(reviews/326/69ippkxbdRQtgr6.md 2절) — 총괄 지시 msg_6990bec79762 1 · 3번.
 *   1. "3/2~3/6 원서 접수": 범위 끝 "3/6" 뒤 "원서"의 "원"을 금액 "6원"으로 읽어(readMemo 금액 막이 · 날짜 꼬리 단위) 끝 날짜가 비었다.
 *      → "원" 뒤가 낱말로 이어지면(원서 · 원장 · 원생 · 원내) 금액이 아니다. 진짜 금액(3,000원 · 6원이)은 그대로 날짜가 아니다.
 *   3. 범위 끝 날짜 줄(asEnd — AI 가 범위의 끝 날짜를 date 로 준 줄)도 "시작 ~ 끝" 한 줄로.
 * 화면 원본(memo-parse.ts)과 서버 복사본(memo-rules.ts) 둘 다 본다. 고치기 전 코드에서는 단언으로 떨어진다.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readMemo as serverRead } from './memo-rules.ts';
import { readMemo as screenRead } from '../../../src/lib/admin/memo-parse.ts';
import { verifyExtract } from './verify.ts';
import { emptyEvent, reply } from './test-fixtures.mjs';
import { readExtracted } from '../../../src/lib/admin/make-from-read.ts';
import { admissionFrom } from '../../../src/lib/admin/make-from-pass.ts';

const BASE = '2026-12-22';
const ranges = (read, s) => read(s, { base: BASE, limit: 999 }).dates.map((d) => [d.value.start, d.value.end]);

/** 채점 사례 + 이웃 5개("원서" · "원장" · "원생" · "원내" · "3,000원") */
const CASES = [
  ['3/2~3/6 원서 접수', [['2027-03-02', '2027-03-06']]],
  ['3/2~3/6원서 접수', [['2027-03-02', '2027-03-06']]],
  ['3/2~3/6 원장 면담', [['2027-03-02', '2027-03-06']]],
  ['2/9~2/11 원생 모집', [['2027-02-09', '2027-02-11']]],
  ['3/2~3/6 원내 행사', [['2027-03-02', '2027-03-06']]],
  ['3/2~3/6 3,000원 납부', [['2027-03-02', '2027-03-06']]],
];

test('PR 326 채점 −3: 범위 뒤 "원"으로 시작하는 낱말(원서 · 원장 · 원생 · 원내)은 금액이 아니다 — 끝 날짜를 읽는다(화면 · 서버 복사본 같음)', () => {
  for (const [s, want] of CASES) {
    for (const [copy, read] of [['화면', screenRead], ['서버', serverRead]]) assert.deepEqual(ranges(read, s), want, `${copy} ${s}`);
  }
});

test('PR 326 채점 −3: 진짜 금액은 그대로 날짜가 아니다("3/6원이" · "1/2원짜리" · "3.5원" · "1/2 원")', () => {
  for (const s of ['참가비는 3/6원이 듭니다', '1/2원짜리 쿠폰', '참가비 3.5원', '참가비 1/2 원', '참가비 3,000원']) {
    for (const [copy, read] of [['화면', screenRead], ['서버', serverRead]]) assert.deepEqual(ranges(read, s), [], `${copy} ${s}`);
  }
});

test('PR 326 채점 −3: 서버 일정 줄 "3/2~3/6 원서 접수"는 끝 날짜까지 채우고, 화면 입시정보 일정에 시작 · 끝이 들어간다', () => {
  const memo = { source: 'memo', text: '[가짜] 과학고 입학전형 안내\n3/2~3/6 원서 접수', base: BASE, ourNames: [] };
  const v = verifyExtract(reply({ kind_suggest: 'admission_story', facts: { classes: [], event: emptyEvent(), dates: [{ date: '2027-03-02', label: '원서 접수', quote: '3/2~3/6 원서 접수' }] } }), memo);
  assert.deepEqual(v.extracted.facts.dates.map((d) => [d.date.value, d.end_date.value]), [['2027-03-02', '2027-03-06']]);
  const x = readExtracted(JSON.parse(JSON.stringify(v.extracted)));
  assert.deepEqual(admissionFrom(x, memo.text, true).templateData.schedules.map((s) => [s.label, s.start_date, s.end_date]), [['원서 접수', '2027-03-02', '2027-03-06']]);
});

test('PR 326 확인하지 않은 것(asEnd): AI 가 범위의 끝 날짜를 date 로 준 줄도 "시작 ~ 끝" — 예전에는 끝 날짜 하루로 보였다', () => {
  const memo = { source: 'memo', text: '[가짜] 2월 소식\n2/9~2/11 설 연휴 휴원', base: BASE, ourNames: [] };
  const v = verifyExtract(reply({ kind_suggest: 'newsletter', facts: { classes: [], event: emptyEvent(), dates: [{ date: '2027-02-11', label: '설 연휴 휴원', quote: '2/9~2/11 설 연휴 휴원' }] } }), memo);
  assert.deepEqual(v.extracted.facts.dates.map((d) => [d.date.value, d.end_date.value, d.date.status]), [['2027-02-09', '2027-02-11', 'guess']]);
  // 시작 · 끝 두 줄로 주면 한 줄로(겹친 줄 빼기)
  const two = verifyExtract(
    reply({
      kind_suggest: 'newsletter',
      facts: {
        classes: [],
        event: emptyEvent(),
        dates: [
          { date: '2027-02-11', label: '설 연휴 휴원', quote: '2/9~2/11 설 연휴 휴원' },
          { date: '2027-02-09', label: '설 연휴 휴원', quote: '2/9~2/11 설 연휴 휴원' },
        ],
      },
    }),
    memo,
  );
  assert.deepEqual(two.extracted.facts.dates.map((d) => [d.date.value, d.end_date.value]), [['2027-02-09', '2027-02-11']]);
});
