/**
 * node scripts/logo.mjs — 로고 원본(images/source/logo)을 화면에 쓰는 크기로 줄여 public/logo 와 탭 아이콘을 만든다.
 *
 * 로고: 원장님이 준 로고 파일의 빨간색을 홈페이지 남색으로 바꾼 것(원장님 지시 2026-12-15, 색 바꾸기는 총괄이 함).
 *   - weizmann-logo-light-bg.png 밝은 바탕용(원 · 세로 글자 #1A3563, W 흰색 — 원 밖으로 나간 W 끝만 #1A3563, 고리 주황).
 *                                흰 바탕에서 W 끝이 묻혀 잘려 보이지 않게 원장님이 짚어 고친 판(2026-12-15 확정).
 *   - weizmann-logo-dark-bg.png  어두운(남색) 바탕용(원 #2F5AA0, 세로 글자 흰색)
 *   원본은 2400×1859(바탕 투명, 가장자리 여백 없음). 배포에는 나가지 않는다(images/ 는 public 밖).
 *   다시 칠하거나 자르지 않는다 — 크기만 줄인다.
 *
 * 원 + W(작은 자리용, 원장님 결정 2026-12-15 "작은 자리만 옆 글자를 뺀 원 + W 로(다른 것은 그대로)")
 *   원본에서 옆 세로 글자(eizmann)만 투명하게 지우고 남은 부분의 테두리에 맞춰 자른다(markOnly). 원 · 고리 · W 의 픽셀은
 *   한 점도 바꾸지 않는다. 원본에서 원 · 고리 · W(원 밖 W 끝 포함)는 투명 픽셀(alpha 0)로 둘러싸인 한 덩어리이고,
 *   세로 글자 각 자모는 그 덩어리와 떨어진 따로 덩어리다(8방향 이웃, alpha > 0 기준 — 2026-12-15 측정: 가장 큰 덩어리
 *   x 0~1945, 글자 덩어리 x 1783 이상). 가장 큰 덩어리와, 글자 덩어리보다 왼쪽에만 있는 작은 가장자리 조각(고리 · 원의
 *   흐린 가장자리 점)을 남기고 나머지(글자 · 글자 가장자리 조각)를 지운다. 결과 1946×1859.
 *
 * 결과
 *   public/logo/weizmann-mark-light-h{40|80|120}.png  ← 머리(SiteHeader · CenterHeader) · 관리자 머리(AdminLayout)
 *     원 + W 만(밝은 바탕용). 작은 자리(높이 24~40px)에서 옆 글자가 점처럼 뭉개져 뺀다. Logo.astro 의 mark.
 *   public/logo/weizmann-{light|dark}-h{40|80|120}.png  ← 바닥(Footer, dark)과 큰 자리
 *     옆 글자까지 있는 전체 로고. 보이는 크기는 높이 24~40px 이라
 *     가장 큰 40px 기준 1배 · 2배 · 3배(srcset x)까지만 만든다. light = 밝은 바탕용, dark = 남색 바탕용.
 *     WebP 는 만들지 않는다: 색이 적은 로고라 256색 PNG 가 휴대폰이 받는 2 · 3배에서 더 작다(2026-12-15 첫 남색 판으로 측정, 높이 40 · 80 · 120:
 *     PNG 2079 · 4197 · 6438B, WebP q80 1950 · 4612 · 7640B, q90 2362 · 5602 · 9398B, 무손실 3320 · 7710 · 12402B).
 *   public/favicon-32.png · icon-192.png · icon-512.png · apple-touch-icon.png(180) · favicon.ico(32 PNG 를 담은 ICO)
 *     밝은 바탕용 원 + W(옆 글자 뺀 것, 위와 같음)를 정사각형 안에 여백을 두고 넣는다(fit contain — 위쪽 가장자리의 W 끝까지 모양을 자르지 않음). apple-touch-icon 은 iOS 가 투명을 검게 칠하므로 흰 바탕.
 *
 * 규칙: 머리 · 관리자 머리 · 아이콘 = 원 + W, 바닥 = 전체 로고(scripts/check/rules.mjs logo-placement 가 검사).
 * 쓰는 곳: src/components/common/Logo.astro(파일 이름 · width · height(전체 52×40, 원 + W 42×40)가 여기 결과와 같아야 한다), src/layouts/Base.astro(탭 아이콘).
 */
import { mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SOURCE = path.join(ROOT, 'images/source/logo');
const PUBLIC = path.join(ROOT, 'public');
const OUT_DIR = path.join(PUBLIC, 'logo');

const LOGOS = [
  { name: 'light', file: 'weizmann-logo-light-bg.png' },
  { name: 'dark', file: 'weizmann-logo-dark-bg.png' },
];
const HEIGHTS = [40, 80, 120];
const PNG = { compressionLevel: 9, palette: true, quality: 95, effort: 10 };

/** 정사각형 아이콘: 한 변 · 여백 비율 · 바탕(null 이면 투명) */
const ICONS = [
  { file: 'favicon-32.png', size: 32, pad: 0.04, bg: null },
  { file: 'apple-touch-icon.png', size: 180, pad: 0.1, bg: '#ffffff' },
  { file: 'icon-192.png', size: 192, pad: 0.1, bg: null },
  { file: 'icon-512.png', size: 512, pad: 0.1, bg: null },
];

const TRANSPARENT = { r: 0, g: 0, b: 0, alpha: 0 };

/** 글자 덩어리로 보는 최소 픽셀 수(가장자리 흐린 점 조각은 수십 픽셀 이하, 가장 작은 자모 "i" 의 점은 3190) */
const LETTER_MIN = 1000;

/**
 * 원 + W: 옆 세로 글자를 지운(투명) PNG 버퍼와 크기. 남긴 픽셀은 원본 값 그대로다(머리말 "원 + W" 참고).
 * @param {string} file 원본 경로
 */
async function markOnly(file) {
  const { data, info } = await sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width: W, height: H } = info;
  const label = new Int32Array(W * H).fill(-1);
  const comps = [];
  const stack = [];
  for (let s = 0; s < W * H; s += 1) {
    if (data[s * 4 + 3] === 0 || label[s] !== -1) continue;
    const c = { id: comps.length, n: 0, x0: W, y0: H, x1: -1, y1: -1 };
    label[s] = c.id;
    stack.push(s);
    while (stack.length) {
      const p = stack.pop();
      const x = p % W;
      const y = (p - x) / W;
      c.n += 1;
      c.x0 = Math.min(c.x0, x);
      c.x1 = Math.max(c.x1, x);
      c.y0 = Math.min(c.y0, y);
      c.y1 = Math.max(c.y1, y);
      for (let dy = -1; dy <= 1; dy += 1) {
        for (let dx = -1; dx <= 1; dx += 1) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
          const q = ny * W + nx;
          if (label[q] === -1 && data[q * 4 + 3] > 0) {
            label[q] = c.id;
            stack.push(q);
          }
        }
      }
    }
    comps.push(c);
  }
  const main = comps.reduce((a, b) => (b.n > a.n ? b : a));
  const letters = comps.filter((c) => c !== main && c.n >= LETTER_MIN);
  if (letters.length === 0) throw new Error(`${file}: 옆 글자 덩어리를 찾지 못했습니다. 원본이 바뀌었으면 markOnly 를 다시 확인하세요.`);
  const letterLeft = Math.min(...letters.map((c) => c.x0));
  if (main.x0 >= letterLeft || main.x1 >= Math.max(...letters.map((c) => c.x1))) {
    throw new Error(`${file}: 원 덩어리(x ${main.x0}~${main.x1})와 글자(x ${letterLeft}~)의 자리가 예상과 다릅니다.`);
  }
  const keep = new Uint8Array(comps.length);
  for (const c of comps) keep[c.id] = c === main || (c.n < LETTER_MIN && c.x1 < letterLeft) ? 1 : 0;
  let x0 = W;
  let y0 = H;
  let x1 = -1;
  let y1 = -1;
  for (let p = 0; p < W * H; p += 1) {
    if (label[p] === -1) continue;
    if (!keep[label[p]]) {
      data[p * 4] = 0;
      data[p * 4 + 1] = 0;
      data[p * 4 + 2] = 0;
      data[p * 4 + 3] = 0;
      continue;
    }
    const x = p % W;
    const y = (p - x) / W;
    x0 = Math.min(x0, x);
    x1 = Math.max(x1, x);
    y0 = Math.min(y0, y);
    y1 = Math.max(y1, y);
  }
  const png = await sharp(data, { raw: { width: W, height: H, channels: 4 } })
    .extract({ left: x0, top: y0, width: x1 - x0 + 1, height: y1 - y0 + 1 })
    .png()
    .toBuffer({ resolveWithObject: true });
  return { buffer: png.data, width: png.info.width, height: png.info.height, removed: comps.length - keep.reduce((a, b) => a + b, 0) };
}

async function main() {
  await rm(OUT_DIR, { recursive: true, force: true });
  await mkdir(OUT_DIR, { recursive: true });

  for (const logo of LOGOS) {
    const src = path.join(SOURCE, logo.file);
    for (const h of HEIGHTS) {
      const base = sharp(src).resize({ height: h, kernel: 'lanczos3' });
      const out = path.join(OUT_DIR, `weizmann-${logo.name}-h${h}`);
      const png = await base.png(PNG).toFile(`${out}.png`);
      console.log(`${path.relative(ROOT, out)}.png  ${png.width}×${png.height}  ${png.size}B`);
    }
  }

  const light = path.join(SOURCE, LOGOS[0].file);
  const mark = await markOnly(light);
  console.log(`원 + W: ${mark.width}×${mark.height}(옆 글자 덩어리 ${mark.removed}개 지움)`);
  for (const h of HEIGHTS) {
    const out = path.join(OUT_DIR, `weizmann-mark-light-h${h}`);
    const png = await sharp(mark.buffer).resize({ height: h, kernel: 'lanczos3' }).png(PNG).toFile(`${out}.png`);
    console.log(`${path.relative(ROOT, out)}.png  ${png.width}×${png.height}  ${png.size}B`);
  }

  for (const icon of ICONS) {
    const inner = Math.round(icon.size * (1 - icon.pad * 2));
    const iconMark = await sharp(mark.buffer)
      .resize({ width: inner, height: inner, fit: 'contain', background: TRANSPARENT, kernel: 'lanczos3' })
      .png()
      .toBuffer();
    const canvas = sharp({
      create: { width: icon.size, height: icon.size, channels: 4, background: icon.bg ?? TRANSPARENT },
    }).composite([{ input: iconMark, gravity: 'center' }]);
    const info = await canvas.png(PNG).toFile(path.join(PUBLIC, icon.file));
    console.log(`public/${icon.file}  ${info.width}×${info.height}  ${info.size}B`);
  }

  // favicon.ico: 32px PNG 하나를 담은 ICO(브라우저가 링크 없이 /favicon.ico 를 찾을 때 · RSS 등 HTML 밖 주소용)
  const png32 = await sharp(path.join(PUBLIC, 'favicon-32.png')).png().toBuffer();
  const header = Buffer.alloc(22);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // type: icon
  header.writeUInt16LE(1, 4); // count
  header.writeUInt8(32, 6); // width
  header.writeUInt8(32, 7); // height
  header.writeUInt8(0, 8); // palette
  header.writeUInt8(0, 9); // reserved
  header.writeUInt16LE(1, 10); // planes
  header.writeUInt16LE(32, 12); // bpp
  header.writeUInt32LE(png32.length, 14); // size
  header.writeUInt32LE(22, 18); // offset
  const ico = Buffer.concat([header, png32]);
  await writeFile(path.join(PUBLIC, 'favicon.ico'), ico);
  console.log(`public/favicon.ico  32×32  ${ico.length}B`);
}

await main();
