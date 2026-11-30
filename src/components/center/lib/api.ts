/**
 * 센터 페이지의 Supabase 조회(읽기 전용) — 센터 실적. 클라이언트는 src/lib/supabase.ts 의 getSupabase()만 쓴다.
 * 설정이 없으면(null) 조회하지 않고 { ok: false, reason: 'unconfigured' } 를 돌려 빈 상태를 보여 준다.
 * 방문자(anon)는 RLS 로 is_visible 행만 보지만, 같은 브라우저에 관리자가 로그인해 있어도
 * 숨긴 실적이 공개 화면에 나오지 않도록 is_visible 조건을 함께 건다.
 * 글(공지사항·센터 이야기)은 src/lib/posts-data.ts 가 조회한다.
 * supabase-js 는 첫 화면 JS 를 키우지 않도록 처음 조회할 때 동적 import 한다(docs/09, src/lib/lazy-data.ts — 통합 메인 hub-data.ts 와 같은 방식).
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { lazySupabase } from '../../../lib/lazy-data';
import type { ResultRow } from './format';

export type Loaded<T> = { ok: true; data: T } | { ok: false; reason: 'unconfigured' | 'error' };

type Query<T> = PromiseLike<{ data: T | null; error: unknown }>;

async function run<T>(build: (sb: SupabaseClient) => Query<T>): Promise<Loaded<T>> {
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

export function loadResults(centerId: string): Promise<Loaded<ResultRow[]>> {
  return run((sb) =>
    sb.from('results').select('year,category,count').eq('center_id', centerId).eq('is_visible', true),
  );
}
