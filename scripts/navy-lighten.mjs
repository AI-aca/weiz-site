/**
 * node scripts/navy-lighten.mjs — 정물 원본(images/source/v2) 가운데 "어두운 남색 배경" 그림만 남색을 사이트 색과 같은 정도로 뺀다.
 *
 * 왜: 원장님 결정(2026-12-18, Item 167) "남색 조금 뺀 것으로 적용, 이미지 색감도 적절히 빼 주세요 — 이미 밝은 톤 이미지는 그냥 둠".
 * 사이트 색 토큰이 #152E58 → #1E3D6E · #234680 → #2E5594 · #1A3563 → #244478 로 옮겨졌다(OKLCH 밝기 +0.055 안팎, 색상 그대로).
 * AI 로 다시 그리지 않고 화소 색만 옮긴다.
 *
 * 방법(OKLab, 화소마다):
 *   - 남색 정도 w = 색상 무게(OKLCH 색상 259° 근처 1, ±45° 밖 0, 채도가 거의 없는 어두운 화소는 0.5) × 밝기 무게(밝기 0.02~0.12 에서 오르고 0.5~0.75 에서 0 으로).
 *   - 밝기 L' = L + 0.055·w, 채도 C' = C·(L'/L)^0.7(새 토큰처럼 채도를 밝기에 맞춰 조금 올림, 1.4 배 상한). 색상은 그대로.
 *   - 골드(색상 ~80°) · 흰색(밝음) · 나무색은 무게가 0 이라 그대로 남는다. 전체 밝기를 한꺼번에 올리지 않는다.
 *   - 고르는 기준: 테두리(가로 · 세로 8%) 평균이 OKLCH 밝기 0.45 미만 · 색상 235°~285° · 채도 0.03 이상인 그림만 옮긴다(밝은 회청 · 아이보리 · 틸은 둔다).
 *
 * 원본: 처음 돌릴 때 원본을 ORIGINAL_DIR(기본 C:/Users/slrud/weiz-qa/design/navy-lighten/original, 환경 변수 NAVY_ORIGINAL_DIR)에 복사해 두고,
 *       언제나 그 원본에서 읽어 images/source/v2 에 쓴다 — 여러 번 돌려도 두 번 빠지지 않는다. 원본은 지우지 않는다.
 * 사용:
 *   node scripts/navy-lighten.mjs --analyze          테두리 색 · 고르기 결과만 표로(파일을 쓰지 않음)
 *   node scripts/navy-lighten.mjs                    옮기기(그 뒤 npm run images · npm run og)
 *   node scripts/navy-lighten.mjs --sheet <폴더>      전 · 후 대조표 PNG(한 장에 여러 그림, 이름표)
 * 실제 수업 사진 · 학생 사진 · 글에 올린 사진 · 로고는 이 폴더(images/source/v2 정물)에 없어서 건드리지 않는다.
 */
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SOURCE_V2 = path.join(ROOT, 'images/source/v2');
/** 사이트에 들어가는 정물 원본: npm run images 표(scripts/images.mjs IMAGES 의 file)와 공유 미리보기(scripts/og.mjs PHOTOS). images.mjs 는 불러오면 바로 돌아서 글자로 읽는다. */
const IMAGE_FILES = [
  ...new Set(
    [
      ...(await readFile(path.join(ROOT, 'scripts/images.mjs'), 'utf8')).matchAll(/file: '([^']+\.jpg)'/g),
      ...(await readFile(path.join(ROOT, 'scripts/og.mjs'), 'utf8')).matchAll(/images\/source\/v2\/([^']+\.jpg)'/g),
    ].map((m) => m[1]),
  ),
].sort();
const ORIGINAL_DIR = process.env.NAVY_ORIGINAL_DIR || 'C:/Users/slrud/weiz-qa/design/navy-lighten/original';

/** 사이트 토큰이 옮긴 만큼(OKLCH 밝기): #152E58 0.306 → #1E3D6E 0.364, #234680 0.400 → #2E5594 0.454 */
export const DELTA_L = 0.055;
const NAVY_HUE = 259;
const HUE_FULL = 25;
const HUE_ZERO = 45;
/** 고르기: 테두리 평균 */
export const PICK = { maxL: 0.45, hueMin: 235, hueMax: 285, minC: 0.03 };

const smooth = (e0, e1, x) => {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};
const s2l = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const l2s = (c) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);

/** sRGB 0~255 → OKLab */
export function toOklab(r, g, b) {
  const R = s2l(r / 255);
  const G = s2l(g / 255);
  const B = s2l(b / 255);
  const l = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B);
  const m = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B);
  const s = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

/** OKLab → sRGB 0~255(잘라 냄) */
export function fromOklab(L, a, b) {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const rgb = [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
  return rgb.map((c) => Math.round(Math.min(1, Math.max(0, l2s(Math.min(1, Math.max(0, c))))) * 255));
}

/** 한 화소의 남색 무게 0~1 */
export function navyWeight(L, C, hue) {
  let wh;
  const d = Math.abs(((hue - NAVY_HUE + 540) % 360) - 180);
  const hueW = 1 - smooth(HUE_FULL, HUE_ZERO, d);
  // 채도가 거의 없으면 색상이 흔들린다: 어두운 무채 화소(그림자)는 반만 올린다.
  const chromaT = smooth(0.012, 0.035, C);
  wh = hueW * chromaT + 0.5 * (1 - chromaT);
  const wl = smooth(0.02, 0.12, L) * (1 - smooth(0.5, 0.75, L));
  return wh * wl;
}

/** 한 화소 옮기기(sRGB 0~255 → sRGB 0~255) */
export function shiftPixel(r, g, b) {
  const [L, a, bb] = toOklab(r, g, b);
  const C = Math.hypot(a, bb);
  const hue = (Math.atan2(bb, a) * 180) / Math.PI;
  const w = navyWeight(L, C, (hue + 360) % 360);
  if (w <= 0) return [r, g, b];
  const L2 = L + DELTA_L * w;
  const k = Math.min(1.4, (L2 / Math.max(L, 1e-4)) ** 0.7);
  return fromOklab(L2, a * k, bb * k);
}

/** 테두리(8%) 평균 OKLCH */
async function edgeStats(file) {
  const { data, info } = await sharp(file).resize(312, null).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width: w, height: h } = info;
  const bx = Math.round(w * 0.08);
  const by = Math.round(h * 0.08);
  let sl = 0;
  let sa = 0;
  let sb = 0;
  let n = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (y >= by && y < h - by && x >= bx && x < w - bx) continue;
      const i = (y * w + x) * 3;
      const [L, a, b] = toOklab(data[i], data[i + 1], data[i + 2]);
      sl += L;
      sa += a;
      sb += b;
      n++;
    }
  }
  const L = sl / n;
  const a = sa / n;
  const b = sb / n;
  return { L, C: Math.hypot(a, b), hue: ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360 };
}

export function isDarkNavy({ L, C, hue }) {
  return L < PICK.maxL && C >= PICK.minC && hue >= PICK.hueMin && hue <= PICK.hueMax;
}

async function shiftFile(src, dest) {
  const { data, info } = await sharp(src).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const out = Buffer.alloc(data.length);
  const cache = new Map();
  for (let i = 0; i < data.length; i += 3) {
    const key = (data[i] << 16) | (data[i + 1] << 8) | data[i + 2];
    let px = cache.get(key);
    if (!px) {
      px = shiftPixel(data[i], data[i + 1], data[i + 2]);
      cache.set(key, px);
    }
    out[i] = px[0];
    out[i + 1] = px[1];
    out[i + 2] = px[2];
  }
  const jpg = await sharp(out, { raw: { width: info.width, height: info.height, channels: 3 } })
    .jpeg({ quality: 92, mozjpeg: true, chromaSubsampling: '4:4:4' })
    .toBuffer();
  await writeFile(dest, jpg);
}

const fmt = (s) => `L ${s.L.toFixed(3)} C ${s.C.toFixed(3)} h ${s.hue.toFixed(0)}`;

async function plan() {
  const rows = [];
  for (const file of IMAGE_FILES) {
    const orig = path.join(ORIGINAL_DIR, file);
    const src = existsSync(orig) ? orig : path.join(SOURCE_V2, file);
    const stats = await edgeStats(src);
    rows.push({ file, src, stats, pick: isDarkNavy(stats) });
  }
  return rows;
}

async function sheet(outDir, rows) {
  await mkdir(outDir, { recursive: true });
  const picked = rows.filter((r) => r.pick);
  const TW = 360;
  const TH = 240;
  const LABEL = 26;
  const PER = 6;
  const pages = [];
  for (let p = 0; p * PER < picked.length; p++) {
    const part = picked.slice(p * PER, p * PER + PER);
    const W = TW * 2 + 30;
    const H = part.length * (TH + LABEL + 12) + 12;
    const comps = [];
    let y = 12;
    for (const r of part) {
      const before = await sharp(r.src).resize(TW, TH, { fit: 'cover' }).toBuffer();
      const after = await sharp(path.join(SOURCE_V2, r.file)).resize(TW, TH, { fit: 'cover' }).toBuffer();
      const label = Buffer.from(
        `<svg width="${W}" height="${LABEL}" xmlns="http://www.w3.org/2000/svg"><text x="10" y="18" font-family="Arial, sans-serif" font-size="15" fill="#111">${r.file} — before (left) / after (right)</text></svg>`,
      );
      comps.push({ input: label, left: 0, top: y });
      comps.push({ input: before, left: 10, top: y + LABEL });
      comps.push({ input: after, left: 20 + TW, top: y + LABEL });
      y += TH + LABEL + 12;
    }
    const name = path.join(outDir, `compare-${String(p + 1).padStart(2, '0')}.png`);
    await sharp({ create: { width: W, height: H, channels: 3, background: '#ffffff' } }).composite(comps).png().toFile(name);
    pages.push(name);
  }
  return pages;
}

async function main() {
  const args = process.argv.slice(2);
  const rows = await plan();
  if (args.includes('--analyze')) {
    for (const r of rows) console.log(`${r.pick ? '옮김' : '둠  '}  ${r.file.padEnd(24)} ${fmt(r.stats)}`);
    console.log(`\n옮김 ${rows.filter((r) => r.pick).length} · 둠 ${rows.filter((r) => !r.pick).length}`);
    return;
  }
  const si = args.indexOf('--sheet');
  if (si >= 0) {
    const pages = await sheet(args[si + 1] || path.join(ORIGINAL_DIR, '..'), rows);
    console.log(pages.join('\n'));
    return;
  }
  await mkdir(ORIGINAL_DIR, { recursive: true });
  for (const r of rows) {
    if (!r.pick) continue;
    const orig = path.join(ORIGINAL_DIR, r.file);
    if (!existsSync(orig)) await copyFile(path.join(SOURCE_V2, r.file), orig);
    await shiftFile(orig, path.join(SOURCE_V2, r.file));
    console.log(`옮김  ${r.file}`);
  }
  console.log(`\n원본: ${ORIGINAL_DIR}. 다음: npm run images · npm run og`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
