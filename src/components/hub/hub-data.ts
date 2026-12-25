/**
 * 통합 영역(통합 메인 · /events) 브라우저 조회와 표시용 계산(합격 실적은 src/lib/results.ts · results-view.ts). 글(입시정보·공지)은 src/lib/posts-data.ts.
 *
 * - Supabase 클라이언트는 src/lib/supabase.ts 의 getSupabase() 만 쓴다(AGENTS.md 2절).
 *   supabase-js 는 첫 화면 JS 를 키우지 않도록 섹션이 화면에 가까워질 때 동적 import 한다(docs/09, src/lib/lazy-data.ts).
 * - 설정이 없거나(null) 조회가 실패하면 빈 배열을 돌려준다. 화면은 '—' · 빈 목록 안내를 보여 준다.
 * - 화면에 넣는 값은 모두 textContent 로 넣는다(DB 값을 HTML 로 해석하지 않는다).
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { lazySupabase } from '../../lib/lazy-data';
import { eventWhenText, fetchNoticeTitles, isMissingEventTargetColumn, toPostEvent, withNoticeTitles, type PostEvent } from '../../lib/post-event';
import { pickListEvents, recentSince } from './events-pick';

export { eventReserveHref } from '../../lib/post-event';
export { EVENT_THUMB_SIZES, RECENT_PAST_DAYS, cardPlace, eventThumbFiles, eventThumbs, pickListEvents, recentSince, type EventThumbName } from './events-pick';

// ── 조회 ────────────────────────────────────────────────

async function client(): Promise<SupabaseClient | null> {
  return lazySupabase();
}

/**
 * 방문자 일정 한 줄. 정원(capacity)은 읽지 않는다(원장님 결정 2026-12-07: 정원은 운영실만 — 방문자 권한 회수 5F-2 는 이 코드 배포 뒤).
 * 판정(지남 · 신청 가능) · 표시는 src/lib/post-event.ts.
 */
export interface EventRow extends PostEvent {
  /** 옛 일정의 설명 문장(새 안내 글 틀은 쓰지 않고 글 본문에 쓴다) */
  body: string | null;
}

/** 방문자 칸(supabase/event-notice.sql 5F-1 + 묶음 ET 공개 칸 안, capacity 없음) */
export const EVENT_COLUMNS = 'id, center_id, kind, title, event_at, ends_at, apply_until, location, target, target_grades, enrolled_only, body, is_visible, is_closed';
/** 묶음 ET 적용 전 운영 DB 폴백용 */
export const EVENT_COLUMNS_LEGACY = 'id, center_id, kind, title, event_at, ends_at, apply_until, location, target, body, is_visible, is_closed';

/** DB 줄 → 일정. id · 시작 시각이 틀리면 null(목록에서 뺀다) */
export function toEvent(r: Record<string, unknown>): EventRow | null {
  const e = toPostEvent(r);
  if (!e) return null;
  return { ...e, body: typeof r.body === 'string' && r.body.trim() !== '' ? r.body : null };
}

const rows = (data: unknown[]): EventRow[] => data.map((r) => toEvent(r as Record<string, unknown>)).filter((e): e is EventRow => e !== null);

/**
 * 목록에 보일 일정(pickListEvents — 다가오는 일정 + 끝난 지 30일 안 일정). DB 연결이 없으면 빈 목록.
 * 조회는 "끝난 시각(없으면 시작 시각)이 30일 전 뒤"인 공개 일정만 받고, 차례 · 개수는 pickListEvents 가 정한다(다가오는 일정이 지난 일정보다 앞).
 * 조회가 실패하면(오류 응답 · 네트워크 끊김) 던진다 — "설명회 없음"(빈 목록)과 구분해, 부르는 쪽(EventList)이 못 읽음 글을 보이게(채점 #153 C).
 */
export async function fetchListEvents(limit?: number): Promise<EventRow[]> {
  const sb = await client();
  if (!sb) return [];
  const now = Date.now();
  const since = recentSince(now);
  const query = (cols: string) =>
    sb
      .from('events')
      .select(cols)
      .eq('is_visible', true)
      .or(`ends_at.gte.${since},event_at.gte.${since}`)
      .order('event_at', { ascending: true });
  const titles = fetchNoticeTitles(sb);
  let { data, error } = await query(EVENT_COLUMNS);
  if (error && isMissingEventTargetColumn(error)) ({ data, error } = await query(EVENT_COLUMNS_LEGACY));
  if (error) throw new Error(`설명회 조회 실패: ${error.message}`);
  return withNoticeTitles(pickListEvents(data ? rows(data) : [], now, limit), await titles);
}

/**
 * 설명회 하나(공개 일정). 없음(없는 id · 비공개 · 형식 틀림)은 ok: true · data: null,
 * 읽지 못함(네트워크 · 서버 오류)은 reason 'error', 설정 없음(.env 없는 빌드)은 'unconfigured' — 화면이 "없음"과 구분해 알린다.
 */
export type EventLoaded ={ ok: true; data: EventRow | null } | { ok: false; reason: 'unconfigured' | 'error' };

/** 설명회 상세(/events/?id=) 안내 문구: 없음 · 읽기 실패 · 설정 없음을 구분한다 */
/** 첫 문장은 큰 제목, 나머지는 아래 상자 — 글 화면(posts/PostArticle.astro)의 "글을 찾을 수 없습니다"와 같은 꼴 */
export const DETAIL_MSG = {
  notFound: '일정을 찾을 수 없습니다. 삭제되었거나 공개가 끝난 일정일 수 있습니다.',
  /** 주소에 일정 번호(?id=)가 없음 — 삭제된 것이 아니라 링크가 잘린 것이므로 따로 말한다(PR 390 채점). 첫 그리기 전에 보이므로 처음 받는 글꼴 조각의 글자만 쓴다(scripts/check/db-glyphs.mjs) */
  noId: '일정을 찾을 수 없습니다. 주소에 일정 번호가 없습니다.',
  error: '일정을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.',
  unconfigured: '지금은 일정을 불러올 수 없습니다. 잠시 후 다시 시도해 주세요.',
} as const;

export async function fetchEvent(id: string): Promise<EventLoaded> {
  if (!UUID.test(id)) return { ok: true, data: null };
  try {
    const sb = await client();
    if (!sb) return { ok: false, reason: 'unconfigured' };
    const query = (cols: string) => sb.from('events').select(cols).eq('id', id).eq('is_visible', true).maybeSingle();
    let { data, error } = await query(EVENT_COLUMNS);
    if (error && isMissingEventTargetColumn(error)) ({ data, error } = await query(EVENT_COLUMNS_LEGACY));
    if (error) return { ok: false, reason: 'error' };
    return { ok: true, data: data ? toEvent(data as unknown as Record<string, unknown>) : null };
  } catch {
    return { ok: false, reason: 'error' };
  }
}

// ── 계산 · 표시 ────────────────────────────────────────

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * 센터 선택 줄의 동 이름(docs/04 3절). DB centers 에 동 칸이 없어 여기 둔다.
 * 값: 본사 센터 목록·센터 상세 글에 적힌 우리 센터 주소의 동(docs/16 8절, 원장님 결정 2026-12-01).
 * 주소·전화·운영 요일·지도는 DB centers 값만 쓴다(여기 적지 않는다).
 */
export const CENTER_AREA: Readonly<Record<string, string>> = {
  songdo: '송도동',
  cheongna: '청라동',
  baegot: '정왕동(배곧)',
  gimpo: '장기동',
  sanbon: '광정동',
};

/**
 * 예: "12월 7일(토) 14:00" · 끝 시각을 주면 "12월 7일(토) 14:00–15:30" · 올해가 아니면 "2027년 …". 서울 시간 기준.
 * 사이트 날짜 표기 하나(src/lib/post-event.ts eventWhenText → tone.ts formatKoDate)를 그대로 쓴다.
 */
export function formatEventDate(iso: string, endIso: string | null = null): string {
  if (Number.isNaN(Date.parse(iso))) return '[날짜 시간]';
  const end = endIso && !Number.isNaN(Date.parse(endIso)) ? endIso : null;
  return eventWhenText({ event_at: iso, ends_at: end });
}

/**
 * 방문자에게 보일 일정인지: 통합(center_id null) 또는 보이는 센터의 일정. names = 보이는 센터(빌드 때 getCenters()).
 * 감춘 센터(is_visible = false, src/lib/centers.ts)의 일정은 공개 상태여도 목록 · 상세에 넣지 않는다(센터 id 가 그대로 보이지 않게).
 */
export function eventShown(centerId: string | null, names: Record<string, string>): boolean {
  return !centerId || Object.hasOwn(names, centerId);
}

/** 설명회 주체 표시: center_id 가 없으면 '통합'. */
export function eventOwnerLabel(centerId: string | null, names: Record<string, string>): string {
  if (!centerId) return '통합';
  return names[centerId] ?? centerId;
}

/**
 * 설명회 상세 주소. 빌드 때 만들어진 상세 페이지(/events/{id}/)가 있으면 그 주소,
 * 빌드 이후 등록된 설명회면 목록 페이지의 상세 보기(/events/?id=…)로 보낸다.
 */
export function eventHref(id: string, builtIds: ReadonlySet<string>): string {
  return builtIds.has(id) ? `/events/${id}/` : `/events/?id=${encodeURIComponent(id)}`;
}

export { distanceText, haversineKm } from './distance';

/** 구역이 가까이 오면(또는 지나가면) 첫 화면 뒤 한 번 실행 — 센터 메인과 같은 함수(src/lib/lazy-data.ts) */
export { whenNear } from '../../lib/lazy-data';

export { fillTemplate } from './fill-template';
