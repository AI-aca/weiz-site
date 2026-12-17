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
 * 이 꼴이 아니면 실명일 수 있다고 본다(서버는 422 로 막고, 관리자 화면은 [확인 요청] · [고쳐서 공개] · [공개]를 막는다 — publish-check.ts roster_name).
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

/** 점수 칸 위 끝(서버 수신 함수 HONORS_LIST_LIMITS.scoreMax 와 같은 값) */
export const ROSTER_SCORE_MAX = 100;
/** 점수 칸 숫자 꼴: 0 이상의 수, 소수는 둘째 자리까지(90 · 90.0 · 95.5 · 89.99 — 서버 수신 함수 score() 와 같은 꼴) */
const SCORE_RE = /^\d+(?:\.\d{1,2})?$/;

/**
 * 점수 칸("점수" 머리 칸이 있는 명단)의 글자가 0~100 숫자 꼴이 아니면 true — 빈 칸 · "90점" · "85점" · "구십" · "-" · 100 초과 · 소수 셋째 자리.
 * 서버 수신 함수는 같은 값을 400 bad_score 로 막는다. 점수 칸이 없는 옛 3칸 명단은 부르는 쪽이 건너뛴다(rosterScoreColumn -1).
 */
export function scoreNotNumber(cell: string): boolean {
  const t = cell.trim();
  return !SCORE_RE.test(t) || Number(t) > ROSTER_SCORE_MAX;
}

/** 명단 점수 칸 글자가 0~100 숫자 꼴이고 하한 아래면 그 점수, 아니면 null(숫자 꼴이 아닌 칸은 scoreNotNumber 가 따로 본다) */
export function scoreBelowMin(cell: string): number | null {
  if (scoreNotNumber(cell)) return null;
  const v = Number(cell.trim());
  return v < ROSTER_SCORE_MIN ? v : null;
}

/** 명단 머리 줄에서 점수 칸 자리("점수" 칸). 없으면(옛 3칸 명단 등) -1 — 점수를 세지 않는다 */
export const rosterScoreColumn = (head: readonly string[]): number => head.findIndex((x) => x.trim() === '점수');
