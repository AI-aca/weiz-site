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
 * 결과
 *   public/logo/weizmann-{light|dark}-h{40|80|120}.png
 *     머리(SiteHeader · CenterHeader)와 바닥(Footer)이 쓰는 로고. 보이는 크기는 높이 24~40px 이라
 *     가장 큰 40px 기준 1배 · 2배 · 3배(srcset x)까지만 만든다. light = 밝은 바탕용, dark = 남색 바탕용.
 *     WebP 는 만들지 않는다: 색이 적은 로고라 256색 PNG 가 휴대폰이 받는 2 · 3배에서 더 작다(2026-12-15 첫 남색 판으로 측정, 높이 40 · 80 · 120:
 *     PNG 2079 · 4197 · 6438B, WebP q80 1950 · 4612 · 7640B, q90 2362 · 5602 · 9398B, 무손실 3320 · 7710 · 12402B).
 *   public/favicon-32.png · icon-192.png · icon-512.png · apple-touch-icon.png(180) · favicon.ico(32 PNG 를 담은 ICO)
 *     밝은 바탕용 로고를 정사각형 안에 여백을 두고 넣는다(fit contain — 위쪽 가장자리의 W 끝까지 모양을 자르지 않음). apple-touch-icon 은 iOS 가 투명을 검게 칠하므로 흰 바탕.
 *
 * 쓰는 곳: src/components/common/Logo.astro(파일 이름 · width 52 · height 40 이 여기 결과와 같아야 한다), src/layouts/Base.astro(탭 아이콘).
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
  for (const icon of ICONS) {
    const inner = Math.round(icon.size * (1 - icon.pad * 2));
    const mark = await sharp(light)
      .resize({ width: inner, height: inner, fit: 'contain', background: TRANSPARENT, kernel: 'lanczos3' })
      .png()
      .toBuffer();
    const canvas = sharp({
      create: { width: icon.size, height: icon.size, channels: 4, background: icon.bg ?? TRANSPARENT },
    }).composite([{ input: mark, gravity: 'center' }]);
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
