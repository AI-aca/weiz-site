/**
 * 글 목록 브라우저 도우미: PostCard 빈 틀(<template>)을 복제해 글자로만 채운다(textContent, XSS 방지).
 */
import { cardLabel, formatPostDate, noticeKind, postHref, type PostSummary } from '../../lib/posts';
import type { PostEvent } from '../../lib/post-event';
import { applyCardEvent } from './card-event';
import { cardFlags } from './meta';
import { imageSet, postDefaultImage } from '../../lib/images';

/** <template data-tpl="name"> 의 첫 요소를 복제한다. */
export function cloneTpl(root: ParentNode, name: string): HTMLElement {
  const tpl = root.querySelector<HTMLTemplateElement>(`template[data-tpl="${name}"]`);
  const el = tpl?.content.firstElementChild?.cloneNode(true);
  if (!(el instanceof HTMLElement)) throw new Error(`template "${name}" 이 없습니다.`);
  return el;
}

function slot<T extends HTMLElement = HTMLElement>(root: ParentNode, name: string): T | null {
  return root.querySelector<T>(`[data-slot="${name}"]`);
}

function setText(el: HTMLElement | null, value: string | null): void {
  if (!el) return;
  el.textContent = value ?? '';
  el.hidden = !value;
}

function setDate(el: HTMLElement | null, iso: string | null): void {
  if (!el) return;
  el.textContent = formatPostDate(iso);
  if (iso) el.setAttribute('datetime', iso);
}

/**
 * eager: 첫 화면에 걸리는 카드(목록 첫 카드)는 보이는 그림을 바로 받는다(LCP).
 * markHub: 센터 공지 목록에서 통합 공지에 "통합" 표시.
 * event: 설명회·간담회 안내 글의 짝 일정(posts-data.ts fetchPostEvents) — 신청 상태 · 마감일 · [참석 예약].
 */
export function fillCard(
  root: ParentNode,
  post: PostSummary,
  built: ReadonlySet<number>,
  eager = false,
  markHub = false,
  event: PostEvent | null = null,
): HTMLElement {
  const li = cloneTpl(root, 'card');
  li.dataset.kind = noticeKind(post);
  slot<HTMLAnchorElement>(li, 'link')?.setAttribute('href', postHref(post, built));
  const img = slot<HTMLImageElement>(li, 'cover');
  if (img) {
    if (post.cover_url) img.src = post.cover_url;
    else img.removeAttribute('src');
    img.hidden = !post.cover_url;
    if (eager && post.cover_url) img.loading = 'eager';
  }
  // 대표 이미지가 없으면 분류별 기본 정물(src/data/visuals.json)
  const fallback = slot(li, 'fallback');
  if (fallback) {
    fallback.hidden = Boolean(post.cover_url);
    if (!post.cover_url) {
      const set = imageSet(postDefaultImage(post));
      slot(li, 'fallback-avif')?.setAttribute('srcset', set.avif);
      const fimg = slot<HTMLImageElement>(li, 'fallback-img');
      if (fimg) {
        fimg.srcset = set.webp;
        fimg.src = set.src;
        fimg.width = set.width;
        fimg.height = set.height;
        if (eager) fimg.loading = 'eager';
      }
    }
  }
  // 대표 이미지가 없는 공지 카드: 종류 · 제목 남색 칸(PostCard tile)
  const tile = slot(li, 'tile');
  if (tile) {
    tile.hidden = Boolean(post.cover_url);
    const kind = slot(li, 'tile-kind');
    if (kind) kind.textContent = cardLabel(post) ?? '공지사항';
    const tileTitle = slot(li, 'tile-title');
    if (tileTitle) tileTitle.textContent = post.title;
  }
  setText(slot(li, 'category'), cardLabel(post));
  // 남색 칸이 보이면 아래 제목 · 종류는 화면 읽기 도구만 읽는다(PostCard 와 같은 규칙)
  for (const name of ['category', 'title']) slot(li, name)?.classList.toggle('sr-only', Boolean(tile && !post.cover_url));
  setText(slot(li, 'flags'), cardFlags(post, markHub) || null);
  setDate(slot(li, 'date'), post.published_at);
  setText(slot(li, 'title'), post.title);
  setText(slot(li, 'summary'), post.summary);
  slot(li, 'ev-reserve')?.setAttribute('aria-label', `${post.title} 참석 예약`);
  applyCardEvent(li, event);
  return li;
}

/** data-built="[1,2]" → 정적 페이지가 있는 글 번호 */
export function readBuilt(el: HTMLElement | null): Set<number> {
  try {
    const list = JSON.parse(el?.dataset.built ?? '[]') as unknown;
    return new Set(Array.isArray(list) ? list.filter((n): n is number => Number.isInteger(n)) : []);
  } catch {
    return new Set();
  }
}
