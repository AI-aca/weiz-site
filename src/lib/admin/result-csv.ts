/**
 * 합격 실적 [엑셀용 파일 내려받기](Item 166 가-14, PR #253 채점 막는 문제 #1 고침) — 파일 만들기 규칙. 화면은 ./screens/results.ts.
 *
 * - 총괄 관리자만(docs/08 "CSV 내보내기는 owner만" — 예약함 내려받기와 같은 규칙). 센터 관리자면 단추가 없고, 이 함수도 파일을 만들지 않는다(null).
 * - 파일에는 목록 카드에 보이는 칸만 넣는다: 학년도 · 구분 · 합격 학교 · 세부 · 이름 · 출신 학교 · 학년 · 표시(앞 여덟 칸 = 붙여넣기 칸 순서)
 *   · 방문자 화면 이름 · 공개 여부 · 넣은 센터 · 보일 센터. 카드에 없는 내부 메모 · 넣은 묶음 · 기록 칸은 넣지 않는다.
 * - 활동 로그(묶음 SX, 2026-12-18 원장님 결정): 화면(./screens/results.ts)이 파일을 주기 전에 서버 함수 admin_export_log 로 한 줄 남긴다
 *   (./export-log.ts — 누가 · 언제 · 몇 건 · 거른 조건, 학생 이름 없음). 기록이 실패하면 파일을 주지 않는다. 함수가 없는 DB 는 지금처럼 기록 없이.
 * 이 파일은 DOM 을 쓰지 않는다(단위 시험 __tests__/result-csv.test.ts 가 바로 읽는다).
 */
import { CATEGORY_INFO, entryMarks } from '../results.ts';
import { csvStamp, toCsv } from './csv.ts';
import type { AdminEntry } from './result-entries.ts';
import { PASTE_COLUMNS } from './result-paste.ts';

export const RESULT_CSV_HEADER: readonly string[] = [...PASTE_COLUMNS, '방문자 화면 이름', '공개 여부', '넣은 센터', '보일 센터'];

export interface ResultCsvInput {
  /** 총괄 관리자인가(아니면 null) */
  isOwner: boolean;
  /** 지금 거른 목록(화면 차례 그대로) */
  rows: readonly AdminEntry[];
  /** 카드 이름 칸과 같은 값: 실명을 읽은 줄은 실명, 아니면 null(가린 이름) */
  nameOf: (e: AdminEntry) => string | null;
  centerName: (id: string | null) => string;
  /** 보이는 센터 거르기 값('' = 전체) — 파일 이름 */
  center: string;
  nowMs?: number;
}

const yearCell = (e: AdminEntry): string => (e.school_year === null ? '' : e.year_before ? `${e.school_year} 이전` : String(e.school_year));

/** 파일 이름 · 내용. 총괄 관리자가 아니면 null */
export function resultsCsv(input: ResultCsvInput): { filename: string; csv: string; count: number } | null {
  if (!input.isOwner) return null;
  const body = input.rows.map((e) => [
    yearCell(e),
    CATEGORY_INFO[e.category].label,
    e.institution,
    e.detail ?? '',
    input.nameOf(e) ?? e.masked_name,
    e.origin_school ?? '',
    e.origin_grade ?? '',
    entryMarks(e).map((m) => m.short).join(''),
    e.masked_name,
    e.is_visible ? '공개' : '숨김',
    input.centerName(e.center_id),
    e.center_ids.map((c) => input.centerName(c)).join(' · '),
  ]);
  return {
    filename: `results-${input.center || 'all'}-${csvStamp(input.nowMs)}.csv`,
    csv: toCsv([...RESULT_CSV_HEADER], body),
    count: input.rows.length,
  };
}
