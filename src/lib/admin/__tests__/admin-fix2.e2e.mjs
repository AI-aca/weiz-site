/**
 * 관리자 점검 고침 2차(Item 166 — 보고서 admin-walk-1219 R6qat57P7ygfkGA) 가짜 응답 시험. 실제 DB 에 닿지 않는다.
 * admin-mock.e2e.mjs 가 같은 미리보기 서버 · 브라우저로 이어서 부른다(CI 의 admin-mock 단계). 일부만: ONLY=점검 고침 2차.
 * 예약함: B-1 한꺼번에 참석 · 불참(+ 되돌리기) · B-6 설명회 참석 이름 · A-1 같은 연락처 · A-4 직접 넣은 예약 예약확정 · A-2/B-4 설명회 줄 · 자리 ·
 *   A-5 휴대폰 거르기 접기 · A-6 저장 못 한 메모 되살리기 · X-1 날짜 꼴. 캡처: reports/admin-mock/fix2-*.png
 */
import assert from 'node:assert/strict';
import path from 'node:path';
import { MANAGER, OWNER, ROOT, CENTERS, checkScreen, mock } from './mock.mjs';
import { tables as auditTables } from '../../../../scripts/admin-audit/screens.mjs';
import { EV as EVA, NP as NPA } from './event.e2e.mjs';
import { FAKE_HOURS_MON_CLOSED, FAKE_RESULT_ENTRIES } from '../../../../verify/fake-data.mjs';

const OUT = path.join(ROOT, 'reports', 'admin-mock');
const shot = (page, name) => page.screenshot({ path: path.join(OUT, `fix2-${name}.png`), fullPage: true });
const EV = { title: '[가짜] 겨울 설명회', event_at: '2099-01-10T05:00:00Z' };

/** 묶음 SX(불참) · IE(직접 넣기)가 있는 DB + 설명회 ev-1 신청자 */
export function fixTables() {
  const t = auditTables();
  t.seats_bundle = {};
  t.inquiry_edit_bundle = {};
  t.audit_logs = [];
  for (const e of t.events) Object.assign(e, { closed_reason: null, over_capacity_ok: false });
  for (const r of t.inquiries) Object.assign(r, { privacy_method: 'form', entered_by: null, entered_by_name: null });
  const base = t.inquiries.find((r) => r.id === 'inq-3');
  t.inquiries.push(
    { ...base, id: 'inq-e1', student_name: '가짜참가일', parent_phone: '01020202020', status: 'new', created_at: '2026-11-20T01:00:00Z', events: { ...EV } },
    { ...base, id: 'inq-e2', student_name: '가짜참가이', parent_phone: '01030303030', status: 'booked', created_at: '2026-11-19T01:00:00Z', events: { ...EV } },
    { ...base, id: 'inq-e3', student_name: '가짜취소생', parent_phone: '01040404040', status: 'canceled', created_at: '2026-11-18T01:00:00Z', events: { ...EV } },
    // 진단 테스트 완료(이름은 "완료" 그대로)
    { ...t.inquiries.find((r) => r.id === 'inq-4'), id: 'inq-td', student_name: '가짜진단끝', parent_phone: '01050505050', status: 'done', created_at: '2026-11-17T01:00:00Z' },
  );
  t.centers = CENTERS.map((c) => ({ ...c, hours: '월–토 운영 (일 휴무)' }));
  return t;
}

/** 신청 수(취소 · 불참 제외) HEAD: 지금 표로 센다(상태를 바꾸면 따라 바뀐다) */
export const seatCounts = (t) => ({
  inquiries: (search) => {
    const m = /event_id=eq\.([^&]+)/.exec(search);
    if (!m) return t.inquiries.filter((r) => r.status === 'new').length;
    return t.inquiries.filter((r) => r.event_id === m[1] && !['canceled', 'no_show'].includes(r.status)).length;
  },
});

function dialogs(page) {
  const seen = [];
  page.removeAllListeners('dialog');
  page.on('dialog', (d) => {
    seen.push(d.message());
    void d.accept();
  });
  return seen;
}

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

/** 가짜 응답은 .select() 없는 고치기(상세 창 상태 단추)를 표에 남기지 않는다 — 상태만 표에 옮겨 신청 수(HEAD)가 따라오게 */
const keepStatus = ({ table, method, body, row }) => {
  if (table === 'inquiries' && method === 'PATCH' && row && typeof body?.status === 'string') row.status = body.status;
  return null;
};
/** 오늘(서울)부터 이틀 넘게 지난 토요일 */
function nextSaturday() {
  const d = new Date(Date.now() + 9 * 3_600_000);
  d.setUTCDate(d.getUTCDate() + 2);
  while (d.getUTCDay() !== 6) d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}
const statusOf = (t, id) => t.inquiries.find((r) => r.id === id)?.status;
const card = (page, name) => page.locator('.adm-list .adm-card', { hasText: name }).first();
/** 묶음 확인(admin_export_check) 응답 주소 — 이 답이 와야 불참 상태가 생긴다 */
const EXPORT_CHECK = '**/rest/v1/rpc/admin_export_check**';
/** B-1 의 묶음 확인 늦춤: 불참 상태가 창보다 늦게 오는 차례를 만드는 값(장면 시간만 늘린다 — 줄여도 된다. PR #280 채점 R3) */
const EXPORT_CHECK_DELAY_MS = 1500;
/** 묶음 확인 답을 시험이 풀 때까지 잡아 둔다(돌려받은 함수로 풂) — 창을 연 뒤에 답이 오는 차례를 시간 없이 만든다 */
async function holdExportCheck(page) {
  let release;
  const gate = new Promise((r) => {
    release = r;
  });
  await page.route(EXPORT_CHECK, async (route) => {
    await gate;
    await route.fallback();
  });
  return release;
}

export async function adminFix2InboxScenarios({ scenario, newPage, ref, base }) {
  for (const width of [360, 1280]) {
    await scenario(`점검 고침 2차 B-1 ${width}px 센터 관리자: 설명회를 고르면 [참석 · 불참 한꺼번에 표시] — 고르기 · 한 줄 확인 · 표시 · [되돌리기] · 불참`, async () => {
      const page = await newPage(width);
      const t = fixTables();
      await mock(page, ref, { admin: MANAGER, tables: t, counts: seatCounts(t) });
      dialogs(page);
      // 묶음 확인(admin_export_check)이 늦게 오는 차례를 늘 만든다 — 불참 상태는 그 답이 온 뒤에야 생긴다(PR #278 채점 권고 R3)
      await page.route(EXPORT_CHECK, async (route) => {
        await new Promise((r) => setTimeout(r, EXPORT_CHECK_DELAY_MS));
        await route.fallback();
      });
      await page.goto(`${base}/admin/inquiries/?event=ev-1`);
      const tools = page.locator('[data-bulk-tools]:not([hidden])');
      await tools.waitFor();
      await page.locator('[data-event-seat]', { hasText: '정원 30명 중' }).waitFor();
      assert.match(await page.locator('[data-event-seat]').textContent(), /^고른 설명회: 정원 30명 중 3명 · 받는 중$/);
      await card(page, '가짜참가일').waitFor();
      await shot(page, `bulk-list-${width}`);
      // 칩을 기다리지 않고 바로 연다 — 답이 창보다 늦어도 창이 [불참] 단추를 다시 그린다(PR #280 채점 R2)
      await page.locator('[data-bulk-open]').click();
      const dlg = page.locator('dialog[open][data-bulk-dialog]');
      await dlg.locator('[data-bulk-row]').first().waitFor();
      // 취소한 신청은 고르기에 없다 · 이름순
      const names = await dlg.locator('.adm-bulk__rows li').allTextContents();
      assert.ok(!names.some((n) => n.includes('가짜취소생')), names.join('|'));
      assert.ok(names.some((n) => n.includes('가짜셋') && n.includes('참석')), '완료(done)는 참석으로 보임');
      await dlg.locator('[data-bulk-row="inq-e1"]').check();
      await dlg.locator('[data-bulk-row="inq-e2"]').check();
      await dlg.locator('[data-bulk-to="done"]').click();
      assert.equal(await dlg.locator('[data-bulk-confirm-text]').textContent(), '2명을 "참석"으로 표시합니다. 맞으면 [표시하기]를 누르세요.');
      // 확인 전에는 아무것도 바뀌지 않는다
      assert.equal(statusOf(t, 'inq-e1'), 'new');
      await checkScreen(page, `한꺼번에 표시 확인 ${width}`, width);
      await shot(page, `bulk-confirm-${width}`);
      await dlg.locator('[data-bulk-go]').click();
      await dlg.locator('[data-bulk-result-text]', { hasText: '표시했습니다' }).waitFor();
      assert.equal(await dlg.locator('[data-bulk-result-text]').textContent(), '2명을 "참석"으로 표시했습니다.');
      assert.equal(statusOf(t, 'inq-e1'), 'done');
      assert.equal(statusOf(t, 'inq-e2'), 'done');
      await shot(page, `bulk-done-${width}`);
      // 되돌리기 앞 확인 글(채점 #272 W8 — 다른 사람이 바꾼 줄은 가를 수 없어 알림만)
      assert.equal(await dlg.locator('[data-bulk-undo-note]').textContent(), '표시 전 상태로 돌아갑니다. 그 사이 다른 사람이 바꾼 것도 함께 돌아갈 수 있습니다.');
      // 되돌리기: 바꾸기 전 상태(새 예약 · 예약확정)로
      await dlg.locator('[data-bulk-undo]').click();
      await dlg.locator('[data-bulk-result-text]', { hasText: '되돌렸습니다' }).waitFor();
      assert.equal(statusOf(t, 'inq-e1'), 'new');
      assert.equal(statusOf(t, 'inq-e2'), 'booked');
      // 불참(묶음 SX 가 있는 DB)
      await dlg.locator('[data-bulk-row="inq-e2"]').check();
      await dlg.locator('[data-bulk-to="no_show"]').click();
      await dlg.locator('[data-bulk-go]').click();
      await dlg.locator('[data-bulk-result-text]', { hasText: '"불참"으로 표시했습니다' }).waitFor();
      assert.equal(statusOf(t, 'inq-e2'), 'no_show');
      // 닫으면 목록을 다시 읽어 카드 상태가 바뀐다
      await dlg.locator('[data-bulk-close]').click();
      await card(page, '가짜참가이').locator('[data-status-badge="no_show"]').waitFor();
    });
  }

  // 채점 #280 R2: 창(예약 상세 · 한꺼번에 표시)을 연 뒤에 묶음 확인 답이 와도 [불참]이 생긴다 — 답을 시험이 잡아 두었다 푼다(시간 아님)
  for (const width of [360, 1280]) {
    await scenario(`다듬기 14 R2 ${width}px 센터 관리자: 창을 연 뒤에 불참 상태가 와도 상세 상태 단추 · 한꺼번에 표시 [불참]이 생긴다`, async () => {
      // 예약 상세
      const page = await newPage(width);
      const t = fixTables();
      await mock(page, ref, { admin: MANAGER, tables: t, counts: seatCounts(t), reject: keepStatus });
      dialogs(page);
      const release = await holdExportCheck(page);
      await page.goto(`${base}/admin/inquiries/?event=ev-1`);
      await card(page, '가짜참가이').waitFor();
      assert.equal(await page.locator('[data-list-filter] .adm-chip', { hasText: '불참' }).count(), 0, '답 전에는 불참 칩이 없다');
      await card(page, '가짜참가이').click();
      const detail = page.locator('dialog[open]');
      await detail.locator('[data-detail-status]').waitFor();
      assert.equal(await detail.getByRole('button', { name: '불참', exact: true }).count(), 0, '답 전에는 상세에 [불참]이 없다');
      // 채점 #281 R1: 늦게 생긴 [불참]을 화면 읽기에 알리는 줄 — 처음부터 빈 role=status 줄(눈에는 숨김), 초점은 옮기지 않는다
      const lateLine = detail.locator('[data-status-late]');
      assert.equal(await lateLine.getAttribute('role'), 'status');
      assert.equal(await lateLine.textContent(), '');
      await detail.getByRole('button', { name: '닫기' }).focus();
      release();
      await detail.getByRole('button', { name: '불참', exact: true }).waitFor();
      assert.equal(await lateLine.textContent(), '"불참" 상태로도 바꿀 수 있습니다.');
      assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('aria-label')), '닫기', '알림이 초점을 옮기지 않는다');
      assert.equal(await lateLine.evaluate((el) => getComputedStyle(el).position), 'absolute', '눈에는 숨긴 줄(자리 · 모양 그대로)');
      await detail.getByRole('button', { name: '불참', exact: true }).click();
      await page.waitForFunction(() => document.querySelector('dialog[open] [data-detail-status]')?.textContent?.includes('불참'));
      assert.equal(statusOf(t, 'inq-e2'), 'no_show');
      await shot(page, `late-status-detail-${width}`);

      // 한꺼번에 표시
      const p2 = await newPage(width);
      const t2 = fixTables();
      await mock(p2, ref, { admin: MANAGER, tables: t2, counts: seatCounts(t2) });
      dialogs(p2);
      const release2 = await holdExportCheck(p2);
      await p2.goto(`${base}/admin/inquiries/?event=ev-1`);
      await p2.locator('[data-bulk-tools]:not([hidden])').waitFor();
      await p2.locator('[data-bulk-open]').click();
      const dlg = p2.locator('dialog[open][data-bulk-dialog]');
      await dlg.locator('[data-bulk-row]').first().waitFor();
      assert.equal(await dlg.locator('[data-bulk-to="no_show"]').count(), 0, '답 전에는 [불참]이 없다');
      assert.equal(await dlg.locator('[data-bulk-no-show-missing]').count(), 1);
      await dlg.locator('[data-bulk-row="inq-e2"]').check();
      const bulkLate = dlg.locator('[data-bulk-no-show-late]');
      assert.equal(await bulkLate.getAttribute('role'), 'status');
      assert.equal(await bulkLate.textContent(), '');
      release2();
      await dlg.locator('[data-bulk-to="no_show"]').waitFor();
      assert.equal(await bulkLate.textContent(), '불참으로도 표시할 수 있습니다.');
      assert.equal(await p2.evaluate(() => document.activeElement?.getAttribute('data-bulk-row')), 'inq-e2', '알림이 초점을 옮기지 않는다');
      assert.equal(await bulkLate.evaluate((el) => getComputedStyle(el).position), 'absolute', '눈에는 숨긴 줄(자리 · 모양 그대로)');
      await dlg.locator('[data-bulk-to="no_show"]').click();
      assert.equal(await dlg.locator('[data-bulk-no-show-missing]').count(), 0, '불참이 생기면 "불참 없음" 안내는 빠진다');
      assert.deepEqual(await dlg.locator('.adm-form__actions button').allTextContents(), ['참석으로 표시', '불참으로 표시', '닫기']);
      await dlg.locator('[data-bulk-go]').click();
      await dlg.locator('[data-bulk-result-text]', { hasText: '"불참"으로 표시했습니다' }).waitFor();
      assert.equal(statusOf(t2, 'inq-e2'), 'no_show');
      await shot(p2, `late-status-bulk-${width}`);
    });
  }

  // 관리자 점검 1220 나-1: 창을 열어 둔 사이 지워진 예약의 상태를 누르면 "바꿨습니다"가 아니라 숨기기 · 지우기와 같은 "이미 지워진 예약" 글
  for (const width of [360, 1280]) {
    await scenario(`점검1220 나-1 ${width}px 센터 관리자: 그 사이 지워진 예약의 상태를 누르면 "이미 지워진 예약입니다" · 목록을 다시 읽음`, async () => {
      const page = await newPage(width);
      const t = fixTables();
      await mock(page, ref, { admin: MANAGER, tables: t, counts: seatCounts(t), reject: keepStatus });
      dialogs(page);
      await page.goto(`${base}/admin/inquiries/`);
      await card(page, '가짜참가이').click();
      const detail = page.locator('dialog[open]');
      await detail.locator('[data-detail-status]').waitFor();
      // 그 사이 총괄이 [완전히 지우기]로 지움
      t.inquiries = t.inquiries.filter((r) => r.id !== 'inq-e2');
      await detail.getByRole('button', { name: '연락함', exact: true }).click();
      const err = detail.locator('[data-status-error]');
      await err.waitFor();
      assert.equal(await err.textContent(), '이미 지워진 예약입니다. 목록을 새로 불러왔습니다.');
      assert.equal(await detail.locator('[data-status-done]').isHidden(), true, '"바꿨습니다"가 나오지 않는다');
      await page.locator('.adm-list .adm-card', { hasText: '가짜참가이' }).waitFor({ state: 'detached' });
      await shot(page, `status-gone-${width}`);
    });
  }

  // 채점 #269 막는 문제 B1: 일부 실패 · 되돌리기 일부 실패에도 누가 어떻게 남았는지 이름으로 보이고, 끝까지 다시 시도할 수 있다
  for (const width of [360, 1280]) {
    await scenario(`점검 고침 2차 B1 ${width}px 센터 관리자: 한꺼번에 표시 일부 실패 — 실패한 사람 이름 · [실패한 n명 다시 시도], 되돌리기 일부 실패 — 남은 사람 · 표시 전 상태 · [남은 n명 다시 되돌리기], 창을 닫았다 열어도 이어서`, async () => {
      const page = await newPage(width);
      const t = fixTables();
      const fail = new Set(['inq-e2:done']);
      await mock(page, ref, {
        admin: MANAGER,
        tables: t,
        counts: seatCounts(t),
        reject: ({ table, method, body, row }) => (table === 'inquiries' && method === 'PATCH' && row && fail.has(`${row.id}:${body?.status}`) ? 'Failed to fetch' : null),
      });
      dialogs(page);
      await page.goto(`${base}/admin/inquiries/?event=ev-1`);
      await page.locator('[data-bulk-tools]:not([hidden])').waitFor();
      const open = async () => {
        await page.locator('[data-bulk-open]').click();
        const d = page.locator('dialog[open][data-bulk-dialog]');
        await d.locator('[data-bulk-row]').first().waitFor();
        return d;
      };
      let dlg = await open();
      await dlg.locator('[data-bulk-row="inq-e1"]').check();
      await dlg.locator('[data-bulk-row="inq-e2"]').check();
      await dlg.locator('[data-bulk-to="done"]').click();
      await dlg.locator('[data-bulk-go]').click();
      const text = dlg.locator('[data-bulk-result-text]');
      await text.filter({ hasText: '표시하지 못했습니다' }).waitFor();
      assert.equal(
        await text.textContent(),
        '1명은 "참석"으로 표시했고, 1명은 표시하지 못했습니다(연결이 끊겼거나, 권한이 없거나, 그 사이 지워졌을 수 있습니다). 아래 사람은 표시 전 상태 그대로입니다.',
      );
      // 실패한 사람: 학생 이름 · 가린 연락처 · 지금 상태
      assert.deepEqual(await dlg.locator('[data-bulk-failed] [data-bulk-person]').allTextContents(), ['가짜참가이 · 010-****-3030 — 지금 "예약확정"']);
      assert.equal(statusOf(t, 'inq-e1'), 'done');
      assert.equal(statusOf(t, 'inq-e2'), 'booked');
      await checkScreen(page, `한꺼번에 표시 일부 실패 ${width}`, width);
      await shot(page, `bulk-partial-${width}`);
      // 다시 시도: 이번에는 됨 → 실패 목록이 사라지고 되돌리기 대상은 둘(표시 전 새 예약 · 예약확정)
      fail.clear();
      await dlg.getByRole('button', { name: '실패한 1명 다시 시도' }).click();
      await text.filter({ hasText: '1명을 "참석"으로 표시했습니다.' }).waitFor();
      assert.equal(await dlg.locator('[data-bulk-failed]').count(), 0);
      assert.equal(statusOf(t, 'inq-e2'), 'done');
      assert.equal(await dlg.locator('[data-bulk-before]').getAttribute('data-bulk-before'), '2');
      // 되돌리기 일부 실패(가짜참가일을 새 예약으로 돌리는 고치기가 끊김)
      fail.add('inq-e1:new');
      await dlg.locator('[data-bulk-undo]').click();
      await text.filter({ hasText: '되돌리지 못했습니다' }).waitFor();
      assert.equal(
        await text.textContent(),
        '1명은 되돌렸고, 1명은 되돌리지 못했습니다(연결이 끊겼거나, 권한이 없거나, 그 사이 지워졌을 수 있습니다). 아래 1명은 아직 표시한 상태 그대로입니다.',
      );
      assert.deepEqual(await dlg.locator('[data-bulk-undo-left] [data-bulk-person]').allTextContents(), ['가짜참가일 · 010-****-2020 — 표시 전 "새 예약"']);
      assert.equal(await dlg.locator('[data-bulk-undo]').textContent(), '남은 1명 다시 되돌리기');
      assert.equal(statusOf(t, 'inq-e2'), 'booked');
      assert.equal(statusOf(t, 'inq-e1'), 'done');
      await checkScreen(page, `되돌리기 일부 실패 ${width}`, width);
      await shot(page, `bulk-undo-partial-${width}`);
      // 이 탭에 남긴 기록은 id · 표시 전 상태만(이름 · 연락처 없음)
      const kept = await page.evaluate(() => Object.entries(sessionStorage).filter(([k]) => k.startsWith('weiz.admin.bulk.')));
      assert.equal(kept.length, 1);
      assert.ok(kept[0][0].includes(`${MANAGER.id}.ev-1`), kept[0][0]);
      assert.ok(!/가짜|0102/.test(kept[0][1]), kept[0][1]);
      // 창을 닫았다 열어도 남은 사람 · 단추가 그대로
      await dlg.locator('[data-bulk-close]').click();
      dlg = await open();
      await dlg.locator('[data-bulk-undo-left]').waitFor();
      assert.match(await text.textContent(), /^방금 한 묶음 표시입니다/);
      assert.deepEqual(await dlg.locator('[data-bulk-undo-left] [data-bulk-person]').allTextContents(), ['가짜참가일 · 010-****-2020 — 표시 전 "새 예약"']);
      await shot(page, `bulk-reopen-${width}`);
      fail.clear();
      await dlg.getByRole('button', { name: '남은 1명 다시 되돌리기' }).click();
      await text.filter({ hasText: '1명을 표시하기 전 상태로 되돌렸습니다.' }).waitFor();
      assert.equal(statusOf(t, 'inq-e1'), 'new');
      assert.equal(await dlg.locator('[data-bulk-undo]').count(), 0);
      assert.equal(await page.evaluate(() => Object.keys(sessionStorage).filter((k) => k.startsWith('weiz.admin.bulk.')).length), 0);
    });
  }

  // 채점 #269 W1: 되돌리지 못한 사람이 남은 채 새로 표시하면 먼저 알리고 고르게 한다 — 그대로 표시해도 기록은 잃지 않는다
  for (const width of [360, 1280]) {
    await scenario(`점검 고침 2차 W1 ${width}px 센터 관리자: 되돌리지 못한 사람이 남은 채 새 표시 — "앞 표시에서 되돌리지 못한 1명" 알림 · 이름, [그대로 새로 표시하기] 뒤에도 남은 사람 · 함께 되돌리기, [먼저 되돌리기]`, async () => {
      const page = await newPage(width);
      const t = fixTables();
      const fail = new Set(['inq-e1:new']);
      await mock(page, ref, {
        admin: MANAGER,
        tables: t,
        counts: seatCounts(t),
        reject: ({ table, method, body, row }) => (table === 'inquiries' && method === 'PATCH' && row && fail.has(`${row.id}:${body?.status}`) ? 'Failed to fetch' : null),
      });
      dialogs(page);
      await page.goto(`${base}/admin/inquiries/?event=ev-1`);
      await page.locator('[data-bulk-tools]:not([hidden])').waitFor();
      await page.locator('[data-bulk-open]').click();
      const dlg = page.locator('dialog[open][data-bulk-dialog]');
      await dlg.locator('[data-bulk-row]').first().waitFor();
      const text = dlg.locator('[data-bulk-result-text]');
      // 참석 표시 → 되돌리기에서 가짜참가일만 실패(참석으로 남음)
      await dlg.locator('[data-bulk-row="inq-e1"]').check();
      await dlg.locator('[data-bulk-row="inq-e2"]').check();
      await dlg.locator('[data-bulk-to="done"]').click();
      await dlg.locator('[data-bulk-go]').click();
      await text.filter({ hasText: '2명을 "참석"으로 표시했습니다.' }).waitFor();
      await dlg.locator('[data-bulk-undo]').click();
      await text.filter({ hasText: '되돌리지 못했습니다' }).waitFor();
      assert.equal(statusOf(t, 'inq-e1'), 'done');
      assert.equal(statusOf(t, 'inq-e2'), 'booked');
      // 새로 불참 표시(가짜참가이)를 고르면 확인 창에 앞 기록 알림 · 이름 · 고르는 단추
      await dlg.locator('[data-bulk-row="inq-e2"]').check();
      await dlg.locator('[data-bulk-to="no_show"]').click();
      const warn = dlg.locator('[data-bulk-carry-warn]');
      await warn.waitFor();
      assert.equal(await warn.getAttribute('data-bulk-carry-warn'), '1');
      assert.match(await warn.textContent(), /^앞 표시에서 되돌리지 못한 1명이 있습니다\./);
      assert.deepEqual(await warn.locator('[data-bulk-person]').allTextContents(), ['가짜참가일 · 010-****-2020 — 표시 전 "새 예약" (앞 표시 "참석")']);
      assert.equal(await dlg.locator('[data-bulk-go]').textContent(), '그대로 새로 표시하기');
      assert.equal(await dlg.locator('[data-bulk-carry-first]').textContent(), '앞 표시 1명 먼저 되돌리기');
      // 알림만으로는 아무것도 바뀌지 않는다
      assert.equal(statusOf(t, 'inq-e2'), 'booked');
      await checkScreen(page, `앞 표시 남음 알림 ${width}`, width);
      await shot(page, `bulk-carry-warn-${width}`);
      // 그대로 새로 표시 → 새 기록에 앞 표시 남은 사람이 함께 남는다
      await dlg.locator('[data-bulk-go]').click();
      await text.filter({ hasText: '"불참"으로 표시했습니다' }).waitFor();
      assert.equal(statusOf(t, 'inq-e2'), 'no_show');
      assert.deepEqual(await dlg.locator('[data-bulk-carry] [data-bulk-person]').allTextContents(), ['가짜참가일 · 010-****-2020 — 표시 전 "새 예약" (앞 표시 "참석")']);
      assert.equal(await dlg.locator('[data-bulk-undo]').textContent(), '되돌리기(앞 표시 남은 사람 포함 2명)');
      await checkScreen(page, `앞 표시 이어 옴 ${width}`, width);
      await shot(page, `bulk-carry-kept-${width}`);
      // 함께 되돌리기: 가짜참가이 → 예약확정, 가짜참가일 → 새 예약(처음 표시 전 상태)
      fail.clear();
      await dlg.locator('[data-bulk-undo]').click();
      await text.filter({ hasText: '2명을 표시하기 전 상태로 되돌렸습니다.' }).waitFor();
      assert.equal(statusOf(t, 'inq-e2'), 'booked');
      assert.equal(statusOf(t, 'inq-e1'), 'new');
      assert.equal(await page.evaluate(() => Object.keys(sessionStorage).filter((k) => k.startsWith('weiz.admin.bulk.')).length), 0);
      // [먼저 되돌리기] 길: 다시 남은 사람을 만든 뒤 새 표시 확인에서 먼저 되돌린다
      fail.add('inq-e1:new');
      await dlg.locator('[data-bulk-row="inq-e1"]').check();
      await dlg.locator('[data-bulk-to="done"]').click();
      await dlg.locator('[data-bulk-go]').click();
      await text.filter({ hasText: '1명을 "참석"으로 표시했습니다.' }).waitFor();
      await dlg.locator('[data-bulk-undo]').click();
      await text.filter({ hasText: '되돌리지 못했습니다' }).waitFor();
      fail.clear();
      await dlg.locator('[data-bulk-row="inq-e2"]').check();
      await dlg.locator('[data-bulk-to="no_show"]').click();
      await dlg.locator('[data-bulk-carry-first]').click();
      await text.filter({ hasText: '1명을 표시하기 전 상태로 되돌렸습니다.' }).waitFor();
      assert.equal(statusOf(t, 'inq-e1'), 'new');
      assert.equal(statusOf(t, 'inq-e2'), 'booked', '먼저 되돌리기는 새 표시를 하지 않는다');
      // 이제 알림 없이 바로 확인
      await dlg.locator('[data-bulk-row="inq-e2"]').check();
      await dlg.locator('[data-bulk-to="no_show"]').click();
      assert.equal(await dlg.locator('[data-bulk-carry-warn]').count(), 0);
      assert.equal(await dlg.locator('[data-bulk-go]').textContent(), '표시하기');
    });
  }

  // 한 줄씩 요청(30명 = 30번) — 느린 연결: 진행 n / 전체, 도중 [닫기] · [×] · Esc 막음, 화면을 떠나면 다시 열 때 "도중에 멈춤"과 바꾼 사람
  for (const width of [360, 1280]) {
    await scenario(`점검 고침 2차 느린 연결 ${width}px 센터 관리자: 한꺼번에 표시 도중 진행 n / 3명 · 닫기 막음 · 떠나면 다시 열 때 그때까지 바꾼 사람`, async () => {
      const page = await newPage(width);
      const t = fixTables();
      t.inquiries.find((r) => r.id === 'inq-e3').status = 'booked';
      await mock(page, ref, { admin: MANAGER, tables: t, counts: seatCounts(t) });
      dialogs(page);
      // 가짜 응답 뒤에 끼워 고치기(PATCH)를 하나씩 붙잡는다 — 풀어 줄 때까지 응답이 오지 않음
      const held = [];
      let hold = true;
      await page.route('**/rest/v1/inquiries**', (route) => {
        if (route.request().method() !== 'PATCH' || !hold) return route.fallback();
        held.push(route);
      });
      const release = async (n) => {
        for (let i = 0; i < 100 && held.length < n; i += 1) await page.waitForTimeout(50);
        assert.ok(held.length >= n, `붙잡은 요청 ${held.length}`);
        await held.shift().fallback();
      };
      await page.goto(`${base}/admin/inquiries/?event=ev-1`);
      await page.locator('[data-bulk-tools]:not([hidden])').waitFor();
      await page.locator('[data-bulk-open]').click();
      let dlg = page.locator('dialog[open][data-bulk-dialog]');
      await dlg.locator('[data-bulk-row]').first().waitFor();
      for (const id of ['inq-e1', 'inq-e2', 'inq-e3']) await dlg.locator(`[data-bulk-row="${id}"]`).check();
      await dlg.locator('[data-bulk-to="done"]').click();
      await dlg.locator('[data-bulk-go]').click();
      const progress = dlg.locator('[data-bulk-progress]');
      await progress.filter({ hasText: '0 / 3명' }).waitFor();
      await release(1);
      await progress.filter({ hasText: '1 / 3명' }).waitFor();
      assert.equal(await progress.textContent(), '표시하는 중… 1 / 3명 — 끝날 때까지 창을 닫을 수 없습니다.');
      // 도중: [닫기] · [×] 잠금, Esc 로 닫히지 않음, 떠나려 하면 묻는다(beforeunload 막음)
      assert.equal(await dlg.locator('[data-bulk-close]').isDisabled(), true);
      assert.equal(await dlg.locator('[data-bulk-head-close]').isDisabled(), true);
      await page.keyboard.press('Escape');
      assert.equal(await page.locator('dialog[open][data-bulk-dialog]').count(), 1, 'Esc 로 닫힘');
      assert.equal(await page.evaluate(() => { const e = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented; }), true);
      await checkScreen(page, `한꺼번에 표시 도중 ${width}`, width);
      await shot(page, `bulk-working-${width}`);
      // 화면을 떠난다(둘째 요청은 붙잡힌 채) → 다시 열면 "도중에 멈춤" · 바꾼 1명 · [되돌리기]
      assert.equal(statusOf(t, 'inq-e1') === 'done' || statusOf(t, 'inq-e2') === 'done', true);
      const changed = ['inq-e1', 'inq-e2', 'inq-e3'].filter((id) => statusOf(t, id) === 'done');
      assert.equal(changed.length, 1);
      hold = false;
      held.length = 0;
      await page.goto(`${base}/admin/inquiries/?event=ev-1`);
      await page.locator('[data-bulk-tools]:not([hidden])').waitFor();
      await page.locator('[data-bulk-open]').click();
      dlg = page.locator('dialog[open][data-bulk-dialog]');
      const text = dlg.locator('[data-bulk-result-text]');
      await text.waitFor();
      assert.match(await text.textContent(), /^표시 · 되돌리기 도중에 화면을 떠나 멈췄습니다\./);
      assert.equal(await dlg.locator('[data-bulk-before]').getAttribute('data-bulk-before'), '1');
      await shot(page, `bulk-interrupted-${width}`);
      // 되돌리면 바꾼 사람만 표시 전으로
      await dlg.locator('[data-bulk-undo]').click();
      await text.filter({ hasText: '1명을 표시하기 전 상태로 되돌렸습니다.' }).waitFor();
      assert.equal(['inq-e1', 'inq-e2', 'inq-e3'].filter((id) => statusOf(t, id) === 'done').length, 0);
      // 한 번 알린 뒤에는 "도중에 멈춤"을 다시 말하지 않는다
      assert.equal(await page.evaluate(() => Object.keys(sessionStorage).filter((k) => k.startsWith('weiz.admin.bulk.')).length), 0);
    });
  }

  // 채점 #272 X1: 떠나는 순간 보내던 한 줄은 서버가 이미 바꿨을 수 있다 — 다시 열 때 서버의 지금 상태로 가려, 그 사람도 [되돌리기]에 든다
  for (const width of [360, 1280]) {
    await scenario(`점검 고침 2차 X1 ${width}px 센터 관리자: 표시 도중 떠남(보내던 줄은 서버에서 바뀜, 답은 못 받음) → 다시 열면 바뀐 2명(바뀐 사람은 실패 목록에 없음) → [되돌리기]로 둘 다 표시 전 상태`, async () => {
      const page = await newPage(width);
      const t = fixTables();
      t.inquiries.find((r) => r.id === 'inq-e3').status = 'booked';
      const ids = ['inq-e1', 'inq-e2', 'inq-e3'];
      const before = Object.fromEntries(ids.map((id) => [id, statusOf(t, id)]));
      await mock(page, ref, { admin: MANAGER, tables: t, counts: seatCounts(t) });
      dialogs(page);
      // 둘째 고치기: 서버(가짜 표)는 받자마자 바꾸고, 답은 보내지 않는다(그 사이 화면을 떠남)
      let patches = 0;
      let heldId = null;
      await page.route('**/rest/v1/inquiries**', (route) => {
        if (route.request().method() !== 'PATCH' || heldId === 'done') return route.fallback();
        patches += 1;
        if (patches !== 2) return route.fallback();
        heldId = /id=eq\.([^&]+)/.exec(route.request().url())?.[1] ?? null;
        const row = t.inquiries.find((r) => r.id === heldId);
        if (row) row.status = JSON.parse(route.request().postData() ?? '{}').status;
      });
      await page.goto(`${base}/admin/inquiries/?event=ev-1`);
      await page.locator('[data-bulk-tools]:not([hidden])').waitFor();
      await page.locator('[data-bulk-open]').click();
      let dlg = page.locator('dialog[open][data-bulk-dialog]');
      await dlg.locator('[data-bulk-row]').first().waitFor();
      for (const id of ids) await dlg.locator(`[data-bulk-row="${id}"]`).check();
      await dlg.locator('[data-bulk-to="done"]').click();
      await dlg.locator('[data-bulk-go]').click();
      await dlg.locator('[data-bulk-progress]').filter({ hasText: '1 / 3명' }).waitFor();
      for (let i = 0; i < 100 && !heldId; i += 1) await page.waitForTimeout(50);
      assert.ok(heldId, '둘째 요청을 붙잡지 못함');
      const changed = ids.filter((id) => statusOf(t, id) === 'done');
      assert.equal(changed.length, 2, '서버(가짜 표)에서는 2명이 바뀜');
      const untouched = ids.find((id) => !changed.includes(id));
      // 화면을 떠났다가 다시 연다
      heldId = 'done';
      await page.goto(`${base}/admin/inquiries/?event=ev-1`);
      await page.locator('[data-bulk-tools]:not([hidden])').waitFor();
      await page.locator('[data-bulk-open]').click();
      dlg = page.locator('dialog[open][data-bulk-dialog]');
      const text = dlg.locator('[data-bulk-result-text]');
      await text.waitFor();
      assert.match(await text.textContent(), /^표시 · 되돌리기 도중에 화면을 떠나 멈췄습니다\. 서버의 지금 상태를 다시 읽어/);
      assert.equal(await dlg.locator('[data-bulk-before]').getAttribute('data-bulk-before'), '2', '보내던 줄도 바뀐 사람으로');
      // 바뀐 사람은 "표시하지 못함"에 없다. 끊긴 요청 뒤 차례가 온 셋째는(보내기 직전 기록만 남음) 서버에서 그대로라 "지금 상태 그대로"로 적혀도 맞다
      for (const id of changed) assert.equal(await dlg.locator(`[data-bulk-failed] [data-bulk-person="${id}"]`).count(), 0, `${id}: 바뀐 사람을 "표시하지 못함"으로 적음`);
      const failedIds = await dlg.locator('[data-bulk-failed] [data-bulk-person]').evaluateAll((els) => els.map((e) => e.getAttribute('data-bulk-person')));
      assert.ok(failedIds.every((id) => id === untouched), failedIds.join(','));
      await dlg.locator('[data-bulk-before] summary').click();
      const lines = await dlg.locator('[data-bulk-before] [data-bulk-person]').allTextContents();
      assert.equal(lines.length, 2);
      for (const id of changed) assert.equal(await dlg.locator(`[data-bulk-before] [data-bulk-person="${id}"]`).count(), 1, id);
      await checkScreen(page, `도중 떠남 뒤 다시 열기 ${width}`, width);
      await shot(page, `bulk-interrupted-sending-${width}`);
      // 되돌리기: 바뀐 2명 모두 표시 전 상태로, 보내지 않은 사람은 그대로
      await dlg.locator('[data-bulk-undo]').click();
      await text.filter({ hasText: '2명을 표시하기 전 상태로 되돌렸습니다.' }).waitFor();
      for (const id of ids) assert.equal(statusOf(t, id), before[id], id);
      assert.equal(statusOf(t, untouched), before[untouched]);
      assert.equal(await page.evaluate(() => Object.keys(sessionStorage).filter((k) => k.startsWith('weiz.admin.bulk.')).length), 0);
    });
  }

  // 채점 #272 W5: 되돌리기를 아직 누르지 않은 앞 표시를 새 표시가 바꿀 때 한 줄 알림
  await scenario('점검 고침 2차 W5 360px: 앞 표시(되돌리기 전)가 있는 채 새로 표시하면 확인 글에 "앞 표시 n명의 [되돌리기] 기록은 새 표시로 바뀌어…"', async () => {
    const page = await newPage(360);
    const t = fixTables();
    await mock(page, ref, { admin: MANAGER, tables: t, counts: seatCounts(t) });
    dialogs(page);
    await page.goto(`${base}/admin/inquiries/?event=ev-1`);
    await page.locator('[data-bulk-tools]:not([hidden])').waitFor();
    await page.locator('[data-bulk-open]').click();
    const dlg = page.locator('dialog[open][data-bulk-dialog]');
    await dlg.locator('[data-bulk-row="inq-e1"]').check();
    await dlg.locator('[data-bulk-to="done"]').click();
    assert.equal(await dlg.locator('[data-bulk-replace-note]').count(), 0, '앞 기록이 없으면 알림 없음');
    await dlg.locator('[data-bulk-go]').click();
    await dlg.locator('[data-bulk-result-text]', { hasText: '1명을 "참석"으로 표시했습니다.' }).waitFor();
    await dlg.locator('[data-bulk-row="inq-e2"]').check();
    await dlg.locator('[data-bulk-to="no_show"]').click();
    assert.equal(await dlg.locator('[data-bulk-replace-note]').textContent(), '앞 표시 1명의 [되돌리기] 기록은 새 표시로 바뀌어, 새로 표시한 뒤에는 앞 표시를 되돌릴 수 없습니다.');
    await shot(page, 'bulk-replace-note-360');
  });

  await scenario('점검 고침 2차 R6 360px: 한꺼번에 불참 → 참석으로 정원이 차면 창 안에 "정원이 찼습니다" 알림', async () => {
    const page = await newPage(360);
    const t = fixTables();
    Object.assign(t.events.find((e) => e.id === 'ev-1'), { capacity: 3 });
    t.inquiries.find((r) => r.id === 'inq-e2').status = 'no_show';
    await mock(page, ref, { admin: MANAGER, tables: t, counts: seatCounts(t) });
    dialogs(page);
    await page.goto(`${base}/admin/inquiries/?event=ev-1`);
    await page.locator('[data-bulk-tools]:not([hidden])').waitFor();
    await page.locator('[data-bulk-open]').click();
    const dlg = page.locator('dialog[open][data-bulk-dialog]');
    await dlg.locator('[data-bulk-row="inq-e2"]').check();
    await dlg.locator('[data-bulk-to="done"]').click();
    await dlg.locator('[data-bulk-go]').click();
    await dlg.locator('[data-bulk-seat-note]').waitFor();
    assert.match(await dlg.locator('[data-bulk-seat-note]').textContent(), /^정원이 찼습니다\(정원 3명 중 3명/);
    await shot(page, 'bulk-seat-filled-360');
  });

  await scenario('점검 고침 2차 B-6 360px 센터 관리자: 설명회 참석 예약의 완료는 "참석"(카드 · 상세 · 칩), 진단 테스트 완료는 "완료" 그대로', async () => {
    const page = await newPage(360);
    const t = fixTables();
    await mock(page, ref, { admin: MANAGER, tables: t, counts: seatCounts(t) });
    await page.goto(`${base}/admin/inquiries/`);
    await card(page, '가짜셋').waitFor();
    assert.equal(await card(page, '가짜셋').locator('[data-status-badge]').textContent(), '참석');
    assert.equal(await card(page, '가짜진단끝').locator('[data-status-badge]').textContent(), '완료');
    // 종류를 고르지 않은 상태 칩: "완료 · 참석"
    assert.ok((await page.locator('[data-list-filter].adm-chips .adm-chip').allTextContents()).includes('완료 · 참석'));
    await card(page, '가짜셋').click();
    const dlg = page.locator('dialog[open]');
    await dlg.waitFor();
    const buttons = await dlg.locator('.adm-chips .adm-chip').allTextContents();
    assert.ok(buttons.includes('참석') && !buttons.includes('완료'), buttons.join('|'));
    await shot(page, 'attend-detail-360');
    await page.keyboard.press('Escape');
    // 설명회를 고르면 칩도 "참석"
    await page.goto(`${base}/admin/inquiries/?event=ev-1`);
    await page.locator('[data-bulk-tools]:not([hidden])').waitFor();
    assert.ok((await page.locator('[data-list-filter].adm-chips .adm-chip').allTextContents()).includes('참석'));
  });

  await scenario('점검 고침 2차 B-6 · X-1 1280px 총괄 내려받기: 상태 칸 "참석" · 희망일도 "2026. 12. 05." 꼴(한 파일 한 꼴)', async () => {
    const page = await newPage(1280);
    const t = fixTables();
    const files = await catchDownloads(page);
    await mock(page, ref, { admin: OWNER, tables: t, counts: seatCounts(t) });
    dialogs(page);
    await page.goto(`${base}/admin/inquiries/`);
    await card(page, '가짜셋').waitFor();
    await page.getByRole('button', { name: '엑셀용 파일 내려받기' }).click();
    await page.waitForFunction(() => window.__downloads.length > 0);
    const [file] = await files();
    const lines = file.text.replace(/^\uFEFF/, '').split(/\r?\n/);
    const row = lines.find((l) => l.includes('가짜셋'));
    assert.match(row, /,참석,/, row);
    const test = lines.find((l) => l.includes('가짜학생'));
    assert.match(test, /2026\. 12\. 05\./, test);
    assert.doesNotMatch(test, /2026-12-05/, test);
    assert.match(lines.find((l) => l.includes('가짜진단끝')), /,완료,/);
  });

  for (const width of [360, 1280]) {
    await scenario(`점검 고침 2차 A-1 ${width}px 센터 관리자: 같은 연락처의 다른 열린 예약 — 카드 꼬리표 · 상세 한 줄 · [같은 연락처 예약 보기] · 넣기 양식 알림(막지 않음)`, async () => {
      const page = await newPage(width);
      const t = fixTables();
      // 가짜학생(010-1234-5678, 새 예약)과 같은 번호의 형제 예약(숫자만 적음) · 끝난 예약(완료 — 세지 않음)
      t.inquiries.push(
        { ...t.inquiries.find((r) => r.id === 'inq-1'), id: 'inq-sib', student_name: '가짜형제', parent_phone: '01012345678', status: 'booked', created_at: '2026-11-21T01:00:00Z' },
        { ...t.inquiries.find((r) => r.id === 'inq-1'), id: 'inq-old', student_name: '가짜지난번', parent_phone: '01012345678', status: 'done', created_at: '2026-10-01T01:00:00Z' },
      );
      const log = await mock(page, ref, { admin: MANAGER, tables: t, counts: seatCounts(t) });
      dialogs(page);
      await page.goto(`${base}/admin/inquiries/`);
      await card(page, '가짜학생').locator('.adm-badge', { hasText: '같은 연락처 1건 더' }).waitFor();
      assert.equal(await card(page, '가짜지난번').locator('.adm-badge', { hasText: '같은 연락처' }).count(), 0, '끝난 예약에 꼬리표');
      // 연락처는 요청 주소에 싣지 않는다(열린 예약을 읽어 화면에서 견줌)
      assert.ok(!log.some((l) => l.table === 'inquiries' && /1234-?5678|12345678/.test(decodeURIComponent(l.search))), '연락처가 요청에 실림');
      await shot(page, `same-contact-list-${width}`);
      await card(page, '가짜학생').click();
      const dlg = page.locator('dialog[open]');
      await dlg.locator('[data-same-contact="1"]').waitFor();
      assert.match(await dlg.locator('[data-same-contact]').textContent(), /같은 연락처의 다른 예약 1건이 열려 있습니다\. 형제 · 남매 예약일 수도 있으니 확인해 보세요\./);
      await dlg.locator('[data-same-contact]').scrollIntoViewIfNeeded();
      await shot(page, `same-contact-detail-${width}`);
      await dlg.locator('[data-same-contact-show]').click();
      await page.locator('.adm-count', { hasText: '3건' }).waitFor();
      assert.deepEqual((await page.locator('.adm-list .adm-card__title').allTextContents()).map((s) => s.split(' · ')[0]).sort(), ['가짜지난번', '가짜학생', '가짜형제']);
      // 넣기 양식: 연락처를 적으면 알림(형제일 수 있음 · 막지 않음)
      await page.locator('[data-create-open]').click();
      const form = page.locator('dialog[open][data-create-dialog]');
      await form.getByLabel('학부모 연락처').fill('010-1234-5678');
      await form.getByLabel('학부모 연락처').blur();
      await form.locator('[data-form-same-contact="2"]').waitFor();
      assert.match(await form.locator('[data-form-same-contact]').textContent(), /같은 연락처의 다른 예약 2건이 열려 있습니다\(형제 · 남매 예약일 수 있음/);
      await form.locator('[data-form-same-contact] summary').click();
      assert.match(await form.locator('.adm-same-contact').textContent(), /가짜형제 · 진단 테스트 · 예약확정/);
      await checkScreen(page, `넣기 같은 연락처 ${width}`, width);
      await shot(page, `same-contact-create-${width}`);
    });
  }

  for (const width of [360, 1280]) {
    await scenario(`점검 고침 2차 A-4 ${width}px 센터 관리자: 직접 넣은 예약의 처음 상태는 "예약확정"(넣은 뒤 상태 단추 고치기) · 실패면 새 예약으로 남았다고 알림`, async () => {
      for (const fail of [false, true]) {
        const page = await newPage(width);
        const t = fixTables();
        await mock(page, ref, {
          admin: MANAGER,
          tables: t,
          counts: seatCounts(t),
          keepInserts: true,
          reject: fail ? ({ table, method, body }) => (table === 'inquiries' && method === 'PATCH' && body?.status ? '권한이 없습니다' : null) : null,
        });
        dialogs(page);
        await page.goto(`${base}/admin/inquiries/`);
        await page.locator('[data-create-open]').click();
        const form = page.locator('dialog[open][data-create-dialog]');
        await form.getByLabel('상담', { exact: true }).check();
        await form.getByLabel('상담 방식').selectOption('phone');
        await form.getByLabel('희망 날짜').fill(nextSaturday());
        await form.getByLabel('희망 시간').selectOption('토요일 오후');
        await form.getByLabel('학생 이름').fill('가짜전화생');
        await form.getByLabel('학년').selectOption('유치부(7세)');
        await form.getByLabel('학부모 연락처').fill('010-7777-0000');
        await form.getByLabel('수학 교과').check();
        await form.getByLabel('전화 · 방문으로 구두 안내함').check();
        await form.locator('[data-create-save]').click();
        const notice = page.locator('dialog[open]:not([data-create-dialog]) [data-detail-notice]');
        await notice.waitFor();
        const made = t.inquiries.find((r) => r.student_name === '가짜전화생');
        assert.ok(made, '넣은 줄');
        if (!fail) {
          assert.equal(await notice.textContent(), '가짜전화생 님의 예약을 넣었습니다. 상태는 "예약확정"입니다.');
          assert.equal(made.status, 'booked');
          assert.equal(await page.locator('dialog[open]:not([data-create-dialog]) .adm-chips .adm-chip[aria-pressed="true"]').textContent(), '예약확정');
          await shot(page, `create-booked-${width}`);
        } else {
          assert.match(await notice.textContent(), /상태를 "예약확정"으로 바꾸지 못해 "새 예약"으로 남았습니다/);
          assert.equal(made.status, 'new');
        }
        await page.context().close();
      }
    });
  }

  for (const width of [360, 1280]) {
    await scenario(`점검 고침 2차 A-2 · B-4 ${width}px 센터 관리자: 카드에 설명회 이름 · 일시, 자동 마감된 설명회 신청을 취소하면 "자리가 났습니다 · [마감 풀기]"`, async () => {
      const page = await newPage(width);
      const t = fixTables();
      Object.assign(t.events.find((e) => e.id === 'ev-1'), { capacity: 3, is_closed: true, closed_reason: 'full' });
      await mock(page, ref, { admin: MANAGER, tables: t, counts: seatCounts(t), reject: keepStatus });
      dialogs(page);
      await page.goto(`${base}/admin/inquiries/`);
      const meta = card(page, '가짜참가이').locator('.adm-card__meta', { hasText: '설명회:' });
      await meta.waitFor();
      await page.locator('.adm-card__meta', { hasText: '마감됨' }).first().waitFor();
      assert.equal(await meta.textContent(), '설명회: [가짜] 겨울 설명회 · 2099. 01. 10.(토) 14:00 · 마감됨');
      await shot(page, `event-card-${width}`);
      await card(page, '가짜참가이').click();
      const dlg = page.locator('dialog[open]');
      await dlg.locator('[data-detail-seat]', { hasText: '정원 3명 중 3명' }).waitFor();
      assert.equal(await dlg.locator('[data-detail-seat]').textContent(), '설명회 자리: 정원 3명 중 3명 · 마감됨(정원이 차서 자동 마감)');
      await dlg.getByRole('button', { name: '취소', exact: true }).click();
      await dlg.locator('[data-status-done]', { hasText: '자리가 났습니다' }).waitFor();
      assert.equal(
        await dlg.locator('[data-status-done]').textContent(),
        '상태를 "취소"로 바꿨습니다(바꾸기 전: "예약확정"). 자리가 났습니다(정원 3명 중 2명 · 마감됨(정원이 차서 자동 마감)). 다시 받으려면 설명회·간담회 화면에서 [마감 풀기]를 누르세요.',
      );
      await checkScreen(page, `자리 남 안내 ${width}`, width);
      await shot(page, `seat-freed-${width}`);
    });
  }

  await scenario('점검 고침 2차 A-5 360px: 휴대폰 예약함은 찾기 칸 아래 거르기 칸을 접어 첫 카드가 첫 화면에 보인다(조건이 걸리면 펼침) · 1280 은 그대로', async () => {
    const page = await newPage(360);
    const t = fixTables();
    await mock(page, ref, { admin: MANAGER, tables: t, counts: seatCounts(t) });
    await page.goto(`${base}/admin/inquiries/`);
    await card(page, '가짜학생').waitFor();
    const more = page.locator('[data-find-more]');
    assert.equal(await more.evaluate((d) => d.open), false);
    const top = await page.locator('.adm-list .adm-card').first().evaluate((el) => el.getBoundingClientRect().top);
    assert.ok(top < 844, `첫 카드 위치 ${top}px(첫 화면 844px 안이어야)`);
    await shot(page, 'filters-folded-360');
    await more.locator('summary').click();
    await page.locator('[data-filter-column="kind"]').selectOption('event');
    await page.locator('[data-find-more] summary', { hasText: '조건 걸림' }).waitFor();
    // 조건이 걸린 채 다시 열면(주소 ?event=) 펼쳐 둔다
    await page.goto(`${base}/admin/inquiries/?event=ev-1`);
    await page.locator('[data-bulk-tools]:not([hidden])').waitFor();
    assert.equal(await page.locator('[data-find-more]').evaluate((d) => d.open), true);
    await checkScreen(page, '예약함 거르기 접기 360', 360);
    const wide = await newPage(1280);
    await mock(wide, ref, { admin: MANAGER, tables: fixTables() });
    await wide.goto(`${base}/admin/inquiries/`);
    await card(wide, '가짜학생').waitFor();
    assert.equal(await wide.locator('[data-find-more]').count(), 0);
    await shot(wide, 'filters-1280');
  });

  await scenario('점검 고침 2차 A-6 360px: 메모 저장이 실패하면(로그인 만료 등) 적은 메모를 이 창에 남기고, 다시 열면 되살린다 · 저장하면 지운다', async () => {
    const page = await newPage(360);
    const t = fixTables();
    let block = true;
    await mock(page, ref, { admin: MANAGER, tables: t, counts: seatCounts(t), reject: ({ table, method, body }) => (block && table === 'inquiries' && method === 'PATCH' && body && 'admin_memo' in body ? 'JWT expired' : null) });
    await page.goto(`${base}/admin/inquiries/`);
    await card(page, '가짜학생').click();
    let dlg = page.locator('dialog[open]');
    await dlg.locator('textarea').fill('[가짜] 내일 다시 전화');
    await dlg.getByRole('button', { name: '메모 저장' }).click();
    await dlg.locator('[data-memo-error]:not([hidden])').waitFor();
    assert.match(await dlg.locator('[data-memo-error]').textContent(), /적은 메모는 이 창에 남겨 두었습니다/);
    await page.keyboard.press('Escape');
    await page.reload();
    await card(page, '가짜학생').click();
    dlg = page.locator('dialog[open]');
    await dlg.locator('[data-memo-restored]').waitFor();
    assert.equal(await dlg.locator('textarea').inputValue(), '[가짜] 내일 다시 전화');
    await shot(page, 'memo-restored-360');
    block = false;
    await dlg.getByRole('button', { name: '메모 저장' }).click();
    await dlg.locator('[data-memo-done]:not([hidden])').waitFor();
    assert.equal(await dlg.locator('[data-memo-restored]').count(), 0);
    assert.equal(await page.evaluate(() => Object.keys(sessionStorage).filter((k) => k.startsWith('weiz.admin.memo-draft.')).length), 0);
  });

  await scenario('점검 고침 2차 R1 360px: 남긴 메모 열쇠에 관리자 id · 그 사이 서버 메모가 바뀌었으면 알림 · 로그아웃하면 지운다', async () => {
    const page = await newPage(360);
    const t = fixTables();
    let block = true;
    await mock(page, ref, { admin: MANAGER, tables: t, counts: seatCounts(t), reject: ({ table, method, body }) => (block && table === 'inquiries' && method === 'PATCH' && body && 'admin_memo' in body ? 'JWT expired' : null) });
    await page.goto(`${base}/admin/inquiries/`);
    await card(page, '가짜학생').click();
    let dlg = page.locator('dialog[open]');
    await dlg.locator('textarea').fill('[가짜] 내일 다시 전화');
    await dlg.getByRole('button', { name: '메모 저장' }).click();
    await dlg.locator('[data-memo-error]:not([hidden])').waitFor();
    const keys = await page.evaluate(() => Object.keys(sessionStorage).filter((k) => k.startsWith('weiz.admin.memo-draft.')));
    assert.equal(keys.length, 1);
    assert.ok(keys[0].startsWith(`weiz.admin.memo-draft.${MANAGER.id}.`), keys[0]);
    // 그 사이 다른 관리자가 서버 메모를 바꿈
    t.inquiries.find((r) => r.student_name === '가짜학생').admin_memo = '[가짜] 원장님이 통화함';
    block = false;
    await page.keyboard.press('Escape');
    await page.reload();
    await card(page, '가짜학생').click();
    dlg = page.locator('dialog[open]');
    await dlg.locator('[data-memo-changed]').waitFor();
    assert.match(await dlg.locator('[data-memo-changed]').textContent(), /^그 사이 서버 메모가 바뀌었습니다\. 지금 서버 메모: "\[가짜\] 원장님이 통화함"/);
    if (process.env.FIX_SHOTS) await dlg.locator('[data-memo-restored]').locator('..').screenshot({ path: `${process.env.FIX_SHOTS}/memo-360.png` });
    // 안내가 말하는 자리(위 메모 칸)가 실제 자리와 같다(PR 393 채점)
    assert.match(await dlg.locator('[data-memo-changed]').textContent(), /\[메모 저장\]을 누르면 위 메모 칸의 글로 바뀝니다/);
    assert.ok((await dlg.locator('textarea').boundingBox()).y < (await dlg.locator('[data-memo-changed]').boundingBox()).y, '메모 칸이 안내 위에 있지 않음');
    assert.equal(await dlg.locator('textarea').inputValue(), '[가짜] 내일 다시 전화');
    await shot(page, 'memo-changed-360');
    // 로그아웃하면 이 탭에 남은 메모 · 묶음 표시 기록을 지운다
    await page.keyboard.press('Escape');
    await page.evaluate(() => sessionStorage.setItem('weiz.admin.bulk.someone.ev-x', '{}'));
    page.on('dialog', (d) => void d.accept());
    await page.getByRole('button', { name: '로그아웃' }).click();
    await page.waitForURL(/\/admin\/login\//);
    assert.equal(await page.evaluate(() => Object.keys(sessionStorage).filter((k) => k.startsWith('weiz.admin.memo-draft.') || k.startsWith('weiz.admin.bulk.')).length), 0);
  });

  await scenario('점검 고침 2차 X-1 360px: 직접 넣기 설명회 고르기 · 예약함 설명회 거르기 모두 "2099. 01. 10.(토) 14:00" 꼴(요일 — 화면 통일 점검 1219 B-4)', async () => {
    const page = await newPage(360);
    const t = fixTables();
    await mock(page, ref, { admin: MANAGER, tables: t, counts: seatCounts(t) });
    dialogs(page);
    await page.goto(`${base}/admin/inquiries/`);
    await card(page, '가짜학생').waitFor();
    const opts = await page.locator('[data-find-event] option').allTextContents();
    assert.ok(opts.includes('2099. 01. 10.(토) 14:00 [가짜] 겨울 설명회'), opts.join('|'));
    await page.locator('[data-create-open]').click();
    const form = page.locator('dialog[open][data-create-dialog]');
    await form.locator('[data-create-kind="event"]').check();
    await form.locator('#' + (await form.getByLabel(/설명회·간담회·행사 선택/).getAttribute('id')) + ' option', { hasText: '[가짜] 겨울 설명회' }).waitFor({ state: 'attached' });
    const evOpts = await form.getByLabel(/설명회·간담회·행사 선택/).locator('option').allTextContents();
    assert.ok(evOpts.some((o) => o.startsWith('2099. 01. 10.(토) 14:00 [가짜] 겨울 설명회')), evOpts.join('|'));
  });
}

/** 대시보드(A-3 · B-2 · C-2) · 설명회 날짜 · 장소 바뀜 안내(B-3) */
export async function adminFix2DashScenarios({ scenario, newPage, ref, base }) {
  const NOW = new Date().toISOString();
  const lastMonth = new Date(Date.parse(`${new Date(Date.now() + 9 * 3_600_000).toISOString().slice(0, 8)}01T00:00:00+09:00`) - 86_400_000).toISOString();
  /** 이번 주 설명회 둘(정원 3 · 자동 마감 / 정원 없음) + 처리 전 예약: 이번 달 송도 1 · 지난달 송도 1 · 숨김 1 · 청라 1 */
  const dashTables = () => {
    const t = fixTables();
    t.events = [
      { ...t.events[0], id: 'ev-w1', title: '[가짜] 이번 주 설명회', event_at: NOW, capacity: 3, is_closed: true, closed_reason: 'full', status: 'published' },
      { ...t.events[0], id: 'ev-w2', title: '[가짜] 이번 주 간담회', event_at: NOW, capacity: null, is_closed: false, closed_reason: null, status: 'published' },
    ];
    const base0 = t.inquiries.find((r) => r.id === 'inq-1');
    t.inquiries = [
      { ...base0, id: 'd1', status: 'new', created_at: NOW },
      { ...base0, id: 'd2', status: 'new', created_at: lastMonth },
      { ...base0, id: 'd3', status: 'new', created_at: NOW, hidden_at: NOW },
      { ...base0, id: 'd4', status: 'contacted', created_at: NOW },
      { ...base0, id: 'd5', center_id: 'cheongna', status: 'new', created_at: NOW },
      ...[1, 2, 3].map((i) => ({ ...base0, id: `w${i}`, kind: 'event', event_id: 'ev-w1', status: 'booked', created_at: lastMonth })),
    ];
    return t;
  };
  /** HEAD: 새 예약(처리 전 · 숨김 빼고)과 설명회 신청 수를 지금 표로 */
  const dashCounts = (t) => ({
    inquiries: (s) => {
      const m = /event_id=eq\.([^&]+)/.exec(s);
      if (m) return t.inquiries.filter((r) => r.event_id === m[1] && !['canceled', 'no_show'].includes(r.status)).length;
      const scope = /center_id=eq\.([^&]+)/.exec(s)?.[1];
      return t.inquiries.filter((r) => r.status === 'new' && !r.hidden_at && (!scope || r.center_id === scope)).length;
    },
  });

  for (const width of [360, 1280]) {
    await scenario(`점검 고침 2차 A-3 · B-2 ${width}px 총괄 대시보드: "새 예약" 숫자와 표의 새 예약 칸이 같은 기준(처리 전 · 전체 기간) · 작은 글 · 이번 주 설명회 신청 · 정원 · 마감`, async () => {
      const page = await newPage(width);
      const t = dashTables();
      await mock(page, ref, { admin: OWNER, tables: t, counts: dashCounts(t), dates: true });
      await page.goto(`${base}/admin/`);
      await page.locator('[data-month-table]').waitFor();
      const top = await page.locator('[data-stat="새 예약"] .adm-stat__value').textContent();
      assert.equal(top, '3건');
      assert.equal(await page.locator('[data-stat="새 예약"] [data-stat-note]').textContent(), '아직 처리 상태를 바꾸지 않은 예약입니다(접수한 달과 관계없이, 숨긴 예약 빼고).');
      assert.equal((await page.locator('[data-month-table] thead th').allTextContents()).at(-1), '새 예약(전체 기간)');
      // 합계 줄의 새 예약 = 위 칸 숫자(지난달 접수 · 처리 전 송도 1건도 셈, 숨긴 1건은 뺌)
      const total = await page.locator('[data-month-total] td').allTextContents();
      assert.equal(`${total.at(-1)}건`, top);
      assert.equal((await page.locator('[data-month-center="songdo"] td').allTextContents()).at(-1), '2');
      assert.match(await page.locator('[data-dashboard-month] .adm-help').first().textContent(), /새 예약 칸은 접수한 달과 관계없이/);
      const w1 = page.locator('[data-week-event="ev-w1"]');
      assert.equal(await w1.locator('[data-week-seat]').textContent(), '정원 3명 중 3명 · 마감됨(정원이 차서 자동 마감)');
      assert.equal(await w1.locator('[data-week-closed]').count(), 1);
      assert.equal(await page.locator('[data-week-event="ev-w2"] [data-week-seat]').textContent(), '신청 0명 · 정원 없음 · 받는 중');
      assert.equal(await page.locator('[data-week-event="ev-w2"] [data-week-closed]').count(), 0);
      await checkScreen(page, `대시보드 새 예약 기준 · 이번 주 설명회 ${width}`, width);
      await shot(page, `dashboard-${width}`);
    });
  }

  for (const width of [360, 1280]) {
    await scenario(`점검 고침 2차 C-2 ${width}px 센터 관리자 대시보드: 돌려보낸 공개 글 수정 요청도 "돌려보냄"에 센다(센터 이야기 1건 보기)`, async () => {
      const page = await newPage(width);
      const t = fixTables();
      t.post_edit_requests = [
        { post_id: 21, status: 'returned', post_values: { title: '[가짜] 고친 제목' }, event_values: null, base_updated_at: null, requested_by: MANAGER.id, requested_at: '2026-12-06T03:00:00Z', return_reason: '[가짜] 사진 확인', reviewed_at: '2026-12-07T00:00:00Z', updated_at: '2026-12-07T00:00:00Z' },
        { post_id: 13, status: 'open', post_values: { title: '[가짜] 열린 요청' }, event_values: null, base_updated_at: null, requested_by: MANAGER.id, requested_at: '2026-12-06T03:00:00Z', return_reason: null, reviewed_at: null, updated_at: '2026-12-06T03:00:00Z' },
      ];
      await mock(page, ref, { admin: MANAGER, tables: t, counts: { inquiries: 0 } });
      await page.goto(`${base}/admin/`);
      await page.locator('[data-stat="돌려보냄"]').waitFor();
      assert.equal(await page.locator('[data-stat="돌려보냄"] .adm-stat__value').textContent(), '1건');
      assert.deepEqual(await page.locator('[data-stat="돌려보냄"] .adm-btn').allTextContents(), ['센터 이야기 1건 보기']);
      await checkScreen(page, `센터 대시보드 돌려보낸 수정 요청 ${width}`, width);
      await shot(page, `returned-edit-${width}`);
    });
  }

  const movedTables = (eventValues) => {
    const t = fixTables();
    const ev = EVA({ status: 'published', is_visible: true, published_at: '2026-12-04T00:00:00Z' });
    t.events = [ev];
    t.posts = [NPA({ status: 'published', published_at: '2026-12-04T00:00:00Z' })];
    const b = t.inquiries.find((r) => r.id === 'inq-3');
    t.inquiries = [1, 2, 3].map((i) => ({ ...b, id: `mv${i}`, event_id: 'ev-a', status: i === 3 ? 'canceled' : 'booked', events: { title: ev.title, event_at: ev.event_at } }));
    t.post_edit_requests = [{ post_id: 801, status: 'open', post_values: {}, event_values: eventValues, base_updated_at: '2026-12-05T00:00:00Z', base_event_updated_at: '2026-12-05T00:00:00Z', requested_by: MANAGER.id, requested_at: '2026-12-06T03:00:00Z', return_reason: null, reviewed_at: null, updated_at: '2026-12-06T03:00:00Z' }];
    return t;
  };

  for (const width of [360, 1280]) {
    await scenario(`점검 고침 2차 B-3 ${width}px 총괄 수정 요청 확인: 공개 설명회의 날짜 · 장소가 바뀌면 "신청자 2명에게 따로 연락" 한 줄 + 신청자 보기`, async () => {
      const page = await newPage(width);
      const t = movedTables({ location: '[가짜] 5층 강의실', event_at: '2099-01-17T01:30:00Z' });
      await mock(page, ref, { admin: OWNER, tables: t, counts: dashCounts(t) });
      await page.goto(`${base}/admin/review/#edit-801`);
      const moved = page.locator('[data-event-moved]');
      await moved.locator('[data-event-moved-text]', { hasText: '2명' }).waitFor();
      assert.equal(await moved.getAttribute('data-event-moved'), '날짜 · 시각,장소');
      assert.equal(
        await moved.locator('[data-event-moved-text]').textContent(),
        '반영하면 이 설명회의 날짜 · 시각, 장소가 바뀝니다. 신청자 2명에게 바뀐 내용을 따로 연락해 주세요. 예약 알림은 자동으로 가지 않습니다.',
      );
      assert.equal(await moved.locator('a').getAttribute('href'), '/admin/inquiries/?event=ev-a');
      await moved.scrollIntoViewIfNeeded();
      await checkScreen(page, `수정 요청 날짜 장소 바뀜 ${width}`, width);
      await shot(page, `moved-owner-${width}`);
    });
  }

  await scenario('점검 고침 2차 B-3 360px: 정원 · 설명만 바뀌는 요청에는 연락 안내 없음(총괄) · 센터 관리자 글 화면의 수정 요청 상자에는 "총괄 관리자가 반영하면 …"', async () => {
    {
      const page = await newPage(360);
      const t = movedTables({ capacity: 40 });
      await mock(page, ref, { admin: OWNER, tables: t, counts: dashCounts(t) });
      await page.goto(`${base}/admin/review/#edit-801`);
      await page.locator('[data-edit-diff]').waitFor();
      await page.locator('[data-edit-check]:not([data-edit-check="loading"])').waitFor();
      assert.equal(await page.locator('[data-event-moved]').count(), 0);
    }
    const page = await newPage(360);
    const t = movedTables({ location: '[가짜] 5층 강의실' });
    await mock(page, ref, { admin: MANAGER, tables: t, counts: dashCounts(t) });
    await page.goto(`${base}/admin/write/?id=801`);
    const moved = page.locator('[data-edit-box="open"] [data-event-moved]');
    await moved.locator('[data-event-moved-text]', { hasText: '2명' }).waitFor();
    assert.equal(await moved.locator('[data-event-moved-text]').textContent(), '총괄 관리자가 반영하면 이 설명회의 장소가 바뀝니다. 신청자 2명에게 바뀐 내용을 따로 연락해 주세요. 예약 알림은 자동으로 가지 않습니다.');
    await checkScreen(page, '센터 관리자 수정 요청 날짜 장소 바뀜 360', 360);
    await shot(page, 'moved-manager-360');
  });
}

/** 합격 실적 이름 · 학교 찾기(D-1) */
export async function adminFix2ResultScenarios({ scenario, newPage, ref, base }) {
  const many = (n) =>
    Array.from({ length: n }, (_, i) => ({
      ...FAKE_RESULT_ENTRIES[1],
      id: `bbbbbbbb-0000-4000-8000-${String(i).padStart(12, '0')}`,
      student_name: `대량학생${i}`,
      masked_name: '대OOO0',
      institution: `[가짜] 대량학교${i % 40}`,
      origin_school: null,
      is_visible: true,
    }));
  for (const width of [360, 1280]) {
    await scenario(`점검 고침 2차 D-1 ${width}px 센터 관리자: 합격 실적 1,214줄에서 이름 일부 · 학교로 찾기(화면 안에서만 — 요청 없음, 실명은 관리자 화면에만)`, async () => {
      const page = await newPage(width);
      const t = { result_entries: [...structuredClone(FAKE_RESULT_ENTRIES), ...many(1200)], result_settings: [] };
      const log = await mock(page, ref, { admin: MANAGER, tables: t });
      await page.goto(`${base}/admin/results/`);
      await page.locator('[data-results-count]', { hasText: '1214건' }).waitFor();
      const find = page.locator('[data-results-find]');
      const before = log.length;
      const t0 = Date.now();
      await find.fill('짜둘');
      await page.locator('[data-results-count]', { hasText: '찾은 1건' }).waitFor();
      const ms = Date.now() - t0;
      assert.ok(ms < 1500, `찾기 ${ms}ms`);
      assert.equal(await page.locator('[data-results-count]').textContent(), '찾은 1건 / 거른 1214건 · 공개 1건 · 숨김 0건');
      assert.equal(await page.locator('[data-results-list] [data-entry-name]').first().textContent(), '가짜둘');
      // 학교로(합격 학교 일부, 빈칸 무시)
      await find.fill('대량 학교7');
      await page.locator('[data-results-count]', { hasText: '찾은 30건' }).waitFor();
      assert.match(await page.locator('[data-results-count]').textContent(), /^찾은 30건 \/ 거른 1214건/);
      // 찾는 글자는 서버로 가지 않는다
      assert.ok(!log.slice(before).some((l) => /짜둘|대량/.test(l.search)), '찾는 글자가 요청에 실림');
      // 다른 센터 줄(가린 이름)은 실명으로 맞지 않는다: 가짜넷(김포 줄)
      await find.fill('가짜넷');
      await page.getByText('"가짜넷" — 찾은 실적이 없습니다.', { exact: false }).waitFor();
      await find.fill('가짜둘');
      await page.locator('[data-results-count]', { hasText: '찾은 1건' }).waitFor();
      await checkScreen(page, `합격 실적 찾기 ${width}`, width);
      await shot(page, `results-find-${width}`);
      await find.fill('');
      await page.locator('[data-results-count]', { hasText: '1214건 · 공개' }).waitFor();
    });
  }
}

/** 센터 정기 휴무 요일 칸(D-3 — 묶음 CD centers.closed_weekdays) */
export async function adminFix2ClosedScenarios({ scenario, newPage, ref, base }) {
  // 가짜 자료: 송도 자리에 "일 · 월 정기휴무" 글(실제 다섯 센터는 일요일만 쉼 — 원장님 확정 2026-12-19). 글 읽기로 월요일을 먼저 골라 두는 동작을 보려는 값
  const SONGDO_HOURS = FAKE_HOURS_MON_CLOSED;
  const centersWith = (closed) => CENTERS.map((c) => ({ ...c, subjects: ['math', 'science'], hours: c.id === 'songdo' ? SONGDO_HOURS : '월–토 운영 (일 휴무)', ...(closed === undefined ? {} : { closed_weekdays: c.id === 'songdo' ? closed : [] }) }));
  /** 오늘(서울)부터 이틀 넘게 지난 그 요일 */
  const nextDow = (dow) => {
    const d = new Date(Date.now() + 9 * 3_600_000);
    d.setUTCDate(d.getUTCDate() + 2);
    while (d.getUTCDay() !== dow) d.setUTCDate(d.getUTCDate() + 1);
    return d.toISOString().slice(0, 10);
  };

  for (const width of [360, 1280]) {
    await scenario(`점검 고침 2차 D-3 ${width}px 센터 관리자 센터 정보: 정기 휴무 요일 고르기(월~토) — 고르지 않은 센터는 운영시간 글의 요일을 먼저 골라 둠 · 저장하면 closed_weekdays`, async () => {
      const page = await newPage(width);
      const log = await mock(page, ref, { admin: MANAGER, tables: { centers: centersWith(null) } });
      await page.goto(`${base}/admin/center/`);
      const box = page.locator('[data-closed-days="from-hours"]');
      await box.waitFor();
      assert.equal(await box.locator('legend').textContent(), '정기 휴무 요일 (선택)');
      assert.deepEqual(await box.locator('label.adm-check').allTextContents(), ['월요일', '화요일', '수요일', '목요일', '금요일', '토요일']);
      assert.equal(await page.locator('[data-closed-day="1"]').isChecked(), true, '글의 월요일을 먼저 골라 둠');
      assert.equal(await page.locator('[data-closed-from-hours]').count(), 1);
      await page.getByLabel('토요일').check();
      await box.scrollIntoViewIfNeeded();
      await checkScreen(page, `센터 정보 정기 휴무 ${width}`, width);
      await shot(page, `closed-days-${width}`);
      await page.getByRole('button', { name: '저장' }).click();
      await page.getByText('센터 정보를 저장했습니다.', { exact: false }).waitFor();
      const patch = log.find((l) => l.method === 'PATCH' && l.table === 'centers');
      assert.deepEqual(patch.body.closed_weekdays, [1, 6]);
    });
  }

  // 운영 요일 바로잡기(원장님 확정 2026-12-19): 지금 운영 글 "월–금 · 토 운영 (일 정기휴무)"이면 아무 요일도 먼저 고르지 않는다
  await scenario('운영 요일 바로잡기 360px 센터 정보: 고르지 않은 센터의 운영 글이 "월–금 · 토 운영 (일 정기휴무)"(지금 다섯 센터)면 월~토 어느 것도 먼저 체크하지 않음 · 어긋남 안내 없음 · 저장하면 빈 묶음', async () => {
    const page = await newPage(360);
    const log = await mock(page, ref, { admin: MANAGER, tables: { centers: CENTERS.map((c) => ({ ...c, subjects: ['math', 'science'], hours: '월–금 · 토 운영 (일 정기휴무)', closed_weekdays: null })) } });
    await page.goto(`${base}/admin/center/`);
    const box = page.locator('[data-closed-days="from-hours"]');
    await box.waitFor();
    // 운영시간 칸 예시는 실제 값과 다른 설명 꼴(채점 #274 R1 — 값이 들어 있는 것처럼 보이지 않게)
    assert.equal(await page.getByLabel('운영시간', { exact: false }).getAttribute('placeholder'), '예: 운영 요일과 정기 휴무 요일을 한 줄로');
    for (const d of [1, 2, 3, 4, 5, 6]) assert.equal(await page.locator(`[data-closed-day="${d}"]`).isChecked(), false, `${d}요일이 먼저 체크됨`);
    assert.equal(await page.locator('[data-closed-mismatch]:not([hidden])').count(), 0);
    await box.scrollIntoViewIfNeeded();
    await shot(page, 'closed-days-sunday-only-360');
    await page.getByRole('button', { name: '저장' }).click();
    await page.getByText('센터 정보를 저장했습니다.', { exact: false }).waitFor();
    assert.deepEqual(log.find((l) => l.method === 'PATCH' && l.table === 'centers').body.closed_weekdays, []);
  });

  await scenario('점검 고침 2차 R5 360px 센터 정보: 운영시간 글과 고른 정기 휴무가 다르면 안내(글을 고치거나 요일을 맞추면 사라짐) · 다시 반영 안내', async () => {
    const page = await newPage(360);
    await mock(page, ref, { admin: MANAGER, tables: { centers: centersWith([2]) } });
    await page.goto(`${base}/admin/center/`);
    await page.locator('[data-closed-days="set"]').waitFor();
    const note = page.locator('[data-closed-mismatch]');
    await note.waitFor();
    assert.equal(await note.textContent(), '운영시간 글에는 월요일 휴무로 읽히는데, 고른 정기 휴무는 화요일입니다. 예약은 고른 요일로 막습니다 — 방문자에게 보이는 운영시간 글도 맞춰 고쳐 주세요.');
    assert.match(await page.locator('[data-closed-rebuild]').textContent(), /저장 뒤 사이트를 다시 반영해야/);
    await note.scrollIntoViewIfNeeded();
    await checkScreen(page, '센터 정보 휴무 어긋남 360', 360);
    await shot(page, 'closed-mismatch-360');
    // 요일을 글에 맞추면 사라진다
    await page.locator('[data-closed-day="1"]').check();
    await page.locator('[data-closed-day="2"]').uncheck();
    await note.waitFor({ state: 'hidden' });
    // 글을 "정기 휴무 없음"으로 고치면 다시 나온다(고른 월요일과 다름)
    await page.getByLabel('운영시간', { exact: false }).fill('월–토 운영 (일 휴무)');
    await note.waitFor();
    assert.match(await note.textContent(), /^운영시간 글에는 정기 휴무가 없는 것으로 읽히는데, 고른 정기 휴무는 월요일입니다/);
  });

  await scenario('점검 고침 2차 D-3 360px: 칸이 없는 옛 DB 는 고르기 칸 대신 안내 한 줄 · 저장에 칸을 싣지 않음 / 고른 값이 있으면 그 값(글 읽기 안내 없음)', async () => {
    {
      const page = await newPage(360);
      const log = await mock(page, ref, { admin: MANAGER, tables: { centers: centersWith(undefined) } });
      await page.goto(`${base}/admin/center/`);
      await page.locator('[data-closed-days="missing"]').waitFor();
      assert.equal(await page.locator('[data-closed-day]').count(), 0);
      await page.locator('main input[type="tel"]').first().fill('032-000-0000');
      await page.getByRole('button', { name: '저장' }).click();
      await page.getByText('센터 정보를 저장했습니다.', { exact: false }).waitFor();
      const patch = log.find((l) => l.method === 'PATCH' && l.table === 'centers');
      assert.equal('closed_weekdays' in patch.body, false, '칸 없는 DB 에 closed_weekdays 를 보냄');
    }
    const page = await newPage(360);
    await mock(page, ref, { admin: MANAGER, tables: { centers: centersWith([3]) } });
    await page.goto(`${base}/admin/center/`);
    await page.locator('[data-closed-days="set"]').waitFor();
    assert.equal(await page.locator('[data-closed-day="3"]').isChecked(), true);
    assert.equal(await page.locator('[data-closed-day="1"]').isChecked(), false, '글의 월요일이 아니라 고른 값');
    assert.equal(await page.locator('[data-closed-from-hours]').count(), 0);
  });

  await scenario('점검 고침 2차 D-3 360px 직접 예약 넣기: 고른 정기 휴무(수요일)를 따른다 — 글의 월요일은 받고 수요일은 휴무 안내', async () => {
    const page = await newPage(360);
    const t = fixTables();
    t.centers = centersWith([3]);
    await mock(page, ref, { admin: MANAGER, tables: t, counts: seatCounts(t) });
    dialogs(page);
    await page.goto(`${base}/admin/inquiries/`);
    await page.locator('[data-create-open]').click();
    const form = page.locator('dialog[open][data-create-dialog]');
    await form.getByLabel('상담', { exact: true }).check();
    await form.getByLabel('희망 날짜').fill(nextDow(3));
    await form.locator('[data-create-save]').click();
    await form.getByText('송도센터는 수요일 정기 휴무입니다.', { exact: false }).first().waitFor();
    await shot(page, 'closed-days-create-360');
    await form.getByLabel('희망 날짜').fill(nextDow(1));
    await form.locator('[data-create-save]').click();
    await page.waitForTimeout(300);
    assert.equal(await form.getByText('정기 휴무입니다', { exact: false }).count(), 0, '고른 칸 대신 글의 월요일로 막음');
  });
}

/** 사전 등록 고치기(D-4) · 활동 로그 어제(D-5) */
export async function adminFix2AccountScenarios({ scenario, newPage, ref, base }) {
  const LIST = {
    admins: [{ ...OWNER, created_at: null, last_sign_in_at: '2026-12-16T00:00:00Z', is_master: true, is_active: true, disabled: false }],
    pending: [],
    pre_approved: [{ email: 'pre@example.test', name: '사전 실장', role: 'manager', center_id: 'cheongna', created_at: '2026-12-15T01:00:00Z', updated_at: '2026-12-15T01:00:00Z' }],
  };
  for (const width of [360, 1280]) {
    await scenario(`점검 고침 2차 D-4 ${width}px 총괄 관리자 계정: 사전 등록(첫 로그인 전) 줄을 취소 없이 고친다 — 이름 · 맡길 센터 → 같은 이메일로 pre_approve`, async () => {
      const page = await newPage(width);
      const log = await mock(page, ref, {
        admin: OWNER,
        functions: { list: () => LIST, pre_approve: () => ({ status: 'pre_approved', email: 'pre@example.test' }), cancel_pre_approve: () => ({ ok: true }) },
      });
      await page.goto(`${base}/admin/accounts/`);
      const card = page.locator('[data-pre-card="pre@example.test"]');
      await card.waitFor();
      await card.locator('[data-pre-edit] summary').click();
      await card.getByLabel('이름(화면 표시용)').fill('사전 실장 고침');
      await card.getByLabel('권한').selectOption('manager');
      await card.getByLabel('소속 센터(센터 관리자만)').selectOption('songdo');
      await checkScreen(page, `사전 등록 고치기 ${width}`, width);
      await shot(page, `pre-edit-${width}`);
      await card.locator('[data-pre-save]').click();
      await page.getByText('사전 등록을 고쳤습니다.').waitFor();
      const sent = log.filter((l) => l.method === 'FN' && l.body.action === 'pre_approve').map((l) => l.body);
      assert.equal(sent.length, 1);
      assert.equal(sent[0].email, 'pre@example.test');
      assert.equal(sent[0].name, '사전 실장 고침');
      assert.equal(sent[0].role, 'manager');
      assert.equal(sent[0].center_id, 'songdo');
      assert.equal(log.filter((l) => l.method === 'FN' && l.body.action === 'cancel_pre_approve').length, 0, '취소 없이');
    });
  }

  await scenario('점검 고침 2차 D-5 360px 총괄 활동 로그: 기간에 "어제"(어제 0시 ~ 오늘 0시 전) — 고르면 그 범위로 읽음', async () => {
    const page = await newPage(360);
    const log = await mock(page, ref, { admin: OWNER, tables: { audit_logs: [] } });
    await page.goto(`${base}/admin/logs/`);
    const period = page.getByLabel('기간');
    await period.waitFor();
    assert.deepEqual(await period.locator('option').allTextContents(), ['오늘', '어제', '최근 7일', '최근 30일', '전체', '직접 선택']);
    const before = log.length;
    await period.selectOption('yesterday');
    for (let i = 0; i < 60 && !log.slice(before).some((l) => l.table === 'audit_logs' && l.method === 'GET'); i += 1) await page.waitForTimeout(50);
    const q = log.slice(before).find((l) => l.table === 'audit_logs' && l.method === 'GET');
    assert.ok(q, '어제로 다시 읽지 않음');
    assert.match(q.search, /created_at=gte\.[^&]+T15:00:00/);
    assert.match(q.search, /created_at=lt\.[^&]+T15:00:00/);
  });
}
