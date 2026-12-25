/**
 * AI 에 보낼 그림(문서 속 그림 · 직접 올린 사진 · 글로 옮길 그림)을 보내기 전에 사람이 보고 고르게 준비한다(PR 391 문-2). PDF 쪽과 같은 고르기 화면(pdf-pick.ts)을 쓴다.
 * - 화면에 크게 보이는 그림이 곧 보내는 그림이다(줄인 뒤의 같은 파일 — 본 것과 다른 것이 나가지 않게).
 * - 얼굴 찾기는 돕는 구실만: 찾은 그림은 처음부터 빼 두고 다시 넣을 수 없다. 못 찾아도 사람이 넣기로 고르기 전에는 나가지 않는다.
 * - 확인 표시(ai-gate.ts markSeen)는 confirmPictures 에서만 붙인다.
 */
import { clearSeen, markSeen, type AiPicture } from './ai-gate';
import { faceVerdict, type FaceVerdict } from './doc-images';
import { MAX_EDGE, resizeImage } from './media';
import type { PageShot, PdfLook } from './pdf-pages';
import { choosable, type PdfPick } from './pdf-send';

export interface PictureItem {
  key: string;
  /** 화면에 보일 이름 */
  name: string;
  blob: Blob;
}
/** 고르는 화면에서는 그림 하나가 쪽 하나(1번부터) */
export interface PictureLook extends PdfLook {
  items: readonly PictureItem[];
  /** 보낼 파일(번호 → 줄인 그림). 열지 못한 그림은 없다 */
  ready: Map<number, { blob: Blob; mime: string }>;
}

/** 얼굴 찾기를 기다리는 최대 시간(첫 장은 찾기 도구 받기 포함) */
const FACE_WAIT_MS = 20_000;
const THUMB = 420;

/** 얼굴 자동 찾기 + 나누기(doc-images.ts faceVerdict). 찾기가 실패하거나 늦으면 null */
async function faceCheck(bmp: ImageBitmap): Promise<FaceVerdict | null> {
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), FACE_WAIT_MS);
  try {
    const canvas = draw(bmp, MAX_EDGE);
    const { detectFaces } = await import('./editor/mask/detect');
    const boxes = await Promise.race([
      detectFaces(canvas, stop.signal),
      new Promise<never>((_, reject) => stop.signal.addEventListener('abort', () => reject(new Error('timeout')), { once: true })),
    ]);
    const size = { width: canvas.width, height: canvas.height };
    canvas.width = canvas.height = 0;
    return faceVerdict(boxes, size);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function draw(bmp: ImageBitmap, edge: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  const scale = Math.min(1, edge / Math.max(bmp.width, bmp.height));
  canvas.width = Math.max(1, Math.round(bmp.width * scale));
  canvas.height = Math.max(1, Math.round(bmp.height * scale));
  canvas.getContext('2d')?.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  return canvas;
}

interface Kept {
  shot: PageShot;
  blob: Blob;
  mime: string;
  face: FaceVerdict | null;
}
/** 같은 그림을 다시 볼 때 또 찾지 않는다 */
const seen = new WeakMap<Blob, Kept>();
/**
 * 사람이 그 그림에 마지막으로 누른 답. 누르는 순간 적고, 여기 말고는 아무 데서도 바꾸지 않는다 — [확인하고 보내기]를 받을 때만 적었더니
 * 실패 뒤 [빼기]로 바꾼 그림이 앞서 확인한 [넣기]로 되돌아가 나갔다(PR 391 네 번째 채점). 표시로만 남고, 보내려면 늘 [확인하고 보내기]를 다시 눌러야 한다.
 */
const answers = new WeakMap<Blob, 'keep' | 'drop'>();

async function lookOne(blob: Blob, noTool: boolean): Promise<Kept | null> {
  const old = seen.get(blob);
  if (old && (old.face !== null || noTool)) return old;
  try {
    const r = await resizeImage(blob);
    const bmp = await createImageBitmap(r.blob);
    const face = noTool ? null : await faceCheck(bmp);
    const small = draw(bmp, THUMB);
    bmp.close();
    const thumb = await new Promise<Blob | null>((resolve) => small.toBlob(resolve, 'image/jpeg', 0.8));
    small.width = small.height = 0;
    if (!thumb) return null;
    const kept: Kept = { shot: { thumb, big: r.blob, crops: [], more: 0 }, blob: r.blob, mime: r.type, face };
    seen.set(blob, kept);
    return kept;
  } catch {
    return null;
  }
}

/** 던지지 않는다. 열지 못한 그림은 hidden(보내지 않음) */
export async function lookAtPictures(items: readonly PictureItem[], o: { progress?(n: number, of: number): void; stopped?(): boolean } = {}): Promise<PictureLook> {
  const look: PictureLook = { check: { pages: items.length, pics: items.map((_, i) => i + 1), faces: [], hidden: [], unsure: [], noTool: false }, shots: new Map(), picks: new Map(), batch: 0, items, ready: new Map(), onPick: (n, v) => void answers.set(items[n - 1].blob, v) };
  for (const [i, item] of items.entries()) {
    const n = i + 1;
    if (o.stopped?.()) break;
    o.progress?.(n, items.length);
    const got = await lookOne(item.blob, look.check.noTool);
    if (!got) {
      look.check.hidden.push({ page: n, why: 'image' });
      continue;
    }
    look.shots.set(n, got.shot);
    look.ready.set(n, { blob: got.blob, mime: got.mime });
    if (got.face === null) look.check.noTool = true;
    if (got.face === 'face') look.check.faces.push(n);
    else if (got.face === 'unsure') look.check.unsure.push(n);
    const last = answers.get(item.blob);
    if (last && got.face !== 'face') look.picks.set(n, last);
  }
  void import('./editor/mask/detect').then((m) => m.releaseSoon()).catch(() => {});
  return look;
}

/** 사람이 고를 그림이 남아 있나(고른 답이 없거나 빠진 번호가 있으면 true) */
export const needsPick = (look: PictureLook, pick?: PdfPick): boolean => choosable(look.check).some((n) => !pick || pick.keep.includes(n) === pick.drop.includes(n));

/**
 * [확인하고 보내기]의 답대로 넣기로 고른 그림에만 확인 표시를 붙이고, 보낼 후보를 모두 돌려준다(뺀 그림도 — 문이 빼고 세어 준다).
 * 얼굴이 찾아진 그림 · 열지 못한 그림은 답에 넣기로 들어 있어도 표시하지 않는다. 누른 뒤 준비하는 사이에 [빼기]로 바꾼 그림도 뺀다.
 */
export function confirmPictures(look: PictureLook, pick?: PdfPick): AiPicture[] {
  const can = choosable(look.check);
  return look.items.map((item, i) => {
    const n = i + 1;
    const ready = look.ready.get(n);
    const keep = can.includes(n) && Boolean(pick?.keep.includes(n)) && !pick?.drop.includes(n) && answers.get(item.blob) === 'keep';
    if (ready && keep) markSeen(ready.blob, 'picked');
    else if (ready) clearSeen(ready.blob);
    return { key: item.key, blob: ready?.blob ?? item.blob, mime: ready?.mime ?? item.blob.type };
  });
}
