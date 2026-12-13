/**
 * 글(posts) 브라우저 조회 — 방문자 화면용(읽기 전용, 발행된 글만). 빌드 시 조회는 posts-build.ts.
 *
 * - 목록은 최신을 다시 조회하고, 빌드 뒤 발행된 글은 대체 주소(…/view/?no=)에서 같은 틀로 그린다.
 *   supabase-js 는 첫 화면 JS 를 키우지 않도록 처음 조회할 때 동적 import 한다(src/lib/lazy-data.ts).
 * - 같은 브라우저에 관리자가 로그인해 있어도 임시저장 글이 공개 화면에 나오지 않도록 status 조건을 함께 건다.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { lazySupabase } from './lazy-data';
import {
  NOTICE_KINDS,
  NOTICE_KIND_TEMPLATES,
  POST_COLUMNS,
  POST_LIST_COLUMNS,
  TEMPLATE_CODES,
  toPost,
  toSummary,
  type Post,
  type PostSummary,
  type PostType,
} from './posts';
import { EVENT_PUBLIC_COLUMNS, toPostEvent, type PostEvent } from './post-event';

export interface Scope {
  type: PostType;
  /** 센터 id 또는 null(통합) */
  centerId: string | null;
  /** 센터 공지사항: 통합 공지(center_id null)도 함께 */
  withHub?: boolean;
}

export function inScope(post: Pick<Post, 'type' | 'center_id'>, scope: Scope): boolean {
  if (post.type !== scope.type) return false;
  if (post.center_id === scope.centerId) return true;
  return Boolean(scope.withHub && post.center_id === null);
}

export type Loaded<T> = { ok: true; data: T } | { ok: false; reason: 'unconfigured' | 'error' };

type Pending<T> = PromiseLike<{ data: T | null; error: unknown }>;

async function run<T>(build: (sb: SupabaseClient) => Pending<T>): Promise<Loaded<T>> {
  let sb: SupabaseClient | null;
  try {
    sb = await lazySupabase();
  } catch {
    return { ok: false, reason: 'error' };
  }
  if (!sb) return { ok: false, reason: 'unconfigured' };
  try {
    const { data, error } = await build(sb);
    if (error || data === null) return { ok: false, reason: 'error' };
    return { ok: true, data };
  } catch {
    return { ok: false, reason: 'error' };
  }
}

/** select 뒤의 조회 객체(칸 이름 문자열을 타입으로 풀지 않도록 string 으로 받는다). */
type Query = ReturnType<ReturnType<SupabaseClient['from']>['select']>;

const LIST: string = POST_LIST_COLUMNS;
const FULL: string = POST_COLUMNS;

function scoped(query: Query, scope: Scope): Query {
  let q = query.eq('type', scope.type).eq('status', 'published');
  if (scope.centerId === null) q = q.is('center_id', null);
  else if (scope.withHub) q = q.or(`center_id.eq.${scope.centerId},center_id.is.null`);
  else q = q.eq('center_id', scope.centerId);
  return q;
}

/** 범위 안 공개 일정의 종류(id → kind). 설명회 · 간담회 · 행사 칩 거르기에 쓴다. 센터 목록은 그 센터 + 통합 일정. */
async function eventKindsInScope(scope: Scope): Promise<Loaded<Map<string, string>>> {
  const loaded = await run<unknown[]>((sb) => {
    let q = sb.from('events').select('id,kind').eq('is_visible', true);
    if (scope.centerId !== null) q = q.or(`center_id.eq.${scope.centerId},center_id.is.null`);
    return q.limit(1000);
  });
  if (!loaded.ok) return loaded;
  const map = new Map<string, string>();
  for (const r of loaded.data as Record<string, unknown>[]) if (typeof r.id === 'string' && typeof r.kind === 'string') map.set(r.id, r.kind);
  return { ok: true, data: map };
}

/** 목록 한 쪽(page 0 부터). 다음 쪽이 있는지 알기 위해 한 개 더 받는다. */
export async function fetchPostPage(
  scope: Scope,
  page: number,
  size: number,
  category?: string | null,
  /**
   * 공지사항 종류(posts.ts NOTICE_KINDS 열쇠). 일반 공지 = 따로 칩이 있는 틀이 아닌 글(틀 없음 포함).
   * 설명회 · 간담회 = 안내 글 가운데 짝 일정이 그 종류인 글, 행사 = 안내 글 가운데 짝 일정이 설명회 · 간담회가 아닌 글(모르는 일정 포함)
   * — 공개 일정의 종류를 먼저 읽고 그 id 로 거른다(posts.ts noticeKind 와 같은 규칙).
   */
  kind?: string | null,
): Promise<Loaded<{ rows: PostSummary[]; more: boolean }>> {
  const from = page * size;
  const kindDef = kind ? NOTICE_KINDS.find((k) => k.key === kind) : undefined;
  let eventIds: { only: string[] } | { except: string[] } | null = null;
  if (kindDef?.eventKinds) {
    const kinds = await eventKindsInScope(scope);
    if (!kinds.ok) return kinds;
    const all = [...kinds.data];
    if (kindDef.eventKinds.includes('other')) eventIds = { except: all.filter(([, k]) => k === 'briefing' || k === 'meeting').map(([id]) => id) };
    else eventIds = { only: all.filter(([, k]) => (kindDef.eventKinds as readonly string[]).includes(k)).map(([id]) => id) };
    if ('only' in eventIds && eventIds.only.length === 0) return { ok: true, data: { rows: [], more: false } };
  }
  const loaded = await run<unknown[]>((sb) => {
    let q = scoped(sb.from('posts').select(LIST), scope);
    if (category) q = q.eq('category', category);
    if (kindDef?.template) q = q.eq('template', kindDef.template);
    else if (kindDef) q = q.or(['template.is.null', ...TEMPLATE_CODES.filter((t) => !NOTICE_KIND_TEMPLATES.includes(t)).map((t) => `template.eq.${t}`)].join(','));
    if (eventIds && 'only' in eventIds) q = q.in('event_id', eventIds.only);
    else if (eventIds && eventIds.except.length) q = q.or(`event_id.is.null,event_id.not.in.(${eventIds.except.join(',')})`);
    return q
      .order('pinned', { ascending: false })
      .order('published_at', { ascending: false })
      .order('id', { ascending: false })
      .range(from, from + size);
  });
  if (!loaded.ok) return loaded;
  const rows = (loaded.data as Record<string, unknown>[]).map(toSummary);
  return { ok: true, data: { rows: rows.slice(0, size), more: rows.length > size } };
}

/** 글 하나(범위 안에서만). 없으면 null. */
export async function fetchPost(scope: Scope, no: number): Promise<Loaded<Post | null>> {
  const loaded = await run<unknown[]>((sb) =>
    scoped(sb.from('posts').select(FULL), { ...scope, withHub: false }).eq('id', no).limit(1),
  );
  if (!loaded.ok) return loaded;
  const row = loaded.data[0] as Record<string, unknown> | undefined;
  return { ok: true, data: row ? toPost(row) : null };
}

/**
 * 설명회·간담회 안내 글의 짝 일정(공개 일정, 방문자 칸만 — capacity 없음). 임시 주소 그리기 · 정적 글 · 설명회 상세의 다시 판정이 쓴다.
 * 없으면(비공개 · 없는 번호) null, 설정 없음 · 실패는 ok: false(정적 글은 빌드 때 그린 상자를 그대로 둔다).
 */
export async function fetchPostEvent(eventId: string): Promise<Loaded<PostEvent | null>> {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(eventId)) return { ok: true, data: null };
  const loaded = await run<unknown[]>((sb) => sb.from('events').select(EVENT_PUBLIC_COLUMNS).eq('id', eventId).eq('is_visible', true).limit(1));
  if (!loaded.ok) return loaded;
  return { ok: true, data: toPostEvent(loaded.data[0]) };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * 안내 글 카드 여러 장의 짝 일정을 한 번에(목록 최신 조회 뒤 신청 상태 · 마감일 · [참석 예약]). id → 일정.
 * 목록에 없는 id(비공개 · 지워짐)는 지도에 없다. 실패는 ok: false(카드는 빌드 때 그린 상태를 지금 시각으로만 다시 판정).
 */
export async function fetchPostEvents(ids: readonly string[]): Promise<Loaded<Map<string, PostEvent>>> {
  const wanted = [...new Set(ids)].filter((id) => UUID.test(id));
  if (wanted.length === 0) return { ok: true, data: new Map() };
  const loaded = await run<unknown[]>((sb) => sb.from('events').select(EVENT_PUBLIC_COLUMNS).in('id', wanted).eq('is_visible', true).limit(wanted.length));
  if (!loaded.ok) return loaded;
  const map = new Map<string, PostEvent>();
  for (const row of loaded.data) {
    const e = toPostEvent(row);
    if (e) map.set(e.id, e);
  }
  return { ok: true, data: map };
}

/** 일정의 공개 안내 글(설명회 상세 → 안내 글 링크). 없으면 null. */
export async function fetchEventPost(eventId: string): Promise<Loaded<PostSummary | null>> {
  const loaded = await run<unknown[]>((sb) =>
    sb.from('posts').select(LIST).eq('event_id', eventId).eq('template', 'event_notice').eq('status', 'published').limit(1),
  );
  if (!loaded.ok) return loaded;
  const row = loaded.data[0] as Record<string, unknown> | undefined;
  return { ok: true, data: row ? toSummary(row) : null };
}

/** 이전·다음 글(같은 목록, 발행 시각 순). */
export async function fetchNeighbors(
  post: Pick<Post, 'type' | 'center_id' | 'published_at'>,
): Promise<{ prev: PostSummary | null; next: PostSummary | null }> {
  if (!post.published_at) return { prev: null, next: null };
  const scope: Scope = { type: post.type, centerId: post.center_id };
  const at = post.published_at;
  const [prev, next] = await Promise.all([
    run<unknown[]>((sb) =>
      scoped(sb.from('posts').select(LIST), scope).lt('published_at', at).order('published_at', { ascending: false }).limit(1),
    ),
    run<unknown[]>((sb) =>
      scoped(sb.from('posts').select(LIST), scope).gt('published_at', at).order('published_at', { ascending: true }).limit(1),
    ),
  ]);
  const one = (r: Loaded<unknown[]>) => (r.ok && r.data[0] ? toSummary(r.data[0] as Record<string, unknown>) : null);
  return { prev: one(prev), next: one(next) };
}
