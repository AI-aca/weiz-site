/**
 * 0건으로 만든 목록(data-list-empty)에 첫 글 · 첫 일정이 늦게 옴(다시 빌드하기 전). 목록을 넣는 그 순간에 부른다.
 * 회사 정보는 화면 맨 아래 자리(empty-list.css)를 그대로 지키고, 내용이 길어 화면 밖으로 나갈 때는 새 자리에서 새로 그리게 한다.
 * 몇 프레임 감췄다 보이면 감춘 프레임이 그려지지 않은 때 옮겨간 것이 그대로 밀림이 된다(360 에서 0.25, PR 416 검사).
 */
export function makeRoom(root: HTMLElement): void {
  const footer = document.querySelector<HTMLElement>('.site-footer');
  if (root.dataset.listEmpty === undefined || !footer) return;
  footer.style.display = 'none';
  void getComputedStyle(footer).display; // 스타일만 셈(배치는 하지 않아 스크롤 자리가 그대로다)
  footer.style.removeProperty('display');
}
