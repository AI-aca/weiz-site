/**
 * 관리자 실제 상황 따라가기 12-25 규칙(DOM 없음): 이미 지난 일정 날짜 확인(publish-check.ts pastEventHits) · 날짜만 골랐을 때의 까닭(inquiry-edit.ts dayProblem).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as check from '../publish-check.ts';
import { blocks, CONFIRM_TEXT, confirmGate, pastEventHits, publishCheck, verdict, verdictText } from '../publish-check.ts';
import { dayProblem } from '../inquiry-edit.ts';

const NOW = Date.parse('2026-12-25T03:00:00Z');
const at = (event_at: string, ends_at: string | null = null) => ({ event_at, ends_at });

test('지난 일정: 시작(끝 시각이 있으면 끝)이 지났을 때만, 막지 않고 확인만', () => {
  const hits = pastEventHits(at('2026-01-15T05:00:00Z'), null, NOW);
  assert.equal(hits.length, 1);
  assert.equal(hits[0].sentence, '2026. 01. 15.(목) 14:00');
  assert.equal(blocks(hits[0]), false);
  assert.equal(verdict(hits), 'confirm');
  assert.equal(pastEventHits(at('2027-01-15T05:00:00Z'), null, NOW).length, 0);
  // 지금 하는 중(시작은 지났고 끝은 아직)
  assert.equal(pastEventHits(at('2026-12-25T02:00:00Z', '2026-12-25T05:00:00Z'), null, NOW).length, 0);
  assert.equal(pastEventHits(at('2026-12-25T01:00:00Z', '2026-12-25T02:00:00Z'), null, NOW).length, 1);
  for (const none of [null, undefined, {}, at(''), at('아무 글')]) assert.deepEqual(pastEventHits(none, null, NOW), []);
});

test('지난 일정: 일시 칸 알림과 공개 때 묻기가 같은 판정 — 하는 중 · 오늘 뒤 시각은 아님, 오늘 안에서 지났으면 날짜가 아니라 시각', () => {
  const { eventPast } = check;
  assert.equal(typeof eventPast, 'function', '일시 칸 알림과 같이 쓰는 판정이 없음');
  assert.equal(eventPast('2026-12-25T02:00:00Z', '2026-12-25T05:00:00Z', NOW), null);
  assert.equal(eventPast('2026-12-25T03:01:00Z', null, NOW), null);
  assert.equal(eventPast('2026-12-25T02:00:00Z', null, NOW), 'time');
  assert.equal(eventPast('2026-12-24T15:00:00Z', null, NOW), 'time'); // 한국 0시
  assert.equal(eventPast('2026-12-24T14:59:00Z', null, NOW), 'day');
  assert.equal(eventPast('', null, NOW), null);
  assert.match(verdictText(pastEventHits(at('2026-12-25T02:00:00Z'), null, NOW)), /^일정 시각이 이미 지났습니다\(2026\. 12\. 25\.\(금\) 11:00\)\. 시각을 잘못/);
});

test('지난 일정: 공개 중인 일정의 날짜를 그대로 두면 묻지 않고, 다른 지난 날짜로 바꾸면 묻는다(시각 표기가 달라도 같은 때면 같음)', () => {
  const before = at('2026-01-15T05:00:00+00:00');
  assert.equal(pastEventHits(at('2026-01-15T14:00:00+09:00'), before, NOW).length, 0);
  assert.equal(pastEventHits(at('2026-01-16T05:00:00Z'), before, NOW).length, 1);
});

test('문구: 대괄호만이면 지금 글 그대로, 지난 날짜면 날짜를 적고, 둘 다면 둘 다 · 저장 길은 끝말만 다름', () => {
  const bracket = publishCheck([{ label: '본문', text: '[자리표시] 입니다' }]);
  const past = pastEventHits(at('2026-01-15T05:00:00Z'), null, NOW);
  assert.equal(verdictText(bracket), CONFIRM_TEXT);
  assert.match(verdictText(past), /^일정 날짜가 이미 지났습니다\(2026\. 01\. 15\.\(목\) 14:00\)\..*그대로 공개합니다\.$/);
  assert.match(verdictText(past, 'save'), /그대로 저장합니다\.$/);
  assert.match(verdictText([...bracket, ...past]), /이미 지났고\(2026.*대괄호 글자도 있습니다.*그대로 공개합니다\.$/);
});

test('문지기: 같은 지난 날짜로 두 번째 누름에 통과, 다른 지난 날짜로 바꾸면 다시 묻는다', () => {
  const gate = confirmGate();
  const a = pastEventHits(at('2026-01-15T05:00:00Z'), null, NOW);
  const b = pastEventHits(at('2026-02-15T05:00:00Z'), null, NOW);
  assert.deepEqual([gate.pass(a), gate.pass(b), gate.pass(b)], [false, false, true]);
});

test('날짜만 골랐을 때: 일요일 · 센터 정기 휴무 · 지난 날짜는 까닭, 받는 날은 빈 글', () => {
  const center = { name: '송도센터', closed: [0, 1] };
  assert.match(dayProblem('2026-12-27', center, NOW), /^일요일은 예약을 받지 않습니다/);
  assert.equal(dayProblem('2026-12-28', center, NOW), '송도센터는 월요일 정기 휴무입니다. 다른 날짜를 골라 주세요.');
  assert.equal(dayProblem('2026-12-28', undefined, NOW), '');
  assert.match(dayProblem('2026-12-24', center, NOW), /오늘 이후/);
  assert.equal(dayProblem('2026-12-30', center, NOW), '');
  assert.equal(dayProblem('', center, NOW), '');
});
