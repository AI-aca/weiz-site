/**
 * 글 본문 — 제한된 마크다운(docs/05 "본문", docs/07 "posts").
 * 관리자·외부 도구가 쓴 본문을 HTML 로 해석하지 않는다. 아래 요소만 만들고 나머지는 모두 글자로 보인다(XSS 방지).
 *
 *   빈 줄            문단 나누기 (한 줄 바꿈은 그대로 줄바꿈)
 *   # / ## 제목      소제목(h2) · ### 제목 → 작은 소제목(h3)
 *   - 항목 / 1. 항목  목록
 *   **굵게**         굵게
 *   [글자](https://…) 링크 (http·https 만. 그냥 적은 주소도 링크가 된다)
 *   ![설명](https://…) 그 줄에 이미지 (http·https 만. 본문 이미지와 같은 주소면 그 이미지를 이 자리에 둔다)
 *   [이미지 2]        그 줄에 "본문 이미지" 2번째 장 (images 칸)
 *   | 머리 | 머리 |      표: 첫 줄은 머리 줄, 둘째 줄은 나눔 줄(| --- | --- |), 그 아래 줄마다 자료 줄.
 *   | --- | --- |      칸 병합 없음. 칸 안에서는 굵게·링크만. 칸 글자의 | 는 \| 로 적는다.
 *   | 값 | 값 |        자료 줄의 칸 수는 머리 줄에 맞춘다(모자라면 빈 칸, 넘치면 버림). 나눔 줄이 없으면 표가 아니라 글자다.
 *
 * 평범한 글자만 넣어도 문단·줄바꿈 그대로 읽힌다. 본문에 넣지 않은 본문 이미지는 본문 아래에 순서대로 붙는다.
 * 같은 해석 결과(parseBody)를 빌드(bodyToHtml, 문자열 이스케이프)와 브라우저(renderBody, textContent)가 그린다.
 */
import { safeUrl, type PostImage } from './posts.ts';

export type Inline =
  | { t: 'text'; v: string }
  | { t: 'br' }
  | { t: 'strong'; c: Inline[] }
  | { t: 'link'; href: string; v: string };

export type Block =
  | { t: 'p'; c: Inline[] }
  | { t: 'h'; level: 2 | 3; c: Inline[] }
  | { t: 'list'; ordered: boolean; items: Inline[][] }
  | { t: 'img'; src: string; alt: string; width?: number; height?: number }
  /** 머리 줄 1줄 + 자료 줄. 모든 줄의 칸 수는 head.length 와 같다. */
  | { t: 'table'; head: Inline[][]; rows: Inline[][][] };

const URL_IN_TEXT = /https?:\/\/[^\s<>"']+/;
/** 문장 끝 구두점은 주소에서 뺀다. */
const TRAILING_PUNCT = /[.,;:!?)\]}'"」』）]+$/;
const INLINE = new RegExp(
  String.raw`\[([^\]\n]+)\]\(([^)\s]+)\)|\*\*([^*\n]+?)\*\*|` + URL_IN_TEXT.source,
  'g',
);

/** 한 줄 안의 굵게·링크·주소. 나머지는 글자. */
export function parseInline(src: string): Inline[] {
  const out: Inline[] = [];
  const pushText = (v: string) => {
    if (!v) return;
    const last = out[out.length - 1];
    if (last?.t === 'text') last.v += v;
    else out.push({ t: 'text', v });
  };
  let at = 0;
  for (const m of src.matchAll(INLINE)) {
    const start = m.index ?? 0;
    pushText(src.slice(at, start));
    let consumed = m[0];
    if (m[1] !== undefined) {
      const href = safeUrl(m[2]);
      if (href) out.push({ t: 'link', href, v: m[1] });
      else pushText(m[0]);
    } else if (m[3] !== undefined) {
      out.push({ t: 'strong', c: parseInline(m[3]) });
    } else {
      const trail = TRAILING_PUNCT.exec(consumed);
      if (trail) consumed = consumed.slice(0, consumed.length - trail[0].length);
      const href = safeUrl(consumed);
      if (href && consumed) out.push({ t: 'link', href, v: consumed });
      else pushText(consumed);
    }
    at = start + consumed.length;
  }
  pushText(src.slice(at));
  return out;
}

/** 굵게·링크를 뺀 글자만(표 머리 글자를 카드의 "머리 글자:" 로 쓸 때) */
export function inlineText(nodes: readonly Inline[]): string {
  return nodes.map((n) => (n.t === 'text' || n.t === 'link' ? n.v : n.t === 'strong' ? inlineText(n.c) : ' ')).join('');
}

// ── 표 ───────────────────────────────────────────────

/** | 로 시작하는 줄인가(표 줄 후보) */
export const isTableLine = (line: string): boolean => line.trim().startsWith('|');

/** 표 한 줄을 칸 글자로 나눈다. 앞뒤 | 는 떼고, \| 는 칸 안의 | 글자다. */
export function splitTableRow(line: string): string[] {
  let s = line.trim();
  if (s.startsWith('|')) s = s.slice(1);
  if (s.endsWith('|') && !s.endsWith('\\|')) s = s.slice(0, -1);
  return s.split(/(?<!\\)\|/).map((c) => c.replace(/\\\|/g, '|').trim());
}

const SEPARATOR_CELL = /^:?-+:?$/;
/** 나눔 줄(| --- | --- |)인가. 칸 수가 머리 줄과 같아야 한다. */
export function isTableSeparator(line: string, columns: number): boolean {
  if (!isTableLine(line)) return false;
  const cells = splitTableRow(line);
  return cells.length === columns && cells.every((c) => SEPARATOR_CELL.test(c));
}

/** 칸 글자 하나를 표 줄에 넣을 모양으로: 줄바꿈은 빈칸, | 는 \| */
function tableCell(text: string): string {
  return text.replace(/\s+/g, ' ').trim().replace(/\|/g, '\\|');
}

/** 머리 줄 + 자료 줄을 본문 표 글자로(관리자 표 넣기가 쓴다). 칸 수는 머리 줄에 맞춘다. */
export function tableMarkdown(head: readonly string[], rows: readonly (readonly string[])[]): string {
  const n = Math.max(1, head.length);
  const line = (cells: readonly string[]) => `| ${Array.from({ length: n }, (_, i) => tableCell(cells[i] ?? '')).join(' | ')} |`;
  return [line(head), line(Array.from({ length: n }, () => '---')), ...rows.map(line)].join('\n');
}

export interface TableText {
  head: string[];
  rows: string[][];
}

/** 본문 글자에서 at 자리(커서)가 든 표의 범위와 칸 글자. 표 안이 아니면 null. 관리자 표 고치기가 쓴다. */
export function tableAt(src: string, at: number): (TableText & { start: number; end: number }) | null {
  const lines = src.split('\n');
  const starts: number[] = [];
  let pos = 0;
  for (const l of lines) {
    starts.push(pos);
    pos += l.length + 1;
  }
  // 커서가 든 줄(줄 끝, 줄바꿈 바로 앞도 그 줄)
  let cursorLine = 0;
  while (cursorLine < lines.length - 1 && at > starts[cursorLine] + lines[cursorLine].length) cursorLine += 1;
  if (!isTableLine(lines[cursorLine] ?? '')) return null;
  let first = cursorLine;
  while (first > 0 && isTableLine(lines[first - 1])) first -= 1;
  let last = cursorLine;
  while (last < lines.length - 1 && isTableLine(lines[last + 1])) last += 1;
  const head = splitTableRow(lines[first]);
  if (first + 1 > last || !isTableSeparator(lines[first + 1], head.length)) return null;
  const rows = lines.slice(first + 2, last + 1).map((l) => fit(splitTableRow(l), head.length, ''));
  return { head, rows, start: starts[first], end: starts[last] + lines[last].length };
}

function fit<T>(cells: T[], n: number, empty: T): T[] {
  return Array.from({ length: n }, (_, i) => cells[i] ?? empty);
}

export interface ParsedBody {
  blocks: Block[];
  /** 본문 안에 놓인 본문 이미지(images 칸)의 번호(0부터) */
  placed: Set<number>;
}

const HEADING = /^(#{1,3})\s+(.+)$/;
const BULLET = /^\s*[-*]\s+(.+)$/;
const ORDERED = /^\s*\d+[.)]\s+(.+)$/;
const IMAGE_LINE = /^!\[([^\]\n]*)\]\(([^)\s]+)\)$/;
const IMAGE_REF = /^\[이미지\s*(\d+)\]$/;

export function parseBody(src: string | null | undefined, images: readonly PostImage[] = []): ParsedBody {
  const blocks: Block[] = [];
  const placed = new Set<number>();
  let para: string[] = [];
  let list: { ordered: boolean; items: Inline[][] } | null = null;

  const flushPara = () => {
    if (!para.length) return;
    const c: Inline[] = [];
    para.forEach((line, i) => {
      if (i > 0) c.push({ t: 'br' });
      c.push(...parseInline(line));
    });
    blocks.push({ t: 'p', c });
    para = [];
  };
  const flushList = () => {
    if (list) blocks.push({ t: 'list', ...list });
    list = null;
  };
  const flush = () => {
    flushPara();
    flushList();
  };

  const lines = (src ?? '').replace(/\r\n?/g, '\n').split('\n');
  for (let i = 0; i < lines.length; i += 1) {
    const raw = lines[i];
    const line = raw.trim();
    if (line === '') {
      flush();
      continue;
    }
    // 표: 머리 줄 + 나눔 줄이 있어야 표다(없으면 아래로 내려가 글자로 보인다).
    if (isTableLine(line)) {
      const headCells = splitTableRow(line);
      if (i + 1 < lines.length && isTableSeparator(lines[i + 1], headCells.length)) {
        flush();
        const rows: Inline[][][] = [];
        i += 2;
        while (i < lines.length && isTableLine(lines[i])) {
          rows.push(fit(splitTableRow(lines[i]), headCells.length, '').map(parseInline));
          i += 1;
        }
        i -= 1;
        blocks.push({ t: 'table', head: headCells.map(parseInline), rows });
        continue;
      }
    }
    const heading = HEADING.exec(line);
    if (heading) {
      flush();
      blocks.push({ t: 'h', level: heading[1].length === 3 ? 3 : 2, c: parseInline(heading[2]) });
      continue;
    }
    const image = IMAGE_LINE.exec(line);
    const imageUrl = image ? safeUrl(image[2]) : null;
    if (image && imageUrl) {
      flush();
      // 본문 이미지(images 칸)와 같은 주소면 그 자리에 놓인 것으로 본다(아래에 다시 붙이지 않음).
      const known = images.findIndex((img) => img.url === imageUrl);
      if (known >= 0) placed.add(known);
      const size = known >= 0 ? { width: images[known].width, height: images[known].height } : {};
      blocks.push({ t: 'img', src: imageUrl, alt: image[1].trim(), ...size });
      continue;
    }
    const ref = IMAGE_REF.exec(line);
    const refIndex = ref ? Number(ref[1]) - 1 : -1;
    if (ref && images[refIndex]) {
      flush();
      const img = images[refIndex];
      blocks.push({ t: 'img', src: img.url, alt: img.alt, width: img.width, height: img.height });
      placed.add(refIndex);
      continue;
    }
    const bullet = BULLET.exec(raw);
    const ordered = bullet ? null : ORDERED.exec(raw);
    if (bullet || ordered) {
      flushPara();
      const isOrdered = Boolean(ordered);
      if (list && list.ordered !== isOrdered) flushList();
      list ??= { ordered: isOrdered, items: [] };
      list.items.push(parseInline((bullet ?? ordered)![1].trim()));
      continue;
    }
    flushList();
    para.push(line);
  }
  flush();
  return { blocks, placed };
}

/** 본문에 놓이지 않은 본문 이미지(본문 아래에 순서대로 붙일 것). */
export function remainingImages(images: readonly PostImage[], placed: ReadonlySet<number>): PostImage[] {
  return images.filter((_, i) => !placed.has(i));
}

// ── 빌드: 이스케이프한 HTML 문자열 ─────────────────────────

export function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const LINK_ATTRS = 'rel="noopener noreferrer nofollow" target="_blank"';

function inlineHtml(nodes: readonly Inline[]): string {
  return nodes
    .map((n) => {
      switch (n.t) {
        case 'text':
          return escapeHtml(n.v);
        case 'br':
          return '<br>';
        case 'strong':
          return `<strong>${inlineHtml(n.c)}</strong>`;
        case 'link':
          return `<a href="${escapeHtml(n.href)}" ${LINK_ATTRS}>${escapeHtml(n.v)}</a>`;
      }
    })
    .join('');
}

export function figureHtml(img: { src: string; alt: string; width?: number; height?: number }): string {
  const size = img.width && img.height ? ` width="${img.width}" height="${img.height}"` : '';
  const caption = img.alt ? `<figcaption>${escapeHtml(img.alt)}</figcaption>` : '';
  return `<figure class="post-figure"><img src="${escapeHtml(img.src)}" alt="${escapeHtml(img.alt)}"${size} loading="lazy" decoding="async">${caption}</figure>`;
}

/**
 * 표: 넓은 화면은 보통 표, 휴대폰은 줄마다 카드(CSS 만, PostArticle.astro). 첫 칸은 줄 머리(카드 제목),
 * 나머지 칸은 data-label(머리 글자)을 카드에서 "머리 글자: 값"으로 보인다.
 * 카드 모양(display: block)에서도 화면 읽기 도구가 표·머리 관계를 읽도록 role 을 함께 적는다.
 */
export function tableHtml(b: Extract<Block, { t: 'table' }>): string {
  const labels = b.head.map((c) => escapeHtml(inlineText(c).replace(/\s+/g, ' ').trim()));
  const head = b.head.map((c) => `<th scope="col" role="columnheader">${inlineHtml(c)}</th>`).join('');
  const rows = b.rows
    .map(
      (r) =>
        `<tr role="row">${r
          .map((c, i) =>
            i === 0
              ? `<th scope="row" role="rowheader" data-label="${labels[i]}">${inlineHtml(c)}</th>`
              : `<td role="cell" data-label="${labels[i]}">${inlineHtml(c)}</td>`,
          )
          .join('')}</tr>`,
    )
    .join('');
  return `<table class="post-table" role="table"><thead role="rowgroup"><tr role="row">${head}</tr></thead><tbody role="rowgroup">${rows}</tbody></table>`;
}

export function blocksToHtml(blocks: readonly Block[]): string {
  return blocks
    .map((b) => {
      switch (b.t) {
        case 'p':
          return `<p>${inlineHtml(b.c)}</p>`;
        case 'h':
          return `<h${b.level}>${inlineHtml(b.c)}</h${b.level}>`;
        case 'list': {
          const tag = b.ordered ? 'ol' : 'ul';
          return `<${tag}>${b.items.map((item) => `<li>${inlineHtml(item)}</li>`).join('')}</${tag}>`;
        }
        case 'img':
          return figureHtml(b);
        case 'table':
          return tableHtml(b);
      }
    })
    .join('\n');
}

/** 빌드 시 정적 페이지용: 본문 HTML + 본문 아래 이미지. */
export function bodyToHtml(src: string | null | undefined, images: readonly PostImage[] = []): { body: string; gallery: string } {
  const { blocks, placed } = parseBody(src, images);
  const rest = remainingImages(images, placed);
  return {
    body: blocksToHtml(blocks),
    gallery: rest.map((img) => figureHtml({ src: img.url, alt: img.alt, width: img.width, height: img.height })).join('\n'),
  };
}

// ── 브라우저: DOM 으로 그리기(textContent 만) ─────────────────

function inlineDom(doc: Document, parent: HTMLElement, nodes: readonly Inline[]): void {
  for (const n of nodes) {
    if (n.t === 'text') parent.append(doc.createTextNode(n.v));
    else if (n.t === 'br') parent.append(doc.createElement('br'));
    else if (n.t === 'strong') {
      const el = doc.createElement('strong');
      inlineDom(doc, el, n.c);
      parent.append(el);
    } else {
      const a = doc.createElement('a');
      a.href = n.href;
      a.rel = 'noopener noreferrer nofollow';
      a.target = '_blank';
      a.textContent = n.v;
      parent.append(a);
    }
  }
}

export function figureDom(doc: Document, img: { src: string; alt: string; width?: number; height?: number }): HTMLElement {
  const figure = doc.createElement('figure');
  figure.className = 'post-figure';
  const el = doc.createElement('img');
  el.src = img.src;
  el.alt = img.alt;
  if (img.width && img.height) {
    el.width = img.width;
    el.height = img.height;
  }
  el.loading = 'lazy';
  el.decoding = 'async';
  figure.append(el);
  if (img.alt) {
    const cap = doc.createElement('figcaption');
    cap.textContent = img.alt;
    figure.append(cap);
  }
  return figure;
}

/** tableHtml 과 같은 모양(브라우저, textContent 만) */
export function tableDom(doc: Document, b: Extract<Block, { t: 'table' }>): HTMLElement {
  const labels = b.head.map((c) => inlineText(c).replace(/\s+/g, ' ').trim());
  const el = (tag: string, attrs: Record<string, string>) => {
    const e = doc.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
    return e;
  };
  const table = el('table', { class: 'post-table', role: 'table' });
  const thead = el('thead', { role: 'rowgroup' });
  const headRow = el('tr', { role: 'row' });
  for (const c of b.head) {
    const th = el('th', { scope: 'col', role: 'columnheader' });
    inlineDom(doc, th, c);
    headRow.append(th);
  }
  thead.append(headRow);
  const tbody = el('tbody', { role: 'rowgroup' });
  for (const r of b.rows) {
    const tr = el('tr', { role: 'row' });
    r.forEach((c, i) => {
      const cell =
        i === 0 ? el('th', { scope: 'row', role: 'rowheader', 'data-label': labels[i] }) : el('td', { role: 'cell', 'data-label': labels[i] });
      inlineDom(doc, cell, c);
      tr.append(cell);
    });
    tbody.append(tr);
  }
  table.append(thead, tbody);
  return table;
}

export function blocksDom(doc: Document, blocks: readonly Block[]): HTMLElement[] {
  return blocks.map((b) => {
    if (b.t === 'img') return figureDom(doc, b);
    if (b.t === 'table') return tableDom(doc, b);
    if (b.t === 'list') {
      const list = doc.createElement(b.ordered ? 'ol' : 'ul');
      for (const item of b.items) {
        const li = doc.createElement('li');
        inlineDom(doc, li, item);
        list.append(li);
      }
      return list;
    }
    const el = doc.createElement(b.t === 'h' ? `h${b.level}` : 'p');
    inlineDom(doc, el, b.c);
    return el;
  });
}

/** 본문(body)과 본문 아래 이미지(gallery) 칸을 채운다. 둘 다 비면 false. */
export function renderBody(
  body: HTMLElement,
  gallery: HTMLElement | null,
  src: string | null | undefined,
  images: readonly PostImage[] = [],
): boolean {
  const doc = body.ownerDocument;
  const { blocks, placed } = parseBody(src, images);
  body.replaceChildren(...blocksDom(doc, blocks));
  const rest = remainingImages(images, placed);
  gallery?.replaceChildren(...rest.map((img) => figureDom(doc, { src: img.url, alt: img.alt, width: img.width, height: img.height })));
  return blocks.length > 0 || rest.length > 0;
}

