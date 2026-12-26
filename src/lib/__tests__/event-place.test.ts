/** 일정 장소 칸 → 구조 정보의 주소(../event-place.ts · components/seo/schema.ts eventJsonLd) — PR 404 채점: 바깥 장소 · 온라인 일정에 센터 주소 · 좌표가 나가지 않는다 */
import test from 'node:test';
import assert from 'node:assert/strict';
import type { Center } from '../centers.ts';
import { eventJsonLd } from '../../components/seo/schema.ts';

const CENTER = { id: 'songdo', name: '송도센터', address: '가짜시 가람로 1 2층', lat: 37.1, lng: 126.1 } as unknown as Center;
const SITE = 'https://open-check.example';
const ld = (location: string | null, center: Center | null = CENTER) =>
  eventJsonLd({ id: 'e', center_id: center?.id ?? null, title: '[가짜] 설명회', event_at: '2099-01-16T01:30:00Z', location, body: null }, center, SITE) as Record<string, Record<string, unknown>> | null;
const mode = (location: string) => String(ld(location)?.eventAttendanceMode ?? '').split('/').pop();

test('센터에서 여는 일정(빈 칸 · 그 센터 안 자리): 센터 주소 · 좌표, 현장 행사', () => {
  for (const place of [null, '', '  ', '3층 강의실', '송도센터', '송도 센터 세미나실', '송도센터 대강당', '본원 2층 제1강의실', '201호', '송도센터 3층 A강의실(안내 데스크)']) {
    const node = ld(place);
    assert.equal((node?.location.address as Record<string, unknown> | undefined)?.streetAddress, CENTER.address, String(place));
    assert.deepEqual(node?.location.geo, { '@type': 'GeoCoordinates', latitude: 37.1, longitude: 126.1 }, String(place));
    assert.equal(node?.location.name, place?.trim() ? place : 'WEIZMANN 송도센터');
    assert.equal(mode(place ?? ''), 'OfflineEventAttendanceMode');
  }
});

test('바깥 장소: 적은 이름만 — 센터 주소 · 좌표가 없다(다른 센터 · 어디인지 모르는 강당도)', () => {
  for (const place of ['[가짜] 나루 시민회관 대강당', '다온 구민회관 2층', '청라센터 3층 강의실', '송도센터 옆 가람빌딩 3층', '송도 가람도서관', '대강당', '가람호텔 201호', 'KIDS CAFE']) {
    assert.deepEqual(ld(place)?.location, { '@type': 'Place', name: place }, place);
    assert.equal(mode(place), 'OfflineEventAttendanceMode');
  }
});

test('온라인: 현장 행사라고 하지 않고 주소 · 좌표가 없다', () => {
  for (const place of ['온라인(줌)', '온라인', 'Zoom', '비대면 화상 설명회', '줌, 링크는 문자로 안내', '유튜브 라이브']) {
    assert.deepEqual(ld(place)?.location, { '@type': 'VirtualLocation', name: place }, place);
    assert.equal(mode(place), 'OnlineEventAttendanceMode', place);
  }
});

test('현장과 온라인을 함께 적었으면 적은 글자만 — 주소도 여는 방법도 정하지 않는다', () => {
  for (const place of ['송도센터 3층 · 온라인 동시', '나루 시민회관(온라인 중계)']) {
    assert.deepEqual(ld(place)?.location, { '@type': 'Place', name: place }, place);
    assert.equal(ld(place)?.eventAttendanceMode, undefined, place);
  }
});

test('통합 일정 · 주소를 모르는 센터의 센터 안 일정은 예전처럼 넣지 않는다', () => {
  assert.equal(ld('[가짜] 통합 강당', null), null);
  assert.equal(ld('3층 강의실', { ...CENTER, address: null } as Center), null);
});
