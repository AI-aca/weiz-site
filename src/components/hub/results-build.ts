/**
 * 빌드 때 통합 합격 실적(뷰 results_total)을 읽는다. 숫자가 하나도 없으면 통합 메인의 실적 칸을 감춘 채 그린다
 * (디자인 A: 자료 0건 칸은 감춤). 브라우저는 첫 화면 뒤 최신 값을 다시 조회해 보이거나 감춘다.
 * Supabase 설정이 없거나 조회에 실패하면 빈 목록.
 */
import { getSupabase } from '../../lib/supabase';
import type { ResultRow } from './hub-data';

let cache: Promise<ResultRow[]> | undefined;

async function load(): Promise<ResultRow[]> {
  const sb = getSupabase();
  if (!sb) return [];
  const { data, error } = await sb.from('results_total').select('year, category, total').order('year', { ascending: false });
  if (error || !data) {
    console.warn(`[results] 빌드 시 실적 조회 실패 → 실적 칸을 감춘 채 빌드 (${error?.message ?? '응답 없음'})`);
    return [];
  }
  return data.map((r) => ({ center_id: null, year: Number(r.year), category: String(r.category), school: null, count: Number(r.total) }));
}

export function getBuiltResultTotals(): Promise<ResultRow[]> {
  cache ??= load();
  return cache;
}
