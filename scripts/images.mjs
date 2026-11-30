/**
 * npm run images — 정물 이미지 원본(images/source)을 화면에 쓰는 크기로 잘라 AVIF·WebP 로 만든다.
 *
 * 왜: 원본 JPG 는 장당 0.5–0.7MB 이고 주제 둘레 여백이 넓다. 화면 비율에 맞춰 주제가 꽉 차게 자르고,
 * 화면 폭별 크기(srcset)로 나눠 AVIF·WebP 로 줄이면 첫 화면 이미지가 수십 KB 가 된다(docs/09 성능 예산).
 *
 * - 원본: images/source/*.jpg (재생성용, 배포에 나가지 않는다. 글꼴의 fonts/source 와 같은 방식)
 * - 결과: public/img/{이름}-{폭}.avif · .webp  (자르기·폭은 아래 IMAGES 표)
 *         src/data/image-manifest.json          (이름별 폭 목록·비율 — src/lib/images.ts 가 읽어 srcset 을 만든다)
 * - 원본 해상도가 최대 1376px 라 그보다 크게 만들지 않는다(키우면 흐려지기만 한다). 폭 목록의 최댓값 = 자른 영역의 폭.
 * - 공유 미리보기(og:image)는 글자를 얹어야 해서 따로 만든다: npm run og (scripts/og.mjs).
 *
 * 이미지 바꾸기: images/source 의 파일을 같은 이름으로 바꾸거나 IMAGES 에 줄을 더한 뒤 npm run images.
 * 자르기 crop 은 원본 픽셀 기준 [왼쪽, 위, 폭, 높이].
 */
import { mkdir, readdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SOURCE = path.join(ROOT, 'images/source');
const OUT_DIR = path.join(ROOT, 'public/img');
const MANIFEST = path.join(ROOT, 'src/data/image-manifest.json');

/** 품질: 정물 바탕(아이보리 단색)에 띠가 생기지 않는 선에서 낮춘 값 */
const AVIF = { quality: 52, effort: 6, chromaSubsampling: '4:2:0' };
const WEBP = { quality: 74, effort: 6, smartSubsample: true };

/** @type {{ name: string, file: string, crop: [number, number, number, number], widths: number[], note: string }[]} */
export const IMAGES = [
  // 통합 메인 첫 화면: PC 는 가로판, 휴대폰은 세로판(4:5)
  { name: 'hero-wide', file: 'A1-hero.jpg', crop: [300, 90, 800, 640], widths: [640, 800], note: '황동 컴퍼스·삼각자·연필 (PC 첫 화면)' },
  { name: 'hero-tall', file: 'A5-hero-tall.jpg', crop: [60, 125, 770, 962], widths: [400, 600, 770], note: '같은 정물 세로판 (휴대폰 첫 화면, 4:5)' },
  // 화면 폭 띠(약 2.75:1)
  { name: 'band-hub', file: 'A2-band.jpg', crop: [0, 160, 1376, 500], widths: [800, 1376], note: '유리 기구 띠 (통합 메인)' },
  { name: 'band-center', file: 'A7-band.jpg', crop: [0, 130, 1376, 500], widths: [800, 1376], note: '자·각도기·전개도 띠 (센터 페이지)' },
  // 프로그램 카드(4:3)
  { name: 'program-math', file: 'A3-math.jpg', crop: [330, 100, 880, 660], widths: [480, 880], note: '종이 다면체 (수학 카드)' },
  { name: 'program-science', file: 'A4-science.jpg', crop: [380, 90, 760, 570], widths: [480, 760], note: '프리즘·돋보기 (과학 카드, 예약 칸)' },
  // 센터 첫 화면(4:3) — 센터별 배정은 src/data/visuals.json
  { name: 'center-c1', file: 'C1-center.jpg', crop: [160, 130, 880, 660], widths: [480, 880], note: '황동 혼천의' },
  { name: 'center-c2', file: 'C2-center.jpg', crop: [250, 120, 760, 570], widths: [480, 760], note: '플라스크와 잎' },
  { name: 'center-c3', file: 'C3-center.jpg', crop: [200, 150, 800, 600], widths: [480, 800], note: '나무 주판' },
  { name: 'center-c4', file: 'C4-center.jpg', crop: [230, 150, 720, 540], widths: [480, 720], note: '황동 현미경' },
  { name: 'center-c5', file: 'C5-center.jpg', crop: [200, 100, 840, 630], widths: [480, 840], note: '종이 입체와 컴퍼스' },
  // 글 기본 대표 이미지(3:2) — 분류별 배정은 src/data/visuals.json
  { name: 'post-admission', file: 'P1-admission.jpg', crop: [230, 70, 900, 600], widths: [480, 900], note: '펼친 공책 (입시정보)' },
  { name: 'post-analysis', file: 'P2-analysis.jpg', crop: [240, 85, 900, 600], widths: [480, 900], note: '모눈종이·삼각자 (내신분석·내신 우수자)' },
  { name: 'post-class', file: 'P3-class.jpg', crop: [170, 40, 1080, 720], widths: [480, 1080], note: '비커·종이 (수업 모습)' },
  { name: 'post-notice', file: 'P4-notice.jpg', crop: [270, 90, 810, 540], widths: [480, 810], note: '접은 종이·황동 문진 (공지·행사)' },
];

async function main() {
  await rm(OUT_DIR, { recursive: true, force: true });
  await mkdir(OUT_DIR, { recursive: true });
  const manifest = {};
  const rows = [];
  for (const img of IMAGES) {
    const src = path.join(SOURCE, img.file);
    const meta = await sharp(src).metadata();
    const [left, top, width, height] = img.crop;
    if (left + width > meta.width || top + height > meta.height) {
      throw new Error(`${img.name}: 자르기 영역이 원본(${meta.width}×${meta.height}) 밖입니다.`);
    }
    if (Math.max(...img.widths) > width) throw new Error(`${img.name}: 폭 목록이 자른 폭(${width})보다 큽니다(키우지 않는다).`);
    const sizes = [];
    for (const w of img.widths) {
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
      widths: img.widths,
      bytes: Object.fromEntries(sizes.map((s) => [s.w, { avif: s.avif, webp: s.webp }])),
      source: img.file,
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
