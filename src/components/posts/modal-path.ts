/**
 * 바로 보기 창(PostModal.astro · modal.ts)으로 열 수 있는 주소. 그 밖의 주소는 창으로 열지 않고 그대로 이동한다.
 * - 정적 글 주소(docs/02): /{center}/stories/{번호}/ · /{center}/notices/{번호}/ · /notices/{번호}/ · /admission/{번호}/
 * - 설명회 정적 상세(묶음 4): /events/{일정 id}/ · 안내 글 없는 일정의 센터 안 주소 /{center}/notices/event/{일정 id}/
 * - 예약(묶음 3): /reserve/?type=event|test|consult[&event={일정 id}][&center={센터 id}] — 창 안의 짧은 예약 양식(reserve.ts)
 * 대체 주소(…/view/?no= · /events/?id=)는 창으로 열지 않는다(그 화면은 브라우저 조회로 그린다).
 * 돌려주는 값: 창 기록(history.state.pmodal)에 넣는 주소. 뒤로 · 앞으로 가기 때 이 함수로 다시 검사한다(PostModal.astro popstate).
 */
const STATIC_POST = /^\/(?:[a-z]+\/)?(?:stories|notices|admission)\/[1-9][0-9]{0,15}\/$/;
const EVENT_PAGE = /^\/(?:events|[a-z]+\/notices\/event)\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/$/i;
const EVENT_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const RESERVE_TYPES = ['event', 'test', 'consult'];

export type ModalKind = 'post' | 'event' | 'reserve';

export function modalKind(path: string): ModalKind {
  if (path.startsWith('/reserve/')) return 'reserve';
  if (EVENT_PAGE.test(path)) return 'event';
  return 'post';
}

/** 예약 주소의 값 검사: 종류는 셋 중 하나, 설명회 참석은 일정 id 필수, 센터 id 는 소문자 영문. 그 밖의 값이 있으면 창으로 열지 않는다. */
function reservePath(url: URL): string | null {
  const p = url.searchParams;
  const type = p.get('type');
  const event = p.get('event');
  const center = p.get('center');
  if (!type || !RESERVE_TYPES.includes(type)) return null;
  if ([...p.keys()].some((k) => !['type', 'event', 'center'].includes(k))) return null;
  if (type === 'event' ? !event || !EVENT_ID.test(event) : event !== null) return null;
  if (center !== null && !/^[a-z]{1,20}$/.test(center)) return null;
  const out = new URLSearchParams({ type });
  if (event) out.set('event', event);
  if (center) out.set('center', center);
  return `/reserve/?${out.toString()}`;
}

export function modalPath(url: URL): string | null {
  if (url.origin !== location.origin) return null;
  if (url.pathname === '/reserve/') return url.hash ? null : reservePath(url);
  if (url.search || !(STATIC_POST.test(url.pathname) || EVENT_PAGE.test(url.pathname))) return null;
  return url.pathname;
}
