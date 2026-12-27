import type { SupabaseClient } from '@supabase/supabase-js';

/**
 * 방문자 화면의 DB 조회를 첫 화면 뒤로 미루는 도우미(docs/09 "Supabase 조회는 섹션이 화면에 가까워질 때").
 *
 * - lazySupabase(): supabase-js(약 56KB gzip)를 정적 import 하지 않고 처음 조회할 때 동적 import 한다.
 *   빌드 결과에서 별도 파일로 나뉘어 첫 화면 JS 에 들지 않는다(npm run check 의 성능 예산이 검사).
 *   클라이언트 생성은 여전히 src/lib/supabase.ts 의 getSupabase() 한 곳에서만 한다.
 * - afterFirstScreen(): 페이지 load 와 첫 그리기(최대 3초) 뒤 브라우저가 한가해지고(최대 1초), 그때 돌고 있던 첫 화면 등장 모션이
 *   끝나면(최대 2초) 끝나는 약속. 등장 모션이 없으면(동작 줄이기 설정 등) 기다리지 않는다.
 *   메인 페이지 섹션의 조회(whenNear)가 이것을 기다려, 느린 모바일 회선에서 첫 화면 글꼴·제목보다 먼저
 *   대역폭을 쓰지 않게 한다. 글 상세처럼 조회 결과가 곧 첫 화면인 곳은 기다리지 않는다.
 */
let pending: Promise<SupabaseClient | null> | null = null;

export function lazySupabase(): Promise<SupabaseClient | null> {
  if (pending) return pending;
  const p = import('./supabase').then(({ getSupabase }) => getSupabase());
  pending = p;
  // 파일을 못 받았으면(회선 끊김 등) 다음 조회 때 다시 시도한다.
  p.catch(() => {
    if (pending === p) pending = null;
  });
  return p;
}

/** 첫 화면 등장 모션을 기다리는 최대 시간(ms). 모션이 길어져도 조회가 이보다 늦어지지 않는다. */
const INTRO_WAIT_MAX = 2000;

let firstScreen: Promise<void> | null = null;

/** 지금 돌고 있는 유한한 애니메이션(첫 화면 등장 모션)이 끝나기를 기다린다. 무한 반복은 제외. */
function introDone(): Promise<void> {
  const running = document
    .getAnimations()
    .filter((a) => a.playState === 'running' && Number.isFinite(Number(a.effect?.getComputedTiming().endTime)));
  if (running.length === 0) return Promise.resolve();
  const all = Promise.allSettled(running.map((a) => a.finished)).then(() => undefined);
  const cap = new Promise<void>((resolve) => setTimeout(resolve, INTRO_WAIT_MAX));
  return Promise.race([all, cap]);
}

/** 첫 그리기(FCP)를 기다리는 최대 시간(ms). 첫 그리기 기록을 못 받는 브라우저에서도 조회가 이보다 늦어지지 않는다. */
const FIRST_PAINT_WAIT_MAX = 3000;

/**
 * 첫 그리기(first-contentful-paint)가 끝나기를 기다린다. load 가 먼저 끝나도 글꼴 대기 때문에 첫 그리기가
 * 늦을 수 있어(2026-12-05 측정: load 135ms, 첫 그리기 322ms), load 만 보면 조회가 첫 화면보다 먼저 끝났다.
 */
function firstPaint(): Promise<void> {
  return new Promise<void>((resolve) => {
    const painted = () => performance.getEntriesByType('paint').some((e) => e.name === 'first-contentful-paint');
    if (painted() || typeof PerformanceObserver === 'undefined') return resolve();
    const timer = setTimeout(done, FIRST_PAINT_WAIT_MAX);
    let observer: PerformanceObserver | null = null;
    function done() {
      clearTimeout(timer);
      observer?.disconnect();
      resolve();
    }
    try {
      observer = new PerformanceObserver(() => {
        if (painted()) done();
      });
      observer.observe({ type: 'paint', buffered: true });
    } catch {
      done();
    }
  });
}

/**
 * 조회 결과가 곧 첫 화면인 곳(글 · 일정의 대체 주소)이 HTML 에 있는 제목 틀부터 보이게 첫 그리기까지만 기다린다(load · 쉬는 때는 기다리지 않음).
 * 그리기 전에 supabase 조각(57KB)을 받기 시작하면 느린 휴대폰에서 그 틀까지 늦어졌다(2.9초, 사이트 2차 채점 2026-12-27). 뒤에 열린 탭은 그리지 않으므로 바로 끝난다.
 */
export const afterFirstPaint = (): Promise<void> => (document.visibilityState === 'hidden' ? Promise.resolve() : firstPaint());

/**
 * 조회를 시작한 뒤 구역에 data-loaded 를 다는 시간 한계(ms). 넘으면 'timeout'(빌드 때 그림은 그대로, 늦게 끝난 조회는 화면을 바꾸고 표시도 고친다).
 * 조회 한 번은 이보다 길 수 있다: 요청마다 10초(src/lib/supabase.ts) × postgrest-js 다시 시도 3번(1 · 2 · 4초 쉼) ≈ 47초, supabase 조각 import 는 한계 없음.
 * 이 PC(Windows)의 브라우저 시험에서 로컬 조각 요청이 가끔 10~20초 멈춘다(채점 #145 B-2 — 단순 node 서버로도 같음, 2026-12-15 weiz-qa/reviews/138/followup/rework1).
 */
export const LAZY_DEADLINE_MS = 15_000;

/**
 * 구역이 화면 가까이(위아래 margin 안) 오면, 첫 화면이 끝난 뒤(afterFirstScreen) 한 번 실행한다(docs/09: 조회는 구역이 가까워질 때).
 * 통합 메인(hub-data) · 센터 메인(center/lib/dom)이 같이 쓴다.
 * - 지켜보기는 처음부터 한다: 첫 화면이 끝나기 전에 구역이 가까이 왔다가 지나가도(천천히 굴려 내려감) 그 사실을 기억했다가 첫 화면 뒤에 읽는다.
 *   예전에는 첫 화면이 끝난 뒤에야 지켜보기 시작해, 그 사이 지나친 구역은 위로 다시 올라갈 때까지 읽지 않았다(채점 #138 남은 것 2).
 * - 한 번에 멀리 뛰어(맨 아래로 · #구역 주소) 가까이 온 적이 없는 구역은 읽지 않는다 — 다시 가까이 오면(위아래 margin 안) 그때 읽는다
 *   (안 보이는 구역을 미리 조회하지 않음, 총괄 결정 2026-12-15 #145 B-1). 위에서 늦게 바뀐 구역은 브라우저 스크롤 고정(overflow-anchor)으로 보던 화면이 튀지 않는다.
 * - 기다리는 구역은 처음부터 data-lazy, run 이 약속을 돌려주면 끝난 뒤 data-loaded(구역이 이유를 먼저 적었으면 그대로, 없으면 'ok' · 예외는 'error'),
 *   시작 뒤 LAZY_DEADLINE_MS 안에 안 끝나면 'timeout'. 화면 시험(ui-audit harness settle · ui-same 늦게 읽는 구역)이 이것을 본다.
 */
export function whenNear(el: HTMLElement, run: () => void | Promise<unknown>, margin = '400px'): void {
  el.setAttribute('data-lazy', '');
  const call = () => {
    const timer = setTimeout(() => {
      el.dataset.loaded ??= 'timeout';
    }, LAZY_DEADLINE_MS);
    void Promise.resolve()
      .then(run)
      .then(
        () => {
          if (!el.dataset.loaded || el.dataset.loaded === 'timeout') el.dataset.loaded = 'ok';
        },
        () => {
          if (!el.dataset.loaded || el.dataset.loaded === 'timeout') el.dataset.loaded = 'error';
        },
      )
      .finally(() => clearTimeout(timer));
  };
  if (!('IntersectionObserver' in window)) {
    void afterFirstScreen().then(call);
    return;
  }
  let near = false;
  let ready = false;
  let done = false;
  const fire = () => {
    if (done || !near || !ready) return;
    done = true;
    observer.disconnect();
    call();
  };
  const observer = new IntersectionObserver(
    (entries) => {
      if (entries.some((e) => e.isIntersecting)) {
        near = true;
        fire();
      }
    },
    { rootMargin: `${margin} 0px` },
  );
  observer.observe(el);
  void afterFirstScreen().then(() => {
    ready = true;
    fire();
  });
}

export function afterFirstScreen(): Promise<void> {
  firstScreen ??= new Promise<void>((resolve) => {
    if (document.readyState === 'complete') resolve();
    else window.addEventListener('load', () => resolve(), { once: true });
  })
    .then(firstPaint)
    .then(
      () =>
        new Promise<void>((resolve) => {
          if ('requestIdleCallback' in window) window.requestIdleCallback(() => resolve(), { timeout: 1000 });
          else setTimeout(resolve, 200);
        }),
    )
    .then(introDone);
  return firstScreen;
}
