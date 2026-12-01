/**
 * npm run og — 공유 미리보기 이미지(og:image, 1200×630)를 만든다.
 *
 * 바탕: images/source/v2/O1-share.jpg(시안 V2 네이비 정물, 없으면 images/source/O1-share.jpg 보정본). 그 위에 브랜드명과 한 줄을 사이트 글꼴(fonts/source 원본)로 얹는다.
 * 브라우저(Playwright chromium)로 그려 찍으므로 한글 글꼴이 그대로 들어간다.
 *   public/og/default.jpg   — 통합(기본). 브랜드명 + "수학과 과학, 스스로 묻고 답을 찾습니다"
 *   public/og/{센터 id}.jpg — 센터 페이지. 브랜드명 + 센터명
 * 브랜드명은 src/lib/site.ts 의 BRAND, 센터 목록은 src/data/centers.fallback.json 에서 읽는다.
 * 임시 브랜드명 "WEIZ" 가 바뀌거나 센터가 늘면 다시 실행한다. 처음 한 번: npx playwright install chromium
 */
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import sharp from 'sharp';
import { GRADE } from './images.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'public/og');
const W = 1200;
const H = 630;

const siteTs = await readFile(path.join(ROOT, 'src/lib/site.ts'), 'utf8');
const BRAND = /export const BRAND = '([^']+)'/.exec(siteTs)?.[1];
if (!BRAND) throw new Error('src/lib/site.ts 에서 BRAND 를 읽지 못했습니다.');
const centers = JSON.parse(await readFile(path.join(ROOT, 'src/data/centers.fallback.json'), 'utf8'));

// 색은 src/styles/tokens.css 값을 그대로 읽어 쓴다(이 파일에 색을 따로 적지 않는다).
const tokens = await readFile(path.join(ROOT, 'src/styles/tokens.css'), 'utf8');
const token = (name) => {
  const m = new RegExp(`--${name}:\\s*([^;]+);`).exec(tokens);
  if (!m) throw new Error(`tokens.css 에 --${name} 이 없습니다.`);
  return m[1].trim();
};

// setContent 문서는 file:// 를 읽지 못하므로 글꼴·바탕을 data: 주소로 넣는다.
const dataUrl = async (file, type) => `data:${type};base64,${(await readFile(path.join(ROOT, file))).toString('base64')}`;
// 시안 V2(2026-12-01): 제목·브랜드는 사이트 제목 글꼴(Pretendard Bold), 한 줄은 Pretendard Medium.
const FONTS = {
  'Pretendard-Bold.woff2': await dataUrl('fonts/source/Pretendard-Bold.woff2', 'font/woff2'),
  'Pretendard-Medium.woff2': await dataUrl('fonts/source/Pretendard-Medium.woff2', 'font/woff2'),
};
const font = (file) => FONTS[file];
// 바탕: 시안 V2 네이비 정물(images/source/v2/O1-share.jpg)이 있으면 그것에 흰 글자·골드 선(어두운 칸과 같은 토큰).
// 아직 없으면 디자인 A 정물을 시안 V2 보정(scripts/images.mjs GRADE)으로 임시로 쓰고 네이비 글자.
const V2_BG = path.join(ROOT, 'images/source/v2/O1-share.jpg');
const dark = existsSync(V2_BG);
const bgBuf = dark
  ? await readFile(V2_BG)
  : await sharp(path.join(ROOT, 'images/source/O1-share.jpg'))
      .recomb([[GRADE.wb[0], 0, 0], [0, GRADE.wb[1], 0], [0, 0, GRADE.wb[2]]])
      .linear(GRADE.contrast, -(GRADE.contrast - 1) * 128)
      .jpeg({ quality: 92 })
      .toBuffer();
const bg = `data:image/jpeg;base64,${bgBuf.toString('base64')}`;
const C = dark
  ? { text: token('c-on-dark'), line: token('c-accent-soft'), sub: token('c-on-dark-muted') }
  : { text: token('c-ink'), line: token('c-accent'), sub: token('c-body') };

function page({ title, sub }) {
  return `<!doctype html><html lang="ko"><head><meta charset="utf-8"><style>
@font-face { font-family: 'Disp'; src: url('${font('Pretendard-Bold.woff2')}'); font-weight: 700; }
@font-face { font-family: 'Pre'; src: url('${font('Pretendard-Medium.woff2')}'); font-weight: 500; }
html, body { margin: 0; width: ${W}px; height: ${H}px; }
body { display: grid; place-items: center; background: url('${bg}') center / cover no-repeat; color: ${C.text}; }
.box { text-align: center; }
.brand { font-family: 'Disp'; font-weight: 700; font-size: 84px; letter-spacing: 0.18em; margin-right: -0.18em; line-height: 1; }
.line { width: 56px; height: 2px; margin: 34px auto 30px; background: ${C.line}; }
.title { font-family: 'Disp'; font-weight: 700; font-size: ${title.includes('<br>') ? 44 : 64}px; letter-spacing: -0.03em; line-height: 1.3; }
.sub { margin-top: 18px; font-family: 'Pre'; font-weight: 500; font-size: 24px; color: ${C.sub}; letter-spacing: 0.02em; }
</style></head><body><div class="box">
<div class="brand">${BRAND}</div><div class="line"></div>
<div class="title">${title}</div>${sub ? `<div class="sub">${sub}</div>` : ''}
</div></body></html>`;
}

const jobs = [
  { file: 'default.jpg', title: '수학과 과학,<br>스스로 묻고 답을 찾습니다', sub: centers.map((c) => c.name.replace(/센터$/, '')).join(' · ') },
  ...centers.map((c) => ({ file: `${c.id}.jpg`, title: c.name, sub: '수학 · 과학' })),
];

await mkdir(OUT, { recursive: true });
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
for (const job of jobs) {
  const p = await ctx.newPage();
  await p.setContent(page(job), { waitUntil: 'load' });
  await p.evaluate(() => document.fonts.ready);
  const buf = await p.screenshot({ type: 'jpeg', quality: 84 });
  await writeFile(path.join(OUT, job.file), buf);
  console.log(`public/og/${job.file}  ${(buf.length / 1024).toFixed(1)}KB`);
  await p.close();
}
await browser.close();
