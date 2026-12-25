/**
 * 화면끼리 같은 요소 점검(ui-audit)의 브라우저 준비: 가짜 글 빌드(dist)를 astro preview 로 띄우고,
 * 브라우저의 Supabase 조회(/rest/v1/**)를 가짜 자료(verify/fake-data.mjs)로 답한다. 실제 DB 에 닿지 않는다.
 * 점검 스크립트(audit.mjs)와 저장소 검사(same.e2e.mjs)가 같이 쓴다.
 */
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { idle, stallSafe } from '../lib/stall-safe.mjs';
import { respond, wantsObject } from '../../verify/fake-postgrest.mjs';
import { FAKE_FILES, FAKE_TABLES } from '../../verify/fake-data.mjs';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

/** 미리보기 서버를 띄우고 응답할 때까지 기다린다. 돌려받은 stop() 으로 끈다(남기지 않는다). */
export async function startPreview(port) {
  const base = `http://127.0.0.1:${port}`;
  const server = spawn(process.execPath, [path.join(ROOT, 'node_modules/astro/bin/astro.mjs'), 'preview', '--host', '127.0.0.1', '--port', String(port)], {
    cwd: ROOT,
    stdio: 'ignore',
  });
  let up = false;
  for (let i = 0; i < 100 && !up; i += 1) {
    try {
      up = (await fetch(`${base}/`)).ok;
    } catch {
      // 서버가 뜨는 중
    }
    if (!up) await new Promise((r) => setTimeout(r, 300));
  }
  if (!up) {
    server.kill();
    throw new Error(`미리보기 서버가 ${base} 에서 뜨지 않았습니다. npm run build 또는 node scripts/build-fake.mjs 를 먼저 하세요.`);
  }
  const html = await (await fetch(`${base}/songdo/stories/101/`)).text();
  if (!html.includes('[가짜]')) {
    server.kill();
    throw new Error('가짜 글 정적 페이지가 없습니다. node scripts/build-fake.mjs 로 먼저 빌드하세요.');
  }
  return { base, stop: () => server.kill() };
}

// 멈춤 대비(scripts/lib/stall-safe.mjs): 쪽 열기가 시간 초과면 한 번만 다시
export const launch = async () => stallSafe(await chromium.launch());

/**
 * 페이지를 연다. data 로 조회 결과를 바꿀 수 있다(글 수 0 · 1 · 2 … 장면).
 * scale: 기기 배율(휴대폰은 2 ~ 3). reduce: 움직임 줄이기 설정. block: 조회 요청(rest/v1)을 막는다(회선 끊김 장면).
 */
export async function openPage(browser, url, { width = 360, height = 800, scale = 1, data = FAKE_TABLES, reduce = false, block = false } = {}) {
  const context = await browser.newContext({
    viewport: { width, height },
    deviceScaleFactor: scale,
    isMobile: width < 1024,
    hasTouch: width < 1024,
    locale: 'ko-KR',
    reducedMotion: reduce ? 'reduce' : 'no-preference',
  });
  await context.route('**/rest/v1/**', async (route) => {
    if (block) return route.abort('connectionfailed');
    const req = route.request();
    if (req.method() !== 'GET' && req.method() !== 'HEAD') return route.fulfill({ status: 201, body: '' });
    let rows;
    try {
      rows = respond(req.url(), data);
    } catch (e) {
      if (!e.status) throw e;
      return route.fulfill({ status: e.status, json: e.body });
    }
    if (wantsObject(req.headers().accept)) {
      return rows.length ? route.fulfill({ json: rows[0] }) : route.fulfill({ status: 406, json: { code: 'PGRST116' } });
    }
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(rows) });
  });
  await context.route('**/fake/**', (route) => {
    const file = FAKE_FILES[new URL(route.request().url()).pathname];
    return file ? route.fulfill({ status: 200, contentType: file.type, body: file.body }) : route.fulfill({ status: 404, body: '' });
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(url);
  return { page, context, errors };
}

/**
 * 페이지 끝까지 천천히 내려 지연 조회 · 스크롤 움직임을 모두 끝낸 뒤 맨 위로 돌아간다.
 * 움직임이 끝나기를 기다려 최종 상태를 잰다.
 */
export async function settle(page) {
  // 구역 조회(whenNear)는 첫 화면이 끝난 뒤(afterFirstScreen: load · 첫 그리기 · 한가함 · 첫 화면 움직임)에 붙는다 — 그 전에 내리면 조회가 안 돈다
  await page.waitForLoadState('load');
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => undefined))));
  await page.evaluate(() => new Promise((r) => (window.requestIdleCallback ?? setTimeout)(() => r(), { timeout: 1000 })));
  await page.waitForTimeout(300);
  await page.evaluate(async () => {
    const step = Math.max(200, Math.floor(window.innerHeight * 0.6));
    for (let y = 0; y < document.documentElement.scrollHeight; y += step) {
      window.scrollTo(0, y);
      await new Promise((r) => setTimeout(r, 60));
    }
    window.scrollTo(0, document.documentElement.scrollHeight);
    await new Promise((r) => setTimeout(r, 300));
  });
  // 가까이 온 구역의 다시 조회(lib/lazy-data whenNear)가 끝날 때까지 — networkidle 만 보면 조회가 그 창 뒤에 끝난 회차에
  // 빌드 때 그림(설명회 자리 상자 1칸 · 입시정보 4장)을 재는 일이 있었다(ui-same 10회 중 1회꼴). 보이는 구역만, 넘으면 그대로 잰다.
  await page
    .waitForFunction(() => ![...document.querySelectorAll('[data-lazy]:not([data-loaded])')].some((el) => el.getClientRects().length), null, { timeout: 15000 })
    .catch(() => undefined);
  await idle(page).catch(() => undefined); // 상한 넘기면 아래 움직임 끝 · 각 시험의 data-loaded 기다림으로
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => undefined))));
  await page.waitForTimeout(200);
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => undefined))));
}

/** 가짜 자료에서 글만 바꾼 사본(글 수 장면). pick(post) 이 참인 글만 남긴다. */
export function withPosts(pick, data = FAKE_TABLES) {
  return { ...data, posts: data.posts.filter(pick) };
}
