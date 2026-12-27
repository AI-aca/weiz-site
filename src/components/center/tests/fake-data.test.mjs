/**
 * 센터 메인 "데이터가 있는 상태" 시험: 실제 DB 대신 Supabase REST 요청을 가짜 응답으로 바꿔 화면을 확인한다.
 * 실제 DB 에는 아무것도 쓰지 않는다(요청은 브라우저 안에서 가로채 밖으로 나가지 않음).
 *
 * 준비: node scripts/build-fake.mjs  (가짜 글로 빌드 — 조회 코드가 돌도록 가짜 주소가 빌드에 들어간다)
 * 실행: node --test src/components/center/tests/fake-data.test.mjs
 * 캡처: reports/center-fake/*.png
 */
import { test, before, after, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { STALL_WAIT_MS, firstScreenLaid, idle, stallSafe } from '../../../../scripts/lib/stall-safe.mjs';
import { trackPages } from '../../../../scripts/lib/close-pages.mjs';
import { AxeBuilder } from '@axe-core/playwright';
import { answer } from '../../../../verify/fake-postgrest.mjs';
import { EV_BARE, EV_HUB, EV_OPEN, FAKE_FILES, FAKE_RESULT_ENTRIES, FAKE_TABLES, LATE_POSTS, withoutResultTables } from '../../../../verify/fake-data.mjs';
import { CHIP_VIEWPORTS, checkButtonsSolid, checkCarousel, checkChip, checkNoScript, checkReduced, heroState, photoFit, slideBands } from '../../../lib/__tests__/hero-e2e.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
const PORT = Number(process.env.FAKE_PORT ?? 4391);
const BASE = `http://127.0.0.1:${PORT}`;
const SHOTS = path.join(ROOT, 'reports', 'center-fake');

// 합격 실적은 9단계 학생별 줄(result_entries, FAKE_TABLES 에 든 [가짜] 19줄 — 빌드 때도 같은 자료). 산본 줄은 없다.
const DATA = {
  ...FAKE_TABLES,
  posts: [...FAKE_TABLES.posts, ...LATE_POSTS],
};

/** 안내 글 없는 일정(EV_BARE)이 없는 자료 — 그 카드가 최근 3건 안에 드는 것은 posts/tests/reserve.e2e.mjs 가 본다 */
const NO_BARE = { ...DATA, events: DATA.events.filter((e) => e.id !== EV_BARE) };

/** 센터별 숫자판(가짜 자료에서 센 값): [구분 이름, 숫자+단위]. 0 인 구분은 칸이 없다 */
const BOARD = {
  songdo: [
    ['영재학교', '5명'],
    ['과학고', '3명'],
    ['영재교육원', '3명'],
    ['경시대회', '2건'],
  ],
  cheongna: [
    ['영재학교', '1명'],
    ['과학고', '1명'],
    ['자사고·외고·국제고', '2명'],
  ],
  baegot: [['과학고', '1명']],
  gimpo: [
    ['영재학교', '2명'],
    ['과학고', '1명'],
  ],
};

/** 실명 · 숨긴 줄이 화면 · HTML 에 없어야 한다(가짜 자료의 student_name · 숨긴 줄의 가린 이름) */
// 한두 글자 실명('가' · '가짜')은 '[가짜]' 표시와 겹쳐 글자 검사로 가릴 수 없으므로 세 글자 이상만 본다.
const SECRET_TEXT = [...new Set(FAKE_RESULT_ENTRIES.map((r) => r.student_name))].filter((n) => n.length >= 3);
const HIDDEN_MASKED = FAKE_RESULT_ENTRIES.filter((r) => !r.is_visible).map((r) => r.masked_name);

async function board(page) {
  return page.locator('#results .board__stat').evaluateAll((cells) =>
    // 구분 이름은 긴 이름으로 본다(1024px 미만 화면은 짧은 이름 .board__ks 를 보인다)
    cells.map((c) => [(c.querySelector('.board__kl') ?? c.querySelector('dt'))?.textContent?.trim(), c.querySelector('.board__fig')?.textContent?.replace(/\s+/g, '')]),
  );
}

async function assertNoPrivate(page) {
  const html = await page.content();
  for (const name of SECRET_TEXT) assert.ok(!html.includes(name), `실명이 페이지에 있음: ${name}`);
  const text = await page.locator('#results').innerText();
  for (const m of HIDDEN_MASKED) assert.ok(!text.includes(m), `숨긴 줄이 보임: ${m}`);
}

/** 숫자판 아래 "실적 전체 보기"가 그 센터 범위로 가는지, 학생별 줄 목록이 센터 페이지에 없는지 */
async function assertBoardLink(page, centerId) {
  const link = page.locator('#results a', { hasText: '실적 전체 보기' });
  assert.equal(await link.isVisible(), true, '실적 전체 보기 링크');
  assert.equal(await link.getAttribute('href'), `/${centerId}/results/`);
  assert.ok(((await link.boundingBox())?.height ?? 0) >= 44, '링크 높이 44px 이상');
  assert.equal(await page.locator('#results li').count(), 0, '센터 페이지에 학생별 줄 목록 없음');
  assert.equal(await page.locator('#results').getByText('역대 누적').isVisible(), true);
}

/** 다시 조회는 합계 보기 한 번(그 센터 범위)뿐, 줄 · 설정 조회 없음 */
function assertTotalsOnly(restUrls, centerId) {
  const paths = restUrls.map((u) => new URL(u));
  const totals = paths.filter((q) => q.pathname.endsWith('/rest/v1/result_entry_totals'));
  assert.equal(totals.length, 1, `합계 조회는 한 번: ${totals.map(String).join(' , ')}`);
  assert.equal(totals[0].searchParams.get('scope'), `eq.${centerId}`);
  assert.equal(paths.filter((q) => /\/rest\/v1\/result_(entries|settings)$/.test(q.pathname)).length, 0, '줄 · 설정 조회 없음');
}

/** 실적 칸이 '준비 중입니다'만 보이는지(칸 · 제목은 그대로) */
async function assertResultsPreparing(page, preparing) {
  assert.equal(await page.locator('#results').isVisible(), true, '#results 칸은 늘 보인다');
  assert.equal(await page.locator('#results h2').textContent(), '합격 실적');
  assert.equal(await page.locator('#results [data-empty]').isVisible(), preparing, `실적 '준비 중입니다' ${preparing ? '보임' : '감춤'}`);
  // 보일 때 글. 숫자가 있을 때 빌드 HTML 에 글자가 없는 것은 '빌드 HTML' 시험이 본다(그리기 미룸 칸은 다시 조회가 먼저 끝날 수 있음)
  if (preparing) assert.equal(await page.locator('#results [data-empty]').textContent(), '준비 중입니다');
  assert.equal(await page.locator('#results [data-body]').isVisible(), !preparing);
  assert.equal(await page.locator('#results a', { hasText: '실적 전체 보기' }).isVisible(), !preparing, '준비 중이면 링크 없음');
}

let server;
let browser;
let pages; // 연 창 — 시험마다(떨어진 때도) 닫는다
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
  browser = stallSafe(await chromium.launch()); // 멈춤 대비: 쪽 열기 시간 초과면 한 번만 다시
  pages = trackPages(browser);
});

afterEach(() => pages?.closeAll());
after(async () => {
  await browser?.close();
  server?.kill();
});

/**
 * data: 브라우저 조회에 돌려줄 표. fail 이면 조회가 실패(500)한다.
 * ctx: 브라우저 창 설정 덧붙임(reducedMotion 등). clock: 시계를 흉내 내어(page.clock) 6초 넘김을 기다리지 않고 돌린다.
 */
async function open(pathname, width = 390, { data = DATA, fail = false, ctx = {}, clock = false, init } = {}) {
  const context = await browser.newContext({ viewport: { width, height: 800 }, isMobile: width < 1024, hasTouch: width < 1024, locale: 'ko-KR', ...ctx });
  if (clock) await context.clock.install();
  if (init) await context.addInitScript(init);
  const restUrls = [];
  await context.route('**/rest/v1/**', (route) => {
    requests.push(route.request().method());
    restUrls.push(route.request().url());
    if (fail) return route.fulfill({ status: 500, contentType: 'application/json', body: '{"message":"fake failure"}' });
    const r = route.request();
    const res = answer(r.url(), data, { method: r.method(), accept: r.headers().accept ?? '', prefer: r.headers().prefer ?? '' });
    return route.fulfill({ status: res.status, contentType: 'application/json', headers: res.headers, body: res.json === undefined ? '' : JSON.stringify(res.json) });
  });
  await context.route('**/fake/**', (route) => {
    const file = FAKE_FILES[new URL(route.request().url()).pathname];
    return file ? route.fulfill({ status: 200, contentType: file.type, body: file.body }) : route.fulfill({ status: 404, body: '' });
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(BASE + pathname);
  await firstScreenLaid(page);
  return { page, errors, context, restUrls };
}

/**
 * 섹션마다 화면 근처로 옮기고 조회 결과가 그려질 때까지 기다린다.
 * 실제 동작(src/lib/lazy-data.ts, center/lib/dom.ts whenNear): 섹션이 화면 400px 안에 왔거나 지나간 것을 처음부터 기억했다가
 * 첫 화면이 끝난 뒤 한 번 조회한다. 사람이 읽으며 내려가는 것처럼 섹션에 머물러 결과를 기다린다.
 */
async function scrollThrough(page, ready) {
  await page.waitForLoadState('load');
  for (const [id, fn] of ready) {
    // 감춘 칸(빌드 때 실적 0건 등)은 화면 위치가 없으므로 스크롤하지 않고 조회 결과만 기다린다.
    if (await page.locator(`#${id}`).isVisible()) await page.locator(`#${id}`).scrollIntoViewIfNeeded();
    await page.waitForFunction(fn, undefined, { timeout: STALL_WAIT_MS }); // 멈춤(10초) 회차에 조회가 10초를 넘긴 일이 있었다
  }
  await page.locator('#map').scrollIntoViewIfNeeded();
}

test('송도 메인: 실적·로드맵 탭·센터 이야기(최신 조회)·공지사항(통합 포함), 관리자 입력은 글자로만', async () => {
  for (const width of [360, 1440]) {
    const { page, errors, context, restUrls } = await open('/songdo/', width, { data: NO_BARE });
    // 빌드 때 그린 실적: 그 센터 숫자판(0 인 구분 없음) + 실적 전체 보기(그 센터 범위). 학생별 줄은 /results/ 에만.
    await assertResultsPreparing(page, false);
    assert.deepEqual(await board(page), BOARD.songdo);
    await assertBoardLink(page, 'songdo');
    await assertNoPrivate(page);
    await assertBottomBar(page, width, 'songdo');
    // 빌드 때 그린 센터 이야기·공지사항이 처음부터 보인다(칩도).
    assert.equal(await page.locator('#stories').isVisible(), true);
    assert.equal(await page.locator('[data-chip="stories"]').isVisible(), true);
    assert.equal(await page.locator('[data-chip="notice"]').isVisible(), true);
    assert.deepEqual(await page.locator('[data-center-chips] a').allTextContents(), ['센터 소개', '센터 이야기', '공지사항', '입시정보', '학습 과정', '로드맵', '오시는 길']);
    // 입시정보는 섹션이 아닌 /admission/ 링크라 data-chip(현재 섹션 강조 · 구역 이동 대상)이 없다.
    assert.equal(await page.locator('[data-center-chips] a[href="/admission/"]').getAttribute('data-chip'), null);

    const isTotals = (u) => new URL(u).pathname.endsWith('/rest/v1/result_entry_totals');
    await scrollThrough(page, [
      ['results', () => !!document.querySelector('#results')?.dataset.loaded],
      // 빌드 뒤 발행된 글(108)이 브라우저 조회로 더해진다(상단 고정 글 101 다음).
      ['stories', () => [...document.querySelectorAll('#stories [data-slot="title"]')].some((el) => el.textContent === '[가짜] 빌드 뒤 발행된 글')],
      ['notice', () => document.querySelector('#notice')?.dataset.loaded === 'ok'],
    ]);
    for (let i = 0; i < 100 && !restUrls.some(isTotals); i += 1) await page.waitForTimeout(100);
    await idle(page, RESULTS_LOADED);
    assertTotalsOnly(restUrls, 'songdo');
    // 다시 그린 뒤에도 같은 값
    assert.deepEqual(await board(page), BOARD.songdo);
    await assertBoardLink(page, 'songdo');
    await shot(page, 'results', `songdo-results-${width}.png`);

    const titles = await page.locator('#stories [data-slot="title"]').allTextContents();
    assert.ok(!titles.includes('[가짜] 임시저장 글'), '임시저장 글이 보입니다');
    assert.ok(!titles.includes('[가짜] 청라 이모저모'), '다른 센터 글이 보입니다');
    assert.equal(titles[0], '[가짜] 2학기 기말 수학 내신분석', '상단 고정 글이 먼저');
    assert.equal(await page.locator('#stories a[data-slot="link"]').first().getAttribute('href'), '/songdo/stories/101/');
    assert.equal(await page.locator('#stories a[data-slot="link"]').nth(1).getAttribute('href'), '/songdo/stories/view/?no=108');

    const rows = await page.locator('#notice [data-list] > li.pcard').allTextContents();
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
  // 보일 때 글. 글이 있을 때 빌드 HTML 에 글자가 없는 것은 '빌드 HTML' 시험이 본다(posts/empty.ts)
  if (empty) assert.equal(await note.textContent(), EMPTY);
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

/**
 * 모바일 하단 고정 바: [전화] · [예약하기] 2칸(카카오톡 상담은 쓰지 않음, 원장 결정 2026-12-12).
 * 두 칸은 같은 폭 · 누르는 높이 44px 이상, 예약하기는 이 센터 예약 양식으로 간다. 1024px 이상에서는 숨긴다.
 * 구조화 데이터(JSON-LD)에도 카카오 채널(sameAs)이 없다.
 */
async function assertBottomBar(page, width, centerId) {
  const bar = page.locator('[data-bottom-bar]');
  assert.equal(await page.locator('#bottom-sheet-kakao').count(), 0, '카카오톡 상담 창이 남아 있음');
  assert.ok(!/카카오/.test(await bar.textContent()), '하단 바에 카카오톡이 남아 있음');
  for (const json of await page.locator('script[type="application/ld+json"]').allTextContents()) {
    assert.ok(!/sameAs|kakao/i.test(json), `JSON-LD 에 카카오 채널(sameAs)이 남아 있음: ${json.slice(0, 120)}`);
  }
  if (width >= 1024) {
    assert.equal(await bar.isVisible(), false, '1024px 이상에서는 하단 바를 숨김');
    return;
  }
  const items = bar.locator('.bottom-bar__item');
  assert.equal(await items.count(), 2, '하단 바는 2칸');
  assert.equal((await items.nth(0).evaluate((el) => el.firstChild?.textContent ?? '')).trim(), '전화');
  assert.equal((await items.nth(1).textContent()).trim(), '예약하기');
  assert.equal(await items.nth(1).getAttribute('href'), `/${centerId}/#reserve`);
  const boxes = await items.evaluateAll((els) => els.map((el) => el.getBoundingClientRect().toJSON()));
  for (const b of boxes) assert.ok(b.height >= 44, `하단 바 칸 높이 ${b.height}px < 44px`);
  assert.ok(Math.abs(boxes[0].width - boxes[1].width) <= 1, `두 칸 폭이 다름: ${boxes[0].width} / ${boxes[1].width}`);
  assert.ok(Math.abs(boxes[0].top - boxes[1].top) <= 1, '두 칸이 한 줄에 있지 않음');
}

/** 칸 근처로 옮겨 브라우저 조회가 끝나기를 기다린다(조회 결과가 같은 상태면 그대로 둔 채 시간만 준다). */
/** networkidle 상한을 넘겼을 때 기다리는 실제 조건(평소에도 기다림 — 조회 끝 표시 data-loaded) */
const RESULTS_LOADED = '#results[data-loaded]';
const LIST_LOADED = '[data-post-list][data-loaded]';

async function nearAndWait(page, id, fn) {
  await page.waitForLoadState('load');
  await page.locator(`#${id}`).scrollIntoViewIfNeeded();
  if (fn) await page.waitForFunction(fn, undefined, { timeout: STALL_WAIT_MS });
  else await page.waitForTimeout(2500);
}

test('산본 메인: 센터 이야기 0건 → 칸·칩은 보이고 "준비 중입니다", 공지사항은 통합 공지만', async () => {
  for (const width of [360, 1440]) {
    const { page, errors, context } = await open('/sanbon/', width);
    // 합격 실적: 산본 줄 없음 → 칸 · 제목은 두고 '준비 중입니다'(빌드 때 · 다시 조회 뒤 모두)
    await assertResultsPreparing(page, true);
    await nearAndWait(page, 'results');
    await idle(page, RESULTS_LOADED);
    await assertResultsPreparing(page, true);
    assert.equal(await page.locator('#results .board__stat').count(), 0);
    const rh = await sectionHeight(page, 'results');
    assert.ok(rh > 0 && rh < (width < 1024 ? 320 : 480), `빈 실적 칸 높이 ${rh}px`);
    await shot(page, 'results', `sanbon-results-empty-${width}.png`);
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

test('빌드 HTML: 글 · 실적이 있는 칸에는 숨은 "준비 중" 글자가 없고 요약 없는 카드에 빈 요약 칸이 없다(송도 메인 · 목록, 방문자 화면 점검 2026-12-17 N5)', async () => {
  for (const pathname of ['/songdo/', '/songdo/stories/', '/songdo/notices/']) {
    // 브라우저가 채울 카드 틀(<template>)은 빼고 본다 — 틀의 요약 칸은 채울 때 요약이 없으면 뺀다(client.ts fillCard)
    const html = (await (await fetch(`${BASE}${pathname}`)).text()).replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>|<template[\s\S]*?<\/template>/g, ' ');
    // 글자만 읽는 로봇처럼: 태그 · 속성을 빼고 남는 글
    const text = html.replace(/<[^>]*>/g, ' ');
    assert.doesNotMatch(text, /준비 중/, `${pathname}: 내용이 있는데 '준비 중' 글자가 HTML 에 남음`);
    assert.doesNotMatch(html, /class="pcard__summary"[^>]*>\s*<\/span>/, `${pathname}: 빈 요약 칸(.pcard__summary)이 남음`);
  }
  // 빈 칸이 생기기 전 시험이 실제로 무엇을 보는지: 송도 메인에 요약 없는 글 카드가 있어야 위 단언이 뜻이 있다
  const home = await (await fetch(`${BASE}/songdo/`)).text();
  assert.ok((home.match(/class="pcard__link"/g) ?? []).length > (home.match(/class="pcard__summary"/g) ?? []).length, '요약 없는 카드가 없어 시험이 비어 있음');
  assert.match(home, /data-empty hidden/, '숨은 빈 상태 칸 자체는 남아 있어야(나중에 0건이 되면 글을 넣음)');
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
  const data = { ...DATA, posts: [], events: [] };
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
  const data = { ...DATA, posts: [], events: [] };
  for (const pathname of ['/sanbon/stories/', '/songdo/notices/', '/notices/']) {
    const { page, errors, context } = await open(pathname, 360, { data });
    await page.locator('[data-status]:not([hidden])').waitFor({ timeout: STALL_WAIT_MS });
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
 * 가짜 글: 청라는 센터 이야기 1건(107), 시흥배곧·김포한강은 0건. 실적은 가짜 학생별 줄에서 그 센터가 center_ids 에 든 공개 줄(BOARD).
 */
const OTHER_CENTERS = [
  { id: 'cheongna', name: '청라센터', label: '청라', stories: ['[가짜] 청라 이모저모'] },
  { id: 'baegot', name: '시흥배곧센터', label: '시흥배곧', stories: [] },
  { id: 'gimpo', name: '김포한강센터', label: '김포한강', stories: [] },
];

for (const c of OTHER_CENTERS) {
  test(`${c.label} 메인: 센터 이름·예약 양식 센터·하단 예약 바·센터 이야기(${c.stories.length ? '1건' : '준비 중입니다'})·통합 공지·실적`, async () => {
    const data = DATA;
    for (const width of [360, 1440]) {
      const { page, errors, context, restUrls } = await open(`/${c.id}/`, width, { data });
      assert.equal(await page.title(), `${c.name} 수학·과학 학원 | WEIZMANN`);
      assert.match(await page.locator('h1').textContent(), new RegExp(`${c.name}$`));
      assert.equal(await page.locator('#reserve [name="center_id"]').inputValue(), c.id, '예약 양식이 이 센터로 접수되어야 함');
      await assertBottomBar(page, width, c.id);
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
      // 실적: 이 센터가 center_ids 에 든 공개 줄만(다른 센터 줄 · 숨긴 줄 없음). 빌드 때 · 다시 조회 뒤 같은 값.
      await assertResultsPreparing(page, false);
      assert.deepEqual(await board(page), BOARD[c.id]);
      await nearAndWait(page, 'results');
      for (let i = 0; i < 100 && !restUrls.some((u) => new URL(u).pathname.endsWith('/rest/v1/result_entry_totals')); i += 1) await page.waitForTimeout(100);
      await idle(page, RESULTS_LOADED);
      assertTotalsOnly(restUrls, c.id);
      assert.deepEqual(await board(page), BOARD[c.id]);
      await assertBoardLink(page, c.id);
      await assertNoPrivate(page);
      await shot(page, 'results', `${c.id}-results-${width}.png`);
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
    assert.equal(await page.title(), '센터 이야기 | 산본센터 | WEIZMANN');
    assert.equal(await page.locator('[data-category=""]').getAttribute('aria-current'), 'true', '처음엔 "전체"');
    assert.equal(await page.locator('[data-status]').textContent(), EMPTY);
    assert.equal(await page.locator('[data-status]').isVisible(), true);
    assert.equal(await page.locator('[data-list] > li').count(), 0);
    await idle(page, LIST_LOADED);
    assert.equal(await page.locator('[data-status]').textContent(), EMPTY, '조회 뒤에도 0건이면 그대로');
    assert.deepEqual(errors, []);
    await context.close();
  }

  const late = {
    ...FAKE_TABLES.posts.find((p) => p.id === 104),
    id: 902,
    center_id: 'sanbon',
    category: '센터 이모저모',
    title: '[가짜] 산본 이모저모 소식',
  };
  const data = { ...DATA, posts: [...DATA.posts, late] };
  const a = await open('/sanbon/stories/', 360, { data });
  await a.page.locator('[data-list] > li').first().waitFor({ timeout: STALL_WAIT_MS });
  assert.deepEqual(await a.page.locator('[data-list] [data-slot="title"]').allTextContents(), ['[가짜] 산본 이모저모 소식']);
  assert.equal(await a.page.locator('[data-list] a').first().getAttribute('href'), '/sanbon/stories/view/?no=902', '빌드 뒤 글은 대체 주소');
  assert.equal(await a.page.locator('[data-status]').isHidden(), true);
  await a.context.close();

  // 다른 분류를 고르면 그 분류 글이 없다는 안내
  const b = await open(`/sanbon/stories/?category=${encodeURIComponent('내신분석')}`, 360, { data });
  assert.equal(await b.page.locator('[data-category="내신분석"]').getAttribute('aria-current'), 'true');
  await idle(b.page, LIST_LOADED);
  await b.page.locator('[data-status]', { hasText: "'내신분석' 분류의 글이 없습니다." }).waitFor({ timeout: STALL_WAIT_MS });
  assert.equal(await b.page.locator('[data-list] > li').count(), 0);
  await b.context.close();
});

test('실적 표 없음(운영 DB 적용 전): 빌드 때 줄이 있어도 다시 조회가 표 없음이면 "준비 중입니다"', async () => {
  const data = withoutResultTables(DATA);
  for (const width of [360, 1440]) {
    const { page, errors, context } = await open('/songdo/', width, { data });
    await assertResultsPreparing(page, false);
    await nearAndWait(page, 'results', () => document.querySelector('#results [data-empty]')?.hidden === false);
    await assertResultsPreparing(page, true);
    await shot(page, 'results', `songdo-results-missing-${width}.png`);
    assert.deepEqual(errors, []);
    await context.close();
  }
});

test('실적 조회 실패(500): 빌드 때 그린 대로 둔다', async () => {
  const { page, errors, context } = await open('/songdo/', 360, { fail: true });
  await nearAndWait(page, 'results');
  await idle(page, RESULTS_LOADED);
  await assertResultsPreparing(page, false);
  assert.deepEqual(await board(page), BOARD.songdo);
  assert.deepEqual(errors, []);
  await context.close();
});

test('산본: 빌드 때 0줄 → 다시 조회로 공개 줄이 생기면 숫자판 · 링크가 보인다(숨긴 줄은 안 셈)', async () => {
  const base = FAKE_RESULT_ENTRIES[0];
  const extra = [
    { ...base, id: 'aaaaaaaa-0000-4000-8000-000000000990', center_id: 'sanbon', center_ids: ['sanbon'], category: 'science_hs', institution: '[가짜] 산본과학고', masked_name: '가O하', school_year: 2027 },
    { ...base, id: 'aaaaaaaa-0000-4000-8000-000000000991', center_id: 'sanbon', center_ids: ['sanbon'], category: 'science_hs', institution: '[가짜] 산본과학고', masked_name: '가O두', is_visible: false },
  ];
  const entries = [...DATA.result_entries, ...extra];
  const data = { ...DATA, result_entries: entries };
  const { page, errors, context } = await open('/sanbon/', 360, { data });
  await assertResultsPreparing(page, true);
  await nearAndWait(page, 'results', () => document.querySelector('#results [data-empty]')?.hidden === true);
  await assertResultsPreparing(page, false);
  assert.deepEqual(await board(page), [['과학고', '1명']]);
  await assertBoardLink(page, 'sanbon');
  assert.deepEqual(errors, []);
  await context.close();
});

test('스크립트 끔: 다섯 센터 모두 빌드 때 그린 숫자판 · 링크(산본은 "준비 중입니다")가 보인다', async () => {
  for (const width of [360, 1440]) {
    const context = await browser.newContext({ viewport: { width, height: 800 }, javaScriptEnabled: false, locale: 'ko-KR' });
    const page = await context.newPage();
    for (const id of ['songdo', 'cheongna', 'baegot', 'gimpo', 'sanbon']) {
      await page.goto(`${BASE}/${id}/`);
      if (id === 'sanbon') {
        await assertResultsPreparing(page, true);
      } else {
        await assertResultsPreparing(page, false);
        assert.deepEqual(await board(page), BOARD[id]);
        await assertBoardLink(page, id);
      }
      if (id === 'songdo' || id === 'sanbon') {
        await page.locator('#results').scrollIntoViewIfNeeded();
        await page.locator('#results').screenshot({ path: path.join(SHOTS, `${id}-results-nojs-${width}.png`) });
      }
    }
    // 링크가 그 센터의 실적 화면으로 열린다
    await page.goto(`${BASE}/cheongna/`);
    await page.locator('#results a', { hasText: '실적 전체 보기' }).click();
    await page.waitForLoadState('load');
    assert.equal(new URL(page.url()).pathname + new URL(page.url()).search, '/cheongna/results/');
    assert.equal(await page.locator('#results').count(), 1, '센터 실적 화면의 실적 칸');
    await context.close();
  }
});

/**
 * 맨 위 넘김 화면 장면(가짜 자료): 센터 소개 → 그 센터 합격 실적(영재학교 · 과학고, 0 인 구분 없음 · 둘 다 0 이면 장면 없음)
 * → 진단 예약 → 설명회 · 간담회(그 센터 · 통합 중 신청 받는 것 먼저 · 가까운 순 — 송도는 송도 간담회 EV_OPEN, 나머지는 통합 설명회 EV_HUB,
 * 라벨에 어느 센터 일정인지) → 공지(그 센터 + 통합, 고정 먼저 · 최신, 설명회 · 간담회 안내 글 빼고 — Item 157). 5장 이하, 산본은 실적 줄이 없어 4장.
 */
const HUB_SCOPE = '다섯 개 센터 통합';
const HERO = {
  songdo: [['영재학교', '5명'], ['과학고', '3명']],
  cheongna: [['영재학교', '1명'], ['과학고', '1명']],
  baegot: [['과학고', '1명']],
  gimpo: [['영재학교', '2명'], ['과학고', '1명']],
  sanbon: [],
};

const heroSlides = (page) =>
  page.locator('#about [data-hc-slide]').evaluateAll((els) =>
    els.map((el) => ({
      kind: el.dataset.hcKind,
      label: el.querySelector('.hs__label')?.textContent?.trim() ?? null,
      title: [...(el.querySelector('h1, h2')?.childNodes ?? [])].map((c) => (c.nodeName === 'BR' ? ' ' : c.textContent)).join('').replace(/\s+/g, ' ').trim(),
      stats: [...el.querySelectorAll('.hs__stat')].map((c) => [c.querySelector('dt')?.textContent, c.querySelector('.sr-only')?.textContent]),
      links: [...el.querySelectorAll('.hs__actions a')].map((a) => `${a.textContent.replace(/\s+/g, ' ').trim()} ${a.getAttribute('href')}`),
      lazy: [...el.querySelectorAll('img')].map((i) => i.getAttribute('loading')),
    })),
  );

test('맨 위 넘김 화면(센터 5곳): 센터 소개 → 그 센터 실적(영재학교 · 과학고) → 진단 예약 → 설명회 · 간담회 → 공지, 실적 0 이면 장면 없음 · 5장 이하', async () => {
  for (const id of ['songdo', 'cheongna', 'baegot', 'gimpo', 'sanbon']) {
    const { page, errors, context } = await open(`/${id}/`, 360, { clock: true });
    await page.waitForLoadState('load');
    const slides = await heroSlides(page);
    const name = await page.locator('#about-title').evaluate((el) => el.textContent.replace(/WEIZMANN/, '').replace(/\s+/g, ''));
    const expect = [
      ...(HERO[id].length
        ? [{ kind: 'results', label: `${name} · 역대 누적`, title: '합격 실적', stats: HERO[id], links: [`실적 전체 보기 → /${id}/results/`], lazy: ['lazy'] }]
        : []),
      { kind: 'reserve', label: name, title: '진단 테스트 · 상담 예약', stats: [], links: ['진단 테스트 예약 #reserve'], lazy: ['lazy'] },
      id === 'songdo'
        ? { kind: 'event', label: '송도센터 · 간담회', title: '[가짜] 중등 학부모 간담회 안내', stats: [], links: [`참석 예약 /reserve/?type=event&event=${EV_OPEN}&center=songdo`, '공지사항 전체 보기 /songdo/notices/'], lazy: ['lazy'] }
        : // 통합 설명회([가짜] ev-234)는 재원생 대상 — 라벨 끝에 "재원생 대상"(PR #250 재채점 고칠 것 #4)
          { kind: 'event', label: `${HUB_SCOPE} · 설명회 · 재원생 대상`, title: '[가짜] 5개 센터 통합 설명회 안내', stats: [], links: [`참석 예약 /reserve/?type=event&event=${EV_HUB}`, `공지사항 전체 보기 /${id}/notices/`], lazy: ['lazy'] },
      id === 'songdo'
        ? { kind: 'notice', label: '송도센터 · 일반 공지', title: '[가짜] 송도 고정 공지', stats: [], links: ['공지 보기 → /songdo/notices/201/'], lazy: ['lazy'] }
        : { kind: 'notice', label: `${HUB_SCOPE} · 일반 공지`, title: '[가짜] 통합 공지', stats: [], links: ['공지 보기 → /notices/203/'], lazy: ['lazy'] },
    ];
    assert.ok(expect.length + 1 <= 5, `${id}: 넘김 장면 5장 이하`);
    assert.deepEqual(slides.slice(1), expect, id);
    assert.equal(slides[0].kind, 'intro');
    assert.match(await page.locator('#about-title').textContent(), /^WEIZMANN/, '사이트 이름 WEIZMANN');
    const s = await heroState(page, '#about');
    assert.equal(s.counter, `1 / ${expect.length + 1}`, id);
    assert.equal(s.visibleCounter, `1 / ${expect.length + 1}`, id);
    assert.deepEqual(errors, [], id);
    await context.close();
  }
});

test('맨 위 넘김 화면(센터 4곳): 조작 칩 — 6개 크기에서 단추 3개 · "1 / N" 화면 안 · 하단 바와 겹침 0px · 끝까지 내려도 안 넘어감 · 768 첫 장면이 한 화면 · 장면 2~4 빈 띠 1/5 이하 · 사진 확대 1배 이하 · 보이는 넓이 60% 이상', async () => {
  for (const id of ['songdo', 'cheongna', 'baegot', 'gimpo']) {
    for (const [width, sizes] of [
      [360, CHIP_VIEWPORTS.filter(([w]) => w < 1024)],
      [1280, CHIP_VIEWPORTS.filter(([w]) => w >= 1024)],
    ]) {
      const { page, errors, context } = await open(`/${id}/`, width, { clock: true });
      await page.waitForLoadState('load');
      await checkChip(page, '#about', sizes);
      for (const [w, h] of sizes) {
        await page.setViewportSize({ width: w, height: h });
        await page.evaluate(() => window.scrollTo(0, 0));
        const { track, bands } = await slideBands(page, '#about');
        for (const [i, b] of bands.slice(1).entries()) assert.ok(b <= track / 5, `${id} ${w}×${h} 장면 ${i + 2}: 빈 띠 ${b}px > ${track}/5`);
        if (w === 768) {
          // 첫 장면(글 · 단추 · 사진)과 조작 칩이 하단 바 위, 한 화면 안
          const r = await page.evaluate(() => ({
            bottom: Math.max(...[...document.querySelectorAll('#about [data-hc-slide]:first-child > *, #about [data-hc-bar]')].map((e) => e.getBoundingClientRect().bottom)),
            barTop: document.querySelector('[data-bottom-bar]').getBoundingClientRect().top,
          }));
          assert.ok(r.bottom <= r.barTop, `${id} 768×1024 첫 장면 아래 끝 ${r.bottom} > 하단 바 ${r.barTop}`);
        }
        for (const [i, f] of (await photoFit(page, '#about')).entries()) {
          const tag = `${id} ${w}×${h} 장면 ${i + 2} ${JSON.stringify(f)}`;
          assert.ok(f.scale <= 1, `${tag}: 사진이 원본 픽셀보다 크게 확대됨`);
          assert.ok(f.visible >= 0.6, `${tag}: 사진이 60% 넘게 잘림`);
        }
      }
      assert.deepEqual(errors, [], id);
      await context.close();
    }
  }
});

/** 넘김 화면 장면마다 단추(링크) 글자 크기 · 줄 수 · 넘침 · 서로 겹침(장면은 겹쳐 쌓여 있어 넘기지 않아도 자리를 잰다) */
const heroButtons = (page, section) =>
  page.locator(`${section} [data-hc-slide]`).evaluateAll((slides) =>
    slides.map((slide, i) => {
      const links = [...slide.querySelectorAll('.hero__actions a, .hs__actions a')];
      const boxes = links.map((a) => a.getBoundingClientRect());
      const lines = (a) => {
        const range = document.createRange();
        range.selectNodeContents(a);
        return new Set([...range.getClientRects()].filter((r) => r.width > 0).map((r) => Math.round(r.top))).size;
      };
      const overlap = boxes.some((b, j) => boxes.some((c, k) => k > j && b.left < c.right - 0.5 && c.left < b.right - 0.5 && b.top < c.bottom - 0.5 && c.top < b.bottom - 0.5));
      return {
        scene: i + 1,
        kind: slide.dataset.hcKind,
        sizes: links.map((a) => getComputedStyle(a).fontSize),
        wrapped: links.filter((a) => lines(a) > 1).map((a) => a.textContent.trim()),
        clipped: links.filter((a) => a.scrollWidth > a.clientWidth + 0.5).map((a) => a.textContent.trim()),
        outside: boxes.some((b) => b.left < 0 || b.right > document.documentElement.clientWidth + 0.5),
        overlap,
      };
    }),
  );

test('맨 위 넘김 화면 단추 글자 크기는 통합 메인과 같음(방문자 점검 2026-12-18 R1 — 센터 15px → 16px) · 센터 4곳 전 장면 360 · 1280 줄바꿈 · 넘침 · 겹침 없음', async () => {
  for (const width of [360, 1280]) {
    const hub = await open('/', width);
    await hub.page.waitForLoadState('load');
    const hubSizes = new Set((await heroButtons(hub.page, '#brand')).flatMap((s) => s.sizes));
    await hub.context.close();
    assert.deepEqual([...hubSizes], ['16px'], `${width}: 통합 메인 첫 화면 단추 글자 크기`);
    for (const id of ['songdo', 'cheongna', 'baegot', 'gimpo']) {
      const { page, errors, context } = await open(`/${id}/`, width, { clock: true });
      await page.waitForLoadState('load');
      await page.evaluate(() => document.fonts.ready);
      for (const s of await heroButtons(page, '#about')) {
        const tag = `${id} ${width} 장면 ${s.scene}(${s.kind}) ${JSON.stringify(s)}`;
        assert.ok(s.sizes.length > 0, `${tag}: 단추 없음`);
        assert.deepEqual([...new Set(s.sizes)], [...hubSizes], `${tag}: 통합 메인과 글자 크기가 다름`);
        assert.deepEqual([s.wrapped, s.clipped, s.outside, s.overlap], [[], [], false, false], `${tag}: 줄바꿈 · 넘침 · 화면 밖 · 겹침`);
      }
      assert.deepEqual(errors, [], id);
      await context.close();
    }
  }
});

test('맨 위 넘김 화면(센터): 6초 넘김 · 이전/멈춤/다음 · 키보드 · 밀기 · 멈춤 조건 · 움직임 줄이기 · 스크립트 꺼짐', async () => {
  for (const width of [360, 1280]) {
    const { page, errors, context } = await open('/songdo/', width, { clock: true });
    await page.waitForLoadState('load');
    await checkCarousel(page, '#about', ['intro', 'results', 'reserve', 'event', 'notice'], { touch: width < 1024 });
    // 장면마다 axe(첫 화면 칸만, 전환 0.6초가 끝난 뒤)
    for (let i = 0; i < 5; i += 1) {
      await page.waitForTimeout(800);
      const result = await new AxeBuilder({ page }).include('#about').analyze();
      assert.deepEqual(result.violations.map((v) => `${v.id}: ${v.nodes.map((x) => x.target.join(' ')).join(', ')}`), [], `axe 장면 ${i + 1} ${width}`);
      await page.locator('#about [data-hc-next]').click();
    }
    assert.deepEqual(errors, []);
    await context.close();
  }
  const r = await open('/gimpo/', 390, { clock: true, ctx: { reducedMotion: 'reduce' } });
  await r.page.waitForLoadState('load');
  await checkReduced(r.page, '#about', 5);
  const withJs = (await heroState(r.page, '#about')).height;
  await r.context.close();
  const n = await open('/gimpo/', 390, { ctx: { javaScriptEnabled: false } });
  await checkNoScript(n.page, '#about');
  assert.equal(Math.round(await n.page.locator('#about [data-hc]').evaluate((el) => el.getBoundingClientRect().height)), withJs, '스크립트 전후 높이 같음(CLS 0)');
  await n.context.close();
});

/** ResizeObserver 를 감싸 콜백 앞뒤로 지켜보는 요소의 크기가 바뀌면 적는다(window.__roChanged). WebKit 은 이를 "ResizeObserver loop" 페이지 오류로 낸다 */
function watchObserverCallbacks() {
  const Native = window.ResizeObserver;
  window.__roChanged = [];
  window.ResizeObserver = class extends Native {
    constructor(callback) {
      super((entries, observer) => {
        const size = (el) => {
          const r = el.getBoundingClientRect();
          return `${r.width}x${r.height}`;
        };
        const before = entries.map((e) => size(e.target));
        callback(entries, observer);
        entries.forEach((e, i) => {
          const now = size(e.target);
          if (now !== before[i]) window.__roChanged.push(`${innerWidth}px ${e.target.className}: ${before[i]} → ${now}`);
        });
      });
    }
  };
}

const nextFrames = (page) => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(() => r())))));

/** 넘김 화면 높이 · 칩 자리(넘김 화면 위 끝 기준) · 다른 장면 사진 칸 인라인 높이 */
const heroLayout = (page) =>
  page.locator('#about [data-hc]').evaluate((hc) => {
    const top = hc.getBoundingClientRect().top;
    const bar = hc.querySelector('[data-hc-bar]').getBoundingClientRect();
    return { height: hc.getBoundingClientRect().height, bar: [bar.top - top, bar.height], media: [...hc.querySelectorAll('[data-hc-media]')].map((m) => m.style.height) };
  });

test('맨 위 넘김 화면(센터 5곳): 화면 폭이 540 → 768 로 바뀌어도 ResizeObserver 콜백 안에서 장면 크기를 바꾸지 않음(WebKit "ResizeObserver loop" 페이지 오류, 점검 1221 (1)) · 바뀐 뒤 모양은 768 로 새로 연 것과 같음', async () => {
  for (const id of ['songdo', 'cheongna', 'baegot', 'gimpo', 'sanbon']) {
    const fresh = await open(`/${id}/`, 768);
    await fresh.page.waitForLoadState('load');
    await nextFrames(fresh.page);
    const want = await heroLayout(fresh.page);
    await fresh.context.close();

    const { page, errors, context } = await open(`/${id}/`, 540, { init: watchObserverCallbacks });
    await page.waitForLoadState('load');
    await nextFrames(page);
    await page.setViewportSize({ width: 768, height: 800 });
    await nextFrames(page);
    await page.waitForTimeout(200);
    assert.deepEqual(await page.evaluate(() => window.__roChanged), [], `${id}: 콜백 안에서 크기가 바뀜`);
    assert.deepEqual(await heroLayout(page), want, `${id}: 540 → 768 뒤 모양이 768 로 새로 연 것과 다름`);
    assert.deepEqual(errors, [], id);
    await context.close();
  }
});

test('공지사항 구역 머리: 단추는 [전체 보기 →](그 센터 공지사항) 하나 · 가운데 · 통합 일정표로 가는 링크 없음 — 네 센터 모두 · 글도 일정도 0건이면 감춤(원장님 결정 2026-12-24)', async () => {
  for (const width of [360, 1280]) {
    for (const id of ['songdo', 'cheongna', 'baegot', 'gimpo']) {
      const data = id === 'cheongna' ? { ...DATA, posts: [], events: [] } : DATA;
      const { page, errors, context } = await open(`/${id}/`, width, { data });
      const at = `${id} ${width}`;
      const head = page.locator('#notice .crow-head');
      await head.scrollIntoViewIfNeeded();
      await page.waitForFunction(() => document.querySelector('#notice')?.dataset.loaded === 'ok', undefined, { timeout: STALL_WAIT_MS });
      const links = head.locator('a');
      assert.equal(await links.count(), 1, `${at}: 단추 하나`);
      assert.equal(await links.getAttribute('href'), `/${id}/notices/`, at);
      assert.equal((await links.textContent()).replace(/\s+/g, ' ').trim(), '전체 보기 →', at);
      assert.equal(await links.isVisible(), id !== 'cheongna', `${at}: 0건이면 감춤`);
      if (id !== 'cheongna') {
        const [b, h] = [await links.boundingBox(), await head.boundingBox()];
        assert.ok(b.height >= 44, `${at}: 높이 ${b.height}`);
        assert.ok(Math.abs(b.x + b.width / 2 - (h.x + h.width / 2)) < 2, `${at}: 가운데`);
      }
      // 머리 · 구역 · 바닥글 · 창까지 센터 화면 어디에도 통합 일정표로 가는 링크가 없다
      assert.deepEqual(await page.locator('a[href^="/events"]').evaluateAll((els) => els.map((a) => a.outerHTML)), [], at);
      if (id === 'songdo') await head.screenshot({ path: path.join(SHOTS, `notice-head-${id}-${width}.png`) });
      assert.deepEqual(errors, [], at);
      await context.close();
    }
  }
});

test('센터 구역 메뉴: 메뉴에 없는 구역(예약 #reserve)에 있으면 아무 칩도 강조하지 않고, 메뉴에 있는 구역으로 돌아오면 다시 강조(방문자 점검 2026-12-19 다8)', async () => {
  for (const width of [360, 1280]) {
    const { page, errors, context } = await open('/songdo/', width);
    await page.waitForLoadState('load');
    const current = () => page.locator('[data-center-chips] a[aria-current="true"]').evaluateAll((els) => els.map((a) => a.dataset.chip));
    // 맨 위(센터 소개)에서 머리 예약 단추로 곧바로 예약 구역에 간 경우(점검 재현)
    await page.waitForFunction(() => document.querySelector('[data-center-chips] a[aria-current="true"]')?.dataset.chip === 'about');
    await page.locator('.center-header__cta').click();
    await page.waitForFunction(() => Math.abs(document.querySelector('#reserve').getBoundingClientRect().top) < 400);
    await page.waitForTimeout(600);
    assert.deepEqual(await current(), [], `${width}: #reserve 에서 강조된 칩`);
    await page.screenshot({ path: path.join(SHOTS, `chips-at-reserve-${width}.png`) });
    // 오시는 길로 돌아오면 그 칩
    await page.locator('#map').evaluate((el) => el.scrollIntoView({ block: 'start' }));
    await page.waitForFunction(() => document.querySelector('[data-center-chips] a[aria-current="true"]')?.dataset.chip === 'map', undefined, { timeout: 5000 });
    // 다시 예약 구역 — 앞 칩(오시는 길)이 남지 않는다
    await page.locator('#reserve').evaluate((el) => el.scrollIntoView({ block: 'start' }));
    await page.waitForTimeout(600);
    assert.deepEqual(await current(), [], `${width}: 오시는 길 → 예약에서 강조된 칩`);
    // 학습 관리(#care)도 칩에 없는 구역 — 로드맵 칩을 남기지 않는다(뜻한 대로, docs/05 — 칩을 누르면 갈 수 없는 곳을 가리키지 않게)
    await page.locator('#roadmap').evaluate((el) => el.scrollIntoView({ block: 'start' }));
    await page.waitForFunction(() => document.querySelector('[data-center-chips] a[aria-current="true"]')?.dataset.chip === 'roadmap', undefined, { timeout: 5000 });
    await page.locator('#care').evaluate((el) => el.scrollIntoView({ block: 'start' }));
    await page.waitForTimeout(600);
    assert.deepEqual(await current(), [], `${width}: 로드맵 → 학습 관리에서 강조된 칩`);
    assert.deepEqual(errors, []);
    await context.close();
  }
});

test('센터 첫 화면(360): 뜨는 동안 [진단 테스트 예약] · [오시는 길] · 머리 [예약하기] 단추가 흐리게 보이지 않음(다듬기 9차 5)', async () => {
  const r = await checkButtonsSolid(browser, `${BASE}/songdo/`);
  assert.equal(r.faded, 0, `흐린 프레임 ${r.faded} / ${r.frames}`);
});

/** 바닥글 [교습비 등 안내] → 표(저장소 자료 그대로) → [센터로 돌아가기]. 줄 · 금액의 옳고 그름은 scripts/check/tuition.test.mjs 가 본다 */
async function tuitionWalk(id, name) {
  const want = JSON.parse(await readFile(path.join(ROOT, 'src/data/tuition.json'), 'utf8'))[id];
  for (const width of [360, 1280]) {
    const at = `${id} ${width}`;
    const { page, errors, context } = await open(`/${id}/`, width);
    await page.locator('footer').getByRole('link', { name: '교습비 등 안내' }).click();
    await page.waitForURL(`${BASE}/${id}/tuition/`);
    assert.equal((await page.locator('h1').innerText()).trim(), '교습비 등 안내', at);
    assert.ok((await page.locator('table caption').textContent()).includes(name), at);
    const rows = await page.locator('#tuition tbody tr').evaluateAll((trs) => trs.map((tr) => [...tr.children].map((c) => c.textContent.trim())));
    assert.deepEqual(rows, want.rows.map(([course, fee, unit]) => [course, `${fee}원`, unit]), `${at}: 표`);
    const m = await page.evaluate(() => {
      const lines = (el) => {
        const r = document.createRange();
        r.selectNodeContents(el);
        return new Set([...r.getClientRects()].map((x) => Math.round(x.top))).size;
      };
      const de = document.documentElement;
      return {
        over: de.scrollWidth - de.clientWidth,
        out: [...document.querySelectorAll('#tuition th, #tuition td')].filter((c) => c.scrollWidth > c.clientWidth + 1 || c.getBoundingClientRect().right > de.clientWidth).map((c) => c.textContent.trim()),
        cut: [...document.querySelectorAll('#tuition tbody .tuition__fee')].filter((c) => !c.textContent.includes('~') && lines(c) > 1).map((c) => c.textContent),
      };
    });
    assert.deepEqual(m, { over: 0, out: [], cut: [] }, `${at}: 가로 넘침 · 금액 줄바꿈`);
    const axe = await new AxeBuilder({ page }).include('main').analyze();
    assert.deepEqual(axe.violations.map((v) => v.id), [], `${at}: 접근성`);
    await page.screenshot({ path: path.join(SHOTS, `tuition-${id}-${width}.png`), fullPage: true });
    await page.locator('.tuition__back a').click();
    await page.waitForURL(`${BASE}/${id}/`);
    assert.deepEqual(errors, [], at);
    await context.close();
  }
}
test('교습비 화면 송도: 바닥글 링크로 들어감 → 자료와 같은 표 · 360 · 1280 넘침 0 · 접근성 → 센터로 돌아가기', () => tuitionWalk('songdo', '송도센터'));
test('교습비 화면 김포한강: 바닥글 링크로 들어감 → 자료와 같은 표 · 360 · 1280 넘침 0 · 접근성 → 센터로 돌아가기', () => tuitionWalk('gimpo', '김포한강센터'));

test('조회는 모두 GET(읽기)만', () => {
  assert.ok(requests.length > 0);
  assert.ok(requests.every((m) => m === 'GET'), `GET 외 요청: ${[...new Set(requests)]}`);
});
