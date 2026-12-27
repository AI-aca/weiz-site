/**
 * 자료로 만들기에 들어온 목록(?from=, 글 만들기 틀 고르기의 [자료로 만들기]가 넘긴다): 메뉴의 지금 위치 · [← 글 만들기]가 그 목록을 따른다.
 * from 이 없으면(주소를 직접 연 경우) 글 만들기(?from 없음 = 공지사항)와 같게 공지사항(관리자 점검 F5)
 */
export const MAKE_FROM_LIST: Readonly<Record<string, string>> = { notice: '/admin/notices/', story: '/admin/stories/', admission: '/admin/admission/' };
const knownFrom = (from: string | null): from is string => from !== null && Object.hasOwn(MAKE_FROM_LIST, from);
export const makeFromList = (from: string | null): string => (knownFrom(from) ? MAKE_FROM_LIST[from] : MAKE_FROM_LIST.notice);
export const makeFromHref = (from: string | null, kind = ''): string => {
  const q = [knownFrom(from) ? `from=${from}` : '', kind ? `kind=${encodeURIComponent(kind)}` : ''].filter(Boolean).join('&');
  return `/admin/make-from/${q ? `?${q}` : ''}`;
};
export const makeFromBack = (from: string | null): string => (knownFrom(from) ? `/admin/write/?from=${from}` : '/admin/write/');
