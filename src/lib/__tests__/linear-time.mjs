/**
 * 시간이 글 길이에 선형인지 보는 시험 도우미(PC 부하에 흔들리지 않게).
 *
 * 한 번 재서 "0.1초 안"으로 보면 PC 가 바쁠 때(워커 여러 개 + 빌드) 한 번씩 떨어진다. 여기서는
 *   1. 길이 n 과 2n 글을 번갈아 여러 번 재어 각각 가장 빠른 값을 쓴다(부하가 둘에 고르게 걸리게).
 *   2. 2n / n 시간 비가 maxRatio(기본 3) 미만이면 선형으로 본다 — 선형이면 약 2, 제곱이면 약 4.
 *      한 판이 걸려도 rounds 판까지 다시 재어 한 판이라도 맞으면 통과(제곱 · 지수는 모든 판에서 걸린다).
 *   3. 폭발 막이: 2n 글이 ceilingMs(기본 2초) 를 넘으면 비와 상관없이 실패(지수 정규식은 여기서 걸린다).
 * 자가 시험: ai-guard.test.mjs 의 "선형 시간 도우미 자가 시험"이 일부러 느린(제곱) 정규식을 넣으면 떨어지는지 본다.
 */

/** fn(text) 을 한 번 돌린 밀리초 */
function once(fn, text) {
  const s = performance.now();
  fn(text);
  return performance.now() - s;
}

/**
 * @param {(text: string) => unknown} fn
 * @param {(n: number) => string} make 길이 n 글을 만든다
 * @param {{ n?: number, reps?: number, rounds?: number, maxRatio?: number, ceilingMs?: number, floorMs?: number }} [opts]
 * @returns {{ ok: boolean, small: number, big: number, ratio: number, why: string }} 마지막 판 결과
 */
export function measureGrowth(fn, make, opts = {}) {
  const { n = 100000, reps = 5, rounds = 3, maxRatio = 3, ceilingMs = 2000, floorMs = 1 } = opts;
  const a = make(n);
  const b = make(n * 2);
  // JIT 컴파일 · 낱말 판정 담아 두기를 잰 시간에서 뺀다
  fn(a);
  fn(b);
  let last = { ok: false, small: 0, big: 0, ratio: 0, why: '' };
  for (let round = 0; round < rounds; round++) {
    let small = Infinity;
    let big = Infinity;
    for (let i = 0; i < reps; i++) {
      small = Math.min(small, once(fn, a));
      big = Math.min(big, once(fn, b));
    }
    // 아주 빠른 함수(1ms 아래)는 비가 잡음이라 바닥값으로 나눈다
    const ratio = big / Math.max(small, floorMs);
    const tooSlow = big > ceilingMs;
    const ok = !tooSlow && ratio < maxRatio;
    const why = `${n}자 ${small.toFixed(1)}ms · ${n * 2}자 ${big.toFixed(1)}ms · 비 ${ratio.toFixed(2)}(기준 ${maxRatio} 미만, 선형 ≈2 · 제곱 ≈4)${tooSlow ? ` · 상한 ${ceilingMs}ms 넘음` : ''}`;
    last = { ok, small, big, ratio, why };
    if (ok || tooSlow) return last;
  }
  return last;
}
