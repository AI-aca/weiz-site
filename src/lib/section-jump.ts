/**
 * 구역 이동 자리 바로잡기(최종 점검 1부 "꼭 고칠 것 1", 2026-12-16).
 *
 * 통합 메인 · 센터 메인은 첫 화면 뒤 칸을 그리기 미룸(content-visibility: auto, 그리기 전 자리 720px + 여백)으로 둔다(docs/09).
 * 화면 중간에서 #구역 링크(하단 바 · 머리 "상담 예약" · 센터 칩 띠 · 통합 메뉴)를 누르면 브라우저가 아직 안 그린 칸을 어림 높이로 세어
 * 도착 자리를 정하고, 도착한 뒤 목표 바로 위 칸들이 그려지며 실제 높이(예: 통합 메인 설명회 816 → 491, 입시정보 816 → 587)로 바뀐다.
 * 이때 브라우저 스크롤 고정(overflow-anchor)이 보정하지 않는 경우가 있어 #reserve 를 수백 px 지나쳐 도착했다(가짜 빌드 360 · 3000px 에서 554px).
 *
 * 고치는 방법(첫 화면 · LCP 에는 닿지 않음 — 누른 뒤 · 해시 주소로 들어온 뒤에만 한다):
 * 1. 같은 쪽 #구역 링크를 누르면 브라우저 기본 이동 직전에 미룬 칸을 모두 그리게 한다(style.contentVisibility = 'visible').
 *    그러면 기본 이동이 실제 높이로 자리를 잡는다. 주소 해시 · 기록(뒤로 가기) · 초점 시작점은 브라우저 기본 그대로다.
 * 2. 그 뒤 늦게 읽는 구역(lazy-data)이 높이를 바꾸면 목표 구역을 같은 자리로 다시 맞춘다(section-jump-follow.ts — 첫 화면 JS 예산에
 *    들지 않게 누른 뒤 불러온다).
 * 3. 다른 쪽에서 해시 주소(/songdo/#reserve)로 새로 들어오면(기록 이동 · 새로 고침 제외) 같은 일을 한다.
 */

/** 구역 id 는 영문 소문자 · 숫자 · 붙임표(docs/02)라 % 풀기 없이 찾는다. 첫 화면 JS 예산(25KB gzip)이 거의 차 있어 이 파일은 짧게 둔다 */
const hashTarget = (hash: string) => (hash.length > 1 ? document.getElementById(hash.slice(1)) : null);

/**
 * deferred: 그리기 미룸 칸 선택자(페이지 <style> 의 content-visibility: auto 대상과 같게).
 * 예: 통합 메인 · 센터 메인 '#main > section, .site-footer'.
 */
export function initSectionJump(deferred: string): void {
  const expand = () => {
    for (const el of document.querySelectorAll<HTMLElement>(deferred)) el.style.contentVisibility = 'visible';
  };
  // 따라가기 조각을 받는 사이 방문자가 굴리기 시작했으면(휠 · 터치 · 누름 · 키) 되돌리지 않는다
  let input = 0;
  for (const type of ['wheel', 'touchstart', 'pointerdown', 'keydown']) addEventListener(type, () => (input += 1), { capture: true, passive: true });
  const follow = (target: HTMLElement, now = false) => {
    const at = input;
    void import('./section-jump-follow')
      .then((m) => input === at && m.follow(target, deferred, now))
      .catch(() => undefined);
  };

  // 링크 누름: 창 · 메뉴가 먼저 막은(preventDefault) 것은 그대로 두려고 거품 단계(document)에서 본다. 기본 이동은 이 처리 뒤에 일어난다.
  document.addEventListener('click', (e) => {
    // 새 탭 · 새 창(보조 키 · 가운데 단추)은 이 쪽이 움직이지 않는다
    if (e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const a = e.target instanceof Element ? e.target.closest('a[href]') : null;
    if (!(a instanceof HTMLAnchorElement)) return;
    const url = new URL(a.href);
    if (url.origin !== location.origin || url.pathname !== location.pathname || url.search !== location.search) return;
    const target = hashTarget(url.hash);
    if (!target) return;
    expand();
    follow(target);
  });

  // 해시 주소로 새로 들어옴(다른 쪽 링크 · 주소 입력). 기록 이동 · 새로 고침은 브라우저가 보던 자리를 되살리므로 건드리지 않는다.
  const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
  const entry = hashTarget(location.hash);
  if (entry && (!nav || nav.type === 'navigate')) {
    expand();
    follow(entry, true);
  }
}
