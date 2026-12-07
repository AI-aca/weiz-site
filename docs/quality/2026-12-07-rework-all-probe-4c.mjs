/** (채점 2026-12-07 rework-all: stage4c-probe.mjs 복사본 — 공휴일 46일에 맞춰 2027-10 대체공휴일 2일 고르기만 더함)
 *
 * 글 자동화 4단계-다(PR #54 병합분) 독립 채점 탐침 — 운영실 소식지 입력 화면.
 * 채점 담당이 만든 것. 코드를 고치지 않고 가짜 응답(src/lib/admin/__tests__/mock.mjs)으로 화면을 직접 눌러 본다. 실제 DB 에 닿지 않는다.
 * 실행: npm run build 뒤 `node docs/quality/2026-12-07-stage4c-probe.mjs` (PROBE_PORT, 기본 7840). 결과: reports/quality/stage4c/probe.json · *.png
 *
 * 1. 입력 → 저장 값(template_data) → 미리보기 → 방문자 화면(대체 주소) 대조. 시간대 Asia/Seoul · America/Los_Angeles(360) · Pacific/Kiritimati(1440 달력)
 * 2. 같은 센터 · 같은 달 소식지 5상태 × 운영실 · 원장님
 * 3. 23505(확인 뒤 저장 사이에 생김) 뒤 쓰던 내용
 * 4. 원장님 센터 바꾸기 · 운영실 기기 보관본의 센터를 다른 센터로 바꾼 경우
 * 5. 일정 30건 입력 속도
 * 6. 공휴일 자동 채움 ↔ src/data/holidays.json (고를 수 있는 모든 달)
 * 7. 원장님이 공개된 소식지의 날짜를 고치는 길
 * 8. 360px 배치(가로 넘침 · 누름 영역 · 입력 글자 · 고정 줄과 초점 칸)
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright';
import { MANAGER, OWNER, ROOT, mock, startPreview, supabaseRef } from '../../src/lib/admin/__tests__/mock.mjs';

const PORT = Number(process.env.PROBE_PORT ?? 7840);
const BASE = `http://127.0.0.1:${PORT}`;
const OUT = path.join(ROOT, 'reports', 'quality', 'rework-all', 'stage4c');
const TODAY = new Date('2026-12-07T09:00:00+09:00');
const result = {};
const shot = (page, name) => page.screenshot({ path: path.join(OUT, name), fullPage: true });

/** 소식지 한 줄(이미 있는 글) */
function nlRow(over = {}) {
  return {
    id: 61, type: 'notice', center_id: 'songdo', category: null, title: '2027년 5월 소식지', summary: '송도센터 5월 소식지 — 주요 일정 1건', body: '', images: [], attachments: [],
    cover_url: null, pinned: false, consent_confirmed: false, status: 'draft', published_at: null, updated_at: '2026-12-05T00:00:00Z', created_at: '2026-12-04T00:00:00Z',
    requested_at: null, reviewed_at: null, return_reason: null, template: 'newsletter', newsletter_month: '2027-05-01',
    template_data: {
      month: '2027-05', weeks: [], pay: null,
      holidays: [{ date: '2027-05-01', name: '노동절', open: true }, { date: '2027-05-05', name: '어린이날', open: false }, { date: '2027-05-13', name: '부처님 오신 날', open: false }],
      events: [{ start: '2027-05-20', end: '', kind: 'exam', title: '[가짜] 단원 평가', target: '', note: '' }],
      cards: [],
    },
    ...over,
  };
}

async function main() {
  const ref = await supabaseRef();
  await mkdir(OUT, { recursive: true });
  const server = await startPreview(PORT);
  const browser = await chromium.launch();
  const newPage = async (width, { height = 844, tz = 'Asia/Seoul', onDialog, init } = {}) => {
    const mobile = width < 1024;
    const context = await browser.newContext({ viewport: { width, height }, isMobile: mobile, hasTouch: mobile, locale: 'ko-KR', timezoneId: tz });
    const page = await context.newPage();
    page.errors = [];
    page.on('pageerror', (e) => page.errors.push(e.message));
    page.on('dialog', (d) => (onDialog ? onDialog(d) : d.accept()));
    if (init) await page.addInitScript(init);
    return page;
  };
  const openNl = async (page, clock = TODAY) => {
    await page.clock.setFixedTime(clock);
    await page.goto(`${BASE}/admin/write/?from=notice`);
    await page.locator('[data-template="newsletter"]').click();
    await page.getByRole('button', { name: '다음: 주요 정보 넣기' }).click();
    await page.locator('[data-write-step="info"] [data-nl-panel]').waitFor();
  };
  const fold = (page, key) => page.locator(`[data-nl-fold="${key}"]`);
  const openFold = async (page, key) => {
    const f = fold(page, key);
    if ((await f.getAttribute('open')) === null) await f.locator('> summary').click();
  };
  const addEvent = async (page, e) => {
    await openFold(page, 'events');
    await page.locator('[data-nl-event-add]').click();
    const row = page.locator('[data-nl-events] [data-nl-editing]');
    await row.locator('select[data-nl-field$="-kind"]').selectOption(e.kind);
    await row.locator('input[data-nl-field$="-start"]').fill(e.start);
    if (e.end) await row.locator('input[data-nl-field$="-end"]').fill(e.end);
    await row.locator('input[data-nl-field$="-title"]').fill(e.title);
    if (e.target) await row.locator('input[data-nl-field$="-target"]').fill(e.target);
    if (e.note) await row.locator('input[data-nl-field$="-note"]').fill(e.note);
    await row.locator('[data-nl-event-close]').click();
  };
  const addWeek = async (page, start, end) => {
    await openFold(page, 'weeks');
    await page.locator('[data-nl-week-add]').click();
    const row = page.locator('[data-nl-week]').last();
    await row.locator('input[data-nl-field$="-start"]').fill(start);
    await row.locator('input[data-nl-field$="-end"]').fill(end);
  };
  const pickHoliday = (page, date, open) => page.locator(`[data-nl-holiday="${date}"] label`, { hasText: open ? '정상수업' : '휴원' }).click();
  const posts = (log, method) => log.filter((l) => l.method === method && l.table === 'posts');

  // 방문자 화면(대체 주소): 저장된 줄을 공개 글로 돌려준다
  async function visitor(row, width, tz) {
    const page = await newPage(width, { tz });
    const pub = { ...row, id: 990, status: 'published', published_at: '2026-12-07T00:30:00Z' };
    await page.route((u) => u.href.includes('/rest/v1/posts'), (route) => route.fulfill({ json: route.request().url().includes('id=eq.990') ? [pub] : [] }));
    await page.goto(`${BASE}/songdo/notices/view/?no=990`);
    await page.locator('[data-f="body"] .post-nl, [data-f="body"] [class*="post-nl"]').first().waitFor({ timeout: 15000 });
    const text = await page.locator('[data-f="body"]').innerText();
    const h1 = await page.locator('h1').first().innerText();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    await shot(page, `visitor-${tz.replace('/', '_')}-${width}.png`);
    await page.context().close();
    return { h1, text, overflow };
  }

  // ── 1. 입력 → 저장 → 미리보기 → 방문자
  const INPUT = {
    month: '2027-10',
    holidays: { '2027-10-03': false, '2027-10-04': false, '2027-10-09': true, '2027-10-11': false },
    weeks: [['2027-10-04', '2027-10-08'], ['2027-10-11', '2027-10-15']],
    events: [
      { kind: 'closed', start: '2027-10-11', title: '[가짜] 한글날 대체 휴원' },
      { kind: 'event', start: '2027-10-28', end: '2027-10-30', title: '[가짜] 학부모 상담 <b>&amp;</b> "주간"', target: '[가짜] 초4~6', note: '[가짜] 사전 신청' },
      { kind: 'exam', start: '2027-10-01', title: '[가짜] 월말 평가' },
      { kind: 'term', start: '2027-10-31', title: '[가짜] 겨울 학기 등록 시작' },
      { kind: 'exam', start: '2027-10-01', title: '[가짜] 같은 날 두 번째' },
    ],
    pay: ['2027-10-25', '2027-10-29', '[가짜] 11월 수강료'],
    card: { title: '[가짜] 겨울 특강', period: '11월', target: '[가짜] 중1', desc: '[가짜] 첫 줄\n둘째 줄', table: [['반', '시간'], ['[가짜] 중1', '16:00']] },
  };
  for (const [width, tz, viaCalendar] of [[360, 'Asia/Seoul', false], [360, 'America/Los_Angeles', false], [1440, 'Pacific/Kiritimati', true]]) {
    const key = `flow-${width}-${tz}`;
    const r = (result[key] = {});
    const page = await newPage(width, { tz });
    const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [] } });
    // 한국 날짜와 기기 날짜가 다른 시각(LA 2026-12-06 16:00 = 한국 12-07 09:00)
    await openNl(page);
    r.monthOptions = await page.locator('[data-nl-month] option').evaluateAll((os) => os.map((o) => o.value).filter(Boolean));
    await page.locator('[data-nl-month]').selectOption(INPUT.month);
    await page.locator('[data-nl-holiday]').first().waitFor();
    r.problemsRightAfterMonth = await page.locator('[data-nl-problem]').allInnerTexts();
    r.holidayRows = await page.locator('[data-nl-holiday] .adm-nl-holi__t').allInnerTexts();
    for (const [d, open] of Object.entries(INPUT.holidays)) await pickHoliday(page, d, open);
    for (const [s, e] of INPUT.weeks) await addWeek(page, s, e);
    if (viaCalendar) {
      for (const e of INPUT.events) {
        const d = Number(e.start.slice(8));
        await page.locator(`[data-nl-day="${d}"]`).click();
        const panel = page.locator(`[data-nl-daypanel="${d}"]`);
        await panel.locator('[data-nl-day-add]').click();
        await panel.locator('select[data-nl-field$="-kind"]').last().selectOption(e.kind);
        await panel.locator('input[data-nl-field$="-title"]').last().fill(e.title);
        // 끝 날 · 대상 · 덧붙임은 그 날 칸에 없다 → 오른쪽 목록에서 고친다
        if (e.end || e.target || e.note) {
          await openFold(page, 'events');
          await page.getByRole('button', { name: `${e.title} 고치기` }).click();
          const row = page.locator('[data-nl-events] [data-nl-editing]');
          if (e.end) await row.locator('input[data-nl-field$="-end"]').fill(e.end);
          if (e.target) await row.locator('input[data-nl-field$="-target"]').fill(e.target);
          if (e.note) await row.locator('input[data-nl-field$="-note"]').fill(e.note);
          await row.locator('[data-nl-event-close]').click();
        }
      }
      r.calendarDay28 = await page.locator('[data-nl-day="28"]').innerText();
      r.calendarDay29Name = await page.locator('[data-nl-day="29"]').evaluate((b) => b.innerText);
      r.calendarDay3Class = await page.locator('[data-nl-day="3"]').evaluate((b) => b.closest('td').className);
      r.calendarAria = await page.locator('[data-nl-day="11"]').evaluate((b) => ({ pressed: b.getAttribute('aria-pressed'), text: b.textContent }));
    } else {
      for (const e of INPUT.events) await addEvent(page, e);
    }
    r.adminListOrder = await page.locator('[data-nl-events] > [data-nl-event] .adm-card__title').allInnerTexts();
    await openFold(page, 'pay');
    await page.locator('[data-nl-field="pay-start"]').fill(INPUT.pay[0]);
    await page.locator('[data-nl-field="pay-end"]').fill(INPUT.pay[1]);
    await page.locator('[data-nl-field="pay-text"]').fill(INPUT.pay[2]);
    await openFold(page, 'cards');
    await page.locator('[data-nl-card-add]').click();
    const card = page.locator('[data-nl-cards] [data-nl-editing]');
    await card.locator('[data-nl-field="c0-title"]').fill(INPUT.card.title);
    await card.locator('[data-nl-field="c0-period"]').fill(INPUT.card.period);
    await card.locator('[data-nl-field="c0-target"]').fill(INPUT.card.target);
    await card.locator('[data-nl-field="c0-desc"]').fill(INPUT.card.desc);
    await card.locator('[data-nl-card-table-add]').click();
    const t = card.locator('[data-nl-card-table]');
    await t.locator('[data-table-cell="h-0"]').fill(INPUT.card.table[0][0]);
    await t.locator('[data-table-cell="h-1"]').fill(INPUT.card.table[0][1]);
    await t.locator('[data-table-cell="0-0"]').fill(INPUT.card.table[1][0]);
    await t.locator('[data-table-cell="0-1"]').fill(INPUT.card.table[1][1]);
    await card.locator('[data-nl-card-close]').click();
    r.problemsBeforeNext = await page.locator('[data-nl-problem]').allInnerTexts();
    r.overflowInfo = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    await shot(page, `${key.replace('/', '_')}-info.png`);
    await page.getByRole('button', { name: '다음', exact: true }).click();
    await page.locator('[data-write-step="preview"]').waitFor();
    const frame = page.frameLocator('[data-preview-frame]');
    await frame.locator('[data-f="body"] [class*="post-nl"]').first().waitFor();
    r.previewText = await frame.locator('[data-f="body"]').innerText();
    r.autoTitle = await page.locator('[data-nl-auto-title]').innerText();
    r.autoSummary = await page.locator('[data-nl-auto-summary]').innerText();
    await page.getByRole('button', { name: '다음', exact: true }).click();
    await page.locator('[data-write-check]:not([data-write-check="loading"])').waitFor();
    r.checkVerdict = await page.locator('[data-write-check]').getAttribute('data-write-check');
    r.checkHits = await page.locator('[data-check-hit]').allInnerTexts();
    const req = page.getByRole('button', { name: '확인 요청', exact: true });
    if (await req.count()) { await req.click(); await page.waitForTimeout(500); if (!(await page.locator("[data-write-done]").count())) await req.click(); }
    await page.waitForTimeout(800);
    const saved = posts(log, 'POST')[0]?.body ?? null;
    r.saved = saved;
    r.errors = page.errors;
    await page.context().close();
    if (saved) {
      const v = await visitor({ ...saved, id: 990 }, width, tz);
      r.visitor = v;
      r.previewEqualsVisitor = v.text === r.previewText;
    }
  }

  // ── 1-b. 입력 순서와 다른 "N번째 일정" 문제 번호
  {
    const page = await newPage(360);
    await mock(page, ref, { admin: MANAGER, tables: { posts: [] } });
    await openNl(page);
    await page.locator('[data-nl-month]').selectOption('2027-04');
    await addEvent(page, { kind: 'exam', start: '2027-04-20', title: '[가짜] 셋째로 보임' });
    await addEvent(page, { kind: 'exam', start: '2027-04-10', title: '[가짜] 둘째로 보임' });
    await openFold(page, 'events');
    await page.locator('[data-nl-event-add]').click();
    const row = page.locator('[data-nl-events] [data-nl-editing]');
    await row.locator('select[data-nl-field$="-kind"]').selectOption('exam');
    await row.locator('input[data-nl-field$="-start"]').fill('2027-04-01');
    await row.locator('[data-nl-event-close]').click();
    result.numbering = {
      shownOrder: await page.locator('[data-nl-events] > [data-nl-event] .adm-card__title').allInnerTexts(),
      problems: await page.locator('[data-nl-problem]').allInnerTexts(),
    };
    await page.context().close();
  }

  // ── 2. 같은 센터 · 같은 달 소식지 5상태 × 역할
  const STATES = {
    draft: {},
    returned: { return_reason: '[가짜] 날짜 확인', reviewed_at: '2026-12-06T00:00:00Z' },
    unpublished: { published_at: '2026-12-01T00:00:00Z' },
    pending: { status: 'pending', requested_at: '2026-12-06T00:00:00Z' },
    published: { status: 'published', published_at: '2026-12-01T00:00:00Z' },
  };
  result.existing = {};
  for (const [kind, over] of Object.entries(STATES)) {
    for (const admin of [MANAGER, OWNER]) {
      const page = await newPage(360);
      const log = await mock(page, ref, { admin, tables: { posts: [nlRow(over)] } });
      await openNl(page);
      if (admin === OWNER) await page.locator('[data-write-step] select[data-field="center_id"]').selectOption('songdo');
      await page.locator('[data-nl-month]').selectOption('2027-05');
      await page.locator('[data-nl-exists]').waitFor({ timeout: 5000 }).catch(() => undefined);
      const box = page.locator('[data-nl-exists]');
      const r = { kind: await box.getAttribute('data-nl-exists').catch(() => null), text: (await box.count()) ? await box.innerText() : null };
      await page.getByRole('button', { name: '임시저장', exact: true }).click();
      await page.waitForTimeout(300);
      await page.getByRole('button', { name: '다음', exact: true }).click();
      await page.waitForTimeout(300);
      r.stepAfterNext = await page.locator('[data-write-step]').getAttribute('data-write-step');
      r.writes = posts(log, 'POST').length + posts(log, 'PATCH').length;
      r.error = (await page.locator('[data-post-error]').isVisible()) ? await page.locator('[data-post-error]').innerText() : null;
      if (await page.locator('[data-nl-exists-open]').count()) {
        await page.locator('[data-nl-exists-open]').click();
        await page.waitForTimeout(1500);
        r.openLanded = page.url().replace(BASE, '');
        r.openStep = await page.locator('[data-write-step]').getAttribute('data-write-step').catch(() => null);
        r.openLock = (await page.locator('.adm-lock-note').count()) ? await page.locator('.adm-lock-note').first().innerText() : null;
      }
      if (kind === 'returned' || kind === 'pending') await shot(page, `exists-${kind}-${admin.role}-360.png`);
      result.existing[`${kind}/${admin.role}`] = r;
      await page.context().close();
    }
  }

  // ── 3. 23505: 확인할 때는 없었는데 저장할 때 생김
  {
    const page = await newPage(360);
    const tables = { posts: [] };
    const log = await mock(page, ref, { admin: MANAGER, tables, keepInserts: true });
    await openNl(page);
    await page.locator('[data-nl-month]').selectOption('2027-06');
    await addEvent(page, { kind: 'exam', start: '2027-06-10', title: '[가짜] 남아야 할 일정' });
    await pickHoliday(page, '2027-06-06', false);
    // 같은 달 찾기는 계속 빈 목록(다른 기기가 막 만든 상황), 표에는 같은 센터 · 같은 달 줄이 있음
    const nlGet = (u) => u.href.includes('/rest/v1/posts') && u.searchParams.has('template');
    await page.route(nlGet, (route) => (route.request().method() === 'GET' ? route.fulfill({ json: [] }) : route.fallback()));
    tables.posts.push(nlRow({ id: 77, newsletter_month: '2027-06-01', template_data: { month: '2027-06' } }));
    await page.getByRole('button', { name: '임시저장', exact: true }).click();
    await page.waitForTimeout(800);
    const r = (result.clash23505 = {});
    r.post = posts(log, 'POST').map((l) => l.status ?? null);
    r.error = (await page.locator('[data-post-error]').isVisible()) ? await page.locator('[data-post-error]').innerText() : null;
    r.step = await page.locator('[data-write-step]').getAttribute('data-write-step');
    r.eventStillShown = await page.locator('[data-nl-events] .adm-card__title').allInnerTexts();
    r.draftStored = await page.evaluate(() => Object.entries(localStorage).filter(([k]) => k.startsWith('weiz.admin.draft')).map(([k, v]) => [k, JSON.parse(v).templateData?.events?.map((e) => e.title)]));
    r.monthFocused = await page.evaluate(() => document.activeElement?.hasAttribute('data-nl-month'));
    await shot(page, 'clash-23505-360.png');
    // 다시 열면 이어 하기?
    await page.unroute(nlGet);
    await page.goto(`${BASE}/admin/write/?from=notice`);
    await page.waitForTimeout(1500);
    r.afterReload = { step: await page.locator('[data-write-step]').getAttribute('data-write-step').catch(() => null), exists: await page.locator('[data-nl-exists]').getAttribute('data-nl-exists').catch(() => null), events: await page.locator('[data-nl-events] .adm-card__title').allInnerTexts() };
    await page.context().close();
  }

  // ── 4-a. 원장님 센터 바꾸기
  {
    const page = await newPage(360);
    const log = await mock(page, ref, { admin: OWNER, tables: { posts: [nlRow({ status: 'pending' })] } });
    await openNl(page);
    const sel = page.locator('[data-write-step] select[data-field="center_id"]');
    {
      const r = (result.ownerCenter = {});
      r.initialCenter = await sel.inputValue();
      await sel.selectOption('songdo');
      await page.locator('[data-nl-month]').selectOption('2027-05');
      await page.locator('[data-nl-exists]').waitFor({ timeout: 4000 }).catch(() => undefined);
      r.songdo = await page.locator('[data-nl-exists]').getAttribute('data-nl-exists').catch(() => null);
      await sel.selectOption('cheongna');
      await page.waitForTimeout(500);
      r.cheongnaExists = await page.locator('[data-nl-exists]').count();
      r.summaryAfter = await page.evaluate(() => document.querySelector('[data-nl-panel]') !== null);
      await pickHoliday(page, '2027-05-01', true);
      await page.getByRole('button', { name: '임시저장', exact: true }).click();
      await page.waitForTimeout(600);
      r.saved = posts(log, 'POST').map((l) => ({ center: l.body.center_id, month: l.body.newsletter_month, summary: l.body.summary }));
    }
    await page.context().close();
  }

  // ── 4-b. 운영실(송도) 기기 보관본의 센터를 청라로 바꿈
  {
    const key = `weiz.admin.draft:${MANAGER.id}:write:new`;
    const draft = {
      v: 1, savedAt: Date.now(), baseUpdatedAt: null,
      fields: { center_id: 'cheongna', title: '', category: '', summary: '', body: '', pinned: false, consent: false },
      template: 'newsletter', templateData: { month: '2027-05', weeks: [], pay: null, holidays: [], events: [], cards: [] },
      cover: null, images: [], files: [], fresh: [], step: 'info',
    };
    const page = await newPage(360, { init: `localStorage.setItem(${JSON.stringify(key)}, ${JSON.stringify(JSON.stringify(draft))})` });
    const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [] } });
    await page.clock.setFixedTime(TODAY);
    await page.goto(`${BASE}/admin/write/?from=notice`);
    await page.waitForTimeout(1500);
    const r = (result.tamperedDraft = {});
    r.step = await page.locator('[data-write-step]').getAttribute('data-write-step').catch(() => null);
    r.centerShown = await page.locator('[data-nl-center]').innerText().catch(() => null);
    const resume = page.getByRole('button', { name: /이어/ });
    if (await resume.count()) {
      r.resumeButton = await resume.first().innerText();
      await resume.first().click();
      await page.waitForTimeout(800);
      r.centerShown = await page.locator('[data-nl-center]').innerText().catch(() => null);
    }
    const draftBtn = page.getByRole('button', { name: '임시저장', exact: true });
    if (await draftBtn.count()) {
      await draftBtn.click();
      await page.waitForTimeout(800);
    }
    r.sentCenter = posts(log, 'POST').map((l) => l.body.center_id);
    r.error = (await page.locator('[data-post-error]').isVisible().catch(() => false)) ? await page.locator('[data-post-error]').innerText() : null;
    await shot(page, 'tampered-draft-360.png');
    await page.context().close();
  }

  // ── 5. 일정 30건 속도(360, 휴대폰 흉내 · CPU 4배 느리게)
  {
    const events = Array.from({ length: 30 }, (_, i) => ({ start: `2027-05-${String((i % 28) + 1).padStart(2, '0')}`, end: '', kind: 'exam', title: `[가짜] 일정 ${i + 1}`, target: '', note: '' }));
    const page = await newPage(360);
    await mock(page, ref, { admin: MANAGER, tables: { posts: [nlRow({ template_data: { ...nlRow().template_data, events } })] } });
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
    await page.clock.setFixedTime(TODAY);
    await page.goto(`${BASE}/admin/write/?id=61`);
    await page.locator('[data-nl-events] > [data-nl-event]').nth(29).waitFor();
    const t0 = Date.now();
    await page.getByRole('button', { name: '[가짜] 일정 30 고치기' }).click();
    await page.locator('[data-nl-events] [data-nl-editing]').waitFor();
    const openMs = Date.now() - t0;
    const input = page.locator('[data-nl-events] [data-nl-editing] input[data-nl-field$="-title"]');
    await input.focus();
    const perKey = await input.evaluate((el) => {
      const out = [];
      for (let k = 0; k < 10; k += 1) {
        const a = performance.now();
        el.value += 'ㄱ';
        el.dispatchEvent(new Event('input', { bubbles: true }));
        out.push(performance.now() - a);
      }
      return out;
    });
    result.perf30 = { cpuThrottle: 4, openEditMs: openMs, inputHandlerMs: perKey.map((x) => Math.round(x * 10) / 10), height: await page.evaluate(() => document.documentElement.scrollHeight) };
    await page.context().close();
  }

  // ── 6. 공휴일 자동 채움 ↔ 자료 파일(고를 수 있는 모든 달)
  {
    const file = JSON.parse(await readFile(path.join(ROOT, 'src/data/holidays.json'), 'utf8'));
    const page = await newPage(360);
    await mock(page, ref, { admin: MANAGER, tables: { posts: [] } });
    await openNl(page);
    const months = await page.locator('[data-nl-month] option').evaluateAll((os) => os.map((o) => o.value).filter(Boolean));
    const diff = [];
    for (const m of months) {
      await page.locator('[data-nl-month]').selectOption(m);
      await page.waitForTimeout(50);
      const got = await page.locator('[data-nl-holiday]').evaluateAll((els) => els.map((e) => [e.getAttribute('data-nl-holiday'), e.querySelector('.adm-nl-holi__t')?.textContent ?? '']));
      const want = file.holidays.filter((x) => x.date.startsWith(`${m}-`));
      const ok = got.length === want.length && want.every((w, i) => got[i][0] === w.date && got[i][1].endsWith(w.name));
      const none = await page.locator('[data-nl-no-holiday]').getAttribute('data-nl-no-holiday').catch(() => null);
      if (!ok) diff.push({ m, got, want });
      result.holidays ??= [];
      result.holidays.push({ m, n: got.length, labels: got.map((g) => g[1]), none, ok });
    }
    result.holidayDiff = diff;
    await page.context().close();
  }

  // ── 7. 원장님이 공개된 소식지의 날짜를 고치는 길
  {
    const page = await newPage(390);
    const tables = { posts: [nlRow({ status: 'published', published_at: '2026-12-01T00:00:00Z' })] };
    const log = await mock(page, ref, { admin: OWNER, tables });
    await page.clock.setFixedTime(TODAY);
    const r = (result.ownerFix = {});
    await page.goto(`${BASE}/admin/write/?id=61`);
    await page.waitForTimeout(2000);
    r.writeOpenLanded = page.url().replace(BASE, '');
    r.editFormFields = await page.locator('form [data-field], form textarea, form input').evaluateAll((els) => els.filter((e) => e.offsetParent !== null).map((e) => e.getAttribute('data-field') || e.getAttribute('name') || e.id).slice(0, 30));
    r.hasNlPanel = await page.locator('[data-nl-panel]').count();
    r.templateNote = (await page.locator('[data-template-fixed]').count()) ? await page.locator('[data-template-fixed]').innerText() : null;
    r.buttons = await page.locator('form button, [data-post-actions] button').evaluateAll((els) => els.filter((e) => e.offsetParent !== null).map((e) => e.textContent.trim()));
    await shot(page, 'owner-fix-edit-390.png');
    // 고쳐서 공개: 제목을 바꾸면?
    const title = page.locator('[data-field="title"]');
    if (await title.count()) {
      await title.fill('[가짜] 원장님이 고친 제목');
      const pubBtn = page.getByRole('button', { name: /공개/ }).first();
      r.publishButton = await pubBtn.innerText().catch(() => null);
      await pubBtn.click().catch(() => undefined); await page.waitForTimeout(600); if (!posts(log, "PATCH").length) await pubBtn.click().catch(() => undefined);
      await page.waitForTimeout(1200);
      const patch = posts(log, 'PATCH').at(-1)?.body ?? null;
      r.patchTitle = patch?.title ?? null;
      r.patchKeepsData = patch ? JSON.stringify(patch.template_data) === JSON.stringify(nlRow().template_data) : null;
    }
    // 내리기 → 글 만들기 화면에서 자료 고치기 → 공개
    tables.posts[0].status = 'draft';
    tables.posts[0].title = '2027년 5월 소식지';
    await page.goto(`${BASE}/admin/write/?id=61`);
    await page.waitForTimeout(1500);
    r.afterUnpublish = { url: page.url().replace(BASE, ''), step: await page.locator('[data-write-step]').getAttribute('data-write-step').catch(() => null), panel: await page.locator('[data-nl-panel]').count() };
    if (r.afterUnpublish.panel) {
      await page.getByRole('button', { name: '[가짜] 단원 평가 고치기' }).click();
      await page.locator('[data-nl-events] [data-nl-editing] input[data-nl-field$="-start"]').fill('2027-05-21');
      await page.locator('[data-nl-events] [data-nl-editing] [data-nl-event-close]').click();
      await page.getByRole('button', { name: '다음', exact: true }).click();
      await page.locator('[data-write-step="preview"]').waitFor();
      await page.getByRole('button', { name: '다음', exact: true }).click();
      await page.locator('[data-write-check]:not([data-write-check="loading"])').waitFor();
      const pub = page.getByRole('button', { name: '공개', exact: true });
      if (await pub.count()) { await pub.click(); await page.waitForTimeout(500); if (!(await page.locator("[data-write-done]").count())) await pub.click(); }
      await page.waitForTimeout(1200);
      const patch = posts(log, 'PATCH').at(-1)?.body ?? null;
      r.fixedPatch = patch ? { status: patch.status, start: patch.template_data?.events?.[0]?.start } : null;
    }
    await page.context().close();
  }

  // ── 8. 360px 배치: 일정 고치는 중 마지막 칸에 초점, 고정 줄과 겹침 · 누름 영역 · 글자 크기
  {
    const page = await newPage(360, { height: 640 });
    await mock(page, ref, { admin: MANAGER, tables: { posts: [] } });
    await openNl(page);
    await page.locator('[data-nl-month]').selectOption('2027-05');
    await openFold(page, 'events');
    await page.locator('[data-nl-event-add]').click();
    const note = page.locator('[data-nl-events] [data-nl-editing] input[data-nl-field$="-note"]');
    await note.focus();
    await page.waitForTimeout(400);
    const r = (result.layout360 = {});
    r.focusVsBar = await page.evaluate(() => {
      const f = document.activeElement.getBoundingClientRect();
      const bar = document.querySelector('[data-post-actions]').getBoundingClientRect();
      return { fieldBottom: Math.round(f.bottom), barTop: Math.round(bar.top), barHeight: Math.round(bar.height), viewport: window.innerHeight };
    });
    r.small = await page.evaluate(() => {
      const out = [];
      for (const el of document.querySelectorAll('[data-nl-panel] button, [data-nl-panel] summary, [data-nl-panel] select, [data-nl-panel] input, [data-nl-panel] label')) {
        const b = el.getBoundingClientRect();
        if (!b.width) continue;
        const name = `${el.tagName.toLowerCase()} ${(el.getAttribute('data-nl-field') || el.textContent || '').trim().slice(0, 24)}`;
        if ((el.matches('button, summary, select, input:not([type=radio]):not([type=checkbox])') && b.height < 44)) out.push([name, Math.round(b.width), Math.round(b.height)]);
        if (el.matches('input:not([type=radio]):not([type=checkbox]), select, textarea') && parseFloat(getComputedStyle(el).fontSize) < 16) out.push([`${name} font`, getComputedStyle(el).fontSize]);
      }
      return out;
    });
    r.radioLabels = await page.locator('[data-nl-holiday] label').evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().height)));
    r.summaryNames = await page.locator('[data-nl-fold] > summary').evaluateAll((els) => els.map((e) => [e.innerText.replace(/\n/g, ' / '), e.parentElement.open]));
    r.overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    r.dateInputType = await note.evaluate(() => [...document.querySelectorAll('[data-nl-field$="-start"]')].map((x) => x.type));
    await page.screenshot({ path: path.join(OUT, 'layout-360-focus-note.png') });
    await page.context().close();
  }

  await writeFile(path.join(OUT, 'probe.json'), JSON.stringify(result, null, 2));
  await browser.close();
  server.kill();
  console.log(JSON.stringify(result, null, 2));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
