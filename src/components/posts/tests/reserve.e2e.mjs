/**
 * 공지 종류 고르기(칩 6종 · 거르기 주소 길이) · 센터 메인 카드 규격(공지 = 센터 이야기, 채점 #135) · 설명회 카드(신청 상태 · 마감일 · [참석 예약]) · 창 안 예약 · 설명회 일정 카드 시험
 * (계획서 Ux8Kd3Rp6Tn2Wq5 묶음 1 남은 것 · 3 · 4, PR #110 채점 경미 지적 3건) — 실제 DB 에 닿지 않는다.
 * 브라우저의 모든 Supabase 요청(/rest/v1/**)을 이 시험이 가로채 가짜 자료(verify/fake-data.mjs)로 답하고,
 * 예약 저장(inquiries POST)은 받은 내용만 적어 두고 201 로 답한다(운영 DB 쓰기 없음).
 *
 * ci:local --with-e2e 의 reserve-e2e 단계(RESERVE_PORT).
 * 준비: node scripts/build-fake.mjs
 * 실행: node --test --test-concurrency=1 src/components/posts/tests/reserve.e2e.mjs
 * 조각만: RESERVE_SHARD=1/2(CI — reserve-shard.mjs)
 * 캡처: reports/reserve-fake/*.png (SHOTS_DIR 로 바꿈)
 */
import { test as nodeTest, before, after, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir, readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { trackPages } from '../../../../scripts/lib/close-pages.mjs';
import { STALL_WAIT_MS, idle, stallSafe, LISTS_SETTLED } from '../../../../scripts/lib/stall-safe.mjs';
import { axDescription } from '../../../../scripts/lib/ax-description.mjs';
import { AxeBuilder } from '@axe-core/playwright';
import { respond, wantsObject } from '../../../../verify/fake-postgrest.mjs';
import { EV_BARE, EV_CLOSED, EV_HUB, EV_OPEN, EV_PAST, FAKE_FILES, FAKE_HOURS_MON_CLOSED, FAKE_TABLES } from '../../../../verify/fake-data.mjs';
import { inspectFormGaps } from '../../../../scripts/verify.mjs';
import { settleMotion } from '../../../../scripts/lib/settled.mjs';
import { RECENT_SUBMIT_KEY, submitKey } from '../../../lib/booking-more.ts';
import { installFillHold, pressEarly, releaseFill, waitedAgain } from './fill-hold.mjs';
import { parseReserveShard, shardTests } from './reserve-shard.mjs';

/** CI 조각: RESERVE_SHARD=1/2 · 2/2 이면 그 조각 시험만(reserve-shard.mjs). 값이 없으면 전체 */
const SHARD = parseReserveShard(process.env.RESERVE_SHARD);
const { test, count } = shardTests(nodeTest, SHARD);

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
const PORT = Number(process.env.RESERVE_PORT ?? 4397);
const BASE = `http://127.0.0.1:${PORT}`;
const SHOTS = process.env.SHOTS_DIR ?? path.join(ROOT, 'reports', 'reserve-fake');
const DATA = FAKE_TABLES;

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
  const html = await (await fetch(`${BASE}/songdo/notices/231/`)).text();
  assert.ok(html.includes('[가짜]'), '가짜 글 정적 페이지가 없습니다. node scripts/build-fake.mjs 로 먼저 빌드하세요.');
  browser = stallSafe(await chromium.launch()); // 멈춤 대비: 쪽 열기 시간 초과면 한 번만 다시
  pages = trackPages(browser);
});

afterEach(() => pages.closeAll());
after(async () => {
  if (SHARD) console.log(`창 안 예약 시험 조각 ${SHARD.index}/${SHARD.total}: ${count.mine}건 돌림 · 다른 조각 ${count.other}건 · 합 ${count.mine + count.other}건`);
  await browser?.close();
  server?.kill();
});

/**
 * posts: 받은 예약(inquiries POST 본문). reject: 예약 저장을 DB 거절 문구로 실패시킨다. fail: 예약 저장을 서버 오류(500)로 실패시킨다.
 * hold: 이 약속이 끝날 때까지 예약 저장의 답을 붙잡아 둔다(요청은 posts 에 바로 적힌다). cut: 예약 저장의 답을 주지 않고 끊는다
 * phone: 센터 자료(data-centers)에 넣을 가짜 번호 — 가짜 빌드는 번호가 없어 [센터 전화 걸기]가 안 보인다. 문서와 창이 받아 오는 예약 화면 HTML 둘 다
 */
async function open(pathname, width = 360, { data = DATA, js = true, reject = null, fail = false, phone = null, hold = null, cut = false, from = null, limit = false, on = browser, before = null, hold3s = false } = {}) {
  // from: 앞서 연 것과 같은 브라우저(저장소 · 가짜 서버를 함께 씀)의 새 탭
  if (from) {
    const page = await from.context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(BASE + pathname);
    return { ...from, page, errors };
  }
  const context = await on.newContext({
    viewport: { width, height: 800 },
    isMobile: width < 1024,
    hasTouch: width < 1024,
    locale: 'ko-KR',
    javaScriptEnabled: js,
  });
  // 답을 붙잡아 두는 시험에서 이 PC 가 10초 넘게 멈추면 화면의 요청 제한(10초)에 먼저 걸려 결과가 "모름"이 된다 — 제한을 6배로 늘린다. limit: 실제 제한 그대로
  if (hold && !limit)
    await context.addInitScript(() => {
      const real = AbortSignal.timeout.bind(AbortSignal);
      AbortSignal.timeout = (ms) => real(ms * 6);
    });
  // 3초 안에 누르는 시험: 쪽의 시계를 세우고 3초 기다림을 붙잡는다(fill-hold.mjs)
  if (hold3s) await installFillHold(context);
  const posts = [];
  const requests = [];
  /** 가짜 DB 가 거절한 조회(운영 anon 권한 밖 — 401 42501). 화면은 빌드 목록으로 남아 글만으로는 안 보이므로 따로 센다 */
  const denied = [];
  await context.route('**/rest/v1/**', async (route) => {
    const req = route.request();
    requests.push(`${req.method()} ${req.url()}`);
    if (req.method() === 'POST') {
      posts.push({ url: req.url(), body: JSON.parse(req.postData() ?? 'null') });
      if (hold) await hold;
      if (cut) return route.abort('connectionreset');
      if (reject) return route.fulfill({ status: 400, json: { code: 'P0001', message: reject } });
      if (fail) return route.fulfill({ status: 500, json: { message: 'Internal Server Error' } });
      return route.fulfill({ status: 201, body: '' });
    }
    let rows;
    try { rows = respond(req.url(), data); } catch (e) { if (!e.status) throw e; denied.push(`${e.status} ${req.url()}`); return route.fulfill({ status: e.status, json: e.body }); } // 가짜 DB 거절(events 칸별 권한 401 42501)
    if (wantsObject(req.headers().accept)) {
      return rows.length ? route.fulfill({ json: rows[0] }) : route.fulfill({ status: 406, json: { code: 'PGRST116' } });
    }
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(rows) });
  });
  if (phone) {
    await context.route(
      (u) => u.origin === BASE && u.pathname.endsWith('/'),
      async (route) => {
        const type = route.request().resourceType();
        if (type !== 'document' && type !== 'fetch') return route.fallback();
        const res = await route.fetch();
        const html = (await res.text()).replace(/data-centers="([^"]*)"/g, (_m, raw) => {
          const list = JSON.parse(raw.replace(/&quot;/g, '"').replace(/&amp;/g, '&'));
          if (!Array.isArray(list)) return _m; // 일정 화면의 목록은 다른 꼴(센터 이름표)
          for (const c of list) c.phone = c.phoneText = phone;
          return `data-centers="${JSON.stringify(list).replace(/&/g, '&amp;').replace(/"/g, '&quot;')}"`;
        });
        return route.fulfill({ response: res, body: html });
      },
    );
  }
  await context.route('**/fake/**', (route) => {
    const file = FAKE_FILES[new URL(route.request().url()).pathname];
    return file ? route.fulfill({ status: 200, contentType: file.type, body: file.body }) : route.fulfill({ status: 404, body: '' });
  });
  if (before) await before(context); // 쪽을 열기 전에 할 일(조각 막기)
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  // 다섯 곳 거절 시험이 가끔 "잠시 후 다시"로 떨어진 까닭을 보려고(다듬기 12 항목 9): 보내기 실패 콘솔 글 · 끊긴 요청을 모아 둔다
  const sendLog = [];
  page.on('console', (m) => { if (/예약 전송 실패/.test(m.text())) sendLog.push(m.text()); });
  page.on('requestfailed', (q) => { if (/rest\/v1|\.js(\?|$)/.test(q.url())) sendLog.push(`끊긴 요청 ${q.method()} ${q.url()} ${q.failure()?.errorText ?? ''}`); });
  if (pathname !== 'about:blank') await page.goto(BASE + pathname);
  return { page, errors, context, posts, requests, denied, sendLog };
}

async function axe(page, label) {
  // 창이 열리는 움직임(투명도) 중에 재면 글자 대비가 낮게 잡힌다(채점 #113 막음 2) — 움직임이 끝난 뒤 잰다
  await settleMotion(page);
  const result = await new AxeBuilder({ page }).analyze();
  assert.deepEqual(result.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).slice(0, 3).join(', ')}`), [], `${label}: axe 위반`);
}

async function shot(page, file, fullPage = false) {
  await settleMotion(page);
  await page.screenshot({ path: path.join(SHOTS, file), fullPage });
}

const noHScroll = (page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
const settle = (page) => page.waitForFunction(() => !document.querySelector('[data-list][aria-busy]')).then(() => idle(page, LISTS_SETTLED));
const dialogOpen = (page) => page.evaluate(() => Boolean(document.querySelector('dialog.pmodal')?.open));
const reserveReady = (page) => page.waitForFunction(() => document.querySelector('dialog.pmodal .pmr'));
const card = (page, title) => page.locator('[data-list] > li.pcard', { has: page.locator('[data-slot="title"]', { hasText: title }) });
/**
 * 고르기 칸의 글자가 다 보이는지 잰다(브라우저 안에서 실행, forms.e2e.ts 와 같은 잣대). 안쪽 폭 = 칸 폭 − 왼쪽 여백 − 화살표 자리(오른쪽 여백 포함 28px).
 */
async function gradeFits(s) {
  await document.fonts.ready;
  const cs = getComputedStyle(s);
  const ctx = document.createElement('canvas').getContext('2d');
  ctx.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
  const inner = s.clientWidth - parseFloat(cs.paddingLeft) - 28;
  return { selected: s.selectedOptions[0]?.text ?? '', inner, options: [...s.options].filter((o) => o.value).map((o) => ({ text: o.text, w: Math.ceil(ctx.measureText(o.text).width) })) };
}
/** 보이는 칸 이름표(창 안 예약 양식) */
const visibleLabels = (page) =>
  page.locator('dialog.pmodal .bf-form .bf-label').evaluateAll((ls) => ls.filter((l) => l.getClientRects().length > 0).map((l) => l.textContent.replace(/\s+/g, ' ').trim()));

async function fillPerson(page) {
  const d = page.locator('dialog.pmodal');
  await d.locator('[name="student_name"]').fill('가짜학생');
  await d.locator('[name="school"]').fill('[가짜]가람중');
  await d.locator('[name="grade"]').selectOption('중1');
  await d.locator('[name="parent_phone"]').fill('010-0000-0000');
  // 과목은 처음에 고르지 않은 "선택"(화면 통일 점검 1219 C-2) — 진단 테스트 창이면 고른다
  if (await d.locator('[name="subject"]').isVisible()) await d.locator('[name="subject"]').selectOption('math');
  await d.locator('[name="privacy_agreed"]').check();
}

const KIND_KEYS = ['newsletter', 'briefing', 'class', 'event', 'general'];
const KIND_LABELS = { newsletter: '소식지', briefing: '설명회 및 간담회', class: '개강반', event: '행사', general: '일반 공지' };
test('가짜 DB: anon 은 events 를 칸별로만 — 빈 끼워 넣기 · * · 권한 밖 칸은 401 42501, 칸을 적으면 통과(운영 2026-12-14 확인과 같게)', () => {
  const base = 'http://fake/rest/v1/';
  const denied = (e) => e.status === 401 && e.body?.code === '42501';
  assert.throws(() => respond(`${base}posts?select=id,ek:events()&ek.kind=in.(briefing)&ek=not.is.null`, FAKE_TABLES), denied);
  assert.throws(() => respond(`${base}events?select=*`, FAKE_TABLES), denied);
  assert.throws(() => respond(`${base}events?select=id,capacity`, FAKE_TABLES), denied);
  assert.doesNotThrow(() => respond(`${base}posts?select=id,ek:events(id)&ek.kind=in.(briefing)&ek=not.is.null`, FAKE_TABLES));
  assert.doesNotThrow(() => respond(`${base}events?select=id,kind&is_visible=eq.true`, FAKE_TABLES));
});

/** 최신 조회 요청(글 목록) 가운데 마지막 것 */
const lastPostsRequest = (requests) => [...requests].reverse().find((u) => /^GET .*\/rest\/v1\/posts\?/.test(u) && !/[?&]select=event_id&/.test(u)) ?? ''; // 안내 글 없는 일정을 찾는 조회(select=event_id)는 목록 조회가 아님

test('공지 종류 고르기: 실제 있는 종류만 칩 · 5종 모두 고르면 그 종류만(빌드 목록 · 최신 조회 모두) · 360 · 768 · 1280', async () => {
  for (const width of [360, 768, 1280]) {
    const { page, errors, context, requests, denied } = await open('/songdo/notices/', width);
    await settle(page);
    const chips = page.locator('nav[aria-label="공지사항 종류"] a');
    // 원장님 결정 2026-12-14 · 2026-12-17 합침: 소식지 / 설명회 및 간담회 / 개강반 / 행사 / 일반 공지(설명회 및 간담회 · 행사는 안내 글의 짝 일정 종류)
    assert.deepEqual(await chips.allTextContents().then((t) => t.map((s) => s.trim())), ['전체', '소식지', '설명회 및 간담회', '개강반', '행사', '일반 공지']);
    assert.equal(await chips.first().getAttribute('aria-current'), 'true');
    for (const c of await chips.all()) assert.ok((await c.boundingBox()).height >= 44, '칩 터치 44px');
    await shot(page, `notice-kinds-all-${width}.png`);

    await chips.filter({ hasText: /^설명회 및 간담회$/ }).click();
    await page.waitForURL(/\?kind=briefing$/);
    await settle(page);
    const titles = await page.locator('[data-list] [data-slot="title"]').allTextContents();
    assert.deepEqual(titles.sort(), ['[가짜] 5개 센터 통합 설명회 안내', '[가짜] 마감된 설명회 안내', '[가짜] 안내 글 없는 설명회', '[가짜] 중등 학부모 간담회 안내'].sort(), '짝 일정 설명회 · 간담회 모두 · 안내 글 없는 일정도');
    assert.equal(await chips.filter({ hasText: /^설명회 및 간담회$/ }).getAttribute('aria-current'), 'true');
    // 최신 조회는 짝 일정을 끼워 넣기로 끌어와 거른다(ek.kind=in.(briefing,meeting) + ek=not.is.null — 일정 id 를 늘어놓지 않음).
    // 끼워 넣기에는 칸(id)을 적는다: 운영 anon 은 events 를 칸별로만 읽어 빈 events() 는 401 42501(2026-12-14 운영 확인)
    assert.deepEqual(denied, [], '최신 조회가 운영 anon 권한 안(가짜 DB 거절 0건)');
    const q = decodeURIComponent(lastPostsRequest(requests));
    assert.match(q, /template=eq\.event_notice/);
    assert.match(q, /select=[^&]*ek:events\(id\)/, '끼워 넣기에 칸(id)을 적음');
    assert.doesNotMatch(q, /events\(\)/, '빈 끼워 넣기는 운영 anon 에서 401');
    assert.match(q, /ek\.kind=in\.\(briefing,meeting\)/);
    assert.match(q, /ek=not\.is\.null/);
    assert.doesNotMatch(q, /event_id=(not\.)?in\./, '예전 id 늘어놓기');
    assert.equal(await noHScroll(page), true);
    await axe(page, `종류 고르기 ${width}`);
    await shot(page, `notice-kinds-event-${width}.png`, true);
    assert.deepEqual(errors, []);
    await context.close();
  }
  // 5종 모두: 전체 목록(한 쪽 20건)의 카드 종류 표와 견줘, 칩을 누르면 그 종류 카드만 · 빠짐 없이 남는다(360 클릭 · 최신 조회 뒤)
  const all = await open('/songdo/notices/', 360);
  await settle(all.page);
  const full = await all.page.locator('[data-list] > li').evaluateAll((lis) => lis.map((li) => [li.dataset.kind, li.querySelector('[data-slot="title"]').textContent]));
  // 한 쪽 20건 + 안내 글 없는 일정 카드 1장(글 쪽 수에 들지 않고 끼움 — src/lib/event-cards.ts)
  assert.ok(full.length >= 15 && full.length <= 21, `전체 ${full.length}건(한 쪽)`);
  for (const key of KIND_KEYS) {
    const want = full.filter(([k]) => k === key).map(([, t]) => t).sort();
    assert.ok(want.length > 0, `가짜 자료에 ${key} 글이 있어야 함`);
    await all.page.locator(`nav[aria-label="공지사항 종류"] a[data-kind-filter="${key}"]`).click();
    await all.page.waitForURL(new RegExp(`\\?kind=${key}$`));
    await settle(all.page);
    const got = await all.page.locator('[data-list] > li').evaluateAll((lis) => lis.map((li) => [li.dataset.kind, li.querySelector('[data-slot="title"]').textContent]));
    assert.deepEqual(got.map(([k]) => k).filter((k) => k !== key), [], `${key}: 다른 종류가 섞임`);
    assert.deepEqual(got.map(([, t]) => t).sort(), want, `${key}: 그 종류 글이 빠짐 없이`);
    assert.equal(await all.page.locator('nav[aria-label="공지사항 종류"] a[aria-current="true"]').textContent().then((t) => t.trim()), KIND_LABELS[key]);
    await shot(all.page, `notice-kinds-${key}-360.png`, true);
  }
  assert.deepEqual(all.denied, [], '5종 최신 조회 모두 가짜 DB 거절 0건');
  assert.deepEqual(all.errors, []);
  await all.context.close();
  // 예전 주소 ?kind=event 는 지금 "행사"로 열린다(깨지지 않음) · 예전 간담회 주소 ?kind=meeting 은 설명회 및 간담회(briefing)로 열린다(하위 호환, 최신 조회 뒤까지)
  for (const [kind, chip, label, want] of [
    ['meeting', 'briefing', '설명회 및 간담회', ['[가짜] 5개 센터 통합 설명회 안내', '[가짜] 마감된 설명회 안내', '[가짜] 안내 글 없는 설명회', '[가짜] 중등 학부모 간담회 안내']],
    ['event', 'event', '행사', ['[가짜] 지난 행사 안내']],
  ]) {
    const k = await open(`/songdo/notices/?kind=${kind}`, 360);
    await settle(k.page);
    assert.deepEqual((await k.page.locator('[data-list] [data-slot="title"]').allTextContents()).sort(), [...want].sort(), kind);
    assert.equal(await k.page.locator(`nav[aria-label="공지사항 종류"] a[data-kind-filter="${chip}"]`).getAttribute('aria-current'), 'true');
    assert.equal(await k.page.locator('nav[aria-label="공지사항 종류"] a[data-kind-filter="meeting"]').count(), 0, '간담회 칩은 따로 없음');
    if (kind === 'meeting') assert.match(decodeURIComponent(lastPostsRequest(k.requests)), /ek\.kind=in\.\(briefing,meeting\)/, '예전 열쇠도 합친 종류로 조회');
    assert.equal(await k.page.locator('nav[aria-label="공지사항 종류"] a[aria-current="true"]').textContent().then((t) => t.trim()), label);
    assert.deepEqual(k.errors, []);
    await k.context.close();
  }
  // 칩에 없는 열쇠(예: 옛 열쇠를 잘못 적은 주소)는 전체 목록
  {
    const k = await open('/songdo/notices/?kind=nope', 360);
    await settle(k.page);
    assert.ok((await k.page.locator('[data-list] > li').count()) > 10);
    assert.equal(await k.page.locator('nav[aria-label="공지사항 종류"] a').first().getAttribute('aria-current'), 'true');
    await k.context.close();
  }
});

test('채점 #135 E · 종류 거르기 주소 길이: 공개 일정이 300개여도 주소가 일정 수와 상관없이 같다(설명회 · 행사)', async () => {
  const many = Array.from({ length: 300 }, (_, i) => ({
    ...DATA.events.find((e) => e.id === EV_CLOSED),
    id: `bbbbbbbb-0000-4000-8000-${String(i).padStart(12, '0')}`,
    kind: i % 2 ? 'briefing' : 'meeting',
  }));
  const lengths = {};
  const seen = {};
  for (const [label, data] of [
    ['기본', DATA],
    ['일정 300개 더', { ...DATA, events: [...DATA.events, ...many] }],
  ]) {
    for (const kind of ['briefing', 'event']) {
      const { page, context, requests, errors } = await open(`/songdo/notices/?kind=${kind}`, 360, { data });
      await settle(page);
      const req = lastPostsRequest(requests);
      assert.ok(req, `${label} ${kind}: 최신 조회 요청`);
      const url = req.replace(/^GET /, '');
      (lengths[kind] ??= []).push(url.length);
      assert.ok(url.length < 1200, `${label} ${kind}: 주소 ${url.length}자`);
      // 안내 글 없는 일정을 찾는 조회까지 모든 글 조회 주소가 짧다(일정 id 를 늘어놓지 않음)
      for (const r of requests.filter((u) => u.includes('/rest/v1/posts?'))) assert.ok(r.length < 1200, `${label} ${kind}: 글 조회 주소 ${r.length}자`);
      // 거른 글은 일정이 늘어도 같다(안내 글 없는 일정은 카드로 더해질 뿐 — 그 카드는 빼고 견줌)
      const titles = await page.locator('[data-list] > li:not(:has(a[href*="/notices/event/"])) [data-slot="title"]').allTextContents();
      assert.ok(titles.length > 0);
      if (label === '기본') seen[kind] = titles;
      else assert.deepEqual(titles, seen[kind], kind);
      assert.deepEqual(errors, []);
      await context.close();
    }
  }
  for (const [kind, [a, b]] of Object.entries(lengths)) assert.equal(a, b, `${kind}: 일정 0 → 300개 더해도 주소 길이 같음(${a} · ${b})`);
});

test('설명회 안내 글 카드: 신청 받는 중 · 마감일 + [참석 예약] · 마감 · 끝난 행사는 단추 없음 · 360 · 768 · 1280', async () => {
  for (const width of [360, 768, 1280]) {
    const { page, errors, context } = await open('/songdo/notices/', width);
    await settle(page);
    const open_ = card(page, '[가짜] 중등 학부모 간담회 안내');
    assert.match(await open_.locator('[data-slot="ev-state"]').textContent(), /^신청\s받는\s중\s·\s2099년\s5월\s13일\u2060\([일월화수목금토]\)\s마감$/);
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
    const { page, errors, context, posts } = await open('/songdo/notices/?kind=meeting', width);
    await settle(page);
    // 단추가 첫 화면 아래면 누를 때 화면이 내려가므로(카드 그림 칸 3:2) 먼저 보이게 한 뒤 그 자리를 잰다
    const reserveBtn = card(page, '[가짜] 중등 학부모 간담회 안내').locator('[data-slot="ev-reserve"]');
    await reserveBtn.scrollIntoViewIfNeeded();
    const y = await page.evaluate(() => window.scrollY);
    await reserveBtn.click();
    await reserveReady(page);
    assert.equal(await dialogOpen(page), true);
    assert.equal(new URL(page.url()).pathname + new URL(page.url()).search, `/reserve/?type=event&event=${EV_OPEN}&center=songdo`);
    assert.equal(await page.locator('dialog.pmodal #pmodal-title').textContent(), '참석 예약');
    assert.equal(await page.evaluate(() => document.activeElement?.id), 'pmodal-title');
    // 미리 채운 설명회 · 센터
    const facts = await page.locator('dialog.pmodal .pmr__event').textContent();
    assert.ok(facts.includes('[가짜] 중등 학부모 간담회 안내') && facts.includes('송도센터 세미나실'), facts);
    // 대상(events.target)이 있으면 대상 줄(원장님 2026-12-18)
    assert.deepEqual(await page.locator('dialog.pmodal .pmr__event dt').allTextContents(), ['간담회', '일시', '장소', '대상', '신청'], '일정 정보 줄 차례');
    assert.ok(facts.includes('[가짜] 중1~중2 학부모'), facts);
    // 학년은 초1~고1(원장님 결정 2026-12-18) — 세 예약 화면과 같은 고르기 칸
    assert.deepEqual(await page.locator('dialog.pmodal [name="grade"] option').allTextContents(), ['선택', '유치부(7세)', '초1', '초2', '초3', '초4', '초5', '초6', '중1', '중2', '중3', '고1']);
    // 학년 칸: 고른 "유치부(7세)"와 목록의 모든 학년 글자가 잘리지 않는다(독립 채점 #254 재채점 막음 1 — 112px 칸에서 "유치부(7ㅅ")
    await page.locator('dialog.pmodal [name="grade"]').selectOption('유치부(7세)');
    const fits = await page.locator('dialog.pmodal [name="grade"]').evaluate(gradeFits);
    assert.equal(fits.selected, '유치부(7세)');
    for (const o of fits.options) assert.ok(o.w <= fits.inner, `창 ${width}: "${o.text}" 글자 ${o.w}px > 칸 안쪽 ${fits.inner}px`);
    await page.locator('dialog.pmodal [name="grade"]').selectOption('');
    assert.match(await page.locator('dialog.pmodal .pmr__lead').textContent(), /송도센터로 예약됩니다/);
    // 세 예약 화면과 같은 칸 · 순서에서 누른 단추로 정해진 것(종류 · 설명회 · 센터)만 위 글로. 날짜 · 시간 · 상담 방식 · 관심 분야 · 과목은 설명회 참석이라 숨김(과목: live-ui-audit U2)
    assert.deepEqual(await visibleLabels(page), ['학생 이름', '학교', '학년', '학부모 연락처']);
    // 센터가 빠지고 짝(과목)도 없으므로 학생 이름에 한 줄 전체를 붙이지 않는다 — 768px+ 에서 학생 이름 | 학교 · 학년 2열 그대로
    if (width >= 768) assert.deepEqual((await rowsOf(page, 'dialog.pmodal'))[0], ['학생 이름', '학교', '학년'], `${width}: 학생 이름 | 학교 · 학년 2열`);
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
    // 예약 번호: 같은 예약을 다시 보내도 두 번 접수되지 않게 화면이 정한다(booking-more sendOnce)
    const { id, ...body } = posts[0].body;
    assert.match(id, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    assert.deepEqual(body, {
      center_id: 'songdo',
      kind: 'event',
      event_id: EV_OPEN,
      subject: null,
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
    // 원장님 결정 2026-12-21: 창 안 접수 안내도 "영업일 기준 1~2일 이내"(같은 양식 마크업)
    assert.match((await page.locator('dialog.pmodal [data-booking-result]').textContent()).replace(/\s+/g, ' '), /송도센터에서 확인 후 영업일 기준 1~2일 이내에 연락드립니다\./);
    // 방금 보낸 내용 요약 · 바꾸기 안내(운영 점검 Item 166) — 설명회는 일정 · 일시 · 장소
    assert.deepEqual(await page.locator('dialog.pmodal [data-booking-summary] dt').allTextContents(), ['센터', '예약 종류', '학생 이름', '일정', '일시', '장소']);
    assert.deepEqual((await page.locator('dialog.pmodal [data-booking-summary] dd').allTextContents()).slice(0, 3), ['송도센터', '간담회 참석', '가짜학생']);
    assert.match(await page.locator('dialog.pmodal [data-booking-result]').textContent(), /예약을 바꾸거나 취소하시려면 송도센터\(\[송도센터 전화번호\]\)로 전화해 주세요/);
    assert.equal(await page.evaluate(() => document.activeElement?.matches('[data-booking-result]')), true, '접수 안내로 초점');
    await axe(page, `창 안 예약 접수 ${width}`);
    await shot(page, `reserve-done-${width}.png`);

    // [닫기] → 목록 그대로
    await page.locator('dialog.pmodal [data-booking-result] [data-act="close"]').click();
    await page.waitForFunction(() => !document.querySelector('dialog.pmodal')?.open);
    assert.equal(new URL(page.url()).pathname + new URL(page.url()).search, '/songdo/notices/?kind=meeting');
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
    t.setDate(t.getDate() + ((3 - t.getDay() + 7) % 7)); // 수요일(모든 센터가 여는 평일 — 평일 희망 시간과 맞게, Item 166)
    return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`;
  });
  // 일요일: 어느 센터나 온라인 예약을 받지 않음 — 날짜 칸 아래 안내 + 센터 전화(가짜 DB 는 번호 자리표시), 보내면 같은 말 · 시간 칸 오류 없음(독립 채점 #254 막음 1)
  const sunday = await page.evaluate(() => {
    const t = new Date(Date.now() + 3 * 86400000);
    t.setDate(t.getDate() + ((7 - t.getDay()) % 7));
    return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`;
  });
  const SUNDAY = '일요일은 온라인 예약을 받지 않습니다. 평일 · 토요일 날짜를 골라 주세요.';
  assert.equal(await d.locator('[data-day-hint]').getAttribute('hidden'), null, '알림 줄은 hidden 없이 늘 그려 둔다');
  // 학생 이름 칸 아래 형제 · 남매 안내(창 안 예약도 같은 양식 — 방문자 점검 2026-12-19 다7)
  assert.match((await d.locator('[data-sibling-hint]').textContent()) ?? '', /^학생마다 따로 예약해 주세요\./);
  assert.equal(await d.locator('[data-sibling-hint]').isVisible(), true, '창 안 예약: 형제 안내 줄');
  // 토요일 오후를 고른 뒤 일요일로 바꾸면 비웠다고 알리고, 평일로 다시 바꾸면 그 알림을 거둔다(방문자 점검 2026-12-19 나3)
  const saturday = await page.evaluate(() => {
    const t = new Date(Date.now() + 3 * 86400000);
    t.setDate(t.getDate() + ((6 - t.getDay() + 7) % 7));
    return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`;
  });
  await d.locator('[name="preferred_date"]').fill(saturday);
  await page.waitForFunction(() => document.querySelector('dialog.pmodal [name="preferred_time"] option[value="토요일 오후"]')?.disabled === false);
  await d.locator('[name="preferred_time"]').selectOption('토요일 오후');
  await d.locator('[name="preferred_date"]').fill(sunday);
  await page.waitForFunction(() => /비웠습니다/.test(document.querySelector('dialog.pmodal [data-time-hint]')?.textContent ?? ''));
  await page.waitForFunction((s) => (document.querySelector('dialog.pmodal [data-day-hint]')?.textContent ?? '').startsWith(s), SUNDAY);
  assert.equal(await d.locator('[data-day-hint]').textContent(), `${SUNDAY} ([송도센터 전화번호])`);
  await d.locator('[name="privacy_agreed"]').check();
  await d.locator('[data-submit]').click();
  // 날짜 칸에 걸리고 초점 — 같은 말은 날짜 칸 아래 안내 한 번만(오류 상자에 또 쓰지 않음, 운영 점검 live-1218d 고칠 것 1)
  await page.waitForFunction(() => document.querySelector('dialog.pmodal [name="preferred_date"]')?.getAttribute('aria-invalid') === 'true');
  assert.equal(await d.locator('[name="preferred_date"]').evaluate((el) => el === document.activeElement), true, '날짜 칸으로 초점');
  assert.equal((await d.locator('[data-booking-form]').evaluate((el) => el.innerText)).split(SUNDAY).length - 1, 1, '일요일 안내는 한 번만');
  // 화면 읽기도 한 번만: 날짜 칸 설명(aria-describedby 가 숨긴 오류 상자 글자까지 읽음)에 같은 말이 두 번 들어가지 않는다(PR #258 채점 고칠 것 1)
  const desc = await axDescription(page, 'dialog.pmodal [name="preferred_date"]');
  assert.equal(desc.split(SUNDAY).length - 1, 1, `날짜 칸 설명(화면 읽기)에 일요일 안내 한 번만 — "${desc}"`);
  assert.equal(await d.locator('[data-error-for="preferred_time"]').isHidden(), true, '모순된 "희망 시간을 선택해 주세요." 없음');
  assert.equal(posts.length, 0);
  await d.locator('[name="preferred_date"]').fill(day);
  await page.waitForFunction(() => (document.querySelector('dialog.pmodal [data-day-hint]')?.textContent ?? '') === '');
  assert.equal(((await d.locator('[data-time-hint]').textContent()) ?? '').trim(), '', '창 안 예약: 날짜를 바꾼 뒤 앞 날짜의 "비웠습니다" 알림이 남음');
  // 희망 시간은 처음에 "선택"(빈 값) — 고르지 않고 누르면 그 칸 오류, 보내지 않음(점검 F2: 예전에는 첫 시간으로 접수됨)
  assert.equal(await d.locator('[name="preferred_time"]').inputValue(), '');
  await d.locator('[data-submit]').click();
  await d.locator('[data-error-for="preferred_time"]:not([hidden])').waitFor();
  assert.equal(posts.length, 0);
  await d.locator('[name="preferred_time"]').selectOption('평일 14:00–16:00');
  // 고친 칸 설명(화면 읽기)에 지난 오류 "희망 시간을 선택해 주세요."가 남지 않는다(PR #258 채점 고칠 것 1)
  assert.doesNotMatch(await axDescription(page, 'dialog.pmodal [name="preferred_time"]'), /선택해 주세요/, '고친 시간 칸 설명에 지난 오류 없음');
  await d.locator('[data-submit]').click();
  await d.locator('[data-booking-result]:not([hidden])').waitFor();
  assert.equal(posts.length, 1);
  assert.equal(posts[0].body.kind, 'test');
  assert.equal(posts[0].body.center_id, 'songdo');
  assert.equal(posts[0].body.event_id, null);
  assert.equal(posts[0].body.preferred_date, day);
  assert.equal(posts[0].body.preferred_time, '평일 14:00–16:00');
  // 요약(희망 날짜 · 시간) → [다른 자녀 예약하기]: 같은 창, 학생 칸만 비움 · 연락처 · 날짜 · 시간 그대로, 다른 학생이면 1분 제한 없이 접수(Item 166)
  assert.deepEqual(await d.locator('[data-booking-summary] dt').allTextContents(), ['센터', '예약 종류', '학생 이름', '희망 날짜', '희망 시간']);
  await d.locator('[data-another]').click();
  await d.locator('[data-booking-form]:not([hidden])').waitFor();
  assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('name')), 'student_name', '학생 이름 칸으로 초점');
  assert.equal(await d.locator('.pmr__lead').isVisible(), true, '머리 안내 다시 보임');
  assert.equal(await d.locator('[name="student_name"]').inputValue(), '');
  assert.equal(await d.locator('[name="school"]').inputValue(), '');
  assert.equal(await d.locator('[name="grade"]').inputValue(), '');
  assert.equal(await d.locator('[name="parent_phone"]').inputValue(), '010-0000-0000');
  assert.equal(await d.locator('[name="preferred_date"]').inputValue(), day);
  assert.equal(await d.locator('[data-booking-summary]').isHidden(), true, '요약은 지움');
  assert.equal(await d.locator('[name="privacy_agreed"]').isChecked(), false, '개인정보 동의는 다시 받는다');
  await d.locator('[name="privacy_agreed"]').check();
  await d.locator('[name="student_name"]').fill('가짜동생');
  // 유치부(7세): 학교 칸은 "유치원 (선택)" — 비워도 접수(원장님 2026-12-18)
  await d.locator('[name="grade"]').selectOption('유치부(7세)');
  assert.equal(await d.locator('[data-school-label]').textContent(), '유치원 (선택)');
  await d.locator('[data-submit]').click();
  await d.locator('[data-booking-result]:not([hidden])').waitFor();
  assert.equal(posts.length, 2, '다른 자녀는 1분 안에도 접수');
  assert.equal(posts[1].body.student_name, '가짜동생');
  assert.equal(posts[1].body.parent_phone, '01000000000');
  assert.equal(posts[1].body.grade, '유치부(7세)');
  assert.equal(posts[1].body.school, '');
  assert.deepEqual(errors, []);
  await context.close();
});

test('창 안 진단 테스트 예약 · 센터 쉬는 요일(가짜 자료 — 송도 자리에 "일 · 월 정기휴무" 글, 실제 값 아님): 월요일은 날짜 칸 아래 휴무 안내 + 센터 전화 한 번만 · 희망 시간 모두 막음 · 보내지 않음, 여는 날로 바꾸면 풀림(PR #262 채점 권고 3) · 390', async () => {
  const { page, errors, context, posts } = await open('/songdo/notices/', 390);
  // 가짜 DB 센터에는 운영 시간이 없다 — 창이 읽는 예약 화면 문서(/reserve/)의 data-centers 에 운영 시간(centers.fallback.json)의 쉬는 요일을 넣는다(forms.e2e withRealHours 와 같은 방법).
  // 실제 다섯 센터는 일요일만 쉰다(원장님 확정 2026-12-19) — 월요일 휴무 장면은 송도 자리에 가짜 글을 넣어 만든다(운영 값에 기대지 않음)
  const { closedWeekdays } = await import('../../../lib/booking-more.ts');
  const { default: rows } = await import('../../../data/centers.fallback.json', { with: { type: 'json' } });
  const hours = new Map(rows.map((c) => [c.id, c.id === 'songdo' ? FAKE_HOURS_MON_CLOSED : (c.hours ?? null)]));
  await context.route((url) => url.pathname === '/reserve/', async (route) => {
    const res = await route.fetch();
    const html = (await res.text()).replace(/data-centers="([^"]*)"/g, (_m, raw) => {
      const list = JSON.parse(raw.replace(/&quot;/g, '"').replace(/&amp;/g, '&'));
      for (const c of list) c.closed = closedWeekdays(hours.get(c.id));
      return `data-centers="${JSON.stringify(list).replace(/&/g, '&amp;').replace(/"/g, '&quot;')}"`;
    });
    await route.fulfill({ response: res, body: html });
  });
  await settle(page);
  await page.locator('[data-list] a[href="/songdo/notices/202/"]').click();
  await page.waitForFunction(() => document.querySelector('dialog.pmodal [data-post-article]'));
  await page.locator('dialog.pmodal .post__cta a').click();
  await reserveReady(page);
  assert.equal(await page.locator('dialog.pmodal #pmodal-title').textContent(), '진단 테스트 예약');
  await page.evaluate(() => new Promise((r) => setTimeout(r, 3100)));
  await fillPerson(page);
  const d = page.locator('dialog.pmodal');
  const dayOf = (weekday) => page.evaluate((w) => {
    const t = new Date(Date.now() + 3 * 86400000);
    t.setDate(t.getDate() + ((w - t.getDay() + 7) % 7));
    return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`;
  }, weekday);
  const CLOSED = '송도센터는 월요일 정기 휴무입니다. 다른 날짜를 골라 주세요.';
  // 평일 시간을 골라 둔 뒤 월요일로 바꾼다 → 골라 둔 시간은 비우고 모두 막음
  await d.locator('[name="preferred_date"]').fill(await dayOf(3));
  await d.locator('[name="preferred_time"]').selectOption('평일 14:00–16:00');
  await d.locator('[name="preferred_date"]').fill(await dayOf(1));
  await page.waitForFunction((s) => (document.querySelector('dialog.pmodal [data-day-hint]')?.textContent ?? '').startsWith(s), CLOSED);
  assert.equal(await d.locator('[data-day-hint]').textContent(), `${CLOSED} ([송도센터 전화번호])`, '휴무 안내 + 센터 전화(가짜 DB 는 번호 자리표시)');
  assert.deepEqual(await d.locator('[name="preferred_time"] option:not([value=""])').evaluateAll((os) => os.map((o) => o.disabled)), [true, true, true, true, true], '쉬는 요일에는 희망 시간을 모두 고를 수 없다');
  assert.equal(await d.locator('[name="preferred_time"]').inputValue(), '', '골라 둔 평일 시간은 비운다');
  await shot(page, 'reserve-test-closed-day-390.png');
  // 보내면: 날짜 칸에 걸리고 초점, 같은 말은 화면에 한 번 · 화면 읽기 설명에도 한 번, 모순된 시간 오류 없음, 보내지 않음
  await d.locator('[data-submit]').click();
  await page.waitForFunction(() => document.querySelector('dialog.pmodal [name="preferred_date"]')?.getAttribute('aria-invalid') === 'true');
  assert.equal(await d.locator('[name="preferred_date"]').evaluate((el) => el === document.activeElement), true, '날짜 칸으로 초점');
  assert.equal((await d.locator('[data-booking-form]').evaluate((el) => el.innerText)).split(CLOSED).length - 1, 1, '휴무 안내는 한 번만');
  const desc = await axDescription(page, 'dialog.pmodal [name="preferred_date"]');
  assert.equal(desc.split(CLOSED).length - 1, 1, `날짜 칸 설명(화면 읽기)에 휴무 안내 한 번만 — "${desc}"`);
  assert.equal(await d.locator('[data-error-for="preferred_time"]').isHidden(), true, '모순된 "희망 시간을 선택해 주세요." 없음');
  assert.equal(posts.length, 0, '쉬는 날은 보내지 않음');
  // 여는 날(수요일)로 바꾸면 안내가 사라지고 평일 시간을 골라 보낼 수 있다
  const wed = await dayOf(3);
  await d.locator('[name="preferred_date"]').fill(wed);
  await page.waitForFunction(() => (document.querySelector('dialog.pmodal [data-day-hint]')?.textContent ?? '') === '');
  await d.locator('[name="preferred_time"]').selectOption('평일 14:00–16:00');
  await d.locator('[data-submit]').click();
  await d.locator('[data-booking-result]:not([hidden])').waitFor();
  assert.equal(posts.length, 1);
  assert.equal(posts[0].body.center_id, 'songdo');
  assert.equal(posts[0].body.preferred_date, wed);
  assert.deepEqual(errors, []);
  await context.close();
});

test('창 안 진단 테스트 예약: 서버가 정기 휴무로 거절하면(사이트 반영 전 휴무 요일이 바뀜) 세 예약 화면과 같은 "고른 날짜는 ○○센터 정기 휴무일" · "잠시 후 다시" 안내는 숨김(채점 #269 W2) · 360 · 1280', async () => {
  const CD = '송도센터은(는) 수요일 정기휴무입니다. 다른 날짜를 골라 주세요.';
  for (const width of [360, 1280]) {
    const { page, errors, context, posts } = await open('/songdo/notices/', width, { reject: CD });
    await settle(page);
    await page.locator('[data-list] a[href="/songdo/notices/202/"]').click();
    await page.waitForFunction(() => document.querySelector('dialog.pmodal [data-post-article]'));
    await page.locator('dialog.pmodal .post__cta a').click();
    await reserveReady(page);
    await page.evaluate(() => new Promise((r) => setTimeout(r, 3100)));
    await fillPerson(page);
    const d = page.locator('dialog.pmodal');
    const wed = await page.evaluate(() => {
      const t = new Date(Date.now() + 3 * 86400000);
      t.setDate(t.getDate() + ((3 - t.getDay() + 7) % 7));
      return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`;
    });
    await d.locator('[name="preferred_date"]').fill(wed);
    await d.locator('[name="preferred_time"]').selectOption('평일 14:00–16:00');
    await d.locator('[data-submit]').click();
    await d.locator('[data-submit-error]:not([hidden])').waitFor();
    assert.equal(posts.length, 1);
    assert.equal(await d.locator('[data-submit-reason]').textContent(), '고른 날짜는 송도센터 정기 휴무일(수요일)입니다. 휴무 요일이 최근에 바뀌었을 수 있습니다. 다른 날짜를 골라 주세요.');
    assert.equal(await d.locator('[data-submit-generic]').isHidden(), true, '"잠시 후 다시" 안내는 숨김');
    await d.locator('[data-submit-error]').scrollIntoViewIfNeeded();
    await shot(page, `reserve-closed-reject-${width}.png`);
    assert.deepEqual(errors, []);
    await context.close();
  }
});

test('창 안 예약: 통합 설명회는 통합 화면에서 센터를 고른다 · DB 거절(마감)은 까닭 안내 · 마감 설명회 주소는 양식 대신 안내', async () => {
  // 통합 공지 목록 → 통합 설명회 [참석 예약]: 센터 칸이 보이고 고르지 않으면 오류
  let r = await open('/notices/', 360, { reject: '신청이 마감된 설명회입니다.' });
  await settle(r.page);
  await card(r.page, '[가짜] 5개 센터 통합 설명회 안내').locator('[data-slot="ev-reserve"]').click();
  await reserveReady(r.page);
  assert.deepEqual(await visibleLabels(r.page), ['센터', '학생 이름', '학교', '학년', '학부모 연락처']);
  // 재원생 대상 배지 · 안내 + 대상 학년 밖 학년(초4) 불일치 알림(막지 않음)
  const enrText = (await r.page.locator('dialog.pmodal .pmr__enrolled').textContent()) ?? '';
  assert.ok(enrText.includes('재원생 대상') && enrText.includes('재원생 중심의 설명회입니다'), enrText);
  await r.page.locator('dialog.pmodal [name="grade"]').selectOption('초4');
  assert.equal((await r.page.locator('dialog.pmodal [data-grade-mismatch]').textContent())?.trim(), '이 설명회는 초5~중1 대상이지만, 다른 학년도 예약하실 수 있습니다.');
  await r.page.evaluate(() => new Promise((res) => setTimeout(res, 3100)));
  await fillPerson(r.page);
  await r.page.locator('dialog.pmodal [data-submit]').click();
  assert.equal(await r.page.locator('dialog.pmodal [data-error-for="center_id"]').isVisible(), true);
  assert.equal(r.posts.length, 0);
  await r.page.locator('dialog.pmodal [name="center_id"]').selectOption('cheongna');
  assert.match(await r.page.locator('dialog.pmodal [data-consent-corp]').first().textContent(), /청라/);
  await r.page.locator('dialog.pmodal [name="privacy_agreed"]').check(); // 센터를 바꾸면 동의가 풀린다
  await r.page.locator('dialog.pmodal [data-submit]').click();
  await r.page.locator('dialog.pmodal [data-submit-error]:not([hidden])').waitFor();
  assert.equal(r.posts[0].body.center_id, 'cheongna');
  // 까닭은 세 예약 화면과 같은 첫 문장, 끝말만 창에 맞게(채점 #269 W2 — lib/booking eventRejectInPost)
  assert.equal(await r.page.locator('dialog.pmodal [data-submit-reason]').textContent(), '고른 설명회·간담회·행사는 신청이 마감되었습니다. 다른 일정은 설명회·간담회·행사 일정 보기 →에서 확인해 주세요.');
  // 끝말의 "설명회·간담회·행사 일정 보기 →"는 실제 링크 — 통합 화면이라 통합 일정표(화면 통일 점검 1219 가3 · 원장님 결정 2026-12-24)
  assert.equal(await r.page.locator('dialog.pmodal [data-submit-reason] a').getAttribute('href'), '/events/');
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
    assert.match(await r.page.locator('dialog.pmodal .pmr__more').textContent(), /공지사항 전체 보기/);
    assert.equal(await r.page.locator('dialog.pmodal .pmr__more').getAttribute('href'), '/songdo/notices/', '센터 화면 위 창 → 그 센터 공지사항(원장님 결정 2026-12-24)');
    await r.context.close();
  }
});

test('창 안 예약: 정원이 차서 막 닫힌 일정(마지막 자리를 놓침, 묶음 SX)은 "방금 마감되었습니다" + 센터 전화 · 360 · 1280', async () => {
  for (const width of [360, 1280]) {
    const r = await open('/songdo/notices/', width, { reject: '정원이 차서 신청이 마감된 설명회입니다.' });
    await settle(r.page);
    await card(r.page, '[가짜] 중등 학부모 간담회 안내').locator('[data-slot="ev-reserve"]').click();
    await reserveReady(r.page);
    await r.page.evaluate(() => new Promise((res) => setTimeout(res, 3100)));
    await fillPerson(r.page);
    await r.page.locator('dialog.pmodal [data-submit]').click();
    await r.page.locator('dialog.pmodal [data-submit-error]:not([hidden])').waitFor();
    assert.equal(r.posts.length, 1);
    const reason = (await r.page.locator('dialog.pmodal [data-submit-reason]').textContent()) ?? '';
    // 센터 전화: 확정된 번호면 번호 + [센터 전화 걸기](tel:), 아직 자리표시([…전화번호])면 그 글 그대로(걸기 단추는 번호가 있을 때만)
    // 실제 센터 전화 꼴(centers.fallback.json — 송도 "032-831-1552 / 1553")도 받는지 먼저 본다(가짜 빌드는 자리표시만 들어감)
    const fullRe = /^방금 마감되었습니다\. 남은 자리는 (\d[\d -]*\d(?: \/ \d+)?|\[[^\]]+\]|센터 전화)(으로|로) 문의해 주세요\.$/;
    for (const phone of ['032-831-1552 / 1553', '032-716-6060', '[송도센터 전화번호]', '센터 전화']) {
      assert.ok(fullRe.test(`방금 마감되었습니다. 남은 자리는 ${phone}로 문의해 주세요.`), phone);
    }
    const m = fullRe.exec(reason);
    assert.ok(m, reason);
    assert.equal(await r.page.locator('dialog.pmodal [data-submit-generic]').isHidden(), true);
    const call = r.page.locator('dialog.pmodal [data-submit-error] [data-center-phone-link]');
    assert.equal(await call.isVisible(), /^\d/.test(m[1]), '센터 전화 걸기 단추(번호가 있을 때만)');
    if (/^\d/.test(m[1])) assert.match((await call.getAttribute('href')) ?? '', /^tel:\d+$/);
    await shot(r.page, `reserve-full-${width}.png`);
    assert.deepEqual(r.errors, []);
    await r.context.close();
  }
});

test('스크립트가 없으면 카드 [참석 예약]은 예약 화면으로 그냥 이동', async () => {
  const { page, context } = await open('/songdo/notices/', 360, { js: false });
  await card(page, '[가짜] 중등 학부모 간담회 안내').locator('[data-slot="ev-reserve"]').click();
  await page.waitForURL(/\/reserve\/\?type=event/);
  // 스크립트가 없으면 예약을 보낼 수 없다 — 양식 대신 센터 전화(PR 344 채점 B1)
  assert.equal(await page.locator('[data-booking-form]').isVisible(), false);
  assert.equal(await page.locator('[data-booking-off]').isVisible(), true);
  await context.close();
});

test('설명회 일정(/events/ · 통합 메인): 카드 + 상태 · 마감일 · [참석 예약] · 카드 → 바로 보기 창(상세) · 창 안 예약 · 360 · 768 · 1280', async () => {
  for (const width of [360, 768, 1280]) {
    const { page, errors, context } = await open('/events/', width);
    await page.locator('[data-event-list][data-loaded="1"] .events__card').first().waitFor({ timeout: STALL_WAIT_MS });
    const cards = page.locator('#events .events__card');
    const states = await cards.locator('.events__state').allTextContents();
    assert.equal(states.length, 4, '다가오는 일정 4개(지난 일정 제외)');
    // 일정(2099년)이 올해가 아니라 마감 날짜에 해를 붙인다(화면 통일 B-4)
    assert.match(states[0], /^신청\s받는\s중\s·\s2099년\s5월\s13일/);
    assert.equal(states[1], '신청 마감');
    assert.equal(states[2], '신청 받는 중');
    assert.deepEqual(await cards.locator('.events__kind').allTextContents(), ['간담회', '설명회', '설명회', '설명회']);
    assert.equal(await cards.nth(1).locator('.events__reserve').isVisible(), false, '마감은 단추 없음');
    assert.equal(await noHScroll(page), true);
    await axe(page, `설명회 카드 ${width}`);
    await shot(page, `events-cards-${width}.png`, true);

    // 카드 → 같은 화면 위 창에 상세(정적 상세 주소)
    await cards.first().locator('.events__item').click();
    await page.waitForFunction(() => document.querySelector('dialog.pmodal [data-post-article]')?.dataset.evReady === '1');
    assert.equal(new URL(page.url()).pathname, `/events/${EV_OPEN}/`);
    assert.equal(await page.locator('dialog.pmodal #pmodal-title').textContent(), '[가짜] 중등 학부모 간담회 안내');
    // 통합 일정표에서 누르면 어느 센터 일정인지 제목 위에 보인다(원장님 지시 2026-12-24)
    assert.equal((await page.locator('dialog.pmodal .post__owner').textContent()).trim(), '송도센터');
    assert.equal(await page.evaluate(() => { const ids = [...document.querySelectorAll('[id]')].map((e) => e.id); return ids.filter((id, i) => ids.indexOf(id) !== i).join(); }), '', 'id 가 겹치지 않음');
    await axe(page, `설명회 상세 창 ${width}`);
    await shot(page, `events-modal-${width}.png`);
    await page.locator('dialog.pmodal .post-ev__btn').click();
    await reserveReady(page);
    assert.equal(await page.locator('dialog.pmodal #pmodal-title').textContent(), '참석 예약');
    await shot(page, `events-modal-reserve-${width}.png`);
    await page.goBack();
    await page.waitForFunction(() => document.querySelector('dialog.pmodal [data-post-article]'));
    await page.locator('dialog.pmodal .post__back a').click();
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
  await page.locator('[data-event-list][data-loaded="1"] .events__card').first().waitFor({ timeout: STALL_WAIT_MS });
  assert.equal(await page.locator('#events .events__reserve').first().isVisible(), true);
  assert.equal(await page.locator('#events .events__foot').first().evaluate((p) => getComputedStyle(p).display), 'flex');
  await page.locator('#events').screenshot({ path: path.join(SHOTS, 'hub-events-390.png') });
  assert.deepEqual(errors, []);
  await context.close();
});

test('채점 #110 경미 3 · 센터 메인 공지 카드: 긴 제목도 아래 글자 칸에 다 보이고 그림 칸은 기본 사진 3:2(남색 칸 없음, 채점 #135 카드 규격 하나) · 1280 창 대표 이미지 높이 상한', async () => {
  const LONG = '[가짜] 아주 긴 공지 제목 — 세 줄까지 차는 제목으로 768 폭 3열 카드에서 종류 글자와 제목이 잘리지 않는지 보는 시험 글자입니다';
  const data = { ...DATA, posts: DATA.posts.map((p) => (p.id === 201 ? { ...p, title: LONG } : p)) };
  for (const width of [360, 768, 1280]) {
    const { page, context } = await open('/songdo/', width, { data });
    await page.locator('#notice').scrollIntoViewIfNeeded();
    await page.waitForFunction((t) => [...document.querySelectorAll('#notice [data-slot="title"]')].some((e) => e.textContent === t), LONG);
    const m = await page.locator('#notice [data-list] > li').first().evaluate((li) => {
      const media = li.querySelector('.pcard__media').getBoundingClientRect();
      const img = li.querySelector('[data-slot="fallback-img"]');
      const title = li.querySelector('[data-slot="title"]');
      const kind = li.querySelector('[data-slot="category"]');
      return {
        ratio: media.width / media.height,
        src: img?.getAttribute('src') ?? '',
        imgVisible: Boolean(img && img.getBoundingClientRect().height > 0),
        tile: li.querySelectorAll('.pcard__tile, [data-slot="tile"]').length,
        titleFull: title.scrollHeight <= title.clientHeight + 1 && !title.classList.contains('sr-only'),
        kind: kind.textContent,
        kindShown: !kind.hidden && kind.getBoundingClientRect().height > 0,
      };
    });
    assert.ok(Math.abs(m.ratio - 1.5) < 0.03, `${width}: 그림 칸 비율 ${m.ratio}`);
    assert.match(m.src, /^\/img\/notice-general-[abc]-\d+\.webp$/, `${width}: 일반 공지 기본 사진`);
    assert.equal(m.imgVisible, true);
    assert.equal(m.tile, 0, `${width}: 남색 칸이 남아 있음`);
    assert.equal(m.titleFull, true, `${width}: 제목이 잘림`);
    assert.equal(m.kind, '일반 공지');
    assert.equal(m.kindShown, true);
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

/** 센터 메인 두 구역(#notice · #stories)의 카드 줄 재기 */
const measureRow = (page, id) =>
  page.locator(`#${id}`).evaluate((sec) => {
    const list = sec.querySelector('[data-list]');
    const lis = [...sec.querySelectorAll('[data-list] > li')];
    const r = (el) => el.getBoundingClientRect();
    return {
      hidden: list.hidden,
      empty: !sec.querySelector('[data-empty]').hidden,
      list: { left: r(list).left + parseFloat(getComputedStyle(list).paddingLeft), right: r(list).right - parseFloat(getComputedStyle(list).paddingRight), scroll: list.scrollWidth > list.clientWidth + 1, display: getComputedStyle(list).display },
      cards: lis.map((li) => ({ x: r(li).left, top: Math.round(r(li).top), w: r(li).width, h: r(li).height, mw: r(li.querySelector('.pcard__media')).width, mh: r(li.querySelector('.pcard__media')).height })),
      head: (() => {
        const h = sec.querySelector('header');
        const a = h.querySelector('a.more-link');
        return { cls: h.className, kicker: Boolean(h.querySelector('.kicker')), more: a ? a.textContent.replace(/\s+/g, ' ').trim() : null, label: a?.getAttribute('aria-label') ?? null, aRect: a ? r(a).top - r(h).top : null };
      })(),
      oldButton: sec.querySelectorAll('.notice__more').length,
    };
  });
/** 센터 메인 공지 n 건 · 센터 이야기 m 건만 남긴 자료(최신 조회가 이 자료로 다시 그린다) */
const centerData = (n, m) => {
  const inNotice = (p) => p.type === 'notice' && p.status === 'published' && (p.center_id === 'songdo' || p.center_id === null);
  const inStory = (p) => p.type === 'story' && p.status === 'published' && p.center_id === 'songdo';
  const order = (a, b) => Number(b.pinned) - Number(a.pinned) || String(b.published_at).localeCompare(String(a.published_at)) || b.id - a.id;
  const keepN = new Set(DATA.posts.filter(inNotice).sort(order).slice(0, n).map((p) => p.id));
  const keepM = new Set(DATA.posts.filter(inStory).sort(order).slice(0, m).map((p) => p.id));
  const posts = DATA.posts.filter((p) => (inNotice(p) ? keepN.has(p.id) : inStory(p) ? keepM.has(p.id) : true));
  // 안내 글 없는 일정도 공지 카드가 되므로, 남긴 글의 짝 일정만 남겨 장 수를 맞춘다
  return { ...DATA, posts, events: DATA.events.filter((e) => posts.some((p) => p.event_id === e.id)) };
};
async function openCenter(width, data) {
  const o = await open('/songdo/', width, { data });
  for (const id of ['stories', 'notice']) await o.page.locator(`#${id}`).scrollIntoViewIfNeeded();
  await idle(o.page, () => ['#stories', '#notice'].every((s) => document.querySelector(s)?.dataset.loaded));
  // 카드 줄은 차례로 올라온다(stagger-list) — 움직임이 끝난 뒤 잰다(도중이면 카드 위치 · 높이가 어긋남)
  await o.page.waitForFunction(() =>
    [...document.querySelectorAll('#stories [data-list] > li, #notice [data-list] > li')].every((li) => {
      const s = getComputedStyle(li);
      return s.opacity === '1' && (s.transform === 'none' || s.transform === 'matrix(1, 0, 0, 1, 0, 0)');
    }),
  );
  return o;
}

test('채점 #135 막는 것 1 · 2 · 3 · 센터 메인 공지 = 센터 이야기 카드 규격: 360 가로 넘김(78%) · 넓은 화면 3칸, 카드 폭 · 사진 크기 같음 · 줄 안 높이 같음 · 머리 "전체 보기 →" 같은 자리', async () => {
  for (const width of [360, 1280, 1440]) {
    const { page, context, errors } = await openCenter(width, DATA);
    const n = await measureRow(page, 'notice');
    const s = await measureRow(page, 'stories');
    assert.equal(n.cards.length, 3, `${width}: 공지 3장`);
    assert.ok(s.cards.length >= 3, `${width}: 센터 이야기 3장 이상`);
    // 카드 폭 · 사진 크기(3:2) 같음
    for (const c of [...n.cards, ...s.cards]) {
      assert.ok(Math.abs(c.w - n.cards[0].w) < 0.5, `${width}: 카드 폭 ${c.w} ≠ ${n.cards[0].w}`);
      assert.ok(Math.abs(c.mw - n.cards[0].mw) < 0.5 && Math.abs(c.mh - n.cards[0].mh) < 0.5, `${width}: 사진 ${c.mw}×${c.mh} ≠ ${n.cards[0].mw}×${n.cards[0].mh}`);
      assert.ok(Math.abs(c.mw / c.mh - 1.5) < 0.02, `${width}: 사진 비율 ${c.mw / c.mh}`);
    }
    // 한 줄(행) 안 높이 같음
    for (const row of [n, s]) {
      const byTop = new Map();
      for (const c of row.cards) byTop.set(c.top, [...(byTop.get(c.top) ?? []), c.h]);
      for (const [top, hs] of byTop) assert.ok(Math.max(...hs) - Math.min(...hs) < 0.5, `${width}: 줄(${top}) 높이 ${hs.join(',')}`);
    }
    if (width === 360) {
      // 둘 다 가로로 넘기는 카드(폭 = 화면 78% 근처), 한 줄
      for (const row of [n, s]) {
        assert.equal(row.list.display, 'grid');
        assert.equal(row.list.scroll, true, '가로로 넘김');
        assert.equal(new Set(row.cards.map((c) => c.top)).size, 1, '한 줄');
        assert.ok(Math.abs(row.cards[0].w - (360 - 40) * 0.78) < 2, `78% 폭 ${row.cards[0].w}`);
      }
    } else {
      // 3칸: 첫 줄 3장이 목록 폭을 채운다
      for (const row of [n, s]) {
        const first = row.cards.filter((c) => c.top === row.cards[0].top);
        assert.equal(first.length, 3, `${width}: 3칸`);
        assert.ok(Math.abs(first[0].x - row.list.left) < 1 && Math.abs(first[2].x + first[2].w - row.list.right) < 1, `${width}: 3칸이 폭을 채움`);
      }
    }
    // 머리: 같은 꼴(작은 글 · 제목 · "전체 보기 →"), 목록 아래 [공지사항 전체 보기] 단추 없음
    assert.equal(n.head.cls, s.head.cls);
    assert.equal(n.head.kicker && s.head.kicker, true);
    assert.equal(n.head.more, '전체 보기 →');
    assert.equal(s.head.more, '전체 보기 →');
    assert.equal(n.head.label, '공지사항 전체 보기');
    assert.ok(Math.abs(n.head.aRect - s.head.aRect) < 1, `${width}: "전체 보기" 자리 ${n.head.aRect} · ${s.head.aRect}`);
    assert.equal(n.oldButton, 0);
    assert.equal(await page.getByRole('link', { name: '공지사항 전체 보기' }).getAttribute('href'), '/songdo/notices/');
    assert.equal(await noHScroll(page), true);
    await page.locator('#notice').screenshot({ path: path.join(SHOTS, `center-row-notice-3-${width}.png`) });
    await page.locator('#stories').screenshot({ path: path.join(SHOTS, `center-row-stories-${width}.png`) });
    assert.deepEqual(errors, []);
    await context.close();
  }
});

test('채점 #135 막는 것 4 · 카드 0 · 1 · 2 · 3장: 넓은 화면에서 왼쪽부터 · 카드 폭은 3칸일 때와 같음(공지 · 센터 이야기 같게, 원장님 지시 2026-12-16), 0장은 "준비 중입니다"', async () => {
  for (const width of [1280, 1440, 360]) {
    const ref = await openCenter(width, DATA);
    const full = (await measureRow(ref.page, 'stories')).cards[0];
    await ref.context.close();
    for (const count of [0, 1, 2, 3]) {
      const { page, context, errors } = await openCenter(width, centerData(count, count));
      for (const id of ['notice', 'stories']) {
        await page.waitForFunction(([sid, c]) => document.querySelectorAll(`#${sid} [data-list] > li`).length === c || (c === 0 && !document.querySelector(`#${sid} [data-empty]`).hidden), [id, count]);
        const m = await measureRow(page, id);
        if (count === 0) {
          assert.equal(m.empty, true, `${width} ${id} 0장: 준비 중입니다`);
          assert.equal(m.hidden, true);
          continue;
        }
        assert.equal(m.cards.length, count, `${width} ${id} ${count}장`);
        // 360 에서 1장이면 줄 폭을 채운다(posts/card-row.css — 넘길 것이 없는 78% 카드는 오른쪽이 비어 보임, docs/05)
        const lone = width < 768 && count === 1;
        if (lone) assert.ok(Math.abs(m.cards[0].w - (m.list.right - m.list.left)) < 0.5, `${width} ${id} 1장: 줄 폭을 채움 ${m.cards[0].w}`);
        for (const c of lone ? [] : m.cards) {
          assert.ok(Math.abs(c.w - full.w) < 0.5, `${width} ${id} ${count}장: 카드 폭 ${c.w} ≠ 3칸 ${full.w}`);
          assert.ok(Math.abs(c.mh - full.mh) < 0.5, `${width} ${id} ${count}장: 사진 높이 ${c.mh}`);
        }
        if (width >= 1024) {
          // 1 · 2장도 왼쪽부터(가운데 아님): 첫 카드 왼쪽 끝 = 줄 안쪽 왼쪽 끝
          const left = Math.min(...m.cards.map((c) => c.x));
          assert.ok(Math.abs(left - m.list.left) < 1, `${width} ${id} ${count}장: 왼쪽부터(첫 카드 ${left} ≠ 줄 왼쪽 ${m.list.left})`);
        } else assert.ok(Math.abs(m.cards[0].x - 20) < 1, `${width} ${id}: 첫 카드는 여백(20)에서 시작`);
      }
      assert.equal(await noHScroll(page), true);
      if (width !== 360 || count < 3) {
        await page.locator('#notice').screenshot({ path: path.join(SHOTS, `center-row-notice-${count}-${width}.png`) });
        await page.locator('#stories').screenshot({ path: path.join(SHOTS, `center-row-stories-${count}-${width}.png`) });
      }
      assert.deepEqual(errors, []);
      await context.close();
    }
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

test('바로 보기 창의 일정(원장님 지시 2026-12-24): 상자 바로 아래에 안내 글 본문이 이어짐 · "안내 글 보기" 없음 · 센터 목록과 통합 일정표에서 연 창의 본문이 같음 · 뒤로 가기 한 번이면 목록 (360 · 1280)', async () => {
  for (const width of [360, 1280]) {
    const bodies = [];
    for (const [from, link] of [['/events/', '#events .events__card .events__item'], ['/songdo/notices/', '[data-list] a[href="/songdo/notices/231/"]']]) {
      const { page, errors, context } = await open(from, width);
      await settle(page);
      if (from === '/events/') await page.locator('[data-event-list][data-loaded="1"] .events__card').first().waitFor({ timeout: STALL_WAIT_MS });
      await page.locator(link).first().click();
      await page.waitForFunction(() => document.querySelector('dialog.pmodal article')?.dataset.evReady === '1');
      const m = await page.locator('dialog.pmodal').evaluate((d) => {
        const body = d.querySelector('[data-f="body"]');
        return { first: body.firstElementChild?.dataset.ev, next: body.children[1]?.tagName, h2: [...body.querySelectorAll('h2')].map((h) => h.textContent), html: body.innerHTML, old: d.textContent.includes('안내 글 보기') };
      });
      const at = `${from} ${width}`;
      assert.equal(m.first, 'box', `${at}: 맨 위는 일정 상자`);
      assert.equal(m.next, 'P', `${at}: 상자 바로 다음이 안내 글 본문`);
      assert.deepEqual(m.h2, ['다루는 내용'], at);
      assert.equal(m.old, false, `${at}: "안내 글 보기"가 남음`);
      bodies.push(m.html);
      await page.goBack();
      await page.waitForFunction(() => !document.querySelector('dialog.pmodal')?.open);
      assert.equal(new URL(page.url()).pathname, from);
      assert.deepEqual(errors, []);
      await context.close();
    }
    assert.equal(bodies[0], bodies[1], `${width}: 두 길에서 연 창의 내용이 다름`);
  }
});

test('안내 글 없는 일정: 센터 공지사항 목록 · 센터 메인에 카드(행사 날짜 · 신청 상태)로 보이고 누르면 센터 화면 위 창에 상자 · 창 안 예약 · 통합 일정은 "공통" · 그 창의 링크도 센터 안 (360 · 1280)', async () => {
  for (const width of [360, 1280]) {
    for (const from of ['/songdo/notices/', '/songdo/']) {
      const at = `${from} ${width}`;
      const { page, errors, context, denied } = await open(from, width);
      await settle(page);
      if (from === '/songdo/') {
        await page.locator('#notice').scrollIntoViewIfNeeded();
        await page.waitForFunction(() => document.querySelector('#notice')?.dataset.loaded === 'ok', undefined, { timeout: STALL_WAIT_MS });
      }
      const li = card(page, '[가짜] 안내 글 없는 설명회');
      assert.equal(await li.count(), 1, `${at}: 카드`);
      const text = (await li.textContent()).replace(/\s+/g, ' ');
      assert.match(text, /2099년 8월 20일/, `${at}: 행사 날짜`);
      assert.match(text, /신청 받는 중/, `${at}: 신청 상태`);
      await li.locator(`a[href="/songdo/notices/event/${EV_BARE}/"]`).first().click();
      await page.waitForFunction(() => document.querySelector('dialog.pmodal [data-event-detail]')?.dataset.evReady === '1');
      assert.equal(await page.locator('dialog.pmodal #pmodal-title').textContent(), '[가짜] 안내 글 없는 설명회');
      assert.equal(await page.locator('dialog.pmodal [data-f="body"]').textContent(), '[가짜] 일정에 적어 둔 설명 문장입니다.');
      assert.equal(await page.locator('a[href^="/events/"]').count(), 0, `${at}: 통합 일정표 링크`);
      await axe(page, `안내 글 없는 일정 창 ${at}`);
      await shot(page, `event-only-modal-${from === '/songdo/' ? 'main' : 'list'}-${width}.png`);
      await page.locator('dialog.pmodal .post-ev__btn').click();
      await reserveReady(page);
      assert.match(await page.locator('dialog.pmodal .pmr__lead').textContent(), /송도센터로 예약됩니다/);
      assert.deepEqual(errors, []);
      assert.deepEqual(denied, []);
      await context.close();
    }
  }
  // 통합 글(모든 센터 공통)을 센터 화면 위 창에서: 마감 뒤에도 "다른 일정" 링크는 그 센터 공지사항
  const data = { ...DATA, events: DATA.events.map((e) => (e.id === EV_HUB ? { ...e, is_closed: true } : e)) };
  const { page, context } = await open('/songdo/notices/', 360, { data });
  await settle(page);
  const hub = card(page, '[가짜] 5개 센터 통합 설명회 안내');
  assert.match((await hub.textContent()) ?? '', /공통/, '센터 목록에 섞인 통합 설명회는 "공통"');
  await hub.locator('a[href="/notices/234/"]').first().click();
  await page.waitForFunction(() => document.querySelector('dialog.pmodal [data-post-article]')?.dataset.evReady === '1');
  assert.equal(await page.locator('dialog.pmodal [data-ev="end"] a').getAttribute('href'), '/songdo/notices/');
  assert.equal(await page.locator('a[href^="/events/"]').count(), 0);
  await context.close();
});

test('채점 #113 막음 1: 종류를 골라 거른 목록에서 창의 이전 · 다음은 보이는 카드 사이만 · 처음 · 끝에서 반대쪽 단추 꺼짐 · 글 아래 링크도 같게', async () => {
  for (const width of [360, 1280]) {
    const { page, errors, context } = await open('/songdo/notices/?kind=newsletter', width);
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
    assert.equal(new URL(page.url()).search, '?kind=newsletter');
    assert.deepEqual(errors, []);
    await context.close();
  }
});

test('채점 #113 권고 1: 예약 양식 창의 위 막대는 [닫기]만(이전 · 다음 · 공유 · 인쇄 감춤), 글 창은 그대로 · 360 · 1280', async () => {
  for (const width of [360, 1280]) {
    const { page, errors, context } = await open('/songdo/notices/?kind=meeting', width);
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
    await page.locator('[data-list] a[data-slot="link"][href="/songdo/notices/231/"]').click();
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
/** 학부모 연락처 칸이 양식 한 줄 전체인가(참석은 짝 희망 날짜가 숨어 한 줄 전체 — 채점 #136 고침) */
const phoneFull = (page, scope) =>
  page.locator(`${scope} .bf-form`).evaluate((form) => {
    const f = form.querySelector('[name="parent_phone"]').closest('.bf-field').getBoundingClientRect();
    return Math.abs(f.width - form.getBoundingClientRect().width) < 1;
  });
/** 접수 완료 글에서 바깥(scope 앞)까지 테두리 있는 상자 — 한 겹이어야 한다 */
const bordersUp = (page, sel, stop) =>
  page.locator(sel).evaluate((el, stopSel) => {
    const out = [];
    for (let n = el; n && !n.matches(stopSel); n = n.parentElement) {
      if (parseFloat(getComputedStyle(n).borderTopWidth) > 0) out.push(n.className);
    }
    return out;
  }, stop);

const POPUPS = [
  {
    name: 'notice-card',
    kind: 'event',
    from: '/songdo/notices/?kind=meeting', // 예전 간담회 주소(2026-12-17 부터 설명회 및 간담회 briefing 으로 읽음 — 하위 호환)
    click: (page) => card(page, '[가짜] 중등 학부모 간담회 안내').locator('[data-slot="ev-reserve"]').click(),
  },
  {
    name: 'events-list',
    kind: 'event',
    from: '/events/',
    click: async (page) => {
      await page.locator('[data-event-list][data-loaded="1"] .events__card').first().waitFor({ timeout: STALL_WAIT_MS });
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
      const fixed = new Set(['예약 종류', '설명회·간담회·행사 선택', '센터']);
      const want = (await rowsOf(ref.page, '#reserve'))
        .map((r) => r.filter((n) => !fixed.has(n)))
        .filter((r) => r.length > 0);
      assert.deepEqual(popupRows, want, `${p.name} ${width}: 창 안 칸 줄이 /reserve/ 와 다름`);
      // 이름표 ~ 상자 간격 · 이름표 왼쪽 시작 자리가 모든 칸에서 같다(관심 분야 legend 포함, 방문자 점검 2026-12-18 — verify formGap 과 같은 검사)
      assert.deepEqual(await page.evaluate(inspectFormGaps), [], `${p.name} ${width}: 창 안 예약 양식 칸 간격`);
      assert.deepEqual(await ref.page.evaluate(inspectFormGaps), [], `${p.name} ${width}: /reserve/ 예약 양식 칸 간격`);
      if (width >= 768) assert.ok(popupRows.some((r) => r.join() === '학생 이름,학교,학년'), `${p.name} ${width}: 2열 짝(학생 이름 | 학교 · 학년)`);
      // 학부모 연락처: 참석이면 한 줄 전체(1440 에서 오른쪽 반 빈 줄 없음), 세 예약 화면과 같음
      const full = await phoneFull(page, 'dialog.pmodal');
      assert.equal(full, await phoneFull(ref.page, '#reserve'), `${p.name} ${width}: 학부모 연락처 폭이 /reserve/ 와 다름`);
      if (width >= 768) assert.equal(full, p.kind === 'event', `${p.name} ${width}: 학부모 연락처 한 줄 전체는 참석만`);
      // 제목: 참석이면 창과 세 예약 화면이 같은 "참석 예약"(lib/booking BOOKING_HEADING)
      const refTitle = await ref.page.locator('#reserve-title').innerText().then((t) => t.replace(/\s+/g, ' ').trim());
      if (p.kind === 'event') {
        assert.equal(await textOf(page, '#pmodal-title'), '참석 예약');
        assert.equal(refTitle, '참석 예약', `${p.name}: /reserve/?type=event 제목`);
      } else {
        assert.equal(refTitle, '진단 테스트 · 상담 예약');
      }
      // 탭 제목도 창 제목을 따른다(예약 화면 문서 제목 앞부분을 바꿈)
      assert.match(await page.title(), p.kind === 'event' ? /^참석 예약 \| / : /^진단 테스트 예약 \| /, `${p.name}: 탭 제목`);
      // 기타 글 칸 안내(placeholder)도 같은 글
      assert.equal(
        await page.locator('dialog.pmodal [name="interest_other"]').getAttribute('placeholder'),
        await ref.page.locator('#reserve [name="interest_other"]').getAttribute('placeholder'),
      );
      assert.equal(await page.locator('dialog.pmodal [name="interest_other"]').getAttribute('placeholder'), '기타 관심 분야(100자 이내)');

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
          t.setDate(t.getDate() + ((6 - t.getDay() + 7) % 7)); // 토요일(송도센터가 여는 날 — 토요일 희망 시간과 맞게, Item 166)
          return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`;
        });
        await page.locator('dialog.pmodal [name="preferred_date"]').fill(day);
        await page.locator('dialog.pmodal [name="preferred_time"]').selectOption('토요일 오전');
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
      // 접수 완료: 창은 테두리 상자 한 겹(세 예약 화면은 바깥 흰 상자 한 겹 — forms.e2e)
      assert.deepEqual(await bordersUp(page, 'dialog.pmodal [data-booking-result]', 'dialog'), ['bf-result'], `${p.name} ${width}: 접수 완료 상자 한 겹`);
      assert.deepEqual(errors, []);
      assert.deepEqual(ref.errors, []);
      await ref.context.close();
      await context.close();
    }
  }
});

test('통합 설명회 상세 → 예약(센터 없음): 센터를 고르기 전에도 고른 일정의 제목 · 일시를 위에 보이고 "참석하실 센터를 골라 주세요." — 센터를 고르면 그 일정이 골라짐 · 신청할 수 없는 일정은 전처럼(방문자 점검 1220 나-2) · 360 · 1280', async () => {
  for (const width of [360, 1280]) {
    const { page, context } = await open(`/reserve/?type=event&event=${EV_HUB}`, width);
    const form = '[data-booking-form]';
    const pick = page.locator(`${form} [data-event-pick]`);
    await pick.waitFor({ state: 'visible', timeout: STALL_WAIT_MS });
    assert.equal(await page.locator(`${form} [name="center_id"]`).inputValue(), '', `${width}: 센터는 아직 고르지 않음`);
    assert.equal(await pick.locator('[data-event-pick-title]').textContent(), '[가짜] 5개 센터 통합 설명회 안내', `${width}: 제목`);
    assert.match((await pick.locator('[data-event-pick-detail]').textContent()) ?? '', /\d+월\s*\d+일/, `${width}: 일시`);
    assert.equal((await page.locator(`${form} [data-event-status]`).textContent())?.trim(), '참석하실 센터를 골라 주세요.', `${width}: 안내`);
    const box = await pick.boundingBox();
    const status = await page.locator(`${form} [data-event-status]`).boundingBox();
    assert.ok(box && status && box.y < status.y, `${width}: 일정 줄이 안내 위`);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, `${width}: 가로 넘침`);
    if (width === 360) await page.locator(form).screenshot({ path: path.join(SHOTS, 'hub-event-before-center-360.png') });
    await page.selectOption(`${form} [name="center_id"]`, 'songdo');
    await page.waitForFunction((id) => document.querySelector('[data-booking-form] [name="event_id"]')?.value === id, EV_HUB, { timeout: STALL_WAIT_MS });
    assert.match((await page.locator(`${form} [data-event-status]`).textContent()) ?? '', /^송도센터 및 통합 .+ \d+건$/, `${width}: 센터를 고르면 목록 글`);
    assert.equal(await pick.locator('[data-event-pick-title]').textContent(), '[가짜] 5개 센터 통합 설명회 안내');
    await context.close();
  }
  // 신청할 수 없는 일정(지난 일정) · 없는 id: 일정 줄 없이 지금 안내 그대로
  for (const id of [EV_PAST, 'aaaaaaaa-0000-4000-8000-00000000ffff']) {
    const { page, context, requests } = await open(`/reserve/?type=event&event=${id}`, 360);
    await page.waitForFunction(() => performance.getEntriesByType('resource').some((r) => r.name.includes('/rest/v1/events')), null, { timeout: STALL_WAIT_MS }).catch(() => {});
    await page.waitForTimeout(500);
    assert.equal(await page.locator('[data-booking-form] [data-event-pick]').isHidden(), true, `${id}: 일정 줄 없음 ${requests.filter((r) => r.includes('events')).join(' ')}`);
    assert.equal((await page.locator('[data-booking-form] [data-event-status]').textContent())?.trim(), '센터를 고르면 신청할 수 있는 설명회·간담회·행사를 불러옵니다.');
    await context.close();
  }
});

test('재원생 대상 배지: /reserve/ · 통합 메인 · 센터 페이지 예약 구역의 설명회 고름 · 창 안 예약 · 설명회 상세가 같은 글자 · 모양(다듬기 5차 — /reserve/ 만 안쪽 여백이 작았음, 7차 — 통합 메인 · 센터 페이지 더함) · 360 · 1280', async () => {
  const look = (loc) => loc.evaluate((el) => {
    const s = getComputedStyle(el);
    return { text: el.textContent.trim(), font: `${s.fontSize}/${s.fontWeight}/${s.lineHeight}`, color: s.color, bg: s.backgroundColor, radius: s.borderTopLeftRadius, pad: `${s.paddingTop} ${s.paddingRight} ${s.paddingBottom} ${s.paddingLeft}`, h: Math.round(el.getBoundingClientRect().height) };
  });
  for (const width of [360, 1280]) {
    const seen = {};
    {
      const { page, context } = await open(`/reserve/?type=event&event=${EV_HUB}&center=songdo`, width);
      const badge = page.locator('[data-booking-form] [data-event-pick-enrolled-badge]');
      await badge.waitFor({ state: 'visible' });
      seen.reserve = await look(badge);
      await context.close();
    }
    // 통합 메인 · 센터 페이지 아래 예약 구역(같은 BookingForm): 센터(통합 메인만) → 설명회 참석 → 통합 설명회 고름(PR #262 채점 권고 2)
    for (const [key, at] of [['hub', '/'], ['center', '/songdo/']]) {
      const { page, context } = await open(at, width);
      const form = '#reserve [data-booking-form]';
      if (key === 'hub') await page.selectOption(`${form} [name="center_id"]`, 'songdo');
      await page.selectOption(`${form} [name="kind"]`, 'event');
      await page.locator(`${form} [name="event_id"] option[value="${EV_HUB}"]`).waitFor({ state: 'attached', timeout: STALL_WAIT_MS });
      await page.selectOption(`${form} [name="event_id"]`, EV_HUB);
      const badge = page.locator(`${form} [data-event-pick-enrolled-badge]`);
      await badge.waitFor({ state: 'visible' });
      seen[key] = await look(badge);
      if (width === 360) await page.locator(`${form} [data-event-pick]`).screenshot({ path: path.join(SHOTS, `enrolled-badge-${key}-360.png`) });
      await context.close();
    }
    {
      const { page, context } = await open('/events/', width);
      await settle(page);
      await page.locator('[data-event-list][data-loaded="1"] .events__card').first().waitFor({ timeout: STALL_WAIT_MS });
      await page.locator('#events .events__card', { hasText: '통합 설명회' }).first().locator('.events__reserve').click();
      await reserveReady(page);
      seen.popup = await look(page.locator('dialog.pmodal .pmr__enrolled-badge'));
      await context.close();
    }
    {
      const { page, context } = await open(`/events/${EV_HUB}/`, width);
      // 브라우저 다시 판정이 일정 상자를 새로 그린 뒤에 잰다(그리는 사이 옛 칸을 재면 떨어진 칸이라 모양이 빈 값)
      await page.locator('[data-post-article][data-ev-ready="1"]').waitFor({ timeout: STALL_WAIT_MS });
      seen.detail = await look(page.locator('main .post-ev__enrolled').first());
      await context.close();
    }
    {
      // 일정 상세의 일정 상자는 글 안 일정 상자와 같은 부품(화면 통일 가2) — 배지도 같은 모양
      const { page, context } = await open('/notices/234/', width);
      await page.locator('[data-post-article][data-ev-ready="1"]').waitFor({ timeout: STALL_WAIT_MS });
      seen.post = await look(page.locator('.post-body .post-ev__enrolled').first());
      await context.close();
    }
    assert.equal(seen.reserve.text, '재원생 대상');
    assert.deepEqual(seen.reserve, seen.popup, `${width}: /reserve/ 와 창 안 예약 배지가 다름`);
    assert.equal(seen.detail.text, '재원생 대상');
    assert.deepEqual(seen.detail, seen.post, `${width}: 설명회 상세와 글 안 일정 상자 배지가 다름(같은 부품 — post-event.ts eventBoxNode)`);
    assert.deepEqual(seen.reserve, seen.hub, `${width}: /reserve/ 와 통합 메인 예약 구역 배지가 다름`);
    assert.deepEqual(seen.reserve, seen.center, `${width}: /reserve/ 와 센터 페이지 예약 구역 배지가 다름`);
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
    await idle(page, '#reserve [data-booking-form]');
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

// ── 예약 다섯 곳(통합 메인 · 센터 메인 · /reserve/ · 글 안 창 · 일정 목록 창)에 같은 가짜 거절을 보내 보이는 글을 한 시험으로 본다(화면 통일 점검 1219 C · 가3 · 가4) ──
const FIVE = [
  { key: 'hub', name: '통합 메인', path: '/' },
  { key: 'center', name: '센터 메인', path: '/songdo/' },
  { key: 'reserve', name: '/reserve/', path: '/reserve/' },
  { key: 'post', name: '글 안 창', path: '/songdo/notices/' },
  { key: 'events', name: '일정 목록 창', path: '/events/' }, // 설명회 참석만(진단 테스트 · 상담 없음)
];
const fiveWed = () => {
  const t = new Date(Date.now() + 3 * 86400000);
  t.setDate(t.getDate() + ((3 - t.getDay() + 7) % 7));
  return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`;
};
/** 한 곳을 열어 송도센터 · kind(test | event)로 채운다. subject=false 면 과목을 고르지 않는다. width: 화면 폭(기본 360). 돌려주는 form 은 그 곳의 예약 양식 */
async function openFive(place, kind, opts = {}, { subject = true, width = 360, fast = false, from = null, reopen = false } = {}) {
  // from: 앞서 보낸 것과 같은 브라우저에서 — reopen 이면 그 쪽에서 창을 다시 열고(글 안 창은 보던 글에 있음), 아니면 새 탭
  const r = reopen ? from : await open(place.path, width, { ...opts, from });
  const { page } = r;
  let form;
  // 예약 창이 안 열린 까닭(이 PC 의 정적 파일 멈춤 · 쪽 이동)을 실패 글에 남긴다
  const notOpened = async (e) => {
    const body = await page.evaluate(() => document.querySelector('.pmodal__body')?.textContent.trim().slice(0, 60) ?? '창 없음').catch(String);
    throw new Error(`예약 창이 열리지 않음(${page.url()} · ${body})${fiveWhy(r)}: ${e.message}`);
  };
  if (place.key === 'post' && reopen) {
    await page.locator('dialog.pmodal .post__cta a').click();
    await reserveReady(page).catch(notOpened);
    form = page.locator('dialog.pmodal [data-booking-form]');
  } else if (place.key === 'post') {
    if (!opts.before) await settle(page); // 조각을 막은 시험은 목록 조회도 멈춰 있다 — 빌드된 카드를 바로 누른다
    const postId = kind === 'event' ? 231 : 202;
    await page.locator(`[data-list] a[href="/songdo/notices/${postId}/"]`).click();
    await page.waitForFunction(() => document.querySelector('dialog.pmodal [data-post-article]'));
    await page.locator(kind === 'event' ? 'dialog.pmodal .post-ev__btn' : 'dialog.pmodal .post__cta a').click();
    await reserveReady(page).catch(notOpened);
    form = page.locator('dialog.pmodal [data-booking-form]');
  } else if (place.key === 'events') {
    await page.locator('[data-event-list][data-loaded="1"] .events__card').first().waitFor({ timeout: STALL_WAIT_MS });
    await page.locator('#events .events__card').first().locator('.events__reserve').click();
    await reserveReady(page).catch(notOpened);
    form = page.locator('dialog.pmodal [data-booking-form]');
  } else {
    form = page.locator('[data-booking-form]').first();
    await form.locator('[name="kind"]').selectOption(kind);
    if ((await form.locator('[name="center_id"]').inputValue()) !== 'songdo') await form.locator('[name="center_id"]').selectOption('songdo');
    if (kind === 'event') {
      await page.waitForFunction(() => document.querySelectorAll('[data-booking-form] [name="event_id"] option').length > 1);
      await form.locator('[name="event_id"]').selectOption(EV_OPEN);
    }
  }
  if (!fast) await page.evaluate(() => new Promise((res) => setTimeout(res, 3100))); // 3초 안 제출 차단을 넘긴다(fast = 자동 채우기처럼 곧바로)
  if (place.key !== 'post' && place.key !== 'events') {
    // 페이지 양식: 기다리는 동안 일정 목록을 다시 받아 고른 값이 풀렸으면 다시 고른다(풀린 일은 진단 글에 남김)
    if ((await form.locator('[name="kind"]').inputValue()) !== kind) { r.sendLog.push(`종류가 풀림 → 다시 고름`); await form.locator('[name="kind"]').selectOption(kind); }
    if (kind === 'event' && (await form.locator('[name="event_id"]').inputValue()) !== EV_OPEN) {
      r.sendLog.push('설명회 고른 값이 풀림 → 다시 고름');
      await page.waitForFunction((id) => [...document.querySelectorAll('[data-booking-form] [name="event_id"] option')].some((o) => o.value === id), EV_OPEN);
      await form.locator('[name="event_id"]').selectOption(EV_OPEN);
    }
  }
  await form.locator('[name="student_name"]').fill('가짜학생');
  await form.locator('[name="school"]').fill('[가짜]가람중');
  await form.locator('[name="grade"]').selectOption('중1');
  await form.locator('[name="parent_phone"]').fill('010-0000-0000');
  if (kind === 'test') {
    if (subject) await form.locator('[name="subject"]').selectOption('math');
    await form.locator('[name="preferred_date"]').fill(fiveWed());
    await form.locator('[name="preferred_time"]').selectOption('평일 14:00–16:00');
  }
  await form.locator('[name="privacy_agreed"]').check();
  return { ...r, form };
}
/**
 * 누른 뒤의 마지막 안내. 코드 조각이 늦으면 "보낼 준비를 하고 있습니다" · "접수하고 있습니다"가 먼저 뜨고 이어서 바뀐다 —
 * 처음 보인 글을 읽으면 조각이 늦은 날만 떨어졌다(2026-12-24, 조각을 1.5초 늦추면 늘 떨어짐).
 */
const PASSING_NOTICE = /예약을 (보낼 준비를 하|접수하)고 있습니다/;
const lastNotice = (form) => form.locator('[data-form-notice]:not([hidden])').filter({ hasNotText: PASSING_NOTICE });
const fiveText = (loc) => loc.evaluate((el) => el.textContent.replace(/\s+/g, ' ').trim());
/** 양식에 든 값으로 만든 1분 견주기 열쇠(lib/booking-more submitKey — 학생 이름만 바꿔 다른 예약을 만든다) */
async function fiveKey(form, studentName) {
  const v = async (n) => ((await form.locator(`[name="${n}"]`).count()) ? form.locator(`[name="${n}"]`).first().inputValue() : '');
  const kind = await v('kind');
  return submitKey({ kind, center_id: await v('center_id'), student_name: studentName, event_id: kind === 'event' ? await v('event_id') : null, preferred_date: kind === 'event' ? null : await v('preferred_date'), preferred_time: kind === 'event' ? null : await v('preferred_time') });
}
/** 실패 글에 붙이는 진단(보내기 실패 콘솔 글 · 끊긴 요청 · 다시 고른 일 · 보낸 POST 수) */
const fiveWhy = (r) => ` [POST ${r.posts.length}건${r.sendLog.length ? ` · ${r.sendLog.join(' | ')}` : ''}]`;

test('예약 다섯 곳 · 같은 가짜 거절(마감 · 정원 · 정기 휴무 · 1분 · 500) · 과목 빈 칸: 보이는 글이 정한 대로 · 360(화면 통일 점검 1219 가3 · 가4 · C-2)', async () => {
  const CLOSED_DB = '신청이 마감된 설명회입니다.';
  const FULL_DB = '정원이 차서 신청이 마감된 설명회입니다.';
  const CD_DB = '송도센터은(는) 수요일 정기휴무입니다. 다른 날짜를 골라 주세요.';
  const CLOSED_LEAD = '고른 설명회·간담회·행사는 신청이 마감되었습니다.';
  const seen = { full: new Set(), generic: new Set() };
  for (const place of FIVE) {
    const where = place.name;
    const isWindow = place.key === 'post' || place.key === 'events';
    // 1) 관리자 마감: 다섯 곳 모두 "…신청이 마감되었습니다."로 시작. 창 두 곳은 뒷말만 "다른 일정은 [설명회·간담회·행사 일정 보기 →]에서 확인해 주세요." + 실제 링크
    {
      const five = await openFive(place, 'event', { reject: CLOSED_DB });
      const { page, form, context, errors } = five;
      await form.locator('[data-submit]').click();
      await form.locator('[data-submit-error]:not([hidden])').waitFor();
      await shot(page, `five-closed-${place.key}-360.png`);
      const reason = await fiveText(form.locator('[data-submit-reason]'));
      assert.ok(reason.startsWith(CLOSED_LEAD), `${where} 마감: ${reason}${fiveWhy(five)}`);
      assert.doesNotMatch(reason, /설명회 목록/, `${where}: 화면에 없는 이름 "설명회 목록"을 쓰지 않음`);
      if (isWindow) {
        // 센터 화면 위 창은 그 센터 공지사항, 통합 화면 위 창은 통합 일정표(원장님 결정 2026-12-24)
        const [label, href] = place.key === 'post' ? ['공지사항 전체 보기 →', '/songdo/notices/'] : ['설명회·간담회·행사 일정 보기 →', '/events/'];
        assert.equal(reason, `${CLOSED_LEAD} 다른 일정은 ${label}에서 확인해 주세요.`, where);
        const link = form.locator('[data-submit-reason] a');
        assert.equal(await link.textContent(), label, where);
        assert.equal(await link.getAttribute('href'), href, where);
      } else {
        assert.equal(reason, `${CLOSED_LEAD} 목록을 새로 불러왔으니 다른 일정을 고르시거나 진단 테스트 · 상담으로 예약해 주세요.`, where);
      }
      assert.equal(await form.locator('[data-submit-generic]').isHidden(), true, `${where} 마감: "잠시 후 다시" 숨김`);
      assert.deepEqual(errors, [], where);
      await context.close();
    }
    // 2) 정원이 차서 막 닫힘: 다섯 곳 같은 글(센터 전화)
    {
      const five = await openFive(place, 'event', { reject: FULL_DB });
      const { page, form, context } = five;
      await form.locator('[data-submit]').click();
      await form.locator('[data-submit-error]:not([hidden])').waitFor();
      await shot(page, `five-full-${place.key}-360.png`);
      const reason = await fiveText(form.locator('[data-submit-reason]'));
      assert.match(reason, /^방금 마감되었습니다\. 남은 자리는 .+ 문의해 주세요\.$/, `${where} 정원: ${reason}${fiveWhy(five)}`);
      seen.full.add(reason);
      await context.close();
    }
    // 3) 정기 휴무 서버 거절(진단 테스트): 일정 목록 창은 참석만이라 없음
    if (place.key !== 'events') {
      const five = await openFive(place, 'test', { reject: CD_DB });
      const { page, form, context } = five;
      await form.locator('[data-submit]').click();
      await form.locator('[data-submit-error]:not([hidden])').waitFor();
      await shot(page, `five-closedday-${place.key}-360.png`);
      assert.equal(await fiveText(form.locator('[data-submit-reason]')), '고른 날짜는 송도센터 정기 휴무일(수요일)입니다. 휴무 요일이 최근에 바뀌었을 수 있습니다. 다른 날짜를 골라 주세요.', `${where} 정기 휴무${fiveWhy(five)}`);
      assert.equal(await form.locator('[data-submit-generic]').isHidden(), true, `${where} 정기 휴무: "잠시 후 다시" 숨김`);
      await context.close();
    }
    // 4) 1분 안 다시 보내기(방문자 점검 1220 가-1): 다른 화면에서 1분 안에 보낸 예약의 요약(해시)이 저장소에 있을 때 —
    //    같은 예약(학생 이름 · 종류 · 일정 · 센터가 같음)은 보내지 않고 "이 예약은 다시 보내지 않았습니다" 안내, 다른 학생은 바로 보낸다.
    //    옛 1분 기록(weiz.booking.lastSubmit)도 함께 넣는다 — 고치기 전에는 이것만 보고 내용과 상관없이 막았다
    for (const same of [true, false]) {
      const kind = place.key === 'events' ? 'event' : 'test';
      const { page, form, context, posts } = await openFive(place, kind);
      const k = await fiveKey(form, same ? '가짜학생' : '가짜동생');
      await page.evaluate(([key, hash]) => {
        localStorage.setItem('weiz.booking.lastSubmit', String(Date.now()));
        localStorage.setItem(key, JSON.stringify([{ at: Date.now() - 5_000, k: hash }]));
      }, [RECENT_SUBMIT_KEY, k]);
      await form.locator('[data-submit]').click();
      if (same) {
        await lastNotice(form).waitFor();
        assert.equal(await fiveText(form.locator('[data-form-notice]')), '같은 예약을 방금 보내셨습니다. 이 예약은 다시 보내지 않았습니다. 고쳐서 다시 보내시려면 1분 뒤에 눌러 주세요.', `${where} 1분 같은 예약`);
        assert.equal(posts.length, 0, `${where} 1분 같은 예약: 보내지 않음`);
      } else {
        await page.waitForFunction((passing) => [...document.querySelectorAll('[data-booking-result], .pmr [data-result], [data-reserve-result]')].some((el) => !el.hidden) || [...document.querySelectorAll('[data-form-notice]')].some((el) => !el.hidden && !new RegExp(passing).test(el.textContent)), PASSING_NOTICE.source, { timeout: STALL_WAIT_MS });
        assert.equal(await form.locator('[data-form-notice]').isHidden(), true, `${where} 1분 다른 학생: 막는 안내 없음 — ${await fiveText(form.locator('[data-form-notice]')).catch(() => '')}`);
        assert.equal(posts.length, 1, `${where} 1분 다른 학생: 바로 보냄${fiveWhy({ posts, sendLog: [] })}`);
      }
      await context.close();
    }
    // 5) 서버 오류(500): 까닭 줄은 숨고 "잠시 후 다시 시도 … 연락 주세요." — 다섯 곳 같은 글
    {
      const kind = place.key === 'events' ? 'event' : 'test';
      const { page, form, context } = await openFive(place, kind, { fail: true });
      // 자판으로 보내 실패해도 초점이 단추에 남는다(양식 밖 문서로 떨어지지 않음 — PR 402 채점)
      await form.locator('[data-submit]').focus();
      await page.keyboard.press('Enter');
      await form.locator('[data-submit-error]:not([hidden])').waitFor();
      await page.waitForTimeout(100);
      assert.equal(await form.locator('[data-submit]').evaluate((el) => el === document.activeElement), true, `${where} 500: 초점이 [예약하기]에 남음`);
      await shot(page, `five-500-${place.key}-360.png`);
      assert.equal(await form.locator('[data-submit-reason]').isHidden(), true, `${where} 500: 까닭 줄 없음`);
      const generic = await fiveText(form.locator('[data-submit-generic]'));
      assert.match(generic, /^잠시 후 다시 시도해 주세요\. 급하시면 .+ 연락 주세요\.$/, `${where} 500: ${generic}`);
      seen.generic.add(generic);
      await context.close();
    }
    // 6) 진단 테스트 과목: 처음에는 고르지 않은 "선택", 고르지 않고 보내면 "과목을 선택해 주세요."(일정 목록 창은 과목 칸 없음)
    if (place.key !== 'events') {
      const { page, form, context, posts } = await openFive(place, 'test', {}, { subject: false });
      assert.equal(await form.locator('[name="subject"]').inputValue(), '', `${where}: 과목이 처음부터 골라져 있지 않음`);
      assert.equal(await form.locator('[name="subject"] option:checked').textContent(), '선택', where);
      await form.locator('[data-submit]').click();
      await form.locator('[data-error-for="subject"]').waitFor();
      assert.equal(await fiveText(form.locator('[data-error-for="subject"]')), '과목을 선택해 주세요.', `${where} 과목 빈 칸`);
      assert.equal(posts.length, 0, `${where}: 과목 없이 보내지 않음`);
      await shot(page, `five-subject-${place.key}-360.png`);
      await context.close();
    }
  }
  assert.equal(seen.full.size, 1, `정원 거절 글이 다섯 곳 같음: ${[...seen.full].join(' | ')}`);
  assert.equal(seen.generic.size, 1, `500 안내가 다섯 곳 같음: ${[...seen.generic].join(' | ')}`);
});

// 희망 날짜를 자판으로 사람 속도로 침(2026-12-24): 숫자마다 change 가 나고, 그때 min 을 다시 넣으면 Chrome 이 치던 숫자를 버려
// 한국어 화면(연 · 월 · 일)은 27일이 7일로 · 30일이 빈 날짜로, 영어 화면(월 · 일 · 연)은 빈 날짜로 남았다.
// 날짜 칸의 차례는 브라우저 언어를 따른다: 한국어로 켜되, 말을 안 듣는 실행기도 있어 제품 코드가 없는 빈 쪽에서 맞는 차례를 먼저 찾는다.
// 달력에서 고르기는 값이 한 번에 들어오므로(fill = input + change) 그 길도 함께 본다
async function typeDate(page, date, [y, m, d], order) {
  await date.fill('');
  await date.focus();
  if (order === 'ymd') {
    await page.keyboard.type(y, { delay: 80 });
    await page.keyboard.press('ArrowRight'); // 연도 칸은 여섯 자리까지 받아 저절로 넘어가지 않는다
    await page.keyboard.type(m + d, { delay: 80 });
  } else await page.keyboard.type(m + d + y, { delay: 80 });
}
test('예약 네 곳(통합 메인 · 센터 메인 · /reserve/ · 글 안 창): 희망 날짜를 자판으로 천천히 쳐도 끊기지 않고, 달력처럼 한 번에 넣어도 그대로 · 360 · 1280', async (t) => {
  const korean = await chromium.launch({ args: ['--lang=ko-KR'], env: { ...process.env, LANGUAGE: 'ko' } });
  t.after(() => korean.close());
  // 일의 첫 숫자만으로도 날짜가 되는 두 자리 날(끊기면 틀린 날이 남는다)
  // 두 자리 날 수요일: 01 ~ 09일은 첫 숫자 0 이 날짜가 되지 않아 이 결함이 드러나지 않는다
  const wed = new Date(`${fiveWed()}T00:00:00Z`);
  while (wed.getUTCDate() < 10) wed.setUTCDate(wed.getUTCDate() + 7);
  const [y, m, d] = wed.toISOString().slice(0, 10).split('-');
  const bare = await korean.newPage();
  await bare.setContent('<input type="date" min="2026-01-01">');
  let order = '';
  for (const o of ['ymd', 'mdy']) {
    await typeDate(bare, bare.locator('input'), [y, m, d], o);
    if (!order && (await bare.locator('input').inputValue()) === `${y}-${m}-${d}`) order = o;
  }
  await bare.close();
  assert.ok(order, '빈 쪽의 날짜 칸을 칠 차례를 찾지 못함');
  for (const width of [360, 1280]) {
    for (const place of FIVE.filter((p) => p.key !== 'events')) {
      const where = `${place.name} ${width} ${order}`;
      const { page, form, context, errors } = await openFive(place, 'test', { on: korean }, { width, fast: true });
      const date = form.locator('[name="preferred_date"]');
      const time = form.locator('[name="preferred_time"]');
      // 달력처럼 한 번에
      await date.fill(`${y}-${m}-${d}`);
      assert.equal(await date.inputValue(), `${y}-${m}-${d}`, `${where}: 한 번에 넣은 날짜`);
      assert.match((await date.getAttribute('min')) ?? '', /^\d{4}-\d{2}-\d{2}$/, `${where}: 오늘보다 앞은 막음`);
      // 비우고 한 자씩
      await typeDate(page, date, [y, m, d], order);
      assert.equal(await date.inputValue(), `${y}-${m}-${d}`, `${where}: 자판으로 친 날짜`);
      // 친 날짜로 희망 시간을 고를 수 있다
      await time.selectOption('평일 16:00–18:00');
      assert.equal(await time.inputValue(), '평일 16:00–18:00', `${where}: 희망 시간`);
      // 일요일을 넣으면 안내도 그대로 뜬다
      const sunday = new Date(`${y}-${m}-${d}T00:00:00Z`);
      sunday.setUTCDate(sunday.getUTCDate() + 4);
      await date.fill(sunday.toISOString().slice(0, 10));
      await form.locator('[data-day-hint]').filter({ hasText: '일요일' }).waitFor();
      assert.deepEqual(errors, [], where);
      await context.close();
    }
  }
});

test('예약 네 곳: 희망 날짜의 가장 이른 날은 한국 시간 오늘 — 자정을 넘기면 다음 날로 바뀌고 지난 날은 받지 않음 · 360 · 1280', async () => {
  // 쪽의 시계만 옮긴다: 한국 시간 수요일 9시에 열고, 다음 날 0시 1분으로. 두 때 모두 세계 표준시로는 같은 날이라 표준시로 센 오늘이면 떨어진다
  const day = fiveWed();
  const next = new Date(new Date(`${day}T00:00:00Z`).getTime() + 86400000).toISOString().slice(0, 10);
  const shift = new Date(`${day}T00:00:00Z`).getTime() - Date.now();
  const before = (context) =>
    context.addInitScript((ms) => {
      const Real = Date;
      window.weizShift = ms;
      window.Date = class extends Real {
        constructor(...a) {
          if (a.length) super(...a);
          else super(Real.now() + window.weizShift);
        }
        static now() {
          return Real.now() + window.weizShift;
        }
      };
    }, shift);
  for (const width of [360, 1280]) {
    for (const place of FIVE.filter((p) => p.key !== 'events')) {
      const where = `${place.name} ${width}`;
      const { page, form, context, errors, posts } = await openFive(place, 'test', { before }, { width, fast: true });
      const date = form.locator('[name="preferred_date"]');
      const min = () => date.getAttribute('min');
      assert.equal(await min(), day, `${where}: 자정 전 가장 이른 날`);
      assert.equal(await date.evaluate((e) => e.validity.rangeUnderflow), false, `${where}: 오늘은 고를 수 있음`);
      await page.evaluate(() => (window.weizShift += (15 * 60 + 1) * 60_000));
      // 자정이 지난 뒤 칸을 바꾸면 가장 이른 날도 넘어간다
      await date.fill(next);
      await page.waitForFunction((d) => document.querySelector('dialog.pmodal[open] [name="preferred_date"], [name="preferred_date"]')?.min === d, next, { timeout: 5000 }).catch(() => undefined);
      assert.equal(await min(), next, `${where}: 자정을 넘긴 뒤 가장 이른 날`);
      // 지난 날을 넣고 보내면 그 칸에서 막는다
      await date.fill(day);
      await form.locator('[data-submit]').click();
      await form.getByText('오늘 이후 날짜를 선택해 주세요.').first().waitFor();
      assert.equal(posts.length, 0, `${where}: 지난 날로 예약이 나감`);
      assert.deepEqual(errors, [], where);
      await context.close();
    }
  }
});

test('예약 네 곳: 동의한 뒤 센터를 바꾸면 동의가 풀리고 까닭을 알림 · 동의문의 법인 · 방침 링크도 바뀐 센터 것 · 다시 동의해야 보냄 · 360 · 1280', async () => {
  const places = [...FIVE.filter((p) => p.key !== 'post' && p.key !== 'events'), { key: 'modal', name: '창 안 예약' }];
  for (const width of [360, 1280]) {
    for (const place of places) {
      const where = `${place.name} ${width}`;
      let r;
      if (place.key === 'modal') {
        r = await open('/notices/', width);
        await settle(r.page);
        await card(r.page, '[가짜] 5개 센터 통합 설명회 안내').locator('[data-slot="ev-reserve"]').click();
        await reserveReady(r.page);
        r.form = r.page.locator('dialog.pmodal [data-booking-form]');
        await r.form.locator('[name="center_id"]').selectOption('songdo');
        await r.page.evaluate(() => new Promise((res) => setTimeout(res, 3100)));
        await fillPerson(r.page);
      } else r = await openFive(place, 'test', {}, { width });
      const { form, page, posts, errors, context } = r;
      const agree = form.locator('[name="privacy_agreed"]');
      const note = form.locator('[data-consent-recheck]');
      const corp = async () => (await form.locator('[data-consent-corp]').first().textContent()).trim();
      assert.equal(await agree.isChecked(), true, `${where}: 처음 동의`);
      const before = await corp();
      await form.locator('[name="center_id"]').selectOption('cheongna');
      assert.equal(await agree.isChecked(), false, `${where}: 센터를 바꿨는데 동의가 그대로`);
      assert.equal(await fiveText(note), '센터가 바뀌어 개인정보 동의를 다시 확인해 주세요.', where);
      assert.equal(await note.isVisible(), true, `${where}: 알림이 보임`);
      assert.match(before, /송도/, where);
      assert.match(await corp(), /청라/, `${where}: 수집 주체`);
      assert.equal(await form.locator('[data-consent-link]').getAttribute('href'), '/privacy/#cheongna', where);
      // 동의하지 않고 누르면 나가지 않는다
      await form.locator('[data-submit]').click();
      await form.locator('[data-error-for="privacy_agreed"]').waitFor();
      assert.equal(posts.length, 0, `${where}: 동의 없이 나감`);
      await agree.check();
      assert.equal(await fiveText(note), '', `${where}: 다시 동의하면 알림이 사라짐`);
      // 동의하지 않은 채 센터를 바꾸면 알릴 것이 없다
      await agree.uncheck();
      await form.locator('[name="center_id"]').selectOption('songdo');
      assert.equal(await fiveText(note), '', `${where}: 동의 전에는 알림 없음`);
      await agree.check();
      await form.locator('[data-submit]').click();
      await page.locator('[data-booking-result]:not([hidden])').waitFor();
      assert.equal(posts[0].body.center_id, 'songdo', where);
      assert.deepEqual(errors, [], where);
      await context.close();
    }
  }
});

test('예약 네 곳: "예약 중…"인 동안 모든 칸과 단추가 잠기고, 끝나면 풀림 · 실패하면 넣었던 값 그대로 풀림 · 360 · 1280(PR 368 · 374 채점)', async () => {
  /** 칸마다 [이름, 잠김, 값 · 고름] */
  const fields = (form) => form.evaluate((f) => [...f.elements].map((el) => [el.name || el.textContent.trim().slice(0, 12), el.disabled, el.type === 'checkbox' ? el.checked : (el.value ?? '')]));
  const open3 = (list) => list.filter(([, off]) => !off).map(([name]) => name);
  const places = [...FIVE.filter((p) => p.key !== 'post' && p.key !== 'events'), { key: 'modal', name: '창 안 예약' }];
  for (const [width, fail] of [[360, false], [1280, false], [360, true]]) {
    for (const place of places) {
      const where = `${place.name} ${width}${fail ? ' 실패' : ''}`;
      let release;
      const hold = new Promise((r) => { release = r; });
      let r;
      if (place.key === 'modal') {
        r = await open('/notices/', width, { hold, fail });
        await settle(r.page);
        await card(r.page, '[가짜] 5개 센터 통합 설명회 안내').locator('[data-slot="ev-reserve"]').click();
        await reserveReady(r.page);
        r.form = r.page.locator('dialog.pmodal [data-booking-form]');
        await r.form.locator('[name="center_id"]').selectOption('songdo');
        await r.page.evaluate(() => new Promise((res) => setTimeout(res, 3100)));
        await fillPerson(r.page);
      } else r = await openFive(place, 'test', { hold, fail }, { width });
      const { form, page, posts, context } = r;
      const center = form.locator('[name="center_id"]');
      const before = await fields(form);
      assert.ok(open3(before).includes('center_id') && open3(before).includes('student_name'), `${where}: 누르기 전`);
      await form.locator('[data-submit]').click();
      for (let i = 0; i < STALL_WAIT_MS / 100 && posts.length === 0; i += 1) await page.waitForTimeout(100);
      assert.equal(await fiveText(form.locator('[data-submit]')), '예약 중…', where);
      assert.deepEqual(open3(await fields(form)), [], `${where}: 예약 중인데 열려 있는 칸 · 단추`);
      if (width === 360 && !fail) await shot(page, `send-lock-${place.key}.png`);
      release();
      if (fail) {
        await form.locator('[data-submit-error]:not([hidden])').waitFor({ timeout: STALL_WAIT_MS });
        assert.deepEqual(await fields(form), before, `${where}: 넣었던 값 그대로 풀리지 않음`);
        await context.close();
        continue;
      }
      const done = page.locator('[data-booking-result]:not([hidden])').first();
      await done.waitFor({ timeout: STALL_WAIT_MS });
      assert.equal(posts[0].body.center_id, 'songdo', where);
      await done.locator('[data-another]').click();
      await form.locator('[data-submit]').waitFor();
      assert.equal(await center.isDisabled(), false, `${where}: 끝난 뒤에는 풀림`);
      await context.close();
    }
  }
});

test('예약 세 화면: 다른 쪽에 갔다가 뒤로 오면 되살아난 센터 · 종류에 동의문 법인 이름 · 보이는 칸이 맞음 · 360 · 1280(PR 368 채점)', async () => {
  for (const width of [360, 1280]) {
    for (const place of FIVE.filter((p) => p.key !== 'post' && p.key !== 'events')) {
      const where = `${place.name} ${width}`;
      const { page, form, context, errors } = await openFive(place, 'consult', {}, { width, fast: true });
      await form.locator('[name="center_id"]').selectOption('cheongna');
      const other = form.locator('input[name="interest"][value="기타"]');
      await form.locator('label', { has: page.locator('input[name="interest"][value="기타"]') }).click();
      await form.locator('[name="privacy_agreed"]').check();
      const state = () =>
        form.evaluate((f) => {
          const seen = (el) => el.getClientRects().length > 0;
          return {
            center: f.elements.center_id.value,
            kind: f.elements.kind.value,
            agree: f.elements.privacy_agreed.checked,
            corp: f.querySelector('[data-consent-corp]').textContent.trim(),
            link: f.querySelector('[data-consent-link]').getAttribute('href'),
            method: seen(f.elements.method),
            subject: seen(f.elements.subject),
            other: seen(f.elements.interest_other),
          };
        });
      const before = await state();
      assert.equal(await other.isChecked(), true, where);
      assert.match(before.corp, /청라/, where);
      assert.deepEqual([before.method, before.subject, before.other], [true, false, true], `${where}: 시험 전제 — 상담 칸`);
      await page.goto(`${BASE}/privacy/`);
      await page.goBack();
      await page.waitForFunction(() => document.querySelector('[data-booking-form]')?.elements.center_id.value === 'cheongna');
      // 되살리기 뒤의 맞춤은 쪽이 다 열린 때(pageshow) 끝난다
      await page.waitForLoadState('load');
      await page.evaluate(() => new Promise((res) => setTimeout(res, 300)));
      assert.deepEqual(await state(), before, `${where}: 뒤로 온 뒤`);
      await shot(page, `back-${place.key}-${width}.png`);
      assert.deepEqual(errors, [], where);
      await context.close();
    }
  }
});

test('예약 다섯 곳 · 접수 완료: 진단 테스트는 그 센터의 [오시는 길], 설명회는 지도 대신 일정의 장소(비면 줄 없음) · 360 · 1280', async () => {
  const at = (location) => ({ ...DATA, events: DATA.events.map((e) => (e.id === EV_OPEN ? { ...e, location } : e)) });
  for (const width of [360, 1280]) {
    for (const place of FIVE) {
      for (const [kind, location] of [['test'], ['event', '[가짜] 시민회관 소강당'], ['event', '  ']]) {
        if (kind === 'test' && place.key === 'events') continue;
        // 1280 은 양식 하나 · 창 하나로 충분하고, 빈 장소는 폭과 상관없어 360 의 양식 · 창 하나씩만
        if (width === 1280 && !['center', 'post'].includes(place.key)) continue;
        if (location === '  ' && (width === 1280 || !['reserve', 'post'].includes(place.key))) continue;
        const where = `${place.name} ${width} ${kind} ${location ?? ''}`;
        const { page, form, context, errors, posts } = await openFive(place, kind, kind === 'event' ? { data: at(location) } : {}, { width });
        await form.locator('[data-submit]').click();
        const done = page.locator('[data-booking-result]:not([hidden])');
        await done.waitFor();
        assert.equal(posts.length, 1, where);
        const map = done.getByRole('link', { name: '오시는 길' });
        const place_ = await done.locator('[data-booking-summary] > div', { has: page.locator('dt', { hasText: /^장소$/ }) }).evaluateAll((ds) => ds.map((d) => d.querySelector('dd').textContent));
        assert.equal(await map.count(), kind === 'test' ? 1 : 0, `${where}: [오시는 길]`);
        assert.deepEqual(place_, kind === 'event' && location.trim() ? [location] : [], `${where}: 장소 줄`);
        if (kind === 'test') {
          assert.equal(await map.getAttribute('href'), '/songdo/#map', where);
          await map.click();
          await page.waitForURL('**/songdo/#map');
          await page.waitForFunction(() => { const r = document.querySelector('#map')?.getBoundingClientRect(); return r && r.top >= 0 && r.top < innerHeight / 2; });
          assert.equal(await dialogOpen(page), false, `${where}: 지도 자리에 창이 덮지 않음`);
        }
        assert.deepEqual(errors, [], where);
        await context.close();
      }
    }
  }
});

test('설명회 안내 글: 1280 첫 화면에 일시 · [참석 예약]이 보임(글 화면 · 바로 보기 창) · 360 은 큰 그림 아래 일정 상자 그대로', async () => {
  const box = (page, scope) =>
    page.locator(scope).first().evaluate((root) => {
      const f = (s) => { const r = root.querySelector(s).getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width }; };
      return { cover: f('.post__cover:not([hidden])'), body: f('.post-body'), box: f('.post-ev'), when: f('.post-ev__when'), btn: f('.post-ev__btn'), h: innerHeight, w: innerWidth };
    });
  for (const modal of [false, true]) {
    const where = modal ? '창' : '글 화면';
    const { page, context } = await open(modal ? '/songdo/notices/' : '/songdo/notices/231/', 1280);
    await page.setViewportSize({ width: 1280, height: 720 });
    if (modal) {
      await settle(page);
      await page.locator('[data-list] a[href="/songdo/notices/231/"]').first().click();
      await page.waitForFunction(() => document.querySelector('dialog.pmodal .post-ev__btn'));
      await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => undefined))));
    }
    const m = await box(page, modal ? 'dialog.pmodal [data-post-article]' : '[data-post-article]');
    assert.ok(m.when.bottom <= m.h && m.btn.bottom <= m.h, `${where}: 일시 ${m.when.bottom} · 단추 ${m.btn.bottom} 이 첫 화면(${m.h}) 아래`);
    assert.ok(m.cover.left >= m.box.right && m.cover.right <= m.w, `${where}: 그림이 상자 옆에 겹치지 않게`);
    // 그림은 본문 폭 안(오른쪽 끝이 본문과 같게, 사이트 채점 2026-12-27) — 폭 256px 은 일시가 한 줄로 남는 가장 큰 폭(280px 이면 12월 두 자리 날이 두 줄)
    assert.ok(Math.abs(m.cover.right - m.body.right) <= 1, `${where}: 그림 오른쪽 ${m.cover.right} · 본문 오른쪽 ${m.body.right}`);
    assert.ok(m.cover.width >= 256, `${where}: 그림 폭 ${m.cover.width}`);
    assert.ok(m.when.bottom - m.when.top < 40, `${where}: 일시가 두 줄(${m.when.bottom - m.when.top}px)`);
    await context.close();
  }
  const { page, context } = await open('/songdo/notices/231/', 360);
  const m = await box(page, '[data-post-article]');
  assert.ok(m.cover.width === 320 && m.box.top >= m.cover.bottom, '360: 그림 아래 상자');
  await context.close();
});

// 자동 채우기처럼 연 뒤 3초 안에 누름(전체 돌아보기 1221 고치면 좋은 것 1): 다시 누르게 하지 않고 "접수 중…"으로 잠갔다가 남은 시간 뒤 저절로 한 번만 보낸다.
// 3초 뒤 누름은 기다림 없이 바로 보낸다. 1분 같은 예약 막기는 위 "예약 다섯 곳" 4) 가 그대로 본다
test('예약 네 곳(통합 메인 · 센터 메인 · /reserve/ · 글 안 창): 3초 안에 누르면 "접수 중…" 잠금 + 안내(role=status) → 두 번 눌러도 저절로 한 번만 접수 · 3초 뒤 누르면 곧바로 · 360 · 1280', async () => {
  const WAITING = '예약을 접수하고 있습니다. 잠시만 기다려 주세요.';
  const done = (page, where, posts) =>
    page.waitForFunction(() => [...document.querySelectorAll('[data-booking-result], .pmr [data-result], [data-reserve-result]')].some((el) => !el.hidden), null, { timeout: STALL_WAIT_MS }).catch((e) => {
      if (e?.name !== 'TimeoutError') throw e;
      assert.fail(`${where}: 접수 안내가 뜨지 않음(보낸 예약 ${posts.length}건)`);
    });
  for (const width of [360, 1280]) {
    for (const place of FIVE.filter((p) => p.key !== 'events')) {
      const where = `${place.name} ${width}`;
      // 1) 3초 안
      {
        const { page, form, context, posts, errors } = await openFive(place, 'test', { hold3s: true }, { width, fast: true });
        const submit = form.locator('[data-submit]');
        await pressEarly(page, submit, STALL_WAIT_MS);
        const notice = form.locator('[data-form-notice]');
        assert.equal(await fiveText(notice), WAITING, `${where}: 접수 중 안내`);
        assert.equal(await notice.getAttribute('role'), 'status', `${where}: 화면 읽기 도구에 전함`);
        assert.equal(await submit.isDisabled(), true, `${where}: 단추 잠금`);
        assert.equal(await fiveText(submit), '접수 중…', where);
        assert.equal(await submit.getAttribute('aria-busy'), 'true', where);
        assert.equal(posts.length, 0, `${where}: 기다리는 동안 보내지 않음`);
        await shot(page, `fast-wait-${place.key}-${width}.png`);
        // 두 번째 누름(잠긴 단추 대신 Enter · requestSubmit — 같은 submit 길)
        await form.locator('[name="student_name"]').press('Enter');
        await form.evaluate((f) => f.requestSubmit());
        assert.equal(await releaseFill(page), 1, `${where}: 기다림은 하나(두 번 눌러도)`);
        await done(page, `${where}: 3초가 찬 뒤`, posts);
        assert.equal(await waitedAgain(page), 0, `${where}: 3초가 찬 뒤 또 기다림`);
        await page.waitForTimeout(500);
        assert.equal(posts.length, 1, `${where}: 저절로 한 번만 접수${fiveWhy({ posts, sendLog: [] })}`);
        assert.equal(await notice.isHidden(), true, `${where}: 접수 뒤 안내 숨김`);
        await shot(page, `fast-done-${place.key}-${width}.png`);
        assert.deepEqual(errors, [], where);
        await context.close();
      }
      // 2) 3초 뒤: 기다림 안내 없이 곧바로
      if (width === 360) {
        const { page, form, context, posts } = await openFive(place, 'test', {}, { width });
        await form.locator('[data-submit]').click();
        await done(page, `${where} 3초 뒤`, posts);
        assert.equal(posts.length, 1, `${where} 3초 뒤: 곧바로 접수`);
        assert.notEqual(await fiveText(form.locator('[data-form-notice]')), WAITING, `${where} 3초 뒤: 기다림 안내 없음`);
        await context.close();
      }
    }
  }
});

// 3초 안에 누르고 기다리는 사이 떠나면 보내지 않는다(PR #295 채점 B1): 글 안 창은 [닫기] · Esc · 뒤로, 페이지 양식은 다른 쪽으로 갔다가 뒤로(뒤로 가기 캐시로 돌아와도 늦게 나가지 않음).
// 기다리는 동안 칸은 잠긴다(고친 값이 반영되지 않는 일이 없게)
test('예약 네 곳: 3초 안에 누르고 기다리는 사이 창 닫기 · Esc · 뒤로 · 다른 쪽으로 가면 보내지 않음(돌아와도 0건) · 기다리는 동안 칸 잠금 · 360 · 1280', async () => {
  const cases = [
    ...['close', 'esc', 'back'].map((how) => ({ place: FIVE.find((p) => p.key === 'post'), how })),
    ...['hub', 'center', 'reserve'].map((key) => ({ place: FIVE.find((p) => p.key === key), how: 'leave' })),
  ];
  for (const width of [360, 1280]) {
    for (const { place, how } of cases) {
      const where = `${place.name} ${how} ${width}`;
      const { page, form, context, posts } = await openFive(place, 'test', { hold3s: true }, { width, fast: true });
      await pressEarly(page, form.locator('[data-submit]'), STALL_WAIT_MS);
      assert.equal(await form.locator('[data-submit]').isDisabled(), true, where);
      // 기다리는 동안 칸 잠금(보냄 0건을 먼저 보고, 잠금은 끝에 단언)
      const lock = [await form.locator('[name="student_name"]').isDisabled(), await form.locator('[name="preferred_date"]').isDisabled()];
      if (how === 'leave' && width === 360) await shot(page, `wait-lock-${place.key}-360.png`);
      if (how === 'close') await page.locator('dialog.pmodal .pmodal__btn--close').click();
      else if (how === 'esc') await page.keyboard.press('Escape');
      else if (how === 'back') await page.goBack();
      else {
        await page.goto(`${BASE}/results/`);
        await page.waitForTimeout(500);
        await page.goBack();
      }
      // 떠난 뒤에 3초가 찬다(다음 쪽이 늦게 와도 떠나기 전에 차지 않게 붙잡아 둠) → 보내는 데 걸릴 만큼 기다려 본다
      await releaseFill(page);
      await page.waitForTimeout(1_500);
      assert.equal(posts.length, 0, `${where}: 떠났는데 접수됨`);
      assert.deepEqual(lock, [true, true], `${where}: 기다리는 동안 이름 · 날짜 칸 잠금`);
      if (how === 'leave' && width === 360) await shot(page, `wait-left-${place.key}-360.png`);
      if (how === 'close' && width === 360) await shot(page, 'wait-closed-post-360.png');
      await context.close();
    }
  }
});

// 바로 보기 창 예약 양식에 적다가 보내지 않고 떠나면 "보내지 않았다"를 알린다(마지막 점검 1223b 알려진 한계 L6):
// 글 → 예약으로 왔으면 [닫기] · Esc · 뒤로는 보던 글로 돌아가므로(창은 열린 채) 창 안 알림 줄, 목록에서 예약 창을 바로 열었으면 창이 닫히므로
// 창 밖 알림(아래 줄을 가리지 않고 몇 초 뒤 사라짐). 적은 것 없이 떠나거나 접수를 마친 뒤 떠나면 알리지 않는다
test('바로 보기 창: 예약 양식에 적다가 떠나면 "예약을 보내지 않았습니다." — 글로 돌아가면 창 안 알림 줄 · 창이 닫히면 창 밖 알림 · 안 적고 떠나거나 접수 뒤는 없음 · 360 · 1280(1223b L6)', async () => {
  const UNSENT = '예약을 보내지 않았습니다.';
  const post = FIVE.find((p) => p.key === 'post');
  const events = FIVE.find((p) => p.key === 'events');
  const note = (page) => page.evaluate(() => document.querySelector('dialog.pmodal .pmodal__note')?.textContent.trim() ?? null);
  const toast = (page) => page.evaluate(() => {
    const t = document.querySelector('.pmodal-toast');
    if (!t) return null;
    const r = t.getBoundingClientRect();
    const bar = [...document.querySelectorAll('.bottom-bar')].map((b) => b.getBoundingClientRect()).find((b) => b.height > 0);
    return { text: t.textContent.trim(), role: t.getAttribute('role'), shown: r.height > 0 && getComputedStyle(t).display !== 'none', bottom: r.bottom, left: r.left, right: r.right, barTop: bar ? bar.top : null, vw: innerWidth };
  });
  const leave = async (page, how) => {
    if (how === 'close') await page.locator('dialog.pmodal .pmodal__btn--close').click();
    else if (how === 'esc') await page.keyboard.press('Escape');
    else await page.goBack();
  };
  for (const width of [360, 1280]) {
    // 글 → 예약 → 떠남: 보던 글로(창 열린 채) + 창 안 알림 줄
    for (const how of ['close', 'esc', 'back']) {
      const where = `글 → 예약 ${how} ${width}`;
      const { page, context, posts, errors } = await openFive(post, 'test', {}, { width, fast: true });
      await leave(page, how);
      await page.locator('dialog.pmodal[open] [data-post-article]').waitFor({ state: 'visible', timeout: STALL_WAIT_MS });
      assert.equal(await note(page), UNSENT, `${where}: 보던 글로 돌아오며 창 안 알림 줄`);
      assert.equal(await page.locator('dialog.pmodal .pmodal__note').getAttribute('role'), 'status', `${where}: 화면 읽기 프로그램이 읽음`);
      if (how === 'close') await shot(page, `unsent-note-post-${width}.png`);
      assert.equal(posts.length, 0, `${where}: 보내지 않음`);
      assert.deepEqual(errors, [], where);
      await context.close();
    }
    // 목록에서 예약 창을 바로 열고 떠남: 창이 닫히고 창 밖 알림
    for (const how of ['close', 'esc']) {
      const where = `일정 목록 예약 창 ${how} ${width}`;
      const { page, context, posts, errors } = await openFive(events, 'event', {}, { width, fast: true });
      await leave(page, how);
      await page.waitForFunction(() => !document.querySelector('dialog.pmodal')?.open);
      const t = await toast(page);
      if (how === 'close') await shot(page, `unsent-toast-events-${width}.png`);
      assert.ok(t, `${where}: 알림 칸`);
      assert.equal(t.text, UNSENT, `${where}: 적다가 닫으면 알림`);
      assert.equal(t.role, 'status', `${where}: 화면 읽기 프로그램이 읽음`);
      assert.equal(t.shown, true, `${where}: 보임`);
      assert.ok(t.left >= 0 && t.right <= t.vw, `${where}: 화면 안(${t.left}~${t.right} / ${t.vw})`);
      if (t.barTop !== null) assert.ok(t.bottom <= t.barTop, `${where}: 아래 줄(${t.barTop}px)을 가리지 않음(알림 아래끝 ${t.bottom}px)`);
      await page.waitForFunction(() => !document.querySelector('.pmodal-toast')?.textContent, null, { timeout: 9_000 });
      assert.equal(posts.length, 0, `${where}: 보내지 않음`);
      assert.deepEqual(errors, [], where);
      await context.close();
    }
    // 안 적고 떠나기: 글 → 예약 화면만 열었다 [닫기]
    {
      const r = await open(post.path, width, {});
      const { page } = r;
      await settle(page);
      await page.locator('[data-list] a[href="/songdo/notices/202/"]').click();
      await page.waitForFunction(() => document.querySelector('dialog.pmodal [data-post-article]'));
      await page.locator('dialog.pmodal .post__cta a').click();
      await reserveReady(page);
      await page.locator('dialog.pmodal .pmodal__btn--close').click();
      await page.locator('dialog.pmodal[open] [data-post-article]').waitFor({ state: 'visible', timeout: STALL_WAIT_MS });
      assert.equal(await note(page), '', `안 적고 떠나기 ${width}: 알림 없음`);
      assert.deepEqual(r.errors, [], `안 적고 떠나기 ${width}`);
      await r.context.close();
    }
    // 접수 뒤 떠나기
    {
      const { page, form, context, posts, errors } = await openFive(post, 'test', {}, { width });
      await form.locator('[data-submit]').click();
      await page.locator('dialog.pmodal [data-booking-result]:not([hidden])').waitFor({ state: 'visible', timeout: STALL_WAIT_MS });
      assert.equal(posts.length, 1, `접수 뒤 ${width}: 한 번 접수`);
      await page.locator('dialog.pmodal .pmodal__btn--close').click();
      await page.locator('dialog.pmodal[open] [data-post-article]').waitFor({ state: 'visible', timeout: STALL_WAIT_MS });
      assert.equal(await note(page), '', `접수 뒤 떠나기 ${width}: 알림 없음`);
      await page.locator('dialog.pmodal .pmodal__btn--close').click();
      await page.waitForFunction(() => !document.querySelector('dialog.pmodal')?.open);
      const t = await toast(page);
      assert.equal(t ? t.shown : false, false, `접수 뒤 창 닫기 ${width}: 창 밖 알림 없음(${t && t.text})`);
      assert.deepEqual(errors, [], `접수 뒤 ${width}`);
      await context.close();
    }
  }
});

// 예약 요청이 이미 나간 뒤("예약 중…") 창을 떠나면 접수될 수 있으므로 "보내지 않았습니다"라고 하지 않는다(PR #336 채점 B1 — 서버는 201 인데 틀린 알림이 떠
// 같은 예약을 또 넣게 했다). 보내는 중이라고 알리고, 답이 오면 그 결과를 알린다. 서버의 답은 시험이 놓아줄 때까지 붙잡아 둔다(시간에 기대지 않음)
const SENT = {
  unsent: '예약을 보내지 않았습니다.',
  sending: '예약을 보내고 있습니다. 결과가 나오면 알려 드리겠습니다.',
  ok: '예약이 접수되었습니다. 센터에서 확인한 뒤 연락드립니다.',
  fail: '예약이 접수되지 않았습니다. 잠시 후 다시 예약해 주세요.',
  full: '예약이 접수되지 않았습니다. 방금 마감되었습니다. 남은 자리는 032-000-0000으로 문의해 주세요.',
  cut: '예약이 접수됐는지 확인하지 못했습니다. 다시 보내기 전에 송도센터(032-000-0000)로 전화해 확인해 주세요.',
};
/** 지금 보이는 예약 알림: 창이 열려 있으면 창 안 알림 줄(note), 닫혀 있으면 창 밖 알림(toast). both: 두 자리에 함께 뜸 */
const sentWord = (page) =>
  page.evaluate(() => {
    const seen = (el) => (el && el.getClientRects().length > 0 ? el.textContent.replace(/\s+/g, ' ').trim() : '');
    const open = Boolean(document.querySelector('dialog.pmodal')?.open);
    const note = document.querySelector('dialog.pmodal .pmodal__note');
    const toast = document.querySelector('.pmodal-toast');
    const on = open ? note : toast;
    const r = on?.getBoundingClientRect();
    return { where: open ? 'note' : 'toast', text: seen(on), both: Boolean(seen(note) && seen(toast)), role: on?.getAttribute('role') ?? null, inside: !r || (r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight) };
  });
const waitWord = async (page, text, where) => {
  await page
    // 바라는 말이 뜨거나, 보내는 중이 아닌 다른 말이 뜨면(틀린 알림) 멈추고 견준다
    .waitForFunction(([t, sending]) => [...document.querySelectorAll('.pmodal__note, .pmodal-toast')].map((el) => el.textContent.replace(/\s+/g, ' ').trim()).some((v) => v === t || (v && v !== sending)), [text, SENT.sending], { timeout: STALL_WAIT_MS })
    .catch(() => undefined);
  const w = await sentWord(page);
  assert.equal(w.text, text, where + ': 알림');
  assert.equal(w.both, false, where + ': 한 곳에만');
  assert.equal(w.role, 'status', where + ': 화면 읽기 프로그램이 읽음');
  assert.equal(w.inside, true, where + ': 화면 안');
  return w;
};
/** 양식을 채워 [예약하기]를 누르고 요청이 나간 것까지 본다. release() 를 부르면 서버가 답한다. before: 누르기 바로 앞에 할 일(요청은 10초 뒤 끊기므로 오래 걸리는 준비는 여기서) */
async function sendHeld(place, opts, width, before = async () => undefined) {
  let release;
  const hold = new Promise((r) => { release = r; });
  const r = await openFive(place, place.key === 'events' ? 'event' : 'test', { ...opts, hold }, { width });
  await before(r);
  await r.form.locator('[data-submit]').click();
  for (let i = 0; i < STALL_WAIT_MS / 100 && r.posts.length === 0; i += 1) await r.page.waitForTimeout(100);
  assert.equal(r.posts.length, 1, place.name + ' ' + width + ': 시험 전제 — 요청이 나감');
  assert.equal(await fiveText(r.form.locator('[data-submit]')), '예약 중…', '시험 전제 — 답을 기다리는 중');
  return { ...r, release };
}
const POST_EVENTS = FIVE.filter((p) => p.key === 'post' || p.key === 'events');
/** 창을 떠나고, 떠난 화면이 될 때까지 기다린다(글 안 창 → 보던 글, 일정 목록 창 → 창 닫힘) */
async function leaveSending(page, place, how = 'close') {
  if (how === 'close') await page.locator('dialog.pmodal .pmodal__btn--close').click();
  else if (how === 'esc') await page.keyboard.press('Escape');
  else await page.goBack();
  if (place.key === 'post') await page.locator('dialog.pmodal[open] [data-post-article]').waitFor({ state: 'visible', timeout: STALL_WAIT_MS });
  else await page.waitForFunction(() => !document.querySelector('dialog.pmodal')?.open);
}

for (const [name, opts, text] of [
  ['늦은 201', {}, () => SENT.ok],
  ['늦은 실패(500)', { fail: true }, () => SENT.fail],
  ['늦은 거절(방금 마감)', { reject: '정원이 차서 신청이 마감된 설명회입니다.', phone: '032-000-0000' }, (p) => (p.key === 'events' ? SENT.full : SENT.fail)],
  ['끊김', { cut: true, phone: '032-000-0000' }, () => SENT.cut],
]) {
  for (const { width, place } of [360, 1280].flatMap((w) => POST_EVENTS.map((p) => ({ width: w, place: p })))) {
    test('바로 보기 창: 예약을 보내는 중 닫으면 "보내지 않았습니다"라고 하지 않고 결과를 알린다 — ' + name + ' · ' + place.name + ' · ' + width + '(PR #336 채점 B1)', async () => {
      const where = name + ' ' + place.name + ' ' + width;
      const { page, context, posts, errors, release } = await sendHeld(place, opts, width);
      await leaveSending(page, place);
      const first = await waitWord(page, SENT.sending, where + ' 답 오기 전');
      assert.equal(first.where, place.key === 'post' ? 'note' : 'toast', where + ': 알림 자리');
      // 보내지 않음 알림(6초)보다 오래 기다려도 남는다 — 답을 모르는 동안 말없이 사라지지 않음
      if (name === '늦은 201') {
        await page.waitForTimeout(6_500);
        await waitWord(page, SENT.sending, where + ' 6.5초 뒤');
      }
      const scrolled = place.key === 'post' ? await page.evaluate(() => { const b = document.querySelector('.pmodal__body'); b.scrollTop = 60; return b.scrollTop; }) : 0;
      release();
      const last = await waitWord(page, text(place), where + ' 답 온 뒤');
      assert.equal(last.where, first.where, where + ': 결과도 같은 자리');
      if (place.key === 'post') assert.equal(await page.evaluate(() => document.querySelector('.pmodal__body').scrollTop), scrolled, where + ': 보던 글의 스크롤을 건드리지 않음');
      await shot(page, 'sending-' + (opts.cut ? 'cut' : opts.fail ? 'fail' : opts.reject ? 'reject' : 'ok') + '-' + place.key + '-' + width + '.png');
      assert.equal(await noHScroll(page), true, where + ': 가로 스크롤 없음');
      assert.equal(posts.length, 1, where + ': 한 번만 보냄');
      assert.deepEqual(errors, [], where);
      await context.close();
    });
  }
}

for (const width of [360, 1280]) {
  test('바로 보기 창: 보내는 중 Esc · 뒤로 · [닫기] 두 번 · 다른 창 열기에도 결과가 지금 보이는 자리에 뜬다 · ' + width + '(PR #336 채점 B1 · D2)', async () => {
    const post = FIVE.find((p) => p.key === 'post');
    const events = FIVE.find((p) => p.key === 'events');
    for (const how of ['esc', 'back']) {
      for (const place of POST_EVENTS) {
        const { page, context, release } = await sendHeld(place, {}, width);
        await leaveSending(page, place, how);
        await waitWord(page, SENT.sending, place.name + ' ' + how + ' ' + width);
        release();
        await waitWord(page, SENT.ok, place.name + ' ' + how + ' 답 온 뒤 ' + width);
        await context.close();
      }
    }
    // 글 안 창에서 끝까지 닫음: 창 안 알림 줄 → 창 밖 알림으로 옮기고 결과도 거기
    {
      const { page, context, release } = await sendHeld(post, {}, width);
      await leaveSending(page, post);
      await leaveSending(page, events);
      assert.equal((await waitWord(page, SENT.sending, '두 번 닫기 ' + width)).where, 'toast');
      release();
      assert.equal((await waitWord(page, SENT.ok, '두 번 닫기 답 온 뒤 ' + width)).where, 'toast');
      await context.close();
    }
    // 일정 목록 창을 닫고 다른 창을 연 뒤 답이 옴: 열린 창 안 알림 줄
    {
      const { page, context, release } = await sendHeld(events, {}, width);
      await leaveSending(page, events);
      await page.locator('#events .events__card').first().locator('.events__reserve').click();
      await reserveReady(page);
      assert.equal((await waitWord(page, SENT.sending, '다른 창 ' + width)).where, 'note');
      release();
      assert.equal((await waitWord(page, SENT.ok, '다른 창 답 온 뒤 ' + width)).where, 'note');
      await context.close();
    }
  });
}

for (const width of [360, 1280]) {
  test('바로 보기 창: 보내기 전에 떠나면 "보내지 않았습니다"([닫기] 빠르게 두 번에도 보임) · 끊긴 뒤 닫으면 "확인하지 못했습니다" · 접수 뒤 [다른 자녀 예약하기]만 누르고 닫으면 알림 없음 · ' + width + '(PR #336 채점 B1 · D1 · D2)', async () => {
    const post = FIVE.find((p) => p.key === 'post');
    // 3초 기다림("접수 중…") 가운데 떠남: 요청이 나가지 않는다
    for (const place of POST_EVENTS) {
      const where = '보내기 전 ' + place.name + ' ' + width;
      const { page, form, context, posts } = await openFive(place, place.key === 'events' ? 'event' : 'test', { hold3s: true }, { width, fast: true });
      await pressEarly(page, form.locator('[data-submit]'), STALL_WAIT_MS);
      await leaveSending(page, place);
      await waitWord(page, SENT.unsent, where);
      // 글로 돌아가면 창이 스타일을 기다리는 3초(modal.ts)도 같은 값이라 함께 붙잡힌다 → 하나 이상
      assert.ok((await releaseFill(page)) >= 1, where + ': 떠난 뒤에 3초가 참');
      await page.waitForTimeout(1_500);
      assert.equal(posts.length, 0, where + ': 보내지 않음');
      await context.close();
    }
    // D2: 글 안 창에서 [닫기]를 빠르게 두 번
    {
      const { page, context } = await openFive(post, 'test', {}, { width, fast: true });
      await page.locator('dialog.pmodal .pmodal__btn--close').dblclick();
      await page.waitForFunction(() => !document.querySelector('dialog.pmodal')?.open);
      assert.equal((await waitWord(page, SENT.unsent, '[닫기] 두 번 ' + width)).where, 'toast');
      await context.close();
    }
    // 끊긴 결과를 양식에서 본 뒤 떠남: 접수됐는지 모르므로 "보내지 않았습니다"가 아니다
    {
      const { page, form, context, posts } = await openFive(post, 'test', { cut: true, phone: '032-000-0000' }, { width });
      await form.locator('[data-submit]').click();
      await form.locator('[data-submit-error]').waitFor({ state: 'visible', timeout: STALL_WAIT_MS });
      assert.equal(posts.length, 1);
      await leaveSending(page, post);
      await waitWord(page, SENT.cut, '끊긴 뒤 닫기 ' + width);
      await context.close();
    }
    // D1: 접수 → [다른 자녀 예약하기]
    for (const typed of [false, true]) {
      const where = '다른 자녀 ' + (typed ? '적고' : '안 적고') + ' 닫기 ' + width;
      const { page, form, context, posts } = await openFive(post, 'test', {}, { width });
      await form.locator('[data-submit]').click();
      await page.locator('dialog.pmodal [data-another]').click({ timeout: STALL_WAIT_MS });
      assert.equal(posts.length, 1, where + ': 첫 예약 접수');
      if (typed) await form.locator('[name="student_name"]').fill('가짜동생');
      await leaveSending(page, post);
      if (typed) await waitWord(page, '이번 예약은 보내지 않았습니다. 앞서 보낸 예약은 접수되었습니다.', where);
      else assert.equal((await sentWord(page)).text, '', where + ': 알림 없음');
      await context.close();
    }
  });
}

// 앞서 보낸 같은 예약의 답이 아직 없으면 다시 내보내지 않는다(PR 336 재채점 E1 — 첫 답이 늦을 때 다시 열어 보내면 두 번 접수됐다).
// 창 두 곳은 닫고 다시 열어, 쪽 양식 세 곳은 새 탭에서 같은 예약을 적는다(기록은 브라우저 저장소로 이어짐)
const CHECKING = '앞서 보낸 예약을 확인하는 중입니다. 이 예약은 보내지 않았습니다. 잠시만 기다려 주세요.';
const waitText = async (loc, text, where) => {
  for (let i = 0; i < 150 && (await fiveText(loc)) !== text; i += 1) await loc.page().waitForTimeout(100);
  assert.equal(await fiveText(loc), text, where);
};
for (const { place, width } of [360, 1280].flatMap((w) => FIVE.map((p) => ({ place: p, width: w })))) {
  test('예약 다섯 곳: 앞서 보낸 예약의 답이 늦을 때 다시 열어 같은 예약을 보내면 내보내지 않고 "확인하는 중" → 답이 오면 그 결과 · ' + place.name + ' · ' + width + '(PR 336 재채점 E1)', async () => {
    const where = '다시 열기 ' + place.name + ' ' + width;
    const kind = place.key === 'events' ? 'event' : 'test';
    const popup = place.key === 'post' || place.key === 'events';
    let again;
    const first = await sendHeld(place, {}, width, async (r) => {
      if (!popup) again = await openFive(place, kind, {}, { width, from: r });
    });
    if (popup) {
      await leaveSending(first.page, place);
      again = await openFive(place, kind, {}, { width, from: first, reopen: true });
    }
    await again.form.locator('[data-submit]').click();
    const notice = again.form.locator('[data-form-notice]');
    // 두 번째가 나가거나(고장) 안내가 뜰 때까지
    for (let i = 0; i < STALL_WAIT_MS / 100 && first.posts.length < 2 && !(await lastNotice(again.form).count()); i += 1) await again.page.waitForTimeout(100);
    assert.equal(first.posts.length, 1, where + ': 두 번 보냄');
    assert.equal(await fiveText(notice), CHECKING, where);
    assert.equal(await notice.getAttribute('role'), 'status', where);
    assert.equal(await again.form.locator('[data-submit]').isDisabled(), false, where + ': 단추 풀림');
    assert.equal(await noHScroll(again.page), true, where + ': 가로 스크롤 없음');
    await shot(again.page, 'again-' + place.key + '-' + width + '.png');
    first.release();
    await waitText(notice, '앞서 보낸 예약이 접수되었습니다. 이 예약은 다시 보내지 않았습니다.', where + ' 답 온 뒤');
    assert.equal(first.posts.length, 1, where + ' 답 온 뒤: 한 번만');
    assert.deepEqual([...first.errors, ...again.errors], [], where);
    await first.context.close();
  });

  test('예약 다섯 곳: 나간 요청이 끊기면 "접수됐는지 확인하지 못했습니다" + 누를 수 있는 센터 전화, "다시 시도"라고 하지 않고 곧바로 또 눌러도 내보내지 않음 · ' + place.name + ' · ' + width + '(총괄 결정)', async () => {
    const where = '끊김 ' + place.name + ' ' + width;
    const { page, form, context, posts, errors } = await openFive(place, place.key === 'events' ? 'event' : 'test', { cut: true, phone: '032-000-0000' }, { width });
    const box = form.locator('[data-submit-error]');
    for (const nth of [1, 2]) {
      await form.locator('[data-submit]').click();
      await box.waitFor({ state: 'visible', timeout: STALL_WAIT_MS });
      assert.equal(await form.locator('[data-submit-generic]').isHidden(), true, where + ' ' + nth + ': "잠시 후 다시" 숨김');
      assert.equal(await fiveText(form.locator('[data-submit-reason]')), SENT.cut, where + ' ' + nth);
      assert.equal(posts.length, 1, where + ' ' + nth + ': 한 번만 보냄');
    }
    assert.equal(await form.locator('[data-submit-reason] a').getAttribute('href'), 'tel:0320000000', where + ': 전화 걸기');
    assert.equal(await noHScroll(page), true, where + ': 가로 스크롤 없음');
    await shot(page, 'cut-' + place.key + '-' + width + '.png');
    // 다른 예약(학생 이름이 다름)은 막지 않는다
    await form.locator('[name="student_name"]').fill('가짜동생');
    await form.locator('[data-submit]').click();
    for (let i = 0; i < STALL_WAIT_MS / 100 && posts.length < 2; i += 1) await page.waitForTimeout(100);
    assert.equal(posts.length, 2, where + ': 다른 예약은 보냄');
    assert.deepEqual(errors, [], where);
    await context.close();
  });
}

test('예약: 앞서 보낸 예약의 답이 끝내 오지 않으면(10초 제한) "확인하는 중"이 "확인하지 못했습니다"로 바뀌고 다시 눌러도 내보내지 않음 · 글 안 창 · /reserve/ · 360(PR 336 재채점 E1)', async () => {
  for (const place of FIVE.filter((p) => p.key === 'post' || p.key === 'reserve')) {
    let again;
    const first = await sendHeld(place, { limit: true }, 360, async (r) => {
      if (place.key === 'reserve') again = await openFive(place, 'test', {}, { from: r });
    });
    if (place.key === 'post') {
      await leaveSending(first.page, place);
      again = await openFive(place, 'test', {}, { from: first, reopen: true });
    }
    for (const nth of [1, 2]) {
      await again.form.locator('[data-submit]').click();
      await again.form.locator('[data-submit-error]').waitFor({ state: 'visible', timeout: STALL_WAIT_MS });
      assert.equal(await fiveText(again.form.locator('[data-submit-reason]')), '예약이 접수됐는지 확인하지 못했습니다. 다시 보내기 전에 송도센터로 전화해 확인해 주세요.', place.name + ' ' + nth);
      assert.equal(await again.form.locator('[data-form-notice]').isHidden(), true, place.name + ' ' + nth + ': "확인하는 중"은 거둠');
      assert.equal(first.posts.length, 1, place.name + ' ' + nth);
    }
    first.release();
    await first.context.close();
  }
});

test('예약: 인터넷이 끊긴 줄 이미 알면 내보내지 않고 지금처럼 "잠시 후 다시 시도" · 이어지면 곧바로 보냄 · 글 안 창 · /reserve/ · 360(총괄 결정)', async () => {
  for (const place of FIVE.filter((p) => p.key === 'post' || p.key === 'reserve')) {
    const { page, form, context, posts } = await openFive(place, 'test', {}, {});
    // 보내는 코드는 받아 둔 뒤 끊긴 경우(못 받은 경우는 아래 PR 341 채점 8절 시험)
    const chunk = (await readdir(path.join(ROOT, 'dist/_astro'), { recursive: true })).find((f) => /(^|[\\/])supabase\.[^\\/]*\.js$/.test(f));
    await page.evaluate((u) => import(u), '/_astro/' + chunk.replaceAll('\\', '/'));
    await context.setOffline(true);
    await form.locator('[data-submit]').click();
    // 끊긴 줄 모르고 내보내는 코드는 답을 기다리느라 안내가 뜨지 않는다 — 시간 초과가 아니라 단언으로 떨어지게 뜬 것만 적어 둔다
    const told = await form.locator('[data-submit-error]').waitFor({ state: 'visible', timeout: STALL_WAIT_MS }).then(() => true, () => false);
    assert.deepEqual({ told, posts: posts.length }, { told: true, posts: 0 }, place.name + ': 실패 안내가 뜨고 나가지 않음');
    assert.match(await fiveText(form.locator('[data-submit-generic]')), /^잠시 후 다시 시도해 주세요/, place.name);
    assert.equal(await form.locator('[data-submit-reason]').isHidden(), true, place.name);
    await context.setOffline(false);
    await form.locator('[data-submit]').click();
    await page.locator('[data-booking-result]:not([hidden])').first().waitFor({ timeout: STALL_WAIT_MS });
    assert.equal(posts.length, 1, place.name + ': 이어진 뒤 보냄');
    await context.close();
  }
});

for (const width of [360, 1280]) {
  test('바로 보기 창: 앞서 보낸 예약의 답을 기다리는 중 다시 열어 새로 적다가 닫으면 "이번 예약은 …" + 앞 예약은 확인 중 · 글 안 창 · 일정 목록 창 · ' + width + '(PR 336 재채점 E2)', async () => {
    for (const place of POST_EVENTS) {
      const where = '새로 적다가 닫기 ' + place.name + ' ' + width;
      const first = await sendHeld(place, {}, width);
      await leaveSending(first.page, place);
      await openFive(place, place.key === 'events' ? 'event' : 'test', {}, { width, from: first, reopen: true, fast: true });
      await leaveSending(first.page, place);
      await first.page.waitForTimeout(300);
      assert.equal((await sentWord(first.page)).text, '이번 예약은 보내지 않았습니다. 앞서 보낸 예약은 결과를 확인하고 있습니다.', where);
      first.release();
      await waitText(first.page.locator(place.key === 'post' ? '.pmodal__note' : '.pmodal-toast'), SENT.ok, where + ' 답 온 뒤');
      assert.equal(first.posts.length, 1, where);
      await first.context.close();
    }
  });

  test('예약: 보내는 중 다른 쪽으로 옮기면 그 쪽에서 "접수됐는지 확인하지 못했습니다" + 센터 전화를 알리고, 한 번만 · 답이 온 뒤 옮기면 없음 · 다섯 곳 · ' + width + '(PR 336 재채점 E3)', async () => {
    const lost = '앞서 보낸 ' + SENT.cut;
    for (const place of FIVE) {
      const where = '옮김 ' + place.name + ' ' + width;
      const { page, context, release } = await sendHeld(place, { phone: '032-000-0000' }, width);
      if (place.key === 'post' || place.key === 'events') await leaveSending(page, place);
      await page.goto(BASE + '/results/');
      const box = page.locator('[data-booking-lost]');
      await box.waitFor({ state: 'attached', timeout: 10_000 }).catch(() => undefined);
      assert.equal(await box.count(), 1, where + ': 알림');
      await waitText(box, lost, where);
      assert.equal(await box.getAttribute('role'), 'status', where);
      assert.equal(await box.locator('a').getAttribute('href'), 'tel:0320000000', where);
      const r = await box.evaluate((el) => { const b = el.getBoundingClientRect(); const bar = [...document.querySelectorAll('.bottom-bar')].map((x) => x.getBoundingClientRect()).find((x) => x.height > 0 && x.top < innerHeight); return { ok: b.left >= 0 && b.right <= innerWidth && b.bottom <= (bar ? bar.top : innerHeight) }; });
      assert.equal(r.ok, true, where + ': 화면 안 · 하단 바 위');
      await shot(page, 'lost-' + place.key + '-' + width + '.png');
      await page.waitForFunction(() => sessionStorage.getItem('weiz.booking.trip') === null, null, { timeout: 10_000 }).catch(() => undefined); // 알림이 1초 보인 뒤 지운다
      assert.equal(await page.evaluate(() => sessionStorage.getItem('weiz.booking.trip')), null, where + ': 기록을 지움');
      await page.goto(BASE + '/songdo/');
      await page.waitForTimeout(800);
      assert.equal(await box.count(), 0, where + ': 한 번만');
      release();
      await context.close();
    }
    const { page, form, context } = await openFive(FIVE.find((p) => p.key === 'reserve'), 'test', {}, { width });
    await form.locator('[data-submit]').click();
    await page.locator('[data-booking-result]:not([hidden])').first().waitFor({ timeout: STALL_WAIT_MS });
    assert.equal(await page.evaluate(() => sessionStorage.getItem('weiz.booking.trip')), null, '답이 온 뒤: 기록 없음');
    await context.close();
  });
}

// PR 341 채점 8절: 보내는 데 쓰는 파일을 받는 중 · 못 받았을 때 [예약하기]를 눌러도 아무 말이 없던 것
const LOAD = {
  wait: '예약을 보낼 준비를 하고 있습니다. 잠시만 기다려 주세요.',
  unsent: '예약을 보내지 못했습니다. 잠시 후 다시 눌러 주시거나 센터로 전화해 주세요.',
};
/** 파일 이름이 name 으로 시작하는 조각을 붙잡거나(hold) 끊는다(cut). open() 을 부르면 그 뒤로 그대로 준다 */
async function gateChunk(context, name, how) {
  let blocked = true;
  let open;
  const opened = new Promise((r) => { open = () => { blocked = false; r(); }; });
  await context.route((u) => u.pathname.startsWith('/_astro/') && u.pathname.split('/').pop().startsWith(name) && u.pathname.endsWith('.js'), async (route) => {
    if (blocked && how === 'cut') return route.abort('connectionreset');
    await opened;
    return route.fallback();
  });
  return open;
}
/** 지금 보이는 안내(양식 위 한 줄 · 실패 상자의 보이는 글) */
const saidNow = (form) =>
  form.evaluate((f) => {
    const seen = (el) => (el && el.getClientRects().length > 0 ? el.innerText.replace(/\s+/g, ' ').trim() : '');
    return { notice: seen(f.querySelector('[data-form-notice]')), fail: [...f.querySelectorAll('[data-submit-error] p')].map(seen).filter(Boolean).join(' '), label: f.querySelector('[data-submit]').textContent.trim() };
  });
/** 안내가 하나라도 뜰 때까지(안 뜨면 그대로 돌려줘 단언으로 견준다). 이 PC 는 파일 받기가 10초 넘게 멈추는 일이 있어 넉넉히 기다린다 — 뜨면 바로 끝난다 */
const saidSoon = async (form, key, ms = 30_000) => {
  const end = Date.now() + ms;
  let now = await saidNow(form);
  while (!now[key] && Date.now() < end) {
    await new Promise((r) => setTimeout(r, 100));
    now = await saidNow(form);
  }
  return now;
};
// 쪽 양식은 보내기 조각(booking-send)과 DB 조각(supabase)을, 창 두 곳은 DB 조각만 누른 뒤에 쓴다
const LATE = FIVE.flatMap((place) => (place.key === 'post' || place.key === 'events' ? ['supabase.'] : ['booking-send.', 'supabase.']).map((chunk) => ({ place, chunk })));
for (const width of [360, 1280]) {
  for (const { place, chunk } of LATE) {
    const kind = place.key === 'events' ? 'event' : 'test';
    const title = place.name + ' · ' + chunk.replace('.', '') + ' · ' + width + '(PR 341 채점 8절)';
    // 일정 목록 창은 일정을 읽을 때 이미 DB 조각을 받아 누른 뒤 새로 받는 파일이 없다 — 양식 조각을 못 받는 경우는 아래 '창 안 예약' 시험
    if (place.key === 'events') continue;
    test('예약: 보내는 데 쓰는 파일을 받는 중에 누르면 "잠시만 기다려 주세요" → 받으면 한 번만 보냄 · ' + title, async () => {
      let open;
      const { page, form, context, posts } = await openFive(place, kind, { before: async (c) => { open = await gateChunk(c, chunk, 'hold'); } }, { width });
      await form.locator('[data-submit]').click();
      const said = await saidSoon(form, 'notice');
      assert.deepEqual({ ...said, posts: posts.length }, { notice: LOAD.wait, fail: '', label: '예약 중…', posts: 0 }, title);
      await form.evaluate((f) => f.dispatchEvent(new Event('submit', { cancelable: true }))); // 또 누름(잠긴 단추 대신 Enter)
      await shot(page, 'load-wait-' + place.key + '-' + width + '.png');
      open();
      await page.locator('[data-booking-result]:not([hidden])').first().waitFor({ timeout: STALL_WAIT_MS });
      assert.equal(posts.length, 1, title + ': 한 번만 보냄');
      await context.close();
    });
    test('예약: 보내는 데 쓰는 파일을 못 받으면 "보내지 못했습니다" + 센터 전화, 보내지 않음 → 다시 누르면 보냄 · ' + title, async () => {
      let open;
      const { page, form, context, posts } = await openFive(place, kind, { phone: '032-000-0000', before: async (c) => { open = await gateChunk(c, chunk, 'cut'); } }, { width });
      await form.locator('[data-submit]').click();
      const said = await saidSoon(form, 'fail');
      assert.deepEqual({ ...said, posts: posts.length }, { notice: '', fail: LOAD.unsent + ' 송도센터 032-000-0000', label: '예약하기', posts: 0 }, title);
      assert.equal(await form.locator('[data-submit-error] [data-center-phone-link]').getAttribute('href'), 'tel:0320000000', title + ': 전화 걸기');
      assert.equal(await form.locator('[data-submit-error] [data-center-phone-link]').isVisible(), true, title + ': 전화 걸기 보임');
      assert.equal(await noHScroll(page), true, title + ': 가로 스크롤 없음');
      await shot(page, 'load-fail-' + place.key + '-' + width + '.png');
      open();
      await form.locator('[data-submit]').click();
      await page.locator('[data-booking-result]:not([hidden])').first().waitFor({ timeout: STALL_WAIT_MS });
      assert.equal(posts.length, 1, title + ': 다시 눌러 한 번 보냄');
      await context.close();
    });
  }
  for (const place of FIVE.filter((p) => p.key !== 'post' && p.key !== 'events')) {
    for (const how of ['hold', 'cut']) {
      const title = place.name + ' · ' + (how === 'hold' ? '늦음' : '못 받음') + ' · ' + width + '(PR 341 채점 8절)';
      test('예약: 첫 스크립트를 받기 전에 눌러도 적은 내용이 주소에 실리지 않고 안내가 뜸 · ' + title, async () => {
        const { page, context, posts } = await open('about:blank', width, { phone: '032-000-0000' });
        const letGo = await gateChunk(context, '', how);
        await page.goto(BASE + place.path, { waitUntil: 'commit' });
        const form = page.locator('[data-booking-form]').first();
        await form.locator('[name="student_name"]').fill('가짜학생');
        if ((await form.locator('[name="center_id"]').getAttribute('type')) !== 'hidden') await form.locator('[name="center_id"]').selectOption('songdo');
        await form.locator('[data-submit]').click({ noWaitAfter: true });
        const said = await saidSoon(form, how === 'hold' ? 'notice' : 'fail');
        assert.equal(new URL(page.url()).search, '', title + ': 주소에 적은 내용 없음');
        assert.deepEqual({ notice: said.notice, fail: said.fail }, how === 'hold' ? { notice: LOAD.wait, fail: '' } : { notice: '', fail: LOAD.unsent + ' 송도센터 032-000-0000' }, title);
        await shot(page, 'load-first-' + how + '-' + place.key + '-' + width + '.png');
        letGo();
        if (how === 'cut') await form.locator('[data-submit]').click({ noWaitAfter: true });
        // 받으면 누른 것이 이어진다 — 빈 칸이 있으므로 보내지 않고 칸 오류를 보인다
        await form.locator('[data-error-for="school"]').waitFor({ state: 'visible', timeout: STALL_WAIT_MS });
        assert.equal(await form.locator('[name="student_name"]').inputValue(), '가짜학생', title + ': 적은 것이 남음');
        assert.equal(posts.length, 0, title);
        await context.close();
      });
    }
  }
}
test('예약: 보내는 데 쓰는 파일이 끝내 안 오면(20초 — 시험은 2초로 줄임) "보내지 못했습니다"로 바뀌고, 그 뒤 받아져도 저절로 보내지 않음 · /reserve/ · 글 안 창 · 360(PR 341 채점 8절)', async () => {
  for (const place of FIVE.filter((p) => p.key === 'reserve' || p.key === 'post')) {
    let open;
    const { page, form, context, posts } = await openFive(place, 'test', { before: async (c) => {
      await c.addInitScript(() => { const real = window.setTimeout; window.setTimeout = (f, ms, ...a) => real(f, ms === 20_000 ? 2000 : ms, ...a); });
      open = await gateChunk(c, place.key === 'reserve' ? 'booking-send.' : 'supabase.', 'hold');
    } });
    await form.locator('[data-submit]').click();
    assert.match((await saidSoon(form, 'fail')).fail, /^예약을 보내지 못했습니다\./, place.name);
    open();
    await page.waitForTimeout(2000);
    assert.equal(posts.length, 0, place.name + ': 늦게 받아져도 보내지 않음');
    assert.equal(await form.isVisible(), true, place.name);
    await context.close();
  }
});
test('창 안 예약: 양식 조각을 못 받으면 "불러오는 중"에 멈추지 않고 예약 화면으로 감 · 일정 목록을 못 받으면 "불러오지 못했습니다" · 360(PR 341 채점 8절)', async () => {
  const a = await open('/events/', 360);
  await gateChunk(a.context, 'reserve.', 'cut');
  await a.page.locator('[data-event-list][data-loaded="1"] .events__card').first().waitFor({ timeout: STALL_WAIT_MS });
  await a.page.locator('#events .events__card').first().locator('.events__reserve').click();
  await a.page.waitForFunction(() => !document.querySelector('dialog.pmodal') && location.pathname === '/reserve/', null, { timeout: 30_000 }).catch(() => undefined);
  assert.equal(await a.page.evaluate(() => document.querySelector('.pmodal__loading')?.textContent ?? '예약 화면'), '예약 화면', '창에 멈추지 않음');
  await a.context.close();
  const b = await open('about:blank', 360);
  await gateChunk(b.context, 'booking-send.', 'cut');
  await b.page.goto(BASE + '/reserve/?type=event&center=songdo');
  const status = b.page.locator('[data-event-status]').first();
  await b.page.waitForFunction(() => /불러오지 못했습니다/.test(document.querySelector('[data-event-status]')?.textContent ?? ''), null, { timeout: 30_000 }).catch(() => undefined);
  assert.match(await fiveText(status), /일정을 불러오지 못했습니다/, '일정 목록');
  await b.context.close();
});
for (const width of [360, 1280]) {
  test('예약: 보내는 중 다른 쪽으로 옮겼다가 알림이 뜨기 전에 뒤로 가면 돌아온 쪽이 알림 · ' + width + '(PR 341 채점 감점 1)', async () => {
    const first = await sendHeld(FIVE.find((p) => p.key === 'reserve'), {}, width);
    const { page, context } = first;
    // 옮긴 쪽(/results/)에서는 알림 글이 뜨기 전에 떠난 것과 같게, 0.05초보다 긴 기다림을 멈춘다(PC 빠르기에 기대지 않음)
    await page.addInitScript(() => { if (location.pathname === '/results/') { const real = window.setTimeout; window.setTimeout = (f, ms = 0, ...a) => (ms > 50 ? 0 : real(f, ms, ...a)); } });
    await page.goto(BASE + '/results/');
    await page.locator('[data-booking-lost]').waitFor({ state: 'attached', timeout: STALL_WAIT_MS });
    assert.deepEqual(await lostTexts(page), [''], '시험 전제 — 아직 글이 뜨지 않음');
    await page.goBack();
    assert.deepEqual(await lostSoon(page, 8000), [LOST], '돌아온 쪽이 알림 ' + width);
    assert.equal(first.posts.length, 1, '한 번만 보냄 ' + width);
    first.release();
    await context.close();
  });
}

// PR 338 채점 감점 2 · 3 과 "확인 못 한 것"(뒤로 가기로 앞 화면이 그대로 되살아남)
const LOST = '앞서 보낸 예약이 접수됐는지 확인하지 못했습니다. 다시 보내기 전에 송도센터로 전화해 확인해 주세요.';
const lostTexts = (page) => page.evaluate(() => [...document.querySelectorAll('[data-booking-lost]')].map((el) => el.textContent.replace(/\s+/g, ' ').trim()));
/** 알림이 뜰 틈(조각 받기 + 글 넣기 0.1초)을 주고 센다 — 뜨면 곧바로 끝난다 */
const lostSoon = async (page, ms) => {
  await page.waitForFunction(() => [...document.querySelectorAll('[data-booking-lost]')].some((el) => el.textContent), null, { timeout: ms }).catch(() => undefined);
  return lostTexts(page);
};
for (const width of [360, 1280]) {
  test('예약: 보내는 중 새로 고친 뒤 같은 예약을 다시 누르면 "확인하지 못했습니다"가 양식 안에 한 번만 보임 · 통합 메인 · 센터 메인 · /reserve/ · ' + width + '(PR 338 채점 감점 2)', async () => {
    for (const place of FIVE.filter((p) => p.key !== 'post' && p.key !== 'events')) {
      const where = '새로 고침 ' + place.name + ' ' + width;
      const first = await sendHeld(place, {}, width);
      await first.page.reload();
      assert.deepEqual(await lostSoon(first.page, STALL_WAIT_MS), [LOST], where + ': 시험 전제 — 새로 고친 쪽이 알림');
      const { page, form } = await openFive(place, 'test', {}, { width, from: first, reopen: true });
      await form.locator('[data-submit]').click();
      await form.locator('[data-submit-error]').waitFor({ state: 'visible', timeout: STALL_WAIT_MS });
      assert.equal(await fiveText(form.locator('[data-submit-reason]')), LOST.replace('앞서 보낸 ', ''), where);
      assert.deepEqual(await lostTexts(page), [], where + ': 화면 아래 같은 알림은 거둠');
      assert.equal(first.posts.length, 1, where + ': 한 번만 보냄');
      first.release();
      await first.context.close();
    }
  });

  test('예약: 답을 기다리는 쪽에서 window.open 으로 연 새 탭(탭 저장소가 복사됨)은 "확인하지 못했습니다"라고 하지 않고, 앞 탭은 접수됨 · ' + width + '(PR 338 채점 감점 3)', async () => {
    const place = FIVE.find((p) => p.key === 'reserve');
    const first = await sendHeld(place, {}, width);
    const [popup] = await Promise.all([first.context.waitForEvent('page'), first.page.evaluate(() => void window.open('/results/'))]);
    await popup.waitForLoadState('load');
    assert.deepEqual(await lostSoon(popup, 3000), [], '복사된 탭 ' + width);
    first.release();
    await first.page.locator('[data-booking-result]:not([hidden])').first().waitFor({ timeout: STALL_WAIT_MS });
    assert.equal(first.posts.length, 1, '복사된 탭 ' + width + ': 한 번 접수');
    await first.context.close();
  });

  test('예약 · 뒤로 가기 캐시: 보내는 중 뒤로 가 되살아난 앞 쪽이 알림 · 예약 쪽으로 돌아오면 답을 이어 받아 접수 완료 · 다시 되살아난 쪽에 옛 알림이 남지 않음 · /reserve/ · 일정 목록 창 · ' + width + '(PR 338 채점 6절)', async () => {
    // Playwright 기본 실행은 bfcache 를 끈다 — 이 시험만 켠 Chromium 으로 연다(hub.e2e 와 같은 길). 쪽 이동은 page.goto 대신 브라우저 기록으로
    const on = await chromium.launch({ channel: 'chromium', ignoreDefaultArgs: ['--disable-back-forward-cache'] });
    const move = async (page, act, arg, pathname) => {
      await page.evaluate(act, arg).catch(() => undefined); // 떠나는 쪽의 실행은 끊길 수 있다
      await page.waitForURL((u) => u.pathname === pathname, { waitUntil: 'commit', timeout: STALL_WAIT_MS });
    };
    const keep = (page) => page.evaluate(() => { window.__kept = true; });
    const kept = async (page, where) => assert.equal(await page.evaluate(() => window.__kept ?? null), true, where + ': 시험 전제 — 되살아난 쪽(' + (await page.evaluate(() => JSON.stringify(performance.getEntriesByType('navigation')[0]?.notRestoredReasons ?? null))) + ')');
    try {
      for (const place of FIVE.filter((p) => p.key === 'reserve' || p.key === 'events')) {
        const where = '되살아남 ' + place.name + ' ' + width;
        let release;
        const hold = new Promise((r) => { release = r; });
        const first = await open('/results/', width, { hold, on });
        const { page, posts } = first;
        await idle(page);
        await keep(page);
        const from = await page.evaluate(() => history.length);
        await move(page, (to) => { location.href = to; }, place.path, place.path);
        await page.waitForLoadState('load');
        const { form } = await openFive(place, place.key === 'events' ? 'event' : 'test', {}, { width, from: first, reopen: true });
        await form.locator('[data-submit]').click();
        for (let i = 0; i < STALL_WAIT_MS / 100 && posts.length === 0; i += 1) await page.waitForTimeout(100);
        assert.equal(posts.length, 1, where + ': 시험 전제 — 요청이 나감');
        await keep(page);
        // 창 예약은 기록에 창 단계가 있어 앞 쪽까지 거슬러 간다
        const steps = await page.evaluate((n) => history.length - n, from);
        const sentAt = new URL(page.url()).pathname; // 창이 열려 있으면 주소가 예약 주소로 바뀌어 있다
        await move(page, (n) => history.go(n), -steps, '/results/');
        await kept(page, where + ' 앞 쪽');
        assert.deepEqual(await lostSoon(page, 5000), [LOST], where + ': 앞 쪽이 알림');
        // 예약 쪽으로 돌아오면(되살아남) 답을 이어 받는다
        await move(page, (n) => history.go(n), steps, sentAt);
        await kept(page, where + ' 예약 쪽');
        assert.equal(await fiveText(form.locator('[data-submit]')), '예약 중…', where + ': 아직 답을 기다림');
        release();
        await page.locator('[data-booking-result]:not([hidden])').first().waitFor({ timeout: STALL_WAIT_MS });
        assert.deepEqual(await lostTexts(page), [], where + ': 접수된 쪽에 "확인하지 못했습니다" 없음');
        await move(page, (n) => history.go(n), -steps, '/results/');
        await kept(page, where + ' 앞 쪽 두 번째');
        await page.waitForTimeout(800);
        assert.deepEqual(await lostTexts(page), [], where + ': 접수를 본 뒤 옛 알림이 남지 않음');
        assert.equal(posts.length, 1, where + ': 한 번만 보냄');
        assert.deepEqual(first.errors, [], where);
        await first.context.close();
      }
    } finally {
      await on.close();
    }
  });
}

// 기다리는 동안 관심 분야 칩도 잠긴 티가 난다(PR #295 재채점 남은 감점): 다른 잠긴 칸(.bf-input:disabled)과 같은 흐린 글자색 · 금지 손가락,
// 고른 칩 · 안 고른 칩 모두. 기다림이 끝나면(접수 뒤) 잠금이 풀리고 원래 글자색 · 손가락으로 돌아온다
test('예약 네 곳: 3초 안에 누르고 기다리는 동안 관심 분야 칩이 다른 잠긴 칸과 같은 흐린 글자 · 금지 손가락 · 끝나면 원래대로 · 360 · 1280', async () => {
  const look = (loc) => loc.evaluate((el) => {
    const s = getComputedStyle(el);
    return { color: s.color, cursor: s.cursor };
  });
  for (const width of [360, 1280]) {
    for (const place of FIVE.filter((p) => p.key !== 'events')) {
      const where = `${place.name} ${width}`;
      const { page, form, context, posts, errors } = await openFive(place, 'test', { hold3s: true }, { width, fast: true });
      const chips = form.locator('.bf-chip');
      assert.ok((await chips.count()) >= 2, `${where}: 관심 분야 칩`);
      await chips.first().locator('input').check();
      const before = await look(chips.nth(1));
      await pressEarly(page, form.locator('[data-submit]'), STALL_WAIT_MS);
      const name = await look(form.locator('[name="student_name"]'));
      const locked = [];
      for (const i of [0, 1]) {
        const chip = chips.nth(i);
        locked.push({ disabled: await chip.locator('input').isDisabled(), label: await look(chip), box: (await look(chip.locator('input'))).cursor });
      }
      assert.equal(posts.length, 0, `${where}: 기다리는 동안 보내지 않음`);
      await chips.first().scrollIntoViewIfNeeded();
      await shot(page, `chip-lock-${place.key}-${width}.png`);
      for (const [i, c] of locked.entries()) {
        const which = i === 0 ? '고른 칩' : '안 고른 칩';
        assert.equal(c.disabled, true, `${where} ${which}: 잠김`);
        assert.equal(c.label.color, name.color, `${where} ${which}: 잠긴 이름 칸과 같은 글자색(${c.label.color} ≠ ${name.color})`);
        assert.equal(c.label.cursor, 'not-allowed', `${where} ${which}: 금지 손가락`);
        assert.equal(c.box, 'not-allowed', `${where} ${which} 체크박스: 금지 손가락`);
      }
      assert.notEqual(before.color, name.color, `${where}: 잠기기 전 칩 글자는 흐리지 않음`);
      await releaseFill(page);
      await page.waitForFunction(() => [...document.querySelectorAll('[data-booking-result], .pmr [data-result], [data-reserve-result]')].some((el) => !el.hidden), null, { timeout: STALL_WAIT_MS });
      assert.equal(posts.length, 1, `${where}: 저절로 한 번 접수${fiveWhy({ posts, sendLog: [] })}`);
      assert.equal(await chips.nth(1).locator('input').isDisabled(), false, `${where}: 끝나면 잠금 풀림`);
      assert.deepEqual(await look(chips.nth(1)), before, `${where}: 끝나면 원래 글자색 · 손가락`);
      assert.deepEqual(errors, [], where);
      await context.close();
    }
  }
});

// 글 안 창 접수 화면의 제목이 창 윗줄 밑으로 잘리지 않는다(마지막 훑어보기 1221b G1): 센터 전화 줄 · [센터 전화 걸기]가 붙어 접수 화면이 길 때(시험 사이트 상태),
// 양식을 내려 [예약하기]를 누른 자리의 스크롤이 남아 제목이 윗줄 밑에 들어갔다. 접수 화면은 맨 위(제목)부터 보인다
test('글 안 창: 센터 전화 줄이 있어 접수 화면이 길어도 제목 "진단 테스트 예약"이 창 윗줄 아래에 다 보임 · 360 · 1280(1221b G1)', async () => {
  for (const width of [360, 1280]) {
    const place = FIVE.find((p) => p.key === 'post');
    const { page, form, context, posts, errors } = await openFive(place, 'test', { phone: '032-831-1552 / 1553' }, { width }); // 시험 사이트 송도와 같은 꼴(두 번호 — 안내가 한 줄 길어진다)
    // 360 은 키 작은 휴대전화(640px)로 — 접수 화면이 창보다 길어 남은 스크롤이 제목을 가린다
    if (width === 360) await page.setViewportSize({ width, height: 640 });
    await form.locator('[data-submit]').click();
    await page.locator('dialog.pmodal [data-booking-result]:not([hidden]) [data-center-phone-link]').waitFor({ state: 'visible', timeout: STALL_WAIT_MS });
    assert.equal(posts.length, 1, `${width}: 한 번 접수`);
    const m = await page.evaluate(() => {
      const bar = document.querySelector('dialog.pmodal .pmodal__bar').getBoundingClientRect();
      const title = document.querySelector('dialog.pmodal #pmodal-title');
      const r = title.getBoundingClientRect();
      return { barBottom: bar.bottom, top: r.top, text: title.textContent.trim(), scrollTop: document.querySelector('dialog.pmodal .pmodal__body').scrollTop };
    });
    await shot(page, `done-title-post-${width}.png`);
    assert.equal(m.text, '진단 테스트 예약', `${width}: 제목`);
    assert.equal(m.scrollTop, 0, `${width}: 접수 화면은 맨 위부터(남은 스크롤 ${m.scrollTop}px)`);
    assert.ok(m.top >= m.barBottom - 0.5, `${width}: 제목 윗끝(${m.top}px)이 창 윗줄 아래끝(${m.barBottom}px) 밑에 — 잘림(스크롤 ${m.scrollTop}px)`);
    assert.deepEqual(errors, [], `${width}`);
    await context.close();
  }
});

// 예약 안내 단추 꼴(총괄 결정, PR #286 재채점 B2): 768 미만은 실패 안내 · 접수 뒤 모두 줄 꽉(오른쪽 빈 곳 ≤ 상자 오른쪽 안쪽 여백 + 테두리 —
// 상자 여백이 달라 px 는 다를 수 있다), 768 이상은 둘이 같은 폭(±1px). 글 안 창은 768 미만에서 화면을 거의 채우고 그 위에서는 560px 넘게 넓다
test('예약 네 곳(통합 메인 · 센터 메인 · /reserve/ · 글 안 창) [센터 전화 걸기]: 768 미만 둘 다 줄 꽉, 768 이상 같은 폭 — 320 · 360 · 412 · 540 · 768 · 1280(PR #286 채점 B1 · B2)', async () => {
  const bad = [];
  for (const place of FIVE.filter((p) => p.key !== 'events')) {
    for (const width of [320, 360, 412, 540, 768, 1280]) {
      const scope = place.key === 'post' ? 'dialog.pmodal ' : '';
      const widthOf = async (fail) => {
        const r = await openFive(place, 'test', { fail, phone: '032-851-1234' }, { width });
        await r.form.locator('[data-submit]').click();
        const call = r.page.locator(`${scope}${fail ? '[data-submit-error]' : '[data-booking-result]'}:not([hidden]) [data-center-phone-link]`).first();
        await call.waitFor({ state: 'visible' }).catch(async (e) => {
          await shot(r.page, `phone-btn-miss-${place.key}-${width}-${fail ? 'fail' : 'ok'}.png`);
          throw new Error(`${place.name} ${width} ${fail ? '실패' : '접수 뒤'}: 단추 안 보임${fiveWhy(r)} — ${e.message.split('\n')[0]}`);
        });
        const m = await call.evaluate((a, sel) => {
            // 단추 폭 · 오른쪽 빈 곳(상자 오른쪽 끝 − 단추 오른쪽 끝) · 상자 오른쪽 안쪽 여백(+ 테두리)
            const box = a.closest(sel);
            const b = a.getBoundingClientRect();
            const r = box.getBoundingClientRect();
            const cs = getComputedStyle(box);
            return { w: b.width, gap: r.right - b.right, pad: parseFloat(cs.paddingRight) + parseFloat(cs.borderRightWidth) };
          }, fail ? '[data-submit-error]' : '[data-booking-result]');
        if (place.key === 'post' && (width === 1280 || width === 360)) await shot(r.page, `phone-btn-${fail ? 'fail' : 'ok'}-post-${width}.png`);
        assert.deepEqual(r.errors, [], `${place.name} ${width}`);
        await r.context.close();
        return m;
      };
      const fail = await widthOf(true);
      const ok = await widthOf(false);
      if (width >= 768) {
        if (Math.abs(fail.w - ok.w) > 1) bad.push(`${place.name} ${width}: 같은 폭 아님 — 실패 ${fail.w} ↔ 접수 뒤 ${ok.w}`);
      } else {
        for (const [name, m] of [['실패', fail], ['접수 뒤', ok]]) {
          if (m.gap > m.pad + 1) bad.push(`${place.name} ${width} ${name}: 줄 꽉 아님 — ${JSON.stringify(m)}`);
        }
      }
    }
  }
  assert.deepEqual(bad, [], '단추 꼴이 다른 곳');
});

// ── PR 344 채점: 자바스크립트를 끈 브라우저 · 센터를 고르지 않은 때의 전화 ──
const OFF_TEXT = '이 화면에서는 예약을 보낼 수 없습니다. 센터로 전화해 주세요.';
const PAGE_FORMS = FIVE.filter((p) => p.key !== 'post' && p.key !== 'events');
const LEAK = { student_name: '가짜학생', school: '가짜가람중', parent_phone: '010-1234-0000' };
/** 요청의 주소 · Referer · 본문과 쪽 주소를 모아 적은 내용(글자 그대로 · 칸 이름)이 든 것을 돌려준다 */
function watchLeak(context) {
  const seen = [];
  context.on('request', (q) => seen.push(q.allHeaders().catch(() => q.headers()).then((h) => [q.url(), h.referer ?? '', q.postData() ?? ''])));
  return async (page) => {
    const decode = (s) => { try { return decodeURIComponent(s.replace(/\+/g, ' ')); } catch { return s; } };
    const all = [page.url(), ...(await Promise.all(seen)).flat()].map(decode);
    assert.ok(all.length > 3, '요청을 봄');
    return [...new Set(all.filter((s) => Object.entries(LEAK).some(([k, v]) => s.includes(v) || s.includes(k + '='))))];
  };
}
/** 칸을 채워 how 로 제출한다(보이는 양식) */
async function fillAndSend(page, form, how) {
  for (const [k, v] of Object.entries(LEAK)) await form.locator(`[name="${k}"]`).fill(v);
  if (how === '엔터') await form.locator('[name="student_name"]').press('Enter', { noWaitAfter: true });
  else await form.locator('[data-submit]').click({ noWaitAfter: true });
  await new Promise((r) => setTimeout(r, 1000)); // 실린다면 쪽이 옮겨지고 다음 요청에 Referer 로 실릴 틈
}
for (const width of [360, 1280]) {
  for (const place of PAGE_FORMS) {
    test('예약: 자바스크립트를 끄면 양식 대신 "보낼 수 없습니다" + 센터 전화, 적은 내용이 주소 · 요청 · Referer 에 실리지 않음 · ' + place.name + ' · ' + width + '(PR 344 채점 B1)', async () => {
      for (const how of ['단추', '엔터']) {
        const { page, context, posts } = await open('about:blank', width, { js: false });
        const leaked = watchLeak(context);
        await page.goto(BASE + place.path);
        const form = page.locator('[data-booking-form]').first();
        // 1) 보이는 대로 — 양식이 보이면 방문자는 채워서 누른다
        const shown = await form.isVisible();
        if (shown) await fillAndSend(page, form, how);
        assert.deepEqual(await leaked(page), [], how + ': 적은 내용이 실림');
        assert.equal(shown, false, '양식을 보이지 않음');
        const off = page.locator('[data-booking-off]');
        assert.equal(await off.count(), 1, '안내 하나');
        // 첫 화면 밖 구역은 다가가야 그린다(content-visibility). scrollIntoViewIfNeeded 는 WebKit 에서 움직이지 않는다
        await off.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
        await page.waitForTimeout(300);
        assert.equal(await off.locator('p').innerText(), OFF_TEXT);
        const want = (await page.locator('[data-booking-root]').first().evaluate((r) => JSON.parse(r.dataset.centers))).filter((c) => place.key !== 'center' || c.id === 'songdo').map((c) => c.name + ' ' + c.phoneText);
        const rows = await off.locator('li').evaluateAll((ls) => ls.map((l) => ({ text: l.innerText.replace(/\s+/g, ' ').trim(), top: Math.round(l.getBoundingClientRect().top), h: l.getBoundingClientRect().height })));
        assert.deepEqual(rows.map((r) => r.text), want, '센터마다 전화');
        assert.equal(new Set(rows.map((r) => r.top)).size, want.length, '센터마다 한 줄');
        assert.ok(rows.every((r) => r.h >= 48), '누르는 높이 48px');
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, '가로 스크롤 없음');
        if (how === '단추') await page.screenshot({ path: path.join(SHOTS, 'js-off-' + place.key + '-' + width + '.png') });
        // 2) 보조: 감춤이 안 먹어도(스타일을 지워 양식을 드러냄) 스크립트 없는 제출은 아무 데도 가지 않는다
        await page.evaluate(() => document.querySelector('[data-booking-root] noscript style').remove());
        await fillAndSend(page, form, how);
        assert.deepEqual(await leaked(page), [], how + ': 감춤 없이도 실리지 않음');
        assert.equal(new URL(page.url()).pathname + new URL(page.url()).search, place.path, '쪽을 옮기지 않음');
        assert.equal(posts.length, 0);
        await context.close();
      }
    });
  }
  test('예약: 자바스크립트를 끄면 글 · 일정 목록의 예약 단추도 "보낼 수 없습니다" + 센터 전화로 이어짐 · ' + width + '(PR 344 채점 B1)', async () => {
    for (const [from, link] of [['/songdo/notices/202/', '.post__cta a'], ['/events/', '#events .events__card .events__reserve']]) {
      const { page, context } = await open(from, width, { js: false });
      await page.locator(link).first().click();
      await page.waitForURL((u) => u.pathname === '/reserve/');
      assert.equal(await page.locator('[data-booking-form]').isVisible(), false, from + ': 양식을 보이지 않음');
      assert.equal(await page.locator('[data-booking-off] p').innerText(), OFF_TEXT, from);
      await context.close();
    }
  });
  test('예약: 자바스크립트가 켜진 다섯 예약 화면에는 그 안내가 보이지 않고 자리도 차지하지 않음 · ' + width + '(PR 344 채점 B1)', async () => {
    for (const place of FIVE) {
      const popup = place.key === 'post' || place.key === 'events';
      const { page, form, context, errors } = await openFive(place, place.key === 'events' ? 'event' : 'test', {}, { width, fast: true });
      const at = await form.evaluate((f) => {
        const root = f.parentElement;
        const cs = getComputedStyle(root);
        return { gap: f.getBoundingClientRect().top - root.getBoundingClientRect().top - parseFloat(cs.paddingTop) - parseFloat(cs.borderTopWidth), noscript: root.querySelectorAll('noscript').length, boxes: root.querySelector('noscript')?.getClientRects().length ?? 0, seen: root.innerText.includes('이 화면에서는 예약을 보낼 수 없습니다') };
      });
      assert.deepEqual(at, { gap: 0, noscript: popup ? 0 : 1, boxes: 0, seen: false }, place.name);
      // 창을 연 뒤에도 쪽에 있는 양식을 감추는 스타일이 새지 않는다
      assert.equal(await page.evaluate(() => [...document.querySelectorAll('style')].some((s) => s.textContent.includes('.bf-off'))), false, place.name + ': 스타일이 새지 않음');
      assert.equal(await form.isVisible(), true, place.name);
      assert.deepEqual(errors, [], place.name);
      await context.close();
    }
  });
  for (const place of PAGE_FORMS.filter((p) => p.key !== 'center')) {
    test('예약: 센터를 고르지 않고 못 받았을 때 전화를 센터마다 한 줄로 · ' + place.name + ' · ' + width + '(PR 344 채점 감점 3)', async () => {
      const { page, context } = await open('about:blank', width, { phone: '032-000-0000' });
      await gateChunk(context, '', 'cut');
      await page.goto(BASE + place.path, { waitUntil: 'commit' });
      const form = page.locator('[data-booking-form]').first();
      await form.locator('[data-submit]').click({ noWaitAfter: true });
      assert.match((await saidSoon(form, 'fail')).fail, /^예약을 보내지 못했습니다\./);
      // 글자가 실제로 놓인 줄(위 자리)로 묶는다
      const lines = await form.locator('[data-unsent-all]').evaluate((box) => {
        const out = [];
        const walk = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
        while (walk.nextNode()) {
          for (let i = 0; i < walk.currentNode.length; i++) {
            const r = document.createRange();
            r.setStart(walk.currentNode, i);
            r.setEnd(walk.currentNode, i + 1);
            const b = r.getClientRects()[0];
            if (!b) continue;
            const last = out.at(-1);
            if (last && Math.abs(last.top - b.top) < 6) last.text += r.toString();
            else out.push({ top: b.top, text: r.toString() });
          }
        }
        return out.map((l) => l.text.replace(/\s+/g, ' ').trim());
      });
      const names = await page.locator('[data-booking-root]').first().evaluate((r) => JSON.parse(r.dataset.centers).map((c) => c.name));
      assert.deepEqual(lines, names.map((n) => n + ' 032-000-0000'), '한 줄에 한 센터');
      assert.equal(await noHScroll(page), true, '가로 스크롤 없음');
      await page.screenshot({ path: path.join(SHOTS, 'unsent-lines-' + place.key + '-' + width + '.png') });
      await context.close();
    });
  }
}
test('예약: 센터를 고르지 않고 누르면 보내는 파일을 기다리지 않고 곧바로 "센터를 선택해 주세요" · 통합 메인 · 360(PR 344 채점 감점 3)', async () => {
  const { form, context } = await openFive(FIVE[0], 'test', { before: (c) => gateChunk(c, 'booking-send.', 'hold') }, { fast: true });
  await form.locator('[name="center_id"]').selectOption('');
  await form.locator('[data-submit]').click();
  const err = form.locator('[data-error-for="center_id"]');
  await err.waitFor({ state: 'visible', timeout: 5000 }).catch(() => undefined);
  assert.deepEqual({ err: await err.isVisible(), ...(await saidNow(form)) }, { err: true, notice: '', fail: '', label: '예약하기' });
  await context.close();
});
