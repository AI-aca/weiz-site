/**
 * 올린 사진(대표 이미지 · 카드 사진)의 작은 판을 빌드 때 만든다 — 빌드 전용(Node). 브라우저 스크립트에서 가져오지 않는다.
 *
 * 왜(성능 점검 2026-12-23, /songdo/stories/ 모바일 성능 76 · LCP 4.7초): 카드 그림 칸은 318~387px 인데 대표 이미지는 관리자 화면이
 * 올린 1200~1600px 원본(33~60KB, 옛 JPEG 하나는 590KB)을 Supabase 저장소 주소 그대로 받았다. srcset · sizes 가 없어 휴대폰도 원본을 받고,
 * 저장소가 다른 출처라 연결을 새로 맺고서야 받기 시작했다(LCP 그림 받기 약 2초).
 * 무엇을: 운영 저장소 공개 칸(`${PUBLIC_SUPABASE_URL}/storage/v1/object/public/media/`)의 webp · jpg · png 주소면 빌드 때 받아
 * COVER_WIDTHS 가운데 원본보다 좁은 폭마다 WebP 를 만들어 dist/_covers/ 에 둔다(같은 출처 · 오래 캐시). 파일 이름은 원본 내용의 해시라
 * 같은 주소에 다른 그림이 올라와도 옛 판이 남지 않는다. 그림의 src 는 원본 주소 그대로 두고 srcset 만 붙인다 — 브라우저가 고르는 것은
 * srcset 이고, 목록 새로 고침(client.ts swapCards)이 카드를 견줄 때 쓰는 src 는 그대로라 빌드한 카드를 바꾸지 않는다.
 * 받지 못하거나(시간 초과 · 404 · 그림 아님) 다른 주소면 null — 쪽은 원본 주소만으로 예전처럼 그린다(빌드는 멈추지 않는다).
 * Supabase 의 그림 변환(render/image)은 켜져 있지만 쓰지 않는다: 원본 그림 수로 요금이 붙고, 형식이 Accept 머리글에 따라 바뀐다.
 * 만든 파일 목록은 기록 파일(COVER_LIST)에 적고, 빌드 끝에 scripts/build/cover-copies.mjs 가 dist/_covers/ 로 옮긴다.
 */
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

/** 만드는 폭(px). 카드 칸 318~387px × 기기 배율 1~2, 글 화면 대표 이미지 360~960px 를 덮는다 */
export const COVER_WIDTHS = [320, 480, 640, 960, 1280] as const;
/** dist 안 폴더(주소 /_covers/) */
export const COVER_DIR = '_covers';
const QUALITY = 80;
const TIMEOUT_MS = 15_000;
const MAX_BYTES = 20 * 1024 * 1024;
const RASTER = /\.(?:webp|jpe?g|png)$/i;

export interface CoverCopyOptions {
  /** 운영 저장소 주소(PUBLIC_SUPABASE_URL) — 이 아래 공개 media 칸의 주소만 받는다 */
  supabaseUrl: string | undefined;
  /** 만든 파일을 두는 곳 */
  cacheDir: string;
  /** 만든 파일 이름을 한 줄씩 적는 기록 파일 */
  listFile: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

export interface CoverCopies {
  /** srcset 값(작은 판들 + 원본 주소 · 원본 폭) */
  srcset: string;
  /** 원본 폭 · 높이(px) */
  width: number;
  height: number;
}

/** 받을 수 있는 주소인가: 운영 저장소 공개 media 칸의 webp · jpg · png(쿼리 · 쉼표 · 빈칸 없음) */
export function coverSource(url: string | null | undefined, supabaseUrl: string | undefined): boolean {
  if (!url || !supabaseUrl) return false;
  const base = `${supabaseUrl.replace(/\/+$/, '')}/storage/v1/object/public/media/`;
  if (!url.startsWith(base)) return false;
  const rest = url.slice(base.length);
  return rest.length > 0 && !/[?#,\s]|\.\./.test(rest) && RASTER.test(rest);
}

async function download(url: string, fetchImpl: typeof fetch, timeoutMs: number): Promise<Buffer | null> {
  try {
    const res = await fetchImpl(url, { signal: AbortSignal.timeout(timeoutMs) });
    if (!res.ok || !/^image\//.test(res.headers.get('content-type') ?? '')) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    return buf.length > 0 && buf.length <= MAX_BYTES ? buf : null;
  } catch {
    return null;
  }
}

async function build(url: string, o: CoverCopyOptions): Promise<CoverCopies | null> {
  const src = await download(url, o.fetchImpl ?? fetch, o.timeoutMs ?? TIMEOUT_MS);
  if (!src) return null;
  try {
    const { default: sharp } = await import('sharp');
    const m = await sharp(src).metadata();
    // 회전 정보(EXIF 5~8)가 있으면 보이는 폭은 높이 쪽이다 — 작은 판도 rotate() 로 똑바로 세운다
    const turned = (m.orientation ?? 1) >= 5;
    const meta = { width: (turned ? m.height : m.width) ?? 0, height: (turned ? m.width : m.height) ?? 0 };
    const widths = COVER_WIDTHS.filter((w) => w < meta.width);
    if (!widths.length) return null;
    const hash = createHash('sha1').update(src).digest('hex').slice(0, 16);
    mkdirSync(o.cacheDir, { recursive: true });
    mkdirSync(path.dirname(o.listFile), { recursive: true });
    const parts: string[] = [];
    for (const w of widths) {
      const name = `${hash}-${w}.webp`;
      const file = path.join(o.cacheDir, name);
      if (!existsSync(file)) writeFileSync(file, await sharp(src).rotate().resize({ width: w }).webp({ quality: QUALITY, effort: 5 }).toBuffer());
      appendFileSync(o.listFile, `${name}\n`);
      parts.push(`/${COVER_DIR}/${name} ${w}w`);
    }
    parts.push(`${url} ${meta.width}w`);
    return { srcset: parts.join(', '), width: meta.width, height: meta.height };
  } catch {
    return null;
  }
}

const pending = new Map<string, Promise<CoverCopies | null>>();

/** 주소 하나의 작은 판들(같은 빌드에서 같은 주소는 한 번만 받는다). 받을 주소가 아니거나 실패하면 null */
export function coverCopies(url: string | null | undefined, o: CoverCopyOptions): Promise<CoverCopies | null> {
  if (!url || !coverSource(url, o.supabaseUrl)) return Promise.resolve(null);
  const key = `${o.cacheDir}\n${url}`;
  let p = pending.get(key);
  if (!p) {
    p = build(url, o);
    pending.set(key, p);
  }
  return p;
}

/** 빌드에서 쓰는 곳(node_modules/.cache/weiz-covers) — scripts/build/cover-copies.mjs 와 같은 곳 */
export const COVER_CACHE = path.join(process.cwd(), 'node_modules', '.cache', 'weiz-covers');
export const COVER_LIST = path.join(COVER_CACHE, 'used.txt');

/** 컴포넌트용: 빌드(PROD)에서만 srcset 을 만든다. 개발 서버에서는 /_covers/ 가 없으므로 null */
export async function coverSrcset(url: string | null | undefined): Promise<string | null> {
  // node --test 로 직접 부르면 import.meta.env 가 없다(빌드는 Vite 가 채운다)
  if (!import.meta.env?.PROD) return null;
  const r = await coverCopies(url, { supabaseUrl: import.meta.env.PUBLIC_SUPABASE_URL, cacheDir: COVER_CACHE, listFile: COVER_LIST });
  return r?.srcset ?? null;
}
