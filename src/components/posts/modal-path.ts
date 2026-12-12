/**
 * 바로 보기 창(PostModal.astro · modal.ts)으로 열 수 있는 주소: 정적 글 주소만(docs/02).
 * /{center}/stories/{번호}/ · /{center}/notices/{번호}/ · /notices/{번호}/ · /admission/{번호}/
 * 대체 주소(…/view/?no=)는 창으로 열지 않고 그대로 이동한다(그 화면은 브라우저 조회로 그린다).
 */
const STATIC_POST = /^\/(?:[a-z]+\/)?(?:stories|notices|admission)\/[1-9][0-9]{0,15}\/$/;

export function modalPath(url: URL): string | null {
  if (url.origin !== location.origin || url.search || !STATIC_POST.test(url.pathname)) return null;
  return url.pathname;
}
