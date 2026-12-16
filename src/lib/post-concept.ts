/**
 * [참고] 개념 상자(수업 살펴보기 P2, 계획서 Kc7Lq2Wx9Tn4Rb8 2-3 · 5-1 · 10절).
 *
 * 수업 살펴보기 글의 [참고](용어 뜻 · 원리 · 생활 속 예)를 본문과 구분되는 상자로 그린다. 들어오는 길은 둘이고 같은 상자가 된다.
 *   ① 손으로 쓴 글: 본문 소제목 `## [참고] 상태 변화와 숨은열이란?` 부터 같은 높이(또는 더 높은) 소제목 · 글 끝까지.
 *      그 안의 더 낮은 소제목(`### 용어 뜻` 등)이 상자 안 칸 이름, 문단 · 목록이 칸 내용. 그림 · 표 · 명단 줄을 만나면 상자는 그 앞에서 끝난다.
 *   ② AI 가 쓴 글(서버 함수 ai-write look-check.ts conceptData 가 내는 모양): template_data.concept
 *      { title, card?: { kind: 'compare', subtitle?, left: {label, line}, right: {label, line}, band } | { kind: 'flow', steps: [{label, line}], band },
 *        definition, principle, examples[], ai: true, checked_by_teacher? } → 칸 "용어 뜻(definition) · 원리(principle) · 생활 속 예(examples)".
 *
 * 마크업(요점 상자와 같은 마크업 나무 FactsNode — 빌드 HTML · 브라우저 DOM 이 같은 마크업, 글꼴 조각 글자도 post-fonts.ts 가 함께 넣는다):
 *   <section class="post-concept">
 *     <h2 class="post-concept__title"><span class="post-concept__tag">참고</span>{제목}</h2>
 *     [개념 카드: <div class="post-concept__card post-concept__card--compare|flow">…</div>]
 *     [<details class="post-concept__more"><summary class="post-concept__toggle">{칸 이름 · 칸 이름}</summary>
 *        <div class="post-concept__body"><h3 class="post-concept__h">{칸 이름}</h3><p>…</p><ul>…</ul>…</div></details>]
 *   </section>
 * 접기(계획서 2-3 권함): 제목 줄 · 개념 카드만 보이고 칸 글은 눌러야 펼친다(자바스크립트 없음). 처음부터 펼치려면 CONCEPT_OPEN 을 true 로.
 *
 * 이 파일은 post-body.ts · post-facts.ts 의 타입만 가져온다(정적 글 페이지 스크립트가 작게 받는다).
 */
import type { Block, Inline } from './post-body.ts';
import type { FactsNode } from './post-facts.ts';

export interface ConceptCell {
  label: string;
  line: string;
}

export type ConceptCard =
  | { kind: 'compare'; subtitle?: string; left: ConceptCell; right: ConceptCell; band: string }
  | { kind: 'flow'; steps: ConceptCell[]; band: string };

/** template_data.concept(AI 글). 검사를 통과한 모양 — 빈 칸은 빈 글자 · 빈 목록 */
export interface ConceptData {
  title: string;
  card?: ConceptCard;
  definition: string;
  principle: string;
  examples: string[];
  ai?: boolean;
  checked_by_teacher?: boolean;
}

/** 방문자 화면 글자 */
export const CONCEPT_TEXT = { tag: '참고', definition: '용어 뜻', principle: '원리', examples: '생활 속 예', more: '자세히 보기' } as const;
export const CONCEPT_CLASS = 'post-concept';
/** 칸 글을 처음부터 펼칠지(계획서 14-2 "[참고] 접기 기본" — 기본은 접음) */
export const CONCEPT_OPEN = false;

/** 본문 소제목이 [참고] 상자의 시작인지: `[참고]` 로 시작(뒤 쌍점 · 빈칸은 떼고 나머지가 제목) */
const CONCEPT_HEAD = /^\s*\[참고\]\s*[:：]?\s*/;

type Rec = Record<string, unknown>;
const rec = (v: unknown): Rec | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Rec) : null);
const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');

function cell(v: unknown): ConceptCell | null {
  const r = rec(v);
  if (!r) return null;
  const c = { label: str(r.label), line: str(r.line) };
  return c.label || c.line ? c : null;
}

function card(v: unknown): ConceptCard | undefined {
  const r = rec(v);
  if (!r) return undefined;
  const band = str(r.band);
  if (r.kind === 'compare') {
    const left = cell(r.left);
    const right = cell(r.right);
    if (!left || !right) return undefined;
    const subtitle = str(r.subtitle);
    return { kind: 'compare', ...(subtitle ? { subtitle } : {}), left, right, band };
  }
  if (r.kind === 'flow') {
    const steps = (Array.isArray(r.steps) ? r.steps : []).map(cell).filter((c): c is ConceptCell => c !== null);
    return steps.length >= 2 ? { kind: 'flow', steps, band } : undefined;
  }
  return undefined;
}

/**
 * template_data.concept 검사(모양만 — 길이 · 말투 · 원칙 1 은 서버 함수 ai-write 가 본다).
 * 제목이 없거나 보일 것(카드 · 정의 · 원리 · 생활 예)이 하나도 없으면 null. 카드 모양이 틀리면 카드만 뺀다(상자는 그린다).
 */
export function validateConcept(value: unknown): ConceptData | null {
  const r = rec(value);
  if (!r) return null;
  const title = str(r.title);
  if (!title) return null;
  const c = card(r.card);
  const out: ConceptData = {
    title,
    ...(c ? { card: c } : {}),
    definition: str(r.definition),
    principle: str(r.principle),
    examples: (Array.isArray(r.examples) ? r.examples : []).map(str).filter(Boolean),
    ...(r.ai === true ? { ai: true } : {}),
    ...(r.checked_by_teacher === true ? { checked_by_teacher: true } : {}),
  };
  return c || out.definition || out.principle || out.examples.length ? out : null;
}

/**
 * 방문자 화면에 그려도 되는 [참고]인가: AI 가 쓴 것(ai: true)은 선생님 확인(checked_by_teacher)이 있을 때만(계획서 Kc7Lq2Wx9Tn4Rb8 5-4 3).
 * 관리자 관문(admin/template-gate.ts conceptGate)이 확인 요청 · 공개를 먼저 막고, 이 줄은 그 관문을 거치지 않은 저장(직접 DB 쓰기 등)에 대한 끝 막이다.
 */
export const conceptShown = (d: Pick<ConceptData, 'ai' | 'checked_by_teacher'>): boolean => d.ai !== true || d.checked_by_teacher === true;

/** 상자 글자(공개 버튼 자동 검사 · 배포 검사 — post-template.ts templateTexts) */
export function conceptTexts(value: unknown): { label: string; text: string }[] {
  const d = validateConcept(value);
  if (!d) return [];
  const cells = !d.card ? [] : d.card.kind === 'compare' ? [d.card.left, d.card.right] : d.card.steps;
  const cardText = d.card ? [d.card.kind === 'compare' ? d.card.subtitle ?? '' : '', ...cells.flatMap((x) => [x.label, x.line]), d.card.band] : [];
  return [
    { label: '참고 제목', text: d.title },
    { label: '개념 카드', text: cardText.filter(Boolean).join('\n') },
    { label: CONCEPT_TEXT.definition, text: d.definition },
    { label: CONCEPT_TEXT.principle, text: d.principle },
    { label: CONCEPT_TEXT.examples, text: d.examples.join('\n') },
  ];
}

// ── 상자 모양(두 길 공통) ─────────────────────────────────

interface ConceptSection {
  label: string;
  nodes: FactsNode[];
}

export interface ConceptBox {
  title: string;
  card?: ConceptCard;
  sections: ConceptSection[];
}

const n = (tag: string, attrs: Record<string, string>, ...children: (FactsNode | string)[]): FactsNode => {
  if (children.length === 1 && typeof children[0] === 'string') return { tag, attrs, text: children[0] };
  return { tag, attrs, children: children.map((c) => (typeof c === 'string' ? { tag: '#text', text: c } : c)) };
};

/** 본문 링크와 같은 속성(post-body.ts LINK_ATTRS) */
const LINK = { rel: 'noopener noreferrer nofollow', target: '_blank' };

function inlineNodes(c: readonly Inline[]): FactsNode[] {
  return c.map((x): FactsNode =>
    x.t === 'text'
      ? { tag: '#text', text: x.v }
      : x.t === 'br'
        ? { tag: 'br' }
        : x.t === 'strong'
          ? { tag: 'strong', attrs: {}, children: inlineNodes(x.c) }
          : { tag: 'a', attrs: { href: x.href, ...LINK }, text: x.v },
  );
}

const plain = (c: readonly Inline[]): string => c.map((x) => (x.t === 'text' || x.t === 'link' ? x.v : x.t === 'strong' ? plain(x.c) : ' ')).join('');

/** AI 글(template_data.concept) → 상자 */
export function conceptFromData(d: ConceptData): ConceptBox {
  const sections: ConceptSection[] = [];
  if (d.definition) sections.push({ label: CONCEPT_TEXT.definition, nodes: [n('p', {}, d.definition)] });
  if (d.principle) sections.push({ label: CONCEPT_TEXT.principle, nodes: [n('p', {}, d.principle)] });
  if (d.examples.length) sections.push({ label: CONCEPT_TEXT.examples, nodes: [n('ul', {}, ...d.examples.map((e) => n('li', {}, e)))] });
  return { title: d.title, ...(d.card ? { card: d.card } : {}), sections };
}

/**
 * 손으로 쓴 글: 본문 블록에서 [참고] 부분을 떼어 상자로. 남은 본문(rest)과 상자 목록(boxes, 본문에 나온 차례).
 * [참고] 소제목이 없으면 본문 그대로 · 상자 없음.
 */
export function conceptFromBlocks(blocks: readonly Block[]): { rest: Block[]; boxes: ConceptBox[] } {
  const rest: Block[] = [];
  const boxes: ConceptBox[] = [];
  let i = 0;
  while (i < blocks.length) {
    const b = blocks[i];
    const head = b.t === 'h' ? CONCEPT_HEAD.exec(plain(b.c)) : null;
    if (!head || b.t !== 'h') {
      rest.push(b);
      i += 1;
      continue;
    }
    const level = b.level;
    const box: ConceptBox = { title: plain(b.c).slice(head[0].length).trim(), sections: [] };
    let section: ConceptSection | null = null;
    i += 1;
    for (; i < blocks.length; i += 1) {
      const x = blocks[i];
      if (x.t === 'h' && (x.level <= level || CONCEPT_HEAD.test(plain(x.c)))) break;
      if (x.t !== 'h' && x.t !== 'p' && x.t !== 'list') break;
      if (x.t === 'h') {
        section = { label: plain(x.c).trim(), nodes: [] };
        box.sections.push(section);
        continue;
      }
      if (!section) {
        section = { label: '', nodes: [] };
        box.sections.push(section);
      }
      section.nodes.push(
        x.t === 'p'
          ? { tag: 'p', attrs: {}, children: inlineNodes(x.c) }
          : { tag: x.ordered ? 'ol' : 'ul', attrs: {}, children: x.items.map((it) => ({ tag: 'li', attrs: {}, children: inlineNodes(it) })) },
      );
    }
    boxes.push(box);
  }
  return { rest, boxes };
}

function cellNode(c: ConceptCell, tag = 'div'): FactsNode {
  const kids: FactsNode[] = [];
  if (c.label) kids.push(n('p', { class: 'post-concept__label' }, c.label));
  if (c.line) kids.push(n('p', { class: 'post-concept__line' }, c.line));
  return n(tag, { class: 'post-concept__cell' }, ...kids);
}

function cardNode(c: ConceptCard): FactsNode {
  const kids: FactsNode[] = [];
  if (c.kind === 'compare') {
    if (c.subtitle) kids.push(n('p', { class: 'post-concept__sub' }, c.subtitle));
    kids.push(n('div', { class: 'post-concept__pair' }, cellNode(c.left), cellNode(c.right)));
  } else {
    kids.push(n('ol', { class: 'post-concept__steps' }, ...c.steps.map((s) => cellNode(s, 'li'))));
  }
  if (c.band) kids.push(n('p', { class: 'post-concept__band' }, c.band));
  return n('div', { class: `post-concept__card post-concept__card--${c.kind}` }, ...kids);
}

/** 상자 → 마크업 나무(post-facts.ts factsHtml · factsDom 으로 낸다) */
export function conceptNode(box: ConceptBox): FactsNode {
  const head = n('h2', { class: 'post-concept__title' }, n('span', { class: 'post-concept__tag' }, CONCEPT_TEXT.tag), ...(box.title ? [box.title] : []));
  const kids: FactsNode[] = [head];
  if (box.card) kids.push(cardNode(box.card));
  const sections = box.sections.filter((s) => s.nodes.length || s.label);
  if (sections.length) {
    const labels = sections.map((s) => s.label).filter(Boolean);
    const body: FactsNode[] = sections.flatMap((s) => [...(s.label ? [n('h3', { class: 'post-concept__h' }, s.label)] : []), ...s.nodes]);
    kids.push(
      n(
        'details',
        { class: 'post-concept__more', ...(CONCEPT_OPEN ? { open: '' } : {}) },
        n('summary', { class: 'post-concept__toggle' }, labels.length ? labels.join(' · ') : CONCEPT_TEXT.more),
        n('div', { class: 'post-concept__body' }, ...body),
      ),
    );
  }
  return n('section', { class: CONCEPT_CLASS }, ...kids);
}

/**
 * 글 한 건의 [참고] 상자들: template_data.concept(AI 글)이 있으면 그 상자 먼저, 이어 본문의 [참고] 부분(손으로 쓴 글).
 * rest = [참고] 부분을 뗀 본문.
 */
export function conceptSplit(blocks: readonly Block[], templateData: unknown): { rest: Block[]; nodes: FactsNode[] } {
  const checked = validateConcept(rec(templateData)?.concept);
  // 끝 막이(수업 살펴보기 P5): AI 가 쓴 [참고](ai: true)는 선생님이 읽고 확인한 것(checked_by_teacher)만 그린다. 손으로 쓴 [참고]는 그대로
  const data = checked && conceptShown(checked) ? checked : null;
  const fromBody = conceptFromBlocks(blocks);
  const boxes = [...(data ? [conceptFromData(data)] : []), ...fromBody.boxes];
  return { rest: fromBody.rest, nodes: boxes.map(conceptNode) };
}
