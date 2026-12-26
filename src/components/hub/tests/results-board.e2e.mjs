/**
 * 합격 실적 숫자판 배치 시험(통합 메인 숫자판 · /results/ 큰 합계 · 센터 페이지 숫자판) — 실제 DB 에 닿지 않는다.
 * 칸 수 1~5개를 만드는 가짜 줄(모두 지어낸 [가짜] 값)을 브라우저 조회에 돌려주고(verify/fake-postgrest.mjs answer),
 * 다시 그린 뒤 폭 360 · 390 · 768 · 1024 · 1280 · 1440 에서 칸 위치 · 너비 · 선 · 글자 넘침을 잰다.
 *
 * 기준(소유자 지적 2026-12-11):
 * - 768px 이상: 칸 수와 상관없이 한 줄(모든 칸의 위쪽 위치가 같음) · 칸 너비가 같고 칸을 합치면 판 너비(빈 칸 없음).
 * - 휴대폰(360 · 390): 5칸 = 위 3 · 아래 2, 4칸 = 2 · 2, 3칸 = 한 줄 3, 2칸 = 한 줄 2, 1칸 = 통째.
 *   줄마다 칸 너비가 같고 합치면 판 너비, 줄 첫 칸만 왼쪽 선이 없고 모든 칸에 아래 선(선이 끊기거나 겹치지 않게).
 * - 가로 넘침 0, 칸 밖으로 나간 글자 0(세 자리 · 네 자리 숫자 포함).
 * - 센터 페이지 숫자판(휴대폰 두 칸 격자)은 넓은 화면 한 줄 · 넘침 없음만 확인한다.
 * - 긴 숫자(2026-12-11 채점 [고침]): 칸 1~5 × 999 · 1,234 · 12,345 · 123,456 × 폭 360~1440(8가지), 세 숫자판 모두 숫자 · 단위 넘침 · 겹침 ·
 *   가로 넘침 0, 휴대폰 숫자 20px 이상, 세 자리 이하는 고치기 전 크기 그대로. 천 단위 쉼표 · 숫자 세기(쉼표 꼴 · 단위 고정) · 화면 읽기(끝값 한 번).
 *   결과 표: reports/results-board/long-report.json
 *
 * 준비: node scripts/build-fake.mjs
 * 실행: node --test src/components/hub/tests/results-board.e2e.mjs
 * 캡처: reports/results-board/*.png (RESULTS_BOARD_SHOTS 로 바꿈)
 */
import { test, before, after, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { trackPages } from '../../../../scripts/lib/close-pages.mjs';
import { firstScreenLaid } from '../../../../scripts/lib/stall-safe.mjs';
import { answer } from '../../../../verify/fake-postgrest.mjs';
import { FAKE_TABLES } from '../../../../verify/fake-data.mjs';
import { maskName } from '../../../../verify/fake-results.mjs';
import { countEm, formatCount } from '../../../lib/results.ts';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
const PORT = Number(process.env.BOARD_PORT ?? 4395);
const BASE = `http://127.0.0.1:${PORT}`;
const SHOTS = process.env.RESULTS_BOARD_SHOTS ?? path.join(ROOT, 'reports', 'results-board');
const WIDTHS = [360, 390, 768, 1024, 1280, 1440];
const CATS = ['gifted_school', 'science_hs', 'elite_hs', 'gifted_center', 'contest'];

/** 휴대폰 줄 모양(칸 수 → 줄마다 칸 수) */
const MOBILE_ROWS = { 1: [1], 2: [2], 3: [3], 4: [2, 2], 5: [3, 2] };

/** 칸 수별 가짜 줄 수(구분 → 수). 넓은 화면 · 휴대폰 모두 세 자리 · 네 자리 숫자를 넣는다. */
const HUB_SETS = {
  1: { gifted_center: 2048 },
  2: { gifted_school: 610, science_hs: 1234 },
  3: { gifted_school: 610, elite_hs: 1234, contest: 133 },
  4: { gifted_school: 610, science_hs: 153, gifted_center: 1234, contest: 133 },
  5: { gifted_school: 1234, science_hs: 610, elite_hs: 153, gifted_center: 2048, contest: 133 },
};
/** /results/ 는 줄을 모두 그리므로 세 자리까지 */
const RESULTS_SETS = {
  1: { contest: 133 },
  2: { gifted_school: 61, science_hs: 153 },
  3: { gifted_school: 61, science_hs: 15, elite_hs: 133 },
  4: { gifted_school: 61, science_hs: 15, gifted_center: 153, contest: 13 },
  5: { gifted_school: 61, science_hs: 15, elite_hs: 9, gifted_center: 153, contest: 133 },
};

let seq = 0;
/** 가짜 공개 줄 하나(학교 · 이름 · 출신은 지어낸 [가짜] 값) */
function row(category, center, year) {
  seq += 1;
  const student = `가짜배치${seq}`;
  return {
    id: `bbbbbbbb-0000-4000-8000-${String(seq).padStart(12, '0')}`,
    center_id: center,
    center_ids: [center],
    category,
    institution: `[가짜] ${category} 학교${seq % 4}`,
    detail: null,
    school_year: year,
    year_before: false,
    student_name: student,
    masked_name: maskName(student),
    origin_school: '[가짜]배치중',
    origin_grade: 3,
    is_priority: false,
    is_early: false,
    memo: null,
    sort_key: null,
    import_batch: 'fake',
    is_visible: true,
  };
}

/** counts: 구분 → 수. year(c, i): 학년도 */
function rows(counts, center = 'songdo', year = () => 2027) {
  return Object.entries(counts).flatMap(([c, n]) => Array.from({ length: n }, (_, i) => row(c, center, year(c, i))));
}

const tables = (entries, settings = []) => ({ ...FAKE_TABLES, result_entries: entries, result_entry_totals: [], result_settings: settings });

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

/** gate: 주면 실적 조회 응답을 그 약속이 풀릴 때까지 붙든다 */
async function open(pathname, width, data, { reducedMotion = 'no-preference', gate = null, totals = null, javaScriptEnabled = true, clock = null } = {}) {
  const context = await browser.newContext({
    viewport: { width, height: 800 },
    isMobile: width < 1024,
    hasTouch: width < 1024,
    locale: 'ko-KR',
    timezoneId: 'Asia/Seoul',
    reducedMotion,
    javaScriptEnabled,
  });
  await context.route('**/rest/v1/**', async (route) => {
    const req = route.request();
    if (req.url().includes('/rest/v1/result_')) await (gate ?? Promise.resolve());
    // totals: 합계 보기 응답을 직접 준다(네 · 다섯 · 여섯 자리 수를 줄 수만큼 만들지 않고 — 보기와 같은 칸)
    if (totals && req.url().includes('/rest/v1/result_entry_totals?')) return route.fulfill({ status: 200, headers: { 'content-type': 'application/json' }, body: JSON.stringify(totals) });
    const r = answer(req.url(), data, { method: req.method(), accept: req.headers().accept ?? '', prefer: req.headers().prefer ?? '' });
    return route.fulfill({ status: r.status, headers: { 'content-type': 'application/json', ...r.headers }, body: r.json === undefined ? '' : JSON.stringify(r.json) });
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text());
  });
  if (clock) await page.clock.install({ time: new Date(clock) });
  await page.goto(BASE + pathname);
  await page.waitForLoadState('load');
  if (javaScriptEnabled) await firstScreenLaid(page);
  return { page, context, errors };
}

/** 칸 배치 재기: 칸마다 위치 · 너비 · 왼쪽/아래 선 두께 · 칸 밖으로 나간 글자 */
function measure(page, cellSel) {
  return page.evaluate((sel) => {
    const cells = [...document.querySelectorAll(sel)];
    const grid = cells[0]?.parentElement?.getBoundingClientRect();
    return {
      overflowX: document.documentElement.scrollWidth - window.innerWidth,
      gridWidth: grid?.width ?? 0,
      cells: cells.map((el) => {
        const r = el.getBoundingClientRect();
        const cs = getComputedStyle(el);
        // 보이는 글자 조각(자식 없는 요소, 화면 읽기용 .sr-only 빼고)이 칸 경계를 넘는지, 칸 자체가 넘치는지
        const texts = [...el.querySelectorAll('*')].filter((t) => t.childElementCount === 0 && t.textContent.trim() && t.getClientRects().length > 0 && !t.closest('.sr-only'));
        const out = texts.filter((t) => {
          const tr = t.getBoundingClientRect();
          return tr.right > r.right + 0.5 || tr.left < r.left - 0.5;
        });
        return {
          top: Math.round(r.top),
          width: r.width,
          bl: parseFloat(cs.borderLeftWidth),
          bb: parseFloat(cs.borderBottomWidth),
          clipped: out.map((t) => t.textContent.trim()),
          scroll: el.scrollWidth - el.clientWidth,
          text: el.innerText.replace(/\s+/g, ' ').trim(),
        };
      }),
    };
  }, cellSel);
}

/**
 * 배치 기준 검사. 센터 숫자판(바꾸지 않음)은 휴대폰이 두 칸 격자라 edges=false(선 검사 뺌) · fillMobile=false(홀수 칸 줄의 빈 반쪽 허용).
 */
function assertLayout(m, n, width, label, { mobileRows = MOBILE_ROWS[n], edges = true, fillMobile = true } = {}) {
  const at = `${label} · 칸 ${n} · ${width}px`;
  assert.equal(m.cells.length, n, `${at}: 칸 수`);
  assert.ok(m.overflowX <= 0, `${at}: 가로 넘침 ${m.overflowX}px`);
  for (const c of m.cells) {
    assert.deepEqual(c.clipped, [], `${at}: 칸 밖으로 나간 글자 (${c.text})`);
    assert.ok(c.scroll <= 0, `${at}: 칸 안 넘침 ${c.scroll}px (${c.text})`);
  }
  const rowsOf = [];
  for (const c of m.cells) {
    const last = rowsOf.at(-1);
    if (last && Math.abs(last[0].top - c.top) <= 1) last.push(c);
    else rowsOf.push([c]);
  }
  const expected = width >= 768 ? [n] : mobileRows;
  assert.deepEqual(rowsOf.map((r) => r.length), expected, `${at}: 줄마다 칸 수 ${JSON.stringify(m.cells.map((c) => c.top))}`);
  for (const r of rowsOf) {
    const w = r[0].width;
    assert.ok(r.every((c) => Math.abs(c.width - w) <= 1), `${at}: 같은 줄 칸 너비가 다름 ${r.map((c) => c.width.toFixed(1))}`);
    const sum = r.reduce((s, c) => s + c.width, 0);
    if (width >= 768 || fillMobile) assert.ok(Math.abs(sum - m.gridWidth) <= 2, `${at}: 줄을 합친 너비 ${sum.toFixed(1)} ≠ 판 ${m.gridWidth.toFixed(1)}(빈 칸)`);
    if (edges) {
      assert.deepEqual(
        r.map((c) => c.bl),
        r.map((_, i) => (i === 0 ? 0 : 1)),
        `${at}: 왼쪽 선(줄 첫 칸만 없음)`,
      );
      assert.ok(r.every((c) => c.bb === 1), `${at}: 아래 선`);
    }
  }
}

const hubCells = (page) => page.locator('#results .board__stat').evaluateAll((els) => els.map((el) => `${el.querySelector('dt').innerText}=${el.querySelector('.board__fig').innerText.replace(/\s+/g, '')}`));

test('통합 메인 숫자판: 칸 1~5개 · 폭 여섯 가지 — 넓은 화면 한 줄 같은 너비, 휴대폰 3·2 / 2·2 / 3 / 2 / 1, 넘침 없음', async () => {
  for (const n of [1, 2, 3, 4, 5]) {
    const counts = HUB_SETS[n];
    for (const width of WIDTHS) {
      const { page, context, errors } = await open('/', width, tables(rows(counts)));
      await page.locator('#results').scrollIntoViewIfNeeded();
      await page.waitForFunction((k) => document.querySelectorAll('#results .board__stat').length === k && !document.querySelector('#results [data-stats]').hidden, n);
      // 숫자 세는 움직임이 끝나기를 기다린다(넘침은 끝 숫자로 잰다)
      await page.waitForFunction((want) => [...document.querySelectorAll('#results [data-num]')].map((e) => e.textContent.trim()).join(',') === want, CATS.filter((c) => counts[c]).map((c) => formatCount(counts[c])).join(','));
      assertLayout(await measure(page, '#results .board__stat'), n, width, '통합 메인');
      if ([360, 768, 1280, 1440].includes(width)) await page.locator('#results').screenshot({ path: path.join(SHOTS, `hub-${n}cells-${width}.png`) });
      assert.deepEqual(errors, []);
      await context.close();
    }
  }
});

test('통합 메인 숫자판: 이름 · 단위 · 순서는 공용 구분 그대로, 휴대폰은 짧은 이름 · 1024px 이상 긴 이름', async () => {
  const counts = HUB_SETS[5];
  const a = await open('/', 390, tables(rows(counts)));
  await a.page.locator('#results').scrollIntoViewIfNeeded();
  await a.page.waitForFunction(() => document.querySelector('#results [data-cat="gifted_school"] [data-num]')?.textContent.trim() === '1,234');
  await a.page.waitForFunction(() => document.querySelector('#results [data-cat="contest"] [data-num]')?.textContent.trim() === '133');
  assert.deepEqual(await hubCells(a.page), ['영재학교=1,234명', '과학고=610명', '자사·외·국제고=153명', '영재교육원=2,048명', '경시대회=133건']);
  await a.context.close();
  const b = await open('/', 1280, tables(rows(counts)));
  await b.page.locator('#results').scrollIntoViewIfNeeded();
  await b.page.waitForFunction(() => document.querySelector('#results [data-cat="contest"] [data-num]')?.textContent.trim() === '133');
  assert.deepEqual((await hubCells(b.page)).map((s) => s.split('=')[0]), ['영재학교', '과학고', '자사고·외고·국제고', '영재교육원', '경시대회']);
  await b.context.close();
});

test('통합 메인 숫자판: 다시 읽은 자료에 새로 0 이 아닌 구분이 생기면 칸이 생긴다', async () => {
  let release;
  const gate = new Promise((r) => (release = r));
  // 빌드 때 그린 칸(가짜 빌드 자료 다섯 구분)에서 경시대회 칸을 지운 뒤 다시 읽기를 풀어 준다 → 다시 그려 칸이 생겨야 한다
  const { page, context, errors } = await open('/', 390, tables(rows({ gifted_school: 3, contest: 7 })), { gate });
  await page.evaluate(() => document.querySelectorAll('#results .board__stat:not([data-cat="gifted_school"])').forEach((el) => el.remove()));
  assert.equal(await page.locator('#results .board__stat').count(), 1);
  release();
  await page.locator('#results').scrollIntoViewIfNeeded();
  await page.waitForFunction(() => document.querySelectorAll('#results .board__stat').length === 2);
  await page.waitForFunction(() => document.querySelector('#results [data-cat="contest"] [data-num]')?.textContent.trim() === '7');
  assert.deepEqual(await hubCells(page), ['영재학교=3명', '경시대회=7건']);
  assertLayout(await measure(page, '#results .board__stat'), 2, 390, '통합 메인(새 칸)');
  assert.deepEqual(errors, []);
  await context.close();
});

test('통합 메인 숫자판: 숫자 세는 움직임이 그대로 돈다 · 움직임 끔이면 바로 끝 숫자', async () => {
  // 빌드 때와 같은 자료(다시 그리지 않음) — 움직임이 칸을 0 부터 센다
  const same = FAKE_TABLES;
  const { page, context, errors } = await open('/', 1280, same);
  const seen = new Set();
  const poll = setInterval(() => {
    void page
      .evaluate(() => document.querySelector('#results [data-cat="gifted_school"] [data-num]')?.textContent.trim())
      .then((t) => t && seen.add(t))
      .catch(() => {});
  }, 25);
  for (let i = 0; i < 40; i += 1) {
    await page.mouse.wheel(0, 120);
    await page.waitForTimeout(40);
    if (await page.evaluate(() => document.querySelector('#results').getBoundingClientRect().top < window.innerHeight * 0.6)) break;
  }
  await page.waitForTimeout(2500);
  clearInterval(poll);
  assert.equal(await page.locator('#results [data-cat="gifted_school"] [data-num]').textContent(), '6');
  assert.ok([...seen].some((t) => Number(t) < 6), `세는 중간 숫자가 보여야 함: ${[...seen]}`);
  assert.equal(await page.locator('#results [data-cat="gifted_school"] [data-num]').evaluate((e) => getComputedStyle(e).opacity), '1');
  assert.deepEqual(errors, []);
  await context.close();

  const r = await open('/', 1280, same, { reducedMotion: 'reduce' });
  for (let i = 0; i < 20; i += 1) await r.page.mouse.wheel(0, 200);
  await r.page.locator('#results').scrollIntoViewIfNeeded();
  await r.page.waitForTimeout(800);
  assert.deepEqual(await hubCells(r.page), ['영재학교=6명', '과학고=4명', '자사고·외고·국제고=2명', '영재교육원=3명', '경시대회=2건']);
  assert.deepEqual(await r.page.locator('#results [data-num]').evaluateAll((els) => els.map((e) => getComputedStyle(e).opacity)), ['1', '1', '1', '1', '1']);
  await r.context.close();
});

/** /results/ 다시 그린 뒤 큰 합계 숫자가 want(구분 순 숫자 목록)가 되기를 기다린다(빌드 때 그린 칸과 칸 수가 같아도 다시 그린 뒤를 잰다) */
async function resTotals(page, want) {
  await page.locator('#results').scrollIntoViewIfNeeded();
  await page.waitForFunction((w) => [...document.querySelectorAll('[data-res-totals] .board__num')].map((e) => e.textContent).join(',') === w, want.join(','));
}

const nums = (counts) => CATS.filter((c) => counts[c]).map((c) => counts[c]);

test('/results/ 큰 합계: 칸 1~5개 · 폭 여섯 가지 — 넓은 화면 한 줄 같은 너비, 휴대폰 3·2 / 2·2 / 3 / 2 / 1, 넘침 없음', async () => {
  for (const n of [1, 2, 3, 4, 5]) {
    for (const width of WIDTHS) {
      const { page, context, errors } = await open('/results/', width, tables(rows(RESULTS_SETS[n])));
      await resTotals(page, nums(RESULTS_SETS[n]));
      assertLayout(await measure(page, '[data-res-totals] > div'), n, width, '/results/');
      if (width === 360 || width === 1280) await page.locator('[data-res-totals]').screenshot({ path: path.join(SHOTS, `results-${n}cells-${width}.png`) });
      assert.deepEqual(errors, []);
      await context.close();
    }
  }
});

test('/results/ 큰 합계: 기간 버튼으로 칸 수가 바뀌어도(다시 그린 뒤) 같은 규칙', async () => {
  // 역대 누적 5칸 → 2027학년도 4칸(경시대회는 2026 만) → 2026학년도 2칸
  const year = (c, i) => (c === 'contest' ? 2026 : c === 'science_hs' && i % 2 ? 2026 : 2027);
  const settings = [{ scope: 'all', year_view: true, periods: ['this_year', 'last_year'], current_year: 2027, range_from: null, updated_at: new Date().toISOString(), updated_by: null }];
  const data = tables(rows(RESULTS_SETS[5], 'songdo', year), settings);
  for (const width of WIDTHS) {
    const { page, context, errors } = await open('/results/', width, data);
    await page.locator('#results').scrollIntoViewIfNeeded();
    await page.locator('button[data-period="this_year"]').waitFor();
    await resTotals(page, [61, 15, 9, 153, 133]);
    assertLayout(await measure(page, '[data-res-totals] > div'), 5, width, '/results/ 역대 누적');
    await page.locator('button[data-period="this_year"]').click();
    await resTotals(page, [61, 8, 9, 153]);
    assertLayout(await measure(page, '[data-res-totals] > div'), 4, width, '/results/ 2027학년도');
    await page.locator('button[data-period="last_year"]').click();
    await resTotals(page, [7, 133]);
    assertLayout(await measure(page, '[data-res-totals] > div'), 2, width, '/results/ 2026학년도');
    await page.locator('button[data-period="all"]').click();
    await resTotals(page, [61, 15, 9, 153, 133]);
    assertLayout(await measure(page, '[data-res-totals] > div'), 5, width, '/results/ 다시 역대 누적');
    assert.deepEqual(errors, []);
    await context.close();
  }
});

test('센터 메인 일정 한 줄(통합 점검 2 6-1): 실적 머리 위 · 건수 없음(빌드 때 센 숫자가 관리자 마감 · 새 공개와 어긋나지 않게, PR #279 채점 권고 2) · 그 센터 공지사항 목록의 설명회·간담회·행사로 · 44px · 마감이 남아 있으면 그대로, 모두 지나면 줄도 틈도 없음 · 스크립트 끔에도 보임 (360 · 1280)', async () => {
  const line = '#results .cres__events';
  for (const width of [360, 1280]) {
    const { page, context, errors } = await open('/songdo/', width, FAKE_TABLES);
    assert.equal(await page.locator(line).isVisible(), true, `${width}: 일정 줄이 보여야 함`);
    const ends = JSON.parse(await page.locator(line).getAttribute('data-open-events'));
    assert.ok(ends.length >= 1);
    assert.equal((await page.locator(`${line} a`).innerText()).replace(/\s+/g, ' ').trim(), '신청 받는 설명회·간담회·행사 보기 →');
    assert.equal(await page.locator(`${line} [data-open-count]`).count(), 0, '건수 칸 없음');
    assert.equal(await page.locator(`${line} a`).getAttribute('href'), '/songdo/notices/?kind=events');
    const pos = await page.evaluate((sel) => {
      const a = document.querySelector(`${sel} a`).getBoundingClientRect();
      const head = document.querySelector('#results .board__head').getBoundingClientRect();
      return { h: Math.round(a.height), above: a.bottom <= head.top, sw: document.documentElement.scrollWidth };
    }, line);
    assert.ok(pos.h >= 44, `${width}: 누르는 높이 ${pos.h}`);
    assert.equal(pos.above, true, '실적 머리 위');
    assert.equal(pos.sw, width, '가로 넘침');
    assert.deepEqual(errors, []);
    await context.close();

    // 첫 마감만 지난 시각: 남은 일정이 있으니 줄은 그대로 · 모두 지난 시각: 줄이 숨고 실적 머리 위치는 줄이 없던 센터와 같다
    if (ends.length >= 2) {
      const one = await open('/songdo/', width, FAKE_TABLES, { clock: ends[0] + 1000 });
      assert.equal(await one.page.locator(line).isVisible(), true, `${width}: 남은 일정이 있으면 줄은 그대로`);
      await one.context.close();
    }
    const gone = await open('/songdo/', width, FAKE_TABLES, { clock: ends[ends.length - 1] + 1000 });
    assert.equal(await gone.page.locator(line).isVisible(), false, `${width}: 신청 받는 일정이 없으면 줄이 없어야 함`);
    const gap = await gone.page.evaluate(() => document.querySelector('#results .board__head').getBoundingClientRect().top - document.querySelector('#results').getBoundingClientRect().top);
    const padTop = await gone.page.evaluate(() => parseFloat(getComputedStyle(document.querySelector('#results')).paddingTop));
    assert.ok(Math.abs(gap - padTop) <= 1, `${width}: 줄이 숨었는데 틈이 남음(머리까지 ${gap}px, 위 여백 ${padTop}px)`);
    await gone.context.close();

    const nojs = await open('/songdo/', width, FAKE_TABLES, { javaScriptEnabled: false });
    assert.equal(await nojs.page.locator(line).isVisible(), true, '스크립트 끔: 빌드 때 그린 줄');
    await nojs.context.close();
  }
});

test('센터 페이지 숫자판 = 통합 꼴(채점 #138 R1): 칸 2 · 3 · 4 · 5개 넓은 화면 한 줄 같은 너비, 휴대폰 3·2 / 2·2 / 3 / 2, 넘침 없음', async () => {
  for (const n of [2, 3, 4, 5]) {
    const counts = RESULTS_SETS[n];
    for (const width of WIDTHS) {
      const { page, context, errors } = await open('/songdo/', width, tables(rows(counts, 'songdo')));
      await page.locator('#results').scrollIntoViewIfNeeded();
      await page.waitForFunction((k) => document.querySelector('[data-center-results][data-loaded]') && document.querySelectorAll('[data-center-results] .board__stat').length === k, n);
      assertLayout(await measure(page, '[data-center-results] .board__stat'), n, width, '센터 페이지');
      assert.deepEqual(errors, []);
      await context.close();
    }
  }
});

// ── 긴 숫자(네 · 다섯 · 여섯 자리) — 칸 폭에 맞춰 줄어드는 숫자 · 천 단위 쉼표 · 화면 읽기 ──────────────

const LONG_WIDTHS = [360, 390, 430, 767, 768, 1024, 1280, 1440];
const LONG_VALUES = [999, 1234, 12345, 123456];
/** 칸 수별 구분(긴 이름 자사고·외고·국제고가 든 3칸 · 5칸 포함) */
const LONG_CATS = {
  1: ['gifted_center'],
  2: ['gifted_school', 'science_hs'],
  3: ['gifted_school', 'elite_hs', 'contest'],
  4: ['gifted_school', 'science_hs', 'gifted_center', 'contest'],
  5: CATS,
};
/** 고치기 전 숫자 크기(px) — 세 자리 이하는 이 크기 그대로여야 한다 */
const BEFORE_PX = {
  results: (w, n) => BEFORE_PX.hub(w, n), // /results/ 큰 합계도 같은 부품(채점 #138 남은 것 3)
  center: (w, n) => BEFORE_PX.hub(w, n), // 센터 숫자판은 통합 꼴(채점 #138 R1)
  hub: (w, n) => (w < 768 ? (n === 3 || n === 5 ? 28 : 40) : w < 1024 ? 34 : w < 1280 ? 44 : 52),
};
const BOARDS = {
  hub: { path: '/', cell: '#results .board__stat', num: '.board__num', fig: '.board__fig', unit: '.board__unit', scope: 'all' },
  center: { path: '/songdo/', cell: '[data-center-results] .board__stat', num: '.board__num', fig: '.board__fig', unit: '.board__unit', scope: 'songdo' },
  results: { path: '/results/', cell: '[data-res-totals] > div', num: '.board__num', fig: '.board__fig', unit: '.board__unit', scope: 'all' },
};
/** 긴 숫자 결과(보고용): 판 · 폭 · 값 → 가장 큰 넘침 px */
const longReport = [];

/** 합계 보기 줄(통합 · 송도 모두): 고른 구분마다 v */
const totalsOf = (cats, v) => ['all', 'songdo'].flatMap((scope) => cats.map((category) => ({ scope, category, school_year: 2027, year_before: false, n: v })));

/** 숫자 · 단위 넘침 재기: 칸 오른쪽 · 왼쪽 경계를 넘은 px(겹침 포함) · 칸 안 넘침 · 페이지 가로 넘침 · 숫자 크기 */
function measureLong(page, board) {
  return page.evaluate(({ cell, num, fig, unit }) => {
    const cells = [...document.querySelectorAll(cell)];
    return {
      overflowX: document.documentElement.scrollWidth - window.innerWidth,
      cells: cells.map((el) => {
        const r = el.getBoundingClientRect();
        const leaves = [...el.querySelectorAll('*')].filter((t) => t.childElementCount === 0 && t.textContent.trim() && t.getClientRects().length > 0 && !t.closest('.sr-only'));
        const over = Math.max(0, ...leaves.map((t) => Math.max(t.getBoundingClientRect().right - r.right, r.left - t.getBoundingClientRect().left)), el.scrollWidth - el.clientWidth);
        const n = el.querySelector(num);
        const u = el.querySelector(unit).getBoundingClientRect();
        // 단위 오른쪽 숨 쉴 틈: 단위가 숫자 옆에 있으면 칸 오른쪽 끝까지, 아랫줄로 내려갔으면 null
        const gap = u.top >= n.getBoundingClientRect().bottom - 1 ? null : r.right - u.right;
        return { top: Math.round(r.top), width: r.width, over, gap, px: parseFloat(getComputedStyle(n).fontSize), text: el.querySelector(fig).innerText.replace(/\s+/g, '') };
      }),
    };
  }, board);
}

function assertLong(m, kind, n, width, v) {
  const at = `${kind} · 칸 ${n} · ${width}px · ${formatCount(v)}`;
  const over = Math.max(m.overflowX, ...m.cells.map((c) => c.over));
  longReport.push({ kind, n, width, value: formatCount(v), over: Math.round(over * 10) / 10, px: m.cells.map((c) => c.px), gap: m.cells.map((c) => (c.gap === null ? null : Math.round(c.gap * 10) / 10)) });
  assert.equal(m.cells.length, n, `${at}: 칸 수`);
  assert.ok(m.overflowX <= 0, `${at}: 페이지 가로 넘침 ${m.overflowX}px`);
  for (const c of m.cells) {
    assert.ok(c.over <= 0.5, `${at}: 숫자 · 단위가 칸 밖으로 ${c.over.toFixed(1)}px (${c.text})`);
    assert.equal(c.text, `${formatCount(v)}${c.text.endsWith('건') ? '건' : '명'}`, `${at}: 숫자 글자`);
    if (width < 768) assert.ok(c.px >= 20, `${at}: 휴대폰 숫자 ${c.px}px < 20px`);
    // 줄어든 숫자(20px 바닥 위)는 단위 오른쪽에 4px 이상 틈(칸 금 · 판 끝에 붙지 않게)
    if (c.px > 20.5 && c.px < BEFORE_PX[kind](width, n) - 0.5 && c.gap !== null) assert.ok(c.gap >= 4, `${at}: 단위 오른쪽 틈 ${c.gap.toFixed(1)}px < 4px (${c.text})`);
  }
  if (width >= 768) {
    assert.equal(new Set(m.cells.map((c) => c.top)).size, 1, `${at}: 한 줄`);
    assert.ok(m.cells.every((c) => Math.abs(c.width - m.cells[0].width) <= 1), `${at}: 칸 폭`);
  }
  // 세 자리 이하는 고치기 전과 같은 크기
  if (v < 1000) assert.deepEqual(m.cells.map((c) => c.px), m.cells.map(() => BEFORE_PX[kind](width, n)), `${at}: 세 자리 숫자 크기가 바뀜`);
}

for (const kind of ['hub', 'center']) {
  test(`긴 숫자 ${kind === 'hub' ? '통합 메인' : '센터 페이지'} 숫자판: 칸 1~5 × 999 · 1,234 · 12,345 · 123,456 × 폭 8 — 넘침 · 겹침 · 가로 넘침 0, 넓은 화면 한 줄, 세 자리 크기 그대로`, async () => {
    const board = BOARDS[kind];
    for (const n of [1, 2, 3, 4, 5]) {
      for (const v of LONG_VALUES) {
        for (const width of LONG_WIDTHS) {
          const { page, context, errors } = await open(board.path, width, tables([]), { reducedMotion: 'reduce', totals: totalsOf(LONG_CATS[n], v) });
          await page.locator('#results').scrollIntoViewIfNeeded();
          const want = formatCount(v);
          await page.waitForFunction(
            ({ cell, num, k, want }) => {
              const els = [...document.querySelectorAll(cell)];
              return els.length === k && els.every((e) => e.querySelector(num)?.textContent === want);
            },
            { cell: board.cell, num: board.num, k: n, want },
          );
          assertLong(await measureLong(page, board), kind, n, width, v);
          if (n === 5 && (v === 1234 || v === 12345) && [360, 768, 1024, 1280].includes(width)) {
            await mkdir(path.join(SHOTS, 'long'), { recursive: true });
            await page.locator('#results').screenshot({ path: path.join(SHOTS, 'long', `${kind}-${want.replace(',', '')}-${width}.png`) });
          }
          assert.deepEqual(errors, []);
          await context.close();
        }
      }
    }
  });
}

test('긴 숫자 /results/ 큰 합계: 칸 1~5 × 999 · 1,234 · 12,345 · 123,456 × 폭 8 — 넘침 · 겹침 · 가로 넘침 0, 넓은 화면 한 줄, 세 자리 크기 그대로', async () => {
  // /results/ 숫자는 공개 줄을 직접 센다(줄을 모두 그림). 여섯 자리 수만큼 줄을 만들 수 없어, 실제로 그린 칸의 숫자 글자와 --num-em 을
  // 그리기 함수와 같은 함수(formatCount · countEm, 판의 --num-em-max 도)로 바꿔 CSS 규칙을 잰다. 실제 그리기의 쉼표는 아래 1,234줄 시험이 본다.
  const board = BOARDS.results;
  for (const n of [1, 2, 3, 4, 5]) {
    const counts = Object.fromEntries(LONG_CATS[n].map((c) => [c, 3]));
    for (const width of LONG_WIDTHS) {
      const { page, context, errors } = await open('/results/', width, tables(rows(counts)));
      await resTotals(page, LONG_CATS[n].map(() => 3));
      for (const v of LONG_VALUES) {
        const text = formatCount(v);
        await page.evaluate(
          ({ text, em }) => {
            document.querySelector('[data-res-totals]').style.setProperty('--num-em-max', String(em));
            for (const fig of document.querySelectorAll('[data-res-totals] .board__fig')) {
              fig.style.setProperty('--num-em', String(em));
              fig.querySelector('.board__num').textContent = text;
            }
          },
          { text, em: countEm(text) },
        );
        assertLong(await measureLong(page, board), 'results', n, width, v);
        if (n === 5 && (v === 1234 || v === 12345) && [360, 768, 1024, 1280].includes(width)) {
          await mkdir(path.join(SHOTS, 'long'), { recursive: true });
          await page.locator('[data-res-totals]').screenshot({ path: path.join(SHOTS, 'long', `results-${text.replace(',', '')}-${width}.png`) });
        }
      }
      assert.deepEqual(errors, []);
      await context.close();
    }
  }
  await mkdir(SHOTS, { recursive: true });
  await writeFile(path.join(SHOTS, 'long-report.json'), JSON.stringify(longReport, null, 1));
});

test('/results/ 실제 그리기: 1,234줄이면 "1,234명"(천 단위 쉼표) · 화면 읽기 끝값도 같은 꼴', async () => {
  const { page, context, errors } = await open('/results/', 768, tables(rows({ gifted_school: 1234, contest: 7 })));
  await resTotals(page, ['1,234', '7']);
  assert.deepEqual(await page.locator('[data-res-totals] .sr-only').allTextContents(), ['1,234명', '7건']);
  const m = await measureLong(page, BOARDS.results);
  assert.deepEqual(m.cells.map((c) => c.text), ['1,234명', '7건']);
  assert.ok(m.overflowX <= 0 && m.cells.every((c) => c.over <= 0.5), JSON.stringify(m));
  assert.deepEqual(errors, []);
  await context.close();
});

test('숫자 세기: 쉼표 꼴로 세고(0 … 999 … 1,234) 끝값 정확 · 세는 동안 단위가 움직이지 않음 · 화면 읽기 도구에는 끝값만 한 번', async () => {
  let release;
  const gate = new Promise((r) => (release = r));
  // 빌드 때 칸(가짜 빌드 자료 6 · 4 · 2 · 3 · 2)의 영재학교를 1,234 로 바꾸고, 다시 읽기도 같은 값을 돌려줘 다시 그리지 않게 한다
  // → 움직임이 1,234 를 0 부터 센다
  const totals = [
    ['gifted_school', 1234],
    ['science_hs', 4],
    ['elite_hs', 2],
    ['gifted_center', 3],
    ['contest', 2],
  ].map(([category, n]) => ({ scope: 'all', category, school_year: 2027, year_before: false, n }));
  const { page, context, errors } = await open('/', 1280, FAKE_TABLES, { gate, totals });
  await page.evaluate(
    ({ em }) => {
      const cell = document.querySelector('#results [data-cat="gifted_school"]');
      cell.querySelector('.board__fig').style.setProperty('--num-em', String(em));
      cell.querySelector('[data-num]').textContent = '1,234';
      cell.querySelector('.sr-only').textContent = '1,234명';
    },
    { em: countEm('1,234') },
  );
  release();
  const samples = [];
  const aria = [];
  let stop = false;
  const sampling = (async () => {
    while (!stop) {
      const s = await page
        .evaluate(() => {
          const c = document.querySelector('#results [data-cat="gifted_school"]');
          return { t: c.querySelector('[data-num]').textContent, unitLeft: c.querySelector('.board__unit').getBoundingClientRect().left };
        })
        .catch(() => null);
      if (s) samples.push(s);
      const snap = await page.locator('#results dl').ariaSnapshot().catch(() => null);
      if (snap) aria.push(snap);
      await page.waitForTimeout(20);
    }
  })();
  for (let i = 0; i < 40; i += 1) {
    await page.mouse.wheel(0, 120);
    await page.waitForTimeout(40);
    if (await page.evaluate(() => document.querySelector('#results').getBoundingClientRect().top < window.innerHeight * 0.6)) break;
  }
  await page.waitForTimeout(2500);
  stop = true;
  await sampling;
  const texts = samples.map((s) => s.t);
  assert.equal(texts.at(-1), '1,234', '끝값');
  const middle = texts.filter((t) => t !== '1,234');
  assert.ok(middle.length > 0, `세는 중간 숫자가 보여야 함: ${[...new Set(texts)]}`);
  assert.ok(texts.every((t) => /^\d{1,3}(,\d{3})*$/.test(t)), `쉼표 꼴이 아닌 중간 숫자: ${texts.filter((t) => !/^\d{1,3}(,\d{3})*$/.test(t))}`);
  assert.ok(middle.some((t) => t.includes(',')), `1,000 넘는 중간 숫자도 쉼표 꼴: ${[...new Set(middle)]}`);
  // 단위 위치는 세는 내내 같다(숫자 칸 최소 폭 = 끝값 폭)
  const lefts = [...new Set(samples.map((s) => Math.round(s.unitLeft * 10) / 10))];
  assert.ok(Math.max(...lefts) - Math.min(...lefts) <= 0.5, `단위가 움직임: ${lefts}`);
  // 접근성 트리: 늘 끝값만, 한 번씩(중간 값 없음)
  for (const snap of aria) {
    const tokens = snap.match(/\d[\d,]*\s*[명건]/g) ?? [];
    assert.deepEqual(tokens.map((t) => t.replace(/\s/g, '')), ['1,234명', '4명', '2명', '3명', '2건'], `접근성 트리:\n${snap}`);
  }
  assert.ok(aria.length > 3);
  assert.deepEqual(errors, []);
  await context.close();
});

test('화면 읽기: 움직임 줄이기 · 자바스크립트 끔에서도 숫자판마다 끝값이 한 번씩만', async () => {
  for (const [label, opts] of [
    ['움직임 줄이기', { reducedMotion: 'reduce' }],
    ['자바스크립트 끔', { javaScriptEnabled: false }],
  ]) {
    for (const [kind, path_, sel] of [
      ['통합 메인', '/', '#results dl'],
      ['/results/', '/results/', '[data-res-totals]'],
      ['센터', '/songdo/', '[data-center-results] dl'],
    ]) {
      const { page, context } = await open(path_, 1280, FAKE_TABLES, opts);
      await page.locator(sel).scrollIntoViewIfNeeded();
      await page.waitForTimeout(600);
      const snap = await page.locator(sel).ariaSnapshot();
      const tokens = (snap.match(/\d[\d,]*\s*[명건]/g) ?? []).map((t) => t.replace(/\s/g, ''));
      const visible = await page.locator(`${sel} [aria-hidden="true"]`).evaluateAll((els) => els.map((e) => e.textContent));
      assert.equal(tokens.length, visible.length, `${label} · ${kind}: 끝값 수 ${tokens} / 칸 ${visible}`);
      assert.deepEqual(tokens, visible, `${label} · ${kind}: 접근성 트리 = 보이는 끝값, 한 번씩`);
      await context.close();
    }
  }
});

// ── 마지막 다듬기(2차 채점 2026-12-11): cqi 모르는 브라우저 · 한 판 숫자 높이 ──────────────

test('cqi 를 모르는 브라우저: clamp(… cqi …) 줄을 지운 스타일에서도 큰 숫자는 원래 크기(--fit-max)', async () => {
  for (const [kind, path_, n] of [
    ['hub', '/', 5],
    ['results', '/results/', 5],
    ['center', '/songdo/', 4],
  ]) {
    const board = BOARDS[kind];
    for (const width of [360, 1280]) {
      const { page, context, errors } = await open(path_, width, FAKE_TABLES, { reducedMotion: 'reduce' });
      await page.locator('#results').scrollIntoViewIfNeeded();
      await page.waitForFunction(({ cell, k }) => document.querySelectorAll(cell).length === k, { cell: board.cell, k: n });
      await page.waitForTimeout(300);
      // 페이지의 CSS 원문에서 cqi 가 든 font-size 선언만 지워 다시 넣는다(cqi 를 모르는 엔진이 그 줄을 버리는 것과 같다)
      const removed = await page.evaluate(async () => {
        let count = 0;
        const strip = (t) =>
          t.replace(/font-size:\s*clamp\([^;{}]*cqi[^;{}]*;?/g, () => {
            count += 1;
            return '';
          });
        for (const s of document.querySelectorAll('style')) s.textContent = strip(s.textContent);
        for (const l of [...document.querySelectorAll('link[rel="stylesheet"]')]) {
          const st = document.createElement('style');
          st.textContent = strip(await (await fetch(l.href)).text());
          l.after(st);
          l.remove();
        }
        return count;
      });
      assert.ok(removed >= 1, `${kind} ${width}: 지운 cqi 선언이 없음`);
      const px = await page.locator(`${board.cell} ${board.num}`).evaluateAll((els) => els.map((e) => parseFloat(getComputedStyle(e).fontSize)));
      assert.deepEqual(px, px.map(() => BEFORE_PX[kind](width, n)), `${kind} ${width}: cqi 없이 숫자 크기`);
      assert.deepEqual(errors, []);
      await context.close();
    }
  }
});

/** 한 판의 숫자 윗선: 줄(칸 위치)마다 숫자 윗선이 같은지 */
const ALIGN_CATS = { 5: CATS, 4: ['gifted_school', 'elite_hs', 'gifted_center', 'contest'], 2: ['elite_hs', 'contest'] };
const alignReport = [];

test('한 판의 숫자는 같은 높이: 다섯 · 네 · 두 칸(긴 이름 자사고·외고·국제고 포함) × 360 · 768 · 1024 · 1280 — 세 숫자판', async () => {
  for (const kind of ['center', 'hub', 'results']) {
    const board = BOARDS[kind];
    for (const n of [5, 4, 2]) {
      for (const width of [360, 768, 1024, 1280]) {
        const cats = ALIGN_CATS[n];
        const opened =
          kind === 'results'
            ? await open('/results/', width, tables(rows(Object.fromEntries(cats.map((c) => [c, 3])))))
            : await open(board.path, width, tables([]), { reducedMotion: 'reduce', totals: totalsOf(cats, 153) });
        const { page, context, errors } = opened;
        await page.locator('#results').scrollIntoViewIfNeeded();
        const want = kind === 'results' ? '3' : '153';
        await page.waitForFunction(
          ({ cell, num, k, want }) => {
            const els = [...document.querySelectorAll(cell)];
            return els.length === k && els.every((e) => e.querySelector(num)?.textContent === want);
          },
          { cell: board.cell, num: board.num, k: n, want },
        );
        const cells = await page.locator(board.cell).evaluateAll(
          (els, num) =>
            els.map((el) => ({
              row: Math.round(el.getBoundingClientRect().top),
              numTop: el.querySelector(num).getBoundingClientRect().top,
              labelLines: Math.round(el.querySelector('dt').getBoundingClientRect().height / parseFloat(getComputedStyle(el.querySelector('dt')).lineHeight)),
            })),
          board.num,
        );
        const rowsMap = new Map();
        for (const c of cells) rowsMap.set(c.row, [...(rowsMap.get(c.row) ?? []), c]);
        let spread = 0;
        for (const r of rowsMap.values()) spread = Math.max(spread, Math.max(...r.map((c) => c.numTop)) - Math.min(...r.map((c) => c.numTop)));
        alignReport.push({ kind, n, width, spread: Math.round(spread * 10) / 10, labelLines: cells.map((c) => c.labelLines) });
        assert.ok(spread <= 1, `${kind} · 칸 ${n} · ${width}px: 한 줄 숫자 윗선 차이 ${spread.toFixed(1)}px`);
        assert.deepEqual(errors, []);
        await context.close();
      }
    }
  }
  await mkdir(SHOTS, { recursive: true });
  await writeFile(path.join(SHOTS, 'align-report.json'), JSON.stringify(alignReport, null, 1));
});
