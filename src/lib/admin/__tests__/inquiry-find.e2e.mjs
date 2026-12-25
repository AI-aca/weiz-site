/**
 * 예약함 찾기 · 기간 · 설명회 거르기 · 설명회 [신청자 보기] · 대시보드 이번 달 예약 · 합격 실적 내려받기(운영 점검 1차 Item 166) 가짜 응답 시험.
 * 실제 DB 에 닿지 않는다. admin-mock.e2e.mjs 가 같은 미리보기 서버 · 브라우저로 이어서 부른다(CI 의 admin-mock 단계). 일부만: ONLY=운영 점검.
 * 자료는 scripts/admin-audit/screens.mjs 의 [가짜] 예약 · 일정에, 오늘(한국 날짜) 기준으로 지어낸 [가짜] 줄을 더해 쓴다(실행 날짜와 상관없이 같은 결과).
 * mock 의 dates 를 켜 날짜 · or 조건으로 거른다(./mock.mjs rowsWhere). 캡처: reports/admin-mock/ops-fix-1-*.png
 */
import assert from 'node:assert/strict';
import path from 'node:path';
import { MANAGER, OWNER, ROOT, checkScreen, mock } from './mock.mjs';
import { tables as auditTables } from '../../../../scripts/admin-audit/screens.mjs';

const OUT = path.join(ROOT, 'reports', 'admin-mock');
const DAY = 86_400_000;
const kstDay = (ms) => new Date(ms + 9 * 3_600_000).toISOString().slice(0, 10);
/** 오늘 한국 날짜 정오(UTC 03:00) — 이번 달 · 오늘 접수 */
const todayNoon = () => `${kstDay(Date.now())}T03:00:00Z`;

const row = (o) => ({ center_id: 'songdo', kind: 'test', event_id: null, subject: 'math', method: null, preferred_date: null, preferred_time: null, school: null, grade: '중1', message: null, privacy_agreed: true, status: 'new', admin_memo: null, events: null, ...o });

/** screens.mjs [가짜] 예약 5건 + 오늘 방문(진단) · 오늘 설명회 참석 · 다른 날 방문 · 오늘 일정 */
function tables() {
  const t = auditTables();
  const today = kstDay(Date.now());
  t.events.push({ ...t.events[0], id: 'ev-today', title: '[가짜] 오늘 설명회', event_at: `${today}T05:00:00Z` });
  t.inquiries.push(
    row({ id: 'inq-t1', student_name: '가짜오늘', school: '가짜고', parent_phone: '01033334444', preferred_date: today, preferred_time: '평일 16:00–18:00', created_at: todayNoon() }),
    row({ id: 'inq-t2', kind: 'event', subject: null, event_id: 'ev-today', student_name: '가짜참석', parent_phone: '01044445555', created_at: todayNoon(), events: { title: '[가짜] 오늘 설명회', event_at: `${today}T05:00:00Z` } }),
    row({ id: 'inq-t3', student_name: '가짜모레', parent_phone: '01066667777', preferred_date: kstDay(Date.now() + 2 * DAY), created_at: todayNoon() }),
  );
  return t;
}

const countText = (page) => page.locator('.adm-count').first().textContent();
const cardNames = async (page) => (await page.locator('.adm-list .adm-card .adm-card__title').allTextContents()).map((t) => t.split(' · ')[0]).sort();
const shot = (page, name) => page.screenshot({ path: path.join(OUT, `ops-fix-1-${name}.png`), fullPage: true });

async function openList(page, base, query = '') {
  await page.goto(`${base}/admin/inquiries/${query}`);
  await page.locator('[data-find-form]').waitFor();
}
async function search(page, text) {
  await page.locator('[data-find-text]').fill(text);
  await page.locator('[data-find-submit]').click();
}
const settle = (page, want) => page.locator('.adm-count', { hasText: want }).first().waitFor();

/** 내려받은 파일 이름 · 내용을 모은다(실제로 내려받지 않음 — inquiry-hide.e2e.mjs 와 같은 꼴) */
async function catchDownloads(page) {
  await page.addInitScript(() => {
    window.__downloads = [];
    const make = URL.createObjectURL.bind(URL);
    URL.createObjectURL = (blob) => {
      window.__lastBlob = blob;
      return make(blob);
    };
    const click = HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click = function () {
      if (this.download) {
        const blob = window.__lastBlob;
        window.__downloads.push({ name: this.download, text: blob ? blob.text() : Promise.resolve('') });
        return;
      }
      return click.call(this);
    };
  });
  return () => page.evaluate(() => Promise.all(window.__downloads.map(async (d) => ({ name: d.name, text: await d.text }))));
}

function dialogs(page) {
  const seen = [];
  page.removeAllListeners('dialog');
  page.on('dialog', (d) => {
    seen.push(d.message());
    void d.accept();
  });
  return seen;
}

export async function inquiryFindScenarios({ scenario, newPage, ref, base }) {
  for (const width of [360, 1280]) {
    await scenario(`운영 점검 예약함 찾기 ${width}px 센터 관리자: 연락처 뒤 4자리 · 이름 · 학교 · 0건 · [조건 지우기], 찾는 글은 요청 · 주소에 없다`, async () => {
      const page = await newPage(width);
      const log = await mock(page, ref, { admin: MANAGER, tables: tables(), dates: true });
      await openList(page, base);
      await settle(page, '8건');
      // 상태 칩이 머리 바로 아래(예약함 머리말 없음 — same-rules noIntro), 그다음 찾기 상자
      const order = await page.evaluate(() => [...document.querySelector('.adm-body').children].map((e) => (e.matches('.adm-chips') ? 'chips' : e.matches('.adm-find-box') ? 'find' : e.tagName)).filter((x) => x === 'chips' || x === 'find'));
      assert.deepEqual(order, ['chips', 'find']);
      await checkScreen(page, `예약함 찾기 칸 ${width}`, width);
      await shot(page, `inbox-${width}`);

      await search(page, '5678');
      await settle(page, '1건');
      assert.deepEqual(await cardNames(page), ['가짜학생']);
      // 연락처는 목록에서 가린 채(010-****-5678)
      assert.equal(await page.locator('.adm-card .adm-card__meta').first().textContent(), '010-****-5678');

      await search(page, '가짜중');
      await settle(page, '1건');
      assert.deepEqual(await cardNames(page), ['가짜학생']);

      await search(page, '가짜오');
      await settle(page, '1건');
      assert.deepEqual(await cardNames(page), ['가짜오늘']);

      await search(page, '없는이름');
      await page.getByText('조건에 맞는 예약이 없습니다.').waitFor();
      await checkScreen(page, `예약함 찾기 0건 ${width}`, width);
      await shot(page, `inbox-find-empty-${width}`);

      // 개인정보: 찾는 글이 DB 요청 · 화면 주소에 실리지 않는다
      const sent = log.filter((l) => l.table === 'inquiries').map((l) => l.search).join('\n');
      for (const word of ['5678', '가짜중', '가짜오', '없는이름']) assert.ok(!sent.includes(word), `요청 주소에 찾는 글 ${word}`);
      assert.ok(!page.url().includes('5678') && !page.url().includes('%EA'), `화면 주소 ${page.url()}`);

      await page.locator('[data-find-reset]').click();
      await settle(page, '8건');
      assert.equal(await page.locator('[data-find-text]').inputValue(), '');
    });
  }

  await scenario('운영 점검 예약함 360px: [오늘 방문 예정] — 오늘 희망 날짜 + 오늘 설명회 참석, 한 번 더 누르면 풂, 상태 · 종류와 함께 걸림', async () => {
    const page = await newPage(360);
    const log = await mock(page, ref, { admin: MANAGER, tables: tables(), dates: true });
    await openList(page, base);
    await settle(page, '8건');
    const today = page.locator('[data-find-today]');
    await today.click();
    await settle(page, '2건');
    assert.deepEqual(await cardNames(page), ['가짜오늘', '가짜참석']);
    assert.equal(await today.getAttribute('aria-pressed'), 'true');
    assert.equal(await page.locator('[data-find-visit]').inputValue(), 'today');
    // 일정 id 를 그 기간 · 센터 범위로 읽어 or 조건으로 잇는다
    const evq = log.filter((l) => l.table === 'events' && l.search.includes('select=id&'));
    assert.ok(evq.length && evq.at(-1).search.includes('center_id.eq.songdo'), `일정 읽기 ${evq.at(-1)?.search}`);
    assert.ok(log.some((l) => l.table === 'inquiries' && l.search.includes('event_id.in.(ev-today)')), '설명회 참석 or 조건');
    await checkScreen(page, '예약함 오늘 방문 예정 360', 360);
    await shot(page, 'inbox-today-360');

    // 종류 = 진단 테스트를 더 걸면 설명회 참석은 빠진다
    await page.locator('[data-filter-column="kind"]').selectOption('test');
    await settle(page, '1건');
    assert.deepEqual(await cardNames(page), ['가짜오늘']);
    await page.locator('[data-filter-column="kind"]').selectOption('');
    await today.click();
    await settle(page, '8건');
    assert.equal(await today.getAttribute('aria-pressed'), 'false');
  });

  for (const width of [360, 1280]) {
    await scenario(`운영 점검 예약함 ${width}px 새 예약 목록: 상태를 바꾼 줄은 그 자리에 바뀐 상태로 남고 건수만 줄어든다 · 되돌리면 돌아오고 · 다시 열면 빠진다`, async () => {
      const page = await newPage(width);
      // 한 쪽(20건)을 꽉 채워 [더 보기]가 줄을 건너뛰지 않는지도 본다
      const rows = Array.from({ length: 20 }, (_, i) => row({ id: `inq-n${i}`, student_name: `가짜새${i}`, parent_phone: '01000000000', created_at: todayNoon() }));
      const log = await mock(page, ref, { admin: MANAGER, tables: { inquiries: rows, events: [] }, filterState: true });
      await openList(page, base, '?status=new');
      await settle(page, '20건 (더 있음)');
      const card = page.locator('[data-row-id="inq-n1"]');
      const badge = card.locator('[data-status-badge]');
      const order = () => page.locator('.adm-list [data-row-id]').evaluateAll((els) => els.slice(0, 3).map((e) => e.getAttribute('data-row-id')));
      await card.click();
      await page.locator('dialog .adm-chip', { hasText: '연락함' }).click();
      await page.locator('dialog [data-status-done]:not([hidden])').waitFor();
      assert.equal(await countText(page), '19건 (더 있음) · 상태를 바꾼 1건은 다시 열면 목록에서 빠집니다.');
      assert.equal(await badge.textContent(), '연락함');
      assert.deepEqual(await order(), ['inq-n0', 'inq-n1', 'inq-n2'], '바꾼 줄이 제자리에 남지 않았습니다');
      await page.keyboard.press('Escape');
      await checkScreen(page, `새 예약 상태 바꾼 뒤 ${width}`, width);
      await page.screenshot({ path: path.join(OUT, `access-new-list-${width}.png`) });

      // 되돌리면 건수도 돌아온다
      await card.click();
      await page.locator('dialog .adm-chip', { hasText: '새 예약' }).click();
      await page.locator('dialog [data-status-done]:not([hidden])').waitFor();
      assert.equal(await countText(page), '20건 (더 있음)');
      await page.locator('dialog .adm-chip', { hasText: '연락함' }).click();
      await page.locator('dialog .adm-chip[aria-pressed="true"]', { hasText: '연락함' }).waitFor();
      await page.keyboard.press('Escape');

      // [더 보기]: 서버 목록에서 이미 한 줄 빠졌으니 20번째 줄(offset 19)부터 읽는다
      const before = log.length;
      await page.locator('.adm-more').click();
      for (let i = 0; i < 100 && !log.slice(before).some((l) => l.table === 'inquiries' && l.method === 'GET'); i += 1) await page.waitForTimeout(50);
      const next = log.slice(before).find((l) => l.table === 'inquiries' && l.method === 'GET');
      assert.equal(new URLSearchParams(next.search).get('offset'), '19');

      // 다시 열면 목록에서 빠진다
      await openList(page, base, '?status=new');
      await settle(page, '19건');
      assert.equal(await card.count(), 0);
      assert.equal(await countText(page), '19건');
      await page.context().close();
    });
  }

  await scenario('운영 점검 대시보드 360px: 예약함에서 상태를 바꾸고 [뒤로]로 돌아와 옛 화면이 되살아나면 새 예약 건수를 다시 읽는다', async () => {
    const page = await newPage(360);
    const counts = { inquiries: 2 };
    await mock(page, ref, { admin: MANAGER, tables: { inquiries: [], events: [] }, counts });
    await page.goto(`${base}/admin/`);
    const value = page.locator('[data-stat="새 예약"] .adm-stat__value');
    await page.locator('[data-stat="새 예약"] .adm-stat__value', { hasText: '2건' }).waitFor();
    counts.inquiries = 1;
    // 브라우저가 옛 화면을 그대로 되살렸을 때 나는 알림(시험 브라우저는 되살리기를 쓰지 않아 직접 낸다)
    const loads = await page.evaluate(() => performance.timeOrigin);
    await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })));
    await page.waitForTimeout(1500);
    await value.waitFor();
    assert.notEqual(await page.evaluate(() => performance.timeOrigin), loads, '되살아난 화면이 옛 건수를 그대로 보입니다');
    await page.locator('[data-stat="새 예약"] .adm-stat__value', { hasText: '1건' }).waitFor();
    await page.context().close();
  });

  await scenario('운영 점검 예약함 360px: 접수 기간 직접 선택 — 거꾸로 고르면 목록 자리에 글, 바로잡으면 그 기간만', async () => {
    const page = await newPage(360);
    await mock(page, ref, { admin: MANAGER, tables: tables(), dates: true });
    await openList(page, base);
    await settle(page, '8건');
    // 휴대폰은 기간 칸이 접혀 있다(관리자 점검 1219 A-5) — 펼친 뒤 고른다
    await page.locator('[data-find-more] summary').click();
    await page.locator('[data-find-received]').selectOption('custom');
    await page.locator('[data-find-received-from]').waitFor();
    await page.locator('[data-find-received-from]').fill('2026-11-26');
    await page.locator('[data-find-received-to]').fill('2026-11-25');
    await page.locator('[data-find-received-to]').dispatchEvent('change');
    await page.getByText('접수 기간: 시작일이 종료일보다 늦습니다.').waitFor();
    await checkScreen(page, '예약함 기간 오류 360', 360);
    await page.locator('[data-find-received-to]').fill('2026-11-28');
    await page.locator('[data-find-received-to]').dispatchEvent('change');
    await settle(page, '3건');
    assert.deepEqual(await cardNames(page), ['가짜넷', '가짜둘', '가짜셋']);
    await page.locator('[data-find-received]').selectOption('today');
    await settle(page, '3건');
    assert.deepEqual(await cardNames(page), ['가짜모레', '가짜오늘', '가짜참석']);
    assert.equal(await page.locator('[data-find-received-from]').isVisible(), false, '직접 선택이 아니면 날짜 칸을 숨긴다');
  });

  for (const width of [360, 1280]) {
    await scenario(`운영 점검 설명회 ${width}px: 일정 카드 [신청자 보기] → 그 일정으로 거른 예약함(고르기에 그 일정)`, async () => {
      const page = await newPage(width);
      await mock(page, ref, { admin: MANAGER, tables: tables(), dates: true });
      await page.goto(`${base}/admin/events/`);
      const link = page.locator('[data-applicants="ev-1"]');
      await link.waitFor();
      assert.equal(await link.textContent(), '신청자 보기');
      await checkScreen(page, `설명회 신청자 보기 단추 ${width}`, width);
      await shot(page, `events-${width}`);
      await link.click();
      await page.waitForURL(/\/admin\/inquiries\/\?event=ev-1$/);
      await settle(page, '1건');
      assert.deepEqual(await cardNames(page), ['가짜셋']);
      await page.locator('[data-find-event] option[value="ev-1"]').waitFor({ state: 'attached' });
      assert.equal(await page.locator('[data-find-event]').inputValue(), 'ev-1');
      assert.match(await page.locator('[data-find-event] option:checked').textContent(), /\[가짜\] 겨울 설명회/);
      await checkScreen(page, `예약함 설명회 거름 ${width}`, width);
      await shot(page, `inbox-event-${width}`);
      // 고르기를 전체로 돌리면 모두
      await page.locator('[data-find-event]').selectOption('');
      await settle(page, '8건');
    });
  }

  await scenario('운영 점검 예약함 360px: 없는 일정 id 로 열면 고른 채 0건 + 안내 한 줄', async () => {
    const page = await newPage(360);
    await mock(page, ref, { admin: MANAGER, tables: tables(), dates: true });
    await openList(page, base, '?event=ev-gone');
    await page.getByText('조건에 맞는 예약이 없습니다.').waitFor();
    await page.locator('[data-find-event-note]', { hasText: '고른 설명회·간담회·행사를 찾지 못했습니다.' }).waitFor();
    assert.equal(await page.locator('[data-find-event]').inputValue(), 'ev-gone');
  });

  await scenario('운영 점검 예약함 360px 늦은 응답: 첫 찾기 응답이 11초 늦는 사이 다시 찾으면 늦게 온 응답은 버린다', async () => {
    const page = await newPage(360);
    await mock(page, ref, { admin: MANAGER, tables: tables(), dates: true });
    await openList(page, base);
    await settle(page, '8건');
    let slow = true;
    await page.route(/\/rest\/v1\/inquiries\?/, async (route) => {
      if (slow && route.request().method() === 'GET') {
        slow = false;
        await new Promise((r) => setTimeout(r, 11_000));
      }
      return route.fallback();
    });
    await search(page, '5678');
    await settle(page, '찾는 중…');
    await checkScreen(page, '예약함 찾는 중 360', 360);
    await shot(page, 'inbox-searching-360');
    await search(page, '가짜모');
    await settle(page, '1건');
    assert.deepEqual(await cardNames(page), ['가짜모레']);
    await page.waitForTimeout(11_500);
    assert.equal(await countText(page), '1건', '11초 늦게 온 첫 찾기 응답이 덮어씀');
    assert.deepEqual(await cardNames(page), ['가짜모레']);
  });

  await scenario('운영 점검 예약함 360px 읽기 실패: 찾기 중 서버 오류면 목록 자리에 오류 글, 다시 찾으면 목록', async () => {
    const page = await newPage(360);
    await mock(page, ref, { admin: MANAGER, tables: tables(), dates: true });
    await openList(page, base);
    await settle(page, '8건');
    let fail = true;
    await page.route(/\/rest\/v1\/inquiries\?/, (route) =>
      fail && route.request().method() === 'GET'
        ? route.fulfill({ status: 500, headers: { 'access-control-allow-origin': '*' }, json: { code: 'XX000', message: 'boom', details: null, hint: null } })
        : route.fallback(),
    );
    await search(page, '가짜');
    await page.locator('.adm-notice--error', { hasText: '목록을 불러오지 못했습니다.' }).waitFor();
    assert.equal(await page.locator('.adm-list .adm-card').count(), 0);
    await checkScreen(page, '예약함 찾기 실패 360', 360);
    await shot(page, 'inbox-find-error-360');
    fail = false;
    await search(page, '가짜둘');
    await settle(page, '1건');
  });

  await scenario('운영 점검 예약함 1280px 총괄 내려받기: 찾는 글 · 기간까지 지금 조건대로(같은 확인 창 · 알림)', async () => {
    const page = await newPage(1280);
    await mock(page, ref, { admin: OWNER, tables: tables(), dates: true });
    const downloads = await catchDownloads(page);
    const seen = dialogs(page);
    await openList(page, base);
    await settle(page, '8건');
    await search(page, '가짜둘');
    await settle(page, '1건');
    await page.getByRole('button', { name: '엑셀용 파일 내려받기' }).click();
    await page.locator('[data-admin-toast]', { hasText: '1건을 내려받았습니다.' }).waitFor();
    assert.match(seen[0], /^5개 센터 전체 예약 목록\(지금 고른 조건대로\)/);
    const files = await downloads();
    assert.equal(files.length, 1);
    assert.ok(files[0].text.includes('가짜둘') && !files[0].text.includes('가짜학생'), files[0].text.slice(0, 300));
    await checkScreen(page, '예약함 총괄 찾기 1280', 1280);
    await shot(page, 'inbox-owner-1280');
  });

  // ── PR #253 채점 고침: 찾기 읽기 칸 · 상세 한 건 · 주소 조건 · 다른 센터 일정 · 화면 읽기 · 상한 판정 · 다시 시도 ──
  const LIST_SELECT = 'id,center_id,kind,status,student_name,school,grade,parent_phone,preferred_date,preferred_time,message,created_at,event_id,events(title,event_at),hidden_at';
  /**
   * 목록을 그린 뒤 따로 읽는 "같은 연락처의 다른 예약" 칸(screens/inbox-tools.ts — message 없음). 찾기의 1 · 2단계 읽기가 아니라 응답 차례도 정해져 있지 않다 —
   * 이것까지 세어 "2단계" 시험이 때때로 떨어졌다(12-24, 고치기 전 빌드에서 5번 중 4번). 글자가 똑같은 이 읽기 하나만 뺀다
   */
  const CONTACT_READ = 'id,parent_phone,student_name,kind,status,created_at,center_id';
  const inqGets = (log) => log.filter((l) => l.table === 'inquiries' && l.method === 'GET' && selectOf(l) !== CONTACT_READ);
  /** 글자 찾기 1단계 칸(PR #253 채점 권고 #1 — 찾기 비교 칸만, message 없음) */
  const MATCH_SELECT = 'id,student_name,school,parent_phone';
  const selectOf = (l) => new URLSearchParams(l.search.slice(1)).get('select');

  await scenario('운영 점검 예약함 360px 찾기 읽기 칸: 글자 찾기는 카드 · 찾기 칸만(select=* · 관리자 메모 없음), 상세를 열면 그 한 건만 다 읽는다, 찾기 없는 목록은 예전대로', async () => {
    const page = await newPage(360);
    const log = await mock(page, ref, { admin: MANAGER, tables: tables(), dates: true });
    await openList(page, base);
    await settle(page, '8건');
    // 찾기를 쓰지 않는 목록: 예전과 같은 칸 · 같은 양(20건)
    const first = inqGets(log)[0].search;
    assert.match(first, /select=\*,events\(title,event_at\)/);
    assert.match(first, /offset=0&limit=20/);

    const before = inqGets(log).length;
    await search(page, '가짜둘');
    await settle(page, '1건');
    const finds = inqGets(log).slice(before);
    // 1단계: 찾기 비교 칸만 상한까지 · 2단계: 맞은 줄(화면에 보일 줄)만 id 로 카드 칸
    assert.deepEqual(finds.map(selectOf), [MATCH_SELECT, LIST_SELECT], `찾기 읽기 칸 ${finds.map(selectOf)}`);
    assert.match(finds[1].search, /id=in\.\(inq-2\)/);
    // 묶음 IE 가 없는 옛 DB(inquiry_admin_ready 없음 — PGRST202): 넣은 사람 칸을 붙이지 않는다(PR #267 채점 권고 3)
    for (const f of finds) assert.ok(!/entered_by|privacy_method/.test(f.search), `옛 DB 찾기에 넣은 사람 칸: ${f.search}`);
    assert.match(finds[1].search, /center_id=eq\.songdo/);
    for (const f of finds) assert.ok(!f.search.includes('admin_memo') && !f.search.includes('*'), f.search);
    // 상세: 그 한 건만(id) 나머지 칸까지 읽어 관리자 메모가 보인다
    const n = inqGets(log).length;
    await page.locator('.adm-card', { hasText: '가짜둘' }).click();
    const dialog = page.locator('dialog[open]');
    await dialog.waitFor();
    const one = inqGets(log).slice(n);
    assert.equal(one.length, 1, '상세 한 건 읽기');
    assert.match(one[0].search, /select=\*,events\(title,event_at\)/);
    assert.match(one[0].search, /id=eq\.inq-2/);
    assert.match(one[0].search, /center_id=eq\.songdo/);
    assert.equal(await dialog.locator('textarea').inputValue(), '[가짜] 메모');
    await checkScreen(page, '예약함 찾기 뒤 상세 360', 360);
    await shot(page, 'inbox-find-detail-360');
    // 한 번 다 읽은 줄은 다시 읽지 않는다
    await page.keyboard.press('Escape');
    await page.locator('dialog[open]').waitFor({ state: 'detached' });
    await page.locator('.adm-card', { hasText: '가짜둘' }).click();
    await page.locator('dialog[open]').waitFor();
    assert.equal(inqGets(log).length, n + 1, '같은 줄을 두 번 읽음');
  });

  await scenario('운영 점검 예약함 360px 주소 조건: [신청자 보기]로 연 ?event= 는 [조건 지우기] · 일정 바꾸기에 맞춰 주소에서도 바뀌어 새로고침해도 되살아나지 않는다', async () => {
    const page = await newPage(360);
    await mock(page, ref, { admin: MANAGER, tables: tables(), dates: true });
    await openList(page, base, '?event=ev-1&status=done');
    await settle(page, '1건');
    await page.locator('[data-find-event] option[value="ev-today"]').waitFor({ state: 'attached' });
    await page.locator('[data-find-event]').selectOption('ev-today');
    await page.locator('.adm-list').getByText('조건에 맞는 예약이 없습니다.').waitFor();
    assert.match(page.url(), /event=ev-today/);
    await page.locator('[data-find-reset]').click();
    await settle(page, '8건');
    assert.ok(!/[?&](event|status)=/.test(page.url()), `조건 지운 뒤 주소 ${page.url()}`);
    await page.reload();
    await page.locator('[data-find-form]').waitFor();
    await settle(page, '8건');
    assert.equal(await page.locator('[data-find-event]').inputValue(), '');
  });

  await scenario('운영 점검 예약함 360px 다른 센터 공개 일정 ?event=: 한 건 읽기도 센터 범위로 — 드롭다운에 다른 센터 일정 제목이 없다', async () => {
    const page = await newPage(360);
    const t = tables();
    t.events.push({ ...t.events[0], id: 'ev-cq', center_id: 'cheongna', title: '[가짜] 청라 공개 설명회' });
    const log = await mock(page, ref, { admin: MANAGER, tables: t, dates: true });
    await openList(page, base, '?event=ev-cq');
    await page.locator('[data-find-event-note]', { hasText: '고른 설명회·간담회·행사를 찾지 못했습니다.' }).waitFor();
    const one = log.filter((l) => l.table === 'events' && l.search.includes('id=eq.ev-cq'));
    assert.equal(one.length, 1);
    assert.match(one[0].search, /or=\(center_id\.eq\.songdo,center_id\.is\.null\)/);
    assert.equal(await page.locator('[data-find-event] option', { hasText: '청라 공개 설명회' }).count(), 0);
  });

  await scenario('운영 점검 예약함 360px 화면 읽기: 0건도 건수 줄(role=status)에 화면 읽기 글, 상한 알림은 role=status', async () => {
    const page = await newPage(360);
    await mock(page, ref, { admin: MANAGER, tables: tables(), dates: true });
    await openList(page, base);
    await settle(page, '8건');
    await search(page, '없는이름');
    await page.locator('.adm-list').getByText('조건에 맞는 예약이 없습니다.').waitFor();
    assert.equal(await page.locator('.adm-count[role="status"] .sr-only').textContent(), '맞는 예약 없음', '0건도 건수 줄(role=status)에 화면 읽기 글');
    assert.equal(await page.locator('[data-find-capped]').getAttribute('role'), 'status');
  });

  /** 같은 센터 [가짜] 예약 n건(접수 시각이 1분씩 앞으로) */
  const many = (n) => Array.from({ length: n }, (_, i) =>
    row({ id: `bulk-${i}`, student_name: `가짜대량${i}`, parent_phone: `010${String(10000000 + i).slice(-8)}`, created_at: new Date(Date.parse('2026-10-01T00:00:00Z') - i * 60_000).toISOString() }));

  for (const [n, capped] of [[2000, false], [2001, true]]) {
    await scenario(`운영 점검 예약함 360px 찾기 상한: 조건에 맞는 줄이 ${n}건이면 상한 알림 ${capped ? '있음' : '없음'}(2001건째로 판정)`, async () => {
      const page = await newPage(360);
      const t = tables();
      t.inquiries = many(n);
      const log = await mock(page, ref, { admin: MANAGER, tables: t, dates: true });
      await openList(page, base);
      await settle(page, '20건 (더 있음)');
      await search(page, '가짜대량');
      await settle(page, capped ? '2000건' : `${n}건`);
      assert.equal(await page.locator('[data-find-capped]').isVisible(), capped);
      const ranges = inqGets(log).filter((l) => selectOf(l) === MATCH_SELECT).map((l) => /offset=(\d+)&limit=(\d+)/.exec(l.search).slice(1).join('+'));
      assert.deepEqual(ranges, ['0+1000', '1000+1000', '2000+1'], `읽은 쪽 ${ranges}`);
    });
  }

  await scenario('운영 점검 예약함 360px 찾기 2단계(PR #253 채점 권고 #1): 2000건이 맞아도 message 등 카드 칸은 화면에 보일 20건만, [더 보기]에 다음 20건만 · 맞지 않은 줄은 카드 칸을 받지 않는다', async () => {
    const page = await newPage(360);
    const t = tables();
    t.inquiries = [...many(1990), ...t.inquiries.map((r) => ({ ...r, message: '[가짜] 기타: 아주 긴 자유 글'.padEnd(400, '가') }))];
    const log = await mock(page, ref, { admin: MANAGER, tables: t, dates: true });
    await openList(page, base);
    await settle(page, '20건 (더 있음)');
    const before = inqGets(log).length;
    await search(page, '가짜대량');
    await settle(page, '1990건');
    const after = inqGets(log).slice(before);
    const cardReads = after.filter((l) => selectOf(l) === LIST_SELECT);
    assert.equal(cardReads.length, 1, '카드 칸 읽기 수');
    const ids = (l) => /id=in\.\(([^)]*)\)/.exec(decodeURIComponent(l.search))[1].split(',');
    assert.equal(ids(cardReads[0]).length, 20, '처음 보일 20건만 카드 칸');
    // 1단계는 message 를 받지 않는다
    assert.ok(after.some((x) => selectOf(x) === MATCH_SELECT), '찾기 1단계 읽기가 없음');
    for (const l of after.filter((x) => selectOf(x) !== LIST_SELECT)) assert.equal(selectOf(l), MATCH_SELECT);
    assert.equal(await page.locator('.adm-list .adm-card').count(), 20);
    await page.locator('.adm-more').click();
    await page.locator('.adm-list .adm-card').nth(39).waitFor();
    const more = inqGets(log).slice(before).filter((l) => selectOf(l) === LIST_SELECT);
    assert.equal(more.length, 2, '[더 보기] 카드 칸 읽기');
    const second = ids(more[1]);
    assert.equal(second.length, 20, '[더 보기]는 다음 20건만');
    assert.ok(!second.some((id) => ids(more[0]).includes(id)), '이미 읽은 줄을 다시 읽음');
    assert.equal(await countText(page), '1990건');
    // 맞지 않은 [가짜] 줄(긴 자유 글)은 카드 칸으로 읽지 않았다
    assert.ok(!more.some((l) => ids(l).some((id) => !id.startsWith('bulk-'))), '맞지 않은 줄을 카드 칸으로 읽음');
    await checkScreen(page, '예약함 찾기 2단계 더 보기 360', 360);
  });

  await scenario('운영 점검 예약함 360px 늦은 응답 상세(PR #253 채점 권고 #2): 찾기로 연 상세 한 건 읽기가 느릴 때 연달아 눌러도 창은 하나, 읽는 사이 [조건 지우기]면 옛 상세 창을 열지 않는다', async () => {
    const page = await newPage(360);
    const log = await mock(page, ref, { admin: MANAGER, tables: tables(), dates: true });
    let slow = 0;
    await page.route(/\/rest\/v1\/inquiries\?.*[?&]id=eq\./, async (route) => {
      if (route.request().method() !== 'GET') return route.fallback();
      slow += 1;
      await new Promise((r) => setTimeout(r, 800));
      await route.fallback();
    });
    await openList(page, base);
    await settle(page, '8건');
    await search(page, '가짜둘');
    await settle(page, '1건');
    const card = page.locator('.adm-card', { hasText: '가짜둘' });
    await card.click();
    await card.click({ force: true });
    await card.click({ force: true });
    await page.locator('dialog[open]').waitFor();
    await page.waitForTimeout(1200);
    assert.equal(await page.locator('dialog[open]').count(), 1, '상세 창이 겹쳐 열림');
    assert.equal(slow, 1, '연달아 눌러 한 건 읽기를 여러 번 보냄');
    await page.keyboard.press('Escape');
    await page.locator('dialog[open]').waitFor({ state: 'detached' });

    // 다른 줄을 찾아 상세를 누르고, 읽는 사이 [조건 지우기]
    await search(page, '가짜오');
    await settle(page, '1건');
    const n = inqGets(log).length;
    await page.locator('.adm-card', { hasText: '가짜오늘' }).click();
    await page.waitForTimeout(150);
    await page.locator('[data-find-reset]').click();
    await settle(page, '8건');
    await page.waitForTimeout(1200);
    assert.ok(inqGets(log).slice(n).some((l) => /id=eq\.inq-t1/.test(l.search)), '상세 한 건 읽기를 보내지 않음(시험 전제)');
    assert.equal(await page.locator('dialog[open]').count(), 0, '조건을 지운 새 목록 위에 옛 상세 창이 열림');
    // 지운 뒤 목록의 상세는 그대로 열린다
    await page.locator('.adm-card', { hasText: '가짜오늘' }).click();
    await page.locator('dialog[open]').waitFor();
  });

  await scenario('운영 점검 예약함 360px 읽기 실패 [다시 시도]: 목록 자리 오류 글 옆 단추로 다시 읽는다', async () => {
    const page = await newPage(360);
    await mock(page, ref, { admin: MANAGER, tables: tables(), dates: true });
    let fail = true;
    await page.route(/\/rest\/v1\/inquiries\?/, (route) =>
      fail && route.request().method() === 'GET'
        ? route.fulfill({ status: 500, headers: { 'access-control-allow-origin': '*' }, json: { code: 'XX000', message: 'boom', details: null, hint: null } })
        : route.fallback(),
    );
    await page.goto(`${base}/admin/inquiries/`);
    const retry = page.locator('[data-list-retry]');
    await retry.waitFor();
    await checkScreen(page, '예약함 읽기 실패 다시 시도 360', 360);
    await shot(page, 'inbox-retry-360');
    fail = false;
    await retry.click();
    await settle(page, '8건');
  });

  // ── 대시보드 이번 달 예약 · 센터별 ──
  /** 이번 달 송도 3건(진단 새 · 상담 연락함 · 설명회 새) + 숨긴 송도 1건 + 청라 진단 새 1건 + 지난달 송도 1건 */
  const monthTables = () => {
    const t = auditTables();
    const now = todayNoon();
    const lastMonth = new Date(Date.parse(`${kstDay(Date.now()).slice(0, 8)}01T00:00:00+09:00`) - DAY).toISOString();
    t.inquiries = [
      row({ id: 'm1', kind: 'test', status: 'new', student_name: '가짜1', parent_phone: '01000000001', created_at: now }),
      row({ id: 'm2', kind: 'consult', status: 'contacted', student_name: '가짜2', parent_phone: '01000000002', created_at: now }),
      row({ id: 'm3', kind: 'event', status: 'new', student_name: '가짜3', parent_phone: '01000000003', created_at: now }),
      row({ id: 'm4', kind: 'test', status: 'new', student_name: '가짜4', parent_phone: '01000000004', created_at: now, hidden_at: now }),
      row({ id: 'm5', center_id: 'cheongna', kind: 'test', status: 'new', student_name: '가짜5', parent_phone: '01000000005', created_at: now }),
      row({ id: 'm6', kind: 'test', status: 'new', student_name: '가짜6', parent_phone: '01000000006', created_at: lastMonth }),
    ];
    return t;
  };
  const cells = (page, sel) => page.locator(`${sel} td`).allTextContents();

  for (const width of [360, 1280]) {
    await scenario(`운영 점검 대시보드 ${width}px 총괄: 이번 달 예약 센터별 — 종류별 · 합계 · 새 예약, 숨긴 예약 · 지난달은 세지 않음, 합계 줄`, async () => {
      const page = await newPage(width);
      await mock(page, ref, { admin: OWNER, tables: monthTables(), dates: true });
      await page.goto(`${base}/admin/`);
      await page.locator('[data-month-table]').waitFor();
      assert.match(await page.locator('#adm-month').textContent(), /^이번 달 예약 · 센터별\(\d{4}년 \d{1,2}월\)$/);
      assert.deepEqual(await page.locator('[data-month-table] thead th').allTextContents(), ['센터', '진단 테스트', '상담', '설명회·간담회·행사 참석', '합계', '새 예약(전체 기간)']);
      // 새 예약 칸은 접수 달과 관계없이 처리 전(지난달 송도 m6 도 셈 — 위 "새 예약" 숫자와 같은 기준, 관리자 점검 1219 A-3)
      assert.deepEqual(await cells(page, '[data-month-center="songdo"]'), ['1', '1', '1', '3', '3']);
      assert.deepEqual(await cells(page, '[data-month-center="cheongna"]'), ['1', '0', '0', '1', '1']);
      assert.deepEqual(await cells(page, '[data-month-total]'), ['2', '1', '1', '4', '4']);
      // 가로 넘침은 표 상자 안에서만(화면은 넘치지 않음 — checkScreen)
      await checkScreen(page, `대시보드 이번 달 예약 총괄 ${width}`, width);
      await shot(page, `dashboard-owner-${width}`);
    });
  }

  await scenario('운영 점검 대시보드 360px 센터 관리자: 자기 센터 한 줄만(합계 줄 없음), 읽기 실패면 이 칸에만 오류 글', async () => {
    const page = await newPage(360);
    const log = await mock(page, ref, { admin: MANAGER, tables: monthTables(), dates: true });
    await page.goto(`${base}/admin/`);
    await page.locator('[data-month-table]').waitFor();
    assert.equal(await page.locator('[data-month-table] tbody tr').count(), 1);
    assert.deepEqual(await cells(page, '[data-month-center="songdo"]'), ['1', '1', '1', '3', '3']);
    assert.equal(await page.locator('[data-month-total]').count(), 0);
    assert.ok(log.some((l) => l.table === 'inquiries' && l.method === 'GET' && l.search.includes('center_id=eq.songdo') && l.search.includes('created_at=gte.')), '센터 범위 · 이번 달 조건');
    await checkScreen(page, '대시보드 이번 달 예약 센터 관리자 360', 360);
    await shot(page, 'dashboard-manager-360');

    const page2 = await newPage(360);
    await mock(page2, ref, { admin: MANAGER, tables: monthTables(), dates: true });
    await page2.route(/\/rest\/v1\/inquiries\?select=center_id%2Ckind%2Cstatus/, (route) =>
      route.fulfill({ status: 500, headers: { 'access-control-allow-origin': '*' }, json: { code: 'XX000', message: 'boom', details: null, hint: null } }),
    );
    await page2.goto(`${base}/admin/`);
    await page2.locator('[data-dashboard-month] .adm-notice--error', { hasText: '이번 달 예약을 불러오지 못했습니다.' }).waitFor();
    // 다른 칸은 그대로
    await page2.locator('[data-stat="새 예약"]').waitFor();
    await checkScreen(page2, '대시보드 이번 달 예약 실패 360', 360);
    await shot(page2, 'dashboard-month-error-360');
  });

  // ── 합격 실적 내려받기(총괄 관리자만 · 목록 카드 칸만 — PR #253 채점 막는 문제 #1) ──
  await scenario('운영 점검 합격 실적 360px 센터 관리자: [엑셀용 파일 내려받기] 단추가 없다(예약함과 같은 규칙)', async () => {
    const page = await newPage(360);
    await mock(page, ref, { admin: MANAGER, tables: auditTables() });
    const downloads = await catchDownloads(page);
    await page.goto(`${base}/admin/results/`);
    await page.locator('[data-results-count]').waitFor();
    assert.equal(await page.locator('[data-results-csv]').count(), 0, '센터 관리자에게 실적 내려받기 단추');
    assert.equal(await page.getByRole('button', { name: '엑셀용 파일 내려받기' }).count(), 0);
    assert.deepEqual(await page.locator('[data-list-new] .adm-btn').allTextContents(), ['새 합격 실적 한 줄 넣기', '새 합격 실적 여러 줄 붙여넣기']);
    assert.deepEqual(await downloads(), []);
    await checkScreen(page, '합격 실적 센터 관리자 단추 줄 360', 360);
    await shot(page, 'results-manager-360');
  });

  for (const width of [360, 1280]) {
    await scenario(`운영 점검 합격 실적 ${width}px 총괄: [엑셀용 파일 내려받기] — 지금 거른 목록 그대로, 목록 카드에 보이는 칸만(내부 메모 없음), 붙여넣기 칸 순서`, async () => {
      const page = await newPage(width);
      const t = auditTables();
      // 목록 카드에 보이지 않는 내부 메모 — 파일에도 없어야 한다
      for (const e of t.result_entries) e.memo = `[가짜] 내부메모-${e.student_name}`;
      await mock(page, ref, { admin: OWNER, tables: t });
      const downloads = await catchDownloads(page);
      const seen = dialogs(page);
      await page.goto(`${base}/admin/results/`);
      const btn = page.locator('[data-results-csv]');
      await btn.waitFor();
      assert.equal(await btn.textContent(), '엑셀용 파일 내려받기');
      await page.locator('[data-filter-center]').selectOption('songdo');
      const shown = Number((await page.locator('[data-results-count]').textContent()).match(/^(\d+)건/)[1]);
      await checkScreen(page, `합격 실적 내려받기 단추 총괄 ${width}`, width);
      await shot(page, `results-owner-${width}`);
      await btn.click();
      await page.locator('[data-admin-toast]', { hasText: `${shown}건을 내려받았습니다.` }).waitFor();
      assert.match(seen[0], /^송도센터 합격 실적 목록\(지금 고른 조건대로\)/);
      const [file] = await downloads();
      const kst = new Date(Date.now() + 9 * 3_600_000).toISOString().slice(0, 10);
      assert.equal(file.name, `results-songdo-${kst}.csv`, '파일 이름 날짜는 한국 날짜');
      const lines = file.text.split('\r\n');
      assert.equal(lines[0], '학년도,구분,합격 학교,세부,이름,출신 학교,학년,표시,방문자 화면 이름,공개 여부,넣은 센터,보일 센터');
      assert.equal(lines.length - 1, shown);
      assert.ok(file.text.includes('가짜둘'), '실명 줄');
      assert.ok(!file.text.includes('내부메모') && !file.text.includes('메모'), '목록에 없는 메모가 파일에');
    });
  }
}

/** 관리자 글 목록 찾기(운영 점검 1차 Item 166 가-9, ../post-find.ts): 제목 · 요약 · 본문 낱말, 낱말 여럿은 모두 든 글, 0건 화면 읽기 */
export async function postFindScenarios({ scenario, newPage, ref, base }) {
  const posts = () => {
    const t = auditTables();
    const like = t.posts.find((p) => p.type === 'notice');
    const post = (o) => ({ ...like, summary: null, body: '[가짜] 본문입니다.', status: 'published', ...o });
    return [
      post({ id: 41, title: '[가짜] 겨울방학 특강 안내' }),
      post({ id: 42, title: '[가짜] 학부모 간담회', summary: '[가짜] 겨울방학 일정을 함께 안내합니다.' }),
      post({ id: 43, title: '[가짜] 개강 안내', body: '[가짜] 본문에만 겨울방학 낱말이 있습니다.' }),
      post({ id: 44, title: '[가짜] 여름 행사 (100%)' }),
      // 남의 센터 글: 송도 관리자의 찾기 · 목록에 나오면 안 된다(가짜 도우미도 center_id 로 거른다 — PR #255 채점 권고 2)
      post({ id: 45, center_id: 'cheongna', title: '[가짜] 청라 겨울방학 특강 안내' }),
    ];
  };
  for (const width of [360, 1280]) {
    await scenario(`운영 점검 관리자 글 찾기 ${width}px 공지사항: 제목 · 요약 · 본문 낱말, 낱말 둘은 모두 든 글, 0건 화면 읽기, 비우면 전체`, async () => {
      const page = await newPage(width);
      const log = await mock(page, ref, { admin: MANAGER, tables: { posts: posts() } });
      await page.goto(`${base}/admin/notices/`);
      await page.locator('[data-find-form]').waitFor();
      await page.locator('.adm-count', { hasText: '4건' }).waitFor();
      const titles = async () => (await page.locator('.adm-list .adm-card__title').allTextContents()).sort();
      const find = async (text, want) => {
        await page.locator('[data-find-text]').fill(text);
        await page.locator('[data-find-submit]').click();
        await page.locator('.adm-count', { hasText: want }).first().waitFor();
      };
      await find('겨울방학', '3건');
      assert.deepEqual(await titles(), ['[가짜] 개강 안내', '[가짜] 겨울방학 특강 안내', '[가짜] 학부모 간담회']);
      const sent = log.filter((l) => l.table === 'posts' && l.method === 'GET').map((l) => decodeURIComponent(l.search)).at(-1);
      assert.match(sent, /or=\(and\(or\(title\.ilike\.\*겨울방학\*,summary\.ilike\.\*겨울방학\*,body\.ilike\.\*겨울방학\*\)\)\)/);
      await checkScreen(page, `관리자 글 찾기 ${width}`, width);
      await page.screenshot({ path: path.join(OUT, `ops-fix-3-admin-post-find-${width}.png`), fullPage: true });

      await find('겨울방학  특강', '1건');
      assert.deepEqual(await titles(), ['[가짜] 겨울방학 특강 안내']);
      // 특수 글자(괄호 · %)는 조건을 깨지 않는다
      await find('행사 (100%)', '1건');
      // 앞 찾기도 1건이라 건수만으로는 새 결과를 기다리지 못한다 — 찾은 카드를 기다린다
      await page.locator('.adm-list .adm-card__title', { hasText: '여름 행사 (100%)' }).waitFor();
      assert.deepEqual(await titles(), ['[가짜] 여름 행사 (100%)']);
      await page.locator('[data-find-text]').fill('없는낱말');
      await page.locator('[data-find-submit]').click();
      await page.getByText('조건에 맞는 공지사항 글이 없습니다.').waitFor();
      assert.equal(await page.locator('.adm-count[role="status"] [data-empty-status]').textContent(), '맞는 공지사항 글 없음');
      await find('', '4건');
      assert.equal((await titles()).length, 4);
    });
  }
}
