/**
 * 통합 영역 합격 실적(통합 메인 숫자판 · /results/)·설명회(/events/) 가짜 응답 시험 — 실제 DB 에 닿지 않는다.
 * 브라우저의 Supabase 조회(rest/v1)를 Playwright 가 가로채 가짜 표로 답한다(verify/fake-postgrest.mjs answer — 실적 표는
 * 방문자(anon) 칸 권한 · RLS 규칙 그대로, verify/fake-results.mjs). 실적 줄은 verify/fake-data.mjs 의 지어낸 [가짜] 값이다.
 *
 * 준비: node scripts/build-fake.mjs  (가짜 Supabase 주소와 가짜 실적 줄이 빌드에 들어간다)
 * 실행: node --test src/components/hub/tests/hub.e2e.mjs
 * 캡처: reports/hub-fake/*.png
 */
import { test, before, after, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { chromium, firefox, webkit } from 'playwright';
import { trackPages } from '../../../../scripts/lib/close-pages.mjs';
import { AxeBuilder } from '@axe-core/playwright';
import { settleMotion } from '../../../../scripts/lib/settled.mjs';
import { answer } from '../../../../verify/fake-postgrest.mjs';
import { EV_HUB, EV_OPEN, FAKE_RESULT_ENTRIES, FAKE_RESULT_SETTINGS_ON, FAKE_TABLES, bulkResultEntries, withoutResultTables } from '../../../../verify/fake-data.mjs';
import { ANON_SELECT, entryTotals } from '../../../../verify/fake-results.mjs';
import { defaultSettings } from '../../../lib/results.ts';
import { FOLD_MIN, FOLD_PEEK, renderResults } from '../results-view.ts';
import { CHIP_VIEWPORTS, checkButtonsSolid, checkCarousel, checkChip, checkNoScript, checkReduced, heroState, photoFit, slideBands } from '../../../lib/__tests__/hero-e2e.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
const PORT = Number(process.env.HUB_PORT ?? 4393);
const BASE = `http://127.0.0.1:${PORT}`;
const SHOTS = path.join(ROOT, 'reports', 'hub-fake');

const DAY = 86_400_000;
const at = (days) => new Date(Date.now() + days * DAY).toISOString();
const EVENT_A = '11111111-1111-4111-8111-111111111111';
const EVENT_B = '22222222-2222-4222-8222-222222222222';
const EVENT_PAST = '33333333-3333-4333-8333-333333333333';
const EVENT_HIDDEN = '44444444-4444-4444-8444-444444444444';
const EVENT_OLD = '55555555-5555-4555-8555-555555555555';
const EVENTS = [
  { id: EVENT_A, center_id: null, kind: 'briefing', title: '[가짜] 통합 설명회', event_at: at(10), location: '[가짜] 통합 강당', body: '[가짜] 설명회 안내 본문', capacity: 30, is_visible: true },
  { id: EVENT_B, center_id: 'songdo', kind: 'meeting', title: '<img src=x onerror="window.__xss=1">[가짜] 송도 설명회', event_at: at(3), location: null, body: null, capacity: null, is_visible: true },
  { id: EVENT_PAST, center_id: 'cheongna', kind: 'briefing', title: '[가짜] 지난 청라 설명회', event_at: at(-5), location: '[가짜] 청라 교실', body: null, capacity: 20, is_visible: true },
  { id: EVENT_HIDDEN, center_id: 'gimpo', kind: 'briefing', title: '[가짜] 숨긴 설명회', event_at: at(5), location: null, body: null, capacity: null, is_visible: false },
  // 끝난 지 30일이 넘은 일정은 목록에 나오지 않는다(Item 152)
  { id: EVENT_OLD, center_id: 'songdo', kind: 'other', title: '[가짜] 40일 전 행사', event_at: at(-40), location: null, body: null, capacity: null, is_visible: true },
];

const DATA = { ...FAKE_TABLES, events: EVENTS };
/** 실명(student_name)은 방문자 화면 · 조회 어디에도 나오면 안 된다(한두 글자 이름 '가' · '가짜'는 다른 글자 안에 늘 있어 뺀다) */
const REAL_NAMES = FAKE_RESULT_ENTRIES.map((e) => e.student_name).filter((n) => [...n].length >= 4);
const HIDDEN_MASKED = FAKE_RESULT_ENTRIES.filter((e) => !e.is_visible).map((e) => e.masked_name);

let server;
let browser;
let pages; // 연 창 — 시험마다(떨어진 때도) 닫는다
const requests = [];
/** 브라우저가 보낸 조회 주소(정원 칸 · 실명 칸을 읽지 않는지 본다) */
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
  pages = trackPages(browser);
});

afterEach(() => pages.closeAll());
after(async () => {
  await browser?.close();
  server?.kill();
});

test('통합 메인 빌드 HTML: 실적 · 입시정보가 있으면 숨은 "준비 중" 글자가 없다(글자만 읽는 로봇이 실적을 "준비 중"으로 읽지 않게, 방문자 화면 점검 2026-12-17)', async () => {
  const html = await (await fetch(`${BASE}/`)).text();
  const text = html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>|<template[\s\S]*?<\/template>/g, ' ').replace(/<[^>]*>/g, ' ');
  assert.match(html, /id="results"[\s\S]*?data-empty hidden/, '실적 칸의 숨은 빈 상태 칸은 남음');
  assert.match(html, /admission__empty" data-empty hidden/, '입시정보 칸의 숨은 빈 상태 칸은 남음');
  assert.doesNotMatch(text, /준비 중/, '내용이 있는데 "준비 중" 글자가 HTML 에 남음');
});

test('글자 대비(맨 위에서 스크롤 없이 — Lighthouse 휴대폰처럼): 그리기 미룸 칸의 예약 양식 · 로드맵 글자도 바탕을 맞게 읽는다(방문자 화면 점검 2026-12-17, Lighthouse 접근성 97 → 100)', async () => {
  // 그리기 미룸(content-visibility: auto) 칸은 그리기 전이라 도구가 글자 뒤 바탕을 잘못 잡았다(양식 회색 글자 → 남색 바탕 1.05~1.75, 로드맵 골드 → 흰 바탕 1.67)
  for (const pathname of ['/', '/songdo/']) {
    const { page, errors, context } = await open(pathname, 412);
    await page.waitForLoadState('load');
    // 센터 소개 글은 첫 화면 움직임(투명 → 보임, 휴대폰 약 1.3초)이 끝나야 제 색이다. 0.8초 뒤에 재면 덜 진한 색(4.48 — 기준 4.5)이 잡혔다(GitHub 2번)
    await settleMotion(page, pathname);
    assert.equal(await page.evaluate(() => scrollY), 0);
    const result = await new AxeBuilder({ page }).withRules(['color-contrast']).analyze();
    assert.deepEqual(result.violations.flatMap((v) => v.nodes.map((n) => `${n.target.join(' ')} ${n.any[0]?.message ?? ''}`)), [], `${pathname}: 글자 대비 위반`);
    assert.deepEqual(errors, []);
    await context.close();
  }
});

test('과정 소개(통합 메인 · 센터): 둘째 줄이 가운뎃점(·)으로 시작하지 않는다 — 360 · 768 · 1280(방문자 최종 점검 2026-12-28)', async () => {
  for (const width of [360, 768, 1280]) {
    for (const at of ['/', '/songdo/']) {
      const { page, context } = await open(at, width);
      await page.evaluate(() => document.fonts.ready);
      const bad = await page.locator('#program').evaluate((sec) => {
        for (const d of sec.querySelectorAll('details')) d.open = true;
        const out = [];
        let dots = 0;
        const walk = document.createTreeWalker(sec, NodeFilter.SHOW_TEXT);
        for (let t = walk.nextNode(); t; t = walk.nextNode()) {
          for (let i = t.data.indexOf('·'); i >= 0; i = t.data.indexOf('·', i + 1)) {
            const r = document.createRange();
            r.setStart(t, i);
            r.setEnd(t, i + 1);
            const dot = r.getBoundingClientRect();
            if (!dot.width) continue;
            dots += 1;
            let box = t.parentElement;
            while (getComputedStyle(box).display.startsWith('inline')) box = box.parentElement;
            if (dot.left - box.getBoundingClientRect().left - parseFloat(getComputedStyle(box).paddingLeft) < 2) out.push(t.data.slice(Math.max(0, i - 8), i + 9));
          }
        }
        return { out, dots };
      });
      assert.ok(bad.dots > 0, `${at} ${width}: 잰 가운뎃점 없음`);
      assert.deepEqual(bad.out, [], `${at} ${width}: 줄 첫머리 가운뎃점`);
      await context.close();
    }
  }
});

test('통합 메인 모바일 하단 바: [센터 전화] · [예약하기] 2칸 · 카카오톡 없음(원장 결정 2026-12-12) · 44px 이상 · 센터 전화 창', async () => {
  const html = await (await fetch(`${BASE}/`)).text();
  assert.ok(!/bottom-sheet-kakao|카카오톡|pf\.kakao\.com/.test(html), '통합 메인 HTML 에 카카오톡 상담이 남아 있음');
  const { page, errors, context } = await open('/', 360);
  const bar = page.locator('[data-bottom-bar]');
  assert.equal(await bar.isVisible(), true);
  const items = bar.locator('.bottom-bar__item');
  assert.deepEqual((await items.allTextContents()).map((t) => t.trim()), ['센터 전화', '예약하기']);
  const boxes = await items.evaluateAll((els) => els.map((el) => el.getBoundingClientRect().toJSON()));
  for (const b of boxes) assert.ok(b.height >= 44, `하단 바 칸 높이 ${b.height}px < 44px`);
  assert.ok(Math.abs(boxes[0].width - boxes[1].width) <= 1, `두 칸 폭이 다름: ${boxes[0].width} / ${boxes[1].width}`);
  assert.ok(Math.abs(boxes[0].width + boxes[1].width - 360) <= 1, '두 칸이 화면 폭을 채우지 않음');
  assert.equal(await page.locator('dialog.sheet').count(), 1, '하단 바 창은 센터 전화 하나');
  await page.locator('[data-bottom-bar]').screenshot({ path: path.join(SHOTS, 'hub-bottom-bar-360.png') });
  // [센터 전화] → 5개 센터 전화 목록 창
  await items.nth(0).click();
  const sheet = page.locator('#bottom-sheet-call');
  await sheet.waitFor({ state: 'visible' });
  // 열리면 초점은 닫기 단추(감사 개선 권장 4, posts/modal.ts 와 같음) — 센터 항목에 초점 강조가 쏠리지 않게
  assert.equal(await page.evaluate(() => document.activeElement?.hasAttribute('data-sheet-close')), true, '센터 전화 창 초기 초점이 닫기 단추가 아님');
  assert.equal(await page.evaluate(() => Boolean(document.activeElement?.closest('.sheet__list'))), false);
  await page.screenshot({ path: path.join(SHOTS, 'hub-call-sheet-360.png') });
  // Esc 로 닫으면 초점은 [센터 전화]로 돌아온다
  await page.keyboard.press('Escape');
  await sheet.waitFor({ state: 'hidden' });
  assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('data-sheet-open')), 'bottom-sheet-call');
  await items.nth(0).click();
  await sheet.waitFor({ state: 'visible' });
  assert.equal(await sheet.locator('.sheet__list > li').count(), 5);
  await sheet.locator('[data-sheet-close]').click();
  await sheet.waitFor({ state: 'hidden' });
  assert.deepEqual(errors, []);
  await context.close();
  // 1024px 이상에서는 하단 바를 숨긴다
  const wide = await open('/', 1440);
  assert.equal(await wide.page.locator('[data-bottom-bar]').isVisible(), false);
  await wide.context.close();
});

test('일정 상세 쪽(/events/{id}/) 아래 고정 막대: 한 센터의 일정도 통합 머리지만 [전화]는 그 센터로 바로 걸림(센터 쪽 막대와 같은 칸) · 통합 일정은 [센터 전화] 목록 창 · 신청 받는 중이면 [참석 예약](걷기 2026-12-25 6번)', async () => {
  const first = async (p) => {
    const { page, context } = await open(p, 360);
    const bar = page.locator('[data-bottom-bar]');
    const texts = (await bar.locator('.bottom-bar__item').allTextContents()).map((t) => t.trim().replace(/\s+/g, ' '));
    const item = await bar.locator('.bottom-bar__item').first().evaluate((el) => ({ tag: el.tagName, href: el.getAttribute('href'), text: el.textContent.trim() }));
    const hub = await page.locator('.site-header').count();
    const sheets = await page.locator('#bottom-sheet-call').count();
    if (p.startsWith('/events/')) await bar.screenshot({ path: path.join(SHOTS, `event-bar-${p.split('/')[2].slice(-3)}-360.png`) });
    await context.close();
    return { texts, item, hub, sheets };
  };
  const center = await first('/songdo/');
  const detail = await first(`/events/${EV_OPEN}/`);
  const hubEvent = await first(`/events/${EV_HUB}/`);
  assert.deepEqual(hubEvent.texts, ['센터 전화', '참석 예약'], '통합 일정 상세는 5개 센터 목록 창');
  assert.equal(hubEvent.sheets, 1);
  assert.equal(hubEvent.hub, 1, '통합 일정 상세는 통합 머리');
  assert.equal(detail.hub, 1, '한 센터의 일정도 /events/ 주소면 통합 머리');
  assert.deepEqual(detail.item, center.item, '송도 일정의 [전화]가 송도 센터 쪽 막대의 [전화]와 다름');
  assert.equal(detail.texts[1], '참석 예약');
  assert.equal(detail.sheets, 0, '열 단추가 없는 전화 목록 창이 남아 있음');
});

/**
 * data: 브라우저 조회에 돌려줄 표. fail: 'abort'(네트워크 끊김) · '500'(서버 오류)이면 events 조회를 그렇게 실패시킨다.
 * ctx: 브라우저 창 설정 덧붙임(reducedMotion · javaScriptEnabled 등). clock: 시계를 흉내 내어(page.clock) 6초 넘김을 기다리지 않고 돌린다.
 */
async function open(pathname, width = 390, { data = DATA, fail = null, ctx = {}, clock = false, holdEvents = null } = {}) {
  const context = await browser.newContext({ viewport: { width, height: 800 }, isMobile: width < 1024, hasTouch: width < 1024, locale: 'ko-KR', timezoneId: 'Asia/Seoul', ...ctx });
  if (clock) await context.clock.install();
  const log = [];
  await context.route('**/rest/v1/**', async (route) => {
    const req = route.request();
    // 늦게 오는 설명회 응답: 시험이 holdEvents 를 풀 때까지 잡아 둔다
    if (holdEvents && req.url().includes('/rest/v1/events?')) await holdEvents;
    requests.push(req.method());
    log.push(decodeURIComponent(req.url()));
    urls.push(decodeURIComponent(req.url()));
    if (fail && req.url().includes('/rest/v1/events?')) {
      return fail === 'abort' ? route.abort('internetdisconnected') : route.fulfill({ status: 500, json: { code: 'XX000', message: '[가짜] 서버 오류' } });
    }
    const r = answer(req.url(), data, { method: req.method(), accept: req.headers().accept ?? '', prefer: req.headers().prefer ?? '' });
    return route.fulfill({ status: r.status, headers: { 'content-type': 'application/json', ...r.headers }, body: r.json === undefined ? '' : JSON.stringify(r.json) });
  });
  const page = await context.newPage();
  // 실적 재조회 응답을 이동 전부터 기다린다(칸이 첫 화면 가까이라 응답이 이동 중에 끝날 수 있음)
  const seen = Object.fromEntries(
    ['result_entries', 'result_settings', 'result_entry_totals'].map((t) => [t, page.waitForResponse((res) => res.url().includes(`/rest/v1/${t}?`), { timeout: 15_000 }).catch(() => null)]),
  );
  page.__seen = seen;
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text());
  });
  await page.goto(BASE + pathname);
  return { page, errors, context, log };
}

async function axe(page, label) {
  const result = await new AxeBuilder({ page }).analyze();
  assert.deepEqual(result.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).slice(0, 3).join(', ')}`), [], `${label}: axe 위반`);
}

/** 실적 칸을 화면 가까이 옮기고 브라우저 재조회(공개 줄 → 설정)가 끝나기를 기다린다. */
async function refreshed(page, table = 'result_settings') {
  await page.waitForLoadState('load');
  await page.locator('#results').scrollIntoViewIfNeeded();
  assert.ok(await page.__seen[table], `${table} 재조회 응답이 없음`);
  await page.waitForTimeout(100);
}

/** 큰 합계: ['영재학교=6명', …] (긴 이름 · 짧은 이름이 함께 있는 구분은 짧은 이름) */
const totals = (page) =>
  page.locator('[data-res-totals] > div').evaluateAll((els) =>
    // 끝값(화면 읽기용 .sr-only — 보이는 숫자는 /results/ 에서도 세며 올라가므로 끝값으로 본다)
    els.map((el) => `${(el.querySelector('.board__ks') ?? el.querySelector('dt'))?.textContent}=${el.querySelector('.sr-only')?.textContent}`),
  );
/** 구분 띠: ['영재학교 6명', …] */
const bands = (page) => page.locator('.res-band').evaluateAll((els) => els.map((el) => [...el.children].map((c) => c.textContent).join(' ')));
/** 한 구분의 학교 띠 · 학년도 칸 · 줄 */
const schools = (page, code) =>
  page.locator(`#res-${code} .res-sch`).evaluateAll((els) =>
    els.map((s) => ({
      t: [...s.querySelector('h3').children].map((c) => c.textContent).join(' '),
      years: [...s.querySelectorAll('.res-yr')].map((y) => `${y.querySelector('.res-yr__t').textContent}: ${[...y.querySelectorAll('.res-row')].map((r) => r.textContent).join(', ')}`),
    })),
  );

const m = (e) => FAKE_RESULT_ENTRIES[e - 1].masked_name;

test('합격 실적 전체: 빌드 때 그린 res-r1 목록(구분 → 학교 → 학년도 → 가린 이름) · 한 줄 한 번 · 숨긴 줄 제외 · 실명 없음 · 바로가기', async () => {
  // 빌드 결과 HTML 자체에 목록이 있다(스크립트 없이도 보임). 실명 · 비고 · 실명 칸 이름은 없다.
  const html = await (await fetch(`${BASE}/results/`)).text();
  assert.ok(html.includes('class="res-band"'), '빌드 때 구분 띠를 그려야 함');
  for (const name of REAL_NAMES) assert.ok(!html.includes(name), `실명 "${name}" 이 HTML 에 있음`);
  assert.ok(!/student_name|result_entries_private|\[가짜\] 비고/.test(html), '실명 칸 · 실명 함수 · 비고가 HTML 에 있음');

  for (const width of [360, 1440]) {
    const { page, errors, context, log } = await open('/results/', width);
    assert.equal(await page.title(), '합격 실적 | WEIZMANN');
    assert.equal(await page.locator('[data-scope-link="all"]').getAttribute('aria-current'), 'page', '처음엔 "전체"');
    await refreshed(page);
    // 범위 글자는 쪽 머리 작은 윗글 한 번(숫자판 위에 같은 줄을 또 두지 않음 — 총괄 12)
    assert.equal(await page.locator('main .page-head .kicker').textContent(), '다섯 개 센터 · 역대 누적');
    assert.equal(await page.locator('[data-res-intro]').textContent(), '다섯 개 센터 재원생의 합격 실적입니다. 센터를 고르면 센터별 실적을 볼 수 있습니다.');
    assert.equal(await page.locator('.res-top__k').count(), 0, '기간 버튼이 없으면 범위 줄 없음');
    assert.equal(await page.locator('.res-seg').count(), 0, '설정이 꺼져 있으면 기간 버튼 없음');
    // 여러 센터에 보이는 줄(1 · 4 · 10)도 통합에서는 한 번. 숨긴 줄 2개는 세지 않는다.
    assert.deepEqual(await totals(page), ['영재학교=6명', '과학고=4명', '자사·외·국제고=2명', '영재교육원=3명', '경시대회=2건']);
    assert.deepEqual(await bands(page), ['영재학교 6명', '과학고 4명', '자사고·외고·국제고 2명', '영재교육원 3명', '경시대회 2건']);
    // 학교는 줄 수 많은 순, 학년도는 최근 → "이전" → 미기재, 이름 옆 표시 · 출신 학교
    assert.deepEqual(await schools(page, 'gifted_school'), [
      { t: '[가짜] 가람영재학교 4명', years: [`2027: ${m(1)}우우선선발[가짜]가람중3, ${m(2)}조조기합격[가짜]가람중2`, `2026: ${m(3)}[가짜]가람중3`, `2019 이전: ${m(6)}[가짜]가람중3`] },
      { t: '[가짜] 나루과학영재학교 2명', years: [`2027: ${m(4)}[가짜]나루중3`, `2026: ${m(5)}[가짜]가람중3`] },
    ]);
    assert.deepEqual(await schools(page, 'contest'), [
      { t: '[가짜] 누리수학경시대회 2건', years: [`2026: ${m(16)}[가짜]가람중3`, `미기재: ${m(17)}`] },
    ]);
    // 세부(상 이름 · 과정)는 학년도 칸 안 작은 머리로 한 번
    assert.deepEqual(await page.locator('#res-contest .res-yr__d').allTextContents(), ['[가짜] 금상', '[가짜] 은상']);
    assert.deepEqual(await page.locator('#res-gifted_center .res-yr__d').allTextContents(), ['[가짜] 중등 수학']);
    const text = await page.locator('#results').innerText();
    for (const name of [...REAL_NAMES, ...HIDDEN_MASKED.filter((x) => !FAKE_RESULT_ENTRIES.some((e) => e.is_visible && e.masked_name === x))]) {
      assert.ok(!text.includes(name), `"${name}" 이 화면에 있음`);
    }
    assert.deepEqual(await page.locator('.res-legend li').allTextContents(), ['우우선선발 합격', '조중1~2학년 조기합격']);
    // 구분 바로가기: 다섯 구분, 누르면 그 구분 띠로 간다
    assert.deepEqual(await page.locator('.res-jump a').allTextContents(), ['영재학교', '과학고', '자사·외·국제고', '영재교육원', '경시대회']);
    await page.locator('.res-jump a', { hasText: '경시대회' }).click();
    await page.waitForFunction(() => location.hash === '#res-contest');
    const top = await page.locator('#res-contest').evaluate((el) => el.getBoundingClientRect().top);
    assert.ok(top >= 0 && top < 200, `바로가기 뒤 경시대회 띠 위치 ${top}`);
    // 표시 두 개(우 · 조)가 붙은 줄(7)은 출신 학교를 다음 줄로 — 말줄임 없음
    const wrap = await page.locator('#res-science_hs .res-row--wrap').evaluateAll((els) =>
      els.map((li) => {
        const n = li.querySelector('.res-row__n').getBoundingClientRect();
        const f = li.querySelector('.res-row__f');
        return { below: f.getBoundingClientRect().top >= n.bottom - 1, cut: f.scrollWidth > f.clientWidth };
      }),
    );
    assert.deepEqual(wrap, [{ below: true, cut: false }], '두 표시 줄의 출신 학교');
    assert.equal(await page.locator('.res-row--wrap').count(), 1, '표시 하나뿐인 줄은 내리지 않는다');
    // 첫 화면이 끝나면 학생 줄도 웹 글꼴(data-res-lite 지움)
    await page.waitForFunction(() => !document.querySelector('[data-res-body]')?.hasAttribute('data-res-lite'), undefined, { timeout: 10_000 });
    if (width === 1440) {
      // 두 단에서 같은 줄 첫 학교 띠 높이가 같다(다단 첫 칸 margin 사라짐 → padding)
      const tops = await page.locator('#res-gifted_school .res-sch__t').evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().top)));
      assert.equal(tops.length, 2);
      assert.ok(Math.abs(tops[0] - tops[1]) <= 1, `두 단 첫 학교 띠 높이 ${tops}`);
    }
    // 가로 스크롤 없음
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, '가로 스크롤');
    // 조회: 공개 줄만 · 칸 목록(실명 칸 · * 없음) · 통합은 센터로 거르지 않음
    const entryUrls = log.filter((u) => u.includes('/result_entries?'));
    assert.ok(entryUrls.length > 0 && entryUrls.every((u) => u.includes('is_visible=eq.true') && !/select=\*|student_name|memo/.test(u)));
    assert.ok(!entryUrls.some((u) => u.includes('center_ids=cs.')), '전체 범위에서 센터를 거르면 안 됨');
    await page.evaluate(() => window.scrollTo(0, 0));
    await axe(page, `합격 실적 전체 ${width}`);
    await page.screenshot({ path: path.join(SHOTS, `results-${width}.png`), fullPage: true });
    assert.deepEqual(errors, []);
    await context.close();
  }
});

test('합격 실적 전체: 스크립트 끔 — 빌드 때 목록이 그대로 보이고(기기 글꼴) 줄 수 · 숫자 같음 · 찾기에 걸림', async () => {
  for (const width of [360, 1440]) {
    const context = await browser.newContext({ viewport: { width, height: 800 }, javaScriptEnabled: false, isMobile: width < 1024 });
    const page = await context.newPage();
    await page.goto(`${BASE}/results/`);
    assert.equal(await page.locator('.res-row').count(), FAKE_RESULT_ENTRIES.filter((e) => e.is_visible).length);
    assert.deepEqual(await bands(page), ['영재학교 6명', '과학고 4명', '자사고·외고·국제고 2명', '영재교육원 3명', '경시대회 2건']);
    // 화면 끝 칸까지 내려 보이는지(content-visibility: auto — hidden 이 아님)
    await page.locator('#res-contest .res-row').last().scrollIntoViewIfNeeded();
    assert.equal(await page.locator('#res-contest .res-row').last().isVisible(), true);
    assert.equal(await page.locator('[data-res-body]').getAttribute('data-res-lite'), '', '스크립트 끔이면 기기 글꼴 그대로');
    const font = await page.locator('.res-row__n').first().evaluate((el) => getComputedStyle(el).fontFamily);
    assert.ok(!/WEIZ Display|"Pretendard"/.test(font), `스크립트 끔 학생 줄 글꼴 ${font}`);
    await page.goto(`${BASE}/results/`);
    assert.equal(await page.evaluate(() => window.find('[가짜] 누리수학경시대회')), true, '찾기(첫 화면에서 아래 칸 글자)');
    await context.close();
  }
});

test('합격 실적 전체: 브라우저 재조회 — 새로 공개한 줄은 다시 그림 · 표가 없거나 끊기면 빌드 때 목록 유지 · 학년도 보기 설정 켬', async () => {
  // 빌드 뒤 한 줄이 숨겨졌다(→ 영재학교 5명)
  const fewer = { ...DATA, result_entries: FAKE_RESULT_ENTRIES.map((e) => (e.id === FAKE_RESULT_ENTRIES[1].id ? { ...e, is_visible: false } : e)) };
  const a = await open('/results/', 390, { data: fewer });
  await refreshed(a.page);
  await a.page.waitForFunction(() => document.querySelector('.res-band')?.textContent?.includes('5'));
  assert.deepEqual((await bands(a.page))[0], '영재학교 5명');
  assert.ok(!(await a.page.locator('#results').innerText()).includes(m(2)));
  assert.deepEqual(a.errors, []);
  await a.context.close();

  // 표가 없음(운영 DB 적용 전으로 돌아감) → 빌드 때 목록을 그대로 둔다
  const b = await open('/results/', 390, { data: withoutResultTables(DATA) });
  await refreshed(b.page, 'result_entries');
  assert.deepEqual((await bands(b.page))[0], '영재학교 6명');
  await b.context.close();

  // 설정 켬: 역대 누적 · 2027학년도 · 2026학년도 · 2025~2027 버튼, 누르면 그 기간 줄만 다시 센다
  const on = { ...DATA, result_settings: FAKE_RESULT_SETTINGS_ON };
  for (const width of [360, 1440]) {
    const c = await open('/results/', width, { data: on });
    await refreshed(c.page);
    await c.page.locator('.res-seg').waitFor();
    assert.deepEqual(await c.page.locator('.res-seg button').allTextContents(), ['역대 누적', '2027학년도', '2026학년도', '2025~2027']);
    assert.equal(await c.page.locator('.res-seg button[aria-pressed="true"]').textContent(), '역대 누적');
    await c.page.locator('.res-seg button', { hasText: '2027학년도' }).click();
    assert.equal(await c.page.locator('.res-seg button[aria-pressed="true"]').textContent(), '2027학년도');
    assert.equal(await c.page.evaluate(() => document.activeElement?.textContent), '2027학년도', '다시 그린 뒤 초점이 누른 버튼에');
    // 2027: 영재 1 · 2 · 4, 과학 7 · 9, 자사 11, 영재교육원 15. 경시대회는 2027 줄이 없어 빠진다. "이전" · 미기재 줄은 들지 않는다.
    assert.deepEqual(await totals(c.page), ['영재학교=3명', '과학고=2명', '자사·외·국제고=1명', '영재교육원=1명']);
    assert.ok(!(await c.page.locator('#results').innerText()).includes('2019 이전'));
    await c.page.keyboard.press('Shift+Tab');
    await c.page.keyboard.press('Enter');
    assert.equal(await c.page.locator('.res-seg button[aria-pressed="true"]').textContent(), '역대 누적', '키보드로 바꾸기');
    assert.deepEqual(await bands(c.page), ['영재학교 6명', '과학고 4명', '자사고·외고·국제고 2명', '영재교육원 3명', '경시대회 2건']);
    await c.page.locator('.res-seg button', { hasText: '2025~2027' }).click();
    assert.deepEqual(await totals(c.page), ['영재학교=5명', '과학고=3명', '자사·외·국제고=2명', '영재교육원=1명', '경시대회=1건']);
    await axe(c.page, `학년도 보기 ${width}`);
    await c.page.screenshot({ path: path.join(SHOTS, `results-year-${width}.png`), fullPage: true });
    assert.deepEqual(c.errors, []);
    await c.context.close();
  }
});

test('합격 실적 센터(?center=songdo): 그 센터가 보일 센터에 든 줄만 · 범위 메뉴 · 줄 없는 센터는 준비 중 · 모르는 센터는 전체', async () => {
  for (const width of [360, 1440]) {
    const { page, errors, context } = await open('/results/?center=songdo', width);
    assert.equal(await page.locator('[data-scope-link="songdo"]').getAttribute('aria-current'), 'page');
    assert.equal(await page.locator('[data-scope-link="all"]').getAttribute('aria-current'), null);
    // 조회를 기다리지 않고 페이지 안 자료로 바로 그린다
    // 쪽 머리 작은 윗글 · 소개 한 줄도 고른 센터로(총괄 12)
    assert.equal(await page.locator('main .page-head .kicker').textContent(), '송도센터 · 역대 누적');
    assert.equal(await page.locator('[data-res-intro]').textContent(), '송도센터 재원생의 합격 실적입니다. 센터를 고르면 센터별 실적을 볼 수 있습니다.');
    // 송도: 영재 1 · 2 · 3 · 4(김포+송도) · 6, 과학 7 · 8 · 10(배곧+송도+김포), 자사고 없음(구분 빠짐)
    assert.deepEqual(await totals(page), ['영재학교=5명', '과학고=3명', '영재교육원=3명', '경시대회=2건']);
    assert.deepEqual(await page.locator('.res-jump a').allTextContents(), ['영재학교', '과학고', '영재교육원', '경시대회']);
    assert.deepEqual((await schools(page, 'gifted_school')).map((x) => x.t), ['[가짜] 가람영재학교 4명', '[가짜] 나루과학영재학교 1명'], '김포만의 줄(5)이 송도에 보이면 안 됨');
    assert.equal(await page.locator('#res-title').textContent(), '송도센터 합격 실적');
    await refreshed(page);
    assert.deepEqual(await totals(page), ['영재학교=5명', '과학고=3명', '영재교육원=3명', '경시대회=2건']);
    assert.equal(await page.evaluate(() => document.documentElement.hasAttribute('data-res-wait')), false);
    await page.evaluate(() => window.scrollTo(0, 0));
    await axe(page, `합격 실적 송도 ${width}`);
    await page.screenshot({ path: path.join(SHOTS, `results-songdo-${width}.png`), fullPage: true });
    assert.deepEqual(errors, []);
    await context.close();
  }

  // 줄이 없는 센터(산본): "준비 중입니다"
  const a = await open('/results/?center=sanbon');
  assert.equal(await a.page.locator('[data-res-empty]').textContent(), '준비 중입니다');
  assert.equal(await a.page.locator('.res-band').count(), 0);
  await a.page.screenshot({ path: path.join(SHOTS, 'results-sanbon-390.png'), fullPage: true });
  await a.context.close();

  // 모르는 센터 값은 전체로 본다(주입 문자열이 화면 · 조회에 그대로 들어가지 않음)
  const b = await open(`/results/?center=${encodeURIComponent('<b>x</b>')}`);
  await refreshed(b.page);
  assert.equal(await b.page.locator('main .page-head .kicker').textContent(), '다섯 개 센터 · 역대 누적');
  assert.equal(await b.page.locator('[data-scope-link="all"]').getAttribute('aria-current'), 'page');
  assert.ok(!b.log.some((u) => u.includes('<b>')));
  await b.context.close();
});

test('통합 메인 합격 실적: 다섯 구분(0 인 구분 빼고, 통합 역대 누적 · 한 줄 한 번) · 전체 보기 링크 · 다시 읽어 바뀐 칸만 다시 그림', async () => {
  const html = await (await fetch(`${BASE}/`)).text();
  for (const name of REAL_NAMES) assert.ok(!html.includes(name), `실명 "${name}" 이 통합 메인 HTML 에 있음`);
  // 보이는 이름(휴대폰 짧은 이름 · 1024px 이상 긴 이름)=숫자단위
  const cells = (page) => page.locator('#results .board__stat').evaluateAll((els) => els.map((el) => `${el.querySelector('dt')?.innerText}=${el.querySelector('.board__fig')?.innerText?.replace(/\s+/g, '')}`));
  const ALL5 = { 360: ['영재학교=6명', '과학고=4명', '자사·외·국제고=2명', '영재교육원=3명', '경시대회=2건'], 1440: ['영재학교=6명', '과학고=4명', '자사고·외고·국제고=2명', '영재교육원=3명', '경시대회=2건'] };
  for (const width of [360, 1440]) {
    const { page, errors, context, log } = await open('/', width);
    await refreshed(page, 'result_entry_totals');
    assert.deepEqual(await cells(page), ALL5[width]);
    assert.equal(await page.locator('#results [data-empty]').isHidden(), true);
    assert.equal(await page.locator('#results .board__head .kicker').textContent(), '다섯 개 센터 · 역대 누적');
    assert.equal(await page.locator('#results a.board__more').getAttribute('href'), '/results/');
    assert.ok(log.some((u) => u.includes('/result_entry_totals?') && u.includes('scope=eq.all')), '통합 범위 합계만 읽어야 함');
    await page.locator('#results').screenshot({ path: path.join(SHOTS, `hub-results-${width}.png`) });
    assert.deepEqual(errors, []);
    await context.close();
  }
  // 빌드 뒤 줄이 바뀌면 숫자를 고친다
  const changed = { ...DATA, result_entries: FAKE_RESULT_ENTRIES.filter((e) => e.category !== 'science_hs') };
  const a = await open('/', 390, { data: changed });
  await refreshed(a.page, 'result_entry_totals');
  // 0 이 된 구분(과학고)은 칸이 빠진다
  await a.page.waitForFunction(() => document.querySelectorAll('#results .board__stat').length === 4);
  assert.deepEqual(await cells(a.page), ['영재학교=6명', '자사·외·국제고=2명', '영재교육원=3명', '경시대회=2건']);
  await a.context.close();
  // 다시 읽은 결과 모든 구분이 0 이면 "준비 중입니다"
  const none = { ...DATA, result_entries: [] };
  const b = await open('/', 390, { data: none });
  await refreshed(b.page, 'result_entry_totals');
  await b.page.locator('#results [data-empty]:not([hidden])').waitFor();
  assert.equal(await b.page.locator('#results [data-empty]').textContent(), '준비 중입니다');
  assert.equal(await b.page.locator('#results [data-stats]').isHidden(), true);
  await b.context.close();
  // 표가 없으면(읽기 실패) 빌드 때 숫자 유지
  const c = await open('/', 390, { data: withoutResultTables(DATA) });
  await refreshed(c.page, 'result_entry_totals');
  assert.deepEqual(await cells(c.page), ALL5[360]);
  await c.context.close();
});

test('설명회 목록: 빌드 때 목록을 먼저 그림(스켈레톤 → 짧은 안내로 아래 줄이 밀리지 않게, 채점 N11)', async () => {
  const html = await (await fetch(`${BASE}/events/`)).text();
  assert.ok(!html.includes('설명회 일정을 불러오는 중'), '/events/ 는 스켈레톤 대신 빌드 때 목록 · 안내 문구');
  assert.ok(/class="events__list"|class="events__empty"/.test(html));
});

test('통합 메인 설명회 칸: 응답이 늦게 와도 자리 상자가 카드 수 · 크기만큼이라 화면이 밀리지 않는다(CLS 0.02 미만 — 전에는 252px 상자 하나 → 카드 3장, 360 0.227 · 1280 0.044, PR #241 채점 참고 2)', async () => {
  // 조회 답은 빌드 때와 같은 자료(보일 일정 3건 이상 → 자리 상자 3장). 자리 상자는 일정마다 그 카드와 같은 높이다
  for (const width of [360, 412, 768, 1280]) {
    let release;
    const holdEvents = new Promise((r) => (release = r));
    const { page, errors, context } = await open('/', width, { holdEvents, data: FAKE_TABLES });
    await page.waitForLoadState('load');
    await page.evaluate(() => document.getElementById('events').scrollIntoView({ block: 'start' }));
    await page.waitForTimeout(800);
    const skel = await page.locator('#events .events__skel').evaluateAll((lis) => lis.map((li) => Math.round(li.getBoundingClientRect().height)));
    assert.equal(skel.length, 3, `${width}: 자리 상자가 카드 수(3)만큼이 아님 (${skel.join(', ')})`);
    // 구역이 화면 안에 있는 채로 응답을 풀고, 그 뒤의 밀림만 더한다(입력 없는 밀림 — Lighthouse CLS 와 같은 셈)
    await page.evaluate(() => {
      window.__cls = 0;
      new PerformanceObserver((list) => {
        for (const e of list.getEntries()) if (!e.hadRecentInput) window.__cls += e.value;
      }).observe({ type: 'layout-shift' });
    });
    release();
    await page.locator('[data-event-list][data-loaded="1"] .events__card').first().waitFor({ timeout: 30_000 });
    await page.waitForTimeout(1000);
    const r = await page.evaluate(() => ({ cls: window.__cls, cards: document.querySelectorAll('#events .events__card').length, skel: document.querySelectorAll('#events .events__skel').length }));
    assert.deepEqual([r.cards, r.skel], [3, 0], `${width}: 카드로 바뀌지 않음`);
    const cards = await page.locator('#events .events__card').evaluateAll((lis) => lis.map((li) => Math.round(li.getBoundingClientRect().height)));
    assert.deepEqual(skel, cards, `${width}: 자리 상자 높이 = 카드 높이`);
    assert.ok(r.cls < 0.02, `${width}: 설명회 칸이 늦게 채워질 때 밀림 CLS ${r.cls.toFixed(4)} (0.02 미만이어야)`);
    assert.deepEqual(errors, []);
    await context.close();
  }
});

test('통합 메인 설명회 칸: 조회가 늦거나(3초 넘게) 실패하면 안내는 한 번만 — 자리 상자 여러 개는 하나로 합치고 목록 높이 · 화면 위치는 그대로(PR #244 채점 참고 1)', async () => {
  const WAIT = '설명회·간담회·행사 일정을 불러오는 중입니다.';
  const FAIL = '일정을 불러오지 못했습니다. 잠시 뒤 다시 열어 주세요.';
  /** 자리 상자 수 · 보이는 글(화면 읽기 글 빼고) · 목록 높이 */
  const look = (page) =>
    page.evaluate(() => {
      const boxes = [...document.querySelectorAll('#events [data-skeleton]')];
      const texts = boxes.map((b) => {
        const c = b.cloneNode(true);
        c.querySelectorAll('.sr-only').forEach((x) => x.remove());
        return c.textContent.trim();
      });
      return { n: boxes.length, texts, h: Math.round(document.querySelector('#events [data-holder]').getBoundingClientRect().height) };
    });
  for (const width of [360, 1280]) {
    // 늦음: 응답을 풀지 않고 3초가 지나 기다림 글
    const { page, errors, context } = await open('/', width, { holdEvents: new Promise(() => undefined) });
    await page.waitForLoadState('load');
    await page.evaluate(() => document.getElementById('events').scrollIntoView({ block: 'start' }));
    await page.waitForTimeout(500);
    const before = await look(page);
    assert.equal(before.n, 3, `${width}: 빌드 때 일정 수만큼 자리 상자`);
    await page.evaluate(() => {
      window.__cls = 0;
      new PerformanceObserver((list) => {
        for (const e of list.getEntries()) if (!e.hadRecentInput) window.__cls += e.value;
      }).observe({ type: 'layout-shift' });
    });
    await page.waitForFunction((t) => document.querySelector('#events [data-skeleton]')?.textContent.includes(t), WAIT, { timeout: 8000 });
    await page.waitForTimeout(300);
    const after = await look(page);
    assert.deepEqual([after.n, after.texts], [1, [WAIT]], `${width}: 안내는 상자 하나에만 · 빈 회색 상자가 남지 않음`);
    assert.equal(after.h, before.h, `${width}: 상자를 합쳐도 목록 높이 그대로`);
    const cls = await page.evaluate(() => window.__cls);
    assert.ok(cls < 0.02, `${width}: 기다림 글로 바뀔 때 밀림 CLS ${cls.toFixed(4)}`);
    assert.deepEqual(errors, []);
    await context.close();

    // 실패(서버 오류): 못 읽음 글 하나, 높이는 카드 세 장 자리 그대로
    const f = await open('/', width, { fail: '500' });
    await f.page.waitForLoadState('load');
    await f.page.evaluate(() => document.getElementById('events').scrollIntoView({ block: 'start' }));
    await f.page.waitForFunction((t) => document.querySelector('#events [data-skeleton]')?.textContent.includes(t), FAIL, { timeout: 20_000 });
    const failed = await look(f.page);
    assert.deepEqual([failed.n, failed.texts], [1, [FAIL]], `${width}: 실패 안내는 상자 하나에만`);
    assert.equal(failed.h, before.h, `${width}: 실패해도 목록 높이 그대로`);
    await f.context.close();
  }
});

test('일정 카드 높이: 한 칸(360)이면 제 내용만큼, 두 칸(1280)이면 같은 줄끼리만 같다 — /events/ 전체 · 센터별 · 다른 센터 일정 · 통합 메인(테스트 사이트 점검 2026-12-25: 360 에서 내용 아래가 80px 쯤 비었다)', async () => {
  const [hub, songdo, past] = [EVENT_A, EVENT_B, EVENT_PAST].map((id) => EVENTS.find((e) => e.id === id));
  const long = { ...hub, target_grades: ['초1', '초2', '초3', '초5', '초6', '중1'], target: '학부모 및 학생', enrolled_only: true };
  const mixed = { ...DATA, events: [songdo, long, past, { ...songdo, id: EVENT_OLD, title: '[가짜] 송도 간담회', event_at: at(4) }] };
  const onlySongdo = { ...DATA, events: mixed.events.filter((e) => e.center_id === 'songdo').concat({ ...long, id: EVENT_HIDDEN, center_id: 'songdo' }) };
  for (const [path_, data, n] of [['/events/', mixed, 4], ['/events/?only=cheongna', mixed, 2], ['/events/?only=gimpo', onlySongdo, 3], ['/', mixed, 3]]) {
    for (const width of [360, 1280]) {
      const { page, context } = await open(path_, width, { data });
      if (path_ === '/') await page.evaluate(() => document.getElementById('events').scrollIntoView({ block: 'start' }));
      await page.locator('[data-event-list][data-loaded="1"] .events__card').first().waitFor({ timeout: 10_000 });
      // 카드마다: 줄(top) · 높이 · 글(또는 사진) 끝과 아래 칸 사이 빈 자리
      const cards = await page.locator('.events__card').evaluateAll((lis) =>
        lis.map((li) => {
          const r = li.getBoundingClientRect();
          const end = Math.max(li.querySelector('.events__text').lastElementChild.getBoundingClientRect().bottom, li.querySelector('.events__thumb').getBoundingClientRect().bottom);
          return { top: Math.round(r.top), h: Math.round(r.height), blank: Math.round(li.querySelector('.events__foot').getBoundingClientRect().top - end) };
        }),
      );
      const label = `${path_} ${width} ${JSON.stringify(cards)}`;
      assert.equal(cards.length, n, label);
      const rows = Object.values(Object.groupBy(cards, (c) => c.top));
      assert.equal(rows.length, width === 360 ? n : Math.ceil(n / 2), label);
      for (const row of rows) {
        assert.equal(new Set(row.map((c) => c.h)).size, 1, `같은 줄 카드 높이가 다름 ${label}`);
        assert.ok(Math.min(...row.map((c) => c.blank)) <= 18, `줄에서 가장 긴 카드도 아래가 비었음(안쪽 여백 16px 만 있어야) ${label}`);
      }
      if (path_ !== '/') await page.screenshot({ path: path.join(SHOTS, `events-height-${path_.split('=')[1] ?? 'all'}-${width}.png`), fullPage: true });
      await context.close();
    }
  }
});

test('설명회·간담회·행사 일정 목록: 다가오는 일정 가까운 순 → 끝난 지 30일 안 일정 [완료] · 주체 표시 · 작은 사진 · 상세 링크 · 제목은 글자로 · 0건 안내', async () => {
  for (const width of [360, 1440]) {
    const { page, errors, context } = await open('/events/', width);
    assert.equal(await page.title(), '설명회·간담회·행사 일정 | WEIZMANN');
    assert.equal((await page.locator('h1').textContent()).trim(), '설명회·간담회·행사 일정');
    assert.equal(await page.locator('[data-event-detail]').isHidden(), true, '목록 주소에서는 상세가 숨어 있다');
    await page.locator('#events').scrollIntoViewIfNeeded();
    // 빌드 때 그린 목록(가짜 빌드 자료)을 브라우저 조회 결과로 바꾼 뒤(data-loaded)
    await page.locator('[data-event-list][data-loaded="1"] .events__list li').first().waitFor({ timeout: 10_000 });
    const names = await page.locator('.events__name').allTextContents();
    // 숨긴 일정 · 30일 넘게 지난 일정은 빠지고, 가까운 순(송도 3일 뒤 → 통합 10일 뒤) 뒤에 5일 전 끝난 청라 일정(Item 152)
    assert.deepEqual(names, ['<img src=x onerror="window.__xss=1">[가짜] 송도 설명회', '[가짜] 통합 설명회', '[가짜] 지난 청라 설명회']);
    const metas = await page.locator('.events__meta').allTextContents();
    // 사이트 날짜 표기 하나(NOTATION): 요일 붙여 씀 · 24시간 "14:00" · 끝 시각이 있으면 "–15:30"(줄표 앞뒤 묶음) · 올해가 아니면 연도
    assert.match(metas[0], /^송도센터 · (\d{4}년\s)?\d{1,2}월\s\d{1,2}일\u2060\([월화수목금토일]\) \d{2}:\d{2}(\u2060–\u2060\d{2}:\d{2})?$/);
    assert.match(metas[1], /^통합 · /);
    assert.match(metas[2], /^청라센터 · /);
    // 오른쪽: 신청 받는 중 = [참석 예약], 끝난 일정 = 회색 [완료](링크 아님)
    const right = await page.locator('.events__card').evaluateAll((lis) =>
      lis.map((li) => {
        const btn = li.querySelector('.events__reserve');
        const done = li.querySelector('.events__done');
        return { reserve: !btn.hidden && btn.getClientRects().length > 0, done: done.hidden ? null : done.textContent.trim(), doneTag: done.tagName };
      }),
    );
    assert.deepEqual(right, [
      { reserve: true, done: null, doneTag: 'SPAN' },
      { reserve: true, done: null, doneTag: 'SPAN' },
      { reserve: false, done: '완료', doneTag: 'SPAN' },
    ]);
    // 카드 왼쪽 작은 사진: 공지 기본 사진(간담회 · 설명회 = briefing, 같은 종류끼리 a · b 번갈아), 정사각 · 360 은 72px · 1440 은 112px
    const thumbs = await page.locator('.events__thumb img').evaluateAll((imgs) => imgs.map((i) => ({ src: i.getAttribute('src'), w: Math.round(i.getBoundingClientRect().width), h: Math.round(i.getBoundingClientRect().height) })));
    const side = width < 1024 ? 72 : 112;
    assert.deepEqual(thumbs.map((t) => t.src), ['/img/notice-briefing-a-480.webp', '/img/notice-briefing-b-480.webp', '/img/notice-briefing-a-480.webp']);
    for (const t of thumbs) assert.deepEqual([t.w, t.h], [side, side], `${width}: 작은 사진 크기`);
    // 장소가 비면 그 줄을 뺀다(지어내지 않음)
    assert.deepEqual(
      await page.locator('.events__list li').evaluateAll((lis) => lis.map((li) => li.querySelector('.events__place')?.textContent ?? '(없음)')),
      ['(없음)', '[가짜] 통합 강당', '[가짜] 청라 교실'],
    );
    // 빌드 때 상세 페이지가 없는 설명회는 목록 페이지의 상세 보기 주소
    assert.deepEqual(await page.locator('.events__item').evaluateAll((as) => as.map((a) => a.getAttribute('href'))), [`/events/?id=${EVENT_B}`, `/events/?id=${EVENT_A}`, `/events/?id=${EVENT_PAST}`]);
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
  assert.equal((await page.locator('.events__empty').textContent()).trim(), '예정된 일정이 없습니다. 일정이 정해지면 이 페이지에 안내합니다.');
  assert.deepEqual(errors, []);
  await context.close();
});

/** 일정 상자의 이름 줄(일시 · 장소 · 대상) 값 */
const fact = (page, label) => page.locator('#event .post-ev__facts > div', { has: page.locator('dt', { hasText: label }) }).locator('dd');

test('아직 빌드되지 않은 일정 주소(/events/{일정}/): 안내 글이 없어도 그 일정이 보인다("삭제되었거나"가 아님) — PR 404 채점', async () => {
  for (const width of [360, 1280]) {
    const { page, errors, context } = await open(`/events/${EVENT_A}/`, width);
    await page.locator('[data-found]:not([hidden]), [data-missing]:not([hidden]), [data-f="missing"]:not([hidden])').first().waitFor({ timeout: 10_000 }).catch(() => {});
    assert.equal(await page.locator('[data-found]:not([hidden]) #event-title, #event-title').first().textContent().catch(() => ''), '[가짜] 통합 설명회', `${width}: ${page.url()}`);
    assert.equal(new URL(page.url()).pathname + new URL(page.url()).search, `/events/?id=${EVENT_A}`);
    assert.deepEqual(errors, []);
    await context.close();
  }
});

test('설명회 상세 보기(?id=): 내용·참석 예약 링크 · 빈 칸은 줄 빼기 · 지난 설명회는 예약 숨김 · 없는 id 는 안내', async () => {
  for (const width of [360, 1440]) {
    const { page, errors, context } = await open(`/events/?id=${EVENT_A}`, width);
    await page.locator('[data-found]:not([hidden])').waitFor({ timeout: 10_000 });
    assert.equal(await page.locator('[data-event-list]').isHidden(), true, '상세 주소에서는 목록이 숨는다');
    assert.equal(await page.locator('#event-title').textContent(), '[가짜] 통합 설명회');
    assert.equal(await page.locator('[data-f="owner"]').textContent(), '통합');
    // 일정 정보는 글 안 일정 상자와 같은 부품(post-event.ts eventBoxNode, 화면 통일 가2)
    assert.match(await page.locator('#event .post-ev__when').textContent(), /^(\d{4}년\s)?\d{1,2}월\s\d{1,2}일\u2060\([월화수목금토일]\) \d{2}:\d{2}$/);
    assert.equal(await fact(page, '장소').textContent(), '[가짜] 통합 강당');
    // 정원은 방문자에게 보이지 않는다(원장님 결정 2026-12-07) — 가짜 응답에 capacity 30 이 있어도 화면에 없다
    assert.equal(await page.locator('[data-row="capacity"], [data-f="capacity"]').count(), 0);
    // 일시 줄은 지금 시각 기준이라 '13:30' 처럼 30 이 들어갈 수 있어 빼고 본다
    const dateText = await page.locator('#event .post-ev__when').textContent();
    assert.ok(!(await page.locator('#event').textContent()).replace(dateText, '').includes('30'), '정원 숫자가 화면에 없음');
    assert.equal(await page.locator('[data-f="body"]').textContent(), '[가짜] 설명회 안내 본문');
    assert.equal(await page.locator('#event .post-ev__state').textContent(), '신청 받는 중');
    assert.equal(await page.locator('#event .post-ev__kind').textContent(), '설명회');
    assert.equal((await page.locator('#event .post-ev__btn').textContent()).trim(), '참석 예약');
    assert.equal(await page.locator('#event .post-ev__btn').getAttribute('href'), `/reserve/?type=event&event=${EVENT_A}`);
    assert.equal(await page.title(), '[가짜] 통합 설명회 | 설명회·간담회·행사 일정 | WEIZMANN');
    await axe(page, `설명회 상세 ${width}`);
    await page.screenshot({ path: path.join(SHOTS, `events-detail-${width}.png`), fullPage: true });
    assert.deepEqual(errors, []);
    await context.close();
  }

  // 센터 설명회: 장소·정원·내용이 비면 그 줄을 뺀다, 예약 링크에 센터
  const b = await open(`/events/?id=${EVENT_B}`);
  await b.page.locator('[data-found]:not([hidden])').waitFor({ timeout: 10_000 });
  assert.equal(await b.page.locator('[data-f="owner"]').textContent(), '송도센터');
  assert.equal(await fact(b.page, '장소').count(), 0);
  assert.equal(await fact(b.page, '대상').count(), 0);
  assert.equal(await b.page.locator('[data-f="body"]').isHidden(), true);
  assert.equal(await b.page.locator('#event .post-ev__btn').getAttribute('href'), `/reserve/?type=event&event=${EVENT_B}&center=songdo`);
  assert.equal(await b.page.locator('#event img[src="x"]').count(), 0);
  await b.context.close();

  // 지난 설명회: 안내 문구, 예약 버튼 숨김
  const c = await open(`/events/?id=${EVENT_PAST}`);
  await c.page.locator('[data-found]:not([hidden])').waitFor({ timeout: 10_000 });
  assert.equal(await c.page.locator('#event .post-ev__state').textContent(), '끝난 행사입니다');
  assert.equal(await c.page.locator('#event .post-ev__btn').count(), 0);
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
    assert.equal(await page.locator('[data-missing-text]').textContent(), '잠시 후 다시 시도해 주세요.', fail);
    assert.equal(await page.locator('[data-missing] [data-f="title"]').textContent(), '일정을 불러오지 못했습니다', fail);
    assert.equal(await page.locator('[data-found]').isHidden(), true, fail);
    assert.equal(await page.locator('[data-loading]').isHidden(), true, fail);
    assert.deepEqual(errors, [], fail);
    if (fail === 'abort') await page.screenshot({ path: path.join(SHOTS, 'events-detail-error-360.png'), fullPage: true });
    await context.close();
  }
  // 없는 id 는 그대로 "찾을 수 없습니다"
  const d = await open('/events/?id=00000000-0000-0000-0000-000000000000', 360);
  await d.page.locator('[data-missing]:not([hidden])').waitFor({ timeout: 10_000 });
  assert.equal(await d.page.locator('[data-missing-text]').textContent(), '삭제되었거나 공개가 끝난 일정일 수 있습니다.');
  assert.equal(await d.page.locator('[data-missing] [data-f="title"]').textContent(), '일정을 찾을 수 없습니다');
  await d.context.close();
});

/** 한 칸만 axe(첫 화면 뒤 칸은 그리기 미룸이라 배경색을 못 찾는다 — 넘김 화면만 본다) */
async function axeIn(page, section, label) {
  const result = await new AxeBuilder({ page }).include(section).analyze();
  assert.deepEqual(result.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).slice(0, 3).join(', ')}`), [], `${label}: axe 위반`);
}

/** 넘김 장면 글: 종류 → 라벨 · 제목 · 설명 · 숫자 · 단추 주소 */
const heroSlides = (page, section) =>
  page.locator(`${section} [data-hc-slide]`).evaluateAll((els) =>
    els.map((el) => ({
      kind: el.dataset.hcKind,
      label: el.querySelector('.hs__label')?.textContent?.trim() ?? null,
      title: [...(el.querySelector('h1, h2')?.childNodes ?? [])].map((c) => (c.nodeName === 'BR' ? ' ' : c.textContent)).join('').replace(/\s+/g, ' ').trim(),
      desc: el.querySelector('.hs__desc')?.textContent?.trim() ?? null,
      stats: [...el.querySelectorAll('.hs__stat')].map((c) => `${c.querySelector('dt')?.textContent}=${c.querySelector('.sr-only')?.textContent}`),
      links: [...el.querySelectorAll('.hs__actions a')].map((a) => `${a.textContent.replace(/\s+/g, ' ').trim()} ${a.getAttribute('href')}`),
      lazy: [...el.querySelectorAll('img')].map((i) => i.getAttribute('loading')),
    })),
  );

test('맨 위 넘김 화면(통합 메인): 소개 → 합격 실적(영재학교 · 과학고) → 진단 예약 → 설명회, 6초 넘김 · 이전/멈춤/다음 · 키보드 · 밀기 · 멈춤 조건 · axe', async () => {
  const html = await (await fetch(`${BASE}/`)).text();
  // 첫 장면 사진만 미리 받고, 2번째 장면부터 사진은 늦게 받는다
  assert.equal((html.match(/rel="preload" as="image"/g) ?? []).length, 2, '이미지 preload 2개(첫 장면 수학 카드 휴대폰판 · PC판)');
  for (const width of [360, 1280]) {
    const { page, errors, context } = await open('/', width, { clock: true });
    await page.waitForLoadState('load');
    const slides = await heroSlides(page, '#brand');
    assert.deepEqual(slides.slice(1), [
      { kind: 'results', label: '다섯 개 센터 · 역대 누적', title: '합격 실적', desc: null, stats: ['영재학교=6명', '과학고=4명'], links: ['실적 전체 보기 → /results/'], lazy: ['lazy'] },
      {
        kind: 'reserve',
        label: '회원가입 없이 예약',
        title: '진단 테스트 · 상담 예약',
        desc: '회원가입 없이 예약하실 수 있습니다. 센터에서 확인한 뒤 연락드려 일정을 확정합니다.',
        stats: [],
        links: ['진단 테스트 예약 #reserve'],
        lazy: ['lazy'],
      },
      // 설명회 · 간담회 중 신청 받는 것 먼저 · 가까운 순(Item 157) — 송도 간담회(5월)가 통합 설명회(7월)보다 먼저, 라벨에 어느 센터 일정인지
      {
        kind: 'event',
        label: '송도센터 · 간담회',
        title: '[가짜] 중등 학부모 간담회 안내',
        desc: '2099년 5월\u00a015일\u2060(금) 10:30\u2060–\u206012:00',
        stats: [],
        // 센터 장면과 같은 모양 · 차례로 [일정 전체 보기](방문자 점검 2026-12-19 다2)
        links: [`참석 예약 /reserve/?type=event&event=${EV_OPEN}&center=songdo`, '일정 전체 보기 /events/'],
        lazy: ['lazy'],
      },
    ]);
    // 첫 장면 제목은 첫 화면 움직임이 줄마다 나눠 감싼다(motion.ts) — 빈칸 빼고 비교
    assert.equal(slides[0].title.replace(/\s/g, ''), '수학과과학,스스로묻고답을찾습니다');
    // 첫 화면 움직임(motion.ts, 3초 안)이 끝난 뒤 대비를 잰다
    await settleMotion(page);
    await axeIn(page, '#brand', `넘김 1번째 장면 ${width}`);
    await checkCarousel(page, '#brand', ['intro', 'results', 'reserve', 'event'], { touch: width < 1024 });
    // 장면마다 axe(전환 0.6초가 끝난 뒤 대비를 잰다)
    for (let i = 2; i <= 4; i += 1) {
      await page.locator('#brand [data-hc-next]').click();
      await page.waitForTimeout(800);
      await axeIn(page, '#brand', `넘김 ${i}번째 장면 ${width}`);
    }
    assert.deepEqual(errors, []);
    await context.close();
  }
});

test('맨 위 넘김 화면(통합 메인): 조작 칩 — 6개 크기에서 단추 3개 · "1 / N" 화면 안 · 하단 바와 겹침 0px · 끝까지 내려도 다음 구역으로 안 넘어감 · 장면 2~4 빈 띠(휴대폰 1/5 이하 · 768 이상 위아래 고르게) · 사진 확대 1배 이하 · 보이는 넓이 60% 이상', async () => {
  // 휴대폰 · 태블릿(하단 바 있음) 한 창에서 크기만 바꾸고, PC 는 따로 연다
  for (const [width, sizes] of [
    [360, CHIP_VIEWPORTS.filter(([w]) => w < 1024)],
    [1280, CHIP_VIEWPORTS.filter(([w]) => w >= 1024)],
  ]) {
    const { page, errors, context } = await open('/', width, { clock: true });
    await page.waitForLoadState('load');
    const got = await checkChip(page, '#brand', sizes);
    assert.equal(got.length, sizes.length);
    for (const [w, h] of sizes) {
      await page.setViewportSize({ width: w, height: h });
      await page.evaluate(() => window.scrollTo(0, 0));
      // 장면 2~4(실적 · 예약 · 설명회) 휴대폰: 사진이 남은 높이를 채워 빈 띠가 넘김 화면 높이의 1/5 이하
      if (w < 768) {
        const { track, bands } = await slideBands(page, '#brand');
        for (const [i, b] of bands.slice(1).entries()) assert.ok(b <= track / 5, `${w}×${h} 장면 ${i + 2}: 빈 띠 ${b}px > ${track}/5`);
      }
      // 사진: 원본 픽셀보다 크게 확대하지 않고(배율 ≤ 1, 기기 배율 1) 원본 넓이의 60% 이상 보임. 768 이상은 글 · 4:3 사진이 세로 가운데라 위아래 빈 곳이 같다
      for (const [i, f] of (await photoFit(page, '#brand')).entries()) {
        const tag = `${w}×${h} 장면 ${i + 2} ${JSON.stringify(f)}`;
        assert.ok(f.scale <= 1, `${tag}: 사진이 원본 픽셀보다 크게 확대됨`);
        assert.ok(f.visible >= 0.6, `${tag}: 사진이 60% 넘게 잘림`);
        if (w >= 768) assert.ok(Math.abs(f.top - f.bottom) <= 1, `${tag}: 위아래 빈 곳이 한쪽으로 몰림`);
      }
    }
    assert.deepEqual(errors, []);
    await context.close();
  }
});

test('통합 메인 첫 화면(360): 뜨는 동안 [진단 테스트 예약] · 머리 [예약하기] 단추가 흐리게 보이지 않음(단추 줄은 올라오기만, 머리 단추는 머리 페이드에서 뺌 — 다듬기 9차 5)', async () => {
  const r = await checkButtonsSolid(browser, `${BASE}/`);
  assert.equal(r.faded, 0, `흐린 프레임 ${r.faded} / ${r.frames}`);
});

test('첫 페인트 앞의 배치(휴대폰 처음 열기): 숨은 장면 · 첫 화면 밖 칸은 첫 페인트 뒤에 배치하고 스스로 풀린다 · 풀 때 밀림 없음 · #주소 · 새로 고침 · 768 이상은 미루지 않음(docs/09)', async () => {
  // 첫 프레임의 배치 직후 · 페인트 직전(ResizeObserver)에 무엇이 배치됐는지 적는다
  const watch = () => {
    window.__cls = 0;
    new PerformanceObserver((l) => l.getEntries().forEach((e) => !e.hadRecentInput && (window.__cls += e.value))).observe({ type: 'layout-shift', buffered: true });
    const laid = (sel) => [...document.querySelectorAll(sel)].map((e) => e.checkVisibility({ contentVisibilityAuto: true }) && e.getBoundingClientRect().height > 0);
    const mo = new MutationObserver(() => {
      if (!document.querySelector('.site-footer')) return;
      mo.disconnect();
      new ResizeObserver((_, ro) => {
        ro.disconnect();
        window.__first = { slides: laid('[data-hc-slide][inert] > *'), below: laid('#results h2, #centers h2, #stories h2'), hero: laid('[data-hc-slide]:not([inert]) h1'), far: getComputedStyle(document.querySelector('#reserve')).contentVisibility };
      }).observe(document.body);
    });
    mo.observe(document, { childList: true, subtree: true });
  };
  const visit = async (pathname, width, reload = false) => {
    const context = await browser.newContext({ viewport: { width, height: 740 }, isMobile: width < 768, hasTouch: width < 768, locale: 'ko-KR' });
    await context.route('**/rest/v1/**', (route) => route.abort());
    // 느린 통신처럼 스타일시트가 문서보다 늦게 오게 한다 — 빠른 서버에서는 문서가 다 오기 전에 첫 프레임이 그려져 잴 것이 없다(GitHub 1번)
    await context.route('**/_astro/c/*.css', async (route) => {
      await new Promise((r) => setTimeout(r, 500));
      await route.continue();
    });
    const page = await context.newPage();
    await page.addInitScript(watch);
    await page.goto(BASE + pathname);
    if (reload) await page.reload();
    await page.waitForFunction(() => window.__first && performance.getEntriesByName('first-contentful-paint').length);
    const first = await page.evaluate(() => window.__first);
    await page.waitForFunction(() => !document.documentElement.hasAttribute('data-first-paint'), null, { timeout: 8000 });
    await page.waitForTimeout(300);
    const after = await page.evaluate(() => ({ cls: window.__cls, slide: document.querySelector('[data-hc-slide][inert] > *').getBoundingClientRect().height }));
    await context.close();
    return { first, after };
  };
  for (const pathname of ['/', '/songdo/']) {
    const { first, after } = await visit(pathname, 360);
    assert.deepEqual(first.hero, [true], pathname + ' 첫 장면은 첫 프레임에 배치');
    assert.ok(first.slides.length > 0 && first.slides.every((v) => !v), pathname + ' 숨은 장면은 첫 페인트 앞에 배치하지 않음: ' + first.slides);
    assert.ok(first.below.length > 0 && first.below.every((v) => !v), pathname + ' 첫 화면 밖 칸은 첫 페인트 앞에 배치하지 않음: ' + first.below);
    assert.equal(first.far, 'auto', pathname + ' 먼 칸(예약)은 미루지 않음 — 미루면 크롬이 화면이 그대로여도 밀림 0.99 를 적는 회차가 있다(FirstPaint.astro)');
    assert.ok(after.slide > 0, pathname + ' 풀린 뒤 숨은 장면이 배치됨');
    assert.ok(after.cls < 0.001, pathname + ' 풀 때 밀림 ' + after.cls);
  }
  for (const [label, args] of [['#주소', ['/#centers', 360]], ['새로 고침', ['/', 360, true]], ['768', ['/', 768]]]) {
    const { first } = await visit(...args);
    assert.ok(first.slides.some(Boolean), label + ': 미루지 않음');
  }
});

test('첫 페인트 뒤의 배치는 0.6초 지나 한 칸씩: 첫 화면이 뜬 직후의 누름이 미룬 배치를 기다리지 않는다 · 누르면 쉬고 · 굴리면 다음 칸을 바로 · 링크를 누르면 모두 푼다(PR 408 채점 권고 1 · 360)', async () => {
  const visit = async (act, height = 740) => {
    const context = await browser.newContext({ viewport: { width: 360, height }, isMobile: true, hasTouch: true, locale: 'ko-KR' });
    await context.route('**/rest/v1/**', (route) => route.abort());
    const page = await context.newPage();
    await page.addInitScript(() => {
      window.__laid = [];
      const seen = new Set();
      // 프레임마다 새로 배치된 미룬 칸(다음 두 칸 · 숨은 장면)
      const look = () => {
        const all = [...document.querySelectorAll('#results h2, #centers h2, [data-hc-slide][inert] :is(h1, h2)')];
        const now = all.filter((e) => !seen.has(e) && e.checkVisibility({ contentVisibilityAuto: false }) && e.getBoundingClientRect().height > 0);
        now.forEach((e) => seen.add(e));
        if (now.length && document.readyState !== 'loading') window.__laid.push({ at: performance.now(), n: new Set(now.map((e) => e.closest('section[id], [data-hc-slide]'))).size, y: scrollY });
        requestAnimationFrame(look);
      };
      requestAnimationFrame(look);
    });
    await page.goto(BASE + '/');
    await page.waitForFunction(() => performance.getEntriesByName('first-contentful-paint').length);
    const during = await act?.(page);
    await page.waitForFunction(() => !document.documentElement.hasAttribute('data-first-paint'), null, { timeout: 8000 });
    const got = await page.evaluate(() => ({ fcp: performance.getEntriesByName('first-contentful-paint')[0].startTime, laid: window.__laid }));
    await context.close();
    return { ...got, during };
  };
  const left = await visit();
  const after = left.laid.filter((x) => x.at > left.fcp + 50);
  assert.ok(after.length >= 3, '한 칸씩 나누어 풀림: ' + JSON.stringify(left));
  assert.ok(after.every((x) => x.n === 1), '한 프레임에 한 칸: ' + JSON.stringify(left));
  assert.ok(after[0].at - left.fcp >= 600, '첫 0.6초에는 풀지 않음: ' + JSON.stringify(left));

  // 화면이 길어 다음 칸(합격 실적)의 윗부분이 첫 화면에 걸치면 그 칸만 바로 — 빈 자리가 보이지 않게
  const tall = await visit(undefined, 900);
  const soon = (v) => v.laid.filter((x) => x.at < v.fcp + 500).reduce((n, x) => n + x.n, 0);
  assert.deepEqual([soon(tall), soon(left)], [1, 0], '첫 화면에 걸친 칸은 바로: ' + JSON.stringify({ tall, left }));

  const held = (page) => page.evaluate(() => document.documentElement.hasAttribute('data-first-paint'));
  const isOpen = (page, sel) => page.locator(sel).evaluate((e) => getComputedStyle(e).contentVisibility !== 'hidden');
  const { during: tapped } = await visit(async (page) => {
    const before = await held(page);
    await page.locator('[data-menu-toggle]').tap();
    return { before, after: await held(page), open: await page.locator('[data-menu-toggle]').getAttribute('aria-expanded') };
  });
  assert.deepEqual(tapped, { before: true, after: true, open: 'true' }, '단추를 눌러도 미룬 칸을 한꺼번에 풀지 않음');
  const { during: rolled } = await visit(async (page) => {
    await page.evaluate(() => scrollTo(0, 200));
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    return [await isOpen(page, '#results'), await isOpen(page, '#centers')];
  });
  assert.deepEqual(rolled, [true, true], '굴리면 다음 두 칸을 바로 배치');
  const { during: linked } = await visit(async (page) => {
    await page.evaluate(() => [...document.querySelectorAll('a[href$="#reserve"]')].find((a) => a.checkVisibility()).click());
    return held(page);
  });
  assert.equal(linked, false, '링크를 누르면 모두 풀고 이동');
});

test('머리 단추: 쪽을 다 읽기 전(첫 화면 30ms 뒤)에 눌러도 열린다 — 센터 바꾸기 · 통합 메뉴 각 5번, 다 읽은 뒤에도 열린 채 · 다시 누르면 닫힘(360)', async () => {
  // 느린 회선 흉내: 첫 화면까지의 HTML 을 먼저 주고 나머지는 1.2초 뒤에 준다(쪽 안의 스크립트는 HTML 을 끝까지 읽은 뒤에 돈다)
  const slow = createServer(async (req, res) => {
    const name = new URL(req.url, BASE).pathname;
    const html = name.endsWith('/');
    const body = await readFile(path.join(ROOT, 'dist', name, html ? 'index.html' : '')).catch(() => null);
    const type = { '.css': 'text/css', '.js': 'text/javascript' }[path.extname(name)] ?? (html ? 'text/html; charset=utf-8' : 'application/octet-stream');
    res.writeHead(body ? 200 : 404, { 'content-type': type });
    if (!html || !body) return res.end(body ?? '');
    const cut = body.indexOf('</section>', body.indexOf('<main')) + 10;
    res.write(body.subarray(0, cut));
    setTimeout(() => res.end(body.subarray(cut)), 1200);
  });
  await new Promise((r) => slow.listen(0, '127.0.0.1', r));
  try {
    for (const [url, sel, box] of [['/songdo/', '[data-switch-toggle]', '[data-switch-list]'], ['/', '[data-menu-toggle]', '[data-menu]']]) {
      const opened = [];
      for (let i = 0; i < 5; i += 1) {
        const context = await browser.newContext({ viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true, locale: 'ko-KR' });
        await context.route('**/rest/v1/**', (route) => route.abort());
        const page = await context.newPage();
        await page.goto(`http://127.0.0.1:${slow.address().port}${url}`, { waitUntil: 'commit' });
        await page.waitForFunction(() => performance.getEntriesByName('first-contentful-paint').length);
        await page.waitForTimeout(30);
        await page.locator(sel).tap();
        const state = () => page.evaluate(([s, b]) => [document.readyState === 'loading' ? '읽는 중' : '읽은 뒤', !document.querySelector(b).hidden, document.querySelector(s).getAttribute('aria-expanded')].join(' '), [sel, box]);
        const before = await state();
        await page.waitForLoadState('load');
        await page.waitForTimeout(200);
        const after = await state();
        await page.locator(sel).tap();
        opened.push([before, after, await state()].join(' / '));
        await context.close();
      }
      assert.deepEqual(opened, Array(5).fill('읽는 중 true true / 읽은 뒤 true true / 읽은 뒤 false false'), url);
    }
  } finally {
    slow.closeAllConnections();
    slow.close();
  }
});

test('통합 공지 띠: 만든 뒤 첫 공지가 생기거나 마지막 공지를 내려도 보던 화면이 밀리지 않는다 — 띠 자리를 지나 내려간 뒤에 바꾸고, 올라가면 바뀐 띠가 있다(360 · 크롬 · 사파리)', async () => {
  // CI 의 이 묶음은 크롬만 설치한다 — 사파리 엔진은 깔려 있을 때만. 크롬에서도 브라우저의 자리 맞춤을 끄고 같은 코드로 맞춘다(off-screen.ts)
  const safari = await webkit.launch().catch(() => null);
  try {
    for (const engine of [browser, safari].filter(Boolean))
      for (const born of [true, false]) {
        const label = engine.browserType().name() + (born ? ' 첫 공지' : ' 마지막 공지 내림');
        const context = await engine.newContext({ viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true, locale: 'ko-KR' });
        // 공지 0건으로 만든 판: 띠가 감춰진 HTML
        if (born)
          await context.route(BASE + '/', async (route) => {
            const html = await (await fetch(BASE + '/')).text();
            const out = html.replace(/(<section id="notices"[^>]*?)>/, '$1 hidden>');
            assert.notEqual(out, html, '공지 띠를 감추지 못함');
            return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: out });
          });
        const data = born ? DATA : { ...DATA, posts: DATA.posts.filter((p) => p.type !== 'notice') };
        await context.route('**/rest/v1/**', (route) => {
          const req = route.request();
          const r = answer(req.url(), data, { method: req.method(), accept: req.headers().accept ?? '', prefer: req.headers().prefer ?? '' });
          return route.fulfill({ status: r.status, headers: { 'content-type': 'application/json', 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', ...r.headers }, body: r.json === undefined ? '' : JSON.stringify(r.json) });
        });
        const page = await context.newPage();
        const read = page.waitForResponse((r) => r.url().includes('/rest/v1/posts?') && r.url().includes('eq.notice') && r.request().method() === 'GET');
        await page.goto(BASE + '/');
        const top = (sel) => page.evaluate((s) => Math.round(document.querySelector(s).getBoundingClientRect().top), sel);
        const start = await top('#brand');
        await read;
        await page.waitForTimeout(500);
        assert.equal(await top('#brand'), start, label + ': 첫 화면이 밀림');
        if (!born) assert.equal(await page.locator('#notices [data-slot="title"]').isVisible(), false, label + ': 내린 공지 글자는 바로 감춤');
        // 지나 내려간 뒤: 바뀌고, 보던 칸은 제자리
        // 띠만 보게, 어림 높이로 둔 칸(그리기 미룸)은 먼저 제 높이로 그려 둔다
        await page.evaluate(() => document.querySelectorAll('#main > section, .site-footer').forEach((e) => (e.style.contentVisibility = 'visible')));
        await page.waitForTimeout(200);
        const [seen, kept] = await page.evaluate(() => {
          scrollTo({ top: 900, behavior: 'instant' });
          return [Math.round(document.querySelector('#centers').getBoundingClientRect().top), document.querySelector('#notices').hidden];
        });
        assert.equal(kept, born, label + ': 지나 내려가기 전에는 띠 자리 그대로');
        await page.waitForFunction((b) => document.querySelector('#notices').hidden !== b, born, { timeout: 5000 });
        await page.waitForTimeout(200);
        assert.ok(Math.abs((await top('#centers')) - seen) <= 1, label + ': 보던 칸이 밀림 ' + seen + ' → ' + (await top('#centers')));
        await page.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }));
        await page.waitForTimeout(200);
        assert.equal(await page.locator('#notices').isVisible(), born, label);
        if (born) assert.equal((await page.locator('#notices [data-slot="title"]').textContent()).trim(), '[가짜] 통합 공지', label);
        await context.close();
      }
  } finally {
    await safari?.close();
  }
});

test('맨 위 넘김 화면(통합 메인): 움직임 줄이기 — 저절로 넘기지 않고 단추로만 · 스크립트 꺼짐 — 첫 장면만 · 높이 같음 · 끝난 설명회 장면은 뺌', async () => {
  for (const width of [360, 768]) {
    const r = await open('/', width, { clock: true, ctx: { reducedMotion: 'reduce' } });
    await r.page.waitForLoadState('load');
    await checkReduced(r.page, '#brand', 4);
    const withJs = (await heroState(r.page, '#brand')).height;
    await r.context.close();
    const n = await open('/', width, { ctx: { javaScriptEnabled: false } });
    await checkNoScript(n.page, '#brand');
    assert.equal(Math.round(await n.page.locator('#brand [data-hc]').evaluate((el) => el.getBoundingClientRect().height)), withJs, `${width}: 스크립트 전후 높이 같음(CLS 0)`);
    await n.context.close();
  }
  // 빌드 뒤 설명회가 끝났으면(기기 시계가 끝 시각 뒤) 장면을 빼고 "1 / 3"
  const late = await browser.newContext({ viewport: { width: 390, height: 800 }, locale: 'ko-KR', timezoneId: 'Asia/Seoul' });
  await late.clock.install({ time: new Date('2099-07-11T00:00:00Z') });
  const p2 = await late.newPage();
  await p2.route('**/rest/v1/**', (route) => route.abort());
  await p2.goto(`${BASE}/`);
  await p2.waitForLoadState('load');
  const s = await heroState(p2, '#brand');
  assert.deepEqual(s.kinds, ['intro', 'results', 'reserve'], '끝난 설명회 장면은 뺌');
  assert.equal(s.counter, '1 / 3');
  await late.close();
});

test('실적·설명회 조회는 모두 GET(읽기)만 · events 조회는 정원(capacity) · 전체(*) 칸을 고르지 않는다', () => {
  assert.ok(requests.length > 0);
  const events = urls.filter((u) => /\/rest\/v1\/events\?/.test(u));
  assert.ok(events.length > 0);
  assert.deepEqual(events.filter((u) => /capacity|select=\*/.test(u)), [], '방문자 events 조회에 capacity 또는 * 가 있음');
  assert.ok(requests.every((m) => m === 'GET'), `GET 외 요청: ${[...new Set(requests)]}`);
});

test('일정 글자는 사이트 날짜 표기 하나(NOTATION, 24시간): 방문자 쪽 어디에도 일정 · 마감 글자에 "오전 · 오후"가 없다', async () => {
  // 빌드 결과(가짜 글 빌드)의 일정 자리: 카드 메타 · 상세 일시 · 상태(마감) · 글 일정 상자 · 넘김 화면 설명회 장면 · 카드 신청 상태
  const { readdir } = await import('node:fs/promises');
  const dist = path.join(ROOT, 'dist');
  const walk = async (dir) => {
    const out = [];
    for (const e of await readdir(dir, { withFileTypes: true })) {
      const full = path.join(dir, e.name);
      if (e.isDirectory() && e.name !== 'admin') out.push(...(await walk(full)));
      else if (e.name.endsWith('.html')) out.push(full);
    }
    return out;
  };
  const SLOT = /(?:class="events__meta"|data-f="date"|data-f="state"|class="post-ev__when"|class="post-ev__state"|class="hs__desc"|data-slot="ev-state")[^>]*>([^<]*)</g;
  let slots = 0;
  const bad = [];
  for (const file of await walk(dist)) {
    const html = await readFile(file, 'utf8');
    for (const m of html.matchAll(SLOT)) {
      slots += 1;
      if (/오전|오후/.test(m[1])) bad.push(`${path.relative(dist, file)}: ${m[1]}`);
    }
  }
  assert.ok(slots > 0, '일정 자리를 하나도 찾지 못함(선택자가 바뀌었으면 이 시험을 고친다)');
  assert.deepEqual(bad, []);
});

test('설명회 목록 센터별 골라 보기(운영 점검 Item 166): 입시정보 분류 단추와 같은 모양 · ?center= 가 주소에 남음 · 그 센터 + 통합 일정 · 0건 안내 · 모르는 값은 전체', async () => {
  const chipStyle = (page, sel) =>
    page.locator(sel).first().evaluate((a) => {
      const s = getComputedStyle(a);
      return [Math.round(a.getBoundingClientRect().height), s.borderRadius, s.backgroundColor, s.color, s.fontSize, s.fontWeight, s.paddingLeft, s.borderTopColor];
    });
  for (const width of [360, 1280]) {
    const ref = await open('/admission/', width);
    const refOn = await chipStyle(ref.page, '.plist__filter a[aria-current="true"]');
    const refOff = await chipStyle(ref.page, '.plist__filter a:not([aria-current])');
    await ref.context.close();

    const { page, errors, context } = await open('/events/', width);
    const chips = page.locator('.events__filter a');
    assert.equal((await chips.first().textContent()).trim(), '전체');
    assert.ok((await chips.allTextContents()).map((t) => t.trim()).includes('송도센터'));
    assert.equal(await page.locator('.events__filter a[aria-current="true"]').textContent().then((t) => t.trim()), '전체');
    assert.deepEqual(await chipStyle(page, '.events__filter a[aria-current="true"]'), refOn, `${width}: 고른 단추 모양 = 입시정보 분류 단추`);
    assert.deepEqual(await chipStyle(page, '.events__filter a:not([aria-current])'), refOff, `${width}: 안 고른 단추 모양 = 입시정보 분류 단추`);
    assert.equal(await page.locator('[data-center-note]').isHidden(), true);
    await page.locator('.events__filter a', { hasText: '송도센터' }).click();
    await page.waitForURL(/\/events\/\?only=songdo$/);
    await page.locator('[data-event-list][data-loaded="1"] .events__list li').first().waitFor({ timeout: 10_000 });
    assert.deepEqual(await page.locator('.events__name').allTextContents(), ['<img src=x onerror="window.__xss=1">[가짜] 송도 설명회', '[가짜] 통합 설명회'], '송도 + 통합(청라 일정 빠짐)');
    assert.equal((await page.locator('.events__filter a[aria-current="true"]').textContent()).trim(), '송도센터');
    assert.equal(await page.locator('.events__filter a[aria-current]').count(), 1);
    assert.equal((await page.locator('[data-center-note]').textContent()).trim(), '송도센터 일정과 통합 일정을 보여 줍니다.');
    await axe(page, `설명회 센터별 ${width}`);
    await page.screenshot({ path: path.join(SHOTS, `events-filter-songdo-${width}.png`), fullPage: true });
    assert.deepEqual(errors, []);
    await context.close();
  }

  // 청라: 끝난 청라 일정 + 통합
  const c = await open('/events/?only=cheongna', 360);
  await c.page.locator('[data-event-list][data-loaded="1"] .events__list li').first().waitFor({ timeout: 10_000 });
  assert.deepEqual(await c.page.locator('.events__name').allTextContents(), ['[가짜] 통합 설명회', '[가짜] 지난 청라 설명회']);
  await c.context.close();
  // 0건: 그 센터 이름으로 안내
  const e = await open('/events/?only=gimpo', 360, { data: { ...DATA, events: EVENTS.filter((x) => x.center_id === 'songdo') } });
  await e.page.waitForFunction(() => document.querySelector('[data-event-list]')?.getAttribute('data-loaded') === '1');
  assert.equal((await e.page.locator('.events__empty').textContent()).trim(), "'김포한강센터' 일정이 없습니다. 다른 센터나 전체 일정을 확인해 주세요.");
  // 0건이면 그 아래에 다른 센터의 신청 받는 일정을 곧바로 보인다([전체]를 한 번 더 누르지 않게 — 방문자 점검 2026-12-19 나1). 끝난 일정(40일 전 행사)은 빼고
  assert.equal((await e.page.locator('[data-others-title]').textContent()).trim(), '다른 센터 일정');
  assert.equal(await e.page.locator('.events__filter').isVisible(), true, '다른 센터 일정이 있으면 센터 단추는 그대로');
  assert.equal(await e.page.locator('[data-others-title]').evaluate((h) => h.tagName), 'H3');
  assert.deepEqual(await e.page.locator('[data-others] .events__name').allTextContents(), ['<img src=x onerror="window.__xss=1">[가짜] 송도 설명회']);
  assert.equal(await e.page.locator('[data-others] .events__reserve').first().isVisible(), true, '다른 센터 일정에도 [참석 예약]');
  assert.equal(await e.page.evaluate(() => window.__xss), undefined);
  await axe(e.page, '설명회 센터 0건 + 다른 센터 일정 360');
  await e.page.screenshot({ path: path.join(SHOTS, 'events-filter-empty-others-360.png'), fullPage: true });
  await e.context.close();
  // 어느 센터에도 일정이 없으면(공개 직전 샘플을 지운 뒤) 다른 센터로 보내는 글을 쓰지 않는다
  const zero = await open('/events/?only=gimpo', 360, { data: { ...DATA, events: [] } });
  await zero.page.waitForFunction(() => document.querySelector('[data-event-list]')?.getAttribute('data-loaded') === '1');
  assert.equal((await zero.page.locator('.events__empty').textContent()).trim(), '예정된 일정이 없습니다. 일정이 정해지면 이 페이지에 안내합니다.');
  assert.equal(await zero.page.locator('[data-others]').count(), 0);
  // 센터 단추는 눌러도 모두 같은 빈 화면이고, "보여 줍니다"는 보일 것이 없다(첫날 걷기 2026-12-26)
  assert.equal(await zero.page.locator('.events__filter').isVisible(), false, '일정이 하나도 없는데 센터 단추가 보임');
  assert.equal(await zero.page.locator('[data-center-note]').isVisible(), false, '일정이 하나도 없는데 "보여 줍니다"가 보임');
  await zero.context.close();
  // 다른 센터 일정의 모양은 전체 목록과 같다(걷기 2026-12-25 1번: 제목이 위아래에 붙고 카드 간격 0 · 1280 한 칸) — 빌드 때 목록을 거른 직후와 조회 뒤 모두
  const songdo = EVENTS.find((x) => x.id === EVENT_B);
  const four = { ...DATA, events: [1, 2, 3, 4].map((n) => ({ ...songdo, id: songdo.id.slice(0, -1) + n, title: `[가짜] 송도 설명회 ${n}` })) };
  for (const [width, gap, cols] of [[360, 8, 1], [1280, 12, 2]]) {
    const g = await open('/events/?only=gimpo', width, { data: four });
    await g.page.waitForFunction(() => document.querySelector('[data-event-list]')?.getAttribute('data-loaded') === '1');
    const m = await g.page.evaluate(() => {
      const box = (sel) => document.querySelector(sel).getBoundingClientRect();
      const ul = getComputedStyle(document.querySelector('[data-others]'));
      const cards = [...document.querySelectorAll('[data-others] > li')].map((li) => li.getBoundingClientRect());
      const title = box('[data-others-title]');
      return {
        above: title.top - box('.events__empty').bottom,
        below: cards[0].top - title.bottom,
        gap: ul.rowGap,
        cols: new Set(cards.map((r) => Math.round(r.left))).size,
        between: cards.find((r) => r.top > cards[0].top).top - cards[0].bottom,
      };
    });
    assert.ok(m.above >= 20, `${width}: 제목이 위 안내 상자에 붙음 ${m.above}px`);
    assert.ok(m.below >= 8, `${width}: 제목이 아래 카드에 붙음 ${m.below}px`);
    assert.deepEqual([m.gap, m.cols], [`${gap}px`, cols], `${width}: 카드 간격 · 칸 수`);
    assert.ok(m.between >= gap - 1, `${width}: 카드 사이 ${m.between}px`);
    await g.page.screenshot({ path: path.join(SHOTS, `events-others-${width}.png`), fullPage: true });
    await g.context.close();
  }
  // 다른 센터에도 신청 받는 일정이 없으면 안내 한 줄만(머리 없음)
  const none = await open('/events/?only=gimpo', 360, { data: { ...DATA, events: EVENTS.filter((x) => x.id === EVENT_OLD) } });
  await none.page.waitForFunction(() => document.querySelector('[data-event-list]')?.getAttribute('data-loaded') === '1');
  assert.equal(await none.page.locator('[data-others-title]').count(), 0);
  await none.context.close();
  // 모르는 값은 전체
  const u = await open('/events/?only=nowhere', 360);
  await u.page.locator('[data-event-list][data-loaded="1"] .events__list li').first().waitFor({ timeout: 10_000 });
  assert.equal(await u.page.locator('.events__name').count(), 3);
  assert.equal((await u.page.locator('.events__filter a[aria-current="true"]').textContent()).trim(), '전체');
  await u.context.close();
});

// 통합 머리 PC 메뉴(1024 부터 가운데 메뉴): 로고 · 메뉴 · [예약하기] 사이 빈자리 하한. 메뉴 이름이 길어지면(다듬기 7차 "설명회·간담회·행사 일정") 1024 에서 양쪽 21px 만 남았다(PR #264 채점 권고 2)
const HEADER_GAP_MIN = 16;
test(`통합 머리 PC 메뉴: 1024 · 1280 · 1440 에서 로고 ↔ 메뉴 ↔ [예약하기] 빈자리 ${HEADER_GAP_MIN}px 이상 · 메뉴 이름 한 줄 · 가로 넘침 없음`, async () => {
  for (const width of [1024, 1280, 1440]) {
    for (const at of ['/', '/events/']) {
      const { page, errors, context } = await open(at, width);
      await page.waitForLoadState('load');
      const m = await page.evaluate(() => {
        const box = (sel) => document.querySelector(sel).getBoundingClientRect();
        const links = [...document.querySelectorAll('.site-header__desk a')];
        const lines = (a) => {
          const range = document.createRange();
          range.selectNodeContents(a);
          return new Set([...range.getClientRects()].filter((r) => r.width > 0).map((r) => Math.round(r.top))).size;
        };
        return {
          left: Math.round(links[0].getBoundingClientRect().left - box('.site-header__logo').right),
          right: Math.round(box('.site-header__cta').left - links[links.length - 1].getBoundingClientRect().right),
          wrapped: links.filter((a) => lines(a) > 1).map((a) => a.textContent.trim()),
          scroll: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        };
      });
      const tag = `${at} ${width}: ${JSON.stringify(m)}`;
      assert.ok(m.left >= HEADER_GAP_MIN, `${tag} 로고 ↔ 메뉴`);
      assert.ok(m.right >= HEADER_GAP_MIN, `${tag} 메뉴 ↔ [예약하기]`);
      assert.deepEqual(m.wrapped, [], tag);
      assert.equal(m.scroll, 0, tag);
      assert.deepEqual(errors, [], tag);
      await context.close();
    }
  }
});

test('센터 선택: 좌표가 있는 센터가 있으면 [내 위치에서 가까운 센터]가 보이고 거리순 정렬 · 좌표 없는 센터는 맨 뒤(방문자 점검 2026-12-19 가1 — 좌표가 하나도 없을 때 단추를 숨기는 것은 locate.test.ts 가 일반 빌드에서 본다)', async () => {
  // 가짜 센터 좌표: 송도 37.0 · 시흥배곧 37.1 · 청라 37.2(경도 127.0), 김포한강 · 산본은 없음(verify/fake-data.mjs FAKE_COORDS)
  const html = await (await fetch(`${BASE}/`)).text();
  assert.ok(html.includes('data-locate'), '좌표가 있는데 빌드 HTML 에 단추가 없음');
  for (const width of [360, 1280]) {
    const { page, errors, context } = await open('/', width, { ctx: { geolocation: { latitude: 37.21, longitude: 127.0 }, permissions: ['geolocation'] } });
    const picker = page.locator('#centers');
    await picker.scrollIntoViewIfNeeded();
    const names = () => picker.locator('.picker__name').allTextContents();
    const before = await names();
    assert.deepEqual(before.slice(0, 2), ['송도센터', '청라센터'], `${width}: 처음 차례`);
    await picker.locator('[data-locate]').click();
    await page.waitForFunction(() => document.querySelector('#centers [data-notice]')?.textContent === '가까운 순으로 정렬했습니다.');
    const after = await names();
    assert.deepEqual(after.slice(0, 3), ['청라센터', '시흥배곧센터', '송도센터'], `${width}: 가까운 순`);
    assert.deepEqual(after.slice(3), before.filter((n) => !after.slice(0, 3).includes(n)), `${width}: 좌표 없는 센터는 맨 뒤 · 원래 차례`);
    const dist = await picker.locator('[data-distance]').allTextContents();
    assert.match(dist[0], /^\u00a0· 약\u00a0\d/, `${width}: 거리 표시(줄은 "·" 뒤에서만 바뀜)`);
    // "약 12km" 는 한 줄, "·" 는 앞 글자(동 이름)와 같은 줄 — 줄 첫머리 "·" 없음
    const split = await picker.locator('[data-distance]').evaluateAll((els) => els.filter((el) => el.firstChild).flatMap((el) => {
      const t = el.firstChild;
      const top = (node, from, to) => { const r = document.createRange(); r.setStart(node, from); r.setEnd(node, to); return [...new Set([...r.getClientRects()].map((x) => Math.round(x.top)))]; };
      const prev = el.previousSibling ?? el.parentElement.firstChild;
      const before = top(prev, Math.max(0, prev.textContent.trimEnd().length - 1), prev.textContent.trimEnd().length);
      const dot = top(t, 1, 2);
      const km = top(t, 3, t.textContent.length);
      return km.length !== 1 || dot[0] !== before.at(-1) ? [el.parentElement.textContent.trim()] : [];
    }));
    assert.deepEqual(split, [], `${width}: 거리 줄바꿈`);
    assert.equal(dist.at(-1), '', `${width}: 좌표 없는 센터는 거리 없음`);
    await picker.screenshot({ path: path.join(SHOTS, `centers-locate-sorted-${width}.png`) });
    assert.deepEqual(errors, []);
    await context.close();
  }
  // 위치 권한 거부: 차례는 그대로, 다음 할 일(목록에서 직접 고르기)을 알림(채점 #268 권고 2)
  const { page, errors, context } = await open('/', 360);
  const picker = page.locator('#centers');
  await picker.scrollIntoViewIfNeeded();
  const before = await picker.locator('.picker__name').allTextContents();
  await picker.locator('[data-locate]').click();
  await page.waitForFunction(() => /기본 순서/.test(document.querySelector('#centers [data-notice]')?.textContent ?? ''));
  assert.equal(await picker.locator('[data-notice]').textContent(), '위치 사용을 허용하지 않아 기본 순서로 보여 드립니다. 아래 목록에서 센터를 직접 골라 주세요.');
  assert.deepEqual(await picker.locator('.picker__name').allTextContents(), before, '거부: 차례 그대로');
  assert.equal(await picker.locator('[data-locate]').isDisabled(), false);
  await picker.screenshot({ path: path.join(SHOTS, 'centers-locate-denied-360.png') });
  assert.deepEqual(errors, []);
  await context.close();
});

/** 넘김 장면 제목(.hs__title): 줄마다 첫 글자 · 잘림(그려진 높이 < 글 높이). text 를 주면 제목 글자를 바꿔 잰다(빌드 자료는 짧은 제목뿐) */
const heroTitle = (page, root, kind, text = null) =>
  page.evaluate(
    ([root, kind, text]) => {
      const h = document.querySelector(`${root} [data-hc-kind="${kind}"] .hs__title`);
      if (text !== null) h.textContent = text;
      const node = h.firstChild;
      const tops = new Map();
      for (let i = 0; i < node.length; i += 1) {
        const r = document.createRange();
        r.setStart(node, i);
        r.setEnd(node, i + 1);
        const box = [...r.getClientRects()].find((b) => b.width > 0);
        if (!box) continue;
        const top = Math.round(box.top);
        if (!tops.has(top)) tops.set(top, node.data[i]);
      }
      const heads = [...tops.values()];
      return { lines: heads.length, heads, clipped: h.scrollHeight > h.clientHeight + 1, fontSize: getComputedStyle(h).fontSize };
    },
    [root, kind, text],
  );

// 실제 샘플 설명회 제목 꼴(점검 보고 다1)과 40자 제목. "·" 앞에서 줄이 나뉘면 줄 첫머리가 "·" 가 된다
const SAMPLE_TITLE = '[가짜] 중학 수학·과학으로 넘어가는 초5·6 학부모 설명회';
const LONG_TITLE = '[가짜] 중학 수학·과학으로 넘어가는 초5·6 학부모 겨울 설명회·간담회';
test('맨 위 넘김 화면 설명회 장면 제목: 360 · 390 · 768 · 1024 · 1280 에서 빌드 · 샘플 · 40자 제목이 잘리지 않고 줄 첫머리가 "·" 가 아니다(방문자 점검 2026-12-19 다1)', async () => {
  assert.equal([...LONG_TITLE].length, 40);
  for (const [at, root] of [
    ['/', '#brand'],
    ['/songdo/', '#about'],
  ]) {
    for (const width of [360, 390, 768, 1024, 1280]) {
      const { page, errors, context } = await open(at, width);
      await page.waitForLoadState('load');
      await page.evaluate(() => document.fonts.ready);
      for (const text of [null, SAMPLE_TITLE, LONG_TITLE]) {
        const t = await heroTitle(page, root, 'event', text);
        const tag = `${at} ${width} ${text ? [...text].length : '빌드'}자 ${JSON.stringify(t)}`;
        assert.equal(t.clipped, false, `${tag}: 제목이 잘림`);
        assert.ok(!t.heads.includes('·'), `${tag}: 줄 첫머리가 "·"`);
      }
      assert.deepEqual(errors, []);
      await context.close();
    }
  }
});

test('머리 예약 단추 이름은 하단 바와 같은 [예약하기](방문자 점검 2026-12-19 다3) · 320 · 360 에서 머리가 넘치지 않는다', async () => {
  for (const [at, sel] of [
    ['/', '.site-header__cta'],
    ['/events/', '.site-header__cta'],
    ['/songdo/', '.center-header__cta'],
    ['/baegot/', '.center-header__cta'],
    ['/gimpo/', '.center-header__cta'],
  ]) {
    for (const width of [320, 360, 1280]) {
      const { page, errors, context } = await open(at, width);
      await page.waitForLoadState('load');
      const cta = page.locator(sel);
      assert.equal((await cta.textContent()).trim(), '예약하기', `${at} ${width}`);
      if (width < 1024) assert.equal((await page.locator('[data-bottom-bar] .bottom-bar__item').last().textContent()).trim(), '예약하기', `${at} ${width}: 하단 바와 같은 이름`);
      const m = await cta.evaluate((a) => {
        const r = a.getBoundingClientRect();
        const range = document.createRange();
        range.selectNodeContents(a);
        return { right: r.right, lines: new Set([...range.getClientRects()].filter((b) => b.width > 0).map((b) => Math.round(b.top))).size, scroll: document.documentElement.scrollWidth - document.documentElement.clientWidth };
      });
      assert.ok(m.right <= width, `${at} ${width}: 단추가 화면 밖 ${JSON.stringify(m)}`);
      assert.equal(m.lines, 1, `${at} ${width}: 단추 글자 줄바꿈`);
      assert.equal(m.scroll, 0, `${at} ${width}: 가로 넘침`);
      if (width === 360) await page.locator('header').first().screenshot({ path: path.join(SHOTS, `header-cta-${at.replace(/\//g, '') || 'hub'}-${width}.png`) });
      assert.deepEqual(errors, []);
      await context.close();
    }
  }
});

// ---------- /results/ 긴 구분 접기(Item 131) ----------
// 빌드는 짧은 가짜 자료(17줄)라 접히지 않는다. 배포와 같은 짜임의 많은 줄(verify/fake-data.mjs bulkResultEntries, 지어낸 [가짜] 값)로
// 빌드 HTML 의 목록 · 페이지 자료만 바꿔 보낸다(그리기는 같은 renderResults — 빌드와 같은 HTML). 조회 응답도 같은 줄이라 다시 그리지 않는다.
const BULK_ENTRIES = [...FAKE_TABLES.result_entries, ...bulkResultEntries()];
const BULK_DATA = { ...DATA, result_entries: BULK_ENTRIES, result_entry_totals: entryTotals(BULK_ENTRIES) };
const BULK_PAGE = BULK_ENTRIES.filter((e) => e.is_visible).map((e) => Object.fromEntries(ANON_SELECT.map((k) => [k, e[k]])));
let bulkHtmlCache;
async function bulkHtml() {
  if (bulkHtmlCache) return bulkHtmlCache;
  const html = await (await fetch(`${BASE}/results/`)).text();
  const re = /(<div class="res-body"[^>]*>)[\s\S]*?(<\/div><\/div><script type="application\/json" data-res-data>)([\s\S]*?)(<\/script>)/;
  assert.match(html, re, '빌드 HTML 의 목록 · 페이지 자료 자리');
  const body = renderResults({ entries: BULK_PAGE, scope: 'all', scopeName: '다섯 개 센터', settings: defaultSettings('all'), period: 'all' });
  bulkHtmlCache = html.replace(re, (_m, open, mid, json, close) => {
    const data = JSON.parse(json);
    data.entries = BULK_PAGE;
    return `${open}${body}${mid}${JSON.stringify(data).replace(/</g, '\\u003c')}${close}`;
  });
  return bulkHtmlCache;
}
async function openBulk(pathname, width, { js = true, height = 800, engine = browser } = {}) {
  const html = await bulkHtml();
  // Firefox 는 isMobile 을 모른다
  const mobile = engine.browserType().name() === 'firefox' ? {} : { isMobile: width < 1024, hasTouch: width < 1024 };
  const context = await engine.newContext({ viewport: { width, height }, ...mobile, locale: 'ko-KR', javaScriptEnabled: js });
  await context.route(/\/results\/(\?[^#]*)?$/, (route) => (route.request().resourceType() === 'document' ? route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: html }) : route.continue()));
  const reads = [];
  await context.route('**/rest/v1/**', (route) => {
    const req = route.request();
    reads.push(req.url());
    const r = answer(req.url(), BULK_DATA, { method: req.method(), accept: req.headers().accept ?? '', prefer: req.headers().prefer ?? '' });
    return route.fulfill({ status: r.status, headers: { 'content-type': 'application/json', ...r.headers }, body: r.json === undefined ? '' : JSON.stringify(r.json) });
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(BASE + pathname);
  return { page, context, errors, reads };
}
/** 구분마다 [띠 숫자, 보이는 줄 수, HTML 줄 수, 단추 글자, aria-expanded] */
const foldState = (page) =>
  page.locator('.res-cat').evaluateAll((cats) =>
    cats.map((c) => {
      const rows = [...c.querySelectorAll('.res-row')];
      const btn = c.querySelector('button[data-res-fold]');
      return {
        id: c.id,
        band: Number(c.querySelector('.res-band__n b').textContent),
        shown: rows.filter((r) => !r.closest('.res-more') || !r.closest('.res-more').hasAttribute('hidden')).filter((r) => getComputedStyle(r.closest('.res-more') ?? r).display !== 'none').length,
        html: rows.length,
        btn: btn ? btn.textContent : null,
        expanded: btn ? btn.getAttribute('aria-expanded') : null,
      };
    }),
  );

test('합격 실적 긴 구분 접기(Item 131, 360 먼저): 앞 줄만 보이고 [○명 모두 보기] → 펼침 · 접기, 모든 이름은 HTML 에, 단추 44px · aria-expanded, 접으면 단추 자리 그대로, 다시 불러와도 펼친 채', async () => {
  for (const width of [360, 768, 1280]) {
    const { page, context, errors } = await openBulk('/results/', width);
    await page.waitForLoadState('load');
    await page.locator('#results').scrollIntoViewIfNeeded();
    await page.waitForTimeout(300);
    const st = await foldState(page);
    const total = BULK_PAGE.length;
    assert.equal(st.reduce((n, c) => n + c.html, 0), total, '모든 공개 줄이 HTML 에');
    for (const c of st) {
      assert.equal(c.html, c.band, `${c.id}: 띠 숫자와 HTML 줄 수`);
      if (c.band > FOLD_MIN) {
        assert.ok(c.shown >= FOLD_PEEK && c.shown <= FOLD_PEEK + 1, `${width} ${c.id}: 접힌 채 보이는 줄 ${c.shown}`);
        assert.match(c.btn, new RegExp(`${c.band}(명|건) 모두 보기$`));
        assert.equal(c.expanded, 'false');
      } else {
        assert.equal(c.shown, c.band, `${c.id}: 짧은 구분은 모두`);
        assert.equal(c.btn, null);
      }
    }
    // 글꼴(docs/18 D2, 채점 #270 재채점): 보이는 글자의 첫 글꼴은 WEIZ Display · Pretendard 뿐 — 잘린 자리 표시는
    // 글자가 아닌 그림(기기 글꼴 · 글꼴 조각 밖 글자 없음)이고, 화면 낭독기에는 이름으로 뜻을 전한다
    const font = await page.evaluate(() => {
      const ownText = (el) => [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim() !== '');
      const bad = [...document.body.querySelectorAll('*')]
        .filter((el) => !el.closest('.sr-only') && el.checkVisibility({ visibilityProperty: true }) && ownText(el))
        .map((el) => [el.className, getComputedStyle(el).fontFamily.split(',')[0].trim().replace(/^["']|["']$/g, '')])
        .filter(([, f]) => f !== 'WEIZ Display' && f !== 'Pretendard');
      const cuts = [...document.querySelectorAll('.res-fold__cut')];
      return {
        bad: bad.slice(0, 3),
        cuts: cuts.length,
        text: cuts.filter((c) => c.textContent.trim() !== '').length,
        named: cuts.filter((c) => c.getAttribute('role') === 'img' && (c.getAttribute('aria-label') ?? '').trim() !== '').length,
      };
    });
    assert.deepEqual(font.bad, [], `${width}: 사이트 글꼴 밖`);
    assert.ok(font.cuts > 0, '잘린 자리 표시');
    assert.equal(font.text, 0, '잘린 자리 표시는 글자 없음');
    assert.equal(font.named, font.cuts, '잘린 자리 표시는 화면 낭독기 이름');
    // 360 에서 페이지 길이: 펼치기 전이 펼친 뒤의 1/3 아래(배포 26,594px 의 대부분이 긴 구분)
    const closedH = await page.evaluate(() => document.documentElement.scrollHeight);
    const btn = page.locator('#res-gifted_center button[data-res-fold]');
    const box = await btn.boundingBox();
    assert.ok(box.height >= 44, `단추 높이 ${box.height}`);
    await btn.click();
    assert.equal(await btn.getAttribute('aria-expanded'), 'true');
    assert.equal(await btn.textContent(), '영재교육원 접기');
    const gc = (await foldState(page)).find((c) => c.id === 'res-gifted_center');
    assert.equal(gc.shown, gc.band, '펼치면 그 구분 줄 모두');
    // 다시 불러와도(뒤로 가기에서 페이지를 다시 그릴 때와 같음) 펼친 채 — history.state
    await page.reload();
    await page.waitForLoadState('load');
    assert.equal(await btn.getAttribute('aria-expanded'), 'true', '다시 불러온 뒤 펼친 채');
    // 끝까지 내려가 접기: 단추가 화면의 같은 자리에 남는다
    await btn.scrollIntoViewIfNeeded();
    const y0 = (await btn.boundingBox()).y;
    await btn.click();
    assert.equal(await btn.getAttribute('aria-expanded'), 'false');
    const y1 = (await btn.boundingBox()).y;
    assert.ok(Math.abs(y1 - y0) <= 2, `접은 뒤 단추 자리 ${y0} → ${y1}`);
    if (width === 360) {
      await page.evaluate(() => scrollTo(0, 0));
      const openH = await page.evaluate(async () => {
        for (const b of document.querySelectorAll('button[data-res-fold]')) b.click();
        return document.documentElement.scrollHeight;
      });
      assert.ok(closedH * 3 < openH, `360 길이 접음 ${closedH} · 펼침 ${openH}`);
      await page.evaluate(() => {
        for (const b of document.querySelectorAll('button[data-res-fold]')) b.click();
      });
    }
    // 키보드: Tab 으로 단추에 가서 Enter
    await btn.focus();
    await page.keyboard.press('Enter');
    assert.equal(await btn.getAttribute('aria-expanded'), 'true', '키보드로 펼침');
    await page.evaluate(() => scrollTo(0, 0));
    await axe(page, `긴 구분 펼침 ${width}`);
    await btn.click();
    await page.evaluate(() => scrollTo(0, 0));
    await axe(page, `긴 구분 접힘 ${width}`);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, '가로 스크롤');
    await page.screenshot({ path: path.join(SHOTS, `results-fold-${width}.png`), fullPage: true });
    assert.deepEqual(errors, []);
    await context.close();
  }
});

test('합격 실적, 200% 로 키운 휴대폰(폭 180): 세 자리 건수 띠 · 목록 글자가 칸 밖으로 잘리지 않음 · 360 은 띠가 한 줄 그대로(PR 368 채점)', async () => {
  for (const width of [180, 240, 360]) {
    const { page, context } = await openBulk('/results/', width);
    await page.waitForLoadState('load');
    const bands = await page.locator('.res-band__n b').allTextContents();
    assert.ok(bands.filter((n) => Number(n) >= 100).length >= 3, '시험 전제 — 세 자리 건수 띠: ' + bands.join(' '));
    // 기기마다 글꼴 폭이 달라 글자를 5% 넓혀도 본다(posts/tests/modal.e2e 의 200% 시험과 같게)
    for (const wide of [false, true]) {
      if (wide) await page.addStyleTag({ content: '* { letter-spacing: 0.05em !important; }' });
      const out = await page.evaluate(() => {
        // 그리기 미룸을 풀어 화면 밖 구분도 잰다
        for (const c of document.querySelectorAll('.res-cat')) c.style.contentVisibility = 'visible';
        const bad = [];
        for (const el of document.querySelectorAll('.res-band, .res-sch__t, .res-fold__btn')) {
          if (!el.checkVisibility()) continue;
          const text = document.createRange();
          text.selectNodeContents(el);
          const over = Math.round(Math.max(text.getBoundingClientRect().right, el.getBoundingClientRect().right) - Math.min(el.getBoundingClientRect().right, document.documentElement.clientWidth));
          if (over > 0) bad.push(`${el.textContent} +${over}px`);
        }
        return bad;
      });
      assert.deepEqual(out, [], `${width}${wide ? ' 넓은 글자' : ''}: 칸 밖으로 잘림`);
      if (width === 360 && !wide) {
        const rows = await page.locator('.res-band').evaluateAll((els) => els.map((el) => { const [a, b] = [...el.children].map((c) => c.getBoundingClientRect()); return Math.abs(a.bottom - b.bottom) < 10; }));
        assert.ok(rows.every(Boolean), '360: 이름과 건수가 한 줄');
      }
    }
    await page.locator('#res-h-gifted_center').scrollIntoViewIfNeeded();
    await page.screenshot({ path: path.join(SHOTS, `results-band-${width}.png`) });
    await context.close();
  }
});

test('합격 실적 긴 구분을 펼치면 접힌 자리 앞뒤 목록이 이어진다 — 앞 목록의 마지막 한두 명만 줄에 따로 남지 않는다(사이트 채점 2026-12-27, 1440 "지O상")', async () => {
  const { page, context, errors } = await openBulk('/results/', 1440);
  await page.waitForLoadState('load');
  for (const b of await page.locator('button[data-res-fold]').all()) await b.click();
  const got = await page.evaluate(() => {
    const lists = [...document.querySelectorAll('ul.res-more')].map((m) => [m.previousElementSibling, m]);
    return lists.map((uls) => {
      const tops = uls.flatMap((ul) => [...ul.children]).map((li) => Math.round(li.getBoundingClientRect().top));
      return [...new Set(tops)].map((t) => tops.filter((x) => x === t).length);
    });
  });
  assert.ok(got.some((rows) => rows.length > 1), '시험 전제: 자른 자리가 목록 가운데이고 두 줄이 넘는 구분');
  for (const rows of got) assert.ok(rows.slice(0, -1).every((n) => n === rows[0]), `줄마다 사람 수 ${rows.join(' · ')}`);
  assert.deepEqual(errors, []);
  await context.close();
});

test('합격 실적 긴 구분 접기: 구분 바로가기 · 찾기(접힌 칸 글자 → 그 구분 펼침) · 인쇄는 모두 펼친 꼴 · 스크립트 끔은 모두 보임 · 센터 범위(?center=)도 같은 규칙', async () => {
  const { page, context, errors } = await openBulk('/results/', 360);
  await page.waitForLoadState('load');
  // 바로가기: 위 구분을 펼친 채로 아래 구분으로 가도 그 띠가 머리 아래에
  await page.locator('#res-gifted_school button[data-res-fold]').click();
  for (const code of ['contest', 'gifted_center', 'science_hs']) {
    await page.locator(`.res-jump a[href="#res-${code}"]`).click();
    await page.waitForFunction((c) => location.hash === `#res-${c}`, code);
    await page.waitForTimeout(300);
    const top = await page.locator(`#res-${code}`).evaluate((el) => el.getBoundingClientRect().top);
    assert.ok(top >= 0 && top < 200, `바로가기 ${code} 띠 위치 ${top}`);
  }
  // 찾기: 접힌 나머지 칸은 hidden="until-found"(찾기에 걸림) — 공용 [hidden]{display:none} 를 이 칸만 되돌렸는지
  const more = page.locator('#res-gifted_center .res-more').first();
  assert.equal(await more.getAttribute('hidden'), 'until-found');
  assert.notEqual(await more.evaluate((el) => getComputedStyle(el).display), 'none', '접힌 칸이 display:none 이면 찾기가 못 찾음');
  // 인쇄 · PDF: 접힌 구분도 모두 펼친 꼴, 펴기 단추는 찍지 않음
  await page.emulateMedia({ media: 'print' });
  const printed = await page.evaluate(() => ({
    rows: [...document.querySelectorAll('.res-row')].filter((r) => r.getBoundingClientRect().height > 0).length,
    buttons: [...document.querySelectorAll('.res-fold')].filter((b) => getComputedStyle(b).display !== 'none').length,
  }));
  assert.deepEqual(printed, { rows: BULK_PAGE.length, buttons: 0 }, '인쇄 꼴');
  await page.emulateMedia({ media: 'screen' });
  assert.deepEqual(errors, []);
  await context.close();

  // 찾기: 접힌 칸의 글자(둘째 학교 이름)를 브라우저 찾기와 같은 길(글자 조각 주소 #:~:text=)로 찾으면 그 구분이 펴지고 그 자리로 간다
  const second = BULK_PAGE.filter((e) => e.category === 'gifted_center').reduce((m, e) => m.set(e.institution, (m.get(e.institution) ?? 0) + 1), new Map());
  const target = [...second].sort((x, y) => y[1] - x[1])[1][0];
  const f = await openBulk(`/results/#:~:text=${encodeURIComponent(target)}`, 360);
  await f.page.waitForFunction(() => document.querySelector('#res-gifted_center button[data-res-fold]')?.getAttribute('aria-expanded') === 'true', undefined, { timeout: 10_000 });
  assert.equal(await f.page.locator('#res-gifted_center .res-more[hidden]').count(), 0);
  const hit = f.page.locator('#res-gifted_center .res-sch__name', { hasText: target });
  const hitTop = await hit.evaluate((el) => el.getBoundingClientRect().top);
  assert.ok(hitTop >= 0 && hitTop < 640, `찾은 학교 이름이 화면 안(${hitTop})`);
  assert.deepEqual(f.errors, []);
  await f.context.close();

  // 스크립트 끔: 접지 않는다(모든 줄 · 단추 없음) — 숫자와 명단이 어긋나 보이지 않게
  const off = await openBulk('/results/', 360, { js: false });
  const offState = await off.page.evaluate(() => ({
    more: [...document.querySelectorAll('.res-more')].filter((m) => getComputedStyle(m).display === 'none' || m.hasAttribute('hidden')).length,
    buttons: [...document.querySelectorAll('.res-fold')].filter((b) => getComputedStyle(b).display !== 'none').length,
    rows: document.querySelectorAll('.res-row').length,
  }));
  assert.deepEqual(offState, { more: 0, buttons: 0, rows: BULK_PAGE.length });
  await off.context.close();

  // 센터 범위: 브라우저가 그린 목록도 같은 접기, 숫자는 그 센터 줄 수 그대로
  const c = await openBulk('/results/?center=songdo', 360);
  await c.page.waitForLoadState('load');
  const songdo = await foldState(c.page);
  const songdoRows = BULK_PAGE.filter((e) => e.center_ids.includes('songdo')).length;
  assert.equal(songdo.reduce((n, x) => n + x.html, 0), songdoRows);
  for (const x of songdo) assert.equal(x.html, x.band);
  assert.ok(songdo.some((x) => x.expanded === 'false'), '송도 범위에도 접힌 구분');
  // 다시 읽은 자료가 같으면 목록을 다시 그리지 않는다(펼친 구분이 그대로)
  await c.page.locator('#res-gifted_center button[data-res-fold]').click();
  await c.page.waitForTimeout(800);
  assert.ok(c.reads.some((u) => u.includes('/rest/v1/result_entries?')), '재조회');
  assert.equal(await c.page.locator('#res-gifted_center button[data-res-fold]').getAttribute('aria-expanded'), 'true');
  assert.deepEqual(c.errors, []);
  await c.context.close();
});

test('합격 실적 긴 구분 접기: 펼친 목록 깊은 곳에서 떠났다가 뒤로 · 앞으로 가기 · 새로고침하면 보던 줄이 같은 화면 자리(채점 #270 막는 문제 1 — 전에는 접힌 높이로 잘려 약 2,400px 위) · Chromium · Firefox · WebKit', async () => {
  // CI 는 Chromium 만 설치한다 — 다른 엔진은 이 PC 처럼 깔려 있을 때만 잰다
  const engines = [['chromium', browser]];
  for (const [name, type] of [['firefox', firefox], ['webkit', webkit]]) {
    const b = await type.launch().catch(() => null);
    if (b) engines.push([name, b]);
    else console.log(`  ${name}: 설치되지 않아 건너뜀`);
  }
  try {
    for (const [name, engine] of engines) {
      const { page, context, errors } = await openBulk('/', 360, { height: 640, engine });
      await page.goto(`${BASE}/results/`);
      await page.waitForLoadState('load');
      await page.locator('#res-gifted_center button[data-res-fold]').click();
      const row = page.locator('#res-gifted_center .res-row').nth(200);
      const top = async () => Math.round(await row.evaluate((el) => el.getBoundingClientRect().top));
      const place = async () => {
        await row.evaluate((el) => window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY - 300, behavior: 'instant' }));
        await page.waitForTimeout(600); // 스크롤이 멈추면 자리를 적는다(300ms)
        assert.ok(Math.abs((await top()) - 300) <= 2);
      };
      const back = async (label) => {
        await page.waitForLoadState('load');
        await page.waitForTimeout(600);
        assert.equal(await page.locator('#res-gifted_center button[data-res-fold]').getAttribute('aria-expanded'), 'true', `${name} ${label}: 펼친 채`);
        const t = await top();
        assert.ok(Math.abs(t - 300) <= 4, `${name} ${label}: 보던 줄(영재교육원 201번째)이 화면 위 ${t}px — 300px 이어야 함(y=${await page.evaluate(() => Math.round(scrollY))})`);
      };
      await place();
      await page.reload();
      await back('새로고침');
      await place();
      await page.evaluate(() => (location.href = '/events/'));
      await page.waitForURL('**/events/');
      await page.goBack();
      await back('뒤로 가기');
      await place();
      await page.goBack(); // 통합 메인으로
      await page.waitForURL(`${BASE}/`);
      await page.goForward();
      await back('앞으로 가기');
      // 같은 페이지 안: 바로가기(#res-contest) 뒤 뒤로 가기는 바로가기 누르기 전 자리
      await place();
      await page.evaluate(() => document.querySelector('.res-jump a[href="#res-contest"]')?.click());
      await page.waitForFunction(() => location.hash === '#res-contest');
      await page.waitForTimeout(400);
      await page.goBack();
      await page.waitForFunction(() => location.hash === '');
      await back('바로가기 뒤 뒤로 가기');
      // bfcache 로 돌아온 것과 같은 길(pagehide → pageshow persisted): 화면을 다시 그리지 않으므로 자리 · 펼침을 건드리지 않는다
      await page.evaluate(() => {
        window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true }));
        window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
      });
      await back('bfcache 복원 흉내');
      // Firefox · WebKit 은 늦게 불러오는 모듈(바로가기 칩 · 하단 바)을 받는 중에 화면을 떠나면 그 불러오기를 오류로 남긴다 — 떠나는 시험 탓이라 뺀다
      assert.deepEqual(errors.filter((e) => name === 'chromium' || !/error loading dynamically imported module|Importing a module script failed/.test(e)), [], name);
      await context.close();
    }
  } finally {
    for (const [name, b] of engines) if (name !== 'chromium') await b.close();
  }
});

test('합격 실적: 다른 사이트에 갔다가 뒤로 가기하면 뒤로 가기 캐시(bfcache)에서 그대로 돌아온다 — 떠날 때 기록 적기가 캐시에서 내쫓지 않음(방문자 다듬기 4, Lighthouse bf-cache 실패 IgnoreEventAndEvict)', async () => {
  // Playwright 기본 실행은 bfcache 를 끈다(--disable-back-forward-cache) — 이 시험만 켠 Chromium(헤드리스 셸이 아닌 브라우저)으로 연다
  const bf = await chromium.launch({ channel: 'chromium', ignoreDefaultArgs: ['--disable-back-forward-cache'] });
  try {
    const context = await bf.newContext({ viewport: { width: 360, height: 640 }, isMobile: true, hasTouch: true, locale: 'ko-KR' });
    const page = await context.newPage();
    await page.goto(`${BASE}/results/`, { waitUntil: 'load' });
    await page.evaluate(() => window.scrollTo({ top: 600, behavior: 'instant' }));
    await page.waitForTimeout(700); // 스크롤이 멈추면 자리를 적는다(300ms)
    await page.evaluate(() => (window.__kept = 'same-page'));
    // 다른 사이트로(Lighthouse bf-cache 검사와 같은 길) → 뒤로
    await page.goto('about:blank');
    await page.goBack({ waitUntil: 'commit' });
    await page.waitForFunction(() => location.pathname === '/results/');
    const state = await page.evaluate(() => ({
      kept: window.__kept ?? null,
      reasons: JSON.stringify(performance.getEntriesByType('navigation')[0]?.notRestoredReasons ?? null),
      y: Math.round(scrollY),
    }));
    assert.equal(state.kept, 'same-page', `bfcache 에서 돌아오지 않고 새로 읽음(notRestoredReasons ${state.reasons})`);
    assert.equal(state.y, 600, '돌아온 자리 그대로');
    await context.close();
  } finally {
    await bf.close();
  }
});

/**
 * 첫 장면 과목 카드 작은 줄의 대비: 글자 둘레 한 칸의 실제 픽셀(사진 + 덮개 + 둘레 선)로 잰다. 가장 나쁜 1% 값(공지 카드 find.e2e.mjs overContrast 와 같은 방법).
 * 글자 자리만 다르게 정한다: 빨강 값 하나가 아니라 세 색의 평균(2026-12-31 총괄 결정). GitHub(Linux)는 글자 가장자리를 빨강 · 초록 · 파랑으로 나눠 그려, 빨강만 보면
 * 색 번짐 한 열까지 글자로 세고 한 칸 바깥을 잰다 — 1280 과학 카드의 같은 그림이 빨강으로 3.70, 평균으로 7.66. 선을 없애면 과학 카드가 1024 · 1280 · 1440 에서 2.14 · 3.77 · 3.59 로 여전히 떨어진다.
 */
async function subContrast(card, label) {
  const page = card.page();
  const take = async (css) => {
    const style = await page.addStyleTag({ content: css });
    const { data, info } = await sharp(await card.screenshot()).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    await style.evaluate((e) => e.remove());
    return { data, W: info.width, H: info.height };
  };
  const keep = (name, { data, W: width, H: height }) => sharp(data, { raw: { width, height, channels: 3 } }).png().toFile(path.join(SHOTS, `subject-${label}-${name}.png`));
  const glyph = await take('.ocard img,.ocard__name,.ocard__chip,.ocard__arrow{visibility:hidden!important}.ocard{background:#000!important}.ocard::after{background:none!important}.ocard__sub{-webkit-text-stroke:0!important;color:#fff!important}');
  const back = await take('.ocard__sub{color:transparent!important}');
  const { box, color } = await card.evaluate((el) => {
    const m = el.getBoundingClientRect();
    const sub = el.querySelector('.ocard__sub');
    const s = sub.getBoundingClientRect();
    return { box: [s.left - m.left, s.top - m.top, s.right - m.left, s.bottom - m.top].map(Math.round), color: getComputedStyle(sub).color.match(/[\d.]+/g).map(Number) };
  });
  const [x0, y0, x1, y1] = box;
  const { W, H } = glyph;
  const mean = (i) => (glyph.data[i] + glyph.data[i + 1] + glyph.data[i + 2]) / 3;
  const ink = (x, y) => x >= x0 && x < x1 && y >= y0 && y < y1 && mean((y * W + x) * 3) > 110;
  const lin = (v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4);
  const lum = ([r, g, b]) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
  const found = [];
  for (let y = Math.max(0, y0); y < Math.min(H, y1); y += 1) {
    for (let x = Math.max(0, x0); x < Math.min(W, x1); x += 1) {
      if (ink(x, y) || ![-1, 0, 1].some((dy) => [-1, 0, 1].some((dx) => ink(x + dx, y + dy)))) continue;
      found.push((lum(color) + 0.05) / (lum(back.data.subarray((y * W + x) * 3, (y * W + x) * 3 + 3)) + 0.05));
    }
  }
  assert.ok(found.length > 100, '작은 줄 글자를 찾지 못함(시험 고장)');
  const v = found.sort((a, b) => a - b)[Math.floor(found.length / 100)];
  // 떨어진 까닭을 GitHub 에서도 볼 수 있게 잰 그림 둘(글자 자리 · 바탕)을 남긴다
  if (v < 4.5) await Promise.all([keep('glyph', glyph), keep('back', back)]);
  return v;
}

test('첫 장면 과목 카드: 작은 줄이 사진 위에서 4.5 대 1 이상(글자 둘레 실제 픽셀, 선까지) · 그림자 없음 — 360 · 1024 · 1280 · 1440', async () => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, reducedMotion: 'reduce' });
  const page = await context.newPage();
  const low = [];
  for (const width of [360, 1024, 1280, 1440]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto(`${BASE}/`, { waitUntil: 'load' });
    await page.evaluate(() => document.fonts.ready);
    const cards = page.locator('.ocard');
    assert.equal(await cards.count(), 2, '과목 카드 2장');
    for (let i = 0; i < 2; i += 1) {
      const card = cards.nth(i);
      await card.locator('img').evaluate((img) => img.decode().catch(() => {}));
      assert.equal(await card.locator('.ocard__sub').evaluate((e) => getComputedStyle(e).textShadow), 'none');
      const v = await subContrast(card, `${width}-${i}`);
      if (v < 4.5) low.push(`${width} ${(await card.locator('.ocard__name').textContent()).trim()} ${v.toFixed(2)}`);
    }
  }
  assert.deepEqual(low, []);
  await context.close();
});

test('통합 바닥 사업자 정보: 1280 은 네 제목이 같은 높이의 가로 네 칸 · 한 칸을 펼쳐도 다른 제목은 제자리, 360 은 한 줄씩(원장님 결정 2026-12-31)', async () => {
  const titles = (page) => page.locator('.site-footer summary').evaluateAll((els) => els.map((el) => {
    const r = el.getBoundingClientRect();
    const f = el.closest('.site-footer').getBoundingClientRect(); // 펼치면 쪽이 길어져 화면이 움직일 수 있다 — 바닥 안의 자리로 잰다
    return { left: Math.round(r.left), top: Math.round(r.top - f.top), width: Math.round(r.width) };
  }));
  for (const width of [1280, 360]) {
    const context = await browser.newContext({ viewport: { width, height: 800 }, locale: 'ko-KR' });
    const page = await context.newPage();
    await page.goto(`${BASE}/privacy/`);
    await page.evaluate(() => document.fonts.ready);
    const first = page.locator('.site-footer details').first();
    const closed = await titles(page);
    assert.ok(closed.length >= 4, `시험 전제: 센터가 네 곳보다 적음(${closed.length})`);
    assert.equal(await page.locator('.site-footer details[open]').count(), 0, `${width}: 처음부터 펼쳐진 칸이 있음`);
    await first.locator('summary').press('Enter');
    assert.equal(await first.locator('dl').isVisible(), true, `${width}: 키보드로 펼쳐지지 않음`);
    const open = await titles(page);
    const seen = `${width}: ${JSON.stringify({ closed, open })}`;
    if (width === 1280) {
      // 가짜 자료는 다섯 곳이다: 첫 줄 넷 + 다섯째는 다음 줄 왼쪽(첫 줄을 펼치면 내려가는 것이 맞다)
      const row = closed.slice(0, 4);
      assert.equal(new Set(row.map((t) => t.top)).size, 1, `네 제목의 높이가 다름 ${seen}`);
      assert.ok(row.every((t, i) => i === 0 || t.left >= row[i - 1].left + row[i - 1].width), `가로로 나란하지 않음 ${seen}`);
      assert.deepEqual(open.slice(0, 4), row, `한 칸을 펼치자 제목 자리가 바뀜 ${seen}`);
      if (closed[4]) assert.ok(closed[4].left === row[0].left && closed[4].top > row[0].top, `다섯째가 다음 줄 왼쪽이 아님 ${seen}`);
      // 펼친 글은 제 칸 안에 있다
      const [cell, dl] = await Promise.all([first.boundingBox(), first.locator('dl').boundingBox()]);
      assert.ok(dl.x >= cell.x - 0.5 && dl.x + dl.width <= cell.x + cell.width + 0.5, `펼친 글이 칸 밖으로 나감 ${seen}`);
    } else {
      assert.equal(new Set(closed.map((t) => t.left)).size, 1, `왼쪽 끝이 다름 ${seen}`);
      assert.ok(closed.every((t, i) => t.width === 320 && (i === 0 || t.top > closed[i - 1].top)), `한 줄에 하나씩이 아님 ${seen}`);
    }
    await context.close();
  }
});
