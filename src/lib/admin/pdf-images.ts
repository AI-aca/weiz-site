/**
 * PDF 속 그림 꺼내기(자료로 만들기 — 원장님 요구 2026-12-22 "<개떡같이 올려도 찰떡같이>", 지난 조사 upload-gaps A6).
 *
 * PDF 안에 박힌 그림(사진 · 캡처)을 이 기기에서 꺼내 글 만들기 사진 칸의 "사진 후보"로 보인다(워드 · 한글 속 그림과 같은 길 — doc-images.ts).
 * 서버에 올리지 않는다. 사람이 고른 그림만 사진 칸의 얼굴 가리기 화면을 거쳐 올라가고, 갈래를 모르는 그림은 가리기 창에서 "글로 옮기겠습니까"를 묻는다.
 * PDF 는 지금처럼 통째로 AI 가 읽으므로(글자 · 그림 모두) 꺼낸 그림을 AI 에 다시 보내지 않는다(screens/make-from-input.ts read).
 *
 * 부품: pdf.js(Mozilla, Apache-2.0)를 우리 사이트에 같이 둔 파일(public/admin/vendor/pdfjs/6.5.438/ — 출처 · 무결성은 그 README)로,
 * PDF 를 고를 때만 처음 받는다(관리자 첫 화면 · 방문자 화면은 받지 않는다). 받는 양 pdf.min.mjs 474KB(gzip 136KB) + 일꾼 1.27MB(gzip 378KB).
 * 그림 꺼내기 · 글자 뽑기는 쪽을 그리지 않고 연산자 목록의 그림 그리기(paintImageXObject)만 따라가 그림 객체를 받는다. 쪽을 그리는 것은 AI 에 보내기 전 쪽 보여 주기(./pdf-pages.ts)뿐이다.
 * JPEG 2000 · JBIG2 그림(해독 wasm 을 두지 않음)과 아주 작은 그림(기호 · 선)은 빼고 센다.
 */
import { DOC_IMAGE_LIMITS, pickImages, sniffImage, type DocImagesResult } from './doc-images';
import { PDF_TEXT_LIMITS, charsOf, pdfTextFrom, type PageDrawn, type PdfPiece, type PdfText } from './pdf-text';

export const PDF_VENDOR_DIR = '/admin/vendor/pdfjs/6.5.438/';

export const PDF_IMAGE_LIMITS = {
  /** 이 쪽 수까지만 본다(뒤쪽은 세지 않음) */
  pages: 40,
  /** 짧은 변이 이보다 작으면 기호 · 선 · 아이콘으로 보고 뺀다(px) */
  minShort: 160,
  /** 꺼낸 그림의 긴 변 상한(px — 더 크면 줄여 담는다. 올릴 때 사진 칸이 다시 줄인다) */
  maxEdge: 3000,
  /** 꺼내기 전체 기다림(넘으면 그때까지 꺼낸 것만) */
  waitMs: 30_000,
  /** 화소를 옮기는 한 덩이(이만큼 옮기고 화면 줄에 한 번 양보 — 큰 그림에서 화면이 멈추지 않게, 채점 #319 −1) */
  chunkPx: 400_000,
} as const;

/** 화면 줄에 한 번 양보(누르기 · 그리기가 끼어들 틈) */
const yieldToScreen = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

interface PdfImageObj {
  width: number;
  height: number;
  bitmap?: ImageBitmap;
  data?: Uint8ClampedArray | Uint8Array;
  /** 1 흑백 1비트 · 2 RGB · 3 RGBA(pdf.js ImageKind) */
  kind?: number;
}
interface PdfObjs {
  get(id: string, callback: (v: unknown) => void): void;
}
export interface PdfPage {
  getViewport(o: { scale: number; offsetX?: number; offsetY?: number }): { width: number; height: number; transform: number[] };
  render(o: { canvas: HTMLCanvasElement; canvasContext: CanvasRenderingContext2D; viewport: { width: number; height: number } }): { promise: Promise<void> };
  getOperatorList(): Promise<{ fnArray: number[]; argsArray: unknown[][] }>;
  getTextContent(): Promise<{ items: (PdfPiece | { type: string })[] }>;
  objs: PdfObjs;
  commonObjs: PdfObjs;
  cleanup(): void;
}
export interface PdfDoc {
  numPages: number;
  getPage(n: number): Promise<PdfPage>;
}
interface PdfJs {
  GlobalWorkerOptions: { workerSrc: string };
  OPS: Record<string, number>;
  getDocument(o: Record<string, unknown>): { promise: Promise<PdfDoc>; destroy(): Promise<void> };
}

let lib: Promise<PdfJs> | null = null;
function loadPdfJs(): Promise<PdfJs> {
  if (!lib) {
    lib = (import(/* @vite-ignore */ `${PDF_VENDOR_DIR}pdf.min.mjs`) as Promise<PdfJs>).then((m) => {
      m.GlobalWorkerOptions.workerSrc = `${PDF_VENDOR_DIR}pdf.worker.min.mjs`;
      return m;
    });
    // 받기 실패(끊김 등)는 기억하지 않는다 — 다음 PDF 때 다시 받는다
    lib.catch(() => {
      lib = null;
    });
  }
  return lib;
}

/** pdf.js 를 여는 값(그림 · 글자 같음): 문자열을 코드로 실행하지 않고, 글꼴을 화면에 붙이지 않는다 */
const openWith = (input: Uint8Array) => ({ data: input.slice(), isEvalSupported: false, disableFontFace: true, useSystemFonts: false, stopAtErrors: false });

/** PDF 를 연다(쪽 그리기 — ./pdf-pages.ts). 못 열면 던진다 */
export async function openPdf(input: Uint8Array): Promise<{ doc: PdfDoc; OPS: Record<string, number>; close(): void }> {
  const pdfjs = await loadPdfJs();
  const task = pdfjs.getDocument(openWith(input));
  // 닫기는 여는 일(task) 쪽에 있다 — 문서(doc)에는 없다
  const close = (): void => void task.destroy().catch(() => {});
  try {
    return { doc: await task.promise, OPS: pdfjs.OPS, close };
  } catch (e) {
    close();
    throw e;
  }
}

/**
 * PDF 글자를 이 기기에서 뽑는다(글로 잇는 규칙은 ./pdf-text.ts). 던지지 않는다 — 암호면 locked, 열지 못하거나 늦으면 failed.
 * 늦으면 그때까지 읽은 쪽을 버린다(앞부분만 넣고 다 읽은 것처럼 보이지 않게).
 */
export async function readPdfText(input: Uint8Array): Promise<PdfText> {
  const none = (state: PdfText['state']): PdfText => ({ state, text: '', pages: 0, blank: [], thin: [], left: 0 });
  let task: { destroy(): Promise<void> } | null = null;
  let stop = false;
  const work = (async (): Promise<PdfText> => {
    const pdfjs = await loadPdfJs();
    const t = pdfjs.getDocument(openWith(input));
    task = t;
    const doc = await t.promise;
    const pages: PdfPiece[][] = [];
    const drawn: PageDrawn[] = [];
    const image = new Set(Object.entries(pdfjs.OPS).flatMap(([k, v]) => (/image/i.test(k) ? [v] : [])));
    const paint = new Set(['constructPath', 'shadingFill', 'fill', 'stroke', 'showText', 'paintFormXObjectBegin'].map((k) => pdfjs.OPS[k]));
    for (let n = 1; n <= Math.min(doc.numPages, PDF_TEXT_LIMITS.pages) && !stop; n++) {
      const page = await doc.getPage(n);
      const { items } = await page.getTextContent();
      const pieces = items.filter((i): i is PdfPiece => 'str' in i);
      pages.push(pieces);
      // 글자가 없거나 아주 적은 쪽만: 그림 쪽(스캔)인지, 정말 빈 쪽인지 본다
      const few = charsOf(pieces) < PDF_TEXT_LIMITS.thinChars;
      const fns = few ? (await page.getOperatorList()).fnArray : [];
      drawn.push(!few ? 'none' : fns.some((f) => image.has(f)) ? 'image' : fns.some((f) => paint.has(f)) ? 'lines' : 'none');
      page.cleanup();
      await yieldToScreen();
    }
    return pdfTextFrom(pages, doc.numPages, drawn);
  })().catch((e: unknown) => none((e as { name?: string } | null)?.name === 'PasswordException' ? 'locked' : 'failed'));
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<PdfText>((resolve) => {
    timer = setTimeout(() => resolve(none('failed')), PDF_TEXT_LIMITS.waitMs);
  });
  const out = await Promise.race([work, late]);
  clearTimeout(timer);
  stop = true;
  void (task as { destroy(): Promise<void> } | null)?.destroy().catch(() => {});
  return out;
}

const objOf = (page: PdfPage, name: string): Promise<PdfImageObj | null> =>
  new Promise((resolve) => {
    try {
      (name.startsWith('g_') ? page.commonObjs : page.objs).get(name, (v) => resolve(v && typeof v === 'object' ? (v as PdfImageObj) : null));
    } catch {
      resolve(null);
    }
  });

/** pdf.js 그림 객체 → JPEG 바이트(투명은 흰 바탕). 못 그리면 null */
async function toJpeg(img: PdfImageObj): Promise<Uint8Array | null> {
  const scale = Math.min(1, PDF_IMAGE_LIMITS.maxEdge / Math.max(img.width, img.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(img.width * scale));
  canvas.height = Math.max(1, Math.round(img.height * scale));
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  if (img.bitmap) ctx.drawImage(img.bitmap, 0, 0, canvas.width, canvas.height);
  else if (img.data && (img.kind === 2 || img.kind === 3)) {
    // 줄 덩이마다 옮겨 그리고 양보한다(한 번에 옮기면 큰 그림에서 화면이 멈춤)
    const data = img.data;
    const step = img.kind === 3 ? 4 : 3;
    const src = document.createElement('canvas');
    src.width = img.width;
    src.height = img.height;
    const sctx = src.getContext('2d');
    if (!sctx) return null;
    const rows = Math.max(1, Math.floor(PDF_IMAGE_LIMITS.chunkPx / img.width));
    for (let y = 0; y < img.height; y += rows) {
      const h = Math.min(rows, img.height - y);
      const rgba = new Uint8ClampedArray(img.width * h * 4);
      for (let i = y * img.width * step, j = 0; j < rgba.length; i += step, j += 4) {
        rgba[j] = data[i];
        rgba[j + 1] = data[i + 1];
        rgba[j + 2] = data[i + 2];
        rgba[j + 3] = step === 4 ? data[i + 3] : 255;
      }
      sctx.putImageData(new ImageData(rgba, img.width, h), 0, y);
      if (y + rows < img.height) await yieldToScreen();
    }
    ctx.drawImage(src, 0, 0, canvas.width, canvas.height);
    src.width = src.height = 0;
  } else return null;
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.9));
  canvas.width = canvas.height = 0;
  return blob ? new Uint8Array(await blob.arrayBuffer()) : null;
}

/**
 * PDF 속 그림 꺼내기. 읽지 못하면(손상 · 암호 · 부품 받기 실패) 빈 결과 — PDF 는 그대로 AI 가 읽는다.
 * 결과 모양은 워드 · 한글 속 그림과 같다(doc-images.ts pickImages — 장 수 · 크기 상한, skipped 세기).
 */
export async function extractPdfImages(input: Uint8Array): Promise<DocImagesResult> {
  const found: { name: string; bytes: Uint8Array | null }[] = [];
  const extra = { tiny: 0, format: 0, many: 0, big: 0 };
  let task: { destroy(): Promise<void> } | null = null;
  let stop = false;
  let seenPages = 0;
  let pagesLeft = 0;
  const work = (async () => {
    const pdfjs = await loadPdfJs();
    const t = pdfjs.getDocument(openWith(input));
    task = t;
    const doc = await t.promise;
    const seen = new Set<string>();
    const pages = Math.min(doc.numPages, PDF_IMAGE_LIMITS.pages);
    // 후보 상한을 채우면 그 쪽까지만 세고 뒤쪽은 훑지 않는다(채점 #319 권고 — 큰 PDF 에서 끝까지 훑지 않음)
    for (let n = 1; n <= pages && !stop && found.length < DOC_IMAGE_LIMITS.count; n++) {
      const page = await doc.getPage(n);
      const ops = await page.getOperatorList();
      seenPages = n;
      for (let k = 0; k < ops.fnArray.length && !stop; k++) {
        if (ops.fnArray[k] !== pdfjs.OPS.paintImageXObject) continue;
        const name = String(ops.argsArray[k]?.[0] ?? '');
        if (!name || seen.has(name)) continue;
        seen.add(name);
        // 상한을 넘는 그림은 꺼내지 않고 센다(이 쪽 안에서만)
        if (found.length >= DOC_IMAGE_LIMITS.count) {
          extra.many++;
          continue;
        }
        const img = await objOf(page, name);
        if (!img || !img.width || !img.height) {
          extra.format++;
          continue;
        }
        if (Math.min(img.width, img.height) < PDF_IMAGE_LIMITS.minShort) {
          extra.tiny++;
          continue;
        }
        const bytes = await toJpeg(img);
        // 후보 상한(12)은 거른 뒤 그림으로 센다(채점 #320 −1): pickImages 가 뺄 그림(바꾼 JPEG 가 2KB 미만인 단색 · 10MB 초과)은
        // 여기서 바로 세어 두고 found 에 넣지 않는다 — 단색 그림 12장이 상한을 채워 뒤쪽 사진을 놓치지 않게
        if (!bytes || !sniffImage(bytes)) extra.format++;
        else if (bytes.byteLength < DOC_IMAGE_LIMITS.minBytes) extra.tiny++;
        else if (bytes.byteLength > DOC_IMAGE_LIMITS.maxBytes) extra.big++;
        else found.push({ name: `p${n}-${found.length + 1}.jpg`, bytes });
        // 그림 하나 바꿀 때마다 화면 줄에 양보
        await yieldToScreen();
      }
      page.cleanup();
    }
    if (found.length >= DOC_IMAGE_LIMITS.count) pagesLeft = Math.max(0, doc.numPages - seenPages);
  })();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      work,
      new Promise<void>((resolve) => {
        timer = setTimeout(() => {
          stop = true;
          resolve();
        }, PDF_IMAGE_LIMITS.waitMs);
      }),
    ]);
  } catch {
    // 열지 못한 PDF · 부품 받기 실패: 그때까지 꺼낸 것만(대개 없음)
  } finally {
    clearTimeout(timer);
    stop = true;
    work.catch(() => {});
    void (task as { destroy(): Promise<void> } | null)?.destroy().catch(() => {});
  }
  const r = pickImages(found);
  return {
    images: r.images,
    skipped: { format: r.skipped.format + extra.format, big: r.skipped.big + extra.big, many: r.skipped.many + extra.many, tiny: r.skipped.tiny + extra.tiny },
    ...(pagesLeft ? { pagesLeft } : {}),
  };
}
