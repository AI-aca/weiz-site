/**
 * 센터 메인 "데이터가 있는 상태" 시험: 실제 DB 대신 Supabase REST 요청을 가짜 응답으로 바꿔 화면을 확인한다.
 * 실제 DB 에는 아무것도 쓰지 않는다(요청은 브라우저 안에서 가로채 밖으로 나가지 않음).
 *
 * 준비: node scripts/build-fake.mjs  (가짜 글로 빌드 — 조회 코드가 돌도록 가짜 주소가 빌드에 들어간다)
 * 실행: node --test src/components/center/tests/fake-data.test.mjs
 * 캡처: reports/center-fake/*.png
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { respond } from '../../../../verify/fake-postgrest.mjs';
import { FAKE_FILES, FAKE_TABLES, LATE_POSTS } from '../../../../verify/fake-data.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
const PORT = Number(process.env.FAKE_PORT ?? 4391);
const BASE = `http://127.0.0.1:${PORT}`;
const SHOTS = path.join(ROOT, 'reports', 'center-fake');

const DATA = {
  ...FAKE_TABLES,
  posts: [...FAKE_TABLES.posts, ...LATE_POSTS],
  results: [
    { center_id: 'songdo', year: 2025, category: '영재학교', count: 7, is_visible: true },
    { center_id: 'songdo', year: 2026, category: '영재학교', count: 3, is_visible: true },
    { center_id: 'songdo', year: 2026, category: '과학고', count: 5, is_visible: true },
  ],
};

let server;
let browser;
const requests = [];

before(async () => {
  await mkdir(SHOTS, { recursive: true });
  server = spawn(process.execPath, [path.join(ROOT, 'node_modules/astro/bin/astro.mjs'), 'preview', '--host', '127.0.0.1', '--port', String(PORT)], {
    cwd: ROOT,
    stdio: 'ignore',
  });
  for (let i = 0; i < 100; i += 1) {
    try {
      if ((await fetch(`${BASE}/songdo/`)).ok) break;
    } catch {
      // 서버가 뜨는 중
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  browser = await chromium.launch();
});

after(async () => {
  await browser?.close();
  server?.kill();
});

async function open(pathname, width = 390) {
  const context = await browser.newContext({ viewport: { width, height: 800 }, isMobile: width < 1024, hasTouch: width < 1024, locale: 'ko-KR' });
  await context.route('**/rest/v1/**', (route) => {
    requests.push(route.request().method());
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(respond(route.request().url(), DATA)) });
  });
  await context.route('**/fake/**', (route) => {
    const file = FAKE_FILES[new URL(route.request().url()).pathname];
    return file ? route.fulfill({ status: 200, contentType: file.type, body: file.body }) : route.fulfill({ status: 404, body: '' });
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(BASE + pathname);
  return { page, errors, context };
}

/**
 * 섹션마다 화면 근처로 옮기고 조회 결과가 그려질 때까지 기다린다.
 * 실제 동작(src/lib/lazy-data.ts, center/lib/dom.ts whenNear): 조회 감시는 첫 화면이 끝난 뒤 시작하고,
 * 섹션이 화면 400px 안에 있을 때만 조회한다. 사람이 읽으며 내려가는 것처럼 섹션에 머물러 결과를 기다린다.
 */
async function scrollThrough(page, ready) {
  await page.waitForLoadState('load');
  for (const [id, fn] of ready) {
    // 감춘 칸(빌드 때 자료 0건)은 화면 위치가 없으므로 스크롤하지 않고 조회 결과만 기다린다.
    if (await page.locator(`#${id}`).isVisible()) await page.locator(`#${id}`).scrollIntoViewIfNeeded();
    await page.waitForFunction(fn, undefined, { timeout: 10_000 });
  }
  await page.locator('#map').scrollIntoViewIfNeeded();
}

test('송도 메인: 실적·로드맵 탭·센터 이야기(최신 조회)·공지사항(통합 포함), 관리자 입력은 글자로만', async () => {
  for (const width of [360, 1440]) {
    const { page, errors, context } = await open('/songdo/', width);
    // 빌드 때 그린 센터 이야기·공지사항이 처음부터 보인다(칩도).
    assert.equal(await page.locator('#stories').isVisible(), true);
    assert.equal(await page.locator('[data-chip="stories"]').isVisible(), true);
    assert.equal(await page.locator('[data-chip="notice"]').isVisible(), true);
    assert.deepEqual(await page.locator('[data-center-chips] a').allTextContents(), ['센터 소개', '과정', '로드맵', '센터 이야기', '공지사항', '오시는 길']);

    await scrollThrough(page, [
      ['results', () => document.querySelector('#results .results__num')?.textContent?.trim() === '3'],
      // 빌드 뒤 발행된 글(108)이 브라우저 조회로 더해진다(상단 고정 글 101 다음).
      ['stories', () => [...document.querySelectorAll('#stories [data-slot="title"]')].some((el) => el.textContent === '[가짜] 빌드 뒤 발행된 글')],
    ]);

    const nums = await page.locator('#results .results__num').allTextContents();
    // 디자인 A: 숫자가 있는 카테고리만 보인다('—' 칸 없음). 빌드 때 실적이 없어 감춰 둔 칸이 조회 뒤 나타난다.
    assert.deepEqual(nums, ['3', '5']);
    assert.equal(await page.locator('#results').isVisible(), true);

    const titles = await page.locator('#stories [data-slot="title"]').allTextContents();
    assert.ok(!titles.includes('[가짜] 임시저장 글'), '임시저장 글이 보입니다');
    assert.ok(!titles.includes('[가짜] 청라 행사'), '다른 센터 글이 보입니다');
    assert.equal(titles[0], '[가짜] 2학기 기말 수학 내신분석', '상단 고정 글이 먼저');
    assert.equal(await page.locator('#stories a[data-slot="link"]').first().getAttribute('href'), '/songdo/stories/101/');
    assert.equal(await page.locator('#stories a[data-slot="link"]').nth(1).getAttribute('href'), '/songdo/stories/view/?no=108');

    const rows = await page.locator('#notice .prow').allTextContents();
    assert.equal(rows.length, 3);
    assert.ok(rows.some((t) => t.includes('통합') && t.includes('[가짜] 통합 공지')), '통합 공지가 "통합" 표시와 함께 보여야 함');
    assert.match(rows[0], /고정/);
    assert.equal(await page.locator('#notice a', { hasText: '[가짜] 통합 공지' }).getAttribute('href'), '/notices/203/');

    assert.equal(await page.locator('#stories img[src="x"]').count(), 0, '제목의 HTML 이 해석되면 안 됨');
    assert.equal(await page.evaluate(() => window.__xss), undefined);

    await page.locator('#roadmap-tab-science').click();
    assert.equal(await page.locator('#roadmap-panel-science').isVisible(), true);
    assert.equal(await page.locator('#roadmap-panel-math').isVisible(), false);
    assert.equal(await page.evaluate(() => localStorage.getItem('weiz.center')), 'songdo');

    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: path.join(SHOTS, `songdo-${width}.png`), fullPage: true });
    assert.deepEqual(errors, []);
    await context.close();
  }
});

test('산본 메인: 센터 이야기 0건 → 칸·칩 감춤, 공지사항은 통합 공지만', async () => {
  const { page, errors, context } = await open('/sanbon/');
  assert.equal(await page.locator('#stories').isHidden(), true);
  assert.equal(await page.locator('[data-chip="stories"]').isHidden(), true);
  await page.locator('#notice').scrollIntoViewIfNeeded();
  await page.waitForTimeout(1500);
  assert.equal(await page.locator('#stories').isHidden(), true, '조회 뒤에도 0건이면 감춘 채여야 함');
  assert.deepEqual(await page.locator('#notice [data-slot="title"]').allTextContents(), ['[가짜] 통합 공지']);
  assert.deepEqual(errors, []);
  await context.close();
});

test('조회는 모두 GET(읽기)만', () => {
  assert.ok(requests.length > 0);
  assert.ok(requests.every((m) => m === 'GET'), `GET 외 요청: ${[...new Set(requests)]}`);
});
