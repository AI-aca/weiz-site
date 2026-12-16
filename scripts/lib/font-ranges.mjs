/**
 * 글꼴 조각 unicode-range 도우미(scripts/fonts.mjs 가 쓴다). 순수 함수 — 시험: scripts/lib/font-ranges.test.mjs
 */

/** 드문 기호 조각(x)의 unicode-range 틈을 이을 최대 길이(코드포인트 수) */
export const X_GAP_MAX = 256;

/**
 * 드문 기호 조각(x1…)의 코드포인트 목록 → 짧은 틈을 이은 구간 목록. 렌더를 막는 CSS 를 줄인다(fonts.css 의 x 목록이 가장 길다, 2026-12-17).
 * x 조각은 가장 먼저 선언되므로(가장 늦게 찾음) 틈 안의 글자 가운데
 *   - 글꼴에 있는 글자는 늘 나중에 선언한 자기 조각(r · c · a · s · k0)에서 먼저 찾는다 — 받는 파일이 그대로다.
 *   - 글꼴에 없는 글자만 x 조각을 헛받은 뒤 기기 글꼴로 넘어간다. 그래서 사이트에 나온 글자(avoid) 가운데 글꼴에 없는 것이
 *     틈에 있으면 그 틈은 잇지 않는다 → 화면에 나오는 글자로는 받는 파일이 늘지 않는다.
 * @param {number[]} cps 이 조각의 글자
 * @param {(cp: number) => boolean} inFont 원본 글꼴에 있는 글자인지
 * @param {Set<number>} avoid 사이트(공개 · 관리자)에 나온 글자
 * @returns {[number, number][]}
 */
export function looseRanges(cps, inFont, avoid, maxGap = X_GAP_MAX) {
  const sorted = [...cps].sort((a, b) => a - b);
  const out = [];
  for (const c of sorted) {
    const last = out.at(-1);
    if (last && c - last[1] - 1 <= maxGap) {
      let ok = true;
      for (let g = last[1] + 1; g < c; g++) {
        if (avoid.has(g) && !inFont(g)) {
          ok = false;
          break;
        }
      }
      if (ok) {
        last[1] = c;
        continue;
      }
    }
    out.push([c, c]);
  }
  return out;
}
