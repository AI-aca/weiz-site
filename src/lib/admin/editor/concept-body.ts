/**
 * 손으로 쓰는 수업 살펴보기 글의 [참고] — 본문 서식 줄의 [참고 넣기](./body-field.ts)와 확인 요청 · 공개 관문(../template-gate.ts conceptBodyGate).
 *
 * 들어가는 꼴은 방문자 그리기(../../post-concept.ts conceptFromBlocks)가 상자로 옮기는 본문 소제목 그대로다:
 *   ## [참고] 제목 / ### 용어 뜻 / ### 원리 / ### 생활 속 예(목록). 칸 이름은 글 만들기 화면의 [참고] 고치기(./look-concept.ts, #179)와 같은 말(CONCEPT_TEXT).
 * 넣는 자리는 본문 끝 하나다 — [참고] 상자는 소제목부터 다음 같은 높이 소제목 · 글 끝까지라, 본문 가운데 넣으면 뒤 문단이 상자로 빨려 들어간다.
 * 이미 [참고] 소제목이 있으면 또 넣지 않고 그 소제목 줄을 고른다.
 *
 * 관문(확인 요청 · 공개 · 고쳐서 공개 — 임시저장은 막지 않음):
 *   - 넣은 안내 글자가 남아 있으면 막는다(어느 글이든).
 *   - [참고] 상자를 그리는 글(수업 살펴보기 — post-template.ts conceptMode)이면 빈 [참고]도 막는다: 제목 · 용어 뜻 · 원리가 비었거나 내용이 하나도 없을 때.
 *     생활 속 예는 비워도 된다(#179 고치기 칸과 같은 규칙 — 용어 뜻 · 원리는 비울 수 없음). 칸 이름 없이 문단만 쓴 옛 꼴은 그대로 둔다.
 * data-format="concept" 으로 시험한다(__tests__/concept-body.test.ts · write-concept.e2e.mjs).
 */
import { parseBody } from '../../post-body.ts';
import { CONCEPT_TEXT, conceptFromBlocks } from '../../post-concept.ts';
import { CONCEPT_FIELD_TEXT } from './concept-field-text.ts';

/** 화면 글자(말투 기준 docs/19 — 합니다체). 칸 이름 · 빈 칸 문구는 #179 고치기 칸(CONCEPT_FIELD_TEXT)과 같은 말 */
export const CONCEPT_BODY_TEXT = {
  button: '참고 넣기',
  titleGuide: '제목을 적어 주세요',
  definitionGuide: '이 수업에서 다룬 낱말의 뜻을 한두 문장으로 적어 주세요.',
  principleGuide: '왜 그렇게 되는지 까닭을 한두 문장으로 적어 주세요.',
  examplesGuide: '생활에서 볼 수 있는 예를 적어 주세요.',
  inserted: '본문 끝에 [참고]를 넣었습니다. 안내 글자를 지우고 그 자리에 써 주세요. 생활 속 예는 없으면 소제목째 지웁니다.',
  moved: '이미 [참고]가 있습니다. 그 자리로 옮겼습니다.',
  /** 글 만들기 화면의 AI [참고](template_data.concept)가 있는 글 — 두 번째 상자를 만들지 않는다 */
  aiHas: '이 글에는 AI 가 쓴 [참고]가 있습니다. 글 만들기 화면의 미리보기에서 [글 고치기]로 고칩니다.',
  guideLeft: (label: string) => `${label}에 안내 글자가 남아 있습니다. 안내 글자를 지우고 그 자리에 써 주세요.`,
  empty: '[참고]에 내용이 없습니다. 용어 뜻 · 원리를 쓰거나 [참고] 소제목째 지워 주세요.',
} as const;

/** 칸 이름(안내 글자가 남았을 때 어느 칸인지) */
const LABEL = {
  title: CONCEPT_FIELD_TEXT.titleLabel,
  definition: `[참고] ${CONCEPT_TEXT.definition}`,
  principle: `[참고] ${CONCEPT_TEXT.principle}`,
  examples: `[참고] ${CONCEPT_TEXT.examples}`,
} as const;

/** 넣는 틀(본문 끝) */
export const CONCEPT_SKELETON = [
  `## [참고] ${CONCEPT_BODY_TEXT.titleGuide}`,
  '',
  `### ${CONCEPT_TEXT.definition}`,
  '',
  CONCEPT_BODY_TEXT.definitionGuide,
  '',
  `### ${CONCEPT_TEXT.principle}`,
  '',
  CONCEPT_BODY_TEXT.principleGuide,
  '',
  `### ${CONCEPT_TEXT.examples}`,
  '',
  `- ${CONCEPT_BODY_TEXT.examplesGuide}`,
].join('\n');

/** 본문의 [참고] 소제목 줄(방문자 그리기와 같은 꼴: post-body.ts HEADING 의 소제목 중 글자가 [참고] 로 시작) */
const HEAD_LINE = /^#{1,3}[ \t]+\[참고\][^\n]*$/m;

export interface ConceptInsert {
  value: string;
  /** 고를 범위(넣었으면 제목 안내 글자, 이미 있으면 그 소제목 줄) */
  start: number;
  end: number;
  existed: boolean;
}

/** [참고 넣기]: 이미 있으면 그 줄을 고르고, 없으면 본문 끝에 틀을 넣고 제목 안내 글자를 고른다 */
export function insertConcept(value: string): ConceptInsert {
  const m = HEAD_LINE.exec(value);
  if (m) return { value, start: m.index, end: m.index + m[0].length, existed: true };
  const kept = value.replace(/\s+$/, '');
  const next = `${kept}${kept ? '\n\n' : ''}${CONCEPT_SKELETON}\n`;
  const start = next.indexOf(CONCEPT_BODY_TEXT.titleGuide, kept.length);
  return { value: next, start, end: start + CONCEPT_BODY_TEXT.titleGuide.length, existed: false };
}

export interface ConceptBodyProblem {
  message: string;
  /** 본문에서 고칠 자리(고를 범위) */
  start: number;
  length: number;
}

const GUIDES: [string, string][] = [
  [LABEL.title, CONCEPT_BODY_TEXT.titleGuide],
  [LABEL.definition, CONCEPT_BODY_TEXT.definitionGuide],
  [LABEL.principle, CONCEPT_BODY_TEXT.principleGuide],
  [LABEL.examples, CONCEPT_BODY_TEXT.examplesGuide],
];

/**
 * 확인 요청 · 공개 전에 본문 [참고]에서 고칠 곳(없으면 null). conceptOn = [참고] 상자를 그리는 글(수업 살펴보기)인가.
 * 안내 글자는 어느 글이든 본다(제목 안내 글자는 [참고] 소제목 줄에 있을 때만 — 흔한 말이라).
 */
export function conceptBodyProblem(body: string, conceptOn: boolean): ConceptBodyProblem | null {
  for (const [label, guide] of GUIDES) {
    const at = label === LABEL.title ? titleGuideAt(body) : body.indexOf(guide);
    if (at >= 0) return { message: CONCEPT_BODY_TEXT.guideLeft(label), start: at, length: guide.length };
  }
  if (!conceptOn) return null;
  const head = HEAD_LINE.exec(body);
  if (!head) return null;
  const where = { start: head.index, length: head[0].length };
  for (const box of conceptFromBlocks(parseBody(body).blocks).boxes) {
    if (!box.title.trim()) return { message: CONCEPT_FIELD_TEXT.needTitle, ...where };
    const filled = box.sections.filter((s) => s.nodes.length > 0);
    if (!filled.length) return { message: CONCEPT_BODY_TEXT.empty, ...where };
    for (const [name, message] of [
      [CONCEPT_TEXT.definition, CONCEPT_FIELD_TEXT.needDefinition],
      [CONCEPT_TEXT.principle, CONCEPT_FIELD_TEXT.needPrinciple],
    ] as const) {
      const s = box.sections.find((x) => x.label === name);
      if (s && !s.nodes.length) {
        const at = body.indexOf(`### ${name}`, head.index);
        return { message, ...(at >= 0 ? { start: at, length: name.length + 4 } : where) };
      }
    }
  }
  return null;
}

/** [참고] 소제목 줄 안의 제목 안내 글자 자리 */
function titleGuideAt(body: string): number {
  const re = new RegExp(HEAD_LINE.source, 'gm');
  for (const m of body.matchAll(re)) {
    const i = m[0].indexOf(CONCEPT_BODY_TEXT.titleGuide);
    if (i >= 0) return (m.index ?? 0) + i;
  }
  return -1;
}
