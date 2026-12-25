/**
 * 설명회·간담회·행사 일정 목록(통합 메인 #events · /events/)의 고르기 · 작은 사진 — 빌드(events-build.ts)와 브라우저(hub-data.ts · EventList)가 같이 쓴다.
 * 순수 함수(DOM · 조회 없음) — node --test 로 바로 시험한다(tests/events-pick.test.ts). 원장님 승인 2026-12-17 Item 152.
 */
import { eventEndMs, isEventPast, type EventKind, type PostEvent } from '../../lib/post-event.ts';

/** 끝난 일정을 목록에 남겨 두는 날 수(끝난 뒤 30일 — 원장님 승인 2026-12-17 Item 152) */
export const RECENT_PAST_DAYS = 30;
const DAY_MS = 86_400_000;

/** 목록 조회의 시작 시각: 지금부터 RECENT_PAST_DAYS 일 전(끝난 시각이 이 뒤인 일정만 목록에 남는다) */
export function recentSince(now: number): string {
  return new Date(now - RECENT_PAST_DAYS * DAY_MS).toISOString();
}

/**
 * 일정 목록(통합 메인 #events · /events/)에 보일 일정과 차례: 아직 끝나지 않은 일정(시작이 가까운 순)을 먼저,
 * 그 뒤에 끝난 지 RECENT_PAST_DAYS 일 안의 일정(최근에 끝난 순). limit 를 주면 그 수까지(통합 메인 3건 — 다가오는 일정이 모자라면 지난 일정으로 채움).
 * 빌드(events-build.ts getListedEvents)와 브라우저(fetchListEvents)가 같은 함수로 고른다.
 */
export function pickListEvents<T extends PostEvent>(list: readonly T[], now: number, limit?: number): T[] {
  const since = now - RECENT_PAST_DAYS * DAY_MS;
  const live = list.filter((e) => !isEventPast(e, now)).sort((a, b) => Date.parse(a.event_at) - Date.parse(b.event_at));
  const past = list.filter((e) => isEventPast(e, now) && eventEndMs(e) >= since).sort((a, b) => eventEndMs(b) - eventEndMs(a));
  const all = [...live, ...past];
  return limit ? all.slice(0, limit) : all;
}

/**
 * 카드 장소 줄(/events/ 목록): 장소가 비었거나 카드 위 줄의 주체(센터 이름 · "통합")와 같으면 null — 같은 이름을 두 번 적지 않는다
 * (방문자 화면 점검 2026-12-17 F2: "송도센터 · 1월 16일 …" 아래에 "송도센터"). 띄어쓰기만 다른 것도 같은 이름으로 본다. 다른 장소면 그대로.
 */
export function cardPlace(location: string | null | undefined, owner: string): string | null {
  const place = location?.trim() ?? '';
  if (!place) return null;
  const key = (s: string) => s.replace(/\s+/g, '');
  return key(place) === key(owner) ? null : place;
}

/** 일정 카드 왼쪽 작은 사진의 이름(공지 기본 사진 재사용 — visuals.json postDefaults.photos 의 briefing · event, 새 사진 없음) */
export type EventThumbName = `notice-${'briefing' | 'event'}-${'a' | 'b'}`;

/**
 * 목록 차례대로 카드마다 작은 사진: 설명회 · 간담회는 공지 "설명회 및 간담회" 사진(briefing), 행사는 공지 "행사" 사진(event).
 * 같은 종류 사진끼리 목록 차례로 a · b 를 번갈아 써서 이웃한 같은 종류 카드가 같은 사진을 나란히 쓰지 않는다.
 */
export function eventThumbs(list: readonly Pick<PostEvent, 'kind'>[]): EventThumbName[] {
  const seen = { briefing: 0, event: 0 };
  return list.map((e) => {
    const k = thumbKind(e.kind);
    return `notice-${k}-${seen[k]++ % 2 ? 'b' : 'a'}` as EventThumbName;
  });
}

const thumbKind = (kind: EventKind): 'briefing' | 'event' => (kind === 'other' ? 'event' : 'briefing');

/**
 * 작은 사진 파일(npm run images 가 만든 240 · 480 폭). 3:2 사진을 정사각 칸(72px, 1024 부터 112px)에 채우므로 그려지는 폭은 108 · 168px —
 * 2배 휴대폰은 240, 3배 휴대폰과 2배 PC 는 480 을 고른다(휴대폰 속도 점검 2026-12-25: 480 하나면 2배 휴대폰에서 2.2배 큰 그림).
 */
export function eventThumbFiles(name: EventThumbName): { avif: string; webpSet: string; webp: string } {
  const set = (ext: string) => `/img/${name}-240.${ext} 240w, /img/${name}-480.${ext} 480w`;
  return { avif: set('avif'), webpSet: set('webp'), webp: `/img/${name}-480.webp` };
}
export const EVENT_THUMB_SIZES = '(min-width: 1024px) 168px, 108px';
