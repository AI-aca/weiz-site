/**
 * 센터 페이지 "데이터가 있는 상태" 시험: 실제 DB 대신 Supabase REST 요청을 가짜 응답으로 바꿔 화면을 확인한다.
 * 실제 DB 에는 아무것도 쓰지 않는다(요청은 브라우저 안에서 가로채 밖으로 나가지 않음).
 *
 * 준비: .env 에 PUBLIC_SUPABASE_URL·ANON_KEY 가 있는 상태로 npm run build (주소가 빌드에 들어가야 조회 코드가 돈다)
 * 실행: node --test src/components/center/tests/fake-data.test.mjs
 * 캡처: reports/center-fake/*.png
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
const PORT = Number(process.env.FAKE_PORT ?? 4391);
const BASE = `http://127.0.0.1:${PORT}`;
const SHOTS = path.join(ROOT, 'reports', 'center-fake');

const uuid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const day = (d) => new Date(Date.UTC(2026, 10, d, 1)).toISOString();
const future = new Date(Date.now() + 7 * 864e5).toISOString();

const DATA = {
  results: [
    { year: 2025, category: '영재학교', count: 7 },
    { year: 2026, category: '영재학교', count: 3 },
    { year: 2026, category: '과학고', count: 5 },
  ],
  courses: [
    { id: uuid(1), subject: 'math', title: '[가짜] 수학 강좌 A', target: '중2', period: '2027.01.05 ~ 02.27', schedule: '월·수 18:00', status: 'open', fee: 300000, capacity: 12 },
    { id: uuid(2), subject: 'math', title: '[가짜] 수학 강좌 B', target: '중3', period: null, schedule: null, status: 'closed', fee: null, capacity: null },
    { id: uuid(3), subject: 'science', title: '[가짜] 과학 강좌 C', target: '중1', period: '2027.01', schedule: '토 10:00', status: 'waitlist', fee: null, capacity: null },
  ],
  exam_analyses: Array.from({ length: 25 }, (_, i) => ({
    id: uuid(100 + i),
    subject: i % 2 ? 'science' : 'math',
    school: `[가짜]중${i + 1}`,
    exam: '2학기 기말',
    title: `[가짜] 내신분석 ${i + 1}`,
    published_at: day(28 - (i % 28)),
    body: '본문 첫 줄\n둘째 줄 https://example.com/doc.',
    file_url: 'https://example.com/a.pdf',
  })),
  notices: [
    { id: uuid(200), title: '<img src=x onerror="window.__xss=1">공지', created_at: day(20), pinned: false, body: '<script>window.__xss=1</script>본문' },
    { id: uuid(201), title: '[가짜] 고정 공지', created_at: day(1), pinned: true, body: '고정' },
  ],
  events: [{ id: uuid(300), title: '[가짜] 설명회', event_at: future, location: '[가짜] 3층', body: '안내 https://example.com', capacity: 30 }],
  reviews: Array.from({ length: 3 }, (_, i) => ({ id: uuid(400 + i), subject: 'math', body: `[가짜] 후기 ${i + 1}`, author_display: '[가짜] 학부모' })),
  timetables: [
    { id: uuid(500), subject: 'math', term: '[가짜] 2027 겨울학기', file_url: 'https://example.com/t.pdf', body: null, created_at: day(2) },
  ],
};

/** PostgREST 흉내: id=eq.… 필터와 offset/limit 만 처리한다. */
function respond(url) {
  const u = new URL(url);
  const table = u.pathname.split('/').pop();
  let rows = DATA[table] ?? [];
  const id = u.searchParams.get('id');
  if (id?.startsWith('eq.')) rows = rows.filter((r) => r.id === id.slice(3));
  const offset = Number(u.searchParams.get('offset') ?? 0);
  const limit = u.searchParams.has('limit') ? Number(u.searchParams.get('limit')) : rows.length;
  return rows.slice(offset, offset + limit);
}

let server;
let browser;
const requests = [];

before(async () => {
  await mkdir(SHOTS, { recursive: true });
  server = spawn(process.execPath, [path.join(ROOT, 'node_modules/astro/bin/astro.mjs'), 'preview', '--host', '127.0.0.1', '--port', String(PORT)], {
    cwd: ROOT,
    stdio: 'ignore',
  });
  for (let i = 0; i < 100; i += 1) {
    try {
      if ((await fetch(`${BASE}/songdo/`)).ok) break;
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

async function open(pathname, width = 390) {
  const context = await browser.newContext({ viewport: { width, height: 800 }, isMobile: true, hasTouch: true, locale: 'ko-KR' });
  await context.route('**/rest/v1/**', (route) => {
    requests.push(route.request().method());
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(respond(route.request().url())) });
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(BASE + pathname);
  return { page, errors, context };
}

/**
 * 섹션마다 화면 근처로 옮기고 조회 결과가 그려질 때까지 기다린다.
 * 실제 동작(src/lib/lazy-data.ts, center/lib/dom.ts whenNear): 조회 감시는 첫 화면(load · 한가해짐 · 등장 모션)이
 * 끝난 뒤 시작하고, 섹션이 화면 400px 안에 있을 때만 조회한다. 그래서 첫 화면이 끝나기 전에 맨 아래까지 훑고
 * 지나가면 위쪽 섹션은 조회되지 않는다. 사람이 읽으며 내려가는 것처럼 섹션에 머물러 결과를 기다린다.
 */
const SECTION_READY = [
  ['results', () => document.querySelector('#results .results__num')?.textContent?.trim() === '3'],
  ['courses', () => document.querySelectorAll('[data-course-list] li').length > 0],
  ['exam', () => document.querySelectorAll('[data-exam-list] li').length > 0 && document.querySelectorAll('[data-notice-list] li').length > 0],
  ['reviews', () => document.querySelectorAll('[data-review-list] li').length > 0],
];

async function scrollThrough(page) {
  await page.waitForLoadState('load');
  for (const [id, ready] of SECTION_READY) {
    await page.locator(`#${id}`).scrollIntoViewIfNeeded();
    await page.waitForFunction(ready, undefined, { timeout: 10_000 });
  }
  await page.locator('#map').scrollIntoViewIfNeeded();
}

test('센터 메인: 실적·강좌(과목 탭 공유)·내신분석·공지·후기, 관리자 입력은 글자로만', async () => {
  for (const width of [360, 390]) {
    const { page, errors, context } = await open('/songdo/', width);
    await scrollThrough(page);

    const nums = await page.locator('#results .results__num').allTextContents();
    assert.deepEqual(nums.slice(0, 4), ['3', '5', '—', '—']);
    assert.match(await page.locator('#results-title').textContent(), /2026/);

    assert.equal(await page.locator('[data-course-list] li').count(), 2);
    assert.equal(await page.locator('[data-course-list] li a').first().getAttribute('href'), `/songdo/courses/view/?id=${uuid(1)}`);
    await page.locator('#courses-tab-science').click();
    assert.equal(await page.locator('[data-course-list] li').count(), 1);
    assert.equal(await page.locator('#roadmap-tab-science').getAttribute('aria-selected'), 'true');
    assert.equal(await page.locator('#roadmap-panel-science').isVisible(), true);
    assert.equal(await page.locator('#roadmap-panel-math').isVisible(), false);

    assert.equal(await page.locator('[data-exam-list] li').count(), 3);
    assert.equal(await page.locator('[data-notice-list] li').count(), 3);
    assert.match(await page.locator('[data-notice-list] li').first().textContent(), /고정 공지/);
    assert.match(await page.locator('[data-timetable-link]').textContent(), /2027 겨울학기 전체 시간표 보기/);
    assert.equal(await page.locator('[data-review-list] li').count(), 3);

    assert.equal(await page.locator('#notice img').count(), 0, '공지 제목의 HTML 이 해석되면 안 됨');
    assert.equal(await page.evaluate(() => window.__xss), undefined);

    await page.locator('#courses').scrollIntoViewIfNeeded();
    await page.evaluate(() => document.getElementById('courses').scrollIntoView());
    await page.waitForTimeout(300);
    assert.equal(await page.locator('[data-chip="courses"]').getAttribute('aria-current'), 'true');
    assert.equal(await page.evaluate(() => localStorage.getItem('weiz.center')), 'songdo');

    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: path.join(SHOTS, `songdo-${width}.png`), fullPage: true });
    assert.deepEqual(errors, []);
    await context.close();
  }
});

test('내신분석 목록: 20개 + 더 보기 → 25개, 버튼 숨김', async () => {
  const { page, errors, context } = await open('/songdo/exams/');
  await page.waitForSelector('[data-plist-list] li');
  assert.equal(await page.locator('[data-plist-list] li').count(), 20);
  await page.locator('[data-plist-more]').click();
  await page.waitForFunction(() => document.querySelectorAll('[data-plist-list] li').length === 25);
  assert.equal(await page.locator('[data-plist-more]').isVisible(), false);
  await page.screenshot({ path: path.join(SHOTS, 'exams-390.png'), fullPage: true });
  assert.deepEqual(errors, []);
  await context.close();
});

test('설명회 글: 제목·일시·링크 자동 연결·참석 예약 버튼, 문서 제목 규칙', async () => {
  const { page, errors, context } = await open(`/songdo/news/view/?kind=event&id=${uuid(300)}`);
  await page.waitForSelector('[data-article-body]:not([hidden])');
  assert.equal(await page.locator('h1').textContent(), '[가짜] 설명회');
  assert.equal(await page.title(), '[가짜] 설명회 | 송도센터');
  assert.equal(await page.locator('[data-article-body] a').getAttribute('href'), 'https://example.com/');
  assert.equal(await page.locator('[data-event-cta]').isVisible(), true);
  await page.screenshot({ path: path.join(SHOTS, 'news-view-390.png'), fullPage: true });
  assert.deepEqual(errors, []);
  await context.close();
});

test('공지 글: 본문의 <script> 는 글자로 보인다', async () => {
  const { page, context } = await open(`/songdo/news/view/?kind=notice&id=${uuid(200)}`);
  await page.waitForSelector('[data-article-body]:not([hidden])');
  assert.match(await page.locator('[data-article-body]').textContent(), /<script>/);
  assert.equal(await page.evaluate(() => window.__xss), undefined);
  await context.close();
});

test('강좌 상세: 모집중 → 신청서 자리 + 교습비, 마감 → 상담 안내', async () => {
  const open1 = await open(`/songdo/courses/view/?id=${uuid(1)}`);
  await open1.page.waitForSelector('[data-application-slot]:not([hidden])');
  assert.equal(await open1.page.locator('[data-application-slot]').getAttribute('data-course-id'), uuid(1));
  assert.match(await open1.page.locator('[data-article-meta]').textContent(), /300,000원/);
  await open1.page.screenshot({ path: path.join(SHOTS, 'course-view-390.png'), fullPage: true });
  await open1.context.close();

  const open2 = await open(`/songdo/courses/view/?id=${uuid(2)}`);
  await open2.page.waitForSelector('[data-course-closed]:not([hidden])');
  assert.equal(await open2.page.locator('[data-application-slot]').isVisible(), false);
  assert.match(await open2.page.locator('[data-article-meta]').textContent(), /교습비 표시/);
  await open2.context.close();

  // 없는 강좌는 '글'이 아니라 '강좌'로 안내한다
  const open3 = await open(`/songdo/courses/view/?id=${uuid(999)}`);
  await open3.page.waitForSelector('[data-article-status]:not([hidden])');
  assert.match(await open3.page.locator('[data-article-status]').textContent(), /^강좌를 찾을 수 없습니다/);
  await open3.context.close();
});

test('하위 목록 로딩 안내: 받침에 맞는 조사', async () => {
  for (const [sub, text] of [
    ['news', '설명회·공지를 불러오는 중'],
    ['reviews', '수강후기를 불러오는 중'],
    ['exams', '내신분석 글을 불러오는 중'],
  ]) {
    const html = await (await fetch(`${BASE}/songdo/${sub}/`)).text();
    assert.ok(html.includes(text), `${sub}: "${text}" 없음`);
  }
});

test('없는 글·잘못된 id → 안내 문구', async () => {
  const { page, context } = await open(`/songdo/exams/view/?id=${uuid(999)}`);
  await page.waitForSelector('[data-article-status]:not([hidden])');
  assert.match(await page.locator('[data-article-status]').textContent(), /찾을 수 없습니다/);
  await page.goto(`${BASE}/songdo/exams/view/?id=1%20or%201=1`);
  await page.waitForSelector('[data-article-status]:not([hidden])');
  await context.close();
});

test('시간표: 최신 학기 제목과 PDF 링크', async () => {
  const { page, context } = await open('/songdo/timetable/');
  await page.waitForSelector('.attach--file');
  assert.match(await page.locator('[data-timetable-term]').textContent(), /2027 겨울학기/);
  assert.equal(await page.locator('.attach--file').getAttribute('href'), 'https://example.com/t.pdf');
  await context.close();
});

test('조회는 모두 GET(읽기)만', () => {
  assert.ok(requests.length > 0);
  assert.ok(requests.every((m) => m === 'GET'), `GET 외 요청: ${[...new Set(requests)]}`);
});
