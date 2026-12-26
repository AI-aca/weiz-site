/**
 * 0건으로 만든 목록(data-list-empty)에 첫 글 · 첫 일정이 늦게 옴(다시 빌드하기 전): 회사 정보를 감춘 채 목록을 넣고 새 자리에서 보인다.
 * 회사 정보는 처음부터 화면 맨 아래에 붙어 있어(empty-list.css), 그대로 두고 넣으면 눈앞에서 밀린다. 0건 그대로면 아무것도 하지 않는다 — 처음 자리가 끝 자리다.
 */
export function makeRoom(root: HTMLElement): void {
  const footer = document.querySelector<HTMLElement>('.site-footer');
  if (root.dataset.listEmpty === undefined || !footer) return;
  delete root.dataset.listEmpty;
  footer.style.visibility = 'hidden';
  requestAnimationFrame(() => requestAnimationFrame(() => footer.style.removeProperty('visibility')));
}
