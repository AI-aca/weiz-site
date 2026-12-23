/**
 * after-paint.ts — load 때 받던 조각(scroll-lock · section-jump-follow)을 첫 그리기 뒤로 미루는 도우미와 그 연결.
 * PR 324 채점 D3: 작은 판이 같은 출처가 되자 load 가 첫 그리기보다 먼저 와 그 받기가 첫 그리기 앞에 끼었다(Lighthouse 가 FCP 에 셈함).
 * 이 파일은 브라우저 없이 전역(document · addEventListener · performance · PerformanceObserver · setTimeout)을 흉내 내 순서만 본다.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const read = (p: string) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');

type Fn = (...a: unknown[]) => void;
function fakeWorld(opts: { complete?: boolean; paintedAlready?: boolean } = {}) {
  const g = globalThis as Record<string, unknown>;
  const saved = Object.fromEntries(['document', 'addEventListener', 'performance', 'PerformanceObserver', 'setTimeout'].map((k) => [k, g[k]]));
  const loadFns: Fn[] = [];
  const observers: Fn[] = [];
  const timers: Fn[] = [];
  let painted = !!opts.paintedAlready;
  const fcpList = () => (painted ? [{ name: 'first-contentful-paint' }] : []);
  Object.assign(g, {
    document: { readyState: opts.complete ? 'complete' : 'interactive' },
    addEventListener: (type: string, fn: Fn) => type === 'load' && loadFns.push(fn),
    performance: { getEntriesByName: (n: string) => (n === 'first-contentful-paint' ? fcpList() : []) },
    PerformanceObserver: class {
      cb: Fn;
      constructor(cb: Fn) {
        this.cb = cb;
      }
      observe() {
        observers.push(() => this.cb({ getEntriesByName: (n: string) => (n === 'first-contentful-paint' ? fcpList() : []) }));
      }
      disconnect() {}
    },
    setTimeout: (fn: Fn) => timers.push(fn),
  });
  return {
    load: () => {
      (g.document as { readyState: string }).readyState = 'complete';
      for (const f of loadFns.splice(0)) f();
    },
    paint: () => {
      painted = true;
      for (const f of observers) f();
    },
    timeout: () => {
      for (const f of timers.splice(0)) f();
    },
    restore: () => Object.assign(g, saved),
  };
}

async function load() {
  try {
    return await import('../after-paint.ts');
  } catch (e) {
    assert.fail(`src/lib/after-paint.ts 를 불러오지 못했다(도우미 없음): ${(e as Error).message}`);
  }
}

test('load 가 첫 그리기보다 먼저 와도 첫 그리기 뒤에 한 번만 부른다', async () => {
  const { afterLoadAndPaint } = await load();
  const w = fakeWorld();
  try {
    let n = 0;
    afterLoadAndPaint(() => n++);
    w.load();
    assert.equal(n, 0, 'load 만으로 불렀다 — 첫 그리기 앞에 받기가 낀다');
    w.paint();
    assert.equal(n, 1);
    w.timeout();
    w.paint();
    assert.equal(n, 1, '두 번 불렀다');
  } finally {
    w.restore();
  }
});

test('첫 그리기가 먼저면 load 때 부르고, 이미 둘 다 지났으면 바로 부른다', async () => {
  const { afterLoadAndPaint } = await load();
  let w = fakeWorld();
  try {
    let n = 0;
    afterLoadAndPaint(() => n++);
    w.paint();
    assert.equal(n, 0, 'load 전에 불렀다');
    w.load();
    assert.equal(n, 1);
  } finally {
    w.restore();
  }
  w = fakeWorld({ complete: true, paintedAlready: true });
  try {
    let n = 0;
    afterLoadAndPaint(() => n++);
    assert.equal(n, 1, 'load · 첫 그리기 뒤에 붙였는데 부르지 않았다');
  } finally {
    w.restore();
  }
});

test('첫 그리기 기록이 오지 않아도(숨은 탭 등) 시간 상한 뒤 load 를 보고 부른다', async () => {
  const { afterLoadAndPaint } = await load();
  const w = fakeWorld();
  try {
    let n = 0;
    afterLoadAndPaint(() => n++);
    w.timeout();
    assert.equal(n, 0, 'load 전에 불렀다');
    w.load();
    assert.equal(n, 1, '첫 그리기 기록 없이 load 가 왔는데 부르지 않았다');
  } finally {
    w.restore();
  }
});

test('센터 메인 조각(section-jump-follow · scroll-lock)은 load 가 아니라 afterLoadAndPaint 로 받는다', () => {
  for (const [file, chunk] of [
    ['lib/section-jump.ts', 'section-jump-follow'],
    ['components/common/BottomBar.astro', 'scroll-lock'],
  ]) {
    const src = read(file);
    assert.ok(!/addEventListener\(\s*'load'/.test(src), `${file}: 아직 load 때 바로 ${chunk} 를 받는다`);
    assert.match(src, /afterLoadAndPaint\(/, `${file}: afterLoadAndPaint 로 미루지 않았다`);
    assert.ok(src.includes(chunk), `${file}: ${chunk} 받기가 사라졌다`);
  }
});
