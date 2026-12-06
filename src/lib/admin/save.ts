/**
 * "읽은 뒤 바뀌지 않았을 때만" 고치기(설계안 기술 부록 T11) — 글 화면(screens/posts.ts) · 목록 화면(resource.ts) ·
 * 확인 대기 화면(screens/review.ts)이 함께 쓴다. 그 사이 다른 곳에서 저장했으면 0줄이 바뀌고 CONFLICT_TEXT 를 돌려준다.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { CONFLICT_TEXT } from './review';

export type SaveError = { message?: string; code?: string };
type AnyRow = Readonly<Record<string, unknown>> & { id: string | number };

/** posts: updated_at 이 마지막으로 읽은 값과 같을 때만. 고친 줄 전체를 돌려받는다. */
export async function updatePostIfSame<T extends AnyRow>(
  supabase: SupabaseClient,
  row: T,
  values: Record<string, unknown>,
): Promise<{ data: T | null; error: SaveError | null }> {
  let q = supabase.from('posts').update(values).eq('id', row.id);
  const base = typeof row.updated_at === 'string' ? row.updated_at : '';
  if (base) q = q.eq('updated_at', base);
  const res = await q.select('*').maybeSingle();
  if (res.error) return { data: null, error: res.error };
  if (!res.data) return { data: null, error: { message: CONFLICT_TEXT } };
  return { data: res.data as T, error: null };
}

/** 고칠 때 "읽은 값 그대로인지" 조건으로 거는 칸에서 뺄 것: 긴 글(주소 길이) */
const SKIP_MATCH = new Set(['id', 'body']);

/**
 * updated_at 이 없는 표(설명회 · 실적): 본문을 뺀 모든 칸이 읽은 값과 같을 때만 고친다.
 * 실제로 바뀐 줄 수를 알려고 id 만 돌려받는다.
 */
export async function updateRowIfSame(supabase: SupabaseClient, table: string, row: AnyRow, values: Record<string, unknown>): Promise<SaveError | null> {
  let q = supabase.from(table).update(values).eq('id', row.id);
  for (const [k, v] of Object.entries(row)) {
    if (SKIP_MATCH.has(k)) continue;
    if (v === null || v === undefined) q = q.is(k, null);
    else if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') q = q.eq(k, v);
  }
  const { data, error } = await q.select('id');
  if (error) return error;
  if (!Array.isArray(data) || data.length === 0) return { message: CONFLICT_TEXT };
  return null;
}
