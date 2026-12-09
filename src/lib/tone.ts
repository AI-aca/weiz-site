/**
 * 글 말투 기준(톤앤매너) — 기계로 잴 수 있는 값은 모두 이 파일 한 곳에 둔다. 순수 모듈(화면 · DOM · 네트워크 · Node/Deno 전용 기능 없음, import 없음).
 *
 * 말투: B안 "또렷한 합니다체"(소유자 결정 2026-12-09). 공지 · 입시정보는 그 안에서 더 담백하게.
 * 사람이 읽는 설명 · 예문은 docs/19-tone-and-voice.md. 그 문서는 값을 다시 적지 않고 이 파일을 가리킨다.
 *
 * 쓰는 곳(연결은 뒤 작업이 한다 — docs/19 6절)
 *   - AI 지시문(supabase/functions/ai-write/prompt.ts): ENDINGS · ADDRESS · TITLE · SUMMARY · CLOSING 값으로 [문체] 줄을 만든다.
 *   - AI 문장 검사(ai-write 서버 함수 · 관리자 화면): toneCheck(draft, { source: 'ai' }).
 *     서버 함수는 supabase/functions/_shared/ 의 복사본을 쓴다. 이 파일을 고치면 `node scripts/sync-shared.mjs` 로 다시 복사한다.
 *   - 날짜 표기: formatKoDate() 하나(사이트의 날짜 함수 4개가 이 함수를 부르게 바꾼다).
 *   - 과장 낱말 차단 목록: EXAGGERATION_BLOCK(src/lib/content-rules.ts 의 BANNED_PHRASES 에 넣는다).
 *
 * 걸림(block)과 경고(warn)
 *   - 기본은 경고다. 경고는 공개를 막지 않고 운영실 화면에 노란 표시로만 보인다.
 *   - AI 가 쓴 문장(source 'ai')의 해요체 · 금지 부탁 어미("~해 주시기 바랍니다" 등)만 걸림이다(총괄 결정 2026-12-09).
 *
 * 시험: node --test src/lib/__tests__/tone.test.mjs (서버 · 키 · DB 없이)
 * 한계(숨기지 않는다): 낱말 · 꼴 사전 방식이라 장면이 있는지, 입력에 없는 약속인지는 재지 못한다. 그것은 원장님 확인 화면 몫이다.
 */

// ── 판 ─────────────────────────────────────────────────

/** 기준 판. 값을 바꾸면 올린다(AI 기록 · 채점이 어느 기준으로 쟀는지 남기기 위해) */
export const TONE_VERSION = 'tone-v1';

// ── 글자 코드 ───────────────────────────────────────────

/** 글자 코드 → 낱말. 과장 낱말은 이 파일 · 빌드 결과에 글자 그대로 남지 않게 코드로 적는다(content-rules.ts 와 같은 이유) */
const w = (...codes: number[]): string => String.fromCharCode(...codes);

// ── 값 ─────────────────────────────────────────────────

/** 어미 */
export const ENDINGS = {
  /** 서술: 합니다체만 */
  statement: '합니다체(~합니다 · ~습니다 · ~입니다)',
  /** 부탁 · 안내: 이 꼴 하나 */
  request: '~해 주세요',
  /** 쓰지 않는 부탁 어미(AI 문장이면 걸림) */
  forbidRequest: ['~해 주시기 바랍니다', '~하시기 바랍니다', '~부탁드립니다'],
  /** 쓰지 않는 서술 어미(AI 문장이면 걸림) */
  forbidHaeyo: ['~해요', '~예요', '~이에요', '~죠', '~까요'],
  /** 과거(센터 이야기): "~했습니다". "~하였습니다"는 쓰지 않는다(경고) */
  past: '~했습니다',
  forbidPast: '~하였습니다',
} as const;

/** 호칭 */
export const ADDRESS = {
  /** 읽는 사람: 문장에서는 꼭 필요할 때만. 부르지 않고 쓰는 편이 낫다 */
  reader: '학부모님',
  /** 라벨 · 표 */
  readerLabel: '학부모',
  /** 배우는 사람 */
  learner: '학생',
  /** 센터: 첫 언급만 "송도센터"(붙여 씀), 다음은 "센터" */
  center: '센터',
  /** 원장: 입력에 있을 때만. "원장이 직접 ~" 꼴은 쓰지 않는다 */
  principal: '원장',
  /** 쓰지 않는 호칭(경고). 가정 이야기의 "자녀"는 허용 */
  forbid: ['아이', '아이들', '우리 아이', '여러분', '부모님', '어머님', '아버님', '당 센터', '저희 센터', '본원'],
} as const;

/** 문장 길이(띄어쓰기 뺀 글자 수). 360px · 16px 글자 한 줄이 약 20자 */
export const SENTENCE = {
  /** 권장 범위 */
  recommend: [20, 40] as const,
  /** 넘으면 경고 */
  warnNoSpace: 45,
  /** 넘으면 "너무 긴 문장" 경고(채점표 R1 상한과 같음) */
  maxNoSpace: 60,
} as const;

/** 제목 */
export const TITLE = {
  /** 권장 글자 수(띄어쓰기 포함). 넘으면 경고. 상한 40자는 ai-guard.ts AI_LIMITS.title */
  recommend: 22,
  /** 센터 이름으로 시작하지 않는다(탭 제목 · 글 머리에 센터가 이미 붙는다) */
  forbidStartCenter: true,
  /** 이 말로 끝내지 않는다(분류 표시가 이미 글 종류를 보여 준다) */
  forbidEnd: ['안내', '공지', '소식'],
} as const;

/** 요약 */
export const SUMMARY = {
  /** 권장 글자 수(띄어쓰기 포함). 넘으면 경고. 상한 120자는 AI_LIMITS.summary */
  recommend: 60,
  /** 요약 첫 문장과 본문 첫 문장의 두 글자 묶음 겹침(Jaccard)이 이 값 이상이면 경고 */
  maxSimilarityToFirst: 0.5,
} as const;

/** 끝 문장 꼴(docs/19 5절). 같은 센터의 바로 앞 글과 같은 꼴을 연달아 쓰지 않는다 */
export const CLOSING_KINDS = {
  next_action: '다음 행동 하나',
  audience: '대상 한 번 더(구체)',
  prepare: '준비물 · 할 일',
  scene: '장면으로 닫기',
} as const;

/** 상투 문구(끝 문장에 잘 붙는 말). 문장 어디에 있든 경고 */
export const STOCK_PHRASES: readonly { label: string; re: RegExp }[] = [
  { label: '관심과 참여', re: /관심과\s*참여/gu },
  { label: '참여를 바랍니다', re: /(?:참여|참석)를\s*바랍니다/gu },
  { label: '관심 부탁드립니다', re: /관심\s*부탁/gu },
  { label: '편하게 문의', re: /편하게\s*문의/gu },
  { label: '친절히 · 자세히 안내해 드리겠습니다', re: /(?:친절히|자세히)\s*안내해\s*드리겠습니다/gu },
  { label: '도움이 되기를 바랍니다', re: /도움이\s*되기를\s*바랍니다/gu },
];

/** 비어 보이는 수식어. 한 글에 서로 다른 낱말이 EMPTY_WORDS_WARN 개 이상이면 경고 */
export const EMPTY_WORDS: readonly string[] = [
  '체계적',
  '차근차근',
  '탄탄',
  '깊이 있는',
  '유익한',
  '실질적',
  '다양한',
  '효과적',
  '획기적',
  '놀라운',
  '탁월한',
  '친절히',
  '편하게',
];
export const EMPTY_WORDS_WARN = 2;

/** 문어 연결어 → 쉬운 말(경고) */
export const LITERARY: readonly { word: string; use: string; re: RegExp }[] = [
  { word: '및', use: '과/와', re: /(?<![가-힣])및(?![가-힣])/gu },
  { word: '통해', use: '~하며 · ~로', re: /(?<![가-힣])통해(?:서)?(?![가-힣])/gu },
  { word: '아울러', use: '또', re: /(?<![가-힣])아울러(?![가-힣])/gu },
  { word: '해당', use: '이(이 반)', re: /(?<![가-힣])해당(?![가-힣]*(?:하|되|합|됩|했|된))/gu },
];

/**
 * 표기(사람이 쓴 글 · 사이트 고정 문구). AI 문장은 날짜 · 숫자를 쓰지 않는다(ai-guard.ts 원칙 1).
 * 날짜 · 시간 모양은 formatKoDate() 가 만든다.
 */
export const NOTATION = {
  /** 날짜: 괄호 붙임, 요일 한 글자 */
  date: '5월 15일(토)',
  /** 연도: 올해면 생략, 다른 해면 붙임 */
  dateOtherYear: '2027년 5월 15일(토)',
  /** 시간: 24시간제 */
  time: '14:00',
  /** 같은 날 시간 범위: 줄표(–), 앞뒤 붙임 */
  timeRange: '10:30–12:00',
  /** 날짜가 걸친 범위: 줄표 앞뒤 띄움 */
  dateRange: '5월 15일(토) 10:30 – 5월 16일(일) 12:00',
  /** 게시일(글 머리 · 목록 메타만) */
  postDate: '2026.11.30',
  /** 학년: 표 · 라벨 */
  grade: '초5',
  /** 학년 범위: 물결표 앞뒤 띄움 */
  gradeRange: '초1 ~ 초5',
  /** 수: 아라비아 숫자 + 단위 붙여 씀 */
  count: '12명',
  /** 센터 수: 숫자(감춘 센터를 뺀 보이는 센터 수) */
  centerCount: '4개 센터',
  /** 가운뎃점: 문장 안 나열은 붙임, 라벨 · 메타 줄의 구분은 띄움 */
  middleDotInSentence: '수학·과학',
  middleDotInLabel: '송도센터 · 통합',
} as const;

/** 센터 수 표기: 4 → "4개 센터". n 은 보이는 센터 수(감춘 센터 제외 — centers.ts 의 getCenters().length) */
export function formatCenterCount(n: number): string {
  return `${Math.max(0, Math.trunc(n))}개 센터`;
}

// ── 과장 낱말 차단 목록(content-rules.ts 에 연결할 것) ─────

/**
 * 새로 막을 과장 낱말(초안 2-8 표 둘째 줄, 총괄 결정 2026-12-09: 차단 목록에 넣는다).
 * 아직 content-rules.ts 의 BANNED_PHRASES 에 연결되지 않았다. 다음 작업이 `...EXAGGERATION_BLOCK` 으로 넣는다.
 * 모양은 BannedPhrase({ re, why })와 같다. 낱말은 글자 코드로 적는다(연결 뒤 이 파일이 banned-phrases 검사에 걸리지 않게).
 * 낱말 목록(사람이 읽는 글)은 docs/19 4절.
 */
const EXAGGERATION_WORDS = [
  w(0xcd5c, 0xc0c1), // 최상
  w(0xcd5c, 0xcd08), // 최초
  w(0xc720, 0xc77c), // 유일
  w(0xb3c5, 0xc810), // 독점
  w(0xc644, 0xbcbd), // 완벽
  w(0xbcf4, 0xc7a5), // 보장
  w(0xcc45, 0xc784, 0xc9c0, 0xace0), // 책임지고
  w(0xd2b9, 0xae09), // 특급
  w(0xd504, 0xb9ac, 0xbbf8, 0xc5c4), // 프리미엄
];
/** 앞에 한글이 붙으면 다른 낱말이 되는 것(설명문 · 판단연습) — 낱말 첫머리에서만 본다 */
const EXAGGERATION_WORD_START = [
  w(0xba85, 0xbb38), // 명문
  w(0xb2e8, 0xc5f0), // 단연
];
/** 띄어쓰기를 몇 칸이든(0칸 포함) 허용 */
const spaced = (...parts: string[]) => parts.join('\\s*');
const EXAGGERATION_PHRASES = [
  spaced(w(0xbc18, 0xb4dc, 0xc2dc), w(0xd569, 0xaca9)), // 반드시 합격
  spaced(w(0xbe44, 0xad50), w(0xbd88, 0xac00)), // 비교 불가
  '(?<![0-9])100\\s*(?:%|％|퍼센트|프로)', // 100%
];

export const EXAGGERATION_BLOCK: readonly { re: RegExp; why: string }[] = [
  {
    re: new RegExp(
      [...EXAGGERATION_WORDS, ...EXAGGERATION_WORD_START.map((x) => `(?<![가-힣])${x}`), ...EXAGGERATION_PHRASES].join('|'),
      'gu',
    ),
    why: '과장 · 단정 표현은 쓰지 않습니다(docs/19 4절, 학원법 과대광고 위험). 학생이 하는 일 · 수업 순서 같은 사실로 바꾸세요.',
  },
];

/** 과장 낱말 찾기(연결 전 시험 · 다음 작업용) */
export function findExaggeration(text: string): { match: string; index: number; why: string }[] {
  const out: { match: string; index: number; why: string }[] = [];
  const t = String(text ?? '').normalize('NFC');
  for (const p of EXAGGERATION_BLOCK) {
    p.re.lastIndex = 0;
    for (const m of t.matchAll(p.re)) out.push({ match: m[0], index: m.index, why: p.why });
  }
  return out;
}

// ── toneCheck ──────────────────────────────────────────

export type ToneRule =
  | 'haeyo' // 해요체 어미
  | 'request_ending' // 금지 부탁 어미(~해 주시기 바랍니다 · ~부탁드립니다)
  | 'command' // "~하세요" 명령
  | 'address' // 쓰지 않는 호칭
  | 'principal_direct' // "원장이 직접 ~" 꼴
  | 'sentence_long' // 긴 문장
  | 'center_start' // 제목 · 요약 · 첫 문장을 센터 이름으로 시작
  | 'title_end' // 제목이 안내 · 공지 · 소식으로 끝남
  | 'title_long' // 제목 권장 길이 넘음
  | 'summary_long' // 요약 권장 길이 넘음
  | 'summary_repeat' // 요약 = 본문 첫 문장 되풀이
  | 'summary_request' // 요약에 확인 · 참고 부탁
  | 'box_pointer' // 표 · 일정 상자를 가리키는 문장
  | 'stock_phrase' // 상투 문구
  | 'closing_repeat' // 최근 글과 같은 끝 문장
  | 'empty_words' // 비어 보이는 수식어 여럿
  | 'literary' // 문어 연결어
  | 'past_hayeo' // ~하였습니다
  | 'exclamation'; // 느낌표

export type ToneLevel = 'block' | 'warn';
export type ToneField = 'title' | 'summary' | 'body';
/** 누가 쓴 글인가. 'ai' 만 해요체 · 금지 부탁 어미를 걸림으로 본다 */
export type ToneSource = 'ai' | 'human' | 'site';

/** 화면에 보일 규칙 이름 */
export const TONE_RULE_LABEL: Readonly<Record<ToneRule, string>> = {
  haeyo: '해요체',
  request_ending: '부탁 어미',
  command: '명령 어미',
  address: '호칭',
  principal_direct: '원장 문구',
  sentence_long: '긴 문장',
  center_start: '센터 이름으로 시작',
  title_end: '제목 끝말',
  title_long: '긴 제목',
  summary_long: '긴 요약',
  summary_repeat: '요약 되풀이',
  summary_request: '요약 속 부탁',
  box_pointer: '표 · 일정 상자 가리킴',
  stock_phrase: '상투 문구',
  closing_repeat: '끝 문장 되풀이',
  empty_words: '빈 수식어',
  literary: '딱딱한 연결어',
  past_hayeo: '~하였습니다',
  exclamation: '느낌표',
};

export interface ToneContext {
  /** 기본 'human'. AI 문장이면 'ai' */
  source?: ToneSource;
  /** 센터 이름(송도센터 등). 없으면 "○○센터" 모양(한글 + 센터)으로 본다 */
  centerNames?: readonly string[];
  /** 같은 센터 · 같은 틀 최근 글의 끝 문장. 본문 끝 문장이 이것과 같으면 경고 */
  recentClosings?: readonly string[];
}

export interface ToneHit {
  rule: ToneRule;
  level: ToneLevel;
  field: ToneField;
  /** 걸린 글자가 든 문장(80자까지) */
  sentence: string;
  match: string;
  why: string;
}

export interface ToneResult {
  /** 걸림(block)이 없으면 true. 경고만 있으면 true */
  passed: boolean;
  blocks: number;
  warns: number;
  hits: ToneHit[];
}

export interface ToneDraft {
  title?: string;
  summary?: string;
  /** 문단은 빈 줄로 잇는다 */
  body?: string;
}

const WHY: Readonly<Record<ToneRule, string>> = {
  haeyo: '홈페이지 글은 합니다체로 씁니다(~합니다 · ~습니다). 해요체(~해요 · ~예요 · ~죠)는 쓰지 않습니다.',
  request_ending: '부탁은 "~해 주세요" 하나로 씁니다. "~해 주시기 바랍니다 · ~하시기 바랍니다 · ~부탁드립니다"는 쓰지 않습니다.',
  command: '"~하세요"는 명령처럼 읽힙니다. "~해 주세요"로 쓰세요.',
  address: '호칭은 "학생" · "학부모님"(꼭 필요할 때만)을 씁니다. 아이 · 여러분 · 부모님 · 저희 센터 같은 말은 쓰지 않습니다.',
  principal_direct: '"원장이 직접 ~" 꼴은 쓰지 않습니다(삭제된 문구와 같은 꼴). 원장은 입력에 있는 사실만 담백하게 씁니다.',
  sentence_long: `문장이 깁니다. 360px 화면에서 읽기 쉽게 한 문장에 한 가지만 담아 나누세요(띄어쓰기 빼고 ${SENTENCE.warnNoSpace}자 안 권장).`,
  center_start: '센터 이름으로 시작하지 않습니다. 탭 제목 · 글 머리에 센터가 이미 보입니다. 무엇이 새로운지로 시작하세요.',
  title_end: `제목을 "${TITLE.forbidEnd.join(' · ')}"으로 끝내지 않습니다. 분류 표시가 글 종류를 이미 보여 줍니다. [무엇] + [가장 또렷한 특징 하나]로 쓰세요.`,
  title_long: `제목은 ${TITLE.recommend}자 안을 권합니다(360px 화면에서 두 줄 안).`,
  summary_long: `요약은 한 문장, ${SUMMARY.recommend}자 안을 권합니다.`,
  summary_repeat: '요약이 본문 첫 문장을 되풀이합니다. 요약은 "누구에게 무엇이 좋은가", 첫 문장은 "무엇이 일어나는가"로 나누세요.',
  summary_request: '요약에는 확인 · 참고 부탁을 넣지 않습니다. 목록 카드와 검색 설명에 쓰이는 한 문장입니다.',
  box_pointer: '표 · 일정 상자를 가리키는 문장은 본문에 넣지 않습니다. 표 위 안내 한 줄은 글 틀이 그립니다.',
  stock_phrase: '어느 글에나 붙는 상투 문구입니다. 다음 행동 · 대상 · 준비물 · 장면 가운데 하나로 끝맺으세요.',
  closing_repeat: '같은 센터의 최근 글과 끝 문장이 같습니다. 다른 꼴로 끝맺으세요.',
  empty_words: '꾸미는 말이 여럿입니다. 형용사 대신 학생이 하는 동작 · 수업 순서 · 결과물로 쓰세요.',
  literary: '딱딱한 연결어입니다. 쉬운 말로 바꾸세요.',
  past_hayeo: '"~하였습니다"는 "~했습니다"로 씁니다.',
  exclamation: '느낌표는 쓰지 않습니다.',
};

/** 문장 나누기: 마침표 · 물음표 · 느낌표 뒤 띄어쓰기, 또는 줄바꿈 */
export function splitSentences(text: string): string[] {
  return String(text ?? '')
    .split(/(?<=[.?!。])\s+|\n+/u)
    .map((s) => s.trim())
    .filter(Boolean);
}

/** 띄어쓰기 뺀 글자 수 */
const noSpaceLength = (s: string) => [...s.replace(/\s/g, '')].length;

/** 두 글자 묶음(띄어쓰기 뺌) 겹침 Jaccard. 0~1 */
export function bigramSimilarity(a: string, b: string): number {
  const grams = (s: string) => {
    const t = [...s.replace(/\s/g, '')];
    const g = new Set<string>();
    for (let i = 0; i < t.length - 1; i += 1) g.add(t[i] + t[i + 1]);
    return g;
  };
  const A = grams(a);
  const B = grams(b);
  if (A.size === 0 && B.size === 0) return 0;
  let inter = 0;
  for (const x of A) if (B.has(x)) inter += 1;
  return inter / (A.size + B.size - inter);
}

/** 끝 문장 비교용: 띄어쓰기 · 문장 부호 뺌 */
const closingKey = (s: string) => s.normalize('NFC').replace(/[\s.?!。,·"'“”‘’]/gu, '');

const cut80 = (s: string) => (s.length <= 80 ? s : `${s.slice(0, 80)}…`);

/** 문장 끝 부호 · 닫는 따옴표 · 괄호를 뗀다 */
const stripEnd = (s: string) => s.replace(/[\s.?!。…"'”’)\]」』]+$/u, '');

/** "요"로 끝나도 해요체가 아닌 낱말 */
const NOT_HAEYO = ['필요', '중요', '주요', '수요', '개요', '동요', '불필요'];

const HAEYO_END_RE = /([가-힣]*)(요|죠)$/u;
const REQUEST_RE = /[가-힣]*시기\s*바랍니다|부탁\s*드립니다|부탁\s*드려요/gu;
const ADDRESS_RE = /(?<![가-힣])(?:우리\s?아이(?:들)?|아이들|아이(?=$|[^가-힣]|가|는|를|의|에게|와|도|한테|랑|에|로|와의)|여러분|부모님|어머님|아버님|당\s?센터|저희\s?센터|본원(?![가-힣]))/gu;
const PRINCIPAL_DIRECT_RE = /원장(?:님)?(?:이|께서)?\s*직접/gu;
const BOX_RE = /(?<![가-힣])(?:표|일정\s*상자|안내\s*상자)(?:에서|를|을|에|가|와|는)(?![가-힣])/gu;
const SUMMARY_REQUEST_RE = /(?:확인|참고)(?:해|하)\s*(?:주|보|시)|확인하실\s*수/gu;
const PAST_HAYEO_RE = /[가-힣]*하였습니다/gu;
const EXCLAIM_RE = /[!！]/gu;
const CENTER_RE = /^[가-힣]{1,8}센터(?!장|들)/u;

function emptyWordRe(word: string): RegExp {
  return new RegExp(word.split(' ').join('\\s*'), 'gu');
}

/**
 * 말투 검사. 제목 · 요약 · 본문을 본다. 걸림(block)이 없으면 passed.
 * hits 순서: 제목 → 요약 → 본문(문장 순), 글 전체에 대한 것(빈 수식어)은 끝에.
 */
export function toneCheck(draft: ToneDraft, ctx: ToneContext = {}): ToneResult {
  const source: ToneSource = ctx.source ?? 'human';
  const strict: ToneLevel = source === 'ai' ? 'block' : 'warn';
  const hits: ToneHit[] = [];
  const add = (rule: ToneRule, field: ToneField, sentence: string, match: string, level: ToneLevel = 'warn', why = WHY[rule]) =>
    hits.push({ rule, level, field, sentence: cut80(sentence), match, why });

  const text = (f: ToneField) => (typeof draft?.[f] === 'string' ? (draft[f] as string).normalize('NFC').trim() : '');
  const title = text('title');
  const summary = text('summary');
  const body = text('body');

  const startsWithCenter = (s: string): string | null => {
    const names = (ctx.centerNames ?? []).map((n) => String(n ?? '').normalize('NFC').trim()).filter(Boolean);
    for (const n of names) if (s.startsWith(n)) return n;
    if (names.length) return null;
    return CENTER_RE.exec(s)?.[0] ?? null;
  };

  const sentenceRules = (field: ToneField, s: string) => {
    const end = stripEnd(s);
    const em = HAEYO_END_RE.exec(end);
    if (em) {
      const word = em[0];
      if (/주세요$/u.test(word)) {
        // 허용: 부탁 "~해 주세요"
      } else if (/세요$/u.test(word)) {
        add('command', field, s, word);
      } else if (!NOT_HAEYO.includes(word)) {
        add('haeyo', field, s, word, strict);
      }
    }
    for (const m of s.matchAll(REQUEST_RE)) add('request_ending', field, s, m[0], strict);
    for (const m of s.matchAll(ADDRESS_RE)) add('address', field, s, m[0]);
    for (const m of s.matchAll(PRINCIPAL_DIRECT_RE)) add('principal_direct', field, s, m[0]);
    for (const p of STOCK_PHRASES) for (const m of s.matchAll(p.re)) add('stock_phrase', field, s, m[0]);
    for (const l of LITERARY) for (const m of s.matchAll(l.re)) add('literary', field, s, m[0], 'warn', `${WHY.literary} "${l.word}" → ${l.use}`);
    for (const m of s.matchAll(PAST_HAYEO_RE)) add('past_hayeo', field, s, m[0]);
    for (const m of s.matchAll(EXCLAIM_RE)) add('exclamation', field, s, m[0]);
    if (field !== 'title') {
      for (const m of s.matchAll(BOX_RE)) add('box_pointer', field, s, m[0]);
      const n = noSpaceLength(s);
      if (n > SENTENCE.maxNoSpace) add('sentence_long', field, s, `${n}자`, 'warn', `${WHY.sentence_long} 이 문장은 ${SENTENCE.maxNoSpace}자를 넘습니다.`);
      else if (n > SENTENCE.warnNoSpace) add('sentence_long', field, s, `${n}자`);
    }
  };

  // 제목
  if (title) {
    const c = startsWithCenter(title);
    if (c) add('center_start', 'title', title, c);
    const t = stripEnd(title);
    const endWord = TITLE.forbidEnd.find((e) => t.endsWith(e));
    if (endWord) add('title_end', 'title', title, endWord);
    const len = [...title].length;
    if (len > TITLE.recommend) add('title_long', 'title', title, `${len}자`);
    sentenceRules('title', title);
  }

  // 요약
  const summarySentences = splitSentences(summary);
  if (summary) {
    const c = startsWithCenter(summary);
    if (c) add('center_start', 'summary', summarySentences[0], c);
    const len = [...summary].length;
    if (len > SUMMARY.recommend) add('summary_long', 'summary', summary, `${len}자`);
    for (const m of summary.matchAll(SUMMARY_REQUEST_RE)) add('summary_request', 'summary', summary, m[0]);
    for (const s of summarySentences) sentenceRules('summary', s);
  }

  // 본문
  const bodySentences = splitSentences(body);
  if (bodySentences.length) {
    const first = bodySentences[0];
    const c = startsWithCenter(first);
    if (c) add('center_start', 'body', first, c);
    if (summarySentences.length) {
      const sim = bigramSimilarity(summarySentences[0], first);
      if (sim >= SUMMARY.maxSimilarityToFirst) add('summary_repeat', 'summary', summarySentences[0], `겹침 ${sim.toFixed(2)}`);
    }
    for (const s of bodySentences) sentenceRules('body', s);
    const last = bodySentences[bodySentences.length - 1];
    const key = closingKey(last);
    if (key && (ctx.recentClosings ?? []).some((r) => closingKey(String(r ?? '')) === key)) add('closing_repeat', 'body', last, last);
  }

  // 빈 수식어(글 전체)
  const all = [title, summary, body].join('\n');
  const found = EMPTY_WORDS.filter((word) => emptyWordRe(word).test(all));
  if (found.length >= EMPTY_WORDS_WARN) add('empty_words', 'body', '', found.join(' · '));

  const blocks = hits.filter((h) => h.level === 'block').length;
  return { passed: blocks === 0, blocks, warns: hits.length - blocks, hits };
}

// ── 날짜 ───────────────────────────────────────────────

const KST_MS = 9 * 60 * 60 * 1000;
const WEEKDAY = ['일', '월', '화', '수', '목', '금', '토'];

interface KstParts {
  y: number;
  mo: number;
  d: number;
  wd: string;
  hm: string;
}

function toTime(v: string | number | Date): number {
  if (v instanceof Date) return v.getTime();
  if (typeof v === 'number') return v;
  const s = String(v ?? '').trim();
  // 날짜만(2027-05-15)이면 한국 날짜 그대로(UTC 자정으로 읽어 하루 밀리지 않게 한국 자정으로 본다)
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return Date.parse(`${s}T00:00:00+09:00`);
  // 시간대 표시가 없는 날짜 · 시각(2027-05-15T10:30 · 2027-05-15 10:30)은 한국 시각으로 읽는다(실행하는 컴퓨터의 시간대로 읽지 않게)
  if (/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?$/.test(s)) return Date.parse(`${s.replace(' ', 'T')}+09:00`);
  return Date.parse(s);
}

function kstParts(ms: number): KstParts {
  const t = new Date(ms + KST_MS);
  const two = (n: number) => String(n).padStart(2, '0');
  return {
    y: t.getUTCFullYear(),
    mo: t.getUTCMonth() + 1,
    d: t.getUTCDate(),
    wd: WEEKDAY[t.getUTCDay()],
    hm: `${two(t.getUTCHours())}:${two(t.getUTCMinutes())}`,
  };
}

/** 날짜만 받았는지(시간 칸 없음) */
const isDateOnly = (v: unknown) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v.trim());

export interface KoDateOptions {
  /** 끝 시각. 같은 날이면 "10:30–12:00", 다른 날이면 "10:30 – 5월 16일(일) 12:00" */
  end?: string | number | Date | null;
  /** 시간을 붙일지. 기본: 날짜만 받은 값(2027-05-15)이면 안 붙이고, 아니면 붙인다 */
  time?: boolean;
  /** 연도: 'auto'(기본) 올해와 다르면 붙임 · 'always' · 'never' */
  year?: 'auto' | 'always' | 'never';
  /** 'auto' 의 "올해"를 정하는 지금 시각(시험용). 기본 지금 */
  now?: string | number | Date;
  /** 'dot' 이면 게시일 모양 "2026.11.30"(end · time · year 무시) */
  style?: 'ko' | 'dot';
}

/**
 * 사이트 날짜 표기 하나(NOTATION). 시간대는 한국 시간(UTC+9, 서머타임 없음)으로 고정 — 브라우저 · 빌드 컴퓨터의 시간대와 상관없다.
 *   formatKoDate('2026-05-15T05:30:00Z')                         → "5월 15일(금) 14:30"(올해가 2026이면)
 *   formatKoDate('2027-05-15T01:30:00Z', { end: '…T03:00:00Z' }) → "2027년 5월 15일(토) 10:30–12:00"
 *   formatKoDate('2026-11-30T03:00:00Z', { style: 'dot' })       → "2026.11.30"
 * 읽을 수 없는 값이면 빈 글자.
 */
export function formatKoDate(value: string | number | Date, opts: KoDateOptions = {}): string {
  const ms = toTime(value);
  if (!Number.isFinite(ms)) return '';
  const a = kstParts(ms);
  if (opts.style === 'dot') return `${a.y}.${String(a.mo).padStart(2, '0')}.${String(a.d).padStart(2, '0')}`;

  const showTime = opts.time ?? !isDateOnly(value);
  const nowMs = opts.now === undefined ? Date.now() : toTime(opts.now);
  const nowYear = Number.isFinite(nowMs) ? kstParts(nowMs).y : a.y;
  const yearMode = opts.year ?? 'auto';
  const withYear = (k: KstParts, refYear: number) => yearMode === 'always' || (yearMode === 'auto' && k.y !== refYear);
  const day = (k: KstParts, refYear: number) => `${withYear(k, refYear) ? `${k.y}년 ` : ''}${k.mo}월 ${k.d}일(${k.wd})`;

  const start = `${day(a, nowYear)}${showTime ? ` ${a.hm}` : ''}`;
  if (opts.end === undefined || opts.end === null) return start;
  const endMs = toTime(opts.end);
  if (!Number.isFinite(endMs)) return start;
  const b = kstParts(endMs);
  const sameDay = a.y === b.y && a.mo === b.mo && a.d === b.d;
  if (sameDay) return showTime ? `${start}–${b.hm}` : start;
  // 끝 날짜의 연도는 시작과 다를 때 붙인다('always' 면 늘)
  return `${start} – ${day(b, a.y)}${showTime ? ` ${b.hm}` : ''}`;
}
