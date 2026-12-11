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
 *  4. 캡처(360 · 1280): 찾는 중 · 찾은 뒤(점선) · 0곳 · 실패 → reports/mask/shots/m2-*.png
 *
 * 실행: node src/lib/admin/__tests__/mask-detect.e2e.mjs   (먼저 npm ci · npx playwright install chromium)
 * 일부만: MASK_ONLY=낱말. 포트: MASK_PORT(기본 4418 — 4321 은 쓰지 않는다)
 */
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile, readdir } from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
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
const ZERO_TEXT = '찾은 얼굴 없음';

const results = [];
const contexts = new Set();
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
    for (const c of contexts) await c.close().catch(() => {});
    contexts.clear();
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
async function newPage(browser, width = 1280) {
  const mobile = width < 1024;
  const context = await browser.newContext({
    viewport: VIEWPORTS[width] ?? { width, height: 800 },
    isMobile: mobile,
    hasTouch: mobile,
    deviceScaleFactor: mobile ? 2 : 1,
    locale: 'ko-KR',
  });
  contexts.add(context);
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

/** 닫기(가린 것이 있으면 묻는 물음에 "닫기") */
async function closeTool(page) {
  // 여러 장이면 닫자마자 다음 장의 화면이 열리므로, 지금 화면(제목 id)이 없어질 때까지 기다린다
  const id = await page.locator('[data-mask-dialog][open]').getAttribute('aria-labelledby');
  await page.keyboard.press('Escape');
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

// ---- 시험 ----
async function main() {
  await mkdir(OUT, { recursive: true });
  const fixtures = await makeFixtures(path.join(WORK, 'fixtures'));
  const dir = await bundle();
  const server = await serve(dir, await adminCss());
  const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] });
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
