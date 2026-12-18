/**
 * [내 위치에서 가까운 센터] 단추를 그릴지(locate.ts, 방문자 점검 2026-12-19 가1) 시험. 실행: node --test src/components/hub/tests/locate.test.ts
 * 좌표가 있는 경우(가짜 센터 송도 · 청라 · 시흥배곧)의 단추 · 거리순 정렬은 hub.e2e.mjs 가 본다.
 * 좌표가 하나도 없는 경우는 아래 빌드 시험이 본다 — 일반 빌드(DB 없이 centers.fallback.json, 좌표 없음)의 dist/index.html.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { canLocate, hasCoord } from '../locate.ts';

test('canLocate: 좌표가 있는 센터가 하나도 없으면 false(단추를 그리지 않음), 하나라도 있으면 true', () => {
  assert.equal(canLocate([]), false);
  assert.equal(canLocate([{ lat: null, lng: null }, { lat: null, lng: null }]), false);
  assert.equal(canLocate([{ lat: 37.39, lng: null }, { lat: null, lng: 126.64 }]), false, '한쪽만 있는 센터는 셈하지 않음');
  assert.equal(canLocate([{ lat: null, lng: null }, { lat: 37.39, lng: 126.64 }]), true);
  assert.equal(hasCoord({ lat: Number.NaN, lng: 126.64 }), false);
  assert.equal(hasCoord({}), false);
});

const HUB_HTML = new URL('../../../../dist/index.html', import.meta.url);

test('빌드 HTML: 좌표(data-lat)가 하나도 없으면 단추(data-locate)가 없고, 있으면 단추가 있다', { skip: !existsSync(HUB_HTML) && 'dist 없음' }, () => {
  const html = readFileSync(HUB_HTML, 'utf8');
  assert.ok(html.includes('data-index='), '센터 목록이 빌드 HTML 에 없음');
  const located = /data-lat="/.test(html);
  assert.equal(html.includes('data-locate'), located, located ? '좌표가 있는데 단추가 없음' : '좌표가 없는데 단추가 있음');
});
