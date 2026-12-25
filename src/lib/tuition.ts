/**
 * 센터별 교습비 등 안내(/{center}/tuition/, 원장님 결정 2026-12-17 · 12-24).
 * 값은 DB 표 center_tuition(묶음 TU supabase/center-tuition.sql — 총괄 관리자가 /admin/tuition/ 에서 고친다)에서 빌드 때 읽는다(./tuition-build.ts).
 * 표가 없는 DB(묶음 적용 전) · DB 없는 빌드 · 줄이 없는 센터는 저장소의 값 src/data/tuition.json 을 그대로 쓴다:
 * - rows: [교습과정, 교습비, 징수단위] — 원장님이 주신 자료의 차례 · 글자 그대로(이름이 같고 금액이 다른 줄도 그대로). 교습비는 "160,000" 또는 범위 "200,000~220,000".
 * - asOf: 자료에 적힌 기준일(YYYY-MM-DD). 자료에 없으면 null — 화면에 적지 않는다.
 * - count · sum · check: 줄 수 · 금액 합(원, 범위는 두 끝을 더함) · 기준일과 줄 전체의 확인값(시험이 새 값을 알려 준다). 줄이나 기준일을 고치면 같이 고친다 — 실수로 줄이 빠지거나 금액이 바뀌면 시험(scripts/check/tuition.test.mjs)이 떨어진다.
 * 자료가 없는 센터는 null — 화면도 바닥글 링크도 만들지 않는다.
 */
import data from '../data/tuition.json' with { type: 'json' };

/** 징수단위는 모두 월(원장님 규칙) — DB 에는 적지 않는다 */
export const TUITION_UNIT = '월';

export interface Tuition {
  asOf: string | null;
  /** [교습과정, 교습비, 징수단위] */
  rows: string[][];
  /** DB 에서 읽은 값인가(글꼴 조각 검사가 DB 글자로 본다) */
  fromDb?: boolean;
}

export interface TuitionRow {
  center_id: string;
  as_of: string | null;
  rows: [string, string][];
}

/** 저장소의 값 */
export function repoTuition(centerId: string): Tuition | null {
  const all: Readonly<Record<string, Tuition>> = data;
  const t = Object.hasOwn(all, centerId) ? all[centerId] : null;
  return t && t.rows.length > 0 ? { asOf: t.asOf, rows: t.rows } : null;
}

/** DB 줄이 있으면 그 값, 없으면 저장소의 값 */
export function pickTuition(centerId: string, db: readonly TuitionRow[] | null): Tuition | null {
  const row = db?.find((r) => r.center_id === centerId);
  if (!row) return repoTuition(centerId);
  return { asOf: row.as_of, rows: row.rows.map(([course, fee]) => [course, fee, TUITION_UNIT]), fromDb: true };
}

/** 표가 없다는 오류(묶음 TU 적용 전) */
export const isTuitionMissing = (error: { code?: string } | null | undefined): boolean => error?.code === 'PGRST205' || error?.code === '42P01';

/**
 * 조회 결과 → 줄. 표가 없으면 null(저장소의 값).
 * 다른 까닭으로 못 읽었고 센터 정보는 DB 에서 읽은 빌드면 멈춘다 — 관리자가 고친 금액 대신 옛 금액이 조용히 올라가지 않게(먼저 올린 사이트가 그대로 남는다).
 * 센터 정보까지 저장소의 값인 빌드(DB 에 닿지 않음)는 다른 구역처럼 저장소의 값으로 만든다.
 */
export function tuitionRows(res: { data: unknown; error: { code?: string; message?: string } | null }, dbUp: boolean): TuitionRow[] | null {
  if (!res.error && Array.isArray(res.data)) return res.data as TuitionRow[];
  if (isTuitionMissing(res.error)) return null;
  const why = res.error?.message ?? '응답 없음';
  if (dbUp) throw new Error(`[tuition] 교습비를 읽지 못해 빌드를 멈춥니다(옛 금액이 올라가지 않게) (${why})`);
  console.warn(`[tuition] 빌드 시 교습비 조회 실패 → tuition.json 사용 (${why})`);
  return null;
}

export const tuitionPath = (centerId: string): string => `/${centerId}/tuition/`;

/** '2024-07-01' → "2024년 7월 1일 기준" */
export function asOfText(asOf: string | null): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(asOf ?? '');
  return m ? `${m[1]}년 ${Number(m[2])}월 ${Number(m[3])}일 기준` : null;
}
