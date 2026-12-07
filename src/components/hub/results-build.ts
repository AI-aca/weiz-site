/**
 * 빌드 때 합격 실적 학생별 줄(9단계)을 읽는다 — 통합 메인 숫자판(합계 보기)과 /results/(공개 줄 · 설정).
 * 읽기는 모두 src/lib/results.ts 함수로(공개 14칸만, 실명 길 없음). 표가 없거나(운영 DB 적용 전) 실패하면 ok:false →
 * 화면은 "준비 중입니다". 브라우저가 첫 화면 뒤 다시 조회해 빌드 뒤 바뀐 자료를 보인다(result_entries 는 자동 다시 빌드 대상이 아님).
 */
import { getSupabase } from '../../lib/supabase';
import {
  SCOPE_ALL,
  defaultSettings,
  readResultEntries,
  readResultSettings,
  readResultTotals,
  type ResultEntry,
  type ResultSettings,
  type ResultTotal,
  type ResultsLoad,
} from '../../lib/results';

let totals: Promise<ResultsLoad<ResultTotal[]>> | undefined;
let page: Promise<BuiltResults> | undefined;

const warn = (what: string, r: { ok: boolean; reason?: string }) => {
  if (!r.ok && r.reason !== 'unconfigured') console.warn(`[results] 빌드 시 ${what} 조회 실패(${r.reason}) → "준비 중입니다"로 빌드`);
};

/** 통합 역대 누적 합계(scope 'all') */
export function getBuiltHubTotals(): Promise<ResultsLoad<ResultTotal[]>> {
  totals ??= readResultTotals(getSupabase(), SCOPE_ALL).then((r) => {
    warn('실적 합계', r);
    return r;
  });
  return totals;
}

export interface BuiltResults {
  /** null = 준비 중 */
  entries: ResultEntry[] | null;
  /** 범위('all' · 센터 id)별 학년도 보기 설정. 읽지 못한 범위는 기본값(끔) */
  settings: Record<string, ResultSettings>;
}

async function loadPage(scopes: readonly string[]): Promise<BuiltResults> {
  const sb = getSupabase();
  const read = await readResultEntries(sb);
  warn('실적 줄', read);
  const settings: Record<string, ResultSettings> = {};
  for (const scope of scopes) {
    const s = read.ok ? await readResultSettings(sb, scope) : null;
    settings[scope] = s?.ok ? s.data : defaultSettings(scope);
  }
  return { entries: read.ok ? read.data : null, settings };
}

/** /results/ 공개 줄 + 범위별 설정. scopes = ['all', ...센터 id] */
export function getBuiltResults(scopes: readonly string[]): Promise<BuiltResults> {
  page ??= loadPage(scopes);
  return page;
}
