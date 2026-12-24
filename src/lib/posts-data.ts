/**
 * 글(posts) 브라우저 조회 — 방문자 화면용(읽기 전용, 발행된 글만). 빌드 시 조회는 posts-build.ts.
 *
 * - 목록은 최신을 다시 조회하고, 빌드 뒤 발행된 글은 대체 주소(…/view/?no=)에서 같은 틀로 그린다.
 *   supabase-js 는 첫 화면 JS 를 키우지 않도록 처음 조회할 때 동적 import 한다(src/lib/lazy-data.ts).
 * - 같은 브라우저에 관리자가 로그인해 있어도 임시저장 글이 공개 화면에 나오지 않도록 status 조건을 함께 건다.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { fetchNoticeTitles, withNoticeTitles } from './notice-title';
import { lazySupabase } from './lazy-data';
import {
  NOTICE_KINDS,
  NOTICE_KIND_EVENTS,
  NOTICE_KIND_TEMPLATES,
  POST_COLUMNS,
  NOTICE_LIST_COLUMNS,
  STORY_LIST_COLUMNS,
  ADMISSION_LIST_COLUMNS,
  TEMPLATE_CODES,
  normalizeNoticeKind,
  toPost,
  toSummary,
  type Post,
  type PostSummary,
  type PostType,
} from './posts';
import { recentSince } from './event-cards';
import { EVENT_PUBLIC_COLUMNS, EVENT_PUBLIC_COLUMNS_LEGACY, isMissingEventTargetColumn, toPostEvent, type PostEvent } from './post-event';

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

/** 공지 목록: 소식지의 달(newsletter_month)을 더 받는다(posts.ts NOTICE_LIST_COLUMNS) */
const LIST: string = NOTICE_LIST_COLUMNS;
const FULL: string = POST_COLUMNS;
/** 센터 이야기 목록: 카드 그림 칸용 images · body 를 더 받는다(posts.ts STORY_LIST_COLUMNS). 공지는 LIST 그대로, 입시정보는 아래 ADMISSION_LIST */
const STORY_LIST: string = STORY_LIST_COLUMNS;
/** 입시정보 목록: 카드 그림 칸(본문 표 미리보기 · 주제 기본 사진)용 body 를 더 받는다(posts.ts ADMISSION_LIST_COLUMNS) */
const ADMISSION_LIST: string = ADMISSION_LIST_COLUMNS;

function scoped(query: Query, scope: Scope): Query {
  let q = query.eq('type', scope.type).eq('status', 'published');
  if (scope.centerId === null) q = q.is('center_id', null);
  else if (scope.withHub) q = q.or(`center_id.eq.${scope.centerId},center_id.is.null`);
  else q = q.eq('center_id', scope.centerId);
  return q;
}

/**
 * 짝 일정 끼워 넣기(거르기에만 쓴다). 칸을 하나(id) 적는다: 운영에서 anon 은 events 를 칸별로만 읽어(supabase/schema.sql 5F-1 · 5F-2 —
 * 정원 숨기기) 빈 끼워 넣기 events() 는 표 전체 권한을 요구해 401 42501 로 거절된다(2026-12-14 운영 /rest/v1 anon 확인, events(id) 는 200).
 * 결과 줄에 붙는 ek: { id } | null 은 toSummary 가 고르는 칸이 아니라 버려진다(카드 · 목록에 새지 않음).
 */
const EVENT_ALIAS = 'ek';
const EVENT_EMBED = `${EVENT_ALIAS}:events(id)`;
/** 행사 칩에서 빼는 짝 일정 종류(따로 칩이 있는 설명회 및 간담회 — 짝 일정 briefing · meeting) */
const NAMED_EVENT_KINDS = ['briefing', 'meeting'] as const;

/** 목록 한 쪽(page 0 부터). 다음 쪽이 있는지 알기 위해 한 개 더 받는다. */
export async function fetchPostPage(
  scope: Scope,
  page: number,
  size: number,
  category?: string | null,
  /**
   * 공지사항 종류(posts.ts NOTICE_KINDS 열쇠, 예전 열쇠 meeting 은 briefing — normalizeNoticeKind). 일반 공지 = 따로 칩이 있는 틀이 아닌 글(틀 없음 포함).
   * 설명회 및 간담회 = 안내 글 가운데 짝 일정이 briefing · meeting 인 글, 행사 = 안내 글 가운데 짝 일정이 설명회 · 간담회가 아닌 글(모르는 일정 포함)
   * — posts.ts noticeKind 와 같은 규칙. 짝 일정(posts.event_id → events)을 끼워 넣기(ek:events(id) — 칸을 적는다, 위 EVENT_EMBED)로 끌어와 한 번에 거른다:
   *   설명회 및 간담회는 ek.kind=in.(briefing,meeting) + ek=not.is.null(짝 일정이 그 종류인 글만), 행사는 ek.kind=in.(briefing,meeting) + ek=is.null
   *   (그런 짝이 없는 글 — 짝 없음 · 다른 종류 · 방문자에게 안 보이는 일정). PostgREST 문서 "Null filtering on Embedded Resources".
   *   예전처럼 공개 일정 id 를 미리 읽어 주소에 늘어놓지 않으므로 주소 길이가 일정 수와 상관없다(채점 #135 E).
   */
  kind?: string | null,
): Promise<Loaded<{ rows: PostSummary[]; more: boolean }>> {
  const from = page * size;
  const kindKey = normalizeNoticeKind(kind);
  const kindDef = kindKey ? NOTICE_KINDS.find((k) => k.key === kindKey) : undefined;
  const eventKinds = kindDef?.eventKinds;
  const cols = scope.type === 'story' ? STORY_LIST : scope.type === 'admission' ? ADMISSION_LIST : LIST;
  const loaded = await run<unknown[]>((sb) => {
    let q = scoped(sb.from('posts').select(eventKinds ? `${cols},${EVENT_EMBED}` : cols), scope);
    if (category) q = q.eq('category', category);
    if (kind === NOTICE_KIND_EVENTS) q = q.eq('template', 'event_notice');
    else if (kindDef?.template) q = q.eq('template', kindDef.template);
    else if (kindDef) q = q.or(['template.is.null', ...TEMPLATE_CODES.filter((t) => !NOTICE_KIND_TEMPLATES.includes(t)).map((t) => `template.eq.${t}`)].join(','));
    if (eventKinds?.includes('other')) q = q.in(`${EVENT_ALIAS}.kind`, [...NAMED_EVENT_KINDS]).is(EVENT_ALIAS, null);
    else if (eventKinds) q = q.in(`${EVENT_ALIAS}.kind`, [...eventKinds]).not(EVENT_ALIAS, 'is', null);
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

async function runEvent<T>(build: (sb: SupabaseClient, cols: string) => Pending<T>): Promise<Loaded<T>> {
  let sb: SupabaseClient | null;
  try {
    sb = await lazySupabase();
  } catch {
    return { ok: false, reason: 'error' };
  }
  if (!sb) return { ok: false, reason: 'unconfigured' };
  try {
    let { data, error } = await build(sb, EVENT_PUBLIC_COLUMNS);
    if (error && isMissingEventTargetColumn(error as { code?: string; message?: string })) {
      ({ data, error } = await build(sb, EVENT_PUBLIC_COLUMNS_LEGACY));
    }
    if (error || data === null) return { ok: false, reason: 'error' };
    return { ok: true, data };
  } catch {
    return { ok: false, reason: 'error' };
  }
}

/**
 * 설명회·간담회 안내 글의 짝 일정(공개 일정, 방문자 칸만 — capacity 없음). 임시 주소 그리기 · 정적 글 · 설명회 상세의 다시 판정이 쓴다.
 * 없으면(비공개 · 없는 번호) null, 설정 없음 · 실패는 ok: false(정적 글은 빌드 때 그린 상자를 그대로 둔다).
 */
export async function fetchPostEvent(eventId: string): Promise<Loaded<PostEvent | null>> {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(eventId)) return { ok: true, data: null };
  const loaded = await runEvent<unknown[]>((sb, cols) => sb.from('events').select(cols).eq('id', eventId).eq('is_visible', true).limit(1));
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
  const loaded = await runEvent<unknown[]>((sb, cols) => sb.from('events').select(cols).in('id', wanted).eq('is_visible', true).limit(wanted.length));
  if (!loaded.ok) return loaded;
  const map = new Map<string, PostEvent>();
  for (const row of loaded.data) {
    const e = toPostEvent(row);
    if (e) map.set(e.id, e);
  }
  return { ok: true, data: map };
}

/**
 * 안내 글이 없는 일정(센터 공지사항 목록에 카드로 넣음 — event-cards.ts): 그 센터 + 통합의 공개 일정 가운데 끝난 지 30일 안이고,
 * 이 목록에 보이는 안내 글이 없는 것. 관리자 화면은 일정과 안내 글을 늘 함께 만들지만, 그 전에 만든 일정은 글이 없을 수 있다.
 */
export async function fetchBareEvents(centerId: string): Promise<Loaded<PostEvent[]>> {
  const since = recentSince(Date.now());
  const loaded = await runEvent<unknown[]>((sb, cols) => sb.from('events').select(cols).eq('is_visible', true).or(`ends_at.gte.${since},event_at.gte.${since}`));
  if (!loaded.ok) return loaded;
  const events = loaded.data.map(toPostEvent).filter((e): e is PostEvent => e !== null && (e.center_id === null || e.center_id === centerId));
  if (events.length === 0) return { ok: true, data: [] };
  // 일정 id 를 주소에 늘어놓지 않는다(일정이 많아도 주소 길이가 같게, 채점 #135 E) — 이 목록의 안내 글을 새것부터 번호만 읽어 견준다
  const posts = await run<{ event_id: string }[]>((sb) =>
    scoped(sb.from('posts').select('event_id' as string), { type: 'notice', centerId, withHub: true })
      .not('event_id', 'is', null)
      .order('published_at', { ascending: false })
      .limit(1000) as unknown as Pending<{ event_id: string }[]>,
  );
  if (!posts.ok) return posts;
  const noticed = new Set(posts.data.map((p) => p.event_id));
  return { ok: true, data: events.filter((e) => !noticed.has(e.id)) };
}

/** 글 속 예약 창의 일정: 짝 일정에 안내 글 제목을 입힌다(notice-title.ts) */
export async function fetchTitledEvent(eventId: string): Promise<Loaded<PostEvent | null>> {
  const sb = await lazySupabase().catch(() => null);
  const [loaded, titles] = await Promise.all([fetchPostEvent(eventId), sb && UUID.test(eventId) ? fetchNoticeTitles(sb, eventId) : []]);
  return loaded.ok && loaded.data ? { ok: true, data: withNoticeTitles([loaded.data], titles)[0] } : loaded;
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
