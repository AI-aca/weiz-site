/**
 * 시간이 글 길이에 선형인지 · 큰 입력에서 일찍 멈추는지 보는 시험 도우미. 느리거나 바쁜 실행기에서도 뜻이 같게, 견줌 기준을 늘 같은 실행 안에서 잡는다.
 *
 * "0.1초 안" 같은 절대 시간은 실행기가 느리면 떨어지고(aiTextCheck 200ms 기준에 490ms), n 과 2n 의 비(선형 2 · 제곱 4, 기준 3)는
 * n 쪽이 한 번 늦게 재지면 제곱도 2.05 ~ 2.8 로 나와 선형으로 잘못 봤다(자가 시험이 GitHub 에서 5번, 2026-12-23 ~ 24). 그래서
 *   1. 길이 n 과 4n 을 번갈아 잰다. 선형이면 약 4, 제곱이면 약 16 이고 기준은 가운데인 8 — 어느 쪽이든 두 배 어긋나야 잘못 본다.
 *   2. 가장 빠른 값은 판마다 새로 잡지 않고 이어서 모은다. 늦게 잰 값은 판이 늘수록 빠지므로 참값에 가까워진다.
 *      예전에는 세 판 가운데 한 판만 기준에 들면 통과라, 판을 늘릴수록 제곱을 놓치기 쉬웠다.
 *      비가 기준의 3/4(6) 을 넘으면 통과로 끝내지 않고 더 잰다 — 첫 판의 짧은 글이 통째로 늦게 재지면 제곱도 7.19 로 나와 그 판에서 통과했다
 *      (자가 시험이 GitHub 에서, 2026-12-25). 기준 8 은 끝까지 재고도 6 ~ 8 사이일 때만 쓴다.
 *   3. 폭발 막이: 4n 글이 ceilingMs(기본 2초) 를 넘으면 비와 상관없이 실패(지수 정규식은 여기서 걸린다).
 *   4. budget 을 주면 4n 글의 시간이 같은 실행에서 잰 "글자 한 번 훑기"의 몇 배 안인지도 본다(선형이지만 터무니없이 느려진 것).
 *      자 하나만으로는 헛떨어진다: GitHub 에서 글자 훑기가 평소 3.8 ~ 6.2ms 인데 1.6 · 1.9ms 로 나온 실행기에서, 잰 일은 평소와 같은데도
 *      25.2 · 35.8배로 떨어졌다(2026-12-25 · 26). 그래서 종류가 다른 자(글 찾기 textRuler)를 findBudget 으로 더 주면, 두 자를 모두 넘을 때만 느려진 것으로 본다.
 * 자가 시험: ai-guard.test.mjs 의 "선형 시간 도우미 자가 시험"(가짜 시계 + 실제 제곱 정규식).
 */

const realClock = () => performance.now();

const RULER = 'a가'.repeat(25000);
/** 글자를 한 번 훑는 일을 여러 번 — 이 실행기가 지금 얼마나 빠른지의 자(코드가 바뀌어도 같은 일) */
const sink = { h: 0 };
function scan(text) {
  let h = 0;
  for (let k = 0; k < 20; k++) for (let i = 0; i < text.length; i++) h = (h * 31 + text.charCodeAt(i)) | 0;
  sink.h ^= h;
}

const FIND_TEXT = '가나 다라. '.repeat(6000);
/** 둘째 자: 정규식으로 낱말을 찾아 앞뒤 글을 잘라 모으기 — 글자 훑기(셈만)와 달리 글 검사와 같은 종류의 일이다 */
function textRuler() {
  const found = [];
  for (const m of FIND_TEXT.matchAll(/[가-힣]{2}(?=[ .])/g)) found.push(FIND_TEXT.slice(Math.max(0, m.index - 20), m.index + 20).trim());
  sink.h ^= found.length;
}

/**
 * @param {(text: string) => unknown} fn
 * @param {(n: number) => string} make 길이 n 글을 만든다
 * @param {{ n?: number, reps?: number, rounds?: number, maxRatio?: number, ceilingMs?: number, floorMs?: number, budget?: number, findBudget?: number, clock?: () => number, rulers?: [() => unknown, () => unknown] }} [opts]
 *   findBudget: 둘째 자(글 찾기)의 배수 기준. 주면 budget 과 findBudget 을 모두 넘을 때만 떨어진다 · rulers: 자가 시험용 대역
 * @returns {{ ok: boolean, small: number, big: number, ratio: number, cost: number, why: string }}
 */
export function measureGrowth(fn, make, opts = {}) {
  const { n = 50000, reps = 5, rounds = 4, maxRatio = 8, ceilingMs = 2000, floorMs = 0.5, budget = Infinity, findBudget = 0, clock = realClock, rulers = [() => scan(RULER), textRuler] } = opts;
  const once = (f, text) => {
    const s = clock();
    f(text);
    return clock() - s;
  };
  const a = make(n);
  const b = make(n * 4);
  // JIT 컴파일 · 낱말 판정 담아 두기를 잰 시간에서 뺀다
  fn(a);
  fn(b);
  if (budget < Infinity) rulers[0]();
  if (findBudget) rulers[1]();
  let small = Infinity;
  let big = Infinity;
  let ref = Infinity;
  let find = Infinity;
  let last;
  /** 훑기의 배수가 한 번이라도 기준 안이었나 — 판을 더 돌수록 훑기만 더 잘 최적화되어(3배까지 빨라짐) 배수가 저절로 커지므로, 비를 더 재느라 떨어지지 않게 */
  let within = false;
  for (let round = 0; round < rounds; round++) {
    for (let i = 0; i < reps; i++) {
      small = Math.min(small, once(fn, a));
      big = Math.min(big, once(fn, b));
      if (budget < Infinity) ref = Math.min(ref, once(rulers[0]));
      if (findBudget) find = Math.min(find, once(rulers[1]));
    }
    // 아주 빠른 함수는 비가 잡음이라 바닥값으로 나눈다
    const ratio = big / Math.max(small, floorMs);
    const cost = budget < Infinity ? big / ref : 0;
    const findCost = findBudget ? big / find : Infinity;
    const tooSlow = big > ceilingMs;
    const why = `${n}자 ${small.toFixed(1)}ms · ${n * 4}자 ${big.toFixed(1)}ms · 비 ${ratio.toFixed(2)}(기준 ${maxRatio} 미만, 선형 ≈4 · 제곱 ≈16)${budget < Infinity ? ` · 훑기의 ${cost.toFixed(1)}배(기준 ${budget} 미만)` : ''}${findBudget ? ` · 글 찾기의 ${findCost.toFixed(0)}배(기준 ${findBudget} 미만 — 둘 다 넘으면 느림)` : ''}${tooSlow ? ` · 상한 ${ceilingMs}ms 넘음` : ''}`;
    // 모은 판이 적을 때는 기준에서 멀리 떨어진 것만 통과로 끝낸다
    const near = round < rounds - 1 ? 0.75 : 1;
    within ||= cost < budget || findCost < findBudget;
    last = { ok: !tooSlow && ratio < maxRatio * near && within, small, big, ratio, cost, why };
    if (last.ok || tooSlow) return last;
  }
  return last;
}

/**
 * 같은 실행 안에서 두 일의 시간을 견준다: run 이 base 의 maxRatio 배 안이면 통과. "빠르게 멈춘다"를 절대 시간 없이 본다.
 * 번갈아 재고 가장 빠른 값을 이어서 모은다(measureGrowth 와 같음).
 * @param {() => unknown} base
 * @param {() => unknown} run
 * @param {{ maxRatio: number, reps?: number, rounds?: number, floorMs?: number, budget?: number }} opts budget: base 와 run 이
 *   같은 코드라 함께 느려지면 비로는 안 보이므로, 바깥 기준(글자 훑기)의 몇 배 안인지도 본다
 * @returns {Promise<{ ok: boolean, ratio: number, cost: number, why: string }>}
 */
export async function compareTime(base, run, { maxRatio, reps = 2, rounds = 4, floorMs = 1, budget = Infinity }) {
  let a = Infinity;
  let b = Infinity;
  let ref = Infinity;
  let last = { ok: false, ratio: Infinity, cost: Infinity, why: '' };
  if (budget < Infinity) scan(RULER);
  // JIT 컴파일을 잰 시간에서 뺀다(먼저 도는 base 만 늦게 재지면 비가 작아 보인다)
  await base();
  await run();
  for (let round = 0; round < rounds; round++) {
    for (let i = 0; i < reps; i++) {
      let s = performance.now();
      await base();
      a = Math.min(a, performance.now() - s);
      s = performance.now();
      await run();
      b = Math.min(b, performance.now() - s);
      if (budget < Infinity) {
        s = performance.now();
        scan(RULER);
        ref = Math.min(ref, performance.now() - s);
      }
    }
    const ratio = b / Math.max(a, floorMs);
    const cost = budget < Infinity ? b / ref : 0;
    last = { ok: ratio < maxRatio && cost < budget, ratio, cost, why: `기준 ${a.toFixed(1)}ms · 잰 것 ${b.toFixed(1)}ms · 비 ${ratio.toFixed(2)}(기준 ${maxRatio} 미만)${budget < Infinity ? ` · 바깥 기준의 ${cost.toFixed(1)}배(기준 ${budget} 미만)` : ''}` };
    if (last.ok) return last;
  }
  return last;
}

/** 이 스레드가 실제로 계산한 시간(ms). 차례를 기다린 시간 · 다른 스레드(압축 풀기)는 들지 않는다. Node 23.9 앞은 프로세스 전체 */
const cpuMs = () => {
  const u = typeof process.threadCpuUsage === 'function' ? process.threadCpuUsage() : process.cpuUsage();
  return (u.user + u.system) / 1000;
};
/** 윈도우의 CPU 시계는 약 16ms 칸이라, 합이 minMs 를 넘을 때까지 되풀이해 한 번 값을 낸다 */
async function cpuOnce(fn, minMs) {
  const s = cpuMs();
  let n = 0;
  let used = 0;
  while (used < minMs && n < 200) {
    await fn();
    n += 1;
    used = cpuMs() - s;
  }
  return used / n;
}

/** CPU 시계의 한 칸(ms): 윈도우 약 16, 리눅스 0 에 가깝다 */
let tickMs;
function cpuTick() {
  if (tickMs !== undefined) return tickMs;
  tickMs = Infinity;
  for (let i = 0, last = cpuMs(); i < 4; i++) {
    let now = last;
    while (now === last) now = cpuMs();
    tickMs = Math.min(tickMs, now - last);
    last = now;
  }
  return tickMs;
}

/** 훑어보기에 쓰는 글자 훑기의 CPU 시간(한 프로세스에 한 번만 잰다) */
let firstRef;

/**
 * measureGrowth 와 같은 물음(길이 n · 4n 의 비가 8 미만, 4n 글이 글자 훑기의 budget 배 안)을 벽시계 대신 이 스레드의 CPU 시간으로 본다.
 * CPU 를 다 쓰는 실행기에서는 짧은 글만 끊기지 않고 재져 벽시계의 비가 9.9 까지 튀었다(PR 362 채점). 동기 함수만 잰다.
 * CPU 시계는 칸이 굵어(윈도우 16ms) 칸의 몇 배가 될 때까지 되풀이해야 하므로 잴 것이 많으면 오래 걸린다. 그래서 먼저 벽시계로 세 번씩 재어 가장 빠른 값으로 훑어보고
 * 기준의 3/4 안이면 끝낸다 — 벽시계는 계산 시간보다 짧을 수 없으므로 훑기의 배수를 낮게 볼 일이 없다. 아니면 CPU 시간으로 셋을 번갈아 두 배씩 더 길게 재어 모은다.
 * @param {(text: any) => unknown} fn
 * @param {(n: number) => any} make
 * @param {{ n: number, budget: number, maxRatio?: number, ceilingMs?: number, rounds?: number, clock?: () => number, tick?: number }} opts
 * @returns {{ ok: boolean, ratio: number, cost: number, why: string }}
 */
export function cpuGrowth(fn, make, { n, budget, maxRatio = 8, ceilingMs = 2000, rounds = 4, clock = cpuMs, tick = cpuTick() }) {
  const a = make(n);
  const b = make(n * 4);
  fn(a);
  fn(b);
  scan(RULER);
  const sums = () => ({ ref: { ms: 0, n: 0 }, a: { ms: 0, n: 0 }, b: { ms: 0, n: 0 } });
  const add = (sum, f, arg, minMs) => {
    const s = clock();
    let used = 0;
    for (let i = 0; used < minMs && i < 100_000; i++) {
      f(arg);
      sum.n += 1;
      used = clock() - s;
    }
    sum.ms += used;
    return sum.ms / sum.n;
  };
  if (clock === cpuMs) {
    const fastest = (arg) => {
      let best = Infinity;
      for (let i = 0; i < 3; i++) {
        const s = performance.now();
        fn(arg);
        best = Math.min(best, performance.now() - s);
      }
      return best;
    };
    const ref = (firstRef ??= add(sums().ref, scan, RULER, Math.max(10, tick * 3) * 4));
    const big = fastest(b);
    const ratio = big / Math.max(fastest(a), ref / 16);
    const cost = big / ref;
    if (big <= ceilingMs && ratio < maxRatio * 0.75 && cost < budget * 0.75) return { ok: true, ratio, cost, why: `훑어보기 ${n * 4}자 ${big.toFixed(2)}ms · 비 ${ratio.toFixed(2)} · 훑기의 ${cost.toFixed(1)}배` };
  }
  const got = sums();
  let last;
  for (let round = 0; round < rounds; round++) {
    const minMs = Math.max(10, tick * 3) * 2 ** round;
    const ref = add(got.ref, scan, RULER, minMs);
    const big = add(got.b, fn, b, minMs);
    const cost = big / ref;
    // 아주 빠른 함수는 비가 잡음이라 바닥값(훑기의 1/16)으로 나눈다 — 긴 글이 그 8배도 안 되면 짧은 글은 재지 않아도 된다
    const floor = ref / 16;
    const small = big < floor * maxRatio * 0.75 ? 0 : add(got.a, fn, a, minMs);
    const ratio = big / Math.max(small, floor);
    const tooSlow = big > ceilingMs;
    const margin = round === 0 ? 0.75 : 1;
    const why = `계산 ${n}자 ${small.toFixed(2)}ms · ${n * 4}자 ${big.toFixed(2)}ms · 비 ${ratio.toFixed(2)}(기준 ${maxRatio} 미만, 선형 ≈4 · 제곱 ≈16) · 훑기의 ${cost.toFixed(1)}배(기준 ${budget} 미만)${tooSlow ? ` · 상한 ${ceilingMs}ms 넘음` : ''}`;
    last = { ok: !tooSlow && ratio < maxRatio * margin && cost < budget * margin, ratio, cost, why };
    if (last.ok || tooSlow) return last;
  }
  return last;
}

/**
 * run 의 계산 시간이 글자 훑기의 budget 배 안인지 본다. 벽시계를 쓰지 않으므로 CPU 가 꽉 차 차례를 기다려도 값이 거의 그대로다
 * (압축 풀기가 섞인 레코드 홍수는 벽시계 비가 8 → 21 까지 튀었다 — PR 362 재채점).
 * - ruler: 글자 훑기 대신 쓸 자. 잴 일이 메모리를 많이 만들면 자도 같은 종류의 일이어야 한다 — 글자 훑기는 셈만 해서, 실행기가 그 되풀이를 더 잘 최적화한
 *   때만 3배 빨라진다(이 PC 부하에서 10ms → 3ms). 그 탓에 레코드 홍수가 GitHub 에서 42 ~ 102배로 흔들렸다(PR 392, 2026-12-25).
 * - quarter: 같은 일을 1/4 만큼만 하는 것. 주면 run 이 quarter 의 8배 안인지도 본다(선형 ≈4 · 제곱 ≈16) — 기계 빠르기와 상관없는 판정이다.
 * @param {() => unknown} run
 * @param {{ budget: number, ruler?: () => unknown, quarter?: () => unknown, rounds?: number, minMs?: number }} opts
 */
export async function cpuCost(run, { budget, ruler, quarter, rounds = 3, minMs = 160 }) {
  const unit = ruler ?? (() => scan(RULER));
  await run();
  await quarter?.();
  await unit();
  let ref = Infinity;
  let used = Infinity;
  let part = Infinity;
  let last = { ok: false, cost: Infinity, ratio: 0, why: '' };
  for (let i = 0; i < rounds; i++) {
    ref = Math.min(ref, await cpuOnce(unit, minMs));
    used = Math.min(used, await cpuOnce(run, minMs));
    if (quarter) part = Math.min(part, await cpuOnce(quarter, minMs));
    const cost = used / ref;
    const ratio = quarter ? used / part : 0;
    const why = `계산 ${used.toFixed(1)}ms · ${ruler ? '견줄 일' : '글자 훑기'}의 ${cost.toFixed(1)}배(기준 ${budget} 미만)${quarter ? ` · 1/4 의 ${ratio.toFixed(2)}배(기준 8 미만, 선형 ≈4 · 제곱 ≈16)` : ''}`;
    last = { ok: cost < budget && ratio < 8, cost, ratio, why };
    if (last.ok) return last;
  }
  return last;
}
