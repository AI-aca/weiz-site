/**
 * 글꼴 조각 unicode-range 도우미(scripts/fonts.mjs 가 쓴다). 순수 함수 — 시험: scripts/lib/font-ranges.test.mjs
 */

/** 드문 기호 조각(x)의 unicode-range 틈을 이을 최대 길이(코드포인트 수) */
export const X_GAP_MAX = 256;

/**
 * 흔한 이모지 꼴 기호(KS X 1001 밖): 공지 · 안내 글에 자주 붙는 체크 · 하트 · 별 · 날씨 · 편지.
 * 근거: 운영 글 · 채점(PR #188, 2026-12-17)에서 실제 글에 나올 만하다고 본 꼴. U+2600~27BF(기타 기호 · 딩뱃) · U+2B50 · U+2705.
 */
export const COMMON_EMOJI_SYMBOLS = ['✓', '✔', '✅', '❤', '⭐', '☑', '✉', '☀', '☁', '☂', '✏', '✨', '❗', '❓', '⚠', '☺', '♣', '♦'];

/**
 * KS X 1001(완성형) 특수문자 영역 — EUC-KR 1~12행(첫 바이트 0xA1~0xAC, 둘째 0xA1~0xFE)의 글자 전부.
 * 한글 자판의 한자 키(ㅁ · ㄷ · ㅇ … + 한자)로 넣는 기호들이다: 1~2행 기호(☎ ♥ ♡ ☞ ♪ ※ ★ ☆ → ℡ …), 3행 전각 ASCII,
 * 4행 한글 자모, 5행 로마 숫자 · 그리스, 6행 괘선, 7행 단위, 8~9행 원 · 괄호 문자(① ㉠ ㈜ …), 10~11행 가나, 12행 키릴.
 * 한자(0xCA~0xFD)와 한글 음절(0xB0~0xC8)은 넣지 않는다.
 */
export function ksx1001Symbols() {
  const dec = new TextDecoder('euc-kr');
  const out = new Set();
  for (let lead = 0xa1; lead <= 0xac; lead++) {
    for (let trail = 0xa1; trail <= 0xfe; trail++) {
      const ch = dec.decode(new Uint8Array([lead, trail]));
      if (ch && ch !== '\uFFFD') for (const c of ch) out.add(c.codePointAt(0));
    }
  }
  return out;
}

/** 글에 실제로 쓰일 만한 기호(KS X 1001 특수문자 영역 + 흔한 이모지 꼴) — x 조각 틈 잇기가 이 글자 위로는 잇지 않는다(글꼴에 없을 때) */
export function likelySymbols() {
  const s = ksx1001Symbols();
  for (const ch of COMMON_EMOJI_SYMBOLS) s.add(ch.codePointAt(0));
  return s;
}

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
