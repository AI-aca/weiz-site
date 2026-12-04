/**
 * npm run images — 정물 이미지 원본(images/source)을 화면에 쓰는 크기로 잘라 AVIF·WebP 로 만든다.
 *
 * 왜: 원본 JPG 는 장당 0.5–0.7MB 이고 주제 둘레 여백이 넓다. 화면 비율에 맞춰 주제가 꽉 차게 자르고,
 * 화면 폭별 크기(srcset)로 나눠 AVIF·WebP 로 줄이면 첫 화면 이미지가 수십 KB 가 된다(docs/09 성능 예산).
 *
 * - 원본: images/source/v2/*.jpg — 색·글꼴 시안 V2(원장님 결정 2026-12-01)의 네이비 배경 정물(재생성용, 배포에 나가지 않는다).
 *         디자인 A 아이보리 정물 원본과 그 임시 보정 경로는 원장님 결정(2026-12-05)으로 지웠다(git 이력에 있다).
 *         V2 원본이 하나라도 없으면 없는 파일 목록을 알리고 멈춘다.
 * - 결과: public/img/{이름}-{폭}.avif · .webp  (자르기·폭은 아래 IMAGES 표)
 *         src/data/image-manifest.json          (이름별 폭 목록·비율 — src/lib/images.ts 가 읽어 srcset 을 만든다)
 * - 원본 해상도가 최대 1376px 라 그보다 크게 만들지 않는다(키우면 흐려지기만 한다).
 * - 공유 미리보기(og:image)는 글자를 얹어야 해서 따로 만든다: npm run og (scripts/og.mjs).
 *
 * 이미지 바꾸기: images/source/v2 에 v2.file 이름으로 넣고 npm run images.
 * 자르기 crop 은 원본 픽셀 기준 [왼쪽, 위, 폭, 높이]. v2.crop 대신 v2.fit(비율·배율)을 주면 가운데를 그 비율로 자른다.
 */
import { existsSync } from 'node:fs';
import { mkdir, readdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SOURCE = path.join(ROOT, 'images/source');
const SOURCE_V2 = path.join(SOURCE, 'v2');
const OUT_DIR = path.join(ROOT, 'public/img');
const MANIFEST = path.join(ROOT, 'src/data/image-manifest.json');

/** 품질: 네이비 바탕의 어두운 그러데이션에 띠가 생기지 않는 선에서 낮춘 값(디자인 A 아이보리 때와 같은 값으로 시작) */
const AVIF = { quality: 52, effort: 6, chromaSubsampling: '4:2:0' };
const WEBP = { quality: 74, effort: 6, smartSubsample: true };

/**
 * @typedef {[number, number, number, number]} Crop
 * @type {{ name: string, v2: { file: string, crop?: Crop, fit?: { ratio: [number, number], scale: number } }, widths: number[], note: string }[]}
 *   v2   : 시안 V2 원본(images/source/v2)과 자르기
 */
export const IMAGES = [
  // 통합 메인 첫 화면: PC 는 가로판(5:4), 휴대폰은 세로판(4:5)
  { name: 'hero-wide', v2: { file: 'V2-hero-wide.jpg', crop: [290, 64, 800, 640] }, widths: [640, 800], note: '네이비 위 황동 컴퍼스·자·연필 (PC 첫 화면)' },
  { name: 'hero-tall', v2: { file: 'V2-hero-tall.jpg', crop: [70, 120, 770, 962] }, widths: [400, 600, 770], note: '같은 정물 세로판 (휴대폰 첫 화면, 4:5)' },
  // 화면 폭 띠(약 2.75:1)
  { name: 'band-hub', v2: { file: 'N1-band-hub.jpg', crop: [0, 180, 1376, 500] }, widths: [800, 1376], note: '유리 기구 띠 (통합 메인)' },
  { name: 'band-center', v2: { file: 'N2-band-center.jpg', crop: [0, 134, 1376, 500] }, widths: [800, 1376], note: '각도기·자·전개도 띠 (센터 페이지)' },
  // 프로그램 카드(4:3)
  { name: 'program-math', v2: { file: 'N3-math-card.jpg', fit: { ratio: [4, 3], scale: 0.9 } }, widths: [480, 880], note: '종이 다면체와 황동 구슬 (수학 카드)' },
  { name: 'program-science', v2: { file: 'V2-card.jpg', fit: { ratio: [4, 3], scale: 0.9 } }, widths: [480, 880], note: '플라스크와 프리즘 (과학 카드)' },
  // 통합 메인 예약 칸(4:3)
  { name: 'reserve', v2: { file: 'N4-reserve.jpg', fit: { ratio: [4, 3], scale: 0.9 } }, widths: [480, 880], note: '돋보기와 프리즘 (예약 칸)' },
  // 센터 첫 화면(4:3) — 센터별 배정은 src/data/visuals.json
  { name: 'center-c1', v2: { file: 'C1-center.jpg', fit: { ratio: [4, 3], scale: 0.9 } }, widths: [480, 880], note: '황동 혼천의' },
  { name: 'center-c2', v2: { file: 'C2-center.jpg', fit: { ratio: [4, 3], scale: 0.9 } }, widths: [480, 760], note: '플라스크와 잎' },
  { name: 'center-c3', v2: { file: 'C3-center.jpg', fit: { ratio: [4, 3], scale: 0.9 } }, widths: [480, 800], note: '나무 주판' },
  { name: 'center-c4', v2: { file: 'C4-center.jpg', fit: { ratio: [4, 3], scale: 0.9 } }, widths: [480, 720], note: '황동 현미경' },
  { name: 'center-c5', v2: { file: 'C5-center.jpg', fit: { ratio: [4, 3], scale: 0.9 } }, widths: [480, 840], note: '종이 입체와 컴퍼스' },
  // 글 기본 대표 이미지(3:2) — 분류별 배정은 src/data/visuals.json
  { name: 'post-admission', v2: { file: 'P1-admission.jpg', fit: { ratio: [3, 2], scale: 0.9 } }, widths: [480, 900], note: '입시정보' },
  { name: 'post-analysis', v2: { file: 'P2-analysis.jpg', fit: { ratio: [3, 2], scale: 0.9 } }, widths: [480, 900], note: '내신분석·내신 우수자' },
  { name: 'post-class', v2: { file: 'P3-class.jpg', fit: { ratio: [3, 2], scale: 0.9 } }, widths: [480, 900], note: '수업 모습·그 밖의 센터 이야기' },
  { name: 'post-notice', v2: { file: 'P4-notice.jpg', fit: { ratio: [3, 2], scale: 0.9 } }, widths: [480, 810], note: '공지' },
  { name: 'post-event', v2: { file: 'P5-event.jpg', fit: { ratio: [3, 2], scale: 0.9 } }, widths: [480, 810], note: '행사' },
];

/** 원본 가운데를 ratio 비율로, 들어가는 가장 큰 크기의 scale 배만큼 자른다. */
function fitCrop(meta, { ratio: [rw, rh], scale }) {
  const full = Math.min(meta.width / rw, meta.height / rh);
  const w = Math.round(full * rw * scale);
  const h = Math.round((w * rh) / rw);
  return [Math.round((meta.width - w) / 2), Math.round((meta.height - h) / 2), w, h];
}

async function main() {
  // 원본이 하나라도 없으면 결과물을 지우기 전에 없는 파일을 모두 알리고 멈춘다(대신 쓸 원본은 없다).
  const missing = [...new Set(IMAGES.map((img) => img.v2.file))].filter((file) => !existsSync(path.join(SOURCE_V2, file)));
  if (missing.length) {
    throw new Error(`시안 V2 원본이 없습니다(images/source/v2): ${missing.join(', ')}. 원본을 넣고 다시 실행하세요.`);
  }
  await rm(OUT_DIR, { recursive: true, force: true });
  await mkdir(OUT_DIR, { recursive: true });
  const manifest = {};
  const rows = [];
  for (const img of IMAGES) {
    const src = path.join(SOURCE_V2, img.v2.file);
    const meta = await sharp(src).metadata();
    const crop = img.v2.crop ?? fitCrop(meta, img.v2.fit);
    const [left, top, width, height] = crop;
    if (left < 0 || top < 0 || left + width > meta.width || top + height > meta.height) {
      throw new Error(`${img.name}: 자르기 영역이 원본(${meta.width}×${meta.height}) 밖입니다.`);
    }
    const widths = img.widths.filter((w) => w <= width);
    if (widths.length === 0) throw new Error(`${img.name}: 자른 폭(${width})보다 작은 폭이 없습니다(키우지 않는다).`);
    if (widths.length < img.widths.length) widths.push(width);
    const sizes = [];
    for (const w of widths) {
      const h = Math.round((w * height) / width);
      const base = sharp(src).extract({ left, top, width, height }).resize(w, h, { kernel: 'lanczos3' });
      const avif = await base.clone().avif(AVIF).toBuffer();
      const webp = await base.clone().webp(WEBP).toBuffer();
      await writeFile(path.join(OUT_DIR, `${img.name}-${w}.avif`), avif);
      await writeFile(path.join(OUT_DIR, `${img.name}-${w}.webp`), webp);
      sizes.push({ w, h, avif: avif.length, webp: webp.length });
      rows.push(`${img.name}-${w}  ${w}×${h}  avif ${(avif.length / 1024).toFixed(1)}KB  webp ${(webp.length / 1024).toFixed(1)}KB`);
    }
    manifest[img.name] = {
      ratio: [width, height],
      widths,
      bytes: Object.fromEntries(sizes.map((s) => [s.w, { avif: s.avif, webp: s.webp }])),
      source: `v2/${img.v2.file}`,
      note: img.note,
    };
  }
  await writeFile(
    MANIFEST,
    `${JSON.stringify({ $comment: 'npm run images 가 만든다(scripts/images.mjs). 직접 고치지 않는다.', images: manifest }, null, 2)}\n`,
  );
  const files = await readdir(OUT_DIR);
  console.log(rows.join('\n'));
  console.log(`\n${files.length}개 파일 → public/img, 목록 → src/data/image-manifest.json`);
}

await main();
