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
 *   principleOneHits(text, ctx?)   → PrincipleHit[]   원칙 1 규칙 ①~⑧만
 *   aiTextCheck(draft, ctx?)       → { passed, hits }  원칙 1 + 금지 문구 + 개인정보 모양 + 보이지 않는 글자 + 본사 실적 + 길이
 *   maskInput(text, ctx?)          → { text, masked, names }  AI 에 넘기기 · 기록하기 전 가리기
 *   personNames(text)              → string[]  호칭으로 찾은 사람 이름 후보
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
  | 'length'; // 비었거나 길이 초과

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
};

export const FIELD_LABEL: Readonly<Record<AiField, string>> = { title: '제목', summary: '요약', body: '본문' };

export interface AiGuardContext {
  /** 메모 · 자료에서 뽑은 사람 이름(maskInput 의 names). AI 문장에 다시 나오면 ⑦ 로 건다. 기록 표에 남기지 않는다. */
  knownNames?: readonly string[];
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
}

export interface AiCheckResult {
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
  /** 찾은 사람 이름 후보(가린 학생 이름 + 호칭으로 찾은 이름). aiTextCheck 의 knownNames 로 넘긴다. 기록 표에 남기지 않는다. */
  names: string[];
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
/** 이름 뒤에 올 수 있는 것 */
const AFTER_NAME = '(?=$|[^가-힣]|이|가|은|는|을|를|의|도|과|와|께|에게|한테|랑|들|에|만|로|으로)';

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
const PERSON_SUFFIX = '(?:학부모님|어머님|아버님|어머니|아버지|선생님|부원장님|부원장|원장님|원장|실장님|실장|강사님|강사|학생|군|양|님)';
const PERSON_RE = new RegExp(`(?<![가-힣])([가-힣]{2,4}) ?(${PERSON_SUFFIX})${AFTER_NAME}`, 'gu');
/** 학생 이름으로 보고 가리는 호칭 */
const STUDENT_SUFFIX = new Set(['학생', '군', '양']);
/** 호칭 없이 "민준이가" 모양(가리기에만 쓴다 — AI 문장 검사에는 쓰지 않음) */
const NAME_I_RE = /(?<![가-힣])([가-힣]{2,4})이(?:가|는|를|도|랑|와|의|한테|에게|하고)(?![가-힣])/gu;

/** 호칭 앞에 와도 이름이 아닌 말("모든 학생" · "수학 선생님" · "고객님") — scripts/quality/facts.mjs 의 목록 + 더함 */
const NOT_NAMES = new Set(
  (
    '모든 우리 재원 참가 신입 해당 많은 여러 전체 초등 중등 고등 재학 합격 예비 일반 영재 우수 지원 희망 담당 대표 학부모 수강 기존 신규 현역 졸업 ' +
    '각반 담임 다른 같은 이번 지난 다음 올해 작년 내년 수학 과학 상담 원장 센터 학원 교육 진단 영재원 학교 반별 개별 소수 정원 대상 학년별 해당반 ' +
    '학생 선생님 친구 여러분 부모님 선생 부모 어머 아버 고객 회원 사모 선배 후배 사장 교수 박사 회장 팀장 센터장 원감 교감 교장 부원장 실장 강사 ' +
    '영어 국어 사회 물리 화학 생물 지구 탐구 코딩 과목 수업 담임선생 좋은 작은 높은 젊은 어린 새로운 어떤 처음 각각 매번 참여 수강생 원생 ' +
    '상위 하위 중위 성실 꾸준 열심 남자 여자 고양 어린이 할머 할아버 이모 삼촌 고모 동생 언니 누나 오빠 하느 손자 손녀 자녀 아드 귀하 이야기 인사말'
  ).split(' '),
);
/** 이 말로 끝나면 이름이 아님("수학교수" · "담임선생" · "송도센터" · "재원학생" · "원장님") */
const NOT_NAME_ENDINGS = ['선생', '학부모', '부모', '학생', '센터', '학원', '학교', '교수', '강사', '원장', '실장', '고객', '회원', '여러분', '님', '반', '들'];
/**
 * 이 글자로 끝나면 꾸밈말 · 조사("오는 · 배우는 · 원하던 · 설명회에 · 학부모와 · 학생과 · 다지고")라 이름이 아님.
 * 은 · 한 · 나 · 서 · 운 은 이름에도 흔해서(지은 · 이한 · 하나 · 예서 · 지운) 여기 넣지 않고 아래 PREDICATE_END 로 모양을 좁혀 본다.
 */
const MODIFIER_END = /[는던된할적를을의에와과게고며면]$/;
/**
 * 이름에 거의 없는 풀이말 끝(2026-12-09 실제 AI 시험에서 잘못 잡은 "싶은 · 필요한 · 벗어나 · 이어서" 꼴).
 *   …어서 · 아서 · 해서 · 와서 · 워서(이어서 · 배워서) / …어나 · 아나 · 여나 · 거나 · 으나(벗어나 · 하거나)
 *   …싶은 · 같은 · 좋은 처럼 받침(ㄴ · ㅇ 아닌 것) 있는 글자 + 은 — 이름의 "…은" 은 받침 없는 글자(지은 · 하은)나 ㄴ · ㅇ 받침(정은 · 선은)이 거의 전부
 *   …하다 꾸밈말: 필요한 · 중요한 · 다양한 …(HADA_STEMS) / 새로운 · 어려운 · 즐거운 · 가까운 · 가벼운
 */
const PREDICATE_END = /(?:[어아여해와워봐줘]서|(?:[어아여거]|으)나|[로려거까벼]운)$/;
const HADA_STEMS = (
  '필요 중요 다양 적합 충분 가능 편안 소중 특별 정확 확실 간단 분명 유익 풍부 적절 원활 꼼꼼 차분 탄탄 튼튼 익숙 궁금 부족 성실 우수 ' +
  '관련 해당 비슷 유사 동일 완벽 꾸준 활발 신중 친절 자세 넉넉 당연 독특 뚜렷 명확 복잡 다정 진지 조용 건강 행복 안전 ' +
  '참여 참석 등록 신청 상담 준비 공부 도전 고민 관심 노력 집중 성장 발전 향상 이해 탐구 연습 복습 예습 학습 질문 선택 시작 수강 희망'
).split(' ');
/** 받침 번호(0 = 없음 · 4 = ㄴ · 21 = ㅇ). 한글 음절이 아니면 -1 */
const finalOf = (ch: string): number => {
  const c = (ch.codePointAt(0) ?? 0) - 0xac00;
  return c >= 0 && c < 11172 ? c % 28 : -1;
};
/** 성(한 글자 · 두 글자). 직함 뒤 이름("원장 김가짜")은 성으로 시작하는 것만 이름으로 본다 */
const SURNAMES_2 = ['남궁', '황보', '제갈', '선우', '독고', '사공', '서문'];
const SURNAMES_1 = new Set(
  (
    '김 이 박 최 정 강 조 윤 장 임 한 오 서 신 권 황 안 송 전 홍 유 고 문 양 손 배 백 허 남 심 노 하 곽 성 차 주 우 구 민 류 나 진 지 엄 채 원 천 방 공 ' +
    '현 함 변 염 여 추 도 소 석 선 설 마 길 연 위 표 명 기 반 라 왕 금 옥 육 인 맹 제 모 탁 국 어 은 편 용 예 경 봉 사 부 가 피 감 태 계 빈 견 묵 범 좌 팽 승 간'
  ).split(' '),
);
const startsWithSurname = (s: string) => SURNAMES_2.some((x) => s.startsWith(x)) || SURNAMES_1.has(s[0]);

function isPredicateShaped(name: string): boolean {
  if (PREDICATE_END.test(name)) return true;
  if (name.endsWith('은')) {
    const f = finalOf(name[name.length - 2] ?? '');
    if (f > 0 && f !== 4 && f !== 21) return true; // 싶은 · 같은 · 좋은 · 많은 · 작은 · 깊은 · 맞은 · 담은
  }
  if (name.endsWith('한') && HADA_STEMS.some((s) => name.slice(0, -1).endsWith(s) && name.length - 1 >= Math.max(2, s.length))) return true;
  return false;
}

/**
 * 호칭 앞 한글 2~4자가 이름 후보인가. 잘못 잡지 않으려고 빼는 것: 꾸밈말 · 직함 목록(NOT_NAMES), 호칭 · 직함 · 단체로 끝나는 말,
 * 어미 · 조사로 끝나는 말(MODIFIER_END), 이름에 거의 없는 풀이말 끝(isPredicateShaped), 호칭 · 꾸밈말 + 조사("학부모도" · "선생님이").
 * 애매하면 이름으로 본다(지은 · 이한 · 하나 · 예서 · 정은 학생은 잡는다).
 */
function isNameCandidate(name: string): boolean {
  if (NOT_NAMES.has(name)) return false;
  if (NOT_NAME_ENDINGS.some((e) => name.endsWith(e))) return false;
  if (MODIFIER_END.test(name)) return false;
  if (isPredicateShaped(name)) return false;
  const base = name.replace(/(?:이|가|도|만|로|랑|은|는)$/, '');
  if (base !== name && base.length >= 2 && (NOT_NAMES.has(base) || NOT_NAME_ENDINGS.some((e) => base.endsWith(e)))) return false;
  return true;
}

/**
 * 직함 + 띄어 쓴 이름("원장 김가짜 발표" · "담당 강사 박가짜가" · "선생님 김가짜의"). 직함 뒤 한 낱말에서 조사를 떼고,
 * 남은 것이 성으로 시작하는 한글 3~4자일 때만 이름으로 본다 — "원장 직접" · "강사 소개가" 같은 말을 잡지 않게.
 * "김지은" 처럼 은 으로 끝나는 이름이 많아 은 은 떼지 않는다. 성 + 한 글자 이름("원장 김가")은 못 잡는다(한계).
 */
const TITLE_FIRST = '(?:부원장님|부원장|원장님|원장|실장님|실장|강사님|강사|선생님|담임|교사|코치)';
const TITLE_FIRST_RE = new RegExp(`(?<![가-힣])${TITLE_FIRST} ([가-힣]{3,7})(?![가-힣])`, 'gu');
const NAME_TAIL = /(?:입니다|에게|께서|한테|으로|이며|이고|이|가|의|는|을|를|와|과|도|만|로|랑|께|씨)$/;
function titleFirstName(word: string): string | null {
  const name = word.replace(NAME_TAIL, '');
  if (name.length < 3 || name.length > 4) return null;
  return startsWithSurname(name) && isNameCandidate(name) ? name : null;
}

/** 호칭으로 찾은 사람 이름 후보(앞에서부터, 겹침 없음). "김가짜 학생" 꼴 다음에 "원장 김가짜" 꼴 */
export function personNames(text: string): string[] {
  const t = stripHidden(String(text ?? '').normalize('NFC'));
  const out: string[] = [];
  for (const m of t.matchAll(PERSON_RE)) if (isNameCandidate(m[1]) && !out.includes(m[1])) out.push(m[1]);
  for (const m of t.matchAll(TITLE_FIRST_RE)) {
    const n = titleFirstName(m[1]);
    if (n && !out.includes(n)) out.push(n);
  }
  return out;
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
  return stripHidden(String(text ?? '').normalize('NFC'));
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
  // ⑦ 사람 이름
  collect(t, PERSON_RE, 'person_name', out, (m) => isNameCandidate(m[1]));
  collect(t, TITLE_FIRST_RE, 'person_name', out, (m) => titleFirstName(m[1]) !== null);
  for (const name of ctx.knownNames ?? []) {
    const n = String(name ?? '').normalize('NFC').trim();
    if (n.length >= 2) collect(t, new RegExp(`(?<![가-힣])${esc(n)}${AFTER_NAME}`, 'gu'), 'person_name', out);
  }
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

/** index 자리를 품은 문장(줄바꿈 · 마침표 · 물음표 · 느낌표 뒤 띄어쓰기로 나눔). 80자보다 길면 걸린 곳 둘레만 */
function sentenceAt(text: string, index: number, length: number): string {
  const endsAt = (i: number) => text[i] === '\n' || (/[.?!。]/.test(text[i] ?? '') && /\s/.test(text[i + 1] ?? ' '));
  let start = index;
  while (start > 0 && !endsAt(start - 1)) start -= 1;
  let end = index + Math.max(1, length);
  while (end < text.length && !endsAt(end)) end += 1;
  if (end < text.length && text[end] !== '\n') end += 1;
  const s = text.slice(start, end).replace(/\s+/g, ' ').trim();
  if (s.length <= 80) return s;
  const at = Math.max(0, index - start - 30);
  return `${at > 0 ? '…' : ''}${s.slice(at, at + 80)}…`;
}

const FILLERS = new Set(['ᅟ', 'ᅠ', 'ㅤ', 'ﾠ', '⠀']);
const codeOf = (ch: string) => `U+${ch.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')}`;
/** 띄어쓰기 뺀 글자 수 */
const visibleLength = (s: string) => [...s.replace(/\s/g, '')].length;

/**
 * AI 가 낸 제목 · 요약 · 본문을 모두 본다(계획서 1-C). 걸린 것이 하나라도 있으면 passed = false.
 * 본문은 문단을 빈 줄로 이은 글이다(정해진 모양의 paragraphs 를 '\n\n' 으로 이음).
 * hits 순서: 제목 → 요약 → 본문, 칸 안에서는 위치 순(길이 검사는 칸 끝에).
 */
export function aiTextCheck(draft: AiDraft, ctx: AiGuardContext = {}): AiCheckResult {
  const hits: AiHit[] = [];
  for (const field of ['title', 'summary', 'body'] as const) {
    const raw = typeof draft?.[field] === 'string' ? draft[field].normalize('NFC') : '';
    const text = stripHidden(raw);
    const found: { rule: AiRule; index: number; match: string; why: string; from: string }[] = [];

    for (const h of principleOneHits(text, ctx)) found.push({ ...h, from: text });
    if (field !== 'body') {
      for (const m of text.matchAll(/\n/g)) found.push({ rule: 'format', index: m.index, match: '줄바꿈', why: `${FIELD_LABEL[field]}은 한 줄로 씁니다.`, from: text });
    }
    for (const b of findBanned(text)) found.push({ rule: 'banned', index: b.index, match: b.match, why: b.why, from: text });

    // 개인정보 모양: 주민번호 → 이메일 → 전화 순으로 찾고, 찾은 자리는 지워 같은 숫자가 두 번 잡히지 않게 한다(publish-check.ts 와 같은 순서).
    let rest = text;
    const blankOut = (i: number, s: string) => (rest = rest.slice(0, i) + ' '.repeat(s.length) + rest.slice(i + s.length));
    for (const m of text.matchAll(rrnPattern())) {
      found.push({ rule: 'privacy', index: m.index, match: `${m[0].slice(0, 8)}…`, why: WHY_PRIVACY.rrn, from: text });
      blankOut(m.index, m[0]);
    }
    for (const m of rest.matchAll(emailPattern())) {
      found.push({ rule: 'privacy', index: m.index, match: m[0], why: WHY_PRIVACY.email, from: text });
      blankOut(m.index, m[0]);
    }
    for (const m of rest.matchAll(phonePattern())) found.push({ rule: 'privacy', index: m.index, match: m[0], why: WHY_PRIVACY.phone, from: text });

    for (const m of text.matchAll(HQ_RE)) found.push({ rule: 'hq_result', index: m.index, match: m[0], why: WHY_HQ, from: text });

    // 보이지 않는 글자는 지우기 전 글자에서 본다(제어 · 서식 문자는 text-guard 의 stripHidden 기준, 채움 문자 더함).
    let at = 0;
    for (const ch of raw) {
      if (FILLERS.has(ch) || (ch !== '\n' && ch !== '\t' && ch !== '\r' && stripHidden(ch) === '')) {
        found.push({ rule: 'hidden', index: at, match: codeOf(ch), why: hasBidiControl(ch) ? BIDI_MESSAGE : WHY_HIDDEN, from: raw });
      }
      at += ch.length;
    }

    found.sort((a, b) => a.index - b.index);
    for (const f of found) hits.push({ rule: f.rule, field, sentence: sentenceAt(f.from, f.index, f.match.length), match: f.match, why: f.why });

    // 길이
    const label = FIELD_LABEL[field];
    const len = (r: string, why: string, sentence = '') => hits.push({ rule: 'length', field, sentence, match: r, why });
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
        if (n > AI_LIMITS.paragraph) len(`${n}자`, `문단 하나는 띄어쓰기를 빼고 ${AI_LIMITS.paragraph}자까지입니다.`, sentenceAt(p, 0, 1));
      }
      const total = visibleLength(text);
      if (total > AI_LIMITS.body) len(`${total}자`, `본문은 띄어쓰기를 빼고 ${AI_LIMITS.body}자까지입니다.`);
    }
  }
  return { passed: hits.length === 0, hits };
}

/**
 * AI 에 넘기기 · 기록하기 전 가리기(계획서 1-C "입력 가리기"). 순서: 보이지 않는 글자 지우기 → 주민번호 → 이메일 → 전화번호 → 학생 이름.
 *   전화번호 → [전화번호](센터 대표 전화도), 이메일 → [이메일], 주민번호 모양 → [주민번호]
 *   학생 이름 후보 → [학생]: "○○ 학생 · ○○군 · ○○양"(호칭 앞 한글 2~4자), "○○이가 · ○○이는 …"(받침 있는 이름 + 이 + 조사),
 *   그렇게 찾은 이름이 다른 곳에 조사와 함께 나온 것, ctx.names 로 준 이름.
 * 완전하지 않다: 호칭 없이 쓴 이름("가짜하나가"), 선생님 · 학부모 이름은 가리지 않는다(names 에는 담아 AI 문장 검사에 쓴다).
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

  const names = personNames(t);
  const students: string[] = [];
  for (const m of t.matchAll(PERSON_RE)) if (STUDENT_SUFFIX.has(m[2]) && isNameCandidate(m[1])) students.push(m[1]);
  for (const m of t.matchAll(NAME_I_RE)) if (isNameCandidate(m[1])) students.push(m[1]);
  for (const n of ctx.names ?? []) {
    const s = String(n ?? '').normalize('NFC').trim();
    if (s.length >= 2) students.push(s);
  }
  const unique = [...new Set(students)].sort((a, b) => b.length - a.length);
  for (const n of unique) replace(new RegExp(`(?<![가-힣])${esc(n)}${AFTER_NAME}`, 'gu'), '[학생]');
  for (const n of unique) if (!names.includes(n)) names.push(n);
  return { text: t, masked, names };
}
