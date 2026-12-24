/**
 * 글(posts) 빌드 시 조회. 발행된 글을 한 번 읽어 글마다 정적 페이지를 만든다(검색 노출, docs/12).
 * Supabase 설정이 없거나 표가 없거나 조회에 실패하면 빈 목록 → 글 페이지 없이 빌드가 성공한다.
 * 브라우저 스크립트에서는 import 하지 않는다(supabase-js 를 정적으로 끌어와 첫 화면 JS 가 커진다). 브라우저 조회는 posts-data.ts.
 */
import { getSupabase } from './supabase';
import { POST_COLUMNS, comparePosts, toPost, type Post, type PostType } from './posts';
import { inScope, type Scope } from './posts-data';
import { bareEventPost, mergeBareEvents, type EventCard } from './event-cards';
import { EVENT_PUBLIC_COLUMNS, EVENT_PUBLIC_COLUMNS_LEGACY, isMissingEventTargetColumn, toPostEvent, type PostEvent } from './post-event';
import { STORY_PHOTO_PREFIX, photoOrder } from './notice-photo';
import { photoCountOf, postPhotoSet } from './images';
import { admissionTable } from './card-table';

let built: Promise<Post[]> | undefined;

async function loadBuilt(): Promise<Post[]> {
  const sb = getSupabase();
  if (!sb) return [];
  try {
    const { data, error } = await sb
      .from('posts')
      .select(POST_COLUMNS)
      .eq('status', 'published')
      .order('published_at', { ascending: false })
      .limit(5000);
    if (error || !data) {
      console.warn(`[posts] 빌드 시 글 조회 실패 → 글 페이지 없이 빌드 (${error?.message ?? '응답 없음'})`);
      return [];
    }
    return (data as Record<string, unknown>[]).map(toPost).filter((p) => p.title.trim() !== '' && p.published_at);
  } catch (err) {
    console.warn(`[posts] 빌드 시 글 조회 실패 → 글 페이지 없이 빌드 (${err instanceof Error ? err.message : String(err)})`);
    return [];
  }
}

let builtEvents: Promise<Map<string, PostEvent>> | undefined;

/** 공개 일정 전체(안내 글의 짝 일정 · 안내 글 없는 일정이 같이 씀, 방문자 칸만 — capacity 없음). 실패하면 빈 목록 → 일정 상자 없이 그리고 브라우저가 다시 읽는다. */
async function loadEvents(): Promise<Map<string, PostEvent>> {
  const map = new Map<string, PostEvent>();
  const sb = getSupabase();
  if (!sb) return map;
  try {
    const query = (cols: string) => sb.from('events').select(cols).eq('is_visible', true).limit(5000);
    let { data, error } = await query(EVENT_PUBLIC_COLUMNS);
    if (error && isMissingEventTargetColumn(error)) ({ data, error } = await query(EVENT_PUBLIC_COLUMNS_LEGACY));
    if (error || !data) {
      console.warn(`[posts] 빌드 시 안내 글 일정 조회 실패 → 일정 상자 없이 빌드 (${error?.message ?? '응답 없음'})`);
      return map;
    }
    for (const row of data as unknown[]) {
      const e = toPostEvent(row);
      if (e) map.set(e.id, e);
    }
  } catch (err) {
    console.warn(`[posts] 빌드 시 안내 글 일정 조회 실패 → 일정 상자 없이 빌드 (${err instanceof Error ? err.message : String(err)})`);
  }
  return map;
}

/** 설명회·간담회 안내 글의 짝 일정(빌드 한 번에 한 번 조회). 없으면 null. */
export async function builtPostEvent(post: Pick<Post, 'event_id'>): Promise<PostEvent | null> {
  if (!post.event_id) return null;
  builtEvents ??= loadEvents();
  return (await builtEvents).get(post.event_id) ?? null;
}

/** 이 센터 공지사항 목록에 안내 글이 없는 일정(그 센터 + 통합, 끝난 지 오래된 것 포함 — 목록에 넣을 때 mergeBareEvents 가 거른다) */
export async function builtBareEvents(centerId: string): Promise<PostEvent[]> {
  builtEvents ??= loadEvents();
  const noticed = new Set((await builtList({ type: 'notice', centerId, withHub: true })).map((p) => p.event_id));
  return [...(await builtEvents).values()].filter((e) => (e.center_id === null || e.center_id === centerId) && !noticed.has(e.id));
}

/** 빌드 때 센터 공지사항 목록(글 + 안내 글 없는 일정)의 카드. 센터가 아닌 범위 · 다른 종류는 글만 */
export async function builtCards(scope: Scope): Promise<EventCard[]> {
  const cards = await Promise.all((await builtList(scope)).map(async (post) => ({ post, event: await builtPostEvent(post) })));
  if (scope.type !== 'notice' || !scope.centerId) return cards;
  const { centerId } = scope;
  const bare = await builtBareEvents(centerId);
  const built = new Set(bare.map((e) => e.id));
  return mergeBareEvents(cards, bare.map((e) => ({ post: bareEventPost(e, centerId, built), event: e })), false, Date.now()).cards;
}

/** 빌드 한 번에 한 번만 조회한다. 발행된 글, 최신순. */
export function getBuiltPosts(): Promise<Post[]> {
  built ??= loadBuilt();
  return built;
}

/** 빌드 때 읽은 글 중 범위에 맞는 것(목록 정렬). */
export async function builtList(scope: Scope): Promise<Post[]> {
  return (await getBuiltPosts()).filter((p) => inScope(p, scope)).sort(comparePosts);
}

/** 정적 페이지가 있는 글 번호 전체(목록 링크가 정적 주소/대체 주소를 고를 때). */
export async function builtIds(): Promise<number[]> {
  return (await getBuiltPosts()).map((p) => p.id);
}

/** 이 종류의 정적 글 페이지(센터 글이면 센터가 있는 것만). */
export async function builtOfType(type: PostType, center: boolean): Promise<Post[]> {
  return (await getBuiltPosts()).filter((p) => p.type === type && (center ? p.center_id !== null : p.center_id === null));
}

let builtOrder: Promise<Record<number, number>> | undefined;

/**
 * 공지 · 입시정보 · 센터 이야기 기본 사진 차례(notice-photo.ts photoOrder): 빌드 때 발행 글 전체로 한 번 센다(종류 열쇠 · 장수는 images.ts postPhotoSet).
 * 센터 이야기는 대표 이미지가 있는 글을, 입시정보는 대표 이미지 · 본문 표가 있는 글을 차례에서 뺀다(기본 사진을 쓰지 않으므로 —
 * 사진 카드인 같은 분류 · 주제 글끼리 이어 다르게). 입시정보 종류 열쇠는 주제('admission-' + 주제, notice-photo.ts admissionTopic). 공지 차례는 예전 그대로.
 * 글 카드(PostCard) · 브라우저가 다시 그리는 카드(client.ts fillCard, 목록 칸의 data-photo-order) · 글 화면(PostArticle)이 같은 표를 쓴다.
 */
export function builtPhotoOrder(): Promise<Record<number, number>> {
  builtOrder ??= (async () => {
    const posts = await getBuiltPosts();
    const kinds = await Promise.all(
      posts.map(async (p) => {
        const { key } = postPhotoSet(p, (await builtPostEvent(p))?.kind ?? null);
        if (key.startsWith(STORY_PHOTO_PREFIX) && p.cover_url) return null;
        // 입시정보: 대표 이미지 · 본문 표 미리보기 카드는 기본 사진을 쓰지 않으므로 차례에서 뺀다(사진 카드끼리 이웃해도 a · b 가 갈리게)
        if (p.type === 'admission' && (p.cover_url || admissionTable(p))) return null;
        return key;
      }),
    );
    return photoOrder(
      posts.map((p, i) => ({ id: p.id, center_id: p.center_id, published_at: p.published_at, kind: kinds[i], pinned: p.pinned })),
      photoCountOf,
    );
  })();
  return builtOrder;
}

/** 이 범위(목록 칸)에 드는 글만 뽑은 사진 차례 표 — 칸의 data-photo-order(브라우저가 카드를 다시 그릴 때 같은 사진) */
export async function builtPhotoOrderFor(scope: Scope): Promise<Record<number, number>> {
  const order = await builtPhotoOrder();
  const out: Record<number, number> = {};
  for (const p of await builtList(scope)) if (Object.prototype.hasOwnProperty.call(order, p.id)) out[p.id] = order[p.id];
  return out;
}
