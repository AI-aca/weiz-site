/**
 * 브라우저 전용 화면 도우미. 관리자가 입력한 값은 전부 textContent 로 넣는다(HTML 해석 금지, XSS 방지).
 * 카드 모양은 각 컴포넌트의 <template> 마크업에 두고(스타일이 그대로 적용되도록) 여기서 복제해 채운다.
 */
export { whenNear } from '../../../lib/lazy-data';

/** <template data-tpl="name"> 의 첫 요소를 복제한다. */
export function cloneTpl<T extends HTMLElement = HTMLElement>(root: ParentNode, name: string): T {
  const tpl = root.querySelector<HTMLTemplateElement>(`template[data-tpl="${name}"]`);
  const el = tpl?.content.firstElementChild?.cloneNode(true);
  if (!(el instanceof HTMLElement)) throw new Error(`template "${name}" 이 없습니다.`);
  return el as T;
}

/** [data-slot="name"] 칸에 글자를 넣는다. 값이 없으면 칸을 숨긴다. */
export function fill(root: ParentNode, slot: string, text: string | null | undefined): HTMLElement | null {
  const el = root.querySelector<HTMLElement>(`[data-slot="${slot}"]`);
  if (!el) return null;
  if (text === null || text === undefined || text === '') {
    el.hidden = true;
  } else {
    el.textContent = text;
    el.hidden = false;
  }
  return el;
}

/** 글 칸의 빈 상태(목록 · "전체 보기" 감춤, '준비 중입니다') — 통합 입시정보와 같은 함수(posts/client.ts) */
export { showEmpty } from '../../posts/client';
