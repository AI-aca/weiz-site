/**
 * 센터 페이지 표시 함수 시험(가짜 데이터). 실행: node --test src/components/center/tests/format.test.ts
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mapEmbedUrl, roadAddress, safeHttpUrl } from '../lib/format.ts';

test('안전한 주소만 통과', () => {
  assert.equal(safeHttpUrl('javascript:alert(1)'), null);
  assert.equal(safeHttpUrl('https://map.naver.com/x'), 'https://map.naver.com/x');
  assert.equal(safeHttpUrl(''), null);
});

test('오시는 길 지도 임베드 주소: API 키 없는 Google 지도 · 주소는 인코딩 · 빈 주소는 null(Item 151)', () => {
  const url = mapEmbedUrl('인천 연수구 신송로 153 마란츠 7층');
  assert.equal(url, `https://maps.google.com/maps?q=${encodeURIComponent('인천 연수구 신송로 153')}&hl=ko&z=16&output=embed`);
  const parsed = new URL(url ?? '');
  assert.equal(parsed.origin, 'https://maps.google.com');
  assert.equal(parsed.searchParams.get('q'), '인천 연수구 신송로 153');
  assert.equal(parsed.searchParams.get('output'), 'embed');
  assert.equal(parsed.searchParams.has('key'), false);
  // & · # 같은 글자가 주소에 있어도 다른 인자로 새지 않는다
  assert.equal(new URL(mapEmbedUrl('A & B #1') ?? '').searchParams.get('q'), 'A & B #1');
  assert.equal(mapEmbedUrl('  주소  '), mapEmbedUrl('주소'));
  assert.equal(mapEmbedUrl(null), null);
  assert.equal(mapEmbedUrl(undefined), null);
  assert.equal(mapEmbedUrl('   '), null);
});

test('지도 검색어: 도로명 + 건물 번호까지만(건물 이름 · 층을 넣으면 Google 이 다른 건물을 찾는다)', () => {
  assert.equal(roadAddress('인천 서구 청라루비로 99 대우메디피아 8층'), '인천 서구 청라루비로 99');
  assert.equal(roadAddress('경기 시흥시 배곧4로 30 배곧타운1 3층'), '경기 시흥시 배곧4로 30');
  assert.equal(roadAddress('경기 김포시 김포한강11로 133 중앙프라자 7층'), '경기 김포시 김포한강11로 133');
  assert.equal(roadAddress('경기 군포시 산본로 394 대림프라자 401호'), '경기 군포시 산본로 394');
  assert.equal(roadAddress('경기 군포시 산본로123번길 4-1 2층'), '경기 군포시 산본로123번길 4-1');
  assert.equal(roadAddress('  인천  연수구   신송로 153  '), '인천 연수구 신송로 153');
  assert.equal(roadAddress('지번 주소 123-4'), '지번 주소 123-4');
  assert.equal(roadAddress(''), null);
  assert.equal(roadAddress(null), null);
});

test('오시는 길 틀: 주소가 있으면 lazy 지도 iframe, [전화 걸기] · [길찾기](네이버 지도)는 그대로, 주소 없을 때만 [지도 열기] 폴백(Item 151)', () => {
  const src = readFileSync(new URL('../CenterMap.astro', import.meta.url), 'utf8');
  const iframe = src.match(/<iframe[\s\S]*?\/>/)?.[0] ?? '';
  assert.match(iframe, /src=\{embedUrl\}/);
  assert.match(iframe, /loading="lazy"/);
  assert.match(iframe, /referrerpolicy="no-referrer-when-downgrade"/);
  assert.match(iframe, /title=\{`\$\{center\.name\} 위치 지도`\}/);
  assert.match(src, /const embedUrl = mapEmbedUrl\(center\.address\);/);
  assert.match(src, /embedUrl \? \([\s\S]*?<iframe[\s\S]*?\) : mapUrl \? \([\s\S]*?지도 열기[\s\S]*?\[네이버 지도 · 카카오맵 연결\]/);
  const actions = src.match(/<div class="map__actions">[\s\S]*?\n {4}<\/div>/)?.[0] ?? '';
  assert.match(actions, /전화 걸기/);
  assert.match(actions, /href=\{mapUrl\}[\s\S]*?길찾기/);
});

test('폴백 JSON 보호책임자 · 연락처는 운영 DB 와 같다(Item 146, 보이는 4개 센터 · 산본은 그대로)', () => {
  const rows: { id: string; privacy_officer?: string; privacy_contact?: string }[] = JSON.parse(
    readFileSync(new URL('../../../data/centers.fallback.json', import.meta.url), 'utf8'),
  );
  const pick = (id: string) => rows.find((r) => r.id === id);
  assert.deepEqual(
    ['songdo', 'cheongna', 'baegot', 'gimpo'].map((id) => [id, pick(id)?.privacy_officer, pick(id)?.privacy_contact]),
    [
      ['songdo', '박영옥', '032-831-1552 / 1553'],
      ['cheongna', '이재명', '032-716-6060'],
      ['baegot', '박영옥', '031-434-9425'],
      ['gimpo', '박영옥', '031-996-5880'],
    ],
  );
  assert.equal(pick('sanbon')?.privacy_officer, undefined);
});
