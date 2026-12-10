/**
 * 가림 모양 그리기 — 노란 웃는 얼굴 스티커 3가지(웃음 · 활짝 · 윙크)와 진회색 네모 가리개.
 *
 * 휴대폰 이모지 글꼴을 쓰지 않는다(애플 · 구글 · 삼성 이모지 그림은 각 회사 저작물이고 기기마다 모양이 다르다).
 * 원 · 타원 · 곡선만으로 코드로 그려 어느 기기에서나 같은 모양이다.
 *
 * 색은 사진 화소에 새기는 "그림 안 색"이라 CSS 토큰(tokens.css)과 따로 이 파일 한 곳에 둔다(계획서 1-B).
 * 화면의 버튼 · 글자 색은 tokens.css 를 쓴다(mask.css).
 *
 * 가림은 불투명(채움 100%)이다. 바깥 모양을 BLEED(1화소)만큼 크게 그려, 정한 모양(covers) 안의 모든 화소가
 * 안티에일리어싱 가장자리까지 사진과 섞이지 않게 한다(화소 검사 mask.e2e.mjs 가 확인).
 */
import type { Mark, Point, StickerVariant } from './geometry.ts';

export const STICKER_COLORS = {
  /** 얼굴 바탕(노랑) */
  face: '#FFD23F',
  /** 얼굴 테두리 */
  rim: '#5C3B00',
  /** 눈 · 입 */
  feature: '#2B1A00',
  /** 볼 */
  cheek: '#FF9F43',
  /** 혀(활짝) */
  tongue: '#E4574B',
  /** 네모 가리개(진회색) */
  box: '#3A3F47',
} as const;

/** 정한 모양 밖으로 더 그리는 폭(사진 화소) */
export const BLEED = 1;
/** 네모 모서리 둥긂(사진 화소) */
export const BOX_RADIUS = 6;

export const STICKER_NAMES: Record<StickerVariant, string> = { 0: '웃음', 1: '활짝', 2: '윙크' };

function roundRectPath(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.lineTo(x + w - rr, y);
  ctx.arcTo(x + w, y, x + w, y + rr, rr);
  ctx.lineTo(x + w, y + h - rr);
  ctx.arcTo(x + w, y + h, x + w - rr, y + h, rr);
  ctx.lineTo(x + rr, y + h);
  ctx.arcTo(x, y + h, x, y + h - rr, rr);
  ctx.lineTo(x, y + rr);
  ctx.arcTo(x, y, x + rr, y, rr);
  ctx.closePath();
}

function disc(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, color: string): void {
  ctx.beginPath();
  ctx.arc(x, y, Math.max(0, r), 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.fill();
}

function ellipse(ctx: CanvasRenderingContext2D, x: number, y: number, rx: number, ry: number, color: string): void {
  ctx.beginPath();
  ctx.ellipse(x, y, Math.max(0, rx), Math.max(0, ry), 0, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.fill();
}

/** 웃는 얼굴 스티커. (cx, cy) 가운데, d 지름(사진 화소). */
export function drawFace(ctx: CanvasRenderingContext2D, cx: number, cy: number, d: number, variant: StickerVariant): void {
  const r = d / 2;
  const c = STICKER_COLORS;
  ctx.save();
  // 테두리(바깥, BLEED 만큼 크게) → 노란 바탕
  disc(ctx, cx, cy, r + BLEED, c.rim);
  disc(ctx, cx, cy, r - Math.max(1, r * 0.07), c.face);

  const line = Math.max(1, r * 0.09);
  ctx.lineCap = 'round';
  ctx.strokeStyle = c.feature;
  ctx.lineWidth = line;

  // 볼
  disc(ctx, cx - r * 0.56, cy + r * 0.2, r * 0.12, c.cheek);
  disc(ctx, cx + r * 0.56, cy + r * 0.2, r * 0.12, c.cheek);

  const eyeY = cy - r * 0.22;
  const eyeX = r * 0.32;
  const openEye = (x: number) => ellipse(ctx, x, eyeY, r * 0.085, r * 0.15, c.feature);
  /** 감은 눈(위로 볼록한 곡선) */
  const happyEye = (x: number) => {
    ctx.beginPath();
    ctx.arc(x, eyeY + r * 0.06, r * 0.12, Math.PI * 1.1, Math.PI * 1.9);
    ctx.stroke();
  };

  if (variant === 1) {
    // 활짝: 감은 눈 둘 + 벌린 입(반원) + 혀
    happyEye(cx - eyeX);
    happyEye(cx + eyeX);
    ctx.beginPath();
    ctx.arc(cx, cy + r * 0.08, r * 0.46, 0, Math.PI);
    ctx.closePath();
    ctx.fillStyle = c.feature;
    ctx.fill();
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy + r * 0.08, r * 0.46, 0, Math.PI);
    ctx.closePath();
    ctx.clip();
    disc(ctx, cx, cy + r * 0.56, r * 0.26, c.tongue);
    ctx.restore();
  } else {
    if (variant === 2) {
      // 윙크: 왼쪽 감은 눈 + 오른쪽 뜬 눈
      happyEye(cx - eyeX);
      openEye(cx + eyeX);
    } else {
      openEye(cx - eyeX);
      openEye(cx + eyeX);
    }
    // 웃는 입(아래로 볼록한 곡선)
    ctx.beginPath();
    ctx.arc(cx, cy + r * 0.02, r * 0.5, Math.PI * 0.2, Math.PI * 0.8);
    ctx.stroke();
  }
  ctx.restore();
}

/** 네모 가리개(진회색, 글자 없음). (cx, cy) 가운데, w · h 크기. */
export function drawBox(ctx: CanvasRenderingContext2D, cx: number, cy: number, w: number, h: number): void {
  ctx.save();
  roundRectPath(ctx, cx - w / 2 - BLEED, cy - h / 2 - BLEED, w + BLEED * 2, h + BLEED * 2, BOX_RADIUS);
  ctx.fillStyle = STICKER_COLORS.box;
  ctx.fill();
  ctx.restore();
}

export function drawMark(ctx: CanvasRenderingContext2D, m: Mark): void {
  if (m.kind === 'face') drawFace(ctx, m.cx, m.cy, m.w, m.variant);
  else drawBox(ctx, m.cx, m.cy, m.w, m.h);
}

/** 가림을 놓인 순서대로 그린다(나중에 놓은 것이 위). */
export function drawMarks(ctx: CanvasRenderingContext2D, marks: readonly Mark[]): void {
  for (const m of marks) drawMark(ctx, m);
}

/**
 * 가림이 반드시 덮는 모양(사진 화소 점 기준). 얼굴은 지름 w 의 원, 네모는 모서리 BOX_RADIUS 로 둥근 w × h.
 * 화소 검사는 화소 가운데가 이 모양 안이면 사진과 섞이지 않았는지 본다.
 */
export function covers(m: Mark, p: Point): boolean {
  if (m.kind === 'face') return (p.x - m.cx) ** 2 + (p.y - m.cy) ** 2 <= (m.w / 2) ** 2;
  const hw = m.w / 2;
  const hh = m.h / 2;
  const dx = Math.abs(p.x - m.cx);
  const dy = Math.abs(p.y - m.cy);
  if (dx > hw || dy > hh) return false;
  const r = Math.min(BOX_RADIUS, hw, hh);
  const ix = dx - (hw - r);
  const iy = dy - (hh - r);
  if (ix <= 0 || iy <= 0) return true;
  return ix * ix + iy * iy <= r * r;
}
