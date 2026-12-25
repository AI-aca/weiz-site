/** 공지 카드의 대표 사진 위 글자(card-over.ts, 원장님 결정 2026-12-24) — 종류 · 주제 · 작은 줄 고르기와 조회 칸. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cardOver } from '../card-over.ts';
import { plainWhen, toPostEvent } from '../../../lib/post-event.ts';
import { ADMISSION_LIST_COLUMNS, NOTICE_LIST_COLUMNS, POST_COLUMNS, POST_LIST_COLUMNS, toPost, toSummary } from '../../../lib/posts.ts';
import { toFindEntry } from '../../../lib/post-find.ts';
import { coverPlainOf, withCoverPlain } from '../../../lib/cover-plain.ts';

const NOW = Date.parse('2027-01-02T00:00:00Z');
const row = (fields: Record<string, unknown>) => toSummary({ id: 1, type: 'notice', center_id: 'songdo', title: '제목', ...fields });
const event = (fields: Record<string, unknown> = {}) =>
  toPostEvent({ id: 'aaaaaaaa-0000-4000-8000-000000000001', center_id: 'songdo', kind: 'meeting', title: '일정 이름', event_at: '2027-01-23T05:00:00Z', target: '학부모', target_grades: ['중1', '중2'], is_visible: true, is_closed: false, ...fields });

test('안내 글: 종류 셋 · 글 제목(머리말 그대로) · "대상" + "날짜"(시각 없음, 올해가 아니면 해)', () => {
  const post = row({ template: 'event_notice', title: '[샘플] 집에서 나누는 수학 대화' });
  const over = cardOver(post, event(), NOW);
  assert.equal(over?.kind, '간담회');
  assert.equal(over?.title, '[샘플] 집에서 나누는 수학 대화');
  assert.deepEqual([over?.grades, over?.who], ['중1~중2 ', '학부모']);
  assert.equal(plainWhen(over?.day ?? ''), '1월 23일(토)');
  assert.equal(cardOver(post, event({ kind: 'briefing' }), NOW)?.kind, '설명회');
  assert.equal(cardOver(post, event({ kind: 'other' }), NOW)?.kind, '행사');
  assert.equal(plainWhen(cardOver(post, event({ event_at: '2028-01-23T05:00:00Z', ends_at: '2028-01-23T07:00:00Z' }), NOW)?.day ?? ''), '2028년 1월 23일(일)');
  assert.equal(cardOver(post, event({ target: null, target_grades: [] }), NOW)?.who, null);
  // 학년만 · 덧붙인 말만 · 덧붙인 말이 같은 학년을 이미 적음(두 번 적지 않음)
  const who = (f: Record<string, unknown>) => { const o = cardOver(post, event(f), NOW); return [o?.grades, o?.who]; };
  assert.deepEqual(who({ target: null }), ['중1~중2', null]);
  assert.deepEqual(who({ target_grades: [] }), ['', '학부모']);
  assert.deepEqual(who({ target: '중1~2 학부모' }), ['', '중1~2 학부모']);
});

test('끝의 한 글자 낱말은 앞 낱말과 떨어지지 않는다(빈칸이 줄 바꾸지 않는 빈칸), 두 글자부터는 그대로', () => {
  const big = (title: string) => cardOver(row({ template: 'class_open', title }), null, NOW)?.title;
  assert.equal(big('초등 사고력 수학 새 반'), '초등 사고력 수학 새\u00a0반');
  assert.equal(big('재원생 학부모 간담회'), '재원생 학부모 간담회');
  assert.equal(big('반'), '반');
});

test('짝 일정을 모르는 안내 글: "행사" + 제목만(대상 · 날짜를 지어내지 않음)', () => {
  assert.deepEqual(cardOver(row({ template: 'event_notice' }), null, NOW), { kind: '행사', title: '제목', grades: '', who: null, day: null });
});

test('소식지: 종류와 글 제목만(원장님 확정 2026-12-25 — 달 · 센터 이름 줄 없음)', () => {
  assert.deepEqual(cardOver(row({ template: 'newsletter', title: '2027년 1월 소식지', newsletter_month: '2027-01-01' }), null, NOW), { kind: '소식지', title: '2027년 1월 소식지', grades: '', who: null, day: null });
});

test('그 밖의 공지 · 입시정보는 종류와 주제만(작은 줄 없음), 센터 이야기는 얹지 않는다', () => {
  const only = (kind: string) => ({ kind, title: '제목', grades: '', who: null, day: null });
  assert.deepEqual(cardOver(row({ template: 'class_open' }), null, NOW), only('개강반'));
  assert.deepEqual(cardOver(row({ template: 'general_notice' }), null, NOW), only('일반 공지'));
  assert.deepEqual(cardOver(row({}), null, NOW), only('일반 공지'));
  assert.deepEqual(cardOver(row({ type: 'admission', template: 'admission_info', category: '영재학교' }), null, NOW), only('영재학교'));
  assert.equal(cardOver(row({ type: 'story', template: 'class_look' }), null, NOW), null);
});

test('조회 칸: 공지 목록 · 글 전체만 newsletter_month 를 받고(그 밖의 목록은 그대로), 찾기 파일에도 싣는다', () => {
  assert.ok(NOTICE_LIST_COLUMNS.split(',').includes('newsletter_month'));
  assert.ok(POST_COLUMNS.split(',').includes('newsletter_month'));
  assert.ok(!POST_LIST_COLUMNS.split(',').includes('newsletter_month'));
  const post = toPost({ id: 1, type: 'notice', center_id: 'songdo', title: '소식지', template: 'newsletter', newsletter_month: '2027-01-01' });
  assert.equal(toFindEntry(post, null).newsletter_month, '2027-01-01');
});

test('"사진 위에 제목 얹지 않기"를 켠 글: 종류만 남고 주제 · 작은 줄이 빠진다. 끈 글 · 값이 없는 글은 예전 그대로', () => {
  const plain = (fields: Record<string, unknown>) => row({ cover_plain: 'true', ...fields });
  const none = { title: '', grades: '', who: null, day: null, plain: true };
  assert.deepEqual(cardOver(plain({ template: 'event_notice' }), event(), NOW), { kind: '간담회', ...none });
  assert.deepEqual(cardOver(plain({ template: 'newsletter' }), null, NOW), { kind: '소식지', ...none });
  assert.deepEqual(cardOver(plain({}), null, NOW), { kind: '일반 공지', ...none });
  assert.deepEqual(cardOver(plain({ type: 'admission', category: '영재학교' }), null, NOW), { kind: '영재학교', ...none });
  assert.equal(cardOver(plain({ type: 'story', template: 'class_look' }), null, NOW), null);
  for (const v of [undefined, null, 'false', false, 1]) {
    const off = row({ template: 'event_notice', cover_plain: v });
    assert.ok(!('cover_plain' in off), String(v));
    assert.deepEqual(cardOver(off, event(), NOW), cardOver(row({ template: 'event_notice' }), event(), NOW));
  }
});

test('켠 표시는 공지 · 입시정보 목록 조회와 찾기 파일로 이어지고(값 하나만), 센터 이야기 목록은 받지 않는다', () => {
  const column = 'cover_plain:template_data->>cover_plain';
  assert.ok(NOTICE_LIST_COLUMNS.split(',').includes(column));
  assert.ok(ADMISSION_LIST_COLUMNS.split(',').includes(column));
  assert.ok(!POST_LIST_COLUMNS.includes('template_data'));
  const on = toPost({ id: 1, type: 'notice', center_id: 'songdo', title: '가', template_data: { kind: '안내', cover_plain: true } });
  assert.equal(toFindEntry(on, null).cover_plain, true);
  assert.ok(!('cover_plain' in toFindEntry(row({}), null)));
});

test('틀 자료에 켬 · 끔: 켜면 열쇠 하나가 더해지고, 끄면 켜기 전과 똑같다', () => {
  for (const data of [null, { topics: ['가짜'] }, { kind: '안내', photo_checks: [] }]) {
    const on = withCoverPlain(data, true);
    assert.deepEqual(on, { ...(data ?? {}), cover_plain: true });
    assert.equal(coverPlainOf(on), true);
    assert.deepEqual(withCoverPlain(on, false), data);
    assert.equal(withCoverPlain(data, false), data);
  }
  for (const v of [null, 'x', [], { cover_plain: 'true' }, { cover_plain: 1 }]) assert.equal(coverPlainOf(v), false);
});
