/**
 * 값이 바뀌는 낱말 뒤 조사(Item 131 F3 — "사진 3장로" 같은 고정 조사 금지).
 * 같은 꼴: 수업 살펴보기 AI 안내(장/줄 + 으로/로) · 자료로 만들기 반 펼침(반 N + 을/를) · 일정 칸 검사(장소/대상 + 은/는).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LOOK_TEXT } from '../ai-look.ts';
import { MF_CHECK_TEXT } from '../make-from-check.ts';
import { MF_TEXT } from '../make-from-read.ts';
import { EMPTY_EVENT_FORM, validateEventForm } from '../post-event-input.ts';

test('LOOK_TEXT.intro: 사진만이면 "장으로", 한 일 · 메모가 있으면 "줄로"', () => {
  assert.match(LOOK_TEXT.intro(3, 0), /^사진 3장으로 글을 만듭니다\./);
  assert.match(LOOK_TEXT.intro(5, 2), /^사진 5장 · 한 일 · 메모 2줄로 글을 만듭니다\./);
  assert.doesNotMatch(LOOK_TEXT.intro(3, 0), /장로/);
});

test('MF_CHECK_TEXT.opened: 반 번호 읽는 소리에 맞춰 을/를', () => {
  assert.equal(MF_CHECK_TEXT.opened(MF_TEXT.classN(1)), '반 1을 펼쳤습니다.');
  assert.equal(MF_CHECK_TEXT.opened(MF_TEXT.classN(2)), '반 2를 펼쳤습니다.');
  assert.equal(MF_CHECK_TEXT.opened(MF_TEXT.classN(5)), '반 5를 펼쳤습니다.');
});

test('validateEventForm: 장소는 / 대상은 (줄바꿈 · 길이 문구)', () => {
  const form = { ...EMPTY_EVENT_FORM, kind: 'briefing', at: '2027-01-10T14:00', location: '1층\n강의실', target: '중3\n학부모' };
  const { problems } = validateEventForm(form, '겨울 설명회');
  const msg = (f: string) => problems.find((p) => p.field === f)?.message;
  assert.equal(msg('ev_location'), '장소는 줄바꿈 없이 한 줄로 씁니다.');
  assert.equal(msg('ev_target'), '대상은 줄바꿈 없이 한 줄로 씁니다.');
  const long = validateEventForm({ ...form, location: '가'.repeat(500), target: '' }, '겨울 설명회');
  assert.match(long.problems.find((p) => p.field === 'ev_location')?.message ?? '', /^장소는 \d+자까지입니다/);
});
