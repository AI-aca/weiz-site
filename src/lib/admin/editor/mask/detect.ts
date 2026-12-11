/**
 * 얼굴 자동 찾기(계획서 1-A, M2). tool.ts 가 사진을 열 때 detectFaces(canvas) 를 한 번 부른다.
 *
 * - 모델은 브라우저 안에서만 돈다. 그림을 어디에도 보내지 않는다.
 * - 라이브러리 · WASM · 모델은 우리 사이트에 같이 둔 파일(public/admin/vendor/mediapipe/1.2.3/)을 처음 쓸 때만 동적으로 받는다.
 *   CDN 을 부르지 않는다. 방문자 화면과 관리자 첫 화면은 이 파일을 받지 않는다(tool.ts 가 동적 import).
 * - 전체 그림 1번 + 2×2 로 겹치게(조각 폭의 20%) 나눈 4조각에서 찾고, 조각 좌표를 전체 좌표로 되돌려 겹치는 네모를 합친다.
 *   여기까지 CROWD_MIN 곳 이상이면 3×3 9조각으로 한 번 더(사람이 많은 사진의 뒤쪽 줄).
 * - 추론 한 번마다 화면에 차례를 넘기고(setTimeout 0), 다음 추론 전에 shouldStop(그만두기 신호 · 캔버스 크기 · 도구)을 다시 본다 — 찾는 중에도 닫기 · 손으로 가리기 · 스크롤이 먹는다.
 *   모델(전거리 BlazeFace)은 그림을 192×192 로 줄여 보므로, 조각으로 나누면 작은 얼굴이 덜 작아진다.
 * - 돌려주는 네모는 넓히지 않은 값이다. 25% 넓히기는 geometry.ts facesFromBoxes(AUTO_GROW) 한 곳에서 한다.
 * - GPU 로 열고, 열기나 찾기가 실패하면 CPU 로 한 번 더. 그래도 실패하면 오류를 던지고 tool.ts 가 손으로 가리기 안내를 띄운다.
 * - 같이 둔 라이브러리는 사용 기록(작업 종류 · 실행 방식 · 운영체제 종류 · 판 · 걸린 시간, 약 140바이트)을
 *   https://odml.pa.googleapis.com/v1/log 로 보내려 한다. 처음 불러올 때 blockLibraryTelemetry() 가 window.fetch 를 한 번 감싸
 *   그 호스트로 가는 요청만 보내지 않고 거절한다(라이브러리는 실패를 받으면 기록을 스스로 멈춘다). 다른 요청은 그대로 넘긴다.
 * - 한 번 연 찾기 도구는 장마다 다시 만들지 않는다. 가리기 화면이 닫히고(releaseSoon) RELEASE_IDLE_MS 안에 다음 찾기가 없으면 푼다.
 *
 * 이 파일의 맨 위에는 DOM 을 쓰는 코드가 없다(단위 시험이 node 에서 순수 함수만 불러 쓴다).
 */
import type { Box, Size } from './geometry.ts';

/** 같이 둔 파일 폴더(사이트 기준). 판을 바꾸면 폴더 이름 · README 를 함께 바꾼다(docs/08). */
export const VENDOR_DIR = '/admin/vendor/mediapipe/1.2.3/';
export const VENDOR_FILES = {
  bundle: 'vision_bundle.mjs',
  loader: 'vision_wasm_internal.js',
  wasm: 'vision_wasm_internal.wasm',
  model: 'blaze_face_full_range.tflite',
} as const;

/** 놓침을 줄이려고 기본 0.5 보다 낮춘다. 잘못 찾은 스티커는 사람이 뺀다(계획서 1-A). */
export const MIN_CONFIDENCE = 0.3;
/** 조각 나누기: 2×2, 이웃 조각과 조각 폭(높이)의 20% 만큼 겹친다. */
export const TILE_GRID = 2;
export const TILE_OVERLAP = 0.2;
/**
 * 사람이 많은 사진: 전체 + 2×2 에서 찾은 얼굴이 CROWD_MIN 곳 이상이면 3×3(같은 20% 겹침) 9조각으로 한 번 더 찾는다(뒤쪽 줄 작은 얼굴).
 * 채점 그림 34장 실험(2026-12-11): 놓침 38 → 13(뒤쪽 줄 34 → 9), 얼굴 아닌 곳 31 → 37, 6곳 미만 사진은 그대로(9조각을 돌지 않음).
 * "가장 작은 얼굴이 짧은 변의 5% 미만"일 때도 돌리는 안은 6곳 미만 사진 31장 중 8장에서 시간이 약 3배로 늘어 쓰지 않았다(docs/08).
 * CROWD_MIN 은 record.ts 의 같은 이름 값(사람이 많은 사진 안내)과 같다 — 단위 시험이 본다.
 */
export const CROWD_GRID = 3;
export const CROWD_MIN = 6;
/** 겹침 판정: 겹친 넓이 / 합친 넓이(IoU)가 이 값 이상이거나 */
export const MERGE_IOU = 0.3;
/** 겹친 넓이 / 작은 네모 넓이가 이 값 이상이면(조각 가장자리에 잘린 얼굴 · 큰 네모 안의 작은 네모) 같은 얼굴로 본다. */
export const MERGE_COVER = 0.5;
/** 가리기 화면이 닫히고 이 시간 안에 다음 장이 열리지 않으면 찾기 도구를 푼다(여러 장을 차례로 가릴 때 다시 만들지 않게). */
export const RELEASE_IDLE_MS = 15000;

export type Delegate = 'GPU' | 'CPU';

/** 조각(전체 그림 화소 좌표, 정수) */
export interface Tile {
  x: number;
  y: number;
  width: number;
  height: number;
}

// ---- 순수 함수(단위 시험) ----

/**
 * 그림을 grid×grid 조각으로 겹치게 나눈다. 조각 폭 tw 는 grid·tw − (grid−1)·overlap·tw = W 를 만족한다(2×2 · 20% 면 W/1.8).
 * 끝 조각은 그림 오른쪽 · 아래 끝에 맞춘다. 화소는 정수로 내림 · 올림해 그림 밖으로 나가지 않는다.
 */
export function tileRects(size: Size, grid = TILE_GRID, overlap = TILE_OVERLAP): Tile[] {
  const W = Math.floor(size.width);
  const H = Math.floor(size.height);
  if (!(W > 0 && H > 0) || !(grid >= 1)) return [];
  const n = Math.floor(grid);
  const span = (total: number): [number, number][] => {
    if (n === 1) return [[0, total]];
    const t = Math.min(total, Math.ceil(total / (n - (n - 1) * overlap)));
    const step = (total - t) / (n - 1);
    return Array.from({ length: n }, (_, i) => {
      const start = Math.round(i * step);
      return [start, Math.min(t, total - start)] as [number, number];
    });
  };
  const out: Tile[] = [];
  for (const [y, height] of span(H)) for (const [x, width] of span(W)) out.push({ x, y, width, height });
  return out;
}

/** 조각 안 좌표의 네모를 전체 그림 좌표로 되돌린다. scale = 조각 캔버스 화소 / 원래 화소(같은 크기로 그리면 1). */
export function toFullBox(box: Box, tile: Tile, scale = 1): Box {
  const s = scale > 0 ? scale : 1;
  const out: Box = { x: tile.x + box.x / s, y: tile.y + box.y / s, width: box.width / s, height: box.height / s };
  if (box.score !== undefined) out.score = box.score;
  return out;
}

const area = (b: Box): number => Math.max(0, b.width) * Math.max(0, b.height);

function intersection(a: Box, b: Box): number {
  const w = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
}

/** 두 네모가 같은 얼굴인가(IoU ≥ MERGE_IOU 또는 작은 쪽의 MERGE_COVER 이상이 겹침) */
export function sameFace(a: Box, b: Box): boolean {
  const inter = intersection(a, b);
  if (inter <= 0) return false;
  const union = area(a) + area(b) - inter;
  return inter / union >= MERGE_IOU || inter / Math.min(area(a), area(b)) >= MERGE_COVER;
}

const validBox = (b: Box | null | undefined): b is Box =>
  !!b && [b.x, b.y, b.width, b.height].every(Number.isFinite) && b.width > 0 && b.height > 0;

/**
 * 겹치는 네모를 합친다. 같은 얼굴로 이어진 무리(사슬로 이어져도 한 무리)를 감싸는 네모 하나로(가리기는 넓게 덮는 쪽이 안전),
 * 점수는 무리에서 가장 높은 값. 점수 높은 것부터 내놓는다.
 */
export function mergeBoxes(boxes: readonly Box[]): Box[] {
  const list = (boxes ?? []).filter(validBox);
  const parent = list.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  for (let i = 0; i < list.length; i++) {
    for (let j = i + 1; j < list.length; j++) if (sameFace(list[i], list[j])) parent[find(j)] = find(i);
  }
  const groups = new Map<number, Box[]>();
  list.forEach((b, i) => {
    const g = find(i);
    groups.set(g, [...(groups.get(g) ?? []), b]);
  });
  const out: Box[] = [];
  for (const group of groups.values()) {
    const x = Math.min(...group.map((b) => b.x));
    const y = Math.min(...group.map((b) => b.y));
    const right = Math.max(...group.map((b) => b.x + b.width));
    const bottom = Math.max(...group.map((b) => b.y + b.height));
    const scores = group.map((b) => b.score).filter((s): s is number => typeof s === 'number');
    const merged: Box = { x, y, width: right - x, height: bottom - y };
    if (scores.length) merged.score = Math.max(...scores);
    out.push(merged);
  }
  return out.sort((a, b) => (b.score ?? 0) - (a.score ?? 0));
}

/** 그림 밖으로 나간 부분을 잘라 낸다(모델이 가장자리 얼굴에 그림 밖 좌표를 줄 수 있다). 다 밖이면 뺀다. */
export function clipBoxes(boxes: readonly Box[], size: Size): Box[] {
  const out: Box[] = [];
  for (const b of boxes) {
    if (!validBox(b)) continue;
    const x = Math.max(0, b.x);
    const y = Math.max(0, b.y);
    const width = Math.min(size.width, b.x + b.width) - x;
    const height = Math.min(size.height, b.y + b.height) - y;
    if (width <= 0 || height <= 0) continue;
    const c: Box = { x, y, width, height };
    if (b.score !== undefined) c.score = b.score;
    out.push(c);
  }
  return out;
}

// ---- 라이브러리 사용 기록 전송 막기 ----

/** 같이 둔 vision_bundle.mjs 가 사용 기록을 보내는 호스트(1.2.3 에서 확인, 같이 둔 폴더 README.md) */
export const TELEMETRY_HOST = 'odml.pa.googleapis.com';
const GUARD_MARK = Symbol.for('weiz.mask.telemetryGuard');

/** fetch 첫 인자(문자열 · URL · Request)의 호스트가 정확히 TELEMETRY_HOST 인가 */
export function isTelemetryRequest(input: unknown): boolean {
  let href: string | null = null;
  if (typeof input === 'string') href = input;
  else if (input instanceof URL) href = input.href;
  else if (input && typeof input === 'object' && typeof (input as { url?: unknown }).url === 'string') href = (input as { url: string }).url;
  if (href === null) return false;
  try {
    // 상대 주소(우리 사이트)는 URL 이 던져 false
    return new URL(href).hostname === TELEMETRY_HOST;
  } catch {
    return false;
  }
}

/**
 * window.fetch 를 한 번만 감싼다(감싼 함수에 표시를 붙여 두 번 감싸지 않음). TELEMETRY_HOST 로 가는 요청만 보내지 않고 거절하고,
 * 그 밖의 요청은 받은 인자와 this 를 그대로 원래 fetch 에 넘긴다. 같이 둔 파일은 고치지 않는다.
 */
export function blockLibraryTelemetry(target: { fetch?: unknown } = globalThis): void {
  const original = target.fetch as (((...args: unknown[]) => Promise<Response>) & { [GUARD_MARK]?: boolean }) | undefined;
  if (typeof original !== 'function' || original[GUARD_MARK]) return;
  const guarded = function (this: unknown, ...args: unknown[]): Promise<Response> {
    if (isTelemetryRequest(args[0])) return Promise.reject(new TypeError('사용 기록 전송을 막았습니다(사진 가리기 자동 찾기).'));
    return original.apply(this, args);
  } as typeof original;
  Object.defineProperty(guarded, GUARD_MARK, { value: true });
  target.fetch = guarded;
}

// ---- 찾기 도구(브라우저) ----

/** 같이 둔 vision_bundle.mjs 에서 쓰는 만큼만 적은 모양(의존성을 더하지 않으려고 패키지 타입을 들이지 않는다) */
interface RawDetection {
  boundingBox?: { originX: number; originY: number; width: number; height: number };
  categories?: { score?: number }[];
}
interface FaceDetectorLike {
  detect(image: HTMLCanvasElement): { detections?: RawDetection[] };
  close(): void;
}
interface VisionModule {
  FaceDetector: {
    createFromOptions(
      fileset: { wasmLoaderPath: string; wasmBinaryPath: string },
      options: {
        baseOptions: { modelAssetBuffer: Uint8Array; delegate: Delegate };
        runningMode: 'IMAGE';
        minDetectionConfidence: number;
      },
    ): Promise<FaceDetectorLike>;
  };
}

/** 찾기 한 번의 측정값(시험 · 보고용). 그림이나 좌표 밖의 정보는 담지 않는다. */
export interface DetectStats {
  delegate: Delegate;
  /** 처음 여는 데 든 시간(ms, 이미 열려 있었으면 0) */
  openMs: number;
  /** 전체 그림 1번 */
  fullMs: number;
  /** 4조각(추론 시간만 합침, 사이에 화면에 넘긴 시간은 빼고) */
  tilesMs: number;
  /** 추론 한 번(조각이면 옮기기 포함)의 가장 긴 시간 — 한 번에 화면이 굳는 시간의 위쪽 값 */
  maxStepMs: number;
  /** 추론 횟수(전체 1 + 조각 4, 사람이 많으면 + 9) */
  steps: number;
  /** 사람이 많은 사진의 3×3 9조각(돌지 않았으면 0) */
  crowdMs: number;
  /** 전체 + 2×2 까지 합친 수(이 값이 CROWD_MIN 이상이면 9조각을 돈다) */
  firstCount: number;
  /** 전체 그림에서 찾은 수 · 모든 조각까지 합친 뒤의 수 */
  fullCount: number;
  mergedCount: number;
  /** 합친 결과 네모(측정용) */
  mergedBoxes: Box[];
  /** 합치기 전 전체 그림의 네모(측정용) */
  fullBoxes: Box[];
}

interface Runner {
  detector: FaceDetectorLike;
  delegate: Delegate;
  model: Uint8Array;
  vision: VisionModule;
}

let opening: Promise<Runner> | null = null;
let runner: Runner | null = null;
let releaseTimer: ReturnType<typeof setTimeout> | undefined;
let lastStats: DetectStats | null = null;
/** 찾기를 시작한 차례 · 풀기를 한 차례(여는 중에 풀기를 부른 뒤 다시 쓰이면 풀지 않으려고) */
let useSeq = 0;
let releaseSeq = 0;
/** 여는 순서(기본 GPU → CPU). 시험이 CPU 만으로 잴 때 바꾼다. 이미 연 도구에는 영향이 없다. */
let delegateOrder: readonly Delegate[] = ['GPU', 'CPU'];

export function setDelegateOrder(order: readonly Delegate[]): void {
  if (order.length) delegateOrder = [...order];
}

function closeQuietly(detector: FaceDetectorLike): void {
  try {
    detector.close();
  } catch {
    // 이미 닫혔거나 망가진 도구
  }
}

const vendorUrl = (file: string): string => new URL(VENDOR_DIR + file, location.origin).href;

/**
 * 모델 파일을 받는다. 응답이 성공(2xx)이 아니면 오류(404 페이지 · 오류 페이지의 바이트를 모델로 넘기지 않는다).
 * fetchImpl 은 단위 시험이 모델 응답만 따로 떼어 보려고 넘긴다(기본은 전역 fetch).
 */
export async function fetchModel(fetchImpl: (url: string) => Promise<Response> = (url) => fetch(url)): Promise<Uint8Array> {
  const res = await fetchImpl(vendorUrl(VENDOR_FILES.model));
  if (!res.ok) throw new Error(`모델 파일을 받지 못했습니다(${res.status}).`);
  return new Uint8Array(await res.arrayBuffer());
}

/**
 * 라이브러리는 도구를 만들 때마다 WASM 로더를 <script> 로 body 에 붙이고 떼지 않는다(쉬는 동안 풀었다 다시 열면 하나씩 는다).
 * 로더는 붙는 순간 실행을 마치고(ModuleFactory 를 넘긴 뒤 라이브러리가 지운다) 태그는 다시 쓰이지 않으므로, 만들기가 끝나면(성공 · 실패 모두) 뗀다.
 */
export function removeLoaderScripts(doc: Pick<Document, 'querySelectorAll'> = document): number {
  const src = vendorUrl(VENDOR_FILES.loader);
  let n = 0;
  for (const el of doc.querySelectorAll('script')) {
    if ((el as HTMLScriptElement).src === src) {
      el.remove();
      n++;
    }
  }
  return n;
}

async function create(vision: VisionModule, model: Uint8Array, delegate: Delegate): Promise<FaceDetectorLike> {
  try {
    return await vision.FaceDetector.createFromOptions(
      { wasmLoaderPath: vendorUrl(VENDOR_FILES.loader), wasmBinaryPath: vendorUrl(VENDOR_FILES.wasm) },
      // 버퍼는 도구 안으로 넘어가므로 매번 복사본을 준다(GPU 가 실패하면 CPU 로 다시 만들 때 같은 바이트를 쓴다)
      { baseOptions: { modelAssetBuffer: model.slice(), delegate }, runningMode: 'IMAGE', minDetectionConfidence: MIN_CONFIDENCE },
    );
  } finally {
    removeLoaderScripts();
  }
}

async function open(): Promise<Runner> {
  blockLibraryTelemetry();
  const [vision, model] = await Promise.all([
    import(/* @vite-ignore */ vendorUrl(VENDOR_FILES.bundle)) as Promise<VisionModule>,
    fetchModel(),
  ]);
  let last: unknown = null;
  for (const delegate of delegateOrder) {
    try {
      return { detector: await create(vision, model, delegate), delegate, model, vision };
    } catch (err) {
      last = err;
    }
  }
  throw last instanceof Error ? last : new Error('얼굴 찾기 도구를 열지 못했습니다.');
}

/** 찾기 도구를 연다(이미 열었거나 여는 중이면 그것을 쓴다). 실패하면 다음 부름에서 처음부터 다시 연다. */
function ensureRunner(): Promise<Runner> {
  if (runner) return Promise.resolve(runner);
  if (!opening) {
    opening = open().then(
      (r) => {
        runner = r;
        opening = null;
        return r;
      },
      (err: unknown) => {
        opening = null;
        throw err;
      },
    );
  }
  return opening;
}

function toBoxes(result: { detections?: RawDetection[] } | null | undefined): Box[] {
  const out: Box[] = [];
  for (const d of result?.detections ?? []) {
    const bb = d.boundingBox;
    if (!bb) continue;
    const b: Box = { x: bb.originX, y: bb.originY, width: bb.width, height: bb.height };
    const score = d.categories?.[0]?.score;
    if (typeof score === 'number') b.score = score;
    out.push(b);
  }
  return out;
}

/** 조각 하나를 같은 화소 크기의 캔버스에 옮겨 찾는다(옮긴 캔버스는 바로 비운다). */
function detectTile(detector: FaceDetectorLike, source: HTMLCanvasElement, tile: Tile): Box[] {
  const c = document.createElement('canvas');
  c.width = tile.width;
  c.height = tile.height;
  try {
    const ctx = c.getContext('2d');
    if (!ctx) return [];
    ctx.drawImage(source, tile.x, tile.y, tile.width, tile.height, 0, 0, tile.width, tile.height);
    return toBoxes(detector.detect(c)).map((b) => toFullBox(b, tile));
  } finally {
    c.width = 0;
    c.height = 0;
  }
}

/**
 * 화면에 차례를 넘긴다(setTimeout 0 — 그사이 그리기 · 누름 · 스크롤이 먼저 돈다).
 * scheduler.yield 는 쓰지 않는다: CPU 4배 느리게 · 두 번째 사진에서 이어 도는 차례가 화면 그리기와 한 덩어리(450ms)로 재어 추론 한 번(180ms)보다 길었다.
 */
function yieldToUi(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

/**
 * 찾기를 그만둘 때인가: 그만두기 신호(시간 초과 · 화면 닫힘) · 사진 화소를 비움(닫으면 크기 0) · 크기가 바뀜 · 도구를 풂(또는 다른 도구로 바뀜).
 * 여는 사이 · GPU → CPU 로 바꾼 직후 · 추론 한 번마다 이 한 곳으로 본다. 그만두면 오류가 아니라 빈 결과로 끝낸다(받은 도구는 다음 장에 쓴다).
 */
function shouldStop(canvas: HTMLCanvasElement, size: Size | null, r: Runner, signal?: AbortSignal): boolean {
  if (signal?.aborted) return true;
  if (!(canvas.width > 0 && canvas.height > 0)) return true;
  if (size && (canvas.width !== size.width || canvas.height !== size.height)) return true;
  return runner !== r;
}

class Stopped extends Error {}

/**
 * 전체 1번 + 조각 4번(사람이 많으면 + 9조각). 추론 한 번마다 먼저 화면에 차례를 넘기고(느린 기기 · 큰 사진에서도 한 번에 굳는 시간이 추론 한 번을 넘지 않게 —
 * 찾는 중에도 닫기 · 손으로 가리기 · 스크롤이 먹는다), 다음 추론 전에 shouldStop 을 다시 본다.
 */
async function runAll(r: Runner, canvas: HTMLCanvasElement, openMs: number, signal?: AbortSignal): Promise<Box[]> {
  const size = { width: canvas.width, height: canvas.height };
  let maxStepMs = 0;
  let steps = 0;
  const step = async <T>(fn: () => T): Promise<[T, number]> => {
    await yieldToUi();
    if (shouldStop(canvas, size, r, signal)) throw new Stopped();
    const t = performance.now();
    const value = fn();
    const ms = performance.now() - t;
    maxStepMs = Math.max(maxStepMs, ms);
    steps++;
    return [value, ms];
  };
  const [raw, fullMs] = await step(() => toBoxes(r.detector.detect(canvas)));
  const full = clipBoxes(raw, size);
  let tilesMs = 0;
  const parts: Box[] = [];
  for (const tile of tileRects(size)) {
    const [boxes, ms] = await step(() => detectTile(r.detector, canvas, tile));
    tilesMs += ms;
    parts.push(...boxes);
  }
  let merged = mergeBoxes(clipBoxes([...full, ...parts], size));
  const firstCount = merged.length;
  let crowdMs = 0;
  if (firstCount >= CROWD_MIN) {
    for (const tile of tileRects(size, CROWD_GRID)) {
      const [boxes, ms] = await step(() => detectTile(r.detector, canvas, tile));
      crowdMs += ms;
      parts.push(...boxes);
    }
    merged = mergeBoxes(clipBoxes([...full, ...parts], size));
  }
  lastStats = {
    delegate: r.delegate,
    openMs,
    fullMs,
    tilesMs,
    crowdMs,
    firstCount,
    maxStepMs,
    steps,
    fullCount: mergeBoxes(full).length,
    mergedCount: merged.length,
    mergedBoxes: merged,
    fullBoxes: full,
  };
  return merged;
}

async function runOrStop(r: Runner, canvas: HTMLCanvasElement, openMs: number, signal?: AbortSignal): Promise<Box[]> {
  try {
    return await runAll(r, canvas, openMs, signal);
  } catch (err) {
    if (err instanceof Stopped) return [];
    throw err;
  }
}

/**
 * 사진 캔버스(사진 화소)에서 얼굴 네모를 찾는다. 넓히지 않은 네모(사진 화소, 왼쪽 위 기준)를 돌려준다.
 * 캔버스는 읽기만 한다. signal 이 끊기면(시간 초과 · 화면 닫힘) 도구를 다 연 뒤에도 찾지 않고, 찾는 중이면 다음 추론 전에 멈춘다.
 * 파일을 못 받음 · 열기 실패 · 찾기 실패면 오류를 던진다(tool.ts 가 시간 초과와 함께 받아 손으로 가리기 안내).
 */
export async function detectFaces(canvas: HTMLCanvasElement, signal?: AbortSignal): Promise<Box[]> {
  cancelRelease();
  useSeq = releaseSeq + 1;
  const started = performance.now();
  const wasOpen = runner !== null;
  let r = await ensureRunner();
  // 여는 사이 시간이 넘었거나 가리기 화면이 닫혔으면 찾지 않는다 — 받은 도구는 다음 장에 쓴다
  if (shouldStop(canvas, null, r, signal)) return [];
  const openMs = wasOpen ? 0 : performance.now() - started;
  try {
    return await runOrStop(r, canvas, openMs, signal);
  } catch (err) {
    if (r.delegate !== 'GPU' || !delegateOrder.includes('CPU') || runner !== r) throw err;
    // GPU 로 연 도구가 찾기에서 실패하면 CPU 로 다시 만들어 한 번 더
    const cpu = await create(r.vision, r.model, 'CPU');
    if (runner !== r) {
      // 만드는 사이 도구를 풀었다(화면이 닫힘) — 새로 만든 것도 푼다
      closeQuietly(cpu);
      return [];
    }
    closeQuietly(r.detector);
    r = { ...r, detector: cpu, delegate: 'CPU' };
    runner = r;
    // 바꾸는 사이(만들기에 시간이 걸린다) 시간이 넘었거나 화면이 닫혔으면 찾지 않는다 — CPU 도구는 다음 장에 쓴다
    if (shouldStop(canvas, null, r, signal)) return [];
    return runOrStop(r, canvas, openMs, signal);
  }
}

/** 마지막 찾기의 측정값(시험 · 보고용) */
export function detectStats(): DetectStats | null {
  return lastStats;
}

function cancelRelease(): void {
  if (releaseTimer !== undefined) clearTimeout(releaseTimer);
  releaseTimer = undefined;
}

/** 찾기 도구를 지금 푼다(WASM 메모리 · GPU 자원). 여는 중이면 다 연 뒤, 그 사이 다시 쓰이지 않았을 때 푼다. */
export function releaseDetector(): void {
  cancelRelease();
  const at = ++releaseSeq;
  const r = runner;
  runner = null;
  if (r) {
    closeQuietly(r.detector);
    return;
  }
  void opening?.then(
    (opened) => {
      if (useSeq <= at && runner === opened) {
        runner = null;
        closeQuietly(opened.detector);
      }
    },
    () => {},
  );
}

/** 가리기 화면이 닫힐 때(tool.ts). RELEASE_IDLE_MS 안에 다음 장의 찾기가 시작되지 않으면 푼다. */
export function releaseSoon(): void {
  cancelRelease();
  releaseTimer = setTimeout(() => {
    releaseTimer = undefined;
    releaseDetector();
  }, RELEASE_IDLE_MS);
}
