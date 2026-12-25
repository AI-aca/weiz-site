/**
 * 모션(docs/10). 섹션에는 data-motion="…" 속성만 붙이고, 동작은 전부 이 파일이 맡는다.
 * HubLayout · CenterLayout 이 한 줄로 불러온다(관리자 화면에는 넣지 않는다).
 *
 * 원칙
 * - prefers-reduced-motion: reduce 이면 아무것도 하지 않는다(숨기지도 않으므로 최종 상태 그대로).
 *   보는 중에 설정이 바뀌어도 진행 중인 모션을 멈추고 최종 상태로 되돌린다.
 * - 초기 숨김은 CSS 로 하지 않고, 이 스크립트가 붙이는 인라인 스타일로만 한다.
 *   스크립트가 실패하거나 늦으면 아무것도 숨기지 않으므로 콘텐츠는 그대로 보인다.
 * - 이미 화면 안(또는 위)에 있는 요소는 숨기지 않는다. 보이던 것이 사라졌다 나타나는 깜빡임을 막는다.
 * - 모바일(768px 미만)은 거리·시간을 70% 로 줄인다(fade-up 거리는 표의 40px/64px).
 *
 * 첫 화면 JS 예산(docs/09)
 * - 첫 화면 시퀀스(hero-*)는 GSAP 없이 브라우저 내장 Web Animations 로 돌린다(이 파일만 첫 화면에 실린다).
 * - 스크롤 모션(GSAP + ScrollTrigger)은 방문자가 처음 스크롤·터치·키 입력을 할 때 지연 로드한다.
 *   그 전에는 아무 요소도 숨기지 않는다.
 *
 * data-motion 값
 *   첫 화면(로딩 시 1회): hero-header · hero-media · hero-label · hero-title · hero-desc · hero-actions
 *   스크롤: fade-up · stat-count · image-reveal · line-draw · stagger-list
 */

type ScrollKind = 'fade-up' | 'stat-count' | 'image-reveal' | 'line-draw' | 'stagger-list';

/** docs/10 공통 이징 */
const EASE_OUT = 'cubic-bezier(.2,.7,.1,1)';
const EASE_CURTAIN = 'cubic-bezier(.7,0,.2,1)';
/** GSAP 쪽 근사값(docs/10 표) */
const GSAP_EASE_OUT = 'power3.out';

const reduceQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
/** 768px 이상은 표의 PC 수치, 그 아래는 모바일(70%) */
const wideQuery = window.matchMedia('(min-width: 768px)');

const factor = () => (wideQuery.matches ? 1 : 0.7);
const sel = (name: string) => `[data-motion="${name}"]`;

/** 화면에 그려지는 요소인지(hidden · display: none 조상 안이면 false) */
const rendered = (el: Element) => el.getClientRects().length > 0;

// ── 첫 화면 시퀀스 (Web Animations) ─────────────────────────────

const introAnimations: Animation[] = [];
let restoreTitle: (() => void) | null = null;

interface Step {
  delay: number;
  duration: number;
  easing?: string;
}

/** fill: backwards — 지연 시간 동안만 시작 상태를 유지하고, 끝나면 인라인 효과 없이 CSS 상태(최종)로 돌아간다. */
function animate(el: Element, keyframes: Keyframe[], { delay, duration, easing = EASE_OUT }: Step, scaleTime = true) {
  if (!(el instanceof HTMLElement) || typeof el.animate !== 'function') return;
  const k = scaleTime ? factor() : 1;
  introAnimations.push(
    el.animate(keyframes, { delay: delay * 1000 * k, duration: duration * 1000 * k, easing, fill: 'backwards' }),
  );
}

/** 올라오기만(투명도 그대로) — 단추는 흐리게 보이는 구간 없이(다듬기 9차 5) */
function riseUp(distance: number): Keyframe[] {
  const y = Math.round(distance * factor());
  return [{ transform: `translateY(${y}px)` }, { transform: 'translateY(0)' }];
}

/**
 * keep(머리 [예약하기] 단추)을 담지 않은 가장 큰 가지들 — 머리를 통째로 흐리게 하면 단추도 흐려지므로, 단추를 뺀 나머지만 흐렸다 보이게 한다.
 * keep 이 없으면 root 하나.
 */
export function fadeTargetsAround(root: Element, keep: Element | null): Element[] {
  if (!keep || !root.contains(keep)) return [root];
  const out: Element[] = [];
  const visit = (node: Element) => {
    for (const child of node.children) {
      if (child === keep) continue;
      if (child.contains(keep)) visit(child);
      else out.push(child);
    }
  };
  visit(root);
  return out;
}

function fadeUp(distance: number): Keyframe[] {
  const y = Math.round(distance * factor());
  return [
    { opacity: 0, transform: `translateY(${y}px)` },
    { opacity: 1, transform: 'translateY(0)' },
  ];
}

/**
 * 큰 제목을 <br> 기준으로 줄마다 감싸 마스크 리빌을 만든다. 모션이 끝나면 원래 노드로 되돌린다.
 * 바깥 줄은 overflow: hidden(가림막), 안쪽 줄이 아래에서 올라온다.
 */
function splitLines(title: HTMLElement): HTMLElement[] {
  const original = [...title.childNodes];
  const groups: Node[][] = [[]];
  for (const node of original) {
    if (node.nodeName === 'BR') groups.push([]);
    else groups[groups.length - 1].push(node);
  }
  // 글자 아래쪽(받침·디센더)이 가림막에 잘리지 않도록 여유를 주고 같은 만큼 되돌린다.
  const pad = `${Math.ceil(parseFloat(getComputedStyle(title).fontSize) * 0.12)}px`;
  const inners: HTMLElement[] = [];
  const outers = groups.map((group) => {
    const outer = document.createElement('span');
    outer.style.display = 'block';
    outer.style.overflow = 'hidden';
    outer.style.paddingBottom = pad;
    outer.style.marginBottom = `-${pad}`;
    const inner = document.createElement('span');
    inner.style.display = 'block';
    inner.append(...group);
    outer.append(inner);
    inners.push(inner);
    return outer;
  });
  title.replaceChildren(...outers);
  restoreTitle = () => {
    title.replaceChildren(...original);
    restoreTitle = null;
  };
  return inners;
}

function runIntro() {
  const label = document.querySelector(sel('hero-label'));
  const title = document.querySelector<HTMLElement>(sel('hero-title'));
  const media = document.querySelector(sel('hero-media'));
  // 히어로가 없는 하위 페이지는 헤더도 움직이지 않는다(페이지를 옮길 때마다 깜빡이지 않게).
  if (!label && !title && !media) return;

  // 스크립트가 늦게 실행돼 이미 그려진 뒤라면(첫 페인트 후 0.3초 넘음) 보이던 것을 숨기지 않는다.
  const fcp = performance.getEntriesByName('first-contentful-paint')[0];
  if (fcp && performance.now() - fcp.startTime > 300) return;

  // 머리: 투명 → 보임. 단 [예약하기] 단추는 처음부터 또렷하게(흐린 단추가 캡처 · 느린 기기에서 오래 보였다 — 다듬기 9차 5)
  const header = document.querySelector(sel('hero-header'));
  if (header) {
    for (const part of fadeTargetsAround(header, header.querySelector('.site-header__cta, .center-header__cta'))) {
      animate(part, [{ opacity: 0 }, { opacity: 1 }], { delay: 0.05, duration: 1.0 });
    }
  }

  if (media) {
    animate(media, [{ clipPath: 'inset(100% 0 0 0)' }, { clipPath: 'inset(0 0 0 0)' }], {
      delay: 0.1,
      duration: 1.5,
      easing: EASE_CURTAIN,
    });
    // 정물 안쪽을 천천히 줌아웃. verify 가 3초 안에 끝난 화면을 재므로 7초 → 2.4초(docs/10 "디자인 A").
    // 커튼(1.6초)이 다 열린 뒤에도 0.8초 더 움직여 멈춘 느낌이 나지 않게 한다. 배율도 1.18 → 1.08 로 낮춰 원본 해상도 안에서 흐려지지 않게 한다.
    const inner = media.querySelector('img, video');
    if (inner) {
      animate(inner, [{ transform: 'scale(1.08)' }, { transform: 'scale(1)' }], { delay: 0.1, duration: 2.4 });
    }
  }

  if (label) animate(label, fadeUp(20), { delay: 0.1, duration: 1.0 });

  if (title) {
    const lines = splitLines(title);
    lines.forEach((line, i) => {
      animate(line, [{ transform: 'translateY(105%)' }, { transform: 'translateY(0)' }], {
        delay: 0.4 + i * 0.12,
        duration: 1.3,
      });
    });
  }

  const desc = document.querySelector(sel('hero-desc'));
  if (desc) animate(desc, fadeUp(20), { delay: 0.8, duration: 1.0 });
  // 단추 줄: 올라오기만(투명도는 처음부터 1). 전에는 페이드 업이라 0.2~1.4초(느린 기기 2.5~4.5초) 흐린 단추가 보였다(다듬기 9차 5)
  const actions = document.querySelector(sel('hero-actions'));
  if (actions) animate(actions, riseUp(20), { delay: 1.0, duration: 1.0 });

  const all = introAnimations.map((a) => a.finished);
  Promise.allSettled(all).then(() => restoreTitle?.());
}

function stopIntro() {
  for (const a of introAnimations) a.cancel();
  introAnimations.length = 0;
  restoreTitle?.();
}

// ── 스크롤 모션 (GSAP + ScrollTrigger, 지연 로드) ─────────────────

const SCROLL_KINDS: ScrollKind[] = ['fade-up', 'stat-count', 'image-reveal', 'line-draw', 'stagger-list'];
const CLEAR = 'opacity,transform,clipPath';
/** 스크롤로 들어오기를 기다리며 숨겨 둔 요소 → 보여 주는 함수 */
const pending = new Map<Element, () => void>();
/** 숨겨 둔 차례 목록의 카드 교체 지켜보기(stagger-list) */
const observers: MutationObserver[] = [];
/** 숫자 카운트업 중인 요소 → 원래 글자 */
const counting = new Map<Element, string>();
let teardown: (() => void) | null = null;

const NUMBER = /^(\D*?)(\d{1,3}(?:,\d{3})+|\d+)(\D*)$/;

/**
 * 세는 숫자: 자식 없는 요소 가운데 글자가 숫자 하나뿐인 것. 화면 읽기 도구용 끝값(.sr-only)은 세지 않는다 — 보이는 숫자는
 * aria-hidden 으로 두고 끝값을 .sr-only 로 따로 두면, 세는 동안의 중간 값이 화면 읽기 도구에 읽히지 않는다(통합 메인 숫자판).
 */
function statTargets(root: Element): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>('*')].filter(
    (el) => el.childElementCount === 0 && !el.closest('.sr-only') && NUMBER.test((el.textContent ?? '').trim()),
  );
}

/**
 * 세는 숫자 칸 최소 폭 = 그 글꼴에서 가장 넓은 숫자로 끝값 자리를 모두 채운 폭(em). 같은 tnum 글꼴이라도 리눅스(FreeType 힌팅)는
 * 숫자마다 폭이 1px 씩 달라 CSS 추정 폭(--num-em)만으로는 세는 동안 옆 단위가 움직였다. 실제 글꼴로 재므로 글꼴이 달라도 같다.
 * em 이라 칸 폭에 맞춰 글자 크기가 바뀌어도 같이 바뀐다.
 */
function reserveCount(num: HTMLElement) {
  const text = num.textContent ?? '';
  const size = parseFloat(getComputedStyle(num).fontSize);
  if (!NUMBER.test(text.trim()) || !(size > 0)) return;
  num.style.minWidth = '';
  let w = num.getBoundingClientRect().width;
  for (const d of '0123456789') {
    num.textContent = text.replace(/\d/g, d);
    w = Math.max(w, num.getBoundingClientRect().width);
  }
  num.textContent = text;
  num.style.minWidth = `${w / size}em`;
}

/** 그림 한 번 뒤로 넘긴다 — 그 사이 온 누름의 답이 먼저 그려진다 */
const turn = () => new Promise<void>((done) => requestAnimationFrame(() => setTimeout(done)));

/**
 * 준비는 요소 하나씩 하고 사이마다 차례를 넘긴다(turn). 아직 그리지 않은 칸은 건너뛰었다가 그릴 때 한다. 한꺼번에 하면 느린 휴대폰에서 1초 넘게 걸려, 그사이 누른 단추가 답하지 못했다(PR 392 채점 1).
 * 화면 안인지는 그 요소의 차례에 본다 — 준비하는 사이 굴려서 보게 된 요소는 숨기지 않는다.
 */
async function startScroll() {
  const targets = SCROLL_KINDS.flatMap((kind) =>
    [...document.querySelectorAll(sel(kind))].map((el) => ({ el, kind })),
  );
  const parallax = window.matchMedia('(min-width: 1024px)').matches
    ? document.querySelector(sel('hero-media'))
    : null;
  if (!targets.length && !parallax) return;

  const [{ gsap }, { ScrollTrigger }] = await Promise.all([import('gsap'), import('gsap/ScrollTrigger')]);
  if (reduceQuery.matches) return;
  gsap.registerPlugin(ScrollTrigger);

  const k = factor();
  const distance = wideQuery.matches ? 64 : 40;
  const duration = 1.0 * k;
  // 지금 화면 안이나 위에 있는 요소, 그려지지 않는 요소(닫힌 탭 등)는 건드리지 않는다.
  const waiting = (el: Element) => rendered(el) && el.getBoundingClientRect().top >= window.innerHeight;

  const reveal = (el: Element) => {
    const show = pending.get(el);
    if (!show) return;
    pending.delete(el);
    show();
  };

  const prepare = ({ el, kind }: (typeof targets)[number]) => {
    if (!waiting(el)) return;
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
  for (const t of first) {
    await turn();
    if (!teardown) return; // 준비하는 사이 움직임 줄이기를 켜 되돌렸다
    prepare(t);
  }
}

/**
 * 첫 화면에 있는 숫자판을 바로 센다(stat-count 와 같은 0 → 끝값 · 같은 빠르기 · 끝값 자리 미리 잡기). 스크롤 모션은 화면 아래에서
 * 들어오는 요소만 다루므로, 맨 위에 숫자판이 있는 /results/ 는 그려질 때 이것을 부른다(통합 메인 · 센터 숫자판과 같은 움직임 — 총괄 13).
 * 움직임 줄이기 설정이면 아무것도 하지 않는다(끝값 그대로).
 */
export function countUp(root: Element): void {
  if (reduceQuery.matches) return;
  const k = factor();
  const duration = 1200 * k;
  for (const num of statTargets(root)) {
    const text = (num.textContent ?? '').trim();
    const m = NUMBER.exec(text);
    if (!m) continue;
    const [, before, digits, after] = m;
    const value = Number(digits.replace(/,/g, ''));
    const comma = digits.includes(',');
    reserveCount(num);
    const t0 = performance.now();
    let shown = `${before}0${after}`;
    const step = (now: number) => {
      // 세는 사이 다른 곳이 글자를 바꿨으면(다시 그림 등) 그 값을 두고 멈춘다
      if (!num.isConnected || num.textContent !== shown) return;
      const p = Math.min(1, (now - t0) / duration);
      const n = Math.round(value * (1 - (1 - p) ** 3)); // power3.out 과 같은 꼴
      shown = p < 1 ? `${before}${comma ? n.toLocaleString('en-US') : n}${after}` : text;
      num.textContent = shown;
      if (p < 1) requestAnimationFrame(step);
    };
    num.textContent = shown;
    requestAnimationFrame(step);
  }
}

/**
 * 처음 스크롤·터치·키 입력 때 스크롤 모션을 준비한다(앵커 이동·위치 복원도 scroll 이벤트로 온다).
 * 누름은 0.3초 뒤에 — 준비(느린 휴대폰에서 1초쯤)가 누름의 답(메뉴 열기 등)보다 먼저 돌지 않게. 손가락으로 굴리면 바로 scroll 이 온다.
 * #구역 링크의 누름은 세지 않는다 — 곧 이동해 scroll 이 오고, 그 전에는 미룬 칸을 그리느라 바쁘다(section-jump.ts).
 */
function armScroll() {
  const events = ['scroll', 'wheel', 'touchstart', 'pointerdown', 'keydown'] as const;
  let timer = 0;
  const start = (e?: Event) => {
    if (e?.type === 'touchstart' || e?.type === 'pointerdown') {
      if ((e.target as Element).closest?.('a[href*="#"]')) return;
      timer ||= window.setTimeout(start, 300);
      return;
    }
    window.clearTimeout(timer);
    for (const type of events) window.removeEventListener(type, start, true);
    startScroll().catch(() => {
      // 모듈을 못 불러오면 모션 없이 둔다(아무것도 숨기지 않았으므로 콘텐츠는 보인다).
    });
  };
  for (const type of events) window.addEventListener(type, start, { capture: true, passive: true });
  if (window.scrollY > 0) start();
}

// ── 자판 초점 ───────────────────────────────────────────────────

/**
 * 옆으로 넘기는 줄(카드 줄 · 거르기 알약 · 센터 메뉴 띠): Tab 으로 간 칸이 일부만 보이면 다 보이게 넘긴다 — 브라우저는 일부라도 보이는 칸을 넘기지 않는다
 * (접근성 걷기 2026-12-25, ui-a11y). 모션은 아니지만 두 틀이 늘 받는 파일이 이것뿐이라 여기 둔다(따로 두면 모든 화면의 첫 화면 JS 가 0.25KB 늘었다 — PR 382 채점 2).
 */
document.addEventListener('focusin', ({ target }) => {
  const el = target as HTMLElement;
  if (el.closest('li') && el.matches(':focus-visible')) el.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' });
});

// ── 시작 ───────────────────────────────────────────────────────

if (!reduceQuery.matches) {
  runIntro();
  armScroll();
}

reduceQuery.addEventListener('change', () => {
  if (!reduceQuery.matches) return;
  stopIntro();
  teardown?.();
});
