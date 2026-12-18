/**
 * 명단 내려받기 기록(Item 166 — 원장님 결정 2026-12-18 "허용, 내려받은 기록을 남김", DB: supabase/seats-export.sql 묶음 SX).
 *
 * - exportReady: 서버 함수 admin_export_check(종류, 센터) 한 번 — 이 관리자가 내려받을 수 있는지(서버가 판정)와 묶음 SX 가 있는지를 함께 안다.
 *     ready   묶음 있음. allowed = 서버 판정(예약 명단: 그 센터 관리자 · 총괄, 5개 센터 전체는 총괄만 / 합격 실적: 총괄만)
 *     missing 함수 없음(묶음 미적용 DB — PGRST202 · 42883): 센터 관리자 단추 없음 · 불참 없음 · 총괄은 지금처럼(기록 없이) 내려받는다
 *     unknown 읽기 실패 · 늦은 응답(EXPORT_PROBE_MS): 잠근 쪽 — 센터 관리자 단추 없음 · 불참 없음. 늦게 온 답은 버린다
 *   방문자 화면은 이 함수를 부르지 않는다(관리자 화면만 — 방문자 화면에 실패 요청을 만들지 않음).
 * - logExport: 파일을 주기 직전 활동 로그 한 줄(admin_export_log). 누가 · 언제 · 어느 센터는 서버가 정하고, 화면은 건수와 조건 이름 · 값만 보낸다
 *   (찾는 글은 보내지 않고 "글자 찾기 씀"만). 기록이 실패하면 파일을 주지 않는다. 함수가 없는 DB 만 missing(총괄은 지금처럼 내려받음).
 * 이 파일은 DOM 을 쓰지 않는다(단위 시험 __tests__/export-log.test.ts 가 바로 읽는다).
 */
import type { SupabaseClient } from '@supabase/supabase-js';

export type ExportKind = 'inquiries' | 'results';

/** 묶음 확인을 기다리는 최대 시간(이 안에 답이 없으면 없는 것으로 보고 잠근다 — 대상 학년 칸 확인과 같은 11초) */
export const EXPORT_PROBE_MS = 11_000;

export type ExportReadiness = { state: 'ready'; allowed: boolean } | { state: 'missing' } | { state: 'unknown' };

/** 조건: 이름은 서버가 받는 것만(supabase/seats-export.sql admin_export_log) */
export type ExportFilters = Partial<Record<'status' | 'kind' | 'event' | 'received_from' | 'received_to' | 'visit_from' | 'visit_to' | 'center' | 'category' | 'visible', string>> &
  Partial<Record<'hidden' | 'search', boolean>>;

export const EXPORT_LOG_TEXT = {
  failed: '내려받은 기록을 남기지 못해 파일을 만들지 않았습니다. 잠시 뒤 다시 누르세요.',
  denied: '이 명단을 내려받을 권한이 없습니다. 파일을 만들지 않았습니다.',
  /** 확인 창 끝에 덧붙이는 한 줄(기록이 남는 DB 에서만) */
  notice: '내려받으면 누가 · 언제 · 몇 건을 받았는지 활동 로그에 남습니다(학생 이름 · 연락처는 남기지 않습니다).',
} as const;

type Err = { message?: string; code?: string } | null | undefined;

/** 함수가 없는 DB(묶음 SX 미적용)의 답인가 */
export function isMissingExportFn(error: Err): boolean {
  return !!error && (error.code === 'PGRST202' || error.code === '42883' || /could not find the function/i.test(error.message ?? ''));
}

type Rpc = Pick<SupabaseClient, 'rpc'>;

export async function exportReady(supabase: Rpc, kind: ExportKind, center: string | null, timeoutMs: number = EXPORT_PROBE_MS): Promise<ExportReadiness> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<ExportReadiness>((resolve) => {
    timer = setTimeout(() => resolve({ state: 'unknown' }), timeoutMs);
  });
  const ask = (async (): Promise<ExportReadiness> => {
    try {
      const { data, error } = await supabase.rpc('admin_export_check', { p_kind: kind, p_center: center });
      if (error) return isMissingExportFn(error) ? { state: 'missing' } : { state: 'unknown' };
      return { state: 'ready', allowed: data === true };
    } catch {
      return { state: 'unknown' };
    }
  })();
  try {
    return await Promise.race([ask, late]);
  } finally {
    clearTimeout(timer);
  }
}

/** 빈 값(빈 글 · undefined · false 아닌 null)을 뺀 조건 */
export function cleanFilters(filters: ExportFilters): ExportFilters {
  const out: Record<string, string | boolean> = {};
  for (const [k, v] of Object.entries(filters)) {
    if (typeof v === 'boolean' || (typeof v === 'string' && v !== '')) out[k] = v;
  }
  return out as ExportFilters;
}

export type ExportLogResult = { ok: true } | { ok: false; missing: boolean; message: string };

export async function logExport(supabase: Rpc, kind: ExportKind, center: string | null, count: number, filters: ExportFilters): Promise<ExportLogResult> {
  try {
    const { error } = await supabase.rpc('admin_export_log', { p_kind: kind, p_center: center, p_count: count, p_filters: cleanFilters(filters) });
    if (!error) return { ok: true };
    if (isMissingExportFn(error)) return { ok: false, missing: true, message: EXPORT_LOG_TEXT.failed };
    return { ok: false, missing: false, message: error.code === '42501' ? EXPORT_LOG_TEXT.denied : EXPORT_LOG_TEXT.failed };
  } catch {
    return { ok: false, missing: false, message: EXPORT_LOG_TEXT.failed };
  }
}

/** 기록 결과로 파일을 줄지: 기록됨, 또는 함수가 없는 DB 의 총괄 관리자(묶음 전과 같게) */
export function mayDownload(result: ExportLogResult, isOwner: boolean): boolean {
  return result.ok || (result.missing && isOwner);
}
