/**
 * 예약·수강신청 양식 브라우저 시험(Playwright). Supabase 요청은 가로채서 가짜 응답을 준다(DB 에 행이 생기지 않음).
 *
 *   npm run build
 *   npx astro preview --port 4374        (다른 창)
 *   node --test src/components/forms/tests/forms.e2e.ts
 *
 * 환경변수
 *   WEIZ_BASE=http://localhost:4374   미리보기 주소
 *   WEIZ_APPLY_PATH=/경로/            ApplicationForm 이 있는 강좌 상세 경로(기본 /songdo/courses/view/).
 *                                     시험이 ?id=가짜 강좌 를 붙이고 courses 조회에 가짜 강좌를 준다(강좌 자료가 있어야 신청서가 보임).
 *   WEIZ_LIVE_INSERT=1                키보드 제출 시험만 가로채지 않고 실제 DB 에 제출(시험 행 1개, 소유자 승인 후에만)
 *
 * 3초 제출 차단은 Playwright 의 가짜 시계(page.clock)로 시간을 앞당겨 통과시킨다.
 */
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { chromium, type Browser, type Page, type Route } from 'playwright';

const BASE = process.env.WEIZ_BASE ?? 'http://localhost:4374';
const APPLY_PATH = process.env.WEIZ_APPLY_PATH ?? '/songdo/courses/view/';
const LIVE = process.env.WEIZ_LIVE_INSERT === '1';
/** 수강신청 시험용 가짜 강좌(모집중). 강좌 상세는 ?id= 와 이 자료가 있어야 신청서를 보인다. */
const FAKE_COURSE = {
  id: '00000000-0000-4000-8000-000000000101',
  subject: 'math',
  title: '[가짜] 수학 강좌',
  target: '중2',
  period: null,
  schedule: null,
  status: 'open',
  fee: null,
  capacity: null,
};

let browser: Browser;
before(async () => {
  browser = await chromium.launch();
});
after(async () => {
  await browser?.close();
});

interface Captured {
  posts: { table: string; body: Record<string, unknown> }[];
}

/**
 * Supabase REST 요청 가로채기. inquiries/course_applications POST 는 status 로 응답, events GET 은 events 로,
 * courses GET 은 courses 중 id=eq.… 에 맞는 것으로 응답.
 */
async function mockSupabase(
  page: Page,
  opts: { status?: number; events?: unknown[]; courses?: { id: string }[]; passthroughInsert?: boolean } = {},
): Promise<Captured> {
  const captured: Captured = { posts: [] };
  await page.route('**/rest/v1/**', async (route: Route) => {
    const req = route.request();
    const url = new URL(req.url());
    const table = url.pathname.split('/').pop() ?? '';
    if (req.method() === 'POST' && (table === 'inquiries' || table === 'course_applications')) {
      captured.posts.push({ table, body: req.postDataJSON() as Record<string, unknown> });
      if (opts.passthroughInsert) return route.continue();
      return route.fulfill({ status: opts.status ?? 201, body: '' });
    }
    if (req.method() === 'GET' && table === 'events') {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(opts.events ?? []) });
    }
    if (req.method() === 'GET' && table === 'courses' && opts.courses) {
      const id = url.searchParams.get('id');
      const rows = id?.startsWith('eq.') ? opts.courses.filter((c) => c.id === id.slice(3)) : opts.courses;
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(rows) });
    }
    return route.continue();
  });
  return captured;
}

async function open(): Promise<Page> {
  const context = await browser.newContext({ viewport: { width: 360, height: 780 }, locale: 'en-US' });
  const page = await context.newPage();
  await page.clock.install();
  page.on('pageerror', (err) => assert.fail(`스크립트 예외: ${err.message}`));
  return page;
}

/** Tab 만 눌러 원하는 칸까지 이동한다(키보드 조작 시험). */
async function tabTo(page: Page, selector: string, max = 60): Promise<void> {
  for (let i = 0; i < max; i += 1) {
    if (await page.evaluate((s) => document.activeElement?.matches(s) ?? false, selector)) return;
    await page.keyboard.press('Tab');
  }
  assert.fail(`Tab ${max}번 안에 ${selector} 에 닿지 못했습니다`);
}

const activeName = (page: Page) => page.evaluate(() => (document.activeElement as HTMLInputElement | null)?.name ?? '');

test('키보드만으로 예약 제출 → 접수 완료 화면', async () => {
  const page = await open();
  const captured = await mockSupabase(page, { passthroughInsert: LIVE });
  await page.goto(`${BASE}/reserve/?center=songdo&type=test`);
  await page.clock.fastForward(4_000);

  const form = '[data-booking-form]';
  await tabTo(page, `${form} [name="kind"]`);
  await tabTo(page, `${form} [name="student_name"]`);
  await page.keyboard.type(LIVE ? '[테스트] 키보드제출' : '홍길동');
  await tabTo(page, `${form} [name="school"]`);
  await page.keyboard.type(LIVE ? '[테스트]' : '송도중');
  await tabTo(page, `${form} [name="grade"]`);
  for (let i = 0; i < 4; i += 1) await page.keyboard.press('ArrowDown'); // 선택 → 초4 → 초5 → 초6 → 중1
  await tabTo(page, `${form} [name="parent_phone"]`);
  await page.keyboard.type(LIVE ? '010-0000-0000' : '010-1234-5678');
  await tabTo(page, `${form} [name="preferred_date"]`);
  await page.keyboard.type('12312026');
  await tabTo(page, `${form} [name="privacy_agreed"]`);
  await page.keyboard.press('Space');
  await tabTo(page, `${form} [data-submit]`);
  await page.keyboard.press('Enter');

  const result = page.locator('[data-booking-result]');
  await result.waitFor({ state: 'visible' });
  assert.equal(await page.evaluate(() => document.activeElement?.hasAttribute('data-booking-result')), true);
  assert.match((await result.textContent()) ?? '', /예약이 접수되었습니다\./);
  assert.match((await result.textContent()) ?? '', /송도센터에서 확인 후/);

  assert.equal(captured.posts.length, 1);
  const { table, body } = captured.posts[0];
  assert.equal(table, 'inquiries');
  assert.equal(body.center_id, 'songdo');
  assert.equal(body.kind, 'test');
  assert.equal(body.grade, '중1');
  assert.equal(body.preferred_date, '2026-12-31');
  assert.equal(body.parent_phone, LIVE ? '01000000000' : '01012345678');
  assert.equal(body.privacy_agreed, true);
  assert.ok(!('status' in body) && !('website' in body));
  await page.context().close();
});

test('빈 양식 제출: 칸 아래 오류 + 첫 오류 칸 포커스, 전송 안 함', async () => {
  const page = await open();
  const captured = await mockSupabase(page);
  await page.goto(`${BASE}/reserve/`);
  await page.clock.fastForward(4_000);
  await page.locator('[data-booking-form] [data-submit]').click();

  assert.equal(await activeName(page), 'center_id');
  assert.equal(await page.locator('[data-booking-form] [name="center_id"]').getAttribute('aria-invalid'), 'true');
  const shown = await page.locator('[data-booking-form] [data-error-for]:not([hidden])').evaluateAll((els) =>
    els.map((el) => (el as HTMLElement).dataset.errorFor),
  );
  assert.deepEqual(shown, ['center_id', 'student_name', 'school', 'grade', 'parent_phone', 'preferred_date', 'privacy_agreed']);
  assert.equal(captured.posts.length, 0);

  // 칸을 고치면 그 칸 오류가 사라진다
  await page.selectOption('[data-booking-form] [name="center_id"]', 'cheongna');
  assert.equal(await page.locator('[data-error-for="center_id"]').isHidden(), true);
  await page.context().close();
});

async function fillValid(page: Page): Promise<void> {
  const form = '[data-booking-form]';
  await page.fill(`${form} [name="student_name"]`, '홍길동');
  await page.fill(`${form} [name="school"]`, '송도중');
  await page.selectOption(`${form} [name="grade"]`, '중2');
  await page.fill(`${form} [name="parent_phone"]`, '01012345678');
  if (await page.locator(`${form} [name="preferred_date"]`).isVisible()) {
    await page.fill(`${form} [name="preferred_date"]`, '2026-12-31');
  }
  await page.check(`${form} [name="privacy_agreed"]`);
}

test('통합 양식: 센터를 바꾸면 동의문 수집 주체·방침 링크가 바뀐다', async () => {
  const page = await open();
  await mockSupabase(page);
  await page.goto(`${BASE}/reserve/`);
  const corp = page.locator('[data-booking-form] .bf-consent__corp [data-consent-corp]');
  assert.equal(await corp.textContent(), '선택한 센터의 법인');
  await page.selectOption('[data-booking-form] [name="center_id"]', 'sanbon');
  assert.match((await corp.textContent()) ?? '', /산본센터/);
  assert.equal(await page.locator('[data-consent-link]').getAttribute('href'), '/privacy/#sanbon');
  await page.context().close();
});

test('전송 실패: 안내 + 다시 누를 수 있음', async () => {
  const page = await open();
  const captured = await mockSupabase(page, { status: 500 });
  await page.goto(`${BASE}/reserve/?center=songdo`);
  await page.clock.fastForward(4_000);
  await fillValid(page);
  await page.locator('[data-booking-form] [data-submit]').click();
  await page.locator('[data-submit-error]').waitFor({ state: 'visible' });
  assert.match((await page.locator('[data-submit-error]').textContent()) ?? '', /잠시 후 다시 시도해 주세요/);
  assert.equal(await page.locator('[data-booking-form] [data-submit]').isEnabled(), true);
  assert.equal(await page.locator('[data-booking-form] [data-submit]').textContent(), '예약하기');
  assert.equal(await page.locator('[data-booking-result]').isHidden(), true);
  assert.equal(captured.posts.length, 1);
  await page.context().close();
});

test('스팸: 허니팟이 채워지면 보내지 않고 완료 화면만', async () => {
  const page = await open();
  const captured = await mockSupabase(page);
  await page.goto(`${BASE}/reserve/?center=songdo`);
  await page.clock.fastForward(4_000);
  await fillValid(page);
  await page.locator('[name="website"]').evaluate((el) => ((el as HTMLInputElement).value = 'http://spam.example'));
  await page.locator('[data-booking-form] [data-submit]').click();
  await page.locator('[data-booking-result]').waitFor({ state: 'visible' });
  assert.equal(captured.posts.length, 0);
  await page.context().close();
});

test('스팸: 진입 3초 안 제출 차단, 1분 안 재제출 차단', async () => {
  const page = await open();
  const captured = await mockSupabase(page);
  await page.goto(`${BASE}/reserve/?center=songdo`);
  await fillValid(page);
  await page.locator('[data-booking-form] [data-submit]').click();
  await page.locator('[data-form-notice]').waitFor({ state: 'visible' });
  assert.match((await page.locator('[data-form-notice]').textContent()) ?? '', /잠시 후 다시/);
  assert.equal(captured.posts.length, 0);

  await page.clock.fastForward(4_000);
  await page.locator('[data-booking-form] [data-submit]').click();
  await page.locator('[data-booking-result]').waitFor({ state: 'visible' });
  assert.equal(captured.posts.length, 1);

  // 같은 브라우저에서 다시 열어 바로(1분 안) 제출
  await page.goto(`${BASE}/reserve/?center=songdo`);
  await page.clock.fastForward(4_000);
  await fillValid(page);
  await page.locator('[data-booking-form] [data-submit]').click();
  await page.locator('[data-form-notice]').waitFor({ state: 'visible' });
  assert.match((await page.locator('[data-form-notice]').textContent()) ?? '', /1분 뒤/);
  assert.equal(captured.posts.length, 1);
  await page.context().close();
});

test('설명회 참석: 다가오는 설명회 선택, 희망 일시 칸 숨김', async () => {
  const page = await open();
  const eventId = '00000000-0000-4000-8000-000000000001';
  const captured = await mockSupabase(page, {
    events: [{ id: eventId, title: '가짜 설명회', event_at: '2026-12-12T05:00:00Z', center_id: null }],
  });
  await page.goto(`${BASE}/reserve/?center=gimpo&type=event`);
  await page.clock.fastForward(4_000);
  const select = page.locator('[data-booking-form] [name="event_id"]');
  await page.waitForFunction(() => document.querySelectorAll('[name="event_id"] option').length > 1);
  assert.match((await select.locator('option').nth(1).textContent()) ?? '', /12월 12일.*14:00 · 가짜 설명회/);
  assert.equal(await page.locator('[data-booking-form] [name="preferred_date"]').isHidden(), true);
  await select.selectOption(eventId);
  await fillValid(page);
  await page.locator('[data-booking-form] [data-submit]').click();
  await page.locator('[data-booking-result]').waitFor({ state: 'visible' });
  const body = captured.posts[0].body;
  assert.equal(body.kind, 'event');
  assert.equal(body.event_id, eventId);
  assert.equal(body.center_id, 'gimpo');
  assert.equal(body.preferred_date, null);
  assert.equal(body.preferred_time, null);
  await page.context().close();
});

test('설명회 참석: 예정된 설명회가 없으면 안내', async () => {
  const page = await open();
  await mockSupabase(page, { events: [] });
  await page.goto(`${BASE}/reserve/?center=songdo&type=event`);
  await page.waitForFunction(() => /예정된 설명회가 없습니다/.test(document.querySelector('[data-event-status]')?.textContent ?? ''));
  assert.equal(await page.locator('[data-booking-form] [name="event_id"]').isDisabled(), true);
  await page.context().close();
});

test('상담: 상담 방식 칸이 보이고 method 가 저장된다', async () => {
  const page = await open();
  const captured = await mockSupabase(page);
  await page.goto(`${BASE}/reserve/?center=baegot&type=consult`);
  await page.clock.fastForward(4_000);
  await page.selectOption('[data-booking-form] [name="method"]', 'phone');
  await fillValid(page);
  await page.locator('[data-booking-form] [data-submit]').click();
  await page.locator('[data-booking-result]').waitFor({ state: 'visible' });
  assert.equal(captured.posts[0].body.method, 'phone');
  assert.equal(captured.posts[0].body.kind, 'consult');
  await page.context().close();
});

test('수강신청서: 가짜 강좌 상세에서 키보드로 제출 → course_applications', async () => {
  const page = await open();
  const captured = await mockSupabase(page, { courses: [FAKE_COURSE] });
  await page.goto(`${BASE}${APPLY_PATH}?id=${FAKE_COURSE.id}`);
  await page.clock.fastForward(4_000);
  const form = '[data-application-form]';
  await page.locator('[data-application-slot]').waitFor({ state: 'visible' });
  await tabTo(page, `${form} [name="student_name"]`);
  await page.keyboard.type('홍길동');
  await tabTo(page, `${form} [name="school"]`);
  await page.keyboard.type('송도중');
  await tabTo(page, `${form} [name="grade"]`);
  for (let i = 0; i < 5; i += 1) await page.keyboard.press('ArrowDown');
  await tabTo(page, `${form} [name="parent_phone"]`);
  await page.keyboard.type('010-1234-5678');
  await tabTo(page, `${form} [name="privacy_agreed"]`);
  await page.keyboard.press('Space');
  await tabTo(page, `${form} [data-submit]`);
  await page.keyboard.press('Enter');
  await page.locator('[data-application-result]').waitFor({ state: 'visible' });
  assert.match((await page.locator('[data-application-result]').textContent()) ?? '', /신청이 접수되었습니다/);
  assert.equal(captured.posts[0].table, 'course_applications');
  assert.equal(captured.posts[0].body.course_id, FAKE_COURSE.id);
  assert.equal(captured.posts[0].body.grade, '중2');
  assert.equal(captured.posts[0].body.parent_phone, '01012345678');
  await page.context().close();
});
