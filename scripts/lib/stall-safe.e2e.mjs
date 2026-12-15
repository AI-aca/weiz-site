/**
 * 멈춤 대비(scripts/lib/stall-safe.mjs) 자가 시험 — 멈춤은 넘기고, 진짜 고장은 그대로 잡는지.
 *   node --test scripts/lib/stall-safe.e2e.mjs   (빌드 · 가짜 DB 필요 없음 — 이 파일이 작은 서버를 127.0.0.1 빈 포트에 띄운다)
 *
 * (가) 첫 요청만 12초 늦게 → 다시 열어 통과, "멈춤으로 다시 연 쪽 1"
 * (나) 계속 안 열림 → 다시 열어도 TimeoutError 로 실패(전과 같이)
 * (다) networkidle 이 끝나지 않음 → 상한에서 세고 실제 조건(ready)을 기다려 통과 · ready 가 끝내 안 되면 실패
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { chromium } from 'playwright';
import { FIRST_TRY_MS, IDLE_CAP_MS, idle, stallCounts, stallNote, stallSafe, stallSummary } from './stall-safe.mjs';

let server;
let base;
let browser;
const seen = new Map();

before(async () => {
  server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    const n = (seen.get(url.pathname) ?? 0) + 1;
    seen.set(url.pathname, n);
    const page = (body) => {
      res.setHeader('content-type', 'text/html; charset=utf-8');
      res.end(`<!doctype html><html lang="ko"><title>t</title><body>${body}</body></html>`);
    };
    if (url.pathname === '/first-slow') {
      // 첫 요청만 12초 붙잡는다(보안 프로그램 멈춤 흉내). 두 번째부터 바로.
      if (n === 1) setTimeout(() => page('<p id="ok">늦은 첫 응답</p>'), 12_000);
      else page('<p id="ok">열림</p>');
      return;
    }
    if (url.pathname === '/never') return; // 끝내 답하지 않음(진짜 고장)
    if (url.pathname === '/hang.js') return; // 쪽은 열리지만 요청 하나가 끝나지 않음 → networkidle 안 옴
    if (url.pathname === '/busy') {
      // 쪽이 열린 뒤 fetch 하나가 끝나지 않는다. 실제 조건(#ready)은 바로 참.
      return page('<p id="ready">준비됨</p><script>fetch("/hang.js")</script>');
    }
    res.statusCode = 404;
    res.end('');
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
  browser = stallSafe(await chromium.launch());
});

after(async () => {
  await browser?.close();
  server?.closeAllConnections?.();
  server?.close();
});

test('(가) 첫 요청만 12초 늦게: 한 번 다시 열어 통과 · "멈춤으로 다시 연 쪽 1"', async () => {
  assert.equal(FIRST_TRY_MS < 12_000, true, '첫 시도 상한이 12초보다 짧아야 멈춤을 잡는다');
  const before = { ...stallCounts };
  const context = await browser.newContext();
  const page = await context.newPage();
  const t0 = Date.now();
  await page.goto(`${base}/first-slow`);
  const ms = Date.now() - t0;
  assert.equal(await page.locator('#ok').textContent(), '열림', '다시 연 쪽(두 번째 응답)이 보인다');
  assert.equal(seen.get('/first-slow'), 2, '요청은 두 번(첫 시도 · 다시 열기)');
  assert.equal(stallCounts.reopened - before.reopened, 1);
  assert.ok(ms >= FIRST_TRY_MS && ms < 12_000 + 5_000, `걸린 시간 ${ms}ms`);
  assert.equal(stallSummary({ reopened: 1, idleCapped: 0 }), '멈춤 대비: 멈춤으로 다시 연 쪽 1 · networkidle 상한 넘김 0');
  assert.equal(stallNote(`…\n${stallSummary({ reopened: 1, idleCapped: 0 })}\n`), '멈춤으로 다시 연 쪽 1');
  assert.equal(stallNote('ℹ pass 3'), '', '0이면 찍지 않음');
  await context.close();
});

test('(나) 계속 안 열림: 다시 열어도 전과 같이 TimeoutError 로 실패', async () => {
  const before = { ...stallCounts };
  const page = await browser.newPage();
  const t0 = Date.now();
  await assert.rejects(page.goto(`${base}/never`, { timeout: 15_000 }), (e) => e.name === 'TimeoutError' && /Timeout 30000ms exceeded/.test(e.message));
  const ms = Date.now() - t0;
  assert.equal(seen.get('/never'), 2, '첫 시도 · 다시 열기 두 번만(그 이상 되풀이하지 않음)');
  assert.equal(stallCounts.reopened - before.reopened, 1);
  assert.ok(ms >= FIRST_TRY_MS + 30_000 - 500, `다시 열기는 원래 상한(15초) × 2 를 썼다: ${ms}ms`);
  // 다시 고치기 전 꼴(시간 초과 아닌 오류)은 다시 열지 않고 바로 실패
  await assert.rejects(page.goto('http://127.0.0.1:1/'), (e) => e.name !== 'TimeoutError');
  assert.equal(stallCounts.reopened - before.reopened, 1, '연결 거부는 다시 열지 않음');
  await page.close();
});

test('(다) networkidle 이 안 옴: 상한에서 세고 실제 조건으로 · 조건이 끝내 거짓이면 실패', async () => {
  const before = { ...stallCounts };
  const page = await browser.newPage();
  await page.goto(`${base}/busy`);
  const t0 = Date.now();
  await idle(page, '#ready');
  const ms = Date.now() - t0;
  assert.equal(stallCounts.idleCapped - before.idleCapped, 1);
  assert.ok(ms >= IDLE_CAP_MS - 200 && ms < IDLE_CAP_MS + 5_000, `상한 ${IDLE_CAP_MS}ms 근처에서 넘어감: ${ms}ms`);
  page.setDefaultTimeout(3_000);
  await assert.rejects(idle(page, '#missing'), (e) => e.name === 'TimeoutError', '실제 조건이 끝내 거짓이면 실패');
  await assert.rejects(idle(page, () => document.querySelector('#missing')), (e) => e.name === 'TimeoutError');
  assert.equal(stallCounts.idleCapped - before.idleCapped, 3);
  await page.close();
});
