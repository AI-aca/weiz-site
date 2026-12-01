/**
 * 통합 메인 접는 목록(details[data-fold], fold.css). 휴대폰에서 통합 메인이 너무 길어(약 13,600px) 내용은 그대로 두고 길이만 줄인다.
 * - HTML 은 펼친 채(open)로 나간다 → JS 가 실패해도, 검색 엔진에도 내용이 다 보인다.
 * - 1024px 아래: 처음에 접는다. 진짜 <details>/<summary> 라 화면 읽기 프로그램은 "접힘/펼침" 단추로 읽고, 브라우저의 찾기(Ctrl+F)는 접힌 내용도 찾아 펼친다.
 * - 1024px 이상(PC): 늘 펼친 채. 머리(summary)는 눌러도 접히지 않고 Tab 순서에서 빠진다.
 * 같은 모듈을 여러 컴포넌트가 import 해도 한 번만 실행된다.
 */
const desktop = window.matchMedia('(min-width: 1024px)');

function apply(): void {
  for (const d of document.querySelectorAll<HTMLDetailsElement>('details[data-fold]')) {
    d.open = desktop.matches;
    const summary = d.querySelector<HTMLElement>(':scope > summary');
    if (!summary) continue;
    if (desktop.matches) summary.tabIndex = -1;
    else summary.removeAttribute('tabindex');
  }
}

apply();
desktop.addEventListener('change', apply);
document.addEventListener('click', (e) => {
  if (desktop.matches && e.target instanceof Element && e.target.closest('details[data-fold] > summary')) e.preventDefault();
});
