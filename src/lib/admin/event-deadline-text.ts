/**
 * 신청 마감 문구(읽는 규칙은 ./event-deadline.ts). 따로 둔 까닭(2026-12-27): 확인 대기 화면은 문구만 쓰는데
 * 읽기 규칙이 메모 읽기 · AI 규칙 파일까지 끌어와 첫 스크립트가 무거웠다.
 */
export const DEADLINE_TEXT = {
  filled: (quote: string) => `자료의 "${quote}"에서 신청 마감을 넣었습니다. 맞는지 보세요.`,
  timed: '마감 시각은 칸이 없습니다. 넣은 날 23:59(행사 당일이면 시작 시각)까지 신청을 받습니다.',
  conflict: (quote: string) => `신청 마감: 자료에 날짜가 둘 이상(${quote}) 있어 비워 두었습니다. 맞는 날을 [신청 마감] 칸에 넣으세요.`,
  late: (quote: string) => `신청 마감: 자료의 날짜(${quote})가 행사 날짜보다 늦어 비워 두었습니다. [신청 마감] 칸에 직접 넣으세요.`,
  past: (_quote: string, day = '') => `자료의 신청 마감 ${day ? `${dayText(day)}은` : '날짜는'} 이미 지났습니다. 그대로 쓸까요? 지금은 비워 두었습니다.`,
  unread: (quote: string) => `신청 마감: 자료에 적힌 날짜(${quote})를 읽지 못해 비워 두었습니다. [신청 마감] 칸에 직접 넣으세요.`,
  /** 되묻기 단추: 지난 날 하나면 [그대로 쓰기], 여럿이면 날짜마다 */
  use: (day: string, today: string, many: boolean) => (many ? `${dayText(day)}${day < today ? '(지난 날)' : ''}` : '그대로 쓰기'),
  /** 요약(미리보기 · 총괄 확인 화면)에서 빈 칸을 넣은 값처럼 보이지 않게 */
  empty: (at: string) => `정하지 않음(시작 시각까지 받음${at ? ` — ${at}` : ''})`,
  /** 행사 날짜를 바꿨을 때(staleDeadline) — 알리기만 한다 */
  check: (why: 'old' | 'late', apply: string) =>
    `신청 마감도 확인해 주세요. 지금 신청 마감은 ${dayText(apply)}${why === 'late' ? '로, 행사 날짜보다 늦습니다' : '이고, 행사 날짜를 바꾸기 전에 정한 날입니다'}. 아래 [더 넣기]의 [신청 마감] 칸에서 고칩니다.`,
  checked: '확인했습니다',
} as const;

/** 2027-01-14 → 2027년 1월 14일 */
function dayText(day: string): string {
  const [y, m, d] = day.split('-').map(Number);
  return `${y}년 ${m}월 ${d}일`;
}
