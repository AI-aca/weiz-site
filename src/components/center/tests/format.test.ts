/**
 * 센터 페이지 표시 함수 시험(가짜 데이터). 실행: node --test src/components/center/tests/format.test.ts
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  courseWhen,
  detailHref,
  formatDate,
  formatDateTime,
  isUuid,
  linkifyParts,
  mergeNews,
  reviewCaption,
  safeHttpUrl,
  summarizeResults,
} from '../lib/format.ts';

test('실적: 최신 연도만 카테고리별 합계, 0·없음은 null(—)', () => {
  const s = summarizeResults([
    { year: 2025, category: '영재학교', count: 9 },
    { year: 2026, category: '영재학교', count: 2 },
    { year: 2026, category: '영재학교', count: 1 },
    { year: 2026, category: '과학고', count: 4 },
    { year: 2026, category: '경시대회', count: 1 },
  ]);
  assert.equal(s.year, 2026);
  assert.deepEqual(s.items, [
    { category: '영재학교', total: 3 },
    { category: '과학고', total: 4 },
    { category: '영재교육원', total: null },
    { category: '올림피아드', total: null },
    { category: '경시대회', total: 1 },
  ]);
});

test('실적: 데이터 없음 → 연도 null, 4칸 모두 null', () => {
  const s = summarizeResults([]);
  assert.equal(s.year, null);
  assert.equal(s.items.length, 4);
  assert.ok(s.items.every((i) => i.total === null));
});

test('날짜는 한국 시간 기준', () => {
  assert.equal(formatDate('2026-11-29T16:00:00Z'), '2026.11.30');
  assert.equal(formatDateTime('2026-12-05T05:00:00Z'), '2026.12.05 (토) 14:00');
  assert.equal(formatDate('잘못된 값'), '');
  assert.equal(formatDate(null), '');
});

test('본문 링크: http(s)만, 문장 끝 구두점 제외, HTML 은 글자 그대로', () => {
  const parts = linkifyParts('<b>안내</b> https://example.com/a?b=1. javascript:alert(1)');
  assert.deepEqual(parts, [
    { type: 'text', value: '<b>안내</b> ' },
    { type: 'link', value: 'https://example.com/a?b=1', href: 'https://example.com/a?b=1' },
    { type: 'text', value: '. javascript:alert(1)' },
  ]);
});

test('안전한 주소만 통과', () => {
  assert.equal(safeHttpUrl('javascript:alert(1)'), null);
  assert.equal(safeHttpUrl('https://map.naver.com/x'), 'https://map.naver.com/x');
  assert.equal(safeHttpUrl(''), null);
});

test('설명회·공지 합치기: 고정 공지 먼저, 그다음 최신순', () => {
  const items = mergeNews(
    [
      { id: 'n1', title: '옛 공지', created_at: '2026-01-01T00:00:00Z', pinned: false },
      { id: 'n2', title: '고정 공지', created_at: '2025-01-01T00:00:00Z', pinned: true },
    ],
    [{ id: 'e1', title: '설명회', event_at: '2026-12-01T00:00:00Z' }],
  );
  assert.deepEqual(
    items.map((i) => i.id),
    ['n2', 'e1', 'n1'],
  );
});

test('기타 표시', () => {
  assert.equal(courseWhen(null, null), '—');
  assert.equal(courseWhen('2027.01.05 ~ 02.27', '월·수 18:00'), '2027.01.05 ~ 02.27 · 월·수 18:00');
  assert.equal(reviewCaption('math', '송도중 2학년 학부모'), '수학 · 송도중 2학년 학부모');
  assert.equal(reviewCaption(null, null), '');
  assert.ok(isUuid('0b7c5d2e-1f3a-4b5c-8d9e-0a1b2c3d4e5f'));
  assert.ok(!isUuid('1 or 1=1'));
  assert.equal(detailHref('songdo', 'event', 'x y'), '/songdo/news/view/?kind=event&id=x%20y');
  assert.equal(detailHref('songdo', 'course', 'a'), '/songdo/courses/view/?id=a');
});
