/**
 * 글꼴 미룸 풀기(센터 메인 센터 이야기 · 공지사항 칸, 글 목록 휴대폰 둘째 카드부터 — 각 <style> 의 [data-font-hold] 설명).
 * 칸이 화면 아래 300px 안으로 들어오거나 처음 굴리기 · 누르기 · 키를 누르면 원래 글꼴로 돌린다. 대체 글꼴은 글자 폭이 달라 줄바꿈이 바뀌므로
 * (PR 324 채점 D3) 첫 움직임에 바로 풀어 칸에 닿기 전에 바꿔 둔다. 굴리지 않는 방문자에게는 칸의 글꼴 조각 · 카드 그림을 받지 않는다(센터 이야기 첫 카드 그림 두 장만 예외 — CenterStories.astro)
 * (송도센터 휴대폰 650KB → 333KB, 마지막 점검 1223b N3 — PR 327 은 첫 그리기 · load 뒤 쉬는 때에도 풀어 굴리지 않아도 받았다).
 * 글 목록(watch null — 둘째 카드가 첫 화면에 걸림)만 첫 그리기 · load 뒤 쉬는 때에도 푼다(after-paint.ts).
 * 미룸 표시(data-font-hold)는 칸 첫머리 인라인 스크립트가 붙인다. 스크립트 끔 · #주소로 들어옴 · 새로 고침 · 뒤로/앞으로
 * (이 칸이 첫 화면에 보일 수 있음)이면 붙이지 않는다.
 * 가까워짐 지켜보기는 첫 그리기 · load 뒤에 건다 — 넓은 화면(768)은 칸이 처음부터 300px 안이라 바로 걸면 첫 그리기 전에 풀어 조각을 받는다(CI 실측).
 * 누름(pointerdown · touchstart)은 TAP_WAIT 뒤에 푼다 — 누르자마자 풀면 칸 전체를 다시 배치하느라 누름의 답이 늦다(휴대폰 속도 점검 2026-12-25:
 * 느린 휴대폰의 센터 메뉴 열기 240ms). 손가락으로 굴리면 바로 scroll 이 와 그때 푼다.
 * onRelease: 풀 때 한 번 부른다 — 센터 이야기는 카드 그림을 곧바로 받게 한다(CenterStories.astro).
 * watch: 가까워짐을 볼 요소(기본 held). null 이면 보지 않는다 — 글 목록처럼 칸이 처음부터 화면 안이면 지켜보기가 첫 그리기 전에 풀어 버린다.
 */
import { afterLoadAndPaint } from './after-paint.ts';

/** 누름에 답한 화면이 그려지기를 기다리는 시간(ms) */
export const TAP_WAIT = 300;

export function releaseFontHoldWhenNear(held: HTMLElement, watch: HTMLElement | null = held, onRelease?: () => void): void {
  const events = ['scroll', 'keydown'] as const;
  const taps = ['pointerdown', 'touchstart'] as const;
  const later = () => setTimeout(release, TAP_WAIT);
  let io: IntersectionObserver | null = null;
  let done = false;
  const release = () => {
    if (done) return;
    done = true;
    held.removeAttribute('data-font-hold');
    io?.disconnect();
    for (const t of events) removeEventListener(t, release);
    for (const t of taps) removeEventListener(t, later);
    onRelease?.();
  };
  for (const t of events) addEventListener(t, release, { passive: true, once: true });
  for (const t of taps) addEventListener(t, later, { passive: true, once: true });
  if (watch)
    afterLoadAndPaint(() => {
      if (done) return;
      if (!('IntersectionObserver' in window)) return release();
      io = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && release(), { rootMargin: '0px 0px 300px 0px' });
      io.observe(watch);
    });
  else afterLoadAndPaint(() => ('requestIdleCallback' in window ? requestIdleCallback(release, { timeout: 1000 }) : setTimeout(release, 200)));
}
