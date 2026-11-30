/**
 * Storage 'media' 버킷 업로드(docs/07 Storage).
 * 경로: {center_id 또는 common}/{종류}/{연도}/{임의 id}.{확장자} — 글(posts)의 이미지·첨부는 종류 'posts'.
 * 첫 폴더가 center_id 여야 supabase/storage-policies.sql 의 can_manage(첫 폴더) 정책을 통과한다.
 * 이미지는 올리기 전에 브라우저에서 긴 변 2000px WebP 로 줄인다(docs/13 T4).
 */
import type { SupabaseClient } from '@supabase/supabase-js';

export const BUCKET = 'media';
export const MAX_EDGE = 2000;
export const WEBP_QUALITY = 0.85;
/** storage-policies.sql 의 버킷 file_size_limit 과 같은 값 */
export const MAX_BYTES = 10 * 1024 * 1024;
export const COMMON_FOLDER = 'common';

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
  width?: number;
  height?: number;
}

function canvasToBlob(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
}

/** 이미지를 긴 변 MAX_EDGE 이하 WebP 로 바꾼다. WebP 인코딩을 못 하는 브라우저는 JPEG 로 바꾼다. */
export async function resizeImage(file: File, maxEdge = MAX_EDGE): Promise<Prepared> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    throw new Error('이 이미지 형식은 읽을 수 없습니다. JPG·PNG·WebP 로 저장해서 다시 올리세요.');
  }
  const scale = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('이미지를 변환하지 못했습니다.');
  context.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();

  const webp = await canvasToBlob(canvas, 'image/webp', WEBP_QUALITY);
  if (webp && webp.type === 'image/webp') return { blob: webp, ext: 'webp', type: 'image/webp', width, height };
  const jpeg = await canvasToBlob(canvas, 'image/jpeg', WEBP_QUALITY);
  if (jpeg) return { blob: jpeg, ext: 'jpg', type: 'image/jpeg', width, height };
  throw new Error('이미지를 변환하지 못했습니다.');
}

/** 이미지는 줄이고, PDF 는 그대로 둔다. 그 밖의 형식은 거절한다. */
export async function prepareFile(file: File): Promise<Prepared> {
  if (file.type === 'application/pdf' || /\.pdf$/i.test(file.name)) {
    return { blob: file, ext: 'pdf', type: 'application/pdf' };
  }
  if (file.type.startsWith('image/')) return resizeImage(file);
  throw new Error('이미지(JPG·PNG·WebP) 또는 PDF 만 올릴 수 있습니다.');
}

export function mediaPath(centerId: string | null, kind: MediaKind, ext: string, now = new Date()): string {
  const folder = centerId ?? COMMON_FOLDER;
  return `${folder}/${kind}/${now.getFullYear()}/${crypto.randomUUID()}.${ext}`;
}

/** 파일을 올리고 공개 주소(이미지면 크기도)를 돌려준다. */
export async function uploadMedia(
  supabase: SupabaseClient,
  file: File,
  centerId: string | null,
  kind: MediaKind,
): Promise<Uploaded> {
  const prepared = await prepareFile(file);
  if (prepared.blob.size > MAX_BYTES) {
    throw new Error(`파일이 너무 큽니다(최대 ${MAX_BYTES / 1024 / 1024}MB). 크기를 줄여 다시 올리세요.`);
  }
  const path = mediaPath(centerId, kind, prepared.ext);
  const { error } = await supabase.storage
    .from(BUCKET)
    .upload(path, prepared.blob, { contentType: prepared.type, upsert: false, cacheControl: '31536000' });
  if (error) {
    throw new Error(
      /row-level security|unauthorized|403/i.test(error.message)
        ? '파일을 올릴 권한이 없습니다. 자기 센터 자료만 올릴 수 있습니다.'
        : `파일을 올리지 못했습니다: ${error.message}`,
    );
  }
  return {
    url: supabase.storage.from(BUCKET).getPublicUrl(path).data.publicUrl,
    width: prepared.width,
    height: prepared.height,
  };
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
