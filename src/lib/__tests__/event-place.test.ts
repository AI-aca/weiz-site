/** 일정 장소 칸 → 구조 정보의 주소(../event-place.ts · components/seo/schema.ts eventJsonLd) — PR 404 채점: 센터 안 일정만 센터 주소로 내고, 바깥 장소 · 온라인 일정은 내지 않는다 */
import test from 'node:test';
import assert from 'node:assert/strict';
import type { Center } from '../centers.ts';
import { eventJsonLd } from '../../components/seo/schema.ts';
import { eventPlace } from '../event-place.ts';

const CENTER = { id: 'songdo', name: '송도센터', address: '가짜시 가람로 1 2층', lat: 37.1, lng: 126.1 } as unknown as Center;
const SITE = 'https://open-check.example';
const ld = (location: string | null, center: Center | null = CENTER) =>
  eventJsonLd({ id: 'e', center_id: center?.id ?? null, title: '[가짜] 설명회', event_at: '2099-01-16T01:30:00Z', location, body: null }, center, SITE) as Record<string, Record<string, unknown>> | null;
const mode = (location: string) => String(ld(location)?.eventAttendanceMode ?? '').split('/').pop();

test('센터에서 여는 일정(빈 칸 · 그 센터 안 자리): 센터 주소 · 좌표, 현장 행사', () => {
  for (const place of [null, '', '  ', '3층 강의실', '송도센터', '송도 센터 세미나실', '송도센터 대강당', '본원 2층 제1강의실', '201호', '송도센터 3층 A강의실(안내 데스크)', '학원 3층 B 강의실']) {
    const node = ld(place);
    assert.equal((node?.location.address as Record<string, unknown> | undefined)?.streetAddress, CENTER.address, String(place));
    assert.deepEqual(node?.location.geo, { '@type': 'GeoCoordinates', latitude: 37.1, longitude: 126.1 }, String(place));
    assert.equal(node?.location.name, place?.trim() ? place : 'WEIZMANN 송도센터');
    assert.equal(mode(place ?? ''), 'OfflineEventAttendanceMode');
  }
});

test('바깥 장소는 구조 정보를 내지 않는다 — 구글이 요구하는 실제 주소가 자료에 없다(다른 센터 · 어디인지 모르는 강당도)', () => {
  for (const place of ['[가짜] 나루 시민회관 대강당', '다온 구민회관 2층', '청라센터 3층 강의실', '송도센터 옆 가람빌딩 3층', '송도 가람도서관', '대강당', '가람호텔 201호', 'KIDS CAFE', 'B학원 3층', 'b 학원', '3층 C학원 강의실']) {
    assert.equal(eventPlace(place, CENTER.name), 'other', place);
    assert.equal(ld(place), null, place);
  }
});

test('온라인: 여러 말을 알아듣고 구조 정보를 내지 않는다(구글은 온라인만 여는 일정을 받지 않는다)', () => {
  for (const place of ['온라인(줌)', '온라인', 'Zoom', '비대면 화상 설명회', '줌, 링크는 문자로 안내', '유튜브 라이브', '줌으로 진행', '줌에서', '줌을 통해 진행', 'Zoom으로 진행', '구글 미트', 'Google Meet', '웨비나', 'ZEP', 'zep에서 진행']) {
    assert.equal(eventPlace(place, CENTER.name), 'online', place);
    assert.equal(ld(place), null, place);
  }
  // 온라인 말이 다른 낱말의 일부이면 온라인이 아니다
  for (const place of ['줌마카페', '한줌도서관', 'Zephyr 홀']) assert.equal(eventPlace(place, CENTER.name), 'other', place);
});

test('현장과 온라인을 함께 적었으면 어디라고 정하지 않고 내지 않는다', () => {
  for (const place of ['송도센터 3층 · 온라인 동시', '나루 시민회관(온라인 중계)']) {
    assert.equal(ld(place), null, place);
  }
});

test('통합 일정 · 주소를 모르는 센터의 센터 안 일정은 예전처럼 넣지 않는다', () => {
  assert.equal(ld('[가짜] 통합 강당', null), null);
  assert.equal(ld('3층 강의실', { ...CENTER, address: null } as Center), null);
});
