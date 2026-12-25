/**
 * 예약 내용 고치기 · 관리자 직접 예약 넣기(묶음 IE — ../inquiry-edit.ts · ../screens/inbox-edit.ts · ../submissions.ts edit) 가짜 응답 시험. 실제 DB 에 닿지 않는다.
 * admin-mock.e2e.mjs 가 같은 미리보기 서버 · 브라우저로 이어서 부른다(CI 의 admin-mock 단계). 일부만: ONLY=예약 고치기.
 * 보는 것:
 *   ① 고치기: 이름 · 연락처 오타 → 바뀐 칸만 보냄 → 상세 다시 열림(결과 글) · 카드 바뀜 / 저장 전 닫기는 아무것도 안 보냄 /
 *      일요일 · 센터 정기 휴무일(가짜 자료로 송도 일 · 월)은 칸 오류로 막음(요청 없음)
 *   ② 설명회 옮기기: 마감된 일정은 확인 창 → [취소]면 안 보냄, [확인]이면 넘겨 보냄 · 옮기기 전 일정이 마감이면 [마감 풀기] 안내 /
 *      열린 일정인데 서버가 정원 참으로 거절 → 확인 창 → 넘겨 다시 보냄
 *   ③ 직접 넣기: 종류별 칸(설명회 참석은 희망 일시 · 관심 분야 없음) · 구두 안내 체크 없으면 막음 · 일요일 막음 · 넣으면 새 예약 상세
 *      (접수한 곳 "관리자가 넣음 (이름)" · 동의 "전화 · 방문으로 구두 안내함") · 적은 것이 있으면 닫기 전에 묻기
 *   ④ 묶음 없는 DB: 두 단추만 "준비 중"(누를 수 없음) · 상태 바꾸기는 그대로 ⑤ 여러 센터 관리자: 맡은 센터 예약에만 고치기 · 넣기 센터 칸은 맡은 센터만
 * DB 규칙(권한 · 정원 · 일요일 · 동의 방법 기록)은 supabase/tests/inquiry-admin-edit-test.sql(PGlite)이 본다.
 */
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { CENTERS, MANAGER, ROOT, checkScreen, mock } from './mock.mjs';
import { tables as fakeTables } from '../../../../scripts/admin-audit/screens.mjs';
import { FAKE_HOURS_MON_CLOSED } from '../../../../verify/fake-data.mjs';

const OUT = path.join(ROOT, 'reports', 'inbox-edit');
const TEXT = {
  edit: '예약 내용 고치기',
  create: '새 예약 직접 넣기',
  notReady: '예약 내용 고치기 · 직접 예약 넣기는 아직 준비 중입니다. 서버 준비가 끝나면 쓸 수 있습니다.',
  sunday: '일요일은 예약을 받지 않습니다(다섯 센터 모두 평일 · 토요일만). 다른 날짜를 골라 주세요.',
  closed: '송도센터는 월요일 정기 휴무입니다. 다른 날짜를 골라 주세요.',
  verbal: '개인정보 수집 · 이용을 전화 · 방문으로 안내했는지 체크해 주세요.',
  stillClosed: '옮기기 전 설명회는 마감된 채로 둡니다. 다시 받으려면 설명회 화면에서 [마감 풀기]를 누르세요.',
};
const TWO = { ...MANAGER, id: '00000000-0000-0000-0000-0000000000a2', name: '두센터 실장' };

// 한국 시간 오늘에서 며칠 뒤의 그 요일(0=일)
const kstToday = () => new Date(Date.now() + 9 * 3_600_000).toISOString().slice(0, 10);
function nextDow(dow, minDays = 2) {
  const d = new Date(`${kstToday()}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + minDays);
  while (d.getUTCDay() !== dow) d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

/** 가짜 자료: 송도 자리에 "일 · 월 정기휴무" 글(실제 다섯 센터는 일요일만 쉼 — 원장님 확정 2026-12-19). 정기 휴무일 막기를 보려는 값 */
const centersWithHours = () => CENTERS.map((c) => ({ ...c, hours: c.id === 'songdo' ? FAKE_HOURS_MON_CLOSED : '월–토 운영 (일 휴무)' }));

/** 묶음 IE 가 있는 DB: 기존 줄은 방문자 양식(form), 옮길 일정 셋(마감 · 열렸지만 찬 · 열림) */
function bundleTables(extra = {}) {
  const t = fakeTables();
  for (const r of t.inquiries) Object.assign(r, { privacy_method: 'form', entered_by: null, entered_by_name: null });
  const ev = t.events.find((r) => r.id === 'ev-1');
  t.events.push(
    { ...ev, id: 'ev-closed', title: '[가짜] 마감된 설명회', event_at: '2099-03-10T05:00:00Z', is_closed: true, closed_reason: 'full', capacity: 1 },
    { ...ev, id: 'ev-tight', title: '[가짜] 자리 없는 설명회', event_at: '2099-04-10T05:00:00Z', is_closed: false, capacity: 1 },
    { ...ev, id: 'ev-open', title: '[가짜] 봄 설명회', event_at: '2099-05-10T05:00:00Z', is_closed: false, capacity: 30 },
  );
  // ev-tight 는 열려 있지만 이미 한 자리가 찼다(서버가 정원으로 거절 — 화면은 모름)
  t.inquiries.push({ ...t.inquiries.find((r) => r.id === 'inq-3'), id: 'inq-tight', event_id: 'ev-tight', student_name: '가짜찬자리', status: 'new', events: { title: '[가짜] 자리 없는 설명회', event_at: '2099-04-10T05:00:00Z' } });
  // ev-1 을 마감으로(옮기기 전 일정이 마감이면 [마감 풀기] 안내)
  ev.is_closed = true;
  ev.closed_reason = 'full';
  t.centers = centersWithHours();
  t.inquiry_edit_bundle = {};
  return Object.assign(t, extra);
}

/** 확인 창을 모으고 차례대로 답한다(false 면 [취소]) — newPage 의 자동 수락을 끈다 */
function dialogs(page, answers = []) {
  const seen = [];
  page.removeAllListeners('dialog');
  page.on('dialog', (d) => {
    seen.push(d.message());
    void (answers.length && answers.shift() === false ? d.dismiss() : d.accept());
  });
  return seen;
}

const rpcs = (log, fn) => log.filter((l) => l.method === 'POST' && l.table === fn);

async function openList(page, base) {
  await page.goto(`${base}/admin/inquiries/`);
  await page.locator('.adm-card').first().waitFor();
}
async function openCard(page, name) {
  await page.locator('.adm-card', { hasText: name }).first().click();
  const dialog = page.locator('dialog[open]');
  await dialog.waitFor();
  return dialog;
}
async function openEdit(dialog) {
  const btn = dialog.locator('[data-edit-open]');
  await btn.waitFor();
  await btn.click();
  const form = dialog.locator('[data-edit-form]');
  await form.waitFor();
  return form;
}

export async function inquiryEditScenarios({ scenario, newPage, ref, base }) {
  await mkdir(OUT, { recursive: true });

  for (const width of [360, 1280]) {
    await scenario(`예약 고치기 ${width}px 센터 관리자: 이름 · 연락처 오타 → 바뀐 칸만 보냄 → 상세 다시 열림 · 카드 바뀜`, async () => {
      const page = await newPage(width);
      const t = bundleTables();
      const log = await mock(page, ref, { admin: MANAGER, tables: t });
      dialogs(page);
      await openList(page, base);
      const dialog = await openCard(page, '가짜학생');
      await dialog.getByText('접수한 곳').waitFor();
      await dialog.getByText('방문자 예약 양식').waitFor();
      if (width === 360) await page.screenshot({ path: path.join(OUT, `edit-before-${width}.png`) });
      const form = await openEdit(dialog);
      await form.getByLabel('학생 이름').fill('가짜학생이');
      await form.getByLabel('학부모 연락처').fill('010-9999-8888');
      await form.getByLabel('학년').selectOption('중3');
      await dialog.evaluate((d) => d.scrollTo(0, d.scrollHeight));
      await checkScreen(page, `예약 고치기 양식 ${width}`, width);
      await page.screenshot({ path: path.join(OUT, `edit-form-${width}.png`) });
      await form.locator('[data-edit-save]').click();
      const notice = page.locator('dialog[open] [data-detail-notice]');
      await notice.waitFor();
      assert.equal(await notice.textContent(), '가짜학생이 님의 예약 내용을 고쳤습니다.');
      const calls = rpcs(log, 'inquiry_admin_update');
      assert.equal(calls.length, 1);
      assert.deepEqual(calls[0].body, { p_id: 'inq-1', p_values: { student_name: '가짜학생이', grade: '중3', parent_phone: '01099998888' }, p_full_ok: false });
      await page.locator('dialog[open]').getByText('010-9999-8888').first().waitFor();
      await page.screenshot({ path: path.join(OUT, `edit-saved-${width}.png`) });
      // 관리자 점검 draft-final-1221c G3: 고친 뒤 바로 상태를 바꾸면 앞 일 알림("…고쳤습니다")은 지우고 지금 한 일만 보인다
      const chip = page.locator('dialog[open] .adm-chips button[aria-pressed="false"]').first();
      const label = (await chip.textContent()).trim();
      await chip.click();
      await page.locator('dialog[open] [data-status-done]').getByText(`상태를 "${label}"`).waitFor();
      assert.equal(await notice.count(), 0, '앞 일 알림이 남지 않음');
      await page.screenshot({ path: path.join(OUT, `edit-then-status-${width}.png`) });
      await page.locator('dialog[open]').getByRole('button', { name: '닫기' }).click();
      await page.locator('.adm-card', { hasText: '가짜학생이' }).waitFor();
    });
  }

  await scenario('예약 고치기 360px: 저장 전 [고치지 않고 닫기]는 아무것도 보내지 않고 처음 값으로', async () => {
    const page = await newPage(360);
    const log = await mock(page, ref, { admin: MANAGER, tables: bundleTables() });
    dialogs(page);
    await openList(page, base);
    const dialog = await openCard(page, '가짜학생');
    let form = await openEdit(dialog);
    await form.getByLabel('학생 이름').fill('잘못친이름');
    await form.locator('[data-edit-cancel]').click();
    await form.waitFor({ state: 'detached' });
    assert.equal(await dialog.locator('[data-edit-open]').getAttribute('aria-expanded'), 'false');
    assert.equal(rpcs(log, 'inquiry_admin_update').length, 0);
    form = await openEdit(dialog);
    assert.equal(await form.getByLabel('학생 이름').inputValue(), '가짜학생');
    // 바뀐 것 없이 저장 → 글만
    await form.locator('[data-edit-save]').click();
    await form.locator('[data-edit-error]').getByText('바뀐 내용이 없습니다.').waitFor();
    assert.equal(rpcs(log, 'inquiry_admin_update').length, 0);
  });

  await scenario('예약 고치기 360px: 일요일 · 송도 정기휴무(월요일)는 관리자도 못 고름 — 칸 오류, 요청 없음 · 토요일은 됨', async () => {
    const page = await newPage(360);
    const log = await mock(page, ref, { admin: MANAGER, tables: bundleTables() });
    dialogs(page);
    await openList(page, base);
    const dialog = await openCard(page, '가짜학생');
    const form = await openEdit(dialog);
    const date = form.getByLabel('희망 날짜');
    await date.fill(nextDow(0));
    await form.locator('[data-edit-save]').click();
    await form.getByText(TEXT.sunday).waitFor();
    await page.screenshot({ path: path.join(OUT, 'edit-sunday-360.png') });
    await date.fill(nextDow(1));
    await form.locator('[data-edit-save]').click();
    await form.getByText(TEXT.closed).waitFor();
    assert.equal(rpcs(log, 'inquiry_admin_update').length, 0, '막힌 날짜로 요청을 보냄');
    await date.fill(nextDow(6));
    await form.getByLabel('희망 시간').selectOption('토요일 오전');
    await form.locator('[data-edit-save]').click();
    await page.locator('dialog[open] [data-detail-notice]').waitFor();
    assert.deepEqual(rpcs(log, 'inquiry_admin_update')[0].body.p_values, { preferred_date: nextDow(6), preferred_time: '토요일 오전' });
  });

  await scenario('예약 고치기 설명회 옮기기 360px: 마감된 일정은 확인 창 → [취소]면 안 보냄, [확인]이면 넘겨 보냄 · 옮기기 전 일정이 마감이면 [마감 풀기] 안내', async () => {
    const page = await newPage(360);
    const t = bundleTables();
    const log = await mock(page, ref, { admin: MANAGER, tables: t });
    const seen = dialogs(page, [false, true]);
    await openList(page, base);
    const dialog = await openCard(page, '가짜셋');
    const form = await openEdit(dialog);
    const pick = form.getByLabel('설명회·간담회·행사 선택');
    assert.ok((await pick.locator('option').allTextContents()).some((o) => o.includes('[가짜] 마감된 설명회') && o.endsWith('(마감)')), '마감 표시 없음');
    await pick.selectOption('ev-closed');
    await form.locator('[data-edit-save]').click();
    await page.waitForTimeout(50);
    assert.equal(seen.length, 1);
    assert.match(seen[0], /신청이 마감되었습니다[\s\S]*그래도 옮길까요/);
    assert.equal(rpcs(log, 'inquiry_admin_update').length, 0, '[취소]인데 보냄');
    await form.locator('[data-edit-save]').click();
    const notice = page.locator('dialog[open] [data-detail-notice]');
    await notice.waitFor();
    assert.equal(await notice.textContent(), `가짜셋 님의 예약 내용을 고쳤습니다. ${TEXT.stillClosed}`);
    assert.deepEqual(rpcs(log, 'inquiry_admin_update')[0].body, { p_id: 'inq-3', p_values: { event_id: 'ev-closed' }, p_full_ok: true });
    await page.locator('dialog[open]').getByText('[가짜] 마감된 설명회', { exact: false }).first().waitFor();
    await page.screenshot({ path: path.join(OUT, 'move-closed-360.png') });
  });

  await scenario('예약 고치기 설명회 옮기기 360px: 열린 일정인데 서버가 정원 참으로 거절 → 확인 창 → [확인]이면 넘겨 다시 보냄', async () => {
    const page = await newPage(360);
    const log = await mock(page, ref, { admin: MANAGER, tables: bundleTables() });
    const seen = dialogs(page, [true]);
    await openList(page, base);
    const dialog = await openCard(page, '가짜셋');
    const form = await openEdit(dialog);
    await form.getByLabel('설명회·간담회·행사 선택').selectOption('ev-tight');
    await form.locator('[data-edit-save]').click();
    await page.locator('dialog[open] [data-detail-notice]').waitFor();
    assert.equal(seen.length, 1);
    assert.match(seen[0], /정원이 다 찼습니다[\s\S]*그래도 옮길까요/);
    const calls = rpcs(log, 'inquiry_admin_update');
    assert.deepEqual(calls.map((c) => c.body.p_full_ok), [false, true]);
  });

  for (const width of [360, 1280]) {
    await scenario(`예약 고치기 직접 넣기 ${width}px: 종류별 칸 · 구두 안내 체크 · 일요일 막음 → 넣으면 새 예약 상세(관리자가 넣음 · 구두 안내)`, async () => {
      const page = await newPage(width);
      const t = bundleTables();
      const log = await mock(page, ref, { admin: MANAGER, tables: t });
      dialogs(page);
      await openList(page, base);
      const open = page.locator('[data-create-open]');
      assert.equal(await open.isEnabled(), true);
      // 단추 줄 맨 앞(센터 관리자 — 내려받기 단추는 서버가 허락할 때만)
      assert.equal(await page.locator('[data-list-new] .adm-btn').first().textContent(), TEXT.create);
      await open.click();
      const dlg = page.locator('dialog[open][data-create-dialog]');
      await dlg.waitFor();
      // 센터 1곳 관리자: 센터는 글로만(고르기 칸 없음)
      assert.equal(await dlg.getByLabel('센터').count(), 0);
      await dlg.getByText('송도센터', { exact: true }).waitFor();
      // 설명회 참석: 희망 일시 · 관심 분야 칸 없음
      await dlg.getByLabel('설명회·간담회·행사 참석').check();
      assert.equal(await dlg.getByLabel('희망 날짜').isVisible(), false);
      assert.equal(await dlg.getByText('관심 분야').isVisible(), false);
      assert.equal(await dlg.getByLabel('설명회·간담회·행사 선택').isVisible(), true);
      // 상담: 희망 일시 · 상담 방식 · 관심 분야
      await dlg.getByLabel('상담', { exact: true }).check();
      assert.equal(await dlg.getByLabel('희망 날짜').isVisible(), true);
      assert.equal(await dlg.getByLabel('상담 방식').isVisible(), true);
      assert.equal(await dlg.getByLabel('과목').isVisible(), false);
      await dlg.getByLabel('상담 방식').selectOption('phone');
      await dlg.getByLabel('희망 날짜').fill(nextDow(0));
      // 일요일은 고를 희망 시간이 없다(관리자 점검 1220 나-2) — 시간은 토요일로 바꾼 뒤 고른다
      assert.equal(await dlg.getByLabel('희망 시간').evaluate((s) => [...s.options].filter((o) => o.value && !o.disabled).length), 0);
      await dlg.getByLabel('학생 이름').fill('전화예약');
      assert.equal((await dlg.locator('.adm-field > label').filter({ hasText: /^(학교|유치원)/ }).innerText()).replace(/\s+/g, ' ').trim(), '학교 (필수)');
      await dlg.getByLabel('학년').selectOption('유치부(7세)');
      // 넣기 양식도 유치부면 "유치원 (선택)"(방문자 양식과 같게, PR #260 재채점 권고 1)
      assert.equal((await dlg.locator('.adm-field > label').filter({ hasText: /^(학교|유치원)/ }).innerText()).replace(/\s+/g, ' ').trim(), '유치원 (선택)');
      await dlg.getByLabel('학부모 연락처').fill('010-2222-3333');
      await dlg.getByLabel('수학 교과').check();
      await dlg.locator('[data-create-save]').click();
      await dlg.getByText(TEXT.sunday).waitFor();
      await dlg.getByText(TEXT.verbal).waitFor();
      assert.equal(rpcs(log, 'inquiry_admin_create').length, 0);
      if (width === 360) await page.screenshot({ path: path.join(OUT, `create-errors-${width}.png`), fullPage: false });
      await dlg.getByLabel('희망 날짜').fill(nextDow(6));
      await dlg.getByLabel('희망 시간').selectOption('토요일 오후');
      await dlg.getByLabel('전화 · 방문으로 구두 안내함').check();
      await dlg.evaluate((d) => d.scrollTo(0, d.scrollHeight));
      await checkScreen(page, `직접 예약 넣기 ${width}`, width);
      await page.screenshot({ path: path.join(OUT, `create-form-${width}.png`) });
      await dlg.locator('[data-create-save]').click();
      const detail = page.locator('dialog[open]:not([data-create-dialog])');
      await detail.waitFor();
      await detail.locator('[data-detail-notice]').getByText('전화예약 님의 예약을 넣었습니다. 상태는 "예약확정"입니다.').waitFor();
      await detail.getByText(`관리자가 넣음 (${MANAGER.name})`).waitFor();
      await detail.getByText('전화 · 방문으로 구두 안내함').waitFor();
      await page.screenshot({ path: path.join(OUT, `create-done-${width}.png`) });
      const body = rpcs(log, 'inquiry_admin_create')[0].body;
      assert.deepEqual(body, {
        p_values: {
          center_id: 'songdo', kind: 'consult', student_name: '전화예약', school: '', grade: '유치부(7세)', parent_phone: '01022223333', privacy_verbal: true,
          preferred_date: nextDow(6), preferred_time: '토요일 오후', message: '관심 분야: 수학 교과', method: 'phone',
        },
        p_full_ok: false,
      });
      await detail.getByRole('button', { name: '닫기' }).click();
      await page.locator('.adm-card', { hasText: '전화예약' }).waitFor();
      // 목록 카드에도 상세 창과 같은 "관리자가 넣음 (넣은 사람)"(첫 채점 권고 7)
      assert.ok((await page.locator('.adm-card', { hasText: '전화예약' }).locator('.adm-card__meta').allTextContents()).includes(`관리자가 넣음 (${MANAGER.name})`), `${width}: 카드에 관리자가 넣음`);
      // 글자 찾기 중인 카드에도(묶음이 있을 때 그 칸을 더 읽음, 다듬기 9차 2)
      await page.locator('[data-find-text]').fill('전화예약');
      await page.locator('[data-find-submit]').click();
      await page.locator('.adm-count', { hasText: '1' }).first().waitFor();
      assert.ok((await page.locator('.adm-card', { hasText: '전화예약' }).locator('.adm-card__meta').allTextContents()).includes(`관리자가 넣음 (${MANAGER.name})`), `${width}: 찾기 카드에 관리자가 넣음`);
    });
  }

  // 관리자 점검 1220 나-2: 직접 넣기 희망 시간 칸은 고른 날짜 · 센터에 맞는 시간만(방문자 예약 양식과 같은 규칙 timeChoices)
  for (const width of [360, 1280]) {
    await scenario(`예약 고치기 직접 넣기 ${width}px 점검1220 나-2: 희망 시간은 고른 날짜에 맞는 것만 — 토요일 · 평일 · 일요일 · 정기 휴무일, 맞지 않게 되면 비움`, async () => {
      const page = await newPage(width);
      await mock(page, ref, { admin: MANAGER, tables: bundleTables() });
      dialogs(page);
      await openList(page, base);
      await page.locator('[data-create-open]').click();
      const dlg = page.locator('dialog[open][data-create-dialog]');
      await dlg.getByLabel('상담', { exact: true }).check();
      const time = dlg.getByLabel('희망 시간');
      /** 보이고 고를 수 있는 희망 시간(첫 줄 "희망 시간을 고르세요" 빼고) */
      const offered = () => time.evaluate((s) => [...s.options].filter((o) => o.value && !o.disabled && !o.hidden).map((o) => o.value));
      const ALL = ['평일 14:00–16:00', '평일 16:00–18:00', '평일 18:00–20:00', '토요일 오전', '토요일 오후'];
      assert.deepEqual(await offered(), ALL, '날짜를 고르기 전에는 모두');
      await dlg.getByLabel('희망 날짜').fill(nextDow(6));
      await page.waitForFunction(() => [...document.querySelectorAll('dialog[open][data-create-dialog] option')].some((o) => o.hidden));
      assert.deepEqual(await offered(), ['토요일 오전', '토요일 오후'], '토요일');
      await dlg.getByLabel('희망 날짜').fill(nextDow(2));
      assert.deepEqual(await offered(), ['평일 14:00–16:00', '평일 16:00–18:00', '평일 18:00–20:00'], '화요일');
      await time.selectOption('평일 16:00–18:00');
      if (width === 360) await page.screenshot({ path: path.join(OUT, `create-time-weekday-${width}.png`) });
      // 토요일로 바꾸면 맞지 않는 평일 시간은 비운다(보낼 때 다시 고르게)
      await dlg.getByLabel('희망 날짜').fill(nextDow(6));
      assert.equal(await time.inputValue(), '');
      assert.deepEqual(await offered(), ['토요일 오전', '토요일 오후']);
      // 일요일 · 송도 정기 휴무(가짜 자료 — 월요일)는 고를 시간이 없다
      await dlg.getByLabel('희망 날짜').fill(nextDow(0));
      assert.deepEqual(await offered(), [], '일요일');
      await dlg.getByLabel('희망 날짜').fill(nextDow(1));
      assert.deepEqual(await offered(), [], '정기 휴무 월요일');
    });
  }

  await scenario('예약 고치기 직접 넣기 360px: 적은 것이 있으면 닫기 전에 묻기 — [취소]면 창 그대로, 빈 창은 바로 닫힘', async () => {
    const page = await newPage(360);
    const log = await mock(page, ref, { admin: MANAGER, tables: bundleTables() });
    const seen = dialogs(page, [false, true]);
    await openList(page, base);
    await page.locator('[data-create-open]').click();
    const dlg = page.locator('dialog[open][data-create-dialog]');
    await dlg.waitFor();
    await dlg.locator('[data-create-cancel]').click();
    await dlg.waitFor({ state: 'detached' });
    assert.equal(seen.length, 0, '빈 창인데 물음');
    await page.locator('[data-create-open]').click();
    await dlg.waitFor();
    await dlg.getByLabel('학생 이름').fill('쓰다만');
    await dlg.locator('[data-create-cancel]').click();
    await page.waitForTimeout(50);
    assert.equal(seen.length, 1);
    assert.equal(await dlg.isVisible(), true, '[취소]인데 닫힘');
    await page.keyboard.press('Escape');
    await dlg.waitFor({ state: 'detached' });
    assert.equal(seen.length, 2);
    assert.equal(rpcs(log, 'inquiry_admin_create').length, 0);
  });

  await scenario('예약 고치기 360px 묶음 없는 DB: 두 단추만 준비 중(누를 수 없음) · 상태 바꾸기는 그대로', async () => {
    const page = await newPage(360);
    const t = fakeTables();
    const log = await mock(page, ref, { admin: MANAGER, tables: t });
    dialogs(page);
    await openList(page, base);
    const open = page.locator('[data-create-open]');
    await page.locator('[data-create-not-ready]:not([hidden])').waitFor();
    assert.equal(await open.isDisabled(), true);
    const dialog = await openCard(page, '가짜학생');
    await dialog.locator('[data-edit-not-ready]:not([hidden])').getByText(TEXT.notReady).waitFor();
    assert.equal(await dialog.locator('[data-edit-open]').isDisabled(), true);
    // 접수한 곳 줄은 칸이 없는 DB 에서 없다
    assert.equal(await dialog.getByText('접수한 곳').count(), 0);
    await dialog.getByRole('button', { name: '연락함' }).click();
    await dialog.locator('[data-status-done]').waitFor();
    assert.equal(log.filter((l) => l.method === 'PATCH' && l.table === 'inquiries').length, 1);
    await dialog.evaluate((d) => d.scrollTo(0, d.scrollHeight));
    await checkScreen(page, '예약 상세(고치기 준비 중) 360', 360);
    await page.screenshot({ path: path.join(OUT, 'not-ready-360.png') });
  });

  await scenario('예약 고치기 360px 여러 센터 관리자(송도 · 청라): 맡은 센터 예약에만 고치기 · 넣기 센터 칸은 맡은 센터만', async () => {
    const page = await newPage(360);
    const t = bundleTables();
    t.admin_centers = [{ admin_id: TWO.id, center_id: 'cheongna' }];
    t.inquiries.push(
      { ...t.inquiries[0], id: 'inq-c', center_id: 'cheongna', student_name: '가짜청라' },
      { ...t.inquiries[0], id: 'inq-b', center_id: 'baegot', student_name: '가짜배곧' },
    );
    const log = await mock(page, ref, { admin: { ...TWO, center_ids: ['songdo', 'cheongna'] }, tables: t });
    dialogs(page);
    await openList(page, base);
    let dialog = await openCard(page, '가짜청라');
    const form = await openEdit(dialog);
    // 학교 칸도 넣기 양식처럼 (필수) 표시(유치부만 비워도 됨 — 안내 글)
    assert.match(await form.locator('label', { hasText: '학교' }).innerText(), /\(필수\)/);
    // 유치부를 고르면 방문자 양식처럼 "유치원 (선택)", 되돌리면 "학교 (필수)"(PR #260 재채점 권고 1)
    const schoolLabel = form.locator('.adm-field > label').filter({ hasText: /^(학교|유치원)/ });
    const g0 = await form.getByLabel('학년').inputValue();
    // 도움말 "유치부(7세)는 비워도 됩니다."는 넣기 양식처럼 유치부일 때만(PR #265 채점 권고 3)
    const kinderHelp = form.getByText('유치부(7세)는 비워도 됩니다.');
    assert.equal(await kinderHelp.isVisible(), false, '유치부가 아닌데 도움말이 보임');
    await form.getByLabel('학년').selectOption('유치부(7세)');
    assert.equal((await schoolLabel.innerText()).replace(/\s+/g, ' ').trim(), '유치원 (선택)');
    assert.equal(await kinderHelp.isVisible(), true);
    await form.getByLabel('학년').selectOption(g0);
    assert.equal((await schoolLabel.innerText()).replace(/\s+/g, ' ').trim(), '학교 (필수)');
    assert.equal(await kinderHelp.isVisible(), false);
    await form.getByLabel('학교').fill('청라중');
    await form.locator('[data-edit-save]').click();
    await page.locator('dialog[open] [data-detail-notice]').waitFor();
    assert.equal(rpcs(log, 'inquiry_admin_update')[0].body.p_id, 'inq-c');
    await page.locator('dialog[open]').getByRole('button', { name: '닫기' }).click();
    // 맡지 않은 센터 줄(가짜 DB 가 거르지 않아 섞여 나온 줄)에는 단추가 없다
    dialog = await openCard(page, '가짜배곧');
    assert.equal(await dialog.locator('[data-edit-block]').count(), 0);
    await dialog.getByRole('button', { name: '닫기' }).click();
    await page.locator('[data-create-open]').click();
    const dlg = page.locator('dialog[open][data-create-dialog]');
    await dlg.waitFor();
    assert.deepEqual(await dlg.getByLabel('센터').locator('option').allTextContents(), ['센터를 고르세요', '송도센터', '청라센터']);
  });

  // 화면 통일 점검 1219 가5: [새 예약 직접 넣기] · [예약 내용 고치기]의 칸 이름 차례 = 방문자 /reserve/ 칸 이름 차례(종류마다, 같은 미리보기 빌드에서 읽음)
  await scenario('예약 고치기 360px 칸 차례: 직접 넣기 · 고치기 = 방문자 /reserve/(진단 테스트 · 상담 · 설명회 참석) · 일정 칸 이름 "설명회·간담회·행사 선택"', async () => {
    const norm = (s) => s.replace(/\((필수|선택)\)/g, '').replace(/\s+/g, ' ').trim();
    const shown = async (loc, sel) => (await loc.locator(sel).evaluateAll((ls) => ls.filter((l) => l.getClientRects().length > 0).map((l) => l.textContent))).map(norm);
    const page = await newPage(360);
    const t = bundleTables();
    t.admin_centers = [{ admin_id: TWO.id, center_id: 'cheongna' }];
    await mock(page, ref, { admin: { ...TWO, center_ids: ['songdo', 'cheongna'] }, tables: t });
    dialogs(page);
    // 방문자 /reserve/
    await page.goto(`${base}/reserve/`);
    const vform = page.locator('[data-booking-form]').first();
    const visitor = {};
    for (const kind of ['test', 'consult', 'event']) {
      await vform.locator('[name="kind"]').selectOption(kind);
      visitor[kind] = await shown(vform, '.bf-label');
    }
    const person = ['학생 이름', '학교', '학년', '학부모 연락처'];
    assert.deepEqual(visitor.test, ['예약 종류', '센터', '과목', ...person, '희망 날짜', '희망 시간', '관심 분야']);
    assert.deepEqual(visitor.consult, ['예약 종류', '센터', '상담 방식', ...person, '희망 날짜', '희망 시간', '관심 분야']);
    assert.deepEqual(visitor.event, ['예약 종류', '센터', '설명회·간담회·행사 선택', ...person]);
    // 관리자 [새 예약 직접 넣기]: 방문자 칸은 같은 차례, 더한 칸은 구두 안내 체크 하나뿐
    await openList(page, base);
    await page.locator('[data-create-open]').click();
    const dlg = page.locator('dialog[open][data-create-dialog]');
    await dlg.waitFor();
    const FIELD = '.adm-field > label, .adm-fieldset > legend';
    for (const [kind, radio] of [['test', '진단 테스트'], ['consult', '상담'], ['event', '설명회·간담회·행사 참석']]) {
      await dlg.getByLabel(radio, { exact: true }).check();
      const admin = await shown(dlg, FIELD);
      assert.deepEqual(admin.filter((l) => visitor[kind].includes(l)), visitor[kind], `직접 넣기 ${kind}: ${admin.join(' > ')}`);
      assert.equal(admin.filter((l) => !visitor[kind].includes(l)).length, 1, `직접 넣기 ${kind} 더한 칸: ${admin.join(' > ')}`);
      if (kind === 'test') await page.screenshot({ path: path.join(OUT, 'order-create-test-360.png'), fullPage: false });
    }
    await dlg.locator('[data-create-cancel]').click();
    // 관리자 [예약 내용 고치기]: 종류 · 센터 · 관심 분야는 고치지 않는다 — 나머지가 방문자와 같은 차례
    for (const [kind, name] of [['test', '가짜학생'], ['consult', '가짜둘'], ['event', '가짜셋']]) {
      const dialog = await openCard(page, name);
      const form = await openEdit(dialog);
      const want = visitor[kind].filter((l) => !['예약 종류', '센터', '관심 분야'].includes(l));
      assert.deepEqual(await shown(form, FIELD), want, `고치기 ${kind}`);
      if (kind === 'test') await page.screenshot({ path: path.join(OUT, 'order-edit-test-360.png'), fullPage: false });
      await page.locator('dialog[open]').getByRole('button', { name: '닫기', exact: true }).click();
      await page.locator('dialog[open]').waitFor({ state: 'detached' }).catch(() => {});
    }
  });
}
