/**
 * 글 페이지 전용 작은 글꼴(빌드 시 생성) — 글 페이지 첫 화면 속도(docs/09 Lighthouse 90+).
 *
 * 글 제목·본문은 관리자가 쓴 아무 글자나 들어오므로, 사이트 공용 조각(src/styles/fonts.css)만으로는 글 하나를 그리려고
 * 제목·본문 글꼴 큰 조각(각 30~60KB) 여러 개를 받아야 해 첫 화면(제목, LCP)이 늦게 그려진다.
 * 그래서 빌드 때 글마다 "그 글에 쓰인 글자만" 든 작은 woff2 두 개를 만들어 글 페이지 head 에 data: 주소로 넣는다
 * (src/lib/post-fonts-subset.js, components/posts/PostFonts.astro).
 *   - TITLE_FAMILY: 제목 글꼴(Pretendard Bold 700, 시안 V2) — 제목(h1)·본문 소제목(h2)·표 머리(휴대폰 600)·예약 상자 제목과 버튼(600).
 *                   설명회·간담회 안내 글은 같은 이름에 500 face(Pretendard Medium, 일정 상자 장소 · 대상)를 하나 더 둔다.
 *   - TEXT_FAMILY : 프리텐다드 400 — 본문·이미지 설명·첨부 이름·이전/다음 글 제목
 * 글꼴 이름은 디자인 채점 D2 허용 목록(scripts/quality/score.mjs ALLOWED_FONTS)의 두 이름만 쓰고 굵기는 face 로 나눈다.
 * 500 face 를 TEXT 가 아니라 TITLE 에 두는 까닭: TEXT 에 두면 굵게(600, strong · h3)가 400 이 아니라 500 face 를 골라
 * 그 조각에 없는 글자를 공용 글꼴로 받는다. TITLE 에서는 600 · 700 이 700 face, 500 만 500 face 를 고른다(CSS 굵기 맞춤 규칙).
 * 각 자리의 font-family 는 이 이름을 먼저 쓰고 없으면 원래 글꼴(var(--f-display)·var(--f-body))로 넘어간다.
 * 대체 주소(…/view/)처럼 이 글꼴이 없는 화면도 같은 모양이다. 같은 원본에서 뽑으므로 글자 모양은 공용 조각과 같다.
 */
import type { Block, Inline } from './post-body.ts';
import { admText } from './post-admission.ts';
import { factsText } from './post-facts.ts';
import { nlText } from './post-newsletter.ts';
import { postBlocks } from './post-template.ts';
import type { Post, PostSummary } from './posts.ts';

/** 제목·소제목 전용 글꼴 이름(PostArticle 의 font-family 와 같다). */
export const TITLE_FAMILY = 'WEIZ Post Title';
/** 본문 전용 글꼴 이름(PostArticle 의 font-family 와 같다). */
export const TEXT_FAMILY = 'WEIZ Post Text';

/** 글에 쓰인 글자(공백 제외, 중복 없이). */
export function codepoints(text: string): number[] {
  const set = new Set<number>();
  for (const ch of text) {
    const cp = ch.codePointAt(0);
    if (cp !== undefined && !/\s/.test(ch)) set.add(cp);
  }
  return [...set].sort((a, b) => a - b);
}

function inlineText(nodes: readonly Inline[]): string {
  return nodes.map((n) => (n.t === 'text' || n.t === 'link' ? n.v : n.t === 'strong' ? inlineText(n.c) : '')).join('');
}

/** 글 페이지에 그려지는 글자를 글꼴별로 나눈다. 틀 요소(반 정보 표 · 예약 상자, post-template.ts)의 글자도 본문 글자에 든다. */
export function postGlyphs(
  post: Pick<Post, 'title' | 'body' | 'images' | 'attachments'> & Partial<Pick<Post, 'template' | 'template_data' | 'type' | 'category'>>,
  neighbors: readonly (Pick<PostSummary, 'title'> | null)[] = [],
  /** 센터 글이면 센터 이름(소식지 소식 카드 제목 위에 보인다). 다른 틀은 쓰지 않는다 */
  centerName: string | null = null,
): { title: string; text: string } {
  // 갈래 · 분류도 넘긴다: 틀 없는 수업 살펴보기 글의 [참고] 상자(post-concept.ts) 글자까지 화면과 같게 모은다
  const drawn = postBlocks({ type: post.type, category: post.category, template: post.template ?? null, template_data: post.template_data ?? null, body: post.body, images: post.images }, { reserveHref: '', centerName });
  // 글 끝 틀 요소(tail — 사진 뒤 예약 상자)의 글자도 넣는다
  const all = [...drawn.blocks, ...drawn.tail];
  const blocks = all.flatMap((b): Block[] => (b.t === 'cta' || b.t === 'newsletter' || b.t === 'event' || b.t === 'facts' || b.t === 'admission' ? [] : b.t === 'classes' || b.t === 'roster' || b.t === 'questions' ? [b.table] : [b]));
  // 접는 명단(post-body.ts): 제목 줄(600)은 제목 글꼴. 표는 위에서 보통 표로 풀어 머리 · 줄 머리 · 칸 글자가 함께 든다
  const rosterTitles = all.flatMap((b) => (b.t === 'roster' || b.t === 'questions' ? [inlineText(b.title)] : []));
  // 요점 상자(post-facts.ts): 배지 · 상자 제목(600)은 제목 글꼴, 이름 · 값은 본문 글꼴 — 소식지처럼 두 글꼴에 모두 넣는다(글자 수가 적다).
  const facts = all.flatMap((b) => (b.t === 'facts' ? [factsText(b.node)] : []));
  // 입시정보 틀 요소(post-admission.ts — 일정 카드 · 안내 줄 · 출처 줄): 카드 제목(600)은 제목 글꼴, 나머지는 본문 글꼴 — 두 글꼴에 모두 넣는다(글자 수가 적다).
  const adm = all.flatMap((b) => (b.t === 'admission' ? [admText(b.node)] : []));
  const cta = all.flatMap((b) => (b.t === 'cta' ? [b.title, b.text, b.label] : []));
  // 소식지(post-newsletter.ts): 숫자 · 소제목 · 주차 표시는 제목 글꼴, 나머지는 본문 글꼴 — 어느 쪽인지 칸마다 나누지 않고 두 글꼴에 모두 넣는다(글자 수가 적다).
  const nl = all.flatMap((b) => (b.t === 'newsletter' ? [nlText(b.node)] : []));
  // 표 머리 줄 · 줄 머리 칸(휴대폰 600)과 예약 상자 제목 · 버튼(600)은 제목 글꼴(Bold)로 그린다 — 본문 글꼴은 400 만 있어 가짜 굵게가 된다.
  const tables = blocks.filter((b): b is Extract<Block, { t: 'table' }> => b.t === 'table');
  const tableHeads = tables.flatMap((tb) => [...tb.head, ...tb.rows.map((r) => r[0] ?? [])].map(inlineText));
  const ctaBold = all.flatMap((b) => (b.t === 'cta' ? [b.title, b.label, '→'] : []));
  const headings = blocks.filter((b): b is Extract<Block, { t: 'h' }> => b.t === 'h');
  const title = [post.title, ...headings.filter((h) => h.level === 2).map((h) => inlineText(h.c)), ...nl, ...facts, ...adm, ...tableHeads, ...rosterTitles, ...ctaBold].join(' ');
  const text = [
    ...blocks.map((b) =>
      b.t === 'img'
        ? b.alt
        : b.t === 'gallery'
          ? b.items.map((it) => it.alt).join(' ')
        : b.t === 'list'
          ? b.items.map(inlineText).join(' ')
          : b.t === 'table'
            ? [b.head, ...b.rows].flat().map(inlineText).join(' ')
            : b.t === 'roster' || b.t === 'questions'
              ? '' // 위 blocks 에서 표로 풀었다(여기 오지 않음)
              : inlineText(b.c),
    ),
    ...post.images.map((i) => i.alt),
    ...post.attachments.map((f) => f.name),
    ...cta,
    ...nl,
    ...facts,
    ...adm,
    ...neighbors.map((n) => n?.title ?? ''),
  ].join(' ');
  return { title, text };
}

/** data: 주소 글꼴의 @font-face 한 줄. src 가 없으면 빈 문자열. only: 이 글자에만 쓴다(공용 글꼴 이름에 얹을 때 — 뒤에 적은 face 가 이긴다) */
export function fontFaceCss(family: string, weight: number, src: string, only: readonly number[] = []): string {
  if (!src) return '';
  const range = only.length ? ` unicode-range: ${only.map((cp) => `U+${cp.toString(16)}`).join(', ')};` : '';
  return `@font-face { font-family: '${family}'; font-weight: ${weight}; font-style: normal; font-display: swap; src: url('${src}') format('woff2');${range} }`;
}
