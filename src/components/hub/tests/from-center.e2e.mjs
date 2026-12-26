/**
 * 센터에서 들어온 입시정보 화면 "← {센터}로 돌아가기" 줄 · 예약 단추 센터 잇기 시험(원장님 결정 2026-12-18) — 실제 DB 에 닿지 않는다.
 * 규칙: src/components/hub/from-center.ts · FromCenterBack.astro.
 *
 * 준비: node scripts/build-fake.mjs
 * 실행: node --test --test-concurrency=1 src/components/hub/tests/from-center.e2e.mjs
 * 캡처: reports/from-center/*.png (SHOTS_DIR 로 바꿈)
 */
import { test, before, after, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { settleMotion } from '../../../../scripts/lib/settled.mjs';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { AxeBuilder } from '@axe-core/playwright';
import { trackPages } from '../../../../scripts/lib/close-pages.mjs';
import { stallSafe } from '../../../../scripts/lib/stall-safe.mjs';
import { respond, wantsObject } from '../../../../verify/fake-postgrest.mjs';
import { EV_BARE, EV_HUB, EV_OPEN, EV_PAST, FAKE_TABLES } from '../../../../verify/fake-data.mjs';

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
let pages; // 연 창 — 시험마다(떨어진 때도) 닫는다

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
  browser = stallSafe(await chromium.launch()); // 멈춤 대비: 쪽 열기 시간 초과면 한 번만 다시
  pages = trackPages(browser);
});

afterEach(() => pages.closeAll());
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
        if (tels) body = body.replace('data-tels="{}"', `data-tels="${JSON.stringify(tels).replaceAll('"', '&quot;')}"`);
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

/** 이 화면의 예약 링크가 모두 그 센터로 간다: 머리 · 하단 바 [예약하기]는 그 센터 화면의 예약 칸, 글 안(종류가 정해진 예약)은 센터 값이 붙은 창 */
async function expectReserveCenter(page, label, center) {
  for (const sel of ['.site-header__cta', '[data-bottom-bar] a.bottom-bar__item--primary']) {
    assert.equal(await page.locator(sel).getAttribute('href'), `/${center}/#reserve`, `${label}: ${sel}`);
  }
  const hrefs = await page.locator('a[href^="/reserve/"]').evaluateAll((els) => els.map((a) => a.getAttribute('href')));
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
  await settleMotion(page);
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
    // 머리(1280) · 하단 바(360)의 예약 → 온 센터 화면의 예약 칸(구조 점검 3번), 센터가 골라져 있다
    await mainReserve(page, width).click();
    await page.waitForURL(`${BASE}/cheongna/#reserve`);
    await page.waitForFunction(() => document.querySelector('[data-booking-root] [name="center_id"]')?.value === 'cheongna');
    await shot(page, `reserve-from-center-${width}.png`);
    assert.deepEqual(errors, []);
    await context.close();
  }
});

test('센터 화면에는 통합 일정표로 가는 길이 없다 · 옛 주소 /events/?center= 는 그 센터 공지사항의 설명회·간담회·행사로 · 통합 일정 화면에는 돌아가기 줄이 없다(원장님 결정 2026-12-24) (360 · 1280)', async () => {
  for (const width of [360, 1280]) {
    const { page, context, errors } = await newPage(width);
    for (const p of ['/songdo/', '/songdo/notices/', '/songdo/stories/', '/songdo/notices/231/', '/songdo/notices/232/', '/songdo/notices/233/', '/songdo/notices/202/', '/cheongna/', '/cheongna/notices/']) {
      await page.goto(`${BASE}${p}`);
      await settled(page);
      assert.deepEqual(await page.locator('a[href^="/events"]').evaluateAll((els) => els.map((a) => a.outerHTML)), [], `${width} ${p}`);
    }
    // 옛 주소(즐겨찾기 · 문자로 보낸 링크): 그 센터 안에서 설명회 · 간담회 · 행사만 고른 목록 — 두 종류 칩이 켜지고 뒤로 가기에 옛 주소가 남지 않는다
    await page.goto(`${BASE}/songdo/`);
    await page.goto(`${BASE}/events/?center=songdo`);
    await page.waitForURL(`${BASE}/songdo/notices/?kind=events`);
    await page.locator('[data-list] > li').first().waitFor();
    await settled(page);
    const kinds = await page.locator('[data-list] > li').evaluateAll((lis) => [...new Set(lis.map((li) => li.dataset.kind))].sort());
    assert.deepEqual(kinds, ['briefing', 'event'], `${width}: 설명회 · 간담회 · 행사만`);
    assert.deepEqual((await page.locator('nav[aria-label="공지사항 종류"] a[aria-current="true"]').allTextContents()).map((t) => t.trim()), ['설명회 및 간담회', '행사']);
    await shot(page, `old-events-address-${width}.png`);
    await page.goBack();
    await page.waitForURL(`${BASE}/songdo/`);
    // 일정이 없는 센터(청라 — 가짜 일정은 송도 것과 공통뿐): 다른 센터(송도) 일정은 보이지 않고 모든 센터 공통 일정만(구조 점검 7번)
    await page.goto(`${BASE}/events/?center=cheongna`);
    await page.waitForURL(`${BASE}/cheongna/notices/?kind=events`);
    await page.locator('[data-list] > li').first().waitFor();
    await settled(page);
    assert.deepEqual(await page.locator('[data-list] [data-slot="title"]').allTextContents(), ['[가짜] 5개 센터 통합 설명회 안내'], `${width}: 청라 목록에 다른 센터 일정`);
    // 없는 센터 값은 통합 일정표 그대로
    await page.goto(`${BASE}/events/?center=nowhere`);
    assert.equal(new URL(page.url()).pathname, '/events/');
    // 센터에서 온 앞 화면 주소가 있어도(남의 화면에 저장된 링크 등) 통합 일정 화면에는 줄이 없다
    for (const p of ['/events/', `/events/${EV_HUB}/`]) {
      await page.goto(`${BASE}${p}`, { referer: `${BASE}/songdo/` });
      assert.equal(await line(page).count(), 0, `${width} ${p}`);
      assert.equal(await page.locator('.site-header').count(), 1, '통합 머리');
    }
    assert.deepEqual(errors, []);
    await context.close();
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
    const known = JSON.parse(await line(page).getAttribute('data-center-names'));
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
    // 통합 공지사항(같은 틀)도 같은 규칙: 센터에서 오면 줄, 바로 들어오면 없음
    await page.goto(`${BASE}/notices/`, { referer: `${BASE}/songdo/` });
    await expectLine(page, `${width} 송도에서 통합 공지 목록`);
    await page.goto(`${BASE}/notices/203/`);
    await expectNoLine(page, `${width} 통합 공지 바로 들어옴`);
    assert.equal(await page.locator('.post__back a').getAttribute('href'), '/notices/');
    assert.deepEqual(errors, []);
    await context.close();
  }
});

test('센터 공지 목록의 통합 공지: 창 안 예약 주소에 그 센터 · 새로 고친 글 화면에도 돌아가기 줄 · 예약 · [목록으로]가 그 센터(방문자 걸음 4차 2026-12-25)', async () => {
  for (const width of [360, 1280]) {
    const { page, context, errors } = await newPage(width);
    // 앞 화면은 송도 — 새로 고친 화면이 앞 화면이 아니라 창을 연 청라를 따르는지
    await page.goto(`${BASE}/cheongna/notices/`, { referer: `${BASE}/songdo/` });
    const card = page.locator('.pcard__link[href="/notices/203/"]');
    await card.evaluate((el) => el.scrollIntoView({ block: 'start', behavior: 'instant' }));
    assert.ok((await page.evaluate(() => scrollY)) > 100, `${width}: 시험 전제 — 목록을 굴렸다`);
    await card.click();
    await page.locator('dialog.pmodal h1').waitFor();
    await page.locator('dialog.pmodal a[href^="/reserve/?type=test"]').click();
    await page.locator('dialog.pmodal .pmr').waitFor();
    assert.equal(new URL(page.url()).searchParams.get('center'), 'cheongna', `${width}: 창 안 예약 주소의 센터`);
    // 예약 창을 연 채 새로 고치면 뜨는 예약 화면에도 돌아가기 줄 · 고른 센터
    await page.reload();
    await line(page).waitFor({ state: 'visible', timeout: 5000 }).catch(() => undefined);
    assert.equal(await line(page).isVisible(), true, `${width} 예약 화면: 돌아가기 줄`);
    assert.equal(await lineLink(page).getAttribute('href'), '/cheongna/notices/', `${width} 예약 화면: 줄 링크`);
    await page.waitForTimeout(700);
    assert.equal(await page.evaluate(() => scrollY), 0, `${width} 예약 화면: 목록을 굴린 자리가 아니라 맨 위에서 열린다`);
    assert.equal(await page.evaluate(() => history.scrollRestoration), 'auto');
    assert.equal(await page.locator('[data-from-center-call]').count(), 0, `${width} 예약 화면: 센터를 바꿀 수 있어 하단 바 전화는 센터 목록 그대로`);
    await page.screenshot({ path: path.join(SHOTS, `reserve-${width}.png`) });
    await page.goBack();
    await line(page).waitFor({ state: 'visible', timeout: 5000 });
    for (const label of ['새로 고침', '두 번째 새로 고침']) {
      await page.reload();
      await line(page).waitFor({ state: 'visible', timeout: 3000 }).catch(() => undefined);
      assert.equal(await line(page).isVisible(), true, `${width} ${label}: 돌아가기 줄`);
      assert.equal(await lineLink(page).getAttribute('href'), '/cheongna/notices/', `${width} ${label}: 줄 링크`);
      await page.waitForFunction(() => document.querySelector('.post__back a')?.getAttribute('href') === '/cheongna/notices/', null, { timeout: 5000 }).catch(() => undefined);
      assert.equal(await page.locator('.post__back a').getAttribute('href'), '/cheongna/notices/', `${width} ${label}: [목록으로]`);
      await expectReserveCenter(page, `${width} ${label}`, 'cheongna');
      await page.waitForTimeout(700);
      assert.equal(await page.evaluate(() => scrollY), 0, `${width} ${label}: 맨 위에서 열린다`);
    }
    await page.screenshot({ path: path.join(SHOTS, `notice-${width}.png`) });
    await page.locator('.post__back a').click();
    await page.waitForURL('**/cheongna/notices/');
    // 센터 첫 화면에서 연 창이면 그 화면의 공지 칸으로
    await page.goto(`${BASE}/cheongna/`);
    await page.evaluate(() => {
      history.replaceState({ pmodal: '/notices/203/', pdoc: '/cheongna/' }, '', '/notices/203/');
      location.reload();
    });
    await line(page).waitFor({ state: 'visible', timeout: 5000 });
    assert.equal(await lineLink(page).getAttribute('href'), '/cheongna/#notice', `${width}: 첫 화면에서 연 창`);
    assert.deepEqual(errors, []);
    await context.close();
  }
});

test('센터를 본 뒤 통합 첫 화면에서 연 창을 새로 고치면 줄이 없다 — 입시정보 · 통합 공지 · 예약, 두 번 새로 고쳐도(PR 394 채점). 센터에서 들어온 입시정보 목록에서 연 창은 그 센터 그대로 (360 · 1280)', async () => {
  for (const width of [360, 1280]) {
    const { page, context, errors } = await newPage(width);
    for (const at of [POST, '/notices/203/', '/reserve/?type=test']) {
      await page.goto(`${BASE}/songdo/`);
      await Promise.all([page.waitForURL(`${BASE}/`), page.evaluate(() => setTimeout(() => location.assign('/')))]);
      assert.equal(await page.evaluate(() => document.referrer), `${BASE}/songdo/`, '시험 전제 — 통합 첫 화면의 앞 화면은 송도');
      await page.waitForLoadState('networkidle');
      await page.evaluate((at) => history.pushState({ pmodal: at, pdoc: '/' }, '', at), at);
      await page.reload();
      for (const label of ['새로 고침', '두 번째 새로 고침']) {
        if (label !== '새로 고침') await page.reload();
        assert.equal(new URL(page.url()).pathname, at.split('?')[0]);
        await expectNoLine(page, `${width} ${at} ${label}`);
      }
    }
    // 송도 → 입시정보 목록 → 창 → 새로 고침: 목록이 잇던 센터
    await page.goto(`${BASE}/songdo/`);
    await page.locator('[data-center-chips] a[href="/admission/"]').click();
    await page.waitForURL(`${BASE}/admission/`);
    await page.waitForLoadState('networkidle');
    await page.evaluate((at) => history.pushState({ pmodal: at, pdoc: '/admission/' }, '', at), POST);
    await page.reload();
    await line(page).waitFor({ state: 'visible', timeout: 5000 });
    await expectLine(page, `${width} 목록에서 연 창`);
    assert.deepEqual(errors, []);
    await context.close();
  }
});

test('빌드 HTML: 줄은 처음에 숨김 · 공개 센터만 · canonical · sitemap 에 센터 값 없음', async () => {
  const html = await (await fetch(`${BASE}/admission/`)).text();
  const tag = html.match(/<div[^>]*data-from-center[^>]*>/)?.[0] ?? '';
  assert.match(tag, /\shidden(\s|>|=)/, '줄은 처음에 숨김(자바스크립트가 없으면 줄 없음)');
  const centers = JSON.parse(tag.match(/data-center-names="([^"]*)"/)[1].replace(/&quot;/g, '"'));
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
  const reserve = await page.locator('[data-bottom-bar] a.bottom-bar__item--primary').boundingBox();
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

// ---------- 구조 점검 2026-12-24: 센터에서 누르면 끝까지 그 센터 · 예약 칸의 센터는 지금 보는 화면 ----------

/** 통합 화면으로 보이는 한 센터(송도)의 일정: 머리 · 돌아갈 길은 통합, [예약하기]는 그 센터 */
async function hubSees(page, label) {
  assert.deepEqual([await page.locator('.site-header').count(), await page.locator('[data-center-header]').count()], [1, 0], `${label}: 통합 머리`);
  assert.equal(await page.locator('.post__back a, .detail__back a').getAttribute('href'), '/events/', `${label}: [목록으로]`);
  assert.equal(await page.locator('.site-header__cta').getAttribute('href'), '/reserve/?center=songdo', `${label}: [예약하기]`);
  assert.equal(await page.locator('[data-bottom-bar] a[data-base-href]').getAttribute('data-base-href'), '/reserve/?center=songdo', `${label}: 아래 [예약하기]`);
}

test('빌드 뒤 올라온 한 센터의 일정(/events/?id= · /events/view/?id=): 아래 [전화]는 그 센터로 바로 · 통합 일정은 [센터 전화] 목록 (360)', async () => {
  const TEL = 'tel:0320000000';
  for (const [id, ready, want] of [
    [EV_BARE, '#event .post-ev__btn', ['A', TEL, '전화']],
    [EV_OPEN, '[data-post-article][data-ev-ready="1"]', ['A', TEL, '전화']],
    [EV_HUB, '[data-post-article][data-ev-ready="1"]', ['BUTTON', null, '센터 전화']],
  ]) {
    const { page, context, errors } = await newPage(360, { tels: { songdo: TEL } });
    await page.goto(`${BASE}/events/?id=${id}`);
    await page.locator(ready).waitFor();
    const got = await page.locator('[data-bottom-bar] .bottom-bar__item').first().evaluate((el) => [el.tagName, el.getAttribute('href'), el.textContent.trim()]);
    assert.deepEqual(got, want, id);
    assert.equal((await page.locator('[data-bottom-bar] .bottom-bar__item--primary').textContent()).trim(), '참석 예약', id);
    assert.deepEqual(errors, []);
    await context.close();
  }
});

/** 늘 보이는 [예약하기]: 휴대폰은 아래 고정 단추, PC 는 머리 단추 */
const mainReserve = (page, width) => (width < 1024 ? page.locator('[data-bottom-bar] a.bottom-bar__item--primary') : page.locator('.site-header__cta, .center-header__cta'));
const formCenter = (page, id) => page.waitForFunction((v) => document.querySelector('[data-booking-root] [name="center_id"]')?.value === v, id);
const centerName = (page) => page.locator('[data-center-header] .center-header__name').textContent();

test('다른 센터를 본 뒤 [예약하기]: 예약 칸은 지금 보는 화면의 센터(통합 실적의 센터 고르기 · 일정 하나 · 센터 글), 화면에 센터가 없을 때만 앞서 본 센터 (360 · 1280)', async () => {
  for (const width of [360, 1280]) {
    for (const [seen, at, want] of [
      ['/songdo/', '/results/?center=cheongna', 'cheongna'],
      ['/cheongna/', '/results/?center=songdo', 'songdo'],
      ['/cheongna/', `/events/${EV_PAST}/`, 'songdo'],
      ['/cheongna/', '/songdo/stories/252/', 'songdo'],
      ['/cheongna/', '/results/', 'cheongna'],
    ]) {
      const { page, context, errors } = await newPage(width);
      await page.goto(`${BASE}${seen}`);
      await page.waitForFunction((v) => localStorage.getItem('weiz.center') === v, seen.split('/')[1]);
      await page.goto(`${BASE}${at}`);
      await mainReserve(page, width).click();
      await page.waitForURL((u) => u.pathname === '/reserve/' || u.hash === '#reserve');
      await formCenter(page, want).catch(() => undefined);
      assert.equal(await page.locator('[data-booking-root] [name="center_id"]').inputValue(), want, `${width}: ${seen} 를 본 뒤 ${at} 에서 [예약하기]`);
      assert.deepEqual(errors, []);
      await context.close();
    }
  }
});

test('센터 [실적 전체 보기]: 센터 머리 · 메뉴 그대로 그 센터 실적만(센터 고르기 없음) · [전화] · [예약하기]도 그 센터 · 앱 안 브라우저도 같음 (360 · 1280)', async () => {
  for (const width of [360, 1280]) {
    for (const noReferrer of [false, true]) {
      const { page, context, errors } = await newPage(width, { noReferrer });
      await page.goto(`${BASE}/songdo/`);
      await page.locator('#results a.board__more').click();
      await page.waitForURL((u) => u.pathname !== '/songdo/');
      assert.equal(new URL(page.url()).pathname + new URL(page.url()).search, '/songdo/results/', `${width}: 실적 전체 보기`);
      assert.equal(await centerName(page), '송도센터', '센터 머리');
      assert.equal(await page.locator('[data-center-chips] a').count(), 7, '센터 메뉴 그대로');
      assert.equal(await page.locator('[data-scope-link]').count(), 0, '센터 고르기 없음');
      assert.equal(await page.locator('main .page-head .kicker').textContent(), '송도센터 · 역대 누적');
      assert.deepEqual((await page.locator('[data-res-totals] .board__stat').evaluateAll((els) => els.map((el) => el.querySelector('.sr-only').textContent))), ['5명', '3명', '3명', '2건'], '송도 실적만(통합 쪽 ?center=songdo 와 같은 수)');
      assert.equal(await page.locator('main a[href^="/results/"], main a[href="/"]').count(), 0, '본문에 통합으로 나가는 길');
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, '가로 넘침');
      const bar = page.locator('[data-bottom-bar]');
      assert.equal(await bar.locator('button[data-sheet-open]').count(), 0, '[전화]가 센터 목록을 다시 묻지 않음');
      assert.equal(await mainReserve(page, width).getAttribute('href'), '/songdo/#reserve');
      const axe = await new AxeBuilder({ page }).include('main').analyze();
      assert.deepEqual(axe.violations.map((v) => v.id), [], 'axe');
      if (!noReferrer) await shot(page, `center-results-${width}.png`);
      // 뒤로 가기는 보던 자리(실적 구역)로
      await page.goBack();
      await page.waitForURL(`${BASE}/songdo/`);
      await page.waitForFunction(() => scrollY > 200);
      assert.deepEqual(errors, []);
      await context.close();
    }
  }
  // 빌드 HTML 에 그 센터 줄만 들어 있다(자료에도 다른 센터 줄이 섞이지 않음)
  const data = JSON.parse((await (await fetch(`${BASE}/songdo/results/`)).text()).match(/data-res-data[^>]*>([\s\S]*?)<\/script>/)[1]);
  assert.ok(data.entries.length > 0 && data.entries.every((e) => e.center_ids.length === 1 && e.center_ids[0] === 'songdo'), '송도 줄만');
  assert.deepEqual(Object.keys(data.settings), ['songdo']);
});

test('센터 [학년별 과정표 보기]: 센터 화면 그 구역 안에서 펼쳐짐 — 통합 첫 화면으로 나가지 않음 · 통합 과정표와 같은 내용 · 자판으로도 열림 (360 · 1280)', async () => {
  const table = (root) => [...root.querySelectorAll('li')].filter((li) => li.querySelector('dl')).map((li) => [...li.querySelectorAll('dl > div')].map((d) => `${d.querySelector('dt').textContent}: ${[...d.querySelectorAll('dd li')].map((x) => x.textContent).join(' · ') || d.querySelector('dd').textContent}`).join(' / '));
  const hub = await newPage(360);
  await hub.page.goto(`${BASE}/`);
  const want = await hub.page.locator('#curriculum').evaluate(table);
  await hub.context.close();
  assert.equal(want.length, 10, '통합 과정표 열 칸(두 과목 × 다섯 구간)');
  for (const width of [360, 1280]) {
    const { page, context, errors } = await newPage(width);
    await page.goto(`${BASE}/songdo/`);
    // 숨은 전화 링크(data-center-phone-link)는 센터를 고르면 그 전화로 바뀌는 칸이라 세지 않는다
    assert.equal(await page.locator('main a[href^="/#"]:not([data-center-phone-link][hidden])').count(), 0, '통합 첫 화면 가운데로 가는 단추');
    const open = page.locator('#program [data-curri-table] summary');
    /** 단추에 보이는 글자(화면 밖 구역은 아직 그리지 않아 빈 글자라 먼저 화면에 넣고 기다린다) */
    const says = async (text) => {
      let now = '';
      for (let i = 0; i < 50 && now !== text; i += 1) {
        now = (await open.innerText()).trim();
        if (now !== text) await page.waitForTimeout(100);
      }
      assert.equal(now, text, `${width}: 과정표 단추 글자`);
    };
    await open.scrollIntoViewIfNeeded();
    await says('학년별 과정표 보기');
    await open.focus();
    await page.keyboard.press('Enter');
    await page.locator('#program [data-curri-table][open]').waitFor();
    await says('학년별 과정표 접기');
    assert.equal(new URL(page.url()).pathname + new URL(page.url()).hash, '/songdo/');
    assert.deepEqual(await page.locator('#program [data-curri-table]').evaluate(table), want);
    assert.ok((await open.boundingBox()).height >= 44, '누름 자리 44px');
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, '가로 넘침');
    const axe = await new AxeBuilder({ page }).include('#program').analyze();
    assert.deepEqual(axe.violations.map((v) => v.id), [], 'axe');
    await open.click();
    assert.equal(await page.locator('#program [data-curri-table][open]').count(), 0, '다시 누르면 접힘');
    // 표 끝의 [접기]: 접히고, 펼친 단추가 화면 안에 다시 보인다
    await open.click();
    await page.locator('#program [data-curri-close]').click();
    assert.equal(await page.locator('#program [data-curri-table][open]').count(), 0, '표 끝 단추로 접힘');
    await page.waitForFunction(() => {
      const s = document.querySelector('#program [data-curri-table] summary');
      const r = s.getBoundingClientRect();
      return document.activeElement === s && r.top >= 0 && r.bottom <= innerHeight;
    });
    assert.deepEqual(errors, []);
    await context.close();
  }
});

test('센터 과정표: 접었을 때도 펼친 뒤에도 구역을 내려가는 동안 제목이 표 · 과목 칸 글자와 겹치지 않음 (360 · 1024 · 1280)', async () => {
  for (const width of [360, 1024, 1280]) {
    const { page, context, errors } = await newPage(width);
    await page.goto(`${BASE}/songdo/`);
    for (const opened of [false, true]) {
      if (opened) {
        // 펼치는 순간 제목이 그 자리에 남는다(붙어 있던 제목이 구역 맨 위로 사라지던 것 — 채점 356 재채점)
        const summary = page.locator('#program [data-curri-table] summary');
        await summary.evaluate((s) => s.scrollIntoView({ block: 'end', behavior: 'instant' }));
        const top = () => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(Math.round(document.querySelector('#program-title').getBoundingClientRect().top))))));
        const was = await top();
        await summary.evaluate((s) => s.click());
        assert.equal(await top(), was, `${width}: 펼칠 때 제목 자리`);
      }
      const hits = await page.evaluate(async () => {
        const frame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        const root = document.querySelector('#program');
        root.scrollIntoView({ behavior: 'instant' });
        await frame();
        const heads = [...root.querySelectorAll('.cprog__head p, .cprog__head h2')];
        const body = [...root.querySelectorAll('summary, .cprog__table h3, .cprog__table li, .cprog__table button, .cprog__subject, .cprog__extras li')].filter((e) => e.checkVisibility());
        const out = [];
        const end = scrollY + root.getBoundingClientRect().bottom;
        for (let y = scrollY; y < end; y += 100) {
          scrollTo({ top: y, behavior: 'instant' });
          await frame();
          for (const h of heads) {
            const a = h.getBoundingClientRect();
            for (const e of body) {
              const b = e.getBoundingClientRect();
              const x = Math.min(a.right, b.right) - Math.max(a.left, b.left);
              const v = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
              if (x > 1 && v > 1) out.push(`${h.tagName} × ${e.tagName} ${Math.round(v)}px (y=${Math.round(y)})`);
            }
          }
        }
        return { out: out.slice(0, 5), n: body.length };
      });
      assert.ok(hits.n >= (opened ? 14 : 3), `${width}: 견줄 칸 ${hits.n}`);
      assert.deepEqual(hits.out, [], `${width} ${opened ? '펼침' : '접힘'}`);
    }
    assert.deepEqual(errors, []);
    await context.close();
  }
});

test('글 · 일정에 딸린 예약은 주소로 바로 연 화면에서도 창 — 머리의 센터가 그대로 · 닫으면 보던 자리 · 다시 열림 (360 · 1280)', async () => {
  for (const width of [360, 1280]) {
    for (const [at, link, center, type] of [
      ['/songdo/notices/231/', 'main .post-ev__btn', 'songdo', 'event'],
      ['/songdo/stories/252/', 'main a[href*="type=test"]:visible', 'songdo', 'test'],
      [`/events/${EV_OPEN}/`, 'main .post-ev__btn', 'songdo', 'event'],
      [`/songdo/notices/event/${EV_BARE}/`, 'main .post-ev__btn', 'songdo', 'event'],
      [`/events/${EV_HUB}/`, 'main .post-ev__btn', '', 'event'],
      [POST, 'main a[href*="type=test"]:visible', '', 'test'],
    ]) {
      const { page, context, errors } = await newPage(width);
      await page.goto(`${BASE}${at}`);
      const label = `${width} ${at}`;
      const btn = page.locator(link).first();
      await btn.scrollIntoViewIfNeeded();
      const y = await page.evaluate(() => scrollY);
      await btn.click();
      await page.waitForURL((u) => u.pathname === '/reserve/', { waitUntil: 'commit' });
      assert.equal(await page.locator('dialog.pmodal[open]').count(), 1, `${label}: 창이 아니라 예약 쪽으로 넘어감`);
      await page.locator('dialog.pmodal .pmr').waitFor();
      assert.equal(await page.locator('dialog.pmodal [name="kind"]').inputValue(), type, label);
      assert.equal(await page.locator('dialog.pmodal [name="center_id"]').inputValue(), center, `${label}: 센터`);
      await page.locator('dialog.pmodal [data-act="close"]:visible').click();
      await page.waitForURL(`${BASE}${at}`);
      await page.waitForFunction(() => !document.querySelector('dialog.pmodal').open);
      assert.ok(Math.abs((await page.evaluate(() => scrollY)) - y) <= 2, `${label}: 닫은 뒤 자리`);
      await btn.click();
      await page.locator('dialog.pmodal[open] .pmr').waitFor();
      assert.deepEqual(errors, []);
      await context.close();
    }
  }
});

test('신청 받는 안내 글에는 [참석 예약]이 일정 상자에 한 번만 — 글 화면 · 바로 보기 창 · 조회 뒤 다시 그려도 (360 · 1280)', async () => {
  for (const width of [360, 1280]) {
    for (const [at, open] of [['/songdo/notices/231/', false], [`/events/${EV_OPEN}/`, false], ['/songdo/notices/', true]]) {
      const { page, context, errors } = await newPage(width);
      await page.goto(`${BASE}${at}`);
      if (open) await page.locator('[data-list] a[href="/songdo/notices/231/"]').first().click();
      const article = page.locator(`${open ? 'dialog.pmodal[open]' : 'main'} article[data-ev-ready="1"]`);
      await article.waitFor();
      const hits = await article.locator('a[href*="type=event"]').evaluateAll((els) => els.map((a) => a.className));
      assert.deepEqual(hits, ['post-ev__btn'], `${width} ${at}`);
      assert.deepEqual(errors, []);
      await context.close();
    }
  }
});

test('일정이 아닌 글 카드에는 숨은 [참석 예약] 링크도 없다 — 빌드 HTML · 최신 조회로 다시 그린 뒤 (360)', async () => {
  for (const at of ['/songdo/', '/songdo/notices/', '/songdo/stories/', '/admission/', '/']) {
    const { page, context } = await newPage(360);
    await page.goto(`${BASE}${at}`);
    const bad = () => page.locator('li.pcard:not([data-ev]) a[href^="/reserve/"]').count();
    assert.equal(await bad(), 0, `${at} 처음`);
    await settled(page);
    assert.equal(await bad(), 0, `${at} 조회 뒤`);
    if (at === '/songdo/notices/') assert.ok(await page.locator('li.pcard[data-ev] a[href^="/reserve/"]').count(), '일정 카드에는 있음');
    await context.close();
  }
});

test('센터 머리의 로고는 그 센터 첫 화면으로, 통합으로 가는 길은 센터 목록의 [… 센터 모두 보기] 하나 · 바닥글 [다른 센터 보기]도 같은 목록 (360 · 1280)', async () => {
  for (const width of [360, 1280]) {
    const { page, context, errors } = await newPage(width);
    await page.goto(`${BASE}/songdo/notices/231/`);
    const home = page.locator('[data-center-header] a[aria-label="송도센터 첫 화면"]');
    assert.equal(await home.count(), 1, '로고 = 센터 첫 화면');
    assert.equal(await home.getAttribute('href'), '/songdo/');
    assert.equal(await home.locator('svg').count(), 0, '뒤로 가기처럼 보이는 화살표 없음');
    assert.deepEqual(
      await page.locator('body a[href="/"]').evaluateAll((els) => els.map((a) => a.textContent.trim())),
      ['다섯 개 센터 모두 보기', '다른 센터 보기'],
      '통합 첫 화면으로 가는 링크(바닥글은 스크립트가 없을 때만)',
    );
    const list = page.locator('[data-switch-list]');
    await page.locator('footer [data-switch-open]').click();
    await list.waitFor();
    assert.equal(new URL(page.url()).pathname, '/songdo/notices/231/', '옮겨 가지 않고 목록이 열림');
    assert.ok(await list.locator('a').last().evaluate((a) => a.getBoundingClientRect().bottom <= innerHeight), '목록이 화면 안');
    await page.keyboard.press('Escape');
    assert.equal(await list.isVisible(), false);
    await page.locator('[data-switch-toggle]').click();
    await list.locator('[data-switch-all]').click();
    await page.waitForURL(`${BASE}/`);
    assert.deepEqual(errors, []);
    await context.close();
  }
});

test('센터 메뉴 [센터 이야기] · [공지사항]: 글 · 목록 · 일정 화면에서는 전체 목록으로, 센터 첫 화면에서는 그 구역으로', async () => {
  const { page, context } = await newPage(360);
  const hrefs = () => page.locator('[data-center-chips] a').evaluateAll((els) => els.map((a) => `${a.textContent.trim()} ${a.getAttribute('href')}`));
  const rest = ['입시정보 /admission/', '학습 과정 /songdo/#program', '로드맵 /songdo/#roadmap', '오시는 길 /songdo/#map'];
  await page.goto(`${BASE}/songdo/`);
  assert.deepEqual(await hrefs(), ['센터 소개 /songdo/#about', '센터 이야기 /songdo/#stories', '공지사항 /songdo/#notice', ...rest]);
  for (const at of ['/songdo/notices/', '/songdo/notices/231/', '/songdo/stories/252/', '/songdo/results/', `/songdo/notices/event/${EV_BARE}/`, '/songdo/notices/view/?no=1']) {
    await page.goto(`${BASE}${at}`);
    assert.deepEqual(await hrefs(), ['센터 소개 /songdo/#about', '센터 이야기 /songdo/stories/', '공지사항 /songdo/notices/', ...rest], at);
  }
  await context.close();
});

test('센터 메뉴 줄에 더 있음 표시: 360 은 › → 누르면 한 화면 옆으로 → 끝에서 사라지고 ‹, 1280 은 없음 · 칸 글자와 너비는 그대로 · 스크립트가 없어도 밀림', async () => {
  const { page, context } = await newPage(360);
  await page.goto(`${BASE}/songdo/`);
  await page.evaluate(() => document.fonts.ready);
  const cells = (p) => p.locator('[data-center-chips] a').evaluateAll((els) => els.map((a) => [a.textContent.trim(), a.getBoundingClientRect().width]));
  /** 글자는 똑같고 너비는 1px 안(글자 그리기의 소수점 차이) */
  const sameCells = (got, want, label) => {
    assert.deepEqual(got.map((c) => c[0]), want.map((c) => c[0]), label);
    got.forEach(([name, w], i) => assert.ok(Math.abs(w - want[i][1]) <= 1, `${label}: ${name} ${want[i][1]} → ${w}`));
  };
  const drawn = await cells(page);
  const shown = (p) => p.locator('[data-chips-move]').evaluateAll((els) => els.map((b) => b.checkVisibility()));
  assert.deepEqual(await shown(page), [false, true], '처음');
  const cover = await page.evaluate(() => {
    const b = document.querySelector('[data-chips-move="1"]').getBoundingClientRect();
    const r = document.createRange();
    r.selectNodeContents(document.querySelector('[data-center-chips] a[href="/admission/"]'));
    return { tap: Math.min(b.width, b.height), text: r.getBoundingClientRect().right - b.left };
  });
  assert.ok(cover.tap >= 44, `누르는 자리 ${cover.tap}`);
  assert.ok(cover.text <= 14, `덮개의 비치는 폭(12px) 뒤로 글자가 ${cover.text - 12}px 들어감`);
  await page.locator('[data-chips-move="1"]').click();
  await page.waitForFunction(() => document.querySelector('[data-chips-move="1"]').hidden && !document.querySelector('[data-chips-move="-1"]').hidden);
  const map = await page.locator('[data-center-chips] a').last().boundingBox();
  assert.ok(map.x >= 0 && map.x + map.width <= 360, '마지막 칸이 화면 안');
  sameCells(await cells(page), drawn, '밀어도 칸 글자 · 너비 그대로');
  await page.locator('[data-chips-move="-1"]').click();
  await page.waitForFunction(() => !document.querySelector('[data-chips-move="1"]').hidden && document.querySelector('[data-chips-move="-1"]').hidden);
  await context.close();
  const wide = await newPage(1280);
  await wide.page.goto(`${BASE}/songdo/`);
  assert.deepEqual(await shown(wide.page), [false, false], '1280');
  await wide.context.close();
  const off = await browser.newContext({ viewport: { width: 360, height: 800 }, javaScriptEnabled: false });
  const p = await off.newPage();
  await p.goto(`${BASE}/songdo/`);
  await p.waitForLoadState('networkidle');
  sameCells(await cells(p), drawn, '표시(›)가 있어도 없어도 칸 글자 · 너비가 같다');
  assert.deepEqual(await shown(p), [false, false], '스크립트가 없으면 누를 수 없는 단추를 두지 않는다');
  assert.equal(await p.locator('[data-center-chips]').evaluate((u) => ((u.scrollLeft = 200), u.scrollLeft)), 200);
  await off.close();
});

test('돌아가기는 온 자리로: 입시정보 · 개인정보처리방침의 "← 센터로 돌아가기"가 보던 구역 · 보던 글로 · 새로 고침과 글을 거쳐도 (360 · 1280)', async () => {
  for (const width of [360, 1280]) {
    const { page, context, errors } = await newPage(width);
    await page.goto(`${BASE}/songdo/#program`);
    await page.waitForFunction(() => Math.abs(document.querySelector('#program').getBoundingClientRect().top) < 200);
    // Playwright 의 click 은 붙어 있는(sticky) 메뉴 칸을 누르기 전에 화면을 옮긴다 — 보던 자리가 바뀌지 않게 그 자리에서 누른다
    await page.locator('[data-center-chips] a[href="/admission/"]').evaluate((a) => a.click());
    await page.waitForURL(`${BASE}/admission/`);
    const link = page.locator('[data-from-center-link]').first();
    assert.equal(await link.getAttribute('href'), '/songdo/#program', `${width} 보던 구역`);
    await page.reload();
    assert.equal(await link.getAttribute('href'), '/songdo/#program', `${width} 새로 고침`);
    await page.goto(`${BASE}/songdo/notices/231/`);
    await page.locator('[data-center-chips] a[href="/admission/"]').click();
    await page.waitForURL(`${BASE}/admission/`);
    assert.equal(await link.getAttribute('href'), '/songdo/notices/231/', `${width} 보던 글`);
    // 센터 안의 일정 하나(/{센터}/notices/event/{id}/)에서도 이어진다
    await page.goto(`${BASE}/songdo/notices/event/${EV_BARE}/`);
    await page.locator('[data-center-chips] a[href="/admission/"]').click();
    await page.waitForURL(`${BASE}/admission/`);
    assert.equal(await link.getAttribute('href'), `/songdo/notices/event/${EV_BARE}/`, `${width} 일정 하나`);
    // 개인정보처리방침: 그 센터 항목으로 바로 내려가도 돌아가는 줄이 보인다
    await page.goto(`${BASE}/songdo/notices/231/`);
    await page.locator('footer a[href="/privacy/#songdo"]').click();
    await page.waitForURL(`${BASE}/privacy/#songdo`);
    const back = page.locator('#songdo [data-from-center-again]');
    await back.waitFor();
    assert.equal((await back.textContent()).trim(), '←송도센터로 돌아가기');
    assert.ok(await back.evaluate((a) => { const r = a.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; }), `${width} 화면 안`);
    assert.equal(await page.locator('#cheongna [data-from-center-again]').isVisible(), false, '다른 센터 항목에는 없음');
    await back.click();
    await page.waitForURL(`${BASE}/songdo/notices/231/`);
    await page.goto(`${BASE}/`);
    await page.locator('footer a[href="/privacy/"]').click();
    await page.waitForURL(`${BASE}/privacy/`);
    assert.equal(await page.locator('[data-from-center-link]:visible, [data-from-center-again]:visible').count(), 0, '통합에서 오면 줄 없음');
    assert.deepEqual(errors, []);
    await context.close();
  }
});

test('첫 화면에서 연 글 창에는 [목록으로]가 없고 [닫기]만 · 목록에서 연 창에는 그대로 (360)', async () => {
  for (const [at, sel, n] of [['/songdo/', '#notice [data-list] a[href*="/notices/2"]', 0], ['/songdo/notices/', '[data-list] a[href="/songdo/notices/231/"]', 1]]) {
    const { page, context } = await newPage(360);
    await page.goto(`${BASE}${at}`);
    await page.locator(sel).first().click();
    await page.locator('dialog.pmodal[open] article').waitFor();
    assert.equal(await page.locator('dialog.pmodal a', { hasText: '목록으로' }).count(), n, at);
    await page.locator('dialog.pmodal [data-act="close"]:visible').first().click();
    await page.waitForURL(`${BASE}${at}`);
    await context.close();
  }
});

test('예약 화면 접수 안내의 [홈으로]: 센터에서 온 사람은 그 센터 첫 화면, 통합 · 주소로 바로 오면 통합 첫 화면', async () => {
  const { page, context } = await newPage(360);
  const home = () => page.locator('[data-booking-result] a', { hasText: '홈으로' }).getAttribute('href');
  const go = async (from) => {
    await page.goto(`${BASE}${from}`);
    await page.evaluate(() => { const a = document.createElement('a'); a.href = '/reserve/?center=songdo'; document.body.append(a); a.click(); });
    await page.waitForURL(/\/reserve\//);
    await page.waitForLoadState('load');
  };
  await go('/songdo/notices/');
  await page.waitForFunction(() => document.querySelector('[data-booking-home]')?.getAttribute('href') !== '/');
  assert.equal(await home(), '/songdo/');
  await go('/events/');
  assert.equal(await home(), '/');
  await context.close();
});

test('일정 화면에서 창이 못 떠 예약 화면으로 간 사람의 [홈으로]: 그 일정의 센터 첫 화면 · 통합 일정 · 일정 목록은 통합 첫 화면 (360 · 1280)', async () => {
  for (const width of [360, 1280]) {
    for (const [at, link, want] of [
      [`/events/${EV_OPEN}/`, 'main .post-ev__btn', '/songdo/'],
      [`/events/${EV_HUB}/`, 'main .post-ev__btn', '/'],
      ['/events/', `main a[href*="event=${EV_OPEN}"]:visible`, '/'],
    ]) {
      const { page, context } = await newPage(width);
      await context.route(/\/_astro\/(p\/)?modal\.[\w-]+\.js$/, (route) => route.abort());
      await page.goto(`${BASE}${at}`);
      await page.locator(link).first().click();
      await page.waitForURL(/\/reserve\/\?/);
      // 센터 고르기까지 됐으면 [홈으로]도 정해졌다(같은 함수에서 이어 함)
      if (want !== '/') await page.waitForFunction(() => document.querySelector('[name="center_id"]')?.value === 'songdo');
      else await page.waitForLoadState('networkidle');
      assert.equal(await page.locator('[data-booking-result] a', { hasText: '홈으로' }).getAttribute('href'), want, `${width} ${at}`);
      await context.close();
    }
  }
});

test('같은 설명회의 제목은 하나(안내 글 제목): 통합 일정 목록 · 첫 장면 · 글 화면 · 예약 창', async () => {
  const { page, context } = await newPage(360);
  const TITLE = '[가짜] 중등 학부모 간담회 안내';
  for (const at of ['/events/', '/']) {
    await page.goto(`${BASE}${at}`);
    await page.locator('#events').scrollIntoViewIfNeeded();
    await page.locator('[data-event-list][data-loaded="1"]').waitFor();
    const card = page.locator(`[data-event-list] li:has(a[href="/events/${EV_OPEN}/"])`);
    assert.equal(await card.locator('.events__name').textContent(), TITLE, at);
  }
  await page.goto(`${BASE}/songdo/`);
  assert.equal((await page.locator('[data-hc-kind="event"] h2').textContent()).trim(), TITLE, '첫 장면');
  await page.goto(`${BASE}/events/${EV_OPEN}/`);
  assert.equal(await page.locator('main h1').textContent(), TITLE);
  await page.locator('main .post-ev__btn').click();
  await page.locator('dialog.pmodal .pmr__event').waitFor();
  assert.equal(await page.locator('dialog.pmodal .pmr__event dd').first().textContent(), TITLE, '예약 창');
  await context.close();
});

test('첫 장면 일정의 [참석 예약]도 같은 창 — 센터 첫 화면이면 그 센터(통합 일정이어도), 통합 첫 화면이면 일정의 센터 · 닫으면 보던 첫 화면 (360 · 1280)', async () => {
  for (const width of [360, 1280]) {
    for (const [at, center] of [['/songdo/', 'songdo'], ['/sanbon/', 'sanbon'], ['/', null]]) {
      const { page, context, errors } = await newPage(width);
      await page.goto(`${BASE}${at}`);
      const label = `${width} ${at}`;
      const btn = page.locator('[data-hc-kind="event"] a[href^="/reserve/"]');
      for (let i = 0; i < 6 && !(await page.locator('[data-hc-kind="event"]:not([inert])').count()); i += 1) await page.locator('[data-hc-next]').click();
      const id = new URL(await btn.getAttribute('href'), BASE).searchParams;
      await btn.click();
      await page.waitForURL((u) => u.pathname === '/reserve/', { waitUntil: 'commit' });
      assert.equal(await page.locator('dialog.pmodal[open]').count(), 1, `${label}: 창이 아니라 예약 쪽으로 넘어감`);
      await page.locator('dialog.pmodal .pmr').waitFor();
      assert.equal(new URL(page.url()).searchParams.get('event'), id.get('event'), `${label}: 그 일정`);
      assert.equal(await page.locator('dialog.pmodal [name="center_id"]').inputValue(), center ?? id.get('center') ?? '', `${label}: 센터`);
      await page.locator('dialog.pmodal [data-act="close"]:visible').click();
      await page.waitForURL(`${BASE}${at}`);
      await page.waitForFunction(() => !document.querySelector('dialog.pmodal').open);
      assert.deepEqual(errors, []);
      await context.close();
    }
  }
});

test('신청 받는 설명회 · 간담회 · 행사 화면의 아래 고정 단추는 [참석 예약]이고 같은 창 · 지금 시각에 마감 · 끝났으면 [예약하기] · 다른 화면은 그대로 (360)', async () => {
  const bar = (page) => page.locator('[data-bottom-bar] a.bottom-bar__item--primary');
  const text = async (page) => (await bar(page).textContent()).trim();
  for (const [at, id, base] of [
    ['/songdo/notices/231/', EV_OPEN, '/songdo/#reserve'],
    [`/events/${EV_OPEN}/`, EV_OPEN, '/reserve/?center=songdo'],
    [`/songdo/notices/event/${EV_BARE}/`, EV_BARE, '/songdo/#reserve'],
    [`/songdo/notices/event/?id=${EV_BARE}`, EV_BARE, '/songdo/#reserve'],
    [`/events/${EV_HUB}/`, EV_HUB, '/reserve/'],
  ]) {
    const { page, context, errors } = await newPage(360);
    await page.goto(`${BASE}${at}`);
    await page.locator('main article[data-ev-ready="1"]').waitFor();
    assert.equal(await text(page), '참석 예약', at);
    await bar(page).click();
    await page.locator('dialog.pmodal[open] .pmr').waitFor();
    assert.equal(new URL(page.url()).searchParams.get('event'), id, `${at}: 그 일정의 예약 창`);
    assert.equal(await page.locator('dialog.pmodal .pmr__title').textContent(), '참석 예약');
    assert.deepEqual(errors, []);
    await context.close();
    // 일정이 끝난 뒤 시각에 열면(빌드는 신청 받는 중) 브라우저가 [예약하기]로 되돌린다
    const late = await newPage(360);
    await late.page.clock.setFixedTime(new Date('2100-01-01T00:00:00Z'));
    await late.page.goto(`${BASE}${at}`);
    await late.page.locator('main article[data-ev-ready="1"]').waitFor();
    assert.equal(await text(late.page), '예약하기', `${at}: 끝난 뒤`);
    assert.equal(await bar(late.page).getAttribute('href'), base, `${at}: 끝난 뒤 가는 곳`);
    await late.context.close();
  }
  // 목록 위 창으로 일정을 열어도 뒤 화면의 단추는 그대로
  const { page, context } = await newPage(360);
  await page.goto(`${BASE}/songdo/notices/`);
  await settled(page);
  assert.equal(await text(page), '예약하기');
  await page.locator('[data-list] a[href="/songdo/notices/231/"]').first().click();
  await page.locator('dialog.pmodal[open] article[data-ev-ready="1"]').waitFor();
  assert.equal(await text(page), '예약하기', '창 뒤 화면의 단추');
  await context.close();
});

test('/events/ 주소로 연 일정: 제목 위 센터 이름을 누르면 그 센터 첫 화면(PR 367 채점 — 통합 머리에는 센터 소개 · 위치로 가는 메뉴가 없다) · 창에서도 같음 · 통합 일정과 센터 주소에는 링크 없음 · 누르는 자리 44px (360 · 1280)', async () => {
  for (const width of [360, 1280]) {
    const { page, context, errors } = await newPage(width);
    const owner = page.locator('main [data-owner]');
    for (const at of [`/events/${EV_OPEN}/`, `/events/${EV_BARE}/`, `/events/?id=${EV_BARE}`, `/events/view/?id=${EV_OPEN}`]) {
      await page.goto(`${BASE}${at}`);
      await page.locator('main article[data-ev-ready="1"]').waitFor();
      assert.equal(await owner.getAttribute('href'), '/songdo/', `${width} ${at}`);
      assert.equal(await owner.getAttribute('aria-label'), '송도센터 첫 화면', at);
      // 알약 가운데에서 위아래 21px 자리도 이 링크다
      const hit = await owner.evaluate((a) => {
        a.scrollIntoView({ block: 'center' });
        const r = a.getBoundingClientRect();
        return [-21, 0, 21].map((d) => document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2 + d) === a);
      });
      assert.deepEqual(hit, [true, true, true], `${width} ${at}: 누르는 자리 44px`);
      await owner.click();
      await page.waitForURL(`${BASE}/songdo/`);
    }
    // 통합 일정 · 센터 주소로 연 일정은 링크가 아니다
    for (const at of [`/events/${EV_HUB}/`, `/songdo/notices/event/${EV_BARE}/`]) {
      await page.goto(`${BASE}${at}`);
      assert.equal(await page.locator('main [data-owner][href]').count(), 0, at);
    }
    // 통합 일정표에서 창으로 열어도 그 센터로 간다
    await page.goto(`${BASE}/events/`);
    await page.locator(`[data-post-modal] a[href="/events/${EV_OPEN}/"]`).first().click();
    await page.locator('dialog.pmodal[open] [data-owner]').click();
    await page.waitForURL(`${BASE}/songdo/`);
    assert.deepEqual(errors, []);
    await context.close();
  }
});

test('/events/ 주소로 연 일정 하나: 한 센터의 일정도 통합 머리 · [목록으로]는 통합 일정 · 빌드 뒤 올라온 일정(?id=)도 같음 · [예약하기]는 그 센터 · 센터 주소로 연 같은 일정은 센터 머리 (360 · 1280)', async () => {
  for (const width of [360, 1280]) {
    const { page, context, errors } = await newPage(width);
    for (const id of [EV_OPEN, EV_BARE]) {
      await page.goto(`${BASE}/events/${id}/`);
      await hubSees(page, `${width} ${id}`);
    }
    // 빌드 뒤 올라온 일정: 안내 글이 없으면 그 자리에서, 있으면 통합 머리의 글 화면(/events/view/)에서
    await page.goto(`${BASE}/events/?id=${EV_BARE}`);
    await page.locator('#event .post-ev__btn').waitFor();
    assert.equal(new URL(page.url()).pathname, '/events/');
    await hubSees(page, `${width} ?id= 안내 글 없음`);
    await page.goto(`${BASE}/events/?id=${EV_OPEN}`);
    await page.locator('[data-post-article][data-ev-ready="1"]').waitFor();
    assert.equal(new URL(page.url()).pathname + new URL(page.url()).search, `/events/view/?id=${EV_OPEN}`);
    assert.equal(await page.locator('main h1').textContent(), '[가짜] 중등 학부모 간담회 안내');
    assert.equal(await page.locator('main .post__owner').textContent(), '송도센터');
    await hubSees(page, `${width} ?id= 안내 글 있음`);
    await page.goto(`${BASE}/events/view/?id=00000000-0000-0000-0000-000000000000`);
    await page.locator('[data-post-article][data-state="message"]').waitFor();
    // 일정 주소이므로 "글"이 아니라 "일정"이라고 말한다(PR 367 채점)
    assert.match(await page.locator('[data-f="state"]').textContent(), /공개가 끝난 일정일 수 있습니다\.$/);
    assert.equal(await page.locator('main h1').textContent(), '일정을 찾을 수 없습니다');
    assert.equal(await page.locator('main [data-owner]').isVisible(), false);
    // 센터 주소로 연 같은 일정은 센터 그대로
    for (const at of ['/songdo/notices/231/', `/songdo/notices/event/${EV_BARE}/`]) {
      await page.goto(`${BASE}${at}`);
      assert.equal(await centerName(page), '송도센터', at);
      assert.equal(await page.locator('.post__back a, .detail__back a').getAttribute('href'), '/songdo/notices/', at);
    }
    await page.goto(`${BASE}/events/${EV_HUB}/`);
    assert.equal(await page.locator('.site-header').count(), 1, '통합 일정은 통합 머리');
    assert.equal(await page.locator('.post__back a, .detail__back a').getAttribute('href'), '/events/');
    // 통합 일정표에서 창으로 열면 뒤 화면은 통합 — 마감 뒤 "다른 일정"은 통합 일정표
    await page.clock.setFixedTime(new Date('2099-05-14T03:00:00Z'));
    await page.goto(`${BASE}/events/`);
    await page.locator(`[data-post-modal] a[href="/events/${EV_OPEN}/"]`).first().click();
    await page.locator('dialog.pmodal[open] [data-ev="end"] a').waitFor();
    assert.equal(await page.locator('dialog.pmodal [data-ev="end"] a').getAttribute('href'), '/events/', '통합 화면 위 창의 다른 일정');
    assert.deepEqual(errors, []);
    await context.close();
  }
});
