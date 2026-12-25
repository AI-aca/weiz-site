/**
 * 묶음 SX(supabase/seats-export.sql — Item 166, 원장님 결정 2026-12-18) 관리자 화면 가짜 응답 시험.
 * 실제 DB 에 닿지 않는다. admin-mock.e2e.mjs 가 같은 미리보기 서버 · 브라우저로 이어서 부른다(CI 의 admin-mock 단계). 일부만: ONLY=묶음 SX.
 *   - 설명회 목록: "정원이 차서 자동 마감" 꼬리표 · [마감 풀기] 안내 · 넘어 받는 중 안내 · 위 안내 끝 문장(묶음 있음/없음)
 *   - 예약함: 센터 관리자 내려받기(서버 허락 뒤에만 단추) · 기록 한 줄(누가 · 센터 · 건수 · 조건, 찾는 글 없음) · 기록 실패면 파일 없음
 *     · 불참 칩 · 상태 단추(묶음 있을 때만) · 묶음 없는 DB(단추 없음 · 불참 없음 · 총괄은 지금처럼, 기록 요청도 없음) · 11초 늦은 확인(잠금)
 *   - 합격 실적: 총괄 내려받기 기록 · 기록 실패면 파일 없음
 * 묶음 있는 DB = tables.seats_bundle(db-rules.mjs exportRpc). 다른 센터 이름으로 적기(42501)의 실제 판정은 PGlite 시험(supabase/tests/seats-export-pglite.test.mjs).
 * 캡처: reports/admin-mock/sx-*.png
 */
import assert from 'node:assert/strict';
import path from 'node:path';
import { MANAGER, OWNER, ROOT, api, checkScreen, mock } from './mock.mjs';
import { tables as auditTables } from '../../../../scripts/admin-audit/screens.mjs';

const OUT = path.join(ROOT, 'reports', 'admin-mock');
const shot = (page, name) => page.screenshot({ path: path.join(OUT, `sx-${name}.png`), fullPage: true });
const EXPORT_BTN = '엑셀용 파일 내려받기';
const NOTICE = '내려받으면 누가 · 언제 · 몇 건을 받았는지 활동 로그에 남습니다(학생 이름 · 연락처는 남기지 않습니다).';
const FAILED = '내려받은 기록을 남기지 못해 파일을 만들지 않았습니다. 잠시 뒤 다시 누르세요.';

/** 묶음 있는 DB 의 표: 일정 줄에 closed_reason · over_capacity_ok 칸이 있다 */
function bundleTables({ logFail = null } = {}) {
  const t = auditTables();
  t.seats_bundle = logFail ? { logFail } : {};
  t.audit_logs = [];
  for (const e of t.events) Object.assign(e, { closed_reason: null, over_capacity_ok: false });
  // 불참 한 줄(묶음 있는 DB) — 과목이 빈 진단 테스트(서버는 subject 없는 진단 예약도 받는다): 파일의 과목 칸 "과목 미정"을 본다(PR #281 채점 R3)
  t.inquiries.push({ ...t.inquiries[0], id: 'inq-ns', student_name: '가짜불참', parent_phone: '01090901010', subject: null, status: 'no_show', created_at: '2026-11-24T01:00:00Z' });
  return t;
}

/** 따옴표를 아는 CSV 한 줄 나누기("" 는 따옴표 하나) */
function csvRow(line) {
  const out = [];
  let cur = '';
  let quoted = false;
  for (let i = 0; i < line.length; i += 1) {
    const c = line[i];
    if (quoted) {
      if (c !== '"') cur += c;
      else if (line[i + 1] === '"') {
        cur += '"';
        i += 1;
      } else quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === ',') {
      out.push(cur);
      cur = '';
    } else cur += c;
  }
  out.push(cur);
  return out;
}

/** 내려받은 파일 이름 · 내용을 모은다(실제로 내려받지 않음 — inquiry-find.e2e.mjs 와 같은 꼴) */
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

const rpcs = (log, fn) => log.filter((l) => l.method === 'POST' && l.table === fn);
const chipTexts = (page) => page.locator('.adm-chips button').allTextContents();

export async function seatsExportScenarios({ scenario, newPage, ref, base }) {
  // ── 설명회 목록: 자동 마감 꼬리표 · 안내 ──
  for (const width of [360, 1280]) {
    await scenario(`묶음 SX 설명회 목록 ${width}px: 정원이 차서 닫힌 일정은 "정원이 차서 자동 마감" + [마감 풀기] 안내, 풀어서 넘겨 받는 중이면 안내, 손으로 닫으라는 옛 안내 없음`, async () => {
      const page = await newPage(width);
      const t = bundleTables();
      Object.assign(t.events[0], { is_closed: true, closed_reason: 'full', closed_at: '2026-12-10T00:00:00Z', closed_by: null });
      t.events.push({ ...t.events[0], id: 'ev-over', title: '[가짜] 넘겨 받는 설명회', capacity: 2, is_closed: false, closed_reason: null, over_capacity_ok: true, closed_at: null });
      t.events.push({ ...t.events[0], id: 'ev-hand', title: '[가짜] 손으로 닫은 설명회', capacity: 10, is_closed: true, closed_reason: 'manual' });
      // 자동 마감 뒤 취소로 자리가 남은 일정
      t.events.push({ ...t.events[0], id: 'ev-left', title: '[가짜] 자리 남은 설명회', capacity: 10, is_closed: true, closed_reason: 'full' });
      const n = { 'ev-1': 30, 'ev-over': 3, 'ev-hand': 4, 'ev-left': 8 };
      await mock(page, ref, { admin: MANAGER, tables: t, counts: { inquiries: (s) => n[/event_id=eq\.([\w-]+)/.exec(s)?.[1]] ?? 0 } });
      await page.goto(`${base}/admin/events/`);
      const auto = page.locator('.adm-card', { hasText: '[가짜] 겨울 설명회' });
      await auto.locator('[data-apply-count="30"]').waitFor();
      assert.ok((await auto.locator('.adm-badge').allTextContents()).includes('정원이 차서 자동 마감'));
      // [마감 풀기] 규칙(긴 문장)은 설명회 화면 맨 위 안내에 한 번만, 카드에는 같은 한 줄(자리 남음 · 다 참 두 경우 — 관리자 점검 1219 B-7,
      // 자동 마감 카드마다 세 줄이 되풀이되던 것은 관리자 화면 걷기 12-23 2-3)
      const RULE = '[마감 풀기]를 누르면 다시 받습니다. 자리가 남았으면 남은 만큼 받고 다시 차면 저절로 마감되며, 다 찬 채로 풀면 [마감]을 누를 때까지 정원을 넘겨 받습니다.';
      const CARD = '[마감 풀기]를 누르면 다시 받습니다(자세한 규칙은 맨 위 안내).';
      assert.equal(await auto.locator('[data-reopen-help]').textContent(), CARD);
      const left = page.locator('.adm-card', { hasText: '[가짜] 자리 남은 설명회' });
      await left.locator('[data-apply-count="8"]').waitFor();
      assert.equal(await left.locator('[data-reopen-help]').textContent(), CARD);
      assert.equal((await page.locator('body').textContent()).split('자리가 남았으면 남은 만큼 받고').length - 1, 1, '긴 규칙이 카드마다 되풀이됨');
      const over = page.locator('.adm-card', { hasText: '[가짜] 넘겨 받는 설명회' });
      await over.locator('[data-apply-count="3"]').waitFor();
      assert.equal(await over.locator('[data-over-help]').textContent(), '마감을 풀어 정원을 넘겨 받는 중입니다. 더 받지 않으려면 [마감]을 누르세요.');
      const hand = page.locator('.adm-card', { hasText: '[가짜] 손으로 닫은 설명회' });
      assert.ok((await hand.locator('.adm-badge').allTextContents()).includes('마감'));
      assert.ok(!(await hand.locator('.adm-badge').allTextContents()).includes('정원이 차서 자동 마감'));
      assert.equal(await page.locator('[data-full-help]').count(), 0, '묶음 있는 DB 에 "저절로 닫히지 않습니다"');
      assert.equal(await page.locator('[data-new-note]').textContent(), `설명회·간담회·행사는 글 만들기의 "설명회·간담회·행사" 틀로 일정과 안내 글을 함께 만듭니다. 정원을 채우는 신청이 들어오면 저절로 마감됩니다. ${RULE}`);
      assert.ok(!(await page.locator('body').textContent()).includes('저절로 닫히지 않'));
      await checkScreen(page, `설명회 자동 마감 ${width}`, width);
      await shot(page, `events-autoclose-${width}`);
    });
  }

  await scenario('묶음 SX 설명회 목록 360px 묶음 없는 DB: 위 안내는 "저절로 닫히지 않습니다"(지금처럼), 자동 마감 꼬리표 없음', async () => {
    const page = await newPage(360);
    const t = auditTables();
    t.events[0].is_closed = true;
    await mock(page, ref, { admin: MANAGER, tables: t, counts: { inquiries: 30 } });
    await page.goto(`${base}/admin/events/`);
    await page.locator('[data-apply-count="30"]').first().waitFor();
    assert.equal(await page.locator('[data-new-note]').textContent(), '설명회·간담회·행사는 글 만들기의 "설명회·간담회·행사" 틀로 일정과 안내 글을 함께 만듭니다. 정원이 차도 저절로 닫히지 않습니다. 신청 수를 보고 [마감]을 누르세요.');
    assert.equal(await page.getByText('정원이 차서 자동 마감').count(), 0);
    assert.equal(await page.locator('[data-reopen-help], [data-over-help]').count(), 0);
    // 적용 전(묶음 없는 DB = 지금 운영) 모습 — 전 · 후 비교용
    await shot(page, 'before-events-360');
  });

  // ── 예약함: 센터 관리자 내려받기 · 기록 ──
  for (const width of [360, 1280]) {
    await scenario(`묶음 SX 예약함 ${width}px 센터 관리자: 서버가 허락하면 [${EXPORT_BTN}] — 자기 센터 명단 · 기록 한 줄(센터 · 건수 · 조건, 찾는 글 없음) 뒤에 파일, 불참 칩 · 상태 단추`, async () => {
      const page = await newPage(width);
      const t = bundleTables();
      // filterState: 읽기의 status 조건으로 거른다(불참 칩)
      const log = await mock(page, ref, { admin: MANAGER, tables: t, filterState: true });
      const downloads = await catchDownloads(page);
      const seen = dialogs(page);
      await page.goto(`${base}/admin/inquiries/`);
      const btn = page.getByRole('button', { name: EXPORT_BTN });
      await btn.waitFor();
      assert.deepEqual(rpcs(log, 'admin_export_check').map((l) => l.body), [{ p_kind: 'inquiries', p_center: 'songdo' }]);
      assert.deepEqual(await chipTexts(page), ['전체', '새 예약', '연락함', '예약확정', '완료 · 참석', '불참', '취소']);
      // 불참 꼬리표
      const ns = page.locator('.adm-card', { hasText: '가짜불참' });
      await ns.waitFor();
      assert.ok((await ns.textContent()).includes('불참'));
      await checkScreen(page, `예약함 센터 관리자 내려받기 ${width}`, width);
      await shot(page, `inbox-manager-export-${width}`);
      // 불참으로 거른 뒤 내려받기
      await page.locator('.adm-chips button', { hasText: '불참' }).click();
      await page.locator('.adm-count', { hasText: '1건' }).first().waitFor();
      await btn.click();
      await page.locator('[data-admin-toast]', { hasText: '1건을 내려받았습니다.' }).waitFor();
      assert.match(seen[0], /^송도센터 예약 목록\(지금 고른 조건대로\)/);
      assert.ok(seen[0].endsWith(NOTICE), seen[0]);
      const [call] = rpcs(log, 'admin_export_log');
      assert.deepEqual(call.body, { p_kind: 'inquiries', p_center: 'songdo', p_count: 1, p_filters: { status: 'no_show', hidden: false } });
      assert.equal(t.audit_logs.length, 1);
      assert.equal(t.audit_logs[0].action, 'inquiry.export');
      assert.equal(t.audit_logs[0].center_id, 'songdo');
      const files = await downloads();
      assert.equal(files.length, 1);
      assert.match(files[0].name, /^inquiries-songdo-\d{4}-\d{2}-\d{2}\.csv$/);
      assert.ok(files[0].text.includes('가짜불참') && files[0].text.includes('불참'), files[0].text.slice(0, 300));
      // 과목이 빈 진단 예약의 과목 칸은 상세와 같은 "과목 미정"(다듬기 13 R1 — 원문 정규식 대신 파일 칸 값으로, PR #281 채점 R3)
      const lines = files[0].text.replace(/^\uFEFF/, '').split(/\r?\n/);
      const head = csvRow(lines[0]);
      const nsRow = csvRow(lines.find((l) => l.includes('가짜불참')));
      assert.equal(nsRow[head.indexOf('종류')], '진단 테스트');
      assert.equal(nsRow[head.indexOf('과목')], '과목 미정');
      // 기록 요청이 파일보다 먼저(기록이 남은 뒤에 파일)
      assert.ok(log.indexOf(call) > log.findIndex((l) => l.method === 'GET' && l.table === 'inquiries' && l.search.includes('status=eq.no_show')));
    });
  }

  await scenario('묶음 SX 예약함 360px 센터 관리자: 상세에서 [불참]으로 바꾼다(다른 상태 바꾸기와 같은 요청)', async () => {
    const page = await newPage(360);
    const t = bundleTables();
    const log = await mock(page, ref, { admin: MANAGER, tables: t });
    await page.goto(`${base}/admin/inquiries/`);
    await page.locator('.adm-chips button', { hasText: '불참' }).waitFor();
    await page.locator('.adm-card--button', { hasText: '가짜둘' }).click();
    const dialog = page.locator('dialog[open]');
    await dialog.getByRole('button', { name: '불참', exact: true }).click();
    await page.waitForFunction(() => document.querySelector('dialog[open] [data-status-badge]')?.textContent?.includes('불참'));
    const patch = log.filter((l) => l.method === 'PATCH' && l.table === 'inquiries').pop();
    assert.deepEqual(patch.body, { status: 'no_show' });
    await checkScreen(page, '예약 상세 불참 360', 360);
    await shot(page, 'inbox-detail-noshow-360');
  });

  for (const who of [MANAGER, OWNER]) {
    await scenario(`묶음 SX 예약함 1280px ${who.role === 'owner' ? '총괄' : '센터 관리자'}: 기록이 실패하면 파일을 주지 않는다`, async () => {
      const page = await newPage(1280);
      const t = bundleTables({ logFail: 'XX000' });
      const log = await mock(page, ref, { admin: who, tables: t });
      const downloads = await catchDownloads(page);
      dialogs(page);
      await page.goto(`${base}/admin/inquiries/`);
      const btn = page.getByRole('button', { name: EXPORT_BTN });
      await btn.waitFor();
      await page.locator('.adm-chips button', { hasText: '불참' }).waitFor();
      await btn.click();
      await page.locator('[data-admin-toast]', { hasText: FAILED }).waitFor();
      assert.equal(rpcs(log, 'admin_export_log').length, 1);
      assert.deepEqual(await downloads(), [], '기록 없이 파일을 줬습니다');
      assert.equal(t.audit_logs.length, 0);
      if (who.role === 'manager') await shot(page, 'inbox-log-failed-1280');
    });
  }

  await scenario('묶음 SX 예약함 360px 묶음 없는 DB: 센터 관리자는 단추 · 불참 없음(지금처럼), 총괄은 기록 요청 없이 지금처럼 내려받는다', async () => {
    const page = await newPage(360);
    const log = await mock(page, ref, { admin: MANAGER, tables: auditTables() });
    await page.goto(`${base}/admin/inquiries/`);
    await page.locator('.adm-card').first().waitFor();
    await page.waitForFunction(() => true);
    // 확인 요청의 답(404)이 온 뒤에도 그대로
    await page.waitForResponse((r) => r.url().includes('/rpc/admin_export_check')).catch(() => null);
    await page.waitForTimeout(300);
    assert.equal(await page.getByRole('button', { name: EXPORT_BTN }).count(), 0);
    assert.deepEqual(await chipTexts(page), ['전체', '새 예약', '연락함', '예약확정', '완료 · 참석', '취소']);
    await shot(page, 'before-inbox-manager-360');
    await page.locator('.adm-card--button').first().click();
    const dialog = page.locator('dialog[open]');
    await dialog.waitFor();
    assert.equal(await dialog.getByRole('button', { name: '불참', exact: true }).count(), 0);
    assert.equal(rpcs(log, 'admin_export_log').length, 0);

    const owner = await newPage(360);
    const t = auditTables();
    const ownerLog = await mock(owner, ref, { admin: OWNER, tables: t });
    const downloads = await catchDownloads(owner);
    const seen = dialogs(owner);
    await owner.goto(`${base}/admin/inquiries/`);
    await owner.locator('.adm-card').first().waitFor();
    await owner.getByRole('button', { name: EXPORT_BTN }).click();
    await owner.locator('[data-admin-toast]', { hasText: '건을 내려받았습니다.' }).waitFor();
    assert.ok(!seen[0].includes('활동 로그'), seen[0]);
    assert.equal((await downloads()).length, 1);
    assert.equal(rpcs(ownerLog, 'admin_export_log').length, 0, '함수 없는 DB 에 기록 요청');
  });

  await scenario('묶음 SX 예약함 360px 센터 관리자: 확인 답이 11초 넘게 늦으면 잠근 채(단추 · 불참 없음), 늦게 온 허락은 버린다', async () => {
    const page = await newPage(360);
    await page.clock.install();
    const log = await mock(page, ref, { admin: MANAGER, tables: bundleTables() });
    let hold = null;
    let asked = 0;
    const held = new Promise((resolve) => (hold = resolve));
    // 나중에 건 가로채기가 먼저 — 확인 요청만 붙잡는다
    await page.route(api('rest'), async (route) => {
      if (!route.request().url().includes('/rpc/admin_export_check')) return route.fallback();
      asked += 1;
      await held;
      return route.fallback();
    });
    await page.goto(`${base}/admin/inquiries/`);
    await page.locator('.adm-card').first().waitFor();
    assert.equal(asked, 1, '확인 요청을 붙잡지 못했습니다');
    await page.clock.runFor(11_000);
    hold();
    // 붙잡았던 확인 요청이 가짜 서버(허락 true)까지 간 뒤
    for (let i = 0; i < 50 && !rpcs(log, 'admin_export_check').length; i += 1) await new Promise((r) => setTimeout(r, 100));
    assert.equal(rpcs(log, 'admin_export_check').length, 1);
    // 답이 화면에 닿을 시간(실제 시간 — 늦게 온 허락을 버리지 않는 코드면 이 사이에 단추가 생긴다)
    await page.clock.runFor(500);
    await page.waitForTimeout(800);
    assert.equal(await page.getByRole('button', { name: EXPORT_BTN }).count(), 0, '늦은 허락으로 단추가 생겼습니다');
    assert.deepEqual(await chipTexts(page), ['전체', '새 예약', '연락함', '예약확정', '완료 · 참석', '취소']);
  });

  // ── 합격 실적: 총괄 내려받기 기록 ──
  await scenario('묶음 SX 합격 실적 1280px 총괄: 기록 한 줄(보이는 센터 · 구분 · 공개 여부 · 건수) 뒤에 파일, 기록이 실패하면 파일 없음', async () => {
    const page = await newPage(1280);
    const t = bundleTables();
    const log = await mock(page, ref, { admin: OWNER, tables: t });
    const downloads = await catchDownloads(page);
    const seen = dialogs(page);
    await page.goto(`${base}/admin/results/`);
    const btn = page.locator('[data-results-csv]');
    await btn.waitFor();
    await page.locator('[data-filter-center]').selectOption('songdo');
    const shown = Number((await page.locator('[data-results-count]').textContent()).match(/^(\d+)건/)[1]);
    await btn.click();
    await page.locator('[data-admin-toast]', { hasText: `${shown}건을 내려받았습니다.` }).waitFor();
    assert.ok(seen[0].endsWith(NOTICE), seen[0]);
    const [call] = rpcs(log, 'admin_export_log');
    assert.deepEqual(call.body, { p_kind: 'results', p_center: 'songdo', p_count: shown, p_filters: { center: 'songdo' } });
    assert.equal(t.audit_logs[0].action, 'result.export');
    assert.equal((await downloads()).length, 1);
    await shot(page, 'results-owner-log-1280');

    t.seats_bundle.logFail = 'XX000';
    await btn.click();
    await page.locator('[data-admin-toast]', { hasText: FAILED }).waitFor();
    assert.equal((await downloads()).length, 1, '기록 없이 두 번째 파일');
  });
}
