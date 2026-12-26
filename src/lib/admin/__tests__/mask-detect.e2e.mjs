/**
 * 얼굴 자동 찾기(editor/mask/detect.ts, M2) 브라우저 시험 — 실제 모델(같이 둔 public/admin/vendor/mediapipe/1.2.3/)을 헤드리스 Chromium 에서 돌린다.
 * 시험 쪽(__tests__/mask/index.html)을 vite 로 묶어 이 파일의 작은 서버로 띄운다. 운영 빌드 · 실제 DB · 보관함에 닿지 않는다.
 * 그림: 코드로 그린 가짜 장면(mask-fixtures.mjs)과 AI 로 만든 가상 인물 장면(저장소 밖 MASK_FACES 폴더, 없으면 그 부분만 건너뜀).
 *
 *  1. 찾기 측정: 장마다 전체 그림만 · 4조각 포함의 찾은 수 · 걸린 시간을 reports/mask/detect/measure.json 에 적고,
 *     찾은 네모를 그린 그림(reports/mask/detect/*.png — 사람이 눈으로 맞음 · 놓침 · 잘못 찾음을 센다)을 남긴다.
 *     자동으로 놓은 스티커는 점선(미확인)이고, 확인 표시 없이는 올리기가 막힌다(관문은 그대로).
 *  2. 바깥 요청: 사진을 고른 때부터 끝까지 모든 요청을 적는다. 시험 서버(127.0.0.1) 밖 요청은 막고 목록으로 낸다.
 *     그림이 담긴 요청이 없는지, MediaPipe 파일을 장마다 다시 받지 않는지(두 장 연속).
 *  3. 실패 흉내: 모델 404 · WASM 404 · 초기화 예외 · 시간 초과 — 실패 문구가 나오고 손으로 가리기 · 올리기가 이어지는지.
 *  4. 캡처(360 · 1280): 찾는 중 · 찾은 뒤(점선) · 0곳 · 실패 · 키보드 초점 + 점선 · 사람이 많은 사진 안내 · 20명 장면 → reports/mask/shots/m2-*.png
 *  5. 재작업(채점 89점): 다시 열어도 <script> 가 늘지 않음(10번) · 시간이 넘은 뒤 모델이 늦게 와도 찾지 않음 · 5곳 / 6곳 안내 ·
 *     고른 점선 스티커의 점선(화소로 봄) · 화면이 굳는 시간(LongTask · 그림 차례 틈 · 찾는 중 누름, MASK_JANK=1,4,6 배 — 기본 1배).
 *     채점자 그림(MASK_REVIEW, 기본 ~/weiz-qa/reviews/95/data-1 — 읽기만, 저장소에 넣지 않음)이 없으면 큰 사진은 가짜 장면으로, 20명 장면은 건너뛴다.
 *
 * 실행: node src/lib/admin/__tests__/mask-detect.e2e.mjs   (먼저 npm ci · npx playwright install chromium)
 * 일부만: MASK_ONLY=낱말. 포트: MASK_PORT(기본 4418 — 4321 은 쓰지 않는다)
 */
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile, readdir } from 'node:fs/promises';
import http from 'node:http';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { trackPages } from '../../../../scripts/lib/close-pages.mjs';
import sharp from 'sharp';
import { build } from 'vite';
import { makeFixtures } from './mask-fixtures.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../../../..');
const WORK = path.join(ROOT, 'reports', 'mask');
const OUT = path.join(WORK, 'detect');
const SHOTS = path.resolve(process.env.MASK_SHOTS ?? path.join(WORK, 'shots'));
const PORT = Number(process.env.MASK_PORT ?? 4418);
const BASE = `http://127.0.0.1:${PORT}`;
const FACES_DIR = path.resolve(process.env.MASK_FACES ?? path.join(process.env.USERPROFILE ?? process.env.HOME ?? '.', 'weiz-qa', 'fake-faces'));
const VENDOR = '/admin/vendor/mediapipe/1.2.3/';
/** 감싼 fetch 가 다른 바깥 요청을 그대로 넘기는지 보는 가짜 주소(시험 쪽에서만, 길목에서 막혀 실제로 나가지 않음) */
const PROBE = 'https://probe.supabase.invalid/';

const FAILED_TEXT = '자동으로 찾지 못했습니다. 직접 가려 주세요.';
const RUNNING_TEXT = '얼굴을 자동으로 찾는 중입니다.';
const ZERO_TEXT = '얼굴을 찾지 못했습니다';
const CROWD_TEXT = '사람이 많은 사진은 뒤쪽의 작은 얼굴을 놓치기 쉽습니다. [크게 보기]로 뒤쪽 줄까지 확인해 주세요.';
/** 채점자 가짜 그림 폴더(읽기만 — 저장소에 넣지 않는다). 없으면 그 시험은 건너뛴다 */
const REVIEW_DIR = (() => {
  const d = path.resolve(process.env.MASK_REVIEW ?? path.join(process.env.USERPROFILE ?? process.env.HOME ?? '.', 'weiz-qa', 'reviews', '95', 'data-1'));
  return existsSync(d) ? d : null;
})();
/** 굳는 시간을 잴 CPU 느리게 배수(기본 1배만, MASK_JANK=1,4,6) */
const JANK_RATES = (process.env.MASK_JANK ?? '1').split(',').map(Number).filter((n) => n >= 1);

const results = [];
let pages;
async function scenario(name, fn) {
  if (process.env.MASK_ONLY && !name.includes(process.env.MASK_ONLY)) return;
  const started = Date.now();
  try {
    await fn();
    results.push({ name, ok: true });
    console.log(`✓ ${name} (${((Date.now() - started) / 1000).toFixed(1)}초)`);
  } catch (err) {
    results.push({ name, ok: false, err });
    console.error(`✗ ${name}\n  ${err.stack ?? err}`);
  } finally {
    await pages.closeAll();
  }
}

// ---- 시험 쪽 묶기 · 서버 ----
async function bundle() {
  const outDir = path.join(WORK, 'harness-detect');
  await build({
    root: path.join(HERE, 'mask'),
    base: './',
    configFile: false,
    logLevel: 'error',
    build: { outDir, emptyOutDir: true, sourcemap: false, chunkSizeWarningLimit: 2000 },
  });
  return outDir;
}

async function adminCss() {
  const layout = await readFile(path.join(ROOT, 'src/components/admin/AdminLayout.astro'), 'utf8');
  const m = /<style is:global>([\s\S]*?)<\/style>/.exec(layout);
  assert.ok(m, 'AdminLayout.astro 의 전역 스타일을 찾지 못함');
  return m[1];
}

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.css': 'text/css',
  '.woff2': 'font/woff2',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.wasm': 'application/wasm',
};
/** 서버가 받은 요청(경로) — 같이 둔 파일을 몇 번 받았는지 센다 */
const served = [];

function serve(dir, css) {
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, BASE);
    served.push(url.pathname);
    if (req.method === 'POST' && url.pathname === '/__upload') {
      for await (const _ of req) void _;
      res.writeHead(200, { 'content-type': 'text/plain' }).end('ok');
      return;
    }
    const rel = decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname);
    for (const base of [dir, path.join(ROOT, 'public')]) {
      const file = path.join(base, rel);
      if (!file.startsWith(base)) break;
      try {
        let body = await readFile(file);
        if (rel === '/index.html') body = Buffer.from(body.toString('utf8').replace('</head>', `<style>${css}</style></head>`));
        res.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream' }).end(body);
        return;
      } catch {
        // 다음 폴더
      }
    }
    res.writeHead(404).end();
  });
  return new Promise((resolve) => server.listen(PORT, '127.0.0.1', () => resolve(server)));
}

// ---- 화면 도우미 ----
const VIEWPORTS = { 360: { width: 360, height: 740 }, 1280: { width: 1280, height: 800 } };

/** 모든 요청을 적고, 시험 서버 밖 요청은 막는다(막은 것도 적는다). */
async function newPage(browser, width = 1280, height = null) {
  const mobile = width < 1024;
  const context = await browser.newContext({
    viewport: height ? { width, height } : (VIEWPORTS[width] ?? { width, height: 800 }),
    isMobile: mobile,
    hasTouch: mobile,
    deviceScaleFactor: mobile ? 2 : 1,
    locale: 'ko-KR',
  });
  const requests = [];
  await context.route('**/*', (route) => {
    const req = route.request();
    const u = req.url();
    const external = !u.startsWith(BASE) && !u.startsWith('data:') && !u.startsWith('blob:');
    requests.push({ url: u, method: req.method(), bytes: req.postDataBuffer()?.length ?? 0, external });
    return external ? route.abort('blockedbyclient') : route.fallback();
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.requests = requests;
  page.errors = errors;
  page.mobile = mobile;
  return page;
}

async function goto(page, url) {
  for (let attempt = 1; ; attempt += 1) {
    try {
      await page.goto(url, { waitUntil: 'commit', timeout: 20000 });
      await page.waitForFunction(() => Boolean(window.__mask), null, { timeout: 20000 });
      return;
    } catch (err) {
      if (attempt >= 3) throw err;
      console.log(`  (쪽 열기 다시 시도 ${attempt}: ${err.message.split('\n')[0]})`);
    }
  }
}

async function open(page, files, query) {
  await goto(page, `${BASE}/?${query}`);
  await page.locator('[data-harness-file]').setInputFiles(files);
  await page.waitForSelector('[data-mask-dialog] .adm-mask__panel:not([hidden]), [data-mask-error]');
}

const note = (page) => page.locator('[data-mask-note]').innerText();

/** 자동 찾기가 끝날 때까지(찾는 중 문구가 바뀔 때까지) */
async function waitDetect(page, timeout = 180000) {
  await page.waitForFunction(
    (running) => {
      const n = document.querySelector('[data-mask-note]');
      return n && n.textContent && !n.textContent.startsWith(running);
    },
    RUNNING_TEXT,
    { timeout },
  );
}

async function marksInfo(page) {
  return page.evaluate(() =>
    [...document.querySelectorAll('.adm-mask__mark')].map((el) => ({
      auto: el.classList.contains('is-auto') || el.getAttribute('data-auto') === 'true' || /자동으로 놓음/.test(el.getAttribute('aria-label') ?? ''),
      label: el.getAttribute('aria-label') ?? '',
    })),
  );
}

async function stageBox(page) {
  return page.evaluate(() => {
    const st = document.querySelector('[data-mask-stage]');
    const r = st.getBoundingClientRect();
    return { left: r.left, top: r.top, width: st.clientWidth, height: st.clientHeight };
  });
}

async function tapStage(page, fx, fy) {
  const b = await stageBox(page);
  const pt = { x: b.left + b.width * fx, y: b.top + b.height * fy };
  if (page.mobile) await page.touchscreen.tap(pt.x, pt.y);
  else await page.mouse.click(pt.x, pt.y);
  await page.waitForTimeout(80);
}

/** 확인 표시 → 올리기(자동 미확인 물음이 뜨면 "그대로 올리기") → 결과 */
async function confirmAndUpload(page) {
  await page.locator('[data-mask-confirm]').check();
  await page.locator('[data-mask-upload]').click();
  const yes = page.locator('[data-mask-ask-yes]');
  if (await yes.isVisible().catch(() => false)) await yes.click();
  await page.waitForFunction(() => window.__mask.outcomes.length > 0, null, { timeout: 30000 });
  return page.evaluate(() => window.__mask.outcomes.at(-1));
}

async function shot(page, name) {
  await mkdir(SHOTS, { recursive: true });
  await page.waitForTimeout(150);
  await page.screenshot({ path: path.join(SHOTS, `m2-${name}.png`) });
}

/** 찾은 네모를 그림 위에 그려 남긴다(전체만 = 하늘색 점선, 합친 결과 = 빨강) — 사람이 눈으로 센다 */
async function annotate(file, stats, merged, name) {
  const img = sharp(file).rotate();
  const meta = await img.metadata();
  const scale = Math.min(1, 1600 / Math.max(meta.width, meta.height));
  const W = Math.round(meta.width * scale);
  const H = Math.round(meta.height * scale);
  const rect = (b, color, dash, n) =>
    `<rect x="${b.x}" y="${b.y}" width="${b.width}" height="${b.height}" fill="none" stroke="${color}" stroke-width="${dash ? 3 : 5}" ${dash ? 'stroke-dasharray="10 6"' : ''}/>` +
    (n ? `<text x="${b.x + 4}" y="${b.y + 26}" font-size="26" font-family="sans-serif" fill="#ff2020" stroke="#fff" stroke-width="1">${n}</text>` : '');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">${stats.fullBoxes.map((b) => rect(b, '#00c8ff', true)).join('')}${merged
    .map((b, i) => rect(b, '#ff2020', false, String(i + 1)))
    .join('')}</svg>`;
  await img.resize(W, H).composite([{ input: Buffer.from(svg) }]).png().toFile(path.join(OUT, `${name}.png`));
}

/** 다음 가리기 화면이 열릴 때까지(이전 화면이 닫힌 뒤) */
async function nextDialog(page) {
  await page.waitForSelector('[data-mask-dialog] .adm-mask__panel:not([hidden]), [data-mask-error]', { timeout: 60000 });
}

/**
 * 닫기(가린 것이 있으면 묻는 물음에 "닫기"). 여러 장이면 [이 사진 건너뛰기]로 다음 장으로 넘긴다 —
 * 여러 장 화면에서 Esc · 머리 단추는 [그만두기](남은 장까지 버림, tool.ts requestClose)라 다음 장이 열리지 않는다.
 */
async function closeTool(page) {
  // 여러 장이면 닫자마자 다음 장의 화면이 열리므로, 지금 화면(제목 id)이 없어질 때까지 기다린다
  const id = await page.locator('[data-mask-dialog][open]').getAttribute('aria-labelledby');
  const skip = page.locator('[data-mask-dialog][open] [data-mask-skip]');
  if (await skip.count()) await skip.click();
  else await page.keyboard.press('Escape');
  const yes = page.locator('[data-mask-ask-yes]');
  if (await yes.isVisible().catch(() => false)) await yes.click();
  await page.waitForSelector('[data-mask-dialog][aria-labelledby="' + id + '"]', { state: 'detached' });
}

const vendorHits = (from) => {
  const list = served.slice(from);
  return {
    bundle: list.filter((p) => p === VENDOR + 'vision_bundle.mjs').length,
    loader: list.filter((p) => p === VENDOR + 'vision_wasm_internal.js').length,
    wasm: list.filter((p) => p === VENDOR + 'vision_wasm_internal.wasm').length,
    model: list.filter((p) => p === VENDOR + 'blaze_face_full_range.tflite').length,
  };
};

/**
 * 여러 장을 한 번에 골라 차례로 찾는다(같은 쪽 — 찾기 도구를 장마다 다시 받지 않는지도 본다).
 * 첫 장(가짜 그림)은 GPU 셰이더 준비 등 처음 한 번 드는 시간이 섞이므로 따로 적는다.
 */
async function measureRun(browser, list, delegate) {
  const page = await newPage(browser, 1280);
  const from = served.length;
  await goto(page, BASE + '/?detect=real&timeout=180000' + (delegate === 'CPU' ? '&delegate=CPU' : ''));
  await page.locator('[data-harness-file]').setInputFiles(list.map((x) => x.file));
  const rows = [];
  for (const [n, item] of list.entries()) {
    await nextDialog(page);
    await waitDetect(page);
    const text = await note(page);
    const stats = await page.evaluate(() => window.__mask.stats());
    assert.ok(stats, item.name + ': 측정값 없음 — 찾기가 돌지 않음(' + text + ')');
    assert.equal(stats.delegate, delegate, item.name + ': 쓴 장치');
    const marks = await marksInfo(page);
    // 자동으로 놓은 것은 모두 점선(미확인, 화면 읽기 이름 "자동으로 놓음 — 확인 필요")
    assert.equal(marks.filter((m) => m.auto).length, marks.length, item.name + ': 자동 스티커가 미확인 상태가 아님');
    // 관문 그대로: 확인 표시 전에는 올리기가 막힌다
    assert.equal(await page.locator('[data-mask-upload]').getAttribute('aria-disabled'), 'true', item.name + ': 확인 전 올리기 열림');
    await annotate(item.file, stats, stats.mergedBoxes, item.name + '-' + delegate.toLowerCase());
    const row = { name: item.name, first: n === 0, delegate: stats.delegate, openMs: Math.round(stats.openMs), fullMs: Math.round(stats.fullMs), tilesMs: Math.round(stats.tilesMs), fullCount: stats.fullCount, mergedCount: stats.mergedCount, placed: marks.length, note: text };
    rows.push(row);
    console.log('  [' + delegate + '] ' + item.name + ': 전체만 ' + row.fullCount + '곳 ' + row.fullMs + 'ms · 4조각 포함 ' + row.mergedCount + '곳 (+' + row.tilesMs + 'ms) · 스티커 ' + row.placed + (row.openMs ? ' · 열기 ' + row.openMs + 'ms' : ''));
    await closeTool(page);
  }
  // 한 쪽에서 여러 장을 찾는 동안 같이 둔 파일은 한 번씩만 받는다
  assert.deepEqual(vendorHits(from), { bundle: 1, loader: 1, wasm: 1, model: 1 }, delegate + ': 같이 둔 파일을 장마다 다시 받음');
  // 찾기 도구를 푼 뒤(닫힘 + 기다림 대신 바로 풀기) 바깥 요청이 생기는지까지 본다
  await page.evaluate(() => window.__mask.release());
  await page.waitForTimeout(1500);
  assert.deepEqual(page.errors, [], '쪽 오류');
  return { rows, requests: page.requests };
}

/** 실패 흉내 한 가지: 문구가 나오고, 손으로 가리기 · 확인 · 올리기가 그대로 이어지는지 */
async function failureCase(browser, width, file, label, setup, query = 'detect=real&timeout=180000') {
  const page = await newPage(browser, width);
  await setup(page);
  await open(page, file, query);
  await waitDetect(page, 60000);
  assert.equal(await note(page), FAILED_TEXT, label + ': 실패 문구');
  assert.equal((await marksInfo(page)).length, 0, label + ': 스티커가 놓임');
  await shot(page, 'fail-' + label + '-' + width);
  // 손으로 얼굴 한 곳 → 확인 → 올리기
  await tapStage(page, 0.3, 0.45);
  const marks = await marksInfo(page);
  assert.equal(marks.length, 1, label + ': 손으로 놓기가 안 됨');
  assert.equal(marks[0].auto, false, label + ': 손으로 놓은 것이 미확인');
  const out = await confirmAndUpload(page);
  assert.equal(out.status, 'done', label + ': 올리기');
  assert.equal(out.record.faces, 1, label + ': 기록 얼굴 수');
  assert.equal(out.record.auto, 0, label + ': 기록 자동 수');
  return page;
}

/**
 * 화면이 굳는 시간: CPU 를 rate 배 느리게 하고 큰 사진을 두 번(처음 = 도구 열기 포함, 다음 = 연 도구로) 찾으며
 * 찾는 동안의 LongTask 최댓값 · 찾는 중에 사진을 눌러 스티커가 생기기까지 걸린 시간을 잰다.
 */
async function jankRun(browser, file, rate, delegate) {
  const page = await newPage(browser, 1280);
  const cdp = await page.context().newCDPSession(page);
  await goto(page, BASE + '/?detect=real&timeout=600000' + (delegate === 'CPU' ? '&delegate=CPU' : ''));
  await page.evaluate(() => {
    window.__lt = [];
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) window.__lt.push([e.startTime, e.duration]);
    }).observe({ type: 'longtask', buffered: true });
    // 찾는 중 문구가 뜬 때 · 바뀐 때(쪽 안에서 바로 적는다 — 찾기 구간만 잰다. 큰 사진을 푸는 시간은 빼고)
    window.__det = { run: null, done: null };
    // 그림 차례(프레임) 시각: 찾는 동안 화면이 실제로 다시 그려지는지(가장 긴 틈)
    window.__frames = [];
    const tick = (t) => {
      window.__frames.push(t);
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
    new MutationObserver(() => {
      const t = document.querySelector('[data-mask-note]')?.textContent ?? '';
      const d = window.__det;
      if (d.tap && d.tap.placed === null && document.querySelectorAll('.adm-mask__mark').length > d.tap.n) d.tap.placed = performance.now();
      if (d.run === null && t.startsWith('얼굴을 자동으로 찾는 중입니다.')) d.run = performance.now();
      else if (d.run !== null && d.done === null && !t.startsWith('얼굴을 자동으로 찾는 중입니다.')) d.done = performance.now();
    }).observe(document.body, { subtree: true, childList: true, characterData: true });
  });
  await cdp.send('Emulation.setCPUThrottlingRate', { rate });
  const rows = [];
  // 처음 = 도구 열기 포함 · 다음 = 연 도구로(누르지 않고 굳는 시간만) · 누름 = 연 도구로, 찾는 중에 사진을 누름(누른 뒤 스티커가 생기기까지)
  for (const pass of ['처음', '다음', '누름']) {
    await page.evaluate(() => (window.__det = { run: null, done: null }));
    await page.locator('[data-harness-file]').setInputFiles(file);
    await page.waitForFunction(() => window.__det.run !== null, null, { timeout: 600000 });
    // 찾는 중에 손으로 놓기(사진 왼쪽 위 구석): 누른 때부터 스티커가 생길 때까지
    let tapMs = null;
    let tapWhileRunning = false;
    if (pass !== '다음' && (await page.evaluate(() => window.__det.done === null))) {
      // 쪽 안 시각으로 잰다: 누르기를 보낸 때 → 스티커 버튼이 생긴 때(찾기가 끝나기 전인지)
      await page.evaluate(() => (window.__det.tap = { n: document.querySelectorAll('.adm-mask__mark').length, sent: performance.now(), placed: null }));
      await tapStage(page, 0.04, 0.05);
      await page.waitForFunction(() => window.__det.tap.placed !== null, null, { timeout: 120000 });
      const tap = await page.evaluate(() => window.__det.tap);
      tapMs = Math.round(tap.placed - tap.sent);
      tapWhileRunning = await page.evaluate(() => window.__det.done === null || window.__det.tap.placed < window.__det.done);
    }
    await page.waitForFunction(() => window.__det.done !== null, null, { timeout: 600000 });
    const [t0, t1] = await page.evaluate(() => [window.__det.run, window.__det.done]);
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    const stats = await page.evaluate(() => window.__mask.stats());
    const lt = await page.evaluate(([a, b]) => window.__lt.filter(([s, d]) => s + d > a && s < b).map(([, d]) => d), [t0, t1]);
    if (process.env.MASK_JANK_DEBUG) console.log("    LT " + pass + " " + JSON.stringify(await page.evaluate(([a, b]) => window.__lt.filter(([s, d]) => s + d > a - 3000 && s < b + 1000).map(([s, d]) => [Math.round(s - a), Math.round(d)]), [t0, t1])) + " 구간 " + Math.round(t1 - t0) + " 걸음 " + JSON.stringify(await page.evaluate((a) => (window.__steps ?? []).filter(([s]) => s > a - 100).map(([s, d]) => [Math.round(s - a), Math.round(d)]), t0)));
    rows.push({
      rate,
      delegate: stats?.delegate ?? delegate,
      pass,
      wallMs: Math.round(t1 - t0),
      openMs: Math.round(stats?.openMs ?? 0),
      fullMs: Math.round(stats?.fullMs ?? 0),
      tilesMs: Math.round(stats?.tilesMs ?? 0),
      crowdMs: Math.round(stats?.crowdMs ?? 0),
      firstCount: stats?.firstCount ?? null,
      found: stats?.mergedCount ?? null,
      maxStepMs: stats?.maxStepMs === undefined ? null : Math.round(stats.maxStepMs),
      frameGapMax: await page.evaluate(([a, b]) => {
        // 구간 앞의 마지막 그림 차례부터 구간 뒤의 첫 그림 차례까지
        const all = window.__frames;
        const from = Math.max(0, all.findLastIndex((t) => t <= a));
        let to = all.findIndex((t) => t > b);
        if (to < 0) to = all.length - 1;
        const f = all.slice(from, to + 1);
        let gap = 0;
        for (let i = 1; i < f.length; i++) gap = Math.max(gap, f[i] - f[i - 1]);
        return Math.round(gap);
      }, [t0, t1]),
      steps: stats?.steps ?? null,
      longTaskMax: Math.round(Math.max(0, ...lt)),
      longTaskCount: lt.length,
      tapMs,
      tapWhileRunning,
    });
    await closeTool(page);
  }
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
  return rows;
}

// ---- 시험 ----
async function main() {
  await mkdir(OUT, { recursive: true });
  const fixtures = await makeFixtures(path.join(WORK, 'fixtures'));
  const dir = await bundle();
  const server = await serve(dir, await adminCss());
  const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] });
  pages = trackPages(browser);
  let faces = [];
  try {
    faces = (await readdir(FACES_DIR)).filter((f) => /^scene-\d+\.jpg$/.test(f)).sort();
  } catch {
    console.log('  (가상 인물 폴더 없음: ' + FACES_DIR + ' — 측정 · 캡처는 가짜 그림만)');
  }
  const list = [
    { name: 'fixture-scene-4032x3024', file: fixtures['scene-4032x3024.jpg'] },
    ...faces.map((f) => ({ name: f.replace(/\.jpg$/, ''), file: path.join(FACES_DIR, f) })),
  ];
  const faceFile = (n, fallback) => (faces.includes(n) ? path.join(FACES_DIR, n) : fixtures[fallback]);
  const external = [];

  try {
    await scenario('찾기 측정(GPU) — 점선 · 관문 그대로 · 파일 한 번만 받기 · 바깥 요청', async () => {
      const { rows, requests } = await measureRun(browser, list, 'GPU');
      external.push(...requests.filter((r) => r.external));
      await writeFile(path.join(OUT, 'measure-gpu.json'), JSON.stringify(rows, null, 2));
      // 4조각이 일을 한다: 가상 인물 장면이 있으면 전체 그림만보다 더 찾은 장이 있어야 한다(작은 얼굴 16명 장면 등)
      if (faces.length) assert.ok(rows.some((r) => r.mergedCount > r.fullCount), '4조각으로 더 찾은 장이 없음');
      // 사람 없는 장면에는 스티커가 없다
      const empty = rows.find((r) => r.name === 'scene-11');
      if (empty) assert.equal(empty.placed, 0, '사람 없는 장면에 스티커');
      // 요청에 그림이 실리지 않는다: 시험 서버로 가는 요청은 모두 GET(받기)이고, 올리기(/__upload)는 [이 사진 올리기] 전이라 0건
      const local = requests.filter((r) => !r.external);
      assert.deepEqual(local.filter((r) => r.method !== 'GET'), [], '시험 서버로 GET 이 아닌 요청');
    });

    await scenario('찾기 측정(CPU)', async () => {
      const { rows, requests } = await measureRun(browser, list, 'CPU');
      external.push(...requests.filter((r) => r.external));
      await writeFile(path.join(OUT, 'measure-cpu.json'), JSON.stringify(rows, null, 2));
    });

    await scenario('바깥 요청 0건(측정 두 번 — 라이브러리 사용 기록 전송도 막힘)', async () => {
      await writeFile(path.join(OUT, 'external.json'), JSON.stringify(external, null, 2));
      for (const r of external) console.log('  바깥 요청: ' + r.method + ' ' + r.url + ' 본문 ' + r.bytes + '바이트');
      // 어떤 바깥 호스트든 하나라도 나오면 실패(판을 올려 새 전송이 생기면 여기서 잡힌다)
      assert.deepEqual(external, [], '바깥 요청이 나감');
    });

    await scenario('찾기 도구를 65초 열어 둔 뒤 · 닫은 뒤 바깥 요청 0건, 다른 요청은 그대로 지나감', async () => {
      const page = await newPage(browser, 1280);
      await open(page, fixtures['scene-4032x3024.jpg'], 'detect=real&timeout=180000');
      await waitDetect(page);
      assert.ok((await marksInfo(page)).length > 0, '찾기가 돌지 않음');
      // 라이브러리는 열려 있는 동안 60초마다 사용 기록을 보내려 한다
      await page.waitForTimeout(65000);
      const outside = () => page.requests.filter((r) => r.external && !r.url.startsWith(PROBE));
      assert.deepEqual(outside(), [], '열어 둔 동안 바깥 요청');
      // 감싼 fetch: 표시가 있고, 그 호스트는 거절, 다른 요청은 인자 · this 그대로 지나감
      const probe = await page.evaluate(async (probeUrl) => {
        const marked = Boolean(window.fetch[Symbol.for('weiz.mask.telemetryGuard')]);
        let blocked = '';
        try {
          await window.fetch('https://odml.pa.googleapis.com/v1/log', { method: 'POST', body: 'x' });
        } catch (e) {
          blocked = e.name;
        }
        const local = await window.fetch.call(window, '/index.html', { method: 'GET', headers: { 'x-probe': '1' } });
        let other = '';
        try {
          await window.fetch(probeUrl, { method: 'POST', headers: { apikey: 'probe' }, body: '{}' });
          other = 'ok';
        } catch (e) {
          other = e.name;
        }
        return { marked, blocked, local: local.status, other };
      }, PROBE + 'rest/v1/posts');
      assert.equal(probe.marked, true, 'fetch 를 감싸지 않음');
      assert.equal(probe.blocked, 'TypeError', '사용 기록 주소가 거절되지 않음');
      assert.equal(probe.local, 200, '우리 사이트 요청이 막힘');
      const passed = page.requests.filter((r) => r.url === PROBE + 'rest/v1/posts');
      assert.equal(passed.length, 1, '다른 바깥 요청이 원래 fetch 로 가지 않음(감싸기가 막음)');
      assert.equal(passed[0].method, 'POST', '인자가 바뀜');
      // 닫고 찾기 도구를 푼 뒤에도 0건
      await closeTool(page);
      await page.evaluate(() => window.__mask.release());
      await page.waitForTimeout(2000);
      assert.deepEqual(outside(), [], '닫은 뒤 바깥 요청');
      assert.deepEqual(page.errors, [], '쪽 오류');
    });

    for (const width of [360, 1280]) {
      await scenario('실패 흉내 — 모델 404 (' + width + ')', () =>
        failureCase(browser, width, fixtures['scene-4032x3024.jpg'], 'model404', (page) => page.route('**' + VENDOR + 'blaze_face_full_range.tflite', (r) => r.fulfill({ status: 404, body: '' }))),
      );
      await scenario('실패 흉내 — WASM 404 (' + width + ')', () =>
        failureCase(browser, width, fixtures['scene-4032x3024.jpg'], 'wasm404', (page) => page.route('**' + VENDOR + 'vision_wasm_internal.wasm', (r) => r.fulfill({ status: 404, body: '' }))),
      );
      await scenario('실패 흉내 — 초기화 예외 (' + width + ')', () =>
        failureCase(browser, width, fixtures['scene-4032x3024.jpg'], 'init', (page) =>
          page.route('**' + VENDOR + 'vision_bundle.mjs', (r) =>
            r.fulfill({ status: 200, contentType: 'text/javascript', body: 'export const FaceDetector = { createFromOptions() { return Promise.reject(new Error("초기화 실패 흉내")); } };' }),
          ),
        ),
      );
      await scenario('실패 흉내 — 시간 초과 (' + width + ')', async () => {
        const page = await failureCase(
          browser,
          width,
          fixtures['scene-4032x3024.jpg'],
          'timeout',
          (page) => page.route('**' + VENDOR + 'blaze_face_full_range.tflite', () => {}), // 응답하지 않음
          'detect=real&timeout=2500',
        );
        assert.deepEqual(page.errors, [], '쪽 오류');
      });
    }

    for (const [label, body] of [['열기', 'export const FaceDetector = { async createFromOptions(fs, o) { const d = o.baseOptions.delegate; window.__opened = (window.__opened || []).concat(d); if (d === "GPU") throw new Error("GPU 열기 실패 흉내"); return { detect() {  return { detections: [{ boundingBox: { originX: 100, originY: 100, width: 120, height: 120 }, categories: [{ score: 0.9 }] }] }; }, close() {} }; } };'], ['찾기', 'export const FaceDetector = { async createFromOptions(fs, o) { const d = o.baseOptions.delegate; window.__opened = (window.__opened || []).concat(d);  return { detect() { if (d === "GPU") throw new Error("GPU 찾기 실패 흉내"); return { detections: [{ boundingBox: { originX: 100, originY: 100, width: 120, height: 120 }, categories: [{ score: 0.9 }] }] }; }, close() {} }; } };']]) {
      await scenario('GPU ' + label + ' 실패 → CPU 로 이어서 찾음', async () => {
        const page = await newPage(browser, 1280);
        await page.route('**' + VENDOR + 'vision_bundle.mjs', (r) => r.fulfill({ status: 200, contentType: 'text/javascript', body }));
        await open(page, fixtures['scene-4032x3024.jpg'], 'detect=real&timeout=60000');
        await waitDetect(page, 60000);
        const stats = await page.evaluate(() => window.__mask.stats());
        assert.equal(stats?.delegate, 'CPU', 'CPU 로 넘어가지 않음');
        assert.deepEqual(await page.evaluate(() => window.__opened), ['GPU', 'CPU'], '여는 순서');
        const marks = await marksInfo(page);
        assert.ok(marks.length >= 1 && marks.every((m) => m.auto), 'CPU 로 찾은 스티커(점선)');
        assert.deepEqual(page.errors, [], '쪽 오류');
      });
    }

    await scenario('쉬었다 다시 열어도 <script> 태그가 늘지 않음(열기 · 찾기 · 닫기 · 풀기 10번)', async () => {
      const page = await newPage(browser, 1280);
      await goto(page, BASE + '/?detect=real&timeout=180000');
      const counts = [];
      for (let i = 0; i < 10; i++) {
        await page.locator('[data-harness-file]').setInputFiles(fixtures['scene-4032x3024.jpg']);
        await nextDialog(page);
        await waitDetect(page);
        assert.ok((await marksInfo(page)).length > 0, i + 1 + '번째: 찾기가 돌지 않음');
        await closeTool(page);
        await page.evaluate(() => window.__mask.release());
        counts.push(await page.evaluate(() => ({ scripts: document.scripts.length, loader: document.querySelectorAll('script[src$="vision_wasm_internal.js"]').length })));
      }
      console.log('  <script> 수(10번): ' + counts.map((c) => c.scripts).join(' · ') + ' / 로더 태그: ' + counts.map((c) => c.loader).join(' · '));
      assert.ok(counts.every((c) => c.scripts === counts[0].scripts), '태그 수가 늘어남');
      assert.ok(counts.every((c) => c.loader === 0), '로더 태그가 남음');
      // 풀었다 다시 열 때마다 새로 만든다(10번 모두 열기 · 받기)
      assert.deepEqual(page.errors, [], '쪽 오류');
    });

    await scenario('시간이 넘은 뒤 모델이 늦게 와도 그 사진은 찾지 않음 · 받은 도구는 다음 장에 씀(값 바꿔 보기 M16)', async () => {
      const page = await newPage(browser, 1280);
      let release = null;
      let arrived = false;
      await page.route('**' + VENDOR + 'blaze_face_full_range.tflite', async (route) => {
        await new Promise((r) => (release = r));
        arrived = true;
        await route.fallback();
      });
      const from = served.length;
      // 기다리는 시간은 모델을 붙잡아 넘기되, 다음 장(전체 + 2×2 + 3×3 = 추론 14번)은 넉넉히 끝나게 8초
      await open(page, fixtures['scene-4032x3024.jpg'], 'detect=real&timeout=8000');
      await waitDetect(page, 60000);
      assert.equal(await note(page), FAILED_TEXT, '시간 초과 문구');
      while (!release) await page.waitForTimeout(50);
      release();
      // 늦게 온 모델로 도구가 다 열릴 때까지(WASM 받기 · 만들기) 기다린 뒤에도 찾지 않았어야 한다
      while (!served.slice(from).includes(VENDOR + 'vision_wasm_internal.wasm')) await page.waitForTimeout(100);
      await page.waitForTimeout(6000);
      assert.ok(arrived, '모델이 오지 않음');
      assert.equal(await page.evaluate(() => window.__mask.stats()), null, '시간이 넘은 사진에서 찾기가 돌았음');
      assert.equal((await marksInfo(page)).length, 0, '시간이 넘은 사진에 스티커가 놓임');
      assert.equal(await note(page), FAILED_TEXT, '안내가 바뀜');
      // 다음 장(같은 쪽)은 받아 둔 도구로 바로 찾는다(모델을 다시 받지 않음)
      await closeTool(page);
      await page.locator('[data-harness-file]').setInputFiles(fixtures['scene-4032x3024.jpg']);
      await nextDialog(page);
      await waitDetect(page);
      assert.ok((await marksInfo(page)).length > 0, '다음 장에서 찾지 않음');
      assert.equal(vendorHits(from).model, 1, '모델을 다시 받음');
      assert.deepEqual(page.errors, [], '쪽 오류');
    });

    for (const [w, h] of [[360, 740], [390, 844]]) {
      await scenario('[돌아가서 확인] 뒤 사진 칸이 화면에 보임(80% 이상) · 초점은 확인 안 한 첫 점선 스티커 (' + w + '×' + h + ', 6곳)', async () => {
        const page = await newPage(browser, w, h);
        await goto(page, BASE + '/?detect=found');
        await page.evaluate(() => {
          window.__mask.fakeBoxes = Array.from({ length: 6 }, (_, i) => ({ x: 40 + i * 170, y: 300, width: 120, height: 120, score: 0.9 }));
        });
        await page.locator('[data-harness-file]').setInputFiles(fixtures['scene-4032x3024.jpg']);
        await nextDialog(page);
        await waitDetect(page, 30000);
        assert.ok((await note(page)).includes(CROWD_TEXT), '6곳 안내(가장 긴 안내 글)');
        await page.locator('[data-mask-confirm]').check();
        await page.locator('[data-mask-upload]').click();
        await page.locator('[data-mask-ask-no]').click();
        await page.waitForTimeout(300);
        const seen = await page.evaluate(() => {
          const st = document.querySelector('[data-mask-stage]').getBoundingClientRect();
          const top = Math.max(st.top, 0);
          const bottom = Math.min(st.bottom, window.innerHeight);
          const a = document.activeElement;
          return { ratio: Math.max(0, bottom - top) / st.height, focus: a?.getAttribute('aria-label') ?? '', markId: a?.getAttribute('data-mark-id') ?? null };
        });
        console.log('  ' + w + '×' + h + ' 돌아온 뒤 사진 칸 보임 ' + Math.round(seen.ratio * 100) + '% · 초점 "' + seen.focus + '"');
        assert.ok(seen.ratio >= 0.8, '사진 칸이 80% 미만 보임 ' + JSON.stringify(seen));
        assert.equal(seen.markId, (await page.locator('[data-mark-id]').first().getAttribute('data-mark-id')), '초점이 첫 점선 스티커가 아님');
        assert.match(seen.focus, /자동으로 놓음/);
        // 키보드로 바로 확인(Enter) → 다음 점선 스티커(Tab)
        await page.keyboard.press('Enter');
        assert.match(await page.locator('[data-mask-pending]').innerText(), /자동으로 놓은 5곳/);
        await shot(page, 'back-to-check-' + w);
        assert.deepEqual(page.errors, [], '쪽 오류');
      });
    }

    await scenario('안내 칸은 글이 바뀐 때만 바뀜(찾기 끝 → Enter 확인 → [네모] → 확인 칸 표시)', async () => {
      const page = await newPage(browser, 1280);
      await goto(page, BASE + '/?detect=found');
      await page.locator('[data-harness-file]').setInputFiles(fixtures['scene-4032x3024.jpg']);
      await nextDialog(page);
      await waitDetect(page, 30000);
      await page.evaluate(() => {
        window.__live = {};
        for (const key of ['count', 'pending', 'note']) {
          const el = document.querySelector('[data-mask-' + key + ']');
          const rec = (window.__live[key] = { mutations: 0, changes: 0, last: el.textContent });
          new MutationObserver((list) => {
            rec.mutations += list.length;
            if (el.textContent !== rec.last) {
              rec.changes += 1;
              rec.last = el.textContent;
            }
          }).observe(el, { childList: true, characterData: true, subtree: true });
        }
      });
      await page.locator('[data-mark-id]').first().focus();
      await page.keyboard.press('Enter');
      await page.locator('[data-mask-tool="rect"]').click();
      await page.locator('[data-mask-confirm]').check();
      await page.waitForTimeout(200);
      const live = await page.evaluate(() => window.__live);
      console.log('  안내 칸 바뀜: ' + JSON.stringify(live, (k, v) => (k === 'last' ? undefined : v)));
      for (const [key, r] of Object.entries(live)) assert.equal(r.mutations, r.changes, key + ': 글이 같은데 다시 넣음');
      assert.equal(live.note.changes, 0, '찾기 안내는 그대로');
      assert.equal(live.pending.changes, 1, '미확인 안내는 2곳 → 1곳 한 번');
      assert.deepEqual(page.errors, [], '쪽 오류');
    });

    await scenario('찾는 동안 손으로 모두 가리면 "찾지 못했습니다"가 아니라 "이미 가려져 있습니다"', async () => {
      const page = await newPage(browser, 1280);
      await goto(page, BASE + '/?detect=slow');
      await page.locator('[data-harness-file]').setInputFiles(fixtures['scene-4032x3024.jpg']);
      await nextDialog(page);
      assert.ok((await note(page)).startsWith(RUNNING_TEXT), '찾는 중');
      // 찾는 동안 두 곳을 손으로 놓고, 찾기 흉내가 바로 그 두 자리를 돌려주게 한다
      await tapStage(page, 0.3, 0.4);
      await tapStage(page, 0.7, 0.6);
      await page.evaluate(() => {
        const st = document.querySelector('[data-mask-stage]');
        const W = 1600;
        const H = 1200;
        const s = Math.min(st.clientWidth / W, st.clientHeight / H);
        const ox = (st.clientWidth - W * s) / 2;
        const oy = (st.clientHeight - H * s) / 2;
        const sr = st.getBoundingClientRect();
        window.__mask.fakeBoxes = [...document.querySelectorAll('[data-mark-id]')].map((el) => {
          const r = el.getBoundingClientRect();
          const cx = (r.left + r.width / 2 - sr.left - ox) / s;
          const cy = (r.top + r.height / 2 - sr.top - oy) / s;
          return { x: cx - 30, y: cy - 30, width: 60, height: 60, score: 0.9 };
        });
      });
      await waitDetect(page, 30000);
      const text = await note(page);
      assert.equal(text, '자동으로 찾은 얼굴 2곳은 모두 이미 가려져 있습니다. 사진을 크게 보며 한 번 더 확인해 주세요.');
      assert.equal((await marksInfo(page)).filter((m) => m.auto).length, 0, '자동 스티커가 놓임');
      assert.deepEqual(page.errors, [], '쪽 오류');
    });

    await scenario('사람이 많은 사진 안내: 자동으로 찾은 얼굴 5곳이면 없고 6곳이면 나옴(화면 읽기 칸 · 360 · 1280)', async () => {
      for (const width of [360, 1280]) {
        for (const n of [5, 6]) {
          const page = await newPage(browser, width);
          await goto(page, BASE + '/?detect=found');
          // 겹치지 않는 n 곳(사진 크기 비율)
          await page.evaluate((k) => {
            window.__mask.fakeBoxes = Array.from({ length: k }, (_, i) => ({ x: 40 + i * 170, y: 300, width: 120, height: 120, score: 0.9 }));
          }, n);
          await page.locator('[data-harness-file]').setInputFiles(fixtures['scene-4032x3024.jpg']);
          await nextDialog(page);
          await waitDetect(page, 30000);
          assert.equal((await marksInfo(page)).length, n, n + '곳이 놓이지 않음');
          const text = await note(page);
          const live = await page.locator('[data-mask-note]').evaluate((el) => el.getAttribute('aria-live') ?? el.closest('[aria-live]')?.getAttribute('aria-live') ?? '');
          assert.ok(live === 'polite' || live === 'assertive', '안내 칸이 화면 읽기 도구에 읽히지 않음');
          assert.equal(text.includes(CROWD_TEXT), n >= 6, n + '곳: 뒤쪽 줄 안내 ' + (n >= 6 ? '없음' : '있음'));
          if (n === 6) await shot(page, 'crowd-hint-' + width);
        }
      }
    });

    for (const width of [360, 1280]) {
      await scenario('키보드 초점 + 점선: 고른 상태에서도 확인 안 한 스티커는 점선이 보임 · 도움말에 Enter · Delete (' + width + ')', async () => {
        const page = await newPage(browser, width);
        await open(page, faceFile('scene-01.jpg', 'scene-4032x3024.jpg'), 'detect=real&timeout=180000');
        await waitDetect(page);
        // 도움말(화면에 보이는 글)
        const guide = await page.locator('[data-mask-keys]').innerText();
        assert.match(guide, /Enter\(확인\)/);
        assert.match(guide, /Delete\(빼기\)/);
        // 키보드로 첫 스티커에 초점(Tab 으로 사진 칸 → 스티커)
        await page.locator('[data-mask-stage]').focus();
        await page.keyboard.press('Tab');
        const focused = await page.evaluate(() => document.activeElement?.getAttribute('aria-label') ?? '');
        assert.match(focused, /자동으로 놓음/, '초점이 점선 스티커에 가지 않음: ' + focused);
        // 고른 표시는 다음 그림 차례에 그려진다
        await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
        const ring = await page.evaluate(() => {
          const el = document.activeElement;
          const cv = document.querySelector('[data-mask-stage] canvas');
          const mr = el.getBoundingClientRect();
          const cr = cv.getBoundingClientRect();
          const dpr = cv.width / cr.width;
          const css = getComputedStyle(document.documentElement);
          const hex = (v) => {
            const c = document.createElement('canvas').getContext('2d');
            c.fillStyle = v.trim();
            const s = c.fillStyle;
            return [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16));
          };
          const accent = hex(css.getPropertyValue('--c-accent') || 'black');
          const ctx = cv.getContext('2d');
          const cx = mr.left + mr.width / 2 - cr.left;
          const cy = mr.top + mr.height / 2 - cr.top;
          const r = mr.width / 2 + 12;
          let hit = 0;
          let flips = 0;
          let prev = null;
          for (let i = 0; i < 180; i++) {
            const a = (i / 180) * Math.PI * 2;
            const x = Math.round((cx + Math.cos(a) * r) * dpr);
            const y = Math.round((cy + Math.sin(a) * r) * dpr);
            if (x < 0 || y < 0 || x >= cv.width || y >= cv.height) continue;
            const p = ctx.getImageData(x, y, 1, 1).data;
            const on = Math.abs(p[0] - accent[0]) + Math.abs(p[1] - accent[1]) + Math.abs(p[2] - accent[2]) < 60;
            if (on) hit++;
            if (prev !== null && on !== prev) flips++;
            prev = on;
          }
          return { hit, flips, pressed: el.getAttribute('aria-pressed') };
        });
        assert.equal(ring.pressed, 'true', '초점이 간 스티커가 골라지지 않음');
        // 점선: 테두리 바깥 고리에 강조색이 있고(30곳 이상), 끊겼다 이어짐(점선 — 10번 이상 바뀜)
        assert.ok(ring.hit >= 30 && ring.flips >= 10, '고른 스티커에 점선이 보이지 않음 ' + JSON.stringify(ring));
        // 캡처는 확인 뒤에(실패한 실행이 지난 캡처를 덮지 않게)
        await shot(page, 'keyboard-dashed-' + width);
        // Enter 로 확인하면 점선이 없어진다
        await page.keyboard.press('Enter');
        const after = await page.evaluate(() => document.activeElement?.getAttribute('aria-label') ?? '');
        assert.doesNotMatch(after, /자동으로 놓음/, 'Enter 로 확인되지 않음');
        assert.deepEqual(page.errors, [], '쪽 오류');
      });
    }

    if (REVIEW_DIR) {
      for (const width of [360, 1280]) {
        await scenario('캡처 — 20명 장면(채점자 그림, 읽기만) (' + width + ')', async () => {
          const page = await newPage(browser, width);
          await open(page, path.join(REVIEW_DIR, '12-group-20.jpg'), 'detect=real&timeout=180000');
          await waitDetect(page);
          const n = (await marksInfo(page)).length;
          console.log('  20명 장면: 스티커 ' + n + '곳');
          assert.ok(n >= 6, '6곳 미만');
          assert.ok((await note(page)).includes(CROWD_TEXT), '뒤쪽 줄 안내 없음');
          await shot(page, 'group20-' + width);
          assert.deepEqual(page.errors, [], '쪽 오류');
        });
      }
    }

    await scenario('화면이 굳는 시간(LongTask) — 큰 사진 · CPU ' + JANK_RATES.join(' · ') + '배', async () => {
      const file = REVIEW_DIR ? path.join(REVIEW_DIR, '26-huge-6000x4500.jpg') : fixtures['scene-4032x3024.jpg'];
      const rows = [];
      for (const rate of JANK_RATES) rows.push(...(await jankRun(browser, file, rate, 'GPU')));
      if (JANK_RATES.includes(6)) rows.push(...(await jankRun(browser, file, 6, 'CPU')));
      for (const r of rows) console.log('  ' + JSON.stringify(r));
      await writeFile(path.join(OUT, 'jank' + (process.env.MASK_JANK_TAG ? '-' + process.env.MASK_JANK_TAG : '') + '.json'), JSON.stringify(rows, null, 2));
      if (process.env.MASK_JANK_TAG === 'before') return; // 고치기 전 숫자만 적는다
      for (const r of rows) {
        assert.equal(r.steps, 14, '추론 횟수(전체 1 + 2×2 4 + 3×3 9)');
        // 연 도구로 찾을 때(다음): 한 번에 굳는 시간이 추론 한 번(maxStepMs)을 넘지 않는다 — 고치기 전에는 5번을 한 덩어리로 돌아 합과 같았다.
        // 여유: 그 사이 끼는 화면 그리기 · 가비지 정리 몫(추론의 50% 또는 150ms 중 큰 것). 처음(도구 열기 포함)은 라이브러리 안의 열기 덩어리가 있어 숫자만 적는다.
        if (r.pass === '다음') assert.ok(r.longTaskMax <= Math.max(r.maxStepMs * 1.5, r.maxStepMs + 150), '굳는 시간이 추론 한 번보다 김 ' + JSON.stringify(r));
        // 처음에도 다섯 번을 한 덩어리로 돌지 않는다: 가장 긴 덩어리 < 추론 합
        else if (r.pass === '처음') assert.ok(r.longTaskMax < r.fullMs + r.tilesMs + r.crowdMs, '추론이 한 덩어리로 돎 ' + JSON.stringify(r));
      }
    });

    for (const width of [360, 1280]) {
      await scenario('캡처 — 찾는 중 · 찾은 뒤(점선) · 0곳 (' + width + ')', async () => {
        // 찾는 중: 모델 받기를 붙잡아 둔다
        let release = null;
        const page = await newPage(browser, width);
        await page.route('**' + VENDOR + 'blaze_face_full_range.tflite', async (route) => {
          await new Promise((r) => (release = r));
          await route.fallback();
        });
        await open(page, faceFile('scene-01.jpg', 'scene-4032x3024.jpg'), 'detect=real&timeout=180000');
        assert.ok((await note(page)).startsWith(RUNNING_TEXT), '찾는 중 문구');
        assert.equal(await page.locator('[data-mask-upload]').getAttribute('aria-disabled'), 'true', '찾는 중 올리기 열림');
        await shot(page, 'running-' + width);
        while (!release) await page.waitForTimeout(50);
        release();
        await waitDetect(page);
        const marks = await marksInfo(page);
        assert.ok(marks.length > 0 && marks.every((m) => m.auto), '찾은 뒤 점선 스티커');
        assert.ok((await page.locator('[data-mask-pending]').innerText()).includes('자동으로 놓은'), '미확인 안내');
        await shot(page, 'found-' + width);
        await closeTool(page);
        // 0곳
        await page.locator('[data-harness-file]').setInputFiles(faceFile('scene-11.jpg', 'smooth-1600x1200.png'));
        await nextDialog(page);
        await waitDetect(page);
        assert.ok((await note(page)).startsWith(ZERO_TEXT), '0곳 문구');
        assert.equal((await marksInfo(page)).length, 0, '0곳인데 스티커');
        await shot(page, 'zero-' + width);
        // 가로 넘침 없음
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, '가로 넘침');
        assert.deepEqual(page.errors, [], '쪽 오류');
      });
    }
  } finally {
    await browser.close();
    server.close();
  }

  const failed = results.filter((r) => !r.ok);
  console.log('\n' + (results.length - failed.length) + '/' + results.length + ' 통과');
  if (failed.length) process.exitCode = 1;
}

await main();
