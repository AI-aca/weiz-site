/**
 * font-hold.ts — 센터 메인 센터 이야기 · 공지사항 칸 · 글 목록의 글꼴 미룸(data-font-hold)을 언제 푸는가.
 * 마지막 점검 1223b N3: 송도센터 휴대폰에서 굴리지 않는 방문자도 첫 그리기 · load 뒤 쉬는 때 풀려 칸의 글꼴 조각 · 카드 그림을 받았다(333 → 650KB).
 * 이 파일은 브라우저 없이 전역(document · addEventListener · performance · IntersectionObserver · requestIdleCallback · setTimeout)을 흉내 내 순서만 본다.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';

type Fn = (...a: unknown[]) => void;
const KEYS = ['window', 'document', 'addEventListener', 'removeEventListener', 'performance', 'PerformanceObserver', 'IntersectionObserver', 'requestIdleCallback', 'setTimeout'];

function fakeWorld(opts: { complete: boolean }) {
  const g = globalThis as Record<string, unknown>;
  const saved = Object.fromEntries(KEYS.map((k) => [k, g[k]]));
  const listeners = new Map<string, Fn>();
  const loadFns: Fn[] = [];
  const idle: Fn[] = [];
  const ios: { cb: Fn; watched: unknown[]; margin: string; off: boolean }[] = [];
  const win: Record<string, unknown> = {};
  Object.assign(g, {
    window: win,
    document: { readyState: opts.complete ? 'complete' : 'interactive' },
    addEventListener: (type: string, fn: Fn) => (type === 'load' ? loadFns.push(fn) : listeners.set(type, fn)),
    removeEventListener: (type: string, fn: Fn) => listeners.get(type) === fn && listeners.delete(type),
    // 첫 그리기는 이미 지났다 — load 만 기다리게 해 순서를 본다
    performance: { getEntriesByName: (n: string) => (n === 'first-contentful-paint' ? [{ name: n }] : []) },
    PerformanceObserver: class {
      observe() {}
      disconnect() {}
    },
    IntersectionObserver: class {
      rec: { cb: Fn; watched: unknown[]; margin: string; off: boolean };
      constructor(cb: Fn, o: { rootMargin: string }) {
        this.rec = { cb, watched: [], margin: o.rootMargin, off: false };
        ios.push(this.rec);
      }
      observe(el: unknown) {
        this.rec.watched.push(el);
      }
      disconnect() {
        this.rec.off = true;
      }
    },
    requestIdleCallback: (fn: Fn) => idle.push(fn),
    setTimeout: (fn: Fn) => idle.push(fn),
  });
  win.IntersectionObserver = g.IntersectionObserver;
  win.requestIdleCallback = g.requestIdleCallback;
  return {
    listeners,
    ios,
    load: () => {
      (g.document as { readyState: string }).readyState = 'complete';
      for (const f of loadFns.splice(0)) f();
    },
    /** 쉬는 때 · 시간 넘김에 걸어 둔 것을 모두 부른다(굴리지 않고 오래 둠) */
    idle: () => {
      for (const f of idle.splice(0)) f();
    },
    restore: () => Object.assign(g, saved),
  };
}

function el() {
  const attrs = new Set(['data-font-hold']);
  return { attrs, removeAttribute: (n: string) => attrs.delete(n), hasAttribute: (n: string) => attrs.has(n) };
}

async function load() {
  try {
    return await import('../font-hold.ts');
  } catch (e) {
    assert.fail(`src/lib/font-hold.ts 를 불러오지 못했다: ${(e as Error).message}`);
  }
}

test('센터 칸 미룸(지켜볼 칸 있음): 굴리지 않으면 load · 첫 그리기 · 쉬는 때가 지나도 풀지 않는다(1223b N3) · 가까워짐 지켜보기는 load · 첫 그리기 뒤에 건다(768 은 칸이 처음부터 300px 안) · 가까워지면 푼다', async () => {
  const { releaseFontHoldWhenNear } = await load();
  const w = fakeWorld({ complete: false });
  try {
    const held = el();
    releaseFontHoldWhenNear(held as unknown as HTMLElement);
    assert.equal(w.ios.length, 0, 'load 전에 가까워짐 지켜보기를 걸었다 — 칸이 처음부터 가까우면 첫 그리기 전에 풀어 조각을 받는다');
    w.load();
    w.idle();
    w.idle();
    assert.equal(held.hasAttribute('data-font-hold'), true, '굴리지 않았는데 쉬는 때에 미룸을 풀었다(칸의 글꼴 조각 · 카드 그림을 받음)');
    assert.equal(w.ios.length, 1, 'load · 첫 그리기 뒤에 가까워짐 지켜보기가 없다');
    assert.deepEqual(w.ios[0].watched, [held]);
    assert.equal(w.ios[0].margin, '0px 0px 300px 0px');
    w.ios[0].cb([{ isIntersecting: false }]);
    assert.equal(held.hasAttribute('data-font-hold'), true);
    w.ios[0].cb([{ isIntersecting: true }]);
    assert.equal(held.hasAttribute('data-font-hold'), false, '칸이 가까워졌는데 풀지 않았다');
    assert.equal(w.ios[0].off, true);
    assert.equal(w.listeners.size, 0, '푼 뒤에도 움직임 듣기가 남았다');
  } finally {
    w.restore();
  }
});

test('센터 칸 미룸: 첫 굴리기 · 키는 load 전이라도 바로 푼다(칸에 닿기 전에 줄바꿈을 바꿔 둠, PR 324 채점 D3) · 누름은 답이 그려질 틈(0.3초) 뒤에 · 푼 뒤에는 지켜보기를 걸지 않는다', async () => {
  const { releaseFontHoldWhenNear } = await load();
  for (const type of ['scroll', 'pointerdown', 'keydown', 'touchstart']) {
    const w = fakeWorld({ complete: false });
    try {
      const held = el();
      releaseFontHoldWhenNear(held as unknown as HTMLElement);
      w.listeners.get(type)?.();
      if (type === 'pointerdown' || type === 'touchstart') {
        // 누르자마자 풀면 칸을 다시 배치하느라 메뉴 열기가 늦다(휴대폰 속도 점검 2026-12-25)
        assert.equal(held.hasAttribute('data-font-hold'), true, `${type}: 누름의 답이 그려지기 전에 풀었다`);
        w.idle(); // 걸어 둔 시간이 지남
      }
      assert.equal(held.hasAttribute('data-font-hold'), false, `${type}: 풀지 않았다`);
      w.load();
      assert.equal(w.ios.length, 0, `${type}: 이미 풀었는데 지켜보기를 걸었다`);
    } finally {
      w.restore();
    }
  }
});

test('글 목록 미룸(지켜보기 없음 — 둘째 카드가 첫 화면에 걸림): load · 첫 그리기 뒤 쉬는 때 푼다(굴리지 않아도 원래 글꼴)', async () => {
  const { releaseFontHoldWhenNear } = await load();
  const w = fakeWorld({ complete: false });
  try {
    const held = el();
    releaseFontHoldWhenNear(held as unknown as HTMLElement, null);
    w.idle();
    assert.equal(held.hasAttribute('data-font-hold'), true, 'load 전에 풀었다');
    w.load();
    w.idle();
    assert.equal(held.hasAttribute('data-font-hold'), false, '쉬는 때가 지났는데 풀지 않았다');
    assert.equal(w.ios.length, 0);
  } finally {
    w.restore();
  }
});

test('풀 때 한 번 부르는 일(onRelease — 센터 이야기 카드 그림을 곧바로 받기, PR 332 채점 D3): 풀기 전에는 부르지 않고, 굴리기 · 가까워짐이 겹쳐도 한 번', async () => {
  const { releaseFontHoldWhenNear } = await load();
  const w = fakeWorld({ complete: false });
  try {
    const held = el();
    let n = 0;
    releaseFontHoldWhenNear(held as unknown as HTMLElement, held as unknown as HTMLElement, () => n++);
    w.load();
    w.idle();
    assert.equal(n, 0, '풀기 전에 불렀다');
    const scroll = w.listeners.get('scroll');
    w.ios[0].cb([{ isIntersecting: true }]);
    scroll?.();
    w.ios[0].cb([{ isIntersecting: true }]);
    assert.equal(held.hasAttribute('data-font-hold'), false);
    assert.equal(n, 1, `풀 때 한 번 불러야 한다(${n}번)`);
  } finally {
    w.restore();
  }
});
