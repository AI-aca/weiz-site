/**
 * 구역 이동 자리 바로잡기(최종 점검 1부 "꼭 고칠 것 1", 2026-12-16).
 *
 * 통합 메인 · 센터 메인은 첫 화면 뒤 칸을 그리기 미룸(content-visibility: auto, 그리기 전 자리 720px + 여백)으로 둔다(docs/09).
 * 화면 중간에서 #구역 링크(하단 바 · 머리 "예약하기" · 센터 칩 띠 · 통합 메뉴)를 누르면 브라우저가 아직 안 그린 칸을 어림 높이로 세어
 * 도착 자리를 정하고, 도착한 뒤 목표 바로 위 칸들이 그려지며 실제 높이(예: 통합 메인 설명회 816 → 491, 입시정보 816 → 587)로 바뀐다.
 * 이때 브라우저 스크롤 고정(overflow-anchor)이 보정하지 않는 경우가 있어 #reserve 를 수백 px 지나쳐 도착했다(가짜 빌드 360 · 3000px 에서 554px).
 *
 * 이 파일(첫 화면 JS — 통합 메인은 예산 25KB gzip 에 가까워 누를 때 꼭 지금 해야 하는 일만 둔다):
 * - 같은 쪽 #구역 링크를 누르면 브라우저 기본 이동 직전에 도착 자리에 닿는 미룬 칸을 그리게 한다(style.contentVisibility = 'visible'):
 *   목표 구역 · 아래 한 칸 · 위로 1.5화면 안의 칸(브라우저가 도착한 뒤 미리 그리는 거리).
 *   남은 위쪽 칸은 이동한 뒤 이어서 그리고, 달라진 높이만큼 굴려 보던 자리를 지킨다. 어림 높이로 두면 되올라올 때 커져, 스크롤 고정(overflow-anchor)이
 *   메워 주지 않는 사파리 엔진에서 보던 글이 한 번에 1,900px 까지 튀었다(PR 397 채점 — 시험 ui-audit/jump-roll.e2e.mjs). 먼저 다 그리면 도착이 늦다.
 *   그 사이 브라우저가 떠나온 자리의 칸을 스스로 그려 도착한 구역이 밀려나기도 한다(크롬, 송도 [예약하기] 1,651px — 89번 중 14번). 굴리지 않았는데 밀렸으면 되돌린다.
 *   처음 한 번은 눌린 모습을 먼저 그린 다음(다음 그림 뒤) 칸을 그리고 이동한다(메뉴 닫기 등 다른 처리는 누른 바로 그때) — 칸 그리기가 느린 휴대폰에서
 *   0.4 ~ 0.6초라 그동안 누름에 답이 없었다(휴대폰 속도 점검 2026-12-25: 통합 메인 [예약하기] 624ms). 그 뒤로는 그릴 것이 없어 바로 이동한다.
 *   칸은 차례로 그리고 SLICE 를 넘길 때마다 브라우저에 차례를 넘긴다 — 한꺼번에 그리면 이어지는 누름(1초 뒤 다시 누름)이 그 일에 걸려 1초쯤 늦었다(PR 392 채점 1).
 *   굴리면 어차피 풀리는 글꼴 미룸(font-hold.ts)도 칸을 그릴 때 함께 푼다 — 따로 풀면 다 그린 칸을 한 번 더 배치한다.
 *   그러면 기본 이동이 실제 높이로 자리를 잡는다. 주소 해시 · 기록(뒤로 가기) · 초점 시작점은 브라우저 기본 그대로다.
 * - 나머지(누른 뒤 늦은 높이 변화 따라가기, 해시 주소로 새로 들어옴, 새로 고침 · 뒤로/앞으로 돌아왔을 때 보던 구역 되살리기)는
 *   section-jump-follow.ts — 첫 화면 뒤(load)에 받아 붙인다(누른 뒤에 받으면 받기가 늦어 따라가기가 늦게 · 안 붙던 때가 있었다, 채점 #158 D1).
 *   load 전에 누르면 여기서는 그리기만 하고, 조각이 온 뒤 도착 자리 그대로면(그사이 굴리지 않았으면) 따라가기를 붙인다.
 */

import { afterLoadAndPaint } from './after-paint';

/** 칸을 이어서 그리는 시간(ms) — 넘으면 그 사이 온 누름부터 답한다 */
const SLICE = 40;

/** deferred: 그리기 미룸 칸 선택자(페이지 <style> 의 content-visibility: auto 대상과 같게). 예: '#main > section, .site-footer' */
export function initSectionJump(deferred: string): void {
  // load 와 첫 그리기 둘 다 지난 뒤에 받는다(after-paint.ts — 첫 그리기 앞에 끼면 Lighthouse 가 FCP 에 셈한다, PR 324 채점 D3)
  afterLoadAndPaint(() => void import('./section-jump-follow').then((m) => m.init(deferred)));
  // 이 쪽 #구역 링크의 누름만 미룬다(보조 키 · 새 탭 · 다른 쪽 링크는 그대로). window 에서 받으므로 메뉴 닫기 · 창 열기 등 다른 듣기는
  // 이미 끝났고, 그중 하나가 막은(preventDefault) 누름은 건드리지 않는다. 이동은 같은 주소의 임시 링크를 눌러 한다 — 다른 듣기가 같은
  // 링크의 누름을 두 번 받지 않고, 해시 · 기록 · 초점 시작점은 브라우저 기본 그대로다. 따라가기(init)도 이 두 번째 누름에 붙는다
  let to = ''; // 그리는 사이 다른 구역 링크를 누르면 마지막에 누른 곳으로
  let busy = false;
  const target = () => document.getElementById(to.split('#')[1]);
  let there = false; // 이동했다 — 남은 위쪽 칸을 그리는 중
  const top = () => target()?.getBoundingClientRect().top ?? 0;
  let at = 0; // 이동한 뒤 구역의 자리 · 굴린 값(브라우저에 차례를 넘길 때마다 적는다)
  let y = 0;
  const keep = () => {
    at = top();
    y = scrollY;
  };
  /** 그릴 칸 가운데 아직 안 그린 것(가까운 칸부터): 이동 전에는 도착 자리에 닿는 칸, 그 뒤에는 위쪽 칸 모두 */
  const next = (all = there) => {
    const goal = target();
    const list = [...document.querySelectorAll<HTMLElement>(deferred)];
    const i = list.findIndex((el) => el.contains(goal));
    const far = (el: Element) => goal!.getBoundingClientRect().top - el.getBoundingClientRect().bottom > innerHeight * 1.5;
    return i < 0 ? undefined : list.slice(0, i + 2).reverse().find((el) => el.style.contentVisibility !== 'visible' && (all || !far(el)));
  };
  addEventListener('click', (e) => {
    const a = (e.target as Element).closest<HTMLAnchorElement>('a[href*="#"]');
    // hidden: 아래 임시 링크
    if (!a || a.hidden || e.defaultPrevented || a.href.split('#')[0] !== location.href.split('#')[0] || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    to = a.href;
    if (!busy && !next(true)) return;
    e.preventDefault();
    there = false;
    if (busy) return;
    busy = true;
    // 그림 한 번 뒤에 — 그 사이 온 누름의 답까지 그려지고 나서 잇는다
    const later = () => requestAnimationFrame(() => setTimeout(step));
    const step = () => {
      const end = performance.now() + SLICE;
      if (there && scrollY === y && top() !== at) scrollBy({ top: top() - at, behavior: 'instant' });
      for (let el; (el = next()); ) {
        const was = there && el.getBoundingClientRect().top < 0 ? top() : NaN;
        el.removeAttribute('data-font-hold');
        el.style.contentVisibility = 'visible';
        const moved = top() - was; // 이 칸의 배치를 지금 한다(여러 칸이 한 덩어리가 되지 않게)
        if (moved) scrollBy({ top: moved, behavior: 'instant' });
        if (performance.now() > end) {
          if (there) keep();
          return later();
        }
      }
      if (there) {
        busy = false;
        return;
      }
      const go = document.createElement('a');
      go.hidden = true;
      go.href = to;
      document.body.append(go);
      go.click();
      go.remove();
      // 굴린 직후에는 브라우저가 주소만 바꾸고 자리를 옮기지 않는 때가 있다(크롬 실측 69번 중 3 ~ 9번). 이미 그 자리면 굴리지 않는다
      target()?.scrollIntoView();
      there = true;
      keep();
      later();
    };
    later();
  });
}
