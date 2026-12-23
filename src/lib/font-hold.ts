/**
 * 글꼴 미룸 풀기(센터 메인 센터 이야기 · 공지사항 칸, 글 목록 휴대폰 둘째 카드부터 — 각 <style> 의 [data-font-hold] 설명).
 * 첫 그리기와 load 가 지나면(after-paint.ts) 바로 원래 글꼴로 돌린다 — 미룸은 글꼴 조각이 첫 그리기 전에 받아지지 않게 하는 것만이 목적이고,
 * 대체 글꼴은 글자 폭이 달라 줄바꿈이 바뀌므로(PR 327 채점 D3) 방문자가 이 칸에 닿기 전에 바꿔 둔다. 그 전에 칸이 화면 아래 300px 안으로
 * 들어오거나 처음 굴리기 · 누르기 · 키를 누르면 그때 돌린다.
 * 미룸 표시(data-font-hold)는 칸 첫머리 인라인 스크립트가 붙인다. 스크립트 끔 · #주소로 들어옴 · 새로 고침 · 뒤로/앞으로
 * (이 칸이 첫 화면에 보일 수 있음)이면 붙이지 않는다.
 * watch: 가까워짐을 볼 요소(기본 held). null 이면 보지 않는다 — 글 목록처럼 칸이 처음부터 화면 안이면 지켜보기가 첫 그리기 전에 풀어 버린다.
 */
import { afterLoadAndPaint } from './after-paint';

export function releaseFontHoldWhenNear(held: HTMLElement, watch: HTMLElement | null = held): void {
  const events = ['scroll', 'pointerdown', 'keydown', 'touchstart'] as const;
  let io: IntersectionObserver | null = null;
  const release = () => {
    held.removeAttribute('data-font-hold');
    io?.disconnect();
    for (const t of events) removeEventListener(t, release);
  };
  for (const t of events) addEventListener(t, release, { passive: true, once: true });
  if (watch && 'IntersectionObserver' in window) {
    io = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && release(), { rootMargin: '0px 0px 300px 0px' });
    io.observe(watch);
  } else if (watch) release();
  afterLoadAndPaint(() => ('requestIdleCallback' in window ? requestIdleCallback(release, { timeout: 1000 }) : setTimeout(release, 200)));
}
