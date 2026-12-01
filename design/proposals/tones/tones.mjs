/**
 * 색·글꼴 시안 미리보기와 캡처(보기용, 배포 안 함).
 *
 * 실제 사이트 빌드 결과(dist, 가짜 글 빌드)를 그대로 띄우고, 시안마다
 *   1) HTML <head> 끝에 css/V?.css(토큰 값·제목 글꼴 덮어쓰기)를 넣고
 *   2) /img/* 정물 이미지를 시안 톤에 맞게 보정(sharp)해 돌려준다.
 * 사이트 코드(src/**)와 토큰 파일은 건드리지 않는다. 덮어쓰는 것은 CSS 변수 값과 글꼴뿐이라
 * 실제로 tokens.css 값을 바꿨을 때와 같은 화면이 나온다.
 *
 * 준비: npm ci → node scripts/build-fake.mjs (가짜 글이 든 dist)
 * 미리보기: node design/proposals/tones/tones.mjs serve   → http://127.0.0.1:4391/?tone=V1  (now·V1~V4, 쿠키로 유지)
 * 캡처:     node design/proposals/tones/tones.mjs capture → design/proposals/tones/screens/
 */
import http from 'node:http';
import { existsSync } from 'node:fs';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import sharp from 'sharp';
import { chromium } from 'playwright';
import { startFakeSupabase } from '../../../verify/fake-postgrest.mjs';
import { FAKE_FILES, FAKE_PORT, FAKE_TABLES } from '../../../verify/fake-data.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../../..');
const DIST = path.join(ROOT, 'dist');
const SCREENS = path.join(HERE, 'screens');
const PORT = 4391;
const BASE = `http://127.0.0.1:${PORT}`;
// 다른 담당(Gemini)이 만드는 시안별 첫 화면·카드 이미지. 있으면 보정본 대신 이것을 쓴다.
const V_DIR = process.env.TONE_V_DIR ?? 'C:/Users/slrud/.orca/bots/home-page/design-assets/V';

export const TONES = ['now', 'V1', 'V2', 'V3', 'V4'];
export const LABELS = {
  now: '지금(main, 시안 A)',
  V1: 'V1 또렷한 아이보리',
  V2: 'V2 화이트 & 네이비',
  V3: 'V3 화이트 & 레드 포인트',
  V4: 'V4 딥 그린 & 크림',
};

/* 이미지 보정: 대비(linear), 밝기·채도(modulate), 색조(recomb 대각 = 화이트밸런스).
   지금 정물은 누런 회색빛·낮은 대비라, 모든 시안에서 대비를 올리고 시안 바탕에 맞게 색온도를 옮긴다. */
const GRADE = {
  V1: { contrast: 1.14, brightness: 1.04, saturation: 1.12, wb: [1.0, 1.0, 0.97] },
  V2: { contrast: 1.16, brightness: 1.0, saturation: 1.0, wb: [0.96, 0.99, 1.04] },
  V3: { contrast: 1.2, brightness: 1.06, saturation: 0.85, wb: [0.98, 1.0, 1.03] },
  V4: { contrast: 1.12, brightness: 1.01, saturation: 1.1, wb: [1.0, 0.99, 0.95] },
};

// 시안별 새 이미지(V 폴더)가 대신할 자리: 첫 화면 세로·가로, 카드(통합 메인 프로그램 첫 카드)
const V_SLOTS = { 'hero-tall': 'hero-tall', 'hero-wide': 'hero-wide', 'program-math': 'card' };
export const usedVImages = new Set();

const imgCache = new Map();
async function tonedImage(tone, file) {
  const key = `${tone}:${file}`;
  if (imgCache.has(key)) return imgCache.get(key);
  const src = path.join(DIST, 'img', file);
  const m = file.match(/^(.+)-(\d+)\.(avif|webp)$/);
  let out;
  const vFile = m && V_SLOTS[m[1]] ? path.join(V_DIR, `${tone}-${V_SLOTS[m[1]]}.jpg`) : null;
  if (vFile && existsSync(vFile)) {
    const meta = await sharp(src).metadata();
    out = await sharp(vFile).resize(meta.width, meta.height, { fit: 'cover' }).toFormat(m[3], { quality: 72 }).toBuffer();
    usedVImages.add(path.basename(vFile));
  } else {
    const g = GRADE[tone];
    const [r, gg, b] = g.wb;
    out = await sharp(src)
      .recomb([[r, 0, 0], [0, gg, 0], [0, 0, b]])
      .linear(g.contrast, -(g.contrast - 1) * 128)
      .modulate({ brightness: g.brightness, saturation: g.saturation })
      .toFormat(m ? m[3] : 'webp', { quality: 72 })
      .toBuffer();
  }
  imgCache.set(key, out);
  return out;
}

const MIME = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.json': 'application/json',
  '.svg': 'image/svg+xml', '.avif': 'image/avif', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.png': 'image/png',
  '.woff2': 'font/woff2', '.xml': 'application/xml', '.txt': 'text/plain',
};

function toneOf(req, url) {
  const q = url.searchParams.get('tone');
  if (q && TONES.includes(q)) return q;
  const c = (req.headers.cookie ?? '').match(/tone=(\w+)/);
  return c && TONES.includes(c[1]) ? c[1] : 'now';
}

export function startServer() {
  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, BASE);
      const tone = toneOf(req, url);
      const headers = {};
      if (url.searchParams.get('tone')) headers['set-cookie'] = `tone=${tone}; Path=/`;
      if (url.pathname.startsWith('/__tone/')) {
        const body = await readFile(path.join(HERE, 'css', path.basename(url.pathname)));
        res.writeHead(200, { 'content-type': 'text/css' }).end(body);
        return;
      }
      let file = path.join(DIST, decodeURIComponent(url.pathname));
      if (url.pathname.endsWith('/')) file = path.join(file, 'index.html');
      if (!file.startsWith(DIST) || !existsSync(file)) {
        res.writeHead(404, { 'content-type': MIME['.html'] }).end(await readFile(path.join(DIST, '404.html')));
        return;
      }
      const ext = path.extname(file);
      if (tone !== 'now' && url.pathname.startsWith('/img/')) {
        res.writeHead(200, { ...headers, 'content-type': MIME[ext], 'cache-control': 'no-store' }).end(await tonedImage(tone, path.basename(file)));
        return;
      }
      let body = await readFile(file);
      if (ext === '.html' && tone !== 'now') {
        body = body.toString('utf8').replace('</head>', `<link rel="stylesheet" href="/__tone/${tone}.css"></head>`);
      }
      res.writeHead(200, { ...headers, 'content-type': MIME[ext] ?? 'application/octet-stream', 'cache-control': 'no-store' }).end(body);
    } catch (e) {
      res.writeHead(500).end(String(e));
    }
  });
  return new Promise((r) => server.listen(PORT, '127.0.0.1', () => r(server)));
}

async function settle(page, { scroll }) {
  if (scroll) {
    await page.evaluate(async () => {
      for (let y = 0; y < document.body.scrollHeight; y += 500) {
        window.scrollTo(0, y);
        await new Promise((r) => setTimeout(r, 60));
      }
      window.scrollTo(0, 0);
    });
  }
  await page.waitForLoadState('networkidle');
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(400);
}

async function shoot(browser, tone, { route, width, height, full, scale }) {
  const ctx = await browser.newContext({
    viewport: { width, height }, deviceScaleFactor: scale, reducedMotion: 'reduce',
    isMobile: width < 768, hasTouch: width < 768,
  });
  await ctx.addCookies([{ name: 'tone', value: tone, url: BASE }]);
  const page = await ctx.newPage();
  await page.goto(BASE + route, { waitUntil: 'load' });
  await settle(page, { scroll: full });
  const name = `${tone}-${route === '/' ? 'hub' : route.replaceAll('/', '')}-${full ? 'full' : 'top'}-${width}.png`;
  await page.screenshot({ path: path.join(SCREENS, name), fullPage: full });
  await ctx.close();
  return name;
}

const SHOTS = [
  { route: '/', width: 390, height: 844, full: false, scale: 2 },
  { route: '/', width: 1440, height: 900, full: false, scale: 1 },
  { route: '/', width: 390, height: 844, full: true, scale: 1 },
  { route: '/', width: 1440, height: 900, full: true, scale: 1 },
  { route: '/songdo/', width: 390, height: 844, full: false, scale: 2 },
];

async function board(browser, { file, cols, cellW, shot, width }) {
  const cells = TONES.map((t) => `
    <figure><figcaption>${LABELS[t]}</figcaption>
    <img src="${pathToFileURL(path.join(SCREENS, `${t}-${shot}`)).href}" width="${cellW}"></figure>`).join('');
  const html = `<!doctype html><meta charset="utf-8"><style>
    body{margin:0;padding:24px;background:#8a8a8a;font-family:'Malgun Gothic',sans-serif;width:${width}px}
    .g{display:grid;grid-template-columns:repeat(${cols},${cellW}px);gap:24px}
    figure{margin:0} figcaption{font-size:22px;font-weight:700;color:#fff;margin:0 0 8px}
    img{display:block;box-shadow:0 2px 12px rgba(0,0,0,.35)}</style>
    <div class="g">${cells}</div>`;
  const htmlFile = path.join(SCREENS, `_${file}.html`);
  await writeFile(htmlFile, html);
  const page = await browser.newPage({ viewport: { width: width + 48, height: 600 } });
  await page.goto(pathToFileURL(htmlFile).href);
  await page.waitForLoadState('load');
  await page.screenshot({ path: path.join(SCREENS, `${file}.png`), fullPage: true });
  await page.close();
}

async function capture() {
  await mkdir(SCREENS, { recursive: true });
  const fake = await startFakeSupabase({ port: FAKE_PORT, data: FAKE_TABLES, files: FAKE_FILES });
  const server = await startServer();
  const browser = await chromium.launch();
  try {
    for (const tone of TONES) {
      for (const s of SHOTS) console.log(await shoot(browser, tone, s));
    }
    await board(browser, { file: 'compare-hub-top-1440', cols: 3, cellW: 720, shot: 'hub-top-1440.png', width: 720 * 3 + 48 });
    await board(browser, { file: 'compare-hub-top-390', cols: 5, cellW: 390, shot: 'hub-top-390.png', width: 390 * 5 + 96 });
    console.log('V 폴더 이미지 사용:', [...usedVImages].join(', ') || '없음(모두 지금 이미지 보정본)');
  } finally {
    await browser.close();
    server.close();
    fake.close();
  }
}

const mode = process.argv[2];
if (mode === 'capture') await capture();
else if (mode === 'serve') {
  await startFakeSupabase({ port: FAKE_PORT, data: FAKE_TABLES, files: FAKE_FILES });
  await startServer();
  console.log(`${BASE}/?tone=V1 (now, V1~V4)`);
}
