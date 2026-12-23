/**
 * 정원 이름표 뒤 쌍점("정원: 12명") — F14 포스터 글자 · 12-22 실제 시험에서 서버가 capacity 를 unreadable 로 비웠다(총괄 지시 msg_33447c56ca50 F14 확인 중 찾음).
 * 고치기 전 코드에서는 단언으로 떨어진다.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { verifyExtract } from './verify.ts';
import { emptyEvent, reply } from './test-fixtures.mjs';

const cap = (text, value, quote) => {
  const ev = { ...emptyEvent(), capacity: { value, quote } };
  const c = verifyExtract(reply({ kind_suggest: 'event_notice', facts: { classes: [], event: ev, dates: [] } }), { source: 'memo', text, base: '2026-12-22', ourNames: [] }).extracted.facts.event?.capacity;
  // 칸이 모두 비면 일정 상자가 없다(null)
  return c ? [c.value, c.status] : ['', 'empty'];
};

test('정원: 12명 · 모집：10팀 · 선착순 : 8명 — 쌍점이 있어도 정원을 읽는다', () => {
  assert.deepEqual(cap('[가짜] 겨울 특강\n정원: 12명', '12', '정원: 12명'), ['12', 'ok']);
  assert.deepEqual(cap('[가짜] 가족 행사\n모집：10팀', '10', '모집：10팀'), ['10', 'ok']);
  assert.deepEqual(cap('[가짜] 설명회\n선착순 : 8명', '8', '선착순 : 8명'), ['8', 'ok']);
});

test('이웃: 쌍점 없는 꼴은 그대로 · 이름표 없는 숫자 · 다른 단위는 그대로 비움', () => {
  assert.deepEqual(cap('[가짜] 겨울 특강\n정원 12명', '12', '정원 12명'), ['12', 'ok']);
  assert.deepEqual(cap('[가짜] 겨울 특강\n12명이 함께합니다', '12', '12명'), ['', 'empty']);
  assert.deepEqual(cap('[가짜] 겨울 특강\n정원: 12시', '12', '정원: 12시'), ['', 'empty']);
});
