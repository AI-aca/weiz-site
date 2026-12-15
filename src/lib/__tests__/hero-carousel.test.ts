/**
 * 맨 위 넘김 화면 순수 함수 시험 — 넘김 번호 · 손가락 밀기 · "1 / 3" · 끝난 장면 빼기(src/lib/hero-carousel.ts),
 * 장면 고르기(합격 실적 영재학교 · 과학고 · 설명회 하나, src/lib/hero-slides.ts). 브라우저 동작은 hub.e2e.mjs · center fake-data.test.mjs.
 * 실행: node --test src/lib/__tests__/hero-carousel.test.ts (DB 접속 없음, 자료는 모두 [가짜])
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HERO_INTERVAL_MS, SPOT_BAR_H, counterText, keepSlides, spotOffset, swipeStep, wrapIndex } from '../hero-carousel.ts';
import { centerHeroResults, heroEventUntil, hubHeroResults, pickHeroEvent } from '../hero-slides.ts';
import type { ResultTotal, ResultsLoad } from '../results.ts';
import type { PostEvent } from '../post-event.ts';

test('넘김 간격은 6초', () => {
  assert.equal(HERO_INTERVAL_MS, 6000);
});

test('wrapIndex: 끝에서 처음으로 · 처음에서 끝으로', () => {
  assert.equal(wrapIndex(3, 3), 0);
  assert.equal(wrapIndex(-1, 3), 2);
  assert.equal(wrapIndex(1, 4), 1);
  assert.equal(wrapIndex(-5, 4), 3);
  assert.equal(wrapIndex(2, 0), 0);
});

test('swipeStep: 가로 40px 이상 · 세로보다 길 때만, 왼쪽 밀기 = 다음', () => {
  assert.equal(swipeStep(-60, 5), 1);
  assert.equal(swipeStep(60, -5), -1);
  assert.equal(swipeStep(-39, 0), 0);
  assert.equal(swipeStep(-60, 80), 0, '세로로 더 많이 밀면 화면 내리기');
  assert.equal(swipeStep(50, 50), 0);
});

test('spotOffset: 칩 자리 띠가 얇은 칩 44px + 위아래 12px 이상이면 가운데, 좁으면 null(떠 있는 칩 그대로)', () => {
  assert.equal(SPOT_BAR_H, 44);
  assert.equal(spotOffset(68), 12);
  assert.equal(spotOffset(70), 13);
  assert.equal(spotOffset(69), 12.5);
  assert.equal(spotOffset(67), null);
  assert.equal(spotOffset(24), null);
  assert.equal(spotOffset(-120), null);
});

test('counterText: "1 / 3"', () => {
  assert.equal(counterText(0, 3), '1 / 3');
  assert.equal(counterText(3, 4), '4 / 4');
});

test('keepSlides: 지난 장면만 빼고, 첫 장면은 늘 남김', () => {
  assert.deepEqual(keepSlides([null, null, 100, 300], 200), [true, true, false, true]);
  assert.deepEqual(keepSlides([50, null], 200), [true, true]);
  assert.deepEqual(keepSlides([null, Number.NaN], 200), [true, true], '읽지 못한 값은 남김');
});

const total = (scope: string, category: ResultTotal['category'], n: number): ResultTotal => ({ scope, category, school_year: 2027, year_before: false, n });
const ok = (data: ResultTotal[]): ResultsLoad<ResultTotal[]> => ({ ok: true, data });

test('합격 실적 장면: 영재학교 · 과학고만, 숫자 그대로, 0 인 구분 빼고, 둘 다 0 이면 장면 없음', () => {
  const data = [total('all', 'gifted_school', 6), total('all', 'science_hs', 0), total('all', 'gifted_center', 40), total('songdo', 'science_hs', 3)];
  assert.deepEqual(
    hubHeroResults(ok(data)).map((c) => [c.category, c.n, c.label, c.unit]),
    [['gifted_school', 6, '영재학교', '명']],
  );
  assert.deepEqual(
    centerHeroResults(ok(data), 'songdo').map((c) => [c.category, c.n]),
    [['science_hs', 3]],
  );
  assert.deepEqual(centerHeroResults(ok(data), 'gimpo'), []);
  assert.deepEqual(hubHeroResults(ok([total('all', 'gifted_center', 9)])), [], '영재교육원만 있으면 장면 없음');
  assert.deepEqual(hubHeroResults({ ok: false, reason: 'missing' }), []);
});

const DAY = 86_400_000;
const NOW = Date.parse('2027-03-01T00:00:00Z');
const iso = (days: number) => new Date(NOW + days * DAY).toISOString();
const ev = (id: string, fields: Partial<PostEvent>): PostEvent => ({
  id,
  center_id: null,
  kind: 'briefing',
  title: `[가짜] ${id}`,
  event_at: iso(5),
  ends_at: null,
  apply_until: null,
  location: null,
  target: null,
  is_visible: true,
  is_closed: false,
  ...fields,
});

test('설명회 장면: 설명회만 · 끝난 것 빼고 · 신청 받는 중 먼저 · 가까운 순 · 센터는 그 센터와 통합만', () => {
  const list = [
    ev('past', { event_at: iso(-2) }),
    ev('meeting', { kind: 'meeting', event_at: iso(1) }),
    ev('closed-songdo', { center_id: 'songdo', event_at: iso(2), is_closed: true }),
    ev('cheongna', { center_id: 'cheongna', event_at: iso(3) }),
    ev('hub', { event_at: iso(9) }),
    ev('hidden', { event_at: iso(1), is_visible: false }),
  ];
  assert.equal(pickHeroEvent(list, NOW, null)?.id, 'cheongna');
  assert.equal(pickHeroEvent(list, NOW, 'songdo')?.id, 'hub', '마감된 그 센터 설명회보다 신청 받는 통합 설명회 먼저');
  assert.equal(pickHeroEvent(list, NOW, 'gimpo')?.id, 'hub');
  assert.equal(pickHeroEvent([list[2]], NOW, 'songdo')?.id, 'closed-songdo', '신청 받는 것이 없으면 마감된 것이라도 끝나기 전까지');
  assert.equal(pickHeroEvent([list[0], list[1]], NOW, null), null);
  assert.equal(pickHeroEvent(list, NOW, 'baegot')?.id, 'hub');
});

test('설명회 장면이 빠지는 시각: 끝 시각, 없으면 시작 시각', () => {
  assert.equal(heroEventUntil(ev('a', { event_at: iso(1) })), NOW + DAY);
  assert.equal(heroEventUntil(ev('b', { event_at: iso(1), ends_at: iso(2) })), NOW + 2 * DAY);
});
