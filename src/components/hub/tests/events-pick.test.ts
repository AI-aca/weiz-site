/**
 * 설명회·간담회·행사 일정 목록 고르기 · 작은 사진(events-pick.ts, Item 152) 시험 — [가짜] 일정. 실행: node --test src/components/hub/tests/events-pick.test.ts
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { RECENT_PAST_DAYS, cardPlace, eventThumbFiles, eventThumbs, pickListEvents, recentSince } from '../events-pick.ts';
import { BARE_PAST_DAYS, recentSince as bareSince } from '../../../lib/event-cards.ts';
import type { PostEvent } from '../../../lib/post-event.ts';

const NOW = Date.parse('2026-12-17T03:00:00.000Z');
const DAY = 86_400_000;
const at = (days: number) => new Date(NOW + days * DAY).toISOString();

const ev = (id: string, event_at: string, extra: Partial<PostEvent> = {}): PostEvent => ({
  id,
  center_id: null,
  kind: 'briefing',
  title: `[가짜] ${id}`,
  event_at,
  ends_at: null,
  apply_until: null,
  location: null,
  target: null,
  target_grades: [],
  enrolled_only: false,
  is_visible: true,
  is_closed: false,
  ...extra,
});

test('목록 차례: 끝나지 않은 일정(가까운 순) 먼저, 그 뒤 끝난 지 30일 안 일정(최근 끝난 순), 30일 넘은 일정은 뺀다', () => {
  const list = [
    ev('old', at(-31)),
    ev('past-5', at(-5)),
    ev('far', at(10)),
    ev('past-1', at(-1)),
    ev('near', at(3)),
    // 시작은 40일 전이어도 끝이 29일 전이면 남는다(끝 시각 기준)
    ev('long', at(-40), { ends_at: at(-29) }),
    // 시작했지만 아직 끝나지 않은 일정은 다가오는 쪽(진행 중)
    ev('now', at(-0.01), { ends_at: at(0.1) }),
  ];
  assert.deepEqual(pickListEvents(list, NOW).map((e) => e.id), ['now', 'near', 'far', 'past-1', 'past-5', 'long']);
});

test('통합 메인 3건: 다가오는 일정이 모자라면 지난 일정으로 채우고, 넉넉하면 지난 일정은 나오지 않는다', () => {
  const one = [ev('past-2', at(-2)), ev('next', at(2)), ev('past-9', at(-9)), ev('past-20', at(-20))];
  assert.deepEqual(pickListEvents(one, NOW, 3).map((e) => e.id), ['next', 'past-2', 'past-9']);
  const many = [ev('a', at(1)), ev('b', at(2)), ev('c', at(3)), ev('d', at(4)), ev('p', at(-1))];
  assert.deepEqual(pickListEvents(many, NOW, 3).map((e) => e.id), ['a', 'b', 'c']);
  assert.deepEqual(pickListEvents([ev('gone', at(-RECENT_PAST_DAYS - 1))], NOW, 3), []);
});

test('조회 시작 시각은 30일 전', () => {
  assert.equal(RECENT_PAST_DAYS, 30);
  assert.equal(recentSince(NOW), at(-30));
  // 센터 공지사항 목록에 남겨 두는 날 수도 같다(안내 글 없는 일정 — src/lib/event-cards.ts)
  assert.equal(BARE_PAST_DAYS, RECENT_PAST_DAYS);
  assert.equal(bareSince(NOW), recentSince(NOW));
});

test('작은 사진: 설명회 · 간담회 = 공지 briefing, 행사 = event, 같은 종류끼리 a · b 번갈아 · 파일은 실제로 있는 공지 기본 사진', () => {
  const kinds = (['briefing', 'meeting', 'other', 'briefing', 'other', 'meeting'] as const).map((kind) => ({ kind }));
  const names = eventThumbs(kinds);
  assert.deepEqual(names, ['notice-briefing-a', 'notice-briefing-b', 'notice-event-a', 'notice-briefing-a', 'notice-event-b', 'notice-briefing-b']);
  const visuals = JSON.parse(readFileSync(new URL('../../../data/visuals.json', import.meta.url), 'utf8'));
  const manifest = JSON.parse(readFileSync(new URL('../../../data/image-manifest.json', import.meta.url), 'utf8'));
  for (const name of new Set(names)) {
    const kind = name.split('-')[1];
    assert.ok(visuals.postDefaults.photos[kind].includes(name), `${name} 이 공지 ${kind} 기본 사진이 아님`);
    assert.ok(manifest.images[name]?.widths.includes(480), `${name} 480 폭 파일이 없음`);
    // 240(2배 휴대폰의 72px 칸) · 480(3배 휴대폰 · 2배 PC) 두 판 — 480 하나면 휴대폰에서 2배 넘게 큰 그림(휴대폰 속도 점검 2026-12-25)
    const set = (ext: string) => `/img/${name}-240.${ext} 240w, /img/${name}-480.${ext} 480w`;
    assert.deepEqual(eventThumbFiles(name), { avif: set('avif'), webpSet: set('webp'), webp: `/img/${name}-480.webp` });
    for (const f of [`${name}-240.avif`, `${name}-240.webp`]) assert.ok(existsSync(new URL(`../../../../public/img/${f}`, import.meta.url)), `${f} 가 없다(npm run images)`);
  }
});

test('카드 장소 줄: 센터 이름과 같으면(띄어쓰기 차이 포함) 적지 않고, 다른 장소 · 통합 일정의 장소는 그대로(방문자 화면 점검 F2)', () => {
  assert.equal(cardPlace('송도센터', '송도센터'), null);
  assert.equal(cardPlace(' 송도 센터 ', '송도센터'), null);
  assert.equal(cardPlace('송도센터 2층 세미나실', '송도센터'), '송도센터 2층 세미나실');
  assert.equal(cardPlace('[가짜] 통합 강당', '통합'), '[가짜] 통합 강당');
  assert.equal(cardPlace('청라센터', '송도센터'), '청라센터');
  assert.equal(cardPlace(null, '송도센터'), null);
  assert.equal(cardPlace('   ', '송도센터'), null);
});
