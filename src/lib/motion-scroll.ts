/**
 * 스크롤 모션의 본체(motion.ts 가 처음 움직일 때 GSAP 과 함께 받는다 — 모든 화면의 첫 화면 JS 에 싣지 않는다). 원칙 · 값은 motion.ts 머리말.
 * motion.ts 를 가져오지 않는다: 쪽마다 묶인 첫 화면 파일(scripts/build/page-scripts.mjs)과 따로라, 가져오면 첫 화면 움직임이 한 번 더 돈다. 함께 쓰는 것은 받는다.
 */
import type { gsap as Gsap } from 'gsap';
import type { ScrollTrigger as Trigger } from 'gsap/ScrollTrigger';
import type { ScrollKind } from './motion';

interface Options {
  targets: { el: Element; kind: ScrollKind }[];
  /** 히어로 사진(PC 만) */
  parallax: Element | null;
  gsap: typeof Gsap;
  ScrollTrigger: typeof Trigger;
  /** 시간 배율(모바일 70%) */
  k: number;
  /** 올라오는 거리(px) */
  distance: number;
  /** 지금까지 화면에 들어온 가장 아래 자리(문서 위에서 px). ago: 0.2초 전까지 */
  seen: (ago?: boolean) => number;
  NUMBER: RegExp;
  statTargets: (root: Element) => HTMLElement[];
  reserveCount: (num: HTMLElement) => void;
}

/** 공통 이징의 GSAP 쪽 근사값(docs/10 표) */
const GSAP_EASE_OUT = 'power3.out';
const CLEAR = 'opacity,transform,clipPath';
/** 스크롤로 들어오기를 기다리며 숨겨 둔 요소 → 보여 주는 함수 */
const pending = new Map<Element, () => void>();
/** 숨겨 둔 차례 목록의 카드 교체 지켜보기(stagger-list) */
const observers: MutationObserver[] = [];
/** 숫자 카운트업 중인 요소 → 원래 글자 */
const counting = new Map<Element, string>();
let teardown: (() => void) | null = null;

/** 움직임 줄이기를 켰을 때: 진행 중인 모션을 멈추고 최종 상태로 */
export const stop = (): void => teardown?.();

/** 화면에 그려지는 요소인지(hidden · display: none 조상 안이면 false) */
const rendered = (el: Element) => el.getClientRects().length > 0;

/** 한 차례에 준비하는 시간(ms). 짧으면 바로 빨리 굴릴 때 숫자판이 준비 전에 화면에 들어와 세지 않는다 */
const SLICE_MS = 24;

/** 그림 한 번 뒤로 넘긴다 — 그 사이 온 누름의 답이 먼저 그려진다 */
const turn = () => new Promise<void>((done) => requestAnimationFrame(() => setTimeout(done)));

/**
 * 준비는 조금씩(SLICE_MS) 하고 사이마다 차례를 넘긴다(turn). 아직 그리지 않은 칸은 건너뛰었다가 그릴 때 한다. 한꺼번에 하면 느린 휴대폰에서 1초 넘게 걸려, 그사이 누른 단추가 답하지 못했다(PR 392 채점 1).
 * 화면 안인지는 그 요소의 차례에 본다 — 준비하는 사이 굴려서 보게 된 요소는 숨기지 않는다.
 */
export async function start({ targets, parallax, gsap, ScrollTrigger, k, distance, seen, NUMBER, statTargets, reserveCount }: Options): Promise<void> {
  gsap.registerPlugin(ScrollTrigger);

  const duration = 1.0 * k;
  // 지금 화면 안이나 위에 있는 요소, 이미 지나친 자리의 요소(끝까지 갔다가 되올라옴), 그려지지 않는 요소(닫힌 탭 등)는 건드리지 않는다.
  // 숫자판만은 막 들어온 것(0.2초 안)도 센다 — 바로 빨리 굴리면 준비보다 먼저 화면에 들어와 끝 숫자만 보이던 것
  const waiting = (el: Element, kind: ScrollKind) => rendered(el) && el.getBoundingClientRect().top + window.scrollY >= seen(kind === 'stat-count');

  const reveal = (el: Element) => {
    const show = pending.get(el);
    if (!show) return;
    pending.delete(el);
    show();
  };

  const prepare = ({ el, kind }: (typeof targets)[number]) => {
    if (!waiting(el, kind)) return;
    let show: () => void;

    if (kind === 'fade-up') {
      gsap.set(el, { opacity: 0, y: distance });
      show = () => gsap.to(el, { opacity: 1, y: 0, duration, ease: GSAP_EASE_OUT, clearProps: CLEAR });
    } else if (kind === 'stagger-list') {
      const items = () => [...el.children].filter(rendered);
      if (!items().length) return;
      gsap.set(items(), { opacity: 0, y: distance });
      // 화면에 들어오기 전에 조회로 카드가 바뀌면(글 카드 줄의 replaceChildren) 새 카드도 숨겨 두었다가 같이 올린다(ui-audit f1).
      // 그대로 두면 새 카드는 움직임 없이 보이고 숨긴 옛 카드만 (문서 밖에서) 움직였다.
      const swap = new MutationObserver(() => gsap.set(items(), { opacity: 0, y: distance }));
      swap.observe(el, { childList: true });
      observers.push(swap);
      show = () => {
        swap.disconnect();
        return gsap.to(items(), {
          opacity: 1,
          y: 0,
          duration,
          ease: GSAP_EASE_OUT,
          // 0.08초 간격, 6번째 항목까지만 늦추고 그 뒤는 6번째와 함께
          stagger: (i: number) => Math.min(i, 5) * 0.08 * k,
          clearProps: CLEAR,
        });
      };
    } else if (kind === 'image-reveal') {
      gsap.set(el, { clipPath: 'inset(22% 12%)', opacity: 0.4 });
      show = () =>
        gsap.to(el, { clipPath: 'inset(0% 0%)', opacity: 1, duration: 1.1 * k, ease: GSAP_EASE_OUT, clearProps: CLEAR });
    } else if (kind === 'line-draw') {
      gsap.set(el, { scaleX: 0, transformOrigin: 'left center' });
      show = () => gsap.to(el, { scaleX: 1, duration, ease: GSAP_EASE_OUT, clearProps: 'transform,transformOrigin' });
    } else {
      // stat-count: 숫자만 잠시 감췄다가 0 → 값으로 센다. 값이 없으면(—) 대상이 아니다.
      const nums = statTargets(el);
      if (!nums.length) return;
      gsap.set(nums, { opacity: 0 });
      // 세기 전에 끝값 자리를 잡아 둔다. 그 전에 글자가 바뀌면(최신 값으로 다시 맞춤) 다시 잰다.
      for (const num of nums) reserveCount(num);
      const watch = new MutationObserver(() => {
        for (const num of nums) reserveCount(num);
        watch.takeRecords();
      });
      watch.observe(el, { subtree: true, childList: true, characterData: true });
      observers.push(watch);
      show = () => {
        watch.disconnect();
        for (const num of nums) {
          const text = (num.textContent ?? '').trim();
          const m = NUMBER.exec(text);
          gsap.set(num, { clearProps: 'opacity' });
          if (!m) continue;
          const [, before, digits, after] = m;
          const value = Number(digits.replace(/,/g, ''));
          const comma = digits.includes(',');
          const counter = { v: 0 };
          counting.set(num, num.textContent ?? '');
          reserveCount(num); // 끝값 자리(세고 난 뒤에도 그대로 둬 끝값에서 단위가 되돌아가지 않게)
          num.textContent = `${before}0${after}`;
          gsap.to(counter, {
            v: value,
            duration: 1.2 * k,
            ease: GSAP_EASE_OUT,
            onUpdate: () => {
              const n = Math.round(counter.v);
              num.textContent = `${before}${comma ? n.toLocaleString('en-US') : n}${after}`;
            },
            onComplete: () => {
              num.textContent = counting.get(num) ?? text;
              counting.delete(num);
            },
          });
        }
      };
    }

    pending.set(el, show);
    ScrollTrigger.create({
      trigger: el,
      // 요소 위쪽이 화면 85% 지점에 닿으면 1회. clamp: 페이지 끝 요소도 반드시 닿게 한다.
      start: 'clamp(top 85%)',
      once: true,
      onEnter: () => reveal(el),
    });
  };
  // 브라우저가 아직 그리지 않은 칸(content-visibility: auto) 안의 요소는 그 칸을 그릴 때(화면에 닿기 한참 전) 준비한다 — 지금 자리를 물으면
  // 그 칸을 모두 배치하게 된다. 그 때를 알려 주지 않는 브라우저에서는 지금 준비한다
  const skipped = (el: Element) => {
    // 칸의 스타일만 본다 — 안쪽 요소의 자리나 checkVisibility() 를 물으면 그 칸을 배치한다(실측: 송도 첫 화면 8번)
    const box = el.closest('section, footer');
    return box !== null && getComputedStyle(box).contentVisibility === 'auto' && !el.checkVisibility({ contentVisibilityAuto: true });
  };
  let later = 'oncontentvisibilityautostatechange' in document ? targets.filter(({ el }) => skipped(el)) : [];
  const onDrawn = (e: Event) => {
    if ((e as ContentVisibilityAutoStateChangeEvent).skipped) return;
    const now = later.filter(({ el }) => (e.target as Element).contains(el));
    later = later.filter((t) => !now.includes(t));
    now.forEach(prepare);
  };
  document.addEventListener('contentvisibilityautostatechange', onDrawn, true);
  const first = targets.filter((t) => !later.includes(t));

  // 안전장치: 높이 변화·탭 전환·앵커 이동 뒤 화면 안(또는 위)에 들어온 요소는 바로 보여 준다.
  const sweep = () => {
    for (const el of [...pending.keys()]) {
      if (rendered(el) && el.getBoundingClientRect().top < window.innerHeight) reveal(el);
    }
  };
  let refreshTimer = 0;
  const resize = new ResizeObserver(() => {
    window.clearTimeout(refreshTimer);
    refreshTimer = window.setTimeout(() => ScrollTrigger.refresh(), 200);
  });
  resize.observe(document.body);
  const onClick = () => window.setTimeout(sweep, 100);
  document.addEventListener('click', onClick);
  ScrollTrigger.addEventListener('refresh', sweep);
  ScrollTrigger.addEventListener('scrollEnd', sweep);

  // 히어로 사진 패럴랙스: PC 만, 아주 약하게
  const mm = gsap.matchMedia();
  if (parallax) {
    mm.add('(min-width: 1024px)', () => {
      gsap.to(parallax, {
        y: -32,
        ease: 'none',
        scrollTrigger: { trigger: parallax.closest('section') ?? parallax, start: 'top top', end: 'bottom top', scrub: true },
      });
    });
  }

  teardown = () => {
    document.removeEventListener('contentvisibilityautostatechange', onDrawn, true);
    later = [];
    resize.disconnect();
    for (const o of observers.splice(0)) o.disconnect();
    document.removeEventListener('click', onClick);
    ScrollTrigger.removeEventListener('refresh', sweep);
    ScrollTrigger.removeEventListener('scrollEnd', sweep);
    mm.revert();
    for (const st of ScrollTrigger.getAll()) st.kill();
    for (const el of pending.keys()) {
      gsap.killTweensOf(el);
      gsap.set(el.getAttribute('data-motion') === 'stagger-list' ? [...el.children] : el, { clearProps: CLEAR });
      if (el.getAttribute('data-motion') === 'stat-count') gsap.set(statTargets(el), { clearProps: 'opacity' });
    }
    pending.clear();
    for (const [num, text] of counting) {
      gsap.killTweensOf(num);
      num.textContent = text;
      (num as HTMLElement).style.minWidth = '';
    }
    counting.clear();
    teardown = null;
  };
  let from = performance.now();
  for (const t of first) {
    if (performance.now() - from > SLICE_MS) {
      await turn();
      from = performance.now();
    }
    if (!teardown) return; // 준비하는 사이 움직임 줄이기를 켜 되돌렸다
    prepare(t);
  }
}
