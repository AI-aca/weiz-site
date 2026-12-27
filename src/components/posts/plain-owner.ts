/** 통합 일정은 갈 첫 화면이 없어 이름표를 링크가 아닌 글자로 바꾼다 — 제 주소 화면(PostArticle · EventDetail 의 Owner)과 같게. */
export function plainOwner(link: HTMLElement): void {
  const span = document.createElement('span');
  for (const { name, value } of link.attributes) if (name !== 'href' && name !== 'aria-label') span.setAttribute(name, value);
  span.append(...link.childNodes);
  link.replaceWith(span);
}
