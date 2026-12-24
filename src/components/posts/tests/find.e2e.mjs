/**
 * 방문자 글 목록 찾기 시험(운영 점검 1차 Item 166 가-9) — 실제 DB 에 닿지 않는다.
 * 가짜 글 빌드(scripts/build-fake.mjs)의 목록 · 찾기 파일(/post-find/*.json)을 쓰고, 브라우저 조회는 verify/fake-data.mjs 가짜 글로 답한다.
 *
 * - 화면에 없는 예전 글(목록 21번째 뒤)도 찾는다 · 주소 ?q= (뒤로 가기 · 앞으로 · 공유 주소) · 종류 · 분류 칩과 함께 · 0건 안내 · 건수 role=status
 * - 찾을 때 DB 요청 없음, 찾기 코드 · 파일은 찾을 때만 받음 · 빌드 뒤 새 글도 찾음 · 파일을 못 받으면 화면 카드에서만 + 알림 한 줄
 * - 찾기 파일: 카드 칸만(본문 · 글 안 사진 목록 · 틀 자료 · 상태 없음), robots.txt Disallow /post-find/
 *
 * 준비: node scripts/build-fake.mjs
 * 실행: node --test --test-concurrency=1 src/components/posts/tests/find.e2e.mjs
 * 캡처: reports/find-fake/*.png (SHOTS_DIR 로 바꿈)
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { AxeBuilder } from '@axe-core/playwright';
import { idle, stallSafe, LISTS_SETTLED } from '../../../../scripts/lib/stall-safe.mjs';
import { respond, wantsObject } from '../../../../verify/fake-postgrest.mjs';
import { FAKE_FILES, FAKE_TABLES, LATE_POSTS } from '../../../../verify/fake-data.mjs';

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
});

after(async () => {
  await browser?.close();
  server?.kill();
});

async function open(pathname, width = 360, { findFile = true, extra = [] } = {}) {
  const data = extra.length ? { ...DATA, posts: [...DATA.posts, ...extra] } : DATA;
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
  await page.goto(BASE + pathname);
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
  await axe(page, '빈 목록');
  await page.screenshot({ path: path.join(SHOTS, 'find-empty-list-360.png') });
  await context.close();

  // 빌드 뒤 배곧 이야기가 새로 발행되면(최신 조회) 찾기 칸이 보인다
  const late = { ...LATE_POSTS[0], id: 109, center_id: 'baegot', title: '[가짜] 배곧 빌드 뒤 이야기' };
  const b = await open('/baegot/stories/', 360, { extra: [late] });
  await settle(b.page);
  await b.page.locator('[data-list] > li').first().waitFor();
  assert.equal(await b.page.locator('[data-find-form]').isVisible(), true, '글이 생겼는데 찾기 칸이 감춰짐');
  await b.context.close();

  // 주소에 찾는 말이 있으면(공유 주소) 빈 목록이어도 칸이 보인다 — 찾는 말을 고치거나 지울 수 있게
  const c = await open('/baegot/stories/?q=수학');
  await c.page.locator('[data-found-text]', { hasText: "'수학' 찾은 글 0건" }).waitFor();
  assert.equal(await c.page.locator('[data-find-form]').isVisible(), true);
  await c.context.close();
});

test('글 목록: 분류 칩으로 걸러 0건 · 찾아서 0건이면 찾기 칸은 그대로 보인다', async () => {
  const { page, context } = await open('/cheongna/stories/');
  await settle(page);
  assert.ok((await page.locator('[data-list] > li').count()) > 0, '시험 전제: 청라 이야기에 글이 있음');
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
  const allowed = new Set(['id', 'type', 'center_id', 'category', 'title', 'summary', 'cover_url', 'pinned', 'published_at', 'template', 'event_id', 'face', 'table', 'ev']);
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
