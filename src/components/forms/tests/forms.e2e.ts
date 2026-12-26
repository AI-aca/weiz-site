/**
 * 예약 양식 브라우저 시험(Playwright). Supabase 요청은 가로채서 가짜 응답을 준다(DB 에 행이 생기지 않음).
 *
 *   npm run build
 *   npx astro preview --port 4374        (다른 창)
 *   node --test src/components/forms/tests/forms.e2e.ts
 *
 * 환경변수
 *   WEIZ_BASE=http://localhost:4374   미리보기 주소
 *   WEIZ_LIVE_INSERT=1                키보드 제출 시험만 가로채지 않고 실제 DB 에 제출(시험 행 1개, 소유자 승인 후에만)
 *
 * 3초 제출 차단은 Playwright 의 가짜 시계(page.clock)로 시간을 앞당겨 통과시킨다.
 */
import { after, afterEach, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { chromium, type Browser, type Page, type Route } from 'playwright';
// 신청 넣기 DB 판정(트리거 inquiries_event_guard · 제약 inquiries_event_kind_check)을 흉내 내는 공용 시험 도우미 — 관리자 가짜 DB(mock.mjs)와 같은 것
import { inquiryInsertCheck, inquiryRefuseStatus } from '../../../lib/__tests__/inquiry-guard.mjs';
import { trackPages } from '../../../../scripts/lib/close-pages.mjs';
import { axDescription } from '../../../../scripts/lib/ax-description.mjs';
import { FAKE_HOURS_MON_CLOSED } from '../../../../verify/fake-data.mjs';

const BASE = process.env.WEIZ_BASE ?? 'http://localhost:4374';
const LIVE = process.env.WEIZ_LIVE_INSERT === '1';

/**
 * 희망 날짜: 오늘(로컬) + 30일 뒤 첫 수요일. 날짜를 박아 두면 그날이 지나면 시험이 떨어진다(채점 #136). typed 는 en-US 날짜 칸 타자 순서(월 일 연).
 * 수요일: 모든 센터가 여는 평일이라 "평일 …" 희망 시간이 맞는다(센터 쉬는 요일 · 요일과 시간 맞추기, 운영 점검 Item 166 — 그 전에는 +30일이 일 · 월 · 토가 되는 날 떨어졌다).
 */
const SOON = (() => {
  const t = new Date(Date.now() + 30 * 86_400_000);
  t.setDate(t.getDate() + ((3 - t.getDay() + 7) % 7));
  const y = String(t.getFullYear());
  const m = String(t.getMonth() + 1).padStart(2, '0');
  const d = String(t.getDate()).padStart(2, '0');
  return { iso: `${y}-${m}-${d}`, typed: `${m}${d}${y}` };
})();

let browser: Browser;
let pages: ReturnType<typeof trackPages> | undefined; // 연 창 — 시험마다(떨어진 때도) 닫는다
before(async () => {
  browser = await chromium.launch();
  pages = trackPages(browser);
});
afterEach(() => pages?.closeAll());
after(async () => {
  await browser?.close();
});

interface Captured {
  posts: { table: string; body: Record<string, unknown> }[];
  /** events 조회 횟수(거절 뒤 다시 불러오는지) */
  eventGets: number;
}

/**
 * 가로챈 요청 횟수 같은 시험 쪽 값이 조건에 닿을 때까지 기다린다(상한 넘기면 실패).
 * 거절 뒤 "다시 불러오기"를 [data-event-status] 글로 기다리면 안 된다 — 첫 목록 글("… 설명회·간담회·행사 1건")도 같은 꼴이라
 * 다시 부르기 전에 기다림이 끝나 GET 횟수를 너무 일찍 셌다(점검 1221 (3): 60번 중 11번 실패, PR #286 채점 판정 "시험 문제(경합)").
 */
async function until(cond: () => boolean, message: string, ms = 15_000): Promise<void> {
  const end = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > end) assert.fail(message);
    await new Promise((r) => setTimeout(r, 20));
  }
}

/**
 * Supabase REST 요청 가로채기. inquiries POST 는 status 로 응답, events GET 은 events 로 응답(방문자에게 보이는 줄).
 * dbEvents: DB 쪽 일정 표(status · is_closed …). 주면 inquiries POST 를 DB 판정(inquiryInsertCheck, 지금 시계)에 거쳐 거절 코드 · 문구를 그대로 돌려준다.
 */
async function mockSupabase(
  page: Page,
  opts: { status?: number; events?: unknown[]; passthroughInsert?: boolean; dbEvents?: Record<string, unknown>[]; eventsFail?: () => boolean } = {},
): Promise<Captured> {
  const captured: Captured = { posts: [], eventGets: 0 };
  await page.route('**/rest/v1/**', async (route: Route) => {
    const req = route.request();
    const url = new URL(req.url());
    const table = url.pathname.split('/').pop() ?? '';
    if (req.method() === 'POST' && table === 'inquiries') {
      captured.posts.push({ table, body: req.postDataJSON() as Record<string, unknown> });
      if (opts.passthroughInsert) return route.continue();
      if (opts.dbEvents) {
        const bad = inquiryInsertCheck(opts.dbEvents, req.postDataJSON() as Record<string, unknown>, new Date().toISOString());
        if (bad) return route.fulfill({ status: inquiryRefuseStatus(bad), contentType: 'application/json', body: JSON.stringify({ ...bad, details: null, hint: null }) });
      }
      return route.fulfill({ status: opts.status ?? 201, body: '' });
    }
    if (req.method() === 'GET' && table === 'events') {
      captured.eventGets += 1;
      if (opts.eventsFail?.()) return route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ message: 'fake failure' }) });
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(opts.events ?? []) });
    }
    return route.continue();
  });
  return captured;
}

async function open(width = 360): Promise<Page> {
  const context = await browser.newContext({ viewport: { width, height: width >= 1024 ? 900 : 780 }, locale: 'en-US' });
  const page = await context.newPage();
  await page.clock.install();
  page.on('pageerror', (err) => assert.fail(`스크립트 예외: ${err.message}`));
  return page;
}

/**
 * 고르기 칸의 글자가 다 보이는지 잰다(브라우저 안에서 실행). 안쪽 폭 = 칸 폭 − 왼쪽 여백 − 화살표 자리(오른쪽 여백 포함 28px).
 * 글자 폭은 칸의 글꼴로 canvas 에서 잰다. 고른 값과 목록의 모든 값(빈 "선택" 제외)을 돌려준다.
 */
async function gradeFits(el: Element): Promise<{ selected: string; inner: number; options: { text: string; w: number }[] }> {
  await document.fonts.ready;
  const s = el as HTMLSelectElement;
  const cs = getComputedStyle(s);
  const ctx = document.createElement('canvas').getContext('2d')!;
  ctx.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
  const inner = s.clientWidth - parseFloat(cs.paddingLeft) - 28;
  return {
    selected: s.selectedOptions[0]?.text ?? '',
    inner,
    options: [...s.options].filter((o) => o.value).map((o) => ({ text: o.text, w: Math.ceil(ctx.measureText(o.text).width) })),
  };
}

/** Tab 만 눌러 원하는 칸까지 이동한다(키보드 조작 시험). */
async function tabTo(page: Page, selector: string, max = 60): Promise<void> {
  for (let i = 0; i < max; i += 1) {
    if (await page.evaluate((s) => document.activeElement?.matches(s) ?? false, selector)) return;
    await page.keyboard.press('Tab');
  }
  assert.fail(`Tab ${max}번 안에 ${selector} 에 닿지 못했습니다`);
}

/**
 * 접수 결과를 기다린다. 안 나오면 그때 화면 상태(칸 값 · 보이는 안내 · 단추 · 보낸 횟수 · 초점)를 실패 글에 싣는다 —
 * GitHub 에서 드물게 "결과가 30초 안에 안 보임"만 남아 까닭을 못 찾았다(실행 51040836708 등 5번). 기다리는 시간은 그대로.
 */
async function waitResult(page: Page, captured: Captured): Promise<void> {
  try {
    await page.locator('[data-booking-result]').waitFor({ state: 'visible' });
  } catch (err) {
    const state = await page.evaluate(() => {
      const form = document.querySelector<HTMLFormElement>('[data-booking-form]');
      const shown = [...(form?.querySelectorAll<HTMLElement>('[data-error-for], [data-form-notice], [data-submit-error]') ?? [])].filter((el) => el.offsetParent !== null);
      const button = form?.querySelector<HTMLButtonElement>('[data-submit]');
      return {
        path: location.pathname + location.search,
        values: form ? Object.fromEntries([...new FormData(form)].map(([k, v]) => [k, String(v)])) : null,
        shown: shown.map((el) => (el.textContent ?? '').replace(/\s+/g, ' ').trim()),
        button: button ? `${(button.textContent ?? '').trim()}${button.disabled ? ' (꺼짐)' : ''}` : null,
        focus: document.activeElement?.getAttribute('name') ?? document.activeElement?.tagName ?? null,
      };
    });
    throw new Error(`접수 결과가 안 보임 — 보낸 횟수 ${captured.posts.length}, 화면 ${JSON.stringify(state)}`, { cause: err });
  }
}

/** 누른 뒤 이 글이 든 안내. 코드 조각이 늦으면 "보낼 준비를 하고 있습니다"가 먼저 뜨므로 처음 보인 안내를 읽지 않는다 */
async function noticeWith(page: Page, text: string): Promise<string> {
  const notice = page.locator('[data-form-notice]:not([hidden])').filter({ hasText: text });
  await notice.waitFor();
  return (await notice.textContent()) ?? '';
}

const activeName = (page: Page) => page.evaluate(() => (document.activeElement as HTMLInputElement | null)?.name ?? '');

test('키보드만으로 예약 제출 → 접수 완료 화면', async () => {
  const page = await open();
  const captured = await mockSupabase(page, { passthroughInsert: LIVE });
  await page.goto(`${BASE}/reserve/?center=songdo&type=test`);
  await page.clock.fastForward(4_000);

  const form = '[data-booking-form]';
  await tabTo(page, `${form} [name="kind"]`);
  // 과목은 처음에 "선택"(빈 값) — 골라야 보내진다(화면 통일 점검 1219 C-2)
  await tabTo(page, `${form} [name="subject"]`);
  assert.equal(await page.locator(`${form} [name="subject"]`).inputValue(), '');
  await page.keyboard.press('ArrowDown'); // 선택 → 수학
  await tabTo(page, `${form} [name="student_name"]`);
  await page.keyboard.type(LIVE ? '[테스트] 키보드제출' : '홍길동');
  await tabTo(page, `${form} [name="school"]`);
  await page.keyboard.type(LIVE ? '[테스트]' : '송도중');
  await tabTo(page, `${form} [name="grade"]`);
  for (let i = 0; i < 8; i += 1) await page.keyboard.press('ArrowDown'); // 선택 → 유치부(7세) → 초1 … 초6 → 중1(학년 유치부 · 초1~고1, 2026-12-18)
  await tabTo(page, `${form} [name="parent_phone"]`);
  await page.keyboard.type(LIVE ? '010-0000-0000' : '010-1234-5678');
  await tabTo(page, `${form} [name="preferred_date"]`);
  await page.keyboard.type(SOON.typed);
  // 희망 시간은 처음에 "선택"(빈 값) — 골라야 보내진다(점검 F2)
  await tabTo(page, `${form} [name="preferred_time"]`);
  assert.equal(await page.locator(`${form} [name="preferred_time"]`).inputValue(), '');
  for (let i = 0; i < 2; i += 1) await page.keyboard.press('ArrowDown'); // 선택 → 평일 14:00–16:00 → 평일 16:00–18:00
  await tabTo(page, `${form} [name="privacy_agreed"]`);
  await page.keyboard.press('Space');
  await tabTo(page, `${form} [data-submit]`);
  await page.keyboard.press('Enter');

  await waitResult(page, captured);
  const result = page.locator('[data-booking-result]');
  assert.equal(await page.evaluate(() => document.activeElement?.hasAttribute('data-booking-result')), true);
  assert.match((await result.textContent()) ?? '', /예약이 접수되었습니다\./);
  assert.match((await result.textContent()) ?? '', /송도센터에서 확인 후/);
  // 원장님 결정 2026-12-21: "영업일 기준 1~2일 이내"
  assert.match((await result.textContent())?.replace(/\s+/g, ' ') ?? '', /송도센터에서 확인 후 영업일 기준 1~2일 이내에 연락드립니다\./);

  assert.equal(captured.posts.length, 1);
  const { table, body } = captured.posts[0];
  assert.equal(table, 'inquiries');
  assert.equal(body.center_id, 'songdo');
  assert.equal(body.kind, 'test');
  assert.equal(body.subject, 'math');
  assert.equal(body.grade, '중1');
  assert.equal(body.preferred_date, SOON.iso);
  assert.equal(body.preferred_time, '평일 16:00–18:00');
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
  // 과목도 처음에는 고르지 않은 "선택" → "과목을 선택해 주세요."(화면 통일 점검 1219 C-2)
  assert.deepEqual(shown, ['center_id', 'subject', 'student_name', 'school', 'grade', 'parent_phone', 'preferred_date', 'preferred_time', 'privacy_agreed']);
  assert.equal((await page.locator('[data-booking-form] [data-error-for="subject"]').textContent())?.trim(), '과목을 선택해 주세요.');
  assert.equal(captured.posts.length, 0);

  // 칸을 고치면 그 칸 오류가 사라진다
  await page.selectOption('[data-booking-form] [name="center_id"]', 'cheongna');
  assert.equal(await page.locator('[data-error-for="center_id"]').isHidden(), true);
  // 화면 읽기도: 고친 칸 설명에 지난 오류가 남지 않는다(숨긴 오류 상자의 글자도 aria-describedby 로 읽힘 — PR #258 채점 고칠 것 1)
  assert.match(await axDescription(page, '[data-booking-form] [name="student_name"]'), /학생 이름을 입력해 주세요/, '고치기 전 칸 설명에 오류');
  await page.fill('[data-booking-form] [name="student_name"]', '홍길동');
  assert.equal(await page.locator('[data-error-for="student_name"]').isHidden(), true);
  assert.doesNotMatch(await axDescription(page, '[data-booking-form] [name="student_name"]'), /입력해 주세요/, '고친 칸 설명에 지난 오류가 남지 않음');
  await page.context().close();
});

async function fillValid(page: Page): Promise<void> {
  const form = '[data-booking-form]';
  await page.fill(`${form} [name="student_name"]`, '홍길동');
  await page.fill(`${form} [name="school"]`, '송도중');
  await page.selectOption(`${form} [name="grade"]`, '중2');
  await page.fill(`${form} [name="parent_phone"]`, '01012345678');
  // 과목은 처음에 고르지 않은 "선택"(화면 통일 점검 1219 C-2) — 진단 테스트면 고른다
  if (await page.locator(`${form} [name="subject"]`).isVisible()) await page.selectOption(`${form} [name="subject"]`, 'math');
  if (await page.locator(`${form} [name="preferred_date"]`).isVisible()) {
    await page.fill(`${form} [name="preferred_date"]`, SOON.iso);
    await page.selectOption(`${form} [name="preferred_time"]`, '평일 14:00–16:00');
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
  // 자판으로 보낸다: 잠긴 단추가 초점을 잃어 문서로 떨어졌다 — 실패 뒤에도 단추에 남는다(PR 402 채점)
  await page.locator('[data-booking-form] [data-submit]').focus();
  await page.keyboard.press('Enter');
  await page.locator('[data-submit-error]').waitFor({ state: 'visible' });
  await page.waitForTimeout(100);
  assert.equal(await page.evaluate(() => document.activeElement?.hasAttribute('data-submit')), true, '전송 실패 뒤 초점이 [예약하기]에 남음');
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

test('스팸: 진입 3초 안 제출은 "접수 중…"으로 잠갔다가 남은 시간 뒤 저절로 한 번(다시 누르게 하지 않음), 1분 안 재제출 차단', async () => {
  const page = await open();
  const captured = await mockSupabase(page);
  await page.goto(`${BASE}/reserve/?center=songdo`);
  await fillValid(page);
  const submit = page.locator('[data-booking-form] [data-submit]');
  await submit.click();
  assert.equal(await noticeWith(page, '접수하고 있습니다'), '예약을 접수하고 있습니다. 잠시만 기다려 주세요.');
  assert.equal(await submit.isDisabled(), true);
  assert.equal((await submit.textContent())?.trim(), '접수 중…');
  assert.equal(captured.posts.length, 0);
  // 기다리는 동안 다시 눌러도(Enter) 한 번만
  await page.locator('[data-booking-form] [name="student_name"]').press('Enter');

  await page.clock.fastForward(4_000);
  await page.locator('[data-booking-result]').waitFor({ state: 'visible' });
  assert.equal(captured.posts.length, 1);

  // 같은 브라우저에서 다시 열어 바로(1분 안) 제출
  await page.goto(`${BASE}/reserve/?center=songdo`);
  await page.clock.fastForward(4_000);
  await fillValid(page);
  await page.locator('[data-booking-form] [data-submit]').click();
  assert.match(await noticeWith(page, '1분 뒤'), /다시 보내지 않았습니다/);
  assert.equal(captured.posts.length, 1);
  await page.context().close();
});

test('설명회 참석: 다가오는 설명회 선택, 희망 일시 칸 숨김', async () => {
  const page = await open();
  const eventId = '00000000-0000-4000-8000-000000000001';
  // 표본 일정은 오늘 기준 30일 뒤 05:00Z(= 한국 14:00) — 고정 날짜는 지나면 "다가오는 설명회"에서 빠져 시험이 떨어진다
  const at = new Date(Date.now() + 30 * 86_400_000);
  at.setUTCHours(5, 0, 0, 0);
  const captured = await mockSupabase(page, {
    events: [{ id: eventId, kind: 'meeting', title: '가짜 설명회', event_at: at.toISOString(), ends_at: new Date(at.getTime() + 90 * 60_000).toISOString(), center_id: null, location: '[가짜] 세미나실', target: '[가짜] 초5~중1 학부모' }],
    // DB 쪽: 공개 · 마감 안 함 · 신청 마감 먼 미래 → DB 판정을 통과한다
    dbEvents: [{ id: eventId, status: 'published', is_closed: false, center_id: null, event_at: '2099-12-12T05:00:00Z', apply_until: null }],
  });
  await page.goto(`${BASE}/reserve/?center=gimpo&type=event`);
  await page.clock.fastForward(4_000);
  const select = page.locator('[data-booking-form] [name="event_id"]');
  await page.waitForFunction(() => document.querySelectorAll('[name="event_id"] option').length > 1);
  // 사이트 날짜 표기 하나(NOTATION): "간담회 · 1월 16일(토) 14:00–15:30 · 제목" — 종류가 맨 앞(원장님 2026-12-18), 올해가 아니면 연도(보는 때 기준)
  const when = `${at.getUTCFullYear() !== new Date().getFullYear() ? `${at.getUTCFullYear()}년\\s` : ''}${at.getUTCMonth() + 1}월\\s${at.getUTCDate()}일\u2060\\([월화수목금토일]\\) 14:00\u2060–\u206015:30`;
  const optionText = (await select.locator('option').nth(1).textContent()) ?? '';
  assert.match(optionText, new RegExp(`^간담회 · ${when} · 가짜 설명회$`), '일정마다 종류(설명회 · 간담회 · 행사)가 보인다');
  assert.doesNotMatch(optionText, /오전|오후/);
  assert.equal(await page.locator('[data-booking-form] [name="preferred_date"]').isHidden(), true);
  assert.equal(await page.locator('[data-booking-form] [name="subject"]').isHidden(), true, '설명회 참석에는 과목 칸 없음(live-ui-audit U2)');
  // 고른 설명회 줄(점검 M6): 고르기 전에는 숨김, 고르면 이름 · 일시(해 포함, 끝 시각) · 장소 · 대상(있을 때, 2026-12-18)
  const pick = page.locator('[data-booking-form] [data-event-pick]');
  assert.equal(await pick.isHidden(), true);
  await select.selectOption(eventId);
  assert.equal(await pick.isVisible(), true);
  assert.equal(await pick.locator('[data-event-pick-title]').textContent(), '가짜 설명회');
  const pickText = (await pick.locator('[data-event-pick-detail]').textContent()) ?? '';
  assert.match(pickText, new RegExp(`^${when} · \\[가짜\\] 세미나실$`));
  assert.equal(pickText.split(' · ')[0], optionText.split(' · ')[1], '고르는 칸과 아래 줄의 일시가 같은 글자');
  assert.equal(await pick.locator('[data-event-pick-target]').isVisible(), true, '대상이 있으면 대상 줄');
  assert.equal(await pick.locator('[data-event-pick-target]').textContent(), '대상: [가짜] 초5~중1 학부모');
  const pickId = (await pick.getAttribute('id')) ?? '';
  assert.ok(((await select.getAttribute('aria-describedby')) ?? '').split(' ').includes(pickId), '고르기 칸이 고른 설명회 줄을 설명으로 읽는다');
  await fillValid(page);
  await page.locator('[data-booking-form] [data-submit]').click();
  await page.locator('[data-booking-result]').waitFor({ state: 'visible' });
  const body = captured.posts[0].body;
  assert.equal(body.kind, 'event');
  assert.equal(body.event_id, eventId);
  assert.equal(body.center_id, 'gimpo');
  assert.equal(body.preferred_date, null);
  assert.equal(body.preferred_time, null);
  assert.equal(body.subject, null, '설명회 참석은 과목을 보내지 않음(숨은 칸의 기본값 수학도)');
  await page.context().close();
});

test('설명회 참석: 목록 조회가 실패하면 0건 안내가 아니라 못 불러옴 + 다시 불러오기(최종 점검 2부 D 2-②)', async () => {
  const page = await open();
  let fail = true;
  const captured = await mockSupabase(page, { events: [{ id: '00000000-0000-4000-8000-000000000031', title: '가짜 설명회', event_at: '2099-01-16T05:00:00Z', ends_at: null, center_id: 'songdo', location: null, apply_until: null, is_visible: true, is_closed: false }], eventsFail: () => fail });
  await page.goto(`${BASE}/reserve/?center=songdo&type=event`);
  const status = page.locator('[data-booking-form] [data-event-status]');
  await page.waitForFunction(() => /불러오지 못했습니다/.test(document.querySelector('[data-event-status]')?.textContent ?? ''));
  assert.equal(await status.textContent(), '설명회·간담회·행사 일정을 불러오지 못했습니다. 다시 불러오기를 누르시거나 센터에 전화로 문의해 주세요.');
  assert.doesNotMatch((await page.locator('[data-booking-form] [name="event_id"]').textContent()) ?? '', /없습니다/, '실패를 0건처럼 보이지 않음');
  assert.equal(await page.locator('[data-booking-form] [data-event-empty]').isHidden(), true, '못 읽음에는 0건의 종류 바꾸기 단추를 보이지 않음');
  // 일정 없이는 보낼 수 없으므로 아래 칸 · 예약하기를 감추고, 센터 전화를 보인다(원장님 2026-12-18) — 번호가 있는 센터만(가짜 빌드는 번호 없음 → 숨김)
  assert.equal(await page.locator('[data-booking-form] [name="student_name"]').isHidden(), true, '못 읽음: 아래 칸 감춤');
  assert.equal(await page.locator('[data-booking-form] [data-submit]').isHidden(), true, '못 읽음: 예약하기 감춤');
  const songdoPhone = await page.evaluate(() => (JSON.parse(document.querySelector<HTMLElement>('[data-booking-root]')?.dataset.centers ?? '[]') as { id: string; phone: string | null }[]).find((c) => c.id === 'songdo')?.phone ?? null);
  const phoneLink = page.locator('[data-booking-form] [data-event-fail] [data-center-phone-link]');
  assert.equal(await phoneLink.isVisible(), Boolean(songdoPhone), `못 읽음: 센터 전화 걸기는 번호가 있을 때만(번호 ${songdoPhone ?? '없음'})`);
  if (songdoPhone) assert.match((await phoneLink.getAttribute('href')) ?? '', /^tel:\d+$/);
  const retry = page.locator('[data-booking-form] [data-event-retry]');
  assert.equal(await retry.isVisible(), true, '다시 불러오기 단추가 보임');
  assert.ok(((await retry.boundingBox())?.height ?? 0) >= 44, '다시 불러오기 단추 높이 44px 이상');
  fail = false;
  const before = captured.eventGets;
  await retry.click();
  await page.waitForFunction(() => /1건/.test(document.querySelector('[data-event-status]')?.textContent ?? ''));
  assert.equal(captured.eventGets, before + 1, '누르면 한 번 더 조회');
  assert.equal(await retry.isHidden(), true, '불러온 뒤 단추가 숨음');
  assert.equal(await page.locator('[data-booking-form] [name="student_name"]').isVisible(), true, '불러온 뒤 칸이 돌아옴');
  assert.equal(await page.locator('[data-booking-form] [data-submit]').isVisible(), true, '불러온 뒤 예약하기가 돌아옴');
  assert.equal(await page.locator('[data-booking-form] [name="event_id"] option[value="00000000-0000-4000-8000-000000000031"]').count(), 1);
  await page.context().close();
});

test('설명회 참석: 칸 차례가 센터 → 설명회(안내 "센터를 고르면 … 불러옵니다"와 같은 차례, 최종 점검 2부 A 감점 1)', async () => {
  const page = await open();
  await mockSupabase(page, { events: [] });
  await page.goto(`${BASE}/reserve/?type=event`);
  const order = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('[data-booking-form] [name]')].filter((e) => e.getClientRects().length).map((e) => e.getAttribute('name')),
  );
  assert.ok(order.indexOf('center_id') >= 0 && order.indexOf('center_id') < order.indexOf('event_id'), `보이는 칸 차례 ${order.join(',')}`);
  await page.context().close();
});

test('설명회 참석: 예정된 일정이 없으면 이름 · 연락처를 적기 전에 안내 + 종류 바꾸기 단추, 아래 칸은 감추고 적던 값은 남는다(원장님 2026-12-18)', async () => {
  const page = await open();
  await mockSupabase(page, { events: [] });
  await page.goto(`${BASE}/reserve/?center=songdo&type=test`);
  const form = '[data-booking-form]';
  await page.fill(`${form} [name="student_name"]`, '홍길동');
  await page.selectOption(`${form} [name="grade"]`, '초2');
  await page.selectOption(`${form} [name="kind"]`, 'event');
  await page.waitForFunction(() => /없습니다/.test(document.querySelector('[data-event-status]')?.textContent ?? ''));
  assert.equal(await page.locator(`${form} [data-event-status]`).textContent(), '지금 신청할 수 있는 설명회·간담회·행사가 없습니다. 진단 테스트나 상담으로 예약해 주세요.');
  assert.equal(await page.locator(`${form} [name="event_id"]`).isDisabled(), true);
  const switches = page.locator(`${form} [data-event-empty] [data-switch-kind]`);
  assert.deepEqual(await switches.allTextContents().then((t) => t.map((s) => s.trim())), ['진단 테스트 예약', '상담 예약']);
  for (const b of await switches.all()) assert.ok(((await b.boundingBox())?.height ?? 0) >= 44, '단추 높이 44px 이상');
  for (const name of ['student_name', 'school', 'grade', 'parent_phone', 'privacy_agreed']) {
    assert.equal(await page.locator(`${form} [name="${name}"]`).isHidden(), true, `0건: ${name} 칸 감춤`);
  }
  assert.equal(await page.locator(`${form} [data-submit]`).isHidden(), true, '0건: 예약하기 감춤');
  assert.equal(await page.locator(`${form} [data-event-fail]`).isHidden(), true, '0건은 못 읽음 안내가 아님');
  assert.equal(
    await page.locator(`${form} [name="kind"] option[value="event"]`).textContent(),
    '설명회·간담회·행사 참석',
    '예약 종류 이름(원장님 결정 2026-12-07 · 2026-12-18 행사 더함)',
  );
  // [상담 예약] → 같은 양식에서 상담으로, 센터 · 적던 값은 그대로, 초점은 예약 종류 칸
  await switches.filter({ hasText: '상담 예약' }).click();
  assert.equal(await page.locator(`${form} [name="kind"]`).inputValue(), 'consult');
  assert.equal(await activeName(page), 'kind');
  assert.equal(await page.locator(`${form} [name="center_id"]`).inputValue(), 'songdo', '고른 센터 유지');
  assert.equal(await page.locator(`${form} [name="student_name"]`).inputValue(), '홍길동', '적던 이름 남음');
  assert.equal(await page.locator(`${form} [name="grade"]`).inputValue(), '초2', '고른 학년 남음');
  for (const name of ['student_name', 'parent_phone', 'method', 'preferred_date']) {
    assert.equal(await page.locator(`${form} [name="${name}"]`).isVisible(), true, `상담: ${name} 칸 돌아옴`);
  }
  assert.equal(await page.locator(`${form} [data-submit]`).isVisible(), true);
  assert.equal(await page.locator(`${form} [name="preferred_date"]`).isVisible(), true);
  // 다시 설명회 참석(같은 센터, 이미 불러온 0건) → 다시 감춤, 진단 테스트로 바꾸면 과목 칸까지 돌아옴
  await page.selectOption(`${form} [name="kind"]`, 'event');
  assert.equal(await page.locator(`${form} [data-submit]`).isHidden(), true, '같은 센터로 돌아와도 0건이면 감춤');
  await switches.filter({ hasText: '진단 테스트 예약' }).click();
  assert.equal(await page.locator(`${form} [name="kind"]`).inputValue(), 'test');
  assert.equal(await page.locator(`${form} [name="subject"]`).isVisible(), true);
  assert.equal(await page.locator(`${form} [name="method"]`).isHidden(), true, '진단 테스트에 상담 방식은 숨은 채');
  assert.equal(await page.locator(`${form} [data-submit]`).isVisible(), true);
  await page.context().close();
});

test('설명회 참석: 0건인 센터에서 일정이 있는 센터로 바꾸면 칸이 돌아온다(원장님 2026-12-18)', async () => {
  const page = await open();
  const id = '00000000-0000-4000-8000-000000000041';
  await mockSupabase(page, { events: [] });
  await page.route('**/rest/v1/events**', (route) =>
    new URL(route.request().url()).searchParams.get('or')?.includes('cheongna')
      ? route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([{ id, kind: 'other', title: '가짜 행사', event_at: '2099-01-16T05:00:00Z', ends_at: null, center_id: 'cheongna', location: null, target: null, apply_until: null, is_visible: true, is_closed: false }]) })
      : route.fallback(),
  );
  await page.goto(`${BASE}/reserve/?center=songdo&type=event`);
  const form = '[data-booking-form]';
  await page.waitForFunction(() => /없습니다/.test(document.querySelector('[data-event-status]')?.textContent ?? ''));
  assert.equal(await page.locator(`${form} [data-submit]`).isHidden(), true);
  await page.selectOption(`${form} [name="center_id"]`, 'cheongna');
  await page.waitForFunction(() => /1건/.test(document.querySelector('[data-event-status]')?.textContent ?? ''));
  assert.equal(await page.locator(`${form} [data-submit]`).isVisible(), true, '일정이 있는 센터: 예약하기 돌아옴');
  assert.equal(await page.locator(`${form} [name="student_name"]`).isVisible(), true);
  assert.equal(await page.locator(`${form} [data-event-empty]`).isHidden(), true);
  assert.match((await page.locator(`${form} [name="event_id"] option`).nth(1).textContent()) ?? '', /^행사 · /, '행사도 종류가 앞에');
  await page.selectOption(`${form} [name="event_id"]`, id);
  assert.equal(await page.locator(`${form} [data-event-pick-target]`).isHidden(), true, '대상이 없으면 대상 줄 숨김');
  await page.context().close();
});

test('설명회 참석: 마감 · 신청 기간 지난 일정은 목록에서 빼고, DB 가 거절하면 까닭을 알리고 목록을 다시 불러온다', async () => {
  const page = await open();
  const ok = '00000000-0000-4000-8000-000000000011';
  const captured = await mockSupabase(page, {
    // 목록을 받은 뒤 운영실이 [마감]을 눌렀다: DB 쪽 일정은 마감 → DB 판정(inquiryInsertCheck)이 42501 '신청이 마감된 설명회입니다.'
    dbEvents: [{ id: ok, status: 'published', is_closed: true, center_id: null, event_at: '2099-12-12T05:00:00Z', apply_until: null }],
    events: [
      { id: ok, title: '가짜 간담회', event_at: '2099-12-12T05:00:00Z', center_id: null, apply_until: null, is_visible: true, is_closed: false },
      { id: '00000000-0000-4000-8000-000000000012', title: '가짜 마감', event_at: '2099-12-13T05:00:00Z', center_id: null, apply_until: null, is_visible: true, is_closed: true },
      { id: '00000000-0000-4000-8000-000000000013', title: '가짜 신청 지남', event_at: '2099-12-14T05:00:00Z', center_id: null, apply_until: '2000-01-01T00:00:00Z', is_visible: true, is_closed: false },
    ],
  });
  await page.goto(`${BASE}/reserve/?center=songdo&type=event&event=${ok}`);
  await page.clock.fastForward(4_000);
  await page.waitForFunction(() => document.querySelectorAll('[name="event_id"] option').length > 1);
  const options = await page.locator('[data-booking-form] [name="event_id"] option').allTextContents();
  assert.equal(options.length, 2, '신청할 수 있는 일정 1건만');
  assert.match(options[1], /가짜 간담회/);
  assert.equal(await page.locator('[data-booking-form] [name="event_id"]').inputValue(), ok, '안내 글의 예약 버튼이 넘긴 일정이 골라져 있다');
  await fillValid(page);
  await page.locator('[data-booking-form] [data-submit]').click();
  await page.locator('[data-submit-error]').waitFor({ state: 'visible' });
  assert.match((await page.locator('[data-submit-reason]').textContent()) ?? '', /신청이 마감되었습니다/);
  assert.equal(await page.locator('[data-submit-generic]').isHidden(), true);
  await until(() => captured.eventGets >= 2, '거절 뒤 목록을 다시 불러온다');
  await page.waitForFunction(() => /설명회·간담회/.test(document.querySelector('[data-event-status]')?.textContent ?? ''));
  await page.screenshot({ path: 'reports/forms-event-rejected-360.png', fullPage: true });
  await page.context().close();
});

test('설명회 참석: 마지막 자리를 두 사람이 함께 누르면 먼저 닿은 사람만 받고, 늦은 사람은 "방금 마감되었습니다" + 센터 전화(묶음 SX) · 360 · 1280', async () => {
  const id = '00000000-0000-4000-8000-000000000051';
  // 두 화면이 같은 가짜 DB(정원 2 · 이미 1명)를 본다 — 앞 신청이 마지막 자리를 채우면 일정이 닫힌다(inquiry-guard.mjs, DB 는 일정 줄 잠금으로 한 줄씩)
  const dbEvents = [{ id, status: 'published', is_closed: false, center_id: 'songdo', event_at: '2099-12-20T05:00:00Z', apply_until: null, capacity: 2, seats: 1 }];
  const listed = [{ id, kind: 'briefing', title: '가짜 마지막 자리 설명회', event_at: '2099-12-20T05:00:00Z', center_id: 'songdo', apply_until: null, is_visible: true, is_closed: false }];
  const pages: Page[] = [];
  const caps: Captured[] = [];
  for (const width of [360, 1280]) {
    const page = await open(width);
    caps.push(await mockSupabase(page, { events: listed, dbEvents }));
    await page.goto(`${BASE}/reserve/?center=songdo&type=event&event=${id}`);
    await page.clock.fastForward(4_000);
    await page.waitForFunction(() => document.querySelectorAll('[name="event_id"] option').length > 1);
    await fillValid(page);
    pages.push(page);
  }
  // 두 사람 모두 열린 목록을 보고 같은 자리를 누른다
  await Promise.all(pages.map((p) => p.locator('[data-booking-form] [data-submit]').click()));
  // 둘 다 답을 받을 때까지(접수 화면 또는 오류 상자)
  await Promise.all(pages.map((p) => p.waitForFunction(() => !document.querySelector<HTMLElement>('[data-booking-result]')?.hidden || !document.querySelector<HTMLElement>('[data-submit-error]')?.hidden)));
  const done = await Promise.all(pages.map((p) => p.locator('[data-booking-result]').isVisible()));
  assert.equal(dbEvents[0].seats, 2, '정원을 넘지 않음');
  assert.equal(dbEvents[0].is_closed, true, '마지막 자리가 차면 닫힘');
  const late: Page[] = [];
  for (const p of pages) {
    if (await p.locator('[data-submit-error]').isVisible()) late.push(p);
  }
  assert.equal(late.length, 1, `한 사람만 늦음(접수 화면 ${done.filter(Boolean).length})`);
  const reason = (await late[0].locator('[data-submit-reason]').textContent()) ?? '';
  // 센터 전화: 확정된 번호면 번호 + [센터 전화 걸기], 아직 자리표시([…전화번호])면 그 글 그대로(걸기 단추는 번호가 있을 때만 — 다른 안내와 같다)
  // 실제 센터 전화 꼴(centers.fallback.json — 송도 "032-831-1552 / 1553")도 받는지 먼저 본다(가짜 빌드는 자리표시만 들어감)
  const fullRe = /^방금 마감되었습니다\. 남은 자리는 (\d[\d -]*\d(?: \/ \d+)?|\[[^\]]+\]|센터 전화)(으로|로) 문의해 주세요\.$/;
  for (const phone of ['032-831-1552 / 1553', '032-716-6060', '[송도센터 전화번호]', '센터 전화']) {
    assert.ok(fullRe.test(`방금 마감되었습니다. 남은 자리는 ${phone}로 문의해 주세요.`), phone);
  }
  const m = fullRe.exec(reason);
  assert.ok(m, reason);
  assert.equal(await late[0].locator('[data-submit-generic]').isHidden(), true);
  assert.equal(await late[0].locator('[data-submit-error] [data-center-phone-link]').isVisible(), /^\d/.test(m[1]), '센터 전화 걸기(번호가 있을 때만)');
  assert.equal(caps.reduce((n, c) => n + c.posts.length, 0), 2);
  // 늦은 사람의 목록은 다시 불러온다(닫힌 일정은 이제 고를 수 없음 — 가짜 목록은 그대로라 다시 읽은 것만 본다)
  await late[0].waitForFunction(() => /설명회·간담회/.test(document.querySelector('[data-event-status]')?.textContent ?? ''));
  const w = late[0].viewportSize()?.width ?? 360;
  await late[0].locator('[data-submit-error]').scrollIntoViewIfNeeded();
  await late[0].screenshot({ path: `reports/forms-event-full-${w}.png` });
  for (const p of pages) await p.context().close();
});

test('설명회 참석: 주소(event=)의 일정이 마감 · 끝남 · 없음이면 조용히 넘기지 않고 한 줄 알린다', async () => {
  const ok = '00000000-0000-4000-8000-000000000021';
  const events = [
    { id: ok, title: '가짜 간담회', event_at: '2099-12-12T05:00:00Z', center_id: null, apply_until: null, is_visible: true, is_closed: false },
    { id: '00000000-0000-4000-8000-000000000022', title: '가짜 마감', event_at: '2099-12-13T05:00:00Z', center_id: null, apply_until: null, is_visible: true, is_closed: true },
    { id: '00000000-0000-4000-8000-000000000023', title: '가짜 신청 지남', event_at: '2099-12-14T05:00:00Z', center_id: null, apply_until: '2000-01-01T00:00:00Z', is_visible: true, is_closed: false },
  ];
  const line = '주소에 담긴 설명회·간담회·행사는 이 센터에서 지금 신청할 수 없습니다(신청 마감 · 끝남 · 공개 끝남).';
  for (const id of ['00000000-0000-4000-8000-000000000022', '00000000-0000-4000-8000-000000000023', '00000000-0000-4000-8000-0000000000ff']) {
    const page = await open();
    await mockSupabase(page, { events });
    await page.goto(`${BASE}/reserve/?center=songdo&type=event&event=${id}`);
    await page.clock.fastForward(4_000);
    await page.waitForFunction(() => document.querySelectorAll('[name="event_id"] option').length > 1);
    assert.equal(await page.locator('[data-booking-form] [name="event_id"]').inputValue(), '', `${id}: 골라지지 않음`);
    const status = (await page.locator('[data-event-status]').textContent()) ?? '';
    assert.ok(status.startsWith(line), `${id}: 안내 없음 — ${status}`);
    assert.match(status, /설명회·간담회·행사 1건$/);
    if (id.endsWith('22')) await page.screenshot({ path: 'reports/forms-event-direct-closed-360.png', fullPage: true });
    await page.context().close();
  }
  // 신청 받는 중인 일정은 안내 없이 골라진다
  const page = await open();
  await mockSupabase(page, { events });
  await page.goto(`${BASE}/reserve/?center=songdo&type=event&event=${ok}`);
  await page.clock.fastForward(4_000);
  await page.waitForFunction(() => document.querySelectorAll('[name="event_id"] option').length > 1);
  assert.equal(await page.locator('[data-booking-form] [name="event_id"]').inputValue(), ok);
  assert.ok(!((await page.locator('[data-event-status]').textContent()) ?? '').includes('주소에 담긴'));
  await page.context().close();
});

test('설명회 참석: DB 에서 내려간(공개 끝남) 일정에 신청하면 DB 판정 문구 그대로 거절되고 목록을 다시 불러온다', async () => {
  const page = await open();
  const id = '00000000-0000-4000-8000-000000000031';
  const captured = await mockSupabase(page, {
    events: [{ id, title: '가짜 설명회', event_at: '2099-12-12T05:00:00Z', center_id: null, apply_until: null, is_visible: true, is_closed: false }],
    dbEvents: [{ id, status: 'draft', is_closed: false, center_id: null, event_at: '2099-12-12T05:00:00Z', apply_until: null }],
  });
  await page.goto(`${BASE}/reserve/?center=songdo&type=event&event=${id}`);
  await page.clock.fastForward(4_000);
  await page.waitForFunction(() => document.querySelectorAll('[name="event_id"] option').length > 1);
  await fillValid(page);
  await page.locator('[data-booking-form] [data-submit]').click();
  await page.locator('[data-submit-error]').waitFor({ state: 'visible' });
  assert.equal(captured.posts.length, 1);
  assert.equal(captured.posts[0].body.event_id, id);
  assert.match((await page.locator('[data-submit-reason]').textContent()) ?? '', /지금 신청할 수 없습니다/);
  assert.equal(await page.locator('[data-booking-result]').isHidden(), true, '접수 완료 화면이 나오지 않는다');
  await until(() => captured.eventGets >= 2, '거절 뒤 목록을 다시 불러온다');
  await page.waitForFunction(() => /설명회·간담회/.test(document.querySelector('[data-event-status]')?.textContent ?? ''));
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

/**
 * 세 예약 화면(통합 메인 #reserve · 센터 메인 #reserve · /reserve/)이 같은 칸 · 같은 순서다(원장님 지적 2026-12-14 "3개 다 입력 칸이 조금씩 다르다").
 * 종류(test · consult · event)마다 보이는 칸 이름표 목록과 왼쪽 순서 단계(03 은 진단 테스트만)를 견준다.
 */
test('세 예약 화면: 종류마다 보이는 칸 이름 목록 · 순서 · 순서 단계가 같다', async () => {
  const pages = ['/', '/songdo/', '/reserve/?center=songdo'];
  type Shown = {
    labels: string[];
    /** 이름표에 "(선택)" 표시가 붙은 칸 */
    optionalLabels: string[];
    /** 관심 분야 "기타" 한 줄 글 칸이 보이는지(기타를 고른 뒤) */
    otherShown: boolean;
    steps: string[];
    center: string;
    terms: { required: string; optional: string };
    /** 거부 권리 뒷문장 "선택 항목은 적지 않아도 …"이 보이는지(CSS display) */
    refuseOptional: boolean;
  };
  const seen: Record<string, Record<string, Shown>> = {};
  for (const path of pages) {
    const page = await open();
    await mockSupabase(page, { events: [] });
    await page.goto(`${BASE}${path}`);
    await page.locator('#reserve').scrollIntoViewIfNeeded();
    for (const kind of ['test', 'consult', 'event']) {
      await page.selectOption('#reserve [data-booking-form] [name="kind"]', kind);
      // 관심 분야가 보이면 "기타"를 골라 한 줄 글 칸을 연다(그 칸이 보일 때만 동의문에 "기타 직접 입력 포함"을 기대한다)
      const other = page.locator('#reserve .bf-chip', { hasText: '기타' }).locator('input');
      if ((await other.isVisible()) && !(await other.isChecked())) await other.check();
      const shown = await page.evaluate(() => {
        const sec = document.querySelector('#reserve')!;
        const visible = (el: Element) => !el.closest('[hidden]');
        return {
          labels: [...sec.querySelectorAll('[data-booking-form] .bf-label')].filter(visible).map((el) => (el.firstChild?.textContent ?? '').trim()),
          optionalLabels: [...sec.querySelectorAll('[data-booking-form] .bf-label')]
            .filter((el) => visible(el) && el.querySelector('.bf-label__opt'))
            .map((el) => (el.firstChild?.textContent ?? '').trim()),
          otherShown: (() => {
            const el = sec.querySelector('[data-booking-form] [name="interest_other"]');
            return Boolean(el && visible(el));
          })(),
          refuseOptional: getComputedStyle(sec.querySelector('.bf-terms [data-refuse-optional]')!).display !== 'none',
          steps: [...sec.querySelectorAll('ol li')].filter(visible).map((el) => el.querySelector('.numeral')?.textContent ?? ''),
          center: (sec.querySelector('[name="center_id"]') as HTMLSelectElement | null)?.tagName ?? '',
          // 동의문 "수집 항목"의 필수 · 선택 줄에서 보이는 글(숨은 항목 · 숨은 줄은 뺌, 펼치지 않아도 hidden 으로 판정)
          terms: (() => {
            const shownText = (el: Element | null): string =>
              !el || (el instanceof HTMLElement && el.hidden)
                ? ''
                : [...el.childNodes].map((n) => (n instanceof Element ? shownText(n) : (n.textContent ?? ''))).join('');
            const tidy = (t: string) => t.replace(/\s+/g, ' ').trim();
            return {
              required: tidy(shownText(sec.querySelector('.bf-terms [data-terms-required]'))),
              optional: tidy(shownText(sec.querySelector('.bf-terms [data-terms-optional]'))),
            };
          })(),
        };
      });
      (seen[kind] ??= {})[path] = shown;
    }
    // 참석 → 진단 테스트로 되돌리면 거부 권리 뒷문장이 바로 다시 보인다
    await page.selectOption('#reserve [data-booking-form] [name="kind"]', 'test');
    assert.notEqual(
      await page.locator('#reserve .bf-terms [data-refuse-optional]').evaluate((el) => getComputedStyle(el).display),
      'none',
      `${path}: 진단 테스트로 되돌리면 선택 항목 문장`,
    );
    await page.context().close();
  }
  for (const kind of ['test', 'consult', 'event']) {
    const [first, ...rest] = pages.map((p) => seen[kind][p]);
    assert.ok(first.labels.includes('센터') && first.labels.includes('학부모 연락처'), `${kind}: ${first.labels.join(',')}`);
    for (const [i, s] of rest.entries()) {
      assert.deepEqual(s, first, `${kind}: ${pages[i + 1]} 이 ${pages[0]} 와 다름`);
    }
    assert.equal(first.center, 'SELECT', '센터 칸은 세 곳 모두 고르기 칸');
    assert.deepEqual(first.steps, kind === 'test' ? ['01', '02', '03'] : ['01', '02'], `${kind}: 순서 단계`);
  }
  assert.ok(seen.consult['/'].labels.includes('상담 방식'));
  // 관심 분야: 진단 테스트 · 상담만(설명회 참석은 칸 · 동의문 수집 항목 모두 숨김), 과목: 진단 테스트만(상담 — 원장님 결정 2026-12-14, 설명회 참석 — live-ui-audit U2)
  assert.ok(seen.test['/'].labels.includes('관심 분야') && seen.consult['/'].labels.includes('관심 분야'));
  assert.ok(!seen.event['/'].labels.includes('관심 분야'));
  assert.ok(seen.test['/'].labels.includes('과목'));
  assert.ok(!seen.consult['/'].labels.includes('과목'), '상담에는 과목 칸 없음');
  assert.ok(!seen.event['/'].labels.includes('과목'), '설명회 참석에는 과목 칸 없음');
  assert.ok(!seen.test['/'].labels.includes('궁금한 점'), '궁금한 점 글 칸은 없앰');
  // 보이는 칸 = 동의문 수집 항목(채점 #151): 보이는 칸 이름 전체에서 개인정보가 아닌 칸(예약 내용 고르기)만 빼고 나머지를 모두 견준다.
  // 양식에 개인정보 칸이 새로 생기면(동의문을 고치지 않으면) 여기서 떨어진다. "(선택)" 표시 칸은 선택 줄로.
  const NOT_PERSONAL = new Set(['예약 종류', '센터', '과목', '상담 방식', '설명회·간담회·행사 선택']);
  /** 희망 날짜 · 희망 시간 두 칸은 동의문에서 "희망 날짜·시간" 한 항목 */
  const merge = (names: string[]) => {
    const out: string[] = [];
    for (const n of names) {
      if (n === '희망 시간' && out.at(-1) === '희망 날짜·시간') continue;
      out.push(n === '희망 날짜' ? '희망 날짜·시간' : n);
    }
    return out;
  };
  for (const kind of ['test', 'consult', 'event']) {
    for (const p of pages) {
      const s = seen[kind][p];
      const personal = s.labels.filter((n) => !NOT_PERSONAL.has(n));
      const required = merge(personal.filter((n) => !s.optionalLabels.includes(n)));
      const optional = personal.filter((n) => s.optionalLabels.includes(n)).map((n) => (n === '관심 분야' && s.otherShown ? `${n}(기타 직접 입력 포함)` : n));
      assert.equal(s.terms.required, `필수: ${required.join(', ')}`, `${kind} ${p}: 보이는 필수 칸 = 동의문 필수 항목`);
      assert.equal(s.terms.optional, optional.length ? `선택: ${optional.join(', ')}` : '', `${kind} ${p}: 보이는 선택 칸 = 동의문 선택 항목(참석은 줄 숨김)`);
      // 거부 권리 뒷문장("선택 항목은 적지 않아도 …")은 선택 항목이 있을 때만
      assert.equal(s.refuseOptional, optional.length > 0, `${kind} ${p}: 거부 권리의 선택 항목 문장`);
    }
  }
  assert.ok(seen.test['/'].otherShown, '기타를 고르면 한 줄 글 칸이 보인다');
  assert.ok(seen.event['/'].labels.includes('설명회·간담회·행사 선택') && !seen.event['/'].labels.includes('희망 날짜'));
});

/**
 * 채점 #136 고침: 설명회 참석이면 ① 제목이 글 속 예약 창과 같은 "참석 예약" ② 학부모 연락처가 768px+ 에서 한 줄 전체(짝 희망 날짜가 숨음),
 * 종류를 되돌리면 둘 다 원래대로. ③ 기타 글 칸에 보이는 안내(placeholder = 낭독기 이름). 세 예약 화면이 같아야 한다.
 */
test('세 예약 화면: 참석이면 제목 "참석 예약" · 학부모 연락처 한 줄 전체(1440), 되돌리면 원래대로 · 기타 글 칸 안내', async () => {
  const pages = ['/', '/songdo/', '/reserve/?center=songdo'];
  const seen: Record<string, unknown[]> = {};
  for (const path of pages) {
    const page = await open(1440);
    await mockSupabase(page, { events: [] });
    await page.goto(`${BASE}${path}`);
    const read = () =>
      page.evaluate(() => {
        const sec = document.querySelector('#reserve')!;
        const form = sec.querySelector('[data-booking-form]')!.getBoundingClientRect();
        const phone = sec.querySelector('[name="parent_phone"]')!.closest('.bf-field')!.getBoundingClientRect();
        const center = sec.querySelector('[name="center_id"]')!.closest('.bf-field')!.getBoundingClientRect();
        const student = sec.querySelector('[name="student_name"]')!.closest('.bf-field')!.getBoundingClientRect();
        const school = sec.querySelector('[name="school"]')!.closest('.bf-pair')!.getBoundingClientRect();
        const other = sec.querySelector<HTMLInputElement>('[name="interest_other"]')!;
        return {
          // 보이는 제목 글(숨은 span 뺌, <br> 은 띄어쓰기) — 통합 메인은 나타나기 움직임 전이라 innerText 를 쓰지 않는다
          title: [...sec.querySelectorAll<HTMLElement>('#reserve-title [data-title-kind]')]
            .filter((el) => !el.hidden)
            .map((el) => [...el.childNodes].map((n) => (n.nodeName === 'BR' ? ' ' : n.textContent)).join(''))
            .join('')
            .replace(/\s+/g, ' ')
            .trim(),
          phoneFull: Math.abs(phone.width - form.width) < 1,
          // 설명회 참석이면 센터의 짝(과목)이 숨으므로 센터가 한 줄 전체(live-ui-audit U2)
          centerFull: Math.abs(center.width - form.width) < 1,
          // 학생 이름 | 학교 · 학년은 늘 같은 줄 2열
          studentPair: Math.round(student.top) === Math.round(school.top) && student.width < form.width / 2 + 1,
          placeholder: other.placeholder,
          otherName: other.labels?.[0]?.textContent ?? '',
        };
      });
    const rows = [await read()];
    for (const kind of ['event', 'consult', 'test']) {
      await page.selectOption('#reserve [data-booking-form] [name="kind"]', kind);
      rows.push(await read());
    }
    seen[path] = rows;
    await page.context().close();
  }
  const [first, ...rest] = pages.map((p) => seen[p]);
  for (const [i, s] of rest.entries()) assert.deepEqual(s, first, `${pages[i + 1]} 이 ${pages[0]} 와 다름`);
  const [start, event, consult, back] = first as { title: string; phoneFull: boolean; centerFull: boolean; studentPair: boolean; placeholder: string; otherName: string }[];
  assert.equal(start.title, '진단 테스트 · 상담 예약');
  assert.equal(event.title, '참석 예약', '참석이면 글 속 예약 창과 같은 제목');
  assert.equal(consult.title, '진단 테스트 · 상담 예약', '되돌리면 원래 제목');
  assert.equal(back.title, '진단 테스트 · 상담 예약');
  assert.equal(start.phoneFull, false, '진단 테스트: 학부모 연락처 | 희망 날짜 짝');
  assert.equal(event.phoneFull, true, '참석: 학부모 연락처 한 줄 전체(오른쪽 반 빈 줄 없음)');
  assert.equal(consult.phoneFull, false);
  assert.equal(back.phoneFull, false);
  assert.equal(start.centerFull, false, '진단 테스트: 센터 | 과목 짝');
  assert.equal(event.centerFull, true, '참석: 과목이 숨어 센터 한 줄 전체(오른쪽 반 빈칸 없음)');
  assert.equal(consult.centerFull, false, '상담: 센터 | 상담 방식 짝');
  assert.equal(back.centerFull, false);
  for (const [i, r] of [start, event, consult, back].entries()) assert.equal(r.studentPair, true, `${i}: 학생 이름 | 학교 · 학년 2열`);
  assert.equal(start.placeholder, '기타 관심 분야(100자 이내)', '기타 글 칸에 보이는 안내');
  assert.equal(start.placeholder, start.otherName, '보이는 안내 = 낭독기 이름');
});

test('/reserve/?type=event 로 바로 열면 처음부터 제목 · 탭 제목이 "참석 예약", 종류를 바꾸면 탭 제목도 돌아온다', async () => {
  const page = await open(1440);
  await mockSupabase(page, { events: [] });
  await page.goto(`${BASE}/reserve/?center=songdo&type=event`);
  const title = () => page.locator('#reserve-title').innerText().then((t) => t.replace(/\s+/g, ' ').trim());
  assert.equal(await page.locator('h1#reserve-title').count(), 1);
  assert.equal(await title(), '참석 예약');
  assert.match(await page.title(), /^참석 예약 \| /);
  assert.equal(await page.locator('#reserve [name="parent_phone"]').evaluate((el) => el.closest('.bf-field')!.classList.contains('bf-full')), true);
  // 빌드 HTML 그대로(스크립트가 바꾸기 전에도): 과목 숨김 · 센터 한 줄 전체
  assert.equal(await page.locator('#reserve [name="subject"]').isHidden(), true);
  assert.equal(await page.locator('#reserve [name="center_id"]').evaluate((el) => el.closest('.bf-field')!.classList.contains('bf-full')), true);
  await page.selectOption('#reserve [data-booking-form] [name="kind"]', 'test');
  assert.equal(await page.locator('#reserve [name="subject"]').isVisible(), true, '진단 테스트로 바꾸면 과목 칸');
  assert.equal(await page.locator('#reserve [name="center_id"]').evaluate((el) => el.closest('.bf-field')!.classList.contains('bf-full')), false);
  assert.equal(await title(), '진단 테스트 · 상담 예약');
  assert.match(await page.title(), /^진단 테스트 · 상담 예약 \| /);
  await page.context().close();
});

/** 채점 #136 고침(총괄 8): 접수 완료 화면은 세 예약 화면에서 바깥 흰 상자 한 겹(안쪽 테두리 상자 없음) — 글 속 예약 창(한 겹)과 같게 */
test('세 예약 화면: 접수 완료 화면은 테두리 상자 한 겹', async () => {
  for (const path of ['/', '/songdo/', '/reserve/?center=songdo']) {
    const page = await open();
    await mockSupabase(page);
    await page.goto(`${BASE}${path}`);
    await page.clock.fastForward(4_000);
    if (path === '/') await page.selectOption('#reserve [name="center_id"]', 'songdo');
    await page.locator('#reserve').scrollIntoViewIfNeeded();
    await fillValid(page);
    await page.locator('#reserve [data-booking-form] [data-submit]').click();
    const result = page.locator('#reserve [data-booking-result]');
    await result.waitFor({ state: 'visible' });
    const boxes = await result.evaluate((el) => {
      const out: string[] = [];
      for (let n: Element | null = el; n && n.id !== 'reserve'; n = n.parentElement) {
        if (parseFloat(getComputedStyle(n).borderTopWidth) > 0) out.push(n.className);
      }
      return out;
    });
    assert.deepEqual(boxes, ['reserve__form'], `${path}: 테두리 상자 ${boxes.join(' > ')}`);
    await page.context().close();
  }
});

test('개인정보처리방침 수집 항목(필수 · 선택)과 보관 기간이 예약 동의문과 같다', async () => {
  const page = await open();
  await page.goto(`${BASE}/reserve/?center=songdo&type=test`);
  // 진단 테스트 동의문은 수집 항목이 가장 많다(참석은 그 일부)
  const text = async (sel: string) => ((await page.locator(sel).textContent()) ?? '').replace(/\s+/g, ' ').trim();
  const list = (t: string, head: string) => (t.startsWith(head) ? t.slice(head.length) : t).split(', ');
  const required = list(await text('#reserve .bf-terms [data-terms-required]'), '필수: ');
  const optional = list(await text('#reserve .bf-terms [data-terms-optional]'), '선택: ');
  const retention = await text('#reserve .bf-terms strong[data-terms-retention]');
  // 보관 기간 3년(원장님 확정 2026-12-17) — 예약 동의 묶음 어디에도 "1년" 이 남지 않는다
  assert.equal(retention, '예약 접수일로부터 3년 동안 보관하고, 기간이 지나거나 삭제를 요청하시면 지체 없이 파기합니다.');
  assert.doesNotMatch(await text('#reserve .bf-terms'), /1년/);
  // 동의 칸은 미리 체크하지 않는다 · 동의 묶음에 "확정 필요" 자리표시 없음
  assert.equal(await page.locator('#reserve [name="privacy_agreed"]').isChecked(), false);
  assert.doesNotMatch(await text('#reserve .bf-consent'), /확정 필요/);
  await page.goto(`${BASE}/privacy/`);
  const policyRequired = list(await text('#common [data-items-required]'), '');
  const policyOptional = list(await text('#common [data-items-optional]'), '');
  assert.deepEqual(required, ['학생 이름', '학교', '학년', '학부모 연락처', '희망 날짜·시간']);
  assert.deepEqual(policyRequired, required, '처리방침 필수 항목 = 동의문 필수 항목');
  assert.deepEqual(policyOptional, optional, '처리방침 선택 항목 = 동의문 선택 항목');
  // 보관 기간: 같은 상수(src/lib/privacy.ts RETENTION_PERIOD)에서 나온 두 문장 — 기간 부분이 같다
  const policyRetention = await text('#common strong[data-policy-retention]');
  const period = (t: string) => t.match(/^예약 접수일로부터 \d+년/)?.[0];
  assert.ok(period(retention), retention);
  assert.equal(period(policyRetention), period(retention), `동의문 "${retention}" · 방침 "${policyRetention}"`);
  assert.equal(policyRetention, retention, '처리방침 4절 = 동의문 보유·이용 기간');
  assert.doesNotMatch(await text('main'), /1년/, '처리방침 본문에 1년 없음');
  await page.context().close();
});

test('센터 메인: 센터 칸에 그 센터가 골라져 있고, 그대로 제출하면 그 센터로 접수된다', async () => {
  const page = await open();
  const captured = await mockSupabase(page);
  await page.goto(`${BASE}/songdo/`);
  await page.clock.fastForward(4_000);
  assert.equal(await page.locator('#reserve [name="center_id"]').inputValue(), 'songdo');
  await page.locator('#reserve').scrollIntoViewIfNeeded();
  await fillValid(page);
  await page.locator('[data-booking-form] [data-submit]').click();
  await page.locator('[data-booking-result]').waitFor({ state: 'visible' });
  assert.match((await page.locator('[data-booking-result]').textContent()) ?? '', /송도센터에서 확인 후/);
  assert.equal(captured.posts[0].body.center_id, 'songdo');
  await page.context().close();
});

test('관심 분야: 여러 개 · 기타 글은 한 줄로 저장, 기타를 풀면 글 칸이 숨고 보내지 않음 · 상담은 과목을 보내지 않음', async () => {
  const page = await open();
  const captured = await mockSupabase(page);
  await page.goto(`${BASE}/reserve/?center=songdo&type=consult`);
  await page.clock.fastForward(4_000);
  const form = '[data-booking-form]';
  assert.equal(await page.locator(`${form} [name="subject"]`).isHidden(), true, '상담에는 과목 칸 없음');
  const other = page.locator(`${form} [name="interest_other"]`);
  assert.equal(await other.isHidden(), true);
  await page.locator(`${form} .bf-chip`, { hasText: '과학 사고력' }).click();
  await page.locator(`${form} .bf-chip`, { hasText: '수학 교과' }).click();
  // 키보드로 기타: Tab 으로 가서 Space
  await page.locator(`${form} input[name="interest"][value="기타"]`).focus();
  await page.keyboard.press('Space');
  assert.equal(await other.isVisible(), true, '기타를 고르면 글 칸이 보임');
  assert.equal(await page.evaluate(() => (document.activeElement as HTMLInputElement | null)?.name), 'interest_other', '글 칸으로 초점');
  assert.equal(await other.getAttribute('maxlength'), '100');
  await other.fill('코딩 대회');
  await fillValid(page);
  await page.locator(`${form} [data-submit]`).click();
  await page.locator('[data-booking-result]').waitFor({ state: 'visible' });
  assert.equal(captured.posts[0].body.message, '관심 분야: 수학 교과, 과학 사고력 / 기타: 코딩 대회');
  assert.equal(captured.posts[0].body.subject, null, '상담은 과목을 보내지 않음');
  await page.context().close();

  // 기타를 풀면 글 칸이 숨고 그 글은 보내지 않는다 · 진단 테스트는 과목을 보낸다
  const p2 = await open();
  const c2 = await mockSupabase(p2);
  await p2.goto(`${BASE}/reserve/?center=songdo&type=test`);
  await p2.clock.fastForward(4_000);
  const toggle = p2.locator(`${form} .bf-chip`, { hasText: '기타' });
  await toggle.click();
  await p2.locator(`${form} [name="interest_other"]`).fill('보내지 않을 글');
  await toggle.click();
  assert.equal(await p2.locator(`${form} [name="interest_other"]`).isHidden(), true);
  await p2.locator(`${form} .bf-chip`, { hasText: '영재교육원 준비' }).click();
  await fillValid(p2);
  await p2.locator(`${form} [data-submit]`).click();
  await p2.locator('[data-booking-result]').waitFor({ state: 'visible' });
  assert.equal(c2.posts[0].body.message, '관심 분야: 영재교육원 준비');
  assert.equal(c2.posts[0].body.subject, 'math');
  await p2.context().close();
});

test('설명회 대상 학년 불일치 알림(막지 않음) · 재원생 대상 배지/안내(Item 165)', async () => {
  const page = await open();
  const ev = {
    id: 'ev-target-1',
    kind: 'briefing',
    title: '[가짜] 초중등 설명회',
    event_at: '2099-05-15T05:00:00.000Z',
    ends_at: '2099-05-15T06:30:00.000Z',
    apply_until: null,
    center_id: 'songdo',
    location: '송도센터 세미나실',
    target: '학부모',
    target_grades: ['초5', '초6', '중1'],
    enrolled_only: true,
    is_visible: true,
    is_closed: false,
  };
  const captured = await mockSupabase(page, { events: [ev] });
  await page.goto(`${BASE}/reserve/?center=songdo&type=event`);
  await page.clock.fastForward(4_000);
  const form = '[data-booking-form]';
  await page.locator(`${form} [name="event_id"]`).selectOption('ev-target-1');
  const pick = page.locator(`${form} [data-event-pick]`);
  await pick.waitFor({ state: 'visible' });
  const pickText = (await pick.textContent()) ?? '';
  assert.ok(pickText.includes('대상: 초5~중1 학부모'), pickText);
  assert.ok(pickText.includes('재원생 대상'), pickText);
  assert.ok(pickText.includes('재원생 중심의 설명회입니다'), pickText);

  const mismatch = page.locator(`${form} [data-grade-mismatch]`);
  assert.equal(await mismatch.isHidden(), true);
  await page.locator(`${form} [name="grade"]`).selectOption('초4');
  assert.equal(await mismatch.isVisible(), true);
  assert.equal((await mismatch.textContent())?.trim(), '이 설명회는 초5~중1 대상이지만, 다른 학년도 예약하실 수 있습니다.');

  // 대상 학년에 포함되는 학년을 고르면 알림이 숨는다
  await page.locator(`${form} [name="grade"]`).selectOption('초6');
  assert.equal(await mismatch.isHidden(), true);

  // 다시 대상 밖 학년(초4)으로 두고 제출해도 막지 않고 정상 접수된다
  await page.locator(`${form} [name="grade"]`).selectOption('초4');
  await page.locator(`${form} [name="student_name"]`).fill('김민수');
  await page.locator(`${form} [name="school"]`).fill('송도초');
  await page.locator(`${form} [name="parent_phone"]`).fill('010-1234-5678');
  await page.locator(`${form} [name="privacy_agreed"]`).check();
  await page.locator(`${form} [data-submit]`).click();
  await page.locator('[data-booking-result]').waitFor({ state: 'visible' });
  assert.equal(captured.posts.length, 1);
  assert.equal(captured.posts[0].body.grade, '초4');
  assert.equal(captured.posts[0].body.event_id, 'ev-target-1');
  await page.context().close();
});

test('PR #248 권고 #1 · #2: 로딩 중 센터 비우기(disabled 복구 · 앞 요청 무시) · 0건으로 칸이 사라질 때 초점 유지', async () => {
  const page = await open();
  const pending: (() => void)[] = [];
  const flush = () => pending.splice(0).forEach((fn) => fn());
  await page.route('**/rest/v1/events**', async (route: Route) => {
    await new Promise<void>((r) => {
      pending.push(r);
    });
    await route.fulfill({ status: 200, contentType: 'application/json', body: '[]' });
  });
  await page.goto(`${BASE}/reserve/?center=songdo&type=event`);
  const form = '[data-booking-form]';
  // 로딩 중 확인
  assert.equal(await page.locator(`${form} [name="event_id"]`).isDisabled(), true);
  // 센터를 빈 값으로 되돌림 → disabled 즉시 복구 + 뒤늦게 온 songdo 0건 응답 무시
  await page.locator(`${form} [name="center_id"]`).selectOption('');
  assert.equal(await page.locator(`${form} [name="event_id"]`).isDisabled(), false, '센터를 비우면 선택 칸 잠금 해제');
  flush();
  await page.waitForTimeout(100);
  assert.equal(await page.locator(`${form} [data-event-empty]`).isHidden(), true, '이전 요청 응답이 화면을 덮지 않는다');

  // 권고 #2: 다시 센터를 골라 로딩 중에 아래 칸(#booking-student_name)에 초점을 둔 상태에서 0건 응답 완료 → BODY 가 아니라 단추로 초점 이동
  await page.locator(`${form} [name="center_id"]`).selectOption('songdo');
  await page.locator(`${form} [name="student_name"]`).focus();
  flush();
  await page.locator(`${form} [data-event-empty]`).waitFor({ state: 'visible' });
  const focused = await page.evaluate(() => ({
    tag: document.activeElement?.tagName,
    sw: document.activeElement?.getAttribute('data-switch-kind'),
  }));
  assert.notEqual(focused.tag, 'BODY', '칸이 사라져도 초점이 BODY 로 소실되지 않는다');
  assert.equal(focused.sw, 'test', '0건 단추로 초점 이동');
  await page.context().close();
});

// ── 운영 점검 Item 166: 센터 쉬는 요일 · 날짜와 희망 시간 맞추기 · 접수 요약 · 다른 자녀 ──

/**
 * 가짜 DB 빌드는 센터 운영 요일 글(hours)이 비어 있어 쉬는 요일이 없다(막지 않음). 이 시험만 화면의 센터 자료(data-centers)에
 * 운영 DB 와 같은 값(centers.fallback.json 의 hours — 다섯 센터 모두 일요일만 쉼, 원장님 확정 2026-12-19)에서 읽은 쉬는 요일을 넣는다 — 읽는 함수는 빌드와 같은 closedWeekdays.
 * fake: 센터 id → 가짜 운영 글(운영 값 아님). 월요일 휴무 장면처럼 실제 센터에 없는 경우를 만들 때만 쓴다.
 */
async function withRealHours(page: Page, phone?: string, fake: Record<string, string> = {}): Promise<void> {
  const { closedWeekdays } = await import('../../../lib/booking-more.ts');
  const { default: rows } = await import('../../../data/centers.fallback.json', { with: { type: 'json' } });
  const hours = new Map((rows as { id: string; hours?: string }[]).map((c) => [c.id, fake[c.id] ?? c.hours ?? null]));
  await page.route(
    (url) => /^\/(reserve\/|songdo\/|cheongna\/|baegot\/|gimpo\/)?$/.test(url.pathname),
    async (route) => {
      if (route.request().resourceType() !== 'document') return route.continue();
      const res = await route.fetch();
      const html = (await res.text()).replace(/data-centers="([^"]*)"/g, (_m, raw: string) => {
        const list = JSON.parse(raw.replace(/&quot;/g, '"').replace(/&amp;/g, '&')) as { id: string; closed: number[] | null; phone: string | null; phoneText: string }[];
        for (const c of list) {
          c.closed = closedWeekdays(hours.get(c.id));
          // 전화 걸기 링크 시험용 가짜 번호(가짜 DB 는 전화번호가 없다)
          if (phone) c.phone = c.phoneText = phone;
        }
        return `data-centers="${JSON.stringify(list).replace(/&/g, '&amp;').replace(/"/g, '&quot;')}"`;
      });
      await route.fulfill({ response: res, body: html });
    },
  );
}

/**
 * 날짜에 걸린 날(일요일 · 쉬는 날)에 보내면: 날짜 칸이 aria-invalid 로 걸리고 초점이 가며, 안내 문장은 화면에 한 번만 보인다
 * (날짜 칸 아래 안내 줄 — 오류 상자에 같은 말을 또 쓰지 않음, 운영 점검 live-1218d 고칠 것 1).
 */
async function dayErrorOnce(page: Page, form: string, text: string, label: string): Promise<void> {
  const date = page.locator(`${form} [name="preferred_date"]`);
  await page.waitForFunction((f) => document.querySelector(`${f} [name="preferred_date"]`)?.getAttribute('aria-invalid') === 'true', form);
  assert.equal(await date.evaluate((el) => el === document.activeElement), true, `${label}: 날짜 칸으로 초점`);
  const seen = await page.locator(form).evaluate((el) => (el as HTMLElement).innerText);
  assert.equal(seen.split(text).length - 1, 1, `${label}: 안내 "${text}" 가 화면에 한 번만`);
  assert.ok(((await page.locator(`${form} [data-day-hint]`).textContent()) ?? '').startsWith(text), `${label}: 날짜 칸 아래 안내`);
  // 화면 읽기도 한 번만: 날짜 칸 설명(aria-describedby = 안내 줄 + 오류 상자)은 숨긴 오류 상자의 글자도 읽으므로, 상자를 숨길 때 글자도 비워야 한다(PR #258 채점 고칠 것 1)
  const desc = await axDescription(page, `${form} [name="preferred_date"]`);
  assert.equal(desc.split(text).length - 1, 1, `${label}: 날짜 칸 설명(화면 읽기)에 안내 한 번만 — "${desc}"`);
}

/** 오늘(로컬)에서 days 일 뒤부터 처음 오는 그 요일(0=일 … 6=토) */
function nextDay(weekday: number, days = 7): string {
  const t = new Date(Date.now() + days * 86_400_000);
  t.setDate(t.getDate() + ((weekday - t.getDay() + 7) % 7));
  return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`;
}

test('센터 메인: 양식이 화면 가까이 오면 늦게 받는 조각(booking-send)을 미리 받아, 날짜를 처음 고를 때 일요일 안내가 받기를 기다리지 않는다(느린 회선 400ms — 고치기 전 약 570ms, 방문자 점검 1220 뺀 것)', async () => {
  for (const path of ['/songdo/', '/cheongna/']) {
    // 시계를 멈추지 않는 창(open() 의 가짜 시계는 늦게 받기 · 그리기 차례를 멈춘다)
    const context = await browser.newContext({ viewport: { width: 360, height: 780 }, locale: 'ko-KR' });
    const page = await context.newPage();
    await mockSupabase(page);
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Network.enable');
    await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 400, downloadThroughput: 1_000_000, uploadThroughput: 1_000_000 });
    await page.goto(`${BASE}${path}`, { waitUntil: 'domcontentloaded' });
    const form = page.locator('[data-booking-form]').first();
    const chunk = () => page.evaluate(() => performance.getEntriesByType('resource').some((r) => /\/booking-send\.[\w-]+\.js$/.test(r.name)));
    assert.equal(await chunk(), false, `${path}: 양식이 멀 때는 받지 않는다(첫 화면 그대로)`);
    await form.scrollIntoViewIfNeeded();
    // 양식을 만지기 전에 받는다 — 그 조각이 쓰는 파일(booking-more · booking-phone)까지. 시험 서버(HTTP/1.1)는 여섯 개씩만 받아 첫 파일만 보면 나머지가 아직 줄에 있을 수 있다
    await page.waitForFunction(
      () => ['send', 'more', 'phone'].every((n) => performance.getEntriesByType('resource').some((r) => new RegExp(`/booking-${n}\\.[\\w-]+\\.js$`).test(r.name) && (r as PerformanceResourceTiming).responseEnd > 0)),
      null,
      { timeout: 8_000 },
    );
    await form.locator('[name="preferred_date"]').fill(nextDay(0));
    await form.locator('[data-day-hint]').filter({ hasText: /^일요일은 온라인 예약을 받지 않습니다\./ }).waitFor({ timeout: 250 });
    await context.close();
  }
});

test('일요일: 어느 센터나 온라인 예약 날짜로 받지 않고 전화 안내 + 전화 걸기 링크, 보내면 같은 말(모순된 "시간을 선택" 없음), 다른 날짜면 바로 풀림 — /reserve/ · 통합 메인 · 센터 페이지', async () => {
  const TEL = '032-000-0000';
  const SUNDAY = '일요일은 온라인 예약을 받지 않습니다. 평일 · 토요일 날짜를 골라 주세요.';
  for (const path of ['/reserve/?center=cheongna&type=consult', '/', '/cheongna/']) {
    const page = await open();
    await withRealHours(page, TEL);
    const captured = await mockSupabase(page);
    await page.goto(`${BASE}${path}`);
    await page.clock.fastForward(4_000);
    const form = '[data-booking-form]';
    if (path === '/') await page.selectOption(`${form} [name="center_id"]`, 'cheongna');
    await page.locator(form).scrollIntoViewIfNeeded();
    const dayHint = page.locator(`${form} [data-day-hint]`);
    assert.equal(await dayHint.getAttribute('hidden'), null, `${path}: 알림 줄은 hidden 없이 늘 그려 둔다(화면 읽기)`);
    assert.equal(await dayHint.getAttribute('role'), 'status');
    await fillValid(page);
    await page.fill(`${form} [name="preferred_date"]`, nextDay(0));
    await dayHint.waitFor({ state: 'visible' });
    const text = (await dayHint.textContent()) ?? '';
    assert.ok(text.startsWith(SUNDAY), `${path}: ${text}`);
    assert.doesNotMatch(text, /불가|휴무/, '일요일은 휴무 안내가 아니라 같은 일요일 안내');
    const call = dayHint.locator('a.bf-call');
    assert.equal(await call.getAttribute('href'), 'tel:0320000000', path);
    assert.equal(await call.textContent(), `${TEL} 전화 걸기`);
    assert.ok(((await call.boundingBox())?.height ?? 0) >= 44, '전화 걸기 터치 44px');
    assert.deepEqual(await page.locator(`${form} [name="preferred_time"] option:not([value=""])`).evaluateAll((os) => os.map((o) => (o as HTMLOptionElement).disabled)), [true, true, true, true, true], '일요일 시간 보기는 만들지 않음');
    // 보내기: 날짜 칸에 걸리고(같은 말은 날짜 칸 아래 안내 한 번만), 시간 칸에 "희망 시간을 선택해 주세요." 없음
    await page.locator(`${form} [data-submit]`).click();
    await dayErrorOnce(page, form, SUNDAY, path);
    assert.equal(await page.locator(`${form} [data-error-for="preferred_time"]`).isHidden(), true, `${path}: 모순된 시간 오류 없음`);
    assert.equal(captured.posts.length, 0);
    // 다른 날짜(수요일)를 고르면 바로 풀린다
    await page.fill(`${form} [name="preferred_date"]`, nextDay(3));
    await page.waitForFunction(() => (document.querySelector('[data-booking-form] [data-day-hint]')?.textContent ?? '') === '');
    assert.equal(await dayHint.isHidden(), true, '빈 알림 줄은 높이 0');
    await page.selectOption(`${form} [name="preferred_time"]`, '평일 14:00–16:00');
    await page.locator(`${form} [data-submit]`).click();
    await page.locator('[data-booking-result]').waitFor({ state: 'visible' });
    assert.equal(captured.posts[0].body.center_id, 'cheongna', path);
    await page.context().close();
  }
});

test('실제 운영 요일(원장님 확정 2026-12-19): 다섯 센터 모두 월요일 · 토요일은 받고 휴무 안내가 없다 — /reserve/', async () => {
  const page = await open();
  await withRealHours(page);
  await mockSupabase(page);
  await page.goto(`${BASE}/reserve/?type=consult`);
  await page.clock.fastForward(4_000);
  const form = '[data-booking-form]';
  const ids = await page.locator(`${form} [name="center_id"] option:not([value=""])`).evaluateAll((os) => os.map((o) => (o as HTMLOptionElement).value));
  assert.ok(ids.length >= 4, ids.join(','));
  for (const id of ids) {
    await page.selectOption(`${form} [name="center_id"]`, id);
    for (const day of [1, 6]) {
      await page.fill(`${form} [name="preferred_date"]`, nextDay(day));
      await page.waitForFunction(() => (document.querySelector('[data-booking-form] [data-day-hint]')?.textContent ?? '') === '');
      const open = await page.locator(`${form} [name="preferred_time"] option:not([value=""])`).evaluateAll((os) => os.filter((o) => !(o as HTMLOptionElement).disabled).length);
      assert.ok(open > 0, `${id} ${day}요일: 고를 시간이 있어야 함`);
    }
  }
  await page.context().close();
});

test('센터 쉬는 요일(가짜 자료 — 송도 자리에 "일 · 월 정기휴무" 글을 넣음, 실제 값 아님): 월요일은 희망 시간을 모두 막고 휴무 안내 + 전화 걸기 한 번만 · 제출 막음, 배곧 월요일은 그대로 — /reserve/ · 통합 메인 · 센터 페이지', async () => {
  const TEL = '032-000-0000';
  const CLOSED = '송도센터는 월요일 정기 휴무입니다. 다른 날짜를 골라 주세요.';
  for (const path of ['/reserve/?center=songdo&type=consult', '/', '/songdo/']) {
    const page = await open();
    await withRealHours(page, TEL, { songdo: FAKE_HOURS_MON_CLOSED });
    const captured = await mockSupabase(page);
    await page.goto(`${BASE}${path}`);
    await page.clock.fastForward(4_000);
    const form = '[data-booking-form]';
    if (path !== '/songdo/') await page.selectOption(`${form} [name="center_id"]`, 'songdo');
    await page.locator(form).scrollIntoViewIfNeeded();
    // 평일 시간을 골라 둔 뒤 가짜 일 · 월 휴무 센터(송도 자리)의 월요일로 바꾼다
    await fillValid(page);
    await page.fill(`${form} [name="preferred_date"]`, nextDay(1));
    const dayHint = page.locator(`${form} [data-day-hint]`);
    await page.waitForFunction((t) => (document.querySelector('[data-booking-form] [data-day-hint]')?.textContent ?? '').startsWith(t), CLOSED);
    const call = dayHint.locator('a.bf-call');
    assert.equal(await call.getAttribute('href'), 'tel:0320000000', `${path}: 휴무 안내에 센터 전화`);
    assert.equal(await call.textContent(), `${TEL} 전화 걸기`);
    assert.deepEqual(
      await page.locator(`${form} [name="preferred_time"] option:not([value=""])`).evaluateAll((os) => os.map((o) => (o as HTMLOptionElement).disabled)),
      [true, true, true, true, true],
      `${path}: 쉬는 요일에는 일요일처럼 희망 시간을 모두 고를 수 없다`,
    );
    assert.equal(await page.locator(`${form} [name="preferred_time"]`).inputValue(), '', `${path}: 골라 둔 평일 시간은 비운다`);
    await page.locator(`${form} [data-submit]`).click();
    await dayErrorOnce(page, form, CLOSED, path);
    assert.equal(await page.locator(`${form} [data-error-for="preferred_time"]`).isHidden(), true, `${path}: 모순된 시간 오류 없음`);
    assert.equal(captured.posts.length, 0, `${path}: 쉬는 날은 보내지 않음`);

    if (path !== '/songdo/') {
      // 시흥배곧(일 휴무)은 월요일에 연다 — 센터를 바꾸면 안내가 사라지고 평일 시간을 골라 보낼 수 있다
      await page.selectOption(`${form} [name="center_id"]`, 'baegot');
      await page.waitForFunction(() => (document.querySelector('[data-booking-form] [data-day-hint]')?.textContent ?? '') === '');
      await page.selectOption(`${form} [name="preferred_time"]`, '평일 14:00–16:00');
      await page.check(`${form} [name="privacy_agreed"]`); // 센터를 바꾸면 동의가 풀린다
      await page.locator(`${form} [data-submit]`).click();
      await page.locator('[data-booking-result]').waitFor({ state: 'visible' });
      assert.equal(captured.posts[0].body.center_id, 'baegot');
      assert.equal(captured.posts[0].body.preferred_date, nextDay(1));
    }
    await page.context().close();
  }
});

/** 센터 정기 휴무 칸(묶음 CD closed_weekdays)이 있는 DB 로 빌드한 것처럼: data-centers 의 쉬는 요일을 빌드 함수(centerClosedDays)로 다시 계산한다 */
async function withClosedColumn(page: Page, column: Record<string, number[]>, fakeHours: Record<string, string> = {}): Promise<void> {
  const { centerClosedDays } = await import('../../../lib/booking-more.ts');
  const { default: rows } = await import('../../../data/centers.fallback.json', { with: { type: 'json' } });
  const hours = new Map((rows as { id: string; hours?: string }[]).map((c) => [c.id, fakeHours[c.id] ?? c.hours ?? null]));
  await page.route(
    (url) => /^\/(reserve\/|songdo\/|cheongna\/|baegot\/|gimpo\/)?$/.test(url.pathname),
    async (route) => {
      if (route.request().resourceType() !== 'document') return route.continue();
      const res = await route.fetch();
      const html = (await res.text()).replace(/data-centers="([^"]*)"/g, (_m, raw: string) => {
        const list = JSON.parse(raw.replace(/&quot;/g, '"').replace(/&amp;/g, '&')) as { id: string; closed: number[] | null }[];
        for (const c of list) c.closed = centerClosedDays({ closed_weekdays: column[c.id] ?? null, hours: hours.get(c.id) });
        return `data-centers="${JSON.stringify(list).replace(/&/g, '&amp;').replace(/"/g, '&quot;')}"`;
      });
      await route.fulfill({ response: res, body: html });
    },
  );
}

test('센터 정기 휴무 칸(묶음 CD, 관리자 점검 1219 D-3): 칸 값이 있으면 그 요일만 막는다 — 송도 칸 = 수요일이면 운영시간 글(가짜 자료 "일 · 월 정기휴무")의 월요일은 받고 수요일은 휴무 안내 · 보내지 않음 — /reserve/ · 통합 메인 · 센터 페이지', async () => {
  const CLOSED = '송도센터는 수요일 정기 휴무입니다. 다른 날짜를 골라 주세요.';
  for (const path of ['/reserve/?center=songdo&type=consult', '/', '/songdo/']) {
    const page = await open();
    // 실제 다섯 센터 글은 일요일만 쉼(원장님 확정 2026-12-19) — 칸이 글보다 앞서는지 보려고 송도 글은 가짜로 "일 · 월 정기휴무"
    await withClosedColumn(page, { songdo: [3] }, { songdo: FAKE_HOURS_MON_CLOSED });
    const captured = await mockSupabase(page);
    await page.goto(`${BASE}${path}`);
    await page.clock.fastForward(4_000);
    const form = '[data-booking-form]';
    if (path !== '/songdo/') await page.selectOption(`${form} [name="center_id"]`, 'songdo');
    await page.locator(form).scrollIntoViewIfNeeded();
    // fillValid 의 날짜(SOON)가 칸의 휴무일(수요일)일 수 있어 날짜 · 시간 말고 나머지만 채운다
    await page.fill(`${form} [name="student_name"]`, '홍길동');
    await page.fill(`${form} [name="school"]`, '송도중');
    await page.selectOption(`${form} [name="grade"]`, '중2');
    await page.fill(`${form} [name="parent_phone"]`, '01012345678');
    if (await page.locator(`${form} [name="subject"]`).isVisible()) await page.selectOption(`${form} [name="subject"]`, 'math');
    await page.check(`${form} [name="privacy_agreed"]`);
    await page.fill(`${form} [name="preferred_date"]`, nextDay(3));
    await page.waitForFunction((t) => (document.querySelector('[data-booking-form] [data-day-hint]')?.textContent ?? '').startsWith(t), CLOSED);
    await page.locator(`${form} [data-submit]`).click();
    await dayErrorOnce(page, form, CLOSED, path);
    assert.equal(captured.posts.length, 0, `${path}: 칸의 휴무일은 보내지 않음`);
    if (path === '/songdo/') await page.screenshot({ path: 'reports/forms-closed-column-360.png', fullPage: false });
    // 가짜 운영시간 글에는 월요일 휴무가 있지만 칸 값(수요일)을 따른다 — 월요일은 받는다
    await page.fill(`${form} [name="preferred_date"]`, nextDay(1));
    await page.waitForFunction(() => (document.querySelector('[data-booking-form] [data-day-hint]')?.textContent ?? '') === '');
    await page.selectOption(`${form} [name="preferred_time"]`, '평일 14:00–16:00');
    await page.locator(`${form} [data-submit]`).click();
    await page.locator('[data-booking-result]').waitFor({ state: 'visible' });
    assert.equal(captured.posts[0].body.preferred_date, nextDay(1), `${path}: 글의 월요일은 칸 값을 따라 받는다`);
    await page.context().close();
  }
});

test('서버가 정기 휴무로 거절(사이트 반영 전 휴무 요일이 바뀜): "고른 날짜는 ○○센터 정기 휴무일" · "잠시 후 다시" 안내는 숨김 — /reserve/ · 통합 메인 · 센터 페이지 · 360 · 1280(채점 #269 R2 · W2)', async () => {
  const CD = '송도센터은(는) 수요일 정기휴무입니다. 다른 날짜를 골라 주세요.';
  for (const [path, width] of [['/reserve/?center=songdo&type=consult', 360], ['/', 1280], ['/songdo/', 360]] as const) {
    const page = await open(width);
    const captured = await mockSupabase(page);
    await page.route('**/rest/v1/inquiries**', (route) =>
      route.request().method() === 'POST'
        ? route.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ code: '22023', message: CD, details: null, hint: null }) })
        : route.fallback(),
    );
    await page.goto(`${BASE}${path}`);
    await page.clock.fastForward(4_000);
    const form = '[data-booking-form]';
    if (path !== '/songdo/') await page.selectOption(`${form} [name="center_id"]`, 'songdo');
    await page.locator(form).scrollIntoViewIfNeeded();
    await fillValid(page);
    await page.fill(`${form} [name="preferred_date"]`, nextDay(3));
    await page.selectOption(`${form} [name="preferred_time"]`, '평일 14:00–16:00');
    await page.locator(`${form} [data-submit]`).click();
    await page.locator(`${form} [data-submit-error]:not([hidden])`).waitFor();
    assert.equal(captured.posts.length, 0, '거절은 가짜 DB 앞에서(아래 경로가 받음)');
    assert.equal(await page.locator(`${form} [data-submit-reason]`).textContent(), '고른 날짜는 송도센터 정기 휴무일(수요일)입니다. 휴무 요일이 최근에 바뀌었을 수 있습니다. 다른 날짜를 골라 주세요.', path);
    assert.equal(await page.locator(`${form} [data-submit-generic]`).isHidden(), true, `${path}: "잠시 후 다시" 안내는 숨김`);
    await page.screenshot({ path: `reports/forms-closed-reject-${width}${path === '/songdo/' ? '-center' : ''}.png`, fullPage: false });
    await page.context().close();
  }
});

test('날짜와 희망 시간: 평일에는 평일 시간만 · 토요일에는 토요일 시간만, 날짜를 바꿔 맞지 않게 된 시간은 비우고 알린다', async () => {
  const page = await open();
  await mockSupabase(page);
  await page.goto(`${BASE}/reserve/?center=songdo&type=test`);
  await page.clock.fastForward(4_000);
  const form = '[data-booking-form]';
  const disabled = () => page.locator(`${form} [name="preferred_time"] option:not([value=""])`).evaluateAll((os) => os.map((o) => (o as HTMLOptionElement).disabled));
  await page.fill(`${form} [name="preferred_date"]`, nextDay(3));
  await page.waitForFunction(() => document.querySelector<HTMLOptionElement>('[data-booking-form] [name="preferred_time"] option[value="토요일 오전"]')?.disabled === true);
  assert.deepEqual(await disabled(), [false, false, false, true, true], '수요일: 평일 시간만');
  await page.selectOption(`${form} [name="preferred_time"]`, '평일 14:00–16:00');
  // 토요일로 바꾸면 고른 평일 시간이 맞지 않음 → 비우고 시간 칸 아래 알림(조용히 지우지 않음)
  await page.fill(`${form} [name="preferred_date"]`, nextDay(6));
  const timeHint = page.locator(`${form} [data-time-hint]`);
  await timeHint.waitFor({ state: 'visible' });
  assert.match((await timeHint.textContent()) ?? '', /고르셨던 희망 시간\(평일 14:00–16:00\)은 \d+월 \d+일\(토\)에는 고를 수 없는 시간이라 비웠습니다\. 다시 골라 주세요\./);
  assert.equal(await timeHint.getAttribute('role'), 'status');
  assert.equal(await page.locator(`${form} [name="preferred_time"]`).inputValue(), '');
  assert.deepEqual(await disabled(), [true, true, true, false, false], '토요일: 토요일 시간만');
  await page.selectOption(`${form} [name="preferred_time"]`, '토요일 오전');
  assert.equal(await timeHint.isHidden(), true, '다시 고르면 알림을 거둔다');
  await page.context().close();
});

test('"고르셨던 희망 시간(…)은 …에는 고를 수 없는 시간이라 비웠습니다" 알림은 날짜를 다시 바꾸면 거둔다 — /reserve/ · 통합 메인 · 센터 페이지(방문자 점검 2026-12-19 나3)', async () => {
  for (const path of ['/reserve/?center=songdo&type=test', '/', '/songdo/']) {
    const page = await open();
    await mockSupabase(page);
    await page.goto(`${BASE}${path}`);
    await page.clock.fastForward(4_000);
    const form = '[data-booking-form]';
    if (path === '/') await page.selectOption(`${form} [name="center_id"]`, 'songdo');
    await page.locator(form).scrollIntoViewIfNeeded();
    const timeHint = page.locator(`${form} [data-time-hint]`);
    // 토요일 → 토요일 오후 → 일요일(비움 · 알림) → 수요일: 알림이 남지 않는다(점검 재현)
    await page.fill(`${form} [name="preferred_date"]`, nextDay(6));
    await page.waitForFunction(() => document.querySelector<HTMLOptionElement>('[data-booking-form] [name="preferred_time"] option[value="토요일 오후"]')?.disabled === false);
    await page.selectOption(`${form} [name="preferred_time"]`, '토요일 오후');
    await page.fill(`${form} [name="preferred_date"]`, nextDay(0));
    await timeHint.waitFor({ state: 'visible' });
    assert.match((await timeHint.textContent()) ?? '', /고르셨던 희망 시간\(토요일 오후\)은 \d+월 \d+일\(일\)에는 고를 수 없는 시간이라 비웠습니다/, path);
    await page.fill(`${form} [name="preferred_date"]`, nextDay(3));
    await page.waitForFunction(() => (document.querySelector('[data-booking-form] [data-day-hint]')?.textContent ?? '') === '');
    await page.waitForTimeout(100);
    assert.equal(((await timeHint.textContent()) ?? '').trim(), '', `${path}: 날짜를 바꾼 뒤에도 앞 날짜의 "비웠습니다" 알림이 남음`);
    assert.equal(await timeHint.isHidden(), true, path);
    // 다시 맞지 않게 되면(평일 시간 → 토요일) 새 알림, 시간을 새로 고르면 거둔다
    await page.selectOption(`${form} [name="preferred_time"]`, '평일 14:00–16:00');
    await page.fill(`${form} [name="preferred_date"]`, nextDay(6));
    await timeHint.waitFor({ state: 'visible' });
    assert.match((await timeHint.textContent()) ?? '', /\(토\)에는 고를 수 없는 시간이라 비웠습니다/, path);
    await page.selectOption(`${form} [name="preferred_time"]`, '토요일 오전');
    assert.equal(await timeHint.isHidden(), true, `${path}: 시간을 새로 고르면 거둔다`);
    await page.context().close();
  }
});

/** 학생 이름 칸 아래 형제 · 남매 안내 한 줄(방문자 점검 2026-12-19 다7) */
const SIBLING_TEXT = "학생마다 따로 예약해 주세요. 접수한 뒤 연락처 · 센터를 그대로 두고 다음 학생을 예약할 수 있습니다.";
test('학생 이름 칸 아래 형제 · 남매 안내 한 줄: 진단 테스트 · 상담 · 참석 모두 보이고 이름 칸 설명으로 읽힌다 · 참석 예약도 [다른 자녀 예약하기]가 학부모 연락처 · 센터 · 일정을 이어 준다(방문자 점검 2026-12-19 다7)', async () => {
  for (const path of ['/reserve/?center=songdo&type=test', '/', '/songdo/']) {
    const page = await open();
    await mockSupabase(page, { events: [] });
    await page.goto(`${BASE}${path}`);
    const form = '[data-booking-form]';
    for (const kind of ['test', 'consult']) {
      await page.selectOption(`${form} [name="kind"]`, kind);
      const line = page.locator(`${form} [data-sibling-hint]`);
      assert.equal(((await line.textContent()) ?? '').trim(), SIBLING_TEXT, `${path} ${kind}`);
      assert.equal(await line.isVisible(), true, `${path} ${kind}`);
      // 360 에서 두 줄 이내(채점 #268 권고 4 — 세 줄이던 것)
      const lines = await line.evaluate((el) => Math.round(el.getBoundingClientRect().height / parseFloat(getComputedStyle(el).lineHeight)));
      assert.ok(lines <= 2, `${path} ${kind}: 360 에서 ${lines}줄`);
      // 학생 이름 칸 바로 아래
      const nameBox = await page.locator(`${form} [name="student_name"]`).boundingBox();
      const lineBox = await line.boundingBox();
      assert.ok(nameBox && lineBox && lineBox.y >= nameBox.y + nameBox.height && lineBox.y - (nameBox.y + nameBox.height) < 40, `${path} ${kind}: 이름 칸 바로 아래가 아님`);
      const desc = await page.locator(`${form} [name="student_name"]`).getAttribute('aria-describedby');
      assert.ok((desc ?? '').split(' ').includes((await line.getAttribute('id')) ?? '-'), `${path} ${kind}: 이름 칸 설명(aria-describedby)에 없음`);
    }
    await page.context().close();
  }
  // 참석 예약: 고를 일정이 있으면 안내 줄이 보이고, 접수 뒤 [다른 자녀 예약하기]가 학부모 연락처 · 센터 · 일정을 이어 준다(가짜 서버)
  const page = await open();
  const at = new Date(Date.now() + 30 * 86_400_000);
  at.setUTCHours(5, 0, 0, 0);
  const ev = { id: '00000000-0000-4000-8000-000000000031', kind: 'briefing', title: '[가짜] 형제 시험 설명회', event_at: at.toISOString(), ends_at: null, center_id: 'songdo', location: null, target: null };
  const captured = await mockSupabase(page, { events: [ev] });
  await page.goto(`${BASE}/reserve/?center=songdo&type=event`);
  await page.clock.fastForward(4_000);
  const form = '[data-booking-form]';
  await page.waitForFunction(() => document.querySelectorAll('[name="event_id"] option').length > 1);
  await page.selectOption(`${form} [name="event_id"]`, ev.id);
  assert.equal(await page.locator(`${form} [data-sibling-hint]`).isVisible(), true, '참석: 안내 줄');
  await page.fill(`${form} [name="student_name"]`, '홍길동');
  await page.fill(`${form} [name="school"]`, '송도중');
  await page.selectOption(`${form} [name="grade"]`, '중1');
  await page.fill(`${form} [name="parent_phone"]`, '01012345678');
  await page.check(`${form} [name="privacy_agreed"]`);
  await page.locator(`${form} [data-submit]`).click();
  const result = page.locator('[data-booking-result]');
  await result.waitFor({ state: 'visible' });
  await result.locator('[data-another]').click();
  await page.locator(form).waitFor({ state: 'visible' });
  assert.equal(await page.locator(`${form} [name="parent_phone"]`).inputValue(), '01012345678', '참석: 학부모 연락처 그대로');
  assert.equal(await page.locator(`${form} [name="center_id"]`).inputValue(), 'songdo', '참석: 센터 그대로');
  assert.equal(await page.locator(`${form} [name="event_id"]`).inputValue(), ev.id, '참석: 일정 그대로');
  assert.equal(await page.locator(`${form} [name="student_name"]`).inputValue(), '', '참석: 학생 이름 비움');
  await page.fill(`${form} [name="student_name"]`, '홍길순');
  await page.fill(`${form} [name="school"]`, '송도초');
  await page.selectOption(`${form} [name="grade"]`, '초5');
  await page.check(`${form} [name="privacy_agreed"]`);
  await page.locator(`${form} [data-submit]`).click();
  await result.waitFor({ state: 'visible' });
  assert.equal(captured.posts.length, 2);
  const phone = captured.posts[0].body.parent_phone;
  assert.ok(phone);
  assert.deepEqual(
    captured.posts.map((p) => [p.body.kind, p.body.parent_phone, p.body.center_id, p.body.event_id, p.body.student_name]),
    [
      ['event', phone, 'songdo', ev.id, '홍길동'],
      ['event', phone, 'songdo', ev.id, '홍길순'],
    ],
  );
  await page.context().close();
});

test('오늘 이미 지난 시간대는 고를 수 없다(한국 시간, 기기 시간대와 상관없음)', async () => {
  // 2027-01-06(수) 한국 15:00 = 06:00Z, 기기는 미국 동부(아직 1월 6일 새벽 1시)
  const context = await browser.newContext({ viewport: { width: 360, height: 780 }, locale: 'en-US', timezoneId: 'America/New_York' });
  const page = await context.newPage();
  await page.clock.install({ time: new Date('2027-01-06T06:00:00Z') });
  page.on('pageerror', (err) => assert.fail(`스크립트 예외: ${err.message}`));
  await mockSupabase(page);
  await page.goto(`${BASE}/reserve/?center=songdo&type=test`);
  await page.clock.fastForward(4_000);
  const form = '[data-booking-form]';
  await page.fill(`${form} [name="preferred_date"]`, '2027-01-06');
  await page.waitForFunction(() => document.querySelector<HTMLOptionElement>('[data-booking-form] [name="preferred_time"] option[value="평일 14:00–16:00"]')?.disabled === true);
  assert.deepEqual(
    await page.locator(`${form} [name="preferred_time"] option:not([value=""])`).evaluateAll((os) => os.map((o) => (o as HTMLOptionElement).disabled)),
    [true, false, false, true, true],
    '14:00 시작은 지남, 16:00 · 18:00 은 남음',
  );
  assert.equal(await page.locator(`${form} [name="preferred_date"]`).getAttribute('min'), '2027-01-06', '날짜 최솟값도 한국 오늘');
  // 고르기 칸을 거치지 않고 값을 넣어도 제출 검사가 막는다
  await fillValid(page);
  await page.fill(`${form} [name="preferred_date"]`, '2027-01-06');
  // fillValid 가 고른 평일 14:00–16:00 은 오늘 지났으므로 비우고 알린다 — 그 뒤에 값을 억지로 넣는다
  await page.locator(`${form} [data-time-hint]`).waitFor({ state: 'visible' });
  assert.match((await page.locator(`${form} [data-time-hint]`).textContent()) ?? '', /오늘 이미 지난 시간이라 비웠습니다/);
  await page.locator(`${form} [name="preferred_time"]`).evaluate((el) => {
    const o = (el as HTMLSelectElement).querySelector<HTMLOptionElement>('option[value="평일 14:00–16:00"]')!;
    o.disabled = false;
    (el as HTMLSelectElement).value = o.value;
  });
  await page.locator(`${form} [data-submit]`).click();
  await page.locator('[data-error-for="preferred_time"]:not([hidden])').waitFor();
  assert.match((await page.locator('[data-error-for="preferred_time"]').textContent()) ?? '', /오늘 이미 지난 시간입니다/);
  await context.close();
});

test('유치부(7세): 학년 맨 앞, 고르면 학교 칸은 "유치원 (선택)" · 비워도 접수, 다른 학년으로 돌리면 다시 "학교" 필수 — /reserve/ · 통합 메인 · 센터 메인', async () => {
  for (const path of ['/reserve/?center=songdo&type=test', '/', '/songdo/']) {
    const page = await open();
    const captured = await mockSupabase(page);
    await page.goto(`${BASE}${path}`);
    await page.clock.fastForward(4_000);
    const form = '[data-booking-form]';
    if (path === '/') await page.selectOption(`${form} [name="center_id"]`, 'songdo');
    await page.locator(form).scrollIntoViewIfNeeded();
    assert.equal((await page.locator(`${form} [name="grade"] option`).allTextContents())[1], '유치부(7세)', path);
    const label = page.locator(`${form} [data-school-label]`);
    assert.equal(await label.textContent(), '학교');
    // 학교를 비우고 초1이면 막힘
    await fillValid(page);
    await page.fill(`${form} [name="school"]`, '');
    await page.selectOption(`${form} [name="grade"]`, '초1');
    await page.locator(`${form} [data-submit]`).click();
    await page.locator(`${form} [data-error-for="school"]:not([hidden])`).waitFor();
    // 유치부로 바꾸면 칸 이름 · 필수가 바뀌고 학교 오류를 거둔다
    await page.selectOption(`${form} [name="grade"]`, '유치부(7세)');
    await page.waitForFunction(() => document.querySelector('[data-booking-form] [data-school-label]')?.textContent === '유치원 (선택)');
    assert.equal(await page.locator(`${form} [name="school"]`).evaluate((el) => (el as HTMLInputElement).required), false);
    assert.equal(await page.locator(`${form} [data-error-for="school"]`).isHidden(), true, `${path}: 학교 오류 거둠`);
    await page.locator(`${form} [data-submit]`).click();
    await page.locator('[data-booking-result]').waitFor({ state: 'visible' });
    assert.equal(captured.posts[0].body.grade, '유치부(7세)', path);
    assert.equal(captured.posts[0].body.school, '');
    // 다른 자녀로 돌아가면 학년이 비워지고 칸 이름도 "학교"
    await page.locator('[data-another]').click();
    await page.waitForFunction(() => document.querySelector('[data-booking-form] [data-school-label]')?.textContent === '학교');
    assert.equal(await page.locator(`${form} [name="school"]`).evaluate((el) => (el as HTMLInputElement).required), true);
    await page.context().close();
  }
});

/**
 * 독립 채점 #254 재채점 막음 1: 학년 칸(112px)이 좁아 "유치부(7세)"가 "유치부(7ㅅ"으로 잘렸다.
 * 고른 값과 펼친 목록의 모든 학년 글자 폭 ≤ 칸 안쪽 폭(칸 폭 − 왼쪽 여백 − 화살표 자리 28px) — 360 · 1280, 세 예약 화면.
 */
test('학년 칸: 고른 값 · 목록의 모든 학년 글자가 잘리지 않는다(유치부(7세) 포함) — /reserve/ · 통합 메인 · 센터 메인, 360 · 1280', async () => {
  for (const width of [360, 1280]) {
    for (const path of ['/reserve/?center=songdo&type=test', '/', '/songdo/']) {
      const page = await open(width);
      await mockSupabase(page);
      await page.goto(`${BASE}${path}`);
      const form = '[data-booking-form]';
      if (path === '/') await page.selectOption(`${form} [name="center_id"]`, 'songdo');
      await page.selectOption(`${form} [name="grade"]`, '유치부(7세)');
      const fits = await page.locator(`${form} [name="grade"]`).evaluate(gradeFits);
      assert.equal(fits.selected, '유치부(7세)');
      for (const o of fits.options) assert.ok(o.w <= fits.inner, `${path} ${width}: "${o.text}" 글자 ${o.w}px > 칸 안쪽 ${fits.inner}px`);
      await page.context().close();
    }
  }
});

test('접수 요약 · 바꾸기 안내 · [다른 자녀 예약하기](학생 칸만 비움, 다른 학생은 1분 제한 없음, 같은 내용은 막음) · 개인정보를 주소 · 저장소에 남기지 않음', async () => {
  for (const path of ['/reserve/?center=songdo&type=test', '/', '/songdo/']) {
    const page = await open();
    const captured = await mockSupabase(page);
    await page.goto(`${BASE}${path}`);
    await page.clock.fastForward(4_000);
    const form = '[data-booking-form]';
    if (path === '/') await page.selectOption(`${form} [name="center_id"]`, 'songdo');
    await page.locator(form).scrollIntoViewIfNeeded();
    await fillValid(page);
    await page.locator(`${form} [data-submit]`).click();
    const result = page.locator('[data-booking-result]');
    await result.waitFor({ state: 'visible' });
    assert.deepEqual(await result.locator('[data-booking-summary] dt').allTextContents(), ['센터', '예약 종류', '학생 이름', '희망 날짜', '희망 시간'], path);
    const dd = await result.locator('[data-booking-summary] dd').allTextContents();
    assert.deepEqual([dd[0], dd[1], dd[2], dd[4]], ['송도센터', '진단 테스트', '홍길동', '평일 14:00–16:00'], path);
    assert.match(dd[3], /^\d+월 \d+일\(수\)$/, path);
    // 가짜 DB 는 전화번호가 없어 자리표시 — 운영은 센터 전화번호
    assert.match((await result.textContent()) ?? '', /예약을 바꾸거나 취소하시려면 송도센터\(\[송도센터 전화번호\]\)로 전화해 주세요\./, path);
    // 개인정보: 주소 · 저장소에 없음
    const stored = await page.evaluate(() => JSON.stringify([location.href, { ...localStorage }, { ...sessionStorage }]));
    for (const pii of ['홍길동', '01012345678', '010-1234-5678', '송도중']) assert.ok(!stored.includes(pii) && !stored.includes(encodeURIComponent(pii)), `${path}: ${pii} 가 주소 · 저장소에 남음`);

    // [다른 자녀 예약하기]
    await result.locator('[data-another]').click();
    await page.locator(form).waitFor({ state: 'visible' });
    assert.equal(await activeName(page), 'student_name', `${path}: 학생 이름 칸으로 초점`);
    for (const name of ['student_name', 'school', 'grade']) assert.equal(await page.locator(`${form} [name="${name}"]`).inputValue(), '', `${path}: ${name} 비움`);
    assert.equal(await page.locator(`${form} [name="parent_phone"]`).inputValue(), '01012345678', `${path}: 보호자 연락처 그대로`);
    assert.equal(await page.locator(`${form} [name="center_id"]`).inputValue(), 'songdo', `${path}: 센터 그대로`);
    assert.equal(await page.locator('[data-booking-summary]').isHidden(), true, `${path}: 요약은 지움`);
    assert.equal(await page.locator(`${form} [name="privacy_agreed"]`).isChecked(), false, `${path}: 개인정보 동의는 다시 받는다`);
    await page.check(`${form} [name="privacy_agreed"]`);
    await page.fill(`${form} [name="student_name"]`, '홍길순');
    await page.fill(`${form} [name="school"]`, '송도초');
    await page.selectOption(`${form} [name="grade"]`, '초5');
    await page.locator(`${form} [data-submit]`).click();
    await result.waitFor({ state: 'visible' });
    assert.equal(captured.posts.length, 2, `${path}: 다른 자녀는 1분 안에도 접수`);
    assert.equal(captured.posts[1].body.student_name, '홍길순');
    assert.equal((await result.locator('[data-booking-summary] dd').allTextContents())[2], '홍길순');

    // 같은 학생 · 같은 내용을 바로 다시: 전처럼 1분 제한
    await result.locator('[data-another]').click();
    await page.fill(`${form} [name="student_name"]`, '홍길순');
    await page.fill(`${form} [name="school"]`, '송도초');
    await page.selectOption(`${form} [name="grade"]`, '초5');
    await page.check(`${form} [name="privacy_agreed"]`);
    await page.locator(`${form} [data-submit]`).click();
    assert.match(await noticeWith(page, '1분 뒤'), /다시 보내지 않았습니다/, path);
    assert.equal(captured.posts.length, 2, `${path}: 같은 내용은 보내지 않음`);
    await page.context().close();
  }
});

test('/reserve/ 하단 바는 고정하지 않고 페이지 끝(총괄 결정 2026-12-18): 360 · 412 첫 화면에서 입력 칸을 덮는 것이 없음 · 다른 화면의 하단 바는 그대로 고정', async () => {
  for (const [width, height] of [
    [360, 640],
    [412, 823],
  ] as const) {
    const context = await browser.newContext({ viewport: { width, height }, isMobile: true, hasTouch: true, locale: 'ko-KR' });
    const page = await context.newPage();
    await mockSupabase(page);
    await page.goto(`${BASE}/reserve/`);
    assert.equal(await page.locator('[data-bottom-bar]').evaluate((el) => getComputedStyle(el).position), 'static', `${width}: /reserve/ 하단 바 고정 안 함`);
    // 첫 화면에 보이는 입력 칸(input · select)의 위 · 가운데 · 아래 점이 그 칸 자신이어야 한다(덮는 것 없음)
    const covered = await page.evaluate(() => {
      const out: string[] = [];
      for (const el of document.querySelectorAll<HTMLElement>('[data-booking-form] input:not([type="hidden"]), [data-booking-form] select')) {
        const r = el.getBoundingClientRect();
        if (!r.width || r.bottom <= 0 || r.top >= innerHeight) continue;
        for (const y of [r.top + 2, (r.top + r.bottom) / 2, r.bottom - 2]) {
          if (y < 0 || y >= innerHeight) continue;
          const hit = document.elementFromPoint(r.left + Math.min(20, r.width / 2), y);
          if (hit && hit !== el && !el.contains(hit) && !(hit instanceof HTMLLabelElement && hit.control === el)) out.push(`${el.getAttribute('name')} ← ${hit.className || hit.tagName}`);
        }
      }
      return out;
    });
    assert.deepEqual(covered, [], `${width}×${height}: 첫 화면 입력 칸을 덮는 요소`);
    await page.screenshot({ path: `${process.env.SHOTS_DIR ?? 'reports/forms'}/reserve-bar-${width}.png` }).catch(() => {});
    // 다른 화면(통합 메인)의 하단 바는 그대로 고정
    await page.goto(`${BASE}/`);
    assert.equal(await page.locator('[data-bottom-bar]').evaluate((el) => getComputedStyle(el).position), 'sticky', `${width}: 통합 메인 하단 바 고정`);
    await context.close();
  }
});

// ── 방문자 점검 1220: 센터 전화번호 줄바꿈(가-1) · 실패 안내 단추 폭(나-3) · 번호 없는 센터 자리표시 한 번(나-4) ──

/** el 안 글에서 phone 글자들이 놓인 줄 수(Range 의 줄 상자 위 끝 — 표시 방식과 상관없이 잰다). 글에 없으면 0 */
async function phoneLines(page: Page, selector: string, phone: string): Promise<number> {
  return page.locator(selector).evaluate((el, p) => {
    const nodes: Text[] = [];
    const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let n = walk.nextNode(); n; n = walk.nextNode()) nodes.push(n as Text);
    const all = nodes.map((n) => n.data).join('');
    const at = all.indexOf(p);
    if (at < 0) return 0;
    const range = document.createRange();
    let pos = 0;
    for (const n of nodes) {
      const end = pos + n.data.length;
      if (at >= pos && at < end) range.setStart(n, at - pos);
      if (at + p.length > pos && at + p.length <= end) range.setEnd(n, at + p.length - pos);
      pos = end;
    }
    return new Set([...range.getClientRects()].filter((r) => r.width > 0).map((r) => Math.round(r.top))).size;
  }, phone);
}

const PHONE_WIDTHS = [320, 340, 360, 375, 390, 412];

test('센터 전화번호는 예약 안내 어디서나 한 줄 덩어리(하이픈에서 나뉘지 않음) — 실패 · 접수 뒤 · 정원 마감 · 일요일, 번호 두 꼴 × 320~412(방문자 점검 1220 가-1)', async () => {
  const bad: string[] = [];
  for (const phone of ['032-851-1234', '0507-1325-6789']) {
    for (const width of PHONE_WIDTHS) {
      // 실패(서버 500) — 잠시 후 다시 … 급하시면 {번호}로 연락 주세요.
      let page = await open(width);
      await withRealHours(page, phone);
      await mockSupabase(page, { status: 500 });
      await page.goto(`${BASE}/reserve/?center=songdo&type=consult`);
      await page.clock.fastForward(4_000);
      await fillValid(page);
      await page.locator('[data-booking-form] [data-submit]').click();
      await page.locator('[data-submit-error]').waitFor({ state: 'visible' });
      const fail = await phoneLines(page, '[data-submit-generic]', phone);
      if (fail !== 1) bad.push(`실패 ${phone} @${width}: ${fail}줄`);
      if (width === 360 && phone.startsWith('032')) {
        await page.locator('[data-submit-error]').scrollIntoViewIfNeeded();
        await page.screenshot({ path: 'reports/forms-phone-fail-360.png' });
      }
      await page.context().close();
      // 접수 뒤 — 예약을 바꾸거나 취소하시려면 {센터}({번호})로 전화해 주세요.
      page = await open(width);
      await withRealHours(page, phone);
      await mockSupabase(page);
      await page.goto(`${BASE}/reserve/?center=songdo&type=consult`);
      await page.clock.fastForward(4_000);
      await fillValid(page);
      await page.locator('[data-booking-form] [data-submit]').click();
      await page.locator('[data-booking-result]').waitFor({ state: 'visible' });
      const ok = await phoneLines(page, '[data-booking-result]', phone);
      if (ok !== 1) bad.push(`접수 뒤 ${phone} @${width}: ${ok}줄`);
      await page.context().close();
      // 정원이 차서 막 닫힌 설명회 — 방금 마감되었습니다. 남은 자리는 {번호}로 문의해 주세요.
      page = await open(width);
      await withRealHours(page, phone);
      const id = '00000000-0000-4000-8000-000000000051';
      await mockSupabase(page, {
        events: [{ id, title: '가짜 설명회', event_at: '2099-12-12T05:00:00Z', center_id: null, apply_until: null, is_visible: true, is_closed: false }],
        dbEvents: [{ id, status: 'published', is_closed: true, closed_reason: 'full', center_id: null, event_at: '2099-12-12T05:00:00Z', apply_until: null }],
      });
      await page.goto(`${BASE}/reserve/?center=songdo&type=event&event=${id}`);
      await page.clock.fastForward(4_000);
      await page.waitForFunction(() => document.querySelectorAll('[name="event_id"] option').length > 1);
      await fillValid(page);
      await page.locator('[data-booking-form] [data-submit]').click();
      await page.locator('[data-submit-reason]:not([hidden])').waitFor();
      assert.match((await page.locator('[data-submit-reason]').textContent()) ?? '', /^방금 마감되었습니다\./);
      const full = await phoneLines(page, '[data-submit-reason]', phone);
      if (full !== 1) bad.push(`정원 마감 ${phone} @${width}: ${full}줄`);
      await page.context().close();
    }
  }
  // 일요일 안내: 번호가 있으면 걸기 링크, 없으면 자리표시(가짜 DB — [청라센터 전화번호])
  for (const width of PHONE_WIDTHS) {
    for (const phone of ['032-851-1234', null]) {
      const page = await open(width);
      await withRealHours(page, phone ?? undefined);
      await mockSupabase(page);
      await page.goto(`${BASE}/reserve/?center=cheongna&type=consult`);
      await page.clock.fastForward(4_000);
      await page.fill('[data-booking-form] [name="preferred_date"]', nextDay(0));
      const hint = '[data-booking-form] [data-day-hint]';
      await page.waitForFunction((s) => (document.querySelector(s)?.textContent ?? '').startsWith('일요일은'), hint);
      const shown = phone ?? '[청라센터 전화번호]';
      const n = await phoneLines(page, hint, shown);
      if (n !== 1) bad.push(`일요일 ${shown} @${width}: ${n}줄`);
      await page.context().close();
    }
  }
  assert.deepEqual(bad, [], '번호가 두 줄로 나뉜 곳');
});

/** 예약 안내 단추 폭 시험 폭: 한 줄 꽉 · 둘씩 · 셋이 한 줄이 갈리는 폭을 모두(PR #286 채점 B1 — 412 · 540 에서 298 ↔ 161 · 426 ↔ 225) */
const ACTION_WIDTHS = [320, 360, 412, 540, 768, 1280];

/**
 * 예약 안내 단추 꼴(총괄 결정, PR #286 재채점 B2): 768 미만은 실패 안내 · 접수 뒤 모두 줄 꽉(오른쪽 빈 곳 ≤ 상자 오른쪽 안쪽 여백 + 테두리 —
 * 상자 여백이 달라 px 는 다를 수 있다), 768 이상은 둘이 같은 폭(±1px). 어긋나면 까닭 글, 맞으면 null
 */
function actionShapeBad(width: number, fail: { w: number; gap: number; pad: number }, ok: { w: number; gap: number; pad: number }): string | null {
  if (width >= 768) return Math.abs(fail.w - ok.w) <= 1 ? null : `${width}: 같은 폭 아님 — 실패 ${fail.w} ↔ 접수 뒤 ${ok.w}`;
  const loose = [['실패', fail], ['접수 뒤', ok]].filter(([, m]) => (m as { gap: number; pad: number }).gap > (m as { gap: number; pad: number }).pad + 1);
  return loose.length ? `${width}: 줄 꽉 아님 — ${loose.map(([n, m]) => `${n} ${JSON.stringify(m)}`).join(' · ')}` : null;
}

test('예약 실패 안내 · 접수 뒤 [센터 전화 걸기]: 768 미만은 둘 다 줄 꽉(오른쪽 빈 곳 ≤ 안쪽 여백), 768 이상은 같은 폭 — /reserve/ 320 · 360 · 412 · 540 · 768 · 1280(방문자 점검 1220 나-3 · PR #286 채점 B1 · B2)', async () => {
  for (const width of ACTION_WIDTHS) {
    const widthOf = async (status: number, box: string) => {
      const page = await open(width);
      await withRealHours(page, '032-851-1234');
      await mockSupabase(page, { status });
      await page.goto(`${BASE}/reserve/?center=songdo&type=consult`);
      await page.clock.fastForward(4_000);
      await fillValid(page);
      await page.locator('[data-booking-form] [data-submit]').click();
      await page.locator(box).waitFor({ state: 'visible' });
      const call = page.locator(`${box} [data-center-phone-link]`);
      assert.equal(await call.isVisible(), true, `${width} ${box}: [센터 전화 걸기]`);
      const m = await call.evaluate((a, sel) => {
          // 단추 폭 · 오른쪽 빈 곳(상자 오른쪽 끝 − 단추 오른쪽 끝) · 상자 오른쪽 안쪽 여백(+ 테두리)
          const box = a.closest(sel) as Element;
          const b = a.getBoundingClientRect();
          const r = box.getBoundingClientRect();
          const cs = getComputedStyle(box);
          return { w: b.width, gap: r.right - b.right, pad: parseFloat(cs.paddingRight) + parseFloat(cs.borderRightWidth) };
        }, box);
      if ((width === 1280 || width === 412) && status === 500) {
        await page.locator(box).scrollIntoViewIfNeeded();
        await page.screenshot({ path: `reports/forms-phone-fail-${width}.png` });
      }
      if (width === 412 && status === 201) await page.locator(box).screenshot({ path: 'reports/forms-phone-ok-412.png' });
      await page.context().close();
      return m;
    };
    const fail = await widthOf(500, '[data-submit-error]');
    const ok = await widthOf(201, '[data-booking-result]');
    assert.equal(actionShapeBad(width, fail, ok), null);
  }
});

test('전화번호가 없는 센터: 접수 뒤 화면에 자리표시([… 전화번호])는 문장 안 한 번만 · 걸기 단추 없음 — 360 · 1280(방문자 점검 1220 나-4)', async () => {
  for (const width of [360, 1280]) {
    const page = await open(width);
    await mockSupabase(page);
    await page.goto(`${BASE}/reserve/?center=baegot&type=consult`);
    await page.clock.fastForward(4_000);
    await fillValid(page);
    await page.locator('[data-booking-form] [data-submit]').click();
    await page.locator('[data-booking-result]').waitFor({ state: 'visible' });
    const seen = await page.locator('[data-booking-result]').innerText();
    assert.equal(seen.split('[시흥배곧센터 전화번호]').length - 1, 1, `${width}: 자리표시가 한 번이 아님 — ${seen}`);
    assert.match(seen, /시흥배곧센터\(\[시흥배곧센터 전화번호\]\)로 전화해 주세요\./);
    assert.equal(await page.locator('[data-booking-result] [data-center-phone-link]').isVisible(), false);
    if (width === 360) await page.locator('[data-booking-result]').screenshot({ path: 'reports/forms-phone-empty-360.png' });
    await page.context().close();
  }
});
