/** DB 값 → 화면 이름(schema.sql check 제약과 같은 값). */

export interface Option {
  value: string;
  label: string;
}

export const INQUIRY_STATUS: readonly Option[] = [
  { value: 'new', label: '새 예약' },
  { value: 'contacted', label: '연락함' },
  { value: 'booked', label: '예약확정' },
  { value: 'done', label: '완료' },
  // 불참(안 옴, 원장님 결정 2026-12-18): 묶음 SX(supabase/seats-export.sql)가 있는 DB 에서만 단추 · 칩이 보인다(예약함 gate.newStatuses)
  { value: 'no_show', label: '불참' },
  { value: 'canceled', label: '취소' },
];

/** 묶음 SX 가 있어야 저장되는 예약 상태(없는 DB 는 상태 제약이 거절한다) */
export const INQUIRY_STATUS_NEW: readonly string[] = ['no_show'];

export const INQUIRY_KIND: readonly Option[] = [
  { value: 'test', label: '진단 테스트' },
  { value: 'consult', label: '상담' },
  // 원장님 결정 이름(2026-12-07, docs/06) — 방문자 예약 양식과 같은 글자
  { value: 'event', label: '설명회·간담회·행사 참석' }, // 방문자 예약 양식(lib/booking KIND_OPTIONS)과 같은 이름, 2026-12-18
];

export const SUBJECT: readonly Option[] = [
  { value: 'math', label: '수학' },
  { value: 'science', label: '과학' },
];

export const INQUIRY_SUBJECT: readonly Option[] = [...SUBJECT, { value: 'both', label: '수학·과학' }];

export const METHOD: readonly Option[] = [
  { value: 'visit', label: '방문' },
  { value: 'phone', label: '전화' },
];

/** 합격 실적 카테고리 후보. 임시값이며 확정 전이다(HANDOFF 4절). 입력칸은 자유 입력도 받는다. */
export const RESULT_CATEGORY_HINTS: readonly string[] = ['영재학교', '과학고', '영재교육원', '올림피아드'];

export function labelOf(options: readonly Option[], value: string | null | undefined): string {
  if (value === null || value === undefined || value === '') return '—';
  return options.find((o) => o.value === value)?.label ?? value;
}
