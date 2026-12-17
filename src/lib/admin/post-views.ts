/**
 * 관리자 화면의 글 조회수(Item 156, 원장님 승인 2026-12-17 — 계획서 p7v4k9m2q8x3n5r 3절).
 *
 * - 표 post_views(supabase/post-views.sql 묶음 PV)는 관리자만 읽는다(RLS can_manage — 총괄은 전부, 센터 관리자는 자기 센터 글).
 *   방문자 화면은 이 표를 읽지 않는다(npm run check 의 post-views-visitor 규칙). 방문자 열람 집계는 src/lib/post-views.ts.
 * - 글 목록(screens/posts.ts): 한 쪽(최대 20건)의 글 번호로 한 번에 읽는다(readPostViews — 글마다 따로 읽지 않음).
 * - 대시보드(screens/dashboard.ts): 조회수 많은 글 5건(readTopViews — 머리글 센터 선택 · 센터 관리자는 자기 센터).
 * - 표가 아직 없는 DB(묶음 PV 적용 전)에서는 읽기가 실패한다 → 목록은 조회수 문구만 빼고, 대시보드는 그 칸에만 안내를 둔다.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import type { PostType } from '../posts.ts';

/** 대시보드 "조회수 많은 글" 건수 */
export const TOP_VIEWS = 5;

/** 조회수 글자: 1,234 처럼 자리 쉼표 */
export function viewsCount(n: number): string {
  return `조회 ${n.toLocaleString('ko-KR')}회`;
}

/**
 * 글 목록 메타 줄의 조회수 글자. null 이면 쓰지 않는다.
 * - 조회수를 못 읽었으면(undefined) 쓰지 않는다.
 * - 공개 글은 0회도 쓴다. 공개되지 않은 글(임시저장 · 확인 대기 — 내린 글 포함)은 조회가 쌓였을 때만 쓴다(계획서 7-3).
 */
export function viewsText(views: number | undefined, published: boolean): string | null {
  if (views === undefined || !Number.isFinite(views)) return null;
  if (!published && views <= 0) return null;
  return viewsCount(Math.max(0, Math.trunc(views)));
}

/** 줄에서 숫자 하나(PostgREST 는 bigint 를 숫자로 준다. 글자로 와도 읽는다) */
function toCount(v: unknown): number | null {
  const n = typeof v === 'number' ? v : typeof v === 'string' && /^\d+$/.test(v) ? Number(v) : NaN;
  return Number.isSafeInteger(n) && n >= 0 ? n : null;
}

/**
 * 글 번호들의 조회수를 한 번에 읽는다. 돌려줌: 글 번호 → 조회수(줄이 없는 글은 빠짐 — 0으로 본다), 읽기 실패면 null.
 */
export async function readPostViews(supabase: SupabaseClient, ids: readonly number[]): Promise<Map<number, number> | null> {
  const want = [...new Set(ids.filter((id) => Number.isSafeInteger(id) && id > 0))];
  const out = new Map<number, number>();
  if (want.length === 0) return out;
  try {
    const { data, error } = await supabase.from('post_views').select('post_id,views').in('post_id', want);
    if (error) return null;
    for (const row of (data ?? []) as { post_id: unknown; views: unknown }[]) {
      const id = toCount(row.post_id);
      const n = toCount(row.views);
      if (id !== null && n !== null) out.set(id, n);
    }
    return out;
  } catch {
    return null;
  }
}

/** 대시보드 한 줄 */
export interface TopView {
  id: number;
  type: PostType;
  centerId: string | null;
  title: string;
  views: number;
}

const POST_TYPES: readonly PostType[] = ['notice', 'story', 'admission'];

/**
 * 조회수 많은 글(조회 1회 이상, 많은 순). scope 가 있으면(센터 선택 · 센터 관리자) 그 센터 글만.
 * 공개 글만 센다(내린 글은 빠진다 — 지금 방문자가 볼 수 있는 글의 순위).
 */
export async function readTopViews(
  supabase: SupabaseClient,
  scope: string | null,
  limit = TOP_VIEWS,
): Promise<{ items: TopView[]; error: { message?: string } | null }> {
  try {
    let q = supabase
      .from('post_views')
      .select('post_id,views,posts!inner(id,type,center_id,title,status)')
      .gt('views', 0)
      .eq('posts.status', 'published');
    if (scope) q = q.eq('posts.center_id', scope);
    const { data, error } = await q.order('views', { ascending: false }).order('post_id', { ascending: false }).limit(limit);
    if (error) return { items: [], error };
    const items: TopView[] = [];
    for (const row of (data ?? []) as unknown as { post_id: unknown; views: unknown; posts: unknown }[]) {
      // 하나로 이어진 글(외래키 — 객체 하나). 배열로 오는 경우도 첫 줄을 본다
      const post = (Array.isArray(row.posts) ? row.posts[0] : row.posts) as Record<string, unknown> | null | undefined;
      const id = toCount(row.post_id);
      const views = toCount(row.views);
      if (!post || id === null || views === null) continue;
      const type = POST_TYPES.find((t) => t === post.type);
      if (!type) continue;
      items.push({
        id,
        type,
        centerId: typeof post.center_id === 'string' ? post.center_id : null,
        title: typeof post.title === 'string' && post.title ? post.title : '(제목 없음)',
        views,
      });
    }
    return { items: items.slice(0, limit), error: null };
  } catch (e) {
    return { items: [], error: { message: e instanceof Error ? e.message : String(e) } };
  }
}
