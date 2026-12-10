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

export type AiField = 'title' | 'summary' | 'body';

/** 화면에 보일 규칙 이름 */
export const RULE_LABEL: Readonly<Record<AiRule, string>> = {
  digit: '숫자',
  korean_number: '한글로 쓴 수',
  day_time: '요일 · 때',
  relative_date: '날짜를 가리키는 말',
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

export const FIELD_LABEL: Readonly<Record<AiField, string>> = { title: '제목', summary: '요약', body: '본문' };

export interface AiGuardContext {
  /** 메모 · 자료에서 뽑은 사람 이름(maskInput 의 names). AI 문장에 다시 나오면 ⑦ 로 건다. 기록 표에 남기지 않는다. */
  knownNames?: readonly string[];
  /** 메모 · 자료에서 "의심"으로 본 말(maskInput 의 suspects 의 text). AI 문장에 다시 나오면 의심(warn)으로 알린다. 막지 않는다. */
  suspectNames?: readonly string[];
  /** 학교 이름(실적 results.school 등). AI 문장에 나오면 ⑥ 으로 건다. */
  schoolNames?: readonly string[];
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
}

export interface AiDraft {
  title: string;
  summary: string;
  body: string;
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

/** 사람 이름일 수 있는 말(의심). 막지도 가리지도 않고 알린다 */
export interface NameSuspect {
  text: string;
  index: number;
  why: string;
}

// ── 이유 문구 ───────────────────────────────────────────

// 화면에 보이는 이유 글이라 내부 용어("원칙 1")를 넣지 않는다(2026-12-09 운영 시험 뒤 결정)
const P1 = 'AI 문장에는';
const FIX = '틀 자료 칸(표 · 일정 상자)이 그리는 값이므로 문장에서 빼세요.';
const WHY: Readonly<Record<PrincipleRule, string>> = {
  digit: `${P1} 숫자를 쓰지 않습니다(날짜 · 시간 · 인원 · 금액 · 횟수). ${FIX}`,
  korean_number: `${P1} 한글로 쓴 수(세 명 · 한 번 · 일주일)도 쓰지 않습니다. ${FIX}`,
  day_time: `${P1} 요일 · 때(월요일 · 주말 · 오후 · 저녁)를 쓰지 않습니다. ${FIX}`,
  relative_date: `${P1} 날짜를 가리키는 말(오늘 · 다음 주 · 올해 · 방학 · 개강)을 쓰지 않습니다. ${FIX}`,
  grade: `${P1} 학년(초등 · 중학생 · 학년 · 예비 중)을 쓰지 않습니다. 대상 학년은 틀 자료 칸이 그립니다.`,
  school: `${P1} 학교 이름 · 학교 종류를 쓰지 않습니다. 실적은 실적 자료에서만 보입니다.`,
  person_name: `${P1} 사람 이름을 쓰지 않습니다(학생 · 선생님 · 학부모). 이름 없이 쓰세요.`,
  format: 'AI 문장에는 서식 기호(# * [ ] < > { } |) · 목록 기호 · 인터넷 주소 · 이모지 · 겹친 느낌표/물음표를 쓰지 않습니다. 평범한 문장으로 쓰세요.',
};
const WHY_PRIVACY = {
  rrn: '주민번호 모양입니다. 글에 넣지 않습니다.',
  email: '이메일 주소 모양입니다. 글에 개인 연락처를 넣지 않습니다.',
  phone: '전화번호 모양입니다. AI 문장에는 전화번호를 넣지 않습니다(센터 전화는 화면이 그립니다).',
};
const WHY_HIDDEN = '보이지 않는 글자입니다. 화면에 보이지 않는 글자는 AI 문장에 넣지 않습니다.';
const WHY_HQ = '본사(와이즈만) · 전국 실적처럼 읽히는 문구입니다. 실적은 우리 센터 자료(results)만 씁니다.';

// ── 공통 조각 ───────────────────────────────────────────

/** 단위 · 낱말 뒤에 올 수 있는 것: 글 끝 · 한글이 아닌 글자 · 조사 · 흔한 뒷말("다음 주제"의 "주" 는 걸지 않게) */
const AFTER =
  '(?=$|[^가-힣]|이|가|은|는|을|를|의|에|도|만|씩|째|과|와|께|로|으로|부터|까지|동안|간|쯤|정도|마다|나|밖에|안|내|후|뒤|전|반|짜리|가량|여|남짓|당)';
/** 이름 뒤에 올 수 있는 것(3차: 뿐 · 마다 · 조차 · 부르는 야 · 아 · 예요 · 인데 더함) */
const AFTER_NAME =
  '(?=$|[^가-힣]|이|가|은|는|을|를|의|도|과|와|께|에게|한테|랑|들|에|만|로|으로|입니다|부터|까지|처럼|보다|하고|씨|뿐|마다|조차|야|아|예요|인데)';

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
// 두 단(2026-12-10 PR #89 2차 재작업, 총괄 결정 · 3차 재작업에서 넓힘). 학생 · 직원 실명이 밖으로 나가는 것을 막되, 정상 안내문 · 메모를 망가뜨리지 않는다.
//   확실(person_name — 막음 · 가림): 이름 + 확실 호칭(SURE_TITLES) — 2026-12-09 전 판(main)이 잡던 꼴(src/lib/__tests__/ai-name-main.mjs 가 고정)과
//     그 모양만 다른 것(빈칸 0~3칸 · 줄바꿈 · 괄호 호칭 "김가짜(학생)" · 따옴표 · 괄호로 싼 이름 "'김가빈' 학생" · 성을 띄어 쓴 "김 가빈 학생" · "김 가 빈 학생"),
//     가운데를 가린 이름 + 호칭("김○가 학생" · "김○가님" · "남궁○민 학생" · "김○ 학생"), 메모에서 확실로 뽑은 이름(knownNames)의 재등장.
//     가리기(maskInput)는 확실 단이 찾은 자리(nameForms)를 그대로 바꾼다 — 확실로 잡힌 이름은 반드시 가려진다(3차 새 문제 2).
//     빼는 것은 "이름일 수 없는 근거"가 있을 때만: 확인된 낱말 목록(NOT_NAME_WORDS · HADA_STEMS 꼴), 호칭 · 흔한 명사 + 조사.
//     끝 꼴로 고르는 꾸밈말(…신 · …실 · …해 · …하며 — DEMOTE_END)은 확실에서 빼되 버리지 않고 의심으로 내린다(3차 새 문제 4).
//   의심(person_name_suspect — 막지 않음 · 가리지 않음 · 알림): 직함 + 이름 꼴 전부("원장 김가짜" · "원장님김가짜" · "원장/김가짜" · "원장 '김가빈'" · "원장 김 가빈"),
//     이름 + 넓힌 직함(WIDE_TITLES: "김가빈 담임" · "최가율 교사"), 호칭 없는 가린 이름("원장 김○가" · "김○○는"),
//     성 + 두 글자 + 의 + 호칭("김정의 학생"), 꾸밈말 꼴 + 호칭("보내신 학부모님"), 메모에서 의심으로 본 말(suspectNames)의 재등장.

/**
 * 호칭 · 직함 목록(한 곳 — 이름 뒤에 오는 꼴과 앞에 오는 꼴이 함께 쓴다. 3차 새 문제 3 "호칭 비대칭").
 *   SURE_TITLES: 이름 뒤에 오면 확실. STUDENT_TITLES: 그 가운데 학생을 가리키는 말(가릴 때 [학생], 나머지는 [이름]).
 *   WIDE_TITLES: 넓힌 직함 — 이름 뒤에 와도 의심. 높임(님)을 붙인 꼴(코치님 · 멘토님 …)은 강사님 · 팀장님처럼 확실(main 이 "…님"으로 잡던 것을 내리지 않게).
 *   앞에 오는 꼴(직함 + 이름)은 두 글자 이상인 것 전부 의심(TITLE_FIRST).
 */
const SURE_TITLES = [
  ...'학부모님 어머님 아버님 어머니 아버지 담임선생님 선생님 센터장님 센터장 부원장님 부원장 원장님 원장 실장님 실장 강사님 강사'.split(' '),
  ...'대표님 팀장님 팀장 교수님 교수 박사님 코치님 멘토님 튜터님 조교님 어린이 학생 원생 수강생 학우 제자 쌤 군 양 님 씨'.split(' '),
];
const STUDENT_TITLES = new Set(['학생', '군', '양', '어린이', '원생', '수강생', '학우', '제자']);
const WIDE_TITLES = '학부모 담임 교사 코치 대표 선생 박사 멘토 튜터 조교'.split(' ');
const WIDE_SET = new Set(WIDE_TITLES);
const longestFirst = (xs: readonly string[]) => [...new Set(xs)].sort((a, b) => b.length - a.length);
const PERSON_SUFFIX = `(?:${longestFirst(SURE_TITLES).join('|')})`;
const ANY_SUFFIX = `(?:${longestFirst([...SURE_TITLES, ...WIDE_TITLES]).join('|')})`;
const TITLE_FIRST = `(?:${longestFirst([...SURE_TITLES, ...WIDE_TITLES].filter((x) => x.length >= 2)).join('|')})`;

/** 호칭 없이 "민준이가" 모양(가리기에만 쓴다 — AI 문장 검사에는 쓰지 않음) */
const NAME_I_RE = /(?<![가-힣])([가-힣]{2,4})이(?:가|는|를|도|랑|와|의|한테|에게|하고)(?![가-힣])/gu;

/** 호칭 앞에 와도 이름이 아닌 말("모든 학생" · "수학 선생님" · "고객님") — scripts/quality/facts.mjs 의 목록 + 더함 */
const NOT_NAMES = new Set(
  (
    '모든 우리 재원 참가 신입 해당 많은 여러 전체 초등 중등 고등 재학 합격 예비 일반 영재 우수 지원 희망 담당 대표 학부모 수강 기존 신규 현역 졸업 ' +
    '각반 담임 다른 같은 이번 지난 다음 올해 작년 내년 수학 과학 상담 원장 센터 학원 교육 진단 영재원 학교 반별 개별 소수 정원 대상 학년별 해당반 ' +
    '학생 선생님 친구 여러분 부모님 선생 부모 어머 아버 고객 회원 사모 선배 후배 사장 교수 박사 회장 팀장 센터장 원감 교감 교장 부원장 실장 강사 ' +
    '영어 국어 사회 물리 화학 생물 지구 탐구 코딩 과목 수업 담임선생 좋은 작은 높은 젊은 어린 새로운 어떤 처음 각각 매번 참여 수강생 원생 ' +
    '상위 하위 중위 성실 꾸준 열심 남자 여자 고양 어린이 할머 할아버 이모 삼촌 고모 동생 언니 누나 오빠 하느 손자 손녀 자녀 아드 귀하 ' +
    '이야기 인사말 아가 송도 청라 산본 김포 김포한강 시흥 배곧 시흥배곧 이름 교사 코치 멘토 튜터 조교 학우 제자 ' +
    '초등학 중학 고학년 저학년 신입생 재원생 예비생 졸업생 담임교사'
  ).split(' '),
);
/** "씨" 앞에서만 이름이 아닌 말("마음씨" · "아가씨"). "마음 학생"은 main 처럼 이름으로 본다 */
const SSI_NOT_NAMES = new Set(['마음', '아가', '말솜', '맵시']);
/** 이 말로 끝나면 이름이 아님("수학교수" · "담임선생" · "송도센터" · "재원학생" · "원장님") — 이름이 이렇게 끝나는 일은 없다 */
const NOT_NAME_ENDINGS = ['선생', '학부모', '부모', '학생', '센터', '학원', '학교', '교수', '강사', '원장', '실장', '고객', '회원', '여러분', '님', '반', '들', '교사', '원생', '조교'];
/** 이 글자로 끝나면 꾸밈말 · 조사("오는 · 배우는 · 원하던 · 열심히 할 · 수업을")라 이름이 아님. 2026-12-09 전 판과 같다(넓히지 않는다) */
const MODIFIER_END = /[는던된할적를을의]$/;
/**
 * 끝 꼴로만 고르는 꾸밈말(높임 관형형 "보내신 · 찾으실", 연결형 "준비해 · 소통하며"). 이름일 수도 있어(드물게) 버리지 않고 의심으로 내린다.
 * 성 + 두 글자(김가신 · 이지해)는 이름 꼴이라 확실 그대로 둔다. 목록(NOT_NAME_WORDS)에 있는 낱말은 이보다 먼저 빠진다.
 */
const DEMOTE_END = /(?:[신실해]|하며|하고|하여|해서|하면|에서|^[가-힣]에)$/;

/** 하다 꾸밈말 줄기. "필요한 · 중요한 · 궁금하신 · 참석하실 · 연구해 · 소통하며" 처럼 낱말 전체가 같을 때만 뺀다 */
const HADA_STEMS = (
  '필요 중요 다양 적합 충분 가능 편안 소중 특별 정확 확실 간단 분명 유익 풍부 적절 원활 꼼꼼 차분 탄탄 튼튼 익숙 궁금 부족 성실 우수 기초 ' +
  '관련 해당 비슷 유사 동일 완벽 꾸준 활발 신중 친절 자세 넉넉 당연 독특 뚜렷 명확 복잡 다정 진지 조용 건강 행복 안전 ' +
  '참여 참석 등록 신청 상담 준비 공부 도전 고민 관심 노력 집중 성장 발전 향상 이해 탐구 연습 복습 예습 학습 질문 선택 시작 수강 희망 ' +
  '연구 소통 협력 토론 체험 실험 관찰 분석 정리 기록 발표 탐색 경험 활용 응용 적용 해결 실천 협동 표현 설계 제작 감상 비교 확인 점검 ' +
  '지도 운영 개선 강화 소개 설명 진행 마무리 완료 수료 졸업 입학 합격 진학 응원 칭찬 격려 기대 걱정 문의 방문 대화 생각 결정 계획 ' +
  '훌륭 똑똑 대단 든든 씩씩 명랑 총명 유능 소심 활동 감사 축하 거듭 노력 반복'
).split(' ');
const HADA_FORMS = ['한', '하신', '하실', '해', '하며', '하고', '하여', '해서', '하면', '했던', '하셨던', '해온'];
/**
 * 호칭 앞에 와도 이름이 아닌 것으로 확인된 낱말(낱말 전체가 같을 때만). 2026-12-09 실제 AI 시험에서 잘못 잡은 "싶은 · 필요한 · 벗어나 · 이어서",
 * 채점(PR #89)에서 나온 "궁금하신 · 참석하신 · 배울 · 높아진 · 올바른 · 기초한", 2차 채점의 "있으신 · 만날 · 활기찬",
 * 3차 채점의 "마친 · 익힌 · 얻은 · 키운 · 주신 · 마치신 · 들으실 · 기다리신"과 같은 꼴의 흔한 낱말(동사 · 형용사의 관형형).
 */
const NOT_NAME_WORDS = new Set([
  ...'싶은 벗어나 이어서 배워서 하거나 다지고 어려운 즐거운 가까운 바른 올바른 배울 함께할 높아진 달라진 나아진 좋아진 새로워진 오신 원하신 바라신'.split(' '),
  ...'있으신 없으신 계신 만날 가르칠 도울 이끌 키울 채울 나눌 다닐 머물 기를 다질 넓힐 익힐 높일 알찬 활기찬 가득찬 보람찬 희망찬 벅찬'.split(' '),
  ...'마친 익힌 얻은 키운 받은 쌓은 읽은 찾은 끝낸 배운 들은 겪은 거친 지닌 가진 갖춘 이룬 만든 넘은 남긴 보낸 늘린 올린 바꾼 고른 앞둔 맡은 품은 닦은'.split(' '),
  ...'해낸 이겨낸 넓힌 높인 채운 나눈 모은 정한 고친 남은 많은 적은 뛰어난 멋진 예쁜 착한 귀여운 반가운 고마운 소중한 빛나는 자란'.split(' '),
  ...'주신 주실 오실 가신 가실 하신 하실 계실 보신 보실 마치신 마치실 들으신 들으실 기다리신 기다리실 보내신 보내주신 믿어주신 찾아주신 맡겨주신'.split(' '),
  ...'함께하신 함께하실 읽으신 들어주신 와주신 참여해주신 지켜봐주신 응원해주신 아껴주신 보내주실 남겨주신 알려주신 물어보신 다니는'.split(' '),
  ...'이끈 도운 맞은 지킨 이은 잇는 되어 되어서 되면 되고 되며 앞에 뒤에 옆에 곁에 안에 밖에 끝에 위에 속에 곁에서 뒤에서 앞에서 옆에서 함께 서로 모두'.split(' '),
  ...HADA_STEMS.flatMap((s) => HADA_FORMS.map((f) => `${s}${f}`)),
  '관심있으신',
  '관심있는',
]);
/** 호칭 · 직함 뒤에 와도 사람 이름이 아닌 흔한 명사(직함 + 이름 꼴 · 조사 뗀 말 검사에 쓴다). 이름일 수 있는 말("정원" · "지원")은 넣지 않는다 */
const COMMON_NOUNS = new Set(
  (
    '설명회 간담회 상담회 발표회 공개수업 공개강의 피드백 전문성 지도방식 지도법 안내문 안내글 마무리 인사말 이야기 소개서 소개글 소개말 ' +
    '수업 과정 행사 프로그램 교재 시간표 진도표 일정 자료 내용 활동 방법 방식 질문지 학습법 공부법 상담실 강의실 교실 모두 지역 주도형 ' +
    '설명 진행 안내 인사 발표 강의 소개 질문 답변 상담 면담 ' +
    '번호 문제 특강 말씀 노트 오답노트 기록부 강사진 진도별 성향별 수준별 단계별 유형별 과목별 영역별'
  ).split(' '),
);
/** 흔한 명사로 끝나는 말(진학상담 · 전화번호 · 유형문제 · 진학특강 · 인사말씀) — 직함 뒤 말(의심) 판정에만 쓴다 */
const COMMON_TAILS = [...COMMON_NOUNS].filter((n) => n.length >= 2);
const endsWithCommonNoun = (s: string) => COMMON_TAILS.some((n) => s.length > n.length && s.endsWith(n));
/** 뗄 조사(조사 뗀 말이 흔한 명사 · 호칭이면 이름이 아니다: "설명회에 학부모님" · "학부모와 학생" · "선생님이 학생") */
const PARTICLE_TAIL = /(?:에서|에게|으로|에|와|과|도|이|가|로|랑|만|은|는|의|을|를)$/;

/** 성(한 글자 · 두 글자). 직함 뒤 이름("원장 김가짜") · 가린 이름("김○가")은 성으로 시작하는 것만 이름으로 본다 */
const SURNAMES_2 = ['남궁', '황보', '제갈', '선우', '독고', '사공', '서문'];
const SURNAMES_1 = new Set(
  (
    '김 이 박 최 정 강 조 윤 장 임 한 오 서 신 권 황 안 송 전 홍 유 고 문 양 손 배 백 허 남 심 노 하 곽 성 차 주 우 구 민 류 나 진 지 엄 채 원 천 방 공 ' +
    '현 함 변 염 여 추 도 소 석 선 설 마 길 연 위 표 명 기 반 라 왕 금 옥 육 인 맹 제 모 탁 국 어 은 편 용 예 경 봉 사 부 가 피 감 태 계 빈 견 묵 범 좌 팽 승 간 복 탄'
  ).split(' '),
);
const startsWithSurname = (s: string) => SURNAMES_2.some((x) => s.startsWith(x)) || SURNAMES_1.has(s[0]);
/** 성을 띄어 쓴 꼴("김 가빈 학생")에서 성으로 보지 않는 한 글자(지시 · 수 · 흔한 앞말과 같은 글자: "이 시기 학생" · "전 과목 학생" · "한 반 학생") */
const SPACED_NOT_SURNAME = new Set('이 그 저 전 제 한 현 본 동 당 각 신 구 대 소 고 원 초 중 매 총 여 모 수 반 단 약 온 새 첫 두 세 네 몇 더 또 잘 꼭 늘 곧 다 좀 안 못 위 방 가 사 부 주'.split(' '));

/** 이름 가운데를 가린 글자(김○가 · 박O짜 · 이○○ · 김*가) */
const MASK_CH = '[○◯●◎*＊×ＯOXＸ]';
/** 호칭 없이 볼 때의 가린 글자. × · X 는 수식 · 채점 표시(가×나 · 오답× · OX)에 흔해서 뺀다 */
const MASK_SOFT = '[○◯●◎*＊ＯO]';
const SURNAME_HEAD = `(?:${SURNAMES_2.join('|')}|[가-힣])`;
/** 가린 이름 몸: 성 + (가림 가림 | 가림 글자 | 글자 가림 | 가림 — 외자) */
const MASKED_BODY = `${SURNAME_HEAD}(?:${MASK_CH}${MASK_CH}|${MASK_CH}[가-힣]|[가-힣]${MASK_CH}|${MASK_CH})`;
/** 이름과 호칭 사이: 빈칸 0~3칸, 또는 줄바꿈 하나(앞뒤 빈칸 포함) */
const NAME_GAP = '(?:[ \\t\\u00a0]{0,3}|[ \\t\\u00a0]*\\r?\\n[ \\t\\u00a0]*)';
/** 확실: 가린 이름 + 호칭("김○가 학생" · "김○가님께" · "이○○학생이" · "남궁○민 학생" · "김○ 학생" · "김○가(학생)") */
const MASKED_SURE_RE = new RegExp(`(?<![가-힣A-Za-z])(${MASKED_BODY})(?:${NAME_GAP}(${PERSON_SUFFIX})|[(（](${PERSON_SUFFIX})[)）])${AFTER_NAME}`, 'gu');
/** 의심: 호칭 없이 가운데를 가린 이름("김○가는" · "이○○" · "남궁○민"). 끝만 가린 것("정답○")은 보지 않는다 */
const MASKED_SOFT_RE = new RegExp(`(?<![가-힣A-Za-z])(${SURNAME_HEAD}(?:${MASK_SOFT}[가-힣]|${MASK_SOFT}${MASK_SOFT}))${AFTER_NAME}`, 'gu');
const MASKED_WHOLE_RE = new RegExp(`^${MASKED_BODY}$`, 'u');
const isMaskedName = (s: string) => MASKED_WHOLE_RE.test(s) && startsWithSurname(s);

/**
 * 이름을 싸는 따옴표 · 괄호의 닫는 쪽("'김가빈' 학생" · "「김가빈」 학생" · "(김가빈) 학생"). 여는 쪽은 한글이 아니라 앞 경계((?<![가-힣]))를 이미 지나므로 따로 보지 않는다.
 */
const NAME_CLOSE = '["\'”’」』》〉)）]';
const SP1 = '[ \\t\\u00a0]';
/** 이름 몸: 한글 2~4자, 또는 성을 띄어 쓴 꼴(김 가빈 · 김 가 빈 · 남궁 가빈) */
const NAME_BODY = `(?:[가-힣]{2,4}|${SURNAME_HEAD}${SP1}(?:[가-힣]{2}|[가-힣]${SP1}[가-힣]))`;
/**
 * 이름 + 호칭(확실 · 넓힌 직함 모두). 1 이름 몸 · 2 닫는 따옴표 · 3 호칭(빈칸 · 줄바꿈 뒤) · 4 호칭(괄호 안).
 * 확실인지 의심인지는 nameForms 가 고른다.
 */
const PERSON_RE = new RegExp(
  `(?<![가-힣])(${NAME_BODY})(${NAME_CLOSE})?(?:${NAME_GAP}(${ANY_SUFFIX})|[(（](${ANY_SUFFIX})[)）])${AFTER_NAME}`,
  'gu',
);

function isNounWithParticle(name: string): boolean {
  const base = name.replace(PARTICLE_TAIL, '');
  if (base === name || base.length < 2) return false;
  return COMMON_NOUNS.has(base) || NOT_NAME_ENDINGS.some((e) => base.endsWith(e));
}

/**
 * 호칭 앞 한글 2~4자가 이름 꼴인가. 빼는 것: 꾸밈말 · 직함 목록(NOT_NAMES), 호칭 · 직함 · 단체로 끝나는 말, 꾸밈말 · 조사 끝(MODIFIER_END,
 * 2026-12-09 전 판과 같음), 확인된 낱말(NOT_NAME_WORDS), 흔한 명사 · 호칭 + 조사("설명회에" · "학부모와"), "씨" 앞의 마음 · 아가. 애매하면 이름으로 본다.
 */
function isNameCandidate(name: string, suffix = ''): boolean {
  if (NOT_NAMES.has(name) || NOT_NAME_WORDS.has(name) || COMMON_NOUNS.has(name)) return false;
  if (suffix === '씨' && SSI_NOT_NAMES.has(name)) return false;
  if (NOT_NAME_ENDINGS.some((e) => name.endsWith(e))) return false;
  if (isNounWithParticle(name)) return false;
  if (MODIFIER_END.test(name)) return false;
  return true;
}

/** (의심) 성 + 두 글자이고 끝이 "의" 인 말("김정의 학생" · "선우가의 학생") — 꾸밈말 끝(의)이라 확실에서는 빠지지만 이름일 수 있다. "우리의 · 전체의"는 뺀다 */
function isUiSuspect(name: string): boolean {
  if (!name.endsWith('의') || !startsWithSurname(name)) return false;
  const base = name.slice(0, -1);
  const given = SURNAMES_2.some((x) => name.startsWith(x)) ? name.length - 3 : name.length - 2;
  return given === 1 && !NOT_NAMES.has(base) && !COMMON_NOUNS.has(base);
}

type NameTier = 'sure' | 'suspect';
/** 성 + 두 글자(복성 + 두 글자) — 실제 이름에 가장 흔한 꼴. 끝 꼴(DEMOTE_END)로 내리지 않는다 */
const isSurnamePlusTwo = (s: string) => startsWithSurname(s) && s.length === (SURNAMES_2.some((x) => s.startsWith(x)) ? 4 : 3);

/** 이름 꼴 + 호칭 → 확실 · 의심 · 아님(null). wide = 넓힌 직함(의심만) */
function nameTier(name: string, suffix: string, wide: boolean): NameTier | null {
  if (isNameCandidate(name, suffix)) {
    if (wide) return 'suspect';
    if (DEMOTE_END.test(name) && !isSurnamePlusTwo(name)) return 'suspect';
    return 'sure';
  }
  return isUiSuspect(name) ? 'suspect' : null;
}

interface NameForm {
  /** 이름(띄어 쓴 성은 붙인 것) */
  name: string;
  suffix: string;
  tier: NameTier;
  /** 걸린 글자 전체(따옴표 · 호칭 포함)의 자리 */
  index: number;
  match: string;
  /** 글에서 이름이 차지한 자리(가리기가 이 자리를 바꾼다) */
  nameStart: number;
  nameEnd: number;
}

/**
 * 이름 + 호칭 꼴 하나하나(위치 순, 겹침 없음). 확실 · 의심 판정을 여기 한 곳에서 한다 — 확실 검사(sureNameHits) · 가리기(maskInput) ·
 * 점수표 나(personNameMatches → scripts/quality/facts.mjs)가 같은 결과를 쓴다.
 *   이름 바로 뒤에 닫는 따옴표 · 괄호가 붙은 꼴("'김가빈' 학생")은 성 + 두 글자 이상일 때만 이름으로 본다("(신청) 학생"은 아님). 닫는 쪽이 없으면 main 과 같다.
 *   성을 띄어 쓴 꼴은 성이 SPACED_NOT_SURNAME 이 아니고 뒤 두 글자가 이름 꼴일 때만. 아니면 뒤 두 글자만 이름으로 다시 본다(main 이 "가빈 학생"을 잡던 것을 잃지 않게).
 */
function nameForms(t: string): NameForm[] {
  const out: NameForm[] = [];
  for (const m of t.matchAll(PERSON_RE)) {
    const raw = m[1];
    const close = m[2] ?? '';
    const suffix = m[3] ?? m[4];
    const wide = WIDE_SET.has(suffix);
    const start = m.index;
    const push = (name: string, tier: NameTier | null, s: number, e: number) => {
      if (tier) out.push({ name, suffix, tier, index: m.index, match: m[0], nameStart: s, nameEnd: e });
    };
    const parts = raw.split(/[ \t ]/);
    if (parts.length > 1) {
      const joined = parts.join('');
      const given = parts.slice(1).join('');
      const head = parts[0];
      const okHead = (SURNAMES_2.includes(head) || (SURNAMES_1.has(head) && !SPACED_NOT_SURNAME.has(head))) && isNameCandidate(given, suffix);
      if (okHead) push(joined, nameTier(joined, suffix, wide), start, start + raw.length);
      else if (parts.length === 2) {
        // 뒤 두 글자만 이름으로("이 가빈 학생" → 가빈)
        const s = start + head.length + 1;
        push(given, nameTier(given, suffix, wide), s, s + given.length);
      }
      continue;
    }
    if (close && !(raw.length >= 3 && startsWithSurname(raw))) continue;
    push(raw, nameTier(raw, suffix, wide), start, start + raw.length);
  }
  return out;
}

/**
 * 직함 + 이름(의심): "원장 김가짜" · "담임 선생님 김가짜가" · "수학강사 박가짜" · "원장: 김가짜" · "원장(김가짜)" · "원장님김가짜" · "원장/김가짜" ·
 * "강사 - 박가짜" · "담임, 최가짜" · "원장(줄바꿈)김가짜" · "원장   김가짜" · "원장 '김가빈'" · "원장 「김가빈」". 직함은 소비하지 않고 뒤만 본다.
 * (?!님): "원장님김가짜"에서 "원장" 뒤 "님김가짜"를 먼저 먹어 "원장님" 뒤를 건너뛰지 않게.
 * 한계: 성 + 한 글자 이름("원장 김가"), 목록에 없는 드문 성, 다섯 자 이상 이름, 영문 이름은 못 본다.
 */
const SP = '[ \\t\\u00a0]*';
const TITLE_SEP = `(?:${SP}[:：·ㆍ・(（/,\\-–—"'“‘「『《〈]${SP}|${SP}\\r?\\n${SP}|${SP})`;
const TITLE_FIRST_RE = new RegExp(`(?<=${TITLE_FIRST})(?!님)(${TITLE_SEP})([가-힣](?:[가-힣]|${MASK_CH}){1,9})(?![가-힣])`, 'gu');
/** 직함 + 성을 띄어 쓴 이름("원장 김 가빈" · "원장 김 가빈이") */
const TITLE_SPACED_RE = new RegExp(`(?<=${TITLE_FIRST})(?!님)(${TITLE_SEP})(${SURNAME_HEAD})${SP1}([가-힣]{2,6})(?![가-힣])`, 'gu');
/** 이름 뒤 조사 · 서술(여러 번 뗀다: "김가짜에게서" · "정가람이시며" · "윤가람이나" · "김가빈이에요" · "김가빈조차") */
const NAME_TAIL =
  /(?:이십니다|입니다|이에요|예요|인데요|인데|이세요|에게서|한테서|께서|에게|한테|으로|부터|까지|처럼|보다|하고|이시며|이시고|이며|이고|이나|이든|이랑|이야|조차|마다|에|이|가|의|은|는|을|를|와|과|도|만|뿐|로|랑|께|씨|야)$/;
/** 직함에 붙여 쓴 서술 · 연결 어미("선생님이십니다" · "학생이라면" · "학생이에요") — 직함 바로 뒤(빈칸 0)일 때 이름으로 보지 않는다 */
const COPULA_RE =
  /^이(?:십니다|십니까|세요|에요|예요|라면|라고|라서|라도|라는|란|지만|지요|죠|니까|시며|시고|시죠|시지만|신|신데|셔서|셨습니다|셨던|었습니다|었던|었고|었으며|고|며|나|든|면|자|야|기에|므로|여서)$/;
/** 낱말 전체 끝이 부사 · 꾸밈 · 연결("지도하에" · "차분하게" · "정성껏" · "설명하는" · "체계적으로") */
const WORD_NOT_NAME_END = /(?:하에|하여|하며|하면|하니|하게|하는|하던|껏|스럽게|롭게|적으로|적인)$/;
/** 조사를 뗀 뒤 남은 말의 끝이 꾸밈 · 부사("원하는 · 배우는 · 주도적 · 편하게") */
const STEM_NOT_NAME_END = /[는던된할적껏]$/;
/** 명사를 만드는 끝 글자(설명회 · 진도표 · 학습법 · 기록 · 문제집 · 사고력 · 성취감 · 진학률 · 이해도) — 직함 뒤 말(의심)에서 뺀다 */
const NOUNISH_END = /[회표법록집력감률량도]$/;
/** 같은 두 글자를 되풀이한 말("하나하나" · "차근차근") */
const isRepeated = (s: string) => s.length === 4 && s.slice(0, 2) === s.slice(2);

/** 직함 뒤 낱말 → 이름(조사 뗀 것). 이름이 아니면 null. sep = 직함과 낱말 사이 글자 */
function titleFirstName(word: string, sep = ' '): string | null {
  if (isMaskedName(word)) return word;
  if (sep === '' && COPULA_RE.test(word)) return null;
  if (WORD_NOT_NAME_END.test(word) || NOT_NAME_WORDS.has(word) || COMMON_NOUNS.has(word) || isRepeated(word)) return null;
  // 두 글자 말 + 조사("지도가" · "소개가" · "모두가" · "중심의")는 이름이 아니다. 은 · 는 은 이름 끝에도 흔해서(김지은) 이 판정에서 뺀다.
  // 조사를 떼고 한 글자만 남으면("진입니다" · "적으로") 이름이 아니다.
  const first = word.replace(NAME_TAIL, '');
  if (first !== word && first.length < 2) return null;
  if (first !== word && first.length === 2 && !/[은는]$/.test(word) && !isMaskedName(first)) return null;
  const variants = [word];
  let w = word;
  for (let i = 0; i < 3; i++) {
    const next = w.replace(NAME_TAIL, '');
    if (next === w || next.length < 2) break;
    variants.push(next);
    w = next;
  }
  // 조사를 많이 뗀 것부터 본다(김가진은 → 김가진). 남은 것이 두 글자면 앞 것(김지은 → 김지 는 버리고 김지은).
  // 세 글자 이상 남은 것이 이름이 아니면 거기서 끝낸다("사고력을" → 사고력 이 명사면 "사고력을"을 다시 보지 않는다)
  for (const v of variants.reverse()) {
    if (isMaskedName(v)) return v;
    if (v.length < 3) continue;
    if (v.length > 4 || /[^가-힣]/.test(v)) return null;
    if (!startsWithSurname(v) || COMMON_NOUNS.has(v) || NOT_NAME_WORDS.has(v) || endsWithCommonNoun(v) || isRepeated(v)) return null;
    if (NOT_NAMES.has(v) || NOT_NAME_ENDINGS.some((e) => v.endsWith(e))) return null;
    if (isNounWithParticle(v) || STEM_NOT_NAME_END.test(v) || NOUNISH_END.test(v)) return null;
    return v;
  }
  return null;
}

/** 직함 + 성을 띄어 쓴 이름("원장 김 가빈이") → 이름(붙인 것) 또는 null */
function titleSpacedName(head: string, word: string): string | null {
  if (!(SURNAMES_2.includes(head) || (SURNAMES_1.has(head) && !SPACED_NOT_SURNAME.has(head)))) return null;
  let g = word;
  for (let i = 0; i < 3 && g.length > 2; i++) {
    const next = g.replace(NAME_TAIL, '');
    if (next === g) break;
    g = next;
  }
  if (g.length !== 2 || !isNameCandidate(g)) return null;
  return `${head}${g}`;
}

/** "확실" 이름 + 호칭 꼴 하나하나(위치 순). name = 호칭 앞 이름, suffix = 호칭, match = 걸린 글자. 점수표 나(scripts/quality/facts.mjs)가 같은 판정을 쓴다 */
export function personNameMatches(text: string): { name: string; suffix: string; index: number; match: string }[] {
  return nameForms(normalizeForCheck(text))
    .filter((f) => f.tier === 'sure')
    .map((f) => ({ name: f.name, suffix: f.suffix, index: f.index, match: f.match }));
}

/** "확실" 사람 이름(이름 + 호칭, 앞에서부터, 겹침 없음). 조사는 뗀 그대로(호칭 앞 글자). knownNames 로 넘긴다 */
export function personNames(text: string): string[] {
  return [...new Set(personNameMatches(text).map((m) => m.name))];
}

const WHY_SUSPECT = {
  title: '직함 뒤에 온 말이 사람 이름일 수 있습니다(막지 않음). 이름이면 빼세요.',
  masked: '가운데를 가린 사람 이름일 수 있습니다(막지 않음). 이름이면 빼세요.',
  ui: '사람 이름일 수 있는 꼴입니다(막지 않음). 이름이면 빼세요.',
  known: '메모 · 자료에서 사람 이름일 수 있다고 본 말이 다시 나왔습니다(막지 않음). 이름이면 빼세요.',
};

/** 확실 ⑦ 걸림(principleOneHits 가 쓴다). forms = 같은 글의 nameForms(없으면 여기서 만든다) */
function sureNameHits(t: string, ctx: AiGuardContext, out: PrincipleHit[], forms: readonly NameForm[] = nameForms(t)) {
  for (const f of forms) if (f.tier === 'sure') out.push({ rule: 'person_name', index: f.index, match: f.match, why: WHY.person_name });
  collect(t, MASKED_SURE_RE, 'person_name', out, (m) => isMaskedName(m[1]));
  for (const name of ctx.knownNames ?? []) {
    const n = String(name ?? '').normalize('NFC').trim();
    if (n.length >= 2) collect(t, new RegExp(`(?<![가-힣])${esc(n)}${AFTER_NAME}`, 'gu'), 'person_name', out);
  }
}

/**
 * 의심 ⑦(t 는 normalizeForCheck 를 거친 글). sure = 같은 글의 확실 걸림 — 확실 걸림 안에 든 의심은 뺀다("원장 김가짜 학생").
 * 위치 순, 같은 자리는 한 번.
 */
function suspectsIn(
  t: string,
  ctx: Pick<AiGuardContext, 'suspectNames'>,
  sure: readonly { index: number; match: string }[],
  forms: readonly NameForm[] = nameForms(t),
): NameSuspect[] {
  const out: NameSuspect[] = [];
  for (const m of t.matchAll(TITLE_FIRST_RE)) {
    const n = titleFirstName(m[2], m[1]);
    if (n) out.push({ text: n, index: m.index + m[1].length, why: WHY_SUSPECT.title });
  }
  for (const m of t.matchAll(TITLE_SPACED_RE)) {
    // 직함 바로 뒤에 붙은 글자는 성으로 보지 않는다("학생도 부담")
    const n = m[1] === '' ? null : titleSpacedName(m[2], m[3]);
    if (n) out.push({ text: n, index: m.index + m[1].length, why: WHY_SUSPECT.title });
  }
  for (const m of t.matchAll(MASKED_SOFT_RE)) if (isMaskedName(m[1])) out.push({ text: m[1], index: m.index, why: WHY_SUSPECT.masked });
  for (const f of forms) if (f.tier === 'suspect') out.push({ text: f.name, index: f.nameStart, why: WIDE_SET.has(f.suffix) ? WHY_SUSPECT.title : WHY_SUSPECT.ui });
  for (const name of ctx.suspectNames ?? []) {
    const n = String(name ?? '').normalize('NFC').trim();
    if (n.length < 2) continue;
    for (const m of t.matchAll(new RegExp(`(?<![가-힣])${esc(n)}${AFTER_NAME}`, 'gu'))) out.push({ text: n, index: m.index, why: WHY_SUSPECT.known });
  }
  // 확실 걸림 자리(시작 순)와 겹치는지: 두 포인터로 한 번만 훑는다
  const spans = sure.map((h) => [h.index, h.index + h.match.length] as const).sort((a, b) => a[0] - b[0]);
  out.sort((a, b) => a.index - b.index);
  const kept: NameSuspect[] = [];
  let j = 0;
  let reach = -1;
  let last = -1;
  for (const s of out) {
    while (j < spans.length && spans[j][0] <= s.index) reach = Math.max(reach, spans[j++][1]);
    if (s.index < reach || s.index === last) continue;
    kept.push(s);
    last = s.index;
  }
  return kept;
}

/** 사람 이름 "의심"(막지 않음 · 가리지 않음). index 는 normalizeForCheck 를 거친 글자 기준 */
export function personNameSuspects(text: string, ctx: Pick<AiGuardContext, 'knownNames' | 'suspectNames'> = {}): NameSuspect[] {
  const t = normalizeForCheck(text);
  const forms = nameForms(t);
  const sure: PrincipleHit[] = [];
  sureNameHits(t, ctx, sure, forms);
  return suspectsIn(t, ctx, sure, forms);
}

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

/** 검사용 글자: NFC 로 맞추고 보이지 않는 글자를 지운다(학(U+200B)년 이 빠져나가지 않게) */
function normalizeForCheck(text: string): string {
  return stripHidden(String(text ?? '').normalize('NFC')).replace(FILLER_RE, '');
}

/**
 * 원칙 1 규칙 ①~⑧ 로 글 하나를 본다. text 는 그대로 넘기면 된다(NFC · 보이지 않는 글자 지우기를 안에서 한다).
 * 돌려주는 index · match 는 그렇게 맞춘 글자 기준이다. 순서: 위치 순.
 */
export function principleOneHits(text: string, ctx: AiGuardContext = {}): PrincipleHit[] {
  const t = normalizeForCheck(text);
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
  collect(t, RELATIVE_WORD_RE, 'relative_date', out);
  collect(t, RELATIVE_PHRASE_RE, 'relative_date', out);
  // ⑤ 학년
  collect(t, GRADE_RE, 'grade', out);
  // ⑥ 학교
  collect(t, SCHOOL_RE, 'school', out);
  for (const name of ctx.schoolNames ?? []) {
    const n = String(name ?? '').normalize('NFC').trim();
    if (n.length >= 2) collect(t, new RegExp(esc(n), 'gu'), 'school', out);
  }
  // ⑦ 사람 이름(확실만. 의심은 personNameSuspects · aiTextCheck 의 warn)
  sureNameHits(t, ctx, out);
  // ⑧ 서식 · 기타
  for (const re of FORMAT_RES) collect(t, re, 'format', out);

  // 같은 규칙 · 같은 자리는 한 번
  const seen = new Set<string>();
  return out
    .filter((h) => {
      const k = `${h.rule}:${h.index}`;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    })
    .sort((a, b) => a.index - b.index);
}

/**
 * 글 하나의 "index 자리를 품은 문장" 찾개(줄바꿈 · 마침표 · 물음표 · 느낌표 뒤 띄어쓰기로 나눔). 80자보다 길면 걸린 곳 둘레만.
 * 문장 끝 자리를 한 번만 모아 두고 이분 탐색으로 찾는다 — 마침표 없는 긴 글에 걸림이 수천 건이어도 선형(PR #89 2차 채점 새 문제 6).
 */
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
    const s = text.slice(a, Math.min(end, a + 100)).replace(/\s+/g, ' ');
    return `${a > start ? '…' : ''}${(a === start ? s.trimStart() : s).slice(0, 80)}…`;
  };
}

const FILLERS = new Set(['ᅟ', 'ᅠ', 'ㅤ', 'ﾠ', '⠀']);
/** 한글 채움 문자(U+115F · U+1160 · U+3164 · U+FFA0 · U+2800). 검사 · 가리기 전에 지운다(김ㅤ가짜 → 김가짜). 글에 있으면 aiTextCheck 가 hidden 으로 따로 건다 */
const FILLER_RE = /[\u115F\u1160\u3164\uFFA0\u2800]/gu;
const codeOf = (ch: string) => `U+${ch.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')}`;
/** 띄어쓰기 뺀 글자 수 */
const visibleLength = (s: string) => [...s.replace(/\s/g, '')].length;

/**
 * AI 가 낸 제목 · 요약 · 본문을 모두 본다(계획서 1-C). 막는 걸림(level 'block')이 하나라도 있으면 passed = false.
 * 사람 이름 "의심"(person_name_suspect)은 level 'warn' 으로 hits 에 담기만 하고 passed 에 들지 않는다.
 * 본문은 문단을 빈 줄로 이은 글이다(정해진 모양의 paragraphs 를 '\n\n' 으로 이음).
 * hits 순서: 제목 → 요약 → 본문, 칸 안에서는 위치 순(길이 검사는 칸 끝에).
 */
export function aiTextCheck(draft: AiDraft, ctx: AiGuardContext = {}): AiCheckResult {
  const hits: AiHit[] = [];
  for (const field of ['title', 'summary', 'body'] as const) {
    const raw = typeof draft?.[field] === 'string' ? draft[field].normalize('NFC') : '';
    const text = stripHidden(raw).replace(FILLER_RE, '');
    const found: { rule: AiRule; index: number; match: string; why: string; from: string; level: AiLevel }[] = [];
    const add = (rule: AiRule, index: number, match: string, why: string, from = text, level: AiLevel = 'block') => found.push({ rule, index, match, why, from, level });

    const p1 = principleOneHits(text, ctx);
    for (const h of p1) add(h.rule, h.index, h.match, h.why);
    for (const s of suspectsIn(text, ctx, p1.filter((h) => h.rule === 'person_name'))) add('person_name_suspect', s.index, s.text, s.why, text, 'warn');
    if (field !== 'body') {
      for (const m of text.matchAll(/\n/g)) add('format', m.index, '줄바꿈', `${FIELD_LABEL[field]}은 한 줄로 씁니다.`);
    }
    for (const b of findBanned(text)) add('banned', b.index, b.match, b.why);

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
    if (field === 'title' && [...text.trim()].length > AI_LIMITS.title) len(`${[...text.trim()].length}자`, `제목은 ${AI_LIMITS.title}자까지입니다.`);
    if (field === 'summary' && [...text.trim()].length > AI_LIMITS.summary) len(`${[...text.trim()].length}자`, `요약은 ${AI_LIMITS.summary}자까지입니다.`);
    if (field === 'body') {
      const paras = text.split(/\n[ \t]*\n/).map((p) => p.trim()).filter(Boolean);
      if (paras.length > AI_LIMITS.paragraphs) len(`문단 ${paras.length}개`, `문단은 ${AI_LIMITS.paragraphs}개까지입니다.`);
      for (const p of paras) {
        const n = visibleLength(p);
        if (n > AI_LIMITS.paragraph) len(`${n}자`, `문단 하나는 띄어쓰기를 빼고 ${AI_LIMITS.paragraph}자까지입니다.`, sentenceFinder(p)(0, 1));
      }
      const total = visibleLength(text);
      if (total > AI_LIMITS.body) len(`${total}자`, `본문은 띄어쓰기를 빼고 ${AI_LIMITS.body}자까지입니다.`);
    }
  }
  return { passed: hits.every((h) => h.level === 'warn'), hits };
}

/**
 * AI 에 넘기기 · 기록하기 전 가리기(계획서 1-C "입력 가리기"). 순서: 보이지 않는 글자 · 한글 채움 문자 지우기 → 주민번호 → 이메일 → 전화번호
 *   → 가운데를 가린 이름 + 호칭 → 확실 이름 + 호칭 → 그 이름 · 받침 이름(민준이가) · ctx.names 의 다른 자리.
 *   전화번호 → [전화번호](센터 대표 전화도), 이메일 → [이메일], 주민번호 모양 → [주민번호], 가운데를 가린 이름 + 호칭(김○가 학생 · 박O짜 선생님) → [이름]
 *   확실 이름 + 호칭: 확실 단이 찾은 자리(nameForms)를 그대로 바꾼다(호칭은 남김) — 확실로 잡힌 이름은 반드시 가려진다(PR #89 3차 새 문제 2).
 *     학생 호칭(학생 · 군 · 양 · 어린이 · 원생 · 수강생 · 학우 · 제자) 앞 이름 → [학생], 그 밖의 호칭(선생님 · 원장님 · 학부모님 …) 앞 이름 → [이름].
 *     붙여 쓴 꼴("김가짜학생" · "박가짜군")도 같은 자리라 그대로 가려진다.
 *   그렇게 찾은 이름 · "○○이가 · ○○이는 …"(받침 있는 이름 + 이 + 조사) · ctx.names 가 다른 곳에 조사와 함께 나온 것도 같은 토큰으로 가린다.
 * 의심(직함 + 이름 "원장 김가짜" · "학생 김가짜", 이름 + 넓힌 직함 "김가빈 담임", 호칭 없는 가린 이름 "원장 김○가")은 가리지 않고 names 에도 넣지 않는다
 *   — suspects 로 따로 돌려준다.
 * 완전하지 않다: 호칭 없이 쓴 이름("가짜하나가")은 가리지 않는다.
 */
export function maskInput(text: string, ctx: { names?: readonly string[] } = {}): MaskResult {
  let t = normalizeForCheck(text);
  let masked = 0;
  const replace = (re: RegExp, token: string) => {
    t = t.replace(re, () => {
      masked += 1;
      return token;
    });
  };
  replace(rrnPattern(), '[주민번호]');
  replace(emailPattern(), '[이메일]');
  replace(phonePattern(), '[전화번호]');

  // 가운데를 가린 이름 + 호칭(김○가 학생 · 김○가님)도 남은 글자가 있어 이름 부분을 통째로 가린다(호칭은 남김)
  t = t.replace(new RegExp(MASKED_SURE_RE.source, 'gu'), (m0: string, n: string) => {
    if (!isMaskedName(n)) return m0;
    masked += 1;
    return `[이름]${m0.slice(n.length)}`;
  });
  // 확실 이름 + 호칭: 확실 단이 찾은 자리(위치 순, 겹침 없음)를 그대로 바꾼다
  const token = new Map<string, string>();
  const sure = nameForms(t).filter((f) => f.tier === 'sure');
  for (const f of sure) if (!token.has(f.name) || STUDENT_TITLES.has(f.suffix)) token.set(f.name, STUDENT_TITLES.has(f.suffix) ? '[학생]' : '[이름]');
  if (sure.length) {
    // 한 번에 이어 붙인다(자리마다 글 전체를 다시 만들지 않게 — 긴 글에서 선형)
    const parts: string[] = [];
    let at = 0;
    for (const f of sure) {
      parts.push(t.slice(at, f.nameStart), token.get(f.name)!);
      at = f.nameEnd;
      masked += 1;
    }
    parts.push(t.slice(at));
    t = parts.join('');
  }
  const names = [...token.keys()];
  for (const m of t.matchAll(NAME_I_RE)) if (isNameCandidate(m[1]) && !token.has(m[1])) token.set(m[1], '[학생]');
  for (const n of ctx.names ?? []) {
    const s = String(n ?? '').normalize('NFC').trim();
    if (s.length >= 2 && !token.has(s)) token.set(s, '[학생]');
  }
  // 같은 이름의 다른 자리(긴 이름부터 — "김가짜"를 가린 뒤 "가짜"가 남지 않게)
  for (const n of [...token.keys()].sort((a, b) => b.length - a.length)) replace(new RegExp(`(?<![가-힣])${esc(n)}${AFTER_NAME}`, 'gu'), token.get(n)!);
  for (const n of token.keys()) if (!names.includes(n)) names.push(n);
  // 의심은 가린 뒤 글에서 찾는다(index 가 돌려주는 text 기준이 되게). 남은 확실 이름 안에 든 것은 뺀다
  const forms = nameForms(t);
  const left: PrincipleHit[] = [];
  sureNameHits(t, {}, left, forms);
  const suspects = suspectsIn(t, {}, left, forms);
  return { text: t, masked, names, suspects };
}
