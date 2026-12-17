/**
 * 센터 페이지 표시 함수 시험(가짜 데이터). 실행: node --test src/components/center/tests/format.test.ts
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mapEmbedUrl, safeHttpUrl } from '../lib/format.ts';

test('안전한 주소만 통과', () => {
  assert.equal(safeHttpUrl('javascript:alert(1)'), null);
  assert.equal(safeHttpUrl('https://map.naver.com/x'), 'https://map.naver.com/x');
  assert.equal(safeHttpUrl(''), null);
});

test('오시는 길 지도 임베드 주소: API 키 없는 Google 지도 · 주소는 인코딩 · 빈 주소는 null(Item 151)', () => {
  const url = mapEmbedUrl('인천 연수구 신송로 153 마란츠 7층');
  assert.equal(url, `https://maps.google.com/maps?q=${encodeURIComponent('인천 연수구 신송로 153 마란츠 7층')}&hl=ko&z=16&output=embed`);
  const parsed = new URL(url ?? '');
  assert.equal(parsed.origin, 'https://maps.google.com');
  assert.equal(parsed.searchParams.get('q'), '인천 연수구 신송로 153 마란츠 7층');
  assert.equal(parsed.searchParams.get('output'), 'embed');
  assert.equal(parsed.searchParams.has('key'), false);
  // & · # 같은 글자가 주소에 있어도 다른 인자로 새지 않는다
  assert.equal(new URL(mapEmbedUrl('A & B #1') ?? '').searchParams.get('q'), 'A & B #1');
  assert.equal(mapEmbedUrl('  주소  '), mapEmbedUrl('주소'));
  assert.equal(mapEmbedUrl(null), null);
  assert.equal(mapEmbedUrl(undefined), null);
  assert.equal(mapEmbedUrl('   '), null);
});
