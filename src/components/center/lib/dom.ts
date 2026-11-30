/**
 * 브라우저 전용 화면 도우미. 관리자가 입력한 값은 전부 textContent 로 넣는다(HTML 해석 금지, XSS 방지).
 * 카드 모양은 각 컴포넌트의 <template> 마크업에 두고(스타일이 그대로 적용되도록) 여기서 복제해 채운다.
 */
import { afterFirstScreen } from '../../../lib/lazy-data';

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

/**
 * 요소가 화면 가까이 오면 한 번 실행(docs/09: 섹션이 가까워질 때 조회).
 * 첫 화면(글꼴·히어로)을 다 받은 뒤부터 지켜본다(src/lib/lazy-data.ts).
 */
export function whenNear(el: Element, run: () => void, margin = '400px 0px'): void {
  void afterFirstScreen().then(() => {
    if (!('IntersectionObserver' in window)) {
      run();
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          io.disconnect();
          run();
        }
      },
      { rootMargin: margin },
    );
    io.observe(el);
  });
}

/**
 * 글이 없는 칸은 감춘다(빈 안내 문구를 크게 보여 주지 않음). 칩 띠의 같은 id 칩도 함께 감추거나 보인다
 * (칩 마크업은 공용 CenterHeader 의 [data-chip], 빌드 때 상태는 CenterLayout 의 hiddenChips).
 */
export function showSection(section: HTMLElement, shown: boolean): void {
  section.hidden = !shown;
  const chip = document.querySelector<HTMLElement>(`[data-center-chips] [data-chip="${section.id}"]`);
  const item = chip?.closest('li');
  if (item) item.hidden = !shown;
}
