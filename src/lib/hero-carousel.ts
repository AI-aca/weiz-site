/**
 * 맨 위 넘김 화면 동작(src/components/common/HeroCarousel.astro, 계획서 Hc4Wn8Tq2Lx6Vb9 묶음 가, docs/10 "맨 위 넘김 화면").
 *
 * - 6초(HERO_INTERVAL_MS)마다 다음 장면, 끝에서 처음으로. 이전 · 멈춤/재생 · 다음 단추와 "1 / 3" 표시.
 * - 저절로 넘김을 멈추는 때: 마우스를 올림 · 포커스가 안에 있음 · 손가락을 댐 · 화면 밖으로 나감 · 탭이 숨음 · 멈춤 단추.
 *   멈춤 단추로 멈춘 것만 계속 유지되고, 나머지는 그 상태가 끝나면 다시 6초를 센다.
 * - 움직임 줄이기(prefers-reduced-motion: reduce): 저절로 넘기지 않는다(처음부터 멈춤 상태, 단추로만 이동). 넘김도 전환 없이 바로 바뀐다(CSS).
 * - 손가락 밀기: 가로로 40px 이상, 세로보다 길게 밀면 이전 · 다음. 세로 밀기(화면 내리기)는 막지 않는다(touch-action: pan-y).
 * - 키보드: 넘김 화면 안에 포커스가 있으면 ← → 로 이전 · 다음.
 * - 보이지 않는 장면은 inert(포커스 · 화면 읽기 · 누르기 모두 안 됨). 빌드 결과도 2번째 장면부터 inert 라 스크립트가 없으면 첫 장면만 보인다.
 * - 저절로 넘어가는 동안 장면 글은 aria-live="off", 멈춘 뒤에는 "polite"(단추로 넘기면 새 장면을 읽어 준다).
 * - 빌드 뒤 끝난 설명회 장면(data-hc-until 이 지난 것)은 처음에 뺀다.
 * - 숨은 장면 미룸(data-hc-hold, HeroCarousel.astro): 첫 페인트 뒤(또는 다른 장면을 보이기 직전) 푼다 — 그때 숨은 장면의 그림 · 글꼴 조각을 받는다.
 *
 * 첫 화면 JS 예산(docs/09) 안에 들도록 의존 없이 작게 둔다. 이 파일은 다른 모듈을 import 하지 않는다(node --test 로 순수 함수를 시험).
 */

/** 자동 넘김 간격(계획서 결정 값) */
export const HERO_INTERVAL_MS = 6000;
/** 손가락 밀기로 볼 최소 가로 거리 */
export const SWIPE_MIN_PX = 40;

/** 순환 번호(0 ~ n-1) */
export function wrapIndex(i: number, n: number): number {
  return n > 0 ? ((i % n) + n) % n : 0;
}

/** 손가락 밀기 → 1(다음) · -1(이전) · 0(넘기지 않음) */
export function swipeStep(dx: number, dy: number, min = SWIPE_MIN_PX): -1 | 0 | 1 {
  if (Math.abs(dx) < min || Math.abs(dx) <= Math.abs(dy)) return 0;
  return dx < 0 ? 1 : -1;
}

/** "1 / 3" */
export function counterText(i: number, n: number): string {
  return `${i + 1} / ${n}`;
}

/** 남길 장면(첫 장면은 늘 남김). until = data-hc-until 값(ms, 없으면 null) */
export function keepSlides(untils: readonly (number | null)[], now: number): boolean[] {
  return untils.map((u, i) => i === 0 || u === null || !(u <= now));
}

type Hold = 'hover' | 'focus' | 'touch' | 'offscreen' | 'tab';

const PAUSE_LABEL = '자동 넘김 멈춤';
const PLAY_LABEL = '자동 넘김 재생';

/** 첫 페인트(first-contentful-paint)가 지난 뒤 fn 을 한 번 부른다. 이미 지났거나 잴 수 없으면 바로, 끝내 오지 않으면 3초 뒤. */
export function afterFirstPaint(fn: () => void, timeout = 3000): void {
  const painted = () => performance.getEntriesByType('paint').some((e) => e.name === 'first-contentful-paint');
  if (typeof PerformanceObserver === 'undefined' || painted()) {
    fn();
    return;
  }
  let done = false;
  let po: PerformanceObserver | null = null;
  const run = () => {
    if (done) return;
    done = true;
    window.clearTimeout(timer);
    po?.disconnect();
    fn();
  };
  const timer = window.setTimeout(run, timeout);
  try {
    po = new PerformanceObserver(() => {
      if (painted()) run();
    });
    po.observe({ type: 'paint', buffered: true });
  } catch {
    run();
  }
}

export function setupCarousel(root: HTMLElement): void {
  if (root.dataset.ready !== undefined) return;
  // 숨은 장면 미룸 풀기(HeroCarousel.astro): 아래에서 다른 장면을 보이기 직전에도 부른다
  const release = () => root.removeAttribute('data-hc-hold');
  const track = root.querySelector<HTMLElement>('[data-hc-track]');
  const toggle = root.querySelector<HTMLButtonElement>('[data-hc-toggle]');
  const now = root.querySelector<HTMLElement>('[data-hc-now]');
  const total = root.querySelector<HTMLElement>('[data-hc-total]');
  if (!track || !toggle || !now || !total) {
    release();
    return;
  }

  const all = [...track.children].filter((el): el is HTMLElement => el instanceof HTMLElement && el.hasAttribute('data-hc-slide'));
  const keep = keepSlides(
    all.map((el) => (el.dataset.hcUntil ? Number(el.dataset.hcUntil) : null)),
    Date.now(),
  );
  all.forEach((el, i) => {
    if (!keep[i]) el.remove();
  });
  const slides = all.filter((_, i) => keep[i]);
  const n = slides.length;
  total.textContent = String(n);
  if (n < 2) {
    root.querySelector<HTMLElement>('[data-hc-bar]')?.setAttribute('hidden', '');
    release();
    return;
  }
  slides.forEach((el, i) => {
    el.setAttribute('role', 'group');
    el.setAttribute('aria-roledescription', 'slide');
    el.setAttribute('aria-label', counterText(i, n));
  });

  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)');
  const interval = Number(root.dataset.interval) || HERO_INTERVAL_MS;
  const holds = new Set<Hold>();
  let index = 0;
  let paused = reduce.matches;
  let timer = 0;

  const show = (i: number) => {
    index = wrapIndex(i, n);
    if (index !== 0) release();
    slides.forEach((el, k) => {
      el.inert = k !== index;
      el.toggleAttribute('data-active', k === index);
    });
    now.textContent = String(index + 1);
  };

  const sync = () => {
    window.clearTimeout(timer);
    const running = !paused && holds.size === 0;
    root.toggleAttribute('data-playing', !paused);
    toggle.setAttribute('aria-label', paused ? PLAY_LABEL : PAUSE_LABEL);
    track.setAttribute('aria-live', running ? 'off' : 'polite');
    if (running) timer = window.setTimeout(() => {
      show(index + 1);
      sync();
    }, interval);
  };

  const hold = (h: Hold, on: boolean) => {
    if (on === holds.has(h)) return;
    if (on) holds.add(h);
    else holds.delete(h);
    sync();
  };

  const go = (step: number) => {
    show(index + step);
    sync();
  };

  root.querySelector('[data-hc-prev]')?.addEventListener('click', () => go(-1));
  root.querySelector('[data-hc-next]')?.addEventListener('click', () => go(1));
  toggle.addEventListener('click', () => {
    paused = !paused;
    sync();
  });

  root.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    if (e.target instanceof HTMLElement && e.target.closest('input, textarea, select')) return;
    e.preventDefault();
    go(e.key === 'ArrowLeft' ? -1 : 1);
  });

  root.addEventListener('mouseenter', () => hold('hover', true));
  root.addEventListener('mouseleave', () => hold('hover', false));
  root.addEventListener('focusin', () => hold('focus', true));
  root.addEventListener('focusout', (e) => {
    if (!(e.relatedTarget instanceof Node && root.contains(e.relatedTarget))) hold('focus', false);
  });

  let start: { x: number; y: number } | null = null;
  track.addEventListener(
    'touchstart',
    (e) => {
      const t = e.touches[0];
      start = e.touches.length === 1 && t ? { x: t.clientX, y: t.clientY } : null;
      hold('touch', true);
    },
    { passive: true },
  );
  const end = (e: TouchEvent) => {
    const t = e.changedTouches[0];
    if (start && t && e.type === 'touchend') {
      const step = swipeStep(t.clientX - start.x, t.clientY - start.y);
      if (step) go(step);
    }
    start = null;
    if (e.touches.length === 0) hold('touch', false);
  };
  track.addEventListener('touchend', end, { passive: true });
  track.addEventListener('touchcancel', end, { passive: true });

  if ('IntersectionObserver' in window) {
    new IntersectionObserver(([entry]) => hold('offscreen', !entry?.isIntersecting), { threshold: 0.25 }).observe(root);
  }
  document.addEventListener('visibilitychange', () => hold('tab', document.hidden));
  reduce.addEventListener('change', () => {
    if (reduce.matches) paused = true;
    sync();
  });

  placeBar(root);
  show(0);
  sync();
  root.dataset.ready = '';
  afterFirstPaint(release);
}

/**
 * 조작 칩 자리 칸(겹침 점검 2026-12-15 1번, 총괄 결정): 첫 장면 안에 data-hc-spot 요소가 있고(통합 메인 사진 카드 줄) 그 요소와 바로 앞 요소 사이
 * 빈 띠가 얇은 칩(높이 = 칩 단추 높이, 안쪽 위아래 · 왼쪽 여백 없음) + 위아래 SPOT_GAP 이상이면, 칩을 그 띠 가운데에 보이게 한다.
 * 칩은 흐름 안 제자리(넘김 화면 맨 아래, CSS 그대로의 칩 높이 + 위 여백 — 스크립트 전후 높이 같음, CLS 0)를 두고 position: relative 로 올린다.
 * 크기 값은 CSS(HeroCarousel.astro .hc__bar · .hc__btn) 한 곳에만 있다: 스크립트는 CSS 그대로일 때의 칩 높이 · 위 여백과 단추 높이를 재어 쓴다.
 * 띠가 좁으면(통합 메인 768px 이상 — 카드 위 여백 24px, PC 두 단) 칩은 CSS 그대로(화면 아래에 떠 있는 칩, HeroCarousel.astro).
 * 첫 장면은 다른 장면이 보일 때도 자리를 차지하므로(visibility: hidden) 장면마다 칩 자리가 같다.
 * 칩이 띠에 있을 때 다른 장면의 사진 칸(data-hc-media)은 첫 장면 카드 줄과 같은 칸(높이 같음 · 장면 아래 끝)에 둔다 — 칩이 어느 장면에서도
 * 사진 · 글 · 단추를 가리지 않는다(방문자 화면 점검 2026-12-17 F1: 사진이 글 바로 아래에서 시작해 칩이 사진 윗부분 197×44px 를 가렸다).
 * 모양은 인라인으로 준다: 칩은 스크립트가 준비되기 전에는 보이지 않으므로(data-ready) 렌더를 막는 CSS 에 더하지 않는다(통합 메인 CSS 예산, docs/09).
 * 글꼴이 늦게 와 줄이 바뀌거나 폭이 바뀌면 다시 잰다. 칩이 보이기 전에 한 번 재어 엉뚱한 자리가 비치지 않는다.
 */
export const SPOT_GAP = 12;

/** 빈 띠(gap) 안 높이 bar 인 칩의 위 끝(띠 위 끝 기준), 띠가 좁으면 null */
export function spotOffset(gap: number, bar: number, min = SPOT_GAP): number | null {
  return gap >= bar + 2 * min ? (gap - bar) / 2 : null;
}

function placeBar(root: HTMLElement): void {
  const spot = root.querySelector<HTMLElement>('[data-hc-spot]');
  const prev = spot?.previousElementSibling;
  const bar = root.querySelector<HTMLElement>('[data-hc-bar]');
  if (!spot || !prev || !bar) return;
  const btn = bar.querySelector<HTMLElement>('button');
  // 다른 장면의 사진 칸(HeroSlide data-hc-media). 칩이 띠에 있을 때 사진을 첫 장면 카드 줄과 같은 칸(띠 아래)에 둔다 —
  // 그대로 두면 사진이 글 바로 아래에서 시작해 띠 자리의 칩이 사진 윗부분을 가렸다(방문자 화면 점검 2026-12-17 F1)
  const media = root.querySelectorAll<HTMLElement>('[data-hc-media]');
  const place = () => {
    // CSS 그대로의 칩(떠 있는 칩)에서 제자리 높이(칩 높이 + 위 여백)를 잰다
    bar.style.cssText = '';
    for (const m of media) m.style.cssText = '';
    const h = btn?.offsetHeight ?? bar.offsetHeight;
    const slot = bar.offsetHeight + parseFloat(getComputedStyle(bar).marginTop);
    const top = prev.getBoundingClientRect().bottom;
    const off = spotOffset(spot.getBoundingClientRect().top - top, h);
    if (off === null) return;
    // 제자리 높이는 그대로 두고(얇아진 만큼 위 여백을 늘림) 그 자리에서 띠까지의 거리만큼 올린다
    bar.style.cssText = `position:relative;top:0;height:${h}px;margin-top:${slot - h}px;padding-block:0;padding-left:0`;
    bar.style.top = `${top + off - bar.getBoundingClientRect().top}px`;
    // 사진 칸 = 카드 줄 높이, 장면 아래 끝에 붙임(margin-top: auto) → 위 끝이 카드 줄 위 끝(칩 아래 SPOT_GAP 이상)과 같다.
    // 높이가 카드 줄과 같아 넘김 화면 높이는 그대로(CLS 0), 장면마다 칩 · 사진 자리가 같다
    for (const m of media) m.style.cssText = `flex:none;height:${spot.offsetHeight}px;min-height:0;margin-top:auto`;
  };
  place();
  if ('ResizeObserver' in window) new ResizeObserver(place).observe(spot.parentElement ?? root);
}

export function initHeroCarousels(): void {
  for (const root of document.querySelectorAll<HTMLElement>('[data-hc]')) setupCarousel(root);
}
