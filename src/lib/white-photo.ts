/**
 * 새하얀 포스터처럼 글자 자리가 거의 흰 사진인가 — 공지 · 입시정보 카드의 덮개를 진하게 할지 고른다(card-over.css data-white, 2026-12-31).
 * 사진 위 제목은 그림자 없이 가는 선만 두르므로 흰 바탕에서는 선만으로 읽히지 않는다. 보통 사진의 덮개는 그대로 둔다.
 * 빌드(cover-copies.ts, sharp)와 브라우저(card-over-white.ts, canvas)가 같은 판정을 쓴다.
 * 밝은 물건이 걸린 기본 사진 25장은 하나도 걸리지 않는다(시험 white-photo.test.ts).
 */

/** 판정에 쓰는 작은 그림의 크기(카드 그림 칸과 같은 3:2, 넘치는 쪽은 잘라 낸 것) */
export const WHITE_W = 48;
export const WHITE_H = 32;
/** 거의 흰색: 상대 휘도(WCAG) 0.86 이상(회색으로 치면 #EE 언저리) */
const NEAR_WHITE = 0.86;
/** 글자 자리에서 거의 흰 점이 이만큼이면 흰 사진으로 본다 */
const SHARE = 0.1;

const lin = (v: number): number => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4);

/** 글자 자리(가운데 띠) 가운데 거의 흰 점의 몫. px: WHITE_W × WHITE_H 그림의 화소, step: 화소 하나의 칸 수(RGB 3 · RGBA 4) */
export function whiteShare(px: ArrayLike<number>, step: 3 | 4): number {
  let white = 0;
  let all = 0;
  for (let y = 8; y < 28; y += 1) {
    for (let x = 3; x < 45; x += 1) {
      const i = (y * WHITE_W + x) * step;
      all += 1;
      if (0.2126 * lin(px[i]) + 0.7152 * lin(px[i + 1]) + 0.0722 * lin(px[i + 2]) >= NEAR_WHITE) white += 1;
    }
  }
  return white / all;
}

export const isWhitePhoto = (px: ArrayLike<number>, step: 3 | 4): boolean => whiteShare(px, step) >= SHARE;
