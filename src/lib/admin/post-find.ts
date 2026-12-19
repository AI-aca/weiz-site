/**
 * 관리자 글 목록 찾기(운영 점검 1차 Item 166 가-9): 공지사항 · 센터 이야기 · 입시정보 목록(screens/posts.ts)에서 제목 · 낱말로 예전 글을 찾는다.
 * 관리자 화면은 로그인한 뒤 DB 를 읽으므로 서버 조건으로 건다: 공백으로 나눈 낱말마다 제목 · 요약 · 본문 가운데 하나에 들어 있는 글(대소문자 무시).
 * 낱말의 PostgREST · LIKE 특수 글자(% _ * , ( ) . : " \)는 공백으로 바꿔 조건 글이 깨지지 않게 한다. 글 내용은 개인정보가 아니라 요청 주소에 실려도 된다
 * (예약함 찾기와 다름 — screens/inbox-find.ts).
 */

/** 찾는 말 최대 글자 수 · 낱말 수 */
export const POST_FIND_MAX = 40;
export const POST_FIND_WORDS = 5;

/** 찾는 말 → 낱말(특수 글자 뺌, 빈 낱말 없음, 최대 POST_FIND_WORDS 개) */
export function postFindWords(raw: string): string[] {
  return raw
    .slice(0, POST_FIND_MAX)
    .replace(/[%_*,().:"\\]/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, POST_FIND_WORDS);
}

/** PostgREST or= 조건 하나(낱말이 없으면 null): and(or(title.ilike.*a*,summary.ilike.*a*,body.ilike.*a*),or(…)) */
export function postFindFilter(raw: string): string | null {
  const words = postFindWords(raw);
  if (!words.length) return null;
  return `and(${words.map((w) => `or(title.ilike.*${w}*,summary.ilike.*${w}*,body.ilike.*${w}*)`).join(',')})`;
}

export const POST_FIND_TEXT = {
  // 찾기 칸 이름 · 안 글씨 꼴은 관리자 목록 세 곳(예약함 · 글 · 합격 실적)이 같게 — 이름 "찾기", 안 글씨 "… 로 찾기"(화면 통일 점검 1219 E-1)
  label: '찾기',
  placeholder: '제목 · 낱말로 찾기',
  submit: '찾기',
  help: '제목 · 요약 · 본문의 낱말로 찾습니다. 낱말을 여러 개 적으면 모두 든 글만 보입니다.',
  searching: '찾는 중…',
} as const;
