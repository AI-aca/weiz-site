/**
 * AI 대표 이미지 호출부(W-J, wij-prep.md 2-1 · 2-2). 글 만들기 화면(screens/write.ts — 총괄 · 맡은 센터 글의 센터 관리자)이 쓴다.
 *
 * - 서버 함수 ai-image 를 부른다(supabase.functions.invoke). 그림 지시는 서버에만 있다(이 파일은 지시를 모른다).
 *   요청에는 센터 · 글 번호 · 틀 · 분류 · 제목 힌트만 보낸다. 서버는 힌트로 분위기 하나만 고르고 원문 글자를 그림 지시에 넣지 않는다.
 * - 받은 그림은 화면에서 한 번 더 본다: checkEdgeNavy — 상 · 하 · 좌 · 우 8% 테두리 화소 평균 색이 네이비 범위인지(외부 라이브러리 없음, Canvas 만).
 * - [이 이미지 대표로 쓰기]를 누를 때만 media.ts resizeImage(blob, 1600) → uploadPrepared(…, 'posts') 로 WebP 로 줄여 올린다.
 *   미리보기 · [다시 만들기] · 취소에서는 아무것도 올리지 않는다(쓰레기 파일 0).
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { AI_RUNNING_CODE, AI_RUNNING_TEXT, sendAi } from './ai-gate.ts';
import { AI_COVER_PREFIX, MAX_EDGE, resizeImage, uploadPrepared, type Uploaded } from './media.ts';
import { iGa } from '../josa.ts';

export const AI_IMAGE_FUNCTION = 'ai-image';
/** 글 1건당 최대 횟수(서버 config.ts MAX_PER_POST 와 같은 값) */
export const MAX_IMAGE_TRIES = 3;
/** 기다리는 시간(서버 110초 + 기록 · 응답 여유) */
export const AI_IMAGE_WAIT_MS = 130_000;

export type ImageFailReason = 'off' | 'key' | 'billing' | 'limit_ours' | 'limit_google' | 'timeout' | 'blocked' | 'input' | 'auth' | 'error';
export type ImageFlag = 'person' | 'text' | 'logo' | 'edge' | 'shape';

export interface ImageRequest {
  center_id: string | null;
  post_id: number | null;
  template: string | null;
  category: string;
  theme_hint: string;
}

export interface MadeImage {
  mime: string;
  data: string;
  width: number;
  height: number;
}

export type ImageResult =
  | { kind: 'passed'; run_id: number | null; image: MadeImage; tries_left: number | null; mode: string }
  | { kind: 'rejected'; run_id: number | null; flags: ImageFlag[]; tries_left: number | null; message: string }
  | { kind: 'failed'; reason: ImageFailReason; code: string; message: string; run_id: number | null; tries_left: number | null };

/** 원장님에게 보이는 문구(서버 handler.ts FAIL_MESSAGE 와 같은 뜻) */
export const IMAGE_FAIL_TEXT: Readonly<Record<ImageFailReason, string>> = {
  off: '지금은 AI 대표 이미지를 만들 수 없습니다. 사진을 직접 올리거나 기본 이미지를 쓰세요.',
  key: '지금은 AI 대표 이미지를 만들 수 없습니다. 사진을 직접 올리거나 기본 이미지를 쓰세요.',
  billing: '지금은 AI 대표 이미지를 만들 수 없습니다. 사진을 직접 올리거나 기본 이미지를 쓰세요.',
  limit_ours: '오늘 AI 대표 이미지 횟수를 다 썼습니다. 밤 12시가 지나면 다시 쓸 수 있습니다. 지금은 사진을 직접 올리거나 기본 이미지를 쓰세요.',
  limit_google: '요청이 몰려 잠시 쓸 수 없습니다. 잠시 뒤 다시 누르거나 기본 이미지를 쓰세요.',
  timeout: '응답이 늦어 멈췄습니다. 다시 누르거나 기본 이미지를 쓰세요.',
  blocked: '이 요청으로는 그림을 만들 수 없습니다. 기본 이미지를 쓰세요.',
  input: '보낸 내용을 확인해 주세요.',
  auth: '로그인이 만료되었습니다. 다시 로그인해 주세요.',
  error: '그림을 만들지 못했습니다. 다시 누르거나 기본 이미지를 쓰세요.',
};
export const IMAGE_POST_LIMIT_TEXT = `이 글의 AI 대표 이미지는 ${MAX_IMAGE_TRIES}번까지 만들 수 있습니다. 사진을 직접 올리거나 기본 이미지를 쓰세요.`;
/** 옛 서버(설치 전)의 owner_only 응답 글 */
export const IMAGE_OWNER_ONLY_TEXT = 'AI 대표 이미지 만들기는 총괄 관리자만 쓸 수 있습니다.';
/** 센터 관리자가 남의 센터 글 · 통합 글에서 부름(서버 not_own_center — supabase/functions/ai-image/handler.ts 와 같은 글) */
export const IMAGE_NOT_OWN_CENTER_TEXT = '자기 센터 글에서만 AI 대표 이미지를 만들 수 있습니다.';

/** 불합격 까닭(서버 handler.ts Flag 와 같은 낱말) */
export const FLAG_TEXT: Readonly<Record<ImageFlag, string>> = {
  person: '사람',
  text: '글자',
  logo: '로고',
  edge: '네이비가 아닌 바탕',
  shape: '맞지 않는 크기 · 비율',
};

const FLAGS = Object.keys(FLAG_TEXT) as ImageFlag[];
const REASONS = Object.keys(IMAGE_FAIL_TEXT) as ImageFailReason[];

/** 불합격 뒤 다시 누를 단추(불합격이면 미리보기가 숨어 [다시 만들기]는 없다 — editor/ai-cover.ts AI_COVER_TEXT.make, 서버 REJECTED_MESSAGE 와 같은 안내) */
export const REJECTED_RETRY_TEXT = '[AI 대표 이미지 만들기]를 다시 누르세요.';

/** 불합격 안내 한 줄(조사는 까닭 낱말 받침에 맞춘다 — ../josa.ts iGa) */
export function rejectedText(flags: readonly ImageFlag[]): string {
  const what = flags.map((f) => FLAG_TEXT[f]).join(' · ') || '문제';
  return `자동 검사에서 ${what}${iGa(what)} 보여 이 그림은 쓰지 않았습니다. ${REJECTED_RETRY_TEXT}`;
}

/** 실패 안내 한 줄(코드별 문구가 따로 있으면 그것) */
export function imageFailText(r: { reason: ImageFailReason; code?: string }): string {
  if (r.code === 'limit_post') return IMAGE_POST_LIMIT_TEXT;
  if (r.code === AI_RUNNING_CODE) return AI_RUNNING_TEXT;
  if (r.code === 'owner_only') return IMAGE_OWNER_ONLY_TEXT;
  if (r.code === 'not_own_center') return IMAGE_NOT_OWN_CENTER_TEXT;
  return IMAGE_FAIL_TEXT[r.reason] ?? IMAGE_FAIL_TEXT.error;
}

/** 남은 횟수 글(저장 전 글은 화면이 센 수) */
export const triesText = (left: number) => (left > 0 ? `남은 횟수 ${left}번` : '남은 횟수 없음');

/** 요청 만들기: 힌트는 제목 200자까지(서버가 분위기 고르기에만 씀) */
export function buildImageRequest(o: { center_id: string | null; post_id: number | null; template: string | null; category: string; title: string }): ImageRequest {
  return {
    center_id: o.center_id,
    post_id: o.post_id,
    template: o.template,
    category: o.category.trim().slice(0, 40),
    theme_hint: [...o.title.trim()].slice(0, 200).join(''),
  };
}

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isSafeInteger(v) ? v : null);
const str = (v: unknown): string => (typeof v === 'string' ? v : '');

/** 서버 응답(또는 HTTP 오류 본문) → 결과. 401 은 본문과 상관없이 로그인 만료 */
export function readImageResponse(body: unknown, status: number | null = 200): ImageResult {
  const b = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
  const run_id = num(b.run_id);
  const tries_left = num(b.tries_left);
  if (status === 401) return { kind: 'failed', reason: 'auth', code: 'http_401', message: IMAGE_FAIL_TEXT.auth, run_id, tries_left };
  if (status === 404) return { kind: 'failed', reason: 'off', code: 'not_deployed', message: IMAGE_FAIL_TEXT.off, run_id, tries_left };
  if (b.ok === true) {
    const img = (b.image && typeof b.image === 'object' ? b.image : {}) as Record<string, unknown>;
    const mime = str(img.mime);
    const data = str(img.data);
    const width = num(img.width);
    const height = num(img.height);
    if (/^image\/(png|jpeg|webp)$/.test(mime) && /^[A-Za-z0-9+/]+={0,2}$/.test(data) && width && height) {
      return { kind: 'passed', run_id, image: { mime, data, width, height }, tries_left, mode: str(b.mode) };
    }
    return { kind: 'failed', reason: 'error', code: 'bad_image', message: IMAGE_FAIL_TEXT.error, run_id, tries_left };
  }
  if (b.reason === 'rejected') {
    const flags = Array.isArray(b.flags) ? b.flags.filter((f): f is ImageFlag => FLAGS.includes(f as ImageFlag)) : [];
    return { kind: 'rejected', run_id, flags, tries_left, message: rejectedText(flags) };
  }
  const reason = REASONS.includes(b.reason as ImageFailReason) ? (b.reason as ImageFailReason) : status === 504 ? 'timeout' : 'error';
  const code = str(b.code) || (status ? `http_${status}` : 'unknown');
  return { kind: 'failed', reason, code, message: imageFailText({ reason, code }), run_id, tries_left };
}

/** supabase.functions.invoke 를 불러 결과로 나눈다. 던지지 않는다. */
export async function callAiImage(supabase: SupabaseClient, request: ImageRequest, waitMs = AI_IMAGE_WAIT_MS): Promise<ImageResult> {
  const ctrl = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    ctrl.abort();
  }, waitMs);
  const timeout = (): ImageResult => ({ kind: 'failed', reason: 'timeout', code: 'client_timeout', message: IMAGE_FAIL_TEXT.timeout, run_id: null, tries_left: null });
  try {
    const { data, error } = await sendAi(supabase, AI_IMAGE_FUNCTION, request, { signal: ctrl.signal });
    if (!error) return readImageResponse(data, 200);
    const context = (error as { context?: unknown }).context;
    if (context instanceof Response) {
      let body: unknown = null;
      try {
        body = await context.clone().json();
      } catch {
        // JSON 이 아닌 오류 본문: 상태 번호로만 나눈다
      }
      return readImageResponse(body, context.status);
    }
    if (timedOut) return timeout();
    return { kind: 'failed', reason: 'error', code: 'network', message: IMAGE_FAIL_TEXT.error, run_id: null, tries_left: null };
  } catch {
    if (timedOut) return timeout();
    return { kind: 'failed', reason: 'error', code: 'network', message: IMAGE_FAIL_TEXT.error, run_id: null, tries_left: null };
  } finally {
    clearTimeout(timer);
  }
}

// ── 가장자리 네이비 검사(Canvas 화소 수치, 외부 라이브러리 없음) ────────

/** 테두리 두께(가로 · 세로의 8%) */
export const EDGE_RATIO = 0.08;

/**
 * 네이비 범위(wij-prep.md 2-2 1단계 — 시안 V2 정물 배경 #0E2240~#234680 근처, 남색을 조금 뺀 새 지시 톤 #1E3D6E~#2E5594 도 들어감 — PR #263):
 * R ≤ 65, G ≤ 110, B ≤ 175, B > R + 15, B > G(짙은 녹색 [0, 95, 16] 거절), 밝기(상대 휘도) ≤ 0.35.
 * G · B 상한은 새 지시 윗값 #2E5594(B 148)에 조명으로 가장자리가 15% 밝아진 값(약 #3562AA)까지 받게 여유를 두었다(전에는 G 95 · B 150 — PR #265 채점 권고 1).
 * 색조(hue)는 208~232도(남색 톤은 모두 216~221도): 상한을 넓히며 함께 들어오던 남보라 #4020A8(254도) · 원색 파랑 #0000AF(240도) ·
 * 청록 #006E8C(193도) · 파랑 #146EAF(205도)를 거절한다(PR #267 채점 권고 1).
 */
export const NAVY_RANGE = { maxR: 65, maxG: 110, maxB: 175, minBlueOverRed: 15, maxLuma: 0.35, minHue: 208, maxHue: 232 } as const;

/** RGB(0~255) → 색조(도, 0~360). 무채색이면 null */
export function hueOf(r: number, g: number, b: number): number | null {
  const max = Math.max(r, g, b);
  const d = max - Math.min(r, g, b);
  if (d === 0) return null;
  const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return (h * 60 + 360) % 360;
}

export interface PixelData {
  data: ArrayLike<number>;
  width: number;
  height: number;
}

export interface EdgeResult {
  ok: boolean;
  r: number;
  g: number;
  b: number;
  luma: number;
  /** 평균에 든 테두리 화소 수 */
  pixels: number;
}

/** sRGB 0~255 → 상대 휘도 0~1 */
function luminance(r: number, g: number, b: number): number {
  const lin = (c: number) => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

/** 상 · 하 · 좌 · 우 테두리(두께 8%, 최소 1px) 화소의 평균 RGB 가 네이비 범위인가 */
export function checkEdgeNavy(img: PixelData, ratio = EDGE_RATIO): EdgeResult {
  const { width: w, height: h, data } = img;
  if (!(w > 0 && h > 0) || data.length < w * h * 4) return { ok: false, r: 0, g: 0, b: 0, luma: 0, pixels: 0 };
  const bx = Math.max(1, Math.round(w * ratio));
  const by = Math.max(1, Math.round(h * ratio));
  let r = 0;
  let g = 0;
  let b = 0;
  let n = 0;
  for (let y = 0; y < h; y++) {
    const rowEdge = y < by || y >= h - by;
    for (let x = 0; x < w; x++) {
      if (!rowEdge && x >= bx && x < w - bx) continue;
      const i = (y * w + x) * 4;
      r += data[i];
      g += data[i + 1];
      b += data[i + 2];
      n += 1;
    }
  }
  const R = r / n;
  const G = g / n;
  const B = b / n;
  const luma = luminance(R, G, B);
  const N = NAVY_RANGE;
  const hue = hueOf(R, G, B);
  const ok = R <= N.maxR && G <= N.maxG && B <= N.maxB && B > R + N.minBlueOverRed && B > G && luma <= N.maxLuma && hue !== null && hue >= N.minHue && hue <= N.maxHue;
  return { ok, r: Math.round(R), g: Math.round(G), b: Math.round(B), luma: Math.round(luma * 1000) / 1000, pixels: n };
}

// ── 브라우저: 그림 풀기 · 올리기 ─────────────────────────────

/** base64 → Blob */
export function base64ToBlob(data: string, mime: string): Blob {
  const bin = atob(data);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type: mime });
}

/** Blob → 화소(캔버스에 그려 읽는다). 브라우저 전용 */
export async function blobPixels(blob: Blob): Promise<PixelData> {
  const bitmap = await createImageBitmap(blob);
  try {
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('그림을 읽지 못했습니다.');
    ctx.drawImage(bitmap, 0, 0);
    const d = ctx.getImageData(0, 0, canvas.width, canvas.height);
    canvas.width = 0;
    canvas.height = 0;
    return { data: d.data, width: d.width, height: d.height };
  } finally {
    bitmap.close();
  }
}

/** [이 이미지 대표로 쓰기]: 긴 변 1600px 이하 WebP 로 줄여(EXIF 없음) media 보관함 posts 폴더에 ai-{uuid} 이름으로 올린다(사진 관문이 이 이름만 사진 칸 밖 대표로 받음) */
export async function uploadCover(supabase: SupabaseClient, blob: Blob, centerId: string | null): Promise<Uploaded> {
  const prepared = await resizeImage(blob, MAX_EDGE);
  return uploadPrepared(supabase, prepared, centerId, 'posts', null, AI_COVER_PREFIX);
}
