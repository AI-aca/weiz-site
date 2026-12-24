/** 공지 카드의 대표 사진 위 글자(card-over.ts, 원장님 결정 2026-12-24) — 종류 · 주제 · 작은 줄 고르기와 조회 칸. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cardOver, newsletterMonthText } from '../card-over.ts';
import { plainWhen, toPostEvent } from '../../../lib/post-event.ts';
import { NOTICE_LIST_COLUMNS, POST_COLUMNS, POST_LIST_COLUMNS, toPost, toSummary } from '../../../lib/posts.ts';
import { toFindEntry } from '../../../lib/post-find.ts';

const NOW = Date.parse('2027-01-02T00:00:00Z');
const row = (fields: Record<string, unknown>) => toSummary({ id: 1, type: 'notice', center_id: 'songdo', title: '제목', ...fields });
const event = (fields: Record<string, unknown> = {}) =>
  toPostEvent({ id: 'aaaaaaaa-0000-4000-8000-000000000001', center_id: 'songdo', kind: 'meeting', title: '일정 이름', event_at: '2027-01-23T05:00:00Z', target: '학부모', target_grades: ['중1', '중2'], is_visible: true, is_closed: false, ...fields });

test('안내 글: 종류 셋 · 글 제목(머리말 그대로) · "대상" + "날짜"(시각 없음, 올해가 아니면 해)', () => {
  const post = row({ template: 'event_notice', title: '[샘플] 집에서 나누는 수학 대화' });
  const over = cardOver(post, event(), '송도센터', NOW);
  assert.equal(over?.kind, '간담회');
  assert.equal(over?.title, '[샘플] 집에서 나누는 수학 대화');
  assert.deepEqual([over?.grades, over?.who], ['중1~중2 ', '학부모']);
  assert.equal(plainWhen(over?.day ?? ''), '1월 23일(토)');
  assert.equal(cardOver(post, event({ kind: 'briefing' }), null, NOW)?.kind, '설명회');
  assert.equal(cardOver(post, event({ kind: 'other' }), null, NOW)?.kind, '행사');
  assert.equal(plainWhen(cardOver(post, event({ event_at: '2028-01-23T05:00:00Z', ends_at: '2028-01-23T07:00:00Z' }), null, NOW)?.day ?? ''), '2028년 1월 23일(일)');
  assert.equal(cardOver(post, event({ target: null, target_grades: [] }), null, NOW)?.who, null);
  // 학년만 · 덧붙인 말만 · 덧붙인 말이 같은 학년을 이미 적음(두 번 적지 않음)
  const who = (f: Record<string, unknown>) => { const o = cardOver(post, event(f), null, NOW); return [o?.grades, o?.who]; };
  assert.deepEqual(who({ target: null }), ['중1~중2', null]);
  assert.deepEqual(who({ target_grades: [] }), ['', '학부모']);
  assert.deepEqual(who({ target: '중1~2 학부모' }), ['', '중1~2 학부모']);
});

test('짝 일정을 모르는 안내 글: "행사" + 제목만(대상 · 날짜를 지어내지 않음)', () => {
  assert.deepEqual(cardOver(row({ template: 'event_notice' }), null, '송도센터', NOW), { kind: '행사', title: '제목', fromTitle: true, grades: '', who: null, day: null });
});

test('소식지: 달 값이 있으면 "2027년 1월", 없거나 모양이 틀리면 글 제목 · 작은 줄은 센터 이름', () => {
  assert.deepEqual(cardOver(row({ template: 'newsletter', newsletter_month: '2027-01-01' }), null, '송도센터', NOW), { kind: '소식지', title: '2027년 1월', fromTitle: false, grades: '', who: '송도센터', day: null });
  for (const newsletter_month of [undefined, null, '', '2027-13-01', '2027-01-15']) {
    const over = cardOver(row({ template: 'newsletter', newsletter_month }), null, '송도센터', NOW);
    assert.equal(over?.title, '제목');
    assert.equal(over?.fromTitle, true);
  }
  assert.equal(newsletterMonthText('2027-12-01'), '2027년 12월');
});

test('다른 종류는 얹지 않는다: 개강반 · 일반 공지 · 틀 없는 공지 · 센터 이야기 · 입시정보', () => {
  for (const f of [{ template: 'class_open' }, { template: 'general_notice' }, {}, { type: 'story', template: 'class_look' }, { type: 'admission', template: 'admission_info' }]) assert.equal(cardOver(row(f), null, '송도센터', NOW), null);
});

test('조회 칸: 공지 목록 · 글 전체만 newsletter_month 를 받고(그 밖의 목록은 그대로), 찾기 파일에도 싣는다', () => {
  assert.ok(NOTICE_LIST_COLUMNS.split(',').includes('newsletter_month'));
  assert.ok(POST_COLUMNS.split(',').includes('newsletter_month'));
  assert.ok(!POST_LIST_COLUMNS.split(',').includes('newsletter_month'));
  const post = toPost({ id: 1, type: 'notice', center_id: 'songdo', title: '소식지', template: 'newsletter', newsletter_month: '2027-01-01' });
  assert.equal(toFindEntry(post, null).newsletter_month, '2027-01-01');
});
