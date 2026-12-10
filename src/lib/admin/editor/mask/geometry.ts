/**
 * 얼굴 가리기 도구의 좌표 계산(화면 없이 시험할 수 있는 순수 함수).
 *
 * 좌표는 모두 "사진 화소" 기준이다. 사진은 기기 안에서 긴 변 1600px 이하로 줄인 캔버스이고(export.ts loadPhoto),
 * 화면에는 배율(View.scale)을 곱하고 자리(ox, oy)를 더해 그린다. 가림을 사진에 새길 때도 같은 사진 화소 값을 쓴다.
 *
 * 가린 것(Mark)
 *   - face: 노란 웃는 얼굴 스티커(원). w === h(지름).
 *   - rect: 진회색 네모 가리개(이름표 · 교재 이름 · 화면 글자). 가로 · 세로 따로.
 *   - cx, cy 는 가운데. 가운데는 늘 사진 안에 있다(가장자리에 반쯤 걸친 얼굴도 가릴 수 있게 모양은 밖으로 나가도 된다).
 *
 * 자동 찾기(M2 detect.ts)와의 접점은 detectFaces(canvas): Promise<Box[]> 하나다. Box 는 찾은 얼굴 네모(사진 화소,
 * 왼쪽 위 기준, 넓히지 않은 값)이고, 이 파일의 facesFromBoxes 가 25% 넓혀 스티커로 바꾼다(계획서 1-A).
 */

export type MarkKind = 'face' | 'rect';
/** 스티커 모양 3가지(웃음 · 활짝 · 윙크). 놓을 때 차례로 돌아간다. */
export type StickerVariant = 0 | 1 | 2;

export interface Size {
  width: number;
  height: number;
}

export interface Point {
  x: number;
  y: number;
}

export interface Mark {
  id: number;
  kind: MarkKind;
  cx: number;
  cy: number;
  w: number;
  h: number;
  variant: StickerVariant;
  /** 자동으로 놓고 아직 사람이 누르거나 옮기지 않음(화면에 점선으로 보인다) */
  auto: boolean;
  /** 자동 찾기로 처음 놓였음(사람이 확인해도 남는다. 가림 기록의 auto 수) */
  fromAuto: boolean;
}

/** detectFaces 가 돌려주는 얼굴 네모(사진 화소, 왼쪽 위 기준) */
export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
  /** 0~1 점수(있으면) */
  score?: number;
}

/** 화면 배율과 자리: 화면 = 사진 × scale + (ox, oy) */
export interface View {
  scale: number;
  ox: number;
  oy: number;
}

/** 스티커 기본 지름 = 짧은 변의 12% */
export const FACE_RATIO = 0.12;
/** 네모 기본 = 짧은 변의 20% × 8% */
export const RECT_W_RATIO = 0.2;
export const RECT_H_RATIO = 0.08;
/** 자동 찾기 네모를 넓히는 비율(이마 · 턱 · 귀까지) */
export const AUTO_GROW = 1.25;
/** 가장 작은 가림(사진 화소). 멀리 있는 작은 얼굴도 덮을 수 있게 작게 둔다. */
export const MIN_MARK = 12;
/** 되돌리기 횟수 */
export const UNDO_LIMIT = 20;
/** 손가락 닿는 자리(화면 px). 터치 44px 규칙의 반지름 */
export const TOUCH_RADIUS = 22;
/** 이 거리(화면 px)보다 덜 움직이면 누름, 더 움직이면 끌기 */
export const DRAG_THRESHOLD = 8;
/** 크기 손잡이를 가림 바깥으로 띄우는 거리(화면 px). 작은 스티커를 손잡이가 덮지 않게 한다. */
export const HANDLE_GAP = 14;
/** 크게 보기 배율 */
export const ZOOMS = [1, 2, 3] as const;

export const minEdge = (img: Size): number => Math.min(img.width, img.height);

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

/** 모양별 크기 한계(사진 화소). 사진이 MIN_MARK 보다 작아도 한계가 뒤집히지 않게 한다. */
export function sizeLimits(kind: MarkKind, img: Size): { minW: number; maxW: number; minH: number; maxH: number } {
  if (kind === 'face') {
    const max = Math.max(1, minEdge(img));
    const min = Math.min(MIN_MARK, max);
    return { minW: min, maxW: max, minH: min, maxH: max };
  }
  const maxW = Math.max(1, img.width);
  const maxH = Math.max(1, img.height);
  return { minW: Math.min(MIN_MARK, maxW), maxW, minH: Math.min(MIN_MARK, maxH), maxH };
}

/** 크기를 한계 안으로, 가운데를 사진 안으로 넣는다(정수 화소). */
export function clampMark(m: Mark, img: Size): Mark {
  const lim = sizeLimits(m.kind, img);
  // 숫자가 아닌 값(NaN)이 들어오면 가장 작은 값으로(화면이 깨지지 않게)
  const w = Math.round(clamp(Number.isFinite(m.w) ? m.w : lim.minW, lim.minW, lim.maxW));
  const h = m.kind === 'face' ? w : Math.round(clamp(Number.isFinite(m.h) ? m.h : lim.minH, lim.minH, lim.maxH));
  return {
    ...m,
    w,
    h,
    cx: Math.round(clamp(Number.isFinite(m.cx) ? m.cx : img.width / 2, 0, img.width)),
    cy: Math.round(clamp(Number.isFinite(m.cy) ? m.cy : img.height / 2, 0, img.height)),
  };
}

export function defaultSize(kind: MarkKind, img: Size): { w: number; h: number } {
  const e = minEdge(img);
  if (kind === 'face') {
    const d = Math.round(e * FACE_RATIO);
    return { w: d, h: d };
  }
  return { w: Math.round(e * RECT_W_RATIO), h: Math.round(e * RECT_H_RATIO) };
}

/** 누른 자리에 새로 놓는다. */
export function placeMark(kind: MarkKind, at: Point, img: Size, id: number, variant: StickerVariant = 0): Mark {
  const { w, h } = defaultSize(kind, img);
  return clampMark({ id, kind, cx: at.x, cy: at.y, w, h, variant, auto: false, fromAuto: false }, img);
}

export function moveMark(m: Mark, dx: number, dy: number, img: Size): Mark {
  return clampMark({ ...m, cx: m.cx + dx, cy: m.cy + dy }, img);
}

export type Corner = 'tl' | 'tr' | 'bl' | 'br';

/** 크기 손잡이 모서리. 오른쪽 아래가 기본이고, 그 모서리가 사진 밖이면 사진 안쪽 모서리로 옮긴다(손가락이 닿게). */
export function handleCorner(m: Mark, img: Size): Corner {
  const right = m.cx + m.w / 2 <= img.width;
  const bottom = m.cy + m.h / 2 <= img.height;
  return `${bottom ? 'b' : 't'}${right ? 'r' : 'l'}` as Corner;
}

/**
 * 손잡이 모서리 고르기(화면 기준). 손잡이 가운데가 사진 칸 안쪽 margin(손가락 닿는 반지름)만큼 들어와야 잡을 수 있다.
 * 기본 모서리(handleCorner)부터 오른쪽 아래 · 왼쪽 아래 · 오른쪽 위 · 왼쪽 위 차례로 보고 처음 들어오는 것을 고른다.
 * 어느 것도 다 들어오지 않으면(가림이 칸 밖으로 크게 나감) 칸 가장자리에서 가장 멀리 들어온 모서리.
 */
export function pickHandleCorner(m: Mark, img: Size, view: View, stage: Size, margin = TOUCH_RADIUS): Corner {
  const first = handleCorner(m, img);
  const order: Corner[] = [first, ...(['br', 'bl', 'tr', 'tl'] as Corner[]).filter((c) => c !== first)];
  let best = first;
  let bestRoom = -Infinity;
  for (const c of order) {
    const p = toScreen(handlePoint(m, c, view.scale), view);
    const room = Math.min(p.x, p.y, stage.width - p.x, stage.height - p.y);
    if (room >= margin) return c;
    if (room > bestRoom) {
      best = c;
      bestRoom = room;
    }
  }
  return best;
}

/**
 * 손잡이 자리(화면 px)와 모서리. 고른 모서리의 손잡이가 칸 안에 다 들어오지 않으면(크게 보기에서 가림이 칸보다 넓음 등)
 * 칸 안쪽 margin 으로 당겨 놓는다 — 손잡이는 늘 칸 안에서 잡을 수 있다. 끌기는 누른 자리와 꼭짓점의 차이(grab)로 계산하므로
 * 당겨 놓은 손잡이도 그 모서리 크기를 그대로 바꾼다.
 */
export function handleScreen(m: Mark, img: Size, view: View, stage: Size, margin = TOUCH_RADIUS): { corner: Corner; point: Point } {
  const corner = pickHandleCorner(m, img, view, stage, margin);
  const p = toScreen(handlePoint(m, corner, view.scale), view);
  const fit = (v: number, size: number) => (size <= margin * 2 ? size / 2 : clamp(v, margin, size - margin));
  return { corner, point: { x: fit(p.x, stage.width), y: fit(p.y, stage.height) } };
}

export function cornerPoint(m: Mark, corner: Corner): Point {
  return {
    x: corner.endsWith('r') ? m.cx + m.w / 2 : m.cx - m.w / 2,
    y: corner.startsWith('b') ? m.cy + m.h / 2 : m.cy - m.h / 2,
  };
}

/**
 * 손잡이를 끌어 크기 바꾸기. start 는 끌기 시작할 때의 모양(끌기 내내 같은 값).
 * 얼굴: 가운데를 두고 비율 유지(지름 = 가운데에서 손가락까지 가로 · 세로 중 먼 쪽 × 2).
 * 네모: 반대쪽 모서리를 두고 가로 · 세로 따로.
 */
export function resizeMark(start: Mark, corner: Corner, to: Point, img: Size): Mark {
  if (start.kind === 'face') {
    const d = 2 * Math.max(Math.abs(to.x - start.cx), Math.abs(to.y - start.cy));
    return clampMark({ ...start, w: d, h: d }, img);
  }
  const lim = sizeLimits('rect', img);
  const anchor = cornerPoint(start, (corner[0] === 'b' ? 't' : 'b') + (corner[1] === 'r' ? 'l' : 'r') as Corner);
  const signX = corner.endsWith('r') ? 1 : -1;
  const signY = corner.startsWith('b') ? 1 : -1;
  const w = clamp((to.x - anchor.x) * signX, lim.minW, lim.maxW);
  const h = clamp((to.y - anchor.y) * signY, lim.minH, lim.maxH);
  return clampMark({ ...start, w, h, cx: anchor.x + (signX * w) / 2, cy: anchor.y + (signY * h) / 2 }, img);
}

/** 크기 막대 값(짧은 변에 대한 %, 네모는 가로 기준) */
export function sizePercent(m: Mark, img: Size): number {
  return Math.round((m.w / Math.max(1, minEdge(img))) * 100);
}

export const PERCENT_MIN = 1;
export const PERCENT_MAX = 100;

/** 크기 막대로 크기 바꾸기. 얼굴은 지름, 네모는 비율을 지키며 가로를 맞춘다. 가운데는 그대로. */
export function setSizePercent(m: Mark, percent: number, img: Size): Mark {
  const p = clamp(percent, PERCENT_MIN, PERCENT_MAX);
  const w = (minEdge(img) * p) / 100;
  if (m.kind === 'face') return clampMark({ ...m, w, h: w }, img);
  const ratio = m.h / Math.max(1, m.w);
  const lim = sizeLimits('rect', img);
  // 비율을 지키면 세로가 한계를 넘는 경우 가로를 줄여 맞춘다.
  let nw = clamp(w, lim.minW, lim.maxW);
  let nh = nw * ratio;
  if (nh > lim.maxH) {
    nh = lim.maxH;
    nw = nh / ratio;
  }
  if (nh < lim.minH) nh = lim.minH;
  return clampMark({ ...m, w: nw, h: nh }, img);
}

/** + / - 키: 10%씩 */
export function scaleMark(m: Mark, factor: number, img: Size): Mark {
  if (m.kind === 'face') return clampMark({ ...m, w: m.w * factor, h: m.w * factor }, img);
  return clampMark({ ...m, w: m.w * factor, h: m.h * factor }, img);
}

/** Shift + 화살표 키로 크기 바꾸기. 네모는 가로(dw) · 세로(dh) 따로, 얼굴은 지름(dw + dh). 가운데는 그대로. */
export function resizeBy(m: Mark, dw: number, dh: number, img: Size): Mark {
  if (m.kind === 'face') {
    const d = m.w + dw + dh;
    return clampMark({ ...m, w: d, h: d }, img);
  }
  return clampMark({ ...m, w: m.w + dw, h: m.h + dh }, img);
}

/** 점이 사진 안인가(사진 밖 여백을 누르면 아무것도 놓지 않는다). */
export const insideImage = (p: Point, img: Size): boolean => p.x >= 0 && p.y >= 0 && p.x <= img.width && p.y <= img.height;

/** 화살표 키로 옮기는 거리(사진 화소): 짧은 변의 1%, Shift 면 5% */
export function nudgeStep(img: Size, big: boolean): number {
  return Math.max(1, Math.round(minEdge(img) * (big ? 0.05 : 0.01)));
}

/** 점이 모양 안(또는 닿는 자리 안)에 있나. tol 은 사진 화소로 바꾼 닿는 반지름. */
export function contains(m: Mark, p: Point, tol = 0): boolean {
  if (m.kind === 'face') {
    const r = Math.max(m.w / 2, tol);
    return (p.x - m.cx) ** 2 + (p.y - m.cy) ** 2 <= r * r;
  }
  const hw = Math.max(m.w / 2, tol);
  const hh = Math.max(m.h / 2, tol);
  return Math.abs(p.x - m.cx) <= hw && Math.abs(p.y - m.cy) <= hh;
}

/** 누른 자리의 가린 것(맨 위에 그린 것부터 = 배열 끝부터). 없으면 null. */
export function hitMark(marks: readonly Mark[], p: Point, tol = 0): Mark | null {
  for (let i = marks.length - 1; i >= 0; i -= 1) {
    if (contains(marks[i], p, 0)) return marks[i];
  }
  // 모양 안에 없으면 닿는 자리(작은 스티커를 손가락으로 누를 수 있게)에서 가운데가 가장 가까운 것
  let best: Mark | null = null;
  let bestD = Infinity;
  for (const m of marks) {
    if (!contains(m, p, tol)) continue;
    const d = (p.x - m.cx) ** 2 + (p.y - m.cy) ** 2;
    if (d < bestD) {
      best = m;
      bestD = d;
    }
  }
  return best;
}

/**
 * 크기 손잡이 자리(사진 화소). 가림 바깥으로 HANDLE_GAP(화면 px)만큼 띄운다 — 작은 스티커를 손잡이가 덮지 않게.
 * 얼굴(원)은 외접 네모 꼭짓점이 아니라 원 테두리의 45° 자리에서 바깥으로, 네모는 꼭짓점에서 대각선 바깥으로.
 */
export function handlePoint(m: Mark, corner: Corner, scale: number): Point {
  const sx = corner.endsWith('r') ? 1 : -1;
  const sy = corner.startsWith('b') ? 1 : -1;
  const gap = HANDLE_GAP / Math.max(scale, 1e-6) / Math.SQRT2;
  const ex = m.kind === 'face' ? m.w / 2 / Math.SQRT2 : m.w / 2;
  const ey = m.kind === 'face' ? m.h / 2 / Math.SQRT2 : m.h / 2;
  return { x: m.cx + sx * (ex + gap), y: m.cy + sy * (ey + gap) };
}

/** 고른 것의 손잡이(handle 자리)를 눌렀나. 손잡이와 몸통 닿는 자리가 겹치면 더 가까운 쪽으로 정한다. */
export function hitsHandle(m: Mark, handle: Point, p: Point, tol: number): boolean {
  const c = handle;
  const dh = Math.hypot(p.x - c.x, p.y - c.y);
  if (dh > tol) return false;
  const dc = Math.hypot(p.x - m.cx, p.y - m.cy);
  return dh < dc;
}

// ---- 화면 배율 ----

/** 사진 전체가 칸 안에 들어가는 배율, 가운데 맞춤 */
export function fitView(img: Size, stage: Size): View {
  const scale = Math.min(stage.width / img.width, stage.height / img.height);
  return { scale, ox: (stage.width - img.width * scale) / 2, oy: (stage.height - img.height * scale) / 2 };
}

/** 사진이 칸보다 작은 쪽은 가운데, 큰 쪽은 칸 밖에 빈 곳이 생기지 않게 자리를 맞춘다. */
export function clampView(v: View, img: Size, stage: Size): View {
  const fit = (o: number, size: number, box: number) => (size <= box ? (box - size) / 2 : clamp(o, box - size, 0));
  return { scale: v.scale, ox: fit(v.ox, img.width * v.scale, stage.width), oy: fit(v.oy, img.height * v.scale, stage.height) };
}

/** zoom 배로 키운 화면. focus(사진 화소)가 칸 가운데에 오게 한다. */
export function zoomView(img: Size, stage: Size, zoom: number, focus: Point): View {
  const scale = fitView(img, stage).scale * zoom;
  return clampView({ scale, ox: stage.width / 2 - focus.x * scale, oy: stage.height / 2 - focus.y * scale }, img, stage);
}

export function panView(v: View, dx: number, dy: number, img: Size, stage: Size): View {
  return clampView({ scale: v.scale, ox: v.ox + dx, oy: v.oy + dy }, img, stage);
}

export const toImage = (p: Point, v: View): Point => ({ x: (p.x - v.ox) / v.scale, y: (p.y - v.oy) / v.scale });
export const toScreen = (p: Point, v: View): Point => ({ x: p.x * v.scale + v.ox, y: p.y * v.scale + v.oy });

/** 지금 화면 가운데(사진 화소) */
export function viewCenter(v: View, stage: Size, img: Size): Point {
  const c = toImage({ x: stage.width / 2, y: stage.height / 2 }, v);
  return { x: clamp(c.x, 0, img.width), y: clamp(c.y, 0, img.height) };
}

// ---- 자동 찾기 결과 ----

const finite = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);

/** 두 가린 것이 같은 얼굴을 덮고 있나(한쪽 가운데가 다른 쪽 안에 있으면 같다고 본다). */
export function sameSpot(a: Mark, b: Mark): boolean {
  return contains(a, { x: b.cx, y: b.cy }) || contains(b, { x: a.cx, y: a.cy });
}

/**
 * 찾은 얼굴 네모 → 자동 스티커. 25% 넓혀 정사각(긴 변 기준) 지름으로 놓는다.
 * 값이 이상한 네모(숫자 아님 · 0 이하 · 사진 밖)는 버리고, 이미 가린 자리와 겹치는 것은 놓지 않는다.
 */
export function facesFromBoxes(boxes: readonly Box[], img: Size, existing: readonly Mark[], firstId: number, firstVariant = 0): Mark[] {
  const out: Mark[] = [];
  let id = firstId;
  let variant = firstVariant;
  for (const b of boxes ?? []) {
    if (!b || !finite(b.x) || !finite(b.y) || !finite(b.width) || !finite(b.height) || b.width <= 0 || b.height <= 0) continue;
    const cx = b.x + b.width / 2;
    const cy = b.y + b.height / 2;
    if (cx < 0 || cy < 0 || cx > img.width || cy > img.height) continue;
    const d = Math.max(b.width, b.height) * AUTO_GROW;
    const m = clampMark({ id, kind: 'face', cx, cy, w: d, h: d, variant: (variant % 3) as StickerVariant, auto: true, fromAuto: true }, img);
    if ([...existing, ...out].some((e) => sameSpot(e, m))) continue;
    out.push(m);
    id += 1;
    variant += 1;
  }
  return out;
}

// ---- 되돌리기 ----

export const copyMarks = (marks: readonly Mark[]): Mark[] => marks.map((m) => ({ ...m }));

/** 되돌리기 쌓기(오래된 것부터 버려 limit 개만 남긴다) */
export function pushUndo(stack: Mark[][], marks: readonly Mark[], limit = UNDO_LIMIT): Mark[][] {
  const next = [...stack, copyMarks(marks)];
  return next.length > limit ? next.slice(next.length - limit) : next;
}
