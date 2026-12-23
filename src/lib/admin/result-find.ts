/**
 * 합격 실적 목록 찾기(관리자 점검 1219 D-1): 학생 이름(일부만 넣어도) · 학교(합격 학교 · 기관 · 출신 학교) · 과정 이름으로 찾는다.
 * 실명은 관리자 화면이 이미 읽은 것(실명 함수 — 관리자만)으로 화면 안에서만 견준다. 찾는 글자는 요청 주소에 싣지 않는다(서버에 묻지 않음).
 * 1,000줄 넘는 목록도 줄마다 찾기 글자를 한 번만 만들어(목록을 읽을 때) 두고, 누를 때마다 includes 만 한다(입력 뒤 0.15초 기다림).
 * 이 파일은 DOM 을 쓰지 않는다(단위 시험 __tests__/result-find.test.ts).
 */

/** 견주는 꼴: 앞뒤 · 가운데 빈칸을 빼고 영문은 소문자 */
export function findKey(s: string | null | undefined): string {
  return (s ?? '').normalize('NFC').replace(/\s+/g, '').toLowerCase();
}

export interface FindableEntry {
  masked_name: string;
  institution: string;
  detail: string | null;
  origin_school: string | null;
}

/** 한 줄의 찾기 글자(실명 · 가린 이름 · 합격 학교 · 과정 · 출신 학교). 칸 사이는 \u0001 로 갈라 칸을 넘어 맞지 않게 */
export function entryFindKey(e: FindableEntry, realName: string | null): string {
  return [realName, e.masked_name, e.institution, e.detail, e.origin_school].map(findKey).join('\u0001');
}

/** 찾는 글자가 빈칸뿐이면 모두 맞음 */
export function findMatches(key: string, query: string): boolean {
  const q = findKey(query);
  return !q || key.includes(q);
}

export const RESULT_FIND_TEXT = {
  // 찾기 칸 이름 · 안 글씨 꼴은 관리자 목록 세 곳이 같게(화면 통일 점검 1219 E-1). 누르지 않아도 바로 거르는 동작은 그대로
  label: '찾기',
  placeholder: '이름 · 학교로 찾기',
  // 도움말은 쉬운 말로(관리자 화면 걷기 12-23 2-2: "견주고" → "찾고"). 내려받기 문장은 단추가 있는 총괄 관리자에게만 — 센터 관리자 화면에는 단추가 없다
  help: '학생 이름은 일부만 적어도 됩니다. 실명은 이 관리자 화면에서만 찾고 서버로 보내지 않습니다.',
  helpCsv: '엑셀용 파일은 찾기와 관계없이 위 거르기 조건대로 내려받습니다.',
  none: (q: string) => `"${q}" — 찾은 줄이 없습니다. 이름 일부나 학교 이름을 다시 적어 보세요.`,
  count: (n: number, total: number) => `찾은 ${n}줄 / 거른 ${total}줄`,
} as const;

/** 입력 뒤 기다리는 시간(밀리초) */
export const FIND_WAIT_MS = 150;
