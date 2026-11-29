/**
 * 통합 영역(통합 메인 · /results · /events) 브라우저 조회와 표시용 계산.
 *
 * - Supabase 클라이언트는 src/lib/supabase.ts 의 getSupabase() 만 쓴다(AGENTS.md 2절).
 *   supabase-js 는 첫 화면 JS 를 키우지 않도록 섹션이 화면에 가까워질 때 동적 import 한다(docs/09, src/lib/lazy-data.ts).
 * - 설정이 없거나(null) 조회가 실패하면 빈 배열을 돌려준다. 화면은 '—' · 빈 목록 안내를 보여 준다.
 * - 화면에 넣는 값은 모두 textContent 로 넣는다(DB 값을 HTML 로 해석하지 않는다).
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { afterFirstScreen, lazySupabase } from '../../lib/lazy-data';

// ── 조회 ────────────────────────────────────────────────

async function client(): Promise<SupabaseClient | null> {
  return lazySupabase();
}

export interface ResultRow {
  center_id: string | null;
  year: number;
  category: string;
  school: string | null;
  count: number;
}

/** 통합 합계(뷰 results_total). center_id·school 은 null. */
export async function fetchResultTotals(): Promise<ResultRow[]> {
  const sb = await client();
  if (!sb) return [];
  const { data, error } = await sb
    .from('results_total')
    .select('year, category, total')
    .order('year', { ascending: false });
  if (error || !data) return [];
  return data.map((r) => ({
    center_id: null,
    year: Number(r.year),
    category: String(r.category),
    school: null,
    count: Number(r.total),
  }));
}

/** 센터별 실적 행(테이블 results, 공개 행만 RLS 가 돌려준다). centerId 를 주면 그 센터만. */
export async function fetchResultRows(centerId?: string): Promise<ResultRow[]> {
  const sb = await client();
  if (!sb) return [];
  let query = sb
    .from('results')
    .select('center_id, year, category, school, count')
    .eq('is_visible', true)
    .order('year', { ascending: false });
  if (centerId) query = query.eq('center_id', centerId);
  const { data, error } = await query;
  if (error || !data) return [];
  return data.map((r) => ({
    center_id: String(r.center_id),
    year: Number(r.year),
    category: String(r.category),
    school: typeof r.school === 'string' && r.school.trim() !== '' ? r.school : null,
    count: Number(r.count),
  }));
}

export interface EventRow {
  id: string;
  center_id: string | null;
  title: string;
  event_at: string;
  location: string | null;
  body: string | null;
  capacity: number | null;
}

export const EVENT_COLUMNS = 'id, center_id, title, event_at, location, body, capacity';

export function toEvent(r: Record<string, unknown>): EventRow {
  const text = (v: unknown) => (typeof v === 'string' && v.trim() !== '' ? v : null);
  return {
    id: String(r.id),
    center_id: text(r.center_id),
    title: String(r.title),
    event_at: String(r.event_at),
    location: text(r.location),
    body: text(r.body),
    capacity: typeof r.capacity === 'number' ? r.capacity : null,
  };
}

/** 다가오는 설명회(event_at >= 지금), 가까운 순. */
export async function fetchUpcomingEvents(limit?: number): Promise<EventRow[]> {
  const sb = await client();
  if (!sb) return [];
  let query = sb
    .from('events')
    .select(EVENT_COLUMNS)
    .eq('is_visible', true)
    .gte('event_at', new Date().toISOString())
    .order('event_at', { ascending: true });
  if (limit) query = query.limit(limit);
  const { data, error } = await query;
  if (error || !data) return [];
  return data.map(toEvent);
}

export async function fetchEvent(id: string): Promise<EventRow | null> {
  if (!UUID.test(id)) return null;
  const sb = await client();
  if (!sb) return null;
  const { data, error } = await sb
    .from('events')
    .select(EVENT_COLUMNS)
    .eq('id', id)
    .eq('is_visible', true)
    .maybeSingle();
  if (error || !data) return null;
  return toEvent(data);
}

export interface ReviewRow {
  id: string;
  center_id: string;
  body: string;
  author_display: string | null;
}

/** 통합 메인 대표 후기: is_featured · is_visible, 최근 등록 순 6개(docs/04 7절). */
export async function fetchFeaturedReviews(): Promise<ReviewRow[]> {
  const sb = await client();
  if (!sb) return [];
  const { data, error } = await sb
    .from('reviews')
    .select('id, center_id, body, author_display')
    .eq('is_featured', true)
    .eq('is_visible', true)
    .order('created_at', { ascending: false })
    .limit(6);
  if (error || !data) return [];
  return data.map((r) => ({
    id: String(r.id),
    center_id: String(r.center_id),
    body: String(r.body),
    author_display:
      typeof r.author_display === 'string' && r.author_display.trim() !== '' ? r.author_display : null,
  }));
}

// ── 계산 · 표시 ────────────────────────────────────────

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * 임시 카테고리(docs/04 2절). 원장님 확정 전까지 이 4칸을 먼저 보여 주고,
 * DB 에 다른 이름의 카테고리가 있으면 그 이름 그대로 뒤에 덧붙인다.
 */
export const DEFAULT_CATEGORIES: readonly string[] = ['영재학교', '과학고', '영재교육원', '올림피아드 입상'];

/** DB 에 있는 연도 중 최근 3개(내림차순). */
export function recentYears(rows: readonly ResultRow[], max = 3): number[] {
  return [...new Set(rows.map((r) => r.year))].sort((a, b) => b - a).slice(0, max);
}

/** 해당 연도의 카테고리별 합계. 기본 4칸 + DB 에만 있는 카테고리. 값이 없으면 null('—'). */
export function totalsByCategory(
  rows: readonly ResultRow[],
  year: number | null,
): { category: string; total: number | null }[] {
  const sums = new Map<string, number>();
  if (year !== null) {
    for (const r of rows) {
      if (r.year !== year) continue;
      sums.set(r.category, (sums.get(r.category) ?? 0) + r.count);
    }
  }
  const extra = [...sums.keys()].filter((c) => !DEFAULT_CATEGORIES.includes(c)).sort();
  return [...DEFAULT_CATEGORIES, ...extra].map((category) => ({
    category,
    total: sums.get(category) ?? null,
  }));
}

/** 0 이나 빈 값은 숫자 대신 '—'(docs/04 2절: 0으로 표시하지 말 것). */
export function statText(total: number | null): string {
  return total && total > 0 ? total.toLocaleString('ko-KR') : '—';
}

const DATE_FORMAT = new Intl.DateTimeFormat('ko-KR', {
  timeZone: 'Asia/Seoul',
  month: 'long',
  day: 'numeric',
  weekday: 'short',
  hour: 'numeric',
  minute: '2-digit',
});

const DATE_FORMAT_YEAR = new Intl.DateTimeFormat('ko-KR', {
  timeZone: 'Asia/Seoul',
  year: 'numeric',
  month: 'long',
  day: 'numeric',
  weekday: 'short',
  hour: 'numeric',
  minute: '2-digit',
});

/** 예: "12월 7일 (토) 오후 2:00". withYear 면 연도까지. 서울 시간 기준. */
export function formatEventDate(iso: string, withYear = false): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '[날짜 시간]';
  const parts = (withYear ? DATE_FORMAT_YEAR : DATE_FORMAT).formatToParts(date);
  const get = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)?.value ?? '';
  const year = withYear ? `${get('year')}년 ` : '';
  return `${year}${get('month')} ${get('day')}일 (${get('weekday')}) ${get('dayPeriod')} ${get('hour')}:${get('minute')}`;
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

/** 두 좌표 사이 거리(km), 하버사인 공식. */
export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(lat2 - lat1);
  const dLng = rad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/** 예: "약 2.3km", 1km 미만은 "약 800m". */
export function distanceText(km: number): string {
  if (km < 1) return `약 ${Math.max(100, Math.round((km * 1000) / 100) * 100)}m`;
  return `약 ${km < 10 ? km.toFixed(1) : Math.round(km)}km`;
}

/**
 * 섹션이 화면에 가까워지면 한 번 실행(docs/09: Supabase 조회는 섹션이 가까워질 때).
 * 첫 화면(글꼴·히어로)을 다 받은 뒤부터 지켜본다(src/lib/lazy-data.ts).
 */
export function whenNear(el: Element, run: () => void, margin = '400px'): void {
  void afterFirstScreen().then(() => {
    if (!('IntersectionObserver' in window)) {
      run();
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          observer.disconnect();
          run();
        }
      },
      { rootMargin: `${margin} 0px` },
    );
    observer.observe(el);
  });
}

/** <template> 을 복제해 [data-f="이름"] 칸에 글자를 넣는다. 값이 null 이면 그 칸을 지운다. */
export function fillTemplate(
  template: HTMLTemplateElement,
  fields: Record<string, string | null>,
): DocumentFragment {
  const frag = template.content.cloneNode(true) as DocumentFragment;
  for (const [name, value] of Object.entries(fields)) {
    for (const el of frag.querySelectorAll<HTMLElement>(`[data-f="${name}"]`)) {
      if (value === null) el.remove();
      else el.textContent = value;
    }
  }
  return frag;
}

/** 설명회 참석 예약 주소(T3 예약 양식). docs/02 의 ?center=&type= 형식에 설명회 id 를 더한다. */
export function eventReserveHref(e: Pick<EventRow, 'id' | 'center_id'>): string {
  const params = new URLSearchParams({ type: 'event', event: e.id });
  if (e.center_id) params.set('center', e.center_id);
  return `/reserve/?${params.toString()}`;
}
