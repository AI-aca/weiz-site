/**
 * 화면 맨 위 띠(통합 공지 한 줄)를 늦게 끼우거나 뺄 때 아래가 밀리지 않게 한다 — 0건으로 만든 판에 공지가 생기면 첫 화면 전체가
 * 45px 내려갔다(360 CLS 0.056, 2026-12-26).
 * 띠 바로 아래 칸(next)의 위 끝이 화면 위로 지나갈 때까지 기다렸다가, 굴림이 멎으면 change 를 부르고 달라진 높이만큼 굴려 보던 자리를 그대로 둔다.
 * 브라우저의 자리 맞춤(scroll anchoring)은 사파리에 없던 판이 있어, 그동안 끄고 여기서 한 번만 맞춘다(둘 다 하면 두 번 움직인다).
 */

/** 굴림이 멎었다고 보는 시간(ms) — 손가락을 뗀 뒤 미끄러지는 중에 자리를 맞추면 사파리가 미끄러짐을 멈춘다 */
export const QUIET_MS = 300;

export function whenPassed(next: HTMLElement, change: () => void): void {
  const top = () => next.getBoundingClientRect().top;
  let timer = 0;
  const later = () => {
    clearTimeout(timer);
    timer = window.setTimeout(run, QUIET_MS);
  };
  const run = () => {
    const was = top();
    if (was >= 0) return;
    removeEventListener('scroll', later);
    const { style } = document.documentElement;
    style.overflowAnchor = 'none';
    change();
    scrollBy({ top: top() - was, behavior: 'instant' });
    requestAnimationFrame(() => (style.overflowAnchor = ''));
  };
  addEventListener('scroll', later, { passive: true });
  run();
}
