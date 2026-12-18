/**
 * npm run og — 공유 미리보기 이미지(og:image, 1200×630)를 만든다.
 *
 * 시안 G(2026-12-11 확정): 통합 메인 첫 화면과 같은 문법 — 네이비 그라데이션 바탕, 왼쪽에 브랜드명 · 골드 선 · 제목 · 한 줄,
 * 오른쪽에 수학 · 과학 사진 칸 두 장(둥근 모서리 + 흰 16% 가는 테두리, 사진은 첫 화면 카드와 같은 원본).
 * 사진 원본: images/source/v2/V2-hero-wide.jpg(수학), N1-band-hub.jpg(과학). 없으면 오류로 멈춘다. 사람 · 다른 로고 없는 정물이다.
 * 브라우저(Playwright chromium)로 그려 찍으므로 한글 글꼴이 그대로 들어간다.
 *   public/og/default.jpg   — 통합(기본). 브랜드명 + "수학과 과학, 스스로 묻고 답을 찾습니다" + 보이는 센터 이름
 *   public/og/{센터 id}.jpg — 보이는 센터 페이지. 브랜드명 + 센터명
 * 브랜드명은 src/lib/site.ts 의 BRAND, 센터 목록은 src/data/centers.fallback.json 에서 읽는다.
 * 감춘 센터(is_visible: false, 예: 산본)는 기본판 센터 이름에 넣지 않고 센터판도 새로 만들지 않는다(있던 파일은 지우지 않고 그대로 둔다).
 * 다시 켜면 이 스크립트를 다시 실행한다. 브랜드명이 바뀌거나 센터가 늘 때도. 처음 한 번: npx playwright install chromium
 *
 *   node scripts/og.mjs --only sanbon  — 그 센터판만 다시 만든다(감춘 센터도 — 바탕 톤이 바뀌었을 때 다시 켤 날을 위해 원본을 맞춰 둔다,
 *                                        빌드 결과에서는 scripts/build/hidden-centers.mjs 가 여전히 뺀다). 기본판 · 다른 센터판은 건드리지 않는다.
 */
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'public/og');
const W = 1200;
const H = 630;

const siteTs = await readFile(path.join(ROOT, 'src/lib/site.ts'), 'utf8');
const BRAND = /export const BRAND = '([^']+)'/.exec(siteTs)?.[1];
if (!BRAND) throw new Error('src/lib/site.ts 에서 BRAND 를 읽지 못했습니다.');
// 보이는 센터만(src/lib/centers.ts 와 같은 기준: is_visible 이 false 가 아니면 보인다)
const allCenters = JSON.parse(await readFile(path.join(ROOT, 'src/data/centers.fallback.json'), 'utf8'));
const centers = allCenters.filter((c) => c.is_visible !== false);
const onlyAt = process.argv.indexOf('--only');
const ONLY = onlyAt >= 0 ? (process.argv[onlyAt + 1] ?? '').split(',').filter(Boolean) : null;
if (ONLY) {
  const unknown = ONLY.filter((id) => !allCenters.some((c) => c.id === id));
  if (!ONLY.length || unknown.length) throw new Error(`--only 에 모르는 센터: ${unknown.join(', ') || '(비어 있음)'}`);
}

// 색은 src/styles/tokens.css 값을 그대로 읽어 쓴다(이 파일에 색을 따로 적지 않는다).
const tokens = await readFile(path.join(ROOT, 'src/styles/tokens.css'), 'utf8');
const token = (name) => {
  const m = new RegExp(`--${name}:\\s*([^;]+);`).exec(tokens);
  if (!m) throw new Error(`tokens.css 에 --${name} 이 없습니다.`);
  return m[1].replace(/\/\*.*?\*\//g, '').trim();
};
// 아래 이름들은 그 값이 다른 토큰(var(--…))을 쓰므로 한꺼번에 :root 에 넣는다.
const VARS = ['c-ink', 'c-on-dark', 'c-on-dark-muted', 'c-accent-soft', 'c-gold', 'c-navy-from', 'c-navy-to', 'c-on-dark-line', 'c-photo-shade', 'c-photo-clear', 'g-navy', 'radius-img', 'radius-pill'];
const rootVars = VARS.map((n) => `--${n}: ${token(n)};`).join(' ');

// setContent 문서는 file:// 를 읽지 못하므로 글꼴 · 사진을 data: 주소로 넣는다.
const dataUrl = async (file, type) => `data:${type};base64,${(await readFile(path.join(ROOT, file))).toString('base64')}`;
// 제목 · 브랜드는 사이트 제목 글꼴(Pretendard Bold), 한 줄은 Pretendard Medium.
const FONTS = {
  bold: await dataUrl('fonts/source/Pretendard-Bold.woff2', 'font/woff2'),
  medium: await dataUrl('fonts/source/Pretendard-Medium.woff2', 'font/woff2'),
};
const PHOTOS = { math: 'images/source/v2/V2-hero-wide.jpg', science: 'images/source/v2/N1-band-hub.jpg' };
for (const f of Object.values(PHOTOS)) {
  if (!existsSync(path.join(ROOT, f))) throw new Error(`사진 원본이 없습니다: ${f}. 원본을 넣고 다시 실행하세요.`);
}
const photo = { math: await dataUrl(PHOTOS.math, 'image/jpeg'), science: await dataUrl(PHOTOS.science, 'image/jpeg') };

function page({ title, sub }) {
  return `<!doctype html><html lang="ko"><head><meta charset="utf-8"><style>
@font-face { font-family: 'Disp'; src: url('${FONTS.bold}'); font-weight: 700; }
@font-face { font-family: 'Pre'; src: url('${FONTS.medium}'); font-weight: 500; }
:root { ${rootVars} }
html, body { margin: 0; width: ${W}px; height: ${H}px; }
body { display: grid; grid-template-columns: minmax(0, 1fr) 420px; align-items: center; gap: 48px; box-sizing: border-box; padding: 0 64px 0 80px; background: var(--g-navy); color: var(--c-on-dark); }
.label { display: inline-block; padding: 8px 18px; border-radius: var(--radius-pill); background: var(--c-gold); color: var(--c-ink); font-family: 'Disp'; font-weight: 700; font-size: 18px; letter-spacing: 0.04em; }
.brand { margin-top: 26px; font-family: 'Disp'; font-weight: 700; font-size: 60px; letter-spacing: 0.14em; line-height: 1; }
.line { width: 56px; height: 3px; margin: 30px 0 28px; background: var(--c-accent-soft); }
.title { font-family: 'Disp'; font-weight: 700; font-size: ${title.includes('<br>') ? 46 : 64}px; letter-spacing: -0.03em; line-height: 1.3; white-space: nowrap; }
.title em { font-style: normal; color: var(--c-accent-soft); }
.sub { margin-top: 20px; font-family: 'Pre'; font-weight: 500; font-size: 24px; color: var(--c-on-dark-muted); letter-spacing: 0.02em; white-space: nowrap; }
.cards { display: grid; gap: 16px; }
.card { position: relative; height: 228px; overflow: hidden; border: 1px solid var(--c-on-dark-line); border-radius: var(--radius-img); background: var(--c-navy-from) center / cover no-repeat; }
.card::after { content: ''; position: absolute; inset: 0; background: linear-gradient(180deg, var(--c-photo-clear) 45%, var(--c-photo-shade) 100%); }
.card span { position: absolute; left: 20px; bottom: 16px; z-index: 1; font-family: 'Disp'; font-weight: 700; font-size: 22px; }
</style></head><body>
<div><span class="label">Mathematics &amp; Science</span><div class="brand">${BRAND}</div><div class="line"></div>
<div class="title">${title}</div>${sub ? `<div class="sub">${sub}</div>` : ''}</div>
<div class="cards"><div class="card" style="background-image: url('${photo.math}')"><span>수학</span></div><div class="card" style="background-image: url('${photo.science}')"><span>과학</span></div></div>
</body></html>`;
}

const centerJob = (c) => ({ file: `${c.id}.jpg`, title: c.name, sub: '수학 · 과학' });
const jobs = ONLY
  ? allCenters.filter((c) => ONLY.includes(c.id)).map(centerJob)
  : [{ file: 'default.jpg', title: '수학과 과학,<br>스스로 <em>묻고</em> 답을 찾습니다', sub: centers.map((c) => c.name.replace(/센터$/, '')).join(' · ') }, ...centers.map(centerJob)];

await mkdir(OUT, { recursive: true });
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
for (const job of jobs) {
  const p = await ctx.newPage();
  await p.setContent(page(job), { waitUntil: 'load' });
  await p.evaluate(() => document.fonts.ready);
  // 글자 잘림 검사: 글이 왼쪽 칸 폭을 넘거나(줄바꿈 없음) 화면 위아래 밖으로 나가면 멈춘다
  const clip = await p.evaluate(() =>
    [...document.querySelectorAll('.label, .brand, .title, .sub')]
      .filter((e) => {
        const r = e.getBoundingClientRect();
        return e.scrollWidth > e.clientWidth || r.top < 0 || r.bottom > innerHeight;
      })
      .map((e) => e.textContent),
  );
  if (clip.length) throw new Error(`${job.file}: 글자가 칸을 넘음 — ${clip.join(' / ')}`);
  const buf = await p.screenshot({ type: 'jpeg', quality: 84 });
  await writeFile(path.join(OUT, job.file), buf);
  console.log(`public/og/${job.file}  ${(buf.length / 1024).toFixed(1)}KB`);
  await p.close();
}
await browser.close();
