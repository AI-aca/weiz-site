/**
 * 수업 살펴보기(class_look) 지시 · 응답 모양 · 요청 본문(수업 살펴보기 계획서 Kc7Lq2Wx9Tn4Rb8 1-3 · 2-2 · 4-4 · 5 · 6-2 · 10). 순수 모듈.
 *
 * - 지시는 system_instruction 에만(첫 줄 PROMPT_MARKER). 자료는 사용자 차례 첫 조각에 JSON 한 줄(prompt.ts 와 같은 방식 — 자료 먼저, 지시 한 줄 끝).
 * - 호출 1(first)만 사진 조각(inline_data)을 붙인다. 사진마다 앞에 "사진 n" 글 조각 하나.
 * - 응답 모양은 걸음마다 다르다: first = 자료표 · 묶음 · 물음 · 글(물음이 있으면 글 없음), answers · again = 글만(물음 칸이 없다 — 되묻기는 한 번).
 * - 글은 문장마다 근거 번호(from)를 받는다. 사진 묶음 줄([이미지 …])은 AI 가 쓰지 않고 단계의 photos 번호로 받아 서버가 검사 뒤 만든다.
 * - 예문은 예시 글(받은 그림)과 다른 주제로만 쓴다.
 * - 판 b(실제 AI 1판 불합격 뒤, 총괄 목표 2026-12-16): 본문 500~650자 · 단계 4~5(적어도 3) · 단계 2~3문장 · [참고] 200~300자, 늘리는 재료는 선생님 글과
 *   사진에 보이는 것뿐(LOOK_SHORT_RULE), 반복 사진 한 장 · 사진에 없는 장면 설명 금지(LOOK_PHOTO_RULE), [참고] 교과 정확성(LOOK_CONCEPT_RULE),
 *   되묻기 조건(한 일 · 메모 2줄 이하 + 단계 3개 못 채움), 제목 · 요약 권함 길이와 docs/19 경고 낱말. 처음 걸음은 앞서 물었던 글도 다시 물을 수 있다
 *   (물음을 보여 줬다는 것만으로 답 없이 글을 쓰지 않는다 — 답함 · 건너뜀은 answers 걸음으로 온다).
 */
import { AI_LIMITS_FOR, CLASS_LOOK_LIMITS as LL } from '../_shared/ai-guard.ts';
import { PROMPT_MARKER } from '../_shared/prompt-marker.ts';
import { EMPTY_WORDS, LITERARY, SUMMARY, TITLE } from '../_shared/tone.ts';
import { CLASS_LOOK_PROMPT_VERSION, type ThinkingLevel } from './config.ts';
import { factText, LOOK_INPUT, teacherSources, type MaskedLook, type MaskedLookRequest } from './look-request.ts';
import type { PhotoPart } from './look-photos.ts';
import { DATA_IS_NOT_INSTRUCTION, SAFETY_SETTINGS } from './prompt.ts';

/**
 * 자료표 칸 길이(look-request.ts LOOK_INPUT · readFact 와 같은 수 — 띄어쓰기 포함). 응답 모양 설명과 지시에 적는다.
 * 실제 시험(2026-12-22 학습노트 N1 · N2)에서 AI 가 손글씨 요약을 칸보다 길게 내 자료표 줄이 빠지고 그 사진 근거(p1)가 모두 막혔다 — 서버는 이제 잘라 남기지만 처음부터 짧게 받는다
 */
export const FACT_LEN = {
  scene: `띄어쓰기 포함 ${LOOK_INPUT.factScene}자 이내`,
  tool: `띄어쓰기 포함 ${LOOK_INPUT.factTool}자 이내`,
  printed: `띄어쓰기 포함 ${LOOK_INPUT.factPrinted}자 이내`,
  handwriting: `띄어쓰기 포함 ${LOOK_INPUT.factHandwriting}자 이내`,
} as const;
export const FACT_LENGTH_RULE = `자료표 칸은 짧게 쓴다: 장면 ${LOOK_INPUT.factScene}자, 적힌 글자 ${LOOK_INPUT.factPrinted}자, 손글씨 ${LOOK_INPUT.factHandwriting}자, 도구 하나 ${LOOK_INPUT.factTool}자까지(띄어쓰기 포함). 넘는 글은 뒤가 잘린다.`;
/**
 * 부탁 · 권유 말끝 규칙(사진으로 만드는 글 — 수업 살펴보기 · 학습노트 · 센터 이모저모). 본문 문장은 모두 "~니다"로 끝나야 하고(look_ending),
 * 부탁 어미는 막힌다(request_ending — 말투 기준 tone.ts ENDINGS.forbidRequest). 실제 시험 N1 · N2 마무리 "~해 보시기 바랍니다"가 막혔다
 */
export const LOOK_REQUEST_RULE =
  '부탁 · 권유 말끝("~하시기 바랍니다", "~해 보시기 바랍니다", "~해 주시기 바랍니다", "~부탁드립니다")을 쓰지 않는다. 집에서 해 볼 일 · 권하는 일은 "~해 보세요", "~하면 도움이 돼요"처럼 해요체로 부드럽게 권한다.';

/**
 * 센터 이야기 갈래 말투(docs/19 0절 — 원장님 결정 2026-12-22 "센터 이야기는 2번"): 다정한 해요체. 사진 세 틀(수업 살펴보기 · 학습노트 · 센터 이모저모)이 함께 쓴다.
 * 검사: toneGuard(…, 'story') — 해요체 통과, 합니다체와 섞이면 mixed_ending 걸림, 반말 · 명사형은 look_ending · banmal 걸림.
 */
export const STORY_VOICE_RULE =
  '말투는 다정한 해요체다. 모든 문장은 "~했어요 · ~있어요 · ~예요 · ~이에요"로 끝내고, 합니다체(~했습니다 · ~입니다)와 한 글에서 섞지 않는다. 반말(~했다)이나 명사형(~함)으로 끝내지 않는다. 사진 속 장면을 옆에서 보여 주듯 쓰고, 까닭이 있으면 "~해서 · ~하니"로 이어 쓴다. 같은 말끝을 세 문장 잇달아 쓰지 않고, 짧은 문장과 조금 긴 문장을 섞는다. 유행어 · 이모티콘 · 느낌표를 쓰지 않는다. 학생은 "학생", "학생들"로 부르고 "친구들"이라고 쓰지 않는다.';
/** 센터 이야기 갈래 예문(딱딱함 → 다정함). 예문의 사실은 말투만 보여 준다 */
export const STORY_VOICE_EXAMPLES =
  '말투 예(왼쪽처럼 쓰지 않고 오른쪽처럼 쓴다): "학생이 노트에 일차방정식 풀이 과정을 정리했습니다." → "일차방정식을 어떻게 풀었는지 한 줄씩 나눠 적은 노트예요." / "갈색 게시판 위에 색지 메모를 붙여 안내 공간을 마련했습니다." → "갈색 게시판에 색지 메모를 붙여서 안내 공간을 새로 만들었어요." / "풀이 과정을 줄마다 나누어 쓴 점이 좋습니다." → "풀이 과정을 줄마다 나눠 써서 흐름이 한눈에 보여요." 예문 속 사실(방정식 · 게시판 · 색지)은 말투를 보여 주려는 것이라, 자료에 없으면 쓰지 않는다.';

const BL = AI_LIMITS_FOR('class_look');
const C = LL.card;

/** 학생 반응 · 칭찬 · 다음 시간 낱말 — 선생님 글(메모 · 답)에 있을 때만 쓴다(계획서 5-3). look-check.ts 가 같은 목록으로 막는다 */
export const REACTION_STEMS = [
  '집중', '즐겁', '즐거', '즐기', '즐겼', '신기', '놀라', '놀랐', '재미', '열심', '칭찬', '흥미', '돋보', '뿌듯', '웃으며', '웃음', '적극', '감탄',
  '다음 시간', '다음 수업', '다음 차시', '다음에는', '예정',
] as const;

/** 글 문장 모양(문장마다 근거 번호) — 학습노트(note-prompt.ts)도 같은 모양 */
export const SENTENCES = {
  type: 'array',
  minItems: 1,
  maxItems: 3,
  items: {
    type: 'object',
    properties: {
      text: { type: 'string', description: '문장 하나. 해요체(~했어요 · ~예요).' },
      from: { type: 'array', minItems: 1, maxItems: 4, items: { type: 'string', description: '근거 번호(m1 · p3 · a1 꼴). 자료에 있는 번호만.' } },
    },
    required: ['text', 'from'],
    additionalProperties: false,
  },
} as const;

const CELL = (label: number, desc: string) => ({
  type: 'object',
  properties: {
    label: { type: 'string', description: `${desc} 이름. ${label}자 이내.` },
    line: { type: 'string', description: `한 줄 설명. ${C.line}자 이내.` },
  },
  required: ['label', 'line'],
  additionalProperties: false,
});

/** [참고] 개념(template_data.concept 로 저장할 모양 — ai: true 는 서버가 붙인다) */
export const CONCEPT_SCHEMA = {
  type: 'object',
  properties: {
    term: { type: 'string', description: '주제 낱말(수업 주제의 핵심 용어 하나). 제목과 정의에 그대로 들어간다.' },
    title: { type: 'string', description: `참고 제목. "주제 낱말 + 이란" 꼴, ${C.title}자 이내.` },
    card: {
      type: 'object',
      properties: {
        kind: { type: 'string', enum: ['compare', 'flow'], description: 'compare = 조건을 바꿔 비교한 수업, flow = 과정을 따라간 수업' },
        subtitle: { type: 'string', description: `카드 위 정의 한 줄(compare 만, 없어도 됨). ${C.subtitle}자 이내.` },
        left: CELL(C.label, '왼쪽 상자(compare)'),
        right: CELL(C.label, '오른쪽 상자(compare)'),
        steps: { type: 'array', minItems: C.stepsMin, maxItems: C.stepsMax, items: CELL(C.stepLabel, '흐름 칸(flow)') },
        band: { type: 'string', description: `결론 띠 한 줄. ${C.band}자 이내.` },
      },
      required: ['kind', 'band'],
      additionalProperties: false,
    },
    definition: { type: 'string', description: '정의 1~2문장.' },
    principle: { type: 'string', description: '원리 1~3문장.' },
    examples: { type: 'array', minItems: 1, maxItems: LL.examples, items: { type: 'string', description: '생활 속 예 한 문장.' } },
  },
  required: ['term', 'title', 'card', 'definition', 'principle', 'examples'],
  additionalProperties: false,
} as const;

/** 글 모양 */
export const DRAFT_SCHEMA = {
  type: 'object',
  properties: {
    title: { type: 'string', description: `글 제목. 한 줄, ${BL.title}자 이내.` },
    summary: { type: 'string', description: `글 목록에 보일 요약 한 줄. ${BL.summary}자 이내.` },
    intro: { ...SENTENCES, description: `도입 문단 2문장. 띄어쓰기를 빼고 ${LL.intro}자 이내.` },
    steps: {
      type: 'array',
      minItems: 1,
      maxItems: LL.stepsMax,
      items: {
        type: 'object',
        properties: {
          photos: { type: 'array', minItems: 1, maxItems: LL.groupMax, items: { type: 'integer', description: '이 단계 사진 묶음의 사진 번호(1부터). 서로 다른 장면 2~3장, 반복 사진은 한 장만' } },
          sentences: { ...SENTENCES, description: `단계 설명 2~3문장(한 일 · 본 것 · 달라진 점 가운데 둘 이상). 띄어쓰기를 빼고 ${LL.step}자 이내.` },
        },
        required: ['photos', 'sentences'],
        additionalProperties: false,
      },
    },
    closing: { ...SENTENCES, description: `마무리 문단 2~3문장. 띄어쓰기를 빼고 ${LL.closing}자 이내.` },
    concept: CONCEPT_SCHEMA,
    cover_index: {
      type: 'integer',
      description: '글의 핵심 수업 활동과 가장 잘 어울리는 대표 사진 번호(1부터). steps 의 photos 에 넣은 사진 가운데 한 장을 고른다. 사진이 1장이면 1.',
    },
  },
  required: ['title', 'summary', 'intro', 'steps', 'closing', 'cover_index'],
  additionalProperties: false,
} as const;

/** 호출 1(first) 응답 모양: 자료표 · 묶음 · 물음 · 글(물음이 있으면 글을 빼고 답한다) */
export const LOOK_SCHEMA_FIRST = {
  type: 'object',
  properties: {
    facts: {
      type: 'array',
      maxItems: LL.photosMax,
      items: {
        type: 'object',
        properties: {
          photo: { type: 'integer', description: '사진 번호(1부터)' },
          scene: { type: 'string', description: `장면 한 줄(누가 무엇을 하는 모습 — 얼굴 · 이름 없이). ${FACT_LEN.scene}` },
          tools: { type: 'array', maxItems: LOOK_INPUT.factTools, items: { type: 'string', description: `보이는 도구 · 재료 이름. ${FACT_LEN.tool}` } },
          printed: { type: 'string', description: `교재 · 학습지에 인쇄된 글자(단원 · 활동 제목 · 물음). 없으면 빈 글. ${FACT_LEN.printed}` },
          handwriting: { type: 'string', description: `손글씨 답 후보(이름 칸 · 이름은 빼고). 없으면 빈 글. ${FACT_LEN.handwriting}` },
        },
        required: ['photo', 'scene', 'tools', 'printed', 'handwriting'],
        additionalProperties: false,
      },
    },
    groups: { type: 'array', maxItems: LL.stepsMax + 2, items: { type: 'array', minItems: 1, maxItems: LL.groupMax, items: { type: 'integer' } } },
    questions: {
      type: 'array',
      maxItems: LL.questions,
      items: {
        type: 'object',
        properties: {
          text: { type: 'string', description: `물음 하나. ${LL.question}자 이내.` },
          choices: { type: 'array', maxItems: LL.choicesMax, items: { type: 'string', description: `고르는 답(사진에서 읽은 후보). ${LL.choice}자 이내.` } },
        },
        required: ['text', 'choices'],
        additionalProperties: false,
      },
    },
    draft: DRAFT_SCHEMA,
  },
  required: ['facts', 'groups', 'questions'],
  additionalProperties: false,
} as const;

/** 호출 2 · 다시 만들기 응답 모양: 글만 */
export const LOOK_SCHEMA_TEXT = {
  type: 'object',
  properties: { draft: DRAFT_SCHEMA },
  required: ['draft'],
  additionalProperties: false,
} as const;

/** 숫자 · 수량 규칙(시험이 지시에 들어 있는지 본다) */
export const LOOK_NUMBER_RULE =
  '숫자는 선생님 글(어떤 수업 · 한 일 · 메모 · 물음 답)에 같은 숫자와 같은 단위가 있을 때만 그 값을 옮긴다(40도 · 100℃ · 2배 · 3개 · 1분 · 1:3 · 25% · 30.5g 처럼 숫자와 단위는 그대로 두고 뒤 조사만 바꾼다). 단위를 바꾸거나 셈해서 새 값을 만들지 않는다. 단위 없는 숫자는 선생님 글의 앞 낱말과 함께("가로 3") 옮긴다. 선생님 글에 없는 개수 · 횟수 · 인원은 숫자 대신 "여러", "나란히", "차례로"처럼 쓴다. 자료표(사진에서 읽은 글)의 숫자는 교재에 인쇄된 값만 쓰고 개수 · 횟수 꼴로 쓰지 않는다. 한글로 쓴 수("한 번", "두 가지", "첫째")와 날짜 · 연도 · 학년도 · 시각은 선생님 글에 있어도 쓰지 않는다.';
/** 분량 재료 규칙(실제 AI 1판 뒤 — 늘리는 재료는 선생님 글과 사진에 실제로 보이는 것뿐) */
export const LOOK_SHORT_RULE =
  '분량을 채우려고 지어내지 않는다. 글을 늘리는 재료는 선생님 글 · 물음 답과 사진에 실제로 보이는 것(도구 이름 · 색 · 놓인 모양 · 표와 그래프 · 교재에 적힌 글)뿐이다. 재료가 모자라면 길이를 맞추지 말고 단계 수와 문장을 줄여 짧게 쓴다. 일반론 · 꾸밈말 · 같은 말 되풀이로 늘이지 않는다.';
/** 근거 규칙 */
export const LOOK_EVIDENCE_RULE =
  '도입 · 단계 · 마무리의 문장마다 from 에 근거 번호를 하나 이상 붙인다. 근거 번호는 자료의 "선생님 글"(m), "자료표"(p), "물음 답"(a)에 있는 번호만 쓴다. 근거 번호를 붙일 수 없는 문장은 쓰지 않는다.';
/** 사진 묶음 · 사진 설명 규칙(실제 AI 1판 뒤 — 반복 사진 묶음 · 사진에 없는 설명. 시험 묶음의 단원 낱말 · 실패 문구는 넣지 않는다) */
export const LOOK_PHOTO_RULE = [
  '같은 장면을 가까이 찍거나 잘라 찍은 반복 사진은 가장 잘 보이는 한 장만 고르고 나머지는 어느 단계에도 넣지 않는다. 한 묶음에 같은 대상의 반복 사진을 넣지 않는다.',
  `한 단계에는 그 단계의 서로 다른 장면 ${LL.groupMin}~${LL.groupWant}장을 권한다. 그 장면을 보여 주는 사진이 한 장뿐이면 한 장으로 둔다(맞지 않는 사진을 억지로 묶지 않는다). 수업과 상관없는 사진은 넣지 않는다.`,
  '단계 설명은 그 묶음 사진에 실제로 보이는 장면만 말한다. 사진에 없는 장면을 그 묶음 설명에 붙이지 않는다(예: 사진에 도구가 하나만 보이는데 둘을 맞대어 비교했다고 쓰지 않는다).',
  '사람이 이야기하거나 공책에 쓰는 사진만으로 "무엇에 대해 이야기했다 · 무엇을 정리했다"고 쓰지 않는다. 그 내용은 선생님 글이나 물음 답에 있을 때만 쓴다. 도구만 놓인 사진만으로 학생이 그 도구로 한 활동을 쓰지 않는다.',
].join(' ');
/** 대표 사진 고르기(Item 147 후속 — 원장님 2026-12-17 "사진이 여러 개면 내용과 가장 어울리는 사진 1장". 추가 호출 없이 글과 함께 답한다) */
export const LOOK_COVER_RULE =
  '사진이 2장 이상이면 cover_index 에 글의 주제와 핵심 활동이 가장 잘 드러나는 사진 번호(1부터) 한 장을 적는다. steps 의 photos 에 넣은 사진 가운데 고르며, 교재 글자만 가까이 찍은 사진이나 반복 사진보다 수업 활동 장면이 잘 보이는 사진을 먼저 고른다. 사진이 1장이면 1을 적는다.';
/** [참고] 교과 내용 정확성(어느 단원에나 통하는 지시 — 특정 단원만 고치는 문장을 넣지 않는다) */
export const LOOK_CONCEPT_RULE = [
  '[참고]는 그 학년 교과서 수준으로 정확하게 쓰고, 교과서에 나오는 용어를 쓴다.',
  '눈에 보이는 것과 보이지 않는 것을 가른다. 눈에 보이지 않는 것을 "볼 수 있다", "보인다"고 쓰지 않고, 비슷해 보이는 두 개념을 한 문장에 섞어 쓰지 않는다.',
  '"정확히", "항상", "반드시", "모든", "언제나" 같은 단정 표현은 교과서가 그렇게 말할 때만 쓴다.',
  '흔한 오개념을 만들 수 있는 줄인 표현을 쓰지 않는다. 확실하지 않은 생활 예는 빼고, 맞는 예 하나만 써도 된다.',
].join(' ');

export const STEP_LABEL: Readonly<Record<MaskedLook['step'], string>> = { first: '처음', answers: '물음 답 뒤', again: '다시 만들기' };

/** 딱딱한 연결어 · 비어 보이는 수식어(docs/19 말투 기준 경고 목록 — tone.ts 값에서 만든다) */
export const LITERARY_LINE = LITERARY.map((x) => `${x.word}(→ ${x.use})`).join(', ');
export const EMPTY_LINE = EMPTY_WORDS.map((x) => x.word).join(' · ');
/** 요약 목표 글자 수(말투 경고 SUMMARY.recommend 보다 조금 짧게 — 1판 요약 61~70자 경고 6건) */
export const LOOK_SUMMARY_WANT = SUMMARY.recommend - 2;

/** system_instruction 글. 첫 줄은 PROMPT_MARKER */
export function lookInstruction(step: MaskedLook['step']): string {
  const first = step === 'first';
  return [
    `${PROMPT_MARKER} ${CLASS_LOOK_PROMPT_VERSION}`,
    '너는 수학 · 과학 학원 센터 홈페이지의 "수업 살펴보기" 글을 쓰는 도우미다. 읽는 사람은 학부모와 학생이다.',
    '글은 수업 사진 묶음과 설명으로 수업 흐름을 보여 준다. 짜임: 도입 문단 → 활동 단계(단계마다 사진 묶음 하나 + 설명) → 마무리 문단 → [참고] 개념(접는 상자, 개념 카드 + 정의 · 원리 · 생활 예).',
    '단계 설명은 그 묶음의 사진 장면을 말한다. 단계마다 "한 일 + 본 것(사진 · 메모에 있는 구체적인 모습 — 도구 이름 · 색 · 놓인 모양 · 표에 적힌 것) + 달라진 점이나 알게 된 것" 가운데 둘 이상을 쓴다.',
    '',
    '[반드시 지킬 것 — 하나라도 어기면 글 전체를 버린다]',
    `1. ${LOOK_EVIDENCE_RULE}`,
    '2. 자료에 없는 수업 사실(결과 · 결론 · 도구 · 순서 · 학생이 한 말 · 이야기한 내용)을 지어내지 않는다. 손글씨 후보는 선생님 확인 전이라, 결과를 쓸 근거가 손글씨 후보뿐이면 물음으로 확인한다.',
    '3. 학생 반응 · 칭찬 · 다음 시간 예고("즐겼습니다", "적극적으로", "다음에는 … 예정입니다")는 선생님 글이나 물음 답에 있을 때만 쓴다. 없으면 쓰지 않는다.',
    `4. ${LOOK_NUMBER_RULE}`,
    '5. 날짜 · 요일 · 때("오늘", "이번 주", "오전", "방학")를 쓰지 않는다. 학교 이름과 "학교"를 쓰지 않는다. 학년은 자료의 학년 글자 그대로일 때만 쓴다.',
    '6. 사람 이름과 호칭이 붙은 이름을 쓰지 않는다. 사진 속 이름표 · 명찰 · 손글씨 이름은 읽어도 옮기지 않는다. 다른 학원 · 기관 이름을 쓰지 않는다.',
    '7. 서식을 쓰지 않는다. # * - 목록 기호, 대괄호 · 꺾쇠 · 중괄호, 이모지를 쓰지 않는다. 사진 번호는 photos 칸에만 쓰고 문장에 "사진 3" 같은 말을 쓰지 않는다.',
    '8. 과장 · 최상급 · 보장 표현("최고", "유일", "완벽")을 쓰지 않는다. "본사", "합격", "실적" 낱말을 쓰지 않는다. 다른 학원 · 교육센터 · 교육원 · 에듀 이름을 쓰지 않는다.',
    `9. ${LOOK_PHOTO_RULE}`,
    '',
    '[문체]',
    STORY_VOICE_RULE,
    '도입 · 단계 · 마무리 · 요약 · [참고] 정의 · 원리 · 생활 예 모두 해요체로 쓴다. 카드 칸은 짧은 명사구로 써도 되지만 부탁 어미는 쓰지 않는다.',
    STORY_VOICE_EXAMPLES,
    LOOK_REQUEST_RULE,
    '한 문장은 띄어쓰기 포함 45자 안팎을 넘지 않게 쓴다. 생기는 장면 낱말(도구 · 관찰한 변화)로 낸다.',
    '문장 끝말을 한 가지로 되풀이하지 않는다. "확인했어요 · 관찰했어요 · 정리했어요"를 잇달아 쓰지 말고 "만들었어요 · 살펴봤어요 · 견주어 봤어요 · 달라졌어요 · 알게 됐어요 · 나타냈어요 · 이에요"처럼 그 문장의 일에 맞는 말로 바꾼다.',
    `딱딱한 연결어를 쓰지 않는다: ${LITERARY_LINE}. 비어 보이는 꾸밈말(${EMPTY_LINE})을 쓰지 않는다.`,
    `제목은 띄어쓰기 포함 ${TITLE.recommend}자 안, 요약은 띄어쓰기 포함 ${LOOK_SUMMARY_WANT}자 안 한 문장으로 쓴다. 요약은 본문 첫 문장을 되풀이하지 않는다. 맺음말을 습관처럼 붙이지 않는다.`,
    '',
    '[분량]',
    `도입 2문장(띄어쓰기를 빼고 ${LL.intro}자 이내). 활동 단계는 자료가 되면 ${LL.stepsWant}~${LL.stepsMax}개, 적어도 ${LL.stepsMin}개. 단계 설명은 2~3문장(띄어쓰기를 빼고 ${LL.step}자 이내). 마무리 2~3문장(띄어쓰기를 빼고 ${LL.closing}자 이내).`,
    `본문(도입 + 단계 + 마무리)은 띄어쓰기를 포함해 ${LL.bodyWantMin}~${LL.bodyWantMax}자를 목표로 쓴다(띄어쓰기를 빼고 ${BL.body}자를 넘지 않는다). 몇 줄짜리 요약으로 끝내지 않는다. ${LOOK_SHORT_RULE}`,
    '',
    '[참고 개념]',
    `term 은 수업 주제의 핵심 용어 하나이고 선생님 글이나 교재 글자에 나온 낱말이다. title 은 "term 이란" 꼴(${C.title}자 이내), definition 에 term 을 그대로 넣는다.`,
    `definition · principle · examples 를 합쳐 띄어쓰기를 포함해 ${LL.conceptWantMin}~${LL.conceptWantMax}자(띄어쓰기를 빼고 ${LL.concept}자 이내). 교재 글자에 정의가 있으면 그 글을 따른다. 공식 · 숫자는 교재 글자나 선생님 글에 있을 때만(규칙 4).`,
    LOOK_CONCEPT_RULE,
    `card.kind 는 조건을 바꿔 비교한 수업이면 compare(left · right 상자 이름 ${C.label}자 · 한 줄 ${C.line}자, subtitle ${C.subtitle}자는 없어도 됨), 과정을 따라간 수업이면 flow(steps ${C.stepsMin}~${C.stepsMax}칸, 이름 ${C.stepLabel}자 · 한 줄 ${C.line}자). band 는 결론 한 줄(${C.band}자).`,
    '자료가 너무 적어 개념을 확실히 쓸 수 없으면 concept 를 빼고 답한다.',
    '',
    ...(first
      ? [
          '[사진 읽기 · 물음 — 이번 걸음에만]',
          '사진은 자료 뒤에 "사진 n" 이름표와 함께 올린 차례대로 붙어 있다. 얼굴과 이름은 스티커 · 네모로 가려져 있다. 가린 곳은 읽지 않는다.',
          'facts 에 사진마다 한 줄: 장면(얼굴 · 표정 · 사람 수 없이), 보이는 도구 · 재료, 교재 · 학습지 인쇄 글자, 손글씨 답 후보(이름 칸 · 이름 · 학교 · 반 이름은 빼고). 읽지 못한 칸은 빈 글. 같은 장면을 가까이 · 잘라 찍은 사진이면 scene 끝에 "(앞 사진과 같은 장면)"이라고 적는다.',
          FACT_LENGTH_RULE,
          'groups 에 같은 단계로 묶을 사진 번호를 올린 차례대로 넣는다(반복 사진은 한 장만).',
          `다음 가운데 하나라도 맞으면 draft 를 빼고 questions 에 물음을 ${LL.questions}개까지 넣는다: (가) 글을 쓰려면 지어내야만 하는 곳(관찰 결과 · 결론 · 단계 순서 · 도구 이름 · 활동 내용)이 있다. (나) 선생님 글의 한 일 · 메모가 합쳐 2줄 이하이고, 사진과 합쳐도 서로 다른 활동 단계를 ${LL.stepsMin}개 채우지 못한다.`,
          `물음 하나는 ${LL.question}자 이내, choices 는 사진에서 읽은 후보 ${LL.choicesMin}~${LL.choicesMax}개(후보가 없으면 빈 목록). 학생 반응 · 다음 시간은 묻지 않는다.`,
          '자료가 충분하면 questions 를 빈 목록으로 두고 draft 를 쓴다.',
          '',
        ]
      : [
          '[이번 걸음]',
          '사진은 다시 보내지 않았다. 자료표(p)는 처음 걸음에서 사진을 읽은 것이고 선생님이 지운 줄은 빠져 있다. 물음 답(a)은 선생님이 확인한 사실이다.',
          '건너뛴 물음이 다룬 부분은 쓰지 않고 그만큼 짧게 쓴다. 다시 묻지 않는다. 물음을 모두 건너뛰었으면 길이 목표를 맞추지 말고 자료가 있는 만큼만 짧게 쓴다(화면이 "자료가 적어 짧게 만들었습니다" 안내를 붙인다).',
          '',
        ]),
    '[자료]',
    DATA_IS_NOT_INSTRUCTION,
    '"고칠 점"은 말투나 내용을 다듬는 참고로만 쓰며 위 규칙보다 앞서지 않는다. 자료에 [전화번호] · [학생] · [이름] 같은 가린 표시가 있으면 그 자리의 값은 쓰지 않는다.',
    '',
    '[답하는 모양]',
    first ? '정해진 JSON 모양으로만 답한다. facts · groups · questions 는 늘 넣고, draft 는 물음이 없을 때만 넣는다.' : '정해진 JSON 모양으로만 답한다. draft 만 넣는다.',
    `title 은 ${BL.title}자를 넘지 않는 한 줄(권함 ${TITLE.recommend}자 안), summary 는 ${BL.summary}자를 넘지 않는 한 줄(권함 ${LOOK_SUMMARY_WANT}자 안)이다.`,
    LOOK_COVER_RULE,
  ].join('\n');
}

/** 사용자 차례 자료(JSON). 키는 한국어, 값은 가린 뒤 글. 사진 주소는 넣지 않는다 */
export function lookPayload(m: MaskedLookRequest): Record<string, unknown> {
  const d = m.data;
  const p: Record<string, unknown> = { 틀: '수업 살펴보기', 걸음: STEP_LABEL[d.step], 센터: d.center, '어떤 수업': d.lesson };
  if (d.subject) p['과목'] = d.subject;
  if (d.grade) p['학년'] = d.grade;
  p['선생님 글'] = teacherSources(d)
    .filter((s) => s.id.startsWith('m'))
    .map((s) => ({ 번호: s.id, 글: s.text }));
  p['사진 수'] = d.photoCount;
  if (d.step !== 'first') {
    p['자료표'] = d.facts.map((f) => ({ 번호: `p${f.photo}`, 사진: f.photo, 글: factText(f) }));
    const answered = d.answers.filter((a) => a.answer !== null);
    const skipped = d.answers.filter((a) => a.answer === null);
    if (answered.length) p['물음 답'] = answered.map((a) => ({ 번호: `a${a.id.slice(1)}`, 물음: a.question, 답: a.answer }));
    if (skipped.length) p['건너뛴 물음'] = skipped.map((a) => a.question);
  }
  if (m.again) p['고칠 점'] = m.again;
  return p;
}

/** 사용자 차례 첫 글 조각: 자료 먼저, 지시 한 줄 끝(prompt.ts userText 와 같은 세 줄 — 가짜 응답이 둘째 줄을 읽는다) */
export function lookUserText(m: MaskedLookRequest): string {
  const tail = m.data.step === 'first' ? '위 자료와 아래 사진을 참고해 정해진 모양으로만 답한다.' : '위 자료를 참고해 정해진 모양으로만 답한다.';
  return ['아래 JSON 은 참고 자료다.', JSON.stringify(lookPayload(m)), tail].join('\n');
}

/** generateContent 요청 본문. 사진 조각은 호출 1 에만(photos 가 빈 목록이면 글자만) */
export function lookRequestBody(m: MaskedLookRequest, thinkingLevel: ThinkingLevel, photos: readonly PhotoPart[] = []): Record<string, unknown> {
  const parts: Record<string, unknown>[] = [{ text: lookUserText(m) }];
  if (m.data.step === 'first') {
    for (const p of photos) parts.push({ text: `사진 ${p.n}` }, { inline_data: { mime_type: p.mime, data: p.data } });
  }
  return {
    system_instruction: { parts: [{ text: lookInstruction(m.data.step) }] },
    contents: [{ role: 'user', parts }],
    safetySettings: SAFETY_SETTINGS,
    generationConfig: {
      responseMimeType: 'application/json',
      responseJsonSchema: m.data.step === 'first' ? LOOK_SCHEMA_FIRST : LOOK_SCHEMA_TEXT,
      thinkingConfig: { thinkingLevel },
    },
  };
}
