/**
 * 안내 글 없는 일정을 센터 공지사항 목록의 카드로(원장님 결정 2026-12-24 "전체보기만 남겨요" — 센터 화면은 공지사항 목록 하나).
 * 설명회 · 간담회 · 행사는 안내 글(posts event_notice)로 목록에 들어간다. 일정만 있고 안내 글이 없으면 목록에서 사라지므로 카드로 넣는다.
 * 누르면 그 센터 안의 주소(/{센터}/notices/event/{일정 id}/)로 열린다. 빌드(posts-build.ts)와 브라우저(PostList · CenterNotices)가 같이 쓴다.
 * 순수 함수(DOM · 조회 없음) — 시험 src/lib/__tests__/event-cards.test.ts.
 */
import { eventEndMs, isEventPast, type PostEvent } from './post-event.ts';
import type { PostSummary } from './posts.ts';

/** 끝난 일정을 목록에 남겨 두는 날 수 — 통합 일정표(hub/events-pick.ts RECENT_PAST_DAYS)와 같다(hub/tests/events-pick.test.ts 가 맞춰 본다) */
export const BARE_PAST_DAYS = 30;
const KEEP_MS = BARE_PAST_DAYS * 86_400_000;

/** 목록 조회의 시작 시각(끝난 시각이 이 뒤인 일정만) */
export const recentSince = (now: number): string => new Date(now - KEEP_MS).toISOString();

export interface EventCard {
  post: PostSummary;
  event: PostEvent | null;
}
export interface BareCard extends EventCard {
  event: PostEvent;
}

/** 센터 안 일정 주소. 빌드 때 만든 화면이 있으면 그 주소, 없으면(빌드 뒤 등록) 브라우저가 읽어 그리는 주소 */
export function centerEventHref(id: string, centerId: string, built: ReadonlySet<string>): string {
  return built.has(id) ? `/${centerId}/notices/event/${id}/` : `/${centerId}/notices/event/?id=${encodeURIComponent(id)}`;
}

/** 카드 번호(찾기 · 기본 사진 고르기용): 글 번호와 겹치지 않는 큰 수(일정 id 끝 12자리) */
const cardId = (id: string): number => 1e15 + (Number.parseInt(id.slice(-12), 16) || 0);

/** 안내 글 없는 일정 → 글 카드 모양 */
export function bareEventPost(e: PostEvent, centerId: string, built: ReadonlySet<string>): PostSummary {
  return {
    id: cardId(e.id),
    type: 'notice',
    center_id: e.center_id,
    category: null,
    title: e.title,
    summary: null,
    cover_url: null,
    pinned: false,
    published_at: null,
    template: 'event_notice',
    event_id: e.id,
    href: centerEventHref(e.id, centerId, built),
  };
}

const timeOf = (c: EventCard): number => Date.parse(c.post.published_at ?? '') || 0;

/**
 * 목록 한 쪽(고정 먼저 · 최신순)에 안내 글 없는 일정을 끼운다: 아직 안 끝난 일정은 고정 글 바로 뒤(가까운 순), 끝난 일정은 끝난 날의 자리.
 * 끝난 지 30일이 지난 일정은 뺀다. more(뒤에 글이 더 있음)면 이 쪽 마지막 글보다 오래된 것은 rest 로 돌려준다 — 다음 쪽에 넘긴다.
 */
export function mergeBareEvents(cards: readonly EventCard[], bare: readonly BareCard[], more: boolean, now: number): { cards: EventCard[]; rest: BareCard[] } {
  const live = bare.filter((b) => !isEventPast(b.event, now)).sort((a, b) => Date.parse(a.event.event_at) - Date.parse(b.event.event_at));
  const past = bare.filter((b) => isEventPast(b.event, now) && eventEndMs(b.event) >= now - KEEP_MS).sort((a, b) => eventEndMs(b.event) - eventEndMs(a.event));
  const out: EventCard[] = [...cards.filter((c) => c.post.pinned), ...live];
  for (const c of cards.filter((x) => !x.post.pinned)) {
    while (past.length && eventEndMs(past[0].event) >= timeOf(c)) out.push(past.shift()!);
    out.push(c);
  }
  if (!more) out.push(...past.splice(0));
  return { cards: out, rest: past };
}
