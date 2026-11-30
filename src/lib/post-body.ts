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
  | { t: 'img'; src: string; alt: string; width?: number; height?: number };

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

  for (const raw of (src ?? '').replace(/\r\n?/g, '\n').split('\n')) {
    const line = raw.trim();
    if (line === '') {
      flush();
      continue;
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

export function blocksDom(doc: Document, blocks: readonly Block[]): HTMLElement[] {
  return blocks.map((b) => {
    if (b.t === 'img') return figureDom(doc, b);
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

