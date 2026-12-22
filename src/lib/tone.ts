/**
 * 글 말투 기준(톤앤매너) — 기계로 잴 수 있는 값은 모두 이 파일 한 곳에 둔다. 순수 모듈(화면 · DOM · 네트워크 · Node/Deno 전용 기능 없음, import 없음).
 *
 * 말투: 글 갈래 둘(원장님 결정 2026-12-22 "공지는 1번, 센터 이야기는 2번").
 *   - 공지(notice): 공지사항(개강반 · 설명회·간담회·행사 · 일반 공지 · 소식지) · 통합 입시정보 — 부드러운 합니다체(~합니다 · ~해 주시면 좋습니다).
 *   - 센터 이야기(story): 수업 살펴보기 · 학습노트 및 우수일기 · 센터 이모저모 · 내신분석 · 내신 우수자 — 다정한 해요체(~했어요 · ~예요).
 *   toneCheck(draft, { genre }) 로 갈래를 준다. genre 를 주지 않으면 tone-v3 와 같은 옛 검사(합니다체만, 새 규칙 없음)다.
 * 사람이 읽는 설명 · 예문은 docs/19-tone-and-voice.md. 그 문서의 목록 · 표는 이 파일 값과 같은지 시험이 본다(tone.test.mjs "문서 = 코드").
 *
 * 쓰는 곳(연결은 뒤 작업이 한다 — docs/19 8절)
 *   - AI 지시문(supabase/functions/ai-write/prompt.ts): ENDINGS · ADDRESS · TITLE · SUMMARY · CLOSING_KINDS 값으로 [문체] 줄을 만든다.
 *   - AI 문장 검사(ai-write 서버 함수 · 관리자 화면): toneCheck(draft, { source: 'ai' }).
 *     서버 함수는 supabase/functions/_shared/ 의 복사본을 쓴다. 이 파일을 고치면 `node scripts/sync-shared.mjs` 로 다시 복사한다.
 *   - 날짜 표기: formatKoDate() 하나(사이트의 날짜 함수 4개가 이 함수를 부르게 바꾼다).
 *   - 과장 낱말: findExaggeration() — **방문자가 읽는 글자에만** 쓴다(글 제목 · 요약 · 본문, 자료 파일의 글자 값, 빌드 결과 HTML 의 보이는 글자).
 *     CSS · 코드 · 주석 · 속성 값은 보지 않는다(총괄 결정 2026-12-10). 그래서 소스 전체를 훑는 banned-phrases 규칙(content-rules.ts)에는 넣지 않는다.
 *
 * 걸림(block)과 경고(warn)
 *   - 기본은 경고다. 경고는 공개를 막지 않고 운영실 화면에 노란 표시로만 보인다.
 *   - AI 가 쓴 문장(source 'ai')의 해요체(공지 갈래) · 금지 부탁 어미 · 반말 · 명령투 · 두 말끝 섞임만 걸림이다(총괄 결정 2026-12-09, 2026-12-22 갈래).
 *
 * 모든 검사는 먼저 보이지 않는 글자(제어 문자 · 서식 문자 · 한글 채움 문자)를 지우고 NFC 로 맞춘 글자를 본다(stripToneHidden).
 * 정규식은 모두 낱말 첫머리 · 고정 글자로 시작하거나 길이를 묶어, 긴 글에서도 글 길이에 비례하는 시간만 쓴다.
 * 문장 경계 · 따옴표 자리 · 두 글자 묶음은 한 번만 구해 둔다(시험: 같은 걸림 수천 번 · 마침표 없음 · 한 글자 반복 · 공백만인 50,000자 0.1초 안).
 *
 * 금지 낱말 적는 법: content-rules.ts 의 BANNED_PHRASES 낱말은 주석에도 적지 않고, 실행 때 쓰는 문자열 · 정규식 안에서는 글자 코드로 만든다
 * (그대로 적으면 줄임 없는 묶음에는 주석까지 남아, 이 파일을 가져다 쓰는 관리자 번들 dist/_astro/*.js 에 그 낱말이 나와 banned-phrases 가 막는다 — 시험이 실제로 묶어 본다).
 *
 * 시험: node --test src/lib/__tests__/tone.test.mjs (서버 · 키 · DB 없이)
 * 한계(숨기지 않는다): 낱말 · 꼴 사전 방식이라 장면이 있는지, 입력에 없는 약속인지는 재지 못한다. 그것은 원장님 확인 화면 몫이다.
 */

// ── 판 ─────────────────────────────────────────────────

/** 기준 판. 값을 바꾸면 올린다(AI 기록 · 채점이 어느 기준으로 쟀는지 남기기 위해) */
export const TONE_VERSION = 'tone-v4';

// ── 보이지 않는 글자 ────────────────────────────────────

/**
 * 한글 채움 문자 · 점자 빈칸(보이지 않는데 글자로 셈). ai-guard.ts 의 FILLERS 와 같은 다섯 글자 — 시험이 같은지 본다.
 * U+115F · U+1160 · U+3164 · U+FFA0 · U+2800
 */
export const HIDDEN_FILLERS: readonly string[] = ['ᅟ', 'ᅠ', 'ㅤ', 'ﾠ', '⠀'];

/** 지우는 글자: 제어 문자(줄바꿈 · 탭 · CR 빼고) · 서식 문자(Cf: 폭 0 공백 · 결합자 · BOM · soft hyphen · 방향 제어) · 채움 문자. text-guard.ts stripHidden + 채움 문자 */
const HIDDEN_RE = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\p{Cf}ᅟᅠㅤﾠ⠀]/gu;

/** 검사용 글자: 보이지 않는 글자를 지우고 NFC 로 맞춘다(지운 뒤 맞춰야 "아(U+200B)이" · 분해된 한글이 붙는다). 글을 고치지 않는다 — 검사에만 쓴다 */
export function stripToneHidden(text: string): string {
  return String(text ?? '')
    .replace(HIDDEN_RE, '')
    .normalize('NFC');
}

// ── 값 ─────────────────────────────────────────────────

/** 어미 */
export const ENDINGS = {
  /** 서술(공지 갈래): 부드러운 합니다체 */
  statement: '합니다체(~합니다 · ~습니다 · ~입니다)',
  /** 서술(센터 이야기 갈래): 해요체. 한 글 안에서 합니다체와 섞지 않는다(mixed_ending) */
  story: '해요체(~했어요 · ~있어요 · ~예요 · ~이에요)',
  /** 부탁 · 안내: 이 꼴 하나 */
  request: '~해 주세요',
  /** 부드러운 권유(공지 갈래 — 걸리지 않는 서술 꼴) */
  soft: ['~해 주시면 좋습니다', '~하시면 편합니다', '~하실 수 있습니다'],
  /** 금지 부탁 어미 가운데 이 말 뒤의 "부탁드립니다(드려요)"만 허용(공지에서 흔하고 자연스러운 양해 · 협조 말) */
  allowRequest: ['양해', '협조'],
  /**
   * 허용 꼴은 닫혀 있다: 문장이 "양해 · 협조"로 시작하거나, 그 바로 앞 낱말이 allowRequestAfterWord(홀로 선 낱말 "~어려운 점 · 이 부분")이거나
   * allowRequestAfterJosa 로 끝난다("~점검에 · ~확인에도"). "관심과 협조 · 참여, 협조 · 많은 양해 · 적극적인 협조"는 막는다
   */
  allowRequestAfterWord: ['점', '부분'],
  allowRequestAfterJosa: ['에도', '에'],
  /** 이 홍보 낱말이 같은 문장의 "부탁드립니다" 앞에 있으면 양해 · 협조여도 막는다 */
  allowRequestPromo: ['관심', '참여', '신청', '성원', '문의'],
  /** 쓰지 않는 부탁 어미(AI 문장이면 걸림) */
  forbidRequest: [
    '~해 주시기 바랍니다',
    '~해 주시길 바랍니다',
    '~해 주시기를 바랍니다',
    '~해 주시기 바라며',
    '~하시기 바랍니다',
    '~부탁합니다',
    '~부탁드립니다',
    '~부탁드리겠습니다',
  ],
  /** 문어체 부탁(경고 — AI 문장이어도 막지 않는다). "~해 주세요"로 */
  formalRequest: '~해 주십시오',
  /** 쓰지 않는 서술 어미(AI 문장이면 걸림, 따옴표 안 인용이면 경고). "~해 주세요 · ~주세요"만 허용. 꼴은 HAEYO_FORM */
  forbidHaeyo: [
    '~아요 · ~어요 · ~여요 · ~해요',
    '~에요 · ~예요',
    '~네요',
    '~군요',
    '~죠 · ~지요',
    '~까요',
    '~나요',
    '~래요',
    '~게요',
    '~대요 · ~데요',
    '~세요(부탁 "~주세요" 빼고)',
    '줄어든 꼴(써요 · 켜요 · 배워요 · 봐요 · 돼요 · 가요?)',
  ],
  /** 과거(센터 이야기): "~했습니다". "~하였습니다"는 쓰지 않는다(경고) */
  past: '~했습니다',
  forbidPast: '~하였습니다',
} as const;

/**
 * 해요체는 "요로 끝난다"가 아니라 어미 꼴로 판단한다(총괄 결정 2026-12-10 2차). 명사 목록을 쓰지 않는다 —
 * "요"로 끝나는 명사(월요 · 화요 · 토요 · 강요 · 요요 · 민요 · 개요 · 소요 · 수요 · 필요 · 중요 · 주요 · 불필요 …)는 "요" 앞 글자가 아래 꼴이 아니라서 빠진다.
 * 자리: 문장 끝 · 쉼표 · 괄호 · 따옴표 앞에서만 본다("좋아요 버튼"처럼 뒤에 낱말이 이어지면 어미가 아니다).
 */
export const HAEYO_FORM = {
  /** "요" 바로 앞 글자가 이것이면 해요체: ~아요 · ~어요 · ~여요 · ~해요 · ~에요 · ~예요 · ~네요 · ~군요 · ~까요 · ~나요 · ~래요 · ~게요 · ~대요 · ~데요 · ~지요 · ~세요 */
  before: ['아', '어', '여', '해', '에', '예', '네', '군', '까', '나', '래', '게', '대', '데', '지', '세'],
  /** 줄어든 꼴: "요" 앞 글자가 받침 없이 이 모음이면(써요 · 켜요 · 배워요 · 몰라요) */
  contractVowels: ['ㅏ', 'ㅓ', 'ㅕ', 'ㅝ'],
  /** 줄어든 꼴 글자(봐요 · 와요 · 놔요 · 돼요 · 봬요). "화요"(요일)는 꼴이 아니다 */
  contractSyllables: ['봐', '와', '놔', '돼', '봬'],
  /** 명사와 겹치는 줄어든 꼴은 물음표 앞에서만("가요?" — 노래 "가요"는 통과) */
  questionOnly: ['가'],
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

/** 문장 길이(띄어쓰기 뺀 글자 수). 360px · 16px 글자 한 줄이 약 20자. 본문에만 건다(제목 · 요약은 따로 TITLE · SUMMARY) */
export const SENTENCE = {
  /** 권장 범위 */
  recommend: [20, 40] as const,
  /** 넘으면 경고 */
  warnNoSpace: 45,
  /** 넘으면 "너무 긴 문장" 경고(채점표 R1 상한과 같음) */
  maxNoSpace: 60,
} as const;

/** 갈래 검사 값(genre 를 준 검사만 — docs/19 0절 · 2-3) */
export const GENRE = {
  /** 공지 갈래에 쓰는 글 종류 */
  notice: ['개강반', '설명회·간담회·행사', '일반 공지', '소식지', '통합 입시정보'],
  /** 센터 이야기 갈래에 쓰는 글 종류 */
  story: ['수업 살펴보기', '학습노트 및 우수일기', '센터 이모저모', '내신분석', '내신 우수자'],
  /** 센터 이야기에서 해요체 없이 합니다체 문장이 이만큼이면 경고(story_formal) */
  storyFormalWarn: 3,
  /** 본문에서 같은 말끝이 잇달아 이만큼이면 경고(ending_repeat) */
  endingRepeatRun: 3,
} as const;
const STORY_FORMAL_WARN = GENRE.storyFormalWarn;
const ENDING_REPEAT_RUN = GENRE.endingRepeatRun;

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
  /** 문장 수. 넘으면 경고 */
  sentences: 1,
  /** 권장 글자 수(띄어쓰기 포함). 넘으면 경고. 상한 120자는 AI_LIMITS.summary. 요약에는 문장 길이(SENTENCE) 경고를 걸지 않는다 */
  recommend: 60,
  /** 요약의 어느 문장이든 본문 첫 문장과 두 글자 묶음 겹침(Jaccard)이 이 값 이상이면 경고 */
  maxSimilarityToFirst: 0.5,
} as const;

/** 끝 문장 꼴(docs/19 3-3절). 같은 센터의 바로 앞 글과 같은 꼴을 연달아 쓰지 않는다 */
export const CLOSING_KINDS = {
  next_action: '다음 행동 하나',
  audience: '대상 한 번 더(구체)',
  prepare: '준비물 · 할 일',
  scene: '장면으로 닫기',
} as const;

/** 상투 문구(끝 문장에 잘 붙는 말). 문장 어디에 있든 경고 */
export const STOCK_PHRASES: readonly { label: string; re: RegExp }[] = [
  { label: '관심과 참여', re: /관심과\s*참여/gu },
  { label: '참여(참석)를 바랍니다', re: /(?:참여|참석)(?:를|을)?\s*바랍니다/gu },
  { label: '관심 부탁드립니다', re: /관심\s*부탁/gu },
  { label: '편하게 문의', re: /편하게\s*문의/gu },
  { label: '친절히 · 자세히 안내해 드립니다', re: /(?:친절히|친절하게|자세히|자세하게)\s*안내해\s*드(?:립니다|리겠습니다)/gu },
  { label: '도움이 되기를 바랍니다', re: /도움이\s*되(?:기를|길)\s*바랍니다/gu },
];

/** 비어 보이는 수식어(활용형 포함). 한 글에 서로 다른 낱말이 EMPTY_WORDS_WARN 개 이상이면 경고 */
export const EMPTY_WORDS: readonly { word: string; re: RegExp }[] = [
  { word: '체계적', re: /체계적/u },
  { word: '차근차근', re: /차근차근/u },
  { word: '탄탄', re: /탄탄/u },
  { word: '깊이 있는', re: /깊이\s*있(?:는|게|고)/u },
  { word: '유익한', re: /유익(?:한|하게|하고)/u },
  { word: '실질적', re: /실질적/u },
  { word: '다양한', re: /다양(?:한|하게|하고)/u },
  { word: '효과적', re: /효과적/u },
  { word: '획기적', re: /획기적/u },
  { word: '놀라운', re: /놀라운|놀랍/u },
  { word: '탁월한', re: /탁월(?:한|하게|하고)/u },
  { word: '친절히', re: /친절(?:히|하게)/u },
  { word: '편하게', re: /편하게/u },
];
export const EMPTY_WORDS_WARN = 2;

/** 문어 연결어 → 쉬운 말(경고) */
export const LITERARY: readonly { word: string; use: string; re: RegExp }[] = [
  { word: '및', use: '과/와', re: /(?<![가-힣])및(?![가-힣])/gu },
  { word: '통해', use: '~하며 · ~로', re: /(?<![가-힣])통(?:해서|하여|해|한)(?![가-힣])/gu },
  { word: '아울러', use: '또', re: /(?<![가-힣])아울러(?![가-힣])/gu },
  // "해당 반"만. 해당하다 · 해당되다의 활용형(해당할 · 해당될 · 해당한 · 해당합니다 …)은 동사라 통과
  { word: '해당', use: '이(이 반)', re: /(?<![가-힣])해당(?!하|되|합|됩|했|된|할|될|한|됐|함)/gu },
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

/** 센터 수 표기: 4 → "4개 센터". n 은 보이는 센터 수(감춘 센터 제외 — centers.ts 의 getCenters().length). 유한한 수가 아니면 빈 글자 */
export function formatCenterCount(n: number): string {
  if (typeof n !== 'number' || !Number.isFinite(n)) return '';
  return `${Math.max(0, Math.trunc(n))}개 센터`;
}

// ── 과장 낱말(방문자가 읽는 글자에만) ─────────────────────

/**
 * 과장 · 단정 낱말(초안 2-8 표 둘째 줄, 총괄 결정 2026-12-09 · 12-10).
 * - "최상위"(수준 이름: 최상위 선발반 · 내신 최상위)는 허용. 우열 주장 꼴(최상의 · 최상급, 그리고 SUPER 로 만든 둘째 줄)만 막는다.
 * - 다른 낱말 속 글자는 잡지 않는다: 자유일기 · 보유일수 · 안전보장 · 설명문 · 판단연습.
 * - "100%"는 EXAGGERATION_PERCENT 로 따로(성과 낱말과 같은 문장일 때만).
 * 연결: 보이는 글자만 뽑아 보는 검사에서 findExaggeration() 을 부른다(docs/19 8절). content-rules.ts 의 BANNED_PHRASES 에는 넣지 않는다.
 */
/** 글자 코드 → 낱말. content-rules.ts 의 w() 와 같은 꼴 — String.fromCharCode(…) 를 바로 부르면 줄임 도구(rolldown/oxc)가 글자로 접어 버린다(시험 "묶음"이 본다) */
const w = (...codes: number[]): string => String.fromCharCode(...codes);
/** content-rules.ts 금지 낱말(우열 표현 첫 글자 둘) — 글자 코드로 만든다(파일 머리 "금지 낱말 적는 법") */
const SUPER = w(0xcd5c, 0xace0);

export const EXAGGERATION_WORDS: readonly { label: string; re: RegExp }[] = [
  { label: '최상(최상위 빼고)', re: /(?<![가-힣])최상(?!위)/gu },
  { label: `${SUPER}의 · ${SUPER}급 · ${SUPER} 수준`, re: new RegExp(`(?<![가-힣])${SUPER}(?:의|급|\\s{0,3}수준)`, 'gu') },
  { label: '최초', re: /(?<![가-힣])최초/gu },
  { label: '유일', re: /(?<![가-힣])유일/gu },
  { label: '독점', re: /(?<![가-힣])독점/gu },
  { label: '완벽', re: /(?<![가-힣])완벽/gu },
  { label: '보장', re: /(?:(?<![가-힣])|(?<=합격|성적|효과|결과|실력|성과))보장/gu },
  { label: '책임지고', re: /(?<![가-힣])책임지고/gu },
  { label: '반드시 합격', re: /(?<![가-힣])반드시\s{0,3}합격/gu },
  { label: '단연', re: /(?<![가-힣])단연/gu },
  { label: '비교 불가', re: /(?<![가-힣])비교\s{0,3}불가/gu },
  { label: '명문', re: /(?<![가-힣])명문/gu },
  { label: '특급', re: /(?<![가-힣])특급/gu },
  { label: '프리미엄', re: /(?<![가-힣])프리미엄/gu },
];

/** "100% · 100.0% · 백 퍼센트" — 같은 문장에 성과 낱말(outcome)이 있을 때만 과장으로 본다(농도 100% 같은 수업 내용은 통과) */
export const EXAGGERATION_PERCENT = {
  label: '100%(성과 낱말과 함께)',
  re: /(?<![0-9.])(?:100(?:\.0{1,6})?\s{0,3}(?:%|％|퍼센트|프로)|(?<![가-힣])백\s{0,3}(?:퍼센트|프로))/gu,
  outcome: /합격|만족|보장|달성|성공|향상|상승|효과|적중/u,
} as const;

const WHY_EXAGGERATION = '과장 · 단정 표현은 쓰지 않습니다(docs/19 4절, 학원법 과대광고 위험). 학생이 하는 일 · 수업 순서 같은 사실로 바꾸세요.';

/**
 * 정규식(g)이 찾은 것마다 fn 을 부른다. s.matchAll(re) 와 같은 결과를 같은 순서로 낸다 —
 * matchAll 은 부를 때마다 정규식을 복제하고 반복자를 만들어, 짧은 문장 수천 개에 규칙 스무 개를 돌리면 그 비용이 대부분이 된다.
 * 처음부터(lastIndex 0) 찾고, 다 찾으면 exec 가 lastIndex 를 0 으로 되돌린다. 빈 찾음은 한 글자(u 이면 한 코드 포인트) 건너뛴다.
 * fn 안에서 같은 re 를 다시 쓰지 않는다.
 */
function eachMatch(re: RegExp, s: string, fn: (m: RegExpExecArray) => void): void {
  re.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(s)) !== null) {
    fn(m);
    if (m[0].length === 0) {
      const i = re.lastIndex;
      const c = s.charCodeAt(i);
      const pair = re.unicode && c >= 0xd800 && c <= 0xdbff && i + 1 < s.length && (s.charCodeAt(i + 1) & 0xfc00) === 0xdc00;
      re.lastIndex = i + (pair ? 2 : 1);
    }
  }
}

/** 정규식(g)이 글 어디에서든 한 번이라도 찾는가. lastIndex 는 0 으로 둔다 */
function testWhole(re: RegExp, s: string): boolean {
  re.lastIndex = 0;
  const hit = re.test(s);
  re.lastIndex = 0;
  return hit;
}

/** 과장 낱말 찾기. text 는 방문자가 읽는 글자여야 한다(CSS · 코드 · 주석을 넣지 않는다). index 는 stripToneHidden 한 글자 기준. 위치 순 */
export function findExaggeration(text: string): { match: string; index: number; why: string }[] {
  const t = stripToneHidden(text);
  const out: { match: string; index: number; why: string }[] = [];
  for (const x of EXAGGERATION_WORDS) eachMatch(x.re, t, (m) => out.push({ match: m[0], index: m.index, why: WHY_EXAGGERATION }));
  // 문장 경계는 한 번만 구하고, 문장마다 성과 낱말이 있는지도 한 번만 잰다(같은 문장의 100% 가 수천 개여도 글 길이에 비례)
  // "100.0%" 처럼 찾은 글자 안의 마침표는 문장 끝이 아니므로, 찾은 글자가 걸친 토막(k1..k2)을 모두 본다
  let ends: number[] | null = null;
  const outcomeOf = new Map<number, boolean>();
  const segmentHas = (k: number): boolean => {
    let has = outcomeOf.get(k);
    if (has === undefined) {
      has = EXAGGERATION_PERCENT.outcome.test(t.slice(k === 0 ? 0 : ends![k - 1] + 1, ends![k]));
      outcomeOf.set(k, has);
    }
    return has;
  };
  eachMatch(EXAGGERATION_PERCENT.re, t, (m) => {
    ends ??= sentenceEnds(t);
    const k1 = firstEndAfter(ends, m.index);
    const k2 = firstEndAfter(ends, m.index + m[0].length - 1);
    let has = false;
    for (let k = k1; k <= k2 && !has; k += 1) has = segmentHas(k);
    if (has) out.push({ match: m[0], index: m.index, why: WHY_EXAGGERATION });
  });
  return out.sort((a, b) => a.index - b.index);
}

/** 문장 끝 글자(마침표 · 물음표 · 느낌표 · 줄바꿈) 자리 목록. 마지막에 글 길이를 붙인다 */
function sentenceEnds(t: string): number[] {
  const ends: number[] = [];
  for (let i = 0; i < t.length; i += 1) if ('.?!。\n'.includes(t[i])) ends.push(i);
  ends.push(t.length);
  return ends;
}

/** ends 에서 index 이상인 첫 자리의 번호(이분 탐색) */
function firstEndAfter(ends: readonly number[], index: number): number {
  let lo = 0;
  let hi = ends.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (ends[mid] >= index) hi = mid;
    else lo = mid + 1;
  }
  return lo;
}

// ── toneCheck ──────────────────────────────────────────

export type ToneRule =
  | 'haeyo' // 해요체 어미 꼴(문장 끝 · 쉼표 앞 · 괄호 앞 · 붙은 마침표 앞). 따옴표 안 인용은 경고
  | 'request_ending' // 금지 부탁 어미(~해 주시기 바랍니다 · ~부탁드립니다 …)
  | 'request_formal' // 문어체 부탁(~해 주십시오)
  | 'address' // 쓰지 않는 호칭
  | 'principal_direct' // "원장이 직접 ~" 꼴
  | 'sentence_long' // 본문의 긴 문장
  | 'center_start' // 제목 · 요약 · 첫 문장을 센터 이름으로 시작
  | 'center_spacing' // 센터 이름 띄어쓰기("송도 센터")
  | 'title_end' // 제목이 안내 · 공지 · 소식으로 끝남
  | 'title_long' // 제목 권장 길이 넘음
  | 'summary_long' // 요약 권장 길이 넘음
  | 'summary_multi' // 요약이 두 문장 이상
  | 'summary_repeat' // 요약 = 본문 첫 문장 되풀이
  | 'summary_request' // 요약에 부탁
  | 'box_pointer' // 표 · 일정 상자를 가리키는 문장
  | 'stock_phrase' // 상투 문구
  | 'closing_repeat' // 최근 글과 같은 끝 문장
  | 'empty_words' // 비어 보이는 수식어 여럿
  | 'literary' // 문어 연결어
  | 'past_hayeo' // ~하였습니다
  | 'exclamation' // 느낌표
  | 'banmal' // 반말 · 명령투 끝(~했다 · ~한다 · ~해라 · ~하시오 · ~할 것) — 갈래를 준 검사만
  | 'mixed_ending' // 한 글 안에서 해요체 · 합니다체가 섞임 — 센터 이야기 갈래만
  | 'story_formal' // 센터 이야기인데 합니다체만 이어짐(경고)
  | 'ending_repeat'; // 같은 말끝이 세 문장 잇달아(경고) — 갈래를 준 검사만

export type ToneLevel = 'block' | 'warn';
export type ToneField = 'title' | 'summary' | 'body';
/** 누가 쓴 글인가. 'ai' 만 해요체 · 금지 부탁 어미를 걸림으로 본다 */
export type ToneSource = 'ai' | 'human' | 'site';
/** 글 갈래(docs/19 0절). notice = 공지 · 입시정보(부드러운 합니다체), story = 센터 이야기(해요체) */
export type ToneGenre = 'notice' | 'story';

/** 화면에 보일 규칙 이름 */
export const TONE_RULE_LABEL: Readonly<Record<ToneRule, string>> = {
  haeyo: '해요체',
  request_ending: '부탁 어미',
  request_formal: '딱딱한 부탁',
  address: '호칭',
  principal_direct: '원장 문구',
  sentence_long: '긴 문장',
  center_start: '센터 이름으로 시작',
  center_spacing: '센터 이름 띄어쓰기',
  title_end: '제목 끝말',
  title_long: '긴 제목',
  summary_long: '긴 요약',
  summary_multi: '요약 문장 수',
  summary_repeat: '요약 되풀이',
  summary_request: '요약 속 부탁',
  box_pointer: '표 · 일정 상자 가리킴',
  stock_phrase: '상투 문구',
  closing_repeat: '끝 문장 되풀이',
  empty_words: '빈 수식어',
  literary: '딱딱한 연결어',
  past_hayeo: '~하였습니다',
  exclamation: '느낌표',
  banmal: '반말 · 명령투',
  mixed_ending: '말끝 섞임',
  story_formal: '딱딱한 이야기 말투',
  ending_repeat: '같은 말끝 되풀이',
};

/** AI 문장(source 'ai')이면 걸림이 되는 규칙. 나머지는 늘 경고 */
export const BLOCK_RULES_FOR_AI: readonly ToneRule[] = ['haeyo', 'request_ending', 'banmal', 'mixed_ending'];

export interface ToneContext {
  /** 기본 'human'. AI 문장이면 'ai' */
  source?: ToneSource;
  /**
   * 글 갈래. 'story' 면 해요체를 통과시키고 두 말끝 섞임(mixed_ending) · 합니다체만 이어짐(story_formal 경고)을 본다.
   * 갈래를 주면(notice · story) 반말 · 명령투(banmal) · 같은 말끝 되풀이(ending_repeat 경고)도 본다. 주지 않으면 tone-v3 와 같다.
   */
  genre?: ToneGenre;
  /** 센터 이름(송도센터 등). 주면 이 이름만 센터로 본다(띄어 쓴 "송도 센터"도). 없으면 "○○센터" · "○○ 센터" 모양으로 본다 */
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
  haeyo: '공지 · 입시정보는 부드러운 합니다체로 씁니다(~합니다 · ~해 주시면 좋습니다). 해요체(~해요 · ~예요 · ~네요 · ~죠 · ~세요)는 센터 이야기에만 씁니다. 부탁은 "~해 주세요"로 씁니다.',
  request_ending: '부탁은 "~해 주세요"(또는 "~해 주시면 좋습니다")로 씁니다. "~해 주시기(길) 바랍니다 · ~하시기 바랍니다 · ~부탁합니다 · ~부탁드립니다"는 쓰지 않습니다. 양해 · 협조를 구할 때만 "양해 부탁드립니다"를 씁니다.',
  request_formal: '"~해 주십시오"는 딱딱한 문어체입니다. 부탁은 "~해 주세요"로 씁니다.',
  address: '호칭은 "학생" · "학부모님"(꼭 필요할 때만)을 씁니다. 아이 · 여러분 · 부모님 · 저희 센터 같은 말은 쓰지 않습니다.',
  principal_direct: '"원장이 직접 ~" 꼴은 쓰지 않습니다(삭제된 문구와 같은 꼴). 원장은 입력에 있는 사실만 담백하게 씁니다.',
  sentence_long: `문장이 깁니다. 360px 화면에서 읽기 쉽게 한 문장에 한 가지만 담아 나누세요(띄어쓰기 빼고 ${SENTENCE.warnNoSpace}자 안 권장).`,
  center_start: '센터 이름으로 시작하지 않습니다. 탭 제목 · 글 머리에 센터가 이미 보입니다. 무엇이 새로운지로 시작하세요.',
  center_spacing: '센터 이름은 붙여 씁니다(송도센터).',
  title_end: `제목을 "${TITLE.forbidEnd.join(' · ')}"으로 끝내지 않습니다. 분류 표시가 글 종류를 이미 보여 줍니다. [무엇] + [가장 또렷한 특징 하나]로 쓰세요.`,
  title_long: `제목은 ${TITLE.recommend}자 안을 권합니다(360px 화면에서 두 줄 안).`,
  summary_long: `요약은 ${SUMMARY.recommend}자 안을 권합니다.`,
  summary_multi: `요약은 ${SUMMARY.sentences}문장으로 씁니다. 목록 카드와 검색 설명에 쓰입니다.`,
  summary_repeat: '요약이 본문 첫 문장을 되풀이합니다. 요약은 "누구에게 무엇이 좋은가", 첫 문장은 "무엇이 일어나는가"로 나누세요.',
  summary_request: '요약에는 확인 · 참고 · 신청 같은 부탁을 넣지 않습니다. 목록 카드와 검색 설명에 쓰이는 한 문장입니다.',
  box_pointer: '표 · 일정 상자를 가리키는 문장은 본문에 넣지 않습니다. 표 위 안내 한 줄은 글 틀이 그립니다.',
  stock_phrase: '어느 글에나 붙는 상투 문구입니다. 다음 행동 · 대상 · 준비물 · 장면 가운데 하나로 끝맺으세요.',
  closing_repeat: '같은 센터의 최근 글과 끝 문장이 같습니다. 다른 꼴로 끝맺으세요.',
  empty_words: '꾸미는 말이 여럿입니다. 형용사 대신 학생이 하는 동작 · 수업 순서 · 결과물로 쓰세요.',
  literary: '딱딱한 연결어입니다. 쉬운 말로 바꾸세요.',
  past_hayeo: '"~하였습니다"는 "~했습니다"로 씁니다.',
  exclamation: '느낌표는 쓰지 않습니다.',
  banmal: '반말 · 명령투(~했다 · ~한다 · ~해라 · ~하시오 · ~할 것)로 끝내지 않습니다. 공지는 "~합니다", 센터 이야기는 "~해요"로 끝냅니다.',
  mixed_ending: '한 글 안에서 해요체(~했어요)와 합니다체(~했습니다)를 섞지 않습니다. 센터 이야기는 해요체 하나로 씁니다.',
  story_formal: '센터 이야기는 다정한 해요체(~했어요 · ~예요)로 씁니다. 합니다체만 이어지면 딱딱하게 읽힙니다.',
  ending_repeat: '같은 말끝이 세 문장 잇달아 나옵니다. 까닭을 잇거나(~해서 · ~하니) 말끝을 바꿔 리듬을 주세요.',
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

/**
 * 정규식 \s 와 같은 글자(UTF-16 한 칸)인가: 탭 · 줄바꿈 · CR 등(U+0009~000D) · 띄어쓰기 · U+00A0 · U+1680 · U+2000~200A ·
 * U+2028 · U+2029 · U+202F · U+205F · U+3000 · U+FEFF. 다른 제어 문자(U+0000~0008 등)는 \s 가 아니다 — 시험이 BMP 전부를 /\s/ 와 견준다
 */
const isSpaceUnit = (c: number): boolean =>
  c === 0x20 ||
  (c >= 0x09 && c <= 0x0d) ||
  (c >= 0xa0 &&
    (c === 0xa0 || c === 0x1680 || (c >= 0x2000 && c <= 0x200a) || c === 0x2028 || c === 0x2029 || c === 0x202f || c === 0x205f || c === 0x3000 || c === 0xfeff));

/**
 * 두 글자 묶음(띄어쓰기 뺌). [...s.replace(/\s/g, '')] 로 나눈 글자(코드 포인트)를 이은 것과 같다 — 중간 글자 · 배열을 만들지 않고 한 번 훑는다.
 * 띄어쓰기를 뺀 뒤 붙는 짝 잃은 서로게이트(높은 · 띄어쓰기 · 낮은)도 지운 뒤처럼 한 글자로 본다
 */
function bigrams(s: string): Set<string> {
  const g = new Set<string>();
  let prev = '';
  for (let i = 0; i < s.length; i += 1) {
    const c = s.charCodeAt(i);
    if (isSpaceUnit(c)) continue;
    let ch = s[i];
    if (c >= 0xd800 && c <= 0xdbff) {
      let j = i + 1;
      while (j < s.length && isSpaceUnit(s.charCodeAt(j))) j += 1;
      if (j < s.length && (s.charCodeAt(j) & 0xfc00) === 0xdc00) {
        ch += s[j];
        i = j;
      }
    }
    if (prev) g.add(prev + ch);
    prev = ch;
  }
  return g;
}

function jaccard(A: Set<string>, B: Set<string>): number {
  if (A.size === 0 && B.size === 0) return 0;
  const [small, big] = A.size <= B.size ? [A, B] : [B, A];
  let inter = 0;
  for (const x of small) if (big.has(x)) inter += 1;
  return inter / (A.size + B.size - inter);
}

/** 두 글자 묶음(띄어쓰기 뺌) 겹침 Jaccard. 0~1 */
export function bigramSimilarity(a: string, b: string): number {
  return jaccard(bigrams(a), bigrams(b));
}

/** 끝 문장 비교용: 띄어쓰기 · 문장 부호 뺌 */
const closingKey = (s: string) => stripToneHidden(s).replace(/[\s.?!。,·"'“”‘’]/gu, '');

const cut80 = (s: string) => (s.length <= 80 ? s : `${s.slice(0, 80)}…`);

/** 문장 끝 부호 · 닫는 따옴표 · 괄호를 뗀다(뒤에서 한 글자씩 — 정규식 "[…]+$" 는 가운데 긴 공백에서 느려진다) */
const stripEnd = (s: string) => {
  let e = s.length;
  while (e > 0 && /[\s.?!。…"'”’)\]」』]/u.test(s[e - 1])) e -= 1;
  return s.slice(0, e);
};

/** 정규식에 넣을 글자 */
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// ── 해요체(어미 꼴) ──
const WORD_RE = /[가-힣]+/gu;
/** 낱말 뒤가 글 끝 · 문장 부호 · 쉼표 · 괄호 · 따옴표 · 줄바꿈(띄어쓰기 건너뜀)인가. 물결표(화요~토요)는 넣지 않는다 */
const CLAUSE_END_AT = /[ \t]{0,8}(?:$|[.?!,…;:)(\]」』"'”’\n。，、？！])/uy;
/** 낱말 뒤가 물음표인가(닫는 따옴표 · 괄호 하나 건너뜀) */
const QUESTION_AT = /[ \t]{0,8}["'”’)\]」』]?[ \t]{0,8}[?？]/uy;
const HANGUL_BASE = 0xac00;
const VOWEL_BASE = 0x314f; // ㅏ(한글 호환 자모) — 중성 번호와 같은 순서

const atSticky = (re: RegExp, s: string, i: number) => {
  re.lastIndex = i;
  return re.test(s);
};

// HAEYO_FORM 에서 한 번 만들어 두는 찾기표(HAEYO_FORM 자체는 그대로 — "문서 = 코드" 시험이 본다)
const HAEYO_BEFORE_SET: ReadonlySet<string> = new Set<string>([...HAEYO_FORM.before, ...HAEYO_FORM.contractSyllables]);
const HAEYO_QUESTION_ONLY_SET: ReadonlySet<string> = new Set<string>(HAEYO_FORM.questionOnly);
/** 줄어든 꼴 모음의 중성 번호(ㅏ=0 …)를 비트로 */
const HAEYO_CONTRACT_VOWEL_MASK = HAEYO_FORM.contractVowels.reduce((mask, v) => mask | (1 << (v.charCodeAt(0) - VOWEL_BASE)), 0);

/** 낱말이 해요체 어미로 끝나는가. after = 낱말 바로 뒤 자리 */
function haeyoAt(word: string, s: string, after: number): boolean {
  if (word.length < 2) return false;
  const last = word[word.length - 1];
  if (last === '죠') return atSticky(CLAUSE_END_AT, s, after);
  if (last !== '요') return false;
  if (word.endsWith('주세요')) return false; // 허용: 부탁 "~해 주세요 · 연락주세요"
  const p = word[word.length - 2];
  let form = HAEYO_BEFORE_SET.has(p);
  const code = p.charCodeAt(0) - HANGUL_BASE;
  if (!form && code >= 0 && code < 11172 && code % 28 === 0) {
    form = (HAEYO_CONTRACT_VOWEL_MASK & (1 << (Math.floor(code / 28) % 21))) !== 0;
  }
  if (!form) return false;
  if (HAEYO_QUESTION_ONLY_SET.has(p)) return atSticky(QUESTION_AT, s, after);
  return atSticky(CLAUSE_END_AT, s, after);
}

// ── 문장 끝(갈래 검사 — genre 를 준 검사만) ──
/** 문장 끝 꼴. request = "~주세요", other = 명사 · 숫자 · 영문 등으로 끝남 */
type EndKind = 'haeyo' | 'formal' | 'request' | 'banmal' | 'other';
const END_TRAIL = new Set([' ', '\t', '\n', '.', '?', '!', '…', '。', '？', '！', '"', "'", '”', '’', ')', ']', '」', '』', '~']);
const isHangul = (c: string) => c >= '가' && c <= '힣';
/** 받침이 ㄹ 인 글자(할 · 볼 · 갈)인가 */
const rieulFinal = (c: string) => {
  const code = c.charCodeAt(0) - HANGUL_BASE;
  return code >= 0 && code < 11172 && code % 28 === 8;
};
/** 반말 · 명령투 끝 낱말: ~다("~니다" 빼고) · ~하라 · ~거라 · ~으라 · ~시오. "~해라 · ~챙겨라 · ~봐라"는 commandRa 가 본다 */
const BANMAL_WORD_RE = /(?:[^니]다|[하거으]라|시오)$/u;
/** "라" 앞 글자가 받침 없는 ㅏ · ㅐ · ㅓ · ㅕ · ㅘ · ㅙ · ㅝ 이면 명령(해라 · 먹어라 · 챙겨라 · 봐라). 카메라 · 오페라(ㅔ)는 아니다 */
const COMMAND_RA_VOWELS = new Set([0, 1, 4, 6, 9, 10, 14]);
const commandRa = (w: string) => {
  if (w.length < 2 || !w.endsWith('라')) return false;
  const code = w.charCodeAt(w.length - 2) - HANGUL_BASE;
  return code >= 0 && code < 11172 && code % 28 === 0 && COMMAND_RA_VOWELS.has(Math.floor(code / 28) % 21);
};
/** 받침이 ㅆ 인 글자(했 · 있 · 었 · 였)인가 */
const ssangFinal = (c: string) => {
  const code = c.charCodeAt(0) - HANGUL_BASE;
  return code >= 0 && code < 11172 && code % 28 === 20;
};
/** "~다"로 끝나는 명사(반말 아님): 낱말이 이 말이거나 이 말로 끝난다("바다 · 앞바다 · 판다") */
const NOUN_DA = ['바다', '판다', '소다', '사이다', '레이다', '람다'];
/** "~해"로 끝나는 명사(반말 아님) */
const NOUN_HAE: ReadonlySet<string> = new Set(['해', '올해', '새해', '지난해', '그해', '첫해', '매해', '이해', '오해', '피해', '방해', '손해', '견해', '재해', '수해', '침해', '저해', '동해', '서해', '남해']);
/** 권유 "~자"(하자 · 보자 · 다니자 · 챙기자): 앞이 이 동사 줄기. "의자 · 숫자 · 상자 · 기자"는 아니다 */
const PROPOSE_JA_RE = /(?:하|보|가|다니|풀|읽|먹|쓰|찾|놀|듣|켜|지키|두|챙기|나누|씻|걷|뛰|만들|모이|살피|외우|익히|쉬|기다리)자$/u;
/**
 * 반말 · 명령투 끝 낱말인가: ~했다 · ~한다(명사 "바다 · 판다"는 빼고) · ~하라 · ~해라 · ~하시오 · ~해("올해 · 이해"는 빼고)
 * · ~했어 · ~했지 · ~했네(ㅆ 받침 + 어 · 지 · 네) · ~거든 · ~하자 · ~다니자
 */
const banmalWord = (w: string) => {
  if (w.length < 2) return false;
  if (BANMAL_WORD_RE.test(w)) return !NOUN_DA.some((n) => w.endsWith(n));
  if (commandRa(w)) return true;
  const last = w[w.length - 1];
  if (last === '해') return !NOUN_HAE.has(w);
  if ((last === '어' || last === '지' || last === '네') && ssangFinal(w[w.length - 2])) return true;
  return w.endsWith('거든') || PROPOSE_JA_RE.test(w);
};

/**
 * 문장 끝 낱말과 꼴. 뒤에서부터 훑어(정규식 $ 없이) 긴 문장에서도 글 길이에 비례한다.
 * key: 같은 말끝 되풀이(ending_repeat)를 견줄 끝 글자(합니다체 세 글자 "했습니다"→"습니다" 가 아니라 "합니다 · 습니다" 앞 한 글자까지, 해요체 두 글자).
 */
function sentenceEnd(s: string): { kind: EndKind; word: string; key: string; at: number } {
  let e = s.length;
  while (e > 0 && END_TRAIL.has(s[e - 1])) e -= 1;
  let b = e;
  while (b > 0 && isHangul(s[b - 1])) b -= 1;
  const word = s.slice(b, e);
  if (word.length === 0) return { kind: 'other', word: '', key: '', at: e };
  if (word.endsWith('주세요')) return { kind: 'request', word, key: '', at: b };
  if (word.endsWith('니다') || word.endsWith('니까')) return { kind: 'formal', word, key: word.slice(-4), at: b };
  if (haeyoAt(word, s, e)) return { kind: 'haeyo', word, key: word.slice(-3), at: b };
  if (banmalWord(word)) return { kind: 'banmal', word, key: '', at: b };
  if (word === '것') {
    // "~할 것." — 앞 낱말이 ㄹ 받침으로 끝나면 명령투
    let p = b;
    while (p > 0 && (s[p - 1] === ' ' || s[p - 1] === '\t')) p -= 1;
    if (p > 0 && p < b && rieulFinal(s[p - 1])) return { kind: 'banmal', word: `${s.slice(Math.max(0, p - 4), p).trim().split(/\s/u).pop() ?? ''} 것`, key: '', at: b };
  }
  return { kind: 'other', word, key: '', at: b };
}

// ── 따옴표 안(학생이 한 말을 옮긴 것) ──
const QUOTE_PAIRS: Readonly<Record<string, string>> = { '"': '"', "'": "'", '“': '”', '‘': '’', '「': '」', '『': '』', '«': '»' };

/**
 * 인용으로 볼 따옴표 구간 [여는 자리, 닫는 자리]. 닫힌 뒤 같은 문장에서 한글이 이어져야(…"라고 · …'는) 인용으로 본다 —
 * 문장 전체를 따옴표로 감싸 걸림을 피하는 것은 인용이 아니다. 닫히지 않은 따옴표도 인용이 아니다.
 */
function quoteRanges(s: string): [number, number][] {
  const out: [number, number][] = [];
  let open = -1;
  let closer = '';
  for (let i = 0; i < s.length; i += 1) {
    const c = s[i];
    if (open < 0) {
      if (QUOTE_PAIRS[c]) {
        open = i;
        closer = QUOTE_PAIRS[c];
      }
    } else if (c === closer) {
      let j = i + 1;
      while (j < s.length && (s[j] === ' ' || s[j] === '\t')) j += 1;
      if (j < s.length && /[가-힣]/u.test(s[j])) out.push([open, i]);
      open = -1;
    }
  }
  return out;
}

const inRanges = (ranges: readonly [number, number][], i: number) => {
  let lo = 0;
  let hi = ranges.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (i < ranges[mid][0]) hi = mid - 1;
    else if (i > ranges[mid][1]) lo = mid + 1;
    else return true;
  }
  return false;
};

// ── 부탁 어미 ──
// 금지(AI 문장이면 걸림). 낱말 첫머리에서 길이를 묶어 찾는다
const REQUEST_RES: readonly RegExp[] = [
  /(?<![가-힣])[가-힣]{0,12}?시(?:기를?|길)\s{0,3}바(?:랍니다|라며|라요|래요|랍니까)/gu,
  /부탁\s{0,3}(?:드립니다|드려요|합니다|해요|드리겠습니다|드리며|드릴게요|드릴께요)/gu,
];
/**
 * 허용하는 "부탁드립니다 · 부탁드려요"(닫힌 꼴, docs/19 0-5): 부탁 앞 글자가
 *   (문장 첫머리 | ENDINGS.allowRequestAfterWord 낱말 · allowRequestAfterJosa 로 끝나는 낱말 + 띄어쓰기) + 양해 · 협조(+ 를 · 을) 뿐이고,
 *   그 앞에 홍보 낱말(ENDINGS.allowRequestPromo)이 없다.
 * "많은 관심과 협조 · 참여와 협조 · 신청과 양해 · 관심 및 협조 · 참여, 협조 · 많은 양해 · 적극적인 협조"는 꼴 밖이라 막는다.
 */
const ALLOW_REQUEST_FORM = new RegExp(
  `^[\\s"'“‘(\\[]*(?:[^,，]*?(?:(?<![가-힣])(?:${ENDINGS.allowRequestAfterWord.join('|')})|[가-힣](?:${ENDINGS.allowRequestAfterJosa.join('|')}))\\s{1,3})?(?:${ENDINGS.allowRequest.join('|')})(?:를|을)?\\s{0,3}$`,
  'u',
);
const ALLOW_REQUEST_PROMO = new RegExp(`(?:${ENDINGS.allowRequestPromo.join('|')})`, 'u');
const allowedRequest = (s: string, at: number, match: string) => {
  if (!/^부탁\s{0,3}드(?:립니다|려요)$/u.test(match)) return false;
  const before = s.slice(0, at);
  return ALLOW_REQUEST_FORM.test(before) && !ALLOW_REQUEST_PROMO.test(before);
};
// 문어체 "~해 주십시오 · ~하십시오"(경고)
const REQUEST_FORMAL_RE = /(?<![가-힣])(?:[가-힣]{0,11}[해어아여]\s)?[가-힣]{0,12}?십시오/gu;

// ── 호칭: 낱말 첫머리 + 조사 셋까지(에서는 · 께서는 · 에게는 · 만의 …) + 낱말 끝. "아이로봇 · 아이디어"는 뒤가 한글로 이어져 통과 ──
const PARTICLE_UNIT = '에게서|에게|께서|한테|에서|으로|처럼|하고|보다|까지|부터|마다|이랑|이|가|은|는|을|를|의|에|께|와|과|도|만|로|랑|들|서';
const COPULA = '입니다|이며|이고|이라|이다|인';
const ADDRESS_RE = new RegExp(
  `(?<![가-힣])(?:${[...ADDRESS.forbid]
    .sort((a, b) => b.length - a.length)
    .map((word) => word.split(' ').map(esc).join('\\s{0,3}'))
    .join('|')})(?:${PARTICLE_UNIT}){0,3}(?:${COPULA})?(?![가-힣])`,
  'gu',
);
// "원장(님)이 · 은 · 는 · 도 · 께서 (낱말 셋까지) 직접" — 원장이 주어일 때만. 사이 낱말이 다른 주어(…이 · …가 · …께서)면 아니다
const PRINCIPAL_DIRECT_RE =
  /(?<![가-힣])원장(?:님)?(?:께서도|께서는|께서|이|은|는|도)(?:\s{1,2}(?![가-힣]{0,5}(?:이|가|께서)(?![가-힣]))[가-힣]{1,6}){0,3}?\s{0,2}직접/gu;
// 표 가리킴: 가리키는 말(아래 · 위 · 다음 · 하단 · 상단 …)이 표 · 일정 상자 바로 앞(사이에 다른 낱말 없음).
// 사이트 상자 이름 "반 목록 표"만 이름째 허용("아래 반 목록 표"). "다음 시간에는 표에 · 아래 그림과 표를"은 통과
const BOX_RE = new RegExp(
  `(?<![가-힣])(?:아래쪽|아래|위쪽|위|다음|하단|상단|밑)(?:의|에|에서)?\\s{0,2}(?:(?:반\\s?목록\\s?)?표|일정\\s?상자|안내\\s?상자)(?:${PARTICLE_UNIT}){0,2}(?![가-힣])`,
  'gu',
);
// 요약 속 부탁: 부탁 어미만(주세요 · 주십시오 · 주시기 · 바랍니다 · 부탁). "확인하실 수 있는"은 설명이라 통과
const SUMMARY_REQUEST_RE = /(?<![가-힣])(?:[가-힣]{1,12}\s?)?(?:주(?:세요|십시오|시기를?|시길)|바랍니다|바라며|부탁)/gu;
const PAST_HAYEO_RE = /(?<![가-힣])[가-힣]{0,10}?하였습니(?:다|까)/gu;
const EXCLAIM_RE = /[!！]/gu;
const LEADING_BRACKETS = /^[\s[(【「『〈<［（]{0,8}/u;
/** QUOTE_PAIRS 의 여는 따옴표. 없으면 quoteRanges 는 빈 목록이다 */
const HAS_QUOTE_RE = /["'“‘「『«]/u;

/**
 * 문장 규칙 사전 거름(한 필드에 한 번). 꺼진 규칙은 그 필드의 어느 문장에서도 찾을 수 없어서 건너뛴다 — 결과 · 순서는 그대로다.
 * 문장은 splitSentences 가 띄어쓰기 · 줄바꿈 자리에서 자른 필드 글자의 한 토막이고 앞뒤 글자는 공백(또는 글 끝)이다.
 * 거르는 정규식은 ^ · $ 를 쓰지 않고 앞뒤 확인이 모두 한글 · 정해진 낱말(장 · 들 · 하 · 되 …)이라, 문장에서 찾으면 필드 전체에서도 반드시 찾는다.
 * 필드에서만 찾고 문장에서는 못 찾는 경우(줄바꿈을 걸친 찾음)는 규칙을 켜 둘 뿐이라 결과에 영향이 없다.
 */
interface FieldGates {
  /** 여는 따옴표가 있다(없으면 인용 구간 계산을 하지 않는다) */
  hasQuote: boolean;
  /** "요" · "죠"가 있다(없으면 해요체 낱말 훑기를 하지 않는다) */
  haeyo: boolean;
  exclaim: boolean;
  /** 아래는 문장이 둘 이상일 때만 거른다(하나면 필드 전체 훑기가 곧 문장 훑기라 두 번 훑게 된다) */
  request: readonly boolean[];
  requestFormal: boolean;
  address: boolean;
  principal: boolean;
  stock: readonly boolean[];
  literary: readonly boolean[];
  pastHayeo: boolean;
  box: boolean;
}

function fieldGates(text: string, multi: boolean): FieldGates {
  const has = (re: RegExp) => !multi || testWhole(re, text);
  return {
    hasQuote: HAS_QUOTE_RE.test(text),
    haeyo: text.includes('요') || text.includes('죠'),
    exclaim: text.includes('!') || text.includes('！'),
    request: REQUEST_RES.map(has),
    requestFormal: has(REQUEST_FORMAL_RE),
    address: has(ADDRESS_RE),
    principal: has(PRINCIPAL_DIRECT_RE),
    stock: STOCK_PHRASES.map((p) => has(p.re)),
    literary: LITERARY.map((l) => has(l.re)),
    pastHayeo: has(PAST_HAYEO_RE),
    box: has(BOX_RE),
  };
}

/**
 * 말투 검사. 제목 · 요약 · 본문을 본다. 걸림(block)이 없으면 passed.
 * hits 순서: 제목 → 요약 → 본문(문장 순), 글 전체에 대한 것(빈 수식어)은 끝에.
 */
export function toneCheck(draft: ToneDraft, ctx: ToneContext = {}): ToneResult {
  const source: ToneSource = ctx.source ?? 'human';
  const genre: ToneGenre | null = ctx.genre === 'notice' || ctx.genre === 'story' ? ctx.genre : null;
  const hits: ToneHit[] = [];
  /** quoted: 따옴표 안 인용이면 걸림 규칙도 경고 */
  const add = (rule: ToneRule, field: ToneField, sentence: string, match: string, why = WHY[rule], quoted = false) =>
    hits.push({
      rule,
      level: source === 'ai' && BLOCK_RULES_FOR_AI.includes(rule) && !quoted ? 'block' : 'warn',
      field,
      sentence: cut80(sentence),
      match,
      why: quoted ? `${why} (따옴표 안 인용이라 경고로 둡니다. 옮긴 말이 맞는지 사람이 봅니다.)` : why,
    });

  const text = (f: ToneField) => (typeof draft?.[f] === 'string' ? stripToneHidden(draft[f] as string).trim() : '');
  const title = text('title');
  const summary = text('summary');
  const body = text('body');

  // 센터 이름: 목록이 있으면 그 이름(띄어 쓴 꼴 포함), 없으면 "○○센터 · ○○ 센터"(띄어쓰기 세 칸까지) 모양. 뒤에 "장 · 들"이 붙으면 센터 이름이 아님(센터장)
  const names = (ctx.centerNames ?? []).map((n) => stripToneHidden(String(n ?? '')).trim()).filter(Boolean);
  const nameSources = names.map((n) => (n.endsWith('센터') && n.length > 2 ? `${esc(n.slice(0, -2))}\\s{0,3}센터` : esc(n)));
  const startRe = new RegExp(`^(?:${nameSources.length ? nameSources.join('|') : '[가-힣]{1,8}\\s{0,3}센터'})(?!장|들)`, 'u');
  const spacedRes = names
    .filter((n) => n.endsWith('센터') && n.length > 2)
    .map((n) => new RegExp(`(?<![가-힣])${esc(n.slice(0, -2))}\\s{1,3}센터(?!장|들)`, 'gu'));
  const startsWithCenter = (s: string): string | null => {
    const lead = LEADING_BRACKETS.exec(s)?.[0] ?? '';
    const m = startRe.exec(s.slice(lead.length));
    return m ? m[0] : null;
  };
  /** gates: 이 필드에서 켜 둘 띄어쓰기 규칙(spacedRes 와 같은 순서). 없으면 모두 */
  const spacing = (field: ToneField, s: string, gates?: readonly boolean[]) => {
    spacedRes.forEach((re, k) => {
      if (!gates || gates[k]) eachMatch(re, s, (m) => add('center_spacing', field, s, m[0]));
    });
  };

  const sentenceRules = (field: ToneField, s: string, g: FieldGates) => {
    let quotes: [number, number][] | null = null;
    const quoted = (i: number) => g.hasQuote && inRanges((quotes ??= quoteRanges(s)), i);
    if (g.haeyo && genre !== 'story') {
      eachMatch(WORD_RE, s, (m) => {
        if (haeyoAt(m[0], s, m.index + m[0].length)) add('haeyo', field, s, m[0], WHY.haeyo, quoted(m.index));
      });
    }
    REQUEST_RES.forEach((re, k) => {
      if (g.request[k]) eachMatch(re, s, (m) => {
        if (!allowedRequest(s, m.index, m[0])) add('request_ending', field, s, m[0], WHY.request_ending, quoted(m.index));
      });
    });
    if (g.requestFormal) eachMatch(REQUEST_FORMAL_RE, s, (m) => add('request_formal', field, s, m[0]));
    if (g.address) eachMatch(ADDRESS_RE, s, (m) => add('address', field, s, m[0]));
    if (g.principal) eachMatch(PRINCIPAL_DIRECT_RE, s, (m) => add('principal_direct', field, s, m[0]));
    STOCK_PHRASES.forEach((p, k) => {
      if (g.stock[k]) eachMatch(p.re, s, (m) => add('stock_phrase', field, s, m[0]));
    });
    LITERARY.forEach((l, k) => {
      if (g.literary[k]) eachMatch(l.re, s, (m) => add('literary', field, s, m[0], `${WHY.literary} "${l.word}" → ${l.use}`));
    });
    if (g.pastHayeo) eachMatch(PAST_HAYEO_RE, s, (m) => add('past_hayeo', field, s, m[0]));
    if (g.exclaim) eachMatch(EXCLAIM_RE, s, (m) => add('exclamation', field, s, m[0]));
    if (field !== 'title' && g.box) eachMatch(BOX_RE, s, (m) => add('box_pointer', field, s, m[0]));
    // 띄어쓰기 뺀 글자 수 ≤ 글자(UTF-16) 수이므로, 45자 이하 문장은 세지 않아도 경고가 없다
    if (field === 'body' && s.length > SENTENCE.warnNoSpace) {
      const n = noSpaceLength(s);
      if (n > SENTENCE.maxNoSpace) add('sentence_long', field, s, `${n}자`, `${WHY.sentence_long} 이 문장은 ${SENTENCE.maxNoSpace}자를 넘습니다.`);
      else if (n > SENTENCE.warnNoSpace) add('sentence_long', field, s, `${n}자`);
    }
  };

  // 제목
  if (title) {
    const c = startsWithCenter(title);
    if (c) add('center_start', 'title', title, c);
    spacing('title', title);
    const t = stripEnd(title);
    const endWord = TITLE.forbidEnd.find((e) => t.endsWith(e));
    if (endWord) add('title_end', 'title', title, endWord);
    const len = [...title].length;
    if (len > TITLE.recommend) add('title_long', 'title', title, `${len}자`);
    sentenceRules('title', title, fieldGates(title, false));
  }

  // 요약
  const summarySentences = splitSentences(summary);
  if (summary) {
    const c = startsWithCenter(summarySentences[0]);
    if (c) add('center_start', 'summary', summarySentences[0], c);
    spacing('summary', summary);
    const len = [...summary].length;
    if (len > SUMMARY.recommend) add('summary_long', 'summary', summary, `${len}자`);
    if (summarySentences.length > SUMMARY.sentences) add('summary_multi', 'summary', summary, `${summarySentences.length}문장`);
    eachMatch(SUMMARY_REQUEST_RE, summary, (m) => add('summary_request', 'summary', summary, m[0]));
    const gates = fieldGates(summary, summarySentences.length > 1);
    for (const s of summarySentences) sentenceRules('summary', s, gates);
  }

  // 본문
  const bodySentences = splitSentences(body);
  if (bodySentences.length) {
    const first = bodySentences[0];
    const c = startsWithCenter(first);
    if (c) add('center_start', 'body', first, c);
    const firstGrams = bigrams(first); // 한 번만 구한다(요약 문장이 수천 개여도 글 길이에 비례)
    // 첫 문장의 묶음이 없으면 겹침은 늘 0 이라 견주지 않는다
    if (firstGrams.size > 0) {
      for (const s of summarySentences) {
        const sim = jaccard(bigrams(s), firstGrams);
        if (sim >= SUMMARY.maxSimilarityToFirst) add('summary_repeat', 'summary', s, `겹침 ${sim.toFixed(2)}`);
      }
    }
    const multi = bodySentences.length > 1;
    const gates = fieldGates(body, multi);
    const spacingGates = spacedRes.map((re) => !multi || testWhole(re, body));
    for (const s of bodySentences) {
      spacing('body', s, spacingGates);
      sentenceRules('body', s, gates);
    }
    const last = bodySentences[bodySentences.length - 1];
    const key = closingKey(last);
    if (key && (ctx.recentClosings ?? []).some((r) => closingKey(String(r ?? '')) === key)) add('closing_repeat', 'body', last, last);
  }

  // 갈래 검사(genre 를 준 검사만): 반말 · 명령투 · 두 말끝 섞임 · 합니다체만 이어진 이야기 · 같은 말끝 되풀이. 제목은 명사구라 보지 않는다
  if (genre) {
    const ends: { field: ToneField; s: string; end: ReturnType<typeof sentenceEnd> }[] = [];
    for (const [field, list] of [['summary', summarySentences], ['body', bodySentences]] as const) {
      for (const s of list) {
        const end = sentenceEnd(s);
        // 끝 낱말이 따옴표 안(옮긴 말)이면 세지 않는다
        if (end.kind !== 'other' && HAS_QUOTE_RE.test(s) && inRanges(quoteRanges(s), end.at)) continue;
        ends.push({ field, s, end });
      }
    }
    for (const x of ends) if (x.end.kind === 'banmal') add('banmal', x.field, x.s, x.end.word);
    const haeyoEnds = ends.filter((x) => x.end.kind === 'haeyo');
    const formalEnds = ends.filter((x) => x.end.kind === 'formal');
    if (genre === 'story') {
      if (haeyoEnds.length && formalEnds.length) {
        // 적은 쪽을 짚는다(같으면 합니다체 쪽)
        const odd = haeyoEnds.length > formalEnds.length ? formalEnds : formalEnds.length > haeyoEnds.length ? haeyoEnds : formalEnds;
        for (const x of odd) add('mixed_ending', x.field, x.s, x.end.word);
      } else if (formalEnds.length >= STORY_FORMAL_WARN) {
        add('story_formal', formalEnds[0].field, formalEnds[0].s, `합니다체 ${formalEnds.length}문장`);
      }
    }
    // 같은 말끝 되풀이: 본문에서 잇단 세 문장의 끝 낱말 끝 글자가 같으면 셋째 문장에 경고 하나(넷째부터는 다시 셈)
    let run = 0;
    let prev = '';
    for (const x of ends) {
      if (x.field !== 'body') continue;
      const k = x.end.kind === 'haeyo' || x.end.kind === 'formal' ? x.end.key : '';
      run = k && k === prev ? run + 1 : 1;
      prev = k;
      if (k && run === ENDING_REPEAT_RUN) {
        add('ending_repeat', 'body', x.s, x.end.key);
        run = 0;
        prev = '';
      }
    }
  }

  // 빈 수식어(글 전체)
  const all = [title, summary, body].join('\n');
  const found = EMPTY_WORDS.filter((e) => e.re.test(all)).map((e) => e.word);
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

interface Instant {
  ms: number;
  /** 시각 칸이 있었는지(날짜만 받은 값이면 false) */
  hasTime: boolean;
}

/**
 * 받는 꼴(이 밖의 글자는 빈 글자 — Date.parse 로 넘기지 않는다. 실행하는 컴퓨터 시간대 · 엔진마다 달라지기 때문)
 *   2027-05-15 · 2027-05-15T10:30 · 2027-05-15 10:30:00 · …:00.123 · 끝에 Z · +09:00 · +0900 · +00
 * 시간대 표시가 없으면 한국 시각으로 읽는다. 달력에 없는 날(2026-02-29 · 04-31)과 범위 밖 시각은 빈 글자.
 */
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,9}))?)?\s{0,3}(Z|[+-]\d{2}(?::?\d{2})?)?)?$/u;

function parseInstant(v: unknown): Instant | null {
  if (v instanceof Date) return Number.isFinite(v.getTime()) ? { ms: v.getTime(), hasTime: true } : null;
  if (typeof v === 'number') return Number.isFinite(v) ? { ms: v, hasTime: true } : null;
  if (typeof v !== 'string') return null;
  const m = DATE_RE.exec(v.trim());
  if (!m) return null;
  const [, ys, mos, ds, hs, mis, ss, frac, off] = m;
  const y = Number(ys);
  const mo = Number(mos);
  const d = Number(ds);
  if (mo < 1 || mo > 12 || d < 1) return null;
  const leap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0; // 0~99년도도 그대로 계산(Date.UTC 는 1900년대로 바꾼다)
  const daysInMonth = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][mo - 1];
  if (d > daysInMonth) return null;
  const hasTime = hs !== undefined;
  const h = hasTime ? Number(hs) : 0;
  const mi = hasTime ? Number(mis) : 0;
  const s = ss ? Number(ss) : 0;
  if (h > 23 || mi > 59 || s > 59) return null;
  const msPart = frac ? Number(frac.slice(0, 3).padEnd(3, '0')) : 0;
  let offsetMs = KST_MS;
  if (off === 'Z') offsetMs = 0;
  else if (off) {
    const sign = off[0] === '-' ? -1 : 1;
    const digits = off.slice(1).replace(':', '');
    const oh = Number(digits.slice(0, 2));
    const om = digits.length > 2 ? Number(digits.slice(2, 4)) : 0;
    if (oh > 14 || om > 59) return null;
    offsetMs = sign * (oh * 60 + om) * 60 * 1000;
  }
  const utc = new Date(0);
  utc.setUTCFullYear(y, mo - 1, d); // 0~99년도 그대로(Date.UTC 는 1900년대로 바꾼다)
  utc.setUTCHours(h, mi, s, msPart);
  return { ms: utc.getTime() - offsetMs, hasTime };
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

export interface KoDateOptions {
  /** 끝 시각. 같은 날이면 "10:30–12:00", 다른 날이면 "10:30 – 5월 16일(일) 12:00". 시작과 같거나 앞서면 시작만 보여 준다 */
  end?: string | number | Date | null;
  /** 시간을 붙일지. 기본: 날짜만 받은 값(2027-05-15)이면 안 붙이고, 아니면 붙인다. 끝이 날짜만이면 끝에는 시각을 붙이지 않는다 */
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
 * 읽을 수 없는 값 · 달력에 없는 날 · 정해진 꼴이 아닌 글자("1" · "2026/05/15")는 빈 글자.
 */
export function formatKoDate(value: string | number | Date, opts: KoDateOptions = {}): string {
  const a = parseInstant(value);
  if (!a) return '';
  const ak = kstParts(a.ms);
  if (opts.style === 'dot') return `${ak.y}.${String(ak.mo).padStart(2, '0')}.${String(ak.d).padStart(2, '0')}`;

  const showTime = opts.time ?? a.hasTime;
  const now = opts.now === undefined ? { ms: Date.now(), hasTime: true } : parseInstant(opts.now);
  const nowYear = now ? kstParts(now.ms).y : ak.y;
  const yearMode = opts.year ?? 'auto';
  const withYear = (k: KstParts, refYear: number) => yearMode === 'always' || (yearMode === 'auto' && k.y !== refYear);
  const day = (k: KstParts, refYear: number) => `${withYear(k, refYear) ? `${k.y}년 ` : ''}${k.mo}월 ${k.d}일(${k.wd})`;

  const start = `${day(ak, nowYear)}${showTime ? ` ${ak.hm}` : ''}`;
  if (opts.end === undefined || opts.end === null) return start;
  const b = parseInstant(opts.end);
  if (!b || b.ms <= a.ms) return start; // 읽을 수 없음 · 같은 시각 · 거꾸로 된 기간 → 시작만
  const bk = kstParts(b.ms);
  const endTime = showTime && b.hasTime;
  const sameDay = ak.y === bk.y && ak.mo === bk.mo && ak.d === bk.d;
  if (sameDay) return endTime && bk.hm !== ak.hm ? `${start}–${bk.hm}` : start;
  // 끝 날짜의 연도는 시작과 다를 때 붙인다('always' 면 늘)
  return `${start} – ${day(bk, ak.y)}${endTime ? ` ${bk.hm}` : ''}`;
}
