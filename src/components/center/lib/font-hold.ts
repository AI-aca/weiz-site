/**
 * 글꼴 미룸 풀기(센터 이야기 · 공지사항 칸 — 각 칸 <style> 의 [data-font-hold] 설명).
 * 칸이 화면 아래 300px 안으로 들어오거나, 처음 굴리기 · 누르기 · 키를 누르면 원래 글꼴로 돌린다.
 * 시간으로 풀지 않는다 — 풀면 글꼴 조각을 받은 뒤 페이지 전체를 다시 배치하는 긴 작업이 생겨, 아무도 보지 않는 때에 일을 만든다.
 * 미룸 표시(data-font-hold)는 칸 첫머리 인라인 스크립트가 붙인다(스크립트 끔이면 처음부터 원래 글꼴).
 */
export function releaseFontHoldWhenNear(held: HTMLElement): void {
  const events = ['scroll', 'pointerdown', 'keydown', 'touchstart'] as const;
  let io: IntersectionObserver | null = null;
  const release = () => {
    held.removeAttribute('data-font-hold');
    io?.disconnect();
    for (const t of events) removeEventListener(t, release);
  };
  for (const t of events) addEventListener(t, release, { passive: true, once: true });
  if ('IntersectionObserver' in window) {
    io = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && release(), { rootMargin: '0px 0px 300px 0px' });
    io.observe(held);
  } else release();
}
