/**
 * 사진 읽기 · 가림 새기기 · 내보내기(기기 안에서만).
 *
 * 순서(계획서 1-B): 고른 파일 → 방향 반영 · 긴 변 1600px 로 줄여 캔버스에 그림(loadPhoto) → 가리기 →
 * 가림을 화소에 새긴 한 장짜리 그림(renderMasked) → WebP 0.82, 안 되면 JPEG(encodeCanvas).
 * 층(스티커 따로)으로 내보내지 않는다. 캔버스에 다시 그려 저장하므로 EXIF(위치 · 기기 · 촬영 시각)는 남지 않는다.
 *
 * 이 파일은 네트워크를 쓰지 않는다. 원본 파일 · 가리기 전 캔버스는 이 파일 밖으로 나가지 않고(자동 찾기에 캔버스를
 * 넘길 때도 기기 안), 다 쓰면 releaseCanvas 로 메모리를 비운다. 올리기는 부른 쪽(사진 칸, M3)이 media.ts 로 한다.
 *
 * 읽기는 media.ts 의 resizeImage 와 같은 방식이다(그 decode 는 내보내지 않은 함수라 여기서 따로 쓴다 — 계획서 1-J).
 */
import { MAX_BYTES, MAX_EDGE, WEBP_QUALITY, fitSize, type Prepared } from '../../media.ts';
import type { Mark } from './geometry.ts';
import { drawMarks } from './stickers.ts';

/** 고를 수 있는 원본 파일 크기 상한. 휴대폰 사진은 보통 2~12MB 다. 이보다 크면 휴대폰 메모리가 모자랄 수 있다. */
export const MAX_INPUT_BYTES = 50 * 1024 * 1024;

export const LOAD_ERRORS = {
  unreadable: '이 사진은 열 수 없습니다. 휴대폰 사진첩에서 JPG 로 저장하거나 화면을 캡처해서 다시 골라 주세요.',
  tooBig: `사진 파일이 너무 큽니다(${MAX_INPUT_BYTES / 1024 / 1024}MB 넘음). 휴대폰에서 크기를 줄여 다시 골라 주세요.`,
  empty: '빈 파일입니다. 사진을 다시 골라 주세요.',
  canvas: '이 기기에서 사진을 그리지 못했습니다. 다른 앱을 닫고 다시 눌러 주세요.',
} as const;

export const EXPORT_ERRORS = {
  encode: '가린 사진을 만들지 못했습니다. 다시 눌러 주세요. 계속 안 되면 다른 앱을 닫고 다시 눌러 주세요.',
  tooBig: `가린 사진이 너무 큽니다(최대 ${MAX_BYTES / 1024 / 1024}MB).`,
} as const;

/** 기기 안에서 줄인 사진(가리기 전). 화면 · 자동 찾기 · 내보내기가 같은 캔버스를 쓴다. */
export interface Photo {
  canvas: HTMLCanvasElement;
  width: number;
  height: number;
}

interface Decoded {
  source: CanvasImageSource;
  width: number;
  height: number;
  done: () => void;
}

/** 방향 정보를 반영해 읽는다. createImageBitmap 이 못 읽는 형식(예: 사파리의 HEIC)은 <img> 로 읽는다. */
async function decode(file: Blob): Promise<Decoded> {
  try {
    const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
    return { source: bitmap, width: bitmap.width, height: bitmap.height, done: () => bitmap.close() };
  } catch {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.src = url;
    try {
      await img.decode();
    } catch {
      URL.revokeObjectURL(url);
      throw new Error(LOAD_ERRORS.unreadable);
    }
    return { source: img, width: img.naturalWidth, height: img.naturalHeight, done: () => URL.revokeObjectURL(url) };
  }
}

/** 캔버스를 비워 휴대폰 메모리를 바로 돌려준다. */
export function releaseCanvas(canvas: HTMLCanvasElement | null | undefined): void {
  if (!canvas) return;
  canvas.width = 0;
  canvas.height = 0;
}

/** 고른 파일을 기기 안에서 읽어 긴 변 maxEdge 이하 캔버스로(작은 사진은 키우지 않음, 투명한 곳은 흰 바탕). */
export async function loadPhoto(file: Blob, maxEdge = MAX_EDGE): Promise<Photo> {
  if (file.size === 0) throw new Error(LOAD_ERRORS.empty);
  if (file.size > MAX_INPUT_BYTES) throw new Error(LOAD_ERRORS.tooBig);
  const decoded = await decode(file);
  // 어느 길로 끝나든(그리다 예외가 나도) 읽은 그림 · 임시 주소를 돌려준다
  try {
    if (!decoded.width || !decoded.height) throw new Error(LOAD_ERRORS.unreadable);
    const { width, height } = fitSize(decoded.width, decoded.height, maxEdge);
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      releaseCanvas(canvas);
      throw new Error(LOAD_ERRORS.canvas);
    }
    try {
      // 투명한 부분은 흰 바탕으로(JPEG 로 저장될 때 검게 되지 않게. 방문자 화면 바탕도 흰색)
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, width, height);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(decoded.source, 0, 0, width, height);
    } catch {
      releaseCanvas(canvas);
      throw new Error(LOAD_ERRORS.canvas);
    }
    return { canvas, width, height };
  } finally {
    decoded.done();
  }
}

/** 사진 위에 가림을 새긴 새 캔버스(사진 캔버스는 그대로 둔다). */
export function renderMasked(photo: Photo, marks: readonly Mark[]): HTMLCanvasElement {
  const out = document.createElement('canvas');
  out.width = photo.width;
  out.height = photo.height;
  const ctx = out.getContext('2d');
  if (!ctx) throw new Error(EXPORT_ERRORS.encode);
  ctx.drawImage(photo.canvas, 0, 0);
  drawMarks(ctx, marks);
  return out;
}

function toBlob(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => {
    try {
      canvas.toBlob(resolve, type, quality);
    } catch {
      resolve(null);
    }
  });
}

/** 캔버스를 WebP 0.82(못 만들면 JPEG 0.82)로. maxBytes(보관함 상한)를 넘으면 오류. 다 쓰면 캔버스를 비운다. */
export async function encodeCanvas(canvas: HTMLCanvasElement, maxBytes = MAX_BYTES): Promise<Prepared> {
  const { width, height } = canvas;
  try {
    const webp = await toBlob(canvas, 'image/webp', WEBP_QUALITY);
    let out: Prepared | null = null;
    if (webp && webp.type === 'image/webp') out = { blob: webp, ext: 'webp', type: 'image/webp', width, height };
    else {
      const jpeg = await toBlob(canvas, 'image/jpeg', WEBP_QUALITY);
      if (jpeg) out = { blob: jpeg, ext: 'jpg', type: 'image/jpeg', width, height };
    }
    if (!out) throw new Error(EXPORT_ERRORS.encode);
    if (out.blob.size > maxBytes) throw new Error(EXPORT_ERRORS.tooBig);
    return out;
  } finally {
    releaseCanvas(canvas);
  }
}

/** 가림을 새겨 올릴 한 장을 만든다. */
export async function exportMasked(photo: Photo, marks: readonly Mark[]): Promise<Prepared> {
  return encodeCanvas(renderMasked(photo, marks));
}
