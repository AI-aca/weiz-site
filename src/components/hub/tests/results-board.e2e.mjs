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
 *
 * 준비: node scripts/build-fake.mjs
 * 실행: node --test src/components/hub/tests/results-board.e2e.mjs
 * 캡처: reports/results-board/*.png (RESULTS_BOARD_SHOTS 로 바꿈)
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { answer } from '../../../../verify/fake-postgrest.mjs';
import { FAKE_TABLES } from '../../../../verify/fake-data.mjs';
import { maskName } from '../../../../verify/fake-results.mjs';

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

/** gate: 주면 실적 조회 응답을 그 약속이 풀릴 때까지 붙든다 */
async function open(pathname, width, data, { reducedMotion = 'no-preference', gate = null } = {}) {
  const context = await browser.newContext({
    viewport: { width, height: 800 },
    isMobile: width < 1024,
    hasTouch: width < 1024,
    locale: 'ko-KR',
    timezoneId: 'Asia/Seoul',
    reducedMotion,
  });
  await context.route('**/rest/v1/**', async (route) => {
    const req = route.request();
    if (req.url().includes('/rest/v1/result_')) await (gate ?? Promise.resolve());
    const r = answer(req.url(), data, { method: req.method(), accept: req.headers().accept ?? '', prefer: req.headers().prefer ?? '' });
    return route.fulfill({ status: r.status, headers: { 'content-type': 'application/json', ...r.headers }, body: r.json === undefined ? '' : JSON.stringify(r.json) });
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text());
  });
  await page.goto(BASE + pathname);
  await page.waitForLoadState('load');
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
        // 보이는 글자 조각(자식 없는 요소)이 칸 경계를 넘는지, 칸 자체가 넘치는지
        const texts = [...el.querySelectorAll('*')].filter((t) => t.childElementCount === 0 && t.textContent.trim() && t.getClientRects().length > 0);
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

const hubCells = (page) => page.locator('#results .board__stat').evaluateAll((els) => els.map((el) => `${el.querySelector('dt').innerText}=${el.querySelector('dd').innerText.replace(/\s+/g, '')}`));

test('통합 메인 숫자판: 칸 1~5개 · 폭 여섯 가지 — 넓은 화면 한 줄 같은 너비, 휴대폰 3·2 / 2·2 / 3 / 2 / 1, 넘침 없음', async () => {
  for (const n of [1, 2, 3, 4, 5]) {
    const counts = HUB_SETS[n];
    for (const width of WIDTHS) {
      const { page, context, errors } = await open('/', width, tables(rows(counts)));
      await page.locator('#results').scrollIntoViewIfNeeded();
      await page.waitForFunction((k) => document.querySelectorAll('#results .board__stat').length === k && !document.querySelector('#results [data-stats]').hidden, n);
      // 숫자 세는 움직임이 끝나기를 기다린다(넘침은 끝 숫자로 잰다)
      await page.waitForFunction((want) => [...document.querySelectorAll('#results [data-num]')].map((e) => e.textContent.trim()).join(',') === want, CATS.filter((c) => counts[c]).map((c) => String(counts[c])).join(','));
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
  await a.page.waitForFunction(() => document.querySelector('#results [data-cat="gifted_school"] [data-num]')?.textContent.trim() === '1234');
  await a.page.waitForFunction(() => document.querySelector('#results [data-cat="contest"] [data-num]')?.textContent.trim() === '133');
  assert.deepEqual(await hubCells(a.page), ['영재학교=1234명', '과학고=610명', '자사·외·국제고=153명', '영재교육원=2048명', '경시대회=133건']);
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
  await page.waitForFunction((w) => [...document.querySelectorAll('[data-res-totals] .res-tot__v')].map((e) => e.textContent).join(',') === w, want.join(','));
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

test('센터 페이지 숫자판(바꾸지 않음): 칸 2 · 3 · 4 · 5개 넓은 화면 한 줄 같은 너비 · 휴대폰 두 칸 격자 · 넘침 없음', async () => {
  for (const n of [2, 3, 4, 5]) {
    const counts = RESULTS_SETS[n];
    for (const width of WIDTHS) {
      const { page, context, errors } = await open('/songdo/', width, tables(rows(counts, 'songdo')));
      await page.locator('#results').scrollIntoViewIfNeeded();
      await page.waitForFunction((k) => document.querySelector('[data-center-results][data-loaded]') && document.querySelectorAll('[data-center-results] .cres__cell').length === k, n);
      const twoCol = Array.from({ length: Math.ceil(n / 2) }, (_, i) => Math.min(2, n - i * 2));
      assertLayout(await measure(page, '[data-center-results] .cres__cell'), n, width, '센터 페이지', { mobileRows: twoCol, edges: false, fillMobile: false });
      assert.deepEqual(errors, []);
      await context.close();
    }
  }
});
