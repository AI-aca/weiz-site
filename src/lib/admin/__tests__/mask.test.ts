/**
 * 사진 가리기 도구(editor/mask)의 순수 함수 시험: 좌표(놓기 · 옮기기 · 크기 · 화면 배율 ↔ 사진 화소) · 누른 자리 찾기 ·
 * 자동 찾기 결과 → 스티커 · 되돌리기 · 가림 기록 · 문구 · 덮는 모양.
 * 실행: node --test src/lib/admin/__tests__/mask.test.ts
 */
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import {
  AUTO_GROW,
  MIN_MARK,
  UNDO_LIMIT,
  clampMark,
  clampView,
  copyMarks,
  cornerPoint,
  defaultSize,
  facesFromBoxes,
  fitView,
  handleCorner,
  handlePoint,
  pickHandleCorner,
  insideImage,
  resizeBy,
  HANDLE_GAP,
  hitMark,
  hitsHandle,
  moveMark,
  nudgeStep,
  panView,
  placeMark,
  pushUndo,
  resizeMark,
  scaleMark,
  setSizePercent,
  sizePercent,
  toImage,
  toScreen,
  viewCenter,
  zoomView,
  type Mark,
} from '../editor/mask/geometry.ts';
import {
  confirmLabel,
  countLine,
  DETECT_TIMEOUT_MS,
  isPhotoCheck,
  markName,
  askState,
  markSignature,
  uploadBlock,
  type UploadState,
  maskRecord,
  pendingAuto,
  photoCheck,
  readPhotoChecks,
  recordText,
  uncheckedUrls,
} from '../editor/mask/record.ts';
import { BLEED, covers, drawBox, drawFace, drawMarks } from '../editor/mask/stickers.ts';

const IMG = { width: 1600, height: 1200 };
const face = (over: Partial<Mark> = {}): Mark => ({ id: 1, kind: 'face', cx: 400, cy: 300, w: 100, h: 100, variant: 0, auto: false, fromAuto: false, ...over });
const rect = (over: Partial<Mark> = {}): Mark => ({ id: 2, kind: 'rect', cx: 800, cy: 600, w: 200, h: 60, variant: 0, auto: false, fromAuto: false, ...over });

test('기본 크기: 얼굴 = 짧은 변 12%, 네모 = 20% × 8%', () => {
  assert.deepEqual(defaultSize('face', IMG), { w: 144, h: 144 });
  assert.deepEqual(defaultSize('rect', IMG), { w: 240, h: 96 });
  const m = placeMark('face', { x: 10.6, y: 20.2 }, IMG, 7, 2);
  assert.deepEqual(m, { id: 7, kind: 'face', cx: 11, cy: 20, w: 144, h: 144, variant: 2, auto: false, fromAuto: false });
  // 작은 사진(300×200)은 기본 크기도 작게, 그러나 MIN_MARK 보다 작지 않게
  const small = placeMark('face', { x: 150, y: 100 }, { width: 300, height: 200 }, 1);
  assert.equal(small.w, 24);
  const tiny = placeMark('face', { x: 5, y: 5 }, { width: 40, height: 30 }, 1);
  assert.equal(tiny.w, MIN_MARK);
});

test('가운데는 사진 안, 크기는 한계 안, 숫자 아닌 값은 막음', () => {
  assert.deepEqual([clampMark(face({ cx: -50, cy: 5000 }), IMG).cx, clampMark(face({ cx: -50, cy: 5000 }), IMG).cy], [0, 1200]);
  assert.equal(clampMark(face({ w: 3, h: 3 }), IMG).w, MIN_MARK);
  assert.equal(clampMark(face({ w: 5000, h: 5000 }), IMG).w, 1200);
  const r = clampMark(rect({ w: 9999, h: 9999 }), IMG);
  assert.deepEqual([r.w, r.h], [1600, 1200]);
  const bad = clampMark(face({ cx: Number.NaN, w: Number.NaN }), IMG);
  assert.deepEqual([bad.cx, bad.w, bad.h], [800, MIN_MARK, MIN_MARK]);
  // 얼굴은 늘 정원(w === h)
  const f = clampMark(face({ w: 100, h: 300 }), IMG);
  assert.equal(f.w, f.h);
  // 사진보다 MIN_MARK 가 큰 아주 작은 사진에서도 한계가 뒤집히지 않음
  const odd = clampMark(rect({ w: 50, h: 50 }), { width: 8, height: 6 });
  assert.deepEqual([odd.w, odd.h], [8, 6]);
});

test('옮기기: 가운데가 사진 밖으로 나가지 않음', () => {
  assert.deepEqual([moveMark(face(), 30, -40, IMG).cx, moveMark(face(), 30, -40, IMG).cy], [430, 260]);
  assert.deepEqual([moveMark(face(), -1000, 0, IMG).cx, moveMark(face(), 0, 5000, IMG).cy], [0, 1200]);
});

test('크기 손잡이: 오른쪽 아래가 기본, 사진 밖이면 안쪽 모서리', () => {
  assert.equal(handleCorner(face(), IMG), 'br');
  assert.equal(handleCorner(face({ cx: 1580 }), IMG), 'bl');
  assert.equal(handleCorner(face({ cy: 1190 }), IMG), 'tr');
  assert.equal(handleCorner(face({ cx: 1580, cy: 1190 }), IMG), 'tl');
  assert.deepEqual(cornerPoint(face(), 'br'), { x: 450, y: 350 });
  assert.deepEqual(cornerPoint(rect(), 'tl'), { x: 700, y: 570 });
});

test('끌어 크기 바꾸기: 얼굴은 가운데 두고 비율 유지, 네모는 반대 모서리 두고 가로 · 세로 따로', () => {
  const f = resizeMark(face(), 'br', { x: 500, y: 330 }, IMG);
  assert.deepEqual([f.cx, f.cy, f.w, f.h], [400, 300, 200, 200]);
  // 가운데로 끌면 가장 작은 크기
  assert.equal(resizeMark(face(), 'br', { x: 400, y: 300 }, IMG).w, MIN_MARK);
  const r = resizeMark(rect(), 'br', { x: 1000, y: 700 }, IMG);
  // 왼쪽 위(700, 570)는 그대로
  assert.deepEqual([r.cx - r.w / 2, r.cy - r.h / 2, r.w, r.h], [700, 570, 300, 130]);
  const tl = resizeMark(rect(), 'tl', { x: 650, y: 500 }, IMG);
  // 오른쪽 아래(900, 630)는 그대로
  assert.deepEqual([tl.cx + tl.w / 2, tl.cy + tl.h / 2, tl.w, tl.h], [900, 630, 250, 130]);
  // 반대쪽으로 넘겨 끌어도 뒤집히지 않고 가장 작은 크기
  const flipped = resizeMark(rect(), 'br', { x: 100, y: 100 }, IMG);
  assert.deepEqual([flipped.w, flipped.h], [MIN_MARK, MIN_MARK]);
});

test('크기 막대(%) · + - 키 · 화살표 걸음', () => {
  assert.equal(sizePercent(face({ w: 144, h: 144 }), IMG), 12);
  assert.equal(setSizePercent(face(), 25, IMG).w, 300);
  assert.equal(setSizePercent(face(), 500, IMG).w, 1200);
  const r = setSizePercent(rect(), 50, IMG);
  assert.deepEqual([r.w, r.h], [600, 180]);
  // 세로가 한계를 넘으면 가로를 줄여 비율을 지킴
  const tall = setSizePercent(rect({ w: 100, h: 400 }), 100, IMG);
  assert.deepEqual([tall.w, tall.h], [300, 1200]);
  assert.equal(scaleMark(face(), 1.1, IMG).w, 110);
  assert.deepEqual([scaleMark(rect(), 1 / 1.1, IMG).w, scaleMark(rect(), 1 / 1.1, IMG).h], [182, 55]);
  assert.equal(nudgeStep(IMG, false), 12);
  assert.equal(nudgeStep(IMG, true), 60);
  assert.equal(nudgeStep({ width: 40, height: 30 }, false), 1);
});

test('누른 자리 찾기: 맨 위 것 · 작은 스티커는 손가락 닿는 자리로 · 빈 곳은 없음', () => {
  const a = face({ id: 1, cx: 100, cy: 100, w: 100, h: 100 });
  const b = face({ id: 2, cx: 130, cy: 100, w: 100, h: 100 });
  assert.equal(hitMark([a, b], { x: 115, y: 100 })?.id, 2);
  assert.equal(hitMark([a, b], { x: 60, y: 100 })?.id, 1);
  assert.equal(hitMark([a, b], { x: 600, y: 600 }), null);
  const small = face({ id: 3, cx: 500, cy: 500, w: 12, h: 12 });
  assert.equal(hitMark([small], { x: 515, y: 500 }), null);
  assert.equal(hitMark([small], { x: 515, y: 500 }, 22)?.id, 3);
  // 네모
  assert.equal(hitMark([rect()], { x: 899, y: 629 })?.id, 2);
  assert.equal(hitMark([rect()], { x: 901, y: 600 }), null);
});

test('손잡이 자리: 가림 바깥(원은 테두리 45° 자리에서 바깥으로), 배율이 작아도 화면에서 HANDLE_GAP px 떨어짐', () => {
  assert.equal(HANDLE_GAP, 14);
  // 얼굴 지름 100(반지름 50) · 배율 1: 테두리 45° 자리 50/√2 ≈ 35.36 + 14/√2 ≈ 9.90
  const hp = handlePoint(face(), 'br', 1);
  assert.ok(Math.abs(hp.x - (400 + 35.355 + 9.899)) < 0.01 && Math.abs(hp.y - (300 + 35.355 + 9.899)) < 0.01, JSON.stringify(hp));
  // 손잡이 가운데는 원 바깥(원을 덮지 않음): 가운데에서 반지름 + HANDLE_GAP
  assert.ok(Math.abs(Math.hypot(hp.x - 400, hp.y - 300) - (50 + 14)) < 0.01);
  // 외접 네모 꼭짓점(450, 350)에 떠 있지 않음
  assert.ok(Math.hypot(hp.x - 450, hp.y - 350) > 5);
  // 배율 0.2(360px 화면): 화면에서 14px = 사진 70화소 바깥
  const tiny = face({ cx: 100, cy: 100, w: 14, h: 14 });
  const tp = handlePoint(tiny, 'tl', 0.2);
  assert.ok(Math.abs(Math.hypot(tp.x - 100, tp.y - 100) - (7 + 70)) < 0.01);
  assert.ok(tp.x < 100 && tp.y < 100);
  // 네모는 꼭짓점에서 대각선 바깥으로
  const rp = handlePoint(rect(), 'br', 1);
  assert.ok(Math.abs(rp.x - (900 + 9.899)) < 0.01 && Math.abs(rp.y - (630 + 9.899)) < 0.01);
  // 배율 무한대 = 가림 테두리 위(손잡이 선 그리기용)
  assert.deepEqual(handlePoint(rect(), 'tl', Infinity), { x: 700, y: 570 });
});

test('손잡이 누름: 손잡이 자리 근처면 손잡이, 몸통 가운데는 옮기기', () => {
  const big = face();
  const hp = handlePoint(big, 'br', 1);
  assert.ok(hitsHandle(big, hp, { x: hp.x + 5, y: hp.y }, 22));
  assert.ok(!hitsHandle(big, hp, { x: 400, y: 300 }, 22));
  const small = face({ cx: 100, cy: 100, w: 14, h: 14 });
  const sp = handlePoint(small, 'br', 1);
  // 작은 스티커 가운데를 누르면 옮기기(손잡이 아님), 손잡이 자리를 누르면 손잡이
  assert.ok(!hitsHandle(small, sp, { x: 100, y: 100 }, 22));
  assert.ok(hitsHandle(small, sp, sp, 22));
  // 너무 멀면 아님
  assert.ok(!hitsHandle(big, hp, { x: hp.x + 30, y: hp.y }, 22));
});

test('Shift + 화살표 크기: 네모는 가로 · 세로 따로, 얼굴은 지름', () => {
  const r = resizeBy(rect(), 24, 0, IMG);
  assert.deepEqual([r.w, r.h, r.cx, r.cy], [224, 60, 800, 600]);
  const r2 = resizeBy(rect(), 0, -24, IMG);
  assert.deepEqual([r2.w, r2.h], [200, 36]);
  // 한계 아래로는 줄지 않음
  assert.deepEqual([resizeBy(rect(), -5000, -5000, IMG).w, resizeBy(rect(), -5000, -5000, IMG).h], [MIN_MARK, MIN_MARK]);
  const f = resizeBy(face(), 24, 0, IMG);
  assert.deepEqual([f.w, f.h], [124, 124]);
  assert.equal(resizeBy(face(), -24, 0, IMG).w, 76);
});

test('사진 안 · 밖(여백을 누르면 놓지 않음)', () => {
  assert.ok(insideImage({ x: 0, y: 0 }, IMG));
  assert.ok(insideImage({ x: 1600, y: 1200 }, IMG));
  assert.ok(!insideImage({ x: -0.5, y: 10 }, IMG));
  assert.ok(!insideImage({ x: 10, y: 1200.5 }, IMG));
});

test('화면 배율: 맞춤 · 키우기 · 둘러보기 · 사진 화소 ↔ 화면 좌표', () => {
  const stage = { width: 320, height: 300 };
  const v = fitView(IMG, stage);
  assert.equal(v.scale, 0.2);
  assert.deepEqual([v.ox, v.oy], [0, 30]);
  const p = { x: 123, y: 456 };
  const back = toImage(toScreen(p, v), v);
  assert.ok(Math.abs(back.x - p.x) < 1e-9 && Math.abs(back.y - p.y) < 1e-9);
  // 2배: 고른 자리가 칸 가운데
  const z = zoomView(IMG, stage, 2, { x: 800, y: 600 });
  assert.equal(z.scale, 0.4);
  assert.deepEqual(toScreen({ x: 800, y: 600 }, z), { x: 160, y: 150 });
  // 가장자리로 키우면 칸 밖에 빈 곳이 생기지 않게 맞춤
  const edge = zoomView(IMG, stage, 2, { x: 0, y: 0 });
  assert.deepEqual([edge.ox, edge.oy], [0, 0]);
  const far = panView(z, 10000, -10000, IMG, stage);
  assert.deepEqual([far.ox, far.oy], [0, 300 - 1200 * 0.4]);
  // 사진이 칸보다 작은 쪽은 가운데
  assert.equal(clampView({ scale: 0.1, ox: 50, oy: 50 }, IMG, stage).ox, (320 - 160) / 2);
  assert.deepEqual(viewCenter(z, stage, IMG), { x: 800, y: 600 });
});

test('자동 찾기 결과 → 스티커: 25% 넓힘 · 이상한 값 버림 · 이미 가린 자리 건너뜀 · 모양 돌아감', () => {
  const boxes = [
    { x: 100, y: 100, width: 80, height: 100, score: 0.9 },
    { x: Number.NaN, y: 0, width: 10, height: 10 },
    { x: 10, y: 10, width: 0, height: 10 },
    { x: 5000, y: 10, width: 40, height: 40 },
    { x: 380, y: 280, width: 40, height: 40 },
    { x: 1000, y: 800, width: 60, height: 60 },
  ];
  const existing = [face({ id: 1, cx: 400, cy: 300 })];
  const out = facesFromBoxes(boxes, IMG, existing, 10, 1);
  assert.equal(out.length, 2);
  assert.deepEqual(out[0], { id: 10, kind: 'face', cx: 140, cy: 150, w: 100 * AUTO_GROW, h: 100 * AUTO_GROW, variant: 1, auto: true, fromAuto: true });
  assert.deepEqual([out[1].id, out[1].variant, out[1].cx, out[1].w], [11, 2, 1030, 75]);
  // 같은 얼굴을 두 번 돌려줘도 스티커는 하나
  assert.equal(facesFromBoxes([boxes[0], { ...boxes[0], x: 105 }], IMG, [], 1).length, 1);
  assert.deepEqual(facesFromBoxes(undefined as never, IMG, [], 1), []);
});

test('되돌리기: 20번까지, 쌓은 뒤 바꿔도 쌓인 값은 그대로', () => {
  let stack: Mark[][] = [];
  const marks = [face()];
  stack = pushUndo(stack, marks);
  marks[0].cx = 999;
  assert.equal(stack[0][0].cx, 400);
  for (let i = 0; i < 30; i += 1) stack = pushUndo(stack, [face({ id: i })]);
  assert.equal(stack.length, UNDO_LIMIT);
  assert.equal(stack[UNDO_LIMIT - 1][0].id, 29);
  assert.equal(stack[0][0].id, 10);
  const copied = copyMarks(marks);
  copied[0].cx = 1;
  assert.equal(marks[0].cx, 999);
});

test('가림 기록: 얼굴 · 네모 · 자동 수 · 가린 곳 없음', () => {
  const marks = [face({ id: 1 }), face({ id: 2, fromAuto: true }), face({ id: 3, fromAuto: true, auto: true }), rect({ id: 4 })];
  assert.deepEqual(maskRecord(marks), { faces: 3, boxes: 1, auto: 2, none: false });
  assert.deepEqual(maskRecord([]), { faces: 0, boxes: 0, auto: 0, none: true });
  assert.equal(pendingAuto(marks), 1);
  assert.deepEqual(photoCheck('https://x/a.webp', maskRecord(marks)), { url: 'https://x/a.webp', faces: 3, boxes: 1, auto: 2, none: false });
  assert.equal(recordText(maskRecord(marks)), '얼굴 3 · 네모 1 · 자동 2');
  assert.equal(recordText({ faces: 2, boxes: 0, auto: 0, none: false }), '얼굴 2 · 네모 0');
  assert.equal(recordText(maskRecord([])), '가린 곳 없음');
});

test('저장된 가림 기록 읽기: 모양이 틀리거나 앞뒤가 안 맞는 줄은 버림 · 기록 없는 사진 찾기', () => {
  const good = { url: 'https://x/a.webp', faces: 2, boxes: 0, auto: 1, none: false };
  const none = { url: 'https://x/b.webp', faces: 0, boxes: 0, auto: 0, none: true };
  assert.ok(isPhotoCheck(good) && isPhotoCheck(none));
  for (const bad of [
    null,
    'x',
    { ...good, url: '' },
    { ...good, faces: -1 },
    { ...good, faces: 1.5 },
    { ...good, auto: 3 },
    { ...good, none: true },
    { ...none, none: false },
    { ...good, boxes: '0' },
  ]) {
    assert.equal(isPhotoCheck(bad), false, JSON.stringify(bad));
  }
  assert.deepEqual(readPhotoChecks([good, { ...good, faces: -1 }, none, 5]), [good, none]);
  assert.deepEqual(readPhotoChecks(undefined), []);
  // 다른 키(좌표 등)는 읽을 때 버림
  assert.deepEqual(readPhotoChecks([{ ...good, x: 10 }]), [good]);
  assert.deepEqual(uncheckedUrls(['https://x/a.webp', 'https://x/c.webp'], [good, none]), ['https://x/c.webp']);
});

test('화면 문구: 가린 수 · 확인 문구(가린 곳 0곳이면 바뀜) · 화면 읽기 이름', () => {
  assert.equal(countLine([]), '아직 가린 곳이 없습니다.');
  assert.equal(countLine([face({ id: 1 }), face({ id: 2 })]), '얼굴 2곳 가림');
  assert.equal(countLine([rect()]), '네모 1곳 가림');
  assert.equal(countLine([face(), rect()]), '얼굴 1곳 · 네모 1곳 가림');
  assert.equal(confirmLabel([]), '이 사진에는 사람 얼굴과 이름이 없습니다');
  assert.equal(confirmLabel([face()]), '이 사진의 얼굴과 이름을 모두 가렸습니다');
  const marks = [face({ id: 1 }), rect({ id: 2 }), face({ id: 3, auto: true, fromAuto: true })];
  assert.equal(markName(marks, marks[0]), '얼굴 가림 1');
  assert.equal(markName(marks, marks[1]), '네모 가림 1');
  assert.equal(markName(marks, marks[2]), '얼굴 가림 2, 자동으로 놓음 — 확인 필요');
});

test('덮는 모양: 얼굴은 원, 네모는 칸 전체(모서리까지 — 둥글리지 않음)', () => {
  const f = face();
  assert.ok(covers(f, { x: 400, y: 250 }));
  assert.ok(!covers(f, { x: 400, y: 249 }));
  assert.ok(!covers(f, { x: 449, y: 349 }));
  const r = rect();
  assert.ok(covers(r, { x: 700, y: 600 }));
  // 네 모서리 끝 화소까지 덮음
  for (const p of [{ x: 700.2, y: 570.2 }, { x: 899.8, y: 570.2 }, { x: 700.2, y: 629.8 }, { x: 899.8, y: 629.8 }]) assert.ok(covers(r, p), JSON.stringify(p));
  assert.ok(!covers(r, { x: 699.8, y: 600 }));
  // 아주 작은 12×12 네모도 144화소 모두
  const t = rect({ cx: 106, cy: 106, w: 12, h: 12 });
  let n = 0;
  for (let y = 100; y < 112; y += 1) for (let x = 100; x < 112; x += 1) if (covers(t, { x: x + 0.5, y: y + 0.5 })) n += 1;
  assert.equal(n, 144);
});

test('스티커 그리기: 맨 처음 바깥 원을 BLEED 만큼 크게(가장자리까지 불투명), 그리는 동안 예외 없음', () => {
  const calls: string[] = [];
  const ctx = new Proxy(
    {},
    {
      get(_t, key) {
        if (key === 'arc') return (x: number, y: number, r: number) => calls.push(`arc ${x} ${y} ${r}`);
        if (key === 'fillRect') return (x: number, y: number, w: number, h: number) => calls.push(`fillRect ${x} ${y} ${w} ${h}`);
        return typeof key === 'string' && /^(save|restore|beginPath|fill|stroke|ellipse|clip|closePath|moveTo|lineTo|arcTo)$/.test(key) ? () => calls.push(key) : undefined;
      },
      set() {
        return true;
      },
    },
  ) as unknown as CanvasRenderingContext2D;
  // 값으로 적는다(시험이 BLEED 를 그대로 쓰면 BLEED = 0 으로 바꿔도 통과해 버린다)
  assert.equal(BLEED, 1);
  drawFace(ctx, 100, 100, 50, 0);
  assert.equal(calls.find((c) => c.startsWith('arc')), 'arc 100 100 26');
  for (const v of [1, 2] as const) drawFace(ctx, 100, 100, 50, v);
  // 네모: 모서리 각진 채움, 사방 1화소 더
  calls.length = 0;
  drawBox(ctx, 800, 600, 200, 60);
  assert.deepEqual(calls.filter((c) => c.startsWith('fillRect')), ['fillRect 699 569 202 62']);
  assert.ok(!calls.includes('arcTo'));
  drawMarks(ctx, [face(), rect()]);
});

test('올리기 관문: 조건을 모두 다시 본다(확인 표시 · 확인 뒤 바뀜 · 물음 · 자동 찾기 · 자동 미확인 답)', () => {
  const sig = markSignature([face()]);
  const ok: UploadState = {
    loaded: true,
    busy: false,
    detecting: false,
    askOpen: false,
    checked: true,
    checkedFor: sig,
    current: sig,
    pendingAuto: 0,
    autoAcceptedFor: null,
  };
  assert.equal(uploadBlock(ok), null);
  assert.equal(uploadBlock({ ...ok, loaded: false }), 'loading');
  assert.equal(uploadBlock({ ...ok, busy: true }), 'busy');
  // 자동 찾기가 도는 동안은 확인 표시가 있어도 올리지 않는다
  assert.equal(uploadBlock({ ...ok, detecting: true }), 'detecting');
  // 물음이 떠 있으면 아래 [이 사진 올리기]로 올라가지 않는다
  assert.equal(uploadBlock({ ...ok, askOpen: true }), 'ask');
  // 경로 A1: 물음 뒤 확인 표시를 풀면 막힘
  assert.equal(uploadBlock({ ...ok, checked: false, checkedFor: null }), 'unchecked');
  // 확인 표시 뒤 가린 곳이 바뀜(빼기 · 옮기기 · 되돌리기 0곳 …)
  assert.equal(uploadBlock({ ...ok, current: markSignature([]) }), 'changed');
  assert.equal(uploadBlock({ ...ok, checkedFor: null }), 'changed');
  // 자동 미확인: 답하지 않았거나, 답한 뒤 모양이 바뀌면 다시 묻는다
  assert.equal(uploadBlock({ ...ok, pendingAuto: 2 }), 'auto');
  assert.equal(uploadBlock({ ...ok, pendingAuto: 2, autoAcceptedFor: sig }), null);
  assert.equal(uploadBlock({ ...ok, pendingAuto: 2, autoAcceptedFor: markSignature([face(), rect()]) }), 'auto');
  assert.equal(DETECT_TIMEOUT_MS, 20000);
});

test('가린 모양 값: 자리 · 크기 · 수가 바뀌면 달라지고, 자동 스티커 "확인"만으로는 같다', () => {
  const a = face({ auto: true, fromAuto: true });
  assert.equal(markSignature([a]), markSignature([{ ...a, auto: false }]));
  assert.notEqual(markSignature([a]), markSignature([{ ...a, cx: a.cx + 1 }]));
  assert.notEqual(markSignature([a]), markSignature([{ ...a, w: a.w - 1, h: a.h - 1 }]));
  assert.notEqual(markSignature([a, rect()]), markSignature([a]));
  assert.equal(markSignature([]), '');
});

test("사진 방향: createImageBitmap 은 imageOrientation 'from-image'(EXIF 방향 반영)로 읽는다", () => {
  // 이 컴퓨터의 Chromium 은 'none' 도 같은 결과라 화면 시험이 차이를 못 잡는다. 사파리 · 옛 파이어폭스는 'none' 이면 EXIF 방향을
  // 무시해 휴대폰 세로 사진이 눕는다. 그래서 값을 코드에서 직접 확인한다.
  // 사진 올리기와 가리기가 한 함수(media.ts decodePhoto)로 읽는다 — 두 곳에 따로 두지 않는다(사이트 2차 채점 2026-12-27)
  const src = (file: string) => readFileSync(new URL(file, import.meta.url), 'utf8');
  const uses = [...src('../media.ts').matchAll(/imageOrientation:\s*'([^']+)'/g)].map((m) => m[1]);
  assert.deepEqual(uses, ['from-image']);
  assert.doesNotMatch(src('../editor/mask/export.ts'), /createImageBitmap/);
  assert.match(src('../editor/mask/export.ts'), /decodePhoto\(file, LOAD_ERRORS\.unreadable\)/);
});

test('손잡이 모서리: 바깥 손잡이가 사진 칸 밖으로 나가면 반대쪽 모서리 — 네 모서리 · 360(배율 0.2) · 1280(0.53) · 크게 보기', () => {
  for (const [stage, scaleZoom] of [
    [{ width: 320, height: 240 }, 1],
    [{ width: 852, height: 750 }, 1],
    [{ width: 320, height: 240 }, 2],
  ] as const) {
    const base = Math.min(stage.width / IMG.width, stage.height / IMG.height) * scaleZoom;
    for (const [cx, cy] of [[1478, 1150], [122, 1150], [1478, 50], [122, 50], [800, 600]]) {
      const m = rect({ cx, cy, w: 240, h: 96 });
      // 크게 보기면 그 가림이 칸 가운데에 오게
      const view = scaleZoom === 1 ? fitView(IMG, stage) : zoomView(IMG, stage, scaleZoom, { x: cx, y: cy });
      const c = pickHandleCorner(m, IMG, view, stage);
      const p = toScreen(handlePoint(m, c, view.scale), view);
      const room = Math.min(p.x, p.y, stage.width - p.x, stage.height - p.y);
      assert.ok(room >= 22, `칸 ${stage.width}×${stage.height} ×${scaleZoom} (${cx},${cy}) → ${c} ${JSON.stringify(p)} 여유 ${room} (배율 ${base})`);
    }
  }
  // 가운데는 기본 오른쪽 아래, 오른쪽 아래 구석은 왼쪽 위로
  const stage = { width: 320, height: 240 };
  const view = fitView(IMG, stage);
  assert.equal(pickHandleCorner(rect({ cx: 800, cy: 600 }), IMG, view, stage), 'br');
  assert.equal(pickHandleCorner(rect({ cx: 1478, cy: 1150, w: 240, h: 96 }), IMG, view, stage), 'tl');
  assert.equal(pickHandleCorner(rect({ cx: 1478, cy: 600, w: 240, h: 96 }), IMG, view, stage), 'bl');
  assert.equal(pickHandleCorner(rect({ cx: 800, cy: 1150, w: 240, h: 96 }), IMG, view, stage), 'tr');
});

test('물음 상태 값: 점선 스티커를 하나만 확인해도 달라진다(물음을 닫는 한 규칙)', () => {
  const a = face({ id: 1, auto: true, fromAuto: true });
  const b = face({ id: 2, cx: 900, auto: true, fromAuto: true });
  const before = askState([a, b]);
  assert.notEqual(askState([{ ...a, auto: false }, b]), before);
  assert.equal(markSignature([{ ...a, auto: false }, b]), markSignature([a, b]));
  assert.notEqual(askState([a, { ...b, cx: 901 }]), before);
  assert.equal(askState([a, b]), before);
});
