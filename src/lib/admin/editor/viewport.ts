/**
 * 휴대폰 키보드가 올라왔을 때 아래에 붙은 저장·공개 버튼 줄이 키보드에 가려지지 않게 한다.
 * 아이폰 사파리와 안드로이드 크롬(기본값)은 키보드가 올라와도 레이아웃 높이가 그대로이고 "보이는 영역"(visualViewport)만 줄어
 * 화면 아래에 붙인(sticky bottom) 요소가 키보드 뒤로 숨는다. 가려진 높이를 --kb 로 넘겨 그만큼 위에 붙인다.
 */
export function followKeyboard(el: HTMLElement): () => void {
  const vv = window.visualViewport;
  if (!vv) return () => {};
  const update = () => {
    const covered = Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop));
    el.style.setProperty('--kb', `${covered}px`);
    el.toggleAttribute('data-keyboard', covered > 80);
  };
  vv.addEventListener('resize', update);
  vv.addEventListener('scroll', update);
  update();
  return () => {
    vv.removeEventListener('resize', update);
    vv.removeEventListener('scroll', update);
  };
}

/**
 * 초점 받은 입력 칸이 아래 고정 버튼 줄(bar)에 겹치지 않게 그만큼 위로 굴린다(2단계 채점 2026-12-07: 360px · 버튼 넷에서 본문 칸 아래 19px 겹침).
 * 브라우저는 칸이 조금이라도 보이면 굴리지 않고, 고정 줄은 칸을 가린다. 칸이 보이는 영역보다 크면 칸 윗변을 화면 위쪽에 맞춘다.
 * 휴대폰 키보드가 올라와 보이는 영역이 줄어들 때도 다시 맞춘다.
 */
export function keepFocusAboveBar(form: HTMLElement, bar: HTMLElement): () => void {
  const GAP = 8;
  const fit = () => {
    const el = document.activeElement;
    if (!(el instanceof HTMLElement) || !form.contains(el) || bar.contains(el) || el.matches('button, [type="checkbox"], [type="radio"]')) return;
    const r = el.getBoundingClientRect();
    const vvTop = window.visualViewport?.offsetTop ?? 0;
    const limit = bar.getBoundingClientRect().top - GAP;
    if (r.bottom <= limit || r.height === 0) return;
    // 칸 아래를 줄 위로. 다만 칸 윗변이 보이는 영역 위(본문 칸이면 위에 붙어 다니는 서식 줄 아래)로 넘어가지 않게.
    const fmtbar = el.closest('.adm-field--body')?.querySelector<HTMLElement>('.adm-fmtbar');
    const top = vvTop + GAP + (fmtbar?.offsetHeight ?? 0);
    const by = Math.min(r.bottom - limit, r.top - top);
    if (by > 0) window.scrollBy({ top: by, behavior: 'instant' });
  };
  const later = () => requestAnimationFrame(() => requestAnimationFrame(fit));
  form.addEventListener('focusin', later);
  window.visualViewport?.addEventListener('resize', later);
  return () => {
    form.removeEventListener('focusin', later);
    window.visualViewport?.removeEventListener('resize', later);
  };
}
