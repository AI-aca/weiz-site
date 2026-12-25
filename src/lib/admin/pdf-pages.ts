/**
 * PDF 를 AI 에 보내기 전에 이 기기에서 쪽을 그림으로 그려 얼굴 찾기(가리기 창과 같은 도구 — ./editor/mask/detect.ts)로 본다(PR 391 재작업 (다)).
 * 쓰는 곳: 자료로 만들기의 PDF 읽기([자료 읽기] · 사진 글의 [AI 로 PDF 읽고 넘기기]) · 글 만들기의 [문서 올리기(PDF)]. 규칙 · 글은 ./pdf-send.ts.
 *
 * - 관리자 화면에서 PDF 를 보내려 할 때만 늦게 받는다(import()). 그림 · 쪽은 어디에도 보내지 않는다.
 * - 그림이 한 장도 없는 쪽(글자 · 선뿐)은 사진이 있을 수 없어 그리지 않고 "얼굴 없음"으로 둔다 — 글만 있는 긴 PDF 가 느려지지 않게.
 * - 못 본 것은 못 봤다고 돌려준다: 상한(쪽 수 · 시간) 뒤, 열지 못한 그림(JPEG 2000 · JBIG2 — 해독 부품을 두지 않음), 애매함, 얼굴 찾기를 쓸 수 없음.
 */
import { MF_LIMITS } from './make-from-read';
import { openPdf, type PdfPage } from './pdf-images';
import { PDF_SEND_TEXT, pageFaces, pdfOfPictures, planPdf, type PagePicture, type PdfAnswer, type PdfFaceCheck } from './pdf-send';

export const PDF_FACE_LIMITS = {
  /** 그려서 볼 쪽 수(그림이 있는 쪽만 센다) */
  draw: 40,
  /** 모두 보는 시간 */
  waitMs: 90_000,
  /** 한 쪽의 얼굴 찾기(첫 쪽은 도구 받기 포함) */
  pageMs: 20_000,
  /** 그리는 긴 변(px — 사진 한 장을 볼 때와 같다) */
  edge: 1600,
} as const;

export interface LookOptions {
  /** n 쪽을 보는 중 */
  progress?(n: number, of: number): void;
  /** true 면 멈춘다(화면을 떠났다) */
  stopped?(): boolean;
}

async function drawPage(page: PdfPage, edge: number): Promise<HTMLCanvasElement> {
  const one = page.getViewport({ scale: 1 });
  const viewport = page.getViewport({ scale: edge / Math.max(one.width, one.height) });
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(viewport.width));
  canvas.height = Math.max(1, Math.round(viewport.height));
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

/** 이 쪽에 그림이 있는가 · 이 기기에서 열지 못한 그림이 있는가 */
async function picturesOf(page: PdfPage, OPS: Record<string, number>): Promise<{ any: boolean; broken: boolean }> {
  const ops = await page.getOperatorList();
  // 무늬 칠(setFillColorN)에도 그림이 들어갈 수 있다
  const kinds = new Set(Object.entries(OPS).flatMap(([k, v]) => (/image/i.test(k) || k === 'setFillColorN' || k === 'setStrokeColorN' ? [v] : [])));
  let any = false;
  let broken = false;
  for (let k = 0; k < ops.fnArray.length; k++) {
    if (!kinds.has(ops.fnArray[k])) continue;
    any = true;
    const name = ops.argsArray[k]?.[0];
    if (typeof name !== 'string' || (ops.fnArray[k] !== OPS.paintImageXObject && ops.fnArray[k] !== OPS.paintImageXObjectRepeat)) continue;
    const got = await within(new Promise((resolve) => (name.startsWith('g_') ? page.commonObjs : page.objs).get(name, resolve)), 5000).catch(() => null);
    if (!got) broken = true;
  }
  return { any, broken };
}

/** 던지지 않는다. 열지 못하면 pages 0 */
export async function lookForFaces(bytes: Uint8Array, o: LookOptions = {}): Promise<PdfFaceCheck> {
  const out: PdfFaceCheck = { pages: 0, faces: [], unseen: [] };
  let close: (() => void) | null = null;
  const until = Date.now() + PDF_FACE_LIMITS.waitMs;
  let drawn = 0;
  let tool = true;
  try {
    const opened = await within(openPdf(bytes), PDF_FACE_LIMITS.pageMs);
    const { doc } = opened;
    close = opened.close;
    out.pages = doc.numPages;
    for (let n = 1; n <= doc.numPages; n++) {
      if (o.stopped?.()) {
        out.unseen.push({ page: n, why: 'late' });
        continue;
      }
      o.progress?.(n, doc.numPages);
      if (Date.now() > until) {
        out.unseen.push({ page: n, why: 'late' });
        continue;
      }
      try {
        const page = await within(doc.getPage(n), PDF_FACE_LIMITS.pageMs);
        const pics = await within(picturesOf(page, opened.OPS), PDF_FACE_LIMITS.pageMs);
        if (pics.any && drawn >= PDF_FACE_LIMITS.draw) out.unseen.push({ page: n, why: 'late' });
        else if (pics.any && !tool) out.unseen.push({ page: n, why: 'tool' });
        else if (pics.any) {
          drawn++;
          const canvas = await within(drawPage(page, PDF_FACE_LIMITS.edge), PDF_FACE_LIMITS.pageMs);
          const v = await look(canvas);
          canvas.width = canvas.height = 0;
          if (v === 'face') out.faces.push(n);
          else if (v === null) {
            // 한 번 열리지 않았으면 나머지 쪽도 기다리지 않는다
            tool = false;
            out.unseen.push({ page: n, why: 'tool' });
          } else if (v === 'unsure') out.unseen.push({ page: n, why: 'small' });
          else if (pics.broken) out.unseen.push({ page: n, why: 'image' });
        }
        page.cleanup();
      } catch {
        out.unseen.push({ page: n, why: 'image' });
      }
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  } catch {
    // 열지 못한 PDF(암호 · 손상 · 부품 받기 실패): pages 0
  } finally {
    close?.();
    void import('./editor/mask/detect').then((m) => m.releaseSoon()).catch(() => {});
  }
  return out;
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
  | { kind: 'ask'; check: PdfFaceCheck; canDrop: boolean }
  | { kind: 'none'; message: string };

/** 같은 파일을 다시 읽을 때(이름 물음에 답한 뒤 등) 또 보지 않는다. 다 보지 못한 결과는 답할 때까지만 쓰인다 */
const seen = new WeakMap<Blob, PdfFaceCheck>();

/** 보내기 직전에 부른다: 얼굴을 보고, 보낼 파일을 만들거나 물을 것을 돌려준다. 던지지 않는다 */
export async function readyPdf(file: Blob, o: LookOptions & { answer?: PdfAnswer; packing?(): void } = {}): Promise<PdfReady> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const before = seen.get(file);
  // 답을 받으러 멈췄던 결과는 그대로, 얼굴 찾기를 못 열었던 결과는 답이 없으면 다시 본다
  const check = before && (o.answer || !before.unseen.length) ? before : await lookForFaces(bytes, o);
  if (!o.stopped?.()) seen.set(file, check);
  const plan = planPdf(check, o.answer);
  if (plan.kind === 'all') return { kind: 'send', blob: file, note: '' };
  if (plan.kind === 'ask') return { kind: 'ask', check, canDrop: plan.canDrop };
  if (plan.kind === 'none') return { kind: 'none', message: PDF_SEND_TEXT.none };
  o.packing?.();
  try {
    const packed = await repack(bytes, plan.keep);
    if (!packed) return { kind: 'none', message: PDF_SEND_TEXT.tooBig };
    return { kind: 'send', blob: new Blob([packed as BlobPart], { type: 'application/pdf' }), note: PDF_SEND_TEXT.left(check, o.answer) };
  } catch {
    return { kind: 'none', message: PDF_SEND_TEXT.packFail };
  }
}
