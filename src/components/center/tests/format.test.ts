/**
 * 센터 페이지 표시 함수 시험(가짜 데이터). 실행: node --test src/components/center/tests/format.test.ts
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { safeHttpUrl, summarizeResults } from '../lib/format.ts';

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

test('안전한 주소만 통과', () => {
  assert.equal(safeHttpUrl('javascript:alert(1)'), null);
  assert.equal(safeHttpUrl('https://map.naver.com/x'), 'https://map.naver.com/x');
  assert.equal(safeHttpUrl(''), null);
});
