/**
 * 빌드 때 설명회 목록을 읽어 상세 페이지(/events/{id}/)를 만든다(검색 노출용, docs/12).
 * 빌드 이후 등록된 설명회는 /events/?id=… 에서 브라우저 조회로 보여 준다(hub-data.ts eventHref).
 * Supabase 설정이 없거나 조회에 실패하면 빈 목록 → 상세 페이지를 만들지 않는다.
 */
import { getCenters } from '../../lib/centers';
import { getSupabase } from '../../lib/supabase';
import { EVENT_COLUMNS, EVENT_COLUMNS_LEGACY, eventShown, pickListEvents, toEvent, type EventRow } from './hub-data';
import { fetchNoticeTitles, withNoticeTitles } from '../../lib/notice-title';
import { isMissingEventTargetColumn } from '../../lib/post-event';

let cache: Promise<EventRow[]> | undefined;

async function load(): Promise<EventRow[]> {
  const sb = getSupabase();
  if (!sb) return [];
  const query = (cols: string) => sb.from('events').select(cols).eq('is_visible', true).order('event_at', { ascending: true });
  let { data, error } = await query(EVENT_COLUMNS);
  if (error && isMissingEventTargetColumn(error)) ({ data, error } = await query(EVENT_COLUMNS_LEGACY));
  if (error || !data) {
    console.warn(`[events] 빌드 시 설명회 조회 실패 → 상세 페이지 없이 빌드 (${error?.message ?? '응답 없음'})`);
    return [];
  }
  // 감춘 센터의 일정은 뺀다(상세 페이지 · 목록 · 구조화 자료에 나오지 않게)
  const names = Object.fromEntries((await getCenters()).map((c) => [c.id, c.name]));
  const events = (data as unknown as Record<string, unknown>[]).map(toEvent).filter((e): e is EventRow => e !== null && eventShown(e.center_id, names));
  return withNoticeTitles(events, await fetchNoticeTitles(sb));
}

/** 빌드 한 번에 한 번만 조회한다. */
export function getBuiltEvents(): Promise<EventRow[]> {
  cache ??= load();
  return cache;
}

/**
 * 빌드 때 일정 목록(통합 메인 #events · /events/)에 보일 일정: 다가오는 일정 먼저, 그 뒤 끝난 지 30일 안 일정(hub-data.ts pickListEvents —
 * 브라우저가 다시 조회해 그리는 목록과 같은 조건 · 차례). limit 는 통합 메인 3건.
 */
export async function getListedEvents(now: number, limit?: number): Promise<EventRow[]> {
  return pickListEvents(await getBuiltEvents(), now, limit);
}
