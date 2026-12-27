/**
 * Storage 'media' 버킷 업로드(docs/07 Storage).
 * 경로: {center_id 또는 common}/{종류}/{연도}/{임의 id}.{확장자} — 글(posts)의 이미지·첨부는 종류 'posts'.
 * 첫 폴더가 center_id 여야 supabase/storage-policies.sql 의 can_manage(첫 폴더) 정책을 통과한다.
 *
 * 사진은 올리기 전에 브라우저에서 긴 변 1600px WebP(품질 0.82)로 줄인다. 값과 근거는 docs/08 "사진 크기".
 *   - 방문자 화면의 사진 표시 폭은 본문 720px · 대표 이미지 960px(PostArticle). 1600px 이면 본문 사진은 2배 화면에서도
 *     선명하고, 휴대폰(폭 360~430px, 3배 화면 약 1290px)도 채운다. 2000px 보다 화소가 36% 적어 글 페이지가 빨리 뜨고
 *     휴대폰 데이터로 올리는 시간도 준다.
 *   - 캔버스에 다시 그려 저장하므로 EXIF(위치 정보 · 기기 정보 · 촬영 시각)는 모두 빠진다. 방향 정보는 읽을 때 반영해
 *     사진이 눕지 않게 그린다(createImageBitmap from-image, 못 읽으면 <img> 로 읽기 — 브라우저가 방향을 반영한다).
 * 작은 판(계획서 Kc7Lq2Wx9Tn4Rb8 8-4): 글 사진은 긴 변 800px 판을 같이 만들어 원본 옆 {uuid}.w800.{확장자} 로 올린다(사진 묶음 칸 · 목록용).
 *   원본과 이름 꼴이 달라 서버 AI(ai-write 사진 관문: {uuid}.webp|jpg 만)는 작은 판을 읽지 않는다. 같은 첫 폴더라 보관함 정책도 같다.
 *   작은 판은 줄인 원본(가린 사진이면 가린 뒤 그림)에서 만들므로 가린 자리가 그대로 남는다.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { plainServerText } from './dom.ts';
import { NETWORK_LOST } from './landed.ts';

export const BUCKET = 'media';
export const MAX_EDGE = 1600;
export const WEBP_QUALITY = 0.82;
/** storage-policies.sql 의 버킷 file_size_limit 과 같은 값 */
export const MAX_BYTES = 10 * 1024 * 1024;
export const COMMON_FOLDER = 'common';
/** 작은 판의 긴 변(px). 원본이 이보다 작거나 같으면 작은 판을 만들지 않는다. */
export const THUMB_EDGE = 800;
/**
 * 서버 AI(ai-write 수업 살펴보기, PR #157)가 사진 한 장에서 읽는 상한. 가린 사진이 이보다 크면 화질을 낮춰 다시 만든다(fitBytes).
 */
export const AI_PHOTO_MAX_BYTES = 2 * 1024 * 1024;
/** 다시 만들 때 차례로 내려 보는 화질(WebP · JPEG 같은 값). 끝까지 넘으면 크기를 줄인다 */
export const FIT_QUALITIES = [0.72, 0.62, 0.52, 0.42] as const;
/** 작은 판 이름 꼬리: {uuid}.w800.webp */
export const THUMB_TAG = 'w800';

/** 새로 올리는 파일의 둘째 폴더. 예전 timetables·exams·photos 폴더의 파일은 그대로 둔다. */
export type MediaKind = 'posts';

export interface Prepared {
  blob: Blob;
  ext: string;
  type: string;
  /** 이미지면 줄인 뒤 크기(화면의 width/height 속성용) */
  width?: number;
  height?: number;
}

export interface Uploaded {
  url: string;
  /** 작은 판 공개 주소(만들어 올렸을 때만) */
  thumb?: string;
  width?: number;
  height?: number;
}

function canvasToBlob(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
}

interface Decoded {
  source: CanvasImageSource;
  width: number;
  height: number;
  done: () => void;
}

/** 그림 파일을 방향 정보를 반영해 읽는다. createImageBitmap 이 못 읽는 형식(예: 사파리의 HEIC)은 <img> 로 읽는다. unreadable: 그래도 못 읽을 때의 안내. 가리기(editor/mask/export.ts)도 쓴다 */
export async function decodePhoto(file: Blob, unreadable = '이 사진 형식은 읽을 수 없습니다. JPG·PNG·WebP 로 저장해서 다시 올리세요.'): Promise<Decoded> {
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
      throw new Error(unreadable);
    }
    return { source: img, width: img.naturalWidth, height: img.naturalHeight, done: () => URL.revokeObjectURL(url) };
  }
}

/** 긴 변이 maxEdge 를 넘으면 비율대로 줄인 크기(작은 사진은 키우지 않는다). */
export function fitSize(width: number, height: number, maxEdge = MAX_EDGE): { width: number; height: number } {
  const scale = Math.min(1, maxEdge / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/** 사진을 긴 변 maxEdge 이하 WebP 로 바꾼다. WebP 로 저장하지 못하는 브라우저(사파리)는 JPEG. 메타데이터는 남지 않는다. */
export async function resizeImage(file: Blob, maxEdge = MAX_EDGE): Promise<Prepared> {
  const decoded = await decodePhoto(file);
  const { width, height } = fitSize(decoded.width, decoded.height, maxEdge);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) {
    decoded.done();
    throw new Error('사진을 변환하지 못했습니다.');
  }
  // 투명한 부분은 흰 바탕으로(JPEG 로 저장될 때 검게 되지 않게. 방문자 화면 바탕도 흰색)
  context.fillStyle = '#fff';
  context.fillRect(0, 0, width, height);
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = 'high';
  context.drawImage(decoded.source, 0, 0, width, height);
  decoded.done();

  const webp = await canvasToBlob(canvas, 'image/webp', WEBP_QUALITY);
  // 캔버스를 비워 휴대폰 메모리를 바로 돌려준다(여러 장을 이어서 줄일 때).
  const release = () => {
    canvas.width = 0;
    canvas.height = 0;
  };
  if (webp && webp.type === 'image/webp') {
    release();
    return { blob: webp, ext: 'webp', type: 'image/webp', width, height };
  }
  const jpeg = await canvasToBlob(canvas, 'image/jpeg', WEBP_QUALITY);
  release();
  if (jpeg) return { blob: jpeg, ext: 'jpg', type: 'image/jpeg', width, height };
  throw new Error('사진을 변환하지 못했습니다.');
}

const IMAGE_NAME = /\.(jpe?g|png|webp|gif|heic|heif|avif)$/i;

export function isImageFile(file: File): boolean {
  return file.type.startsWith('image/') || (!file.type && IMAGE_NAME.test(file.name));
}

/** 이미지는 줄이고, PDF 는 그대로 둔다. 그 밖의 형식은 거절한다. */
export async function prepareFile(file: File): Promise<Prepared> {
  if (file.type === 'application/pdf' || /\.pdf$/i.test(file.name)) {
    return { blob: file, ext: 'pdf', type: 'application/pdf' };
  }
  if (isImageFile(file)) return resizeImage(file);
  throw new Error('이미지(JPG·PNG·WebP) 또는 PDF 만 올릴 수 있습니다.');
}

/**
 * AI 대표 이미지 파일 이름 앞머리({센터}/posts/{연도}/ai-{uuid}.webp — ai-image.ts uploadCover).
 * 사진 관문(template-gate.ts aiCoverUrl)이 공지 · 입시정보의 사진 칸 밖 대표를 이 꼴만 받는다(PR #311 채점 −1).
 */
export const AI_COVER_PREFIX = 'ai-';

export function mediaPath(centerId: string | null, kind: MediaKind, ext: string, now = new Date(), prefix = ''): string {
  const folder = centerId ?? COMMON_FOLDER;
  return `${folder}/${kind}/${now.getFullYear()}/${prefix}${crypto.randomUUID()}.${ext}`;
}

/** 원본 경로 옆 작은 판 경로: songdo/posts/2026/{uuid}.webp → songdo/posts/2026/{uuid}.w800.webp(확장자는 작은 판 것). */
export function thumbPath(path: string, ext: string): string {
  return `${path.replace(/\.[a-z0-9]+$/i, '')}.${THUMB_TAG}.${ext}`;
}

/** 작은 판이 필요한 크기인가(긴 변이 THUMB_EDGE 보다 크다) */
export function needsThumb(width: number | undefined, height: number | undefined): boolean {
  return Math.max(width ?? 0, height ?? 0) > THUMB_EDGE;
}

/**
 * 준비된 그림이 maxBytes 를 넘으면 같은 형식으로 화질을 낮춰(FIT_QUALITIES) 다시 만든다. 그래도 넘으면 긴 변을 0.85배씩 줄인다(최대 4번).
 * 가린 그림에서 다시 만들므로 가린 자리는 그대로다. 넘지 않으면 그대로 돌려준다.
 */
export async function fitBytes(prepared: Prepared, maxBytes = AI_PHOTO_MAX_BYTES): Promise<Prepared> {
  if (prepared.blob.size <= maxBytes || prepared.type === 'application/pdf') return prepared;
  const decoded = await decodePhoto(prepared.blob);
  try {
    let { width, height } = { width: decoded.width, height: decoded.height };
    for (let shrink = 0; shrink <= 4; shrink += 1) {
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) break;
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, width, height);
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(decoded.source, 0, 0, width, height);
      try {
        for (const q of FIT_QUALITIES) {
          const blob = await canvasToBlob(canvas, prepared.type, q);
          if (blob && blob.size <= maxBytes) return { blob, ext: prepared.ext, type: prepared.type, width, height };
        }
      } finally {
        canvas.width = 0;
        canvas.height = 0;
      }
      width = Math.max(1, Math.round(width * 0.85));
      height = Math.max(1, Math.round(height * 0.85));
    }
  } finally {
    decoded.done();
  }
  throw new Error('사진 파일을 2MB 아래로 줄이지 못했습니다. 다른 사진으로 다시 시도하세요.');
}

/** 줄인(가린) 사진에서 작은 판을 만든다. 필요 없는 크기면 null. */
export async function makeThumb(prepared: Prepared): Promise<Prepared | null> {
  if (prepared.type === 'application/pdf' || !needsThumb(prepared.width, prepared.height)) return null;
  return resizeImage(prepared.blob, THUMB_EDGE);
}

/** 답을 잃은 올리기의 자리(준비한 파일마다 — 이 화면이 열려 있는 동안) */
const lostUploads = new WeakMap<Blob, { spot: string; path: string }>();

/** 준비된(줄인) 파일을 올리고 공개 주소를 돌려준다. 실패하면 관리자가 읽을 문구로 Error. thumb 를 주면 원본 옆 작은 판 이름으로 함께 올린다(실패해도 원본은 그대로 — 작은 판 없이). */
export async function uploadPrepared(
  supabase: SupabaseClient,
  prepared: Prepared,
  centerId: string | null,
  kind: MediaKind,
  thumb: Prepared | null = null,
  /** 파일 이름 앞머리(AI 대표 이미지만 AI_COVER_PREFIX) */
  prefix = '',
): Promise<Uploaded> {
  if (prepared.blob.size > MAX_BYTES) {
    throw new Error(`파일이 너무 큽니다(최대 ${MAX_BYTES / 1024 / 1024}MB). 크기를 줄여 다시 올리세요.`);
  }
  const spot = `${centerId ?? ''}|${kind}|${prefix}`;
  const before = lostUploads.get(prepared.blob);
  const path = before?.spot === spot ? before.path : mediaPath(centerId, kind, prepared.ext, new Date(), prefix);
  const { error } = await supabase.storage
    .from(BUCKET)
    .upload(path, prepared.blob, { contentType: prepared.type, upsert: false, cacheControl: '31536000' });
  // 답을 잃은 올리기: 자리를 기억해 [다시] 때 같은 자리로 올린다. 이미 있다고 하면 앞서 올라간 것이다(같은 사진이 보관함에 두 벌 쌓이지 않게)
  const already = !!error && before?.spot === spot && /already exists|duplicate/i.test(error.message);
  if (error && !already && (NETWORK_LOST.test(error.message) || /network/i.test(error.message))) lostUploads.set(prepared.blob, { spot, path });
  if (error && !already) {
    throw new Error(
      /row-level security|unauthorized|403/i.test(error.message)
        ? '파일을 올릴 권한이 없습니다. 자기 센터 자료만 올릴 수 있습니다.'
        : NETWORK_LOST.test(error.message) || /network/i.test(error.message)
          ? '인터넷 연결이 끊겨 올리지 못했습니다. 연결을 확인하고 다시 시도하세요.'
          : plainServerText(error.message),
    );
  }
  let thumbUrl: string | undefined;
  if (thumb && thumb.blob.size <= MAX_BYTES) {
    const small = thumbPath(path, thumb.ext);
    const put = () => supabase.storage.from(BUCKET).upload(small, thumb.blob, { contentType: thumb.type, upsert: false, cacheControl: '31536000' });
    let up = await put();
    // 답만 잃었으면 한 번 더 — 이미 있다고 하면 앞서 올라간 것이다(쓰지 않는 작은 판이 보관함에 남지 않게)
    if (up.error && NETWORK_LOST.test(up.error.message)) up = await put();
    if (!up.error || /already exists|duplicate/i.test(up.error.message)) thumbUrl = supabase.storage.from(BUCKET).getPublicUrl(small).data.publicUrl;
  }
  return {
    url: supabase.storage.from(BUCKET).getPublicUrl(path).data.publicUrl,
    width: prepared.width,
    height: prepared.height,
    ...(thumbUrl ? { thumb: thumbUrl } : {}),
  };
}

/** 파일을 줄여(이미지) 올리고 공개 주소(이미지면 크기도)를 돌려준다. */
export async function uploadMedia(
  supabase: SupabaseClient,
  file: File,
  centerId: string | null,
  kind: MediaKind,
): Promise<Uploaded> {
  return uploadPrepared(supabase, await prepareFile(file), centerId, kind);
}

/** 공개 주소에서 버킷 안 경로를 꺼낸다. 이 버킷 주소가 아니면 null. */
export function pathFromPublicUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  const marker = `/storage/v1/object/public/${BUCKET}/`;
  const i = url.indexOf(marker);
  if (i < 0) return null;
  return decodeURIComponent(url.slice(i + marker.length).split('?')[0]);
}

/** 바꾸거나 지운 글의 옛 파일을 지운다. 실패해도 글 저장은 이미 끝났으므로 결과만 돌려준다. */
export async function removeMedia(supabase: SupabaseClient, url: string | null | undefined): Promise<boolean> {
  const path = pathFromPublicUrl(url);
  if (!path) return false;
  const { error } = await supabase.storage.from(BUCKET).remove([path]);
  return !error;
}
