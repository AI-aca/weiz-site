/**
 * PDF 를 AI 에 보내기 전에 이 기기에서 그림이 든 쪽을 찾아 그린다 — 사람이 보고 고르게(PR 391 재작업 (다)). 규칙 · 글은 ./pdf-send.ts, 고르는 화면은 ./pdf-pick.ts.
 * 쓰는 곳: 자료로 만들기의 PDF 읽기([자료 읽기] · 사진 글의 [AI 로 PDF 읽고 넘기기]) · 글 만들기의 [문서 올리기(PDF)].
 *
 * - 관리자 화면에서 PDF 를 보내려 할 때만 늦게 받는다(import()). 그림 · 쪽은 어디에도 보내지 않는다.
 * - 그림이 든 쪽인지는 PDF 의 그리기 명령에 그림이 있는지로 정한다(얼굴 찾기와 상관없음). 알아내지 못한 쪽은 든 것으로 친다.
 * - 얼굴 찾기(가리기 창과 같은 도구 — ./editor/mask/detect.ts)는 돕는 구실만: 쪽 전체에 더해, 쪽에 작게 놓인 사진은 그 자리만 크게 그려 다시 본다.
 *   찾은 쪽은 처음부터 빼 두고, 못 찾아도 사람이 고르기 전에는 나가지 않는다.
 */
import { markSeen } from './ai-gate';
import { MF_LIMITS } from './make-from-read';
import { openPdf, type PdfPage } from './pdf-images';
import { PDF_PICK_LIMITS, PDF_SEND_TEXT, pageFaces, pdfOfPictures, planPdf, type PagePicture, type PdfCheck, type PdfPick } from './pdf-send';

export const PDF_FACE_LIMITS = {
  /** 그림이 든 쪽을 찾고 그리는 시간(넘으면 남은 쪽은 보이지 않고 뺀다) */
  waitMs: 90_000,
  /** 그 가운데 얼굴 찾기에 쓰는 시간(넘으면 찾지 않고 사람이 본다) */
  faceMs: 60_000,
  /** 한 쪽의 한 걸음(첫 쪽은 도구 받기 포함) */
  pageMs: 20_000,
  /** 쪽을 그리는 긴 변(px) */
  edge: 1600,
  /** 작은 그림의 긴 변(px) */
  thumb: 420,
  /** 작게 놓인 사진: 쪽마다 볼 장 수 · 크게 그리는 긴 변(px) · 이보다 짧으면(pt, 약 1cm) 기호로 보고 보지 않음 */
  crops: 12,
  cropEdge: 1200,
  cropMin: 28,
} as const;

export interface LookOptions {
  /** n 쪽을 보는 중 */
  progress?(n: number, of: number): void;
  /** true 면 멈춘다(화면을 떠났다) */
  stopped?(): boolean;
}

/** 고르는 화면에 보일 쪽 그림 */
export interface PageShot {
  thumb: Blob;
  big: Blob;
  /** 그 쪽에 작게 놓인 사진을 크게 그린 것 */
  crops: Blob[];
  /** 장수 한도로 따로 그리지 않은 사진 수 */
  more: number;
}
export interface PdfLook {
  check: PdfCheck;
  shots: Map<number, PageShot>;
  /** 지금까지 고른 것(화면이 다시 그려져도 남는다) */
  picks: Map<number, 'keep' | 'drop'>;
  /** 사람이 고를 때마다 부른다(그림 — ./picture-look.ts 가 마지막 답을 적어 둔다. PDF 쪽은 이 look 이 그대로 남는다) */
  onPick?: (n: number, v: 'keep' | 'drop') => void;
  /** 나눠 보일 때 보고 있는 묶음 */
  batch: number;
}

/** 쪽(또는 쪽의 한 자리 — 쪽 크기를 1 로 본 상자)을 그린다 */
async function drawPage(page: PdfPage, edge: number, at: Spot = { x: 0, y: 0, w: 1, h: 1 }): Promise<HTMLCanvasElement> {
  const one = page.getViewport({ scale: 1 });
  const scale = edge / Math.max(one.width * at.w, one.height * at.h);
  const viewport = page.getViewport({ scale, offsetX: -at.x * one.width * scale, offsetY: -at.y * one.height * scale });
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(one.width * at.w * scale));
  canvas.height = Math.max(1, Math.round(one.height * at.h * scale));
  const context = canvas.getContext('2d');
  if (!context) throw new Error('canvas');
  await page.render({ canvas, canvasContext: context, viewport }).promise;
  return canvas;
}

const within = <T>(work: Promise<T>, ms: number): Promise<T> => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([work, new Promise<never>((_, reject) => (timer = setTimeout(() => reject(new Error('timeout')), ms)))]).finally(() => clearTimeout(timer));
};

/** 얼굴 찾기를 쓸 수 없거나 끝까지 돌지 못했으면 null */
async function look(canvas: HTMLCanvasElement): Promise<ReturnType<typeof pageFaces> | null> {
  const stop = new AbortController();
  try {
    const { detectFaces, detectStats } = await within(import('./editor/mask/detect'), PDF_FACE_LIMITS.pageMs);
    const boxes = await within(detectFaces(canvas, stop.signal), PDF_FACE_LIMITS.pageMs);
    // 찾기는 도중에 멈춰도 빈 결과를 준다(가리기 창이 도구를 푼 때 등) — 끝까지 돈 결과만 "얼굴 없음"으로 믿는다
    return detectStats()?.mergedBoxes === boxes ? pageFaces(boxes) : null;
  } catch {
    stop.abort();
    return null;
  }
}

/** 쪽 크기를 1 로 본 상자(왼쪽 위가 0,0) */
interface Spot {
  x: number;
  y: number;
  w: number;
  h: number;
}
type Matrix = [number, number, number, number, number, number];
const times = (m: Matrix, n: ArrayLike<number>): Matrix => [
  m[0] * n[0] + m[2] * n[1],
  m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3],
  m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4],
  m[1] * n[4] + m[3] * n[5] + m[5],
];

/** 이 쪽에 그림이 있는가 · 이 기기에서 열지 못한 그림이 있는가 · 쪽에 작게 놓인 사진 자리(큰 것부터) */
async function picturesOf(page: PdfPage, OPS: Record<string, number>): Promise<{ any: boolean; broken: boolean; small: Spot[]; more: number }> {
  const ops = await page.getOperatorList();
  // 무늬 칠(setFillColorN)에도 그림이 들어갈 수 있다
  const kinds = new Set(Object.entries(OPS).flatMap(([k, v]) => (/image/i.test(k) || k === 'setFillColorN' || k === 'setStrokeColorN' ? [v] : [])));
  const one = page.getViewport({ scale: 1 });
  let any = false;
  let broken = false;
  const small: Spot[] = [];
  const stack: Matrix[] = [];
  let m = [...one.transform] as Matrix;
  for (let k = 0; k < ops.fnArray.length; k++) {
    const fn = ops.fnArray[k];
    const args = ops.argsArray[k];
    if (fn === OPS.save) stack.push(m);
    else if (fn === OPS.restore || fn === OPS.paintFormXObjectEnd) m = stack.pop() ?? m;
    else if (fn === OPS.transform) m = times(m, args as number[]);
    else if (fn === OPS.paintFormXObjectBegin) {
      stack.push(m);
      if (args?.[0]) m = times(m, args[0] as ArrayLike<number>);
    }
    if (!kinds.has(fn)) continue;
    any = true;
    // 그림은 늘 1×1 칸에 그려진다 → 네 모서리가 놓인 자리
    const xs = [m[4], m[4] + m[0], m[4] + m[2], m[4] + m[0] + m[2]];
    const ys = [m[5], m[5] + m[1], m[5] + m[3], m[5] + m[1] + m[3]];
    const [x0, x1] = [Math.max(0, Math.min(...xs)), Math.min(one.width, Math.max(...xs))];
    const [y0, y1] = [Math.max(0, Math.min(...ys)), Math.min(one.height, Math.max(...ys))];
    const spot = { x: x0 / one.width, y: y0 / one.height, w: (x1 - x0) / one.width, h: (y1 - y0) / one.height };
    const near = (b: Spot) => Math.abs(b.x - spot.x) + Math.abs(b.y - spot.y) + Math.abs(b.w - spot.w) + Math.abs(b.h - spot.h) < 0.02;
    if (Math.min(x1 - x0, y1 - y0) >= PDF_FACE_LIMITS.cropMin && spot.w * spot.h < 0.5 && !small.some(near)) small.push(spot);
    const name = args?.[0];
    if (typeof name !== 'string' || (fn !== OPS.paintImageXObject && fn !== OPS.paintImageXObjectRepeat)) continue;
    const got = await within(new Promise((resolve) => (name.startsWith('g_') ? page.commonObjs : page.objs).get(name, resolve)), 5000).catch(() => null);
    if (!got) broken = true;
  }
  return { any, broken, small: small.sort((a, b) => b.w * b.h - a.w * a.h).slice(0, PDF_FACE_LIMITS.crops), more: Math.max(0, small.length - PDF_FACE_LIMITS.crops) };
}

function shrink(from: HTMLCanvasElement, edge: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  const scale = Math.min(1, edge / Math.max(from.width, from.height));
  canvas.width = Math.max(1, Math.round(from.width * scale));
  canvas.height = Math.max(1, Math.round(from.height * scale));
  canvas.getContext('2d')?.drawImage(from, 0, 0, canvas.width, canvas.height);
  return canvas;
}

/** 그림이 든 쪽을 찾아 그리고 얼굴을 찾는다. 던지지 않는다. 열지 못하면 pages 0 */
export async function lookAtPdf(bytes: Uint8Array, o: LookOptions = {}): Promise<PdfLook> {
  const check: PdfCheck = { pages: 0, pics: [], faces: [], hidden: [], unsure: [], noTool: false };
  const out: PdfLook = { check, shots: new Map(), picks: new Map(), batch: 0 };
  let close: (() => void) | null = null;
  const start = Date.now();
  const hide = (page: number, why: PdfCheck['hidden'][number]['why']) => check.hidden.push({ page, why });
  try {
    const opened = await within(openPdf(bytes), PDF_FACE_LIMITS.pageMs);
    const { doc } = opened;
    close = opened.close;
    check.pages = doc.numPages;
    for (let n = 1; n <= doc.numPages; n++) {
      if (o.stopped?.() || Date.now() - start > PDF_FACE_LIMITS.waitMs) {
        check.pics.push(n);
        hide(n, 'late');
        continue;
      }
      o.progress?.(n, doc.numPages);
      let known = false;
      try {
        const page = await within(doc.getPage(n), PDF_FACE_LIMITS.pageMs);
        const pics = await within(picturesOf(page, opened.OPS), PDF_FACE_LIMITS.pageMs);
        if (pics.any) {
          known = true;
          check.pics.push(n);
          if (check.pics.length > PDF_PICK_LIMITS.pages) hide(n, 'many');
          else await show(n, page, pics);
        } else known = true;
        page.cleanup();
      } catch {
        // 그림이 있는지 알아내지 못했거나 그리지 못한 쪽: 보여 줄 수 없으니 뺀다
        if (!known) check.pics.push(n);
        out.shots.delete(n);
        check.faces = check.faces.filter((p) => p !== n);
        check.unsure = check.unsure.filter((p) => p !== n);
        hide(n, 'image');
      }
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  } catch {
    // 열지 못한 PDF(암호 · 손상 · 부품 받기 실패): pages 0
    check.pages = 0;
  } finally {
    close?.();
    void import('./editor/mask/detect').then((m) => m.releaseSoon()).catch(() => {});
  }
  return out;

  async function show(n: number, page: PdfPage, pics: { broken: boolean; small: Spot[]; more: number }): Promise<void> {
    const found: (ReturnType<typeof pageFaces> | null)[] = [];
    const face = async (canvas: HTMLCanvasElement): Promise<void> => {
      if (check.noTool || found.includes('face') || Date.now() - start > PDF_FACE_LIMITS.faceMs) return;
      const v = await look(canvas);
      // 한 번 열리지 않았으면 나머지는 기다리지 않는다
      if (v === null) check.noTool = true;
      found.push(v);
    };
    const blob = async (canvas: HTMLCanvasElement, quality: number): Promise<Blob> => {
      const b = await jpegOf(canvas, quality);
      if (!b) throw new Error('jpeg');
      return b;
    };
    const canvas = await within(drawPage(page, PDF_FACE_LIMITS.edge), PDF_FACE_LIMITS.pageMs);
    const thumb = shrink(canvas, PDF_FACE_LIMITS.thumb);
    const shot: PageShot = { thumb: await blob(thumb, 0.8), big: await blob(canvas, 0.85), crops: [], more: pics.more };
    await face(canvas);
    canvas.width = canvas.height = thumb.width = thumb.height = 0;
    for (const spot of pics.small) {
      const crop = await within(drawPage(page, PDF_FACE_LIMITS.cropEdge, spot), PDF_FACE_LIMITS.pageMs);
      await face(crop);
      shot.crops.push(await blob(crop, 0.8));
      crop.width = crop.height = 0;
    }
    out.shots.set(n, shot);
    if (found.includes('face')) check.faces.push(n);
    else if (pics.broken) hide(n, 'image');
    else if (found.includes('unsure')) check.unsure.push(n);
  }
}

const jpegOf = (canvas: HTMLCanvasElement, quality: number): Promise<Blob | null> => new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));

/** 남길 쪽만 그림으로 그려 새 PDF 로(원본 바이트는 옮기지 않는다). 상한을 넘으면 더 작게 한 번, 그래도 넘으면 null. 그리지 못하면 던진다 */
async function repack(bytes: Uint8Array, keep: readonly number[]): Promise<Uint8Array | null> {
  const { doc, close } = await openPdf(bytes);
  try {
    for (const [edge, quality] of [[2000, 0.82], [1400, 0.7]] as const) {
      const pages: PagePicture[] = [];
      for (const n of keep) {
        const page = await doc.getPage(n);
        const one = page.getViewport({ scale: 1 });
        const canvas = await drawPage(page, edge);
        const blob = await jpegOf(canvas, quality);
        if (!blob) throw new Error('jpeg');
        pages.push({ jpeg: new Uint8Array(await blob.arrayBuffer()), width: canvas.width, height: canvas.height, w: one.width, h: one.height });
        canvas.width = canvas.height = 0;
        page.cleanup();
      }
      const out = pdfOfPictures(pages);
      if (out.length <= MF_LIMITS.filesBytes) return out;
    }
    return null;
  } finally {
    close();
  }
}

export type PdfReady =
  /** 보낼 파일(그대로이거나 다시 묶은 것) · 뺀 쪽을 말하는 글('' = 뺀 쪽 없음) */
  | { kind: 'send'; blob: Blob; note: string }
  /** 그림이 든 쪽이 있다: 사람이 쪽마다 고를 때까지 보내지 않는다 */
  | { kind: 'ask'; look: PdfLook }
  | { kind: 'none'; message: string };

/** 같은 파일을 다시 읽을 때(이름 물음에 답한 뒤 등) 또 그리지 않는다. 고른 것도 여기 남지만, 보내려면 늘 [확인하고 보내기](answer)가 있어야 한다 */
const seen = new WeakMap<Blob, PdfLook>();

/** 보내기 직전에 부른다: 그림이 든 쪽을 보이고 고르게 하거나, 보낼 파일을 만든다. answer 없이는 그림이 든 쪽을 싣지 않는다. 던지지 않는다 */
export async function readyPdf(file: Blob, o: LookOptions & { answer?: PdfPick; packing?(): void } = {}): Promise<PdfReady> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const look = seen.get(file) ?? (await lookAtPdf(bytes, o));
  // 열지 못한 것 · 떠나서 멈춘 것은 기억하지 않는다(다시 누르면 다시 본다)
  if (look.check.pages && !o.stopped?.()) seen.set(file, look);
  // [확인하고 보내기]를 누른 뒤 준비하는 사이에 [빼기]로 바꾼 쪽도 뺀다
  const late = (p: number): boolean => look.picks.get(p) === 'drop';
  const answer = o.answer && { keep: o.answer.keep.filter((p) => !late(p)), drop: [...o.answer.drop, ...o.answer.keep.filter(late)] };
  const plan = planPdf(look.check, answer);
  // 확인 표시(./ai-gate.ts): 그림이 든 쪽이 있으면 planPdf 가 답 없이는 여기까지 보내지 않는다
  const by = look.check.pics.length ? 'picked' : 'text';
  if (plan.kind === 'all') return { kind: 'send', blob: markSeen(file, by), note: '' };
  if (plan.kind === 'ask') return { kind: 'ask', look };
  if (plan.kind === 'none') return { kind: 'none', message: PDF_SEND_TEXT.none[plan.why] };
  o.packing?.();
  try {
    const packed = await repack(bytes, plan.keep);
    if (!packed) return { kind: 'none', message: PDF_SEND_TEXT.tooBig };
    return { kind: 'send', blob: markSeen(new Blob([packed as BlobPart], { type: 'application/pdf' }), by), note: PDF_SEND_TEXT.left(look.check, answer) };
  } catch {
    return { kind: 'none', message: PDF_SEND_TEXT.packFail };
  }
}
