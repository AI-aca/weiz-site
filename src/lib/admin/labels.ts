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
  { value: 'canceled', label: '취소' },
];

export const INQUIRY_KIND: readonly Option[] = [
  { value: 'test', label: '진단 테스트' },
  { value: 'consult', label: '상담' },
  { value: 'event', label: '설명회' },
];

export const APPLICATION_STATUS: readonly Option[] = [
  { value: 'new', label: '새 신청' },
  { value: 'confirmed', label: '확정' },
  { value: 'waitlist', label: '대기' },
  { value: 'canceled', label: '취소' },
];

export const COURSE_STATUS: readonly Option[] = [
  { value: 'open', label: '모집중' },
  { value: 'closing', label: '마감임박' },
  { value: 'waitlist', label: '대기' },
  { value: 'closed', label: '마감' },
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
