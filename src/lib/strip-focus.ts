/**
 * 옆으로 넘기는 줄(카드 줄 · 거르기 알약 · 센터 메뉴 띠): Tab 으로 간 칸이 일부만 보이면 다 보이게 넘긴다.
 * 브라우저는 일부라도 보이는 칸은 넘기지 않아, 360 에서 두 번째 카드가 78px 만 보인 채 초점이 갔다(접근성 걷기 2026-12-25, ui-a11y).
 * 누르기로 간 초점(:focus-visible 아님)은 그대로 둔다.
 */
export function showFocusedInStrip(target: EventTarget | null): void {
  if (!(target instanceof Element) || !target.matches(':focus-visible')) return;
  const item = target.closest('li');
  const strip = item?.parentElement;
  if (!item || !strip || strip.scrollWidth <= strip.clientWidth) return;
  const [a, b] = [item.getBoundingClientRect(), strip.getBoundingClientRect()];
  // 4px: 초점 테두리 자리
  if (a.left < b.left + 4 || a.right > b.right - 4) strip.scrollLeft += a.left - b.left - (parseFloat(getComputedStyle(strip).scrollPaddingLeft) || 4);
}
