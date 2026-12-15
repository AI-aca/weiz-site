/**
 * 수업 살펴보기 사진 읽기 관문(수업 살펴보기 계획서 Kc7Lq2Wx9Tn4Rb8 6-2 "사진 보내는 법", 9-2). 순수 모듈(읽기 함수는 받아 씀).
 *
 * "가린 뒤에만 AI 로 간다"를 구조로 지킨다:
 *   1. 화면은 사진을 다시 올리지 않고 공개 주소만 보낸다. 서버는 그 주소가 이 프로젝트 저장소(media 버킷) 공개 주소이고,
 *      경로가 관리자 화면이 올리는 꼴 그대로({센터}/posts/{연도}/{uuid}.webp|jpg — src/lib/admin/media.ts mediaPath)일 때만 받는다.
 *      다른 호스트 · 다른 버킷 · 다른 센터 폴더 · 물음표 · 퍼센트 · 점 두 개 · 대문자 같은 변형은 모두 거절한다.
 *      사진을 읽을 때도 그 주소로 fetch 하지 않고, 검사한 경로만 저장소 읽기 함수(deps.photo — 부른 사람 접속, RLS)에 넘긴다.
 *      그래서 바깥 주소로 나가는 요청이 생길 길이 없다.
 *   2. 저장된 글의 가림 기록(posts.template_data.photo_checks — 가리기 화면을 거쳐 올린 사진마다 한 줄)에 같은 주소 줄이 있고,
 *      그 줄이 가림 기록 모양(isPhotoCheck — src/lib/admin/editor/mask/record.ts 와 같은 규칙)일 때만 읽는다.
 *   3. 장수 12(CLASS_LOOK_LIMITS.photosMax) · 장마다 PHOTO_MAX_BYTES · 합 PHOTOS_MAX_BYTES, 파일 첫 바이트로 WebP · JPEG 인지 본다.
 *   사진은 호출 1(step first)에서만 읽는다. 호출 2 · 다시 만들기는 1 · 2 만 다시 보고(주소 · 기록) 읽지 않는다.
 */

/** 공개 주소 앞부분: {SUPABASE_URL}/storage/v1/object/public/media/ */
export const MEDIA_PUBLIC_PATH = '/storage/v1/object/public/media/';

/** 사진 하나 용량 상한(올릴 때 긴 변 1600px WebP 0.82 — 보통 수백 KB, JPEG 대체도 넉넉히) */
export const PHOTO_MAX_BYTES = 2 * 1024 * 1024;
/** 한 번에 보내는 사진 합(제미나이 요청 본문 상한 20MB 안 — base64 로 4/3 배가 된다) */
export const PHOTOS_MAX_BYTES = 12 * 1024 * 1024;

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';

/** 저장소 공개 주소 앞부분(끝 슬래시 포함). SUPABASE_URL 이 비었거나 이상하면 null(사진을 받지 않음) */
export function mediaBase(supabaseUrl: string): string | null {
  const u = (supabaseUrl ?? '').trim().replace(/\/+$/, '');
  if (!/^https:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(u) && !/^http:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?$/i.test(u)) return null;
  return `${u}${MEDIA_PUBLIC_PATH}`;
}

/**
 * 공개 주소 → 버킷 안 경로. 이 센터 폴더의 posts 사진 꼴이 아니면 null.
 * folder = 글의 center_id(수업 살펴보기는 센터 글만).
 */
export function photoPath(url: string, base: string | null, folder: string): string | null {
  if (!base || typeof url !== 'string' || !url.startsWith(base)) return null;
  const path = url.slice(base.length);
  if (!/^[a-z0-9_-]{1,40}$/.test(folder)) return null;
  const re = new RegExp(`^${folder}/posts/[0-9]{4}/${UUID}\\.(?:webp|jpg)$`);
  return re.test(path) ? path : null;
}

/** 가림 기록 한 줄(record.ts PhotoCheck 와 같은 모양) */
export interface PhotoCheckRow {
  url: string;
  faces: number;
  boxes: number;
  auto: number;
  none: boolean;
}

const count = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 10000;

/** 가림 기록 모양인가(src/lib/admin/editor/mask/record.ts isPhotoCheck 와 같은 규칙 — 시험이 둘을 맞댄다) */
export function isPhotoCheck(v: unknown): v is PhotoCheckRow {
  if (!v || typeof v !== 'object') return false;
  const o = v as Record<string, unknown>;
  if (typeof o.url !== 'string' || !o.url) return false;
  if (!count(o.faces) || !count(o.boxes) || !count(o.auto) || typeof o.none !== 'boolean') return false;
  if (o.auto > o.faces) return false;
  return o.none === (o.faces + o.boxes === 0);
}

export type GateResult = { ok: true; paths: string[]; checks: PhotoCheckRow[] } | { ok: false; code: 'look_photo_url' | 'look_photo_unchecked' };

/**
 * 관문 1 · 2: 주소마다 경로를 얻고, 저장된 가림 기록(savedChecks — 글의 template_data.photo_checks)에 그 주소 줄이 있는지 본다.
 * 하나라도 아니면 전체를 거절한다(사진을 하나도 읽지 않는다).
 */
export function photoGate(urls: readonly string[], base: string | null, folder: string, savedChecks: unknown): GateResult {
  const rows = Array.isArray(savedChecks) ? savedChecks.filter(isPhotoCheck) : [];
  const paths: string[] = [];
  const checks: PhotoCheckRow[] = [];
  for (const url of urls) {
    const path = photoPath(url, base, folder);
    if (!path) return { ok: false, code: 'look_photo_url' };
    const row = rows.find((r) => r.url === url);
    if (!row) return { ok: false, code: 'look_photo_unchecked' };
    paths.push(path);
    checks.push({ url: row.url, faces: row.faces, boxes: row.boxes, auto: row.auto, none: row.none });
  }
  return { ok: true, paths, checks };
}

/** 파일 첫 바이트 → 형식. WebP(RIFF....WEBP) · JPEG(FF D8 FF)만 */
export function sniffImage(b: Uint8Array): 'image/webp' | 'image/jpeg' | null {
  if (b.length >= 12 && b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return 'image/webp';
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  return null;
}

/** base64(btoa — Deno · Node 모두 있음). 큰 배열은 조각으로 */
export function toBase64(b: Uint8Array): string {
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
}

/** 제미나이 요청에 넣는 사진 조각 */
export interface PhotoPart {
  n: number;
  mime: 'image/webp' | 'image/jpeg';
  data: string;
  bytes: number;
}

export type ReadResult = { ok: true; parts: PhotoPart[]; bytes: number } | { ok: false; code: 'look_photo_read' | 'look_photo_big' | 'look_photo_type' };

/** 관문 3: 검사한 경로만 읽는다(read 는 저장소 읽기 — 실패면 null). 차례대로, 상한을 넘으면 거기서 멈춘다 */
export async function readPhotos(paths: readonly string[], read: (path: string) => Promise<Uint8Array | null>): Promise<ReadResult> {
  const parts: PhotoPart[] = [];
  let total = 0;
  for (let i = 0; i < paths.length; i += 1) {
    let bytes: Uint8Array | null;
    try {
      bytes = await read(paths[i]);
    } catch {
      bytes = null;
    }
    if (!bytes || bytes.length === 0) return { ok: false, code: 'look_photo_read' };
    if (bytes.length > PHOTO_MAX_BYTES) return { ok: false, code: 'look_photo_big' };
    total += bytes.length;
    if (total > PHOTOS_MAX_BYTES) return { ok: false, code: 'look_photo_big' };
    const mime = sniffImage(bytes);
    if (!mime) return { ok: false, code: 'look_photo_type' };
    parts.push({ n: i + 1, mime, data: toBase64(bytes), bytes: bytes.length });
  }
  return { ok: true, parts, bytes: total };
}
