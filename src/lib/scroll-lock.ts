/**
 * 떠 있는 창이 열린 동안 뒤 화면이 굴러가지 않게 잠근다 — 글 창(src/components/posts/modal.ts)과 센터 전화 시트(BottomBar)가 같이 쓰는 부품 하나.
 * (겹침 점검 2026-12-15 4번: 글 창은 뒤가 멈추는데 시트는 굴러가 같은 사이트 안에서 동작이 달랐다.)
 *
 * - 잠그면 html 에 scroll-lock 을 단다. 모양 규칙(화면에서만 overflow: hidden)은 처음 잠글 때 머리에 한 번 넣는다
 *   — 페이지 머리의 렌더를 막는 CSS(docs/09 예산)에 더하지 않는다. 인쇄에서는 잠그지 않는다(글 창 인쇄가 여러 쪽으로 나와야 함).
 * - 잠근 쪽마다 이름으로 센다: 둘이 겹쳐 열려도 마지막 하나가 풀 때 풀린다.
 * - overflow 만 바꾸므로 닫으면 열기 전 자리 그대로다(scrollY 를 건드리지 않음). 휠 · 손가락 끌기 모두 멈춘다(시험: scripts/ui-audit/overlap.e2e.mjs).
 */
const holders = new Set<string>();
const STYLE_ID = 'scroll-lock-style';

function apply(): void {
  const html = document.documentElement;
  if (holders.size && !document.getElementById(STYLE_ID)) {
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = '@media screen{html.scroll-lock{overflow:hidden}}';
    document.head.append(style);
  }
  html.classList.toggle('scroll-lock', holders.size > 0);
}

/** 뒤 화면 잠금(who = 잠그는 쪽 이름) */
export function lockScroll(who: string): void {
  holders.add(who);
  apply();
}

/** 잠금 풀기(같은 이름) */
export function unlockScroll(who: string): void {
  holders.delete(who);
  apply();
}
