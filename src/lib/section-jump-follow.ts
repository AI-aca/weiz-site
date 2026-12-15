/**
 * 구역 이동 뒤 늦은 높이 변화 따라가기(section-jump.ts 가 누른 뒤 · 해시 주소로 들어온 뒤 불러온다 — 첫 화면 JS 에 들지 않음).
 * 미룬 칸을 모두 그린 뒤에도 늦게 읽는 구역(lib/lazy-data whenNear — 통합 설명회 · 입시정보, 센터 이야기 · 공지 등)이
 * 빌드 때 그림과 다른 높이로 바뀌면 목표 구역을 다시 맨 위(scroll-padding · scroll-margin 기준, 브라우저 기본 이동과 같은 자리)로 맞춘다.
 * 방문자가 굴리거나(휠 · 터치 · 누름 · 키) SETTLE_MS 가 지나면 그만둔다.
 */


/** 도착 뒤 늦은 높이 변화를 따라가는 최대 시간(ms). 늦게 읽는 구역의 조회 한계(LAZY_DEADLINE_MS 15초)보다 짧게 — 그 뒤 바뀌면 브라우저 스크롤 고정에 맡긴다. */
export const SETTLE_MS = 10_000;

const STOP_EVENTS = ['wheel', 'touchstart', 'pointerdown', 'keydown'] as const;

let stop: (() => void) | null = null;

/** 해시 주소로 새로 들어옴(section-jump.ts): 기록 이동 · 새로 고침이 아니면 미룬 칸을 모두 그리고 그 구역으로 맞춘 뒤 따라간다 */
export function enter(deferred: string): void {
  const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
  const target = location.hash.length > 1 ? document.getElementById(location.hash.slice(1)) : null;
  if (!target || (nav && nav.type !== 'navigate')) return;
  for (const el of document.querySelectorAll<HTMLElement>(deferred)) el.style.contentVisibility = 'visible';
  follow(target, deferred, true);
}

/** now: 바로 한 번 맞춘다(해시 주소로 들어옴 — 브라우저가 어림 높이로 먼저 옮겨 놓았을 수 있음) */
export function follow(target: HTMLElement, deferred: string, now = false): void {
  stop?.();
  const align = () => {
    if (target.isConnected && target.getClientRects().length) target.scrollIntoView({ block: 'start', behavior: 'auto' });
  };
  if (now) align();
  // 처음 지켜볼 때 한 번 부른다(그사이 바뀐 높이도 맞춤). 같은 자리면 scrollIntoView 는 굴리지 않는다
  const ro = new ResizeObserver(align);
  for (const el of document.querySelectorAll<HTMLElement>(`${deferred}, #main > *`)) ro.observe(el);
  const timer = window.setTimeout(() => end(), SETTLE_MS);
  const end = () => {
    ro.disconnect();
    window.clearTimeout(timer);
    for (const type of STOP_EVENTS) window.removeEventListener(type, end, true);
    if (stop === end) stop = null;
  };
  for (const type of STOP_EVENTS) window.addEventListener(type, end, { capture: true, passive: true });
  stop = end;
}
