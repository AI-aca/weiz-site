/**
 * 구역 이동의 늦게 받는 조각(section-jump.ts 가 첫 화면 뒤(load)에 받는다 — 첫 화면 JS 에 들지 않음).
 *
 * - follow: 미룬 칸을 모두 그린 뒤에도 늦게 읽는 구역(lib/lazy-data whenNear — 통합 설명회 · 입시정보, 센터 이야기 · 공지 등)이
 *   빌드 때 그림과 다른 높이로 바뀌면 목표 구역을 다시 같은 자리(구역 이동이면 scroll-padding · scroll-margin 기준 맨 위 —
 *   브라우저 기본 이동과 같은 자리)로 맞춘다. 방문자가 스스로 굴리면(휠 · 터치 · 누름 · 키, 그리고 스크롤바 끌기 · 프로그램 굴림처럼
 *   입력 이벤트가 없는 굴림도 — 맞춘 자리에서 구역이 움직인 scroll) 또는 SETTLE_MS 가 지나면 그만둔다.
 * - init: 해시 주소로 새로 들어오면(navigate) 그 구역으로, 새로 고침 · 다른 쪽에서 뒤로/앞으로 돌아오면(reload · back_forward)
 *   떠날 때(pagehide) 적어 둔 "보던 구역과 그 안의 자리"로 되살린다. 브라우저는 scrollY 만 되살리는데, 다시 연 쪽은 미룬 칸이
 *   어림 높이로 돌아가 있어 보던 구역이 어긋났다(채점 #158 B1 — 송도 360 #notice −2326px).
 */

/** 도착 뒤 늦은 높이 변화를 따라가는 최대 시간(ms). 늦게 읽는 구역의 조회 한계(LAZY_DEADLINE_MS 15초)보다 짧게 — 그 뒤 바뀌면 브라우저 스크롤 고정에 맡긴다. */
export const SETTLE_MS = 10_000;
/** 떠날 때 적어 두는 자리(sessionStorage — 탭마다, 닫으면 지워짐) */
export const SAVE_KEY = 'weiz.jump';

const STOP_EVENTS = ['wheel', 'touchstart', 'pointerdown', 'keydown'] as const;

let stop: (() => void) | null = null;

const expand = (deferred: string) => {
  for (const el of document.querySelectorAll<HTMLElement>(deferred)) el.style.contentVisibility = 'visible';
};
/** 자리를 적고 찾는 칸: 본문 구역 차례(id 없는 구역도 있어 차례로) */
const blocks = (deferred: string) => [...new Set(document.querySelectorAll<HTMLElement>(`#main > *, ${deferred}`))];
const here = () => location.pathname + location.search;

/**
 * 목표 구역을 맞추고 따라간다. d 가 없으면 구역 이동 자리(scrollIntoView start), 있으면 구역 위 끝을 화면 위에서 d px 에.
 * now: 바로 한 번 맞춘다(그 밖에는 처음 지켜볼 때 한 번 — 누른 뒤 브라우저 기본 이동이 끝난 다음 그림 차례).
 */
export function follow(target: HTMLElement, deferred: string, now = false, d?: number): void {
  stop?.();
  let want: number | null = null;
  let armed = false;
  const top = () => target.getBoundingClientRect().top;
  const align = () => {
    if (!target.isConnected || !target.getClientRects().length) return;
    if (d === undefined) target.scrollIntoView({ block: 'start', behavior: 'auto' });
    else window.scrollBy(0, top() - d);
    if (want === null) requestAnimationFrame(() => requestAnimationFrame(() => (armed = true)));
    want = top();
  };
  // 맞춘 자리에서 구역이 움직인 scroll = 방문자가 굴림(스크롤바 · 프로그램 포함). 우리가 맞춘 scroll · 스크롤 고정 보정은 구역이 제자리라 그대로 둔다.
  // 처음 맞춘 뒤 두 그림 차례는 보지 않는다(브라우저 기본 이동 · 새로 고침 자리 되살림의 scroll 이 늦게 온다)
  const onScroll = () => {
    if (armed && want !== null && Math.abs(top() - want) > 1) end();
  };
  if (now) align();
  // 처음 지켜볼 때 한 번 부른다(그사이 바뀐 높이도 맞춤). 같은 자리면 scrollIntoView 는 굴리지 않는다
  const ro = new ResizeObserver(align);
  for (const el of blocks(deferred)) ro.observe(el);
  const timer = window.setTimeout(() => end(), SETTLE_MS);
  const end = () => {
    ro.disconnect();
    window.clearTimeout(timer);
    for (const type of STOP_EVENTS) window.removeEventListener(type, end, true);
    window.removeEventListener('scroll', onScroll);
    if (stop === end) stop = null;
  };
  for (const type of STOP_EVENTS) window.addEventListener(type, end, { capture: true, passive: true });
  window.addEventListener('scroll', onScroll, { passive: true });
  stop = end;
}

/** 떠날 때: 화면 위(머리 아래 끝 — scroll-padding-top) 줄에 걸친 구역과 그 구역 위 끝의 화면 자리를 적는다 */
export function save(deferred: string): void {
  const line = parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) || 0;
  const list = blocks(deferred);
  const i = list.findIndex((el) => el.getBoundingClientRect().bottom > line);
  try {
    if (i < 0 || scrollY < 1) sessionStorage.removeItem(SAVE_KEY);
    else sessionStorage.setItem(SAVE_KEY, JSON.stringify({ p: here(), i, d: Math.round(list[i].getBoundingClientRect().top) }));
  } catch {
    // 저장소가 막힌 브라우저: 되살리기 없이(브라우저 기본)
  }
}

/** 첫 화면 뒤(load) 한 번: 해시 주소로 새로 들어옴 · 새로 고침 · 뒤로/앞으로 돌아옴을 맞추고, 떠날 때 자리를 적게 한다 */
export function init(deferred: string): void {
  addEventListener('pagehide', () => save(deferred));
  // 같은 쪽 #구역 링크 누름 → 따라가기. 창 · 메뉴가 먼저 막은(preventDefault) 것 · 새 탭 · 새 창(보조 키 · 가운데 단추)은 그대로.
  // 그리기(미룬 칸 visible)는 section-jump.ts 가 먼저 하고 임시 링크로 이동한다. 첫 누름은 막힌 채(defaultPrevented) 오므로 지나치고 그 누름에 붙는다(그래서 같은 window 에서 뒤에 듣는다 — 한 겹씩 시험: jump.e2e (나)). 기본 이동은 이 처리 뒤에 일어나고, 따라가기의 첫 맞춤은 그 다음 그림 차례
  window.addEventListener('click', (e) => {
    const a = e.target instanceof Element && e.target.closest('a[href]');
    if (!(a instanceof HTMLAnchorElement) || e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const target = a.href.split('#')[0] === location.href.split('#')[0] && a.hash.length > 1 && document.getElementById(a.hash.slice(1));
    if (target) follow(target, deferred);
  });
  const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
  const type = nav?.type ?? 'navigate';
  // 들어온 주소의 해시(뒤에 같은 쪽 링크를 눌러 바뀐 해시와 나눈다)
  const entryHash = nav ? new URL(nav.name, location.href).hash : location.hash;
  const target = location.hash.length > 1 ? document.getElementById(location.hash.slice(1)) : null;
  let saved: { p?: string; i?: number; d?: number } | null = null;
  try {
    saved = JSON.parse(sessionStorage.getItem(SAVE_KEY) ?? 'null');
  } catch {
    saved = null;
  }
  if (target && entryHash !== location.hash) {
    // 이 조각을 받기 전에 #구역 링크를 누름(받기가 늦은 때 — 채점 #158 D1, 이 PC 의 로컬 조각 요청이 가끔 멈춘다): 그리기는 section-jump.ts 가 했다.
    // 아직 그 구역 자리(scroll-padding + scroll-margin)에 있으면(그사이 방문자가 굴리지 않았으면) 지금부터 따라간다
    const html = getComputedStyle(document.documentElement);
    const want = (parseFloat(html.scrollPaddingTop) || 0) + (parseFloat(getComputedStyle(target).scrollMarginTop) || 0);
    if (Math.abs(target.getBoundingClientRect().top - want) <= 2) follow(target, deferred);
  } else if (type === 'navigate') {
    // 해시 주소로 새로 들어옴
    if (!target) return;
    expand(deferred);
    follow(target, deferred, true);
  } else if (saved && saved.p === here() && typeof saved.i === 'number' && typeof saved.d === 'number') {
    // 새로 고침 · 뒤로/앞으로: 브라우저가 되살린 scrollY 를 보던 구역 기준으로 고친다(맨 위에서 떠났으면 save 가 지워 둠).
    // 브라우저가 scrollY 를 못 되살린 때(앞 새로 고침이 멈춘 채 다시 새로 고침 등)도 적어 둔 구역으로 간다
    const seen = blocks(deferred)[saved.i];
    if (!seen) return;
    expand(deferred);
    follow(seen, deferred, true, saved.d);
  }
}
