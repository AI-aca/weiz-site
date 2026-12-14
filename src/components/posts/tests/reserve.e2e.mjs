/**
 * 공지 종류 고르기 · 설명회 카드(신청 상태 · 마감일 · [참석 예약]) · 창 안 예약 · 설명회 일정 카드 시험
 * (계획서 Ux8Kd3Rp6Tn2Wq5 묶음 1 남은 것 · 3 · 4, PR #110 채점 경미 지적 3건) — 실제 DB 에 닿지 않는다.
 * 브라우저의 모든 Supabase 요청(/rest/v1/**)을 이 시험이 가로채 가짜 자료(verify/fake-data.mjs)로 답하고,
 * 예약 저장(inquiries POST)은 받은 내용만 적어 두고 201 로 답한다(운영 DB 쓰기 없음).
 *
 * 준비: node scripts/build-fake.mjs
 * 실행: node --test --test-concurrency=1 src/components/posts/tests/reserve.e2e.mjs
 * 캡처: reports/reserve-fake/*.png (SHOTS_DIR 로 바꿈)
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
import { EV_CLOSED, EV_HUB, EV_OPEN, EV_PAST, FAKE_FILES, FAKE_TABLES } from '../../../../verify/fake-data.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
const PORT = Number(process.env.RESERVE_PORT ?? 4397);
const BASE = `http://127.0.0.1:${PORT}`;
const SHOTS = process.env.SHOTS_DIR ?? path.join(ROOT, 'reports', 'reserve-fake');
const DATA = FAKE_TABLES;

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
  const html = await (await fetch(`${BASE}/songdo/notices/231/`)).text();
  assert.ok(html.includes('[가짜]'), '가짜 글 정적 페이지가 없습니다. node scripts/build-fake.mjs 로 먼저 빌드하세요.');
  browser = await chromium.launch();
});

after(async () => {
  await browser?.close();
  server?.kill();
});

/** posts: 받은 예약(inquiries POST 본문). reject: 예약 저장을 DB 거절 문구로 실패시킨다. */
async function open(pathname, width = 360, { data = DATA, js = true, reject = null } = {}) {
  const context = await browser.newContext({
    viewport: { width, height: 800 },
    isMobile: width < 1024,
    hasTouch: width < 1024,
    locale: 'ko-KR',
    javaScriptEnabled: js,
  });
  const posts = [];
  const requests = [];
  await context.route('**/rest/v1/**', async (route) => {
    const req = route.request();
    requests.push(`${req.method()} ${req.url()}`);
    if (req.method() === 'POST') {
      posts.push({ url: req.url(), body: JSON.parse(req.postData() ?? 'null') });
      if (reject) return route.fulfill({ status: 400, json: { code: 'P0001', message: reject } });
      return route.fulfill({ status: 201, body: '' });
    }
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
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(BASE + pathname);
  return { page, errors, context, posts, requests };
}

async function axe(page, label) {
  // 창이 열리는 움직임(투명도) 중에 재면 글자 대비가 낮게 잡힌다(채점 #113 막음 2) — 움직임이 끝난 뒤 잰다
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => undefined))));
  const result = await new AxeBuilder({ page }).analyze();
  assert.deepEqual(result.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).slice(0, 3).join(', ')}`), [], `${label}: axe 위반`);
}

async function shot(page, file, fullPage = false) {
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished)));
  await page.screenshot({ path: path.join(SHOTS, file), fullPage });
}

const noHScroll = (page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
const settle = (page) => page.waitForFunction(() => !document.querySelector('[data-list][aria-busy]')).then(() => page.waitForLoadState('networkidle'));
const dialogOpen = (page) => page.evaluate(() => Boolean(document.querySelector('dialog.pmodal')?.open));
const reserveReady = (page) => page.waitForFunction(() => document.querySelector('dialog.pmodal .pmr'));
const card = (page, title) => page.locator('[data-list] > li.pcard', { has: page.locator('[data-slot="title"]', { hasText: title }) });
/** 보이는 칸 이름표(창 안 예약 양식) */
const visibleLabels = (page) =>
  page.locator('dialog.pmodal .bf-form .bf-label').evaluateAll((ls) => ls.filter((l) => l.getClientRects().length > 0).map((l) => l.textContent.replace(/\s+/g, ' ').trim()));

async function fillPerson(page) {
  const d = page.locator('dialog.pmodal');
  await d.locator('[name="student_name"]').fill('가짜학생');
  await d.locator('[name="school"]').fill('[가짜]가람중');
  await d.locator('[name="grade"]').selectOption('중1');
  await d.locator('[name="parent_phone"]').fill('010-0000-0000');
  await d.locator('[name="privacy_agreed"]').check();
}

test('공지 종류 고르기: 실제 있는 종류만 칩 · 고르면 그 종류만(빌드 목록 · 최신 조회 모두) · 360 · 768 · 1280', async () => {
  for (const width of [360, 768, 1280]) {
    const { page, errors, context, requests } = await open('/songdo/notices/', width);
    await settle(page);
    const chips = page.locator('nav[aria-label="공지사항 종류"] a');
    assert.deepEqual(await chips.allTextContents().then((t) => t.map((s) => s.trim())), ['전체', '설명회·행사', '소식지', '학급 안내', '일반 공지']);
    assert.equal(await chips.first().getAttribute('aria-current'), 'true');
    for (const c of await chips.all()) assert.ok((await c.boundingBox()).height >= 44, '칩 터치 44px');
    await shot(page, `notice-kinds-all-${width}.png`);

    await chips.filter({ hasText: '설명회·행사' }).click();
    await page.waitForURL(/\?kind=event$/);
    await settle(page);
    const titles = await page.locator('[data-list] [data-slot="title"]').allTextContents();
    assert.deepEqual(titles.sort(), ['[가짜] 5개 센터 통합 설명회 안내', '[가짜] 마감된 설명회 안내', '[가짜] 중등 학부모 간담회 안내', '[가짜] 지난 행사 안내'].sort());
    assert.equal(await chips.filter({ hasText: '설명회·행사' }).getAttribute('aria-current'), 'true');
    assert.ok(requests.some((u) => /posts\?.*template=eq\.event_notice/.test(decodeURIComponent(u))), '최신 조회도 종류로 거른다');
    assert.equal(await noHScroll(page), true);
    await axe(page, `종류 고르기 ${width}`);
    await shot(page, `notice-kinds-event-${width}.png`, true);
    assert.deepEqual(errors, []);
    await context.close();
  }
  // 일반 공지: 따로 칩이 있는 틀이 아닌 글(틀 없음 · 일반 공지 틀)
  const { page, context } = await open('/songdo/notices/?kind=general', 360);
  await settle(page);
  const kinds = await page.locator('[data-list] > li').evaluateAll((lis) => lis.map((li) => li.dataset.kind));
  assert.ok(kinds.length > 0 && kinds.every((k) => k === 'general'), kinds.join(','));
  assert.ok(await page.locator('[data-list] [data-slot="title"]', { hasText: '[가짜] 송도 공지' }).count());
  await context.close();
});

test('설명회 안내 글 카드: 신청 받는 중 · 마감일 + [참석 예약] · 마감 · 끝난 행사는 단추 없음 · 360 · 768 · 1280', async () => {
  for (const width of [360, 768, 1280]) {
    const { page, errors, context } = await open('/songdo/notices/?kind=event', width);
    await settle(page);
    const open_ = card(page, '[가짜] 중등 학부모 간담회 안내');
    assert.match(await open_.locator('[data-slot="ev-state"]').textContent(), /^신청 받는 중 · 5월 13일\([일월화수목금토]\) 마감$/);
    const btn = open_.locator('[data-slot="ev-reserve"]');
    assert.equal(await btn.isVisible(), true);
    assert.equal(await btn.getAttribute('href'), `/reserve/?type=event&event=${EV_OPEN}&center=songdo`);
    assert.ok((await btn.boundingBox()).height >= 44);
    const closed = card(page, '[가짜] 마감된 설명회 안내');
    assert.equal(await closed.locator('[data-slot="ev-state"]').textContent(), '신청 마감');
    assert.equal(await closed.locator('[data-slot="ev-reserve"]').isVisible(), false);
    const past = card(page, '[가짜] 지난 행사 안내');
    assert.equal(await past.locator('[data-slot="ev-state"]').textContent(), '마감 · 끝난 행사');
    assert.equal(await past.locator('[data-slot="ev-reserve"]').isVisible(), false);
    // 통합 설명회(센터 없음): 신청 받는 중, 예약 주소에 센터를 넣지 않는다(창이 화면의 센터로 채운다)
    assert.equal(await card(page, '[가짜] 5개 센터 통합 설명회 안내').locator('[data-slot="ev-reserve"]').getAttribute('href'), `/reserve/?type=event&event=${EV_HUB}`);
    await shot(page, `event-cards-${width}.png`, true);
    assert.deepEqual(errors, []);
    await context.close();
  }
  // 빌드 HTML 에도 상태가 있다(스크립트 전)
  const html = await (await fetch(`${BASE}/songdo/notices/`)).text();
  assert.ok(html.includes('신청 마감') && html.includes('마감 · 끝난 행사'), '빌드 때 카드 상태');
});

test('카드 [참석 예약] → 같은 창에 짧은 예약 양식(설명회 · 센터 미리 채움, 꼭 필요한 칸만) → 제출 → 같은 창 접수 안내 · 360 · 768 · 1280', async () => {
  for (const width of [360, 768, 1280]) {
    const { page, errors, context, posts } = await open('/songdo/notices/?kind=event', width);
    await settle(page);
    const y = await page.evaluate(() => window.scrollY);
    await card(page, '[가짜] 중등 학부모 간담회 안내').locator('[data-slot="ev-reserve"]').click();
    await reserveReady(page);
    assert.equal(await dialogOpen(page), true);
    assert.equal(new URL(page.url()).pathname + new URL(page.url()).search, `/reserve/?type=event&event=${EV_OPEN}&center=songdo`);
    assert.equal(await page.locator('dialog.pmodal #pmodal-title').textContent(), '참석 예약');
    assert.equal(await page.evaluate(() => document.activeElement?.id), 'pmodal-title');
    // 미리 채운 설명회 · 센터
    const facts = await page.locator('dialog.pmodal .pmr__event').textContent();
    assert.ok(facts.includes('[가짜] 중등 학부모 간담회') && facts.includes('[가짜] 송도센터 세미나실'), facts);
    assert.match(await page.locator('dialog.pmodal .pmr__lead').textContent(), /송도센터로 예약됩니다/);
    // 세 예약 화면과 같은 칸 · 순서에서 누른 단추로 정해진 것(종류 · 설명회 · 센터)만 위 글로. 날짜 · 시간 · 상담 방식 · 궁금한 점은 설명회 참석이라 숨김
    assert.deepEqual(await visibleLabels(page), ['과목', '학생 이름', '학교', '학년', '학부모 연락처']);
    assert.equal(await page.locator('dialog.pmodal [name="privacy_agreed"]').isVisible(), true);
    assert.match(await page.locator('dialog.pmodal [data-consent-corp]').first().textContent(), /송도/);
    assert.equal(await noHScroll(page), true);
    await axe(page, `창 안 예약 열림 ${width}`);
    await shot(page, `reserve-open-${width}.png`);

    // 빈 칸 제출: 오류는 칸 아래, 첫 오류 칸에 초점
    await page.evaluate(() => new Promise((r) => setTimeout(r, 3100))); // 스팸 1단계(3초) 지나기
    await page.locator('dialog.pmodal [data-submit]').click();
    assert.equal(await page.locator('dialog.pmodal [data-error-for="student_name"]').isVisible(), true);
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('name')), 'student_name');
    await shot(page, `reserve-errors-${width}.png`);

    await fillPerson(page);
    await shot(page, `reserve-filled-${width}.png`);
    await page.locator('dialog.pmodal [data-submit]').click();
    await page.locator('dialog.pmodal [data-booking-result]:not([hidden])').waitFor();
    assert.equal(posts.length, 1, '예약 저장 요청 한 번');
    assert.match(posts[0].url, /\/rest\/v1\/inquiries/);
    assert.deepEqual(posts[0].body, {
      center_id: 'songdo',
      kind: 'event',
      event_id: EV_OPEN,
      subject: 'math',
      method: null,
      preferred_date: null,
      preferred_time: null,
      student_name: '가짜학생',
      school: '[가짜]가람중',
      grade: '중1',
      parent_phone: '01000000000',
      message: null,
      privacy_agreed: true,
    });
    assert.match(await page.locator('dialog.pmodal [data-booking-result]').textContent(), /예약이 접수되었습니다\.[\s\S]*송도센터/);
    assert.equal(await page.evaluate(() => document.activeElement?.matches('[data-booking-result]')), true, '접수 안내로 초점');
    await axe(page, `창 안 예약 접수 ${width}`);
    await shot(page, `reserve-done-${width}.png`);

    // [닫기] → 목록 그대로
    await page.locator('dialog.pmodal [data-booking-result] [data-act="close"]').click();
    await page.waitForFunction(() => !document.querySelector('dialog.pmodal')?.open);
    assert.equal(new URL(page.url()).pathname + new URL(page.url()).search, '/songdo/notices/?kind=event');
    assert.equal(await page.evaluate(() => window.scrollY), y);
    assert.deepEqual(errors, []);
    await context.close();
  }
});

test('바로 보기 창 안 [참석 예약] · [진단 테스트 예약] → 같은 창 예약 · 뒤로 가기는 보던 글로 · 진단 테스트는 날짜 · 시간 칸', async () => {
  const { page, errors, context, posts } = await open('/songdo/notices/', 390);
  await settle(page);
  await page.locator('[data-list] a[href="/songdo/notices/231/"]').click();
  await page.waitForFunction(() => document.querySelector('dialog.pmodal [data-post-article]'));
  await page.locator('dialog.pmodal .post-ev__btn').click();
  await reserveReady(page);
  assert.equal(new URL(page.url()).pathname, '/reserve/');
  assert.equal(await page.locator('dialog.pmodal #pmodal-title').textContent(), '참석 예약');
  await page.goBack();
  await page.waitForFunction(() => document.querySelector('dialog.pmodal [data-post-article]'));
  assert.equal(new URL(page.url()).pathname, '/songdo/notices/231/', '뒤로 가기 = 보던 글');
  assert.equal(await dialogOpen(page), true);
  await page.goBack();
  await page.waitForFunction(() => !document.querySelector('dialog.pmodal')?.open);
  assert.equal(new URL(page.url()).pathname, '/songdo/notices/');

  // 일반 공지 글의 [진단 테스트 예약]
  await page.locator('[data-list] a[href="/songdo/notices/202/"]').click();
  await page.waitForFunction(() => document.querySelector('dialog.pmodal [data-post-article]'));
  await page.locator('dialog.pmodal .post__cta a').click();
  await reserveReady(page);
  assert.equal(await page.locator('dialog.pmodal #pmodal-title').textContent(), '진단 테스트 예약');
  assert.deepEqual(await visibleLabels(page), ['과목', '학생 이름', '학교', '학년', '학부모 연락처', '희망 날짜', '희망 시간', '관심 분야 (선택)']);
  assert.equal(await page.locator('dialog.pmodal .pmr__event').count(), 0);
  await axe(page, '창 안 진단 테스트 예약 390');
  await shot(page, 'reserve-test-390.png');
  await page.evaluate(() => new Promise((r) => setTimeout(r, 3100)));
  await fillPerson(page);
  const d = page.locator('dialog.pmodal');
  const day = await page.evaluate(() => {
    const t = new Date(Date.now() + 3 * 86400000);
    return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`;
  });
  await d.locator('[name="preferred_date"]').fill(day);
  await d.locator('[data-submit]').click();
  await d.locator('[data-booking-result]:not([hidden])').waitFor();
  assert.equal(posts.length, 1);
  assert.equal(posts[0].body.kind, 'test');
  assert.equal(posts[0].body.center_id, 'songdo');
  assert.equal(posts[0].body.event_id, null);
  assert.equal(posts[0].body.preferred_date, day);
  assert.equal(posts[0].body.preferred_time, '평일 14:00–16:00');
  assert.deepEqual(errors, []);
  await context.close();
});

test('창 안 예약: 통합 설명회는 통합 화면에서 센터를 고른다 · DB 거절(마감)은 까닭 안내 · 마감 설명회 주소는 양식 대신 안내', async () => {
  // 통합 공지 목록 → 통합 설명회 [참석 예약]: 센터 칸이 보이고 고르지 않으면 오류
  let r = await open('/notices/', 360, { reject: '신청이 마감된 설명회입니다.' });
  await settle(r.page);
  await card(r.page, '[가짜] 5개 센터 통합 설명회 안내').locator('[data-slot="ev-reserve"]').click();
  await reserveReady(r.page);
  assert.deepEqual(await visibleLabels(r.page), ['센터', '과목', '학생 이름', '학교', '학년', '학부모 연락처']);
  await r.page.evaluate(() => new Promise((res) => setTimeout(res, 3100)));
  await fillPerson(r.page);
  await r.page.locator('dialog.pmodal [data-submit]').click();
  assert.equal(await r.page.locator('dialog.pmodal [data-error-for="center_id"]').isVisible(), true);
  assert.equal(r.posts.length, 0);
  await r.page.locator('dialog.pmodal [name="center_id"]').selectOption('cheongna');
  assert.match(await r.page.locator('dialog.pmodal [data-consent-corp]').first().textContent(), /청라/);
  await r.page.locator('dialog.pmodal [data-submit]').click();
  await r.page.locator('dialog.pmodal [data-submit-error]:not([hidden])').waitFor();
  assert.equal(r.posts[0].body.center_id, 'cheongna');
  assert.match(await r.page.locator('dialog.pmodal [data-submit-reason]').textContent(), /지금 신청할 수 없습니다/);
  await shot(r.page, 'reserve-rejected-360.png');
  assert.deepEqual(r.errors, []);
  await r.context.close();

  // 신청 마감 · 끝난 일정 주소로 창을 열면(카드에는 단추가 없지만 기록 · 다른 화면에서) 양식 대신 안내
  for (const id of [EV_CLOSED, EV_PAST]) {
    r = await open('/songdo/notices/', 360);
    await settle(r.page);
    await r.page.evaluate((href) => {
      const a = document.createElement('a');
      a.href = href;
      a.textContent = '시험 링크';
      document.querySelector('[data-list] > li')?.append(a);
      a.click();
    }, `/reserve/?type=event&event=${id}&center=songdo`);
    await reserveReady(r.page);
    assert.equal(await r.page.locator('dialog.pmodal .bf-form').count(), 0);
    assert.match(await r.page.locator('dialog.pmodal .pmr__closed').textContent(), /지금 신청할 수 없습니다/);
    await r.context.close();
  }
});

test('스크립트가 없으면 카드 [참석 예약]은 예약 화면으로 그냥 이동', async () => {
  const { page, context } = await open('/songdo/notices/', 360, { js: false });
  await card(page, '[가짜] 중등 학부모 간담회 안내').locator('[data-slot="ev-reserve"]').click();
  await page.waitForURL(/\/reserve\/\?type=event/);
  assert.equal(await page.locator('[data-booking-form]').isVisible(), true);
  await context.close();
});

test('설명회 일정(/events/ · 통합 메인): 카드 + 상태 · 마감일 · [참석 예약] · 카드 → 바로 보기 창(상세) · 창 안 예약 · 360 · 768 · 1280', async () => {
  for (const width of [360, 768, 1280]) {
    const { page, errors, context } = await open('/events/', width);
    await page.locator('[data-event-list][data-loaded="1"] .events__card').first().waitFor({ timeout: 10_000 });
    const cards = page.locator('#events .events__card');
    const states = await cards.locator('.events__state').allTextContents();
    assert.equal(states.length, 3, '다가오는 일정 3개(지난 일정 제외)');
    assert.match(states[0], /^신청 받는 중 · 5월 13일/);
    assert.equal(states[1], '신청 마감');
    assert.equal(states[2], '신청 받는 중');
    assert.deepEqual(await cards.locator('.events__kind').allTextContents(), ['간담회', '설명회', '설명회']);
    assert.equal(await cards.nth(1).locator('.events__reserve').isVisible(), false, '마감은 단추 없음');
    assert.equal(await noHScroll(page), true);
    await axe(page, `설명회 카드 ${width}`);
    await shot(page, `events-cards-${width}.png`, true);

    // 카드 → 같은 화면 위 창에 상세(정적 상세 주소)
    await cards.first().locator('.events__item').click();
    await page.waitForFunction(() => document.querySelector('dialog.pmodal [data-event-detail]')?.dataset.evReady === '1');
    assert.equal(new URL(page.url()).pathname, `/events/${EV_OPEN}/`);
    assert.equal(await page.locator('dialog.pmodal #pmodal-title').textContent(), '[가짜] 중등 학부모 간담회');
    assert.equal(await page.locator('[id="event"]').count(), 1, '상세 id 가 겹치지 않음');
    await axe(page, `설명회 상세 창 ${width}`);
    await shot(page, `events-modal-${width}.png`);
    await page.locator('dialog.pmodal [data-reserve-link]').click();
    await reserveReady(page);
    assert.equal(await page.locator('dialog.pmodal #pmodal-title').textContent(), '참석 예약');
    await shot(page, `events-modal-reserve-${width}.png`);
    await page.goBack();
    await page.waitForFunction(() => document.querySelector('dialog.pmodal [data-event-detail]'));
    await page.locator('dialog.pmodal .detail__back').click();
    await page.waitForFunction(() => !document.querySelector('dialog.pmodal')?.open);
    assert.equal(new URL(page.url()).pathname, '/events/');

    // 카드의 [참석 예약]은 바로 예약 양식
    await cards.first().locator('.events__reserve').click();
    await reserveReady(page);
    assert.match(await page.locator('dialog.pmodal .pmr__lead').textContent(), /송도센터로 예약됩니다/);
    assert.deepEqual(errors, []);
    await context.close();
  }
  // 통합 메인 #events: 스크립트가 그린 카드에도 모양(events-card.css)과 상태
  const { page, errors, context } = await open('/', 390);
  await page.locator('#events').scrollIntoViewIfNeeded();
  await page.locator('[data-event-list][data-loaded="1"] .events__card').first().waitFor({ timeout: 10_000 });
  assert.equal(await page.locator('#events .events__reserve').first().isVisible(), true);
  assert.equal(await page.locator('#events .events__foot').first().evaluate((p) => getComputedStyle(p).display), 'flex');
  await page.locator('#events').screenshot({ path: path.join(SHOTS, 'hub-events-390.png') });
  assert.deepEqual(errors, []);
  await context.close();
});

test('채점 #110 경미 2 · 3: 768 3열 남색 칸 높이(긴 제목 세 줄) · 1280 창 대표 이미지 높이 상한', async () => {
  const LONG = '[가짜] 아주 긴 공지 제목 — 세 줄까지 차는 제목으로 768 폭 3열 남색 칸에서 종류 글자가 잘리지 않는지 보는 시험 글자입니다';
  const data = { ...DATA, posts: DATA.posts.map((p) => (p.id === 201 ? { ...p, title: LONG } : p)) };
  for (const width of [360, 768, 1280]) {
    const { page, context } = await open('/songdo/', width, { data });
    await page.locator('#notice').scrollIntoViewIfNeeded();
    await page.waitForFunction((t) => [...document.querySelectorAll('#notice [data-slot="tile-title"]')].some((e) => e.textContent === t), LONG);
    const m = await page.locator('#notice [data-list] > li').first().evaluate((li) => {
      const tile = li.querySelector('.pcard__tile');
      const kind = li.querySelector('.pcard__tile-kind');
      const t = tile.getBoundingClientRect();
      const k = kind.getBoundingClientRect();
      return { h: t.height, kindInside: k.top >= t.top - 0.5 };
    });
    assert.ok(m.h >= 148, `${width}: 남색 칸 높이 ${m.h}`);
    assert.equal(m.kindInside, true, `${width}: 종류 글자가 칸 위로 잘림`);
    await page.locator('#notice').screenshot({ path: path.join(SHOTS, `center-notices-long-${width}.png`) });
    await context.close();
  }
  for (const width of [1280, 360]) {
    const { page, context } = await open('/songdo/stories/', width);
    await settle(page);
    await page.locator('[data-list] a[href="/songdo/stories/101/"]').click();
    await page.waitForFunction(() => document.querySelector('dialog.pmodal [data-post-article]'));
    // 높이만 줄이고 폭은 본문 칸 그대로(폭이 3:2 로 줄어들지 않게 — 그림은 잘라 채운다)
    const m = await page.locator('dialog.pmodal .post__cover:not([hidden])').first().evaluate((f) => {
      const r = f.getBoundingClientRect();
      const img = f.querySelector('img');
      const p = getComputedStyle(f.parentElement);
      const inner = f.parentElement.getBoundingClientRect().width - parseFloat(p.paddingLeft) - parseFloat(p.paddingRight);
      return { h: r.height, w: r.width, body: inner, fit: img ? getComputedStyle(img).objectFit : '' };
    });
    if (width === 1280) {
      assert.ok(m.h <= 320.5, `1280 창 대표 이미지 높이 ${m.h}`);
      assert.ok(m.w >= m.body - 1, `1280 대표 이미지 폭이 줄었음 ${m.w} < ${m.body}`);
      assert.equal(m.fit, 'cover');
    } else assert.ok(Math.abs(m.h - (m.w * 2) / 3) < 2, `360 은 그대로(3:2) ${m.w}×${m.h}`);
    await shot(page, `modal-cover-${width}.png`);
    await context.close();
  }
});

test('채점 #110 경미 1: 기록(history.state)에 창으로 열 수 없는 주소가 있으면 뒤로 · 앞으로 가기에 창을 열지 않음', async () => {
  const { page, errors, context, requests } = await open('/songdo/notices/', 390);
  await settle(page);
  // 창 스크립트를 한 번 받아 두고(카드 열고 닫기) 엉뚱한 기록을 만든다
  await page.locator('[data-list] a[href="/songdo/notices/202/"]').click();
  await page.waitForFunction(() => document.querySelector('dialog.pmodal [data-post-article]'));
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !document.querySelector('dialog.pmodal')?.open);
  await page.evaluate(() => {
    history.pushState({ pmodal: '//evil.example/x/' }, '', location.href);
    history.pushState({ pmodal: '/songdo/notices/abc/' }, '', location.href);
    history.pushState({}, '', location.href);
  });
  await page.goBack();
  await page.goBack();
  await page.waitForTimeout(300);
  assert.equal(await dialogOpen(page), false);
  assert.ok(!requests.some((u) => u.includes('evil.example')));
  assert.equal(new URL(page.url()).pathname, '/songdo/notices/');
  assert.deepEqual(errors, []);
  await context.close();
});

test('창 안 설명회 상세의 "안내 글 보기"는 같은 창에서 안내 글로(주소 바꿔 끼움 · 뒤로 가기 한 번이면 목록)', async () => {
  const { page, errors, context } = await open('/events/', 1280);
  await page.locator('[data-event-list][data-loaded="1"] .events__card').first().waitFor({ timeout: 10_000 });
  await page.locator('#events .events__card').first().locator('.events__item').click();
  await page.waitForFunction(() => document.querySelector('dialog.pmodal [data-event-detail]'));
  assert.ok((await page.locator('dialog.pmodal [data-event-detail]').evaluate((a) => parseFloat(getComputedStyle(a).paddingTop))) >= 24, '창 안 상세 위 여백');
  await page.locator('dialog.pmodal [data-notice-link]').click();
  await page.waitForFunction(() => document.querySelector('dialog.pmodal [data-post-article]'));
  assert.equal(new URL(page.url()).pathname, '/songdo/notices/231/');
  await page.goBack();
  await page.waitForFunction(() => !document.querySelector('dialog.pmodal')?.open);
  assert.equal(new URL(page.url()).pathname, '/events/');
  assert.deepEqual(errors, []);
  await context.close();
});

test('채점 #113 막음 1: 종류를 골라 거른 목록에서 창의 이전 · 다음은 보이는 카드 사이만 · 처음 · 끝에서 반대쪽 단추 꺼짐 · 글 아래 링크도 같게', async () => {
  for (const width of [360, 1280]) {
    const { page, errors, context } = await open('/songdo/notices/?kind=event', width);
    await settle(page);
    const order = await page.locator('[data-list] > li a[data-slot="link"]').evaluateAll((as) => as.map((a) => a.getAttribute('href')));
    assert.ok(order.length >= 3, order.join(','));
    const prevBtn = page.locator(width < 1024 ? 'dialog.pmodal .pmodal__step [data-act="prev"]' : 'dialog.pmodal .pmodal__side--prev');
    const nextBtn = page.locator(width < 1024 ? 'dialog.pmodal .pmodal__step [data-act="next"]' : 'dialog.pmodal .pmodal__side--next');
    const here = () => new URL(page.url()).pathname;
    const shown = (p) => page.waitForFunction((t) => location.pathname === t && document.querySelector('dialog.pmodal [data-post-article]'), p);
    const navHrefs = () =>
      page.locator('dialog.pmodal .post__nav a:not([hidden])').evaluateAll((as) => as.map((a) => new URL(a.href).pathname));

    // 가운데 카드: 이전 = 아래 카드, 다음 = 위 카드(목록은 최신이 위)
    await page.locator(`[data-list] a[href="${order[1]}"]`).click();
    await shown(order[1]);
    assert.equal(await prevBtn.isEnabled(), true);
    assert.equal(await nextBtn.isEnabled(), true);
    for (const h of await navHrefs()) assert.ok(order.includes(h), `글 아래 링크 ${h} 가 거른 목록 밖`);
    await nextBtn.click();
    await shown(order[0]);
    assert.equal(await nextBtn.isEnabled(), false, '맨 위 카드: 다음 꺼짐');
    assert.equal(await prevBtn.isEnabled(), true);
    await shot(page, `filtered-step-first-${width}.png`);

    // 끝까지 이전으로: 모두 거른 목록 안, 맨 아래에서 이전 꺼짐
    for (let i = 1; i < order.length; i += 1) {
      if (width < 1024) await prevBtn.click();
      else await page.keyboard.press('ArrowLeft');
      await shown(order[i]);
      assert.ok(order.includes(here()));
    }
    assert.equal(await prevBtn.isEnabled(), false, '맨 아래 카드: 이전 꺼짐');
    assert.equal(await nextBtn.isEnabled(), true);
    for (const h of await navHrefs()) assert.ok(order.includes(h), `글 아래 링크 ${h} 가 거른 목록 밖`);
    await shot(page, `filtered-step-last-${width}.png`);
    await page.goBack();
    await page.waitForFunction(() => !document.querySelector('dialog.pmodal')?.open);
    assert.equal(new URL(page.url()).search, '?kind=event');
    assert.deepEqual(errors, []);
    await context.close();
  }
});

test('채점 #113 권고 1: 예약 양식 창의 위 막대는 [닫기]만(이전 · 다음 · 공유 · 인쇄 감춤), 글 창은 그대로 · 360 · 1280', async () => {
  for (const width of [360, 1280]) {
    const { page, errors, context } = await open('/songdo/notices/?kind=event', width);
    await settle(page);
    await card(page, '[가짜] 중등 학부모 간담회 안내').locator('[data-slot="ev-reserve"]').click();
    await reserveReady(page);
    const visible = () =>
      page.locator('dialog.pmodal .pmodal__bar button, dialog.pmodal .pmodal__side').evaluateAll((bs) => bs.filter((b) => b.getClientRects().length > 0).map((b) => b.textContent.trim()));
    assert.deepEqual(await visible(), ['닫기']);
    await axe(page, `예약 창 위 막대 ${width}`);
    await shot(page, `reserve-bar-${width}.png`);
    await page.locator('dialog.pmodal .pmodal__btn--close').click();
    await page.waitForFunction(() => !document.querySelector('dialog.pmodal')?.open);
    await page.locator('[data-list] a[data-slot="link"]').first().click();
    await page.waitForFunction(() => document.querySelector('dialog.pmodal [data-post-article]'));
    assert.ok((await visible()).includes('공유'), '글 창은 공유 · 인쇄 그대로');
    assert.deepEqual(errors, []);
    await context.close();
  }
});

/**
 * 창 안 예약 = 세 예약 화면과 같은 칸 · 순서 · 2열 짝(원장님 지적 2026-12-14 "팝업 예약까지 제각각").
 * 단추로 정해진 것(예약 종류 · 설명회 · 센터)만 빠지고, 남은 칸의 줄(짝)은 /reserve/ 와 같다. 접수 안내 · 오류 · 동의문 글자도 같다.
 */
/** 보이는 칸을 화면 줄(위치)로 묶은 이름표 목록 — 같은 줄에 둘이면 2열 짝 */
const rowsOf = (page, scope) =>
  page.locator(`${scope} .bf-form`).evaluate((form) => {
    const rows = new Map();
    for (const f of form.querySelectorAll(':scope > .bf-field')) {
      if (f.getClientRects().length === 0) continue;
      const top = Math.round(f.getBoundingClientRect().top);
      const names = [...f.querySelectorAll('.bf-label')].map((l) => (l.firstChild?.textContent ?? '').trim());
      rows.set(top, [...(rows.get(top) ?? []), ...names]);
    }
    return [...rows.entries()].sort((a, b) => a[0] - b[0]).map(([, v]) => v);
  });
const textOf = (page, sel) => page.locator(sel).first().evaluate((el) => el.textContent.replace(/\s+/g, ' ').trim());

const POPUPS = [
  {
    name: 'notice-card',
    kind: 'event',
    from: '/songdo/notices/?kind=event',
    click: (page) => card(page, '[가짜] 중등 학부모 간담회 안내').locator('[data-slot="ev-reserve"]').click(),
  },
  {
    name: 'events-list',
    kind: 'event',
    from: '/events/',
    click: async (page) => {
      await page.locator('[data-event-list][data-loaded="1"] .events__card').first().waitFor({ timeout: 10_000 });
      await page.locator('#events .events__card').first().locator('.events__reserve').click();
    },
  },
  {
    name: 'post-test',
    kind: 'test',
    from: '/songdo/notices/',
    click: async (page) => {
      await page.locator('[data-list] a[href="/songdo/notices/202/"]').click();
      await page.waitForFunction(() => document.querySelector('dialog.pmodal [data-post-article]'));
      await page.locator('dialog.pmodal .post__cta a').click();
    },
  },
];

test('창 안 예약 3종: 세 예약 화면과 같은 칸 · 순서 · 2열 짝 · 접수 안내 · 오류 · 동의문 글자 · 360 · 1440', async () => {
  for (const width of [360, 1440]) {
    for (const p of POPUPS) {
      const { page, errors, context, posts } = await open(p.from, width);
      await settle(page);
      await p.click(page);
      await reserveReady(page);
      const popupRows = await rowsOf(page, 'dialog.pmodal');
      await shot(page, `popup-${p.name}-${width}.png`);

      // 같은 센터 · 종류의 /reserve/ 화면
      const ref = await open(`/reserve/?type=${p.kind}&center=songdo`, width);
      await ref.page.locator('#reserve').scrollIntoViewIfNeeded();
      const fixed = new Set(['예약 종류', '설명회·간담회 선택', '센터']);
      const want = (await rowsOf(ref.page, '#reserve'))
        .map((r) => r.filter((n) => !fixed.has(n)))
        .filter((r) => r.length > 0);
      assert.deepEqual(popupRows, want, `${p.name} ${width}: 창 안 칸 줄이 /reserve/ 와 다름`);
      if (width >= 768) assert.ok(popupRows.some((r) => r.join() === '학생 이름,학교,학년'), `${p.name} ${width}: 2열 짝(학생 이름 | 학교 · 학년)`);

      // 동의문 · 빈 칸 오류 글자
      assert.equal(await textOf(page, 'dialog.pmodal .bf-consent'), await textOf(ref.page, '#reserve .bf-consent'), `${p.name}: 동의문`);
      await page.evaluate(() => new Promise((r) => setTimeout(r, 3100)));
      await ref.page.evaluate(() => new Promise((r) => setTimeout(r, 3100)));
      await page.locator('dialog.pmodal [data-submit]').click();
      await ref.page.locator('#reserve [data-submit]').click();
      for (const name of ['student_name', 'school', 'parent_phone', 'privacy_agreed']) {
        assert.equal(
          await textOf(page, `dialog.pmodal [data-error-for="${name}"]`),
          await textOf(ref.page, `#reserve [data-error-for="${name}"]`),
          `${p.name}: ${name} 오류 글자`,
        );
      }
      // 관심 분야: 진단 테스트 · 상담은 보이고 저장, 설명회 참석은 칸 · 동의문 수집 항목 모두 숨김(원장님 결정 2026-12-14)
      await fillPerson(page);
      const msgItem = page.locator('dialog.pmodal .bf-terms [data-when="notevent"]');
      if (p.kind === 'event') {
        assert.equal(await page.locator('dialog.pmodal .bf-interest').isHidden(), true);
        assert.equal(await msgItem.evaluate((el) => el.hidden), true);
        // 동의문 수집 항목도 받는 칸과 같게: 희망 날짜·시간 빠짐
        assert.equal(await page.locator('dialog.pmodal .bf-terms [data-when="schedule"]').evaluate((el) => el.hidden), true);
      } else {
        assert.equal(await msgItem.evaluate((el) => el.hidden), false);
        assert.equal(await page.locator('dialog.pmodal .bf-terms [data-when="schedule"]').evaluate((el) => el.hidden), false);
        await page.locator('dialog.pmodal .bf-chip', { hasText: '고입 준비' }).click();
        await page.locator('dialog.pmodal .bf-chip', { hasText: '기타' }).click();
        await page.locator('dialog.pmodal [name="interest_other"]').fill('[가짜] 기타 분야');
      }
      if (p.kind === 'test') {
        const day = await page.evaluate(() => {
          const t = new Date(Date.now() + 3 * 86400000);
          return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`;
        });
        await page.locator('dialog.pmodal [name="preferred_date"]').fill(day);
      }
      await page.locator('dialog.pmodal [data-submit]').click();
      await page.locator('dialog.pmodal [data-booking-result]:not([hidden])').waitFor();
      assert.equal(posts.length, 1);
      assert.equal(posts[0].body.center_id, 'songdo');
      assert.equal(posts[0].body.kind, p.kind);
      assert.equal(posts[0].body.message, p.kind === 'event' ? null : '관심 분야: 고입 준비 / 기타: [가짜] 기타 분야');
      // 접수 안내 글자(단추 줄 [닫기] ↔ [홈으로] 은 뺌)
      for (const sel of ['.bf-result__title', '.bf-result__body']) {
        assert.equal(await textOf(page, `dialog.pmodal ${sel}`), await textOf(ref.page, `#reserve ${sel}`), `${p.name}: ${sel}`);
      }
      await shot(page, `popup-${p.name}-done-${width}.png`);
      assert.deepEqual(errors, []);
      assert.deepEqual(ref.errors, []);
      await ref.context.close();
      await context.close();
    }
  }
});

test('창 안 예약이 뜬 채 새로 고침 → 독립 예약 화면에 같은 종류 · 센터 · 설명회가 골라져 있다', async () => {
  for (const p of POPUPS) {
    const { page, errors, context } = await open(p.from, 390);
    await settle(page);
    await p.click(page);
    await reserveReady(page);
    const url = new URL(page.url());
    assert.equal(url.pathname, '/reserve/');
    await page.reload();
    await page.waitForLoadState('networkidle');
    assert.equal(await dialogOpen(page), false, `${p.name}: 새로 고침은 창이 아닌 화면`);
    assert.equal(await page.locator('h1#reserve-title').count(), 1, `${p.name}: 독립 예약 화면 h1`);
    const f = page.locator('#reserve [data-booking-form]');
    assert.equal(await f.locator('[name="kind"]').inputValue(), p.kind, `${p.name}: 종류`);
    assert.equal(await f.locator('[name="center_id"]').inputValue(), url.searchParams.get('center') ?? 'songdo', `${p.name}: 센터`);
    if (p.kind === 'event') {
      await page.waitForFunction(() => document.querySelectorAll('#reserve [name="event_id"] option').length > 1);
      assert.equal(await f.locator('[name="event_id"]').inputValue(), url.searchParams.get('event'), `${p.name}: 설명회`);
    }
    // 순서 단계 03 은 진단 테스트만
    assert.equal(await page.locator('#reserve [data-step-kind="test"]').isVisible(), p.kind === 'test');
    assert.deepEqual(errors, []);
    await context.close();
  }
});
