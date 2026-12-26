/**
 * "읽은 뒤 바뀌지 않았을 때만" 고치기(설계안 기술 부록 T11) — 글 화면(screens/posts.ts) · 목록 화면(resource.ts) ·
 * 확인 대기 화면(screens/review.ts)이 함께 쓴다. 그 사이 다른 곳에서 저장했으면 0줄이 바뀌고 CONFLICT_TEXT 를 돌려준다.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { accessLostText } from './access';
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
  if (!res.data) return { data: null, error: { message: (await accessLostText(supabase, typeof row.center_id === 'string' ? row.center_id : null)) ?? (await zeroRowReason(supabase, row.id, base)) } };
  return { data: res.data as T, error: null };
}

/** 상태를 바꾸면 DB 트리거가 함께 적는 칸(posts_guard · events_guard · 실적) — 내용이 같은지 볼 때 뺀다 */
const MOVED_WITH_STATUS: ReadonlySet<string> = new Set([
  'status', 'is_visible', 'return_reason', 'updated_at', 'published_at', 'requested_at', 'requested_by', 'reviewed_at', 'reviewed_by',
]);
/** 칸 순서와 상관없이 같은 값인가(jsonb — 사진 목록 · 틀 자료) */
const flat = (v: unknown): string =>
  JSON.stringify(v ?? null, (_k, x: unknown) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([p], [q]) => (p < q ? -1 : 1))) : x));
/** 읽어 둔 줄과 지금 줄의 내용이 모두 같은가(상태를 따라 바뀌는 칸은 빼고). 한쪽에만 있는 칸은 빈 값과 견준다 */
export const sameContent = (row: Readonly<Record<string, unknown>>, now: Readonly<Record<string, unknown>>): boolean =>
  [...new Set([...Object.keys(row), ...Object.keys(now)])].every((k) => MOVED_WITH_STATUS.has(k) || flat(row[k]) === flat(now[k]));

/**
 * 응답을 받지 못한 상태 바꾸기(공개 · 돌려보내기)가 서버에서는 됐는가: 다시 읽어 상태가 바꾸려던 것이고 내용이 이 화면에서 본 것과 모두 같으면 참.
 * 글(posts) · 안내 글 없는 일정(events) · 옛 실적(results)에 쓴다. event 를 주면 짝 일정 줄의 내용도 견준다(장소만 바꾸고 공개한 것도 "먼저 바뀜").
 * 읽지 못하거나 하나라도 다르면 거짓(원래 오류를 그대로 보인다).
 */
export async function statusLanded(
  supabase: SupabaseClient,
  row: AnyRow,
  want: Record<string, unknown>,
  { table = 'posts', event = null }: { table?: string; event?: AnyRow | null } = {},
): Promise<boolean> {
  const read = async (from: string, id: AnyRow['id']): Promise<AnyRow | null> => {
    const again = await supabase.from(from).select('*').eq('id', id).maybeSingle();
    return again.error ? null : (again.data as AnyRow | null);
  };
  const [now, nowEvent] = await Promise.all([read(table, row.id), event ? read('events', event.id) : null]);
  if (!now || (event && !nowEvent)) return false;
  return Object.entries(want).every(([k, v]) => (now[k] ?? null) === (v ?? null)) && sameContent(row, now) && (!event || !nowEvent || sameContent(event, nowEvent));
}

/** 고칠 권한이 없는 글(RLS) · 없는 글 — 0줄이 바뀐 까닭이 "다른 곳에서 먼저 바뀜"이 아닐 때 */
export const NO_ROW_TEXT = '글을 찾을 수 없거나 이 글을 고칠 권한이 없습니다. 덮어쓰지 않았습니다.';

/**
 * 0줄이 바뀐 까닭(W6): 다시 읽어 updated_at 이 바뀌었으면 동시에 고치기(CONFLICT_TEXT), 읽히지 않거나 그대로면 권한 · 없는 글(NO_ROW_TEXT).
 * 다시 읽기가 실패하면 예전처럼 CONFLICT_TEXT.
 */
async function zeroRowReason(supabase: SupabaseClient, id: string | number, base: string): Promise<string> {
  const again = await supabase.from('posts').select('id,updated_at').eq('id', id).maybeSingle();
  if (again.error) return CONFLICT_TEXT;
  const now = again.data as { updated_at?: unknown } | null;
  if (!now) return NO_ROW_TEXT;
  return base && now.updated_at !== base ? CONFLICT_TEXT : NO_ROW_TEXT;
}

/**
 * 조건 주소에 그대로 넣을 수 있는 글자 칸의 크기(주소로 바꾼 길이). 이보다 긴 글(설명회 내용 등)은 주소가 너무 길어지므로
 * 조건에 넣지 않고 저장 직전에 다시 읽어 비교한다.
 */
export const MATCH_URL_MAX = 1500;

/** 저장 직전에 다시 읽어 비교할 긴 글자 칸(조건 주소에서 뺀 칸) */
export function longColumns(row: Readonly<Record<string, unknown>>): string[] {
  return Object.entries(row)
    .filter(([, v]) => typeof v === 'string' && encodeURIComponent(v).length > MATCH_URL_MAX)
    .map(([k]) => k);
}

/**
 * updated_at 이 없는 표(설명회 · 실적): 모든 칸이 읽은 값과 같을 때만 고친다.
 * - 짧은 칸(문자 · 숫자 · 참거짓 · 빈 값)은 고치기 조건(.eq / .is null)으로 건다.
 * - 긴 글자 칸(설명회 내용이 길 때)은 저장 직전에 다시 읽어 읽은 값과 비교한다. 다르면 고치지 않는다.
 *   (다시 읽은 뒤 고치기까지의 아주 짧은 틈은 막지 못한다 — 표에 updated_at 칸이 생기면 그 값으로 바꾼다.)
 * 실제로 바뀐 줄 수를 알려고 id 만 돌려받는다.
 */
export async function updateRowIfSame(supabase: SupabaseClient, table: string, row: AnyRow, values: Record<string, unknown>): Promise<SaveError | null> {
  const long = longColumns(row);
  if (long.length) {
    const fresh = await supabase.from(table).select(long.join(',')).eq('id', row.id).maybeSingle();
    if (fresh.error) return fresh.error;
    const now = fresh.data as Record<string, unknown> | null;
    if (!now || long.some((k) => now[k] !== row[k])) return { message: CONFLICT_TEXT };
  }
  let q = supabase.from(table).update(values).eq('id', row.id);
  for (const [k, v] of Object.entries(row)) {
    if (k === 'id' || long.includes(k)) continue;
    if (v === null || v === undefined) q = q.is(k, null);
    else if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') q = q.eq(k, v);
  }
  const { data, error } = await q.select('id');
  if (error) return error;
  if (!Array.isArray(data) || data.length === 0) return { message: (await accessLostText(supabase, typeof row.center_id === 'string' ? row.center_id : null)) ?? CONFLICT_TEXT };
  return null;
}
