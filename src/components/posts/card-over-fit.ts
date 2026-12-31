/**
 * 대표 사진 위 글자(card-over.css)가 넘칠 때 말줄임을 글자로 넣는다(PR 386 채점).
 * CSS 말줄임(-webkit-line-clamp · text-overflow)은 줄을 가운데 맞춘 뒤에 끝을 잘라 "…"가 칸 끝에서 잘리고 그 줄이 오른쪽으로 쏠리며,
 * 대상 줄은 잘린 자리가 날짜 앞에 빈틈으로 남는다. 들어가는 만큼만 남긴 글자 + "…"는 다른 글자처럼 가운데에 선다.
 * 원래 글은 data-full 에 두고 폭 · 글꼴이 바뀌면 다시 잰다. 스크립트가 없으면 CSS 말줄임 그대로다.
 */

/** 줄이기 전 글 */
export const fullText = (el: Element): string => (el as HTMLElement).dataset.full ?? el.textContent ?? '';

/** 들어갈 때까지 뒤를 줄인다. fits: 지금 글자가 칸에 들어가나 */
function cut(el: HTMLElement, fits: () => boolean): void {
  const chars = [...fullText(el)];
  let [lo, hi] = [0, chars.length];
  const put = (n: number) => (el.textContent = n > 0 ? `${chars.slice(0, n).join('').replace(/[\s,·(]+$/u, '')}…` : '');
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    put(mid);
    if (fits()) lo = mid;
    else hi = mid - 1;
  }
  el.dataset.full = chars.join('');
  put(lo);
}

function restore(el: HTMLElement): void {
  if (el.dataset.full === undefined) return;
  el.textContent = el.dataset.full;
  delete el.dataset.full;
}

function fit(box: HTMLElement): void {
  const get = (name: string) => box.querySelector<HTMLElement>(`[data-slot="over-${name}"]`);
  const [title, who, grades, note] = [get('title'), get('who'), get('grades'), get('note')];
  if (title) {
    restore(title);
    const fits = () => title.scrollHeight <= title.clientHeight + 1;
    if (title.clientHeight > 0 && !fits()) cut(title, fits);
    // 한 글자도 안 들어가는 칸이면 CSS 말줄임에 맡긴다
    if (!title.textContent) restore(title);
  }
  if (who && grades && note) {
    restore(grades);
    restore(note);
    const fits = () => who.scrollWidth <= who.clientWidth;
    if (who.clientWidth > 0 && !fits()) {
      cut(note, fits);
      if (!fits() || (!note.textContent && fullText(note))) cut(grades, fits);
    }
  }
}

let seen: ResizeObserver | undefined;
const boxes = new Set<WeakRef<HTMLElement>>();

/** 카드의 사진 위 글자를 지켜본다: 화면에 놓일 때 · 폭이 바뀔 때 · 글꼴이 바뀔 때 다시 잰다 */
export function watchOver(root: ParentNode): void {
  if (!seen) {
    seen = new ResizeObserver((entries) => {
      for (const e of entries) fit(e.target as HTMLElement);
    });
    document.fonts.addEventListener('loadingdone', () => {
      for (const ref of boxes) {
        const box = ref.deref();
        // 그리기를 미룬 카드(content-visibility: auto, PostList)는 재지 않는다 — 재면 강제로 배치되어 화면 밖 카드 글자의 글꼴 조각까지 받는다
        // (휴대폰 속도 점검 2026-12-25: 입시정보 목록 글꼴 174 → 354KB). 다시 지켜보게 해 두면 화면에 가까워져 그려질 때 잰다
        if (box?.isConnected && !box.checkVisibility({ contentVisibilityAuto: true })) {
          seen?.unobserve(box);
          seen?.observe(box);
        } else if (box?.isConnected) fit(box);
        else if (!box) boxes.delete(ref);
      }
    });
  }
  // 빌드가 재지 않은 올린 사진(작은 판 srcset 이 없음 — 빌드 뒤 올라온 글)이 있을 때만 흰 사진인지 재는 조각을 받는다(첫 화면 JS 상한, page-js.test.mjs)
  if (root.querySelector('img[src]:not([srcset])')) void import('./card-over-white').then((m) => m.watchWhite(root));
  for (const box of root.querySelectorAll<HTMLElement>('.pcard__over')) {
    seen.observe(box);
    boxes.add(new WeakRef(box));
  }
}
