/**
 * 가로로 넘기는 칩 줄(센터 메뉴 띠 · 글 목록 분류/종류 칩 · 실적 범위 칩)에서 고른 칩이 화면 안에 보이게 줄을 옮긴다(ui-audit g1).
 * 휴대폰(360)에서 뒤쪽 칩을 고르면 다시 연 쪽에서 고른 칩이 줄 오른쪽 밖에 있었다. 이미 보이면 옮기지 않는다.
 * smooth: 보는 중에 고른 칩이 바뀔 때(센터 메뉴 띠). 쪽을 새로 열 때는 바로 옮긴다. 움직임 줄이기 설정이면 늘 바로.
 */
export function revealChip(row: HTMLElement, chip: HTMLElement, { smooth = false, pad = 20 } = {}): void {
  const s = row.getBoundingClientRect();
  const c = chip.getBoundingClientRect();
  let left: number | null = null;
  if (c.left < s.left + pad) left = row.scrollLeft + (c.left - s.left) - pad;
  else if (c.right > s.right - pad) left = row.scrollLeft + (c.right - s.right) + pad;
  if (left === null) return;
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  row.scrollTo({ left: Math.max(0, left), behavior: smooth && !reduce ? 'smooth' : 'auto' });
}
