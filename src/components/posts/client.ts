/**
 * 글 목록 브라우저 도우미: PostCard·PostRow 빈 틀(<template>)을 복제해 글자로만 채운다(textContent, XSS 방지).
 */
import { formatPostDate, postHref, type PostSummary } from '../../lib/posts';
import { rowMeta } from './meta';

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

export function fillCard(root: ParentNode, post: PostSummary, built: ReadonlySet<number>): HTMLElement {
  const li = cloneTpl(root, 'card');
  slot<HTMLAnchorElement>(li, 'link')?.setAttribute('href', postHref(post, built));
  const img = slot<HTMLImageElement>(li, 'cover');
  if (img) {
    if (post.cover_url) img.src = post.cover_url;
    else img.removeAttribute('src');
    img.hidden = !post.cover_url;
  }
  setText(slot(li, 'category'), post.category);
  setDate(slot(li, 'date'), post.published_at);
  setText(slot(li, 'title'), post.title);
  return li;
}

export function fillRow(root: ParentNode, post: PostSummary, built: ReadonlySet<number>, markHub: boolean): HTMLElement {
  const li = cloneTpl(root, 'row');
  slot<HTMLAnchorElement>(li, 'link')?.setAttribute('href', postHref(post, built));
  const meta = slot(li, 'meta');
  if (meta) meta.textContent = rowMeta(post, markHub);
  setDate(slot(li, 'date'), post.published_at);
  setText(slot(li, 'title'), post.title);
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
