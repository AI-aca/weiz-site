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
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { CELL_SIZES, type BundleCell } from './post-body.ts';
import { isWhitePhoto, WHITE_H, WHITE_W } from './white-photo.ts';

/** 만드는 폭(px). 카드 칸 318~387px × 기기 배율 1~2, 글 화면 대표 이미지 360~960px 를 덮는다. 720: 360 화면 2배에서 묶음 첫 칸(360px)에 꼭 맞는 판 */
export const COVER_WIDTHS = [320, 400, 480, 640, 720, 800, 960, 1280] as const;
/** dist 안 폴더(주소 /_covers/) */
export const COVER_DIR = '_covers';
const QUALITY = 80;
const TIMEOUT_MS = 15_000;
const MAX_BYTES = 20 * 1024 * 1024;
const RASTER = /\.(?:webp|jpe?g|png)$/i;
/** 한 빌드에서 받고 만드는 일의 시간 상한(넘으면 남은 주소는 원본) */
export const BUDGET_MS = 120_000;

export interface CoverCopyOptions {
  /** 운영 저장소 주소(PUBLIC_SUPABASE_URL) — 이 아래 공개 media 칸의 주소만 받는다 */
  supabaseUrl: string | undefined;
  /** 만든 파일을 두는 곳 */
  cacheDir: string;
  /** 만든 파일 이름을 한 줄씩 적는 기록 파일 */
  listFile: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  /** 새로 만드는 일의 시간 상한(기본 BUDGET_MS) */
  budgetMs?: number;
}

export interface CoverCopies {
  /** srcset 값(작은 판들 + 원본 주소 · 원본 폭) */
  srcset: string;
  /** 원본 폭 · 높이(px) */
  width: number;
  height: number;
  /** 글자 자리가 거의 흰 사진(white-photo.ts) — 카드 덮개를 진하게 한다 */
  white: boolean;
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

/**
 * 빌드 사이 캐시 = 받은 바이트의 해시별 기록(PR 327 채점 D1 · 얼굴 가리기 규칙): 원본은 빌드마다 늘 다시 받고, 받은 바이트의 해시가 같을 때만
 * 지난 빌드에서 줄여 둔 판을 다시 쓴다(줄이는 일만 아낀다). 주소만 보고 쓰지 않는다 — 앱은 같은 주소에 덮어쓰지 않지만(admin/media.ts upsert: false ·
 * uuid 이름, 가린 사진도 새 이름으로 올림) 저장소 정책이 관리자 update 를 허용하므로(supabase/storage-policies.sql media_admin_update)
 * 대시보드 · API 로 같은 주소에 가린 사진을 덮어쓸 수 있고, 그때 주소 기록을 믿으면 가리기 전 판이 계속 공개된다.
 */
interface HashRecord {
  hash: string;
  width: number;
  height: number;
  widths: number[];
  white: boolean;
}
const recordFile = (o: CoverCopyOptions, hash: string) => path.join(o.cacheDir, `h-${hash}.json`);
const copyName = (hash: string, w: number) => `${hash}-${w}.webp`;

function readRecord(o: CoverCopyOptions, hash: string): HashRecord | null {
  try {
    const r = JSON.parse(readFileSync(recordFile(o, hash), 'utf8')) as HashRecord;
    // white 가 없는 기록은 흰 사진 판정(2026-12-31) 전의 것 — 다시 잰다(줄여 둔 판은 그대로 쓴다)
    if (r.hash !== hash || !r.widths?.length || typeof r.white !== 'boolean') return null;
    // 만드는 폭(COVER_WIDTHS)이 바뀌었으면 다시 만든다 — 옛 기록을 그대로 쓰면 새 폭이 빌드에 나오지 않는다
    if (r.widths.join() !== COVER_WIDTHS.filter((w) => w < r.width).join()) return null;
    return r.widths.every((w) => existsSync(path.join(o.cacheDir, copyName(r.hash, w)))) ? r : null;
  } catch {
    return null;
  }
}

function toCopies(o: CoverCopyOptions, url: string, r: HashRecord): CoverCopies {
  mkdirSync(path.dirname(o.listFile), { recursive: true });
  appendFileSync(o.listFile, r.widths.map((w) => `${copyName(r.hash, w)}\n`).join(''));
  const parts = r.widths.map((w) => `/${COVER_DIR}/${copyName(r.hash, w)} ${w}w`);
  parts.push(`${url} ${r.width}w`);
  return { srcset: parts.join(', '), width: r.width, height: r.height, white: r.white };
}

/** 빌드 한 번의 셈(빌드 끝에 scripts/build/cover-copies.mjs 가 stats.json 을 읽어 알린다) */
interface Stats {
  cached: number;
  made: number;
  failed: number;
  skipped: number;
  ms: number;
}
const stats = new Map<string, Stats>();
function count(o: CoverCopyOptions, key: keyof Stats, n = 1) {
  const st = stats.get(o.cacheDir) ?? { cached: 0, made: 0, failed: 0, skipped: 0, ms: 0 };
  st[key] += n;
  stats.set(o.cacheDir, st);
  try {
    mkdirSync(o.cacheDir, { recursive: true });
    writeFileSync(path.join(o.cacheDir, 'stats.json'), JSON.stringify(st));
  } catch {
    // 셈은 알림용 — 못 적어도 판은 그대로
  }
}

/** 동시에 받고 줄이는 수(빌드 기계 메모리 · 저장소 부담) */
const PARALLEL = 4;
let running = 0;
const queue: (() => void)[] = [];
async function slot<T>(fn: () => Promise<T>): Promise<T> {
  if (running >= PARALLEL) await new Promise<void>((r) => queue.push(r));
  running += 1;
  try {
    return await fn();
  } finally {
    running -= 1;
    queue.shift()?.();
  }
}
/** 본문 사진에 쓴 시간(ms, cacheDir 마다) — 대표 이미지의 시간 상한에서 뺀다: 본문 사진이 많아도 카드 · 대표 이미지의 작은 판이 밀려나지 않게 */
const bodySpent = new Map<string, number>();
/** 받고 만드는 일의 첫 시작 시각(빌드 한 번 — cacheDir 마다) */
const firstStart = new Map<string, number>();

async function build(url: string, o: CoverCopyOptions): Promise<CoverCopies | null> {
  // 시간 상한: 이 빌드에서 받고 줄이는 일이 budgetMs 를 넘기면 남은 주소는 원본만 쓴다(빌드가 끝없이 길어지지 않게).
  // 캐시가 있어도 받아 해시를 봐야 쓸 수 있으므로 모든 주소가 상한 안에 든다
  const now = Date.now();
  const t0 = firstStart.get(o.cacheDir) ?? now;
  firstStart.set(o.cacheDir, t0);
  if (now - t0 - (bodySpent.get(o.cacheDir) ?? 0) > (o.budgetMs ?? BUDGET_MS)) {
    count(o, 'skipped');
    return null;
  }
  return slot(async () => {
    const began = Date.now();
    try {
      const src = await download(url, o.fetchImpl ?? fetch, o.timeoutMs ?? TIMEOUT_MS);
      if (!src) {
        count(o, 'failed');
        return null;
      }
      const hash = createHash('sha1').update(src).digest('hex').slice(0, 16);
      const cached = readRecord(o, hash);
      if (cached) {
        count(o, 'cached');
        return toCopies(o, url, cached);
      }
      const { default: sharp } = await import('sharp');
      const m = await sharp(src).metadata();
      // 회전 정보(EXIF 5~8)가 있으면 보이는 폭은 높이 쪽이다 — 작은 판도 rotate() 로 똑바로 세운다
      const turned = (m.orientation ?? 1) >= 5;
      const width = (turned ? m.height : m.width) ?? 0;
      const height = (turned ? m.width : m.height) ?? 0;
      const widths = COVER_WIDTHS.filter((w) => w < width);
      if (!widths.length) {
        count(o, 'failed');
        return null;
      }
      mkdirSync(o.cacheDir, { recursive: true });
      for (const w of widths) {
        const file = path.join(o.cacheDir, copyName(hash, w));
        if (!existsSync(file)) writeFileSync(file, await sharp(src).rotate().resize({ width: w }).webp({ quality: QUALITY, effort: 5 }).toBuffer());
      }
      const tiny = await sharp(src).rotate().resize(WHITE_W, WHITE_H, { fit: 'cover' }).flatten({ background: '#ffffff' }).toColourspace('srgb').raw().toBuffer();
      const rec: HashRecord = { hash, width, height, widths: [...widths], white: isWhitePhoto(tiny, 3) };
      writeFileSync(recordFile(o, hash), JSON.stringify(rec));
      count(o, 'made');
      return toCopies(o, url, rec);
    } catch {
      count(o, 'failed');
      return null;
    } finally {
      count(o, 'ms', Date.now() - began);
    }
  });
}

const pending = new Map<string, Promise<CoverCopies | null>>();

/** 주소 하나의 작은 판들(같은 빌드에서 같은 주소는 한 번만 받는다 · 받은 바이트가 지난 빌드와 같으면 줄인 판을 다시 씀). 받을 주소가 아니거나 실패하면 null */
export function coverCopies(url: string | null | undefined, o: CoverCopyOptions): Promise<CoverCopies | null> {
  if (!url || !coverSource(url, o.supabaseUrl)) return Promise.resolve(null);
  // 빌드 한 번 = 기록 파일 하나(시험은 기록 파일을 바꿔 다음 빌드를 흉내 낸다)
  const key = `${o.cacheDir}\n${o.listFile}\n${url}`;
  let p = pending.get(key);
  if (!p) {
    p = build(url, o);
    pending.set(key, p);
  }
  return p;
}

/** 본문 사진 칸 폭(글 본문 읽기 폭 --measure 720px, 좁은 화면은 화면 폭에서 좌우 여백 --gutter 20px 둘을 뺀 폭 — 360px 화면에서 320px) */
export const BODY_IMG_SIZES = '(min-width: 768px) 720px, calc(100vw - 40px)';

/**
 * 그려 둔 본문 HTML 에서 src 가 정확히 url 인 <img>(srcset 없는 것)에 작은 판 srcset · sizes 를 붙인다 — 대표 이미지와 같은 사진이
 * 본문에도 있을 때(글 21 꼴) 본문 그림이 원본(577KB JPEG)을 따로 받지 않게. 빌드 때 그린 정적 글에만 쓴다(브라우저 그리기 · 미리보기는 원본).
 */
export function withBodySrcset(html: string, url: string, srcset: string, sizes = BODY_IMG_SIZES): string {
  if (!html || !url || !srcset || /["<>]/.test(url + srcset + sizes)) return html;
  const tag = `<img src="${url}"`;
  // 그 주소의 <img> 가운데 아직 srcset 이 없는 것만(이미 작은 판 · 다른 판이 있으면 그대로)
  return html.replace(/<img\b[^>]*>/g, (t) => (t.startsWith(tag) && !/\ssrcset=/.test(t) ? `${tag} srcset="${srcset}" sizes="${sizes}"${t.slice(tag.length)}` : t));
}

/** 한 빌드에서 본문 사진의 작은 판에 쓰는 시간 상한(넘으면 남은 글의 본문 사진은 지금 있는 판 · 원본) */
export const BODY_BUDGET_MS = 90_000;
/** 본문 사진 하나: 묶음 칸이면 칸 링크(href = 원본 주소) + 그림, 아니면 그림만 */
const BODY_IMG = /(?:<a class="post-bundle__item post-bundle__item--(\w+)[^"]*" href="([^"]+)"[^>]*>)?<img src="([^"]+)"([^>]*)>/g;

/**
 * 그려 둔 본문 HTML 의 올린 사진마다 빌드 때 만든 작은 판 srcset · sizes 를 붙인다(휴대폰 속도 점검 2026-12-25) — 정적 글에만.
 * 왜: 한 장만 둔 사진과 작은 판(.w800.) 없이 올린 옛 글의 묶음 사진은 휴대폰도 1600px 원본을 받았고(2배 화면 158px 칸에 5배),
 * 작은 판이 있는 묶음도 800px 하나라 158px · 104px 칸에는 2.5~3.8배였다.
 * src 는 그대로 둔다(작은 판을 못 받으면 layouts/Base.astro 가 srcset 을 떼고 src 로 되돌린다). 만들지 못한 사진은 태그를 그대로 둔다.
 */
export async function bodySrcset(html: string, o: CoverCopyOptions, budgetMs = BODY_BUDGET_MS): Promise<string> {
  const original = (m: RegExpMatchArray) => m[2] ?? m[3];
  const urls = [...new Set([...html.matchAll(BODY_IMG)].map(original))].filter((u) => coverSource(u, o.supabaseUrl));
  if (!urls.length) return html;
  const spent = bodySpent.get(o.cacheDir) ?? 0;
  if (spent >= budgetMs) {
    count(o, 'skipped', urls.length);
    return html;
  }
  const began = Date.now();
  const made = new Map(await Promise.all(urls.map(async (u) => [u, (await coverCopies(u, o))?.srcset] as const)));
  bodySpent.set(o.cacheDir, (bodySpent.get(o.cacheDir) ?? 0) + Date.now() - began);
  return html.replace(BODY_IMG, (tag: string, cell: string | undefined, href: string | undefined, src: string, rest: string) => {
    const set = made.get(href ?? src);
    if (!set || /["<>]/.test(set)) return tag;
    const link = tag.slice(0, tag.lastIndexOf('<img '));
    const sizes = cell && Object.hasOwn(CELL_SIZES, cell) ? CELL_SIZES[cell as BundleCell] : BODY_IMG_SIZES;
    return `${link}<img src="${src}" srcset="${set}" sizes="${sizes}"${rest.replace(/ (?:srcset|sizes)="[^"]*"/g, '')}>`;
  });
}

/**
 * 본문 첫 사진을 바로 · 먼저 받게 한다(대표 이미지가 없는 정적 글). 이 사진이 첫 화면의 가장 큰 그림(LCP)인데 lazy 라 배치가 끝난 뒤에야 받기 시작했다.
 * 앞에 글이 길면(text 글자 넘게) 첫 화면 밖이라 그대로 둔다. 나머지 사진은 첫 사진 뒤에 받는다(PostArticle.astro data-photo-hold).
 */
export function firstPhotoFirst(html: string, text = 200): string {
  const at = html.search(/<img\b/);
  if (at < 0 || html.slice(0, at).replace(/<[^>]*>/g, '').length > text) return html;
  return html.slice(0, at) + html.slice(at).replace(/^(<img\b[^>]*) loading="lazy"/, '$1 fetchpriority="high"');
}

/**
 * 대표 이미지가 있는 정적 글: 본문 첫 사진 한 장은 대표 이미지를 기다리지 않게 표시한다(PostArticle.astro data-photo-hold 가 미루지 않음).
 * 뜨자마자 내린 사람이 만나는 빈 칸이 짧아진다(느린 4G 2.0 → 1.8초). 두 장이면 대표 이미지가 2.5초를 넘었다(PR 427 채점).
 */
export const firstPhotoSoon = (html: string): string => html.replace(/(<img\b[^>]*) loading="lazy"/, '$1 loading="lazy" data-soon');

/** 빌드에서 쓰는 곳(node_modules/.cache/weiz-covers) — scripts/build/cover-copies.mjs 와 같은 곳 */
export const COVER_CACHE = path.join(process.cwd(), 'node_modules', '.cache', 'weiz-covers');
export const COVER_LIST = path.join(COVER_CACHE, 'used.txt');

/** 컴포넌트용: 빌드(PROD)에서만 srcset 을 만든다. 개발 서버에서는 /_covers/ 가 없으므로 null */
export async function coverSrcset(url: string | null | undefined): Promise<string | null> {
  // node --test 로 직접 부르면 import.meta.env 가 없다(빌드는 Vite 가 채운다)
  if (!import.meta.env?.PROD) return null;
  const r = await coverCopies(url, buildOptions());
  return r?.srcset ?? null;
}

/** 컴포넌트용: 글자 자리가 거의 흰 대표 이미지인가(coverSrcset 과 같은 받기 한 번). 재지 못했으면 거짓 — 브라우저가 잰다(posts/card-over-white.ts) */
export async function coverWhite(url: string | null | undefined): Promise<boolean> {
  if (!import.meta.env?.PROD) return false;
  return (await coverCopies(url, buildOptions()))?.white ?? false;
}

/** 공유 그림의 형식 · 화질 */
const SHARE_QUALITY = 84;
const JPG = /\.jpe?g$/i;

export interface ShareImage {
  image: string;
  imageWidth?: number;
  imageHeight?: number;
}

/**
 * 공유 미리보기(og:image)에 쓸 그림 — 카카오톡 등은 WebP 미리보기를 못 띄울 수 있어 JPG 로 내보낸다. 화면 · 구조 정보의 그림은 그대로다.
 * 대표 이미지가 JPG 면 그 주소 그대로. WebP · PNG 면 빌드 때 만든 가장 큰 작은 판에서 JPG 를 뽑아 /_covers/ 에 둔다
 * (이름이 원본 바이트의 해시라 같은 주소에 가린 사진을 덮어쓰면 다음 빌드에서 새 파일이 된다. 가로세로 비율 그대로, 자르지 않는다).
 * 만들지 못하면 null — 부르는 쪽은 센터 판(JPG)을 쓴다. 우리 저장소 밖의 주소는 WebP 만 null, 그 밖은 그대로.
 * 크기는 받아 본 것만 적는다(지어 적지 않는다).
 */
export async function shareImage(url: string | null | undefined, o: CoverCopyOptions): Promise<ShareImage | null> {
  if (!url) return null;
  const copies = await coverCopies(url, o);
  if (JPG.test(url)) return copies ? { image: url, imageWidth: copies.width, imageHeight: copies.height } : { image: url };
  const big = [...(copies?.srcset ?? '').matchAll(/\/_covers\/([0-9a-f]+-\d+)\.webp /g)].at(-1)?.[1];
  if (!big) return coverSource(url, o.supabaseUrl) || /\.webp(?:[?#]|$)/i.test(url) ? null : { image: url };
  try {
    const { default: sharp } = await import('sharp');
    const name = `${big}.jpg`;
    const file = path.join(o.cacheDir, name);
    // 이름이 원본 해시라 지난 빌드의 것을 그대로 쓴다. 투명한 PNG 는 흰 바탕에 얹는다(JPG 는 투명이 없어 검게 나온다)
    if (!existsSync(file)) writeFileSync(file, await sharp(readFileSync(path.join(o.cacheDir, `${big}.webp`))).flatten({ background: '#ffffff' }).jpeg({ quality: SHARE_QUALITY, mozjpeg: true }).toBuffer());
    const { width, height } = await sharp(readFileSync(file)).metadata();
    appendFileSync(o.listFile, `${name}\n`);
    return { image: `/${COVER_DIR}/${name}`, imageWidth: width, imageHeight: height };
  } catch {
    return null;
  }
}

/** 글 쪽의 공유 그림 정보(빌드에서만 JPG 를 만든다 — 개발 서버는 원본 주소). 없으면 빈 값 → 레이아웃이 센터 판 · 기본판을 넣는다 */
export async function builtShareImage(url: string | null | undefined, alt: string): Promise<Partial<ShareImage> & { imageAlt?: string }> {
  const r = import.meta.env?.PROD ? await shareImage(url, buildOptions()) : url ? { image: url } : null;
  return r ? { ...r, imageAlt: alt } : {};
}

const buildOptions = (): CoverCopyOptions => ({ supabaseUrl: import.meta.env.PUBLIC_SUPABASE_URL, cacheDir: COVER_CACHE, listFile: COVER_LIST });

/** 글 화면용: 빌드(PROD)에서만 본문 사진에 작은 판을 붙인다(개발 서버는 그대로) */
export async function builtBodySrcset(html: string): Promise<string> {
  return import.meta.env?.PROD ? bodySrcset(html, buildOptions()) : html;
}
