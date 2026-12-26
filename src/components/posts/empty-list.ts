/** 회사 정보의 위 끝이 이만큼(px) 첫 화면에 걸친 것은 안 보이는 것으로 친다(휴대폰에서는 아래 고정 막대가 덮는다) */
const PEEK = 24;

/**
 * 빌드 때도 최신 조회에서도 0건인 목록: 회사 정보를 화면 맨 아래에 붙인다(모양은 empty-list.css).
 * 조회가 끝나기 전 · 조회가 실패했을 때는 부르지 않는다 — 첫 글이 늦게 올 수 있어, 회사 정보를 첫 화면 밑에 둔 채로 두어야 화면이 밀리지 않는다.
 * 이미 아래로 내려 회사 정보를 보고 있으면 옮기지 않는다. 옮기는 동안은 감추었다가 새 자리에서 보인다(아래에서 튀어 오르지 않게).
 */
export function settleEmpty(root: HTMLElement): void {
  const footer = document.querySelector<HTMLElement>('.site-footer');
  if (root.dataset.listEmpty === undefined || !footer || footer.getBoundingClientRect().top < innerHeight - PEEK) return;
  footer.style.visibility = 'hidden';
  root.dataset.listEmpty = 'sure';
  requestAnimationFrame(() => requestAnimationFrame(() => footer.style.removeProperty('visibility')));
}
