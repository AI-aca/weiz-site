/**
 * 센터에서 들어온 입시정보 화면 "← {센터}로 돌아가기" 줄 · 예약 단추 센터 잇기 시험(원장님 결정 2026-12-18) — 실제 DB 에 닿지 않는다.
 * 규칙: src/components/hub/from-center.ts · FromCenterBack.astro.
 *
 * 준비: node scripts/build-fake.mjs
 * 실행: node --test --test-concurrency=1 src/components/hub/tests/from-center.e2e.mjs
 * 캡처: reports/from-center/*.png (SHOTS_DIR 로 바꿈)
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
import { EV_HUB, EV_OPEN, FAKE_TABLES } from '../../../../verify/fake-data.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
const PORT = Number(process.env.FROM_CENTER_PORT ?? 4397);
const BASE = `http://127.0.0.1:${PORT}`;
const SHOTS = process.env.SHOTS_DIR ?? path.join(ROOT, 'reports', 'from-center');
/** 가짜 빌드의 정적 입시정보 글(verify/fake-data.mjs id 302 · 분류 과학고) */
const POST = '/admission/302/';
const CATEGORY = '과학고';
/** 빌드 뒤 발행된 입시정보(정적 페이지 없음 — 대체 주소 /admission/view/ 가 브라우저에서 그린다) */
const LATE = 399;
const DATA = { ...FAKE_TABLES, posts: [...FAKE_TABLES.posts, { ...FAKE_TABLES.posts.find((p) => p.id === 302), id: LATE, title: '[가짜] 빌드 뒤 입시정보' }] };

let server;
let browser;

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
  const html = await (await fetch(`${BASE}${POST}`)).text();
  assert.ok(html.includes('[가짜]'), '가짜 입시정보 정적 글이 없습니다. node scripts/build-fake.mjs 로 먼저 빌드하세요.');
  browser = await chromium.launch();
});

after(async () => {
  await browser?.close();
  server?.kill();
});

/**
 * noReferrer: 앞 화면 주소를 보내지 않는 브라우저(카카오톡 · 네이버 앱 안 브라우저 흉내 — 문서마다 Referrer-Policy: no-referrer).
 * tels: 줄 자료의 센터 전화 걸기 주소(가짜 빌드는 센터 전화가 비어 있어 시험에서 넣는다).
 */
async function newPage(width = 360, { noReferrer = false, tels = null } = {}) {
  const context = await browser.newContext({
    viewport: { width, height: width < 1024 ? 800 : 900 },
    isMobile: width < 1024,
    hasTouch: width < 1024,
    locale: 'ko-KR',
  });
  await context.route('**/rest/v1/**', async (route) => {
    const req = route.request();
    let rows;
    try {
      rows = respond(req.url(), DATA);
    } catch (e) {
      if (e.status) return route.fulfill({ status: e.status, json: e.body });
      throw e;
    }
    if (wantsObject(req.headers().accept)) {
      return rows.length ? route.fulfill({ json: rows[0] }) : route.fulfill({ status: 406, json: { code: 'PGRST116' } });
    }
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(rows) });
  });
  await context.route('**/fake/**', (route) => route.fulfill({ status: 404, body: '' }));
  if (noReferrer || tels) {
    await context.route(
      (url) => url.origin === BASE,
      async (route) => {
        if (route.request().resourceType() !== 'document') return route.fallback();
        const res = await route.fetch();
        let body = await res.text();
        if (tels) body = body.replace('data-tels="{}"', `data-tels="${JSON.stringify(tels).replace(/"/g, '&quot;')}"`);
        // 몸을 바꿨으므로 길이 · 압축 머리는 뺀다
        const headers = { ...res.headers(), ...(noReferrer ? { 'referrer-policy': 'no-referrer' } : {}) };
        delete headers['content-length'];
        delete headers['content-encoding'];
        return route.fulfill({ response: res, body, headers });
      },
    );
  }
  // 늦게 나타나 아래를 미는지(layout-shift) — 움직인 요소를 모은다
  await context.addInitScript(() => {
    window.__shiftNodes = [];
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) if (!e.hadRecentInput) window.__shiftNodes.push(...e.sources.map((x) => x.node));
    }).observe({ type: 'layout-shift', buffered: true });
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  return { page, context, errors };
}

const line = (page) => page.locator('main [data-from-center]');
const lineLink = (page) => page.locator('main [data-from-center] a');

/** 줄이 보이고 그 센터 메인으로 간다 */
async function expectLine(page, label, center = 'songdo', name = '송도센터') {
  // 늦게 나타나는 것은 여기서 기다려 주고 아래 CLS 검사(shifted)가 잡는다
  await line(page).waitFor({ state: 'visible', timeout: 3000 }).catch(() => undefined);
  assert.equal(await line(page).isVisible(), true, `${label}: 돌아가기 줄이 보여야 함`);
  assert.equal((await lineLink(page).innerText()).replace(/\s+/g, ' ').trim(), `← ${name}로 돌아가기`, `${label}: 줄 글자`);
  assert.equal(await lineLink(page).getAttribute('href'), `/${center}/`, `${label}: 줄 링크`);
}

async function expectNoLine(page, label) {
  assert.equal(await line(page).count(), 1, `${label}: 줄 자리(숨김)는 있어야 함 — 선택자가 바뀌었으면 시험을 고친다`);
  assert.equal(await line(page).isVisible(), false, `${label}: 돌아가기 줄이 없어야 함`);
}

/** 이 화면의 예약 링크(머리 · 하단 바 · 글 안)가 모두 그 센터 예약으로 간다 */
async function expectReserveCenter(page, label, center) {
  const hrefs = await page.locator('a[href^="/reserve/"]').evaluateAll((els) => els.map((a) => a.getAttribute('href')));
  assert.ok(hrefs.length >= 2, `${label}: 예약 링크(머리 · 하단 바)를 찾지 못함`);
  for (const href of hrefs) {
    const got = new URL(href, 'http://x').searchParams.get('center');
    assert.equal(got, center, `${label}: 예약 링크 ${href} 의 센터`);
  }
}

const settled = (page) => page.waitForFunction(() => !document.querySelector('[data-list][aria-busy]'));
/**
 * 줄 때문에 밀린 본문 덩어리(줄 · 제목 머리 · 목록 · 글)가 있으면 그 이름. 1280 에서 글자 조각이 늦게 와 표 칸 · 머리 메뉴가
 * 0.0001 정도 움직이는 것은 줄과 상관없이 원래 있다(직접 들어온 화면에도 같음) — 그것은 세지 않는다.
 */
const shifted = (page) =>
  page.evaluate(() =>
    window.__shiftNodes
      .filter((n) => n instanceof Element && n.matches('main, main > *, [data-from-center], .page-head, [data-post-list], [data-post-article], .post__head'))
      .map((n) => n.className || n.nodeName),
  );

async function shot(page, file) {
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => undefined))));
  await page.screenshot({ path: path.join(SHOTS, file) });
}

test('센터 칩 띠 입시정보 → 목록: 머리 바로 아래 돌아가기 줄 · 예약 단추가 그 센터 · CLS 0 · 44px · 분류 바꾸기 · 새로고침 (360 · 1280)', async () => {
  for (const width of [360, 1280]) {
    const { page, context, errors } = await newPage(width);
    await page.goto(`${BASE}/songdo/`);
    await page.locator('[data-center-chips] a[href="/admission/"]').click();
    await page.waitForURL(`${BASE}/admission/`);
    await expectLine(page, `${width} 목록`);
    await expectReserveCenter(page, `${width} 목록`, 'songdo');
    // 본문 맨 위(머리 바로 아래, 제목 위)
    const order = await page.evaluate(() => {
      const main = document.querySelector('main');
      const box = main.querySelector('[data-from-center]');
      return { first: main.firstElementChild === box, beforeTitle: Boolean(box.compareDocumentPosition(main.querySelector('h1')) & Node.DOCUMENT_POSITION_FOLLOWING) };
    });
    assert.deepEqual(order, { first: true, beforeTitle: true }, '줄은 본문 맨 위 · 제목 위');
    const box = await lineLink(page).boundingBox();
    assert.ok(box && box.height >= 44, `누르는 높이 ${box?.height}`);
    await settled(page);
    // 최신 조회로 다시 그린 카드의 예약 링크(설명회 안내 글 [참석 예약])도
    await expectReserveCenter(page, `${width} 목록 최신 조회 뒤`, 'songdo');
    assert.deepEqual(await shifted(page), [], '줄이 늦게 나타나 아래를 밀었다(CLS)');
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, '가로 스크롤');
    // canonical 은 PUBLIC_SITE_URL 이 있을 때만 생긴다(가짜 빌드엔 없을 수 있음)
    const canonical = await page.locator('link[rel="canonical"]').evaluateAll((els) => els.map((l) => l.getAttribute('href')));
    for (const href of canonical) assert.equal(new URL(href).pathname + new URL(href).search, '/admission/', 'canonical 에 센터 값이 붙지 않음');
    assert.equal(new URL(page.url()).search, '', '주소에 센터 값이 붙지 않음');
    const axe = await new AxeBuilder({ page }).include('main [data-from-center]').analyze();
    assert.deepEqual(axe.violations.map((v) => v.id), [], 'axe');
    await shot(page, `list-from-center-${width}.png`);

    // 분류를 바꾼 뒤
    await page.locator(`[data-post-list] a[data-category="${CATEGORY}"]`).click();
    await page.waitForURL((u) => u.searchParams.get('category') === CATEGORY);
    await expectLine(page, `${width} 분류`);
    await expectReserveCenter(page, `${width} 분류`, 'songdo');

    // 새로고침
    await page.reload();
    await expectLine(page, `${width} 분류 새로고침`);
    assert.deepEqual(errors, []);
    await context.close();
  }
});

test('목록 → 바로 보기 창: 창이 그대로 열리고(주소 ? 없음) 창 안 예약은 그 센터로 · 창 주소 새로고침 = 글 화면에 줄 · 글 → 목록 · 뒤로 · 앞으로 (360 · 1280)', async () => {
  for (const width of [360, 1280]) {
    const { page, context, errors } = await newPage(width);
    await page.goto(`${BASE}/songdo/`);
    await page.locator('[data-center-chips] a[href="/admission/"]').click();
    await page.waitForURL(`${BASE}/admission/`);
    await settled(page);
    await page.locator(`[data-post-list] a[data-slot="link"][href="${POST}"]`).first().click();
    await page.waitForFunction(() => document.querySelector('dialog.pmodal')?.open && document.querySelector('dialog.pmodal [data-post-article]'));
    assert.equal(new URL(page.url()).pathname + new URL(page.url()).search, POST, '창 주소는 글 주소 그대로(센터 값 없음)');
    await shot(page, `modal-from-center-${width}.png`);
    // 창 안의 예약(글 안 진단 테스트 예약)
    const inModal = page.locator('dialog.pmodal a[href^="/reserve/"]').first();
    assert.equal(await inModal.count(), 1, '창 안 예약 링크');
    await inModal.click();
    await page.waitForFunction(() => document.querySelector('dialog.pmodal .pmr'));
    assert.match(await page.locator('dialog.pmodal .pmr__lead').textContent(), /송도센터로 예약됩니다/, '창 안 예약이 그 센터로');
    assert.equal(await page.locator('dialog.pmodal [name="center_id"]').inputValue(), 'songdo');
    assert.equal(new URL(page.url()).searchParams.get('center'), 'songdo', '창 안 예약 주소');
    await shot(page, `modal-reserve-${width}.png`);
    await page.goBack();
    await page.waitForFunction((p) => location.pathname === p && document.querySelector('dialog.pmodal')?.open, POST);

    // 창 주소에서 새로고침 = 온전한 글 화면
    await page.reload();
    await page.waitForFunction(() => !document.querySelector('dialog.pmodal')?.open);
    await expectLine(page, `${width} 글 화면`);
    await expectReserveCenter(page, `${width} 글 화면`, 'songdo');
    assert.deepEqual(await shifted(page), [], '글 화면: 줄이 늦게 나타나 아래를 밀었다(CLS)');
    await shot(page, `post-from-center-${width}.png`);

    // 글 → 목록
    await page.locator('main .post__back a').click();
    await page.waitForURL(`${BASE}/admission/`);
    await expectLine(page, `${width} 글 → 목록`);
    // 뒤로 · 앞으로
    await page.goBack();
    await page.waitForURL(`${BASE}${POST}`);
    await expectLine(page, `${width} 뒤로`);
    await page.goForward();
    await page.waitForURL(`${BASE}/admission/`);
    await expectLine(page, `${width} 앞으로`);
    // 줄을 누르면 그 센터 메인
    await lineLink(page).click();
    await page.waitForURL(`${BASE}/songdo/`);
    assert.deepEqual(errors, []);
    await context.close();
  }
});

test('대체 주소 /admission/view/ · 다른 센터(청라)에서 들어옴 · 예약 화면에 센터가 골라짐 (360 · 1280)', async () => {
  for (const width of [360, 1280]) {
    const { page, context, errors } = await newPage(width);
    await page.goto(`${BASE}/cheongna/`);
    await page.locator('[data-center-chips] a[href="/admission/"]').click();
    await page.waitForURL(`${BASE}/admission/`);
    await expectLine(page, `${width} 청라 목록`, 'cheongna', '청라센터');
    // 목록 안에서 대체 주소로(링크로 이동한 것과 같은 앞 화면)
    await page.goto(`${BASE}/admission/view/?no=${LATE}`, { referer: `${BASE}/admission/` });
    assert.equal(new URL(page.url()).pathname, '/admission/view/', '대체 주소에 머묾(정적 글이 없는 글)');
    await page.waitForFunction(() => !document.querySelector('[data-post-article][aria-busy]'));
    await expectLine(page, `${width} 대체 주소`, 'cheongna', '청라센터');
    // 대체 주소는 글을 브라우저에서 그린다 — 나중에 그린 글 안 예약도 그 센터로
    const late = page.locator('main [data-post-article] a[href^="/reserve/"]:visible').first();
    await late.click();
    // 글 화면 안 예약은 같은 화면 위 창으로 열린다(주소만 바뀜)
    await page.waitForURL((u) => u.pathname === '/reserve/', { waitUntil: 'commit' });
    assert.equal(new URL(page.url()).searchParams.get('center'), 'cheongna', '대체 주소 글 안 예약');
    await page.goBack();
    await page.waitForURL((u) => u.pathname === '/admission/view/', { waitUntil: 'commit' });
    await page.waitForFunction(() => !document.querySelector('dialog.pmodal')?.open);
    // 머리(1280) · 하단 바(360)의 예약 → 예약 화면, 센터가 골라져 있다
    const cta = width < 1024 ? page.locator('[data-bottom-bar] a[href^="/reserve/"]') : page.locator('.site-header__cta');
    await cta.click();
    await page.waitForURL((u) => u.pathname === '/reserve/');
    assert.equal(new URL(page.url()).searchParams.get('center'), 'cheongna');
    await page.waitForFunction(() => document.querySelector('[data-booking-root] [name="center_id"]')?.value === 'cheongna');
    await shot(page, `reserve-from-center-${width}.png`);
    assert.deepEqual(errors, []);
    await context.close();
  }
});

test('일정 목록 · 일정 상세(통합 점검 2 6-2): 센터에서 들어오면 입시정보와 같은 돌아가기 줄 · 목록 → 상세로 이어짐 · 머리줄 · 하단 바 · 예약 단추는 그대로 · 주소 직접 입력 · 통합에서 오면 줄 없음 (360 · 1280)', async () => {
  const look = (page) =>
    page.locator('main [data-from-center] a').evaluate((a) => {
      const s = getComputedStyle(a);
      return { font: `${s.fontSize}/${s.fontWeight}`, color: s.color, h: Math.round(a.getBoundingClientRect().height) };
    });
  for (const width of [360, 1280]) {
    // 입시정보의 줄 모양(같은 부품)
    const ref = await newPage(width);
    await ref.page.goto(`${BASE}/songdo/`);
    await ref.page.locator('[data-center-chips] a[href="/admission/"]').click();
    await ref.page.waitForURL(`${BASE}/admission/`);
    await expectLine(ref.page, `${width} 입시정보`);
    const admissionLook = await look(ref.page);
    await ref.context.close();

    const { page, context, errors } = await newPage(width);
    await page.goto(`${BASE}/songdo/`);
    await page.locator('#notice a[data-events-link]').first().click();
    await page.waitForURL(`${BASE}/events/?center=songdo`);
    await expectLine(page, `${width} 일정 목록`);
    assert.deepEqual(await look(page), admissionLook, `${width}: 일정 목록 줄 모양이 입시정보 줄과 다름`);
    const order = await page.evaluate(() => {
      const main = document.querySelector('main');
      return main.firstElementChild === main.querySelector('[data-from-center]');
    });
    assert.equal(order, true, '줄은 본문 맨 위');
    // 머리줄은 통합 그대로, 하단 바 · 예약 단추는 바꾸지 않는다(일정 쪽은 줄만)
    assert.equal(await page.locator('.site-header').count(), 1);
    assert.equal(await page.locator('.site-header__cta').getAttribute('href'), '/reserve/');
    if (width < 1024) assert.equal((await page.locator('[data-bottom-bar] .bottom-bar__item').first().innerText()).trim(), '센터 전화');
    await page.locator('[data-event-list][data-loaded="1"]').waitFor({ timeout: 15_000 }).catch(() => undefined);
    assert.deepEqual(await shifted(page), [], '줄이 늦게 나타나 아래를 밀었다(CLS)');
    await shot(page, `events-from-center-${width}.png`);

    // 목록 → 상세(같은 탭): 센터 일정 · 통합 일정 모두 줄이 이어진다
    for (const id of [EV_OPEN, EV_HUB]) {
      await page.goto(`${BASE}/events/${id}/`, { referer: `${BASE}/events/?center=songdo` });
      await expectLine(page, `${width} 상세 ${id.slice(-3)}`);
      assert.deepEqual(await look(page), admissionLook, `${width}: 상세 줄 모양`);
      assert.deepEqual(await shifted(page), [], '상세: 줄이 늦게 나타나 아래를 밀었다(CLS)');
    }
    await shot(page, `event-detail-from-center-${width}.png`);
    assert.deepEqual(errors, []);
    await context.close();

    // 센터 화면에서 바로 상세로
    const direct = await newPage(width);
    await direct.page.goto(`${BASE}/events/${EV_OPEN}/`, { referer: `${BASE}/songdo/notices/231/` });
    await expectLine(direct.page, `${width} 센터 글 → 상세`);
    // 주소 직접 입력(센터 값이 붙어 있어도) · 통합에서 들어옴은 줄 없음
    await direct.page.goto(`${BASE}/events/?center=songdo`);
    await expectNoLine(direct.page, `${width} 일정 목록 직접 입력`);
    await direct.page.goto(`${BASE}/events/${EV_OPEN}/`, { referer: `${BASE}/` });
    await expectNoLine(direct.page, `${width} 통합 메인 → 상세`);
    await direct.page.goto(`${BASE}/events/`, { referer: `${BASE}/admission/` });
    await expectNoLine(direct.page, `${width} 입시정보 → 일정 목록`);
    await direct.context.close();
  }
});

test('일정 쪽 줄은 그 센터로 고른 목록에서만 이어짐(PR #279 채점 권고 1): 머리 메뉴로 연 전체 일정 · 다른 센터 칩 · 그 목록에서 연 상세는 줄 없음 (360 · 1280)', async () => {
  for (const width of [360, 1280]) {
    const fromSongdo = async () => {
      const p = await newPage(width);
      await p.page.goto(`${BASE}/songdo/`);
      await p.page.locator('#notice a[data-events-link]').first().click();
      await p.page.waitForURL(`${BASE}/events/?center=songdo`);
      await expectLine(p.page, `${width} 센터 → 일정 목록`);
      return p;
    };
    // 머리 메뉴 [설명회·간담회·행사 일정] → 전체 목록(1280 은 실제 누름, 360 은 메뉴 펼침 대신 같은 앞 화면 주소로 연다)
    const a = await fromSongdo();
    if (width >= 1024) {
      await a.page.locator('.site-header__desk a[href="/events/"]').click();
      await a.page.waitForURL(`${BASE}/events/`);
    } else {
      await a.page.goto(`${BASE}/events/`, { referer: `${BASE}/events/?center=songdo` });
    }
    await expectNoLine(a.page, `${width} 머리 메뉴 → 전체 일정`);
    // 그 전체 목록에서 연 상세도 줄 없음
    await a.page.goto(`${BASE}/events/${EV_OPEN}/`, { referer: `${BASE}/events/` });
    await expectNoLine(a.page, `${width} 전체 일정 → 상세`);
    assert.deepEqual(a.errors, []);
    await a.context.close();
    // 다른 센터 칩 → 그 센터 목록 · 그 목록에서 연 상세는 줄 없음(줄이 처음 센터를 가리키지 않게)
    const b = await fromSongdo();
    await b.page.locator('[data-center-filter="cheongna"]').click();
    await b.page.waitForURL(`${BASE}/events/?center=cheongna`);
    await expectNoLine(b.page, `${width} 다른 센터 칩`);
    await b.page.goto(`${BASE}/events/${EV_HUB}/`, { referer: `${BASE}/events/?center=cheongna` });
    await expectNoLine(b.page, `${width} 다른 센터 목록 → 상세`);
    await b.context.close();
    // 전체 목록에서 연 상세(같은 탭에서 바로): 센터 목록을 거쳤어도 줄 없음
    const c = await fromSongdo();
    await c.page.goto(`${BASE}/events/${EV_OPEN}/`, { referer: `${BASE}/events/` });
    await expectNoLine(c.page, `${width} 센터 목록 뒤 전체 목록 주소 → 상세`);
    await c.context.close();
  }
});

test('줄이 없는 길: 주소 직접 입력 · 검색 · 통합 홈페이지를 거쳐 다시 · 다른 통합 화면 · 없는 센터 · 이상한 값 — 예약 단추도 그대로 (360 · 1280)', async () => {
  for (const width of [360, 1280]) {
    const { page, context, errors } = await newPage(width);
    // 주소 직접 입력
    await page.goto(`${BASE}/admission/`);
    await expectNoLine(page, `${width} 직접 입력`);
    for (const href of await page.locator('a[href^="/reserve/"]').evaluateAll((els) => els.map((a) => a.getAttribute('href')))) {
      assert.doesNotMatch(href, /center=/, `${width} 직접 입력: 예약 링크 ${href}`);
    }
    await settled(page);
    await shot(page, `list-plain-${width}.png`);
    // 검색(다른 사이트에서)
    await page.goto(`${BASE}/admission/`, { referer: 'https://search.example/songdo/' });
    await expectNoLine(page, `${width} 검색`);

    // 센터에서 들어온 뒤 통합 홈페이지를 거쳐 다시
    await page.goto(`${BASE}/songdo/`);
    await page.locator('[data-center-chips] a[href="/admission/"]').click();
    await page.waitForURL(`${BASE}/admission/`);
    await expectLine(page, `${width} 센터에서`);
    await page.locator('.site-header__logo').click();
    await page.waitForURL(`${BASE}/`);
    if (width < 1024) {
      await page.locator('.site-header__toggle').click();
      await page.locator('#site-menu a[href="/admission/"]').click();
    } else {
      await page.locator('.site-header__desk a[href="/admission/"]').click();
    }
    await page.waitForURL(`${BASE}/admission/`);
    await expectNoLine(page, `${width} 통합 홈페이지 거쳐`);
    // 그 뒤 목록 안에서 글로 가도 앞선 센터가 남아 있지 않다
    await page.goto(`${BASE}${POST}`, { referer: `${BASE}/admission/` });
    await expectNoLine(page, `${width} 통합 홈페이지 거쳐 글`);

    // 센터에서 들어온 뒤 주소 직접 입력(같은 탭)
    await page.goto(`${BASE}/songdo/`);
    await page.locator('[data-center-chips] a[href="/admission/"]').click();
    await page.waitForURL(`${BASE}/admission/`);
    await page.goto(`${BASE}${POST}`);
    await expectNoLine(page, `${width} 같은 탭 직접 입력`);

    // 다른 통합 화면 · 없는 센터 · 이상한 값
    const known = JSON.parse(await line(page).getAttribute('data-centers'));
    for (const ref of ['/results/', '/busan/', '/songdo%3Cb%3E/', '/__proto__/', '/hasOwnProperty/', '/SONGDO/']) {
      await page.goto(`${BASE}/admission/`, { referer: `${BASE}${ref}` });
      await expectNoLine(page, `${width} 앞 화면 ${ref}`);
    }
    // 감춘 센터는 줄 자료에 없다(산본 — 폴백 · 운영에서 감춤. 가짜 빌드는 FAKE_HIDDEN_CENTERS 로 감춤)
    if (!('sanbon' in known)) {
      await page.goto(`${BASE}/admission/`, { referer: `${BASE}/sanbon/` });
      await expectNoLine(page, `${width} 감춘 산본`);
    }
    // 기억 값이 이상해도(다른 스크립트가 넣음) 무시
    await page.evaluate(() => sessionStorage.setItem('weiz-from-center', 'busan'));
    await page.goto(`${BASE}${POST}`, { referer: `${BASE}/admission/` });
    await expectNoLine(page, `${width} 이상한 기억 값`);
    // 통합 공지사항(같은 틀)에는 줄이 없다
    await page.goto(`${BASE}/notices/`, { referer: `${BASE}/songdo/` });
    assert.equal(await line(page).count(), 0, '통합 공지사항에는 줄이 없음');
    assert.deepEqual(errors, []);
    await context.close();
  }
});

test('빌드 HTML: 줄은 처음에 숨김 · 공개 센터만 · canonical · sitemap 에 센터 값 없음', async () => {
  const html = await (await fetch(`${BASE}/admission/`)).text();
  const tag = html.match(/<div[^>]*data-from-center[^>]*>/)?.[0] ?? '';
  assert.match(tag, /\shidden(\s|>|=)/, '줄은 처음에 숨김(자바스크립트가 없으면 줄 없음)');
  const centers = JSON.parse(tag.match(/data-centers="([^"]*)"/)[1].replace(/&quot;/g, '"'));
  assert.ok(Object.keys(centers).length >= 4, '공개 센터 목록');
  for (const [id, label] of Object.entries(centers)) {
    assert.match(id, /^[a-z]+$/);
    assert.match(label, /센터로$/);
  }
  assert.doesNotMatch(html, /rel="canonical" href="[^"]*[?&](center|from)=/);
  const sitemap = await fetch(`${BASE}/sitemap-0.xml`);
  if (sitemap.ok) assert.doesNotMatch(await sitemap.text(), /admission[^<]*[?&](center|from)=/);
});

test('하단 바 [센터 전화]: 센터에서 들어오면 그 센터로 바로 거는 [전화](센터 페이지 하단 바와 같음) · 번호 없는 센터 · 그냥 들어오면 센터 목록 그대로 (360)', async () => {
  const TEL = 'tel:0320000000';
  const { page, context, errors } = await newPage(360, { tels: { songdo: TEL } });
  await page.goto(`${BASE}/songdo/`);
  await page.locator('[data-center-chips] a[href="/admission/"]').click();
  await page.waitForURL(`${BASE}/admission/`);
  const call = page.locator('[data-bottom-bar] a[data-from-center-call]');
  await call.waitFor({ state: 'visible', timeout: 3000 });
  assert.equal(await call.getAttribute('href'), TEL, '하단 바 전화가 그 센터 번호로');
  assert.equal((await call.innerText()).trim(), '전화', '센터 페이지 하단 바와 같은 글자');
  assert.equal(await page.locator('[data-bottom-bar] button[data-sheet-open]').count(), 0, '센터 목록 단추가 남음');
  const box = await call.boundingBox();
  assert.ok(box && box.height >= 44, `전화 칸 높이 ${box?.height}`);
  // 같은 바의 [예약하기]와 같은 칸 모양(높이)
  const reserve = await page.locator('[data-bottom-bar] a[href^="/reserve/"]').boundingBox();
  assert.equal(Math.round(box.height), Math.round(reserve.height), '전화 · 예약하기 칸 높이');
  // 글 화면(새로 고침으로 온전한 글)에서도
  await page.goto(`${BASE}${POST}`, { referer: `${BASE}/admission/` });
  assert.equal(await page.locator('[data-bottom-bar] a[data-from-center-call]').getAttribute('href'), TEL);
  // 번호가 없는 센터(청라)는 센터 목록 그대로
  await page.goto(`${BASE}/admission/`, { referer: `${BASE}/cheongna/` });
  await expectLine(page, '청라', 'cheongna', '청라센터');
  assert.equal(await page.locator('[data-bottom-bar] button[data-sheet-open="bottom-sheet-call"]').count(), 1, '번호 없는 센터는 목록 단추');
  assert.equal(await page.locator('[data-bottom-bar] a[data-from-center-call]').count(), 0);
  // 그냥 들어오면 목록 단추 그대로
  await page.goto(`${BASE}/admission/`);
  assert.equal(await page.locator('[data-bottom-bar] button[data-sheet-open="bottom-sheet-call"]').count(), 1, '그냥 들어오면 목록 단추');
  assert.deepEqual(errors, []);
  await context.close();
});

test('앞 화면 주소를 보내지 않는 브라우저(앱 안 브라우저): 칩 누름 기록으로 줄 · 예약 · 분류 · 글 → 목록 · 새로 고침이 이어지고, 주소 직접 입력 · 통합 홈 · 만료 기록은 없음 (360 · 1280)', async () => {
  for (const width of [360, 1280]) {
    const { page, context, errors } = await newPage(width, { noReferrer: true });
    await page.goto(`${BASE}/songdo/`);
    await page.locator('[data-center-chips] a[href="/admission/"]').click();
    await page.waitForURL(`${BASE}/admission/`);
    assert.equal(await page.evaluate(() => document.referrer), '', '시험 전제: 앞 화면 주소가 비어 있음');
    await expectLine(page, `${width} 칩(주소 없음)`);
    await expectReserveCenter(page, `${width} 칩(주소 없음)`, 'songdo');
    assert.equal(await page.evaluate(() => sessionStorage.getItem('weiz-from-center-hint')), null, '누름 기록은 한 번 읽고 지움');
    // 분류 바꾸기
    await page.locator(`[data-post-list] a[data-category="${CATEGORY}"]`).click();
    await page.waitForURL((u) => u.searchParams.get('category') === CATEGORY);
    await expectLine(page, `${width} 분류(주소 없음)`);
    // 새로 고침
    await page.reload();
    await expectLine(page, `${width} 새로 고침(주소 없음)`);
    // 창 → 창 주소 새로 고침 = 글 화면 → 목록으로
    await settled(page);
    await page.locator(`[data-post-list] a[data-slot="link"][href="${POST}"]`).first().click();
    await page.waitForFunction(() => document.querySelector('dialog.pmodal')?.open);
    await page.reload();
    await expectLine(page, `${width} 글 화면(주소 없음)`);
    await page.locator('main .post__back a').click();
    await page.waitForURL(`${BASE}/admission/`);
    await expectLine(page, `${width} 글 → 목록(주소 없음)`);
    // 뒤로
    await page.goBack();
    await page.waitForURL(`${BASE}${POST}`);
    await expectLine(page, `${width} 뒤로(주소 없음)`);
    // 주소 직접 입력
    await page.goto(`${BASE}/admission/`);
    await expectNoLine(page, `${width} 직접 입력(주소 없음)`);
    // 칩 → 통합 홈 → 메뉴 입시정보
    await page.goto(`${BASE}/songdo/`);
    await page.locator('[data-center-chips] a[href="/admission/"]').click();
    await page.waitForURL(`${BASE}/admission/`);
    await expectLine(page, `${width} 칩 다시(주소 없음)`);
    await page.locator('.site-header__logo').click();
    await page.waitForURL(`${BASE}/`);
    if (width < 1024) {
      await page.locator('.site-header__toggle').click();
      await page.locator('#site-menu a[href="/admission/"]').click();
    } else {
      await page.locator('.site-header__desk a[href="/admission/"]').click();
    }
    await page.waitForURL(`${BASE}/admission/`);
    await expectNoLine(page, `${width} 통합 홈 거쳐(주소 없음)`);
    // 만료된 누름 기록 · 이상한 센터 기록은 무시
    await page.evaluate(() => sessionStorage.setItem('weiz-from-center-hint', JSON.stringify({ id: 'songdo', until: Date.now() - 1 })));
    await page.goto(`${BASE}/admission/`);
    await expectNoLine(page, `${width} 만료 기록`);
    await page.evaluate(() => sessionStorage.setItem('weiz-from-center-hint', JSON.stringify({ id: 'busan', until: Date.now() + 30000 })));
    await page.goto(`${BASE}/admission/`);
    await expectNoLine(page, `${width} 없는 센터 기록`);
    assert.deepEqual(errors, []);
    await context.close();
  }
});

test('앞 화면 주소 없음(앱 안 브라우저): 센터의 일정 목록 · 합격 실적 링크를 누르면 그 화면에도 돌아가기 줄 · 다른 센터 칩으로 바꾸면 · 주소 직접 입력은 없음 (360 · 1280, 1223b L7)', async () => {
  for (const width of [360, 1280]) {
    const { page, context, errors } = await newPage(width, { noReferrer: true });
    await page.goto(`${BASE}/songdo/`);
    await page.locator('#notice a[data-events-link]').first().click();
    await page.waitForURL(`${BASE}/events/?center=songdo`);
    assert.equal(await page.evaluate(() => document.referrer), '', '시험 전제: 앞 화면 주소가 비어 있음');
    await expectLine(page, `${width} 센터 → 일정 목록(주소 없음)`);
    assert.equal(await page.evaluate(() => sessionStorage.getItem('weiz-from-center-hint')), null, '누름 기록은 한 번 읽고 지움');
    await page.locator('[data-center-filter="cheongna"]').click();
    await page.waitForURL(`${BASE}/events/?center=cheongna`);
    await expectNoLine(page, `${width} 다른 센터 칩(주소 없음)`);
    await page.goto(`${BASE}/songdo/`);
    await page.locator('a.board__more[href="/results/?center=songdo"]').click();
    await page.waitForURL(`${BASE}/results/?center=songdo`);
    await expectLine(page, `${width} 센터 → 합격 실적(주소 없음)`);
    await page.reload();
    await expectLine(page, `${width} 합격 실적 새로 고침(주소 없음)`);
    await page.goto(`${BASE}/events/?center=songdo`);
    await expectNoLine(page, `${width} 일정 목록 직접 입력(주소 없음)`);
    assert.deepEqual(errors, []);
    await context.close();
  }
});

test('앞 화면 주소 없음: 바로 보기 창으로 열었다 닫은 누름은 누름 기록을 남기지 않는다 — 통합 홈을 거쳐 오면 앞 센터가 되살아나지 않음 (PR #247 증분 재채점)', async () => {
  const { page, context, errors } = await newPage(1280, { noReferrer: true });
  await page.goto(`${BASE}/songdo/`);
  await page.locator('[data-center-chips] a[href="/admission/"]').click();
  await page.waitForURL(`${BASE}/admission/`);
  await expectLine(page, '칩(주소 없음)');
  await settled(page);
  await page.locator(`[data-post-list] a[data-slot="link"][href="${POST}"]`).first().click();
  await page.waitForFunction(() => document.querySelector('dialog.pmodal')?.open);
  assert.equal(await page.evaluate(() => sessionStorage.getItem('weiz-from-center-hint')), null, '창으로 열린 누름(이동 없음)이 누름 기록을 남김');
  await page.goBack();
  await page.waitForFunction(() => !document.querySelector('dialog.pmodal')?.open);
  await page.locator('.site-header__logo').click();
  await page.waitForURL(`${BASE}/`);
  await page.locator('.site-header__desk a[href="/admission/"]').click();
  await page.waitForURL(`${BASE}/admission/`);
  await expectNoLine(page, '창 열고 닫은 뒤 통합 홈 거쳐(주소 없음)');
  assert.deepEqual(errors, []);
  await context.close();
});

test('합격 실적(방문자 점검 1220 나-3): 센터의 실적 전체 보기 → /results/?center=그 센터 에 일정 목록과 같은 돌아가기 줄 · 같은 모양 · CLS 0 · 다른 센터 칩 · 전체 · 통합 메뉴 · 주소 직접 입력은 줄 없음 · 입시정보 쪽은 그대로 (360 · 1280)', async () => {
  const look = (page) =>
    page.locator('main [data-from-center] a').evaluate((a) => {
      const s = getComputedStyle(a);
      return { font: `${s.fontSize}/${s.fontWeight}`, color: s.color, h: Math.round(a.getBoundingClientRect().height) };
    });
  for (const width of [360, 1280]) {
    const ref = await newPage(width);
    await ref.page.goto(`${BASE}/events/?center=songdo`, { referer: `${BASE}/songdo/` });
    await expectLine(ref.page, `${width} 일정 목록`);
    const eventsLook = await look(ref.page);
    await ref.context.close();

    const { page, context, errors } = await newPage(width);
    await page.goto(`${BASE}/songdo/`);
    await page.locator('a.board__more[href="/results/?center=songdo"]').click();
    await page.waitForURL(`${BASE}/results/?center=songdo`);
    await expectLine(page, `${width} 실적 전체 보기 → 합격 실적`);
    assert.deepEqual(await look(page), eventsLook, `${width}: 합격 실적 줄 모양이 일정 목록 줄과 다름`);
    assert.equal(await page.evaluate(() => document.querySelector('main').firstElementChild === document.querySelector('main [data-from-center]')), true, '줄은 본문 맨 위');
    assert.ok((await lineLink(page).boundingBox()).height >= 44, '줄 누름 자리 44px');
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, `${width}: 가로 넘침`);
    // 머리줄 · 예약 단추는 통합 그대로(일정 쪽처럼 줄만)
    assert.equal(await page.locator('.site-header__cta').getAttribute('href'), '/reserve/');
    assert.deepEqual(await shifted(page), [], '줄이 늦게 나타나 아래를 밀었다(CLS)');
    await shot(page, `results-from-center-${width}.png`);
    // 다른 센터 칩(청라) · 전체로 바꾸면 줄 없음 — 그 센터일 때만
    await page.locator('a[data-scope-link="cheongna"]').click();
    await page.waitForURL(`${BASE}/results/?center=cheongna`);
    await expectNoLine(page, `${width} 다른 센터 칩`);
    await page.goto(`${BASE}/results/?center=songdo`, { referer: `${BASE}/results/?center=songdo` });
    await expectNoLine(page, `${width} 청라 칩 뒤 다시 송도 범위(기억이 지워짐)`);
    assert.deepEqual(errors, []);
    await context.close();

    const other = await newPage(width);
    await other.page.goto(`${BASE}/results/?center=songdo`, { referer: `${BASE}/songdo/` });
    await expectLine(other.page, `${width} 송도에서 들어옴`);
    await other.page.goto(`${BASE}/results/`, { referer: `${BASE}/results/?center=songdo` });
    await expectNoLine(other.page, `${width} 전체 범위`);
    // 통합 메뉴로 · 주소 직접 입력(센터 값이 붙어 있어도)은 줄 없음
    await other.page.goto(`${BASE}/results/?center=songdo`, { referer: `${BASE}/` });
    await expectNoLine(other.page, `${width} 통합 메인 → 합격 실적`);
    await other.page.goto(`${BASE}/results/?center=songdo`);
    await expectNoLine(other.page, `${width} 주소 직접 입력`);
    // 다른 센터(청라) 화면에서 청라 범위로: 청라센터로
    await other.page.goto(`${BASE}/results/?center=cheongna`, { referer: `${BASE}/cheongna/` });
    await expectLine(other.page, `${width} 청라에서 들어옴`, 'cheongna', '청라센터');
    await other.context.close();
  }
  // 입시정보 쪽 동작은 그대로(carryParam 없음): 센터에서 들어온 뒤 분류를 바꿔도(주소 값 없음) 줄이 이어진다
  const adm = await newPage(360);
  await adm.page.goto(`${BASE}/admission/`, { referer: `${BASE}/songdo/` });
  await expectLine(adm.page, '입시정보 목록');
  await adm.page.goto(`${BASE}/admission/?category=${encodeURIComponent(CATEGORY)}`, { referer: `${BASE}/admission/` });
  await expectLine(adm.page, '입시정보 분류');
  await adm.context.close();
});
