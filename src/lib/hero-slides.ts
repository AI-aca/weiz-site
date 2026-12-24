/**
 * 맨 위 넘김 화면(통합 메인 Hero · 센터 CenterHero)의 장면 고르기 — 빌드 때 쓴다(계획서 Hc4Wn8Tq2Lx6Vb9 묶음 가, docs/04 · 05 1절).
 *
 * - 합격 실적 장면: 영재학교 · 과학고 두 구분만, 운영 DB 합계 보기 숫자 그대로(통합 = 한 줄 한 번, 센터 = 그 센터가 든 줄).
 *   두 구분 모두 0 이면 장면을 그리지 않는다(지어낸 숫자 없음, 본사 실적 없음 — 숫자는 우리 센터 result_entries 만).
 * - 설명회 · 간담회 장면: 공개된 설명회 · 간담회(kind 'briefing' · 'meeting', 원장님 결정 2026-12-17 Item 157) 중 끝나지 않은 것 하나.
 *   신청 받는 중인 것을 먼저, 그다음 가까운 순. 통합 메인은 보이는 센터 · 통합 일정 모두, 센터는 그 센터 일정과 통합 일정(center_id null)만.
 *   없으면 장면을 그리지 않는다. 빌드 뒤 끝난 일정은 브라우저가 장면을 뺀다(data-hc-until, src/lib/hero-carousel.ts).
 *   라벨은 어느 센터 일정인지 먼저 적는다("송도센터 · 설명회", 통합 일정은 "다섯 개 센터 통합 · 간담회" — heroEventLabel).
 * - 공지 장면(센터 페이지만, Item 157): 그 센터 + 통합 공지 중 상단 고정 먼저 · 최신 순으로, 설명회 · 간담회 안내 글이 아닌 것.
 *   넘김 장면 전체는 5장 이하(HERO_MAX_SLIDES) — 공지 장면 수는 남은 자리만큼, 1~2장(heroNoticeRoom).
 * - 센터 페이지의 설명회는 빌드 때 한 번만 읽는다(readHeroEvents, 방문자 칸만 · 읽기만).
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { centerBoardCells, hubBoardCells, type BoardCell, type ResultCategory, type ResultTotal, type ResultsLoad } from './results.ts';
import {
  ENROLLED_BADGE,
  EVENT_KIND_LABEL,
  EVENT_PUBLIC_COLUMNS,
  EVENT_PUBLIC_COLUMNS_LEGACY,
  applyEndMs,
  canApply,
  eventEndMs,
  isEventPast,
  isMissingEventTargetColumn,
  toPostEvent,
  type EventKind,
  type PostEvent,
} from './post-event.ts';
import { fetchNoticeTitles, withNoticeTitles } from './notice-title.ts';
import { noticeKind, type PostSummary } from './posts.ts';

/** 넘김 장면 수 상한(원장님 결정 2026-12-17 Item 157) */
export const HERO_MAX_SLIDES = 5;
/** 공지 장면 수 상한 */
export const HERO_MAX_NOTICES = 2;
/** 넘김 장면에 올리는 일정 종류: 설명회 · 간담회 */
export const HERO_EVENT_KINDS: readonly EventKind[] = ['briefing', 'meeting'];

/** 넘김 장면에 보일 실적 구분(계획서: 영재학교 · 과학고) */
export const HERO_RESULT_CATEGORIES: readonly ResultCategory[] = ['gifted_school', 'science_hs'];

const pickCells = (cells: readonly BoardCell[]): BoardCell[] =>
  HERO_RESULT_CATEGORIES.map((c) => cells.find((x) => x.category === c)).filter((x): x is BoardCell => !!x && x.n > 0);

/** 통합 메인 실적 장면 칸. 빈 배열 = 장면 없음 */
export function hubHeroResults(load: ResultsLoad<ResultTotal[]>): BoardCell[] {
  return load.ok ? pickCells(hubBoardCells(load.data)) : [];
}

/** 센터 실적 장면 칸. 빈 배열 = 장면 없음 */
export function centerHeroResults(load: ResultsLoad<ResultTotal[]>, centerId: string): BoardCell[] {
  return load.ok ? pickCells(centerBoardCells(load.data, centerId)) : [];
}

/**
 * 센터 메인 "신청 받는 설명회·간담회·행사 보기 →" 줄(통합 점검 2 6-1)의 일정들 — 그 센터 공지사항 목록과 같은 범위
 * (그 센터 + 통합 일정)에서 지금 신청 받는 일정의 신청 끝 시각(ms, 빠른 순). 빌드 때 세고, 브라우저는 이 시각만으로 지금 다시 센다
 * (빌드 뒤 마감 시각이 지나면 줄이 줄거나 사라진다 — CenterResults.astro).
 */
export function openEventEnds(events: readonly PostEvent[], now: number, centerId: string): number[] {
  return events
    .filter((e) => (e.center_id === null || e.center_id === centerId) && canApply(e, now))
    .map((e) => applyEndMs(e))
    .sort((a, b) => a - b);
}

/**
 * 설명회 장면에 보일 일정 하나(없으면 null).
 * scope: null = 통합 메인(넘겨받은 목록 그대로 — 감춘 센터는 부르는 쪽이 이미 뺐다), 센터 id = 그 센터 · 통합 일정만.
 */
export function pickHeroEvent<T extends PostEvent>(events: readonly T[], now: number, scope: string | null): T | null {
  const list = events
    .filter((e) => HERO_EVENT_KINDS.includes(e.kind) && e.is_visible && !isEventPast(e, now))
    .filter((e) => scope === null || e.center_id === null || e.center_id === scope)
    .sort((a, b) => Number(canApply(b, now)) - Number(canApply(a, now)) || Date.parse(a.event_at) - Date.parse(b.event_at));
  return list[0] ?? null;
}

/**
 * 설명회 · 간담회 장면 라벨: 어느 센터 일정인지 + 종류("송도센터 · 설명회"). 통합 일정(center_id null)은 hubLabel("다섯 개 센터 통합").
 * 센터 이름을 모르면(감춘 센터 등) 종류만. 재원생 대상 일정은 끝에 " · 재원생 대상"(예약 칸을 열기 전에도 보이게 — PR #250 재채점 고칠 것 #4).
 */
export function heroEventLabel(
  e: Pick<PostEvent, 'center_id' | 'kind'> & { enrolled_only?: boolean },
  centerNames: Readonly<Record<string, string>>,
  hubLabel: string,
): string {
  const scope = e.center_id === null ? hubLabel : (centerNames[e.center_id] ?? null);
  const base = scope ? `${scope} · ${EVENT_KIND_LABEL[e.kind]}` : EVENT_KIND_LABEL[e.kind];
  return e.enrolled_only === true ? `${base} · ${ENROLLED_BADGE}` : base;
}

/** 공지 장면에 줄 수 있는 자리: 다른 장면 수(others)를 빼고 남은 자리, 0 ~ HERO_MAX_NOTICES */
export function heroNoticeRoom(others: number): number {
  return Math.max(0, Math.min(HERO_MAX_NOTICES, HERO_MAX_SLIDES - others));
}

/**
 * 공지 장면 글 고르기. posts: 이미 목록 차례(상단 고정 먼저 · 최신 — posts.ts comparePosts)로 놓인 공지.
 * eventKindOf: 글의 짝 일정 종류(없으면 null). 설명회 · 간담회 안내 글(공지 종류 briefing)과 장면 일정(eventId)의 안내 글은 뺀다
 * — 설명회 · 간담회 장면과 겹치지 않게. 제목이 빈 글도 뺀다.
 */
export function pickHeroNotices<T extends Pick<PostSummary, 'id' | 'type' | 'template' | 'title' | 'event_id'>>(
  posts: readonly T[],
  eventKindOf: (post: T) => string | null,
  room: number,
  eventId: string | null = null,
): T[] {
  if (room <= 0) return [];
  return posts
    .filter((p) => p.type === 'notice' && p.title.trim() !== '')
    .filter((p) => !(eventId && p.event_id === eventId) && noticeKind(p, eventKindOf(p)) !== 'briefing')
    .slice(0, room);
}

/** 브라우저가 장면을 빼는 시각(ms): 행사가 끝나는 때 */
export const heroEventUntil = (e: PostEvent): number => eventEndMs(e);

let cache: Promise<PostEvent[]> | undefined;

/** 빌드 때 공개 설명회 목록(센터 페이지용, 한 번만 읽음). 설정이 없거나 실패하면 빈 목록 → 설명회 장면 없음 */
export function readHeroEvents(sb: SupabaseClient | null): Promise<PostEvent[]> {
  cache ??= (async () => {
    if (!sb) return [];
    const query = (cols: string) => sb.from('events').select(cols).eq('is_visible', true).order('event_at', { ascending: true });
    let { data, error } = await query(EVENT_PUBLIC_COLUMNS);
    if (error && isMissingEventTargetColumn(error)) ({ data, error } = await query(EVENT_PUBLIC_COLUMNS_LEGACY));
    if (error || !data) {
      console.warn(`[hero] 빌드 시 설명회 조회 실패 → 설명회 장면 없이 빌드 (${error?.message ?? '응답 없음'})`);
      return [];
    }
    const events = (data as unknown[]).map(toPostEvent).filter((e): e is PostEvent => e !== null);
    return withNoticeTitles(events, await fetchNoticeTitles(sb));
  })();
  return cache;
}
