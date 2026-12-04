/**
 * 휴대폰 키보드가 올라왔을 때 아래에 붙은 저장·공개 버튼 줄이 키보드에 가려지지 않게 한다.
 * 아이폰 사파리와 안드로이드 크롬(기본값)은 키보드가 올라와도 레이아웃 높이가 그대로이고 "보이는 영역"(visualViewport)만 줄어
 * 화면 아래에 붙인(sticky bottom) 요소가 키보드 뒤로 숨는다. 가려진 높이를 --kb 로 넘겨 그만큼 위에 붙인다.
 */
export function followKeyboard(el: HTMLElement): () => void {
  const vv = window.visualViewport;
  if (!vv) return () => {};
  const update = () => {
    const covered = Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop));
    el.style.setProperty('--kb', `${covered}px`);
    el.toggleAttribute('data-keyboard', covered > 80);
  };
  vv.addEventListener('resize', update);
  vv.addEventListener('scroll', update);
  update();
  return () => {
    vv.removeEventListener('resize', update);
    vv.removeEventListener('scroll', update);
  };
}
