/**
 * 글(공지사항·센터 이야기·입시정보) 화면 가짜 응답 시험 — 실제 DB 에 닿지 않는다.
 * 빌드 때 가짜 글로 정적 글 페이지를 만들고(scripts/build-fake.mjs), 브라우저 조회는 Playwright 가 가로채
 * verify/fake-data.mjs 의 가짜 글(+ 빌드 뒤 발행된 글 1개)로 답한다.
 *
 * 준비: node scripts/build-fake.mjs
 * 실행: node --test src/components/posts/tests/posts.e2e.mjs
 * 캡처: reports/posts-fake/*.png
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { AxeBuilder } from '@axe-core/playwright';
import { respond, wantsObject } from '../../../../verify/fake-postgrest.mjs';
import { FAKE_FILES, FAKE_TABLES, LATE_POSTS } from '../../../../verify/fake-data.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
const PORT = Number(process.env.POSTS_PORT ?? 4392);
const BASE = `http://127.0.0.1:${PORT}`;
const SHOTS = path.join(ROOT, 'reports', 'posts-fake');
const DATA = { ...FAKE_TABLES, posts: [...FAKE_TABLES.posts, ...LATE_POSTS] };

let server;
let browser;
const methods = [];

before(async () => {
  await mkdir(SHOTS, { recursive: true });
  server = spawn(process.execPath, [path.join(ROOT, 'node_modules/astro/bin/astro.mjs'), 'preview', '--host', '127.0.0.1', '--port', String(PORT)], {
    cwd: ROOT,
    stdio: 'ignore',
  });
  for (let i = 0; i < 100; i += 1) {
    try {
      if ((await fetch(`${BASE}/`)).ok) break;
    } catch {
      // 서버가 뜨는 중
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  const html = await (await fetch(`${BASE}/songdo/stories/101/`)).text();
  assert.ok(html.includes('[가짜]'), '가짜 글 정적 페이지가 없습니다. node scripts/build-fake.mjs 로 먼저 빌드하세요.');
  browser = await chromium.launch();
});

after(async () => {
  await browser?.close();
  server?.kill();
});

/** data: 브라우저 조회에 돌려줄 표(기본 DATA). */
async function open(pathname, width = 390, { data = DATA, init = null, delay = 0 } = {}) {
  const context = await browser.newContext({ viewport: { width, height: 800 }, isMobile: width < 1024, hasTouch: width < 1024, locale: 'ko-KR' });
  await context.route('**/rest/v1/**', async (route) => {
    // delay: 느린 회선처럼 응답을 늦춘다(조회 결과가 첫 그리기 뒤에 오는 상황).
    if (delay) await new Promise((r) => setTimeout(r, delay));
    const req = route.request();
    methods.push(req.method());
    const rows = respond(req.url(), data);
    if (wantsObject(req.headers().accept)) {
      return rows.length ? route.fulfill({ json: rows[0] }) : route.fulfill({ status: 406, json: { code: 'PGRST116' } });
    }
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(rows) });
  });
  await context.route('**/fake/**', (route) => {
    const file = FAKE_FILES[new URL(route.request().url()).pathname];
    return file ? route.fulfill({ status: 200, contentType: file.type, body: file.body }) : route.fulfill({ status: 404, body: '' });
  });
  if (init) await context.addInitScript(init);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(BASE + pathname);
  return { page, errors, context };
}

async function axe(page, label) {
  const result = await new AxeBuilder({ page }).analyze();
  assert.deepEqual(result.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).slice(0, 3).join(', ')}`), [], `${label}: axe 위반`);
}

test('센터 이야기 목록: 카드 · 분류 거르기 · 임시저장/다른 센터 제외 · 빌드 뒤 글은 대체 주소', async () => {
  for (const width of [360, 1440]) {
    const { page, errors, context } = await open('/songdo/stories/', width);
    await page.waitForFunction(() => [...document.querySelectorAll('[data-list] [data-slot="title"]')].some((el) => el.textContent === '[가짜] 빌드 뒤 발행된 글'));
    const titles = await page.locator('[data-list] [data-slot="title"]').allTextContents();
    assert.equal(titles.length, 6);
    assert.ok(!titles.includes('[가짜] 임시저장 글') && !titles.includes('[가짜] 청라 행사'));
    assert.equal(await page.locator('[data-list] a', { hasText: '빌드 뒤 발행된 글' }).getAttribute('href'), '/songdo/stories/view/?no=108');
    assert.equal(await page.locator('[data-list] img[src="x"]').count(), 0);
    assert.equal(await page.title(), '센터 이야기 | 송도센터 | WEIZ');
    await axe(page, `센터 이야기 목록 ${width}`);
    await page.screenshot({ path: path.join(SHOTS, `songdo-stories-${width}.png`), fullPage: true });
    assert.deepEqual(errors, []);
    await context.close();
  }

  const { page, context } = await open(`/songdo/stories/?category=${encodeURIComponent('내신 우수자')}`);
  await page.waitForFunction(() => document.querySelectorAll('[data-list] li').length === 1);
  assert.deepEqual(await page.locator('[data-list] [data-slot="title"]').allTextContents(), ['[가짜] 내신 우수자 소식']);
  assert.equal(await page.locator('[data-category="내신 우수자"]').getAttribute('aria-current'), 'true');
  await context.close();
});

test('센터 공지 목록: 통합 공지 포함, 고정 먼저', async () => {
  const { page, errors, context } = await open('/songdo/notices/');
  await page.waitForLoadState('networkidle');
  const rows = await page.locator('[data-list] .prow').allTextContents();
  assert.equal(rows.length, 3);
  assert.match(rows[0], /고정/);
  assert.ok(rows.some((r) => /통합/.test(r) && r.includes('[가짜] 통합 공지')));
  assert.deepEqual(errors, []);
  await context.close();
});

test('정적 글 페이지: 메타·구조화 데이터·본문 요소·이미지·첨부·이전/다음·예약 유도·하단 예약 바', async () => {
  for (const width of [360, 1440]) {
    const { page, errors, context } = await open('/songdo/stories/101/', width);
    assert.equal(await page.title(), '[가짜] 2학기 기말 수학 내신분석 | 송도센터');
    assert.equal(await page.locator('meta[name="description"]').getAttribute('content'), '[가짜] 목록·검색 설명으로 쓰이는 요약 문장입니다.');
    assert.equal(await page.locator('meta[property="og:type"]').getAttribute('content'), 'article');
    assert.match(await page.locator('meta[property="og:image"]').getAttribute('content'), /\/fake\/gray\.svg$/);
    const ld = JSON.parse(await page.locator('script[type="application/ld+json"]').textContent());
    assert.equal(ld['@type'], 'BlogPosting');
    assert.equal(ld.headline, '[가짜] 2학기 기말 수학 내신분석');
    assert.equal(ld.author.name, 'WEIZ 송도센터');
    assert.ok(ld.datePublished && ld.dateModified);

    assert.equal(await page.locator('h1').textContent(), '[가짜] 2학기 기말 수학 내신분석');
    const body = page.locator('[data-f="body"]');
    assert.equal(await body.locator('h2').textContent(), '[가짜] 소제목');
    assert.equal(await body.locator('ul li').count(), 2);
    assert.equal(await body.locator('strong').textContent(), '굵은');
    assert.equal(await body.locator('a').getAttribute('href'), 'https://example.com/guide');
    assert.equal(await body.locator('figure img').getAttribute('alt'), '[가짜] 본문 이미지 설명 1');
    assert.equal(await page.locator('[data-f="gallery"] figure').count(), 1, '본문에 넣지 않은 이미지는 아래에 하나');
    assert.equal(await page.locator('[data-f="file-list"] a').textContent(), '[가짜] 분석표.pdf');
    assert.equal(await page.locator('.post__cta a').getAttribute('href'), '/reserve/?center=songdo&type=test');
    assert.equal(await page.locator('.post__prev').getAttribute('href'), '/songdo/stories/102/');
    assert.equal(await page.locator('.post__next').isHidden(), true, '빌드된 글 중 가장 최신이면 다음 글 없음');
    assert.equal(await page.locator('.post__back a').getAttribute('href'), '/songdo/stories/');
    if (width < 1024) assert.equal(await page.locator('.bottom-bar, [data-bottom-bar], nav[aria-label*="하단"]').first().isVisible(), true, '센터 하단 예약 바');
    await axe(page, `글 페이지 ${width}`);
    await page.screenshot({ path: path.join(SHOTS, `post-songdo-101-${width}.png`), fullPage: true });
    assert.deepEqual(errors, []);
    await context.close();
  }
});

test('본문·제목에 넣은 HTML·스크립트는 글자로 보인다(정적·대체 주소 모두)', async () => {
  const a = await open('/songdo/stories/105/');
  assert.match(await a.page.locator('h1').textContent(), /^<img src=x onerror=/);
  assert.match(await a.page.locator('[data-f="body"]').textContent(), /<script>window\.__xss=1<\/script>/);
  assert.equal(await a.page.locator('[data-f="body"] a').count(), 0, 'javascript: 링크는 만들지 않는다');
  assert.equal(await a.page.locator('article img[src="x"]').count(), 0);
  assert.equal(await a.page.evaluate(() => window.__xss), undefined);
  await a.context.close();

  const b = await open('/songdo/stories/view/?no=108');
  await b.page.locator('h1', { hasText: '[가짜] 빌드 뒤 발행된 글' }).waitFor();
  assert.match(await b.page.locator('[data-f="body"]').textContent(), /<script>window\.__xss=1<\/script>/);
  assert.equal(await b.page.evaluate(() => window.__xss), undefined);
  assert.equal(await b.page.title(), '[가짜] 빌드 뒤 발행된 글 | 송도센터');
  assert.equal(await b.page.locator('meta[name="robots"]').getAttribute('content'), 'noindex,nofollow');
  await b.page.locator('.post__prev:not([hidden])').waitFor();
  assert.equal(await b.page.locator('.post__prev').getAttribute('href'), '/songdo/stories/101/');
  assert.deepEqual(b.errors, []);
  await b.context.close();
});

test('대체 주소: 정적 글은 정적 주소로, 임시저장·없는 번호·잘못된 값은 안내', async () => {
  const a = await open('/songdo/stories/view/?no=101');
  await a.page.waitForURL(`${BASE}/songdo/stories/101/`);
  await a.context.close();

  for (const q of ['106', '999', '1%20or%201=1']) {
    const b = await open(`/songdo/stories/view/?no=${q}`);
    await b.page.locator('[data-f="state"]', { hasText: '글을 찾을 수 없습니다' }).waitFor();
    await b.context.close();
  }

  // 다른 센터 범위의 글 번호는 열리지 않는다
  const c = await open('/sanbon/stories/view/?no=101');
  await c.page.locator('[data-f="state"]', { hasText: '글을 찾을 수 없습니다' }).waitFor();
  await c.context.close();
});

test('404: 아직 빌드되지 않은 글 주소 → 대체 주소', async () => {
  const { page, context } = await open('/songdo/stories/108/');
  await page.waitForURL(`${BASE}/songdo/stories/view/?no=108`);
  await page.locator('h1', { hasText: '[가짜] 빌드 뒤 발행된 글' }).waitFor();
  await context.close();
});

test('통합 메인: 수강후기 없음, 디자인 A 순서(프로그램 → 입학 절차 → 입시정보), 통합 공지 한 줄, 상단 메뉴 입시정보', async () => {
  for (const width of [360, 1440]) {
    const { page, errors, context } = await open('/', width);
    const ids = await page.evaluate(() => [...document.querySelectorAll('main > section[id], main section[id]')].map((s) => s.id));
    assert.ok(!ids.includes('reviews'));
    assert.ok(ids.indexOf('notices') < ids.indexOf('brand'), ids.join(','));
    assert.ok(ids.indexOf('program') < ids.indexOf('process') && ids.indexOf('process') < ids.indexOf('admission') && ids.indexOf('admission') < ids.indexOf('reserve'), ids.join(','));
    // 대표 이미지가 없는 입시정보 글은 기본 정물(입시정보 P1)
    assert.ok((await page.locator('#admission picture[data-slot="fallback"]:not([hidden]) img').first().getAttribute('src'))?.includes('/img/post-admission-'));
    assert.equal(await page.locator('#admission').isVisible(), true);
    assert.deepEqual(await page.locator('#admission [data-slot="title"]').allTextContents(), ['[가짜] 영재학교 입시정보', '[가짜] 과학고 입시정보']);
    assert.deepEqual(await page.locator('#notices [data-slot="title"]').allTextContents(), ['[가짜] 통합 공지']);
    assert.ok((await page.locator('a[href="/admission/"]').count()) > 0, '상단 메뉴에 입시정보');
    await page.screenshot({ path: path.join(SHOTS, `hub-${width}.png`), fullPage: true });
    assert.deepEqual(errors, []);
    await context.close();
  }
});

test('입시정보 목록·글, 통합 공지 글', async () => {
  const a = await open('/admission/');
  await a.page.waitForLoadState('networkidle');
  assert.deepEqual(await a.page.locator('[data-list] [data-slot="title"]').allTextContents(), ['[가짜] 영재학교 입시정보', '[가짜] 과학고 입시정보']);
  await a.context.close();

  const b = await open('/admission/301/');
  assert.equal(await b.page.title(), '[가짜] 영재학교 입시정보 | WEIZ');
  assert.equal(await b.page.locator('[data-f="body"] h3').textContent(), '[가짜] 작은 소제목');
  assert.equal(await b.page.locator('[data-f="body"] ol li').count(), 2);
  assert.equal(await b.page.locator('.post__cta a').getAttribute('href'), '/reserve/?type=test');
  const ld = JSON.parse(await b.page.locator('script[type="application/ld+json"]').textContent());
  assert.equal(ld.author.name, 'WEIZ');
  await b.context.close();

  const c = await open('/notices/203/');
  assert.equal(await c.page.locator('h1').textContent(), '[가짜] 통합 공지');
  await c.context.close();
});

test('RSS: 통합(입시정보+통합 공지) · 센터별(센터 이야기+센터 공지)', async () => {
  const hub = await (await fetch(`${BASE}/rss.xml`)).text();
  assert.match(hub, /^<\?xml version="1\.0" encoding="UTF-8"\?>\n<rss version="2\.0">/);
  for (const p of ['/admission/301/', '/admission/302/', '/notices/203/']) assert.ok(hub.includes(`<link>${p}</link>`), p);
  assert.ok(!hub.includes('/songdo/'));

  const songdo = await (await fetch(`${BASE}/songdo/rss.xml`)).text();
  for (const p of ['/songdo/stories/101/', '/songdo/stories/105/', '/songdo/notices/201/']) assert.ok(songdo.includes(`<link>${p}</link>`), p);
  assert.ok(!songdo.includes('/stories/106/'), '임시저장 글 제외');
  assert.ok(!songdo.includes('/notices/203/'), '통합 공지는 통합 RSS 에만');
  assert.ok(songdo.includes('&lt;img src=x'), '제목은 XML 이스케이프');
});

/**
 * 빌드 뒤 발행된 글(정적 페이지 없음)을 더한 표: 통합 공지 204 · 송도 공지 205 · 입시정보 303.
 * 대체 주소(…/view/?no=)와 목록의 대체 주소 링크를 확인하는 시험에서만 쓴다(다른 시험의 건수에 영향 없게 따로 둔다).
 */
const lateOf = (base, fields) => ({ ...FAKE_TABLES.posts.find((p) => p.id === base), ...fields });
const LATE_MORE = [
  lateOf(203, { id: 204, title: '[가짜] 빌드 뒤 통합 공지', body: '[가짜] 빌드 뒤 통합 공지 본문', published_at: '2026-11-26T01:00:00.000Z' }),
  lateOf(202, { id: 205, title: '[가짜] 빌드 뒤 송도 공지', body: '[가짜] 빌드 뒤 송도 공지 본문', published_at: '2026-11-27T01:00:00.000Z' }),
  lateOf(302, { id: 303, title: '[가짜] 빌드 뒤 입시정보', body: '[가짜] 빌드 뒤 입시정보 본문', published_at: '2026-11-28T01:00:00.000Z' }),
];
const DATA_MORE = { ...DATA, posts: [...DATA.posts, ...LATE_MORE] };

/** 레이아웃 흔들림(layout-shift) 합을 window.__shift 에 모은다(페이지보다 먼저 실행). */
const recordShifts = () => {
  window.__shift = 0;
  new PerformanceObserver((list) => {
    for (const e of list.getEntries()) if (!e.hadRecentInput) window.__shift += e.value;
  }).observe({ type: 'layout-shift', buffered: true });
};

/** 대체 주소에서 안내 문구가 나올 때까지 기다리고, 그 사이 화면이 밀리지 않았는지 본다. */
async function expectNotFound(pathname) {
  const { page, errors, context } = await open(pathname, 390, { data: DATA_MORE, init: recordShifts, delay: 500 });
  await page.locator('[data-f="state"]', { hasText: '글을 찾을 수 없습니다' }).waitFor({ timeout: 10_000 });
  await page.waitForTimeout(300);
  // 불러오는 중 → 안내로 바뀔 때 바닥글이 밀리면 안 된다(2026-12-05 CLS 0.25~0.3 이던 결함)
  const shift = await page.evaluate(() => window.__shift);
  assert.ok(shift < 0.1, `${pathname}: 레이아웃 흔들림(CLS) ${shift.toFixed(3)}`);
  assert.equal(await page.locator('[data-f="cta"]').isHidden(), true, `${pathname}: 없는 글에 예약 유도가 보입니다`);
  assert.deepEqual(errors, [], pathname);
  await context.close();
}

/** 대체 주소가 정적 글 주소로 바뀌는지 */
async function expectRedirect(pathname, to) {
  const { page, context } = await open(pathname, 390, { data: DATA_MORE });
  await page.waitForURL(`${BASE}${to}`, { timeout: 10_000 });
  await context.close();
}

test('통합 공지 목록: 통합 공지만(센터 공지 제외) · 최신순 · 빌드 뒤 글은 대체 주소', async () => {
  for (const width of [360, 1440]) {
    const { page, errors, context } = await open('/notices/', width, { data: DATA_MORE });
    assert.equal(await page.title(), '공지사항 | WEIZ');
    // 빌드 때 그린 목록: 통합 공지 203 하나
    assert.deepEqual(await page.locator('[data-list] [data-slot="title"]').allTextContents(), ['[가짜] 통합 공지']);
    // 브라우저 조회: 빌드 뒤 통합 공지 204 가 맨 앞(최신), 센터 공지(201·202·205)는 없다
    await page.waitForFunction(() => document.querySelectorAll('[data-list] > li').length === 2, undefined, { timeout: 10_000 });
    assert.deepEqual(await page.locator('[data-list] [data-slot="title"]').allTextContents(), ['[가짜] 빌드 뒤 통합 공지', '[가짜] 통합 공지']);
    assert.equal(await page.locator('[data-list] a').first().getAttribute('href'), '/notices/view/?no=204');
    assert.equal(await page.locator('[data-list] a').nth(1).getAttribute('href'), '/notices/203/');
    assert.equal(await page.locator('[data-status]').isHidden(), true);
    await axe(page, `통합 공지 목록 ${width}`);
    await page.screenshot({ path: path.join(SHOTS, `notices-${width}.png`), fullPage: true });
    assert.deepEqual(errors, []);
    await context.close();
  }
});

test('통합 공지 대체 주소: 빌드 뒤 글 그리기 · 정적 글은 정적 주소로 · 없는 번호·센터 공지·다른 종류는 안내', async () => {
  for (const width of [360, 1440]) {
    const { page, errors, context } = await open('/notices/view/?no=204', width, { data: DATA_MORE });
    await page.locator('h1', { hasText: '[가짜] 빌드 뒤 통합 공지' }).waitFor({ timeout: 10_000 });
    assert.equal(await page.title(), '[가짜] 빌드 뒤 통합 공지 | WEIZ');
    assert.equal(await page.locator('meta[name="robots"]').getAttribute('content'), 'noindex,nofollow');
    assert.match(await page.locator('[data-f="body"]').textContent(), /빌드 뒤 통합 공지 본문/);
    assert.equal(await page.locator('.post__cta a').getAttribute('href'), '/reserve/?type=test');
    await page.locator('.post__prev:not([hidden])').waitFor({ timeout: 10_000 });
    assert.equal(await page.locator('.post__prev').getAttribute('href'), '/notices/203/');
    assert.equal(await page.locator('.post__back a').getAttribute('href'), '/notices/');
    await axe(page, `통합 공지 대체 주소 ${width}`);
    await page.screenshot({ path: path.join(SHOTS, `notices-view-204-${width}.png`), fullPage: true });
    assert.deepEqual(errors, []);
    await context.close();
  }
  await expectRedirect('/notices/view/?no=203', '/notices/203/');
  for (const no of ['1', '201', '205', '301', 'abc']) await expectNotFound(`/notices/view/?no=${no}`);
});

test('입시정보 대체 주소: 빌드 뒤 글 그리기(분류·예약 유도·이전 글) · 정적 글은 정적 주소로 · 없는 번호·공지는 안내', async () => {
  for (const width of [360, 1440]) {
    const { page, errors, context } = await open('/admission/view/?no=303', width, { data: DATA_MORE });
    await page.locator('h1', { hasText: '[가짜] 빌드 뒤 입시정보' }).waitFor({ timeout: 10_000 });
    assert.equal(await page.title(), '[가짜] 빌드 뒤 입시정보 | WEIZ');
    assert.equal(await page.locator('[data-f="category"]').textContent(), '과학고');
    assert.equal(await page.locator('.post__cta a').getAttribute('href'), '/reserve/?type=test');
    await page.locator('.post__prev:not([hidden])').waitFor({ timeout: 10_000 });
    assert.equal(await page.locator('.post__prev').getAttribute('href'), '/admission/301/', '이전 글은 같은 종류(입시정보)의 바로 앞 글');
    assert.equal(await page.locator('.post__back a').getAttribute('href'), '/admission/');
    await axe(page, `입시정보 대체 주소 ${width}`);
    await page.screenshot({ path: path.join(SHOTS, `admission-view-303-${width}.png`), fullPage: true });
    assert.deepEqual(errors, []);
    await context.close();
  }
  await expectRedirect('/admission/view/?no=301', '/admission/301/');
  for (const no of ['1', '203', '101', '-1']) await expectNotFound(`/admission/view/?no=${no}`);
});

test('센터 공지 대체 주소: 빌드 뒤 송도 공지 그리기 · 정적 글은 정적 주소로 · 통합 공지·다른 센터·없는 번호는 안내', async () => {
  for (const width of [360, 1440]) {
    const { page, errors, context } = await open('/songdo/notices/view/?no=205', width, { data: DATA_MORE });
    await page.locator('h1', { hasText: '[가짜] 빌드 뒤 송도 공지' }).waitFor({ timeout: 10_000 });
    assert.equal(await page.title(), '[가짜] 빌드 뒤 송도 공지 | 송도센터');
    assert.equal(await page.locator('.post__cta a').getAttribute('href'), '/reserve/?center=songdo&type=test');
    await page.locator('.post__prev:not([hidden])').waitFor({ timeout: 10_000 });
    assert.equal(await page.locator('.post__prev').getAttribute('href'), '/songdo/notices/202/');
    assert.equal(await page.locator('.post__back a').getAttribute('href'), '/songdo/notices/');
    if (width < 1024) assert.equal(await page.locator('.bottom-bar').first().isVisible(), true, '센터 하단 예약 바');
    await axe(page, `센터 공지 대체 주소 ${width}`);
    await page.screenshot({ path: path.join(SHOTS, `songdo-notices-view-205-${width}.png`), fullPage: true });
    assert.deepEqual(errors, []);
    await context.close();
  }
  await expectRedirect('/songdo/notices/view/?no=202', '/songdo/notices/202/');
  for (const pathname of ['/songdo/notices/view/?no=1', '/songdo/notices/view/?no=203', '/songdo/notices/view/?no=101', '/cheongna/notices/view/?no=205']) {
    await expectNotFound(pathname);
  }
});

/**
 * 본문 표(post-body.ts · PostArticle.astro): 360px 은 줄마다 카드("머리 글자 값", 첫 칸은 카드 제목), 1440px 은 보통 표.
 * 둘 다 가로 스크롤 · 글자 넘침 없음, 화면 읽기 도구용 표 · 머리 관계(role) 유지.
 * 가짜 글 302(verify/fake-data.mjs TABLE_BODY): 표 1(5칸 × 4줄, 굵게 · 링크 · 빈 칸 · 긴 낱말 · 칸 안의 |), 표 2(6칸 × 20줄).
 */
async function checkTables(page, width, label) {
  await page.locator('.post-table').first().waitFor({ timeout: 10_000 });
  const tables = page.locator('[data-f="body"] .post-table');
  assert.equal(await tables.count(), 2, `${label}: 표 2개`);
  assert.equal(await tables.nth(1).locator('tbody tr').count(), 20, `${label}: 큰 표 20줄`);
  assert.equal(await tables.nth(1).locator('thead th').count(), 6, `${label}: 큰 표 6칸`);
  // 화면 읽기 도구: 표 · 머리 칸 · 줄 머리 · 칸 역할이 카드 모양에서도 남는다
  assert.equal(await page.getByRole('table').count(), 2, `${label}: role=table`);
  assert.equal(await page.getByRole('columnheader', { name: '준비할 것' }).count(), 1, `${label}: 머리 칸`);
  assert.equal(await page.getByRole('rowheader', { name: '[가짜] 1단계' }).count(), 1, `${label}: 줄 머리`);
  const first = tables.first();
  assert.equal(await first.locator('td strong').textContent(), '학교생활기록부');
  assert.equal(await first.locator('td a').getAttribute('href'), 'https://example.com/guide');
  assert.equal(await first.locator('td', { hasText: '준비물 A|B' }).count(), 1, `${label}: 칸 안의 | 글자`);

  const m = await page.evaluate(() => {
    const t = document.querySelector('[data-f="body"] .post-table');
    const cells = [...document.querySelectorAll('[data-f="body"] .post-table th, [data-f="body"] .post-table td')];
    const body = document.querySelector('[data-f="body"]').getBoundingClientRect();
    const td = t.querySelector('tbody td');
    const empty = t.querySelector('tbody td:empty');
    return {
      scroll: document.documentElement.scrollWidth - innerWidth,
      display: getComputedStyle(t).display,
      theadHeight: t.querySelector('thead').getBoundingClientRect().height,
      before: getComputedStyle(td, '::before').content,
      label: td.dataset.label,
      emptyDisplay: empty ? getComputedStyle(empty).display : null,
      // 칸의 글자가 칸 밖으로 넘치거나 본문 폭을 넘는 칸
      overflow: cells
        .filter((c) => getComputedStyle(c).display !== 'none')
        // 카드 모양에서 화면에서만 숨긴 머리 줄(1px 상자)은 빼고 본다
        .filter((c) => !(c.closest('thead') && c.closest('thead').getBoundingClientRect().height <= 1))
        .filter((c) => c.scrollWidth > c.clientWidth + 1 || c.getBoundingClientRect().right > body.right + 1)
        .map((c) => c.textContent.slice(0, 20)),
      tableRight: t.getBoundingClientRect().right - body.right,
      rowTitleSize: getComputedStyle(t.querySelector('tbody th')).fontSize,
    };
  });
  assert.ok(m.scroll <= 0, `${label}: 가로 스크롤 ${m.scroll}px`);
  assert.deepEqual(m.overflow, [], `${label}: 넘친 칸`);
  assert.ok(m.tableRight <= 1, `${label}: 표가 본문 폭을 ${m.tableRight}px 넘음`);
  if (width < 768) {
    assert.equal(m.display, 'block', `${label}: 카드 모양`);
    assert.ok(m.theadHeight <= 1, `${label}: 머리 줄은 화면에서 숨김(화면 읽기 도구는 읽음)`);
    assert.equal(m.before, `"${m.label}"`, `${label}: 카드 칸 앞에 머리 글자`);
    assert.equal(m.label, '시기');
    assert.equal(m.emptyDisplay, 'none', `${label}: 빈 칸은 카드에서 줄을 만들지 않음`);
    assert.equal(m.rowTitleSize, '16px', `${label}: 첫 칸은 카드 제목`);
  } else {
    assert.equal(m.display, 'table', `${label}: 보통 표`);
    assert.ok(m.theadHeight > 20, `${label}: 머리 줄 보임`);
    assert.equal(m.before, 'none', `${label}: 표에서는 머리 글자를 칸 앞에 붙이지 않음`);
    assert.equal(m.emptyDisplay, 'table-cell');
  }
}

test('본문 표: 360px 줄마다 카드 · 1440px 보통 표 · 넘침 없음 · 대체 주소(브라우저 그리기)도 같은 모양', async () => {
  for (const width of [360, 1440]) {
    const { page, errors, context } = await open('/admission/302/', width);
    await checkTables(page, width, `정적 글 ${width}`);
    await axe(page, `본문 표 ${width}`);
    await page.locator('.post-table').first().screenshot({ path: path.join(SHOTS, `table-302-${width}.png`) });
    await page.screenshot({ path: path.join(SHOTS, `admission-302-table-${width}-full.png`), fullPage: true });
    const staticHtml = await page.locator('[data-f="body"]').innerHTML();
    assert.deepEqual(errors, []);
    await context.close();

    // 빌드 뒤 글(대체 주소): 브라우저 renderBody 가 그린 표가 빌드 HTML 과 같은 마크업
    const late = { ...FAKE_TABLES.posts.find((p) => p.id === 302), id: 309, title: '[가짜] 빌드 뒤 표 글', published_at: '2026-11-29T01:00:00.000Z' };
    const q = await open('/admission/view/?no=309', width, { data: { ...DATA, posts: [...DATA.posts, late] } });
    await q.page.locator('h1', { hasText: '[가짜] 빌드 뒤 표 글' }).waitFor({ timeout: 10_000 });
    await checkTables(q.page, width, `대체 주소 ${width}`);
    assert.equal(await q.page.locator('[data-f="body"]').innerHTML(), staticHtml.replace(/\n/g, ''), '대체 주소 표 마크업이 정적 글과 다름');
    assert.deepEqual(q.errors, []);
    await q.context.close();
  }
});

test('글 화면 조회는 모두 GET(읽기)만', () => {
  assert.ok(methods.length > 0);
  assert.ok(methods.every((m) => m === 'GET'), `GET 외 요청: ${[...new Set(methods)]}`);
});
