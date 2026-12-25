/**
 * 관리자 [미리보기]의 [목록 카드](src/lib/admin/editor/preview.ts, PR 396 채점 권고 2): 이 목록 화면을 iframe 으로 열고 ?preview=card 를 붙이면,
 * 부모 창이 넘긴 저장 전 글을 방문자 목록과 같은 카드 하나로 그린다. PostList.astro 가 미리보기일 때만 받는다(방문자는 받지 않음).
 * 다른 사이트가 감싸면 부모에 접근할 수 없어 아무것도 그리지 않는다. 카드를 눌러도 이동하지 않는다.
 */
import { toPostEvent } from '../../lib/post-event';
import { toPost } from '../../lib/posts';
import { fillCard } from './client';

export function showCard(root: HTMLElement): void {
  document.querySelector<HTMLElement>('[data-bottom-bar]')?.style.setProperty('display', 'none');
  const list = root.querySelector<HTMLElement>('[data-list]')!;
  // 카드 줄만 남긴다: 이 화면의 제목 · 칩 · 찾기 칸은 고치는 글과 상관없다
  for (let el: HTMLElement = list; el !== document.body && el.parentElement; el = el.parentElement) {
    if (el.tagName === 'MAIN') break;
    for (const other of el.parentElement.children) if (other !== el && other instanceof HTMLElement) other.style.setProperty('display', 'none', 'important');
  }
  root.style.paddingTop = '24px';
  list.replaceChildren();
  let raw: unknown = null;
  try {
    raw = (window.parent as unknown as { __weizPostPreview?: unknown }).__weizPostPreview;
  } catch {
    raw = null;
  }
  if (raw && typeof raw === 'object') {
    const row = raw as Record<string, unknown>;
    const post = toPost(row);
    list.append(fillCard(root, post, new Set(), true, false, post.template === 'event_notice' ? toPostEvent(row.event) : null));
  }
  const stop = (e: Event) => {
    e.preventDefault();
    e.stopImmediatePropagation();
  };
  addEventListener('click', stop, true);
  addEventListener('submit', stop, true);
  root.removeAttribute('aria-busy');
}
