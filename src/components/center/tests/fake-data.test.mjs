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

/** data: 브라우저 조회에 돌려줄 표. fail 이면 조회가 실패(500)한다. */
async function open(pathname, width = 390, { data = DATA, fail = false } = {}) {
  const context = await browser.newContext({ viewport: { width, height: 800 }, isMobile: width < 1024, hasTouch: width < 1024, locale: 'ko-KR' });
  const restUrls = [];
  await context.route('**/rest/v1/**', (route) => {
    requests.push(route.request().method());
    restUrls.push(route.request().url());
    if (fail) return route.fulfill({ status: 500, contentType: 'application/json', body: '{"message":"fake failure"}' });
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(respond(route.request().url(), data)) });
  });
  await context.route('**/fake/**', (route) => {
    const file = FAKE_FILES[new URL(route.request().url()).pathname];
    return file ? route.fulfill({ status: 200, contentType: file.type, body: file.body }) : route.fulfill({ status: 404, body: '' });
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(BASE + pathname);
  return { page, errors, context, restUrls };
}

/**
 * 섹션마다 화면 근처로 옮기고 조회 결과가 그려질 때까지 기다린다.
 * 실제 동작(src/lib/lazy-data.ts, center/lib/dom.ts whenNear): 조회 감시는 첫 화면이 끝난 뒤 시작하고,
 * 섹션이 화면 400px 안에 있을 때만 조회한다. 사람이 읽으며 내려가는 것처럼 섹션에 머물러 결과를 기다린다.
 */
async function scrollThrough(page, ready) {
  await page.waitForLoadState('load');
  for (const [id, fn] of ready) {
    // 감춘 칸(빌드 때 실적 0건 등)은 화면 위치가 없으므로 스크롤하지 않고 조회 결과만 기다린다.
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

const EMPTY = '준비 중입니다';

/** 칸이 보이고 제목이 그대로이며, 0건이면 '준비 중입니다'만(목록 감춤), 1건 이상이면 목록만 보이는지 확인한다. */
async function assertSection(page, id, title, empty) {
  assert.equal(await page.locator(`#${id}`).isVisible(), true, `#${id} 칸이 보여야 함`);
  assert.equal(await page.locator(`#${id} h2`).textContent(), title);
  assert.equal(await page.locator(`[data-chip="${id}"]`).isVisible(), true, `${id} 칩이 보여야 함`);
  const note = page.locator(`#${id} [data-empty]`);
  assert.equal(await note.isVisible(), empty, `#${id} '준비 중입니다' ${empty ? '보임' : '감춤'}`);
  assert.equal(await note.textContent(), EMPTY);
  assert.equal(await page.locator(`#${id} [data-list]`).isVisible(), !empty, `#${id} 목록 ${empty ? '감춤' : '보임'}`);
}

/** 칸 높이(첫 화면 뒤 칸은 content-visibility: auto 라 화면에 들어온 뒤 재야 실제 높이가 나온다). */
async function sectionHeight(page, id) {
  await page.locator(`#${id}`).scrollIntoViewIfNeeded();
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  return (await page.locator(`#${id}`).boundingBox())?.height ?? 0;
}

/** 칸 캡처: 화면에 들여 등장 모션(docs/10)이 끝난 뒤 찍는다. */
async function shot(page, id, name) {
  await page.locator(`#${id}`).scrollIntoViewIfNeeded();
  await page.waitForTimeout(1500);
  await page.locator(`#${id}`).screenshot({ path: path.join(SHOTS, name) });
}

/** 칸 근처로 옮겨 브라우저 조회가 끝나기를 기다린다(조회 결과가 같은 상태면 그대로 둔 채 시간만 준다). */
async function nearAndWait(page, id, fn) {
  await page.waitForLoadState('load');
  await page.locator(`#${id}`).scrollIntoViewIfNeeded();
  if (fn) await page.waitForFunction(fn, undefined, { timeout: 10_000 });
  else await page.waitForTimeout(2500);
}

test('산본 메인: 센터 이야기 0건 → 칸·칩은 보이고 "준비 중입니다", 공지사항은 통합 공지만', async () => {
  for (const width of [360, 1440]) {
    const { page, errors, context } = await open('/sanbon/', width);
    // 빌드 때 그린 상태: 센터 이야기 0건, 공지사항 2건(통합 공지 + 통합 안내 글 — 설명회·간담회 틀)
    await assertSection(page, 'stories', '센터 이야기', true);
    await assertSection(page, 'notice', '공지사항', false);
    await nearAndWait(page, 'stories');
    await nearAndWait(page, 'notice');
    await assertSection(page, 'stories', '센터 이야기', true);
    assert.deepEqual(await page.locator('#notice [data-slot="title"]').allTextContents(), ['[가짜] 통합 공지', '[가짜] 5개 센터 통합 설명회 안내']);
    // 빈 칸이 지나치게 커지지 않는다(제목 + 한 줄).
    const h = await sectionHeight(page, 'stories');
    assert.ok(h > 0 && h < (width < 1024 ? 320 : 480), `빈 센터 이야기 칸 높이 ${h}px`);
    await shot(page, 'stories', `sanbon-stories-empty-${width}.png`);
    await shot(page, 'notice', `sanbon-notice-1-${width}.png`);
    assert.deepEqual(errors, []);
    await context.close();
  }
});

test('빌드 때 0건 → 브라우저 조회로 글이 생기면 "준비 중입니다"가 사라지고 글이 보인다', async () => {
  const late = {
    ...FAKE_TABLES.posts.find((p) => p.type === 'story' && p.center_id === 'songdo'),
    id: 901,
    center_id: 'sanbon',
    pinned: false,
    title: '[가짜] 산본 첫 이야기',
  };
  const data = { ...DATA, posts: [...DATA.posts, late] };
  const { page, errors, context } = await open('/sanbon/', 360, { data });
  await assertSection(page, 'stories', '센터 이야기', true);
  await nearAndWait(page, 'stories', () => document.querySelector('#stories [data-empty]')?.hidden === true);
  await assertSection(page, 'stories', '센터 이야기', false);
  assert.deepEqual(await page.locator('#stories [data-slot="title"]').allTextContents(), ['[가짜] 산본 첫 이야기']);
  assert.equal(await page.locator('#stories a[data-slot="link"]').first().getAttribute('href'), '/sanbon/stories/view/?no=901');
  assert.deepEqual(errors, []);
  await context.close();
});

test('빌드 때 글 있음 → 브라우저 조회 0건이면 두 칸 모두 "준비 중입니다"(칸·칩 유지)', async () => {
  const data = { ...DATA, posts: [] };
  for (const width of [360, 1440]) {
    const { page, errors, context } = await open('/songdo/', width, { data });
    await assertSection(page, 'stories', '센터 이야기', false);
    await assertSection(page, 'notice', '공지사항', false);
    await nearAndWait(page, 'stories', () => document.querySelector('#stories [data-empty]')?.hidden === false);
    await nearAndWait(page, 'notice', () => document.querySelector('#notice [data-empty]')?.hidden === false);
    await assertSection(page, 'stories', '센터 이야기', true);
    await assertSection(page, 'notice', '공지사항', true);
    const h = await sectionHeight(page, 'notice');
    assert.ok(h > 0 && h < (width < 1024 ? 420 : 480), `빈 공지사항 칸 높이 ${h}px`);
    await shot(page, 'stories', `songdo-stories-empty-${width}.png`);
    await shot(page, 'notice', `songdo-notice-empty-${width}.png`);
    assert.deepEqual(errors, []);
    await context.close();
  }
});

test('조회 실패 → 빌드 때 그린 대로(0건 칸은 "준비 중입니다", 글 있는 칸은 글)', async () => {
  const { page, errors, context } = await open('/sanbon/', 360, { fail: true });
  await nearAndWait(page, 'stories');
  await nearAndWait(page, 'notice');
  await assertSection(page, 'stories', '센터 이야기', true);
  await assertSection(page, 'notice', '공지사항', false);
  assert.deepEqual(await page.locator('#notice [data-slot="title"]').allTextContents(), ['[가짜] 통합 공지', '[가짜] 5개 센터 통합 설명회 안내']);
  // 조회 실패는 콘솔 오류로만 남고 페이지 오류(예외)는 없어야 한다.
  assert.deepEqual(errors, []);
  await context.close();
});

test('글 목록 0건: 센터 이야기·공지사항·통합 공지 목록이 "준비 중입니다"', async () => {
  const data = { ...DATA, posts: [] };
  for (const pathname of ['/sanbon/stories/', '/songdo/notices/', '/notices/']) {
    const { page, errors, context } = await open(pathname, 360, { data });
    await page.locator('[data-status]:not([hidden])').waitFor({ timeout: 10_000 });
    assert.equal(await page.locator('[data-status]').textContent(), EMPTY, pathname);
    assert.equal(await page.locator('[data-list] > li').count(), 0, pathname);
    assert.deepEqual(errors, []);
    await context.close();
  }
  // 글이 있으면 문구가 없다.
  const { page, context } = await open('/songdo/notices/', 360);
  await page.locator('[data-list] > li').first().waitFor();
  assert.equal(await page.locator('[data-status]').isHidden(), true);
  await context.close();
});

/**
 * 청라·시흥배곧·김포한강 메인: 같은 틀이지만 센터마다 다른 값(이름·예약 양식의 센터·하단 바·센터 이야기·실적)이 맞게 들어가는지.
 * 가짜 글: 청라는 센터 이야기 1건(107), 시흥배곧·김포한강은 0건. 실적은 청라만 1건(조회 응답).
 */
const OTHER_CENTERS = [
  { id: 'cheongna', name: '청라센터', label: '청라', stories: ['[가짜] 청라 행사'], result: '4' },
  { id: 'baegot', name: '시흥배곧센터', label: '시흥배곧', stories: [], result: null },
  { id: 'gimpo', name: '김포한강센터', label: '김포한강', stories: [], result: null },
];

for (const c of OTHER_CENTERS) {
  test(`${c.label} 메인: 센터 이름·예약 양식 센터·하단 예약 바·센터 이야기(${c.stories.length ? '1건' : '준비 중입니다'})·통합 공지·실적`, async () => {
    // 실적 없는 센터에도 숨긴 실적(is_visible=false) 1건을 둔다: 조회에 이 센터·공개 조건이 빠지면 칸이 나타나 실패한다.
    const hiddenRows = c.result ? [] : [{ center_id: c.id, year: 2026, category: '영재학교', count: 9, is_visible: false }];
    const data = { ...DATA, results: [...DATA.results, { center_id: 'cheongna', year: 2026, category: '과학고', count: 4, is_visible: true }, ...hiddenRows] };
    for (const width of [360, 1440]) {
      const { page, errors, context, restUrls } = await open(`/${c.id}/`, width, { data });
      assert.equal(await page.title(), `${c.name} 수학·과학 학원 | WEIZ`);
      assert.match(await page.locator('h1').textContent(), new RegExp(`${c.name}$`));
      assert.equal(await page.locator('#reserve input[name="center_id"]').inputValue(), c.id, '예약 양식이 이 센터로 접수되어야 함');
      if (width < 1024) {
        const primary = page.locator('.bottom-bar__item--primary');
        assert.equal(await primary.isVisible(), true, '하단 예약 바');
        assert.equal(await primary.getAttribute('href'), `/${c.id}/#reserve`);
      }
      // 빌드 때 그린 칸
      await assertSection(page, 'stories', '센터 이야기', c.stories.length === 0);
      await assertSection(page, 'notice', '공지사항', false);
      // 브라우저 조회 뒤에도 같은 내용(다른 센터 글이 섞이지 않음)
      await nearAndWait(page, 'stories');
      await nearAndWait(page, 'notice');
      await assertSection(page, 'stories', '센터 이야기', c.stories.length === 0);
      if (c.stories.length) {
        assert.deepEqual(await page.locator('#stories [data-slot="title"]').allTextContents(), c.stories);
        assert.equal(await page.locator('#stories a[data-slot="link"]').first().getAttribute('href'), `/${c.id}/stories/107/`);
      }
      // 통합 공지 + 통합 안내 글(설명회·간담회 틀)이 5개 센터 메인 공지 칸에 함께 보인다
      assert.deepEqual(await page.locator('#notice [data-slot="title"]').allTextContents(), ['[가짜] 통합 공지', '[가짜] 5개 센터 통합 설명회 안내']);
      assert.equal(await page.locator('#notice a', { hasText: '[가짜] 5개 센터 통합 설명회 안내' }).getAttribute('href'), '/notices/234/');
      assert.equal(await page.locator('#notice a', { hasText: '[가짜] 통합 공지' }).getAttribute('href'), '/notices/203/');
      // 실적: 이 센터 실적만(송도 실적 3·5 가 보이면 안 됨). 없으면 칸을 감춘 채 둔다.
      if (c.result) {
        await page.waitForFunction(() => document.querySelector('#results .results__num')?.textContent?.trim() === '4', undefined, { timeout: 10_000 });
        assert.deepEqual(await page.locator('#results .results__num').allTextContents(), [c.result]);
        assert.equal(await page.locator('#results').isVisible(), true);
      } else {
        // 조회가 실제로 이 센터·공개 조건으로 나가고, 그 응답(0건)을 처리한 뒤에도 칸이 감춰져 있어야 한다.
        // (조회가 안 나가거나 다른 조건이면 아래 단언에서 실패한다. 1초 기다리고 감춰진 것만 보면 조회가 없어도 통과했다.)
        const isOwnQuery = (u) => {
          const q = new URL(u);
          return q.pathname.endsWith('/rest/v1/results') && q.searchParams.get('center_id') === `eq.${c.id}` && q.searchParams.get('is_visible') === 'eq.true';
        };
        for (let i = 0; i < 100 && !restUrls.some(isOwnQuery); i += 1) await page.waitForTimeout(100);
        const resultQueries = restUrls.filter((u) => new URL(u).pathname.endsWith('/rest/v1/results'));
        assert.equal(resultQueries.length, 1, `실적 조회는 한 번: ${resultQueries.join(' , ')}`);
        assert.ok(isOwnQuery(resultQueries[0]), `실적 조회 조건이 center_id=eq.${c.id}·is_visible=eq.true 여야 함: ${resultQueries[0]}`);
        await page.waitForLoadState('networkidle');
        assert.equal(await page.locator('#results').isVisible(), false, '실적이 없으면 칸을 감춘다');
        assert.equal(await page.locator('#results .results__num').count(), 0, '숨긴 실적(9)이 그려지면 안 됨');
      }
      assert.equal(await page.evaluate(() => localStorage.getItem('weiz.center')), c.id);
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.screenshot({ path: path.join(SHOTS, `${c.id}-${width}.png`), fullPage: true });
      assert.deepEqual(errors, []);
      await context.close();
    }
  });
}

test('산본 센터 이야기 목록: 0건 "준비 중입니다" → 조회로 글이 생기면 대체 주소 카드, 분류 거르기', async () => {
  for (const width of [360, 1440]) {
    const { page, errors, context } = await open('/sanbon/stories/', width);
    assert.equal(await page.title(), '센터 이야기 | 산본센터 | WEIZ');
    assert.equal(await page.locator('[data-category=""]').getAttribute('aria-current'), 'true', '처음엔 "전체"');
    assert.equal(await page.locator('[data-status]').textContent(), EMPTY);
    assert.equal(await page.locator('[data-status]').isVisible(), true);
    assert.equal(await page.locator('[data-list] > li').count(), 0);
    await page.waitForLoadState('networkidle');
    assert.equal(await page.locator('[data-status]').textContent(), EMPTY, '조회 뒤에도 0건이면 그대로');
    assert.deepEqual(errors, []);
    await context.close();
  }

  const late = {
    ...FAKE_TABLES.posts.find((p) => p.id === 104),
    id: 902,
    center_id: 'sanbon',
    category: '행사',
    title: '[가짜] 산본 행사 소식',
  };
  const data = { ...DATA, posts: [...DATA.posts, late] };
  const a = await open('/sanbon/stories/', 360, { data });
  await a.page.locator('[data-list] > li').first().waitFor({ timeout: 10_000 });
  assert.deepEqual(await a.page.locator('[data-list] [data-slot="title"]').allTextContents(), ['[가짜] 산본 행사 소식']);
  assert.equal(await a.page.locator('[data-list] a').first().getAttribute('href'), '/sanbon/stories/view/?no=902', '빌드 뒤 글은 대체 주소');
  assert.equal(await a.page.locator('[data-status]').isHidden(), true);
  await a.context.close();

  // 다른 분류를 고르면 그 분류 글이 없다는 안내
  const b = await open(`/sanbon/stories/?category=${encodeURIComponent('내신분석')}`, 360, { data });
  assert.equal(await b.page.locator('[data-category="내신분석"]').getAttribute('aria-current'), 'true');
  await b.page.waitForLoadState('networkidle');
  await b.page.locator('[data-status]', { hasText: "'내신분석' 분류의 글이 없습니다." }).waitFor({ timeout: 10_000 });
  assert.equal(await b.page.locator('[data-list] > li').count(), 0);
  await b.context.close();
});

test('조회는 모두 GET(읽기)만', () => {
  assert.ok(requests.length > 0);
  assert.ok(requests.every((m) => m === 'GET'), `GET 외 요청: ${[...new Set(requests)]}`);
});
