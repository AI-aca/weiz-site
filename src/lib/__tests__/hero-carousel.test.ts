/**
 * 맨 위 넘김 화면 순수 함수 시험 — 넘김 번호 · 손가락 밀기 · "1 / 3" · 끝난 장면 빼기(src/lib/hero-carousel.ts),
 * 장면 고르기(합격 실적 영재학교 · 과학고 · 설명회 하나, src/lib/hero-slides.ts). 브라우저 동작은 hub.e2e.mjs · center fake-data.test.mjs.
 * 실행: node --test src/lib/__tests__/hero-carousel.test.ts (DB 접속 없음, 자료는 모두 [가짜])
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HERO_INTERVAL_MS, counterText, keepSlides, spotOffset, swipeStep, wrapIndex } from '../hero-carousel.ts';
import { HERO_MAX_SLIDES, centerHeroResults, heroEventLabel, heroEventUntil, heroNoticeRoom, hubHeroResults, openEventEnds, pickHeroEvent, pickHeroNotices } from '../hero-slides.ts';
import type { ResultTotal, ResultsLoad } from '../results.ts';
import type { PostEvent } from '../post-event.ts';
import type { PostSummary } from '../posts.ts';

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

test('spotOffset: 칩 자리 띠가 얇은 칩(단추 높이 44px) + 위아래 12px 이상이면 가운데, 좁으면 null(떠 있는 칩 그대로)', () => {
  assert.equal(spotOffset(68, 44), 12);
  assert.equal(spotOffset(70, 44), 13);
  assert.equal(spotOffset(69, 44), 12.5);
  assert.equal(spotOffset(67, 44), null);
  assert.equal(spotOffset(24, 44), null);
  assert.equal(spotOffset(-120, 44), null);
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
  target_grades: [],
  enrolled_only: false,
  is_visible: true,
  is_closed: false,
  ...fields,
});

test('설명회 · 간담회 장면: 행사 빼고 · 끝난 것 빼고 · 신청 받는 중 먼저 · 가까운 순 · 센터는 그 센터와 통합만', () => {
  const list = [
    ev('past', { event_at: iso(-2) }),
    ev('other', { kind: 'other', event_at: iso(1) }),
    ev('closed-songdo', { center_id: 'songdo', event_at: iso(2), is_closed: true }),
    ev('cheongna', { center_id: 'cheongna', event_at: iso(3) }),
    ev('meeting-gimpo', { kind: 'meeting', center_id: 'gimpo', event_at: iso(4) }),
    ev('hub', { event_at: iso(9) }),
    ev('hidden', { event_at: iso(1), is_visible: false }),
  ];
  assert.equal(pickHeroEvent(list, NOW, null)?.id, 'cheongna');
  assert.equal(pickHeroEvent(list, NOW, 'songdo')?.id, 'hub', '마감된 그 센터 설명회보다 신청 받는 통합 설명회 먼저');
  assert.equal(pickHeroEvent(list, NOW, 'gimpo')?.id, 'meeting-gimpo', '간담회도 장면에 오른다(Item 157)');
  assert.equal(pickHeroEvent([list[2]], NOW, 'songdo')?.id, 'closed-songdo', '신청 받는 것이 없으면 마감된 것이라도 끝나기 전까지');
  assert.equal(pickHeroEvent([list[0], list[1]], NOW, null), null, '끝난 것 · 행사(other)는 장면 없음');
  assert.equal(pickHeroEvent([list[4], list[5]], NOW, null)?.id, 'meeting-gimpo', '통합 메인: 간담회가 더 가까우면 간담회');
  assert.equal(pickHeroEvent(list, NOW, 'baegot')?.id, 'hub');
});

test('센터 메인 일정 한 줄(통합 점검 2 6-1): 그 센터 + 통합 일정 중 신청 받는 것만(행사도 셈) · 신청 끝 시각 빠른 순 · 없으면 빈 배열', () => {
  const list = [
    ev('past', { center_id: 'songdo', event_at: iso(-2) }),
    ev('closed-songdo', { center_id: 'songdo', event_at: iso(2), is_closed: true }),
    ev('deadline-gone', { center_id: 'songdo', event_at: iso(6), apply_until: iso(-1) }),
    ev('other-songdo', { kind: 'other', center_id: 'songdo', event_at: iso(8), apply_until: iso(7) }),
    ev('hub', { event_at: iso(9) }),
    ev('cheongna', { center_id: 'cheongna', event_at: iso(3) }),
    ev('hidden', { center_id: 'songdo', event_at: iso(1), is_visible: false }),
  ];
  assert.deepEqual(openEventEnds(list, NOW, 'songdo'), [NOW + 7 * DAY, NOW + 9 * DAY]);
  assert.deepEqual(openEventEnds(list, NOW, 'cheongna'), [NOW + 3 * DAY, NOW + 9 * DAY]);
  assert.deepEqual(openEventEnds(list.filter((e) => e.id !== 'hub'), NOW, 'gimpo'), [], '0건이면 줄 없음');
  assert.deepEqual(openEventEnds(list, NOW + 10 * DAY, 'songdo'), [], '모두 마감 · 끝남');
});

test('설명회 · 간담회 장면 라벨: 센터 이름 · 종류, 통합 일정은 통합 범위 글자', () => {
  const names = { songdo: '송도센터' };
  assert.equal(heroEventLabel({ center_id: 'songdo', kind: 'briefing' }, names, '다섯 개 센터 통합'), '송도센터 · 설명회');
  assert.equal(heroEventLabel({ center_id: 'songdo', kind: 'meeting' }, names, '다섯 개 센터 통합'), '송도센터 · 간담회');
  assert.equal(heroEventLabel({ center_id: null, kind: 'meeting' }, names, '다섯 개 센터 통합'), '다섯 개 센터 통합 · 간담회');
  assert.equal(heroEventLabel({ center_id: 'gone', kind: 'briefing' }, names, '다섯 개 센터 통합'), '설명회', '모르는 센터는 종류만');
  // PR #250 재채점 고칠 것 #4: 재원생 대상 일정은 라벨 끝에 "재원생 대상"(아니면 그대로)
  assert.equal(heroEventLabel({ center_id: 'songdo', kind: 'briefing', enrolled_only: true }, names, '다섯 개 센터 통합'), '송도센터 · 설명회 · 재원생 대상');
  assert.equal(heroEventLabel({ center_id: null, kind: 'meeting', enrolled_only: true }, names, '다섯 개 센터 통합'), '다섯 개 센터 통합 · 간담회 · 재원생 대상');
  assert.equal(heroEventLabel({ center_id: 'songdo', kind: 'other', enrolled_only: false }, names, '다섯 개 센터 통합'), '송도센터 · 행사');
});

test('공지 장면 자리: 전체 5장 이하, 공지는 0~2장', () => {
  assert.equal(HERO_MAX_SLIDES, 5);
  assert.equal(heroNoticeRoom(4), 1, '소개 · 실적 · 예약 · 설명회가 다 있으면 1장');
  assert.equal(heroNoticeRoom(3), 2);
  assert.equal(heroNoticeRoom(2), 2, '많아도 2장');
  assert.equal(heroNoticeRoom(5), 0);
  assert.equal(heroNoticeRoom(6), 0);
});

test('공지 장면 글: 목록 차례 그대로, 설명회 · 간담회 안내 글과 장면 일정 안내 글 빼고, 자리만큼', () => {
  type N = { id: number; type: 'notice' | 'story'; template: PostSummary['template']; title: string; event_id: string | null };
  const p = (id: number, fields: Partial<N> = {}): N => ({ id, type: 'notice', template: null, title: `[가짜] ${id}`, event_id: null, ...fields });
  const posts = [
    p(1, { template: 'event_notice', event_id: 'b1' }), // 설명회 안내(고정) — 뺌
    p(2, { template: 'newsletter' }),
    p(3, { template: 'event_notice', event_id: 'm1' }), // 간담회 안내 — 뺌
    p(4, { template: 'event_notice', event_id: 'o1' }), // 행사 안내 — 남김
    p(5, { title: '  ' }), // 빈 제목 — 뺌
    p(6, { template: 'class_open' }),
    p(7, { type: 'story' }),
  ];
  const kinds: Record<string, string> = { b1: 'briefing', m1: 'meeting', o1: 'other' };
  const kindOf = (x: N) => (x.event_id ? (kinds[x.event_id] ?? null) : null);
  assert.deepEqual(pickHeroNotices(posts, kindOf, 2).map((x) => x.id), [2, 4]);
  assert.deepEqual(pickHeroNotices(posts, kindOf, 1).map((x) => x.id), [2]);
  assert.deepEqual(pickHeroNotices(posts, kindOf, 0), []);
  assert.deepEqual(pickHeroNotices(posts, kindOf, 2, 'o1').map((x) => x.id), [2, 6], '장면 일정의 안내 글은 뺀다');
});

test('설명회 장면이 빠지는 시각: 끝 시각, 없으면 시작 시각', () => {
  assert.equal(heroEventUntil(ev('a', { event_at: iso(1) })), NOW + DAY);
  assert.equal(heroEventUntil(ev('b', { event_at: iso(1), ends_at: iso(2) })), NOW + 2 * DAY);
});
