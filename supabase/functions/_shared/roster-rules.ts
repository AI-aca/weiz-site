/**
 * 내신 우수자 명단의 가린 이름 판정 — 한 곳. 서버 수신 함수(whub-ingest guard.ts, supabase/functions/_shared 복사본)와
 * 관리자 확인 화면 자동 검사(src/lib/admin/publish-check.ts)가 같은 식을 쓴다. 복사본은 node scripts/sync-shared.mjs 로 만든다.
 *
 * 출처: W-HUB 저장소 AI-aca/w-hub main b16ad3a, supabase/functions/api/lib/naesin_calc.ts 61~69줄 maskName.
 *   번호 꼬리 · 공백을 지운 뒤 글자 수로 — 1 · 2자 → 첫 글자 + O(김O), 3자 → 김O현,
 *   4자 이상 → 첫 글자 + O × (글자 수 − 2) + 끝 글자(남궁민수 → 남OO수).
 *   한글만으로 된 이름이 아니면 첫 글자 + O × (글자 수 − 1)(James → JOOOO, Li → LO). 가림 글자는 영문 대문자 O 하나뿐.
 * 판정식: 첫 글자 1개(한글 음절 또는 영문자) + O 1개 이상 + (있으면) 한글 음절 1개, 전체 2~20자.
 *   곧 첫 글자와 끝 글자 말고는 모두 O 여야 한다.
 *   받음: 김O현 · 이O · 김OO · 남OO수 · JOOOO · LO
 *   안 받음: 김민현 · 김o현(소문자) · 김0현(숫자 0) · 김○현(동그라미) · 김 O 현(빈칸) · O민현 · 남궁O수 · 선우O · 김민O
 *   (OOOOOO 처럼 모두 O 인 꼴은 Oliver → OOOOOO 와 구별되지 않아 받는다.)
 * 이 꼴이 아니면 실명일 수 있다고 본다(서버는 422 로 막고, 확인 화면은 공개 단추 앞에서 경고한다).
 */
export const MASKED_NAME_RE = /^[가-힣\p{Script=Latin}]O+[가-힣]?$/u;
export const MASKED_NAME_LENGTH = { min: 2, max: 20 } as const;

export const isMaskedName = (name: string): boolean => {
  const n = name.normalize('NFC');
  return n.length >= MASKED_NAME_LENGTH.min && n.length <= MASKED_NAME_LENGTH.max && MASKED_NAME_RE.test(n);
};

/**
 * 내신 우수자 명단 점수 하한 — 원장님 규칙(2026-12-14) "90점 이상자만". 서버 수신 함수(whub-ingest config.ts HONORS_LIST_LIMITS.scoreMin,
 * 넘으면 400 score_below_min)와 같은 값이다(시험 review-warnings.test.ts 가 맞춘다). 관리자 화면의 명단 요약 · 막힘(publish-check.ts)이 쓴다.
 */
export const ROSTER_SCORE_MIN = 90;

/**
 * 명단 점수 칸 글자가 하한 아래면 그 점수, 아니면 null. 숫자 꼴(90 · 90.0 · 95.5)이 아닌 칸 · 빈 칸은 세지 않는다(null).
 */
export function scoreBelowMin(cell: string): number | null {
  const t = cell.trim();
  if (!/^\d+(?:\.\d+)?$/.test(t)) return null;
  const v = Number(t);
  return v < ROSTER_SCORE_MIN ? v : null;
}

/** 명단 머리 줄에서 점수 칸 자리("점수" 칸). 없으면(옛 3칸 명단 등) -1 — 점수를 세지 않는다 */
export const rosterScoreColumn = (head: readonly string[]): number => head.findIndex((x) => x.trim() === '점수');
