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

  await scenario('운영 점검 예약함 360px: 접수 기간 직접 선택 — 거꾸로 고르면 목록 자리에 글, 바로잡으면 그 기간만', async () => {
    const page = await newPage(360);
    await mock(page, ref, { admin: MANAGER, tables: tables(), dates: true });
    await openList(page, base);
    await settle(page, '8건');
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
      assert.deepEqual(await page.locator('[data-month-table] thead th').allTextContents(), ['센터', '진단 테스트', '상담', '설명회·간담회·행사 참석', '합계', '새 예약']);
      assert.deepEqual(await cells(page, '[data-month-center="songdo"]'), ['1', '1', '1', '3', '2']);
      assert.deepEqual(await cells(page, '[data-month-center="cheongna"]'), ['1', '0', '0', '1', '1']);
      assert.deepEqual(await cells(page, '[data-month-total]'), ['2', '1', '1', '4', '3']);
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
    assert.deepEqual(await cells(page, '[data-month-center="songdo"]'), ['1', '1', '1', '3', '2']);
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

  // ── 합격 실적 내려받기 ──
  for (const [who, admin, width] of [['센터 관리자', MANAGER, 360], ['총괄', OWNER, 1280]]) {
    await scenario(`운영 점검 합격 실적 ${width}px ${who}: [엑셀용 파일 내려받기] — 지금 거른 목록 그대로(실명은 읽은 줄만), 붙여넣기 칸 순서`, async () => {
      const page = await newPage(width);
      await mock(page, ref, { admin, tables: auditTables() });
      const downloads = await catchDownloads(page);
      const seen = dialogs(page);
      await page.goto(`${base}/admin/results/`);
      const btn = page.locator('[data-results-csv]');
      await btn.waitFor();
      assert.equal(await btn.textContent(), '엑셀용 파일 내려받기');
      await page.locator('[data-results-count]').waitFor();
      const shown = Number((await page.locator('[data-results-count]').textContent()).match(/^(\d+)줄/)[1]);
      await checkScreen(page, `합격 실적 내려받기 단추 ${who} ${width}`, width);
      await shot(page, `results-${admin === OWNER ? 'owner' : 'manager'}-${width}`);
      await btn.click();
      await page.locator('[data-admin-toast]', { hasText: `${shown}건을 내려받았습니다.` }).waitFor();
      assert.match(seen[0], admin === OWNER ? /^5개 센터 전체 합격 실적 목록\(지금 고른 조건대로\)/ : /^송도센터 합격 실적 목록\(지금 고른 조건대로\)/);
      const [file] = await downloads();
      assert.match(file.name, admin === OWNER ? /^results-all-\d{4}-\d{2}-\d{2}\.csv$/ : /^results-songdo-\d{4}-\d{2}-\d{2}\.csv$/);
      const lines = file.text.split('\r\n');
      assert.equal(lines[0], '학년도,구분,합격 학교,세부,이름,출신 학교,학년,표시,방문자 화면 이름,공개 여부,넣은 센터,보일 센터,메모');
      assert.equal(lines.length - 1, shown);
      // 자기 센터 줄은 실명(가짜둘), 운영실에게 다른 센터 줄은 가린 이름(가O넷)
      assert.ok(file.text.includes('가짜둘'), '실명 줄');
      if (admin === MANAGER) assert.ok(file.text.includes('가O넷') && !file.text.includes('가짜넷'), '다른 센터 실명이 파일에');
    });
  }
}
