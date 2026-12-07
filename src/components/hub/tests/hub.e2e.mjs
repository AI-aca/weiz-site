/**
 * 통합 영역 합격 실적(/results/)·설명회(/events/) 가짜 응답 시험 — 실제 DB 에 닿지 않는다.
 * 브라우저의 Supabase 조회(rest/v1)를 Playwright 가 가로채 아래 가짜 표로 답한다(verify/fake-postgrest.mjs 의 필터 흉내).
 * 실적은 우리 5개 센터의 [가짜] 숫자이고 사실 정보가 아니다. 학교 이름도 [가짜] 표시.
 *
 * 준비: node scripts/build-fake.mjs  (조회 코드가 돌도록 가짜 Supabase 주소가 빌드에 들어간다)
 * 실행: node --test src/components/hub/tests/hub.e2e.mjs
 * 캡처: reports/hub-fake/*.png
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
import { FAKE_TABLES } from '../../../../verify/fake-data.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
const PORT = Number(process.env.HUB_PORT ?? 4393);
const BASE = `http://127.0.0.1:${PORT}`;
const SHOTS = path.join(ROOT, 'reports', 'hub-fake');

const RESULTS = [
  { center_id: 'songdo', year: 2026, category: '영재학교', school: '[가짜] 가영재학교', count: 3, is_visible: true },
  { center_id: 'songdo', year: 2026, category: '과학고', school: '[가짜] 나과학고', count: 5, is_visible: true },
  { center_id: 'songdo', year: 2025, category: '영재학교', school: '[가짜] 가영재학교', count: 7, is_visible: true },
  { center_id: 'cheongna', year: 2026, category: '과학고', school: null, count: 2, is_visible: true },
  // 숨긴 행: 화면 어디에도 더해지면 안 된다(조회가 is_visible=eq.true 로 거른다).
  { center_id: 'songdo', year: 2026, category: '과학고', school: '[가짜] 숨긴 학교', count: 90, is_visible: false },
];

const DAY = 86_400_000;
const at = (days) => new Date(Date.now() + days * DAY).toISOString();
const EVENT_A = '11111111-1111-4111-8111-111111111111';
const EVENT_B = '22222222-2222-4222-8222-222222222222';
const EVENT_PAST = '33333333-3333-4333-8333-333333333333';
const EVENT_HIDDEN = '44444444-4444-4444-8444-444444444444';
const EVENTS = [
  { id: EVENT_A, center_id: null, kind: 'briefing', title: '[가짜] 통합 설명회', event_at: at(10), location: '[가짜] 통합 강당', body: '[가짜] 설명회 안내 본문', capacity: 30, is_visible: true },
  { id: EVENT_B, center_id: 'songdo', kind: 'meeting', title: '<img src=x onerror="window.__xss=1">[가짜] 송도 설명회', event_at: at(3), location: null, body: null, capacity: null, is_visible: true },
  { id: EVENT_PAST, center_id: 'cheongna', kind: 'briefing', title: '[가짜] 지난 청라 설명회', event_at: at(-5), location: '[가짜] 청라 교실', body: null, capacity: 20, is_visible: true },
  { id: EVENT_HIDDEN, center_id: 'gimpo', kind: 'briefing', title: '[가짜] 숨긴 설명회', event_at: at(5), location: null, body: null, capacity: null, is_visible: false },
];

const DATA = { ...FAKE_TABLES, results: RESULTS, events: EVENTS };

let server;
let browser;
const requests = [];
/** 브라우저가 보낸 조회 주소(정원 칸을 읽지 않는지 본다 — 5F-2 앞 조건) */
const urls = [];

before(async () => {
  await mkdir(SHOTS, { recursive: true });
  server = spawn(process.execPath, [path.join(ROOT, 'node_modules/astro/bin/astro.mjs'), 'preview', '--host', '127.0.0.1', '--port', String(PORT)], {
    cwd: ROOT,
    stdio: 'ignore',
  });
  for (let i = 0; i < 100; i += 1) {
    try {
      if ((await fetch(`${BASE}/results/`)).ok) break;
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

/** data: 브라우저 조회에 돌려줄 표. fail: 'abort'(네트워크 끊김) · '500'(서버 오류)이면 events 조회를 그렇게 실패시킨다. */
async function open(pathname, width = 390, { data = DATA, fail = null } = {}) {
  const context = await browser.newContext({ viewport: { width, height: 800 }, isMobile: width < 1024, hasTouch: width < 1024, locale: 'ko-KR', timezoneId: 'Asia/Seoul' });
  const log = [];
  await context.route('**/rest/v1/**', (route) => {
    const req = route.request();
    requests.push(req.method());
    log.push(decodeURIComponent(req.url()));
    urls.push(decodeURIComponent(req.url()));
    if (fail && req.url().includes('/rest/v1/events?')) {
      return fail === 'abort' ? route.abort('internetdisconnected') : route.fulfill({ status: 500, json: { code: 'XX000', message: '[가짜] 서버 오류' } });
    }
    const rows = respond(req.url(), data);
    if (wantsObject(req.headers().accept)) {
      return rows.length ? route.fulfill({ json: rows[0] }) : route.fulfill({ status: 406, json: { code: 'PGRST116' } });
    }
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(rows) });
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(BASE + pathname);
  return { page, errors, context, log };
}

async function axe(page, label) {
  const result = await new AxeBuilder({ page }).analyze();
  assert.deepEqual(result.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).slice(0, 3).join(', ')}`), [], `${label}: axe 위반`);
}

/** 실적판을 화면 가까이 옮기고(조회는 섹션이 가까워질 때) 숫자가 그려질 때까지 기다린다. */
async function loadBoard(page) {
  await page.waitForLoadState('load');
  await page.locator('#results').scrollIntoViewIfNeeded();
  await page.waitForFunction(() => !document.querySelector('[data-stats]')?.hasAttribute('aria-busy'), undefined, { timeout: 10_000 });
}

const stats = (page) =>
  page.locator('[data-stats] .board__stat').evaluateAll((els) => els.map((el) => `${el.querySelector('.board__cat')?.textContent}=${el.querySelector('.board__num')?.textContent}`));

test('합격 실적 전체: 최신 연도 합산 · 센터별 표 · 연도 바꾸기 · 숨긴 행 제외 · 집계 기준 각주', async () => {
  for (const width of [360, 1440]) {
    const { page, errors, context, log } = await open('/results/', width);
    assert.equal(await page.title(), '합격 실적 | WEIZ');
    assert.equal(await page.locator('[data-scope-link=""]').getAttribute('aria-current'), 'page', '처음엔 "전체"');
    await loadBoard(page);
    assert.equal(await page.locator('[data-title]').textContent(), '2026 합격 실적');
    assert.equal(await page.locator('[data-scope]').textContent(), '5개 센터 합산');
    // 0 이나 빈 값은 '—'. 숨긴 행(90)은 더하지 않는다: 과학고 = 송도 5 + 청라 2.
    assert.deepEqual(await stats(page), ['영재학교=3', '과학고=7', '영재교육원=—', '올림피아드 입상=—']);
    assert.match(await page.locator('[data-note]').textContent(), /^\* 집계 기준: 2026학년도 최종 합격 · 송도·청라·시흥배곧·김포한강·산본 5개 센터 재원생$/);
    // 센터 × 카테고리 표: 5개 센터 모두 행이 있다.
    const rows = await page.locator('.board__table tbody tr').evaluateAll((trs) => trs.map((tr) => [...tr.children].map((c) => c.textContent).join('|')));
    assert.deepEqual(rows, ['송도센터|3|5|—|—', '청라센터|—|2|—|—', '시흥배곧센터|—|—|—|—', '김포한강센터|—|—|—|—', '산본센터|—|—|—|—']);
    assert.ok(log.some((u) => u.includes('/results?') && u.includes('is_visible=eq.true')), '공개 행만 조회해야 함');
    assert.ok(!log.some((u) => u.includes('center_id=eq.')), '전체 범위에서 센터를 거르면 안 됨');
    // 연도 칩: 최신이 눌린 상태, 2025 를 누르면 그 해 숫자
    assert.deepEqual(await page.locator('[data-years] button').allTextContents(), ['2026', '2025']);
    assert.equal(await page.locator('[data-years] button', { hasText: '2026' }).getAttribute('aria-pressed'), 'true');
    await page.locator('[data-years] button', { hasText: '2025' }).click();
    assert.equal(await page.locator('[data-years] button', { hasText: '2025' }).getAttribute('aria-pressed'), 'true');
    assert.equal(await page.locator('[data-title]').textContent(), '2025 합격 실적');
    assert.deepEqual(await stats(page), ['영재학교=7', '과학고=—', '영재교육원=—', '올림피아드 입상=—']);
    assert.match(await page.locator('[data-note]').textContent(), /2025학년도/);
    await axe(page, `합격 실적 전체 ${width}`);
    await page.screenshot({ path: path.join(SHOTS, `results-${width}.png`), fullPage: true });
    assert.deepEqual(errors, []);
    await context.close();
  }

  // 실적이 하나도 없으면 숫자는 모두 '—', 연도 칩은 숨김, 각주는 [연도] 자리표시
  const { page, errors, context } = await open('/results/', 390, { data: { ...DATA, results: [] } });
  await loadBoard(page);
  assert.deepEqual(await stats(page), ['영재학교=—', '과학고=—', '영재교육원=—', '올림피아드 입상=—']);
  assert.equal(await page.locator('[data-years]').isHidden(), true);
  assert.match(await page.locator('[data-note]').textContent(), /\[연도\]학년도/);
  assert.deepEqual(errors, []);
  await context.close();
});

test('합격 실적 센터(?center=songdo): 그 센터 숫자만 · 학교별 내역 · 범위 메뉴 · 모르는 센터는 전체', async () => {
  for (const width of [360, 1440]) {
    const { page, errors, context, log } = await open('/results/?center=songdo', width);
    assert.equal(await page.locator('[data-scope-link="songdo"]').getAttribute('aria-current'), 'page');
    assert.equal(await page.locator('[data-scope-link=""]').getAttribute('aria-current'), null);
    await loadBoard(page);
    assert.equal(await page.locator('[data-scope]').textContent(), '송도센터');
    assert.deepEqual(await stats(page), ['영재학교=3', '과학고=5', '영재교육원=—', '올림피아드 입상=—'], '청라 실적·숨긴 행이 섞이면 안 됨');
    assert.match(await page.locator('[data-note]').textContent(), /· 송도센터 재원생$/);
    assert.ok(log.some((u) => u.includes('/results?') && u.includes('center_id=eq.songdo')), '송도만 조회해야 함');
    const groups = await page.locator('.board__group').evaluateAll((gs) =>
      gs.map((g) => `${g.querySelector('h4')?.textContent}: ${[...g.querySelectorAll('li')].map((li) => li.textContent).join(', ')}`),
    );
    assert.deepEqual(groups, ['영재학교: [가짜] 가영재학교3명', '과학고: [가짜] 나과학고5명']);
    assert.equal(await page.locator('.board__table').count(), 0, '센터 범위에는 센터별 표가 없다');
    await axe(page, `합격 실적 송도 ${width}`);
    await page.screenshot({ path: path.join(SHOTS, `results-songdo-${width}.png`), fullPage: true });
    assert.deepEqual(errors, []);
    await context.close();
  }

  // 실적이 없는 센터: 학교별 내역 대신 안내
  const a = await open('/results/?center=gimpo');
  await loadBoard(a.page);
  assert.equal(await a.page.locator('[data-scope]').textContent(), '김포한강센터');
  assert.equal(await a.page.locator('.board__empty').textContent(), '등록된 실적이 없습니다.');
  await a.context.close();

  // 모르는 센터 값은 전체로 본다(주입 문자열이 화면·조회에 그대로 들어가지 않음)
  const b = await open(`/results/?center=${encodeURIComponent('<b>x</b>')}`);
  await loadBoard(b.page);
  assert.equal(await b.page.locator('[data-scope]').textContent(), '5개 센터 합산');
  assert.equal(await b.page.locator('[data-scope-link=""]').getAttribute('aria-current'), 'page');
  assert.ok(!b.log.some((u) => u.includes('center_id=eq.')));
  await b.context.close();
});

test('설명회 목록: 빌드 때 목록을 먼저 그림(스켈레톤 → 짧은 안내로 아래 줄이 밀리지 않게, 채점 N11)', async () => {
  const html = await (await fetch(`${BASE}/events/`)).text();
  assert.ok(!html.includes('설명회 일정을 불러오는 중'), '/events/ 는 스켈레톤 대신 빌드 때 목록 · 안내 문구');
  assert.ok(/class="events__list"|class="events__empty"/.test(html));
});

test('설명회 목록: 다가오는 설명회만 가까운 순 · 주체 표시 · 상세 링크 · 제목은 글자로 · 0건 안내', async () => {
  for (const width of [360, 1440]) {
    const { page, errors, context } = await open('/events/', width);
    assert.equal(await page.title(), '설명회 | WEIZ');
    assert.equal(await page.locator('[data-event-detail]').isHidden(), true, '목록 주소에서는 상세가 숨어 있다');
    await page.locator('#events').scrollIntoViewIfNeeded();
    // 빌드 때 그린 목록(가짜 빌드 자료)을 브라우저 조회 결과로 바꾼 뒤(data-loaded)
    await page.locator('[data-event-list][data-loaded="1"] .events__list li').first().waitFor({ timeout: 10_000 });
    const names = await page.locator('.events__name').allTextContents();
    // 지난 설명회·숨긴 설명회는 빠지고, 가까운 순(송도 3일 뒤 → 통합 10일 뒤)
    assert.deepEqual(names, ['<img src=x onerror="window.__xss=1">[가짜] 송도 설명회', '[가짜] 통합 설명회']);
    const metas = await page.locator('.events__meta').allTextContents();
    assert.match(metas[0], /^송도센터 · \d{1,2}월 \d{1,2}일 \([월화수목금토일]\) (오전|오후) \d{1,2}:\d{2}$/);
    assert.match(metas[1], /^통합 · /);
    // 장소가 비면 그 줄을 뺀다(지어내지 않음)
    assert.deepEqual(
      await page.locator('.events__list li').evaluateAll((lis) => lis.map((li) => li.querySelector('.events__place')?.textContent ?? '(없음)')),
      ['(없음)', '[가짜] 통합 강당'],
    );
    // 빌드 때 상세 페이지가 없는 설명회는 목록 페이지의 상세 보기 주소
    assert.deepEqual(await page.locator('.events__item').evaluateAll((as) => as.map((a) => a.getAttribute('href'))), [`/events/?id=${EVENT_B}`, `/events/?id=${EVENT_A}`]);
    assert.equal(await page.locator('#events img[src="x"]').count(), 0, '제목의 HTML 이 해석되면 안 됨');
    assert.equal(await page.evaluate(() => window.__xss), undefined);
    await axe(page, `설명회 목록 ${width}`);
    await page.screenshot({ path: path.join(SHOTS, `events-${width}.png`), fullPage: true });
    assert.deepEqual(errors, []);
    await context.close();
  }

  const { page, errors, context } = await open('/events/', 390, { data: { ...DATA, events: [] } });
  await page.locator('#events').scrollIntoViewIfNeeded();
  await page.locator('.events__empty').waitFor({ timeout: 10_000 });
  assert.equal((await page.locator('.events__empty').textContent()).trim(), '예정된 설명회가 없습니다. 일정이 정해지면 이 페이지에 안내합니다.');
  assert.deepEqual(errors, []);
  await context.close();
});

test('설명회 상세 보기(?id=): 내용·참석 예약 링크 · 빈 칸은 줄 빼기 · 지난 설명회는 예약 숨김 · 없는 id 는 안내', async () => {
  for (const width of [360, 1440]) {
    const { page, errors, context } = await open(`/events/?id=${EVENT_A}`, width);
    await page.locator('[data-found]:not([hidden])').waitFor({ timeout: 10_000 });
    assert.equal(await page.locator('[data-event-list]').isHidden(), true, '상세 주소에서는 목록이 숨는다');
    assert.equal(await page.locator('#event-title').textContent(), '[가짜] 통합 설명회');
    assert.equal(await page.locator('[data-f="owner"]').textContent(), '통합 · 설명회');
    assert.match(await page.locator('[data-f="date"]').textContent(), /^\d{4}년 \d{1,2}월 \d{1,2}일\([월화수목금토일]\) \d{2}:\d{2}$/);
    assert.equal(await page.locator('[data-f="location"]').textContent(), '[가짜] 통합 강당');
    // 정원은 방문자에게 보이지 않는다(원장님 결정 2026-12-07) — 가짜 응답에 capacity 30 이 있어도 화면에 없다
    assert.equal(await page.locator('[data-row="capacity"], [data-f="capacity"]').count(), 0);
    assert.ok(!(await page.locator('#event').textContent()).includes('30'), '정원 숫자가 화면에 없음');
    assert.equal(await page.locator('[data-f="body"]').textContent(), '[가짜] 설명회 안내 본문');
    assert.equal(await page.locator('[data-f="state"]').textContent(), '신청 받는 중');
    assert.equal(await page.locator('[data-reserve]').isHidden(), false);
    assert.equal(await page.locator('[data-reserve-link]').getAttribute('href'), `/reserve/?type=event&event=${EVENT_A}`);
    assert.equal(await page.title(), '[가짜] 통합 설명회 | 설명회 | WEIZ');
    await axe(page, `설명회 상세 ${width}`);
    await page.screenshot({ path: path.join(SHOTS, `events-detail-${width}.png`), fullPage: true });
    assert.deepEqual(errors, []);
    await context.close();
  }

  // 센터 설명회: 장소·정원·내용이 비면 그 줄을 뺀다, 예약 링크에 센터
  const b = await open(`/events/?id=${EVENT_B}`);
  await b.page.locator('[data-found]:not([hidden])').waitFor({ timeout: 10_000 });
  assert.equal(await b.page.locator('[data-f="owner"]').textContent(), '송도센터 · 간담회');
  assert.equal(await b.page.locator('[data-row="location"]').isHidden(), true);
  assert.equal(await b.page.locator('[data-row="target"]').isHidden(), true);
  assert.equal(await b.page.locator('[data-f="body"]').isHidden(), true);
  assert.equal(await b.page.locator('[data-reserve-link]').getAttribute('href'), `/reserve/?type=event&event=${EVENT_B}&center=songdo`);
  assert.equal(await b.page.locator('#event img[src="x"]').count(), 0);
  await b.context.close();

  // 지난 설명회: 안내 문구, 예약 버튼 숨김
  const c = await open(`/events/?id=${EVENT_PAST}`);
  await c.page.locator('[data-found]:not([hidden])').waitFor({ timeout: 10_000 });
  assert.equal(await c.page.locator('[data-f="state"]').textContent(), '끝난 행사입니다');
  assert.equal(await c.page.locator('[data-reserve]').isHidden(), true);
  await c.context.close();

  // 없는 id(측정 경로의 0 UUID)·숨긴 설명회·형식이 틀린 id: 찾을 수 없음 안내, 목록 숨김
  for (const id of ['00000000-0000-0000-0000-000000000000', EVENT_HIDDEN, 'abc']) {
    const d = await open(`/events/?id=${id}`);
    await d.page.locator('[data-missing]:not([hidden])').waitFor({ timeout: 10_000 });
    assert.equal(await d.page.locator('[data-found]').isHidden(), true, id);
    assert.equal(await d.page.locator('[data-event-list]').isHidden(), true, id);
    assert.deepEqual(d.errors, [], id);
    await d.context.close();
  }
});

test('설명회 상세 보기(?id=) 읽기 실패: 네트워크 끊김 · 서버 오류는 "없음"과 다른 안내(채점 stage5 재작업 6)', async () => {
  for (const fail of ['abort', '500']) {
    const { page, errors, context } = await open(`/events/?id=${EVENT_A}`, 360, { fail });
    await page.locator('[data-missing]:not([hidden])').waitFor({ timeout: 10_000 });
    assert.equal(await page.locator('[data-missing-text]').textContent(), '설명회 정보를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.', fail);
    assert.equal(await page.locator('[data-found]').isHidden(), true, fail);
    assert.equal(await page.locator('[data-loading]').isHidden(), true, fail);
    assert.deepEqual(errors, [], fail);
    if (fail === 'abort') await page.screenshot({ path: path.join(SHOTS, 'events-detail-error-360.png'), fullPage: true });
    await context.close();
  }
  // 없는 id 는 그대로 "찾을 수 없습니다"
  const d = await open('/events/?id=00000000-0000-0000-0000-000000000000', 360);
  await d.page.locator('[data-missing]:not([hidden])').waitFor({ timeout: 10_000 });
  assert.equal(await d.page.locator('[data-missing-text]').textContent(), '설명회를 찾을 수 없습니다. 일정이 바뀌었거나 공개가 끝났을 수 있습니다.');
  await d.context.close();
});

test('실적·설명회 조회는 모두 GET(읽기)만 · events 조회는 정원(capacity) · 전체(*) 칸을 고르지 않는다', () => {
  assert.ok(requests.length > 0);
  const events = urls.filter((u) => /\/rest\/v1\/events\?/.test(u));
  assert.ok(events.length > 0);
  assert.deepEqual(events.filter((u) => /capacity|select=\*/.test(u)), [], '방문자 events 조회에 capacity 또는 * 가 있음');
  assert.ok(requests.every((m) => m === 'GET'), `GET 외 요청: ${[...new Set(requests)]}`);
});
