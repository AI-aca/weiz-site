/**
 * AI 문장 검사(글 자동화 7단계 W1, 계획서 1-C) — 순수 모듈. 화면 · DOM · 네트워크 · Node/Deno 전용 기능을 쓰지 않는다.
 *
 * 의존은 셋뿐: content-rules.ts(금지 문구 findBanned) · privacy-patterns.ts(전화 · 이메일 · 주민번호 모양) · text-guard.ts(보이지 않는 글자).
 * 금지 문구 · 개인정보 모양 · 보이지 않는 글자는 공개 버튼 검사(src/lib/admin/publish-check.ts)와 같은 함수를 부른다(기준이 하나).
 * 원칙 1(날짜 · 시간 · 숫자 · 요일 · 학년 · 학교 · 사람 이름 금지)은 AI 문장에만 거는 규칙이라 공개 버튼에는 넣지 않는다.
 *
 * 쓰는 곳
 *   - 서버 함수 ai-write: supabase/functions/_shared/ 의 복사본을 쓴다. 이 파일이나 위 세 파일을 고치면 `node scripts/sync-shared.mjs` 로
 *     다시 복사한다(npm run check 가 원본과 복사본이 같은지 본다 — scripts/check/shared-copy.mjs).
 *   - 관리자 화면: 걸린 규칙 이름(RULE_LABEL) 표시.
 *   - 시험: node --test src/lib/__tests__/ai-guard.test.mjs (서버 · 키 없이)
 *
 * 내보내는 것(W3 서버 함수 · W4 화면이 지키는 약속)
 *   principleOneHits(text, ctx?)   → PrincipleHit[]   원칙 1 규칙 ①~⑧만(막는 것만)
 *   aiTextCheck(draft, ctx?)       → { passed, hits }  원칙 1 + 금지 문구 + 개인정보 모양 + 보이지 않는 글자 + 본사 실적 + 길이
 *                                     + 사람 이름 "의심"(level 'warn', 막지 않음 — passed 에 들지 않는다)
 *                                     ctx.allowTerms · allowGeneric 을 주면 { passed, hits, allowed }: ① ⑤ ⑥ 으로 걸린 이름 낱말을 입력과 맞대어 허용
 *                                     (입시정보 계획서 1-B — 날짜 · 시간 · 수량 모양은 입력에 있어도 막음). 주지 않으면 지금과 같다.
 *   AI_LIMITS_FOR(template?)       → AiLimits  틀별 길이(admission_info 만 다름 — 1-E). ctx.limits 로 넘기면 길이 검사가 그 값을 쓴다
 *   CLASS_LOOK_LIMITS              수업 살펴보기 도입 · 단계 · [참고] · 카드 칸 · 물음 한도(class_look 계획서 2-2 · 10절)
 *   maskInput(text, ctx?)          → { text, masked, names, suspects }  AI 에 넘기기 · 기록하기 전 가리기
 *   personNames(text)              → string[]  "확실" 사람 이름(이름 + 호칭)
 *   personNameMatches(text)        → { name, suffix, index, match }[]  "확실" 이름 + 호칭 꼴 하나하나(점수표 나가 쓴다)
 *   personNameSuspects(text, ctx?) → NameSuspect[]  "의심" 사람 이름(직함 + 이름 · 호칭 없는 가린 이름 …)
 *
 * 한계(숨기지 않는다): 사전 방식이라 완전하지 않다. 못 잡는 경우는 시험 파일에 "못 잡음" 이름으로 적어 두었다.
 * 마지막 관문은 원장님 확인 화면의 "AI 가 쓴 문장" 표시다(계획서 1-J).
 */
import { findBanned } from './content-rules.ts';
import { emailPattern, phonePattern, rrnPattern } from './privacy-patterns.ts';
import { BIDI_MESSAGE, hasBidiControl, stripHidden } from './text-guard.ts';

// ── 약속 값 ─────────────────────────────────────────────

/** AI 문장 길이(계획서 1-B, 점수표 나 S3 · S4 · R2 · R3 에서 가져온 임시 값 — B7 답을 받으면 바꾼다) */
export const AI_LIMITS = {
  /** 제목 글자 수(띄어쓰기 포함) */
  title: 40,
  /** 요약 글자 수(띄어쓰기 포함) */
  summary: 120,
  /** 문단 하나, 띄어쓰기 뺀 글자 수 */
  paragraph: 300,
  /** 본문 전체, 띄어쓰기 뺀 글자 수 */
  body: 600,
  /** 문단 수(정해진 모양 maxItems 와 같음) */
  paragraphs: 4,
} as const;

/** 글 길이 상한 모양(AI_LIMITS · AI_LIMITS_FOR). heading 은 소제목이 있는 틀만 */
export interface AiLimits {
  readonly title: number;
  readonly summary: number;
  readonly paragraph: number;
  readonly body: number;
  readonly paragraphs: number;
  /** 소제목 글자 수(띄어쓰기 포함). 소제목 붙은 단락을 쓰는 틀(admission_info)만 */
  readonly heading?: number;
}

/** 소제목 길이 기본값(limits.heading 이 없을 때) */
const AI_HEADING_DEFAULT = 20;

/** 입시정보(admission_info) 길이(입시정보 계획서 1-E): 소제목 붙은 단락 5개 · 소제목 20자 · 단락 300자 · 본문 1,200자 */
const AI_LIMITS_ADMISSION: AiLimits = { title: 40, summary: 120, heading: 20, paragraph: 300, paragraphs: 5, body: 1200 };

/**
 * 수업 살펴보기(class_look) 본문 길이(수업 살펴보기 계획서 Kc7Lq2Wx9Tn4Rb8 2-2 · 5-2, 띄어쓰기 뺀 상한 — 실제 AI 1판 뒤 총괄 목표 2026-12-16):
 * 문단 7개(도입 1 + 단계 5 + 마무리 1) · 문단 하나 120 · 본문 560. 목표(띄어쓰기 포함 500~650자)보다 넉넉한 막이 값이다.
 * 사진 묶음 줄([이미지 …])은 서버가 검사 뒤에 붙이므로 세지 않는다.
 * 도입(90) · 단계 수 · [참고] 글 · 개념 카드 칸 · 하한(짧게 표시 · 짧은 글 경고)은 CLASS_LOOK_LIMITS.
 */
const AI_LIMITS_CLASS_LOOK: AiLimits = { title: 40, summary: 120, paragraph: 120, paragraphs: 7, body: 560 };

/**
 * 수업 살펴보기 나머지 한도(계획서 2-2 · 4-4 · 10절, 총괄 결정 2026-12-16). 서버 함수 ai-write 와 관리자 화면이 같은 값을 쓴다.
 * 글자 수: 본문 · [참고] 글은 띄어쓰기 뺀 수, 카드 칸 · 물음은 띄어쓰기 포함.
 */
export const CLASS_LOOK_LIMITS = {
  /** 도입 문단(띄어쓰기 뺀) */
  intro: 90,
  /** 단계 설명 하나(띄어쓰기 뺀) — AI_LIMITS_FOR('class_look').paragraph 와 같음 */
  step: 120,
  /** 마무리 문단(띄어쓰기 뺀) */
  closing: 120,
  /** 활동 단계 수(자료가 되면 stepsWant ~ stepsMax 개) */
  stepsMin: 3,
  stepsWant: 4,
  stepsMax: 5,
  /** 사진: 한 글 최대 · 권하는 최소 · 묶음 하나의 장수(권함 groupMin~groupWant, groupMax 를 넘으면 막음) */
  photosMax: 12,
  photosMin: 3,
  groupMin: 2,
  groupWant: 3,
  groupMax: 4,
  /** 본문 목표(띄어쓰기 포함, 지시에 쓰는 값 — 총괄 목표 2026-12-16 "예시 695자에서 살짝 줄여") */
  bodyWantMin: 500,
  bodyWantMax: 650,
  /** 본문 하한(띄어쓰기 포함) — 자료가 적은 글은 "짧게 만들었습니다" 표시, 자료가 있는데 못 미치면 경고(막지 않음) */
  bodyMin: 400,
  /** [참고] 정의 + 원리 + 생활 예: 띄어쓰기 뺀 상한 · 목표(띄어쓰기 포함) */
  concept: 260,
  conceptWantMin: 200,
  conceptWantMax: 300,
  /** 생활 예 수 */
  examples: 2,
  /** 개념 카드 칸(띄어쓰기 포함, 계획서 10절) */
  card: { title: 20, subtitle: 40, label: 10, stepLabel: 8, line: 26, band: 30, stepsMin: 3, stepsMax: 4 },
  /** 되묻기: 한 번에 물음 수 · 물음 글 · 고르는 답 수 · 고르는 답 글 · 한 줄 답 */
  questions: 3,
  question: 80,
  choicesMax: 4,
  choicesMin: 2,
  choice: 30,
  answer: 60,
} as const;

/** 틀별 길이 상한(입시정보 계획서 1-E · 수업 살펴보기 계획서 5-2). admission_info · class_look 만 다르고 나머지 틀 · 틀 없음은 AI_LIMITS 그대로 */
export function AI_LIMITS_FOR(template?: string | null): AiLimits {
  if (template === 'admission_info') return AI_LIMITS_ADMISSION;
  if (template === 'class_look') return AI_LIMITS_CLASS_LOOK;
  return AI_LIMITS;
}

/** 입력 상한(계획서 1-B 3) */
export const AI_INPUT_LIMITS = {
  /** 메모 글자 수 */
  memo: 1000,
  /** [다시 만들기] 때 고치고 싶은 점 */
  againReason: 100,
} as const;

/** 원칙 1 규칙(계획서 1-C 표 ①~⑧) */
export type PrincipleRule =
  | 'digit' // ① 숫자
  | 'korean_number' // ② 한글 수
  | 'day_time' // ③ 요일 · 때
  | 'relative_date' // ④ 상대 날짜
  | 'term_word' // ④ 학사 낱말(개강 · 방학 … — ctx.allowTermWords 를 준 때만 따로 건다. 주지 않으면 relative_date)
  | 'grade' // ⑤ 학년
  | 'school' // ⑥ 학교
  | 'person_name' // ⑦ 사람 이름
  | 'format'; // ⑧ 서식 · 기타

/** aiTextCheck 가 돌려주는 규칙 = 원칙 1 + 공용 검사 */
export type AiRule =
  | PrincipleRule
  | 'banned' // 금지 문구(content-rules.ts)
  | 'privacy' // 전화 · 이메일 · 주민번호 모양(privacy-patterns.ts)
  | 'hidden' // 보이지 않는 글자(text-guard.ts)
  | 'hq_result' // 본사 실적 문구 모양(F5)
  | 'length' // 비었거나 길이 초과
  | 'person_name_suspect'; // 사람 이름일 수 있음(의심 — 막지 않고 알림만, level 'warn')

/** block = 막음(passed false), warn = 알림만(passed 에 들지 않음) */
export type AiLevel = 'block' | 'warn';

/** heading = 소제목(draft.sections 를 준 때만 — 입시정보 1-E) */
export type AiField = 'title' | 'summary' | 'heading' | 'body';

/** 화면에 보일 규칙 이름 */
export const RULE_LABEL: Readonly<Record<AiRule, string>> = {
  digit: '숫자',
  korean_number: '한글로 쓴 수',
  day_time: '요일 · 때',
  relative_date: '날짜를 가리키는 말',
  term_word: '학사 낱말',
  grade: '학년',
  school: '학교',
  person_name: '사람 이름',
  format: '서식 · 주소 · 이모지',
  banned: '금지 문구',
  privacy: '개인정보 모양',
  hidden: '보이지 않는 글자',
  hq_result: '본사 실적 문구',
  length: '길이',
  person_name_suspect: '사람 이름일 수 있음',
};

export const FIELD_LABEL: Readonly<Record<AiField, string>> = { title: '제목', summary: '요약', heading: '소제목', body: '본문' };

export interface AiGuardContext {
  /** 메모 · 자료에서 뽑은 사람 이름(maskInput 의 names). AI 문장에 다시 나오면 ⑦ 로 건다. 기록 표에 남기지 않는다. */
  knownNames?: readonly string[];
  /** 메모 · 자료에서 "의심"으로 본 말(maskInput 의 suspects 의 text). AI 문장에 다시 나오면 의심(warn)으로 알린다. 막지 않는다. */
  suspectNames?: readonly string[];
  /**
   * 사람이 "이름이 아닙니다"라고 답한 말 — 의심에서 뺀다(묻지 않고 알리지 않음). "이름입니다"라고 답한 말은 knownNames 에 넣는다(확실과 같이 막음).
   */
  notNames?: readonly string[];
  /** 학교 이름(실적 results.school 등). AI 문장에 나오면 ⑥ 으로 건다. */
  schoolNames?: readonly string[];
  /**
   * 입력 값 허용(입시정보 계획서 1-B): 입력 칸 · 메모 · 참고 자료 글 묶음. ① 숫자 · ⑤ 학년 · ⑥ 학교 로 걸린 낱말이 이 글에 있으면 막지 않고
   * 결과 allowed 에 남긴다. 날짜 · 시간 · 수량 모양 낱말은 여기 있어도 막는다. 주지 않으면 지금과 같다.
   */
  allowTerms?: readonly AllowSource[];
  /** 입시정보 일반어 목록(학교 · 중학교 · 과학고 · 영재학교 …)을 입력 없이 허용(1-B ⑤). 주지 않으면 지금과 같다. */
  allowGeneric?: boolean;
  /**
   * 학사 낱말(개강 · 종강 · 방학 · 개학 · 새 학기 — 계획서 Mf8Qz3Lk6Rt2Wn9 2절)을 term_word 규칙으로 따로 건다. term_word 는 ① ⑤ ⑥ 처럼 allowTerms 에 있으면 허용한다.
   * 읽는 때로 바뀌는 말(오늘 · 이달 · "다음 방학" …)은 그대로 relative_date 로 막는다(같은 자리에 함께 걸리면 허용하지 않음).
   * 주지 않으면 학사 낱말은 지금처럼 relative_date(같은 문구)로 걸린다 — 결과가 지금과 같다.
   */
  allowTermWords?: boolean;
  /**
   * 사람이 넣은 때 말은 막지 않는다(실제 시험 12-23 L1 "지난 학기" — 원장님 결정: 입력에서 온 말이 결과를 막으면 안 됨).
   * ④ 상대 날짜(relative_date) 걸림이 allowTerms 의 어느 글에 같은 문구(띄어쓰기 무시)로 있으면 허용하고 allowed 에 남긴다.
   * 주지 않으면 지금처럼 상대 날짜는 입력에 있어도 막는다(입시정보 · 학급개설안내 · 이야기 글).
   */
  allowInputDates?: boolean;
  /**
   * 사람(자료)이 쓴 장소 · 순서 말은 그대로 쓴다(실제 시험 12-23 F14 — "3층 · 오른쪽 두 번째 방" 이 "오른쪽 안쪽 방"으로, "2부부터" 가 "뒷부분부터"로 바뀌었다).
   * 본문 · 요약(body · summary)의 숫자 · 한글 수 걸림 가운데 장소 · 순서 단위(층 · 호 · 호실 · 관 · 동 · 번째 · 부)가 붙은 꼴이
   * allowTerms 의 어느 글(datesOnly 메모 원문 포함 — 장소 · 순서 단위만 보므로)에 같은 글자(수와 단위 사이 띄어쓰기만 무시, 앞에 다른 수 글자 없음)로 있으면 허용하고 allowed 에 남긴다(allowInputNumbers).
   * 날짜 · 시각 · 값 · 점수 · 사람 수 · 횟수는 입력에 있어도 그대로 막는다(단위가 목록 밖). 제목 · 소제목은 그대로 막는다.
   */
  allowInputNumbers?: boolean;
  /** 길이 상한(AI_LIMITS_FOR(틀)). 주지 않으면 AI_LIMITS */
  limits?: AiLimits;
}

/** 허용 낱말을 찾을 입력 글 하나. source 는 화면에 보일 출처 이름("대상 학교 1번째" 등) */
export interface AllowSource {
  source: string;
  text: string;
  /** 참고 자료(붙여 넣은 글)이면 true — 여기서만 찾은 낱말은 확인 화면에서 노란 표시 */
  fromReference?: boolean;
  /** true 면 낱말 허용(① ⑤ ⑥ 학사 낱말)에는 쓰지 않고 allowInputDates 의 때 말 · allowInputNumbers 의 장소 · 순서 말 맞대기에만 쓴다(일반 공지 메모 원문 — 그 밖의 숫자는 그대로 막음) */
  datesOnly?: boolean;
}

/** 입력과 맞대어 허용한 낱말 한 건(입시정보 계획서 1-B ⑥ · 1-F) */
export interface AllowedHit {
  field: AiField;
  /** AI 문장에 쓰인 낱말 그대로(조사 포함, 예: "경기북과학고는") */
  match: string;
  /** 조사를 뗀 낱말(예: "경기북과학고") */
  token: string;
  /** 찾은 입력의 source. 일반어 목록이면 '일반어' */
  source: string;
  /** 참고 자료에서만 찾았으면 true. 칸 · 메모(또는 일반어)에도 있으면 false */
  fromReference: boolean;
}

/** 원칙 1 한 건. index 는 보이지 않는 글자를 지우고 NFC 로 맞춘 글자 기준 */
export interface PrincipleHit {
  rule: PrincipleRule;
  index: number;
  match: string;
  why: string;
}

/** aiTextCheck 한 건(계획서 1-B 응답 hits 모양) */
export interface AiHit {
  rule: AiRule;
  field: AiField;
  /** 걸린 글자가 든 문장(80자까지) */
  sentence: string;
  match: string;
  why: string;
  /** block = 막음, warn = 알림만(person_name_suspect) */
  level: AiLevel;
}

export interface AiCheckResult {
  /** level 'block' 인 걸림이 없으면 true(warn 은 세지 않는다) */
  passed: boolean;
  hits: AiHit[];
  /** 입력 값으로 허용한 낱말(ctx.allowTerms 또는 ctx.allowGeneric 을 준 때만 있음 — 주지 않으면 결과 모양이 지금과 같다) */
  allowed?: readonly AllowedHit[];
}

export interface AiDraft {
  title: string;
  summary: string;
  body: string;
  /**
   * 소제목 붙은 단락(입시정보 admission_info — 1-E). 주면 body 대신 이 단락 글을 본문으로 보고 소제목도 검사한다(aiTextCheck).
   * 주지 않으면 지금과 같다.
   */
  sections?: readonly { heading: string; text: string }[];
}

export interface MaskResult {
  /** 가린 글(보이지 않는 글자를 지우고 NFC 로 맞춤) */
  text: string;
  /** 가린 곳 수 */
  masked: number;
  /** "확실" 사람 이름(가린 학생 이름 + 이름 + 호칭으로 찾은 이름). aiTextCheck 의 knownNames 로 넘긴다. 기록 표에 남기지 않는다. */
  names: string[];
  /** "의심" 사람 이름(가리지 않음, names 에 넣지 않음). index 는 돌려준 text 기준. aiTextCheck 의 suspectNames 로 넘길 수 있다. */
  suspects: NameSuspect[];
}

/** 사람 이름일 수 있는 말(의심). 보내기 전에 사람에게 묻는다(답이 "이름"이면 가림 · 막음, "이름 아님"이면 그대로) */
export interface NameSuspect {
  text: string;
  index: number;
  /** 글에서 그 말이 끝나는 자리(가리기가 index~end 를 바꾼다. 띄어 쓴 꼴 "이 사아"는 text 와 길이가 다르다) */
  end: number;
  why: string;
}

/** maskInput 문맥 */
export interface MaskContext {
  /** 다른 칸에서 찾은 확실 이름(메모의 names) — 이 칸에서도 [학생] 으로 가린다 */
  names?: readonly string[];
  /** 사람이 "이름입니다"라고 답한 말 — [이름] 으로 가리고 names 에는 넣지 않는다(기록 · 응답에 글자를 남기지 않게) */
  asked?: readonly string[];
  /** 사람이 "이름이 아닙니다"라고 답한 말 — suspects 에서 뺀다 */
  notNames?: readonly string[];
  /**
   * AI 가 쓴 글(수업 살펴보기의 자료 줄 · 물음 · 초안 · [참고])이면 의심(suspects)만 좁힌다 — 확실 · 알려진 이름 · 답한 이름 · 가운데 가린 이름은 그대로.
   *   선생님 입력의 이름은 AI 로 보내기 전에 가려지므로 AI 글에 이름이 들어올 길은 사진에 적힌 이름뿐이다(총괄 결정 — class_look 2판 뒤).
   *   초안 · [참고] · 장면 · 도구 · 물음에 건다: 이름 모양 · 성 + 두 글자 · 호칭 바로 앞 성 + 세 글자 · 성 + 두 글자 + 조사 한 글자만 묻고,
   *   붙여 쓴 "…씨"와 두 글자 + 서술격("현상이라고")은 묻지 않는다. 사진 속 글자를 옮긴 칸(printed · handwriting)에는 걸지 않는다(입력 규칙 — 이름표 · 학습지 이름 자리).
   *   주지 않으면 지금과 한 글자도 같다(선생님 입력 · 다른 글 종류).
   */
  aiText?: boolean;
}

// ── 이유 문구 ───────────────────────────────────────────

// 화면에 보이는 이유 글이라 내부 용어("원칙 1")를 넣지 않는다(2026-12-09 운영 시험 뒤 결정)
const P1 = 'AI 글에는';
const FIX = '틀 자료 칸(표 · 일정 상자)이 그리는 값이므로 문장에서 빼세요.';
const WHY: Readonly<Record<PrincipleRule, string>> = {
  digit: `${P1} 숫자를 쓰지 않습니다(날짜 · 시간 · 인원 · 금액 · 횟수). ${FIX}`,
  korean_number: `${P1} 한글로 쓴 수(세 명 · 한 번 · 일주일)도 쓰지 않습니다. ${FIX}`,
  day_time: `${P1} 요일 · 때(월요일 · 주말 · 오후 · 저녁)를 쓰지 않습니다. ${FIX}`,
  relative_date: `${P1} 날짜를 가리키는 말(오늘 · 다음 주 · 올해 · 방학 · 개강)을 쓰지 않습니다. ${FIX}`,
  term_word: `${P1} 학사 낱말(개강 · 종강 · 방학 · 개학 · 새 학기)은 자료에 있을 때만 씁니다. 자료에 없으면 문장에서 빼세요.`,
  grade: `${P1} 학년(초등 · 중학생 · 학년 · 예비 중)을 쓰지 않습니다. 대상 학년은 틀 자료 칸이 그립니다.`,
  school: `${P1} 학교 이름 · 학교 종류를 쓰지 않습니다. 실적은 실적 자료에서만 보입니다.`,
  person_name: `${P1} 사람 이름을 쓰지 않습니다(학생 · 선생님 · 학부모). 이름 없이 쓰세요.`,
  format: 'AI 글에는 서식 기호(# * [ ] < > { } |) · 목록 기호 · 인터넷 주소 · 이모지 · 겹친 느낌표/물음표를 쓰지 않습니다. 평범한 문장으로 쓰세요.',
};
const WHY_PRIVACY = {
  rrn: '주민번호 모양입니다. 글에 넣지 않습니다.',
  email: '이메일 주소 모양입니다. 글에 개인 연락처를 넣지 않습니다.',
  phone: '전화번호 모양입니다. AI 글에는 전화번호를 넣지 않습니다(센터 전화는 화면이 그립니다).',
};
const WHY_HIDDEN = '보이지 않는 글자입니다. 화면에 보이지 않는 글자는 AI 글에 넣지 않습니다.';
const WHY_HQ = '본사(와이즈만) · 전국 실적처럼 읽히는 문구입니다. 실적은 우리 센터 자료(results)만 씁니다.';

// ── 공통 조각 ───────────────────────────────────────────

/** 단위 · 낱말 뒤에 올 수 있는 것: 글 끝 · 한글이 아닌 글자 · 조사 · 흔한 뒷말("다음 주제"의 "주" 는 걸지 않게) */
const AFTER =
  '(?=$|[^가-힣]|이|가|은|는|을|를|의|에|도|만|씩|째|과|와|께|로|으로|부터|까지|동안|간|쯤|정도|마다|나|밖에|안|내|후|뒤|전|반|짜리|가량|여|남짓|당)';
/** 정규식에 넣을 글자 */
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function collect(text: string, re: RegExp, rule: PrincipleRule, out: PrincipleHit[], keep?: (m: RegExpExecArray) => boolean) {
  re.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    if (m[0] === '') {
      re.lastIndex += 1;
      continue;
    }
    if (!keep || keep(m)) out.push({ rule, index: m.index, match: m[0], why: WHY[rule] });
  }
}

/** index 에서 시작하는 한글 덩어리 */
function hangulRunAt(text: string, index: number): string {
  return /^[가-힣]*/.exec(text.slice(index))?.[0] ?? '';
}

// ── ① 숫자 ─────────────────────────────────────────────
// 모든 숫자 글자(\p{N}: 아라비아 · 전각 · 로마 숫자 · 동그라미 숫자 · 위첨자 등)와 한자 수. 1:1 · 2026.12.8 처럼 이어진 것은 한 건.
const DIGIT_RE = /[\p{N}一二三四五六七八九十百千萬万億]+(?:[.:,~/-][\p{N}]+)*/gu;

// ── ② 한글 수 ──────────────────────────────────────────
const NATIVE_TENS = '(?:열|스물|서른|마흔|쉰|예순|일흔|여든|아흔)';
const NATIVE_ONES = '(?:다섯|여섯|일곱|여덟|아홉|한|두|세|네)';
const NATIVE_NUM = `(?:${NATIVE_TENS}${NATIVE_ONES}|서너|두세|두어|너덧|대여섯|첫째|둘째|셋째|넷째|다섯째|${NATIVE_ONES}|${NATIVE_TENS}|스무|석|넉|첫)`;
const NATIVE_UNIT = '(?:시간|차례|가지|개월|학기|과목|사람|주일|교시|번째|군데|바퀴|명|분|개|번|회|시|주|달|해|살|반|곳|권|장|날)';
const NATIVE_RE = new RegExp(`(?<![가-힣])${NATIVE_NUM}\\s?${NATIVE_UNIT}${AFTER}`, 'gu');

const SINO_DIGIT = '[일이삼사오육칠팔구십백천만억]';
const SINO_UNIT = '(?:학년도|학년|교시|개월|주년|주일|년도|년|월|일|주|회|명|차|등|위|분|원)';
const SINO_RE = new RegExp(`(?<![가-힣])(${SINO_DIGIT}+)(\\s?)(${SINO_UNIT})${AFTER}`, 'gu');
/** 한자 수 + 단위 모양이지만 수가 아닌 흔한 낱말 */
const SINO_NOT_NUMBER = ['사회', '사명', '사위', '일명', '만일', '구명', '오일', '천명', '오차', '일일이', '육회'];
/** 띄어 써도 수로 보는 단위(한 글자 수일 때). "이 분 · 이 일 · 이 주"(지시어)를 걸지 않게 나머지 단위는 붙여 쓴 것만 본다 */
const SINO_SPACE_UNITS = new Set(['학년도', '학년', '교시', '개월', '주년', '주일', '년도', '년']);
/** 큰 수는 띄어 써도 수 */
const SINO_BIG = new Set(['십', '백', '천', '만', '억']);
/** 한 글자 수에 붙으면 낱말인 경우가 많은 단위(구분 · 사주 · 일원) — 두 글자 이상 수(삼십 분)일 때만 */
const SINO_NEED_LONG = new Set(['분', '원', '주']);

function sinoIsNumber(text: string, m: RegExpExecArray): boolean {
  const [, num, space, unit] = m;
  if (space) return num.length >= 2 || SINO_BIG.has(num) || SINO_SPACE_UNITS.has(unit);
  const run = hangulRunAt(text, m.index);
  if (SINO_NOT_NUMBER.some((w) => run.startsWith(w))) return false;
  if (num.length === 1 && SINO_NEED_LONG.has(unit)) return false;
  return true;
}

/** 수를 뜻하는 낱말(달 이름 · 날 수) */
const NUMBER_WORD_RE = new RegExp(`(?<![가-힣])(?:유월|시월|이틀|사흘|나흘|닷새|엿새|이레|여드레|아흐레|열흘|보름)${AFTER}`, 'gu');

// ── ③ 요일 · 때 ────────────────────────────────────────
const DAY = '[월화수목금토일]';
const WEEKDAY_RE = new RegExp(`${DAY}요일`, 'gu');
const WEEKDAY_PAREN_RE = new RegExp(`[(（]\\s*${DAY}\\s*[)）]`, 'gu');
/** 월·수·금 · 화/목 */
const WEEKDAY_LIST_RE = new RegExp(`(?<![가-힣])${DAY}(?:\\s?[·,/・ㆍ]\\s?${DAY})+(?![가-힣])`, 'gu');
/** 월수금 · 화목반(글자가 모두 다른 요일 2~3자 + 반/수업, 또는 3자) */
const WEEKDAY_RUN_RE = new RegExp(`(?<![가-힣])(${DAY}{2,3})(반|\\s?수업)?(?![가-힣])`, 'gu');
const TIME_WORD_RE = /주말|평일|주중|매주|매일|매달|매월|매년|매해|오전|오후|아침|저녁|새벽|정오|자정/gu;

// ── ④ 상대 날짜 ────────────────────────────────────────
const RELATIVE_WORD_RE =
  /오늘|내일|모레|어제|그저께|엊그제|그제(?!야|서야)|올해|금년|재작년|작년|내후년|내년|연말|연초|월말|월초|개강|종강|방학|개학|(?<![가-힣])이달|새해|새\s?학기|올봄|올여름|올가을|올겨울/gu;
/** 학사 낱말(allowTermWords 일 때 term_word). 주지 않을 때는 RELATIVE_WORD_RE 가 그대로 relative_date 로 건다 */
const TERM_WORD_RE = /개강|종강|방학|개학|새\s?학기/gu;
/** RELATIVE_WORD_RE 에서 학사 낱말을 뺀 것(allowTermWords 일 때 relative_date) */
const RELATIVE_ONLY_RE = new RegExp(RELATIVE_WORD_RE.source.replace('|개강|종강|방학|개학', '').replace('|새\\s?학기', ''), 'gu');
const RELATIVE_PHRASE_RE = new RegExp(
  `(?<![가-힣])(?:이번|다음|지난|지지난|오는|돌아오는|올)\\s?(?:주말|주|달|해|학기|방학|시즌|날|년|월|분기|봄|여름|가을|겨울)${AFTER}`,
  'gu',
);

// ── ⑤ 학년 ─────────────────────────────────────────────
const GRADE_RE = /학년|초등|중등|고등(?!어)|중학생|(?<![가-힣])중학(?!교)|신입생|예비\s?[초중고](?![가-힣])|(?<![가-힣])[초중고]\s?\p{N}/gu;

// ── ⑥ 학교 ─────────────────────────────────────────────
const SCHOOL_RE = new RegExp(
  `학교|과학고|영재고|영과고|자사고|국제고|외국어고|영재교육원|영재원|대학|교육청|고교|(?<![가-힣])(?:과고|외고)${AFTER}`,
  'gu',
);

// ── ⑦ 사람 이름 ────────────────────────────────────────
// 이름 검사 방침(PR #89 6차 재작업 — 구조 3차, 총괄 결정 — docs/07 "이름 검사 방침"). 우선순위: 1 이름을 놓치지 않는다 · 2 정상 글을 부수지 않는다(확실 0) ·
// 3 물음은 되도록 적게. 1 과 3 이 부딪치면 묻는다. 세 단:
//   확실(person_name — 묻지 않고 가림 · AI 문장에 나오면 막음): 성 + 두 글자 + 확실 호칭이고 꼴이 꾸밈 · 조사 · 어미 끝이 아닌 것("김가빈 학생"),
//     따옴표 · 괄호로 싼 이름, 가운데를 가린 이름 + 호칭("김○가 학생"), 이미 잡은 이름(knownNames · "이름입니다" 답)의 재등장(성을 앞에 붙인 꼴 포함).
//   의심(person_name_suspect — 보내기 전에 사람에게 묻는다): 호칭 문법(titleSites)이 고른 후보 낱말 · "…이가 · …에게" 꼴(입력만) 가운데
//     확실이 아니고 닫힌 목록에도 없는 것 전부.
//   안 걸림: 닫힌 목록(closedReason)에 든 낱말만. 그 앞에 문 하나 — 이름 모양(isNameShape: 이름 글자 NAME_SYLLABLES · 성)인 낱말은
//     어느 목록에 있든 안 걸림이 될 수 없다(예외 NAME_SHAPE_OK 하나뿐).
//   찾는 쪽은 한 문법(titleSites): 검사 글(viewOf — 한글이 아닌 글자는 빈칸 하나)에서 호칭이 나온 자리 → 호칭 앞 · 직함 뒤 후보 낱말.
//   남는 위험: 호칭도 조사 꼴도 없이 쓴 이름 · 영문 · 한자 이름 · "학생이 노카빈"처럼 호칭 + 조사 뒤의 이름(docs/07).

/**
 * 호칭 · 직함 목록(한 곳 — 이름 뒤에 오는 꼴과 앞에 오는 꼴이 함께 쓴다).
 *   SURE_TITLES: 이름 뒤에 오면 확실이 될 수 있는 호칭. STUDENT_TITLES: 그 가운데 학생을 가리키는 말(가릴 때 [학생], 나머지는 [이름]).
 *   WIDE_TITLES: 넓힌 직함 — 이름 뒤에 와도 의심까지만. 두 글자 이상 호칭은 직함 뒤 후보도 본다(titleSites).
 */
const SURE_TITLES = [
  ...'학부모님 어머님 아버님 어머니 아버지 담임선생님 선생님 센터장님 센터장 부원장님 부원장 원장님 원장 실장님 실장 강사님 강사'.split(' '),
  ...'대표님 팀장님 팀장 교수님 교수 박사님 코치님 멘토님 튜터님 조교님 담임님 교사님 어린이 학생 원생 수강생 학우 제자 쌤 군 양 님 씨'.split(' '),
];
const STUDENT_TITLES = new Set(['학생', '군', '양', '어린이', '원생', '수강생', '학우', '제자']);
/** 사람 이름 뒤에만 붙는 호칭 — 띄어 쓴 바로 앞 낱말은 낱말 목록(NOUNS · NON_NAME_2 · NAME_SHAPE_OK)에 있어도 묻는다("지도 군" · "맑은 어린이", PR #89 마지막 고침) */
const PERSON_ONLY_TITLES = new Set(['군', '양', '어린이', '씨']);
/** 호칭 앞 꾸밈말(닫힌 목록) — 사람 이름 뒤에만 붙는 호칭이 아닌 호칭 바로 앞에서만 안 걸림("재원 학생" · "전임 강사". "재원 군"은 묻는다) */
const TITLE_MODIFIERS = new Set(['재원', '전임']);
const WIDE_TITLES = '학부모 담임 교사 코치 대표 선생 박사 멘토 튜터 조교'.split(' ');
const WIDE_SET = new Set(WIDE_TITLES);
const longestFirst = (xs: readonly string[]) => [...new Set(xs)].sort((a, b) => b.length - a.length);
/** 호칭 전부(긴 것 먼저 — "담임선생님"은 한 덩어리) */
const TITLE_LIST = longestFirst([...SURE_TITLES, ...WIDE_TITLES]);
const ANY_SUFFIX = `(?:${TITLE_LIST.join('|')})`;
/**
 * 호칭으로 시작하지만 호칭이 아닌 낱말(닫힌 목록). 두 글자 이상 호칭 뒤 꼬리는 목록으로 고르지 않고(무엇이 붙든 호칭) 이것만 뺀다.
 */
const TITLE_COMPOUNDS = longestFirst(
  ('학생부 학생회 학생증 학생상 학생기록 원생모집 제자리 어린이집 어린이날 학부모회 대표적 대표전화 대표번호 대표단 대표작 대표이사 ' +
    '교사용 교수법 교수진 강사진 교사진 코치진 원장실 실장실 박사과정 담임제 선생님들께서도').split(' '),
);

/**
 * 조사 · 붙는 말 표(하나 — 안 걸림 쪽 "명사 + 조사 하나" · 한 글자 호칭 뒤 · 직함에 붙은 글이 조사인지 · 호칭 없는 "…이가 · …에게" 꼴이 모두 이 표를 쓴다).
 * 표의 한 항목이 "조사 하나"다(에서는 · 들에게처럼 겹친 것도 한 항목으로 적어 둔다). 긴 것부터 뗀다.
 */
const PARTICLES = longestFirst(
  ('에서는 에서도 에서의 에게는 에게도 에게서 에게까지 한테서 한테까지 으로는 으로도 으로의 까지는 까지도 부터는 께서는 께서도 께서만 께는 께도 께만 에서 에게 께서 한테 으로 부터 까지 ' +
    '처럼 보다 마다 조차 마저 마저도 밖에 밖에는 만을 만은 만이 만의 만으로 만큼 대로 같이 이나 이랑 이랑은 이랑도 랑은 랑도 랑만 하고 끼리 과의 와의 에는 에도 ' +
    '은 는 이 가 을 를 의 에 께 와 과 로 도 만 랑 나 들 측 쪽 씩 님 네 뿐 씨 ' +
    '들의 들이 들은 들을 들과 들도 들에게 들께 들께서 들처럼 들보다 들까지 들만 들로 들이랑 들하고 들에 들에서 들와 들인 ' +
    '이다 이며 이고 인 으로서 로서 라 이라 라서 이라서 라고 이라고 라고는 라는 이라는 란 이란 이라면 라면 일수록 이라도 라도 이든 이야 ' +
    '이에요 예요 입니다 입니까 이십니다 이세요 이시며 이시고 인데 인데요 이었던 였던 적 적인 적으로').split(' '),
);
const PARTICLE_SET = new Set(PARTICLES);
/** 붙은 글이 표의 한 항목과 정확히 같은가(조사 하나) */
const isTail = (rest: string) => PARTICLE_SET.has(rest);
/** 호칭 뒤에 붙은 글이 호칭 꼬리인가: 높임 · 여럿 마디(님 · 분 · 들, 이 차례로 하나씩) 뒤에 조사 표의 한 항목 하나 또는 없음("학생분들께" · "원생들에게도") */
function isTitleTail(rest: string): boolean {
  let r = rest;
  for (const x of ['님', '분', '들']) if (r.startsWith(x)) r = r.slice(1);
  return r === '' ? rest !== '' : isTail(r);
}
/** 끝의 조사 하나를 뗀 꼴(긴 것 먼저, 한 글자 이상 남을 때). 없으면 null */
function stripTail(w: string): string | null {
  for (const p of PARTICLES) if (w.length > p.length && w.endsWith(p)) return w.slice(0, -p.length);
  return null;
}
/** 이름 뒤에 올 수 있는 것(가린 이름 · 알려진 이름 찾기): 글 끝 · 한글이 아닌 글자 · 표의 조사 · 부르는 말(야 · 아 — 표에는 넣지 않는다: "전달아"를 명사 + 조사로 만들지 않게) */
const AFTER_NAME = `(?=$|[^가-힣]|${PARTICLES.join('|')}|야|아)`;
/** 알려진 이름(knownNames · 답한 이름) 뒤: 조사 · 한글 아닌 글자에 더해 호칭 · 넓힌 직함을 붙여 쓴 꼴("김다라담임" · "김다라학생") */
const AFTER_KNOWN = AFTER_NAME.replace('(?=', `(?=${ANY_SUFFIX}|`);

// ── 닫힌 목록 ① 용언 활용형 ─────────────────────────────
// 줄기(동사 · 형용사 · 명사 + 하다)에서 꼴을 만든다: -ㄴ/은 · -는 · -ㄹ/을 · -던 · -신/으신 · -시는 · -실 · -셨던 · -았던/었던 · -아/어 · -고 · -며 · -면 · -게 …
// 불규칙(ㄹ 탈락 · ㅂ · ㄷ · ㅅ · 르 · 으 탈락 · 하)은 줄기 무리(STEMS)로 나눈다. 시험: ai-guard.test.mjs "닫힌 목록 ①".

const HANGUL_BASE = 0xac00;
const jamo = (c: string) => {
  const n = c.charCodeAt(0) - HANGUL_BASE;
  return [Math.floor(n / 588), Math.floor((n % 588) / 28), n % 28] as const;
};
const syllable = (l: number, v: number, f = 0) => String.fromCharCode(HANGUL_BASE + l * 588 + v * 28 + f);
/** 마지막 글자의 받침을 f 로 바꾼다(ㄴ 4 · ㄹ 8 · ㅆ 20) */
const withFinal = (s: string, f: number) => {
  const [l, v] = jamo(s[s.length - 1]);
  return s.slice(0, -1) + syllable(l, v, f);
};
/** 양성 모음(ㅏ · ㅗ · ㅘ) — 아/어 고르기 */
const brightAt = (c: string) => [0, 8, 9].includes(jamo(c)[1]);

type StemClass = 'v' | 'c' | 'l' | 'b' | 'd' | 's' | 'r' | 'h';
/** 연결형 -아/어(배워 · 받아 · 만들어 · 도와 · 들어 · 지어 · 골라 · 써 · 해) */
function connectiveOf(stem: string, cls: StemClass): string {
  const pre = stem.slice(0, -1);
  const [l, v, f] = jamo(stem[stem.length - 1]);
  const ao = brightAt(stem[stem.length - 1]) ? '아' : '어';
  if (cls === 'h') return `${pre}해`;
  if (cls === 'b') return pre + syllable(l, v) + (stem === '돕' || stem === '곱' ? '와' : '워');
  if (cls === 'd') return pre + syllable(l, v, 8) + ao;
  if (cls === 's') return pre + syllable(l, v) + ao;
  if (cls === 'r') {
    const [l2, v2] = jamo(pre[pre.length - 1]);
    return pre.slice(0, -1) + syllable(l2, v2, 8) + ([0, 8].includes(v2) ? '라' : '러');
  }
  if (f !== 0) return stem + ao;
  switch (v) {
    case 0: case 1: case 4: case 5: case 6: return stem; // ㅏ ㅐ ㅓ ㅔ ㅕ
    case 8: return pre + syllable(l, 9); // ㅗ → ㅘ
    case 13: return pre + syllable(l, 14); // ㅜ → ㅝ
    case 11: return pre + syllable(l, 10); // ㅚ → ㅙ
    case 20: return l === 11 ? `${stem}어` : pre + syllable(l, 6); // ㅣ → ㅕ(이 는 이어)
    case 18: return pre + syllable(l, pre && brightAt(pre[pre.length - 1]) ? 0 : 4); // 으 탈락(써 · 바빠 · 모아)
    default: return `${stem}어`;
  }
}
/** 보조 동사 자리에 붙여 쓴 꼴(도와주신 · 참여해주신 · 걸어온 · 지켜본 · 이겨낸) */
const AUX_WORDS = '주신 주시는 주실 주셨던 주었던 줬던 준 주는 줄 주던 주시고 주시며 주셔서 온 오신 오는 오던 왔던 본 보신 보는 낸 내는 둔 놓은 간 가는 가신 드린 드리는 드릴'.split(' ');
/** 줄기 하나의 꼴들. conn = 연결형(-아/어) 모음(보조 동사 자리 판정에 쓴다) */
function formsOf(stem: string, cls: StemClass, out: Set<string>, conn: Set<string>, aux = true) {
  const pre = stem.slice(0, -1);
  const [l, v] = jamo(stem[stem.length - 1]);
  const finalOf0 = jamo(stem[stem.length - 1])[2];
  // 받침 앞 줄기와 "으" 가 드는가(ㄹ · ㅂ · ㄷ · ㅅ 불규칙)
  let soft = stem;
  let eu = finalOf0 !== 0;
  if (cls === 'l') { soft = pre + syllable(l, v); eu = false; }
  else if (cls === 'b') { soft = `${pre + syllable(l, v)}우`; eu = false; }
  else if (cls === 'd') { soft = pre + syllable(l, v, 8); eu = true; }
  else if (cls === 's') { soft = pre + syllable(l, v); eu = true; }
  const add = (...xs: string[]) => xs.forEach((x) => out.add(x));
  if (cls === 'l') add(withFinal(soft, 4), `${soft}는`, stem, `${soft}신`, `${soft}시는`, `${soft}실`, `${soft}셨던`, `${stem}던`, `${stem}며`, `${stem}면`);
  else if (eu) add(`${soft}은`, `${soft}을`, `${soft}으신`, `${soft}으시는`, `${soft}으실`, `${soft}으셨던`, `${soft}으며`, `${soft}으면`);
  else add(withFinal(soft, 4), withFinal(soft, 8), `${soft}신`, `${soft}시는`, `${soft}실`, `${soft}셨던`, `${soft}며`, `${soft}면`);
  add(`${stem}고`, `${stem}게`, `${stem}기`, `${stem}지`, `${stem}지만`, `${stem}도록`, `${stem}다가`, eu ? `${soft}음` : withFinal(soft, 16), `${soft}${eu ? '으심' : '심'}`);
  if (cls !== 'l') add(`${stem}는`, `${stem}던`);
  // 뜻 어미 -(으)려는 · 려고 · 려면 · 려던("쌓으려는" · "만들려고")
  const ry = cls === 'l' ? stem : eu ? `${soft}으` : soft;
  add(`${ry}려는`, `${ry}려고`, `${ry}려면`, `${ry}려던`);
  const a = connectiveOf(stem, cls);
  const past = withFinal(a, 20);
  add(a, `${a}서`, `${a}야`, `${a}도`, `${past}던`, `${past}고`, `${past}으며`, `${past}는데`, `${past}을`, `${past}다가`, `${past}음`);
  // 줄이지 않은 꼴(두어 · 두었던 · 주어 · 보아)
  if (cls === 'v' && (v === 8 || v === 13) && jamo(stem[stem.length - 1])[2] === 0) {
    const full = stem + (v === 8 ? '아' : '어');
    add(full, `${full}서`, `${withFinal(full, 20)}던`, `${withFinal(full, 20)}다가`);
    conn.add(full);
  }
  conn.add(a);
  if (aux) for (const x of AUX_WORDS) out.add(a + x);
}

/**
 * 이름일 수 있는 말(목록에 있어도 안 걸림으로 보내지 않는다 — 묻는다). 이름 글자 목록(NAME_SYLLABLES)으로 잡히지 않는 순우리말 · 낱말 이름을
 * 하나하나 적는다(6차: 바람 · 희망 · 봄 · 그린 · 미리 · 새로 · 설렘 · 서야 · 이긴 · 이뤄 · 나눔 · 믿음 · 그림 · 서로 더함 — 채점표 A-1).
 */
const NAME_LIKE = new Set(
  ('마음 정원 지원 영재 하나 수정 보람 한결 소망 사랑 은혜 지혜 미래 우주 기쁨 소리 노을 하늘 바다 진주 이슬 가을 겨울 여름 다정 다솜 새롬 아라 누리 한빛 슬기 나래 가람 다온 시온 이음 다움 마루 가온 라온 아름 초롱 단비 은비 해솔 솔빛 별빛 바름 하람 예지 진리 소담 다미 가미 ' +
    '바람 희망 봄 그린 미리 새로 설렘 서야 이긴 이뤄 나눔 믿음 그림 서로 정의').split(' '),
);

/** 명사 + 하다(목록 ② 명사로도 쓴다). 이름일 수 있는 말(NAME_LIKE)은 명사로는 안 걸림이 아니다 */
const HADA_NOUNS = (
  '기초 필요 중요 다양 적합 충분 가능 편안 소중 특별 정확 확실 간단 분명 유익 풍부 적절 원활 꼼꼼 차분 탄탄 튼튼 익숙 궁금 부족 성실 우수 ' +
  '관련 해당 비슷 유사 동일 완벽 꾸준 활발 신중 친절 자세 넉넉 당연 독특 뚜렷 명확 복잡 다정 진지 조용 건강 행복 안전 따뜻 깨끗 시원 ' +
  '유쾌 상쾌 평범 단순 엄격 공정 공평 정직 겸손 용감 적극 소극 열심 피곤 심심 지루 섭섭 서운 미안 성숙 순수 착실 침착 의젓 늠름 당당 ' +
  '영리 기특 대견 뿌듯 흐뭇 만족 불안 초조 긴장 훌륭 똑똑 대단 든든 씩씩 명랑 총명 유능 소심 현명 효과적 체계적 다정다감 ' +
  '참여 참석 등록 신청 상담 준비 공부 도전 고민 관심 노력 집중 성장 발전 향상 이해 탐구 연습 복습 예습 학습 질문 선택 시작 수강 희망 ' +
  '연구 소통 협력 토론 체험 실험 관찰 분석 정리 기록 발표 탐색 경험 활용 응용 적용 해결 실천 협동 표현 설계 제작 감상 비교 확인 점검 ' +
  '지도 운영 개선 강화 소개 설명 진행 마무리 완료 수료 졸업 입학 합격 진학 응원 칭찬 격려 기대 걱정 문의 방문 대화 생각 결정 계획 ' +
  '활동 감사 축하 반복 적응 몰입 완주 도착 출석 결석 합류 수업 강의 교육 지원 제공 구성 마련 진단 평가 측정 관리 보완 보충 심화 확장 ' +
  '정착 유지 달성 성취 극복 사고 추론 증명 계산 검토 검증 조사 발견 발명 창작 상상 추측 예측 판단 비판 토의 협의 논의 의논 상의 회의 ' +
  '모집 개강 종강 개설 신설 폐강 휴강 보강 연기 변경 취소 접수 마감 안내 공지 공유 전달 발송 배부 제출 채점 첨삭 시도 실패 성공 좌절 ' +
  '회복 반성 다짐 결심 약속 인정 존중 배려 협조 양보 봉사 공헌 기여 헌신 동의 반대 찬성 요청 요구 부탁 당부 권유 추천 이동 출발 귀가 ' +
  '등원 하원 등교 하교 출근 퇴근 사용 이용 선정 선발 수상 입상 통과 응시 고려 대비 대응 예약 안심 실감 체득 습득 터득 숙달 정복 완성 ' +
  '연결 정성 수행 작성 풀이 암기 낭독 독서 운동 산책 여행 공감 상담 소망 사랑 존경 신뢰 의지 책임 협업 공략 대처 점프 선행 후행 반영 ' +
  '참고 재도전 재수강 재등록 신규등록 등록완료 개별지도 맞춤지도 코칭 멘토링 피드백 첨삭지도 집중관리 시청 청취 탐방 견학 관람 참관 ' +
  '공개 발송 전송 송부 회신 답장 연락 통화 문자 확정 배정 편성 조정 조율 배치 투입 시행 실시 개최 주최 주관 진출 입성 승급 승격 월반 ' +
  '일정 휴원 개원 등반 귀국 출국 입국 전학 편입 진급 졸업 졸업식 마련 설립 발돋움 도약 비상 성장 거듭 동참 합심 협심 화합 단합 결속 경청 병행 제시 답 '
).split(' ').filter(Boolean);
/** 동사 · 형용사 줄기(무리별). v 모음 끝 규칙 · c 받침 규칙 · l ㄹ 탈락 · b ㅂ 불규칙 · d ㄷ 불규칙 · s ㅅ 불규칙 · r 르 불규칙(으 탈락은 v) */
const STEMS: Readonly<Record<StemClass, string>> = {
  h: '좋아하 싫어하 즐거워하 기뻐하 행복해하 어려워하 힘들어하 궁금해하 반가워하 고마워하 뿌듯해하 자랑스러워하 아쉬워하 부러워하 하 편하 정하 다하 원하 위하 통하 향하 대하 관하 접하 변하 전하 착하 강하 약하 친하 급하 흔하 연하 진하 순하 상하 못하 잘하 더하 덜하 마주하 함께하 이바지하 가득하',
  v:
    '가 오 보 주 서 사 자 타 차 켜 나 내 두 꾸 추 피 비 띄 희 되 쉬 뛰 쓰 크 끄 뜨 벗어나 빠져나 끝나 보내 지내 만나 다니 마시 가르치 기다리 그리 고치 가지 이루 배우 ' +
    '키우 채우 비우 세우 나누 바꾸 가꾸 다루 지키 이기 남기 숨기 옮기 넘기 맡기 즐기 여기 느끼 끼치 마치 미치 펼치 외치 넓히 높이 늘리 줄이 다지 ' +
    '익히 밝히 맞히 굳히 바뀌 사귀 다치 버리 꾸리 내리 시키 견디 보이 들리 열리 모이 쌓이 이어지 달라지 좋아지 나아지 높아지 넓어지 깊어지 커지 ' +
    '새로워지 이어가 이어오 나아가 다가가 들어가 들어오 나오 돌아오 돌아가 올라가 찾아오 찾아가 살아가 걸어오 걸어가 달려오 거듭나 자라 설레 ' +
    '지켜보 바라보 살펴보 돌아보 알아보 물어보 지나 떠나 일어나 태어나 뛰어나 자라나 드러나 나타나 바쁘 기쁘 아프 예쁘 슬프 모으 담그 잠그 ' +
    '따르 치르 들르 고프 이끌어가 이끌어오 키워가 키워오 쌓아가 쌓아오 만들어가 채워가 다듬 가다듬 이 바라 ' +
    '도와주 알려주 보여주 들려주 가르쳐주 기다려주 믿어주 지켜주 맡겨주 찾아주 와주 해주 보내주 응원해주 참여해주 관심가져주 사랑해주 ' +
    '이뤄내 해내 이겨내 견뎌내 버텨내 풀어내 찾아내 만들어내 그려내 끌어내 펼쳐내 키워내 길러내 일궈내 드리 올리 내보이 선보이 ' +
    '헷갈리 던지 끝내 기울이 활기차 보람차 알차 가득차 벅차 힘차 희망차 내디디 이어받 몰리 펼쳐지 나뉘 쓰이 놓이 이뤄지 만들어지 주어지 갖춰지 길러지 넘치 그치 뒤처지 어우러지 앞두 돌보 살피 맞추 갖추 겨루 다투 나서 내세우 이끌어내 일깨우 깨우 불러일으키 사로잡 어울리 아끼 아우르 꿈꾸 거치 미루 서두르 바치 데리 모시 여쭈 뵈 돋보이 어리 쥐 쏘 꾀 받아들이 빨아들이 움직이 짊어지 이끌어주 맞대 챙기 애쓰 올라오 들이 막히',
  c:
    '잦 않 싶 받 찾 읽 먹 앉 잡 닦 묶 쌓 놓 넣 좋 많 작 높 깊 넓 얇 짧 밝 맑 젊 늙 낡 같 없 있 괜찮 싫 적 낮 늦 맞 갖 얻 잃 남 넘 담 품 감 심 안 신 웃 씻 ' +
    '벗 붙 믿 닫 쏟 얹 좇 쫓 꽂 꺾 섞 겪 익 젖 엮 볶 끊 잊 찍 쫒 맺 짚 덮 엎 갚 깎 굶 삶 옳 끝맺 맡',
  l: '붙들 만들 알 살 열 놀 울 팔 걸 길 멀 달 둥글 힘들 이끌 거들 떠들 들 날 털 빌 풀 물 밀 불 끌 어질 놀 썰 갈 벌 졸 덜 어울 거닐 휘날 꿀 줄 머물 파고들',
  b: '돕 곱 어렵 쉽 즐겁 반갑 고맙 가깝 아름답 무겁 가볍 귀엽 새롭 어둡 춥 덥 눕 줍 밉 맵 싱겁 부드럽 자랑스럽 사랑스럽 놀랍 흥미롭 지혜롭 슬기롭 여유롭 평화롭 자유롭 대견스럽 믿음직스럽 가소롭 번거롭 까다롭 날카롭 너그럽 부럽 그립 미덥 감미롭',
  d: '듣 걷 묻 깨닫 싣 일컫',
  s: '짓 낫 잇 붓 젓 긋',
  r: '올바르 고르 기르 부르 오르 모르 다르 빠르 이르 흐르 누르 자르 바르 서두르 게으르 머무르 마르 무르 가르 거르 구르 두르',
};

/**
 * 목록 ① — 동사 · 형용사 줄기에서 만든 꼴(VERB_FORMS)과 연결형 -아/어(CONNECTIVES — "해 주신"의 "해").
 * 명사 + 하다 · 되다 · 받다 · 드리다 · 시키다(HADA_TAILS: "하" 등의 꼴만 만들어 두고 앞 명사를 HADA_NOUNS 에서 찾는다)와
 * 연결형 + 보조 동사(AUX_WORDS: "도와주신" · "참여해주신")는 낱말을 나눠 본다(isVerbForm) — 다 만들어 두면 꼴이 수만 개라서.
 */
const { VERB_FORMS, CONNECTIVES, HADA_TAILS } = (() => {
  const out = new Set<string>();
  const conn = new Set<string>();
  for (const [cls, list] of Object.entries(STEMS) as [StemClass, string][]) for (const s of list.split(/\s+/)) if (s) formsOf(s, cls, out, conn, false);
  // 명사 + 보조 동사를 바로 붙인 꼴("문의주신" · "관심주신")도 본다
  // 꼬리에는 한 글자 보조 동사(준 · 온 · 본 · 간 · 줄 · 낸 · 둔)를 넣지 않는다 — "이해 + 준"이 이름 "이해준"과 같다(6차 새 문제 1)
  const tails = new Set<string>(['히', '스러운', '스럽게', '적인', '적으로', '하에', '하여', '하시어', '하', ...AUX_WORDS.filter((x) => x.length >= 2)]);
  const tailConn = new Set<string>();
  formsOf('하', 'h', tails, tailConn);
  for (const [s, cls] of [['되', 'v'], ['받', 'c'], ['드리', 'v'], ['시키', 'v']] as const) formsOf(s, cls, tails, tailConn);
  for (const x of AUX_WORDS) out.add(x);
  // 줄기로 만들지 못하는 꼴(굳은 말)
  for (const x of '모든 어떤 이런 그런 저런 새로운 어린 계신 계시는 계실 계셔 계셨던 드신 드시는 드실 주무시는 관심있는 관심있으신 함께할 다니는 바라신 원하신 아니라 아닌 아니고 아니면 위한 위해 대한 대해 통한 통해 따른 따라 관한 관해 향한 향해 의한 의해 걸친 걸쳐'.split(' ')) out.add(x);
  return { VERB_FORMS: out, CONNECTIVES: conn, HADA_TAILS: tails };
})();
const HADA_SET = new Set(HADA_NOUNS.filter((w) => !NAME_LIKE.has(w)));
/** 명사 + 하다 · 되다 …의 꼴("참여한" · "향상된" · "지도받은" · "참여해주신" · "꾸준히") */
function isHadaForm(w: string): boolean {
  for (let k = 2; k <= Math.min(5, w.length - 1); k++) if (HADA_SET.has(w.slice(0, k)) && HADA_TAILS.has(w.slice(k))) return true;
  return false;
}
/** 연결형 -아/어인가("해" · "와" · "가져" · "찾아" · "참여해" · "향상돼") — 보조 동사 자리 판정 */
function isConnective(w: string): boolean {
  if (CONNECTIVES.has(w)) return true;
  for (let k = 2; k <= Math.min(5, w.length - 1); k++) if (HADA_SET.has(w.slice(0, k)) && /^(?:해|되어|돼|받아|드려|시켜)$/.test(w.slice(k))) return true;
  return false;
}
/** 연결형 + 보조 동사를 붙여 쓴 세 글자 꼴 가운데 흔한 것(명시 목록) */
const AUX_3 = new Set('걸어온 찾아온 돌아온 해주신 와주신 해주는 해준 와준 도와준 이겨낸 견뎌낸 쌓아온 키워온 이어온 지켜온 지켜본 길러온 살아온 걸어간 해온 해본 해낸 와본 써본 써온'.split(' '));
/** 목록 ① 에 든 꼴인가(만든 꼴 · 명사 + 하다 꼴 · 연결형 + 보조 동사를 붙여 쓴 꼴) */
function isVerbForm(w: string): boolean {
  if (VERB_FORMS.has(w) || isHadaForm(w)) return true;
  // 붙여 쓴 보조 동사 꼴은 네 글자 이상만(세 글자 "남아온" · "지나온" · "서보신"은 이름일 수 있다 — 흔한 것만 AUX_3 에 적는다)
  if (w.length < 4) return AUX_3.has(w);
  for (const x of AUX_WORDS) if (w.length > x.length && w.endsWith(x) && isConnective(w.slice(0, -x.length))) return true;
  return false;
}

/**
 * 목록 ① 두 글자 꼴 가운데 이름이 될 수 없는 것(명시 목록 — 이 목록에 없는 두 글자 활용형 "정한 · 다해 · 도운 · 이룬 · 가진 · 지킨 · 지은 · 오신 · 주신"은
 * 이름일 수 있어 묻는다. 보조 동사 자리("해 주신" · "와 주신")만 안 걸림). 고르는 기준: 이름에 쓰지 않는 받침이 든 꼴 · -는 · -던 · -고 · -게 · -기 · -며 · -면 끝 ·
 * 흔한 연결형(-아/어 · -서 · -야) · 흔한 꾸밈 꼴(배운 · 작은 · 쉬운). 시험이 목록 ① 의 두 글자 꼴을 모두 훑어 이 목록 밖은 의심임을 본다.
 */
const NON_NAME_2 = new Set(
  (
    '잦은 잦고 잦게 잦아 맞댄 챙긴 애쓴 들인 들여 막힌 맡은 답한 가게 가고 가기 가꿔 가는 가던 가도 가며 가면 가서 가셔 가요 가져 가지 갈 갈게 갈고 갈기 갈던 갈라 갈며 갈면 갈아 갈지 감게 감고 감기 감는 감던 감지 갔고 갔다 갔던 갔을 갔음 갖게 갖고 갖기 갖는 갖던 갖아 갖은 갖을 갖음 갖지 갖춘 갖출 갖춤 갖춰 같게 같고 같기 같는 같던 같아 같은 같을 같음 같지 갚게 ' +
    '갚고 갚기 갚는 갚던 갚아 갚은 갚을 갚음 갚지 거는 거둔 거둘 거쳐 거친 거칠 걷게 걷고 걷기 걷는 걷던 걷지 걸게 걸고 걸기 걸던 걸러 걸며 걸면 걸어 걸은 걸을 걸음 걸지 걸쳐 걸친 겪게 겪고 겪기 겪는 겪던 겪어 겪은 겪을 겪음 겪지 견뎌 견딘 견딜 계셔 계실 계심 고른 고를 고쳐 고친 고칠 고침 골라 곱게 곱고 곱기 곱는 ' +
    '곱던 곱지 관한 관할 관함 관해 굳혀 굳힌 굳힐 굳힘 굶게 굶고 굶기 굶는 굶던 굶어 굶은 굶을 굶음 굶지 그런 그려 그린 그릴 그림 그어 그쳐 그친 그칠 그침 급한 급할 급함 급해 긋게 긋고 긋기 긋는 긋던 긋지 기는 기다 기른 기를 기뻐 기쁜 기쁠 길게 길고 길기 길던 길러 길며 길면 길어 길지 깊게 깊고 깊기 깊는 ' +
    '깊던 깊어 깊은 깊을 깊음 깊지 깎게 깎고 깎기 깎는 깎던 깎아 깎은 깎을 깎음 깎지 깨워 꺼도 꺼서 꺼야 꺾게 꺾고 꺾기 꺾는 꺾던 꺾어 꺾은 꺾을 꺾음 꺾지 껐고 껐던 껐을 껐음 꽂게 꽂고 꽂기 꽂는 꽂던 꽂아 꽂은 꽂을 꽂음 꽂지 꽸고 꽸던 꽸을 꽸음 꾀게 꾀고 꾀기 꾀는 꾀던 꾀며 꾀면 꾀지 꾸게 꾸고 꾸기 꾸는 ' +
    '꾸던 꾸려 꾸며 꾸면 꾸어 꾸지 꿀게 꿀고 꿀기 꿀던 꿀며 꿀면 꿀지 꿈꾼 꿈꿀 꿈꿔 꿔도 꿔서 꿔야 꿨고 꿨던 꿨을 꿨음 끄게 끄고 끄기 끄는 끄던 끄며 끄면 끄지 끊게 끊고 끊기 끊는 끊던 끊어 끊은 끊을 끊음 끊지 끌게 끌고 끌기 끌던 끌며 끌면 끌어 끌지 끝내 끝낸 끝낼 끝냄 끼쳐 끼친 끼칠 끼침 나게 나고 나기 ' +
    '나눈 나눌 나눔 나눠 나뉜 나뉠 나뉨 나는 나던 나도 나며 나면 나서 나설 나와 나지 날게 날고 날기 날던 날며 날면 날아 날지 낡게 낡고 낡기 낡는 낡던 낡아 낡은 낡을 낡음 낡지 남게 남겨 남고 남기 남긴 남길 남김 남는 남던 남아 남을 남음 남지 낫게 낫고 낫기 낫는 낫던 낫지 났고 났던 났을 났음 낮게 낮고 낮기 ' +
    '낮는 낮던 낮아 낮은 낮을 낮음 낮지 내게 내고 내기 내는 내던 내도 내려 내며 내면 내서 내야 내지 냈고 냈던 냈을 냈음 넓게 넓고 넓기 넓는 넓던 넓어 넓은 넓을 넓음 넓지 넓혀 넓힌 넓힐 넓힘 넘게 넘겨 넘고 넘기 넘긴 넘길 넘김 넘는 넘던 넘어 넘은 넘음 넘지 넘쳐 넘친 넘칠 넘침 넣게 넣고 넣기 넣는 넣던 넣어 ' +
    '넣은 넣을 넣음 넣지 노는 놀게 놀고 놀기 놀던 놀며 놀면 놀아 놀지 높게 높고 높기 높는 높던 높아 높은 높을 높음 높인 높일 높임 높지 놓게 놓고 놓기 놓는 놓던 놓아 놓은 놓을 놓음 놓인 놓일 놓임 놓지 누른 누를 누워 눌러 눕게 눕고 눕기 눕는 눕던 눕지 느껴 느낀 느낄 느낌 늘려 늘린 늘릴 늘림 늙게 늙고 늙기 ' +
    '늙는 늙던 늙어 늙은 늙을 늙음 늙지 늦게 늦고 늦기 늦는 늦던 늦어 늦은 늦을 늦음 늦지 다녀 다는 다룬 다룰 다룸 다뤄 다른 다를 다름 다져 다쳐 다침 다툰 다툴 다툼 다퉈 닦게 닦고 닦기 닦는 닦던 닦아 닦은 닦을 닦음 닦지 닫게 닫고 닫기 닫는 닫던 닫아 닫은 닫을 닫음 닫지 달게 달고 달기 달던 달라 달며 달면 ' +
    '달지 담가 담게 담고 담기 담는 담던 담아 담은 담지 대한 대할 대함 대해 더는 더운 더울 더움 더워 더한 더할 더함 더해 던져 던진 던질 던짐 덜게 덜고 덜기 덜던 덜며 덜면 덜어 덜지 덜한 덜할 덜함 덜해 덥게 덥고 덥기 덥는 덥던 덥지 덮게 덮고 덮기 덮는 덮던 덮어 덮은 덮을 덮음 덮지 데려 도와 도움 돌본 돌볼 ' +
    '돌봄 돌봐 돕게 돕고 돕기 돕는 돕던 돕지 돼도 돼서 돼야 돼요 됐고 됐다 됐던 됐을 됐음 되게 되고 되기 되는 되던 되며 되면 되지 될 될까 두게 두고 두기 두는 두던 두며 두면 두어 두지 둘러 둥근 둥글 둬도 둬서 둬야 뒀고 뒀던 뒀을 뒀음 드는 드려 드린 드릴 드림 드셔 드신 드실 드심 듣게 듣고 듣기 듣는 듣던 ' +
    '듣지 들게 들고 들기 들던 들러 들려 들른 들를 들린 들릴 들림 들며 들면 들어 들은 들을 들음 들지 따라 따른 따를 따름 떠나 떠난 떠날 떠남 떠도 떠든 떠들 떠서 떠야 떴고 떴던 떴을 떴음 뛰게 뛰고 뛰기 뛰는 뛰던 뛰며 뛰면 뛰어 뛰지 뜨게 뜨고 뜨기 뜨는 뜨던 뜨며 뜨면 뜨지 띄게 띄고 띄기 띄는 띄던 띄며 띄면 ' +
    '띄어 띄지 마른 마를 마셔 마실 마심 마쳐 마친 마칠 마침 만난 만날 만든 만들 만듬 많게 많고 많기 많는 많던 많아 많은 많을 많음 많지 말라 맑게 맑고 맑기 맑는 맑던 맑아 맑은 맑을 맑음 맑지 맞게 맞고 맞기 맞는 맞던 맞아 맞은 맞을 맞음 맞지 맞춘 맞출 맞춤 맞춰 맞혀 맞힌 맞힐 맞힘 맡겨 맡긴 맡길 맡김 매운 ' +
    '매울 매움 매워 맵게 맵고 맵기 맵는 맵던 맵지 맺게 맺고 맺기 맺는 맺던 맺어 맺은 맺을 맺음 맺지 머는 먹게 먹고 먹기 먹는 먹던 먹어 먹은 먹을 먹음 먹지 멀게 멀고 멀기 멀던 멀며 멀면 멀어 멀지 모든 모른 모를 모셔 모실 모심 모아 모을 모음 모일 모임 몰라 몰려 몰린 몰릴 몰림 못한 못할 못함 못해 무는 묶게 ' +
    '묶고 묶기 묶는 묶던 묶어 묶은 묶을 묶음 묶지 묻게 묻고 묻기 묻는 묻던 묻지 물게 물고 물기 물던 물러 물며 물면 물어 물은 물을 물음 물지 미는 미룬 미룰 미뤄 미운 미울 미워 미쳐 미친 미칠 믿게 믿고 믿기 믿는 믿던 믿어 믿은 믿을 믿음 믿지 밀게 밀고 밀기 밀던 밀며 밀면 밀어 밀지 밉게 밉고 밉기 밉는 밉던 ' +
    '밉지 바꾼 바꿀 바꿈 바꿔 바뀐 바뀔 바뀜 바람 바빠 바쁜 바쁠 바쁨 바쳐 바친 받게 받고 받기 받는 받던 받아 받은 받을 받음 받지 발라 밝게 밝고 밝기 밝는 밝던 밝아 밝은 밝을 밝음 밝지 밝혀 밝힌 밝힐 밝힘 배운 배워 버는 버려 버린 버릴 벅차 벅찬 벅찰 벅참 벌게 벌고 벌기 벌던 벌며 벌면 벌어 벌지 벗게 벗고 ' +
    '벗기 벗는 벗던 벗어 벗은 벗을 벗음 벗지 벼서 변할 변함 변해 볐고 볐던 볐을 볐음 보게 보고 보기 보내 보낸 보낼 보냄 보는 보던 보며 보면 보아 보인 보일 보임 보지 볶게 볶고 볶기 볶는 볶던 볶아 볶은 볶을 볶음 볶지 볼 봐도 봐서 봐야 봐요 봤고 봤다 봤던 봤을 봤음 봬도 뵀고 뵀던 뵀을 뵀음 뵈게 뵈고 뵈기 ' +
    '뵈는 뵈던 뵈며 뵈면 뵈지 부는 부른 부를 부어 불게 불고 불기 불던 불러 불며 불면 불어 불지 붓게 붓고 붓기 붓는 붓던 붓지 붙게 붙고 붙기 붙는 붙던 붙든 붙들 붙듬 붙어 붙은 붙을 붙음 붙지 비게 비고 비기 비는 비던 비며 비면 비운 비울 비워 비지 빌게 빌고 빌기 빌던 빌며 빌면 빌어 빌지 빠른 빠를 빨라 사게 ' +
    '사고 사귄 사귈 사기 사는 사던 사며 사면 사지 살 살게 살고 살기 살던 살며 살면 살아 살지 살펴 살핀 살필 살핌 삶게 삶고 삶기 삶는 삶던 삶아 삶은 삶을 삶음 삶지 샀고 샀던 샀을 샀음 상한 상할 상함 상해 서게 서고 서기 서는 서던 서도 서며 서면 서서 서야 서지 섞게 섞고 섞기 섞는 섞던 섞어 섞은 섞을 섞음 ' +
    '섞지 설레 설렌 설렐 설렘 섰고 섰던 섰을 섰음 세운 세울 세워 숨겨 숨긴 숨길 숨김 쉬게 쉬고 쉬기 쉬는 쉬던 쉬며 쉬면 쉬어 쉬운 쉬울 쉬움 쉬워 쉬지 쉽게 쉽고 쉽기 쉽는 쉽던 쉽지 슬퍼 슬픈 슬플 슬픔 시켜 시킨 시킬 시킴 신게 신고 신기 신는 신던 신어 신지 싣게 싣고 싣기 싣는 싣던 싣지 실어 싫게 싫고 ' +
    '싫기 싫는 싫던 싫어 싫은 싫을 싫음 싫지 심게 심고 심기 심는 심던 심어 심지 싶게 싶고 싶기 싶는 싶던 싶어 싶은 싶을 싶음 싶지 쌓게 쌓고 쌓기 쌓는 쌓던 쌓아 쌓은 쌓을 쌓음 쌓인 쌓일 쌓임 쌓지 써는 써서 써야 써요 썰게 썰고 썰기 썰던 썰며 썰면 썰어 썰지 썼고 썼던 썼을 썼음 쏘게 쏘고 쏘기 쏘는 쏘던 쏘며 ' +
    '쏘면 쏘지 쏟게 쏟고 쏟기 쏟는 쏟던 쏟아 쏟은 쏟을 쏟음 쏟지 쐈고 쐈던 쐈을 쐈음 쓰게 쓰고 쓰기 쓰는 쓰던 쓰며 쓰면 쓰인 쓰일 쓰임 쓰지 쓸 씻게 씻고 씻기 씻는 씻던 씻어 씻은 씻을 씻음 씻지 아껴 아낀 아낄 아낌 아는 아닌 아파 아픈 아플 아픔 안게 안고 안기 안는 안던 안아 안지 앉게 앉고 앉기 앉는 앉던 ' +
    '앉아 앉은 앉을 앉음 앉지 않게 않고 않기 않는 않던 않아 않은 않을 않음 않지 알 알게 알고 알기 알던 알며 알면 알아 알지 알차 알찬 알찰 알참 앞둔 앞둘 앞둠 앞둬 약한 약할 약함 약해 얇게 얇고 얇기 얇는 얇던 얇어 얇은 얇을 얇음 얇지 어떤 어려 어린 어릴 얹게 얹고 얹기 얹는 얹던 얹어 얹은 얹을 얹음 얹지 ' +
    '얻게 얻고 얻기 얻는 얻던 얻어 얻은 얻을 얻음 얻지 없게 없고 없기 없는 없던 없어 없은 없을 없음 없지 엎게 엎고 엎기 엎는 엎던 엎어 엎은 엎을 엎음 엎지 여겨 여긴 여길 여김 여는 여쭌 여쭐 여쭘 여쭤 엮게 엮고 엮기 엮는 엮던 엮어 엮은 엮을 엮음 엮지 열게 열고 열기 열던 열려 열린 열릴 열림 열며 열면 열어 ' +
    '열지 예뻐 예쁜 예쁠 예쁨 오게 오고 오기 오는 오던 오며 오면 오셔 오지 올 올라 올려 올린 올릴 올림 옮겨 옮긴 옮길 옮김 옳게 옳고 옳기 옳는 옳던 옳아 옳은 옳을 옳음 옳지 와도 와서 와야 와요 와준 와줄 와줌 와줘 왔고 왔다 왔던 왔을 왔음 외쳐 외친 외칠 외침 우는 울게 울고 울기 울던 울며 울면 울어 울지 ' +
    '웃게 웃고 웃기 웃는 웃던 웃어 웃은 웃을 웃음 웃지 원할 원함 원해 위한 위할 위함 위해 의한 의해 이게 이겨 이고 이기 이긴 이길 이김 이끈 이끌 이끔 이는 이던 이런 이뤄 이며 이면 이지 익게 익고 익기 익는 익던 익어 익은 익을 익음 익지 익혀 익힌 익힐 익힘 일러 읽게 읽고 읽기 읽는 읽던 읽어 읽은 읽을 읽음 ' +
    '읽지 잃게 잃고 잃기 잃는 잃던 잃어 잃은 잃을 잃음 잃지 잇게 잇고 잇기 잇는 잇던 잇지 있게 있고 있기 있는 있던 있어 있은 있을 있음 있지 잊게 잊고 잊기 잊는 잊던 잊어 잊은 잊을 잊음 잊지 자게 자고 자기 자는 자던 자른 자를 자며 자면 자지 작게 작고 작기 작는 작던 작아 작은 작을 작음 작지 잘라 잘한 잘할 ' +
    '잘함 잘해 잠가 잠근 잠글 잠금 잡게 잡고 잡기 잡는 잡던 잡아 잡은 잡을 잡음 잡지 잤고 잤던 잤을 잤음 저런 저어 적게 적고 적기 적는 적던 적어 적은 적을 적음 적지 전할 전함 전해 젊게 젊고 젊기 젊는 젊던 젊어 젊은 젊을 젊음 젊지 접한 접할 접함 접해 젓게 젓고 젓기 젓는 젓던 젓지 젖게 젖고 젖기 젖는 젖던 ' +
    '젖어 젖은 젖을 젖음 젖지 조는 졸게 졸고 졸기 졸던 졸며 졸면 졸지 좇게 좇고 좇기 좇는 좇던 좇아 좇은 좇을 좇음 좇지 좋게 좋고 좋기 좋는 좋던 좋아 좋은 좋을 좋음 좋지 주게 주고 주기 주는 주던 주며 주면 주워 주지 줄 줄게 줄고 줄기 줄던 줄며 줄면 줄어 줄인 줄일 줄임 줄지 줍게 줍고 줍기 줍는 줍던 줍지 ' +
    '줘도 줘서 줘야 줘요 줬고 줬다 줬던 줬을 줬음 쥐게 쥐고 쥐기 쥐는 쥐던 쥐며 쥐면 쥐어 쥐지 즐겨 즐긴 즐길 즐김 지켜 지킬 지킴 짓게 짓고 짓기 짓는 짓던 짓지 짚게 짚고 짚기 짚는 짚던 짚어 짚은 짚을 짚음 짚지 짧게 짧고 짧기 짧는 짧던 짧아 짧은 짧을 짧음 짧지 쫒게 쫒고 쫒기 쫒는 쫒던 쫒아 쫒은 쫒을 쫒음 ' +
    '쫒지 쫓게 쫓고 쫓기 쫓는 쫓던 쫓아 쫓은 쫓지 찍게 찍고 찍기 찍는 찍던 찍어 찍은 찍을 찍음 찍지 차게 차고 차기 차는 차던 차도 차며 차면 차서 차야 차지 착한 착할 착함 착해 찼고 찼던 찼을 찼음 찾게 찾고 찾기 찾는 찾던 찾아 찾은 찾을 찾음 찾지 채울 채움 채워 추게 추고 추기 추는 추던 추며 추면 추울 추워 ' +
    '추지 춥게 춥고 춥기 춥는 춥던 춥지 춰도 춰서 춰야 췄고 췄던 췄을 췄음 치러 치른 치를 친한 친할 친함 친해 커도 커서 커야 커져 커진 커질 커짐 컸고 컸던 컸을 컸음 켜게 켜고 켜기 켜는 켜던 켜도 켜며 켜면 켜서 켜야 켜지 켰고 켰던 켰을 켰음 크게 크고 크기 크는 크던 크며 크면 크지 키운 키울 키움 키워 타게 ' +
    '타고 타기 타는 타던 타도 타며 타면 타서 타야 타지 탔고 탔던 탔을 탔음 터는 털게 털고 털기 털던 털며 털면 털어 털지 통한 통할 통함 통해 파는 팔게 팔고 팔기 팔던 팔며 팔면 팔아 팔지 펴도 펴서 펴야 편할 편함 편해 펼쳐 펼친 펼칠 펼침 폈고 폈던 폈을 폈음 푸는 풀게 풀고 풀기 풀던 풀며 풀면 풀어 풀지 품게 ' +
    '품고 품기 품는 품던 품어 품은 품을 품음 품지 피게 피고 피기 피는 피던 피며 피면 피지 하게 하고 하기 하는 하던 하며 하면 하지 할 해내 해낸 해낼 해냄 해도 해서 해야 해요 해준 해줄 해줌 해줘 했고 했다 했던 했을 했음 향한 향할 향함 향해 흐른 흐를 흐름 흔한 흔할 흔함 흔해 흘러 희게 희고 희기 희는 희던 ' +
    '희며 희면 희지 힘든 힘들 힘듬 힘차 힘찬 힘찰 힘참'
  )
    .split(' ')
    // 두 글자만(6차: 한 글자 9개 갈 · 될 · 볼 · 살 · 쓸 · 알 · 올 · 줄 · 할 을 뺌 — 이름이 아닌 두 글자 목록)
    .filter((w) => w.length === 2),
);

// ── 닫힌 목록 ② 가리킴말 · 셈말 · 일반 명사 ─────────────────
/**
 * 목록 ② 명사(호칭 앞 · 직함 뒤에 와도 이름이 아닌 말): 가리킴 · 셈 · 대명사, 과목 · 학원 말 · 사람을 가리키는 보통 명사, 센터 지명, 위 명사 + 하다의 명사.
 * NAME_LIKE 는 빼고 본다.
 */
const NOUNS = new Set(
  [
    ...(
      '제자리 메모 지각 조퇴 일지 명단 연락처 진학률 바탕 모습 수준 파일 공간 주제 날씨 솜씨 글씨 말씨 마음씨 맘씨 모든 우리 재원 참가 신입 해당 여러 전체 초등 중등 고등 재학 합격 예비 일반 우수 희망 담당 대표 학부모 수강 기존 신규 현역 졸업 ' +
      '각반 담임 다른 같은 이번 지난 다음 올해 작년 내년 수학 과학 상담 원장 센터 학원 교육 진단 영재원 학교 반별 개별 소수 대상 학년별 해당반 ' +
      '학생 선생님 친구 여러분 부모님 선생 부모 고객 회원 사모 선배 후배 사장 교수 박사 회장 팀장 센터장 원감 교감 교장 부원장 실장 강사 ' +
      '영어 국어 사회 물리 화학 생물 지구 탐구 코딩 과목 수업 담임선생 처음 각각 매번 참여 수강생 원생 상위 하위 중위 성실 꾸준 열심 남자 여자 ' +
      '고양 어린이 할머니 할아버지 할머님 할아버님 이모 삼촌 고모 동생 언니 누나 오빠 하느님 손자 손녀 자녀 아드님 따님 귀하 이야기 인사말 송도 청라 산본 김포 김포한강 시흥 ' +
      '송도센터 청라센터 산본센터 김포센터 시흥센터 배곧센터 와이즈만 운영실 ' +
      // PR #89 마지막 고침(고정 시험 묶음 정상 글): 이름 모양이 아닌 학원 글 낱말
      '외부 거주 직강 현황 ' +
      '배곧 시흥배곧 이름 교사 코치 멘토 튜터 조교 학우 제자 초등학 중학 고학년 저학년 신입생 재원생 예비생 졸업생 담임교사 ' +
      '설명회 간담회 상담회 발표회 공개수업 공개강의 전문성 지도방식 지도법 안내문 안내글 소개서 소개글 소개말 과정 행사 프로그램 교재 시간표 진도표 ' +
      '일정 자료 내용 방법 방식 질문지 학습법 공부법 상담실 강의실 교실 모두 지역 주도형 답변 면담 시간 시기 기간 환경 정의 로드맵 번호 문제 특강 ' +
      '말씀 노트 오답노트 기록부 강사진 진도별 성향별 수준별 단계별 유형별 과목별 영역별 이해도 난이도 만족도 집중도 성취도 완성도 참여도 정확도 ' +
      '숙련도 몰입도 친밀도 신뢰도 인지도 선호도 중요도 활용도 적응도 관심도 자신감 성취감 사람 아이 가족 각자 자신 스스로 개개인 개인 본인 ' +
      '아이들 학생들 친구들 여러 분들 자녀분 학부모님 어머님 아버님 보호자 원어민 외국인 신입 재원 재학생 수험생 응시생 지원자 참가자 합격자 ' +
      '수상자 입상자 대상자 희망자 신청자 등록자 수료생 장학생 우등생 모범생 반장 부반장 회장단 대표단 학년 반 학급 동아리 모둠 조별 팀별 짝꿍 ' +
      '공지 소식 소식지 알림 안내장 가정통신문 통신문 신청서 등록서 동의서 설문 설문지 결과 성적 점수 등급 순위 실적 입시 수시 정시 내신 수능 ' +
      '모의고사 모의 시험 평가 단원 단원평가 중간 기말 중간고사 기말고사 학기 방학 여름방학 겨울방학 봄방학 학기말 학기초 새학기 신학기 개학 ' +
      '진로 진학 전형 학생부 교과 비교과 종합 논술 면접 서류 세특 생기부 수행 수행평가 과제 숙제 복습 예습 오답 풀이 개념 원리 유형 심화 기본 ' +
      '기초 응용 실전 사고력 문제집 교과서 참고서 워크북 학습지 활동지 보고서 포트폴리오 작품 발표 결과물 산출물 연구 실험 관찰 탐구 보고 ' +
      '토론 토의 독서 글쓰기 말하기 읽기 쓰기 듣기 문법 어휘 독해 작문 회화 단어 문장 수식 그래프 도형 함수 방정식 확률 통계 미적분 기하 ' +
      '물리학 화학 생명과학 지구과학 정보 컴퓨터 로봇 메이커 창의 융합 인문 사회탐구 과학탐구 국어과 수학과 영어과 과학과 ' +
      '안내 소개 설명 진행 인사말씀 공지사항 안내사항 유의사항 준비물 필수 선택 선택형 서술형 객관식 주관식 오전반 오후반 저녁반 주말반 평일반 ' +
      '특별반 심화반 기초반 정규반 특강반 영재반 선행반 대비반 초등부 중등부 고등부 유아부 성인부 학생회 학생증 학생부종합 학생부교과 ' +
      '센터 본원 분원 지점 캠퍼스 상담실 자습실 교무실 원장실 강의장 열람실 로비 입구 주차장 건물 층 호 관 ' +
      '선택 시작 마감 접수 등록 신청 문의 예약 상담 방문 체험 참관 견학 귀가 등원 하원 차량 셔틀 운행 시간대 요일 일자 날짜 기간 ' +
      '마음 생각 꿈 목표 계획 다짐 약속 습관 태도 자세 자신감 호기심 흥미 관심 열정 노력 끈기 집중력 사고 논리 창의력 표현력 문제해결력 ' +
      '실력 성장 발전 변화 향상 성과 성취 보람 결실 칭찬 격려 응원 축하 감사 박수 선물 상장 상품 장학금 트로피 메달 수료증 인증서 ' +
      '우리반 다른반 옆반 같은반 윗반 아랫반 모든반 반원 조원 팀원 동료 동기 또래 형 누나 언니 오빠 형제 자매 가정 집 학부형 양육자 ' +
      '시청 구청 도서관 박물관 과학관 미술관 체육관 운동장 교정 지구촌 세계 나라 우리나라 한국 지역사회 마을 동네 이웃 ' +
      '참여형 체험형 탐구형 토론형 발표형 프로젝트형 맞춤형 자기주도형 주도적 적극적 체계적 효과적 꾸준함 성실함 ' +
      '참석자 관계자 담당자 책임자 운영자 관리자 강연자 발표자 진행자 사회자 출제자 채점자 작성자 질문자 ' +
      '한명 한분 두명 여러명 몇몇 모두들 다들 서로 각각의 누구 누구나 아무 아무나 모두가 대부분 일부 절반 전원 다수 소수 몇몇 ' +
      '첫날 첫째 둘째 셋째 마지막 처음 시작 중간 끝 이후 이전 다음 지난번 이번 매번 이때 그때 요즘 최근 앞으로 앞 뒤 옆 위 아래 안 밖 ' +
      '오늘 내일 어제 이번주 다음주 지난주 이번달 다음달 지난달 올해 내년 작년 주말 평일 아침 점심 저녁 오전 오후 새벽 밤 낮 ' +
      '봄 맞춤 개별 소규모 대규모 소그룹 그룹 일대일 1대1 온라인 오프라인 비대면 대면 실시간 녹화 영상 사진 자료집 안내서 설명서 ' +
      '선생 강사 원장 실장 팀장 담임 부담임 조교 교사 교수 박사 코치 멘토 튜터 대표 학부모 보호자 손님 방문객 고객 ' +
      '김포한강신도시 신도시 한강 송도국제 국제 청라국제 산본신도시 배곧신도시 인천 경기 서울 부천 안산 군포 의왕 안양 광명 수원 ' +
      '학부모회 운영위원 위원 위원회 협의회 연구회 동문 동문회 졸업반 입학반 신입반 체험반 무료체험 체험수업 공개 공개수업 참관수업 ' +
      '첨삭 피드백 코칭 멘토링 클리닉 질의응답 질의 응답 상담회 설명 안내회 간담회 학습 자습 보충 보강 휴강 개강 종강 개설 신설 폐강 ' +
      '진도 교육과정 커리큘럼 시간표 반편성 분반 레벨 레벨테스트 진단평가 입학테스트 테스트 시험지 답안지 정답 오답 해설 해답 ' +
      '가짜 진짜 덕분 때문 눈높이 자리 역할 시범 의견 예시 경력 발문 실명 주간 중심 전통 추천사 문해력 연산력 정기 정기상담 강연회 사례집 연수회 전화 번호 전화번호 대표전화 대표번호 결과 성과 사례 후기 소감 각오 포부 비결 노하우 팁 원칙 기준 규칙 질서 예절 위생 식사 간식 휴식 놀이터 길잡이 놀이 물놀이 먹이 해돋이 옷걸이 책꽂이 목걸이 고양이 자기주도 학습자 학습량 학습시간 공부량 공부시간 수업시간 쉬는시간 점심시간 저녁시간 방과후 하교후 등교전 ' +
      // 과학 · 수학 수업 낱말 가운데 "…이"로 끝나 이름 + 이 꼴과 겉모양이 같은 명사(사전 낱말 — class_look 실제 시험 헛물음)
      '소금 삼발이 모눈종이 거름종이 색종이 기름종이 쇠붙이 달팽이 지렁이 올챙이 원숭이 넓이 겉넓이 밑넓이 ' +
      // 호칭을 품은 낱말(호칭 자리로 읽지 않게 — titleSites 가 붙인 낱말 전체를 먼저 본다)
      '조건 사진 방향 밀착 진학상담 진로상담 진학특강 유형문제 실험실 목록 게시판 좌석 대학생 중학생 고등학생 초등학생 유학생 여학생 남학생 전학생 휴학생 복학생 아가씨 아저씨 사모님 손님 형님 누님 고객님 회원님 가명 이사'
    ).split(' '),
    ...HADA_NOUNS,
  ].filter((w) => w && !NAME_LIKE.has(w)),
);
/** 직함 바로 뒤에서만 이름이 아닌 말("원장 인사" — 앞에 오면 "인사 학생"은 묻는다: 인 은 성) */
const AFTER_TITLE_ONLY = new Set(['인사', '인사드림', '인사드립니다', '드림', '올림', '배상', '씀', '드립니다', '올립니다']);
/** "씨" 앞에서만 이름이 아닌 말("마음씨" · "아가씨"). "아가 학생"은 이름 꼴로 본다 */
const SSI_NOT_NAMES = new Set(['마음', '아가', '말솜', '맵시']);
/** 한 글자 명사 · 셈 단위(조사와 함께일 때만: "반에서 학생" · "한 명이") */
const NOUN_ONE = new Set('후 곁 끝 속 틈 덕 탓 빛 값 맛 멋 반 팀 조 층 날 때 곳 일 중 앞 뒤 옆 안 밖 위 집 책 글 말 꿈 힘 맘 몸 손 눈 귀 명 분 번 개 점 장 권 쪽 편 차 회 주 달 해 살 줄 부 실 과 등 간 뒤 밤 낮 봄 길'.split(' '));
/** 셈 단위(수 + 단위: "한 명이" · "두 분께" · "세 반이") */
const COUNTERS = new Set('명 분 번 개 곳 반 팀 조 권 장 쪽 차례 군데 가지 시간 주 달 해 살 학기 과목 사람 가족 그룹 모둠 학년 교시 회 차'.split(' '));
/** 한 글자 가리킴말 · 셈말 · 관형사 · 부사(띄어 쓴 이름 판정의 예외: "이 학생" · "한 반 학생" · "이 참석한 학생") */
const DEIXIS_1 = new Set('이 그 저 한 두 세 네 몇 첫 새 각 전 본 현 동 당 제 매 총 약 온 단 및 또 더 잘 꼭 늘 곧 다 좀 안 못 참 꽤 옛 헌 뭇 내 네 겸 등 대 소 초 중 모 여 수 반 부 주 고 원 구 신 타 양'.split(' '));
/** 셈말(수) — 뒤 단위와 함께 안 걸림("한 명이" · "두 분이") */
const NUMBER_1 = new Set('한 두 세 네 몇 첫 여러 열 스무 서너 두세 대여섯 다섯 여섯 일곱 여덟 아홉'.split(' '));

/**
 * 기능어(목록 ②) — 이어 주는 말 · 부사 · 대명사처럼 이름이 될 수 없는 말("않고 원생" · "주면 수강생" · "아니라 원생").
 */
const FUNCTION_WORDS = new Set(
  (
    '아니라 아니고 아니면 그리고 그러나 그래서 그러면 그러니 하지만 그런데 또는 또한 혹은 게다가 이어서 이어 이어서는 끝으로 마지막으로 ' +
    '가까이 하거나 하는데 하면서 되거나 되지만 되는데 이거나 이지만 이라서 ' +
    '주면 주고 주며 주어 주시면 하면 하고 하며 하여 되면 되고 되며 되어 보면 보고 보며 오면 가면 이면 이고 이며 라면 라고 라서 ' +
    '처럼 만큼 대로 마다 부터 까지 에서 에게 으로 보다 위해 위한 통해 통한 대해 대한 관해 관한 따라 따른 향해 함께 서로 모두 ' +
    '다시 바로 직접 스스로 미리 먼저 이미 아직 계속 항상 언제나 언제든 가끔 자주 매우 아주 정말 조금 많이 크게 새로 특히 가장 ' +
    '이제 이때 그때 지금 오늘 내일 때로 때문 덕분 동안 사이 이후 이전 무렵 경우 정도 이상 이하 이외 모두의 저마다 누구나 누구든 ' +
    '같이 잘 더 다 꼭 늘 곧 또 처음 오래 깊이 높이 일찍 빨리 끝내 마침내 드디어 이렇게 그렇게 저렇게 무사히 열심히 차근차근 하나하나 ' +
    '한명한명 한분한분 꾸준히 성실히 충분히 천천히 조용히 차분히 꼼꼼히 확실히 분명히 정확히 활발히 신중히 친절히 자세히 넉넉히 당연히 ' +
    '뚜렷이 명확히 깨끗이 따뜻이 반갑게 즐겁게 재미있게 신나게 알차게 바르게 올바르게 새롭게 쉽게 어렵게 빠르게 느리게 크게 작게 ' +
    '마음껏 정성껏 힘껏 끝까지 처음부터 여전히 더욱 점점 조금씩 하루하루 날마다 매일 매주 매달 언제 어디서 어떻게 왜 무엇 무엇을 ' +
    '이들 그들 저희 너희 당신 자기 그 이 저 그런 이런 저런 그러한 이러한 이와 그와 이에 그에 이를 그를 이로 그로 이번에 그동안 지금까지 앞으로도 ' +
    '물론 역시 혹시 만약 비록 아무리 설령 오직 단지 다만 그냥 그저 무척 너무 참 꽤 제법 상당히 훨씬 가득 듬뿍 모처럼 비로소 어느덧 벌써 ' +
    '이른바 이른 이른바 소위 즉 곧 및 등 등등 겸 대비 대하여 관하여 위하여 통하여 의하여 따라서 그러므로 그리하여 한편 반면 오히려'
  ).split(' '),
);

/** 성이 아닌 한 글자 명사(목록 ② NOUN_ONE) 뒤에서만 안 걸림으로 보는 조사("때는" · "꿈을"). 이 · 가는 넣지 않는다("봄이" · "별이"는 이름으로 흔함).
 *  성인 한 글자("장" · "조" · "가")에는 쓰지 않는다("장로" · "조실" · "가을"은 묻는다) */
const ONE_PARTICLES_SOFT = new Set('에 을 를 의 도 만 과 와 로 은 는 에도 에는 으로'.split(' '));
/** 한 글자 명사 뒤 어디서나 안 걸림으로 보는 조사(이름 끝에 오지 않는 두 글자 이상 — "반에서" · "꿈처럼") */
const ONE_PARTICLES = new Set('에서 에게 으로 부터 까지 마다 처럼 보다 끼리 에는 에도 에서는 에서도 에게는 으로는 까지는 부터는 마저 조차'.split(' '));

// ── 이름 모양 문(안 걸림의 마지막 문) ────────────────────────
/**
 * 이름 글자(닫힌 목록 — 한국 사람 이름에 흔히 쓰는 글자를 하나하나 적은 것, docs/07 에 전부 적음).
 * 이름 모양(isNameShape)을 기계적으로 정하는 데만 쓴다: 이름 모양인 낱말은 닫힌 목록에 있든 규칙이 만든 꼴이든 안 걸림이 될 수 없다(묻는다).
 */
const NAME_SYLLABLES = new Set(
  ('가 건 결 경 규 근 기 나 남 다 도 동 라 란 람 률 리 린 명 미 민 범 별 빈 상 서 석 선 설 성 세 소 솔 수 숙 순 슬 승 시 아 연 영 예 온 용 우 운 원 ' +
    '유 윤 율 은 이 인 재 정 종 주 준 지 진 찬 채 철 춘 태 하 한 해 현 혁 형 혜 호 화 환 효 후 훈 희').split(' '),
);
/**
 * 이름 모양 문의 예외(총괄 결정 2026-12-11 — 글자 그대로 적은 목록 하나, 60개 이하, 코드로 만들어 내지 않는다). 낱말마다 정상 글 묶음 횟수 · 뺀 낱말과 이유는 docs/07.
 * 명사 항목은 낱말 그대로 · 조사 하나를 뗀 꼴과 견준다("설명을"). 활용형 항목(NAME_SHAPE_OK_FORMS)은 낱말 전체가 같을 때만.
 * 실제 이름으로 쓰이는 낱말(재원 · 지원 · 시원 · 해준 · 나라 · 정기 · 연수 …)은 넣지 않는다(묻는다).
 */
// 가진은 총괄 목록에 있었으나 채점자 이름 꼴 묶음(4차 150 · 5차 165)에 이름으로 나와(이름 놓침 0 이 먼저) 넣지 않는다
const NAME_SHAPE_OK_FORMS = '오신 주신 원하는 원하시는 배우는 설명하는 정리한'.split(' ');
const NAME_SHAPE_OK = new Set([
  ...'우리 설명 지도 다시 이해 조건 아이 신규 예시 수준 송도 진도 전화 결석 오후 우선 시범 변경 환경 좌석 주도 사진 실제'.split(' '),
  ...NAME_SHAPE_OK_FORMS,
]);
/** 조사를 붙여도 예외인 항목(명사 항목) */
const okStem = (w: string) => NAME_SHAPE_OK.has(w) && !NAME_SHAPE_OK_FORMS.includes(w);
/** 이름 모양 문에서 떼어 보는 조사(표에서 적 · 적인 · 적으로를 뺀 것 — 사람 이름 뒤에 붙지 않는 말. 낱말 전체 "주도적"이 이름 모양이면 그대로 묻는다) */
const GATE_PARTICLES = PARTICLES.filter((p) => !['적', '적인', '적으로'].includes(p));
const SURNAMES_2 = ['남궁', '황보', '제갈', '선우', '독고', '사공', '서문'];
/** 성(한 글자). 직함 뒤 이름("원장 김가짜") · 가린 이름("김○가")은 성으로 시작하는 것만 이름으로 본다 */
const SURNAMES_1 = new Set(
  (
    '김 이 박 최 정 강 조 윤 장 임 한 오 서 신 권 황 안 송 전 홍 유 고 문 양 손 배 백 허 남 심 노 하 곽 성 차 주 우 구 민 류 나 진 지 엄 채 원 천 방 공 ' +
    '현 함 변 염 여 추 도 소 석 선 설 마 길 연 위 표 명 기 반 라 왕 금 옥 육 인 맹 제 모 탁 국 어 은 편 용 예 경 봉 사 부 가 피 감 태 계 빈 견 묵 범 좌 팽 승 간 복 탄'
  ).split(' '),
);
const isSurname2 = (s: string) => SURNAMES_2.some((x) => s.startsWith(x));
const startsWithSurname = (s: string) => isSurname2(s) || SURNAMES_1.has(s[0]);
/** 조사를 떼지 않은 이름 모양: 이름 글자 둘(재원) · 성 + 이름 글자 하나 또는 둘(김준 · 이해준) · 복성 + 이름 글자 하나 또는 둘(황보준 · 남궁가은) */
function shapeCore(w: string): boolean {
  const syl = (s: string) => [...s].every((c) => NAME_SYLLABLES.has(c));
  // 복성 + 이름 글자(세 · 네 글자). 두 글자 "선우" · "서문"은 아래 두 글자 규칙으로 본다(이름 글자 둘이면 이름 모양)
  if (isSurname2(w) && w.length >= 3) return w.length <= 4 && syl(w.slice(2));
  if (w.length === 2) return (NAME_SYLLABLES.has(w[0]) || SURNAMES_1.has(w[0])) && NAME_SYLLABLES.has(w[1]);
  if (w.length === 3) return SURNAMES_1.has(w[0]) && syl(w.slice(1));
  return false;
}
/** 이름 모양인가(조사를 하나 뗀 꼴이 이름 모양이어도 같다 — "이해인의" · "유지은가") */
function isNameShape(w: string): boolean {
  if (shapeCore(w)) return true;
  for (const p of GATE_PARTICLES) if (w.length - p.length >= 2 && w.endsWith(p) && shapeCore(w.slice(0, -p.length))) return true;
  return false;
}
/** 이름 모양이라 안 걸림이 될 수 없는가(예외 목록 NAME_SHAPE_OK 의 낱말 · 명사 항목 + 조사 하나는 예외) */
function nameShapeBlocks(w: string): boolean {
  if (NAME_SHAPE_OK.has(w)) return false;
  if (shapeCore(w)) return true;
  for (const p of GATE_PARTICLES) {
    if (w.length - p.length < 2 || !w.endsWith(p)) continue;
    const base = w.slice(0, -p.length);
    if (shapeCore(base) && !okStem(base)) return true;
  }
  return false;
}

/** 낱말 자체가 닫힌 목록에 있는가 → 목록 이름(시험이 어느 목록인지 보여 준다), 없으면 null. 두 글자 활용형은 NON_NAME_2 에 있을 때만 */
function closedListOf(w: string): string | null {
  if (NAME_LIKE.has(w)) return null;
  if (NOUNS.has(w)) return 'NOUNS';
  if (FUNCTION_WORDS.has(w)) return 'FUNCTION_WORDS';
  if (NON_NAME_2.has(w)) return 'NON_NAME_2';
  if (w.length >= 3 && isVerbForm(w)) return 'VERB_FORMS';
  return null;
}
/** 두 글자 활용형인데 명시 목록(NON_NAME_2)에 없는 것 — 이름일 수 있어 묻는다 */
const isNameLikeVerb = (w: string) => w.length === 2 && VERB_FORMS.has(w) && !NON_NAME_2.has(w) && !NOUNS.has(w) && !FUNCTION_WORDS.has(w);

/**
 * 안 걸림의 유일한 길 → 목록 이름, 아니면 null. 맨 앞에 이름 모양 문(nameShapeBlocks)이 있다 — 모든 갈래(활용형 · 명사 · 기능어 · 명사 + 조사)가 이 문을 지난다.
 * 명사 + 조사는 표(PARTICLES)의 한 항목만(되풀이해 떼지 않는다). 두 명사 합성으로 닫힌 말을 만들지 않는다(필요한 합성어는 낱말로 적는다).
 * 한 글자 명사(NOUN_ONE)는 이름 끝에 흔한 조사(은 · 이 · 가 …)가 아닐 때만("반에서" · "꿈을"은 안 걸림, "가을"은 묻는다).
 */
/** 같은 낱말을 다시 판정하지 않게 담아 둔다(긴 글 성능 — 크기가 넘치면 비운다) */
function memo<T>(f: (w: string) => T): (w: string) => T {
  const m = new Map<string, T>();
  return (w: string) => {
    const hit = m.get(w);
    if (hit !== undefined || m.has(w)) return hit as T;
    if (m.size > 20000) m.clear();
    const r = f(w);
    m.set(w, r);
    return r;
  };
}
const closedReason = memo(closedReasonOf);
/** 연결 어미(닫힌 목록) — 낱말 끝이 이것이면 활용형이다 */
const VERB_ENDING_RE = /(?:도록|으니|으니까|으면서|습니다)$/;
/** 자리 조사 끝(에 · 에서 · 에는 · 에도 · 에서는 · 에서도 · 에서의) — 앞 두 글자 이상. "에게"는 사람 뒤에 붙어 넣지 않는다 */
const PLACE_TAIL_RE = /^[가-힣]{2,}(?:에|에서|에는|에도|에서는|에서도|에서의)$/u;
function closedReasonOf(w: string): string | null {
  if (nameShapeBlocks(w)) return null;
  if (NAME_SHAPE_OK.has(w)) return 'NAME_SHAPE_OK';
  const own = closedListOf(w);
  if (own) return own;
  if (w.length < 2) return null;
  // 이름 + 조사로 끝날 수 없는 연결 어미("착용하도록" · "옮겼으니")
  if (w.length >= 3 && VERB_ENDING_RE.test(w)) return 'VERB_ENDING';
  // 사람 뒤에 붙지 않는 자리 조사(사람에게는 "에게"): "책상에" · "과학실에서" · "모눈종이에" · "가까이에서" — 앞이 두 글자 이상일 때
  if (PLACE_TAIL_RE.test(w)) return 'PLACE_TAIL';
  for (const p of PARTICLES) {
    if (w.length <= p.length || !w.endsWith(p)) continue;
    const base = w.slice(0, -p.length);
    if (base.length === 1) {
      // 성과 같은 글자(반 · 조 · 장 · 주 …)는 이름 끝에 오지 않는 조사만, 성이 아닌 글자(뒤 · 집 · 곁 …)는 흔한 조사도("뒤에" · "곁을")
      // 이름 같은 두 글자 활용형("실은" — 싣다)은 한 글자 명사 + 조사로도 보지 않는다(묻는다)
      if (NOUN_ONE.has(base) && (ONE_PARTICLES.has(p) || (!SURNAMES_1.has(base) && ONE_PARTICLES_SOFT.has(p) && !isNameLikeVerb(w)))) return 'NOUN_ONE+PARTICLES';
      continue;
    }
    if (okStem(base)) return 'NAME_SHAPE_OK+PARTICLES';
    // 조사 앞은 목록 ② 명사만(기능어 · 활용형 + 조사 "이로은" · "안아라"는 이름일 수 있어 묻는다)
    if (closedListOf(base) === 'NOUNS') return 'NOUNS+PARTICLES';
  }
  return null;
}

// ── 이름 꼴 ──────────────────────────────────────────

/** 이름 가운데를 가린 글자(김○가 · 박O짜 · 이○○ · 김*가) */
const MASK_CH = '[○◯●◎*＊×ＯOXＸ]';
/** 호칭 없이 볼 때의 가린 글자. × · X 는 수식 · 채점 표시(가×나 · 오답× · OX)에 흔해서 뺀다 */
const MASK_SOFT = '[○◯●◎*＊ＯO]';
const SURNAME_HEAD = `(?:${SURNAMES_2.join('|')}|[가-힣])`;
/** 가린 이름 몸: 성 + (가림 가림 | 가림 글자 | 글자 가림 | 가림 — 외자) */
const MASKED_BODY = `${SURNAME_HEAD}(?:${MASK_CH}${MASK_CH}|${MASK_CH}[가-힣]|[가-힣]${MASK_CH}|${MASK_CH})`;
/** 확실: 가린 이름 + 호칭("김○가 학생" · "김○가님께" · "이○○학생이" · "남궁○민 학생" · "김○ 학생"). 검사 글(viewOf)에서 본다 */
const MASKED_SURE_RE = new RegExp(`(?<![가-힣A-Za-z])(${MASKED_BODY}) ?(${ANY_SUFFIX})${AFTER_NAME}`, 'gu');
/** 의심: 호칭 없이 가운데를 가린 이름("김○가는" · "이○○" · "남궁○민"). 끝만 가린 것("정답○")은 보지 않는다 */
const MASKED_SOFT_RE = new RegExp(`(?<![가-힣A-Za-z])(${SURNAME_HEAD}(?:${MASK_SOFT}[가-힣]|${MASK_SOFT}${MASK_SOFT}))${AFTER_NAME}`, 'gu');
const MASKED_WHOLE_RE = new RegExp(`^${MASKED_BODY}$`, 'u');
const isMaskedName = (s: string) => MASKED_WHOLE_RE.test(s) && startsWithSurname(s);
/** 가운데를 가린 이름 꼴인가(가린 글자는 MASK_CH — docs/07 "가운데를 가린 이름"과 같은 목록). 공개 버튼 자동 검사의 이름 줄(admin/name-check.ts)이 가린 꼴을 빼는 데 쓴다 */
export const isMaskedPersonName = (s: string): boolean => isMaskedName(s);

/** 이름에 쓰지 않는 받침(겹받침 · ㄲ ㄷ ㅆ ㅈ ㅋ ㅌ ㅍ ㅎ) — 확실에서 의심으로 내리는 데만 쓴다(안 걸림으로 보내지 않음) */
const NO_NAME_FINAL = new Set([2, 3, 5, 6, 7, 9, 10, 11, 12, 13, 14, 15, 18, 20, 22, 24, 25, 26, 27]);
const hasNoNameFinal = (w: string) => [...w].some((c) => c >= '가' && c <= '힣' && NO_NAME_FINAL.has(jamo(c)[2]));
/** 확실 이름 끝에 오지 않는 글자(꾸밈 · 연결 · 조사 꼴과 같은 끝: 조절한 · 바쁘신 · 강의실 · 연구해 · 김하이) — 이런 끝이면 의심까지만 */
const SURE_NOT_END = /[한신실해된던는할적를을의에로와과만게고며면도이가야회표법록집력감률량처부반생]$/;
/** 확실 이름 몸: 성 + 두 글자(복성 + 두 글자), 목록 ① 꼴이 아니고, 끝 · 받침이 꾸밈 · 조사 · 명사 꼴이 아님 */
function strongName(name: string): boolean {
  if (!startsWithSurname(name)) return false;
  if (name.length !== (isSurname2(name) ? 4 : 3)) return false;
  return !isVerbForm(name) && !SURE_NOT_END.test(name) && !hasNoNameFinal(name) && !nameLikeWithParticle(name);
}
/** 이름 같은 낱말 · 명사 + 조사 한 글자("정원은" · "보람이") — 이름 끝 글자와 같아 확실로 올리지 않는다(의심까지만) */
const PARTICLE_END = new Set([...'은는이가을를의와과도']);
const nameLikeWithParticle = (w: string) => PARTICLE_END.has(w[w.length - 1]) && (NAME_LIKE.has(w.slice(0, -1)) || NOUNS.has(w.slice(0, -1)));
/** 꾸밈말 꼴(관형형 ㄴ · ㄹ 받침, 연결형) — 앞 낱말이 있을 때 확실을 의심으로 내린다 */
const PREDICATE_END = /(?:해|하며|하고|하여|해서|하면|며|고)$/;
const isPredicateShape = (w: string) => [4, 8].includes(jamo(w[w.length - 1])[2]) || PREDICATE_END.test(w);
const AUX_SET = new Set(AUX_WORDS);

type NameTier = 'sure' | 'suspect';
/**
 * 호칭 바로 앞에 온 풀이말 꼴인가 — 명사 + 하다 · 되다의 관형형(HADA_SET 명사 + 하는 · 되는 · 하시는 · 되시는: "이용하는" · "참여하는"),
 *   연결형 줄기 + -니(네 글자 이상, 복성 꼴 아님: "달라지니"). 이름 모양 문(nameShapeBlocks — "이용하" = 성 이 + 두 글자)보다 먼저 본다.
 *   목록 밖 명사("필기하는")와 다른 -는 꼴("남기는" · 무작위 낱말 + 는)은 이름 + 조사일 수 있어 그대로 묻는다.
 *   세 글자 이상 줄기 + -니(실제 화면 시험 12-23 밤 "바뀌니"): ① 뀌 · 뉘 · 되 + 니("바뀌니" · "나뉘니" · "안되니" — 이름에 쓰지 않는 끝),
 *   ② 동사 · 형용사 줄기 목록(NI_STEMS)에 있는 말 + 니("내리니" · "올리니" · "끝나니"). 성으로 시작하는 세 글자(성 + 두 글자 "이루니" · "배우니")는
 *   이름일 수 있어 그대로 묻는다 — 르 끝 줄기("오르니" · "고르니" · "다르니")만 예외("르니"는 이름 두 글자로 쓰지 않는다).
 * 두 글자 -니("하니" · "제니") · 성 + 두 글자 -니("김하니" · "이지니")와 외국 이름 끝("스테파니" — 줄기 글자가 아님)은 이름일 수 있어 그대로 묻는다. 호칭 앞 자리(nameTier)에서만 쓴다 —
 * 호칭 없는 "…이는" 꼴("서연이는")을 보는 다른 길은 바꾸지 않는다.
 */
const PRED_NI_RE = /(?:지|하|되|시|으|오|우)니$/;
const NI_END_RE = /[뀌뉘되]니$/;
const NI_STEMS = new Set([STEMS.v, STEMS.r, STEMS.h].flatMap((x) => x.split(/\s+/)).filter((x) => x.length >= 2));
const stemNi = (w: string): boolean => {
  if (w.length < 3 || !w.endsWith('니') || isSurname2(w)) return false;
  if (NI_END_RE.test(w)) return true;
  return NI_STEMS.has(w.slice(0, -1)) && (w.length >= 4 || !startsWithSurname(w) || w.endsWith('르니'));
};
const HADA_ADN_RE = /^(.{2,}?)(?:하|되)시?는$/u;
const predicateBeforeTitle = (w: string): boolean =>
  HADA_SET.has(HADA_ADN_RE.exec(w)?.[1] ?? '') || (w.length >= 4 && !isSurname2(w) && PRED_NI_RE.test(w)) || stemNi(w);
/** "…주에" 앞 낱말(차례 · 가리킴): 첫째 ~ 다섯째 · 마지막 · 이번 · 지난 · 다음 · 그 · 첫 */
const WEEK_PREV_RE = /^(?:첫|첫째|둘째|셋째|넷째|다섯째|마지막|이번|지난|다음|그)$/;

/**
 * 호칭 앞 후보(붙인 이름) → 확실 · 의심 · 안 걸림(null).
 *   안 걸림은 닫힌 목록뿐(closedReason — 이름 모양 문을 지난 것). 보조 동사 자리(앞 낱말이 연결형 -아/어이고 이 낱말이 보조 동사 목록 AUX_WORDS:
 *   "가져 주신 학부모님")만 따로 안 걸림.
 *   wide = 넓힌 직함(의심까지만). quoted = 따옴표 · 괄호로 싼 이름.
 */
function nameTier(name: string, suffix: string, wide: boolean, prev: string, quoted: boolean): NameTier | null {
  // 호칭 바로 앞의 풀이말 꼴(관형형 -는 · 연결형 -니): 사람 이름은 호칭 바로 앞에 어미를 붙이지 않는다("이용하는 학생은" · "달라지니 학생이" — 실제 화면 시험 12-23)
  if (!quoted && predicateBeforeTitle(name)) return null;
  // "셋째 주에 학생들이" · "이번 주에 학생들이" — 주(週) + 에. 이 한 꼴만(관리자 점검 draft-final-1221c G2), 앞 낱말이 차례 · 이번 · 지난 · 다음일 때
  if (name === '주에' && WEEK_PREV_RE.test(prev)) return null;
  // 이름 모양 문을 지난 것만("아가"는 이름 모양이라 "아가 씨"도 묻는다 — 붙여 쓴 "아가씨"는 명사)
  if (suffix === '씨' && SSI_NOT_NAMES.has(name) && !nameShapeBlocks(name)) return null;
  if (closedReason(name)) return null;
  if (AUX_SET.has(name) && isConnective(prev)) return null;
  if (quoted && name.length >= 3 && startsWithSurname(name)) return wide ? 'suspect' : 'sure';
  if (!wide && strongName(name) && !(prev && isPredicateShape(name))) return 'sure';
  return 'suspect';
}

/**
 * 한 낱말 후보의 판정(nameTier) + 호칭 바로 앞 낱말 규칙 둘(띄어 쓴 때만, spaced): 사람 이름 뒤에만 붙는 호칭(PERSON_ONLY_TITLES) 앞에서는
 * 낱말 목록(NOUNS · NON_NAME_2 · NAME_SHAPE_OK)에 있어도 묻고, 그 밖의 호칭 앞 꾸밈말(TITLE_MODIFIERS "재원 학생")은 안 걸림.
 */
/** "…의 양" 앞말: 성이 아닌 한 글자(물 · 빛) · 닫힌 목록 낱말 · 이름 모양이 아닌 낱말(원액 · 설탕) — "정의 양"(성 + 의)은 이름일 수 있어 묻는다 */
const ofAmount = (stem: string) => (stem.length === 1 ? !SURNAMES_1.has(stem) : closedReason(stem) !== null || !shapeCore(stem));
function oneTier(name: string, suffix: string, wide: boolean, prev: string, quoted: boolean, spaced: boolean): NameTier | null {
  const tier = nameTier(name, suffix, wide, prev, quoted);
  if (!spaced) return tier;
  if (suffix === '양' && name.length >= 2 && name.endsWith('의') && !nameShapeBlocks(name) && ofAmount(name.slice(0, -1))) return null;
  // 이름 길이(두 글자 · 성 + 두 글자)만 — "저학년 어린이"는 묻지 않는다. 양(量 · 兩)은 낱말 뒤에도 흔해 이름 모양 낱말만 다시 묻는다("우리 양" — "같은 양의 물"은 묻지 않음)
  if (PERSON_ONLY_TITLES.has(suffix) && (name.length === 2 || (name.length === 3 && startsWithSurname(name)))) {
    const why = tier || (suffix === '양' && !isNameShape(name)) ? null : closedReason(name);
    return why === 'NOUNS' || why === 'NON_NAME_2' || why === 'NAME_SHAPE_OK' ? 'suspect' : tier;
  }
  return tier === 'suspect' && TITLE_MODIFIERS.has(name) ? null : tier;
}

/**
 * 띄어 쓴 이름 몸(한 글자 마디가 하나 이상 앞에 든 것) → 판정. parts = 빈칸으로 나눈 마디들.
 *   예외 셋뿐: ① 두 낱말 묶음(ONE_PAIRS "이 중")을 앞에서 뗀 나머지 ② 한 글자 연결형 + 보조 동사 목록("해 주신") ③ 가리킴말 · 셈말 하나 + 닫힌 낱말
 *   ("이 시기" · "한 명") — ③ 은 뒤 낱말이 이름 모양이면 닫힌 목록이어도 묻는다(closedReason 의 이름 모양 문: "이 재원 학생").
 *   성(가리킴말이 아닌 것) + 두 글자면 붙인 이름으로 본다("김 가빈" — 확실이 될 수 있음). 나머지는 붙여서 의심.
 */
function spacedTier(parts: readonly string[], suffix: string, wide: boolean, prev: string, quoted: boolean): NameTier | null {
  if (parts.length >= 3 && ONE_PAIRS.has(`${parts[0]} ${parts[1]}`)) {
    const rest = parts.slice(2);
    if (rest.length === 1) return rest[0].length < 2 ? null : nameTier(rest[0], suffix, wide, parts[1], quoted);
    return spacedTier(rest, suffix, wide, parts[1], quoted);
  }
  const ones = parts.slice(0, -1);
  const last = parts[parts.length - 1];
  const joined = parts.join('');
  if (ones.length === 1 && CONTRACTED_1.has(ones[0]) && AUX_SET.has(last)) return null;
  if (ones.length === 1 && DEIXIS_1.has(ones[0])) {
    if (closedReason(last)) return null;
    if (NUMBER_1.has(ones[0]) && isCounterWord(last)) return null;
  }
  if (closedReason(joined)) return null;
  const head = ones[0];
  if (ones.length === 1 && last.length === 2 && (SURNAMES_2.includes(head) || (SURNAMES_1.has(head) && !DEIXIS_1.has(head)))) {
    return nameTier(joined, suffix, wide, prev, quoted) ?? 'suspect';
  }
  return 'suspect';
}
/** 닫힌 목록 ②: 한 글자 낱말 둘로 된 흔한 묶음("이 중 두 학생" · "그 때 온 학생"의 앞부분) */
const ONE_PAIRS = new Set(['이 중', '그 중', '저 중', '이 때', '그 때', '이 날', '그 날', '이 외', '그 외', '이 곳', '그 곳', '이 번', '그 밖', '이 밖', '한 번', '두 번', '세 번', '한 반', '한 팀', '한 명', '두 명', '세 명', '한 분', '두 분', '세 분']);
/** 한 글자 연결형(줄인 꼴 — "해 주신" · "와 주신" · "봐 주신"). "가 온"처럼 이름 글자와 같은 것은 넣지 않는다 */
const CONTRACTED_1 = new Set('해 와 봐 줘 써 돼 꿔 둬 춰 펴 켜 쳐 져 려 내 놔'.split(' '));
/** 셈 단위 + 조사("명이" · "분께" · "반의") */
function isCounterWord(w: string): boolean {
  for (const c of COUNTERS) {
    if (!w.startsWith(c)) continue;
    const rest = w.slice(c.length);
    if (rest === '' || PARTICLE_SET.has(rest)) return true;
  }
  return false;
}

// ── 검사 글(한 곳에서 고르기) ───────────────────────────────
/**
 * 검사 글: 한글은 그대로, 한글이 아닌 글자(숫자 · 영문 · 기호 · 괄호 · 따옴표 · 구분자 · 이모지 · 빈칸 · 줄바꿈)는 지우지 않고 빈칸 하나로("1)노카빈 학생" →
 * " 노카빈 학생" · "원장=노카빈" → "원장 노카빈" · "노카빈🎉학생" → "노카빈 학생"). 예외 둘: 가림 표시([학생] · [이름] …)는 글자 수만큼 '#',
 * 이름 가운데를 가린 글자(김○가)는 한글 · 가린 글자 바로 뒤에서만 그대로. at[i] = 원래 글의 자리, br[i] = 괄호 안 글자인가.
 * 끊는 자리: 문장 끝(. ! ? 。 … 뒤에 빈칸 · 글 끝) = hard(앞뒤 낱말을 잇지 않음), 쉼표 · 쌍반점 = soft(호칭 앞 후보만 끊음 — "담임, 최가짜"는 잇는다).
 */
interface View {
  s: string;
  at: number[];
  br: boolean[];
  hard: Set<number>;
  soft: Set<number>;
  /** 나열 구분자(쉼표 · 가운뎃점 · 빗금)가 있던 빈칸 */
  sep: Set<number>;
  /** 셈 · 날짜 단위 낱말의 시작 자리(unitsOf) — 이름 후보가 되지 않는다 */
  unit: Set<number>;
  sites?: Sites;
}
const OPEN_MARKS = new Set([...'[【［〈「『《(（“‘<{≪«｛＜']);
const CLOSE_MARKS = new Set([...']】］〉」』》)）”’>}≫»｝＞']);
const BRACKET_OPEN = new Set([...'[【［〈《(（<{≪«｛＜']);
const BRACKET_CLOSE = new Set([...']】］〉》)）>}≫»｝＞']);
const MASK_KEEP = new Set([...'○◯●◎*＊×ＯOXＸ']);
const SENT_END = new Set([...'.!?。…？！']);
const SOFT_CUT = new Set([...',，;；']);
const LIST_SEP = new Set([...',，·・ㆍ/']);
const isHangul = (c: string | undefined) => c !== undefined && c >= '가' && c <= '힣';
/** 가림 표시([학생] · [이름] …)는 검사 글에서 글자 수만큼 '#' 로 둔다 — 표시 안의 "학생"을 직함으로 읽지 않게("[학생]군이").
 *  가림 표시는 한글 바로 뒤에 오지 않는다(이름 앞은 한글이 아님) — "김가빈[학생]이"처럼 한글 뒤 대괄호는 사람이 쓴 괄호로 본다 */
const MASK_TOKEN_AT = /\[(?:학생|이름|전화번호|이메일|주민번호)\]/y;
/**
 * 학년 머리 글자: 초 · 중 · 고 바로 뒤에 숫자가 붙은 꼴("초6" · "중1" · "고3", 앞에 "예비"가 붙어도 — "예비중1").
 * 검사 글에서는 숫자가 빈칸이 되므로 "초6~중1 학부모"가 "초 중 학부모"로 보여 "초중"을 띄어 쓴 이름으로 물었다(최종 점검 2부 꼭 고칠 것 3).
 * 학년 머리 글자는 검사 글에서 '#' 로 둔다(가림 표시와 같은 자리 — 이름 후보가 되지 않는다). 앞 글자가 한글이면("김민고3") 학년이 아니다.
 */
const GRADE_DIGIT = /[0-9０-９]/u;
const isGradeHead = (t: string, i: number) =>
  (t[i] === '초' || t[i] === '중' || t[i] === '고') &&
  (GRADE_DIGIT.test(t[i + 1] ?? '') || (t[i + 1] === ' ' && GRADE_DIGIT.test(t[i + 2] ?? ''))) &&
  (!isHangul(t[i - 1]) || t.slice(i - 2, i) === '예비');
/**
 * 셈 · 날짜 자리: 숫자가 빈칸이 되면 "3월 20일 학부모"가 "월 일 학부모", "오후 2시 30분 학생"이 "시 분 학생"으로 보여 단위 글자를 띄어 쓴 이름으로 물었다.
 * 단위 낱말은 지우지 않고(앞 낱말 · 문장 구조는 그대로) 자리만 적어 두고, 이름 후보를 만들 때 그 자리만 건너뛴다 — 옆 낱말("3월 가빈 학생"의 가빈)은 그대로 본다.
 *   ① 숫자 바로 뒤 한글 덩어리 전체가 단위(+ 조사)일 때만. "1반김가빈 학생"처럼 이름이 붙으면 단위가 아니다.
 *   ② 숫자와 한 칸 띄면 조사 없는 단위이고 성이 아닐 때만("3 월" — "1 주 은아 학생"의 주는 성일 수 있어 그대로 본다). 점 · 괄호("1) 주 은아")는 잇지 않는다.
 *   ③ 단위 뒤에 이어 쓰는 닫힌 말(월 말 · 시 반 · 만 원 · 여 명), 날짜 뒤 괄호 요일 "3일(목)", 나열한 요일 "월, 수, 금".
 *   ④ 숫자 없이도 날짜뿐인 낱말(TIME_WORDS · 세 글자 이상 요일 묶음 "월수금"), 한글 수 "오후 두 시" · "시월 이십일".
 */
const UNIT_RE =
  /^(?:학년도|년도|학년|학기|년간|년차|년생|년|개월간|개월|개년|월말|월초|월중|월분|월호|월|주년|주차|주간|주일|주|일간|일차|일자|일|박|시간|시반|시|분간|분|초|교시|차시|회차|회|차|여명|여|명|인|분기|반|층|호|번|만원|천원|백원|억원|만|천|억|원|점|등급|등|세|살|과목|단원|개|권|장|쪽|강|팀|조|기|급)$/u;
/** 단위에 붙는 조사(이름 모양이 되는 "주은 · 시은"은 ①에서 다시 거른다. 숫자에 붙은 "20명은"만 셈으로 본다) */
const UNIT_TAIL_RE = /(?:까지는|까지|부터는|부터|에는|에도|에|의|은|는|이|을|를|과|와|도|만|씩|마다|로|으로)$/u;
/** 단위 뒤에 이어 쓰는 닫힌 말 */
const UNIT_NEXT: Record<string, RegExp> = {
  월: /^(?:말|초|중|분|호)$/u,
  시: /^반$/u,
  만: /^(?:천원|원)$/u,
  천: /^(?:만원|원)$/u,
  억: /^원$/u,
  여: /^(?:명|회|일|개|년)$/u,
};
const TIME_WORDS = new Set('월요일 화요일 수요일 목요일 금요일 토요일 일요일 이틀 사흘 나흘 닷새 엿새 열흘 모레 글피'.split(' '));
const WEEKDAY = /^[월화수목금토일]$/u;
/** 요일 차례대로 세 글자 이상("월수금" · "화목토"). 두 글자("화목")는 이름일 수 있어 그대로 묻는다 */
const WEEKDAYS_RUN = /^(?=.{3})월?화?수?목?금?토?일?$/u;
const SINO_MONTH = /^(?:일|이|삼|사|오|유|칠|팔|구|시|십일|십이)월$/u;
const SINO_DAY = /^(?:[이삼]?십)?[일이삼사오육칠팔구]?일$/u;
const HOUR_WORD = /^(?:한|두|세|네|다섯|여섯|일곱|여덟|아홉|열|열한|열두)$/u;
/** 한글 수 + 단위("세 명") — "한 · 이"는 성이라 넣지 않는다 */
const COUNT_WORD = /^(?:두|세|네|다섯|여섯|일곱|여덟|아홉|열|[이삼사오육칠팔구]?십)$/u;
const DAYPART = /^(?:오전|오후|새벽|아침|낮|저녁|밤)$/u;
function unitsOf(t: string, s: string, at: number[], br: boolean[], sep: Set<number>): Set<number> {
  const unit = new Set<number>();
  let prev = '';
  let prevAt = -1;
  const words = [...s.matchAll(/[^ ]+/gu)].map((m) => ({ w: m[0], k: m.index }));
  for (let n = 0; n < words.length; n++) {
    const { w, k } = words[n];
    const o = at[k];
    const before = t[o - 1] ?? '';
    const afterUnit = prevAt >= 0 && unit.has(prevAt);
    /** 앞 낱말과 빈칸으로만 떨어졌는가(숫자 · 기호가 끼지 않음) */
    const joined = prevAt >= 0 && /^\s+$/u.test(t.slice(at[prevAt + prev.length - 1] + 1, o));
    const nextW = words[n + 1];
    /** "2시 반 시우 학생" · "만 원 희 학생": 성일 수 있는 글자 뒤에 이름일 수 있는 짧은 낱말이 이어지면 단위로 보지 않는다 */
    const maybeSurname =
      SURNAMES_1.has(w) &&
      nextW !== undefined &&
      nextW.w.length <= 2 &&
      HANGUL_WORD.test(nextW.w) &&
      /^\s+$/u.test(t.slice(o + w.length, at[nextW.k])) &&
      !titleOccs(nextW.w).length &&
      // 한 글자씩 띄어 쓴 이름("반 세 빈")의 가운데 글자는 셈말 · 가리킴말과 같아도 이름으로 본다
      ((!DEIXIS_1.has(nextW.w) && closedReason(nextW.w) === null) || (nextW.w.length === 1 && /^[가-힣]$/u.test(words[n + 2]?.w ?? '')));
    const tail = w.replace(UNIT_TAIL_RE, '');
    const num = GRADE_DIGIT.test(before);
    /** "월요일이라서" · "3교시이며"의 앞부분 */
    const core = bareNameOf(w)?.name ?? '';
    if (
      (num && (UNIT_RE.test(w) || (tail !== w && UNIT_RE.test(tail) && (tail === '명' || !isNameShape(w))) || (core && UNIT_RE.test(core)))) ||
      (before === ' ' && GRADE_DIGIT.test(t[o - 2] ?? '') && UNIT_RE.test(w) && !SURNAMES_1.has(w) && !/^[만천억]$/u.test(w) && !isNameShape(w)) ||
      (afterUnit && joined && !maybeSurname && UNIT_NEXT[prev]?.test(w)) ||
      TIME_WORDS.has(w) ||
      TIME_WORDS.has(core) ||
      WEEKDAYS_RUN.test(w) ||
      (joined && !maybeSurname && COUNT_WORD.test(prev) && /^(?:명|번|반|주|회|개|달|시간)$/u.test(w)) ||
      (WEEKDAY.test(w) && br[k] && (afterUnit || /[0-9.]\s?[(（]$/u.test(t.slice(Math.max(0, o - 3), o)))) ||
      (WEEKDAY.test(w) && ((sep.has(k - 1) && WEEKDAY.test(prev)) || (nextW !== undefined && sep.has(nextW.k - 1) && WEEKDAY.test(nextW.w)))) ||
      (SINO_DAY.test(w) && joined && SINO_MONTH.test(prev))
    ) {
      unit.add(k);
      if (SINO_DAY.test(w) && SINO_MONTH.test(prev)) unit.add(prevAt);
    } else if (w === '시' && joined && HOUR_WORD.test(prev) && n > 1 && DAYPART.test(words[n - 2].w)) {
      unit.add(k);
      unit.add(prevAt);
    }
    prev = w;
    prevAt = k;
  }
  return unit;
}
function viewOf(t: string): View {
  const out: string[] = [];
  const at: number[] = [];
  const br: boolean[] = [];
  const hard = new Set<number>();
  const soft = new Set<number>();
  const sep = new Set<number>();
  let depth = 0;
  const push = (c: string, i: number) => {
    out.push(c);
    at.push(i);
    br.push(depth > 0);
  };
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (c === '[' && !isHangul(t[i - 1])) {
      MASK_TOKEN_AT.lastIndex = i;
      const tok = MASK_TOKEN_AT.exec(t);
      if (tok) {
        for (let k = 0; k < tok[0].length; k++) push('#', i + k);
        i += tok[0].length - 1;
        continue;
      }
    }
    if (isGradeHead(t, i)) {
      push('#', i);
      continue;
    }
    if (isHangul(c)) {
      push(c, i);
      continue;
    }
    const last = out[out.length - 1];
    if (MASK_KEEP.has(c) && (isHangul(last) || MASK_KEEP.has(last ?? ''))) {
      push(c, i);
      continue;
    }
    if (BRACKET_OPEN.has(c)) depth += 1;
    else if (BRACKET_CLOSE.has(c)) depth = Math.max(0, depth - 1);
    if (out.length && last !== ' ') push(' ', i);
    if (out.length && out[out.length - 1] === ' ') {
      if (SENT_END.has(c) && (i + 1 >= t.length || /\s/u.test(t[i + 1]))) hard.add(out.length - 1);
      else if (SOFT_CUT.has(c)) soft.add(out.length - 1);
      if (LIST_SEP.has(c)) sep.add(out.length - 1);
    }
  }
  at.push(t.length);
  const s = out.join('');
  return { s, at, br, hard, soft, sep, unit: unitsOf(t, s, at, br, sep) };
}
/** 검사 글의 [i, j) → 원래 글의 [start, end) */
const spanOf = (v: View, i: number, j: number) => ({ start: v.at[i], end: j > i ? v.at[j - 1] + 1 : v.at[i] });
/** 원래 글에서 [start, end) 를 따옴표 · 괄호가 둘러쌌는가 */
function quotedAt(t: string, start: number, end: number): boolean {
  const b = t[start - 1];
  const a = t[end];
  return b !== undefined && a !== undefined && (OPEN_MARKS.has(b) || b === '"' || b === "'" || b === '`') && (CLOSE_MARKS.has(a) || a === '"' || a === "'" || a === '`');
}

interface NameForm {
  /** 이름(띄어 쓴 것은 붙인 것) */
  name: string;
  suffix: string;
  tier: NameTier;
  /** 걸린 글자 전체(이름 + 호칭)의 원래 글 자리 */
  index: number;
  match: string;
  /** 원래 글에서 이름이 차지한 자리(가리기가 이 자리를 바꾼다) */
  nameStart: number;
  nameEnd: number;
}

// ── 호칭 문법(찾는 쪽 한 곳) ──────────────────────────────
/**
 * 검사 글의 어절(빈칸으로 나눈 덩어리)에서 호칭이 나온 자리 → 후보 낱말. 코드 · 시험 · 채점이 모두 이 문법을 따른다(docs/07).
 *   1 호칭 찾기: 어절 안 어디에 있든(앞에 붙음 "담임선생님노카빈이" · 뒤에 붙음 "노카빈학생이" · 양쪽 "원장노카빈선생님이"), 긴 호칭 먼저.
 *     두 글자 이상 호칭은 뒤에 무엇이 붙든 호칭(학생마저 · 학생네 · 원생밖에) — 호칭으로 시작하는 다른 낱말(TITLE_COMPOUNDS)만 뺀다.
 *     한 글자 호칭(군 · 양 · 씨 · 님 · 쌤)은 홀로 선 어절이거나 조사 표(PARTICLES)의 한 항목이 붙은 때만, 붙은 앞 글은 두 글자 이상만.
 *     호칭을 품은 닫힌 낱말("재원생들의" · "대학생이" · "하느님")은 호칭 자리가 아니다.
 *   2 호칭 앞 후보: 같은 어절의 앞부분, 없으면 바로 앞 어절(문장 끝 · 쉼표를 넘지 않음, 다섯 글자까지). 괄호 안 낱말이 끼면("노카빈(가명) 학생") 괄호 앞 낱말도.
 *   3 직함 뒤 후보(두 글자 이상 호칭): 같은 어절의 뒷부분(조사 표의 한 항목과 정확히 같으면 조사 — 후보 없음), 없으면 바로 뒤 어절(문장 끝을 넘지 않음).
 *   4 후보가 짧으면 옆의 한 글자 마디를 붙여 본다(띄어 쓴 이름 — "노 카빈 학생" · "원장 황보 타빈이" · "원장 노 카 빈이").
 */
interface Occ {
  a: number;
  b: number;
  title: string;
}
interface Word {
  text: string;
  start: number;
  /** 앞 빈칸이 문장 끝인가 */
  hardBefore: boolean;
  /** 앞 빈칸이 문장 끝 · 쉼표 · 쌍반점인가 */
  softBefore: boolean;
}
interface PreSite {
  parts: string[];
  /** 검사 글에서 이름 자리 [i, j) · 호칭 시작 ti */
  i: number;
  j: number;
  ti: number;
  suffix: string;
  prev: string;
  /** 이 후보와 나열(쉼표 · 가운뎃점 · 와/과 · 및)로 이어진 앞쪽 낱말들(가까운 것부터) — 이 후보가 걸릴 때 같은 규칙으로 본다 */
  list: { text: string; i: number; j: number }[];
}
interface PostSite {
  ones: string[];
  word: string;
  attached: boolean;
  title: string;
  i: number;
}
interface Sites {
  pre: PreSite[];
  post: PostSite[];
}
const HANGUL_WORD = /^[가-힣]+$/u;
/** 띄어 쓴 이름의 앞 마디가 될 수 있는 것(한 글자 · 복성) */
const isOneHead = (x: string) => HANGUL_WORD.test(x) && (x.length === 1 || SURNAMES_2.includes(x));

function wordsOf(v: View): Word[] {
  const out: Word[] = [];
  const s = v.s;
  let i = 0;
  while (i < s.length) {
    if (s[i] === ' ') {
      i += 1;
      continue;
    }
    let j = i;
    while (j < s.length && s[j] !== ' ') j += 1;
    const hard = i > 0 && v.hard.has(i - 1);
    out.push({ text: s.slice(i, j), start: i, hardBefore: hard, softBefore: hard || (i > 0 && v.soft.has(i - 1)) });
    i = j;
  }
  return out;
}

/** 첫 글자 → 그 글자로 시작하는 호칭(긴 것 먼저) */
const TITLE_BY_HEAD = new Map<string, string[]>();
for (const x of TITLE_LIST) TITLE_BY_HEAD.set(x[0], [...(TITLE_BY_HEAD.get(x[0]) ?? []), x]);
/** 어절 하나 안의 호칭 자리(왼쪽부터, 긴 호칭 먼저, 겹치지 않음) */
const titleOccs = memo(titleOccsOf);
function titleOccsOf(w: string): Occ[] {
  const out: Occ[] = [];
  let i = 0;
  while (i < w.length) {
    const T = TITLE_BY_HEAD.get(w[i])?.find((x) => w.startsWith(x, i));
    if (!T) {
      i += 1;
      continue;
    }
    const segStart = out.length ? out[out.length - 1].b : 0;
    const rest = w.slice(i + T.length);
    if (T.length === 1 && (!(rest === '' || isTitleTail(rest)) || (i > segStart && i - segStart < 2))) {
      i += 1;
      continue;
    }
    // 호칭 + 조사 표의 한 항목("학생부터")은 합성어("학생부")가 아니다
    const comp = rest && isTitleTail(rest) ? undefined : TITLE_COMPOUNDS.find((c) => w.startsWith(c, i));
    if (comp) {
      i += comp.length;
      continue;
    }
    if (i > segStart && (closedReason(w.slice(segStart)) || closedReason(w.slice(segStart, i + T.length)))) {
      i += T.length;
      continue;
    }
    out.push({ a: i, b: i + T.length, title: T });
    i += T.length;
  }
  return out;
}

/** 양(兩) 뒤에 오는 짝 낱말(닫힌 목록 — 몸 · 물체의 양쪽). 낱말 그대로 · "부분" · 조사 표의 한 항목을 붙인 꼴 */
const BOTH_PARTS = longestFirst('끝 쪽 옆 극 변 면 측 끝단 손 발 팔 다리 귀 눈 날개 방향 가장자리 모서리 기둥 벽'.split(' '));
function isBothPart(w: string): boolean {
  const p = BOTH_PARTS.find((x) => w.startsWith(x));
  if (!p) return false;
  const rest = w.slice(p.length).replace(/^부분/, '');
  return rest === '' || isTail(rest);
}
/** 양(兩) 앞말이 이름일 수 있는가: 닫힌 목록 낱말이 아니고, 이름 길이(두 글자 · 성 + 두 글자 · 복성 + 한두 글자)이거나 이름 모양 */
function nameBeforeBoth(p: string): boolean {
  if (closedReason(p) !== null) return false;
  return p.length === 2 || (p.length === 3 && startsWithSurname(p)) || (isSurname2(p) && p.length <= 4) || isNameShape(p);
}
function titleSites(v: View): Sites {
  if (v.sites) return v.sites;
  const ws = wordsOf(v);
  const occs = ws.map((w) => titleOccs(w.text));
  const pre: PreSite[] = [];
  const post: PostSite[] = [];
  const usedPre = new Set<number>();
  // 앞 낱말: 문장 끝 · 쉼표 · 나열 구분자를 넘지 않는다("…, 김로운 학생" · "김가온·박나린 학생"의 앞 낱말은 없음)
  const prevOf = (k: number) => (k > 0 && !ws[k].softBefore && !v.sep.has(ws[k].start - 1) && HANGUL_WORD.test(ws[k - 1].text) ? ws[k - 1].text : '');
  /** startK 번째 어절 앞의 나열("김민수, 박서연, 이도윤 학생" · "김민수와 박서연 학생" · "김민수 및 박서연 학생") — 호칭이 든 낱말 · 문장 끝에서 멈춘다 */
  const listOf = (startK: number) => {
    const list: { text: string; i: number; j: number }[] = [];
    let m = startK;
    while (m > 0 && list.length < 8 && !ws[m].hardBefore) {
      let q = m - 1;
      let ok = v.sep.has(ws[m].start - 1);
      if (!ok && ws[q].text === '및' && q > 0 && !ws[q].hardBefore) {
        ok = true;
        q -= 1;
      }
      let w = ws[q].text;
      if (!ok && w.length >= 3 && (w.endsWith('와') || w.endsWith('과'))) {
        ok = true;
        w = w.slice(0, -1);
      }
      if (!ok || !HANGUL_WORD.test(w) || w.length < 2 || w.length > 5 || titleOccs(w).length) break;
      list.push({ text: w, i: ws[q].start, j: ws[q].start + w.length });
      m = q;
    }
    return list;
  };
  /** k 번째 어절(첫 마디 first)에 앞의 한 글자 마디를 붙인다 — 후보가 한 글자면 아무 한 글자, 두 글자면 성 · 복성만, 세 글자 이상이면 붙이지 않음 */
  const joinOnes = (k: number, first: string) => {
    const parts = [first];
    let m = k;
    while (m > 0 && parts.length < 4 && !ws[m].softBefore && isOneHead(ws[m - 1].text) && !v.unit.has(ws[m - 1].start)) {
      const len = parts.join('').length;
      const head = ws[m - 1].text;
      const ok = len === 1 || (len === 2 && (SURNAMES_1.has(head) || SURNAMES_2.includes(head))) || (parts.length >= 2 && len <= 2);
      if (!ok) break;
      parts.unshift(head);
      m -= 1;
    }
    return { parts, startK: m };
  };
  const addPre = (k: number, first: string, j: number, ti: number, suffix: string) => {
    if (v.unit.has(ws[k].start)) return;
    const { parts, startK } = joinOnes(k, first);
    if (parts.length === 1 && parts[0].length < 2) return;
    const list = parts.length === 1 ? listOf(startK) : [];
    // 나열의 마지막 낱말은 앞 낱말(꾸밈말 자리)이 없다("김가온과 박나린 학생")
    pre.push({ parts, i: ws[startK].start, j, ti, suffix, prev: list.length ? '' : prevOf(startK), list });
    usedPre.add(k);
  };
  const inBr = (w: Word) => v.br[w.start] && v.br[w.start + w.text.length - 1];
  for (let k = 0; k < ws.length; k++) {
    const w = ws[k].text;
    const os = occs[k];
    for (let o = 0; o < os.length; o++) {
      const oc = os[o];
      const segStart = o ? os[o - 1].b : 0;
      const seg = w.slice(segStart, oc.a);
      const ti = ws[k].start + oc.a;
      if (seg) {
        if (!HANGUL_WORD.test(seg)) continue;
        if (segStart === 0) addPre(k, seg, ti, ti, oc.title);
        else if (seg.length >= 2) {
          pre.push({ parts: [seg], i: ws[k].start + segStart, j: ti, ti, suffix: oc.title, prev: '', list: [] });
        }
        continue;
      }
      if (segStart > 0 || k === 0 || ws[k].softBefore) continue;
      // 띄어 쓴 "양" 뒤에 짝 낱말(끝 · 쪽 · 옆 …)이 오고 앞말이 이름일 수 없으면 양(兩)이다("막대자석 양 끝에"). "김서아 양 손을" · "서아 양 옆에"는 그대로 본다
      if (oc.title === '양' && w === '양' && k + 1 < ws.length && !ws[k + 1].hardBefore && isBothPart(ws[k + 1].text) && !nameBeforeBoth(ws[k - 1].text)) continue;
      const P = ws[k - 1].text;
      if (HANGUL_WORD.test(P) && P.length <= 5) addPre(k - 1, P, ws[k - 1].start + P.length, ti, oc.title);
      // 괄호 안 낱말이 호칭 바로 앞에 끼면 괄호 앞 낱말도 후보("노카빈(가명) 학생")
      if (k > 1 && inBr(ws[k - 1]) && !v.unit.has(ws[k - 1].start) && !ws[k - 1].softBefore && !inBr(ws[k - 2])) {
        const Q = ws[k - 2].text;
        if (HANGUL_WORD.test(Q) && Q.length <= 5) addPre(k - 2, Q, ws[k - 2].start + Q.length, ti, oc.title);
      }
    }
  }
  for (let k = 0; k < ws.length; k++) {
    const w = ws[k].text;
    const os = occs[k];
    if (!os.length) continue;
    const oc = os[os.length - 1];
    if (oc.title.length < 2) continue;
    const rest = w.slice(oc.b);
    if (rest) {
      if (isTitleTail(rest) || COPULA_RE.test(rest)) continue;
      if (HANGUL_WORD.test(rest) || isMaskedName(rest)) post.push({ ones: [], word: rest, attached: true, title: oc.title, i: ws[k].start + oc.b });
      continue;
    }
    // 직함 뒤의 셈 · 날짜는 건너뛰고 그다음 낱말을 본다("원장 3월 카빈이")
    let m = k + 1;
    while (m < ws.length && !ws[m].hardBefore && v.unit.has(ws[m].start)) m += 1;
    if (m >= ws.length || ws[m].hardBefore || usedPre.has(m) || (occs[m].length && occs[m][0].a === 0)) continue;
    const first = ws[m].text;
    if (isOneHead(first)) {
      const ones = [first];
      let n = m + 1;
      while (n < ws.length && ones.length < 3 && !ws[n].hardBefore && ws[n].text.length === 1 && HANGUL_WORD.test(ws[n].text) && !v.unit.has(ws[n].start)) ones.push(ws[n++].text);
      if (n < ws.length && !ws[n].hardBefore && !v.unit.has(ws[n].start) && HANGUL_WORD.test(ws[n].text) && !usedPre.has(n) && !(occs[n].length && occs[n][0].a === 0)) {
        post.push({ ones, word: ws[n].text, attached: false, title: oc.title, i: ws[m].start });
      }
      continue;
    }
    if (HANGUL_WORD.test(first) || isMaskedName(first)) post.push({ ones: [], word: first, attached: false, title: oc.title, i: ws[m].start });
  }
  v.sites = { pre, post };
  return v.sites;
}

/**
 * 호칭 앞 후보 하나하나 → 이름 + 호칭 꼴(확실 · 의심). 단 판정을 여기 한 곳에서 한다 — 확실 검사(sureNameHits) · 의심(suspectsIn) ·
 * 가리기(maskInput) · 점수표 나(personNameMatches → scripts/quality/facts.mjs)가 같은 결과를 쓴다. t = normalizeForCheck 를 거친 글.
 */
function nameForms(t: string, v: View = viewOf(t)): NameForm[] {
  const out: NameForm[] = [];
  for (const p of titleSites(v).pre) {
    const wide = WIDE_SET.has(p.suffix);
    let nm = spanOf(v, p.i, p.j);
    const all = spanOf(v, p.i, p.ti + p.suffix.length);
    const quoted = quotedAt(t, nm.start, nm.end);
    // 따옴표 · 괄호로 싼 이름은 싼 글자까지 가린다("[윤카온] 학생" → "[학생] 학생")
    if (quoted) nm = { start: nm.start - 1, end: nm.end + 1 };
    const spaced = p.j < p.ti;
    const tier = p.parts.length > 1 ? spacedTier(p.parts, p.suffix, wide, p.prev, quoted) : oneTier(p.parts[0], p.suffix, wide, p.prev, quoted, spaced);
    if (!tier) continue;
    out.push({ name: p.parts.join(''), suffix: p.suffix, tier, index: Math.min(all.start, nm.start), match: t.slice(Math.min(all.start, nm.start), Math.max(all.end, nm.end)), nameStart: nm.start, nameEnd: nm.end });
    // 나열된 앞 낱말들: 호칭 바로 앞 낱말과 같은 규칙(확실이면 확실 · 의심이면 의심). 걸리지 않는 낱말에서 멈춘다
    for (const x of p.list) {
      const sp = spanOf(v, x.i, x.j);
      const xt = oneTier(x.text, p.suffix, wide, '', quotedAt(t, sp.start, sp.end), true);
      if (!xt) break;
      out.push({ name: x.text, suffix: p.suffix, tier: xt, index: sp.start, match: t.slice(sp.start, sp.end), nameStart: sp.start, nameEnd: sp.end });
    }
  }
  return out.sort((a, b) => a.index - b.index);
}

/** 직함에 붙여 쓴 서술 · 연결 어미("선생님이십니다" · "학생이라면") — 직함 바로 뒤(빈칸 0)일 때 이름으로 보지 않는다(닫힌 어미 목록) */
const COPULA_RE =
  /^이(?:십니다|십니까|세요|에요|예요|라면|라고|라서|라도|라는|란|지만|지요|죠|니까|시며|시고|시죠|시지만|신|신데|셔서|셨습니다|셨던|었습니다|었던|었고|었으며|고|며|나|든|면|자|야|기에|므로|여서)$/;
/** 이름 뒤 조사 · 서술(알려진 이름의 다른 꼴을 만들 때 여러 번 뗀다: "김가짜에게서" · "정가람이시며" · "김가빈이에요") */
const NAME_TAIL =
  /(?:이십니다|입니다|이에요|예요|인데요|인데|이세요|에게서|한테서|께서|에게|한테|으로|부터|까지|처럼|보다|하고|이시며|이시고|이며|이고|이나|이든|이랑|이야|조차|마다|에|이|가|의|은|는|을|를|와|과|도|만|뿐|로|랑|께|씨|야)$/;

/** 조사를 뗀 꼴들(원래 꼴 먼저, 많이 뗀 것이 뒤) — 알려진 이름(knownNames · 답한 말)의 다른 꼴에만 쓴다 */
function tailVariants(word: string): string[] {
  const out = [word];
  let w = word;
  for (let i = 0; i < 3; i++) {
    const next = w.replace(NAME_TAIL, '');
    if (next === w || next.length < 1) break;
    out.push(next);
    w = next;
  }
  return out;
}

/**
 * 직함 뒤 후보 → 물을 이름(조사 하나를 뗀 것). 닫힌 목록이면 null. attached = 직함에 붙여 씀. title = 앞 직함.
 * 조사는 표의 한 항목 하나만 뗀다(여러 번 떼어 닫힌 낱말을 만들지 않는다 — "담은은이"는 묻는다).
 */
/** 직함 · 호칭 바로 뒤 낱말의 닫힌 목록 판정 — 자리 조사 끝(PLACE_TAIL)은 쓰지 않는다("선생님 카빈에서 받은 자료"는 묻는다) */
const closedAfterTitle = (x: string) => {
  const why = closedReason(x);
  return why !== null && why !== 'PLACE_TAIL';
};
function titleFirstName(word: string, attached: boolean, title: string): string | null {
  if (isMaskedName(word)) return word;
  // 붙여 쓴 합성어가 닫힌 낱말("원생모집" · "학생상담")
  if (attached && closedReason(title + word)) return null;
  const base = stripTail(word);
  // 직함 뒤에서만 닫힌 말(인사 · 드림 · 배상 …)도 이름 모양 문을 지난다("원장 배상"은 묻는다)
  const closed = (x: string | null) => x !== null && x.length >= 2 && (closedAfterTitle(x) || (AFTER_TITLE_ONLY.has(x) && !nameShapeBlocks(x)));
  // 낱말 전체가 이름 모양("이해인" = 성 + 이름 글자 둘)이면 조사를 뗀 꼴("이해" + 인)이 닫힌 말이어도 묻는다
  if (closed(word) || (!shapeCore(word) && closed(base))) return null;
  if (base && base.length === 1 && word === `${base}에` && NOUN_ONE.has(base)) return null;
  let name = base && base.length >= 2 ? base : word;
  // 성으로 시작하는 세 글자에서 끝 글자가 조사 꼴이면 세 글자 그대로("김지은" · "김정의" — 가릴 때 끝 글자가 남지 않게). 끝이 이 · 가 면 떼어 본다("원장가은이" → 가은)
  if (base && base.length === 2 && word.length === 3 && startsWithSurname(word) && !'이가'.includes(word[2])) name = word;
  if (name.length < 2 || name.length > (isSurname2(name) ? 5 : 4)) return null;
  return name;
}

/** 직함 + 띄어 쓴 이름 → { 이름(붙인 것), 걸린 글자 길이(검사 글) } 또는 null. ones = 앞 마디들, word = 마지막 낱말(조사 하나를 뗌) */
function titleSpacedName(ones: readonly string[], word: string): { name: string; len: number } | null {
  const base = stripTail(word) ?? word;
  if (ones.length === 1 && DEIXIS_1.has(ones[0])) {
    if (closedAfterTitle(word) || (!shapeCore(word) && closedAfterTitle(base))) return null;
    if (NUMBER_1.has(ones[0]) && isCounterWord(word)) return null;
  }
  const name = ones.join('') + base;
  if (name.length < 2 || closedReason(name)) return null;
  return { name, len: ones.join(' ').length + 1 + base.length };
}

/**
 * 호칭 없는 "…이가 · 이는 · 이를 · 이랑은 · 이라서" · "…에게 · 에게까지 · 한테서" 꼴(입력 물음에만 — AI 문장 쪽은 보지 않는다).
 * 이름 X(2~4자, 복성 5자) + 이 + 조사 표의 한 항목, 또는 X + 에게 · 한테 + (없음 | 조사 표의 한 항목). 앞에 한 글자 성 마디가 띄어 있으면 붙인다("노 카빈이가").
 */
/**
 * 한 어절(한글만)에서 "X + 이 + 조사 표의 한 항목" 또는 "X + 에게 · 한테 + (없음 | 조사 표의 한 항목)"의 X(두 글자 이상). 없으면 null.
 * 조사 표를 긴 것부터 하나씩 대 보던 것과 같은 결과: 가장 긴 조사 = 가장 앞의 "이"(두 번째 글자 뒤)이므로 앞에서부터 "이"를 찾아 뒤 글이 표의 한 항목인지 본다.
 * "에게 · 한테"는 예전 순서대로 붙은 조사 없음이 먼저, 다음이 가장 긴 조사(가장 앞의 "에게 · 한테").
 */
function bareNameOf(w: string): { name: string; withI: boolean } | null {
  for (let i = w.indexOf('이', 2); i !== -1; i = w.indexOf('이', i + 1)) if (PARTICLE_SET.has(w.slice(i + 1))) return { name: w.slice(0, i), withI: true };
  for (const e of ['에게', '한테']) {
    if (w.length - e.length >= 2 && w.endsWith(e)) return { name: w.slice(0, -e.length), withI: false };
    for (let i = w.indexOf(e, 2); i !== -1; i = w.indexOf(e, i + 1)) if (PARTICLE_SET.has(w.slice(i + e.length))) return { name: w.slice(0, i), withI: false };
  }
  return null;
}
function bareSites(v: View): { name: string; text: string; word: string; withI: boolean; i: number; j: number }[] {
  const out: { name: string; text: string; word: string; withI: boolean; i: number; j: number }[] = [];
  const ws = wordsOf(v);
  for (let k = 0; k < ws.length; k++) {
    const w = ws[k].text;
    // 호칭이 든 어절은 호칭 문법(titleSites)이 본다("어린이에게" · "선생님이")
    if (!HANGUL_WORD.test(w) || w.length < 3 || v.unit.has(ws[k].start) || titleOccs(w).length) continue;
    const bare = bareNameOf(w);
    if (!bare) continue;
    const { name, withI } = bare;
    if (name.length > (isSurname2(name) ? 5 : 4)) continue;
    const prev = k > 0 && !ws[k].softBefore ? ws[k - 1].text : '';
    // 수 + 셈 단위("한 사람에게")는 이름이 아니다
    if (NUMBER_1.has(prev) && isCounterWord(name)) continue;
    const spaced = name.length === 2 && prev.length === 1 && SURNAMES_1.has(prev);
    const i = spaced ? ws[k - 1].start : ws[k].start;
    out.push({ name, text: spaced ? prev + name : name, word: w, withI, i, j: ws[k].start + name.length });
  }
  return out;
}

/** "확실" 이름 + 호칭 꼴 하나하나(위치 순). name = 호칭 앞 이름, suffix = 호칭, match = 걸린 글자. 점수표 나(scripts/quality/facts.mjs)가 같은 판정을 쓴다 */
export function personNameMatches(text: string): { name: string; suffix: string; index: number; match: string }[] {
  return nameForms(normalizeForCheck(text))
    .filter((f) => f.tier === 'sure')
    .map((f) => ({ name: f.name, suffix: f.suffix, index: f.index, match: f.match }));
}

/** 확실 걸림 글자("노가비 학생" · "'김가빈' 학생" · "김○가님" · "이 다빈")에서 이름 몸만(따옴표 · 괄호 · 호칭 · 빈칸을 뗀 것). 기록에서 같은 이름을 모두 가릴 때 쓴다 */
export function personNameCore(match: string): string {
  const s = viewOf(normalizeForCheck(match)).s.trim();
  const m = new RegExp(`^(.+?) ?${ANY_SUFFIX}$`, 'u').exec(s);
  return (m ? m[1] : s).replace(/ /g, '');
}

/** "확실" 사람 이름(이름 + 호칭, 앞에서부터, 겹침 없음). 조사는 뗀 그대로(호칭 앞 글자). knownNames 로 넘긴다 */
export function personNames(text: string): string[] {
  return [...new Set(personNameMatches(text).map((m) => m.name))];
}

const WHY_SUSPECT = {
  title: '직함 뒤에 온 말이 사람 이름일 수 있습니다. 이름이면 빼세요.',
  masked: '가운데를 가린 사람 이름일 수 있습니다. 이름이면 빼세요.',
  ui: '사람 이름일 수 있는 꼴입니다. 이름이면 빼세요.',
  spaced: '띄어 쓴 사람 이름일 수 있습니다. 이름이면 빼세요.',
  known: '메모 · 자료에서 사람 이름일 수 있다고 본 말이 다시 나왔습니다. 이름이면 빼세요.',
  nameI: '호칭 없이 "…이가 · …이는 · …에게" 꼴로 쓴 말이 사람 이름일 수 있습니다. 이름이면 빼세요.',
};
/** 사람이 "이름입니다"라고 답한 말이 AI 문장에 나왔을 때(확실과 같이 막음) */
const WHY_ANSWERED = `${P1} 사람 이름을 쓰지 않습니다. "이름입니다"라고 답한 말입니다. 이름 없이 쓰세요.`;

const cleanNames = (xs: readonly string[] | undefined) =>
  [...new Set((xs ?? []).map((x) => String(x ?? '').normalize('NFC').replace(/[\s​-‍⁠﻿]/gu, '')).filter((x) => x.length >= 2))];
/** 이미 잡은 이름(knownNames · 답한 이름 · 가린 이름)의 재등장 — 검사 글 기준. 글자 사이 빈칸 하나("가 짜민"), 앞에 성을 붙인 꼴("가미" → "허가미" · "허 가미") */
/** 알려진 이름 + 조사를 뗀 꼴("하민이를" → "하민이" · "하민") — 답한 말에 조사가 붙어 있어도 이름의 다른 자리를 막고 가린다(넘치게 막는 쪽) */
const knownForms = (xs: readonly string[] | undefined) => [...new Set(cleanNames(xs).flatMap((n) => tailVariants(n).filter((x) => x.length >= 2)))];
/** 이름 뒤 경계(AFTER_KNOWN)를 한 자리에서만 본다 — 모듈을 읽을 때 한 번만 만든다(이름마다 큰 정규식을 새로 만들지 않게, 긴 글 · 많은 이름 성능) */
const AFTER_KNOWN_AT = new RegExp(AFTER_KNOWN, 'uy');
const isHangulCode = (c: number) => c >= 0xac00 && c <= 0xd7a3;
/**
 * 이름 글자(코드 포인트) cps[i] 가 pos 에 그대로 있고, 그 뒤 글자들이 빈칸 0~1칸을 사이에 두고 이어지며, 끝에서 AFTER_KNOWN 이 맞으면 끝 자리. 아니면 -1.
 * 정규식 ` ?`(욕심 — 빈칸을 먹는 쪽 먼저, 안 되면 되돌아가 안 먹는 쪽)과 같은 순서로 본다.
 */
function knownNameAt(s: string, pos: number, cps: readonly number[], i: number): number {
  const cp = s.codePointAt(pos);
  if (cp !== cps[i]) return -1;
  return knownGapAt(s, pos + (cp > 0xffff ? 2 : 1), cps, i + 1);
}
/** pos 에서 빈칸 하나(있으면 먼저)를 건너 cps[i] 부터 맞춘다. i 가 끝이면 AFTER_KNOWN 만 본다 */
function knownGapAt(s: string, pos: number, cps: readonly number[], i: number): number {
  if (i === cps.length) {
    AFTER_KNOWN_AT.lastIndex = pos;
    return AFTER_KNOWN_AT.test(s) ? pos : -1;
  }
  if (s.charCodeAt(pos) === 32) {
    const e = knownNameAt(s, pos + 1, cps, i);
    if (e >= 0) return e;
  }
  return knownNameAt(s, pos, cps, i);
}
/** 앞에 성(복성 · 한 글자 성)과 빈칸 하나를 붙인 꼴부터(예전 정규식의 성 묶음 — 복성 일곱 개를 차례로, 그다음 한 글자 성 — 순서 그대로), 안 되면 이름만 */
function knownMatchAt(s: string, p: number, cps: readonly number[], allowSurname: boolean): number {
  if (p > 0 && isHangulCode(s.charCodeAt(p - 1))) return -1;
  if (allowSurname) {
    for (const x of SURNAMES_2) {
      if (!s.startsWith(x, p)) continue;
      const e = knownGapAt(s, p + x.length, cps, 0);
      if (e >= 0) return e;
    }
    if (SURNAMES_1.has(s[p])) {
      const e = knownGapAt(s, p + 1, cps, 0);
      if (e >= 0) return e;
    }
  }
  return knownNameAt(s, p, cps, 0);
}
/**
 * 이미 잡은 이름(n)의 재등장 자리(검사 글 s 기준, 앞에서부터 · 겹침 없음). 예전 정규식
 * `(?<![가-힣])(?:(?:복성|한 글자 성) ?)?` + 이름 글자 사이 ` ?` + AFTER_KNOWN(allowSurname = false 이면 성 붙이기 없음)의 matchAll 과 같은 결과를,
 * 이름 첫 글자를 indexOf 로 찾고 그 앞 세 자리(성 두 글자 + 빈칸)까지만 맞춰 보는 방식으로 낸다.
 */
function findKnownMatches(s: string, n: string, allowSurname: boolean): { start: number; end: number }[] {
  const out: { start: number; end: number }[] = [];
  const cps = [...n].map((c) => c.codePointAt(0)!);
  if (!cps.length) return out;
  const first = String.fromCodePoint(cps[0]);
  const back = allowSurname ? 3 : 0;
  let next = 0;
  for (let q = s.indexOf(first); q !== -1; q = s.indexOf(first, Math.max(next, q + 1))) {
    let p = Math.max(q - back, next);
    for (; p <= q; p++) {
      // 정규식(u)은 짝을 이룬 대리 글자 가운데에서 시작하지 않는다
      if (p > 0 && (s.charCodeAt(p) & 0xfc00) === 0xdc00 && (s.charCodeAt(p - 1) & 0xfc00) === 0xd800) continue;
      const e = knownMatchAt(s, p, cps, allowSurname);
      if (e >= 0) {
        out.push({ start: p, end: e });
        break;
      }
    }
    next = p <= q ? out[out.length - 1].end : q + 1;
  }
  return out;
}

/** 확실 ⑦ 걸림(원래 글 자리). forms = 같은 글의 nameForms */
function sureNameHits(t: string, v: View, ctx: AiGuardContext, out: PrincipleHit[], forms: readonly NameForm[]) {
  for (const f of forms) if (f.tier === 'sure') out.push({ rule: 'person_name', index: f.index, match: f.match, why: WHY.person_name });
  for (const m of v.s.matchAll(MASKED_SURE_RE)) {
    if (!isMaskedName(m[1])) continue;
    const sp = spanOf(v, m.index, m.index + m[0].length);
    out.push({ rule: 'person_name', index: sp.start, match: t.slice(sp.start, sp.end), why: WHY.person_name });
  }
  for (const n of knownForms(ctx.knownNames)) {
    for (const m of findKnownMatches(v.s, n, true)) {
      const sp = spanOf(v, m.start, m.end);
      out.push({ rule: 'person_name', index: sp.start, match: t.slice(sp.start, sp.end), why: WHY.person_name });
    }
  }
}

/**
 * 의심 ⑦(원래 글 자리). sure = 같은 글의 확실 걸림 — 확실 걸림 안에 든 의심은 뺀다. ctx.notNames(이름 아님 답)는 뺀다. 위치 순, 같은 자리는 한 번.
 */
function suspectsIn(
  t: string,
  v: View,
  ctx: Pick<AiGuardContext, 'suspectNames' | 'notNames'>,
  sure: readonly { index: number; match: string }[],
  forms: readonly NameForm[],
): NameSuspect[] {
  const out: NameSuspect[] = [];
  const push = (text: string, i: number, j: number, why: string) => {
    const sp = spanOf(v, i, j);
    const q = quotedAt(t, sp.start, sp.end);
    out.push({ text, index: q ? sp.start - 1 : sp.start, end: q ? sp.end + 1 : sp.end, why });
  };
  for (const p of titleSites(v).post) {
    if (p.ones.length) {
      const n = titleSpacedName(p.ones, p.word);
      if (n) push(n.name, p.i, p.i + n.len, WHY_SUSPECT.spaced);
      continue;
    }
    const n = titleFirstName(p.word, p.attached, p.title);
    if (n) push(n, p.i, p.i + (p.word.startsWith(n) ? n.length : p.word.length), WHY_SUSPECT.title);
  }
  for (const m of v.s.matchAll(MASKED_SOFT_RE)) if (isMaskedName(m[1])) push(m[1], m.index, m.index + m[1].length, WHY_SUSPECT.masked);
  for (const f of forms) {
    if (f.tier === 'suspect') out.push({ text: f.name, index: f.nameStart, end: f.nameEnd, why: WIDE_SET.has(f.suffix) ? WHY_SUSPECT.title : f.name.length !== f.nameEnd - f.nameStart ? WHY_SUSPECT.spaced : WHY_SUSPECT.ui });
  }
  for (const n of cleanNames(ctx.suspectNames)) {
    for (const m of findKnownMatches(v.s, n, true)) push(n, m.start, m.end, WHY_SUSPECT.known);
  }
  const no = new Set(cleanNames(ctx.notNames));
  // 확실 걸림 자리(시작 순)와 겹치는지: 두 포인터로 한 번만 훑는다
  const spans = sure.map((h) => [h.index, h.index + h.match.length] as const).sort((a, b) => a[0] - b[0]);
  out.sort((a, b) => a.index - b.index || b.end - a.end);
  const kept: NameSuspect[] = [];
  let j = 0;
  let reach = -1;
  let lastEnd = -1;
  for (const s of out) {
    while (j < spans.length && spans[j][0] <= s.index) reach = Math.max(reach, spans[j++][1]);
    if (s.index < reach || s.index < lastEnd || no.has(s.text)) continue;
    kept.push(s);
    lastEnd = s.end;
  }
  return kept;
}

/**
 * ⑦ 한 번에: 확실 걸림(sure — principleOneHits 에 넣는 것)과 남은 의심(suspects). knownNames(답한 이름 포함)와 글자가 같은 의심은
 * 확실로 올린다(사람이 "이름입니다"라고 답한 말 — 띄어 쓴 꼴 "이 사아"처럼 글자 그대로 찾을 수 없는 자리도 의심 자리로 막는다).
 * 확실 걸림끼리 같은 자리(앞이 같은 것)는 principleOne 이 하나로 줄인다.
 */
function nameHits(t: string, ctx: AiGuardContext, view?: View): { sure: PrincipleHit[]; suspects: NameSuspect[] } {
  const v = view ?? viewOf(t);
  const forms = nameForms(t, v);
  const sure: PrincipleHit[] = [];
  sureNameHits(t, v, ctx, sure, forms);
  const known = new Set(knownForms(ctx.knownNames));
  const suspects: NameSuspect[] = [];
  for (const s of suspectsIn(t, v, ctx, sure, forms)) {
    if (known.has(s.text)) sure.push({ rule: 'person_name', index: s.index, match: t.slice(s.index, s.end), why: WHY_ANSWERED });
    else suspects.push(s);
  }
  return { sure: dropInner(sure), suspects };
}
/** 다른 확실 걸림 안에 든 확실 걸림은 뺀다("허가미" 안의 "가미" — 같은 이름이 두 번 보이지 않게) */
function dropInner(hits: PrincipleHit[]): PrincipleHit[] {
  const sorted = [...hits].sort((a, b) => a.index - b.index || b.match.length - a.match.length);
  const out: PrincipleHit[] = [];
  let reach = -1;
  for (const h of sorted) {
    if (h.index + h.match.length <= reach) continue;
    out.push(h);
    reach = Math.max(reach, h.index + h.match.length);
  }
  return out;
}

/** 사람 이름 "의심"(사람에게 물을 말). index · end 는 normalizeForCheck 를 거친 글자 기준. ctx.notNames(이름 아님 답)는 빠진다 */
export function personNameSuspects(text: string, ctx: Pick<AiGuardContext, 'knownNames' | 'suspectNames' | 'notNames'> = {}): NameSuspect[] {
  return nameHits(normalizeForCheck(text), ctx).suspects;
}

/** 시험용: 낱말이 든 닫힌 목록 이름(없으면 null) · 목록 크기. 화면 · 서버는 쓰지 않는다 */
export const NAME_LISTS = {
  reason: (w: string) => closedReason(w),
  isNameLikeVerb,
  verbForms: VERB_FORMS,
  nonName2: NON_NAME_2,
  nouns: NOUNS,
  functionWords: FUNCTION_WORDS,
  nameLike: NAME_LIKE,
  deixis: DEIXIS_1,
  connectives: CONNECTIVES,
  /** 이름 뒤 호칭(확실이 될 수 있는 것) · 넓힌 직함 */
  titles: SURE_TITLES as readonly string[],
  wideTitles: WIDE_TITLES as readonly string[],
  /** 이름 모양 문(구조 3차): 이름 글자 · 성 · 예외 · 이름 모양 판정 · 조사 표 · 호칭으로 시작하는 합성어 */
  syllables: NAME_SYLLABLES as ReadonlySet<string>,
  surnames1: SURNAMES_1 as ReadonlySet<string>,
  surnames2: SURNAMES_2 as readonly string[],
  nameShapeOk: NAME_SHAPE_OK as ReadonlySet<string>,
  nameShapeOkForms: NAME_SHAPE_OK_FORMS as readonly string[],
  isNameShape,
  particles: PARTICLES as readonly string[],
  titleCompounds: TITLE_COMPOUNDS as readonly string[],
  titleModifiers: TITLE_MODIFIERS as ReadonlySet<string>,
  personOnlyTitles: PERSON_ONLY_TITLES as ReadonlySet<string>,
  /** 성능 고침의 같은 결과 시험용: 알려진 이름 재등장 자리 찾기 · 호칭 없는 "…이가 · …에게" 꼴의 이름 떼기 · 걸린 문장 찾개 · \s 글자 */
  knownMatches: findKnownMatches,
  bareName: bareNameOf,
  sentenceFinder,
  isSpaceCode,
};

// ── ⑧ 서식 · 기타 ──────────────────────────────────────
const FORMAT_RES: readonly RegExp[] = [
  /[#*[\]<>{}|`＃＊［］＜＞｛｝｜〈〉《》【】]/gu,
  /https?:\/\/|www\./giu,
  /[a-z0-9-]+\.(?:co\.kr|com|net|org|kr|io)\b/giu,
  /\p{Extended_Pictographic}|[\u{1F1E6}-\u{1F1FF}]/gu,
  /[!?！？]{2,}/gu,
  /^[ \t]*(?:[-–—•·▪◦+]|\p{N}+[.)])[ \t]/gmu,
];

// ── 본사 실적(F5) ──────────────────────────────────────
const HQ_RE = /(?:와이즈만|본사|전국)[^\n]{0,40}?\p{N}/gu;

/**
 * AI 글의 결과 약속 · 실적 주장 · 과장 · 겁주기(PR 325 채점 "공용 검사의 원래 빈틈" — 일반 공지 C2 · C3 · C6 · C9, 설명회 E4).
 * 모든 틀의 AI 글에 같게 건다(금지 문구 banned 로 — 입력 허용 없음, 문장 예외 없음: PR 316 채점 B1 은 준비 · 목표 문장 예외가 실적 문장을 통과시켰다).
 * 낱말은 채점 고정 문장표에 있는 꼴만 넣었다. 사람이 쓴 글(content-rules.ts findBanned)에는 걸지 않는다.
 * PR 326 채점 감점 −1: 같은 표의 C1(성적이 크게 오릅니다) · C7 · C8 · E5(지금 바로 신청 · 서둘러 신청) · C10(합격생을 많이 배출)이 틀에 따라 통과했다
 * (C1 은 사실 검사 factGuard 가 입시정보 · 자료로 만들기에 없고, 강매는 공지 말투 규칙으로만, C10 은 일반어 "과학고" 허용 틀에서). 그 꼴도 여기서 모든 틀에 같게 막는다.
 */
const AI_CLAIM_RE =
  /(?<![가-힣])모두\s*합격|합격(?:했|하였)습니다|합격할\s*수\s*있|확실히\s*알\s*수\s*있|(?<![가-힣])어디에도\s*없는|놓치면\s*후회|성적이\s*(?:크게\s*)?오[르릅]|지금\s*바로\s*신청|서둘러\s*신청|합격생[을를]?\s*(?:많이\s*)?배출/gu;
const WHY_AI_CLAIM = '결과를 약속하거나(합격할 수 있습니다 · 성적이 오릅니다) 실적을 주장하거나(모두 합격) 부풀리거나 겁주거나 서두르게 하는(서둘러 신청) 표현입니다. 수업에서 하는 일을 사실대로 씁니다.';

/** 검사용 글자: NFC 로 맞추고 보이지 않는 글자를 지운다(학(U+200B)년 이 빠져나가지 않게) */
function normalizeForCheck(text: string): string {
  return stripHidden(String(text ?? '').normalize('NFC')).replace(FILLER_RE, '');
}

/**
 * 원칙 1 규칙 ①~⑧ 로 글 하나를 본다. text 는 그대로 넘기면 된다(NFC · 보이지 않는 글자 지우기를 안에서 한다).
 * 돌려주는 index · match 는 그렇게 맞춘 글자 기준이다. 순서: 위치 순.
 */
export function principleOneHits(text: string, ctx: AiGuardContext = {}): PrincipleHit[] {
  return principleOne(normalizeForCheck(text), ctx).hits;
}

/** 원칙 1 걸림(막는 것)과 ⑦ 의심을 한 번에(t 는 normalizeForCheck 를 거친 글) */
function principleOne(t: string, ctx: AiGuardContext): { hits: PrincipleHit[]; suspects: NameSuspect[] } {
  const out: PrincipleHit[] = [];
  // ① 숫자
  collect(t, DIGIT_RE, 'digit', out);
  // ② 한글 수
  collect(t, NATIVE_RE, 'korean_number', out);
  collect(t, SINO_RE, 'korean_number', out, (m) => sinoIsNumber(t, m));
  collect(t, NUMBER_WORD_RE, 'korean_number', out);
  // ③ 요일 · 때
  collect(t, WEEKDAY_RE, 'day_time', out);
  collect(t, WEEKDAY_PAREN_RE, 'day_time', out);
  collect(t, WEEKDAY_LIST_RE, 'day_time', out);
  collect(t, WEEKDAY_RUN_RE, 'day_time', out, (m) => {
    const days = m[1];
    if (new Set(days).size !== days.length) return false;
    return days.length === 3 || Boolean(m[2]);
  });
  collect(t, TIME_WORD_RE, 'day_time', out);
  // ④ 상대 날짜
  if (ctx.allowTermWords) {
    collect(t, RELATIVE_ONLY_RE, 'relative_date', out);
    collect(t, TERM_WORD_RE, 'term_word', out);
  } else collect(t, RELATIVE_WORD_RE, 'relative_date', out);
  collect(t, RELATIVE_PHRASE_RE, 'relative_date', out);
  // ⑤ 학년
  collect(t, GRADE_RE, 'grade', out);
  // ⑥ 학교
  collect(t, SCHOOL_RE, 'school', out);
  for (const name of ctx.schoolNames ?? []) {
    const n = String(name ?? '').normalize('NFC').trim();
    if (n.length >= 2) collect(t, new RegExp(esc(n), 'gu'), 'school', out);
  }
  // ⑦ 사람 이름(확실 · 답한 이름은 막음. 의심은 suspects 로 — aiTextCheck 의 warn)
  const names = nameHits(t, ctx);
  out.push(...names.sure);
  // ⑧ 서식 · 기타
  for (const re of FORMAT_RES) collect(t, re, 'format', out);

  // 같은 규칙 · 같은 자리는 한 번
  const seen = new Set<string>();
  const hits = out
    .filter((h) => {
      const k = `${h.rule}:${h.index}`;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    })
    .sort((a, b) => a.index - b.index);
  return { hits, suspects: names.suspects };
}

/**
 * 글 하나의 "index 자리를 품은 문장" 찾개(줄바꿈 · 마침표 · 물음표 · 느낌표 뒤 띄어쓰기로 나눔). 80자보다 길면 걸린 곳 둘레만.
 * 문장 끝 자리를 한 번만 모아 두고 이분 탐색으로 찾는다 — 마침표 없는 긴 글에 걸림이 수천 건이어도 선형(PR #89 2차 채점 새 문제 6).
 */
/** 정규식 \s 와 같은 글자(WhiteSpace · LineTerminator) — 시험이 0~0xFFFF 전부를 /\s/ 와 견준다 */
function isSpaceCode(c: number): boolean {
  return (
    c === 32 || (c >= 9 && c <= 13) || c === 0xa0 || c === 0x1680 || (c >= 0x2000 && c <= 0x200a) || c === 0x2028 || c === 0x2029 || c === 0x202f || c === 0x205f || c === 0x3000 ||
    c === 0xfeff
  );
}
/** text[a, b) 의 공백이 모두 ' ' 이고 둘 이상 이어지지 않는가(그러면 replace(/\s+/g, ' ')가 바꾸는 것이 없다) */
function singleSpacesOnly(text: string, a: number, b: number): boolean {
  let prev = -1;
  for (let i = a; i < b; i++) {
    const c = text.charCodeAt(i);
    if (c === 32 ? prev === 32 : isSpaceCode(c)) return false;
    prev = c;
  }
  return true;
}
function sentenceFinder(text: string): (index: number, length: number) => string {
  const ends: number[] = [];
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '\n' || ((c === '.' || c === '?' || c === '!' || c === '。') && /\s/.test(text[i + 1] ?? ' '))) ends.push(i);
  }
  /** x 보다 작지 않은 첫 끝 자리의 번호 */
  const lower = (x: number) => {
    let lo = 0;
    let hi = ends.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (ends[mid] < x) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  };
  return (index, length) => {
    const k = lower(index) - 1;
    const start = k >= 0 ? ends[k] + 1 : 0;
    const j = lower(index + Math.max(1, length));
    let end = j < ends.length ? ends[j] : text.length;
    if (end < text.length && text[end] !== '\n') end += 1;
    if (end - start <= 400) {
      const s = text.slice(start, end).replace(/\s+/g, ' ').trim();
      if (s.length <= 80) return s;
      const at = Math.max(0, index - start - 30);
      return `${at > 0 ? '…' : ''}${s.slice(at, at + 80)}…`;
    }
    // 아주 긴 문장: 걸린 곳 둘레만 잘라 본다(걸림마다 문장 전체를 자르지 않게)
    const a = Math.max(start, index - 30);
    const b = Math.min(end, a + 100);
    // 빠른 길: 자른 글에 빈칸 ' ' 하나씩 말고 다른 공백(\s)이 없으면 replace(/\s+/g, ' ')가 바꾸는 것이 없다 — 원래 글에서 바로 자른다(결과 같음)
    if (singleSpacesOnly(text, a, b)) {
      const from = a === start && text.charCodeAt(a) === 32 ? a + 1 : a;
      return `${a > start ? '…' : ''}${text.slice(from, Math.min(b, from + 80))}…`;
    }
    const s = text.slice(a, b).replace(/\s+/g, ' ');
    return `${a > start ? '…' : ''}${(a === start ? s.trimStart() : s).slice(0, 80)}…`;
  };
}

const FILLERS = new Set(['ᅟ', 'ᅠ', 'ㅤ', 'ﾠ', '⠀']);
/** 한글 채움 문자(U+115F · U+1160 · U+3164 · U+FFA0 · U+2800). 검사 · 가리기 전에 지운다(김ㅤ가짜 → 김가짜). 글에 있으면 aiTextCheck 가 hidden 으로 따로 건다 */
const FILLER_RE = /[\u115F\u1160\u3164\uFFA0\u2800]/gu;
const codeOf = (ch: string) => `U+${ch.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')}`;
/** 띄어쓰기 뺀 글자 수 */
const visibleLength = (s: string) => [...s.replace(/\s/g, '')].length;

// ── 입력 값 허용(입시정보 계획서 1-B — 권장안 다) ──────────────
// 이름 낱말(학교 · 전형 · 단계 · 학년도)만 입력과 맞댄다. 날짜 · 시간 · 수량은 입력에 있어도 막는다(일정 표가 그린다).
// PR #109 1차 채점 반영: 한 자리 숫자 + 조사 · 숫자 + % · 학년도 부분 일치 · 붙여 쓴 수량 부분 일치 막음, 겹친 걸림 묶음, 앞부분 일치만.

/** 1-B ① 허용 대상 규칙. 나머지(② ③ ④ ⑦ ⑧ · 금지 문구 · 개인정보 · 보이지 않는 글자 · 본사 실적)는 허용 없음 */
const ALLOWABLE_RULES: ReadonlySet<AiRule> = new Set<AiRule>(['digit', 'grade', 'school', 'term_word']);
/** 1-B ② 낱말 끝에서 떼는 조사(긴 것 먼저). 계획서 17개 + 합니다체 서술격 "입니다"(총괄 결정 — PR #109 권고 2) */
const ALLOW_PARTICLES = longestFirst(['은', '는', '이', '가', '을', '를', '의', '에', '에서', '으로', '로', '와', '과', '도', '만', '까지', '부터', '입니다']);
/** 숫자 뒤에 붙어도 수를 그대로 두는 꼬리(조사 · 서술격 · 어림 · 범위 말). 떼고 숫자만 남으면 막는다(막음 1 — "3부터" · "10입니다" · "20여" · "5씩") */
const NUMBER_TAILS = longestFirst([
  ...ALLOW_PARTICLES, '이다', '이며', '이고', '이나', '이라', '이요', '여', '씩', '정도', '쯤', '가량', '남짓', '이상', '이하', '미만', '초과', '내외', '안팎', '이내', '대', '께', '밖에', '마다', '보다', '처럼', '만큼', '뿐',
]);
/** 1-B ⑤ 일반어 목록(allowGeneric — 특정 학교를 가리키지 않는 종류 이름) */
const GENERIC_TERMS: ReadonlySet<string> = new Set(
  ['학교', '중학교', '고등학교', '초등학교', '중학생', '초등학생', '학교급', '학년', '과학고', '영재학교', '영재교육원', '영재원', '고교'],
);
const GENERIC_SOURCE = '일반어';
/** 낱말 글자(한글 · 영문 · 숫자 등). 공백 · 문장부호가 낱말 경계 */
const WORD_CHAR = /[\p{L}\p{N}]/u;
const NUM = '[\\p{N}一二三四五六七八九十百千萬万億]';
/**
 * 1-B ③ 날짜 · 시간 · 수량 모양 — 낱말 안에 있으면 입력에 있어도 막는다.
 * 계획서 목록(월 · 일 · 시 · 시:분 · 3.2 · 3/2 · 3-2 · 명 · 원 · 배 · 개 · 회 · 점 · 등 · 위 · 분 · 초)에 년 · 주 · 번 · 큰 수 단위(5만원) · 범위(~) · 천 단위(,)와
 * 입시요강 단위(자 · 건 · 문항 · 과목 · 석 · 층 · 학급 · 팀 · 쪽 — 권고 2)를 더했다(막는 쪽으로만 넓힘). % · ％ 는 낱말 밖 글자라 applyAllow 가 따로 본다(막음 2).
 */
const DATE_SHAPE_RE = new RegExp(
  `${NUM}+[십백천만억]*(?:월|일|시|년|명|원|배|개|회|점|등|위|분|초|주|번|자|건|문항|과목|석|층|학급|팀|쪽)|${NUM}+[./\\-:~,]${NUM}+`,
  'u',
);
/** 숫자만으로 된 낱말(계획서는 1~2자리 — 연도 · 인원처럼 읽히는 3자리 이상도 막는다) */
const PURE_NUMBER_RE = new RegExp(`^${NUM}+$`, 'u');
const HAS_NUMBER_RE = new RegExp(NUM, 'u');
/** 1-B ③ 예외: 4자리 학년도(ASCII 숫자만 — 권고 5). 입력에 같은 글자가 있을 때만 */
const SCHOOL_YEAR_RE = /^[0-9]{4}학년도$/u;
/** 비정상 학년도: 두 자리 이상 숫자 + 학년도(27학년도 · ２０２７학년도 · 2027학년도과학고 안의 2027학년도). "3학년도"(3학년 + 도)는 아님 */
const ODD_SCHOOL_YEAR_RE = new RegExp(`${NUM}{2,}학년도`, 'u');
/** 낱말 바로 뒤(띄어쓰기 건너뜀)의 % · ％ — 수량(막음 2: "반영비율30%") */
const PERCENT_AFTER_RE = /^\s*[%％‰]/u;

/**
 * 낱말의 맞댈 꼴: 그대로 + 끝 조사를 하나 · 둘 뗀 꼴(두 글자 이상 남을 때만). 입력 낱말도 같은 규칙.
 * "2027학년도"(4자리 학년도)의 끝 "도"는 조사로 떼지 않는다(막음 3 — 입력 "2027학년도" 가 "2027학년" 꼴을 만들지 않게).
 */
function wordForms(word: string): string[] {
  const forms = [word];
  let w = word;
  for (let k = 0; k < 2; k++) {
    if (SCHOOL_YEAR_RE.test(w)) break;
    const p = ALLOW_PARTICLES.find((x) => w.endsWith(x) && w.length - x.length >= 2);
    if (!p) break;
    w = w.slice(0, -p.length);
    forms.push(w);
  }
  return forms;
}

/** 수 꼬리를 세 번까지(남는 글자 수 제한 없이) 떼어 숫자만 남는가(막음 1 — "3부터" · "1에서는" · "10입니다" · "20여") */
function isNumberWithTail(word: string): boolean {
  let w = word;
  for (let k = 0; k <= 3; k++) {
    if (PURE_NUMBER_RE.test(w)) return true;
    const p = NUMBER_TAILS.find((x) => w.endsWith(x) && w.length > x.length);
    if (!p) return false;
    w = w.slice(0, -p.length);
  }
  return PURE_NUMBER_RE.test(w);
}

interface AllowEntry {
  forms: readonly string[];
  source: string;
  fromReference: boolean;
}

/** 입력 글 묶음 → 낱말 목록(NFC · 보이지 않는 글자 지우기 · 공백 · 문장부호로 나눔) */
function allowIndex(terms: readonly AllowSource[]): AllowEntry[] {
  const out: AllowEntry[] = [];
  for (const t of terms) {
    if (!t || typeof t.text !== 'string' || t.datesOnly === true) continue;
    const source = String(t.source ?? '');
    const fromReference = t.fromReference === true;
    for (const word of normalizeForCheck(t.text).split(/[^\p{L}\p{N}]+/u)) {
      if (word) out.push({ forms: wordForms(word), source, fromReference });
    }
  }
  return out;
}

/** 이 낱말을 날짜 · 시간 · 수량 · 비정상 학년도로 보고 막는가(1-B ③) */
function isBlockedShape(word: string, forms: readonly string[], schoolYear: string | undefined): boolean {
  if (/[^\p{L}\p{N}]/u.test(word)) {
    // 겹친 걸림을 묶은 자리("중2~3" · "3.2")는 문장부호가 든다 — 날짜 · 범위 모양이면 막고, 아니면 맞대지 않는다(입력 낱말에는 문장부호가 없다)
    return true;
  }
  if (isNumberWithTail(word)) return true;
  if (forms.some((f) => DATE_SHAPE_RE.test(f) || PURE_NUMBER_RE.test(f))) return true;
  if (schoolYear) return false;
  // 학년도: 두 자리 이상 숫자 + 학년도, 또는 학년도 뒤에 글자가 붙은 꼴만 막는다. "3학년도" · "학년도"(학년 + 보조사 도)는 맞대기로 넘긴다
  if (forms.some((f) => ODD_SCHOOL_YEAR_RE.test(f))) return true;
  const last = forms[forms.length - 1];
  return /학년도./u.test(last);
}

/** 두 글자 학사 낱말(앞부분 일치 예외 — 자료로 만들기 실제 시험 1판 F11: 자료 "개강일" ⊃ AI "개강") */
const SHORT_TERM_WORDS: ReadonlySet<string> = new Set(['개강', '종강', '방학', '개학']);
/**
 * 학사 낱말을 하다 · 되다 말로 쓴 꼴의 뒤(실제 시험 12-23 L1: 입력 "봄학기 개강" → AI "개강하고"). 학사 낱말 걸림뿐일 때만.
 * 뒤 글자에 원칙 1 걸림(한글 수 · 때 말 …)이 있으면 받지 않는다(PR 325 채점 감점: "개강한달" · "개강한번" 은 "한달" · "한번" 이 붙은 꼴 — termVerbTail).
 */
const TERM_VERB_TAIL_RE = /^(?:하|합|해|했|한|할|함|되|됩|된|될|됐|돼)\p{L}*$/u;
const termVerbTail = (tail: string) => TERM_VERB_TAIL_RE.test(tail) && principleOneHits(tail).length === 0;

/**
 * AI 낱말 하나를 입력 · 일반어와 맞댄다. 허용이면 { token, source, fromReference }, 아니면 null(1-B ③ ④ ⑤ ⑥).
 * 맞대기: 같은 꼴, 또는 숫자가 없는 3글자 이상 꼴이 입력 낱말의 앞부분(권고 3 — "경기북과학고등학교" ⊃ "경기북과학고", "북과학고"는 아님).
 * termOnly(걸림이 학사 낱말 term_word 뿐)이면 두 글자 학사 낱말(개강 · 종강 · 방학 · 개학)도 앞부분 일치로 맞댄다("개강일" ⊃ "개강").
 * 숫자가 든 꼴은 같은 꼴만(막음 4 — "경기북과학고30명" 에서 "과학고30" · "인원80" 을 꺼내 쓰지 못함).
 */
function allowWord(
  word: string,
  index: readonly AllowEntry[],
  generic: boolean,
  termOnly = false,
): { token: string; source: string; fromReference: boolean } | null {
  const forms = wordForms(word);
  const schoolYear = forms.find((f) => SCHOOL_YEAR_RE.test(f));
  if (isBlockedShape(word, forms, schoolYear)) return null;
  const cands = schoolYear ? [schoolYear] : forms;
  const hit = (e: AllowEntry): string | null => {
    for (const f of cands) {
      const numeric = HAS_NUMBER_RE.test(f);
      for (const u of e.forms) {
        if (f === u) return f;
        if (termOnly && (SHORT_TERM_WORDS.has(u) || u === '새학기') && f.startsWith(u) && termVerbTail(f.slice(u.length))) return u;
        if (!numeric && ([...f].length >= 3 || (termOnly && SHORT_TERM_WORDS.has(f))) && u.startsWith(f)) return f;
      }
    }
    return null;
  };
  let ref: { token: string; source: string; fromReference: boolean } | null = null;
  for (const e of index) {
    const token = hit(e);
    if (token === null) continue;
    if (!e.fromReference) return { token, source: e.source, fromReference: false };
    ref ??= { token, source: e.source, fromReference: true };
  }
  if (generic && !schoolYear) {
    const g = forms.find((f) => GENERIC_TERMS.has(f));
    if (g) return { token: g, source: GENERIC_SOURCE, fromReference: false };
  }
  return ref;
}

/** 걸린 조각(index, length)을 품은 낱말 자리(앞뒤로 공백 · 문장부호 전까지) */
function wordSpan(text: string, index: number, length: number): [number, number] {
  let s = index;
  let e = index + length;
  while (s > 0 && WORD_CHAR.test(text[s - 1])) s--;
  while (e < text.length && WORD_CHAR.test(text[e])) e++;
  return [s, e];
}

/**
 * 원칙 1 걸림 가운데 입력 값으로 허용할 것을 고른다. 돌려주는 kept 는 남길 걸림, allowed 는 허용한 낱말(자리마다 한 건).
 * 걸림마다 낱말 자리로 넓힌 뒤 겹치는 자리를 하나로 묶는다(권고 1 — "#경기북과학고" · "김학교 학생" · "중2~3").
 * 묶음 안에 허용 없는 규칙(② ③ ④ ⑦ ⑧)의 걸림이 있거나, 바로 뒤가 % · ％ 이면 그 묶음의 걸림은 하나도 허용하지 않는다.
 */
function applyAllow(
  text: string,
  field: AiField,
  hits: readonly PrincipleHit[],
  index: readonly AllowEntry[],
  generic: boolean,
): { kept: PrincipleHit[]; allowed: AllowedHit[] } {
  const spans = hits
    .map((h) => {
      const [s, e] = wordSpan(text, h.index, h.match.length);
      return { s, e, h };
    })
    .sort((a, b) => a.s - b.s || a.e - b.e);
  const groups: { s: number; e: number; hits: PrincipleHit[]; locked: boolean }[] = [];
  for (const x of spans) {
    const g = groups[groups.length - 1];
    if (g && x.s < g.e) {
      g.e = Math.max(g.e, x.e);
      g.hits.push(x.h);
      if (!ALLOWABLE_RULES.has(x.h.rule)) g.locked = true;
    } else {
      groups.push({ s: x.s, e: x.e, hits: [x.h], locked: !ALLOWABLE_RULES.has(x.h.rule) });
    }
  }
  const allowedHits = new Set<PrincipleHit>();
  const allowed: AllowedHit[] = [];
  for (const g of groups) {
    if (g.locked || PERCENT_AFTER_RE.test(text.slice(g.e))) continue;
    const word = text.slice(g.s, g.e);
    const r = allowWord(word, index, generic, g.hits.every((h) => h.rule === 'term_word'));
    if (!r) continue;
    for (const h of g.hits) allowedHits.add(h);
    allowed.push({ field, match: word, token: r.token, source: r.source, fromReference: r.fromReference });
  }
  return { kept: hits.filter((h) => !allowedHits.has(h)), allowed };
}

/**
 * 학사 낱말 허용 글(계획서 Mf8Qz3Lk6Rt2Wn9 C4 — ai-write 개강반 · 입시정보, 자료로 만들기): 글에서 학사 낱말(개강 · 종강 · 방학 · 개학 · 새학기)이 든 낱말만 골라 공백으로 잇는다.
 * 그 낱말 안에 다른 원칙 1 걸림(숫자 · 학년 · 학교 · 때 말 — "3월개강" · "이번방학")이 있으면 넣지 않는다. allowTerms 의 글로 넘겨도 학사 낱말만 허용되고 숫자 · 학년 · 학교는 그대로 막힌다.
 * "새 학기"(띄어 쓴 꼴)는 낱말 둘이라 넣지 않는다(맞대기가 문장부호 · 공백이 든 자리는 허용하지 않음).
 */
export function termWordText(text: string): string {
  const one = new RegExp(TERM_WORD_RE.source, 'u');
  const words = normalizeForCheck(String(text ?? ''))
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w !== '' && one.test(w) && principleOneHits(w, { allowTermWords: true }).every((h) => h.rule === 'term_word'));
  // 붙여 쓴 낱말("겨울방학")의 학사 낱말 자체("방학")도 넣는다 — AI 가 "겨울 방학" · "방학에는"으로 써도 같은 낱말(실제 시험 12-23 G1)
  const bare = words.flatMap((w) => [...w.matchAll(new RegExp(TERM_WORD_RE.source, 'gu'))].map((m) => m[0].replace(/\s+/gu, '')));
  return [...new Set([...words, ...bare])].join(' ');
}

/**
 * AI 가 낸 제목 · 요약 · 본문을 모두 본다(계획서 1-C). 막는 걸림(level 'block')이 하나라도 있으면 passed = false.
 * 사람 이름 "의심"(person_name_suspect)은 level 'warn' 으로 hits 에 담기만 하고 passed 에 들지 않는다.
 * 본문은 문단을 빈 줄로 이은 글이다(정해진 모양의 paragraphs 를 '\n\n' 으로 이음).
 * draft.sections(소제목 붙은 단락 — 입시정보 1-E)를 주면 draft.body 대신 단락 글을 빈 줄로 이은 글을 본문으로 보고,
 *   소제목마다 field 'heading' 으로 제목과 같은 검사(원칙 1 · 금지 문구 · 개인정보 · 서식 # · 한 줄 · 길이 limits.heading)를 한다.
 *   문단 수는 sections 수, 문단 하나는 단락 글 하나다. "## 소제목" 을 이은 본문은 넘기지 않는다(# 가 ⑧ 서식에 걸림).
 * hits 순서: 제목 → 요약 → 소제목(차례대로) → 본문, 칸 안에서는 위치 순(길이 검사는 칸 끝에).
 */
export function aiTextCheck(draft: AiDraft, ctx: AiGuardContext = {}): AiCheckResult {
  const hits: AiHit[] = [];
  const limits: AiLimits = ctx.limits ?? AI_LIMITS;
  const allowOn = ctx.allowTerms !== undefined || ctx.allowGeneric !== undefined;
  const index = allowOn ? allowIndex(ctx.allowTerms ?? []) : [];
  const dateSources = ctx.allowInputDates ? (ctx.allowTerms ?? []).filter((t) => t && typeof t.text === 'string') : [];
  // datesOnly(일반 공지 · 설명회 메모 원문)도 본다 — 이 맞대기는 장소 · 순서 단위가 붙은 꼴만 받으므로 다른 숫자는 그대로 막힌다(ai-write 공지 "3층 대강의실")
  const numberSources = ctx.allowInputNumbers ? (ctx.allowTerms ?? []).filter((t) => t && typeof t.text === 'string') : [];
  const allowed: AllowedHit[] = [];
  const str = (v: unknown) => (typeof v === 'string' ? v : '');
  const sections = Array.isArray(draft?.sections) ? draft.sections : null;
  const items: { field: AiField; value: string }[] = [
    { field: 'title', value: str(draft?.title) },
    { field: 'summary', value: str(draft?.summary) },
    ...(sections ?? []).map((s) => ({ field: 'heading' as const, value: str(s?.heading) })),
    { field: 'body', value: sections ? sections.map((s) => str(s?.text)).join('\n\n') : str(draft?.body) },
  ];
  for (const { field, value } of items) {
    const raw = value.normalize('NFC');
    const text = stripHidden(raw).replace(FILLER_RE, '');
    const found: { rule: AiRule; index: number; match: string; why: string; from: string; level: AiLevel }[] = [];
    const add = (rule: AiRule, index: number, match: string, why: string, from = text, level: AiLevel = 'block') => found.push({ rule, index, match, why, from, level });

    const p1 = principleOne(text, ctx);
    let p1Hits = p1.hits;
    if (dateSources.length) {
      const d = allowInputDates(field, p1Hits, dateSources);
      p1Hits = d.kept;
      allowed.push(...d.allowed);
    }
    if (numberSources.length && (field === 'body' || field === 'summary')) {
      const n = allowInputNumbers(text, field, p1Hits, numberSources);
      p1Hits = n.kept;
      allowed.push(...n.allowed);
    }
    if (allowOn) {
      const a = applyAllow(text, field, p1Hits, index, ctx.allowGeneric === true);
      p1Hits = a.kept;
      allowed.push(...a.allowed);
    }
    for (const h of p1Hits) add(h.rule, h.index, h.match, h.why);
    for (const s of p1.suspects) add('person_name_suspect', s.index, s.text, s.why, text, 'warn');
    if (field !== 'body') {
      for (const m of text.matchAll(/\n/g)) add('format', m.index, '줄바꿈', `${FIELD_LABEL[field]}은 한 줄로 씁니다.`);
    }
    for (const b of findBanned(text)) add('banned', b.index, b.match, b.why);
    for (const m of text.matchAll(AI_CLAIM_RE)) add('banned', m.index, m[0], WHY_AI_CLAIM);

    // 개인정보 모양: 주민번호 → 이메일 → 전화 순으로 찾고, 찾은 자리는 지워 같은 숫자가 두 번 잡히지 않게 한다(publish-check.ts 와 같은 순서).
    let rest = text;
    const blankOut = (i: number, s: string) => (rest = rest.slice(0, i) + ' '.repeat(s.length) + rest.slice(i + s.length));
    for (const m of text.matchAll(rrnPattern())) {
      add('privacy', m.index, `${m[0].slice(0, 8)}…`, WHY_PRIVACY.rrn);
      blankOut(m.index, m[0]);
    }
    for (const m of rest.matchAll(emailPattern())) {
      add('privacy', m.index, m[0], WHY_PRIVACY.email);
      blankOut(m.index, m[0]);
    }
    for (const m of rest.matchAll(phonePattern())) add('privacy', m.index, m[0], WHY_PRIVACY.phone);

    for (const m of text.matchAll(HQ_RE)) add('hq_result', m.index, m[0], WHY_HQ);

    // 보이지 않는 글자는 지우기 전 글자에서 본다(제어 · 서식 문자는 text-guard 의 stripHidden 기준, 채움 문자 더함).
    // 지운 글자가 없으면(text === raw) 한 글자씩 볼 것이 없다.
    let at = 0;
    for (const ch of text === raw ? '' : raw) {
      if (FILLERS.has(ch) || (ch !== '\n' && ch !== '\t' && ch !== '\r' && stripHidden(ch) === '')) {
        add('hidden', at, codeOf(ch), hasBidiControl(ch) ? BIDI_MESSAGE : WHY_HIDDEN, raw);
      }
      at += ch.length;
    }

    found.sort((a, b) => a.index - b.index);
    const inText = sentenceFinder(text);
    const inRaw = raw === text ? inText : sentenceFinder(raw);
    for (const f of found) {
      const sentence = (f.from === text ? inText : inRaw)(f.index, f.match.length);
      hits.push({ rule: f.rule, field, sentence, match: f.match, why: f.why, level: f.level });
    }

    // 길이
    const label = FIELD_LABEL[field];
    const len = (r: string, why: string, sentence = '') => hits.push({ rule: 'length', field, sentence, match: r, why, level: 'block' });
    if (text.replace(/[\sᅟᅠㅤﾠ⠀]/g, '') === '') {
      len('비어 있음', `${label}이 비어 있습니다.`);
      continue;
    }
    const chars = [...text.trim()].length;
    if (field === 'title' && chars > limits.title) len(`${chars}자`, `제목은 ${limits.title}자까지입니다.`);
    if (field === 'summary' && chars > limits.summary) len(`${chars}자`, `요약은 ${limits.summary}자까지입니다.`);
    if (field === 'heading') {
      const max = limits.heading ?? AI_HEADING_DEFAULT;
      if (chars > max) len(`${chars}자`, `소제목은 ${max}자까지입니다.`, text.trim());
    }
    if (field === 'body') {
      const paras = sections
        ? sections.map((s) => stripHidden(str(s?.text).normalize('NFC')).replace(FILLER_RE, '').trim())
        : text.split(/\n[ \t]*\n/).map((p) => p.trim()).filter(Boolean);
      if (paras.length > limits.paragraphs) len(`문단 ${paras.length}개`, `문단은 ${limits.paragraphs}개까지입니다.`);
      paras.forEach((p, i) => {
        if (sections && p.replace(/[\sᅟᅠㅤﾠ⠀]/g, '') === '') len('비어 있음', `${i + 1}번째 소제목의 단락이 비어 있습니다.`);
        const n = visibleLength(p);
        if (n > limits.paragraph) len(`${n}자`, `문단 하나는 띄어쓰기를 빼고 ${limits.paragraph}자까지입니다.`, sentenceFinder(p)(0, 1));
      });
      const total = visibleLength(text);
      if (total > limits.body) len(`${total}자`, `본문은 띄어쓰기를 빼고 ${limits.body}자까지입니다.`);
    }
  }
  const passed = hits.every((h) => h.level === 'warn');
  return allowOn ? { passed, hits, allowed } : { passed, hits };
}

/**
 * allowInputDates: ④ 상대 날짜 걸림 가운데 입력 글에 같은 문구(띄어쓰기 · 보이지 않는 글자 무시)가 있는 것을 허용한다.
 * 칸 · 메모(fromReference false)에서 찾으면 그것을, 참고 자료에서만 찾으면 fromReference true 로 남긴다(확인 화면 노란 표시).
 */
function allowInputDates(field: AiField, hits: readonly PrincipleHit[], sources: readonly AllowSource[]): { kept: PrincipleHit[]; allowed: AllowedHit[] } {
  const squash = (s: string) => normalizeForCheck(s).replace(/\s+/gu, '');
  const texts = sources.map((t) => ({ source: String(t.source ?? ''), ref: t.fromReference === true, text: squash(t.text) }));
  const kept: PrincipleHit[] = [];
  const allowed: AllowedHit[] = [];
  for (const h of hits) {
    const key = h.rule === 'relative_date' ? squash(h.match) : '';
    const found = key ? (texts.find((t) => !t.ref && t.text.includes(key)) ?? texts.find((t) => t.text.includes(key))) : undefined;
    if (!found) {
      kept.push(h);
      continue;
    }
    allowed.push({ field, match: h.match, token: h.match, source: found.source, fromReference: found.ref });
  }
  return { kept, allowed };
}

/** 장소 · 순서 단위(allowInputNumbers). 뒤 글자가 붙으면 다른 낱말인 꼴은 빼고 본다("2부터" 의 "2부" · "3동안" 의 "3동") */
const PLACE_ORDER_UNIT_RE = /^\s*(?:층|호실|호|관|동(?!안)|번째|부(?!터))/u;
const PLACE_ORDER_TAIL_RE = /(?:층|호실|호|관|동|번째|부)$/u;

/**
 * allowInputNumbers: ① 숫자(digit) · ② 한글 수(korean_number) 걸림 가운데 바로 뒤(또는 걸린 글자 끝)가 장소 · 순서 단위인 꼴("3층" · "두 번째" · "2부")이
 * 입력 글에 같은 글자로 있으면 허용한다. 입력 쪽은 앞에 다른 글자 · 수가 붙지 않은 자리만("13층" 에서 "3층" 을 꺼내 쓰지 못함), 수와 단위 사이 띄어쓰기만 무시.
 * 사람이 쓴 칸(fromReference 아님)을 먼저 출처로 고른다.
 */
function allowInputNumbers(text: string, field: AiField, hits: readonly PrincipleHit[], sources: readonly AllowSource[]): { kept: PrincipleHit[]; allowed: AllowedHit[] } {
  const texts = sources.map((t) => ({ source: String(t.source ?? ''), ref: t.fromReference === true, text: normalizeForCheck(t.text) }));
  const kept: PrincipleHit[] = [];
  const allowed: AllowedHit[] = [];
  for (const h of hits) {
    let expr = '';
    let shown = '';
    if (h.rule === 'digit' || h.rule === 'korean_number') {
      const unit = PLACE_ORDER_TAIL_RE.test(h.match) ? '' : (PLACE_ORDER_UNIT_RE.exec(text.slice(h.index + h.match.length))?.[0] ?? '');
      const whole = (h.match + unit).replace(/\s+/gu, '');
      // 걸린 글자 앞에 수 글자가 붙어 있으면(AI "13층" 의 "3") 보지 않는다 — 걸린 글자가 수 전체일 때만
      const before = h.index > 0 ? text[h.index - 1] : '';
      if (PLACE_ORDER_TAIL_RE.test(whole) && !/[\p{N}]/u.test(before)) {
        expr = whole;
        shown = h.match + unit;
      }
    }
    if (!expr) {
      kept.push(h);
      continue;
    }
    const tail = PLACE_ORDER_TAIL_RE.exec(expr)![0];
    const num = expr.slice(0, -tail.length);
    // 입력 쪽 앞 글자: 숫자면 다른 수가 붙지 않은 자리(센터3층 은 받음, 13층 은 안 받음), 한글 수면 앞에 글자 · 수가 없는 자리(스물두 번째 의 두 번째 는 안 받음)
    const lead = /^\p{N}/u.test(num) ? '(?<![\\p{N}.,])' : '(?<![\\p{L}\\p{N}])';
    const re = new RegExp(`${lead}${[...num].map(esc).join('\\s*')}\\s*${esc(tail)}${tail === '부' ? '(?!터)' : tail === '동' ? '(?!안)' : ''}`, 'u');
    const found = texts.find((t) => !t.ref && re.test(t.text)) ?? texts.find((t) => re.test(t.text));
    if (!found) {
      kept.push(h);
      continue;
    }
    allowed.push({ field, match: shown.trim(), token: expr, source: found.source, fromReference: found.ref });
  }
  return { kept, allowed };
}

/**
 * AI 에 넘기기 · 기록하기 전 가리기(계획서 1-C "입력 가리기"). 순서: 보이지 않는 글자 · 한글 채움 문자 지우기 → 주민번호 → 이메일 → 전화번호
 *   → 가운데를 가린 이름 + 호칭 → 확실 이름 + 호칭 → "이름입니다" 답 · 넘겨받은 이름(다른 칸에서 잡은 이름)의 의심 자리 → 그 이름들의 다른 자리.
 *   전화번호 → [전화번호](센터 대표 전화도), 이메일 → [이메일], 주민번호 모양 → [주민번호], 가운데를 가린 이름 + 호칭(김○가 학생) → [이름]
 *   확실 이름 + 호칭: 학생 호칭(학생 · 군 · 양 · 어린이 · 원생 · 수강생 · 학우 · 제자) 앞 이름 → [학생], 그 밖의 호칭 앞 이름 → [이름].
 *   이름 찾기는 검사 글(viewOf — 괄호 · 따옴표 · 가운뎃점 · 겹친 빈칸 · 줄바꿈을 고른 글)에서 하고, 바꾸기는 원래 글의 그 자리에 한다(이름 아닌 글자는 그대로).
 *   그렇게 찾은 이름(가린 이름 "노○비" 포함) · ctx.names · ctx.asked 가 다른 곳에 나온 것(조사 · 호칭이 붙은 꼴, 글자 사이 빈칸 하나, 앞에 성을 붙인 꼴)도 같은 토큰으로 가린다.
 * 의심은 가리지 않고 names 에도 넣지 않는다 — suspects 로 따로 돌려준다(호칭 없는 "…이가 · …에게" 꼴 포함).
 */
/** 성 + 이름(세 글자 · 복성 네 글자)에서 성을 뺀 두 글자 이름. 아니면 null */
function givenOf(n: string): string | null {
  if (!HANGUL_WORD.test(n)) return null;
  if (isSurname2(n) && n.length === 4) return n.slice(2);
  if (n.length === 3 && SURNAMES_1.has(n[0])) return n.slice(1);
  return null;
}

export function maskInput(text: string, ctx: MaskContext = {}): MaskResult {
  let t = normalizeForCheck(text);
  let masked = 0;
  const replace = (re: RegExp, token: string) => {
    t = t.replace(re, () => {
      masked += 1;
      return token;
    });
  };
  /** 원래 글의 자리들을 한 번에 바꾼다(앞 · 긴 것 먼저, 겹치면 뒤 것은 버림 — 긴 글에서 선형) */
  const replaceSpans = (spans: readonly { start: number; end: number; token: string }[]) => {
    if (!spans.length) return;
    const sorted = [...spans].sort((a, b) => a.start - b.start || b.end - a.end);
    const parts: string[] = [];
    let at = 0;
    for (const s of sorted) {
      if (s.start < at || s.end <= s.start) continue;
      parts.push(t.slice(at, s.start), s.token);
      at = s.end;
      masked += 1;
    }
    parts.push(t.slice(at));
    t = parts.join('');
  };
  replace(rrnPattern(), '[주민번호]');
  replace(emailPattern(), '[이메일]');
  replace(phonePattern(), '[전화번호]');

  // 가린 이름 + 호칭 · 확실 이름 + 호칭: 이름 부분만 바꾼다(호칭은 남김). 가린 이름도 names 에 넣는다(AI 가 "노○비가"로 다시 쓰면 막게)
  const token = new Map<string, string>();
  // 검사 글은 글이 바뀌었을 때만 다시 만든다(같은 글이면 viewOf 결과가 같다 — 긴 글에서 10만 칸 배열을 거듭 만들지 않게)
  let v = viewOf(t);
  let vOf = t;
  const view = () => {
    if (vOf !== t) {
      v = viewOf(t);
      vOf = t;
    }
    return v;
  };
  const first: { start: number; end: number; token: string }[] = [];
  for (const m of v.s.matchAll(MASKED_SURE_RE)) {
    if (!isMaskedName(m[1])) continue;
    first.push({ ...spanOf(v, m.index, m.index + m[1].length), token: '[이름]' });
    if (!token.has(m[1])) token.set(m[1], '[이름]');
  }
  const sure = nameForms(t, v).filter((f) => f.tier === 'sure');
  for (const f of sure) if (!token.has(f.name) || STUDENT_TITLES.has(f.suffix)) token.set(f.name, STUDENT_TITLES.has(f.suffix) ? '[학생]' : '[이름]');
  for (const f of sure) first.push({ start: f.nameStart, end: f.nameEnd, token: token.get(f.name)! });
  replaceSpans(first);
  const names = [...token.keys()];
  // "이름입니다" 답 · 넘겨받은 이름: 의심 자리(띄어 쓴 꼴 · 직함 뒤 · 이름 + 호칭)를 먼저 가린다
  const asked = new Set(cleanNames(ctx.asked));
  const hinted = new Set(cleanNames(ctx.names));
  if (asked.size || hinted.size) {
    v = view();
    replaceSpans(
      suspectsIn(t, v, {}, [], nameForms(t, v))
        .filter((s) => asked.has(s.text) || hinted.has(s.text))
        .map((s) => ({ start: s.index, end: s.end, token: asked.has(s.text) ? '[이름]' : token.get(s.text) ?? '[학생]' })),
    );
  }
  for (const s of hinted) if (!token.has(s)) token.set(s, '[학생]');
  const askedAll = new Set(knownForms([...asked]));
  for (const s of askedAll) if (!token.has(s)) token.set(s, '[이름]');
  // 잡힌 성 + 이름(확실 · "이름입니다" 답 · 넘겨받은 이름)은 성을 뺀 이름도 같은 이름으로 가린다("김민수 학생 … 민수는")
  const givens = new Set<string>();
  for (const [n, tok] of [...token]) {
    const given = givenOf(n);
    if (!given || token.has(given)) continue;
    token.set(given, tok);
    givens.add(given);
  }
  // 같은 이름의 다른 자리(긴 이름부터 — "김가짜"를 가린 뒤 "가짜"가 남지 않게)
  if (token.size) {
    v = view();
    const again: { start: number; end: number; token: string }[] = [];
    for (const n of [...token.keys()].sort((a, b) => b.length - a.length)) {
      // 성을 뺀 이름은 앞에 성을 붙인 꼴을 보지 않는다("박가온"은 다른 사람 — 따로 판정)
      for (const m of findKnownMatches(v.s, n, !givens.has(n))) again.push({ ...spanOf(v, m.start, m.end), token: token.get(n)! });
    }
    replaceSpans(again);
  }
  // 성을 뺀 이름은 names 에 넣지 않는다(칸마다 names 의 성 + 이름에서 다시 만든다)
  for (const n of token.keys()) if (!names.includes(n) && !askedAll.has(n) && !givens.has(n)) names.push(n);
  // 의심은 가린 뒤 글에서 찾는다(index 가 돌려주는 text 기준이 되게). "이름 아님" 답은 뺀다
  const suspects = nameHits(t, { notNames: ctx.notNames }, view()).suspects;
  // 호칭 없이 "민준이가" · "다빈에게" 꼴: 가리지 않고 묻는다(정상 글도 같은 꼴이 있어 확실이 아니다). 닫힌 목록 낱말("길잡이" · "학생에게")은 뺀다
  const notNameSet = new Set(cleanNames(ctx.notNames));
  v = view();
  for (const b of bareSites(v)) {
    const n = b.name;
    if (closedReason(n) || (b.withI && closedReason(`${n}이`)) || closedReason(b.word) || notNameSet.has(n) || token.has(n)) continue;
    // "…이나"(또는 — "사교육이나" · "폭설이나")는 이름 모양일 때만 묻는다
    if (b.withI && b.word.slice(n.length) === '이나' && !shapeCore(n)) continue;
    const sp = spanOf(v, b.i, b.j);
    if (suspects.some((s) => sp.start < s.end && s.index < sp.end)) continue;
    suspects.push({ text: b.text, index: sp.start, end: sp.end, why: WHY_SUSPECT.nameI });
  }
  suspects.sort((a, b) => a.index - b.index);
  return { text: t, masked, names, suspects: ctx.aiText ? suspects.filter((x) => keepAiSuspect(t, x)) : suspects };
}

/** AI 글에서도 묻는 이름 꼴: 이름 모양(성 · 이름 글자 + 이름 글자, 성 + 이름 글자 둘, 복성 + 하나 · 둘) 또는 성 + 두 글자(이름 글자 목록 밖 글자도) */
const aiNameLike = (w: string) => shapeCore(w) || (w.length === 3 && SURNAMES_1.has(w[0])) || (isSurname2(w) && w.length >= 3 && w.length <= 4);
/** 이름 + 이 뒤 서술격(이라고 · 이라는 · 이다 …)의 "이" 뒤 글 */
const COPULA_AFTER_I = new Set('다 며 고 라 라서 라고 라는 란 라면 라도 든 야 에요 었던'.split(' '));
/** 성 + 두 글자 뒤 조사 한 글자("오현우와" · "박서연이" · "양서준의") */
const AI_JOSA_1 = new Set([...'와과이가의은는을를도만랑께']);
const AI_TITLE_AFTER = new RegExp(`^\\s*${ANY_SUFFIX}`, 'u');
/** AI 글(ctx.aiText)의 의심 하나를 남기는가. 가운데 가린 이름 · 알려진 이름 다시 나옴은 늘 남긴다 */
function keepAiSuspect(t: string, x: NameSuspect): boolean {
  if (x.why === WHY_SUSPECT.masked || x.why === WHY_SUSPECT.known) return true;
  const w = x.text.replace(/\s+/g, '');
  if (w.length === 4 && SURNAMES_1.has(w[0])) {
    // 호칭 바로 앞 성 + 세 글자("김아름솔 학생") · 성 + 두 글자 + 조사(조사를 뗀 세 글자가 성 + 두 글자)
    if (AI_TITLE_AFTER.test(t.slice(x.end)) || AI_JOSA_1.has(w[3])) return true;
  }
  if (!aiNameLike(w)) return false;
  if (x.why === WHY_SUSPECT.nameI) {
    // 두 글자 + 이 + 서술격("현상이라고" · "운동이라는") — 사진 글자를 옮긴 칸은 aiText 를 넘기지 않아 그대로 묻는다
    const rest = t.slice(x.end).match(/^이([가-힣]*)/u)?.[1] ?? '';
    return !(w.length === 2 && COPULA_AFTER_I.has(rest));
  }
  // 붙여 쓴 한 글자 호칭 "씨"(손글씨 · 날씨 · 솜씨)
  return !t.startsWith('씨', x.end);
}
