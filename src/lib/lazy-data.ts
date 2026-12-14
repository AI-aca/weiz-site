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
 * 구역이 화면 가까이(위아래 margin 안) 오거나 이미 지나간 뒤, 첫 화면이 끝나면(afterFirstScreen) 한 번 실행한다
 * run 이 약속을 돌려주면 끝난 뒤 구역에 data-loaded 를 단다(구역이 이유를 먼저 적었으면 그대로, 없으면 'ok' · 예외는 'error').
 * 기다리는 구역은 처음부터 data-lazy — 화면 시험(ui-audit harness settle)이 "아직 조회 중인 구역이 없음"을 이것으로 본다.
 * (docs/09: 조회는 구역이 가까워질 때). 통합 메인(hub-data) · 센터 메인(center/lib/dom)이 같이 쓴다.
 * 지켜보기는 처음부터 하고 "가까이 왔음"을 기억한다 — 예전에는 첫 화면이 끝난 뒤에야 지켜보기 시작해서, 그 전에
 * 구역을 지나쳐 내려간 경우(빠르게 내림 · 앵커로 아래에서 시작) 구역이 화면 밖이라 조회가 끝내 돌지 않았다(채점 #138 남은 것 2).
 */
export function whenNear(el: HTMLElement, run: () => void | Promise<unknown>, margin = '400px'): void {
  el.setAttribute('data-lazy', '');
  const call = () =>
    void Promise.resolve()
      .then(run)
      .then(
        () => {
          el.dataset.loaded ??= 'ok';
        },
        () => {
          el.dataset.loaded ??= 'error';
        },
      );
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
      // 가까이 들어왔거나, 이미 화면 위로 지나간 구역(처음 볼 때 아래에서 시작한 경우)
      if (entries.some((e) => e.isIntersecting || e.boundingClientRect.bottom < 0)) {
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
