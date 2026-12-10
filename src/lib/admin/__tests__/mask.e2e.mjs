/**
 * 사진 가리기 도구(editor/mask) 브라우저 시험 — 시험 쪽(__tests__/mask/index.html)을 vite 로 묶어 이 파일의 작은 서버로 띄운다.
 * 운영 빌드 · 실제 DB · 보관함에 닿지 않는다. 사진은 모두 코드로 그린 가짜(mask-fixtures.mjs).
 *
 *  1. 화면(360 · 390 · 1280): 자동 찾기 흉내 → 손으로 더 가림 → 네모 → 크게 보기 → 확인 → 자동 미확인 물음 → 올림. 캡처 · axe ·
 *     가로 넘침 · 터치 44px · 입력 16px · 글자 잘림 · 버튼 글자 한 줄.
 *  2. 화소 검사: 가린 자리 화소가 사진과 섞이지 않았는지(새기기 직후 = 완전히 같음, 올린 WebP = 압축 오차 안), 가린 곳 밖은 원본과 비슷한지.
 *  3. 원본 유출 검사: 사진을 고른 때부터 [이 사진 올리기] 전까지 요청 0건, 올린 뒤 /__upload 1건뿐, 올린 바이트에 원본 조각 · EXIF · GPS 없음,
 *     기기 보관(localStorage · sessionStorage · IndexedDB) 비어 있음.
 *  1-2. 걸음별 캡처(360 · 1280, 가상 인물 장면 scene-01 — 저장소 밖 MASK_FACES 폴더, 없으면 건너뜀): 열기 → 스티커 → 옮기기 · 크기 → 네모 → 확인 → 내보낸 그림.
 *  4. 막는 장치 · 조작 · 경계 입력(방향 6 · 투명 PNG · 작은 사진 · 12MB · 깨진 HEIC · 빈 파일 · 여러 장 · 키보드 · 되돌리기 20번 · 자동 찾기 실패 · 멈춤).
 *
 * 실행: node src/lib/admin/__tests__/mask.e2e.mjs   (먼저 npm ci · npx playwright install chromium)
 * 캡처: MASK_SHOTS 폴더(없으면 reports/mask/shots). 일부만: MASK_ONLY=키보드
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import AxeBuilder from '@axe-core/playwright';
import { chromium } from 'playwright';
import sharp from 'sharp';
import { build } from 'vite';
import { SCENE_FACES, SCENE_TAG, makeFixtures } from './mask-fixtures.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../../../..');
const WORK = path.join(ROOT, 'reports', 'mask');
const SHOTS = path.resolve(process.env.MASK_SHOTS ?? path.join(WORK, 'shots'));
const PORT = Number(process.env.MASK_PORT ?? 4417);
/** 가상 인물 교실 그림 폴더(저장소 밖, 홈 폴더). 걸음별 캡처에 쓴다. */
const FACES_DIR = path.resolve(process.env.MASK_FACES ?? path.join(process.env.USERPROFILE ?? process.env.HOME ?? '.', 'weiz-qa', 'fake-faces'));
const BASE = `http://127.0.0.1:${PORT}`;

const results = [];
/** 시나리오가 연 창(실패해도 다음 시나리오 전에 닫는다) */
const contexts = new Set();
async function scenario(name, fn) {
  // MASK_ONLY=낱말 이면 이름에 그 낱말이 든 시나리오만(고칠 때 빨리 돌려 보기)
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
  const outDir = path.join(WORK, 'harness');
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

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.png': 'image/png' };
const uploads = [];

function serve(dir, css) {
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, BASE);
    if (process.env.MASK_DEBUG) {
      const t = Date.now();
      res.on('finish', () => Date.now() - t > 500 && console.log(`  [느린 응답] ${req.method} ${req.url} ${Date.now() - t}ms`));
      console.log(`  [요청] ${req.method} ${req.url}`);
    }
    if (req.method === 'POST' && url.pathname === '/__upload') {
      const chunks = [];
      for await (const c of req) chunks.push(c);
      uploads.push({ type: req.headers['content-type'], record: JSON.parse(req.headers['x-mask-record'] ?? 'null'), bytes: Buffer.concat(chunks) });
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
const VIEWPORTS = { 360: { width: 360, height: 740 }, 390: { width: 390, height: 844 }, 1280: { width: 1280, height: 800 } };

async function newPage(browser, width) {
  const mobile = width < 1024;
  const context = await browser.newContext({
    viewport: VIEWPORTS[width] ?? { width, height: 800 },
    isMobile: mobile,
    hasTouch: mobile,
    deviceScaleFactor: mobile ? 2 : 1,
    locale: 'ko-KR',
  });
  contexts.add(context);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.errors = errors;
  page.mobile = mobile;
  return page;
}

/**
 * 시험 쪽 열기. 이 컴퓨터는 여러 작업이 브라우저를 같이 돌려 문서 받기가 가끔 멈춘다 — 응답 시작(commit)까지만 기다리고
 * 스크립트 준비(window.__mask)를 확인하며, 멈추면 한 번 더 연다(도구 동작과 무관한 기다림).
 */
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

async function open(page, files, query = '') {
  await goto(page, `${BASE}/${query ? `?${query}` : ''}`);
  await page.locator('[data-harness-file]').setInputFiles(files);
  await page.waitForSelector('[data-mask-dialog] .adm-mask__panel:not([hidden]), [data-mask-error]');
}

async function stageBox(page) {
  return page.evaluate(() => {
    const st = document.querySelector('[data-mask-stage]');
    const r = st.getBoundingClientRect();
    return { left: r.left, top: r.top, width: st.clientWidth, height: st.clientHeight };
  });
}

/** 사진 화소 → 화면 좌표(1배 보기) */
function toScreen(box, img, p) {
  const scale = Math.min(box.width / img.width, box.height / img.height);
  return { x: box.left + (box.width - img.width * scale) / 2 + p.x * scale, y: box.top + (box.height - img.height * scale) / 2 + p.y * scale };
}

async function tap(page, pt) {
  if (page.mobile) await page.touchscreen.tap(pt.x, pt.y);
  else await page.mouse.click(pt.x, pt.y);
  await page.waitForTimeout(60);
}

/** 끌기. 휴대폰 창은 손가락 끌기(CDP 터치 — pointerType touch), 컴퓨터 창은 마우스 끌기. */
async function drag(page, from, to, steps = 6) {
  if (page.mobile) {
    const cdp = await page.context().newCDPSession(page);
    const touch = (type, p) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: p ? [{ x: p.x, y: p.y }] : [] });
    await touch('touchStart', from);
    for (let i = 1; i <= steps; i += 1) {
      await touch('touchMove', { x: from.x + ((to.x - from.x) * i) / steps, y: from.y + ((to.y - from.y) * i) / steps });
    }
    await touch('touchEnd', null);
    await cdp.detach();
  } else {
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps });
    await page.mouse.up();
  }
  await page.waitForTimeout(80);
}

/**
 * 화소 검사(쪽 안에서): 원본을 같은 방식으로 읽고, 가린 자리(덮는 모양 안 2px 안쪽)의 올린 그림이 "가림만 그린 그림"과 같은지,
 * 가린 곳 밖은 원본과 비슷한지 잰다. exactMismatch 는 새기기 직후(압축 전) 가린 자리에 사진 화소가 섞인 수(0 이어야 함).
 */
function pixelStats(page, origBytes, origType, upBytes, upType, marks) {
  return page.evaluate(
    async ({ orig, origType, up, upType, marks }) => {
      const blob = (b64, type) => new Blob([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], { type });
      const m = window.__mask;
      const photo = await m.loadPhoto(blob(orig, origType));
      const W = photo.width;
      const H = photo.height;
      const data = (c) => c.getContext('2d').getImageData(0, 0, W, H).data;
      const A = m.renderMasked(photo, marks);
      const B = document.createElement('canvas');
      B.width = W;
      B.height = H;
      const bc = B.getContext('2d');
      bc.fillStyle = '#00ff00';
      bc.fillRect(0, 0, W, H);
      m.drawMarks(bc, marks);
      const bmp = await createImageBitmap(blob(up, upType));
      const U = document.createElement('canvas');
      U.width = W;
      U.height = H;
      U.getContext('2d').drawImage(bmp, 0, 0);
      const [o, a, b, u] = [data(photo.canvas), data(A), data(B), data(U)];
      const grow = (k) => marks.map((mk) => ({ ...mk, w: mk.w + 2 * k, h: mk.h + 2 * k }));
      const inner = grow(-2);
      const outer = grow(3);
      let covered = 0;
      let exactMismatch = 0;
      let insetN = 0;
      let insetSum = 0;
      let insetMax = 0;
      let insetOrigSum = 0;
      let outN = 0;
      let outSum = 0;
      for (let y = 0; y < H; y += 1) {
        for (let x = 0; x < W; x += 1) {
          const p = { x: x + 0.5, y: y + 0.5 };
          const i = (y * W + x) * 4;
          const diff = (s, t) => Math.max(Math.abs(s[i] - t[i]), Math.abs(s[i + 1] - t[i + 1]), Math.abs(s[i + 2] - t[i + 2]));
          if (marks.some((mk) => m.covers(mk, p))) {
            covered += 1;
            if (diff(a, b) !== 0) exactMismatch += 1;
            if (inner.some((mk) => mk.w > 0 && m.covers(mk, p))) {
              const d = diff(u, b);
              insetN += 1;
              insetSum += d;
              insetOrigSum += diff(u, o);
              if (d > insetMax) insetMax = d;
            }
          } else if (!outer.some((mk) => m.covers(mk, p))) {
            outN += 1;
            outSum += diff(u, o);
          }
        }
      }
      m.releaseCanvas(photo.canvas);
      return {
        W,
        H,
        covered,
        exactMismatch,
        insetN,
        insetMean: insetSum / insetN,
        insetMax,
        insetVsOriginal: insetOrigSum / insetN,
        outN,
        outMean: outSum / outN,
      };
    },
    { orig: origBytes.toString('base64'), origType, up: upBytes.toString('base64'), upType, marks },
  );
}

const markCount = (page) => page.locator('[data-mark-id]').count();
const lastOutcome = (page) => page.evaluate(() => window.__mask.outcomes.at(-1) ?? null);
async function waitOutcome(page, n = 1) {
  await page.waitForFunction((k) => window.__mask.outcomes.length >= k, n);
  return lastOutcome(page);
}

/** 가리기 화면 품질 검사: axe · 가로 넘침 · 터치 44px · 입력 16px · 글자 잘림 · 버튼 글자 한 줄 */
async function checkDialog(page, label, width) {
  const axe = await new AxeBuilder({ page }).include('[data-mask-dialog]').analyze();
  assert.deepEqual(axe.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).slice(0, 3).join(', ')}`), [], `${label}: axe 위반`);
  const facts = await page.evaluate(() => {
    const dlg = document.querySelector('[data-mask-dialog]');
    const visible = (el) => el.checkVisibility() && el.getBoundingClientRect().width > 0;
    const small = [...dlg.querySelectorAll('a[href], button, select, summary, input[type=range]')]
      // 놓인 가림마다 있는 버튼(.adm-mask__mark)은 키보드 · 화면 읽기용이고 손가락으로 누르지 않는다(pointer-events: none)
      .filter((el) => visible(el) && !el.classList.contains('adm-mask__mark'))
      .map((el) => [el.textContent.trim().slice(0, 16) || el.getAttribute('aria-label'), el.getBoundingClientRect()])
      .filter(([, r]) => r.width < 43.5 || r.height < 43.5)
      .map(([t, r]) => `${t} ${Math.round(r.width)}x${Math.round(r.height)}`);
    const checkbox = dlg.querySelector('[data-mask-confirm]')?.closest('label');
    if (checkbox && visible(checkbox) && checkbox.getBoundingClientRect().height < 43.5) small.push('확인 칸 높이');
    const tinyInputs = [...dlg.querySelectorAll('input:not([type=checkbox]):not([type=file])')]
      .filter((el) => visible(el) && parseFloat(getComputedStyle(el).fontSize) < 16)
      .map((el) => el.id || el.type);
    const clipped = [...dlg.querySelectorAll('button, p, label, span, summary, li, h2')]
      .filter((el) => visible(el) && !el.classList.contains('adm-mask__mark') && (el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1) && el.clientWidth > 0)
      .map((el) => `${el.tagName} "${el.textContent.trim().slice(0, 20)}" ${el.scrollWidth}/${el.clientWidth} ${el.scrollHeight}/${el.clientHeight}`);
    const wrapped = [...dlg.querySelectorAll('.adm-btn')]
      .filter(visible)
      .map((el) => {
        // 글자 조각만 센다(아이콘 SVG 의 가운데는 글줄 가운데와 소수점만큼 달라 줄로 세면 안 됨). 4px 넘게 떨어진 줄만 다른 줄.
        const centers = [];
        const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
        for (let t = walker.nextNode(); t; t = walker.nextNode()) {
          if (!t.textContent.trim()) continue;
          const range = document.createRange();
          range.selectNodeContents(t);
          for (const r of range.getClientRects()) if (r.width > 0) centers.push(r.top + r.height / 2);
        }
        centers.sort((p, q) => p - q);
        const lines = centers.filter((c, i) => i === 0 || c - centers[i - 1] > 4).length;
        return [el.textContent.trim(), lines];
      })
      .filter(([, n]) => n > 1)
      .map(([t, n]) => `${t}(${n}줄)`);
    const body = dlg.querySelector('.adm-mask__body');
    return {
      docWidth: document.documentElement.scrollWidth,
      bodyOverflow: body ? body.scrollWidth - body.clientWidth : 0,
      small,
      tinyInputs,
      clipped,
      wrapped,
    };
  });
  assert.ok(facts.docWidth <= width, `${label}: 문서 가로 넘침 ${facts.docWidth}px`);
  assert.ok(facts.bodyOverflow <= 0, `${label}: 가리기 화면 가로 넘침 ${facts.bodyOverflow}px`);
  assert.deepEqual(facts.small, [], `${label}: 터치 영역 44px 미만`);
  assert.deepEqual(facts.tinyInputs, [], `${label}: 입력 글자 16px 미만`);
  assert.deepEqual(facts.clipped, [], `${label}: 잘린 글자`);
  assert.deepEqual(facts.wrapped, [], `${label}: 버튼 글자 줄바꿈`);
}

async function shot(page, name) {
  await page.waitForTimeout(120);
  await page.screenshot({ path: path.join(SHOTS, name) });
}

const readUpload = () => uploads.at(-1);

async function main() {
  await mkdir(SHOTS, { recursive: true });
  const fx = await makeFixtures(path.join(WORK, 'fixtures'));
  const dist = await bundle();
  const server = await serve(dist, await adminCss());
  const browser = await chromium.launch();
  const SCENE = { width: 1600, height: 1200 };
  const scenePt = (f) => ({ x: f.x * SCENE.width, y: f.y * SCENE.height });

  try {
    // ---- 1. 화면 ----
    for (const width of [360, 390, 1280]) {
      await scenario(`${width}px 자동 찾기 흉내 2곳 → 손으로 2곳 · 네모 1곳 → 크게 보기 → 확인 → 자동 미확인 물음 → 올림`, async () => {
        const page = await newPage(browser, width);
        await open(page, fx['scene-4032x3024.jpg'], 'detect=found');
        await page.waitForFunction(() => document.querySelector('[data-mask-note]')?.textContent.includes('자동으로 놓았습니다'));
        assert.equal(await markCount(page), 2);
        assert.match(await page.locator('[data-mask-pending]').textContent(), /자동으로 놓은 2곳/);
        assert.equal(await page.locator('[data-mask-confirm]').locator('xpath=..').textContent(), '이 사진의 얼굴과 이름을 모두 가렸습니다');
        await shot(page, `mask-${width}-1-open.png`);
        await checkDialog(page, `${width} 열림`, width);

        let box = await stageBox(page);
        await tap(page, toScreen(box, SCENE, scenePt(SCENE_FACES[1])));
        await tap(page, toScreen(box, SCENE, scenePt(SCENE_FACES[3])));
        await page.locator('[data-mask-tool="rect"]').click();
        await tap(page, toScreen(box, SCENE, { x: SCENE_TAG.x * SCENE.width, y: SCENE_TAG.y * SCENE.height }));
        assert.equal(await markCount(page), 5);
        assert.equal(await page.locator('[data-mask-count]').textContent(), '얼굴 4곳 · 네모 1곳 가림');
        // 네모를 이름표 폭에 맞게 크기 막대로 키움
        await page.locator('[data-mask-size]').fill('22');
        await shot(page, `mask-${width}-2-marked.png`);
        await checkDialog(page, `${width} 가림`, width);

        // 아래(확인 · 올리기)까지 내려 본 화면
        await page.evaluate(() => {
          const b = document.querySelector('.adm-mask__body');
          b.scrollTop = b.scrollHeight;
          document.querySelector('.adm-mask__panel').scrollTop = 99999;
        });
        await page.locator('.adm-mask__guide summary').click();
        await shot(page, `mask-${width}-3-bottom.png`);
        await checkDialog(page, `${width} 아래`, width);
        await page.locator('.adm-mask__guide summary').click();

        // 크게 보기: 2배 → 화살표 → 3배 → 원래 크기
        await page.evaluate(() => (document.querySelector('.adm-mask__body').scrollTop = 0));
        await page.locator('[data-mask-zoom]').click();
        await page.waitForSelector('.adm-mask__pan:not([hidden])');
        const before = await page.locator('[data-mark-id]').first().boundingBox();
        await page.locator('[data-mask-pan="right"]').click();
        const after = await page.locator('[data-mark-id]').first().boundingBox();
        assert.notDeepEqual(before, after, '화살표로 둘러보면 가림 자리가 화면에서 움직여야 함');
        await shot(page, `mask-${width}-4-zoom.png`);
        await checkDialog(page, `${width} 크게 보기`, width);
        await page.locator('[data-mask-zoom]').click();
        assert.equal(await page.locator('[data-mask-zoom]').textContent(), '원래 크기로');
        await page.locator('[data-mask-zoom]').click();
        assert.ok(await page.locator('.adm-mask__pan').isHidden());

        // 확인 → 올리기 → 자동 2곳 미확인 물음
        await page.locator('[data-mask-confirm]').check();
        await page.locator('[data-mask-upload]').click();
        await page.waitForSelector('[data-mask-ask]:not([hidden])');
        assert.equal(await page.locator('[data-mask-ask] p').textContent(), '자동으로 놓은 2곳을 확인하지 않았습니다. 그대로 올릴까요?');
        await page.locator('[data-mask-ask]').scrollIntoViewIfNeeded();
        await shot(page, `mask-${width}-5-ask.png`);
        await checkDialog(page, `${width} 물음`, width);
        const n = uploads.length;
        await page.locator('[data-mask-ask-yes]').click();
        const out = await waitOutcome(page);
        assert.equal(out.status, 'done');
        assert.deepEqual(out.record, { faces: 4, boxes: 1, auto: 2, none: false });
        assert.equal(uploads.length, n + 1);
        const md = await sharp(readUpload().bytes).metadata();
        assert.deepEqual([md.format, md.width, md.height, Boolean(md.exif)], ['webp', 1600, 1200, false]);
        await page.locator('[data-harness-results] li').last().waitFor();
        assert.ok(await page.locator('[data-mask-dialog]').count() === 0, '닫힌 뒤 대화상자가 남지 않아야 함');
        assert.deepEqual(page.errors, []);
        await page.context().close();
      });

      await scenario(`${width}px 깨진 HEIC → 쉬운 문구 · 닫기`, async () => {
        const page = await newPage(browser, width);
        await open(page, fx['broken.heic']);
        const text = await page.locator('[data-mask-error]').textContent();
        assert.match(text, /이 사진은 열 수 없습니다/);
        await shot(page, `mask-${width}-6-error.png`);
        await checkDialog(page, `${width} 오류`, width);
        await page.locator('[data-mask-close]').click();
        const out = await waitOutcome(page);
        assert.equal(out.status, 'error');
        await page.context().close();
      });
    }

    // ---- 1-2. 걸음별 캡처(가상 인물 장면) ----
    // 가상 인물 교실 그림(scene-01: 정면 4명, 1600×1200, 실존 인물 아님). 저장소에 두지 않고 홈 폴더에서 읽는다 — 없으면 건너뛴다.
    const faceScene = path.join(FACES_DIR, 'scene-01.jpg');
    const haveScene = await readFile(faceScene).then(() => true, () => false);
    if (!haveScene) console.log(`  (건너뜀: 가상 인물 장면 ${faceScene} 없음 — MASK_FACES 로 폴더를 지정)`);
    for (const width of haveScene ? [360, 1280] : []) {
      await scenario(`${width}px 걸음별: 사진 열기 → 스티커 4곳 놓기 → 옮기기 · 크기 → 노트 이름 네모 → 확인 → 내보낸 그림(가상 인물 scene-01)`, async () => {
        const page = await newPage(browser, width);
        // 얼굴 자리(scene-01, 사진 화소. 눈으로 잰 값) — 왼쪽 앞 · 왼쪽 뒤 · 오른쪽 뒤 · 오른쪽 앞
        const F = [
          { x: 408, y: 560 },
          { x: 608, y: 505 },
          { x: 1025, y: 512 },
          { x: 1215, y: 555 },
        ];
        await open(page, faceScene);
        await shot(page, `steps-${width}-1-open.png`);
        await checkDialog(page, `${width} 걸음 1`, width);

        let box = await stageBox(page);
        const at = (p) => toScreen(box, SCENE, p);
        // 2. 놓기: 왼쪽 앞 얼굴은 일부러 조금 빗나가게 누르고(3에서 끌어 옮김), 나머지 3곳은 얼굴을 누른다.
        await tap(page, at({ x: F[0].x - 60, y: F[0].y + 50 }));
        for (const f of F.slice(1)) await tap(page, at(f));
        assert.equal(await markCount(page), 4);
        assert.equal(await page.locator('[data-mask-count]').textContent(), '얼굴 4곳 가림');
        await shot(page, `steps-${width}-2-stickers.png`);

        // 3. 옮기기: 빗나간 스티커를 손가락으로 끌어 얼굴 위로 → 크기: 모서리 동그라미를 끌어 키움(지름 250)
        await drag(page, at({ x: F[0].x - 60, y: F[0].y + 50 }), at(F[0]));
        await drag(page, at({ x: F[0].x + 72, y: F[0].y + 72 }), at({ x: F[0].x + 125, y: F[0].y + 125 }));
        // 오른쪽 앞 얼굴: 눌러 고른 뒤 크기 막대로(손가락이 굵을 때)
        await tap(page, at(F[3]));
        await page.locator('[data-mask-size]').fill('22');
        // 뒤쪽 두 얼굴: 크기 막대로 조금 키움
        for (const f of [F[1], F[2]]) {
          await tap(page, at(f));
          await page.locator('[data-mask-size]').fill('15');
        }
        const marks = await page.evaluate(() =>
          [...document.querySelectorAll('[data-mark-id]')].map((el) => el.getAttribute('aria-label')),
        );
        assert.equal(marks.length, 4, '옮기기 · 크기 뒤에도 4곳');
        await shot(page, `steps-${width}-3-move-resize.png`);
        await checkDialog(page, `${width} 걸음 3`, width);

        // 4. 이름 가리기: 네모를 골라 왼쪽 노트(이름 쓰는 자리)를 누르고, 모서리를 끌어 노트 폭에 맞춤
        await page.locator('[data-mask-tool="rect"]').click();
        box = await stageBox(page);
        const note = { x: 310, y: 975 };
        await tap(page, at(note));
        await drag(page, at({ x: note.x + 120, y: note.y + 48 }), at({ x: note.x + 210, y: note.y + 60 }));
        assert.equal(await page.locator('[data-mask-count]').textContent(), '얼굴 4곳 · 네모 1곳 가림');
        await shot(page, `steps-${width}-4-tag.png`);

        // 5. 확인 표시 → [이 사진 올리기] → 내보낸 그림
        await page.locator('[data-mask-confirm]').check();
        await page.locator('[data-mask-upload]').scrollIntoViewIfNeeded();
        await shot(page, `steps-${width}-5-confirm.png`);
        const n = uploads.length;
        await page.locator('[data-mask-upload]').click();
        const out = await waitOutcome(page);
        assert.equal(out.status, 'done');
        assert.deepEqual(out.record, { faces: 4, boxes: 1, auto: 0, none: false });
        assert.equal(uploads.length, n + 1);
        const faces = out.marks.filter((m) => m.kind === 'face');
        const left = faces.find((m) => Math.abs(m.cx - F[0].x) < 40 && Math.abs(m.cy - F[0].y) < 40);
        assert.ok(left, `끌어 옮긴 스티커가 왼쪽 앞 얼굴 위에 있어야 함 ${JSON.stringify(faces.map((m) => [m.cx, m.cy, m.w]))}`);
        assert.ok(left.w >= 230, `모서리 끌기로 커져야 함(지름 ${left.w})`);
        const rect = out.marks.find((m) => m.kind === 'rect');
        assert.ok(rect.w > 240 && rect.h > 96, `네모가 모서리 끌기로 커져야 함(${rect.w}×${rect.h})`);
        const bytes = readUpload().bytes;
        const md = await sharp(bytes).metadata();
        assert.deepEqual([md.format, md.width, md.height, Boolean(md.exif)], ['webp', 1600, 1200, false]);
        const stats = await pixelStats(page, await readFile(faceScene), 'image/jpeg', bytes, 'image/webp', out.marks);
        console.log(`  화소(${width}): ${JSON.stringify(stats)}`);
        assert.equal(stats.exactMismatch, 0, '새기기 직후 가린 자리에 사진 화소가 섞임');
        assert.ok(stats.insetMean < 3, `가린 자리 평균 오차 ${stats.insetMean}`);
        assert.ok(stats.insetVsOriginal > 40, `가린 자리가 원본과 달라야 함(평균 차 ${stats.insetVsOriginal})`);
        await writeFile(path.join(SHOTS, `steps-${width}-exported.webp`), bytes);
        // 내보낸 그림을 시험 쪽에 띄워 캡처(올라간 그 바이트)
        await page.evaluate((b64) => {
          const img = document.createElement('img');
          img.src = `data:image/webp;base64,${b64}`;
          img.alt = '내보낸 그림';
          img.style.cssText = 'display:block;width:100%;height:auto;margin-top:12px';
          img.setAttribute('data-exported', '');
          document.querySelector('main').append(img);
        }, bytes.toString('base64'));
        await page.locator('[data-exported]').evaluate((el) => el.decode());
        await shot(page, `steps-${width}-6-exported.png`);
        assert.deepEqual(page.errors, []);
        await page.context().close();
      });
    }

    // ---- 2. 화소 검사 ----
    await scenario('화소 검사: 가린 자리는 사진과 섞이지 않음(새기기 직후 완전히 같음 · 올린 WebP 는 압축 오차 안) · 가린 곳 밖은 원본과 비슷', async () => {
      const page = await newPage(browser, 1280);
      await open(page, fx['smooth-1600x1200.png']);
      const box = await stageBox(page);
      const at = (x, y) => toScreen(box, SCENE, { x, y });
      await tap(page, at(480, 600)); // 얼굴(기본 크기)
      await tap(page, at(590, 650)); // 겹친 얼굴
      await page.locator('[data-mask-size]').fill('30'); // 크게
      await tap(page, at(1594, 6)); // 오른쪽 위 가장자리에 걸친 얼굴
      await page.locator('[data-mask-tool="rect"]').click();
      await tap(page, at(1000, 400)); // 네모
      // 손잡이(오른쪽 아래)를 끌어 네모 크기 바꾸기
      const rect = { cx: 1000, cy: 400, w: 240, h: 96 };
      const handle = at(rect.cx + rect.w / 2, rect.cy + rect.h / 2);
      await page.mouse.move(handle.x, handle.y);
      await page.mouse.down();
      await page.mouse.move(handle.x + 40, handle.y + 25, { steps: 5 });
      await page.mouse.up();
      // 얼굴 하나를 끌어 옮기기
      await page.locator('[data-mask-tool="face"]').click();
      await tap(page, at(200, 1000));
      const f = at(200, 1000);
      await page.mouse.move(f.x, f.y);
      await page.mouse.down();
      await page.mouse.move(f.x + 30, f.y - 20, { steps: 5 });
      await page.mouse.up();
      await page.locator('[data-mask-confirm]').check();
      await page.locator('[data-mask-upload]').click();
      const out = await waitOutcome(page);
      assert.equal(out.status, 'done');
      assert.equal(out.marks.length, 5);
      const r = out.marks.find((m) => m.kind === 'rect');
      assert.ok(r.w > 240 && r.h > 96, `손잡이로 네모가 커져야 함(${r.w}×${r.h})`);
      const moved = out.marks.at(-1);
      assert.ok(moved.cx > 200 && moved.cy < 1000, '끌어 옮긴 얼굴 자리');
      const stats = await pixelStats(page, await readFile(fx['smooth-1600x1200.png']), 'image/png', readUpload().bytes, 'image/webp', out.marks);
      console.log(`  화소: ${JSON.stringify(stats)}`);
      assert.ok(stats.covered > 50000, '가린 화소 수');
      assert.equal(stats.exactMismatch, 0, '새기기 직후 가린 자리에 사진 화소가 섞임');
      assert.ok(stats.insetMean < 3, `올린 WebP 의 가린 자리 평균 오차 ${stats.insetMean}`);
      assert.ok(stats.insetMax < 96, `올린 WebP 의 가린 자리 최대 오차 ${stats.insetMax}`);
      assert.ok(stats.outMean < 4, `가린 곳 밖 평균 오차 ${stats.outMean}`);
      await writeFile(path.join(SHOTS, 'mask-pixel-upload.webp'), readUpload().bytes);
      await page.context().close();
    });

    // ---- 3. 원본 유출 검사 ----
    await scenario('원본 유출 검사: 올리기 전 요청 0건 · 올린 뒤 /__upload 1건 · 원본 조각 · EXIF · GPS 없음 · 기기 보관 비어 있음', async () => {
      const page = await newPage(browser, 390);
      await goto(page, BASE);
      const requests = [];
      page.on('request', (req) => requests.push({ url: req.url(), method: req.method(), body: req.postDataBuffer() }));
      await page.locator('[data-harness-file]').setInputFiles(fx['scene-4032x3024.jpg']);
      await page.waitForSelector('[data-mask-dialog] .adm-mask__panel:not([hidden])');
      const box = await stageBox(page);
      for (const f of SCENE_FACES) await tap(page, toScreen(box, SCENE, scenePt(f)));
      await page.locator('[data-mask-tool="rect"]').click();
      await tap(page, toScreen(box, SCENE, { x: SCENE_TAG.x * SCENE.width, y: SCENE_TAG.y * SCENE.height }));
      // 확인 전: 흐린 버튼(aria-disabled)이지만 누르면 안내가 나온다(force = 흐린 버튼도 누름)
      await page.locator('[data-mask-upload]').click({ force: true });
      assert.match(await page.locator('[data-mask-msg]').textContent(), /확인 칸에 표시하세요/);
      await page.locator('[data-mask-confirm]').check();
      // 올리기 전: 화면에 새로 쓰인 글자의 글꼴 조각(같은 사이트 /fonts/ GET, 보내는 내용 없음) 말고는 요청이 없어야 한다
      const early = requests.filter((r) => !(r.method === 'GET' && new URL(r.url).origin === BASE && /^\/fonts\/subset\/[\w.-]+\.woff2$/.test(new URL(r.url).pathname) && !r.body));
      assert.deepEqual(early.map((r) => `${r.method} ${r.url}`), [], '올리기 전에 요청이 나감');
      const fontsBefore = requests.length;
      await page.locator('[data-mask-upload]').click();
      const out = await waitOutcome(page);
      assert.equal(out.status, 'done');
      const late = requests.slice(fontsBefore).filter((r) => !/^\/fonts\//.test(new URL(r.url).pathname));
      assert.deepEqual(late.map((r) => `${r.method} ${new URL(r.url).pathname}`), ['POST /__upload']);
      assert.ok(requests.every((r) => new URL(r.url).origin === BASE), '다른 주소로 나간 요청');
      const original = await readFile(fx['scene-4032x3024.jpg']);
      // 브라우저 쪽 요청 본문(Blob)은 Playwright 가 늘 잡지는 못한다(null). 시험 서버가 받은 바이트가 곧 기기 밖으로 나간 전부다.
      const sent = readUpload().bytes;
      if (late[0].body) assert.ok(late[0].body.equals(sent), '브라우저가 보낸 본문과 서버가 받은 바이트가 다름');
      assert.ok(sent.length > 0, '올라간 바이트가 비어 있음');
      const head = original.subarray(0, 65536);
      assert.equal(sent.indexOf(head), -1, '원본 앞 64KB 가 올라감');
      const headHash = createHash('sha256').update(head).digest('hex');
      assert.notEqual(createHash('sha256').update(sent.subarray(0, 65536)).digest('hex'), headHash);
      for (let k = 0; k < 32; k += 1) {
        const at = Math.floor(((k + 0.5) / 32) * (original.length - 1024));
        assert.equal(sent.indexOf(original.subarray(at, at + 512)), -1, `원본 조각(${at})이 올라감`);
      }
      for (const marker of ['Exif', 'EXIF', 'FakePhone', 'GPS', 'Mask Test']) assert.equal(sent.indexOf(Buffer.from(marker)), -1, `${marker} 표지가 올라감`);
      const md = await sharp(sent).metadata();
      assert.equal(md.exif, undefined);
      const storage = await page.evaluate(async () => ({
        local: Object.keys(localStorage).length,
        session: Object.keys(sessionStorage).length,
        idb: (await indexedDB.databases()).length,
      }));
      assert.deepEqual(storage, { local: 0, session: 0, idb: 0 });
      await page.context().close();
    });

    // ---- 4. 막는 장치 · 조작 · 경계 입력 ----
    await scenario('가린 곳 0곳: 확인 문구가 바뀜 · 표시 뒤 가림을 놓으면 표시가 풀림 · 0곳으로 올리면 none 기록', async () => {
      const page = await newPage(browser, 360);
      await open(page, fx['small-800x600.jpg']);
      const label = page.locator('[data-mask-confirm]').locator('xpath=..');
      assert.equal(await label.textContent(), '이 사진에는 사람 얼굴과 이름이 없습니다');
      assert.equal(await page.locator('[data-mask-upload]').getAttribute('aria-disabled'), 'true');
      await page.locator('[data-mask-confirm]').check();
      assert.equal(await page.locator('[data-mask-upload]').getAttribute('aria-disabled'), 'false');
      const box = await stageBox(page);
      await tap(page, toScreen(box, { width: 800, height: 600 }, { x: 400, y: 300 }));
      assert.equal(await label.textContent(), '이 사진의 얼굴과 이름을 모두 가렸습니다');
      assert.equal(await page.locator('[data-mask-confirm]').isChecked(), false, '문구가 바뀌면 표시가 풀려야 함');
      await page.locator('[data-mask-undo]').click();
      assert.equal(await markCount(page), 0);
      await page.locator('[data-mask-confirm]').check();
      await page.locator('[data-mask-upload]').click();
      const out = await waitOutcome(page);
      assert.deepEqual(out.record, { faces: 0, boxes: 0, auto: 0, none: true });
      const md = await sharp(readUpload().bytes).metadata();
      assert.deepEqual([md.width, md.height], [800, 600]);
      await page.context().close();
    });

    await scenario('자동 미확인: [돌아가서 확인] → 점선 스티커를 누르면 확인됨 → 묻지 않고 올라감', async () => {
      const page = await newPage(browser, 390);
      await open(page, fx['scene-4032x3024.jpg'], 'detect=slow');
      await page.waitForFunction(() => document.querySelectorAll('[data-mark-id]').length === 2, null, { timeout: 10000 });
      await page.locator('[data-mask-confirm]').check();
      await page.locator('[data-mask-upload]').click();
      await page.locator('[data-mask-ask-no]').click();
      assert.ok(await page.locator('[data-mask-ask]').isHidden());
      const box = await stageBox(page);
      await tap(page, toScreen(box, SCENE, scenePt(SCENE_FACES[0])));
      assert.match(await page.locator('[data-mask-pending]').textContent(), /1곳/);
      await tap(page, toScreen(box, SCENE, scenePt(SCENE_FACES[2])));
      assert.equal(await page.locator('[data-mask-pending]').textContent(), '');
      const n = uploads.length;
      await page.locator('[data-mask-upload]').click();
      const out = await waitOutcome(page);
      assert.deepEqual(out.record, { faces: 2, boxes: 0, auto: 2, none: false });
      assert.equal(uploads.length, n + 1);
      await page.context().close();
    });

    await scenario('닫기: 가린 것이 있으면 묻고 [계속 가리기]는 그대로, [닫기]·Esc 는 올리지 않음', async () => {
      const page = await newPage(browser, 360);
      await open(page, fx['scene-4032x3024.jpg']);
      const box = await stageBox(page);
      await tap(page, toScreen(box, SCENE, scenePt(SCENE_FACES[0])));
      await page.locator('[data-mask-close]').click();
      assert.equal(await page.locator('[data-mask-ask] p').textContent(), '가린 내용이 사라지고 이 사진은 올라가지 않습니다. 닫을까요?');
      await page.locator('[data-mask-ask-no]').click();
      assert.equal(await markCount(page), 1);
      await page.keyboard.press('Escape');
      assert.ok(await page.locator('[data-mask-ask]').isVisible(), 'Esc 도 먼저 물어야 함');
      const n = uploads.length;
      await page.locator('[data-mask-ask-yes]').click();
      const out = await waitOutcome(page);
      assert.equal(out.status, 'cancel');
      assert.equal(uploads.length, n);
      // 가린 것이 없으면 바로 닫힘
      await page.locator('[data-harness-file]').setInputFiles(fx['tiny-300x200.jpg']);
      await page.waitForSelector('[data-mask-dialog] .adm-mask__panel:not([hidden])');
      await page.keyboard.press('Escape');
      assert.equal((await waitOutcome(page, 2)).status, 'cancel');
      await page.context().close();
    });

    await scenario('키보드: Tab → 사진 칸 Enter 로 놓기 → 화살표 · + · Delete · Ctrl+Z', async () => {
      const page = await newPage(browser, 1280);
      await open(page, fx['scene-4032x3024.jpg']);
      await page.locator('[data-mask-stage]').focus();
      await page.keyboard.press('Enter');
      assert.equal(await markCount(page), 1);
      const focused = await page.evaluate(() => document.activeElement?.getAttribute('aria-label'));
      assert.equal(focused, '얼굴 가림 1');
      const b0 = await page.locator('[data-mark-id]').first().boundingBox();
      await page.keyboard.press('ArrowRight');
      await page.keyboard.press('Shift+ArrowDown');
      await page.keyboard.press('+');
      const b1 = await page.locator('[data-mark-id]').first().boundingBox();
      assert.ok(b1.x > b0.x - 1 && b1.y > b0.y && b1.width > b0.width, `옮기고 키움 ${JSON.stringify([b0, b1])}`);
      await page.keyboard.press('Control+z');
      const b2 = await page.locator('[data-mark-id]').first().boundingBox();
      assert.deepEqual(b2, b0, '이어 누른 키는 되돌리기 한 번에 돌아감');
      await page.locator('[data-mark-id]').first().focus();
      await page.keyboard.press('Delete');
      assert.equal(await markCount(page), 0);
      assert.equal(await page.evaluate(() => document.activeElement?.hasAttribute('data-mask-stage')), true, '지운 뒤 초점은 사진 칸');
      // Tab 순서: 닫기 → 사진 칸 → (가림) → 도구 …
      await page.locator('[data-mask-close]').focus();
      await page.keyboard.press('Tab');
      assert.equal(await page.evaluate(() => document.activeElement?.hasAttribute('data-mask-stage')), true);
      await page.context().close();
    });

    await scenario('되돌리기 20번: 22곳 놓고 20번 되돌리면 2곳, 더는 못 누름', async () => {
      const page = await newPage(browser, 1280);
      await open(page, fx['scene-4032x3024.jpg']);
      const box = await stageBox(page);
      for (let i = 0; i < 22; i += 1) await tap(page, toScreen(box, SCENE, { x: 100 + (i % 11) * 140, y: i < 11 ? 300 : 900 }));
      assert.equal(await markCount(page), 22);
      for (let i = 0; i < 20; i += 1) await page.locator('[data-mask-undo]').click();
      assert.equal(await markCount(page), 2);
      assert.ok(await page.locator('[data-mask-undo]').isDisabled());
      await page.context().close();
    });

    await scenario('자동 찾기 실패 · 0곳 · 멈춤(시간 초과) → 안내 후 손으로 가리기 그대로', async () => {
      for (const [query, text] of [
        ['detect=fail', '자동 찾기를 쓰지 못했습니다'],
        ['detect=zero', '찾은 얼굴 없음'],
        ['detect=hang&timeout=400', '자동 찾기를 쓰지 못했습니다'],
      ]) {
        const page = await newPage(browser, 360);
        await open(page, fx['scene-4032x3024.jpg'], query);
        await page.waitForFunction((t) => document.querySelector('[data-mask-note]')?.textContent.includes(t), text);
        const box = await stageBox(page);
        await tap(page, toScreen(box, SCENE, scenePt(SCENE_FACES[0])));
        assert.equal(await markCount(page), 1, query);
        if (query === 'detect=zero') await shot(page, 'mask-360-7-detect-zero.png');
        await page.context().close();
      }
    });

    await scenario('경계 입력: 방향 6 → 세로로 · 투명 PNG → 흰 바탕 · 300×200 은 키우지 않음 · 세로 사진 · 12MB · 빈 파일', async () => {
      const page = await newPage(browser, 390);
      const cases = [
        ['scene-exif6.jpg', 1200, 1600],
        ['transparent-1200.png', 1200, 1200],
        ['tiny-300x200.jpg', 300, 200],
        ['scene-3024x4032.jpg', 1200, 1600],
        ['big-12mb.jpg', 1600, 1200],
      ];
      let k = 0;
      await goto(page, BASE);
      for (const [name, w, hgt] of cases) {
        const started = Date.now();
        await page.locator('[data-harness-file]').setInputFiles(fx[name]);
        await page.waitForSelector('[data-mask-dialog] .adm-mask__panel:not([hidden])', { timeout: 30000 });
        const opened = Date.now() - started;
        if (name === 'scene-exif6.jpg') await shot(page, 'mask-390-8-portrait.png');
        await page.locator('[data-mask-confirm]').check();
        await page.locator('[data-mask-upload]').click();
        k += 1;
        const out = await waitOutcome(page, k);
        assert.equal(out.status, 'done', name);
        const bytes = readUpload().bytes;
        const md = await sharp(bytes).metadata();
        assert.deepEqual([md.width, md.height, md.format], [w, hgt, 'webp'], name);
        assert.ok(bytes.length < 10 * 1024 * 1024, `${name} 올릴 파일 크기 ${bytes.length}`);
        const px = async (x, y) => [...(await sharp(bytes).extract({ left: x, top: y, width: 1, height: 1 }).removeAlpha().raw().toBuffer())];
        if (name === 'scene-exif6.jpg' || name === 'scene-3024x4032.jpg') {
          const [r, g, b] = await px(10, 10);
          assert.ok(r > 180 && g < 60 && b < 60, `${name} 왼쪽 위가 빨강이어야 함(방향): ${r},${g},${b}`);
        }
        if (name === 'transparent-1200.png') assert.deepEqual((await px(5, 5)).map((v) => v > 245), [true, true, true], '투명한 곳은 흰 바탕');
        console.log(`  ${name}: 열기 ${opened}ms → ${md.width}×${md.height} ${bytes.length}바이트`);
      }
      await page.locator('[data-harness-file]').setInputFiles(fx['empty.jpg']);
      assert.match(await page.locator('[data-mask-error]').textContent(), /빈 파일입니다/);
      await page.locator('[data-mask-close]').click();
      assert.equal((await waitOutcome(page, k + 1)).status, 'error');
      await page.context().close();
    });

    await scenario('여러 장: 1/2장 → 2/2장 차례로, 장마다 따로 올림', async () => {
      const page = await newPage(browser, 360);
      await open(page, [fx['small-800x600.jpg'], fx['tiny-300x200.jpg']]);
      assert.equal(await page.locator('.adm-mask__step').textContent(), '1/2장');
      await page.locator('[data-mask-confirm]').check();
      await page.locator('[data-mask-upload]').click();
      await page.waitForFunction(() => document.querySelector('.adm-mask__step')?.textContent === '2/2장');
      await page.waitForSelector('[data-mask-dialog] .adm-mask__panel:not([hidden])');
      assert.equal(await page.locator('[data-mask-confirm]').isChecked(), false, '새 장은 확인 표시가 비어 있어야 함');
      await page.locator('[data-mask-confirm]').check();
      await page.locator('[data-mask-upload]').click();
      await waitOutcome(page, 2);
      assert.equal(await page.locator('[data-harness-results] li').count(), 2);
      await page.context().close();
    });
  } finally {
    await browser.close();
    server.close();
  }

  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} 통과 · 캡처 ${SHOTS}`);
  if (failed.length) process.exit(1);
}

await main();
