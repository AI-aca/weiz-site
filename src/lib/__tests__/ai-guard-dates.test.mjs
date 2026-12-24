/**
 * 날짜 · 시각 · 요일 · 기간 · 학년 · 금액 · 횟수를 사람 이름으로 묻지 않는다("3월 20일 학부모 간담회"의 "월 20일" — 총괄 지시 task_d0d18e2a0c49 둘).
 *   1) 셈 · 날짜 꼴 × 뒤에 오는 호칭 표: 묻는 것 0 · 가리는 것 0. 화면 쪽과 서버 함수 쪽 사본을 둘 다 본다.
 *   2) 날짜 바로 옆의 진짜 이름은 그대로 잡는다. 단위 글자와 같은 성(주 · 반 · 차 · 원 · 명 · 천 · 금 …)을 띄어 쓴 것도.
 * 실행: node --test src/lib/__tests__/ai-guard-dates.test.mjs (서버 · 키 · DB 없이). 시험 글의 이름은 모두 [가짜].
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as screen from '../ai-guard.ts';
import * as server from '../../../supabase/functions/_shared/ai-guard.ts';

const SIDES = { 화면: screen, 서버: server };
const TABLE = {
  날짜: ['3월 20일', '12월 3일(목)', '12월 3일 (목)', '12월 3일 목요일', '2027년 3월 20일', '3월 20~22일', '3월 20일~4월 3일', '3/20(토)', '3.20.(토)', '2027.3.20.', '3월 말', '3월 초', '시월 이십일', '월 20일'],
  시각: ['오후 2시 30분', '오후 2시', '오전 10시 반', '14:30', '14시~16시', '저녁 7시', '오후 두 시', '금 7시', '수 5시'],
  요일: ['월요일', '매주 화요일', '토요일 오전', '셋째 주 토요일', '월, 수, 금', '월·수·금', '월수금'],
  기간: ['1월 2주차', '3개월간', '8주간', '2박 3일', '3월분', '3월호', '이틀', '사흘', '2시간', '90분', '하루 2시간'],
  학년: ['초5~중1', '초5', '고1~2', '예비 중1', '초등 5학년', '중등 1~3학년', '2027학년도', '2027학년도 1학기'],
  금액: ['30만 원', '3만원', '300,000원', '월 30만 원', '수강료 30만원'],
  횟수: ['20명', '선착순 20명', '20여 명', '세 명', '이십 명', '3회', '주 3회', '월 2회', '제2회', '1회차', '2차', '3교시', '2반', '5주년', '3층'],
};
const AFTER = ['학부모 간담회', '학부모님 상담', '담임 상담', '선생님 회의', '원장님 인사', '학생 모집', '대표 강사 소개', '어머님 모임'];
const found = (g, text) => {
  const r = g.maskInput(text);
  return [...r.names, ...r.suspects.map((s) => s.text), ...g.personNameSuspects(text).map((s) => s.text ?? s.match ?? String(s))];
};

for (const [side, g] of Object.entries(SIDES)) {
  for (const [kind, list] of Object.entries(TABLE)) {
    test(`${side} · ${kind} 꼴 ${list.length}가지 × 호칭 ${AFTER.length}가지: 이름으로 묻지 않고 가리지 않는다`, () => {
      const bad = [];
      for (const e of list) for (const a of AFTER) for (const pre of ['', '일정 ']) {
        const text = `${pre}${e} ${a}`;
        const f = found(g, text);
        if (f.length) bad.push(`${text} → ${f.join(' · ')}`);
      }
      assert.deepEqual(bad, []);
    });
  }
  test(`${side} · 조사가 붙은 날짜와 직함 뒤의 날짜도 묻지 않는다`, () => {
    for (const text of ['월요일이라서 쉽니다.', '3교시이며 20명이라서 넉넉합니다.', '학부모 간담회는 3월 20일입니다.', '원장님 3월 인사 말씀', '20명은 학생입니다.'])
      assert.deepEqual(found(g, text), [], text);
  });
}

const NEAR = ['3월 20일 ', '12월 3일(목) ', '오후 2시 30분 ', '오후 두 시 ', '월, 수, 금 ', '토요일 ', '1월 2주차 ', '중1 ', '3학년 ', '20명 ', '3회 ', '30만 원 ', '2반 ', '1번 ', '1. ', '1) ', '1 '];
const NAMES = ['윤가온', '가온', '노 카빈', '주 은아', '반 시우', '차 은우', '원 가빈', '명 세빈', '천 이슬', '금 나리', '만 원 희', '주은', '시은', '정원', '모 가 은', '반 세 빈'];
const flat = (x) => x.replace(/\s/g, '');
const seen = (g, text, name) => {
  const r = g.maskInput(text);
  const n = flat(name);
  return !flat(r.text).includes(n) || r.suspects.some((s) => flat(s.text).includes(n));
};
test('날짜 · 셈 바로 옆의 이름은 그대로 잡는다(화면 · 서버)', () => {
  const miss = [];
  for (const [side, g] of Object.entries(SIDES))
    for (const d of NEAR) for (const n of NAMES) for (const a of [' 학생이 왔습니다.', ' 학부모 상담'])
      if (!seen(g, d + n + a, n)) miss.push(`${side} ${d}${n}${a}`);
  assert.deepEqual(miss, []);
});
test('단위에 이름을 붙여 쓴 것 · 직함과 이름 사이에 날짜가 낀 것도 잡는다', () => {
  for (const g of Object.values(SIDES))
    for (const [text, n] of [['2반윤가온 학생이 왔습니다.', '윤가온'], ['선생님 3월 카빈이 왔습니다.', '카빈'], ['담임 2반 윤가온이 맡습니다.', '윤가온']]) assert.ok(seen(g, text, n), text);
});
