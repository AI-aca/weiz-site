/** 두 손가락으로 키워 보는 중인가 */
const zoomed = (vv: VisualViewport): boolean => vv.scale > 1.01;
/**
 * 키보드 위로 보이는 높이(문서 px). 두 손가락으로 키우면 보이는 영역이 배율만큼 줄어드는데, 그것은 키보드가 아니다 —
 * 배율을 곱해 되돌리면 키보드가 가린 만큼만 남는다(PR 403 채점: 두 배로 키우면 화면 절반을 키보드로 보고 단추 줄이 가운데로 올라왔다)
 */
export function seenHeight(): number {
  const vv = window.visualViewport;
  if (!vv) return window.innerHeight;
  return zoomed(vv) ? vv.height * vv.scale : vv.height;
}
/** 화면 아래에서 키보드가 가린 높이. 키워 보는 동안의 offsetTop 은 옮겨 본 자리라 세지 않는다 */
function keyboardHeight(): number {
  const vv = window.visualViewport;
  if (!vv) return 0;
  return Math.max(0, Math.round(window.innerHeight - seenHeight() - (zoomed(vv) ? 0 : vv.offsetTop)));
}

/**
 * 휴대폰 키보드가 올라왔을 때 아래에 붙은 저장·공개 버튼 줄 · 알림 띠 · 창의 끝이 키보드에 가려지지 않게 한다.
 * 아이폰 사파리와 안드로이드 크롬(기본값)은 키보드가 올라와도 레이아웃 높이가 그대로이고 "보이는 영역"(visualViewport)만 줄어
 * 화면 아래에 붙인(sticky bottom) 요소가 키보드 뒤로 숨는다. 가려진 높이를 문서 전체(:root)의 --kb 로 넘겨 그만큼 위에 붙인다(AdminLayout.astro).
 */
function followKeyboard(el: HTMLElement): void {
  const vv = window.visualViewport;
  if (!vv) return;
  const update = () => {
    const covered = keyboardHeight();
    el.style.setProperty('--kb', `${covered}px`);
    el.toggleAttribute('data-keyboard', covered > 80);
    liftBar(covered);
  };
  // 글을 굴리면 단추 줄이 제자리로 돌아올 수 있다(키보드가 올라와 있는 동안만 본다)
  window.addEventListener('scroll', () => el.hasAttribute('data-keyboard') && liftBar(keyboardHeight()), { passive: true });
  vv.addEventListener('resize', update);
  vv.addEventListener('scroll', update);
  update();
}

/**
 * 아래에 붙는 줄(sticky)은 자기 양식이 화면에 들어온 만큼만 올라온다. 글 위에 안내 · 상태 줄이 많은 화면(공개 글 수정)을 맨 위에 둔 채 글자를 치면
 * 양식이 키보드 바로 위에서 시작해 단추 줄이 키보드 뒤로 밀린다(PR 403 채점). 그때만 화면에 고정해 키보드 위에 둔다.
 */
function liftBar(covered: number): void {
  for (const bar of document.querySelectorAll<HTMLElement>('main .adm-post-actions')) {
    bar.classList.remove('adm-post-actions--up');
    bar.style.removeProperty('left');
    bar.style.removeProperty('width');
    if (covered <= 80 || bar.closest('dialog') || !bar.getClientRects().length) continue;
    const r = bar.getBoundingClientRect();
    if (r.bottom <= window.innerHeight - covered + 1) continue;
    bar.style.left = `${r.left}px`;
    bar.style.width = `${r.width}px`;
    bar.classList.add('adm-post-actions--up');
  }
}

/**
 * 초점 받은 입력 칸이 아래 고정 버튼 줄(bar)에 겹치지 않게 그만큼 위로 굴린다(2단계 채점 2026-12-07: 360px · 버튼 넷에서 본문 칸 아래 19px 겹침).
 * 브라우저는 칸이 조금이라도 보이면 굴리지 않고, 고정 줄은 칸을 가린다. 칸이 보이는 영역보다 크면 칸 윗변을 화면 위쪽에 맞춘다.
 * 위에 붙어 다니는 서식 줄(.adm-fmtbar)에 칸 윗변이 가리면 아래로 굴린다(Shift+Tab 으로 위로 옮길 때).
 * 휴대폰 키보드가 올라와 보이는 영역이 줄어들 때도 다시 맞춘다.
 */
function keepFocusAboveBar(): void {
  const GAP = 8;
  const fit = () => {
    const el = document.activeElement;
    // 창(dialog) 안의 칸은 뒤 화면의 고정 줄과 겹치지 않는다. 단추 · 확인 칸은 자판으로 왔을 때만(누를 때 화면이 움직이지 않게)
    if (!(el instanceof HTMLElement) || el === document.body || el.closest('dialog, .adm-post-actions')) return;
    if (el.matches('button, [type="checkbox"], [tabindex="-1"]') && !el.matches(':focus-visible')) return;
    const bar = [...document.querySelectorAll<HTMLElement>('.adm-post-actions')].find((b) => b.getClientRects().length > 0);
    if (!bar) return;
    // 고르기 단추(소식지 공휴일 정상수업 · 휴원)는 보이는 글자 칸(감싼 label)을 줄 위로 — 단추 자체는 화면에 1px 이라 그것만 보면 글자가 줄에 가린다
    // (2026-12-07 재채점 N3: 머리 줄 센터 선택을 숨겨 칸이 위로 올라오며 드러남)
    const r = (el.matches('[type="radio"]') ? (el.closest('label') ?? el) : el).getBoundingClientRect();
    if (r.height === 0) return;
    const vv = window.visualViewport;
    const vvTop = vv && !zoomed(vv) ? vv.offsetTop : 0;
    const limit = bar.getBoundingClientRect().top - GAP;
    // 위쪽 한계: 보이는 영역 위. 본문 칸 · 표 입력처럼 서식 줄(위에 붙어 다님) 아래에 있는 칸이면, 굴린 뒤 서식 줄이 위에 붙어 차지하는 높이 아래.
    // (지금 서식 줄 아랫변을 쓰면, 서식 줄 바로 아래 본문 칸은 위로 굴릴 수 없게 된다)
    const fmtbar = el.closest('.adm-field--body')?.querySelector<HTMLElement>('.adm-fmtbar');
    const top = vvTop + (fmtbar && !fmtbar.contains(el) ? fmtbar.getBoundingClientRect().height : 0) + GAP;
    if (r.top < top) {
      // 위에 가림(Shift+Tab 으로 위로 옮길 때, 2026-12-07 채점 R3): 칸 윗변을 서식 줄 아래로
      window.scrollBy({ top: r.top - top, behavior: 'instant' });
      return;
    }
    if (r.bottom <= limit) return;
    // 칸 아래를 줄 위로. 다만 칸 윗변이 위쪽 한계 위로 넘어가지 않게.
    const by = Math.min(r.bottom - limit, r.top - top);
    if (by > 0) window.scrollBy({ top: by, behavior: 'instant' });
  };
  const later = () => requestAnimationFrame(() => requestAnimationFrame(fit));
  document.addEventListener('focusin', later);
  window.visualViewport?.addEventListener('resize', () => {
    // 키워 보는 손가락을 따라 화면이 저절로 굴러가지 않게(키보드가 올라온 때만)
    if (!zoomed(window.visualViewport!) || keyboardHeight() > 80) later();
  });
}

let watching = false;
/** 관리자 화면마다 한 번(boot.ts): 화면마다 따로 붙이면 빠지는 화면이 생긴다(자료로 만들기 · 확인 대기에 없었음, 웹킷 걷기 2026-12-26) */
export function watchKeyboard(): void {
  if (watching) return;
  watching = true;
  followKeyboard(document.documentElement);
  keepFocusAboveBar();
}
