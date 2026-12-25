/**
 * 하루 따라가기(2026-12-25)에서 찾은 것 — 화면 없이 보는 조각. 화면은 day-walk.e2e.mjs(admin-mock 단계).
 *   신청 마감 읽기(event-deadline.ts) · 메모 채우기에 잇기(memo-fill.ts) · 자료로 만들기에 잇기(make-from-read.ts) · 못 올린 사진 알림(draft.ts)
 * 시험 글은 모두 지어낸 것이다.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as dl from '../event-deadline.ts';
import * as draft from '../editor/draft.ts';
import { planEventFill } from '../editor/memo-fill.ts';
import * as mf from '../make-from-read.ts';
import type { MfExtracted } from '../make-from-read.ts';
import { readEvent } from '../memo-parse.ts';
import { EMPTY_EVENT_FORM } from '../post-event-input.ts';

const { DEADLINE_TEXT, readDeadline, withoutDeadline } = dl;
const BASE = '2026-12-25';
const DAY = '2027-01-20';
const at = (text: string, day = DAY) => readDeadline(text, BASE, day);

test('신청 마감 읽기: 이름표 바로 뒤의 날짜 · 기간의 끝 · "까지 신청"', () => {
  for (const [text, want] of [
    ['신청 마감: 1월 18일까지', '2027-01-18'],
    ['접수 마감일은 1/18', '2027-01-18'],
    ['신청 기한 2027. 1. 18.', '2027-01-18'],
    ['| 신청 마감 | 1월 18일(월) |', '2027-01-18'],
    ['마감: 1월 18일', '2027-01-18'],
    ['신청 기간: 1월 4일(월) ~ 1월 18일(월)', '2027-01-18'],
    ['1월 18일(월)까지 신청해 주세요', '2027-01-18'],
    // 행사가 1월이면 12월 마감은 앞 해
    ['신청 마감: 12월 30일', '2026-12-30'],
  ] as const) {
    const d = at(text);
    assert.equal(d?.value, want, text);
    assert.equal(d?.problem, '', text);
  }
});

test('신청 마감이 아닌 글은 읽지 않는다 — 날짜 없음 · 시작만 · 다른 말이 낀 날짜 · 행사 일시', () => {
  for (const text of ['선착순 마감', '신청은 1월 4일(월)부터 받습니다', '신청 기간: 1월 4일부터', '신청 마감 후 1월 19일에 안내', '일시: 1월 20일 14시까지 오세요', '예약 상담 1월 14일', '2월 등록 마감 1월 29일', '신청하신 분은 1월 14일까지 서류 제출'])
    assert.equal(at(text), null, text);
});

test('값이 둘이거나 행사보다 늦으면 비우고 까닭 · 마감 시각은 칸이 없다고 알림', () => {
  const two = at('신청 마감: 1월 18일\n접수 마감: 1월 15일');
  assert.equal(two?.value, '');
  assert.equal(two?.problem, 'conflict');
  const late = at('신청 마감: 1월 22일');
  assert.equal(late?.value, '');
  assert.equal(late?.problem, 'late');
  assert.equal(at('신청 마감: 1월 18일 오후 6시')?.timed, true);
  // 행사 날짜를 모르면 메모 규칙 그대로 연도 짐작(노란 칸)
  assert.deepEqual(readDeadline('신청 마감: 1월 18일', BASE)?.guess, ['year']);
  assert.match(DEADLINE_TEXT.empty('2027. 01. 20.(수) 10:30'), /정하지 않음.*시작 시각까지/);
});

test('이미 지난 신청 마감은 넣지 않고 그 날짜로 되묻는다(오늘은 지난 날이 아님)', () => {
  for (const [text, day] of [['신청 마감: 2026년 11월 1일', '2026-11-01'], ['신청 마감: 11월 1일', '2026-11-01'], ['12월 24일까지 신청해 주세요', '2026-12-24']] as const) {
    const d = at(text);
    assert.equal(d?.value, '', `${text}: 지난 날짜를 말없이 넣음`);
    assert.equal(d?.problem, 'past', text);
    assert.deepEqual(d?.offers, [day], text);
  }
  assert.equal(at('신청 마감: 12월 25일')?.value, '2026-12-25');
  assert.match(dl.problemText(at('신청 마감: 11월 1일')!), /자료의 신청 마감 2026년 11월 1일은 이미 지났습니다\. 그대로 쓸까요\?/);
});

test('날짜가 둘 이상 적힌 마감은 앞 날짜만 넣지 않고 둘 다로 되묻는다', () => {
  for (const [text, want] of [
    ['신청 마감: 1월 14일 또는 15일', ['2027-01-14', '2027-01-15']],
    ['신청 마감: 1월 14일(목) 18시 또는 1월 15일(금) 18시', ['2027-01-14', '2027-01-15']],
    ['접수 마감 1/14 또는 1/15', ['2027-01-14', '2027-01-15']],
    ['신청 마감: 1월 14일이나 15일', ['2027-01-14', '2027-01-15']],
    ['신청 마감: 1월 14일, 15일', ['2027-01-14', '2027-01-15']],
    ['신청 마감: 1월 14일 / 1월 15일', ['2027-01-14', '2027-01-15']],
    ['신청 기간: 1월 4일 ~ 1월 14일 또는 15일', ['2027-01-14', '2027-01-15']],
    ['1월 14일 또는 1월 15일까지 신청', ['2027-01-14', '2027-01-15']],
    ['1월 14일 또는 15일까지 신청해 주세요', ['2027-01-14', '2027-01-15']],
    ['신청은 1월 14일 또는 15일까지', ['2027-01-14', '2027-01-15']],
    ['신청 마감: 12월 31일 또는 1월 2일', ['2026-12-31', '2027-01-02']],
    ['신청 마감: 1월 14~15일', ['2027-01-14', '2027-01-15']],
    ['신청 마감: 1차 1월 10일, 2차 1월 14일', ['2027-01-10', '2027-01-14']],
    // 둘째가 없는 날짜여도 앞 날짜만 말없이 넣지 않는다
    ['신청 마감: 1월 14일 또는 2월 30일', ['2027-01-14']],
  ] as const) {
    const d = at(text);
    assert.equal(d?.value, '', `${text}: 한 날짜만 말없이 넣음`);
    assert.equal(d?.problem, 'conflict', text);
    assert.deepEqual(d?.offers, want, text);
    assert.equal(withoutDeadline(`${text}\n일시: 1월 20일`, BASE).replace(/\s/g, '').replace(/해주세요/, ''), '일시:1월20일', `${text}: 남은 날짜를 행사 일시로 읽을 수 있음`);
  }
  // 뒤에 다른 일이 이어지는 날짜는 마감이 아니다
  for (const text of ['신청 마감: 1월 14일, 1월 20일 행사', '신청 마감: 1월 14일 또는 정원이 찰 때', '신청 마감 1월 14일, 20일 간담회']) assert.equal(at(text)?.value, '2027-01-14', text);
});

test('없는 날짜 · 두 자리 연도 마감은 말없이 비우지 않는다', () => {
  for (const text of ['신청 마감: 2월 30일', '신청 마감: 13월 4일', "신청 마감: '27.1.14", '2월 30일까지 신청해 주세요', '신청 마감: 1/32']) {
    const d = at(text);
    assert.equal(d?.value, '', text);
    assert.equal(d?.problem, 'unread', `${text}: 까닭 없이 비움`);
    assert.match(dl.problemText(d!), /자료에 적힌 날짜\(.*\)를 읽지 못해 비워 두었습니다/);
  }
  for (const text of ['신청 마감: 선착순 30명', '신청 마감: 10/12명', '선착순 30명까지 신청']) assert.equal(at(text), null, text);
  assert.equal(at('신청 기간: 1월 14~15일')?.value, '2027-01-15');
});

test('행사 날짜를 바꾸면 신청 마감을 다시 보라고 한다: 옛 날짜 기준 그대로 · 새 날짜보다 뒤, 고치거나 확인하면 그친다', () => {
  assert.equal(typeof dl.staleDeadline, 'function', '날짜를 바꿔도 신청 마감을 견주지 않음');
  const seen = (day: string, apply: string): dl.DeadlineSeen => ({ day, apply });
  const s = seen('2027-01-20', '2027-01-18');
  assert.equal(dl.staleDeadline(s, '2027-01-20', '2027-01-18'), '', '바꾸지 않았는데 말함');
  assert.equal(dl.staleDeadline(s, '0002-01-27', '2027-01-18'), '', '연도를 치는 중에 말함');
  assert.equal(dl.staleDeadline(s, '2027-01-27', '2027-01-18'), 'old');
  assert.equal(dl.staleDeadline(s, '2027-01-15', '2027-01-18'), 'late');
  assert.equal(dl.staleDeadline(s, '2027-01-20', '2027-01-18'), '', '날짜를 되돌렸는데 말함');
  assert.equal(dl.staleDeadline(s, '2027-01-27', '2027-01-25'), '', '마감을 고쳤는데 말함');
  assert.equal(dl.staleDeadline(s, '2027-01-29', '2027-01-25'), 'old', '고친 뒤 날짜를 또 바꿈');
  // 비운 마감 · 행사 날짜보다 먼저 넣은 마감은 견줄 옛 날짜가 없다
  assert.equal(dl.staleDeadline(seen('2027-01-20', ''), '2027-01-27', ''), '');
  assert.equal(dl.staleDeadline(seen('', '2027-01-18'), '2027-01-20', '2027-01-18'), '');
  // 늦은 줄 알고 [확인했습니다]: 그 날짜에서만 그친다
  assert.equal(dl.staleDeadline({ day: '2027-01-15', apply: '2027-01-18', ok: '2027-01-15' }, '2027-01-15', '2027-01-18'), '');
  assert.equal(dl.staleDeadline({ day: '2027-01-15', apply: '2027-01-18', ok: '2027-01-15' }, '2027-01-14', '2027-01-18'), 'late');
});

const MEMO = ['겨울방학 학부모 간담회', '일시: 2027년 1월 20일(수) 오전 10시 30분 ~ 12시', '장소: 송도센터 상담실', '신청 마감: 1월 18일까지', '정원 12명'].join('\n');

test('메모 채우기: 신청 마감 줄이 있어도 행사 일시를 비우지 않고, 마감 칸을 채운다', () => {
  const plain = readEvent(MEMO, { base: BASE });
  assert.equal(plain.date, undefined, '마감 줄을 빼지 않고 읽으면 날짜가 둘이라 비었다(고치기 전 화면이 하던 일)');
  const text = withoutDeadline(MEMO, BASE);
  assert.equal(text.length, MEMO.length, '자리가 그대로여야 원문 조각이 어긋나지 않는다');
  const ev = readEvent(text, { base: BASE });
  const p = planEventFill({ ...EMPTY_EVENT_FORM, target_grades: [] }, ev, BASE, { deadline: readDeadline(MEMO, BASE, ev.date?.value) });
  assert.equal(p.next.at, '2027-01-20T10:30');
  assert.equal(p.next.end, '12:00');
  assert.equal(p.next.apply, '2027-01-18');
  assert.equal(p.marks.get('ev.apply')?.state, 'filled');
  assert.equal(p.marks.get('ev.apply')?.quote, '신청 마감: 1월 18일까지');
  // 이미 넣은 마감은 덮지 않는다
  const kept = planEventFill({ ...EMPTY_EVENT_FORM, target_grades: [], apply: '2027-01-15' }, ev, BASE, { deadline: readDeadline(MEMO, BASE, ev.date?.value) });
  assert.equal(kept.next.apply, '2027-01-15');
  assert.equal(kept.marks.get('ev.apply')?.state, 'differs');
  // 마감이 없는 메모는 전과 같다(새 표시 없음)
  assert.equal(planEventFill({ ...EMPTY_EVENT_FORM, target_grades: [] }, readEvent('1월 20일 10시 30분', { base: BASE }), BASE).marks.has('ev.apply'), false);
});

// 이름 전체로 불러와, 이 함수가 없던 옛 코드에서도 불러오기 오류가 아니라 아래 단언(빈 마감 칸)으로 떨어지게 한다
const eventForm = mf.eventForm;
const eventDeadline: typeof mf.eventDeadline = mf.eventDeadline ?? (() => null);
const f = (value: string) => ({ value, status: value ? 'sure' : 'empty', quote: value, guess: [], problem: null });
const made = (omitted: string[]): MfExtracted =>
  ({
    kind_suggest: 'event_notice',
    title: '학부모 간담회',
    points: [],
    sections: [],
    tables: [],
    facts: { classes: [], dates: [], event: { date: f(DAY), start_time: f('10:30'), end_time: f('12:00'), place: f('송도센터 상담실'), target: f('학부모'), capacity: f('12') } },
    omitted,
  }) as unknown as MfExtracted;

test('자료로 만들기(AI 켜짐): 보낸 글에서, 글자를 못 뽑은 자료면 "글에 넣지 않은 것"에서 마감을 잇는다', () => {
  const byText = eventDeadline(made([]), MEMO, BASE);
  assert.equal(eventForm(made([]), EMPTY_EVENT_FORM, byText).apply, '2027-01-18');
  const byLeft = eventDeadline(made(['신청 마감: 1월 18일까지']), '', BASE);
  assert.equal(eventForm(made([]), EMPTY_EVENT_FORM, byLeft).apply, '2027-01-18');
  assert.equal(eventForm(made([]), EMPTY_EVENT_FORM, eventDeadline(made([]), '일시: 1월 20일', BASE)).apply, '');
});

test('다시 열 때: 올라가지 못한 사진 수를 알린다(없거나 이상한 값이면 말 없음)', () => {
  assert.equal(typeof draft.photosLeftNote, 'function', '빠진 사진을 알리는 글이 없음');
  assert.match(draft.photosLeftNote({ photosLeft: 2 }), /사진 가운데 2장은 .*빠졌습니다.*다시 골라/);
  for (const v of [undefined, 0, -1, 1.5]) assert.equal(draft.photosLeftNote({ photosLeft: v }), '');
  assert.equal(draft.photosLeftNote(null), '');
});
