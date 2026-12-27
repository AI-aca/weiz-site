/**
 * 요점 상자(글 자동화 8단계, 계획서 Nb3Vx8Qm2Tc6Lr9 1-A) — 일반 공지 · 수업 살펴보기 · 우수 학습노트가 함께 쓰는 틀 요소.
 *
 * 틀 자료의 사실 값(날짜 · 시간 · 대상 · 장소 · 과목 · 수업 · 단원 · 좋은 점)을 이름 · 값 줄(<dl>)로 그린다. AI 문장은 이 값을 옮겨 쓰지 않는다.
 * 360px 에서는 한 줄에 이름 위 · 값 아래, 768px 부터 이름 칸 | 값 칸(PostArticle.astro .post-facts CSS).
 *
 * 그리기: 작은 마크업 나무(FactsNode) 하나를 HTML 문자열(빌드)과 DOM(브라우저, textContent 만) 두 출력이 같은 마크업으로 낸다
 * (post-event.ts 와 같은 방식). 세 그리기 길(빌드 · 임시 주소 · 미리보기)은 post-template.ts postBlocks 를 거쳐 이 파일을 부른다.
 *
 * 마크업:
 *   <section class="post-facts" aria-label="{제목}">
 *     <p class="post-facts__head">[<span class="post-facts__badge">{배지}</span>]<span class="post-facts__title">{제목}</span></p>
 *     [<dl class="post-facts__list"><div><dt>{이름}</dt><dd>{값}</dd></div>…</dl>]   — 값이 빈 줄은 빼고, 줄이 없으면 dl 도 뺀다
 *   </section>
 *   배지만 있고 값 줄이 없으면: <p class="post-facts-tag"><span class="post-facts__badge">{배지}</span></p>
 *
 * 이 파일은 날짜 묶기(date-parts.ts — 그쪽도 import 없음)만 가져온다(정적 글 페이지 스크립트가 작게 받고, node --test 로 바로 시험한다).
 */
import { dateParts } from './date-parts.ts';

export interface FactRow {
  label: string;
  value: string;
}

export interface FactsBox {
  /** 상자 제목(예: 알림 한눈에) — aria-label 로도 쓴다 */
  title: string;
  /** 제목 앞 글자 배지(예: 일반 공지의 알림 종류). 없으면 null */
  badge: string | null;
  rows: readonly FactRow[];
}

export interface FactsNode {
  tag: string;
  attrs?: Record<string, string>;
  text?: string;
  children?: FactsNode[];
}

export const FACTS_CLASS = 'post-facts';

const n = (tag: string, attrs: Record<string, string>, ...children: (FactsNode | string)[]): FactsNode => {
  if (children.length === 1 && typeof children[0] === 'string') return { tag, attrs, text: children[0] };
  return { tag, attrs, children: children.map((c) => (typeof c === 'string' ? { tag: '#text', text: c } : c)) };
};

/** 값 속 날짜는 가운데서 꺾이지 않게 묶는다(date-parts.ts). 날짜가 없으면 글자 하나 그대로 */
const dayNodes = (value: string): (FactsNode | string)[] =>
  dateParts(value).flatMap<FactsNode | string>((p) => (p.date ? [n('span', { class: 'post-day' }, p.v), ...(p.gap ? [{ tag: 'wbr', text: '' }] : [])] : [p.v]));

/** 배지만 있을 때(값 줄 없음)의 한 줄: 상자 · 제목 없이 본문 위에 배지만(W1 다듬기, 총괄 캡처 판단 2026-12-10) */
export const FACTS_TAG_CLASS = 'post-facts-tag';

/**
 * 요점 상자 → 마크업 나무. 값이 빈 줄은 그리지 않는다.
 * 값 줄이 하나도 없고 배지만 있으면 상자 대신 <p class="post-facts-tag"><span class="post-facts__badge">{배지}</span></p> 한 줄.
 */
export function factsNode(box: FactsBox): FactsNode {
  const rows = box.rows.filter((r) => r.value.trim() !== '');
  if (!rows.length && box.badge) return n('p', { class: FACTS_TAG_CLASS }, n('span', { class: 'post-facts__badge' }, box.badge));
  const head: FactsNode[] = [];
  if (box.badge) head.push(n('span', { class: 'post-facts__badge' }, box.badge));
  head.push(n('span', { class: 'post-facts__title' }, box.title));
  const kids: FactsNode[] = [n('p', { class: 'post-facts__head' }, ...head)];
  if (rows.length) kids.push(n('dl', { class: 'post-facts__list' }, ...rows.map((r) => n('div', {}, n('dt', {}, r.label), n('dd', {}, ...dayNodes(r.value))))));
  return n('section', { class: FACTS_CLASS, 'aria-label': box.title }, ...kids);
}

const ESC: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const escText = (s: string) => s.replace(/[&<>]/g, (c) => ESC[c]);
const escAttr = (s: string) => s.replace(/[&<>"']/g, (c) => ESC[c]);

/** HTML 문자열(빌드). 브라우저 innerHTML 이 내는 모양과 같게 글자는 & < > 만, 속성은 " 까지 이스케이프한다. */
export function factsHtml(node: FactsNode): string {
  if (node.tag === '#text') return escText(node.text ?? '');
  const attrs = Object.entries(node.attrs ?? {})
    .map(([k, v]) => ` ${k}="${escAttr(v)}"`)
    .join('');
  // 빈 요소(줄바꿈 — [참고] 상자 post-concept.ts 의 본문 줄바꿈)는 닫는 꼬리표 없이(브라우저가 내는 모양과 같게)
  if (node.tag === 'br' || node.tag === 'wbr') return `<${node.tag}${attrs}>`;
  const inner = node.text !== undefined ? escText(node.text) : (node.children ?? []).map(factsHtml).join('');
  return `<${node.tag}${attrs}>${inner}</${node.tag}>`;
}

/** DOM(브라우저, textContent 만) */
export function factsDom(doc: Document, node: FactsNode): HTMLElement {
  const el = doc.createElement(node.tag);
  for (const [k, v] of Object.entries(node.attrs ?? {})) el.setAttribute(k, v);
  if (node.text !== undefined) el.textContent = node.text;
  else el.append(...(node.children ?? []).map((c) => (c.tag === '#text' ? doc.createTextNode(c.text ?? '') : factsDom(doc, c))));
  return el;
}

/** 상자에 보이는 글자 전부(정적 글 페이지 글꼴 조각 · post-fonts.ts postGlyphs) */
export function factsText(node: FactsNode): string {
  if (node.text !== undefined) return node.text;
  return (node.children ?? []).map(factsText).join(' ');
}
