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
 *   [이미지 2 3 4]    사진 묶음: 띄어 쓴 번호들(계획서 Kc7Lq2Wx9Tn4Rb8 8-1). 없는 번호는 건너뛰고, 한 묶음 안 같은 사진은 한 번만.
 *   [이미지 1]        빈 줄 없이 이어진 사진 줄(위 두 꼴 · 그림 줄 모두)도 한 묶음이다. 남은 장이 1장이면 지금처럼 한 장.
 *   [이미지 2]        묶음은 격자(2 · 3 · 4 · 5장 이상)로 그리고, 사진을 누르면 크게 본다(components/posts/lightbox.ts). 빈 줄로 나누면 따로.
 *   | 머리 | 머리 |      표: 첫 줄은 머리 줄, 둘째 줄은 나눔 줄(| --- | --- |), 그 아래 줄마다 자료 줄.
 *   | --- | --- |      칸 병합 없음. 칸 안에서는 굵게·링크만. 칸 글자의 | 는 \| 로 적는다.
 *   | 값 | 값 |        자료 줄의 칸 수는 머리 줄에 맞춘다(모자라면 빈 칸, 넘치면 버림). 나눔 줄이 없으면 표가 아니라 글자다.
 *   ::: 명단: 제목     접는 명단: 여는 줄 + 바로 아래 표(2~4칸) + 닫는 줄(:::). 제목을 누르면 표가 펼쳐진다(<details>).
 *   | 이름 | … |        "::: 명단 펼침: 제목" 이면 처음부터 펼쳐 둔다. 표는 휴대폰에서도 카드가 아니라 촘촘한 표로 보인다
 *   :::                (긴 명단 — W-HUB 내신 우수자 명단, supabase/functions/whub-ingest/render.ts). 모양이 맞지 않으면 여는 줄 · 닫는 줄은 글자, 표는 보통 표.
 *                      명단의 제목 · 머리 · 칸은 글자 한 덩이로만 그린다(**굵게** · *기울임* · [링크](주소) · 맨 주소 모두 글자 그대로).
 *   ::: 문항표: 제목   접는 문항표(W-HUB 내신분석): 여는 줄 + 바로 아래 표(4~5칸 — 번호 · 난이도 · 유형 · 단원 · 메모) + 닫는 줄. 늘 접어 둔다.
 *                      칸 글자는 명단처럼 글자 그대로. 휴대폰에서는 메모가 그 문항 줄 아래로 내려간다(가로로 넘치지 않음).
 *
 * 평범한 글자만 넣어도 문단·줄바꿈 그대로 읽힌다. 본문에 넣지 않은 본문 이미지는 본문 아래에 순서대로 붙는다.
 * 같은 해석 결과(parseBody)를 빌드(bodyToHtml, 문자열 이스케이프)와 브라우저(renderBody, textContent)가 그린다.
 */
import { safeUrl, type PostImage } from './posts.ts';
import { questionsOf, rosterOf, splitTableRow, tableSpans } from './body-table.ts';
import { dateNodes, dateParts } from './date-parts.ts';
import { bundleCells, type BundleCell } from './bundle-cells.ts';
import { checkedThumb } from './image-thumb.ts';

export { isTableLine, isTableSeparator, splitTableRow, tableSpans } from './body-table.ts';

export type Inline =
  | { t: 'text'; v: string }
  | { t: 'br' }
  | { t: 'strong'; c: Inline[] }
  | { t: 'link'; href: string; v: string };

/** 사진 묶음의 한 장. thumb 는 검사를 통과한 작은 판 주소만(checkedThumb) */
export interface GalleryItem {
  src: string;
  alt: string;
  width?: number;
  height?: number;
  thumb?: string;
}

export type Block =
  | { t: 'p'; c: Inline[] }
  | { t: 'h'; level: 2 | 3; c: Inline[] }
  | { t: 'list'; ordered: boolean; items: Inline[][] }
  | { t: 'img'; src: string; alt: string; width?: number; height?: number }
  /** 사진 묶음(2장 이상). 1장이면 parseBody 가 img 로 바꾼다 */
  | { t: 'gallery'; items: GalleryItem[] }
  /** 머리 줄 1줄 + 자료 줄. 모든 줄의 칸 수는 head.length 와 같다. */
  | { t: 'table'; head: Inline[][]; rows: Inline[][][] }
  /** 접는 명단(제목 + 표 하나). open: 처음부터 펼침 */
  | { t: 'roster'; title: Inline[]; open: boolean; table: { t: 'table'; head: Inline[][]; rows: Inline[][][] } }
  /** 접는 문항표(제목 + 4~5칸 표) */
  | { t: 'questions'; title: Inline[]; table: { t: 'table'; head: Inline[][]; rows: Inline[][][] } };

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

/** 글자 한 덩이(꾸밈 · 링크 해석 없음). 빈 글자는 빈 칸 */
const plainInline = (s: string): Inline[] => (s ? [{ t: 'text', v: s }] : []);

/** 굵게·링크를 뺀 글자만(표 머리 글자를 카드의 "머리 글자:" 로 쓸 때) */
export function inlineText(nodes: readonly Inline[]): string {
  return nodes.map((n) => (n.t === 'text' || n.t === 'link' ? n.v : n.t === 'strong' ? inlineText(n.c) : ' ')).join('');
}

// ── 표 ───────────────────────────────────────────────

// 표 줄 판정(isTableLine · splitTableRow · isTableSeparator · tableSpans)은 body-table.ts 한 곳.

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

/**
 * 본문 글자에서 at 자리(커서)가 든 표의 범위와 칸 글자. 표 안이 아니면 null. 관리자 표 고치기가 쓴다.
 * 표를 찾는 규칙은 본문 해석(parseBody)과 같다(tableSpans) — 바로 위가 | 로 시작하는 글줄이어도 방문자 화면에서 표이면 찾는다.
 * 자료 줄의 칸이 머리 줄보다 많으면 그 칸 글자를 버리지 않고 rows 에 그대로 둔다(extra: 넘친 칸이 있는 줄 수).
 * 방문자 화면에는 넘친 칸이 보이지 않지만, 고칠 때 확인 없이 지우지 않기 위해서다(2026-12-07 채점 R4).
 */
export function tableAt(src: string, at: number): (TableText & { start: number; end: number; extra: number }) | null {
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
  const span = tableSpans(lines).find((sp) => sp.head <= cursorLine && cursorLine <= sp.end);
  if (!span) return null;
  const head = splitTableRow(lines[span.head]);
  const raw = lines.slice(span.head + 2, span.end + 1).map(splitTableRow);
  const extra = raw.filter((r) => r.length > head.length && r.slice(head.length).some((c) => c !== '')).length;
  const rows = raw.map((r) => (r.length > head.length && r.slice(head.length).some((c) => c !== '') ? r : fit(r, head.length, '')));
  return { head, rows, start: starts[span.head], end: starts[span.end] + lines[span.end].length, extra };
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
/** [이미지 2] · [이미지 2 3 4](띄어 쓴 번호) · 비슷한 꼴 [이미지 1, 2] · [이미지 1,2,3] · [이미지 1 2 ](닫는 괄호 앞 빈칸) */
const IMAGE_REF = /^\[이미지\s*(\d+(?:(?:\s*,\s*|\s+)\d+)*)\s*\]$/;
/** 글 화면이 사진 자리로 읽는 꼴인가(한 장 [이미지 2] · 묶음 [이미지 1 2] · [이미지 1, 2]) — 공개 전 검사(admin/publish-check.ts)가 같은 규칙으로 자리표시에서 뺀다 */
export const isImageRef = (s: string): boolean => IMAGE_REF.test(s);
/**
 * 한 줄 전체가 [이미지 …] 꼴인데 위 꼴로 해석하지 못한 줄([이미지 1 -2 3] · [이미지 ] · [이미지]): 방문자 화면에 글자로 드러내지 않는다(그리지 않음).
 * 꼴은 맞고 번호만 없는 줄([이미지 99] · [이미지 77 88])은 지금처럼 글자로 남긴다 — 사진을 빼면 본문 번호가 남는 것을 미리보기에서
 * 글 쓴 사람이 보게 하는 지금 규칙(posts.test.ts "[이미지 9]")이고, 관리자 본문 검사에는 없는 번호 경고가 없어 숨기면 실수가 보이지 않는다.
 */
const IMAGE_REF_LIKE = /^\[이미지[^\]]*\]$/;

// ── 작은 판(thumb) 검사 ─────────────────────────────────
// 규칙 · 까닭은 image-thumb.ts(센터 이야기 카드도 같은 검사를 쓴다 — 카드 스크립트가 이 파일을 끌어오지 않게 따로 둠).
export { checkedThumb };
/** 작은 판 긴 변(src/lib/admin/media.ts THUMB_EDGE 와 같은 값) */
export const THUMB_EDGE = 800;

/** 본문 이미지(images 칸) 한 장 → 묶음 한 장 */
export function galleryItem(img: PostImage): GalleryItem {
  const thumb = checkedThumb(img);
  return { src: img.url, alt: img.alt, width: img.width, height: img.height, ...(thumb ? { thumb } : {}) };
}

/**
 * 묶음 → 블록: 0장은 없음, 1장은 지금과 같은 한 장(img — 작은 판은 쓰지 않음), 2장 이상은 묶음.
 * dedupe: 묶음 안 같은 주소는 한 번만(계획서 8-1). 해석(parseBody)은 그대로 두고 묶음으로 그릴 때(keepImages) 거른다 —
 * 묶음을 쓰지 않는 글(unbundle)은 옛 글처럼 같은 사진 줄을 두 번 그린다.
 */
function galleryBlock(all: GalleryItem[], dedupe = true): Block | null {
  const items = dedupe ? all.filter((it, i) => all.findIndex((o) => o.src === it.src) === i) : all;
  if (items.length === 0) return null;
  if (items.length > 1) return { t: 'gallery', items };
  const { src, alt, ...rest } = items[0];
  const size = 'width' in rest || 'height' in rest ? { width: rest.width, height: rest.height } : {};
  return { t: 'img', src, alt, ...size };
}

/** 묶음을 한 장씩으로 푼다(묶음을 쓰지 않는 글 — 공지사항 · 입시정보, post-template.ts postBlocks). 지금과 같은 마크업 */
export function unbundle(blocks: readonly Block[]): Block[] {
  return blocks.flatMap((b) => (b.t === 'gallery' ? b.items.map((it) => galleryBlock([it], false)!) : [b]));
}

/**
 * 본문 그림 중 keep 이 받는 주소만 남긴다(센터 이야기 거르기, post-template.ts postBlocks). 묶음 안 장도 하나씩 보고,
 * 남은 장이 1장이면 한 장, 0장이면 묶음째 뺀다.
 */
export function keepImages(blocks: readonly Block[], keep: (src: string) => boolean): Block[] {
  const out: Block[] = [];
  for (const b of blocks) {
    if (b.t === 'img') {
      if (keep(b.src)) out.push(b);
    } else if (b.t === 'gallery') {
      const g = galleryBlock(b.items.filter((it) => keep(it.src)));
      if (g) out.push(g);
    } else out.push(b);
  }
  return out;
}

export interface ParseOptions {
  /**
   * 빈 줄 없이 이어진 사진 줄을 한 묶음으로 합칠지(기본 true). false 면 줄마다 따로 — [이미지 2 3] 한 줄만 묶음(학습노트 · 우수일기,
   * post-template.ts bundleMode 'explicit').
   */
  joinLines?: boolean;
}

export function parseBody(src: string | null | undefined, images: readonly PostImage[] = [], options: ParseOptions = {}): ParsedBody {
  const joinLines = options.joinLines ?? true;
  const blocks: Block[] = [];
  const placed = new Set<number>();
  let para: string[] = [];
  let list: { ordered: boolean; items: Inline[][] } | null = null;
  /** 지금 이어 붙는 사진 묶음과 그 마지막 줄 번호 */
  let group: Extract<Block, { t: 'gallery' }> | null = null;
  let lastImageLine = -2;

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
  // 표 범위는 관리자 표 고치기(tableAt) · 목록 설명(plainText)과 같은 함수로 찾는다(body-table.ts).
  const spans = new Map(tableSpans(lines).map((sp) => [sp.head, sp.end]));
  for (let i = 0; i < lines.length; i += 1) {
    const raw = lines[i];
    const line = raw.trim();
    if (line === '') {
      flush();
      continue;
    }
    // 접는 명단: 여는 줄 바로 아래가 표(2~4칸)이고, 표 바로 아래가 닫는 줄일 때만(아니면 여는 줄은 글자) — 목록 설명과 같은 판정(body-table.ts rosterOf).
    const rosterEnd = spans.get(i + 1);
    const roster = rosterEnd === undefined ? null : rosterOf(lines, { head: i + 1, end: rosterEnd });
    const questions = rosterEnd === undefined ? null : questionsOf(lines, { head: i + 1, end: rosterEnd });
    if ((roster || questions) && rosterEnd !== undefined) {
      const headCells = splitTableRow(lines[i + 1]);
      flush();
      // 명단 칸은 글자 한 덩이로만 그린다(굵게 · 링크 · 맨 주소 자동 링크 없음) — 바깥에서 받은 칸 글자가 링크 · 꾸밈이 되지 않게
      const rows = lines.slice(i + 3, rosterEnd + 1).map((l) => fit(splitTableRow(l), headCells.length, '').map(plainInline));
      const table = { t: 'table' as const, head: headCells.map(plainInline), rows };
      if (roster) blocks.push({ t: 'roster', title: plainInline(roster.title), open: roster.open, table });
      else blocks.push({ t: 'questions', title: plainInline(questions ?? ''), table });
      i = rosterEnd + 1;
      continue;
    }
    // 표: 머리 줄 + 나눔 줄이 있어야 표다(없으면 아래로 내려가 글자로 보인다).
    const tableEnd = spans.get(i);
    if (tableEnd !== undefined) {
      flush();
      const headCells = splitTableRow(line);
      const rows = lines.slice(i + 2, tableEnd + 1).map((l) => fit(splitTableRow(l), headCells.length, '').map(parseInline));
      blocks.push({ t: 'table', head: headCells.map(parseInline), rows });
      i = tableEnd;
      continue;
    }
    const heading = HEADING.exec(line);
    if (heading) {
      flush();
      blocks.push({ t: 'h', level: heading[1].length === 3 ? 3 : 2, c: parseInline(heading[2]) });
      continue;
    }
    // 그림 줄 · [이미지 N …] 줄: 빈 줄 없이 이어지면 한 묶음. 1장 묶음은 끝에서 한 장(img)으로(같은 주소 거르기는 keepImages).
    const image = IMAGE_LINE.exec(line);
    const imageUrl = image ? safeUrl(image[2]) : null;
    const ref = image ? null : IMAGE_REF.exec(line);
    const refs = ref
      ? ref[1]
          .split(/[\s,]+/)
          .map((n) => Number(n) - 1)
          .filter((n) => images[n])
      : [];
    if ((image && imageUrl) || refs.length) {
      const items: GalleryItem[] = [];
      if (image && imageUrl) {
        // 본문 이미지(images 칸)와 같은 주소면 그 자리에 놓인 것으로 본다(아래에 다시 붙이지 않음).
        const known = images.findIndex((img) => img.url === imageUrl);
        if (known >= 0) placed.add(known);
        const size = known >= 0 ? { width: images[known].width, height: images[known].height } : {};
        const thumb = known >= 0 ? checkedThumb(images[known]) : undefined;
        items.push({ src: imageUrl, alt: image[1].trim(), ...size, ...(thumb ? { thumb } : {}) });
      }
      for (const n of refs) {
        items.push(galleryItem(images[n]));
        placed.add(n);
      }
      if (!(joinLines && group && lastImageLine === i - 1 && blocks[blocks.length - 1] === group)) {
        flush();
        group = { t: 'gallery', items: [] };
        blocks.push(group);
      }
      group.items.push(...items);
      lastImageLine = i;
      continue;
    }
    // 해석하지 못한 [이미지 …] 줄은 그리지 않는다(꼴은 맞고 번호만 없는 줄은 아래로 내려가 글자)
    if (!ref && IMAGE_REF_LIKE.test(line)) continue;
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
  // 1장 묶음은 지금과 같은 한 장으로(옛 글 [이미지 N] 한 줄 · 그림 줄 한 줄은 마크업이 바뀌지 않는다)
  return { blocks: blocks.flatMap((b) => (b.t === 'gallery' ? (galleryBlock(b.items, false) ?? []) : [b])), placed };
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

/** 본문의 날짜 덩어리(date-parts.ts, 모양은 PostArticle.astro .post-day) */
const DAY_CLASS = 'post-day';

const LINK_ATTRS = 'rel="noopener noreferrer nofollow" target="_blank"';

function inlineHtml(nodes: readonly Inline[]): string {
  return nodes
    .map((n) => {
      switch (n.t) {
        case 'text':
          return dateParts(n.v)
            .map((p) => (p.date ? `<span class="${DAY_CLASS}">${escapeHtml(p.v)}</span>${p.gap ? '<wbr>' : ''}` : escapeHtml(p.v)))
            .join('');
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

// ── 사진 묶음(계획서 Kc7Lq2Wx9Tn4Rb8 8-2) ─────────────────────
// 6칸 격자(PostArticle.astro .post-bundle). 칸 모양은 장수로 정한다 — 한 곳(bundleCells)에서 정해 빌드 · 브라우저가 같은 마크업을 낸다.
//   2장: 반 · 반(4:3)                       4장: 2×2(4:3)
//   3장: 360px 위 1장 크게(4:3, 전체 폭 — 학습지 머리가 잘리지 않게) + 아래 2칸 / 768px 이상 3칸 한 줄(4:3)
//   5장 이상: 한 줄 3칸(4:3). 3으로 나눈 나머지가 2면 앞 2장, 1이면 앞 4장을 반 칸(2×2)으로 — 끝 줄이 비지 않고 첫 사진이 가장 크게(채점 #163 권고 6).
// 세로 사진(높이 > 폭 — is-tall): 큰 칸(반 칸 · 첫 칸)에 먼저 놓고(bundleLayout) 다 보이게(contain, 옅은 바탕). 큰 칸이 모자라 3분의 1 칸에
//   들어간 세로 사진은 좁은 띠로 보이지 않게 칸을 채우고 위쪽 기준으로 자른다(cover, 50% 20% — PostArticle.astro).

// 칸 모양 규칙은 bundle-cells.ts 한 곳(방문자 화면에서 못 불러온 사진을 뺀 뒤 다시 나눌 때도 같은 규칙 — components/posts/img-hide.ts)
export { bundleCells, type BundleCell } from './bundle-cells.ts';

const isTall = (it: GalleryItem) => Boolean(it.width && it.height && it.height > it.width);

/**
 * 묶음 칸 배치: 칸 모양(bundleCells)에 사진을 놓는다. 3분의 1 칸이 있는 묶음(5장 이상)은 세로 사진을 큰 칸(반 칸)에 먼저 놓고,
 * 나머지는 글 쓴 차례대로 남은 칸에 놓는다(세로 사진이 없으면 차례 그대로). 크게 보기는 이 차례로 넘긴다.
 */
export function bundleLayout(items: readonly GalleryItem[]): { item: GalleryItem; cell: BundleCell }[] {
  const cells = bundleCells(items.length);
  if (!cells.includes('third')) return items.map((item, i) => ({ item, cell: cells[i] }));
  const big = cells.filter((c) => c !== 'third').length;
  const tall = items.filter(isTall).slice(0, big);
  const order = [...tall, ...items.filter((it) => !tall.includes(it))];
  return order.map((item, i) => ({ item, cell: cells[i] }));
}

/**
 * 칸 모양별 sizes(본문 폭 720px, 휴대폰은 화면 폭 - 40px). 칸은 4:3 이고 사진은 흔히 3:2 라, 칸을 채운 사진은 칸보다 1.125배 넓게 그려진다 —
 * 칸 폭을 그대로 적으면 2배 PC 화면이 10% 작은 파일을 골랐다(PR 392 채점 4).
 */
export const CELL_SIZES: Record<BundleCell, string> = {
  third: '(min-width: 768px) 268px, calc(37.5vw - 18px)',
  half: '(min-width: 768px) 404px, calc(56.25vw - 24px)',
  lead: '(min-width: 768px) 268px, calc(112.5vw - 45px)',
  pair: '(min-width: 768px) 268px, calc(56.25vw - 24px)',
};

/** 묶음 한 장의 그림 속성(순서 고정): 작은 판이 있으면 src 는 작은 판, 크기를 알면 srcset 에 작은 판 · 원본 */
export function bundleImgAttrs(it: GalleryItem, cell: BundleCell): [string, string][] {
  const attrs: [string, string][] = [['src', it.thumb ?? it.src]];
  if (it.thumb && it.width && it.height && Math.max(it.width, it.height) > THUMB_EDGE) {
    const small = Math.round((it.width * THUMB_EDGE) / Math.max(it.width, it.height));
    attrs.push(['srcset', `${it.thumb} ${small}w, ${it.src} ${it.width}w`], ['sizes', CELL_SIZES[cell]]);
  }
  attrs.push(['alt', it.alt]);
  if (it.width && it.height) attrs.push(['width', String(it.width)], ['height', String(it.height)]);
  attrs.push(['loading', 'lazy'], ['decoding', 'async']);
  return attrs;
}

/** 묶음 한 장 링크의 속성(순서 고정). 링크 주소는 원본 — 스크립트가 없으면 원본 그림으로 간다 */
export function bundleLinkAttrs(it: GalleryItem, cell: BundleCell, i: number): [string, string][] {
  const tall = isTall(it) ? ' is-tall' : '';
  return [
    ['class', `post-bundle__item post-bundle__item--${cell}${tall}`],
    ['href', it.src],
    ['data-lb', ''],
    ['aria-label', `사진 ${i + 1} 크게 보기${it.alt ? `: ${it.alt}` : ''}`],
  ];
}

const BUNDLE_LABEL = (n: number) => `사진 ${n}장 묶음`;

const attrHtml = (attrs: readonly [string, string][]) => attrs.map(([k, v]) => (v === '' ? ` ${k}=""` : ` ${k}="${escapeHtml(v)}"`)).join('');

export function bundleHtml(items: readonly GalleryItem[]): string {
  const links = bundleLayout(items)
    .map(({ item: it, cell }, i) => `<a${attrHtml(bundleLinkAttrs(it, cell, i))}><img${attrHtml(bundleImgAttrs(it, cell))}></a>`)
    .join('');
  return `<div class="post-bundle" role="group" aria-label="${escapeHtml(BUNDLE_LABEL(items.length))}">${links}</div>`;
}

/** 본문 아래 사진 칸: 묶음으로(센터 이야기 2장 이상) 또는 지금처럼 한 장씩 */
export function galleryHtml(images: readonly PostImage[], bundle: boolean): string {
  if (bundle && images.length > 1) return bundleHtml(images.map(galleryItem));
  return images.map((img) => figureHtml({ src: img.url, alt: img.alt, width: img.width, height: img.height })).join('\n');
}

/**
 * 표: 넓은 화면은 보통 표, 휴대폰은 줄마다 카드(CSS 만, PostArticle.astro). 첫 칸은 줄 머리(카드 제목),
 * 나머지 칸은 data-label(머리 글자)을 카드에서 "머리 글자: 값"으로 보인다.
 * 첫 칸이 숫자뿐이면(차시 · 순서) 카드 제목이 "1"만 남아 무슨 수인지 알 수 없다 — data-num 을 붙여 카드에서 "차시 1"로 보인다(CSS 만).
 * 카드 모양(display: block)에서도 화면 읽기 도구가 표·머리 관계를 읽도록 role 을 함께 적는다.
 */
const numberOnly = (c: Inline[]): boolean => /^\d+$/.test(inlineText(c).trim());

/**
 * 넓은 화면 표에서 줄을 나누지 않을 짧은 숫자 칸("16:00~17:30" · "20명" · "12") — 옆 칸에 아주 긴 낱말이 있으면 "17:3 / 0"처럼 숫자 가운데가 끊겼다(PR 399 채점).
 * 그런 칸들의 폭을 어림해 표가 글 밖으로 나갈 것 같으면 아무 칸도 묶지 않는다: 표를 표로 그리는 가장 좁은 글 폭(768px 화면의 바로 보기 창 608px)에서
 * 묶지 않는 칸마다 두 글자쯤(TEXT_COL)을 남긴 것까지. 글자 폭은 15px 본문 글꼴을 잰 값(숫자 8.9 · 쌍점 3.8 · 물결 9.4 · 한글 13).
 */
const TABLE_MIN = 608;
const TEXT_COL = 50;
const cellWidth = (c: Inline[]): number => {
  const t = inlineText(c).trim();
  return /\d/.test(t) && [...t].length <= 12 ? 20 + [...t].reduce((n, x) => n + (x > '\u02ff' ? 13.5 : /[\s:.,'()]/.test(x) ? 5.2 : /[a-z\d]/.test(x) ? 9 : 11), 0) : 0;
};
function shortCell(b: Extract<Block, { t: 'table' }>): (c: Inline[]) => boolean {
  const sum = b.head.reduce((n, _, i) => n + (Math.max(0, ...b.rows.map((r) => (r[i] ? cellWidth(r[i]) : 0))) || TEXT_COL), 0);
  return (c) => sum <= TABLE_MIN && cellWidth(c) > 0;
}

export function tableHtml(b: Extract<Block, { t: 'table' }>): string {
  const labels = b.head.map((c) => escapeHtml(inlineText(c).replace(/\s+/g, ' ').trim()));
  const short = shortCell(b);
  const head = b.head.map((c) => `<th scope="col" role="columnheader">${inlineHtml(c)}</th>`).join('');
  const rows = b.rows
    .map(
      (r) =>
        `<tr role="row">${r
          .map((c, i) =>
            i === 0
              ? `<th scope="row" role="rowheader" data-label="${labels[i]}"${numberOnly(c) ? ' data-num=""' : ''}${short(c) ? ' data-short=""' : ''}>${inlineHtml(c)}</th>`
              : `<td role="cell" data-label="${labels[i]}"${short(c) ? ' data-short=""' : ''}>${inlineHtml(c)}</td>`,
          )
          .join('')}</tr>`,
    )
    .join('');
  return `<table class="post-table" role="table"><thead role="rowgroup"><tr role="row">${head}</tr></thead><tbody role="rowgroup">${rows}</tbody></table>`;
}

/**
 * 접는 명단: <details> 제목 줄 + 촘촘한 표(휴대폰에서도 표 — 카드로 바꾸지 않는다, PostArticle.astro .post-roster).
 * 표 밖 상자는 넘침 대비(칸 글자는 줄바꿈되어 보통은 가로로 넘치지 않는다). 첫 칸은 줄 머리(th scope=row).
 */
export function rosterHtml(b: Extract<Block, { t: 'roster' }>): string {
  const head = b.table.head.map((c) => `<th scope="col">${inlineHtml(c)}</th>`).join('');
  const rows = b.table.rows
    .map((r) => `<tr>${r.map((c, i) => (i === 0 ? `<th scope="row">${inlineHtml(c)}</th>` : `<td>${inlineHtml(c)}</td>`)).join('')}</tr>`)
    .join('');
  return `<details class="post-roster"${b.open ? ' open=""' : ''}><summary class="post-roster__head">${inlineHtml(b.title)}</summary><div class="post-roster__box"><table class="post-roster__table"><thead><tr>${head}</tr></thead><tbody>${rows}</tbody></table></div></details>`;
}

/**
 * 접는 문항표: 명단과 같은 접는 상자 안에 문항 표(PostArticle.astro .post-qtable). 휴대폰은 한 문항이 한 줄(번호 · 난이도 · 유형 · 단원)이고
 * 메모는 그 아래 줄로 내려간다 — 줄 모양(display: flex)에서도 화면 읽기 도구가 표로 읽도록 role 을 함께 적는다.
 */
/** 번호 칸에 숫자가 아닌 이름("서답형 1")이 있으면 그 칸을 넓힌다 */
const questionsClass = (b: Extract<Block, { t: 'questions' }>): string =>
  `post-qtable${b.table.rows.some((r) => !/^\d*$/.test(inlineText(r[0] ?? []))) ? ' post-qtable--named' : ''}`;

export function questionsHtml(b: Extract<Block, { t: 'questions' }>): string {
  const head = b.table.head.map((c) => `<th scope="col" role="columnheader">${inlineHtml(c)}</th>`).join('');
  const rows = b.table.rows
    .map((r) => `<tr role="row">${r.map((c, i) => (i === 0 ? `<th scope="row" role="rowheader">${inlineHtml(c)}</th>` : `<td role="cell">${inlineHtml(c)}</td>`)).join('')}</tr>`)
    .join('');
  return `<details class="post-roster"><summary class="post-roster__head">${inlineHtml(b.title)}</summary><div class="post-roster__box"><table class="${questionsClass(b)}" role="table"><thead role="rowgroup"><tr role="row">${head}</tr></thead><tbody role="rowgroup">${rows}</tbody></table></div></details>`;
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
        case 'gallery':
          return bundleHtml(b.items);
        case 'table':
          return tableHtml(b);
        case 'roster':
          return rosterHtml(b);
        case 'questions':
          return questionsHtml(b);
      }
    })
    .join('\n');
}

/** 빌드 시 정적 페이지용: 본문 HTML + 본문 아래 이미지. */
export function bodyToHtml(src: string | null | undefined, images: readonly PostImage[] = []): { body: string; gallery: string } {
  // 글 갈래를 모르는 그리기(지금은 시험만 씀): 묶음 없이 지금처럼 한 장씩 — 글 화면은 post-template.ts postToHtml(bundleMode)
  const parsed = parseBody(src, images);
  const blocks = unbundle(parsed.blocks);
  const rest = remainingImages(images, parsed.placed);
  return {
    body: blocksToHtml(blocks),
    gallery: rest.map((img) => figureHtml({ src: img.url, alt: img.alt, width: img.width, height: img.height })).join('\n'),
  };
}

// ── 브라우저: DOM 으로 그리기(textContent 만) ─────────────────

function inlineDom(doc: Document, parent: HTMLElement, nodes: readonly Inline[]): void {
  for (const n of nodes) {
    if (n.t === 'text') parent.append(...dateNodes(doc, n.v, DAY_CLASS));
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

/** bundleHtml 과 같은 모양(브라우저, 속성 순서까지 같게 setAttribute) */
export function bundleDom(doc: Document, items: readonly GalleryItem[]): HTMLElement {
  const box = doc.createElement('div');
  box.setAttribute('class', 'post-bundle');
  box.setAttribute('role', 'group');
  box.setAttribute('aria-label', BUNDLE_LABEL(items.length));
  bundleLayout(items).forEach(({ item: it, cell }, i) => {
    const a = doc.createElement('a');
    for (const [k, v] of bundleLinkAttrs(it, cell, i)) a.setAttribute(k, v);
    const img = doc.createElement('img');
    for (const [k, v] of bundleImgAttrs(it, cell)) img.setAttribute(k, v);
    a.append(img);
    box.append(a);
  });
  return box;
}

/** galleryHtml 과 같은 모양(브라우저) */
export function galleryDom(doc: Document, images: readonly PostImage[], bundle: boolean): HTMLElement[] {
  if (bundle && images.length > 1) return [bundleDom(doc, images.map(galleryItem))];
  return images.map((img) => figureDom(doc, { src: img.url, alt: img.alt, width: img.width, height: img.height }));
}

/** tableHtml 과 같은 모양(브라우저, textContent 만) */
export function tableDom(doc: Document, b: Extract<Block, { t: 'table' }>): HTMLElement {
  const labels = b.head.map((c) => inlineText(c).replace(/\s+/g, ' ').trim());
  const short = shortCell(b);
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
        i === 0 ? el('th', { scope: 'row', role: 'rowheader', 'data-label': labels[i], ...(numberOnly(c) ? { 'data-num': '' } : {}) }) : el('td', { role: 'cell', 'data-label': labels[i] });
      if (short(c)) cell.setAttribute('data-short', '');
      inlineDom(doc, cell, c);
      tr.append(cell);
    });
    tbody.append(tr);
  }
  table.append(thead, tbody);
  return table;
}

/** rosterHtml 과 같은 모양(브라우저, textContent 만) */
export function rosterDom(doc: Document, b: Extract<Block, { t: 'roster' }>): HTMLElement {
  const el = (tag: string, cls?: string) => {
    const e = doc.createElement(tag);
    if (cls) e.className = cls;
    return e;
  };
  const details = el('details', 'post-roster') as HTMLDetailsElement;
  if (b.open) details.setAttribute('open', '');
  const summary = el('summary', 'post-roster__head');
  inlineDom(doc, summary, b.title);
  const box = el('div', 'post-roster__box');
  const table = el('table', 'post-roster__table');
  const thead = el('thead');
  const headRow = el('tr');
  for (const c of b.table.head) {
    const th = el('th');
    th.setAttribute('scope', 'col');
    inlineDom(doc, th, c);
    headRow.append(th);
  }
  thead.append(headRow);
  const tbody = el('tbody');
  for (const r of b.table.rows) {
    const tr = el('tr');
    r.forEach((c, i) => {
      const cell = el(i === 0 ? 'th' : 'td');
      if (i === 0) cell.setAttribute('scope', 'row');
      inlineDom(doc, cell, c);
      tr.append(cell);
    });
    tbody.append(tr);
  }
  table.append(thead, tbody);
  box.append(table);
  details.append(summary, box);
  return details;
}

/** questionsHtml 과 같은 모양(브라우저, textContent 만) */
export function questionsDom(doc: Document, b: Extract<Block, { t: 'questions' }>): HTMLElement {
  const el = (tag: string, attrs: Record<string, string>, ...kids: HTMLElement[]) => {
    const e = doc.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
    e.append(...kids);
    return e;
  };
  const cell = (tag: string, attrs: Record<string, string>, c: Inline[]) => {
    const e = el(tag, attrs);
    inlineDom(doc, e, c);
    return e;
  };
  const head = el('tr', { role: 'row' }, ...b.table.head.map((c) => cell('th', { scope: 'col', role: 'columnheader' }, c)));
  const rows = b.table.rows.map((r) =>
    el('tr', { role: 'row' }, ...r.map((c, i) => (i === 0 ? cell('th', { scope: 'row', role: 'rowheader' }, c) : cell('td', { role: 'cell' }, c)))),
  );
  const table = el('table', { class: questionsClass(b), role: 'table' }, el('thead', { role: 'rowgroup' }, head), el('tbody', { role: 'rowgroup' }, ...rows));
  return el('details', { class: 'post-roster' }, cell('summary', { class: 'post-roster__head' }, b.title), el('div', { class: 'post-roster__box' }, table));
}

export function blocksDom(doc: Document, blocks: readonly Block[]): HTMLElement[] {
  return blocks.map((b) => {
    if (b.t === 'img') return figureDom(doc, b);
    if (b.t === 'gallery') return bundleDom(doc, b.items);
    if (b.t === 'table') return tableDom(doc, b);
    if (b.t === 'roster') return rosterDom(doc, b);
    if (b.t === 'questions') return questionsDom(doc, b);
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
  const parsed = parseBody(src, images);
  const { placed } = parsed;
  const blocks = unbundle(parsed.blocks);
  body.replaceChildren(...blocksDom(doc, blocks));
  const rest = remainingImages(images, placed);
  gallery?.replaceChildren(...rest.map((img) => figureDom(doc, { src: img.url, alt: img.alt, width: img.width, height: img.height })));
  return blocks.length > 0 || rest.length > 0;
}

