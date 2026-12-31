/**
 * 방문자 글 목록 찾기 시험(운영 점검 1차 Item 166 가-9) — 실제 DB 에 닿지 않는다.
 * 가짜 글 빌드(scripts/build-fake.mjs)의 목록 · 찾기 파일(/post-find/*.json)을 쓰고, 브라우저 조회는 verify/fake-data.mjs 가짜 글로 답한다.
 *
 * - 화면에 없는 예전 글(목록 21번째 뒤)도 찾는다 · 주소 ?q= (뒤로 가기 · 앞으로 · 공유 주소) · 종류 · 분류 칩과 함께 · 0건 안내 · 건수 role=status
 * - 찾을 때 DB 요청 없음, 찾기 코드 · 파일은 찾을 때만 받음 · 빌드 뒤 새 글도 찾음 · 파일을 못 받으면 화면 카드에서만 + 알림 한 줄
 * - 찾기 파일: 카드 칸만(본문 · 글 안 사진 목록 · 틀 자료 · 상태 없음), robots.txt Disallow /post-find/
 * - 공지 카드 사진 위 글자(card-over.ts) 시험도 여기 둔다 — 예약 시험 묶음은 GitHub 시간 제한(25분)에 닿아 있다
 *
 * 준비: node scripts/build-fake.mjs
 * 실행: node --test --test-concurrency=1 src/components/posts/tests/find.e2e.mjs
 * 캡처: reports/find-fake/*.png (SHOTS_DIR 로 바꿈)
 */
import { test, before, after, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir, readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import sharp from 'sharp';
import { AxeBuilder } from '@axe-core/playwright';
import { trackPages } from '../../../../scripts/lib/close-pages.mjs';
import { idle, stallSafe, LISTS_SETTLED } from '../../../../scripts/lib/stall-safe.mjs';
import { respond, wantsObject } from '../../../../verify/fake-postgrest.mjs';
import { EV_BARE, EV_CLOSED, FAKE_FILES, FAKE_TABLES, LATE_POSTS } from '../../../../verify/fake-data.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
const PORT = Number(process.env.MODAL_PORT ?? 4397);
const BASE = `http://127.0.0.1:${PORT}`;
const SHOTS = process.env.SHOTS_DIR ?? path.join(ROOT, 'reports', 'find-fake');
const DATA = { ...FAKE_TABLES, posts: [...FAKE_TABLES.posts, ...LATE_POSTS] };
/**
 * 송도 공지 목록 21번째 뒤의 예전 글(첫 화면 HTML · 첫 쪽 조회에 카드가 없다). 가짜 공지는 20개뿐이라 찾기 파일 끝에 한 줄을 더해 준다
 * (빌드 때 정적 페이지가 없는 번호 — 카드 주소는 대체 주소 /songdo/notices/view/?no=9001).
 */
const OLD_TITLE = '[가짜] 3년 전 겨울방학 방과후 안내';
const OLD_ENTRY = { id: 9001, type: 'notice', center_id: 'songdo', category: null, title: OLD_TITLE, summary: null, cover_url: null, pinned: false, published_at: '2023-12-01T00:00:00Z', template: null, event_id: null };

let server;
let browser;
let pages; // 연 창 — 시험마다(떨어진 때도) 닫는다

before(async () => {
  await mkdir(SHOTS, { recursive: true });
  server = spawn(process.execPath, [path.join(ROOT, 'node_modules/astro/bin/astro.mjs'), 'preview', '--host', '127.0.0.1', '--port', String(PORT)], { cwd: ROOT, stdio: 'ignore' });
  for (let i = 0; i < 100; i += 1) {
    try {
      if ((await fetch(`${BASE}/`)).ok) break;
    } catch {
      // 서버가 뜨는 중
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  const res = await fetch(`${BASE}/post-find/songdo-notice.json`);
  assert.ok(res.ok, '찾기 파일이 없습니다. node scripts/build-fake.mjs 로 먼저 빌드하세요.');
  browser = stallSafe(await chromium.launch());
  pages = trackPages(browser);
});

afterEach(() => pages.closeAll());
after(async () => {
  await browser?.close();
  server?.kill();
});

async function open(pathname, width = 360, { findFile = true, extra = [], data: base = DATA } = {}) {
  const data = extra.length ? { ...base, posts: [...base.posts, ...extra] } : base;
  const context = await browser.newContext({ viewport: { width, height: 800 }, isMobile: width < 1024, hasTouch: width < 1024, locale: 'ko-KR' });
  const rest = [];
  const finds = [];
  await context.route('**/rest/v1/**', async (route) => {
    const req = route.request();
    rest.push(req.url());
    let rows;
    try {
      rows = respond(req.url(), data);
    } catch (e) {
      if (e.status) return route.fulfill({ status: e.status, json: e.body });
      throw e;
    }
    if (wantsObject(req.headers().accept)) return rows.length ? route.fulfill({ json: rows[0] }) : route.fulfill({ status: 406, json: { code: 'PGRST116' } });
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(rows) });
  });
  await context.route('**/fake/**', (route) => {
    const file = FAKE_FILES[new URL(route.request().url()).pathname];
    return file ? route.fulfill({ status: 200, contentType: file.type, body: file.body }) : route.fulfill({ status: 404, body: '' });
  });
  await context.route('**/post-find/**', async (route) => {
    finds.push(route.request().url());
    if (!findFile) return route.abort('failed');
    // 'hang': 답 없이 오래 매달리는 회선(찾기 코드의 시간 제한 FIND_TIMEOUT_MS 8초보다 길게)
    if (findFile === 'hang') {
      await new Promise((r) => setTimeout(r, 15_000));
      return route.abort('timedout').catch(() => {});
    }
    if (!route.request().url().endsWith('/songdo-notice.json')) return route.fallback();
    const res = await route.fetch();
    return route.fulfill({ response: res, json: [...(await res.json()), OLD_ENTRY] });
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const scripts = [];
  page.on('request', (r) => {
    if (r.resourceType() === 'script') scripts.push(r.url());
  });
  if (pathname !== 'about:blank') await page.goto(BASE + pathname);
  return { page, context, errors, rest, finds, scripts };
}

const settle = (page) => page.waitForFunction(() => !document.querySelector('[data-list][aria-busy]')).then(() => idle(page, LISTS_SETTLED));
const titles = (page) => page.locator('[data-list] > li [data-slot="title"]').allTextContents();
const foundText = (page) => page.locator('[data-found-text]').textContent();
const noHScroll = (page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
const q = (page) => new URL(page.url()).searchParams.get('q');

async function search(page, text) {
  await page.locator('[data-find-input]').fill(text);
  await page.locator('[data-find-form] button[type="submit"]').click();
  await page.locator('[data-found-text]', { hasText: `'${text}' 찾은 글` }).waitFor();
}

async function axe(page, label) {
  const result = await new AxeBuilder({ page }).analyze();
  assert.deepEqual(result.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).slice(0, 3).join(', ')}`), [], `${label}: axe 위반`);
}

for (const width of [360, 1280]) {
  test(`글 찾기 ${width}px 송도 공지: 화면에 없는 예전 글도 찾음 · 주소 ?q= · 건수 role=status · DB 요청 없음 · 뒤로 가기 · 앞으로`, async () => {
    const { page, context, errors, rest, finds, scripts } = await open('/songdo/notices/', width);
    await settle(page);
    assert.ok(!(await titles(page)).includes(OLD_TITLE), '시험 전제: 찾을 글이 첫 화면 목록에 이미 있음');
    assert.equal(finds.length, 0, '찾기 전에 찾기 파일을 받음');
    assert.ok(!scripts.some((s) => /\/find\.[\w-]+\.js/.test(s)), '찾기 전에 찾기 코드를 받음');
    const input = page.locator('[data-find-input]');
    assert.equal(await input.evaluate((el) => getComputedStyle(el).fontSize), '16px');
    const box = await input.boundingBox();
    assert.ok(box.height >= 44, `찾기 칸 높이 ${box.height}`);
    await page.screenshot({ path: path.join(SHOTS, `find-before-${width}.png`) });

    const restBefore = rest.length;
    await search(page, '방과후');
    assert.equal(q(page), '방과후');
    assert.deepEqual(await titles(page), [OLD_TITLE]);
    assert.equal(await foundText(page), "'방과후' 찾은 글 1건");
    assert.equal(await page.locator('[data-found-text]').getAttribute('role'), 'status');
    assert.equal(rest.length, restBefore, '찾을 때 DB 요청을 보냄');
    assert.equal(finds.length, 1);
    assert.equal(await page.locator('[data-find-note]').isVisible(), false);
    // 찾은 카드도 같은 카드(종류 · 날짜 · 글 주소)
    const card = page.locator('[data-list] > li').first();
    assert.equal(await card.locator('[data-slot="category"]').textContent(), '일반 공지');
    assert.equal(await card.locator('[data-slot="link"]').getAttribute('href'), '/songdo/notices/view/?no=9001');
    // 칩 주소에도 찾는 말이 이어진다
    const chip = page.locator('[data-kind-filter="newsletter"]');
    assert.match(await chip.getAttribute('href'), /kind=newsletter&q=/);
    assert.ok(await noHScroll(page), '가로 스크롤');
    await axe(page, `찾기 결과 ${width}`);
    await page.screenshot({ path: path.join(SHOTS, `find-result-${width}.png`) });

    // 뒤로 가기: 찾기 전 목록 · 찾기 칸 비움, 앞으로: 다시 찾은 결과
    await page.goBack();
    await page.waitForFunction(() => !new URL(location.href).searchParams.get('q'));
    await settle(page);
    assert.ok((await titles(page)).length > 10, '뒤로 간 뒤 목록이 돌아오지 않음');
    assert.equal(await page.locator('[data-found]').isVisible(), false);
    assert.equal(await input.inputValue(), '');
    await page.goForward();
    await page.locator('[data-found-text]', { hasText: "'방과후' 찾은 글 1건" }).waitFor();
    assert.deepEqual(await titles(page), [OLD_TITLE]);
    assert.equal(await input.inputValue(), '방과후');
    // [찾기 지우기]
    await page.locator('[data-find-clear]').click();
    await page.locator('[data-found]').waitFor({ state: 'hidden' });
    assert.equal(q(page), null);
    await settle(page);
    assert.ok((await titles(page)).length > 10);
    assert.deepEqual(errors, []);
    await context.close();
  });
}

test('글 찾기 360px 공유 주소: ?kind=newsletter&q=소식지 로 바로 열면 그 종류 안에서 찾음 · 종류 칩 그대로', async () => {
  const { page, context, errors } = await open(`/songdo/notices/?kind=newsletter&q=${encodeURIComponent('2027 소식지')}`);
  await page.locator('[data-found-text]', { hasText: '찾은 글' }).waitFor();
  assert.deepEqual((await titles(page)).sort(), ['[가짜] 2027년 3월 소식지', '[가짜] 2027년 5월 소식지']);
  assert.equal(await foundText(page), "'2027 소식지' 찾은 글 2건");
  assert.equal(await page.locator('[data-kind-filter="newsletter"]').getAttribute('aria-current'), 'true');
  assert.equal(await page.locator('[data-find-input]').inputValue(), '2027 소식지');
  // 늦게 온 최신 목록이 찾은 결과를 덮지 않는다
  await settle(page);
  assert.equal((await titles(page)).length, 2);
  assert.deepEqual(errors, []);
  await context.close();
});

test('글 찾기 360px 0건: 빈 상자에 안내 · 건수 0건', async () => {
  const { page, context } = await open('/songdo/notices/');
  await settle(page);
  await search(page, '없는낱말');
  assert.equal(await page.locator('[data-list] > li').count(), 0);
  assert.equal(await foundText(page), "'없는낱말' 찾은 글 0건");
  const status = page.locator('[data-status]');
  assert.equal(await status.isVisible(), true);
  assert.equal(await status.textContent(), "'없는낱말'에 맞는 글이 없습니다. 다른 낱말로 찾아 보세요.");
  await axe(page, '찾기 0건');
  await page.screenshot({ path: path.join(SHOTS, 'find-empty-360.png') });
  await context.close();
});

test('글 찾기 360px 센터 이야기: 분류 칩과 함께 · 빌드 뒤 새로 발행된 글도 찾음', async () => {
  const { page, context } = await open(`/songdo/stories/?category=${encodeURIComponent('수업 살펴보기')}`);
  await settle(page);
  await search(page, '요점');
  const got = await titles(page);
  assert.ok(got.includes('[가짜] 수업 살펴보기 요점 상자'), got.join());
  // 다른 분류(학습노트 및 우수일기)의 '요점' 글은 빠진다
  assert.ok(!got.includes('[가짜] 우수 학습노트 요점 상자'), got.join());
  await page.locator('[data-find-clear]').click();
  await page.locator('[data-found]').waitFor({ state: 'hidden' });
  await page.goto(`${BASE}/songdo/stories/`);
  await settle(page);
  await search(page, '빌드 뒤');
  assert.deepEqual(await titles(page), ['[가짜] 빌드 뒤 발행된 글']);
  await context.close();
});

test('글 찾기 360px 찾기 파일을 못 받음: 지금 화면 카드에서만 찾고 알림 한 줄', async () => {
  const { page, context } = await open('/songdo/notices/', 360, { findFile: false });
  await settle(page);
  await search(page, '소식지');
  const note = page.locator('[data-find-note]');
  assert.equal(await note.isVisible(), true);
  assert.equal(await note.textContent(), '예전 글 목록을 불러오지 못해 지금 화면에 있는 글에서만 찾았습니다.');
  assert.ok((await titles(page)).length >= 1, '화면 카드에서도 찾지 못함');
  await search(page, '방과후');
  assert.equal(await foundText(page), "'방과후' 찾은 글 0건");
  assert.equal(await note.isVisible(), true);
  await page.screenshot({ path: path.join(SHOTS, 'find-partial-360.png') });
  await context.close();
});

test('글 찾기 360px 찾기 파일 요청이 답 없이 매달림: 8초 뒤 끊고 화면 카드에서만 찾고 알림 한 줄(PR #255 채점 권고 1)', async () => {
  const { page, context } = await open('/songdo/notices/', 360, { findFile: 'hang' });
  await settle(page);
  await page.locator('[data-find-input]').fill('소식지');
  await page.locator('[data-find-form] button[type="submit"]').click();
  const started = Date.now();
  await page.locator('[data-found-text]', { hasText: "'소식지' 찾은 글" }).waitFor({ timeout: 12_000 });
  const waited = Date.now() - started;
  assert.ok(waited >= 7_000 && waited < 11_000, `시간 제한이 8초 언저리가 아님: ${waited}ms`);
  assert.equal(await page.locator('[data-find-note]').isVisible(), true, '부분 알림 한 줄');
  assert.ok((await titles(page)).length >= 1, '화면 카드에서 찾지 못함');
  assert.equal(await page.locator('[data-list]').getAttribute('aria-busy'), null);
  await context.close();
});

test('글 찾기 360px 한글 조합 중 엔터는 보내지 않고, 조합을 마친 엔터는 보낸다(PR #255 채점 권고 3)', async () => {
  const { page, context } = await open('/songdo/notices/');
  await settle(page);
  const input = page.locator('[data-find-input]');
  await input.fill('소식지');
  // 조합 중(isComposing) 엔터: 기본 동작(제출)을 막아야 한다
  const composing = await input.evaluate((el) => {
    const e = new KeyboardEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true, cancelable: true });
    el.dispatchEvent(e);
    return e.defaultPrevented;
  });
  assert.equal(composing, true, '조합 중 엔터가 막히지 않음');
  const ime = await input.evaluate((el) => {
    const e = new KeyboardEvent('keydown', { key: 'Enter', keyCode: 229, bubbles: true, cancelable: true });
    el.dispatchEvent(e);
    return e.defaultPrevented;
  });
  assert.equal(ime, true, '입력기 처리 중(keyCode 229) 엔터가 막히지 않음');
  assert.equal(q(page), null, '조합 중 엔터로 찾기가 보내짐');
  // 조합이 끝난 엔터는 그대로 찾는다
  await input.press('Enter');
  await page.locator('[data-found-text]', { hasText: "'소식지' 찾은 글" }).waitFor();
  assert.equal(q(page), '소식지');
  await context.close();
});

test('글 목록 0건("준비 중입니다")이면 찾기 칸을 감추고, 최신 조회에서 글이 생기면 보인다(운영 점검 live-1218d 고칠 것 2)', async () => {
  const { page, context } = await open('/baegot/stories/');
  await settle(page);
  assert.equal(await page.locator('[data-list] > li').count(), 0, '시험 전제: 배곧 이야기 0건');
  assert.equal(await page.locator('[data-status]').isVisible(), true);
  assert.equal(await page.locator('[data-find-form]').isVisible(), false, '빈 목록에 찾기 칸이 보임');
  assert.equal(await page.locator('[data-post-list] .plist__filter').count(), 1);
  assert.equal(await page.locator('.plist__filter').isVisible(), false, '빈 목록에 분류 단추가 보임(눌러도 모두 빈 화면)');
  const hub = await page.request.get(`${BASE}/`).then((r) => r.text());
  assert.doesNotMatch(hub, /<(?:div|section)[^<>]*\sdata-list-empty/, '통합 첫 화면은 목록 쪽이 아니다');
  // sitemap 이 이 표시를 보고 뺀다(seo/sitemap.mjs)
  assert.equal(await page.locator('[data-post-list][data-list-empty]').count(), 1, '0건으로 만든 목록에 표시가 없음');
  await axe(page, '빈 목록');
  await page.screenshot({ path: path.join(SHOTS, 'find-empty-list-360.png') });
  await context.close();

  // 빌드 뒤 배곧 이야기가 새로 발행되면(최신 조회) 찾기 칸이 보인다
  const late = { ...LATE_POSTS[0], id: 109, center_id: 'baegot', title: '[가짜] 배곧 빌드 뒤 이야기' };
  const b = await open('/baegot/stories/', 360, { extra: [late] });
  await settle(b.page);
  await b.page.locator('[data-list] > li').first().waitFor();
  // 다시 빌드되기 전: 늦게 온 카드가 아래 끝을 밀어도 첫 화면은 밀리지 않는다
  const moved = await b.page.evaluate(() => new Promise((done) => {
    let sum = 0;
    new PerformanceObserver((l) => l.getEntries().forEach((e) => (sum += e.value))).observe({ type: 'layout-shift', buffered: true });
    setTimeout(() => done(sum), 400);
  }));
  assert.ok(moved < 0.1, `첫 글이 늦게 뜨며 화면이 밀림 ${moved.toFixed(3)}`);
  assert.equal(await b.page.locator('[data-find-form]').isVisible(), true, '글이 생겼는데 찾기 칸이 감춰짐');
  assert.equal(await b.page.locator('.plist__filter').isVisible(), false, '늦게 온 글과 함께 분류 단추까지 끼워 넣어 화면이 더 밀림(다음 빌드부터 보인다)');
  await b.context.close();

  // 주소에 찾는 말이 있으면(공유 주소) 빈 목록이어도 칸이 보인다 — 찾는 말을 고치거나 지울 수 있게
  const c = await open('/baegot/stories/?q=수학');
  await c.page.locator('[data-found-text]', { hasText: "'수학' 찾은 글 0건" }).waitFor();
  assert.equal(await c.page.locator('[data-find-form]').isVisible(), true);
  await c.context.close();

  // 분류를 고른 주소로 오면 [전체]로 돌아갈 단추가 보인다
  const d = await open(`/baegot/stories/?category=${encodeURIComponent('내신분석')}`);
  await settle(d.page);
  assert.equal(await d.page.locator('.plist__filter').isVisible(), true, '분류 주소인데 [전체]로 돌아갈 단추가 없음');
  await d.context.close();
});

/** 0건으로 빌드한 /events/ 처럼 만든다: 빌드 HTML 의 카드 목록을 빈 목록 안내(빌드가 넣는 틀 그대로)로 바꾼다 */
function emptyEvents(html) {
  const notice = /<template data-tpl-empty[^>]*>([\s\S]*?)<\/template>/.exec(html)?.[1];
  assert.ok(notice, '시험 전제: 빈 목록 틀이 없음');
  const out = html
    .replace(/<section id="events"/, '<section id="events" data-list-empty')
    .replace(/<nav class="events__filter"/, '<nav hidden class="events__filter"')
    .replace(/(<div[^>]*data-holder[^>]*>)[\s\S]*?<\/ul>/, (_, holder) => holder + notice);
  assert.match(out, /<section id="events" data-list-empty/);
  assert.match(out, /<nav hidden class="events__filter"/);
  assert.doesNotMatch(/data-holder[\s\S]*?<template/.exec(out)[0], /<li/, '시험 전제: 카드가 남음');
  return out;
}
/** 첫 그리기부터 회사 정보의 자리와 보임을 바뀔 때마다 적는다 */
const watchFooter = (context) => context.addInitScript(() => {
  window.__footer = [];
  const look = () => {
    const f = document.querySelector('.site-footer');
    if (f?.getClientRects().length && performance.getEntriesByName('first-contentful-paint').length) {
      const now = `${Math.round(f.getBoundingClientRect().top)} ${getComputedStyle(f).visibility}`;
      if (window.__footer.at(-1) !== now) window.__footer.push(now);
    }
    requestAnimationFrame(look);
  };
  requestAnimationFrame(look);
});
/** 회사 정보 자리와 지금까지의 밀림 합 */
const footerNow = (page) => page.evaluate(() => new Promise((done) => {
  let moved = 0;
  const what = []; // 무엇이 언제 어디서 어디로 움직였나 — 떨어진 때 까닭을 바로 읽게
  new PerformanceObserver((l) => l.getEntries().forEach((e) => {
    moved += e.value;
    if (e.value > 0.005) what.push(`${e.value.toFixed(3)} ${Math.round(e.startTime)}ms ${e.sources.map((s) => `${s.node?.className || s.node?.nodeName} ${Math.round(s.previousRect.y)}/${Math.round(s.previousRect.height)}→${Math.round(s.currentRect.y)}/${Math.round(s.currentRect.height)}`).join(', ')}`);
  })).observe({ type: 'layout-shift', buffered: true });
  setTimeout(() => {
    const footer = document.querySelector('.site-footer');
    const box = document.querySelector('[data-list-empty] [data-holder], [data-list-empty] [data-status]') ?? footer;
    const f = footer.getBoundingClientRect();
    done({ moved, what: what.join(' | '), path: window.__footer, gap: f.top - box.getBoundingClientRect().bottom, top: f.top, bottom: f.bottom, seen: getComputedStyle(footer).visibility });
  }, 500);
}));

for (const [pathname, width] of [['/events/', 360], ['/events/', 1280], ['/baegot/stories/', 360], ['/baegot/stories/', 1280]]) {
  test(`0건으로 만든 목록 ${pathname} ${width}px: 늦게 와도 밀리지 않고 · 회사 정보는 처음부터 화면 맨 아래(0건 · 조회 실패면 끝까지 그 자리, 깜빡임 없음 — PR 411 채점)`, async () => {
    const isEvents = pathname === '/events/';
    const none = { ...DATA, events: isEvents ? [] : DATA.events };
    const late = { ...DATA, posts: [...DATA.posts, { ...LATE_POSTS[0], id: 109, center_id: 'baegot', title: '[가짜] 배곧 빌드 뒤 이야기' }] };
    const visit = async (data, answer = 'ok') => {
      const o = await open('about:blank', width, { data });
      await watchFooter(o.context);
      if (isEvents) await o.context.route((u) => u.pathname === pathname, async (route) => {
        const res = await route.fetch();
        return route.fulfill({ response: res, body: emptyEvents(await res.text()) });
      });
      await o.context.route('**/rest/v1/**', async (route) => {
        await new Promise((r) => setTimeout(r, 700));
        return answer === 'ok' ? route.fallback() : route.fulfill({ status: 500, json: { message: '시험' } });
      });
      await o.page.goto(BASE + pathname);
      return o;
    };
    // 첫 글 · 첫 일정이 늦게 옴(다시 빌드하기 전)
    const a = await visit(late);
    await a.page.locator(isEvents ? '#events .events__list > li' : '[data-list] > li').first().waitFor();
    const filled = await footerNow(a.page);
    assert.ok(filled.moved < 0.02, `첫 글이 늦게 오며 화면이 밀림 ${filled.moved.toFixed(3)} (${filled.what}) 회사 정보 ${filled.path.join(' → ')}`);
    // 감췄다 보이지 않는다 — 감춘 프레임이 그려지지 않은 때에만 밀림으로 잡히던 것을 늘 잡는다(PR 416 검사)
    assert.ok(filled.path.every((p) => p.endsWith(' visible')), `첫 글이 늦게 올 때 회사 정보가 깜빡임: ${filled.path.join(' → ')}`);
    await a.context.close();
    // 정말 0건
    const b = await visit(none);
    await b.page.locator('[data-list-empty][data-loaded]').waitFor();
    const zero = await footerNow(b.page);
    assert.ok(zero.gap <= 120, `안내와 회사 정보 사이가 비어 있음 ${Math.round(zero.gap)}px`);
    // 하단 고정 막대(1024 아래)가 회사 정보의 아래 끝에 붙는다
    assert.ok(zero.bottom >= 800 - (width < 1024 ? 60 : 0), `회사 정보 아래에 흰 자리가 남음(아래 끝 ${Math.round(zero.bottom)})`);
    assert.equal(zero.seen, 'visible', '회사 정보가 감춰진 채 남음');
    assert.ok(zero.moved < 0.02, `회사 정보가 올라오며 밀림 ${zero.moved.toFixed(3)} (${zero.what}) 회사 정보 ${zero.path.join(' → ')}`);
    assert.equal(zero.path.length, 1, `회사 정보가 옮겨지거나 깜빡임: ${zero.path.join(' → ')}`);
    await b.context.close();
    // 조회 실패: 처음 모양 그대로
    const c = await visit(late, 'fail');
    await c.page.waitForTimeout(3000);
    const failed = await footerNow(c.page);
    assert.ok(failed.path.length === 1 && failed.moved < 0.02 && failed.seen === 'visible', JSON.stringify(failed));
    await c.context.close();
  });
}

test('0건으로 만든 목록: 회사 정보의 HTML 이 중간에서 끊겨 늦게 와도 밀리지 않는다(PR 416 검사, 밀림 0.13 ~ 0.21)', async () => {
  const slow = createServer(async (req, res) => {
    const name = new URL(req.url, BASE).pathname;
    const html = name.endsWith('/');
    const body = await readFile(path.join(ROOT, 'dist', name, html ? 'index.html' : '')).catch(() => null);
    const type = { '.css': 'text/css', '.js': 'text/javascript' }[path.extname(name)] ?? (html ? 'text/html; charset=utf-8' : 'application/octet-stream');
    res.writeHead(body ? 200 : 404, { 'content-type': type });
    if (!html || !body) return res.end(body ?? '');
    const start = body.indexOf('<footer');
    const cut = body.indexOf('<', Math.round((start + body.indexOf('</footer>')) / 2));
    res.write(body.subarray(0, cut));
    setTimeout(() => res.end(body.subarray(cut)), 600);
  });
  await new Promise((r) => slow.listen(0, '127.0.0.1', r));
  try {
    for (const width of [360, 1280]) {
      const { page, context } = await open('about:blank', width);
      await watchFooter(context);
      await page.goto(`http://127.0.0.1:${slow.address().port}/baegot/stories/`);
      const now = await footerNow(page);
      assert.ok(now.moved < 0.01, `${width}: 회사 정보가 자라며 밀림 ${now.moved.toFixed(3)} (${now.what})`);
      assert.ok(now.bottom - now.top > 100 && now.seen === 'visible', `${width}: 다 읽은 뒤에도 회사 정보가 없음`);
      await context.close();
    }
  } finally {
    slow.closeAllConnections();
    slow.close();
  }
});

test('0건으로 만든 목록: 글꼴이 늦게 와도 회사 정보가 밀리지 않고, 센터 이름은 로고와 한 줄이다 — 넓은 대체 글꼴 · 보통 대체 글꼴(PR 416 검사, 밀림 0.10 ~ 0.19)', async () => {
  for (const wide of [true, false])
    for (const [pathname, width] of [['/baegot/stories/', 360], ['/baegot/stories/', 375], ['/baegot/stories/', 1280], ...[320, 325, 330, 350, 355, 390, 412, 768].map((w) => ['/baegot/stories/', w]), ...(wide ? [] : [['/events/', 360]])]) {
      const { page, context } = await open('about:blank', width);
      await watchFooter(context);
      await context.route('**/rest/v1/**', (route) => route.abort());
      await context.route('**/*.woff2', async (route) => {
        await new Promise((r) => setTimeout(r, 500));
        return route.continue();
      });
      // 기기마다 다른 대체 글꼴 폭: 크기를 맞춘 값을 키워 넓은 쪽을 흉내 낸다(리눅스는 맞춘 글꼴이 없어 처음부터 넓다)
      if (wide)
        await context.route('**/*.css', async (route) => {
          const res = await route.fetch();
          return route.fulfill({ response: res, body: (await res.text()).replace(/size-adjust:\s*[\d.]+%/g, 'size-adjust:108%') });
        });
      if (pathname === '/events/')
        await context.route((u) => u.pathname === pathname, async (route) => {
          const res = await route.fetch();
          return route.fulfill({ response: res, body: emptyEvents(await res.text()) });
        });
      await page.goto(BASE + pathname);
      await page.evaluate(() => document.fonts.ready);
      const now = await footerNow(page);
      const at = `${pathname} ${width}${wide ? ' 넓은 대체 글꼴' : ''}`;
      assert.ok(now.moved < 0.02, `${at}: 밀림 ${now.moved.toFixed(3)} (${now.what}) 회사 정보 ${now.path.join(' → ')}`);
      if (pathname !== '/events/' && width >= 360) {
        const row = await page.evaluate(() => ['img', '.site-footer__center-name'].map((s) => document.querySelector(`.site-footer__logo ${s}`).getBoundingClientRect()).map((r) => [r.top, r.bottom]));
        assert.ok(row[1][0] < row[0][1] && row[0][0] < row[1][1], `${at}: 센터 이름이 로고와 다른 줄 ${JSON.stringify(row)}`);
      }
      await context.close();
    }
});

test('0건으로 만든 목록: 공용 글꼴이 하나도 오지 않아도 회사 정보는 사이트 글꼴이다(사이트 채점 2026-12-27 — 기기 글꼴로 보였다)', async () => {
  for (const width of [360, 1280]) {
    const { page, context } = await open('about:blank', width);
    await context.route('**/*.woff2', (route) => route.abort());
    await page.goto(`${BASE}/baegot/stories/`);
    await page.evaluate(() => document.fonts.ready);
    const cdp = await context.newCDPSession(page);
    await cdp.send('DOM.enable');
    await cdp.send('CSS.enable');
    const { root } = await cdp.send('DOM.getDocument');
    for (const sel of ['.site-footer__logo', '.site-footer__center-name', '.site-footer__dl dt', '.site-footer__dl dd', '.site-footer__privacy', '.site-footer__admin']) {
      const { nodeId } = await cdp.send('DOM.querySelector', { nodeId: root.nodeId, selector: sel });
      const { fonts } = await cdp.send('CSS.getPlatformFontsForNode', { nodeId });
      assert.ok(fonts.length > 0 && fonts.every((f) => f.isCustomFont), `${width} ${sel}: 기기 글꼴 ${JSON.stringify(fonts.map((f) => [f.familyName, f.glyphCount]))}`);
    }
    await context.close();
  }
});

/** 글자가 실제로 꺾인 줄들 */
const linesOf = (page, sel) =>
  page.evaluate((s) => {
    const out = [];
    for (const el of document.querySelectorAll(s)) {
      if (!el.getClientRects().length) continue;
      const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      const lines = [];
      let y = null;
      for (let n = w.nextNode(); n; n = w.nextNode())
        for (let i = 0; i < n.length; i += 1) {
          const r = document.createRange();
          r.setStart(n, i);
          r.setEnd(n, i + 1);
          const q = r.getBoundingClientRect();
          if (q.width && (y === null || q.top > y + 6)) {
            lines.push('');
            y = q.top;
          }
          if (lines.length) lines[lines.length - 1] += n.data[i];
        }
      out.push(lines.map((l) => l.replace(/\s+/g, ' ').trim()));
    }
    return out;
  }, sel);

test('사이트 2차 채점 2026-12-27 줄바꿈: 날짜가 가운데서 꺾이지 않고 기간은 "~" 뒤에서만 — 알림 한눈에', async () => {
  const facts = await open('/songdo/notices/261/', 360);
  await facts.page.evaluate(() => document.fonts.ready);
  assert.deepEqual((await linesOf(facts.page, '.post-facts__list dd'))[0], ['2027년 6월 7일(월) ~', '2027년 6월 9일(수)']);
  await facts.context.close();
});

test('사이트 2차 채점 2026-12-27 줄바꿈: 본문 날짜도 글 폭이 얼마든 가운데서 꺾이지 않는다(글자는 그대로)', async () => {
  const facts = await open('/songdo/notices/261/', 360);
  await facts.page.evaluate(() => document.fonts.ready);
  // 글 폭을 조금씩 바꿔 가며 어디서 꺾여도 날짜 안은 아니다
  const { bodyToHtml } = await import('../../../lib/post-body.ts');
  const text = '[가짜] 특강은 2027년 1월 4일(월) ~ 2027년 2월 26일(금)입니다. 붙여 쓰면 1월 4일(월)~2월 26일(금)이고 **1월 9일(토)**에 모입니다.';
  const bad = [];
  let breaks = 0;
  for (let w = 190; w <= 320; w += 5) {
    await facts.page.evaluate(([html, width]) => {
      const box = document.querySelector('.post-body');
      box.innerHTML = html;
      box.style.width = `${width}px`;
    }, [bodyToHtml(text).body, w]);
    const [lines] = await linesOf(facts.page, '.post-body > p');
    breaks += lines.length - 1;
    for (const l of lines) if (/^(\d{1,2}일|\([월화수목금토일]\)|~|\d{1,2}월(?! \d))/.test(l) || /(년|월)$/.test(l)) bad.push(`${w}: ${lines.join(' / ')}`);
    assert.equal(lines.join(' ').replace(/\s/g, ''), text.replace(/\*\*|\s/g, ''), '글자 그대로');
  }
  assert.ok(breaks > 50, '시험 전제: 여러 자리에서 꺾여 봤다');
  assert.deepEqual(bad, []);
  assert.ok((await facts.page.evaluate(() => document.documentElement.scrollWidth - innerWidth)) <= 0, '넘침');
  await facts.context.close();
});

test('사이트 2차 채점 2026-12-27 줄바꿈: "신청 받는 중 · 2027년 / 1월 25일(월) 마감" 으로 꺾이지 않는다(휴대폰 카드 셋)', async () => {
  for (const [pathname, sel] of [['/songdo/', '#notice .pcard__ev-state'], ['/songdo/notices/', '.pcard__ev-state'], ['/events/', '.events__state']]) {
    const { page, context } = await open(pathname, 360);
    await page.evaluate(() => document.fonts.ready);
    const got = (await linesOf(page, sel)).filter((l) => /\d년/.test(l.join('')));
    assert.ok(got.length > 0, `시험 전제: ${pathname} 해가 다른 마감`);
    for (const l of got) assert.ok(l.length > 1 && !l.some((x) => /년$/.test(x) || x === '마감'), `${pathname}: ${l.join(' / ')}`);
    // 가장 긴 날짜도 꺾이지 않고 단추와 겹치지 않으며 단추가 카드 밖으로 나가지 않는다 — 날짜를 일부러 144px 로 넓혀도(리눅스는 약 135px 에 단추도 더 넓다)
    for (const wide of [0, 144]) {
      const longest = await page.evaluate(([s, min]) => {
        const el = [...document.querySelectorAll(s)].find((e) => /\d년/.test(e.textContent) && e.getClientRects().length);
        const nb = el.querySelector('.nb');
        if (!nb) return { lines: 0, gap: 0, out: 0 };
        nb.textContent = '2099년 12월 29일(화)';
        const r = document.createRange();
        r.selectNodeContents(nb);
        const short = min - r.getBoundingClientRect().width;
        if (short > 0) nb.style.letterSpacing = `${short / nb.textContent.length}px`;
        const btn = [...el.closest('li').querySelectorAll('a, button')].filter((b) => b.textContent.includes('참석 예약') && b.getClientRects().length).at(-1).getBoundingClientRect();
        const d = r.getBoundingClientRect();
        return { lines: new Set([...r.getClientRects()].map((q) => Math.round(q.top))).size, gap: Math.max(btn.left - d.right, btn.top - d.bottom), out: btn.right - el.closest('li').getBoundingClientRect().right };
      }, [sel, wide]);
      assert.ok(longest.lines === 1 && longest.gap >= 3 && longest.out <= (wide ? -1 : -4), `${pathname} 가장 긴 날짜(폭 ${wide || '그대로'}): ${JSON.stringify(longest)}`);
    }
    await context.close();
  }
});

test('PR 430 채점: 센터 메인 가로 넘김 줄에서 해가 다른 마감 카드도 [참석 예약] 크기 · 자리가 옆 카드와 같고 "마감"만 남지 않는다(휴대폰 폭마다)', async () => {
  for (const width of [320, 340, 360, 366, 375, 380, 381, 384, 390, 393, 400, 408, 412, 414, 418, 424, 430]) {
    const { page, context } = await open('/songdo/', width);
    // 방문자처럼 이 칸까지 굴린다 — 굴리기 전에는 기기 글꼴로 그려 둬(src/lib/font-hold.ts) 글자 폭이 PC 마다 다르다(GitHub 리눅스는 430 에서도 단추가 내려갔다)
    await page.evaluate(() => document.querySelector('#notice').scrollIntoView({ behavior: 'instant' }));
    await page.waitForFunction(() => !document.querySelector('#notice[data-font-hold], #notice [data-font-hold]'));
    await page.evaluate(async () => {
      // 대체 글꼴 이름은 넣지 않는다 — 기기에 없는 local() 글꼴이면 받기가 오류로 끝난다(GitHub 리눅스)
      await document.fonts.load('700 14px Pretendard', document.querySelector('#notice').textContent);
      await document.fonts.ready;
    });
    assert.ok(await page.evaluate(() => getComputedStyle(document.querySelector('#notice .pcard__ev-state')).fontFamily.startsWith('Pretendard')), '사이트 글꼴이 아님');
    const got = await page.evaluate(() => {
      const cards = [...document.querySelectorAll('#notice .pcard--ev')];
      const out = [];
      const beside = (card) => card.querySelector('.pcard__ev-btn').getBoundingClientRect().top < card.querySelector('.pcard__ev-state').getBoundingClientRect().bottom;
      const short = cards.filter((c) => c.querySelector('[data-long]')).map((c) => {
        const box = c.querySelector('.pcard__ev');
        const css = getComputedStyle(box);
        const room = box.clientWidth - parseFloat(css.paddingLeft) - parseFloat(css.paddingRight) - parseFloat(css.columnGap) - c.querySelector('.pcard__ev-btn').getBoundingClientRect().width;
        return { beside: beside(c), spare: Math.round((room - c.querySelector('.nb').getBoundingClientRect().width) * 10) / 10 };
      });
      // 지금 카드가 "날짜 + 마감"을 한 덩어리로 묶는지(card-event.ts cardEventParts) — 넣는 글도 실제 카드와 같은 꼴로 나눈다
      const joined = cards.some((c) => /마감$/.test(c.querySelector('[data-long] .nb')?.textContent ?? ''));
      const set = (card, text, long, time) => {
        const el = card.querySelector('.pcard__ev-state');
        el.toggleAttribute('data-long', long);
        el.toggleAttribute('data-time', time);
        const m = (joined && !time && /^(.*· )(.+)()$/.exec(text)) || /^(.*?)(\d+년 \S+\s\S+)(.*)$/.exec(text);
        el.replaceChildren(...(m ? [m[1], Object.assign(document.createElement('span'), { className: 'nb', textContent: m[2] }), m[3]] : [text]));
        const box = card.getBoundingClientRect();
        const b = card.querySelector('.pcard__ev-btn').getBoundingClientRect();
        const s = el.getBoundingClientRect();
        const t = card.querySelector('.pcard__title').getBoundingClientRect();
        const last = document.createRange();
        const all = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
        const texts = [];
        while (all.nextNode()) texts.push(all.currentNode);
        const tail = texts.findLast((n) => n.data.includes('마감'));
        const at = tail.data.lastIndexOf('마감');
        last.setStart(tail, at);
        last.setEnd(tail, at + 1);
        const before = document.createRange();
        const nb = texts.findLast((n) => n.data.includes(')'));
        const end = nb.data.indexOf(')');
        before.setStart(nb, end);
        before.setEnd(nb, end + 1);
        const same = time || Math.abs(last.getBoundingClientRect().top - before.getBoundingClientRect().top) < 5;
        out.push({ text, w: Math.round(b.width * 10) / 10, h: b.height, right: Math.round(box.right - b.right), bottom: Math.round(box.bottom - b.bottom), same, roof: s.top - t.bottom >= 8, clear: s.bottom <= b.top || s.right <= b.left, wide: el.scrollWidth <= el.clientWidth + 1 });
      };
      set(cards[0], '신청\u00a0받는\u00a0중\u00a0· 7월\u00a09일(목) 마감', false, false);
      set(cards[0], '신청\u00a0받는\u00a0중\u00a0· 2099년 12월\u00a029일(화) 마감', true, false);
      set(cards[0], '신청\u00a0받는\u00a0중\u00a0· 2099년 12월\u00a030일(수) 10:30\u00a0마감', true, true);
      return { out, short, over: document.documentElement.scrollWidth - innerWidth };
    });
    // 단추 옆에 드는 마감은 내리지 않고, 안 드는 마감만 내린다(390 의 가짜 자료 날짜는 든다)
    assert.ok(got.short.length, `${width}: 해가 다른 마감 카드가 없음`);
    for (const s of got.short) if (Math.abs(s.spare) > 1) assert.equal(s.beside, s.spare > 0, `${width}: 단추 옆 남는 자리 ${s.spare}px`);
    if (width === 390) assert.ok(got.short.some((s) => s.beside), '390: 짧은 날짜 카드의 단추까지 아랫줄로 내려감');
    const [plain, ...rest] = got.out;
    assert.ok(got.over <= 0, `${width}: 가로 넘침`);
    for (const c of rest) {
      assert.deepEqual([c.w, c.h, c.right], [plain.w, plain.h, plain.right], `${width} ${c.text}: 단추 크기 · 오른쪽 자리`);
      assert.ok(c.h >= 44 && c.w >= 44 && c.same && c.roof && c.clear && c.wide, `${width}: ${JSON.stringify(c)}`);
    }
    await context.close();
  }
});

test('사이트 2차 채점 2026-12-27: 실적 명단에서 표시 둘인 학생의 학교 이름은 들어가면 한 줄(휴대폰)', async () => {
  const res = await open('/songdo/results/', 360);
  const row = (name) =>
    res.page.evaluate((v) => {
      const li = document.querySelector('.res-row--wrap');
      const f = li.querySelector('.res-row__f');
      f.textContent = v;
      const a = li.querySelector('.res-row__n').getBoundingClientRect();
      const b = f.getBoundingClientRect();
      return { sameLine: b.top < a.bottom - 4, indent: Math.round(b.left - a.left), cut: f.scrollWidth > f.clientWidth };
    }, name);
  const short = await row('가람중2');
  assert.ok(short.sameLine && !short.cut, '들어가는 학교 이름은 이름과 한 줄');
  assert.deepEqual(await row('인천가람영재중2'), { sameLine: false, indent: 0, cut: false }, '긴 학교 이름은 다음 줄 왼쪽 끝부터, 잘림 없음');
  await res.context.close();
});

test('사이트 2차 채점 2026-12-27: 김포한강센터 소개 세 줄의 길이가 고르다(휴대폰)', async () => {
  const hero = await open('/gimpo/', 360);
  await hero.page.evaluate(() => document.fonts.ready);
  const [desc] = await linesOf(hero.page, '.hero__desc');
  const len = desc.map((l) => l.length);
  assert.ok(desc.length === 3 && Math.min(...len) / Math.max(...len) > 0.7, `김포 소개 줄 길이가 고르지 않음: ${desc.join(' / ')}`);
  await hero.context.close();
});

test('사이트 2차 채점 2026-12-27: 센터 바닥 다음 줄로 내려간 [관리자] 글자가 윗줄 왼쪽 끝에 맞는다(휴대폰, 링크 자리는 그대로)', async () => {
  const { page, context } = await open('/songdo/', 360);
  const foot = await page.evaluate(() => {
    const left = (a) => {
      const r = document.createRange();
      r.selectNodeContents(a);
      return Math.round([...r.getClientRects()].find((x) => x.width > 5).left);
    };
    const links = [...document.querySelectorAll('.site-footer__links a')];
    const admin = links.at(-1);
    return { first: left(links[0]), admin: left(admin), box: Math.round(admin.getBoundingClientRect().left), w: admin.getBoundingClientRect().width };
  });
  assert.equal(foot.admin, foot.first, '[관리자] 글자가 윗줄 왼쪽 끝과 맞지 않음');
  assert.ok(foot.box === foot.first && foot.w >= 44, '링크 자리 · 누르는 폭 그대로');
  await context.close();
});

test('사이트 채점 2026-12-27 줄바꿈: 과정 이름 · "와이즈만 ○○센터입니다" · 예약 제목 · 처리방침 "·" · 개강반 표 머리 · 쉼표 있는 글 제목이 어색하게 꺾이지 않는다', async () => {
  const at = async (pathname, width, sel) => {
    const { page, context } = await open(pathname, width);
    await page.evaluate(() => document.fonts.ready);
    const got = await linesOf(page, sel);
    assert.ok(got.length > 0, `시험 전제: ${pathname} ${sel}`);
    await context.close();
    return got;
  };
  for (const width of [360, 375]) {
    const all = (await at('/', width, '.fold__peek')).flat();
    for (const l of all) assert.ok(!/^(UP|CORE|·)/.test(l) && !/(올림피아드|CNI)$/.test(l), `/ ${width}: 과정 이름이 갈라짐 "${l}"`);
  }
  for (const [pathname, width] of [['/songdo/', 1280], ['/gimpo/', 360]])
    for (const l of (await at(pathname, width, '.hero__desc')).flat()) assert.doesNotMatch(l, /와이즈만$/, `${pathname} ${width}`);
  for (const width of [320, 360, 1024, 1199, 1280])
    for (const lines of await at('/songdo/', width, '#reserve-title [data-title-kind="notevent"]')) assert.deepEqual(lines, ['진단 테스트 · 상담 예약'], `예약 제목 ${width}`);
  for (const width of [360, 768])
    for (const l of (await at('/privacy/', width, 'main dd, main p, main li')).flat()) assert.ok(!/^·/.test(l) && !/(수집|날짜)·$/.test(l), `처리방침 ${width}: "${l}"`);
  // 표 칸이 좁은 자료(과목 칸 글이 짧고 반 이름이 김)
  const t = await open('/songdo/notices/211/', 1280);
  const wrap = await t.page.evaluate(() => {
    const table = document.querySelector('.post-table--classes');
    table.style.tableLayout = 'auto';
    for (const r of table.tBodies[0].rows) {
      r.cells[0].textContent = '[가짜] '.repeat(30);
      r.cells[1].textContent = '수';
    }
    const th = [...table.tHead.rows[0].cells].find((c) => c.textContent === '과목 · 대상');
    const range = document.createRange();
    range.selectNodeContents(th);
    return new Set([...range.getClientRects()].map((r) => Math.round(r.top))).size;
  });
  assert.equal(wrap, 1, '개강반 표 머리 "과목 · 대상" 이 두 줄');
  await t.context.close();
  // 쉼표가 있는 글 제목(임시 화면이 같은 규칙으로 그린다): PC 는 쉼표 뒤에서, 휴대폰은 전과 같다
  const extra = [{ ...DATA.posts.find((p) => p.id === 201), id: 9100, title: '[가짜] 집에서 나누는 수학 대화, 중등 학부모 간담회' }];
  const v = await open('/songdo/notices/view/?no=9100', 1280, { extra });
  await v.page.waitForFunction(() => document.querySelector('.post__title').textContent.includes('간담회'));
  assert.deepEqual(await linesOf(v.page, '.post__title'), [['[가짜] 집에서 나누는 수학 대화,', '중등 학부모 간담회']]);
  await v.context.close();
});

test('사이트 채점 2026-12-27 모양: 요약 없는 카드 빈 자리 · 누르는 자리 · 글자가 테두리에 닿지 않음 · 단추 한 줄 · 그림이 본문 폭 안', async () => {
  const cards = await open('/songdo/notices/', 360);
  await cards.page.addStyleTag({ content: '[data-list] > li { content-visibility: visible !important }' }); // 화면 밖 카드도 진짜 높이로 잰다
  const gaps = await cards.page.evaluate(() =>
    [...document.querySelectorAll('[data-list] > li')].filter((li) => !li.querySelector('.pcard__summary')).map((li) => {
      const range = document.createRange();
      range.selectNodeContents([...li.querySelectorAll('.pcard__title')].at(-1));
      const end = li.querySelector('.pcard__ev:not([hidden])') ?? li;
      const box = end.getBoundingClientRect();
      return Math.round((end === li ? box.bottom : box.top) - range.getBoundingClientRect().bottom);
    }),
  );
  assert.ok(gaps.length > 2, '시험 전제: 요약 없는 카드');
  for (const g of gaps) assert.ok(g <= 30, `360 요약 없는 카드의 제목 아래 ${gaps.join(' · ')}px`);
  await cards.context.close();
  const wide = await open('/songdo/notices/', 1280);
  const rows = await wide.page.evaluate(() => [...document.querySelectorAll('[data-list] > li')].slice(0, 3).map((li) => Math.round(li.getBoundingClientRect().height)));
  assert.ok(Math.max(...rows) - Math.min(...rows) <= 1, `1280 같은 줄 카드 높이 ${rows.join(' · ')}`);
  await wide.context.close();

  for (const width of [360, 1280]) {
    const ev = await open(`/events/${EV_BARE}/`, width);
    const tap = await ev.page.locator('.detail__owner').evaluate((e) => [e.getBoundingClientRect().height, e.closest('p').getBoundingClientRect().height]);
    assert.ok(tap[0] >= 44, `${width} 일정 상세 센터 알약 누르는 높이 ${tap[0]}px`);
    assert.ok(tap[1] <= 28, `${width} 알약 줄 높이 ${tap[1]}px(전과 같게)`);
    await ev.context.close();
    const here = await open(`/songdo/notices/event/${EV_BARE}/`, width);
    const paint = (page, sel) => page.locator(sel).first().evaluate((e) => [getComputedStyle(e).backgroundColor, getComputedStyle(e).color]);
    const pill = await paint(here.page, '.detail__owner');
    const line = await here.page.evaluate(() => ['.copylink__btn', '.detail__back a'].map((s) => Math.round(document.querySelector(s).getBoundingClientRect().top)));
    assert.equal(line[0], line[1], `${width} 일정 상세 단추 두 줄 ${line}`);
    await here.context.close();
    const post = await open('/songdo/notices/231/', width);
    assert.deepEqual(pill, await paint(post.page, '.post__category'), `${width} 센터 일정 화면의 알약이 센터 글 화면과 다름`);
    const m = await post.page.evaluate(() => {
      const r = (s) => document.querySelector(s).getBoundingClientRect();
      return { copy: Math.round(r('.copylink__btn').top), back: Math.round(r('.post__back a').top), gap: Math.round(r('.post__back a').left - r('.copylink__btn').right), over: Math.round(r('.post__cover:not([hidden])').right - r('.post__nav').right) };
    });
    assert.equal(m.copy, m.back, `${width} [링크 복사]와 [목록으로]가 다른 줄`);
    assert.equal(m.gap, 12, `${width} 단추 사이`);
    assert.ok(m.over <= 0, `${width} 설명회 글 그림이 본문보다 ${m.over}px 넓음`);
    await post.context.close();
    // 동그라미 · 알약: 글자 네 귀퉁이가 둥근 테두리에서 2px 넘게 떨어진다
    for (const [pathname, sel, inner] of [['/', '.care__en', null], ['/songdo/notices/221/', '.post-nl-wk', 'small']]) {
      const c = await open(pathname, width);
      const near = await c.page.evaluate(([s, i]) => {
        document.querySelectorAll('#care details').forEach((d) => (d.open = true));
        return [...document.querySelectorAll(s)].map((e) => {
          const box = e.getBoundingClientRect();
          const range = document.createRange();
          range.selectNodeContents(i ? e.querySelector(i) : e);
          const t = range.getBoundingClientRect();
          const r = Math.min(box.width, box.height) / 2;
          // 글자 상자에서 글자가 실제로 차지하는 높이(줄 높이의 위아래 2px 뺌)의 아래 두 귀퉁이
          const y = Math.max(0, t.bottom - 2 - (box.bottom - r));
          return [e.textContent.trim(), Math.round((r - Math.hypot(t.width / 2, y)) * 10) / 10];
        });
      }, [sel, inner]);
      assert.ok(near.length > 0, `시험 전제: ${pathname} ${sel}`);
      for (const [name, gap] of near) assert.ok(gap >= 2, `${width} ${pathname} "${name}" 글자와 테두리 사이 ${gap}px`);
      if (inner) {
        // 주차 칸이 넓어도 날짜 칸 한 줄에 표시 셋은 그대로 들어간다(PR 422 채점: 1280 에서 둘로 줄었다)
        const firsts = await c.page.evaluate(() => [...document.querySelectorAll('.post-nl-day__marks')].filter((d) => d.children.length >= 3).map((d) => [...d.children].filter((m) => m.offsetTop === d.children[0].offsetTop).length));
        assert.ok(firsts.length > 0, '시험 전제: 표시가 셋 이상인 날');
        assert.ok(firsts.every((n) => n >= 3), `${width} 달력 한 줄의 표시 수 ${firsts}`);
      }
      await c.context.close();
    }
  }
});

test('공유 주소로 바로 연 설명회 글: 화면을 굴리면 창 조각을 미리 받아 둔다 — 첫 [참석 예약]이 그때서야 받기 시작하지 않는다(사이트 채점 2026-12-27)', async () => {
  const { page, context } = await open('about:blank', 360);
  const got = [];
  page.on('requestfinished', (r) => /\/modal\.[^/]+\.js$/.test(new URL(r.url()).pathname) && got.push(r.url()));
  await page.goto(`${BASE}/songdo/notices/231/`);
  await idle(page);
  assert.equal(got.length, 0, '굴리기 전에는 받지 않는다(처음 받는 양)');
  await page.mouse.wheel(0, 200);
  for (let i = 0; i < 50 && got.length === 0; i += 1) await page.waitForTimeout(100);
  assert.equal(got.length, 1, '굴린 뒤에도 창 조각을 받지 않음');
  await page.locator('main a', { hasText: '참석 예약' }).first().tap();
  await page.locator('dialog.pmodal[open]').waitFor();
  await context.close();
});

test('빌드 뒤 올라온 일정의 임시 화면: 읽는 동안에도 · 읽은 뒤에도 회사 정보가 움직이지 않는다 — 찾음 · 없음 · 번호 빠짐 · 통합(구글 점수 점검 2026-12-26, 밀림 0.16 ~ 0.77)', async () => {
  const none = '00000000-0000-0000-0000-000000000000';
  for (const width of [360, 1280])
    for (const [url, done] of [[`/songdo/notices/event/?id=${EV_BARE}`, '[data-found]'], [`/songdo/notices/event/?id=${none}`, '[data-missing]'], ['/songdo/notices/event/', '[data-missing]'], [`/events/?id=${EV_BARE}`, '[data-found]']]) {
      const { page, context } = await open('about:blank', width);
      await watchFooter(context);
      await context.route('**/rest/v1/**', async (route) => {
        await new Promise((r) => setTimeout(r, 700));
        return route.fallback();
      });
      await page.goto(BASE + url);
      await page.locator(`[data-event-detail] ${done}`).waitFor();
      const now = await footerNow(page);
      const at = `${width} ${url}`;
      assert.ok(now.moved < 0.01, `${at}: 밀림 ${now.moved.toFixed(3)} (${now.what})`);
      assert.equal(now.path.length, 1, `${at}: 회사 정보가 움직임 ${now.path.join(' → ')}`);
      assert.equal(await page.locator('.detail__back').isVisible(), true, `${at}: [목록으로]`);
      assert.equal(await page.locator('#events').isVisible().catch(() => false), false, `${at}: 목록이 남음`);
      await context.close();
    }
});

test('사이트 2차 채점 2026-12-27: 빌드 뒤 올라온 글 · 일정의 임시 화면은 제목 틀을 그린 뒤에 조회 조각을 받는다 · 내용은 그대로 뜬다', async () => {
  const fresh = (type, center_id) => ({ ...DATA.posts.find((p) => p.type === type), id: 990, type, center_id, title: '[가짜] 막 올린 글' });
  for (const [url, done, extra] of [
    ['/songdo/stories/view/?no=990', '.post:not([aria-busy]) .post-body > *', [fresh('story', 'songdo')]],
    ['/songdo/notices/view/?no=990', '.post:not([aria-busy]) .post-body > *', [fresh('notice', 'songdo')]],
    ['/admission/view/?no=990', '.post:not([aria-busy]) .post-body > *', [fresh('admission', null)]],
    ['/events/view/?id=00000000-0000-0000-0000-000000000000', '.post[data-state="message"]', []],
    [`/events/?id=${EV_BARE}`, '[data-event-detail] [data-found]', []],
  ]) {
    const { page, context, errors, scripts } = await open('about:blank', 360, { extra });
    // 첫 그리기가 늦는 휴대폰: 그렸다는 기록을 시험이 풀 때까지 감춘다(코드의 기다림 상한 3초 안)
    await page.addInitScript(() => {
      const list = performance.getEntriesByType.bind(performance);
      performance.getEntriesByType = (t) => (t === 'paint' && !window.paintShown ? [] : list(t));
      const Real = PerformanceObserver;
      window.PerformanceObserver = class extends Real {
        constructor(cb) {
          super(cb);
          this.cb = cb;
        }
        observe(o) {
          if (o?.type === 'paint') (window.paintWaits ??= []).push(this.cb);
          super.observe(o);
        }
      };
    });
    await page.goto(BASE + url);
    await page.waitForTimeout(700);
    const data = () => scripts.filter((s) => /\/(supabase|post-template)\.[^/]+\.js/.test(s)).map((s) => s.split('/').pop());
    assert.deepEqual(data(), [], `${url}: 첫 그리기 전에 조회 · 그리기 조각을 받음`);
    await page.evaluate(() => {
      window.paintShown = true;
      for (const cb of window.paintWaits ?? []) cb({ getEntries: () => [], getEntriesByName: () => [] });
    });
    await page.locator(done).first().waitFor();
    assert.ok(data().some((s) => s.startsWith('supabase')), `${url}: 시험 전제 — 그린 뒤에는 받는다`);
    if (extra.length) assert.equal((await page.locator('.post__title').textContent()).trim(), '[가짜] 막 올린 글', url);
    assert.deepEqual(errors, []);
    await context.close();
  }
});

test('사이트 2차 채점 2026-12-27: 임시 일정 화면의 [통합] 이름표는 제 주소 화면처럼 글자(갈 곳 없는 링크가 아님), 한 센터는 링크', async () => {
  const hub = DATA.events.find((e) => e.center_id === null && DATA.posts.some((p) => p.event_id === e.id));
  const bare = { ...DATA.events.find((e) => e.id === EV_BARE), id: 'aaaaaaaa-0000-4000-8000-000000000990', center_id: null };
  const data = { ...DATA, events: [...DATA.events, bare] };
  for (const [url, want] of [[`/events/view/?id=${hub.id}`, ['SPAN', '통합', null, null]], [`/events/?id=${bare.id}`, ['SPAN', '통합', null, null]], [`/events/?id=${EV_BARE}`, ['A', '송도센터', '/songdo/', '송도센터 첫 화면']]]) {
    const { page, context } = await open(url, 360, { data });
    await page.locator('[data-owner]:visible').waitFor();
    assert.deepEqual(await page.locator('[data-owner]').evaluate((e) => [e.tagName, e.textContent.trim(), e.getAttribute('href'), e.getAttribute('aria-label')]), want, url);
    await context.close();
  }
});

test('글 목록: 분류 칩으로 걸러 0건 · 찾아서 0건이면 찾기 칸은 그대로 보인다', async () => {
  const { page, context } = await open('/cheongna/stories/');
  await settle(page);
  assert.ok((await page.locator('[data-list] > li').count()) > 0, '시험 전제: 청라 이야기에 글이 있음');
  assert.equal(await page.locator('[data-post-list][data-list-empty]').count(), 0);
  const cats = JSON.parse((await page.locator('[data-post-list]').getAttribute('data-categories')) ?? '[]');
  let emptyCat = null;
  for (const c of cats) {
    await page.goto(`${BASE}/cheongna/stories/?category=${encodeURIComponent(c)}`);
    await settle(page);
    if ((await page.locator('[data-list] > li').count()) === 0) {
      emptyCat = c;
      break;
    }
  }
  assert.ok(emptyCat, '시험 전제: 청라 이야기에 글이 없는 분류가 하나도 없음');
  assert.equal(await page.locator('[data-status]').isVisible(), true);
  assert.equal(await page.locator('[data-find-form]').isVisible(), true, '분류로 걸러 0건인데 찾기 칸이 감춰짐');
  await page.goto(`${BASE}/cheongna/stories/`);
  await settle(page);
  await search(page, '없는낱말');
  assert.equal(await page.locator('[data-find-form]').isVisible(), true, '찾아서 0건인데 찾기 칸이 감춰짐');
  await context.close();
});

test('찾기 파일: 카드 칸만(본문 · 글 안 사진 목록 · 틀 자료 · 상태 없음) · robots.txt 가 /post-find/ 를 막음', async () => {
  const allowed = new Set(['id', 'type', 'center_id', 'category', 'title', 'summary', 'cover_url', 'pinned', 'published_at', 'template', 'event_id', 'newsletter_month', 'cover_plain', 'face', 'table', 'ev']);
  /** 안내 글 없는 일정 카드만 주소(href)를 더 가진다(src/lib/event-cards.ts) */
  const bare = (r) => r.template === 'event_notice' && r.published_at === null;
  for (const list of ['hub-notice', 'hub-admission', 'songdo-notice', 'songdo-story']) {
    const rows = await (await fetch(`${BASE}/post-find/${list}.json`)).json();
    assert.ok(rows.length > 0, list);
    for (const r of rows) {
      const extra = Object.keys(r).filter((k) => !allowed.has(k) && !(k === 'href' && bare(r)));
      assert.deepEqual(extra, [], `${list} ${r.id} 에 카드 밖 칸`);
    }
  }
  const robots = await readFile(path.join(ROOT, 'public', 'robots.txt'), 'utf8');
  assert.match(robots, /^Disallow: \/post-find\/$/m);
});

/** 카드 사진 위 글자 시험 자료: 최근 공지 3건이 긴 제목 간담회 · 띄어쓰기 없는 영문 설명회 · 소식지가 되게 한다 */
const OVER_TITLES = {
  231: '[샘플] 우리 아이 중학교 수학 첫걸음, 초등 고학년부터 차근차근 준비하는 방법과 가정에서 함께 나누는 수학 대화 이야기',
  232: 'Mathematics&ScienceOpenHouse2099InternationalSongdoCampus',
  233: '수학대화',
  221: '[샘플] 우리 센터 소식지',
};
const OVER_DATA = {
  ...FAKE_TABLES,
  posts: FAKE_TABLES.posts.map((p) => (OVER_TITLES[p.id] ? { ...p, title: OVER_TITLES[p.id], pinned: true, published_at: `2026-11-20T0${[233, 221, 232, 231].indexOf(p.id)}:00:00.000Z` } : { ...p, pinned: false })),
  events: FAKE_TABLES.events.map((e) => (e.id === EV_CLOSED ? { ...e, target: '초1~초3, 초5~중1 학부모 및 학생 누구나 오실 수 있습니다' } : e)),
};

test('공지 카드 사진 위 글자: 종류 · 주제 · 대상과 날짜, 소식지 · 그 밖은 주제만, 사진 가운데 · 사진 폭에 견준 크기 — 센터 첫 화면 · 목록, 320 · 360 · 1280 에서 넘침 없음', async () => {
  for (const [width, path_] of [[360, '/songdo/'], [320, '/songdo/'], [1280, '/songdo/'], [360, '/songdo/notices/'], [1280, '/songdo/notices/']]) {
    const label = `${path_} ${width}`;
    const { page, errors, context } = await open(path_, width, { data: OVER_DATA });
    await page.addStyleTag({ content: '* { content-visibility: visible !important; }' });
    const list = page.locator(path_ === '/songdo/' ? '#notice [data-list]' : 'main [data-list]').first();
    await list.scrollIntoViewIfNeeded();
    await list.locator('.pcard', { hasText: 'Mathematics' }).first().waitFor();
    await page.evaluate(() => document.fonts.ready);
    const cards = await list.locator('.pcard').evaluateAll((els) =>
      els.map((li) => {
        // 넘친 글자는 화면에 맞게 줄여 두고 원래 글은 data-full 에 있다(card-over-fit.ts)
        const full = (e) => e.dataset.full ?? [...e.childNodes].map((n) => (n.nodeType === 3 ? n.data : full(n))).join('');
        const t = (s) => { const e = li.querySelector(`[data-slot="${s}"]`); return e && !e.hidden ? full(e).replace(/\u00a0/g, ' ').replace(/\u2060/g, '').trim() : null; };
        const over = li.querySelector('.pcard__over');
        const out = { title: t('title'), label: t('category'), kind: t('over-kind'), big: t('over-title'), who: t('over-who'), day: t('over-day'), alt: [...li.querySelectorAll('.pcard__media img')].map((i) => i.alt).join('') };
        if (!over) return out;
        const box = over.getBoundingClientRect();
        const r = (s) => li.querySelector(s).getBoundingClientRect();
        const [k, big, line, day] = [r('.pcard__over-kind'), r('.pcard__over-title'), r('.pcard__over-line'), r('.pcard__over-day')];
        return { ...out, size: getComputedStyle(li.querySelector('.pcard__over-title')).fontSize, veil: ['::before', '::after'].map((s) => getComputedStyle(li.querySelector('.pcard__over-text'), s).content).join(), rims: ['title', 'line'].map((s) => { const cs = getComputedStyle(li.querySelector(`.pcard__over-${s}`)); return [cs.textShadow, Math.round(parseFloat(cs.webkitTextStrokeWidth) * 100) / 100, cs.webkitTextStrokeColor, cs.paintOrder.split(' ')[0]]; }), lines: Math.round(big.height / parseFloat(getComputedStyle(li.querySelector('.pcard__over-title')).lineHeight)), apart: big.top - k.bottom, W: box.width, small: parseFloat(getComputedStyle(li.querySelector('.pcard__over-line')).fontSize), off: (() => { const m = r('.pcard__over-text'); return [(m.left + m.right - box.left - box.right) / 2, (m.top + m.bottom - box.top - box.bottom) / 2]; })(), align: getComputedStyle(li.querySelector('.pcard__over-title')).textAlign, inside: big.right <= box.right && Math.max(big.bottom, line.bottom) <= box.bottom && day.right <= box.right && k.top >= box.top };
      }),
    );
    const by = (title) => cards.find((c) => c.title === title);
    const long = by(OVER_TITLES[231]);
    assert.deepEqual([long.kind, long.big, long.who, long.day], ['간담회', OVER_TITLES[231], '[가짜] 중1~중2 학부모', '2099년 5월 15일(금)'], label);
    const eng = by(OVER_TITLES[232]);
    assert.deepEqual([eng.kind, eng.big, eng.day], ['설명회', OVER_TITLES[232], '2099년 6월 5일(금)'], label);
    const nl = by(OVER_TITLES[221]);
    assert.deepEqual([nl.kind, nl.big, nl.who, nl.day], ['소식지', OVER_TITLES[221], null, null], label);
    for (const c of cards.filter((x) => x.kind)) {
      // 원장님 확정 2026-12-25: 주제 = 사진 폭의 8.75%(휴대폰 28px · PC 34px, 24 ~ 38px), 작은 줄 = 5%, 휴대폰 · PC 모두 사진 한가운데
      assert.ok(Math.abs(parseFloat(c.size) - Math.min(38, Math.max(24, c.W * 0.0875))) < 0.6, `${label} ${c.title}: 주제 ${c.size}, 사진 폭 ${c.W}`);
      assert.ok(Math.abs(c.small - Math.min(22, Math.max(12.5, c.W * 0.05))) < 0.6, `${label} ${c.title}: 작은 줄 ${c.small}px, 사진 폭 ${c.W}`);
      assert.equal(c.align, 'center', `${label} ${c.title}: 가운데 맞춤이 아님`);
      // 좁은 넘김 카드(320)는 알약과 닿지 않게 조금 내려갈 수 있다
      assert.ok(Math.abs(c.off[0]) <= 1 && c.off[1] >= -1 && c.off[1] <= (c.W < 240 ? 8 : 1), `${label} ${c.title}: 사진 가운데에서 ${c.off}px`);
      assert.equal(c.veil, 'none,none', `${label} ${c.title}: 시안에 없는 덮개를 글자 뒤에 더 얹음`);
      // 원장님 결정 2026-12-31: 그림자 없이 남색(--c-ink) 선만, 흰 획을 파먹지 않게 선을 먼저 그린다
      const size = parseFloat(c.size);
      const w = c.W / 100;
      const rim = [Math.max(size * 0.08, Math.min(size * 0.115, Math.max(2.5, 4.97 - 1.04 * w, Math.min(1.77 + 0.303 * w, 5.47 - 0.94 * w)))), Math.max(c.small * 0.14, Math.min(3.03, c.small * 0.236))];
      for (const [k, want] of rim.entries()) {
        assert.ok(Math.abs(c.rims[k][1] - want) < 0.03, `${label} ${c.title}: 글자 둘레 선 굵기 ${c.rims[k][1]}px, 정한 값 ${want.toFixed(2)}px`);
        assert.deepEqual([c.rims[k][0], ...c.rims[k].slice(2)], ['none', 'rgb(14, 34, 64)', 'stroke'], `${label} ${c.title}: 글자 둘레 [그림자, 선 색, 먼저 그리는 것]`);
      }
      assert.ok(c.inside, `${label} ${c.title}: 사진 칸 밖으로 넘침`);
      assert.ok(c.lines <= 2 && c.apart >= 6, `${label} ${c.title}: ${c.lines}줄, 종류 표시와 ${c.apart}px`);
      assert.equal(c.alt, '', `${label}: 사진 alt 가 바뀜`);
    }
    if (path_ !== '/songdo/') {
      assert.equal(by(OVER_TITLES[233]).kind, '행사');
      const others = cards.filter((c) => ['개강반', '일반 공지'].includes(c.label));
      assert.ok(others.length > 2 && others.every((c) => c.kind === c.label && c.big === c.title && c.who === null && c.day === null), `${label}: 개강반 · 일반 공지 카드의 사진 위 주제`);
    }
    assert.ok((await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)) <= 0, `${label}: 가로 넘침`);
    if (width !== 320) await axe(page, label);
    assert.deepEqual(errors, [], label);
    await list.screenshot({ path: path.join(SHOTS, `over-${path_ === '/songdo/' ? 'center' : 'list'}-${width}.png`) });
    await context.close();
  }
});

/** 사진을 바꿔 가며 재는 시험용: 간담회 글이 올린 대표 이미지를 쓴다 — 화면이 흰 사진인지 재는 카드(작은 판 srcset 없음, card-over-white.ts) */
const OVER_PHOTO_DATA = { ...OVER_DATA, posts: OVER_DATA.posts.map((p) => (p.id === 231 ? { ...p, cover_url: 'https://photos.fake.test/none.png' } : p)) };

/** 글자 바로 둘레(1px)의 실제 바탕과 흰 글자의 대비 — 둘레 선까지 넣고 잰다(남색 기울기 시험 navy-contrast 는 사진 위 글자를 뺀다). 가장 밝은 1% 자리 */
async function overContrast(media, slot) {
  const page = media.page();
  const take = async (css) => {
    const style = await page.addStyleTag({ content: css });
    const { data, info } = await sharp(await media.screenshot()).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    await style.evaluate((e) => e.remove());
    return { data, info };
  };
  const only = `.pcard__over [data-slot]:not([data-slot="${slot}"], [data-slot="${slot}"] *, :has([data-slot="${slot}"])){visibility:hidden!important}`;
  const glyph = await take(`${only}.pcard__media img{visibility:hidden!important}.pcard__media{background:#000!important}.pcard__over{background:none!important}.pcard__over *{-webkit-text-stroke:0!important}`);
  const back = await take(`${only}.pcard__over *{color:transparent!important}`);
  const { width: W, height: H } = glyph.info;
  // 글자 칸 안만 본다(카드 둥근 모서리의 흰 바탕을 글자로 세지 않게)
  const [x0, y0, x1, y1] = await media.evaluate((el, name) => {
    const m = el.getBoundingClientRect();
    const b = el.querySelector(`[data-slot="${name}"]`).getBoundingClientRect();
    return [b.left - m.left, b.top - m.top, b.right - m.left, b.bottom - m.top].map(Math.round);
  }, slot);
  const ink = (x, y) => x >= x0 && y >= y0 && x < x1 && y < y1 && glyph.data[(y * W + x) * 3] > 110;
  const lin = (v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4);
  const found = [];
  for (let y = Math.max(0, y0); y < Math.min(H, y1); y += 1) {
    for (let x = Math.max(0, x0); x < Math.min(W, x1); x += 1) {
      if (ink(x, y) || ![-1, 0, 1].some((dy) => [-1, 0, 1].some((dx) => ink(x + dx, y + dy)))) continue;
      const [r, g, b] = back.data.subarray((y * W + x) * 3);
      found.push(1.05 / (0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b) + 0.05));
    }
  }
  assert.ok(found.length > 100, `${slot}: 글자를 찾지 못함(시험 고장)`);
  return found.sort((a, b) => a - b)[Math.floor(found.length / 100)];
}

/**
 * 대비 기준(WCAG 1.4.3): 작은 줄 4.5, 제목은 큰 글자(24px 이상 굵은 글자)라 3.0 — 2026-12-31 에 제목만 4.5 에서 바꿨다. 원장님이 그림자를 없애고
 * 가는 선을 고르셔서, 보통 사진의 덮개를 그대로 두면 밝은 물건에 걸린 제목이 4.5 에 못 미친다(docs/03 "카드 사진 위 글자"). 새하얀 사진은 둘 다 4.5 그대로.
 */
const NEED = { title: 3, line: 4.5 };
test('공지 카드 사진 위 글자: 기본 사진에서 제목 3:1 · 작은 줄 4.5:1(글자 둘레 실제 픽셀, 선까지) — PC 387 · 휴대폰 370 · 348 · 318 · 278 · 좁은 카드 240 · 216, 제목 1줄 · 2줄', async () => {
  const { photos } = JSON.parse(await readFile(path.join(ROOT, 'src/data/visuals.json'), 'utf8')).postDefaults;
  const names = Object.values(photos).flat();
  assert.ok(names.length >= 6);
  const bad = [];
  await Promise.all([387, 370, 348, 318, 278, 240, 216].map(async (width) => {
    const { page, context } = await open('/songdo/notices/', 1280, { data: OVER_PHOTO_DATA });
    await settle(page);
    const card = page.locator('main [data-list] > .pcard', { hasText: OVER_TITLES[231] }).first();
    await card.evaluate((li) => { li.id = 'probe'; });
    const probe = page.locator('#probe');
    // 제목이 한 줄이면 작은 줄이 더 위에 놓이고, 날짜 문구의 길이에 따라서도 밝은 물건에 걸리는 자리가 달라진다(PR 447 채점: 두 줄만 재서 한 줄의 미달을 놓쳤다)
    for (const [lines, title] of [[1, '수학 간담회'], [2, OVER_TITLES[231]]]) for (const [n, words] of [['[가짜] 중1~중2 학부모', '2099년 5월 15일(금)'], ['초5~중1 학부모', '2027년 1월 27일(수)']].entries()) {
      await reword(probe, title, words);
      await dress(probe, { src: await plain(255, 255, 255), width });
      await probe.locator('.pcard__media img[data-white]').waitFor({ timeout: 15000 });
      const got = await probe.locator('.pcard__over-title').evaluate((e) => Math.round(e.getBoundingClientRect().height / parseFloat(getComputedStyle(e).lineHeight)));
      assert.equal(got, lines, `${width}: 제목 줄 수(시험 고장)`);
      for (const name of names) {
        await dress(probe, { src: `/img/${name}-900.webp`, width });
        const { size, weight, white } = await probe.evaluate((li) => {
          const cs = getComputedStyle(li.querySelector('.pcard__over-title'));
          return { size: parseFloat(cs.fontSize), weight: Number(cs.fontWeight), white: li.querySelector('.pcard__media img').hasAttribute('data-white') };
        });
        assert.ok(size >= 24 && weight >= 700, `${width} ${name}: 제목이 큰 글자가 아님(${size}px · ${weight}) — 3:1 을 쓸 수 없다`);
        assert.ok(!white, `${width} ${name}: 보통 사진인데 진한 덮개(data-white)가 걸림`);
        // 제목은 날짜 문구와 상관없어 한 번만 잰다
        for (const part of n ? ['line'] : ['title', 'line']) {
          const v = await overContrast(probe.locator('.pcard__media'), `over-${part}`);
          if (process.env.SHOW_CONTRAST) console.log('V', part, `${width}/${lines}줄/문구${n + 1}`, 0, name, v.toFixed(2));
          if (v < NEED[part]) bad.push(`${width} 제목 ${lines}줄 "${words[1]}" ${name} ${part} ${v.toFixed(2)}`);
        }
      }
    }
    await context.close();
  }));
  assert.deepEqual(bad.sort(), [], '기준에 못 미치는 사진');
});

/** 카드 하나의 대표 사진 · 폭 · 제목을 바꾼다(사진은 작은 판 없이 그대로). 흰 사진 판정(card-over-white.ts, 그림이 뜰 때)이 끝날 때까지 기다린다 */
async function dress(card, { src, width = 0, title = '' }) {
  await card.evaluate(async (li, o) => {
    if (o.width) li.style.width = `${o.width}px`;
    const big = li.querySelector('.pcard__over-title');
    if (o.title) {
      delete big.dataset.full;
      big.textContent = o.title;
    }
    const media = li.querySelector('.pcard__media');
    for (const p of media.querySelectorAll('picture')) p.replaceWith(p.querySelector('img'));
    const img = media.querySelector('img');
    img.hidden = false;
    img.removeAttribute('srcset');
    img.loading = 'eager';
    img.dataset.slot = 'cover';
    const loaded = new Promise((r) => img.addEventListener('load', r, { once: true }));
    img.src = o.src;
    await loaded;
    await img.decode();
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  }, { src, width, title });
}
/** 카드의 제목과 작은 줄(대상 · 날짜)을 바꾼다. 말줄임은 폭이 바뀔 때 다시 재므로(card-over-fit.ts) 넓혀 두고 바꾼 뒤 dress 로 폭을 정한다 */
async function reword(card, title, [who, day]) {
  await card.evaluate(async (li, o) => {
    li.style.width = '600px';
    for (const [name, text] of [['title', o.title], ['grades', ''], ['note', o.who], ['day', o.day]]) {
      const el = li.querySelector(`[data-slot="over-${name}"]`);
      delete el.dataset.full;
      el.textContent = text;
    }
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  }, { title, who, day });
}
/** 흰 사진을 재는 조각(card-over-white.ts)은 필요할 때 따로 받는다 — 흰 사진에 표시가 붙는 것을 먼저 봐, 조각이 오기 전에 재서 "안 걸림"으로 잘못 통과하지 않게 한다 */
async function whiteReady(card) {
  await dress(card, { src: await plain(255, 255, 255) });
  await card.locator('.pcard__media img[data-white]').waitFor({ timeout: 15000 });
}
const plain = async (r, g, b) => `data:image/png;base64,${(await sharp({ create: { width: 90, height: 60, channels: 3, background: { r, g, b } } }).png().toBuffer()).toString('base64')}`;

test('공지 카드 사진 위 글자: 흰 포스터가 대표 사진이면 덮개를 진하게 해 큰 글자 · 작은 줄 모두 4.5:1 — 보통 사진의 덮개는 확정한 12% → 55% 그대로, 어두운 사진은 앞과 같은 모양이다', async () => {
  const { page, context } = await open('/songdo/notices/', 1280, { data: OVER_PHOTO_DATA });
  await settle(page);
  const card = page.locator('main [data-list] > .pcard', { hasText: OVER_TITLES[231] }).first();
  const media = card.locator('.pcard__media');
  // 덮개: 확정 시안 값(남색 12% → 70% 자리부터 55%)과 같은 그림인가
  const veil = (...v) => card.locator('.pcard__over').evaluate((el, [from, to, at]) => {
    const probe = document.createElement('i');
    probe.style.background = `linear-gradient(180deg, color-mix(in srgb, var(--c-navy-from) ${from}%, transparent) 0%, color-mix(in srgb, var(--c-navy-from) ${to}%, transparent) ${at}%)`;
    el.append(probe);
    const same = getComputedStyle(el).backgroundImage === getComputedStyle(probe).backgroundImage;
    probe.remove();
    return same;
  }, v);
  assert.ok(await veil(12, 55, 70), '보통 사진의 덮개 짙기');
  const white = await plain(255, 255, 255);
  await whiteReady(card);
  // 흰 바탕에 색 띠와 글자 줄이 있는 포스터 흉내
  const poster = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="900" height="600"><rect width="900" height="600" fill="#fff"/><rect width="900" height="90" fill="#f5c518"/><path d="M80 180h740M80 260h600M80 340h680M80 420h520M80 500h700" stroke="#222" stroke-width="22"/></svg>')}`;
  for (const [kind, src] of [['흰 사진', white], ['흰 바탕 포스터', poster]]) for (const width of [240, 318, 387]) {
    for (const title of ['수학 간담회', OVER_TITLES[231]]) {
      await dress(card, { src, width, title });
      assert.ok(await veil(20, 70, 30), `${kind} ${width}px: 흰 사진의 덮개 짙기`);
      const label = `${kind} ${width}px "${title.slice(0, 8)}"`;
      const [big, line] = [await overContrast(media, 'over-title'), await overContrast(media, 'over-line')];
      if (process.env.SHOW_CONTRAST) console.log(label, big.toFixed(2), line.toFixed(2));
      assert.ok(big >= 4.5, `${label}: 큰 글자 ${big.toFixed(2)} < 4.5`);
      assert.ok(line >= 4.5, `${label}: 작은 줄 ${line.toFixed(2)} < 4.5`);
    }
  }
  await dress(card, { src: await plain(20, 24, 34) });
  assert.ok(await veil(12, 55, 70), '흰 사진에서 어두운 사진으로 바꾸면 덮개도 되돌아온다');
  const shot = async (css) => {
    const style = await page.addStyleTag({ content: css });
    const { data } = await sharp(await media.screenshot()).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    await style.evaluate((e) => e.remove());
    return data;
  };
  // 원장님이 고르신 그림자(시안 2026-12-25, 0 2px 8px)만 있을 때와 견준다: 밝기(0~255)가 8 넘게 달라진 점의 넓이와 가장 큰 차이
  const ink = (n) => `color-mix(in srgb, var(--c-ink) ${n}%, transparent)`;
  const before = `.pcard .pcard__over-title,.pcard .pcard__over-line{-webkit-text-stroke:0!important;text-shadow:0 2px 8px ${ink(55)}!important}`;
  const [now, old] = [await shot('i{}'), await shot(before)];
  let most = 0;
  let wide = 0;
  for (let i = 0; i < now.length; i += 3) {
    const d = Math.abs(0.2126 * (now[i] - old[i]) + 0.7152 * (now[i + 1] - old[i + 1]) + 0.0722 * (now[i + 2] - old[i + 2]));
    most = Math.max(most, d);
    if (d > 8) wide += 1;
  }
  const share = (wide * 300) / now.length;
  if (process.env.SHOW_CONTRAST) console.log('어두운 사진 앞뒤 차이', most.toFixed(1), `${share.toFixed(2)}%`);
  // 한계 17 · 4.5%: 글자가 21 → 34px 로 커지고 견주는 그림자가 옅어져(PR 349 때 16 · 1%) 다시 잰 값 16.3 · 3.7% 에 맞춤
  assert.ok(most <= 17 && share <= 4.5, `어두운 사진에서 모양이 달라짐: 밝기 차이 ${most.toFixed(1)} · 넓이 ${share.toFixed(2)}%`);
  await context.close();
});

test('빌드 뒤 올라온 흰 대표 이미지(다른 출처): 화면에서 재어 진한 덮개 — 읽기를 허락하지 않는 출처 · 제목을 얹지 않는 글은 그대로, 오류 없음', async () => {
  const body = await sharp({ create: { width: 900, height: 600, channels: 3, background: '#ffffff' } }).png().toBuffer();
  const host = 'https://photos.fake.test';
  const cover = { 231: `${host}/open.png`, 232: `${host}/closed.png`, 221: `${host}/open.png?plain` };
  const data = { ...OVER_DATA, posts: OVER_DATA.posts.map((p) => (cover[p.id] ? { ...p, cover_url: cover[p.id], ...(p.id === 221 ? { template_data: { ...p.template_data, cover_plain: true } } : {}) } : p)) };
  const { page, context, errors } = await open('about:blank', 1280, { data });
  // Playwright 는 허락 머리글이 없으면 스스로 넣어 준다 — 닫힌 출처는 다른 곳만 허락하는 것으로 흉내 낸다
  await context.route(`${host}/**`, (route) => route.fulfill({ status: 200, contentType: 'image/png', headers: { 'access-control-allow-origin': route.request().url().includes('/open.png') ? '*' : 'https://nowhere.fake.test' }, body }));
  await page.goto(`${BASE}/songdo/notices/`);
  await settle(page);
  const card = (id) => page.locator('main [data-list] > .pcard', { hasText: OVER_TITLES[id] }).first();
  const veil = async (id) => {
    await card(id).scrollIntoViewIfNeeded();
    await card(id).locator('img[data-slot="cover"]').evaluate((img) => img.decode());
    return card(id).locator('.pcard__over').evaluate((el) => getComputedStyle(el).backgroundImage);
  };
  const usual = await veil(232);
  await card(231).locator('img[data-white]').waitFor();
  assert.notEqual(await veil(231), usual, '흰 사진인데 보통 덮개');
  assert.equal(await card(232).locator('img[data-white]').count(), 0, '읽지 못한 사진');
  assert.match(usual, /gradient/);
  assert.equal(await veil(221), 'none', '제목을 얹지 않는 글에는 덮개가 없다');
  assert.deepEqual(errors, []);
  await context.close();
});

test('공지 카드 사진 위 글자가 넘칠 때: "…"까지 다 보이고 줄마다 가운데, 대상 뒤에 빈틈 없이 날짜 — 폭을 바꾸면 다시 맞춘다', async () => {
  for (const width of [360, 1280]) {
    const { page, context } = await open('/songdo/notices/', width, { data: OVER_DATA });
    await settle(page);
    const card = page.locator('main [data-list] > .pcard', { hasText: OVER_TITLES[231] }).first();
    const seen = () =>
      card.evaluate((li) => {
        const big = li.querySelector('.pcard__over-title');
        const box = li.querySelector('.pcard__over').getBoundingClientRect();
        const lines = [];
        [...big.textContent].forEach((ch, i) => {
          const r = document.createRange();
          r.setStart(big.firstChild, i);
          r.setEnd(big.firstChild, i + 1);
          const b = r.getBoundingClientRect();
          if (!b.width) return;
          if (!lines.length || b.top - lines.at(-1).top > 8) lines.push({ top: b.top, left: b.left, right: b.right });
          else if (ch.trim()) lines.at(-1).right = b.right;
        });
        const who = document.createRange();
        who.selectNodeContents(li.querySelector('.pcard__over-who'));
        const whoText = li.querySelector('.pcard__over-who');
        return {
          text: big.textContent,
          off: lines.map((l) => (l.left + l.right) / 2 - (box.left + box.right) / 2),
          edge: Math.min(...lines.map((l) => box.right - l.right)),
          who: whoText.textContent,
          gap: li.querySelector('.pcard__over-day').getBoundingClientRect().left - who.getBoundingClientRect().right,
          whoCut: whoText.scrollWidth > whoText.clientWidth,
        };
      });
    const check = (got, label) => {
      assert.match(got.text, /[^\s,·]…$/, `${label}: 줄인 제목의 끝`);
      assert.ok(OVER_TITLES[231].startsWith(got.text.slice(0, -1)), `${label}: ${got.text}`);
      assert.equal(got.off.length, 2, `${label}: 두 줄`);
      assert.ok(got.off.every((d) => Math.abs(d) <= 2) && got.edge >= 10, `${label}: 줄 가운데에서 ${got.off}px · 오른쪽 여백 ${got.edge}px`);
      assert.ok(!got.whoCut && Math.abs(got.gap) <= 1, `${label}: 대상 "${got.who}" 뒤 틈 ${got.gap}px`);
    };
    const first = await seen();
    check(first, `${width}`);
    await card.evaluate((li) => { li.style.width = '300px'; });
    await page.waitForFunction((old) => [...document.querySelectorAll('main .pcard__over-title')].some((e) => e.dataset.full && e.closest('.pcard').style.width && e.textContent !== old), first.text);
    check(await seen(), `${width} → 300`);
    await context.close();
  }
});

test('사진 위 제목의 드문 글자 때문에 굵은 글꼴 조각을 더 받지 않는다 — 통합 메인 · 센터 첫 화면 · 공지 목록 · 입시정보 목록', async () => {
  for (const path_ of ['/', '/songdo/', '/songdo/notices/', '/admission/']) {
    const got = [];
    for (const hide of [false, true]) {
      const { page, context } = await open('about:blank', 360, { data: FAKE_TABLES });
      const packs = new Set();
      page.on('request', (r) => { const m = /Pretendard-Bold\.(\w+)\.woff2/.exec(r.url()); if (m) packs.add(m[1]); });
      if (hide) await page.addInitScript(() => document.addEventListener('readystatechange', () => { const s = document.createElement('style'); s.textContent = '.pcard__over{display:none!important}'; document.documentElement.append(s); }, { once: true }));
      await page.goto(`${BASE}${path_}`);
      await page.evaluate(async () => {
        for (let y = 0; y < document.documentElement.scrollHeight; y += 350) { scrollTo(0, y); await new Promise((r) => setTimeout(r, 40)); }
      });
      await idle(page, LISTS_SETTLED);
      assert.ok((await page.locator('.pcard__over-title').count()) > 0, path_);
      got.push([...packs].sort());
      await context.close();
    }
    assert.deepEqual(got[0].filter((p) => !got[1].includes(p)), [], `${path_}: 사진 위 제목 때문에 더 받은 조각`);
  }
});

test('공지 카드 사진 위 글자의 줄바꿈: 확정 시안(간담회 · 소식지)과 같고, 끝의 한 글자 낱말만 둘째 줄에 떨어지지 않는다 — 360 · 1280', async () => {
  const titles = { 231: '[샘플] 재원생 학부모 간담회', 221: '2027년 1월 소식지', 233: '[샘플] 초등 사고력 수학 새 반' };
  const data = { ...FAKE_TABLES, posts: FAKE_TABLES.posts.map((p) => (titles[p.id] ? { ...p, title: titles[p.id], pinned: true } : p)) };
  for (const width of [360, 1280]) {
    const { page, context } = await open('/songdo/notices/', width, { data });
    const got = {};
    for (const t of Object.values(titles)) {
      const big = page.locator('main .pcard', { has: page.locator('.pcard__title', { hasText: t }) }).first().locator('.pcard__over-title');
      await big.waitFor();
      await page.evaluate(() => document.fonts.ready);
      got[t] = await big.evaluate((el) => {
        const lines = [];
        let top = null;
        [...el.textContent].forEach((ch, i) => {
          const r = document.createRange();
          r.setStart(el.firstChild, i);
          r.setEnd(el.firstChild, i + 1);
          const b = r.getBoundingClientRect();
          if (b.width && (top === null || b.top - top > 8)) { lines.push(''); top = b.top; }
          lines[lines.length - 1] += ch;
        });
        return lines.map((l) => l.replace(/\u00a0/g, ' ').trim());
      });
    }
    assert.deepEqual(got, { [titles[231]]: ['[샘플] 재원생 학부모', '간담회'], [titles[221]]: ['2027년 1월 소식지'], [titles[233]]: ['[샘플] 초등 사고력 수학', '새 반'] }, `${width}`);
    await context.close();
  }
});

test('입시정보 카드도 사진 위에 분류 · 주제만 얹고(표 미리보기 카드는 빼고), 센터 이야기 카드에는 얹지 않는다 — 통합 메인 · 목록, 빌드 카드 · 새로 채운 카드', async () => {
  const renamed = { ...FAKE_TABLES, posts: FAKE_TABLES.posts.map((p) => (p.type === 'admission' ? { ...p, title: `${p.title} 새로` } : p)) };
  for (const [path_, scope, data] of [['/', '#admission', FAKE_TABLES], ['/', '#admission', renamed], ['/admission/', 'main', FAKE_TABLES], ['/admission/', 'main', renamed]]) {
    const { page, context } = await open(path_, 360, { data });
    const list = page.locator(`${scope} [data-list]`).first();
    await list.scrollIntoViewIfNeeded();
    if (data === renamed) await list.locator('.pcard__title', { hasText: '새로' }).first().waitFor();
    const cards = await list.locator('.pcard').evaluateAll((els) => els.map((li) => {
      const t = (s) => li.querySelector(`[data-slot="${s}"]`)?.textContent.trim() ?? null;
      const table = li.querySelector('[data-slot="table"]');
      return { table: Boolean(table && !table.hidden), over: Boolean(li.querySelector('.pcard__over')), kind: t('over-kind'), big: t('over-title'), title: t('title'), label: t('category'), line: li.querySelector('.pcard__over-line')?.hidden, plain: Boolean(li.querySelector('.pcard__over[data-plain]')), place: li.querySelector('.pcard__over') && getComputedStyle(li.querySelector('.pcard__over')).position };
    }));
    assert.ok(cards.some((c) => !c.table), `${path_}: 사진 카드가 없음(헛시험)`);
    for (const c of cards) {
      if (c.table) assert.equal(c.over, false, `${path_} ${c.title}: 표 위에 글자를 얹음`);
      else if (c.plain) assert.deepEqual([c.title.startsWith('[가짜] 입시정보 사진 있음'), c.big, c.kind, c.place], [true, null, c.label, 'absolute'], `${path_} ${c.title}: 얹지 않기를 켠 글`);
      else assert.deepEqual([c.big, c.kind, c.line, c.place], [c.title, c.label, true, 'absolute'], `${path_} ${c.title}`);
    }
    await context.close();
  }
  const { page, context } = await open('/songdo/stories/', 360, { data: FAKE_TABLES });
  await idle(page, LISTS_SETTLED);
  assert.ok((await page.locator('main .pcard').count()) > 0);
  assert.equal(await page.locator('main .pcard .pcard__over').count(), 0, '센터 이야기 카드');
  await context.close();
});

test('공지 카드 사진 위 글자: 최신 조회가 빌드 때와 같으면 카드를 다시 그리지 않는다', async () => {
  const { page, context } = await open('about:blank', 360, { data: FAKE_TABLES });
  await context.addInitScript(() => addEventListener('DOMContentLoaded', () => { for (const li of document.querySelectorAll('.pcard')) li.__built = true; }));
  await page.goto(`${BASE}/songdo/notices/`);
  await idle(page, LISTS_SETTLED);
  const kept = await page.locator('main [data-list] > .pcard:has(.pcard__over)').evaluateAll((els) => els.map((li) => Boolean(li.__built)));
  assert.ok(kept.length >= 5 && kept.every(Boolean), `다시 그린 카드가 있음: ${kept}`);
  await context.close();
});

/** 카드 하나의 사진 위 모양. veil: 남색 덮개(배경 그림)가 있나 */
const overOf = (card) => card.evaluate((li) => {
  const t = (s) => li.querySelector(`[data-slot="${s}"]`)?.textContent.trim() ?? null;
  const over = li.querySelector('.pcard__over');
  const kind = li.querySelector('.pcard__over-kind');
  const k = kind?.getBoundingClientRect();
  return {
    veil: over ? getComputedStyle(over).backgroundImage !== 'none' : null, text: Boolean(li.querySelector('.pcard__over-text')), big: t('over-title'),
    kind: kind && kind.getClientRects().length ? kind.textContent.trim() : null, title: t('title'), day: t('date'),
    html: over?.outerHTML ?? '', at: k ? [Math.round(k.left - li.getBoundingClientRect().left), Math.round(k.top - li.getBoundingClientRect().top)] : null,
  };
});

test('사진 위에 제목 얹지 않기를 켠 글: 주제 · 작은 줄 · 덮개가 빠지고 종류 표시와 사진 아래 글은 그대로, 다른 카드는 그대로 — 센터 첫 화면 · 목록 · 찾기 · 입시정보, 360 · 1280', async () => {
  const on = (ids) => ({ ...OVER_DATA, posts: OVER_DATA.posts.map((p) => (ids.includes(p.id) ? { ...p, template_data: { ...(p.template_data ?? {}), cover_plain: true } } : p)) });
  for (const width of [360, 1280]) {
    for (const path_ of ['/songdo/', '/songdo/notices/']) {
      const seen = {};
      for (const [name, data] of [['off', OVER_DATA], ['on', on([231, 221])]]) {
        const { page, errors, context } = await open(path_, width, { data });
        await page.addStyleTag({ content: '* { content-visibility: visible !important; }' });
        const list = page.locator(path_ === '/songdo/' ? '#notice [data-list]' : 'main [data-list]').first();
        await list.scrollIntoViewIfNeeded();
        await list.locator('.pcard', { hasText: 'Mathematics' }).first().waitFor();
        await settle(page);
        await page.evaluate(() => document.fonts.ready);
        seen[name] = {};
        for (const id of [231, 232, 221]) seen[name][id] = await overOf(list.locator('.pcard', { has: page.locator('.pcard__title', { hasText: OVER_TITLES[id] }) }).first());
        assert.deepEqual(errors, []);
        assert.ok((await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)) <= 0, `${path_} ${width}: 가로 넘침`);
        if (name === 'on') await axe(page, `${path_} ${width} ${name}`);
        await list.screenshot({ path: path.join(SHOTS, `plain-${path_ === '/songdo/' ? 'center' : 'list'}-${name}-${width}.png`) });
        await context.close();
      }
      for (const id of [231, 221]) {
        const [off, plain] = [seen.off[id], seen.on[id]];
        const label = `${path_} ${width} ${id}`;
        assert.deepEqual([off.veil, off.text, off.big === null], [true, true, false], `${label}: 끈 카드`);
        assert.deepEqual([plain.veil, plain.text, plain.big], [false, false, null], `${label}: 켠 카드에 주제 글자나 덮개가 남음`);
        assert.deepEqual([plain.kind, plain.at, plain.title, plain.day], [off.kind, off.at, off.title, off.day], `${label}: 종류 표시 · 사진 아래 글이 달라짐`);
      }
      assert.equal(seen.on[232].html, seen.off[232].html, `${path_} ${width}: 켜지 않은 카드가 달라짐`);
    }
  }
  // 찾기로 나온 카드(찾기 파일의 줄)
  const { page, context } = await open('/admission/', 360, { data: FAKE_TABLES });
  // 앞의 화면들이 오래 걸려 시험 쪽 연결이 끊겨 있을 수 있다 — 브라우저 안에서 받는다
  const text = (p) => page.evaluate(async (u) => (await fetch(u)).text(), p);
  const [rows, html] = [JSON.parse(await text('/post-find/hub-admission.json')), await text('/admission/')];
  assert.equal(rows.find((r) => r.id === 316).cover_plain, true, '찾기 파일에 켠 표시가 없음');
  await settle(page);
  await search(page, '사진 있음');
  const found = await overOf(page.locator('main [data-list] > li', { hasText: '입시정보 사진 있음' }).first());
  assert.deepEqual([found.veil, found.text, found.kind], [false, false, '일반'], '찾기 카드');
  await context.close();
  // 빌드한 HTML(자바스크립트 없이)
  const li = html.split('<li').find((s) => s.includes('입시정보 사진 있음') && s.includes('pcard__over'));
  assert.ok(li, '시험 전제: 빌드한 입시정보 목록에 316 카드');
  assert.ok(li.includes('data-plain') && !li.includes('pcard__over-title'), '빌드한 카드에 사진 위 제목이 남음');
});
