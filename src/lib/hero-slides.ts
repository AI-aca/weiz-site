/**
 * 맨 위 넘김 화면(통합 메인 Hero · 센터 CenterHero)의 장면 고르기 — 빌드 때 쓴다(계획서 Hc4Wn8Tq2Lx6Vb9 묶음 가, docs/04 · 05 1절).
 *
 * - 합격 실적 장면: 영재학교 · 과학고 두 구분만, 운영 DB 합계 보기 숫자 그대로(통합 = 한 줄 한 번, 센터 = 그 센터가 든 줄).
 *   두 구분 모두 0 이면 장면을 그리지 않는다(지어낸 숫자 없음, 본사 실적 없음 — 숫자는 우리 센터 result_entries 만).
 * - 설명회 장면: 공개된 설명회(kind 'briefing') 중 끝나지 않은 것 하나. 신청 받는 중인 것을 먼저, 그다음 가까운 순.
 *   통합 메인은 보이는 센터 · 통합 일정 모두, 센터는 그 센터 일정과 통합 일정(center_id null)만. 없으면 장면을 그리지 않는다.
 *   빌드 뒤 끝난 설명회는 브라우저가 장면을 뺀다(data-hc-until, src/lib/hero-carousel.ts).
 * - 센터 페이지의 설명회는 빌드 때 한 번만 읽는다(readHeroEvents, 방문자 칸만 · 읽기만).
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { centerBoardCells, hubBoardCells, type BoardCell, type ResultCategory, type ResultTotal, type ResultsLoad } from './results.ts';
import { EVENT_PUBLIC_COLUMNS, canApply, eventEndMs, isEventPast, toPostEvent, type PostEvent } from './post-event.ts';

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
 * 설명회 장면에 보일 일정 하나(없으면 null).
 * scope: null = 통합 메인(넘겨받은 목록 그대로 — 감춘 센터는 부르는 쪽이 이미 뺐다), 센터 id = 그 센터 · 통합 일정만.
 */
export function pickHeroEvent<T extends PostEvent>(events: readonly T[], now: number, scope: string | null): T | null {
  const list = events
    .filter((e) => e.kind === 'briefing' && e.is_visible && !isEventPast(e, now))
    .filter((e) => scope === null || e.center_id === null || e.center_id === scope)
    .sort((a, b) => Number(canApply(b, now)) - Number(canApply(a, now)) || Date.parse(a.event_at) - Date.parse(b.event_at));
  return list[0] ?? null;
}

/** 브라우저가 장면을 빼는 시각(ms): 행사가 끝나는 때 */
export const heroEventUntil = (e: PostEvent): number => eventEndMs(e);

let cache: Promise<PostEvent[]> | undefined;

/** 빌드 때 공개 설명회 목록(센터 페이지용, 한 번만 읽음). 설정이 없거나 실패하면 빈 목록 → 설명회 장면 없음 */
export function readHeroEvents(sb: SupabaseClient | null): Promise<PostEvent[]> {
  cache ??= (async () => {
    if (!sb) return [];
    const { data, error } = await sb.from('events').select(EVENT_PUBLIC_COLUMNS).eq('is_visible', true).order('event_at', { ascending: true });
    if (error || !data) {
      console.warn(`[hero] 빌드 시 설명회 조회 실패 → 설명회 장면 없이 빌드 (${error?.message ?? '응답 없음'})`);
      return [];
    }
    return (data as unknown[]).map(toPostEvent).filter((e): e is PostEvent => e !== null);
  })();
  return cache;
}
