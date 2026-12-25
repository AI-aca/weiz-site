/**
 * 하루 따라가기 2026-12-25 둘째(하루 줄기 4차) — 계정 · 센터 정보 · 직접 넣은 예약 · 설명회 자리 · 활동 로그 · 실적 인쇄에서 찾은 것. 가짜 응답, 실제 DB · AI 없음.
 * admin-mock.e2e.mjs 가 같은 미리보기 서버 · 브라우저로 이어서 부른다. 일부만: ONLY=줄기4차. 장면마다 창을 닫는다.
 *   ① 열어 둔 화면에서 권한이 거두어짐: 저장했다고도, 지워졌다고도 하지 않고 까닭을 말한다(센터 정보 · 메모 · 상태 · 글 지우기 — 사진 · 첨부도 지우지 않음)
 *   ② 비활성화된 계정: 빈 목록 대신 까닭 · 로그인에서 막혀 돌아와도 "취소했습니다"가 아니다   ③ 역할을 총괄로 눌렀다 되돌려도 고른 센터가 남음
 *   ④ 센터 정보: 고친 칸만 보냄 · 겹치면 먼저 알림 · 저장하지 않고 떠나면 묻기 · 숫자만 적은 전화는 하이픈 꼴
 *   ⑤ 적던 메모 · 고치던 예약이 창을 닫을 때 말없이 사라지지 않음   ⑥ 취소하면 "고른 설명회" 줄의 신청 수도 바뀜   ⑦ 실적 인쇄: 글자를 가리던 상자 없음
 */
import assert from 'node:assert/strict';
import path from 'node:path';
import { FAKE_RESULT_ENTRIES } from '../../../../verify/fake-data.mjs';
import { MANAGER, OWNER, ROOT, checkScreen, mock } from './mock.mjs';
import { fixTables, seatCounts } from './admin-fix2.e2e.mjs';

const OUT = path.join(ROOT, 'reports', 'admin-mock');
const shot = (page, name) => page.screenshot({ path: path.join(OUT, `walk2-${name}.png`) });
const settle = (page) => page.waitForTimeout(500);
const JSON_HEADERS = { 'access-control-allow-origin': '*' };
const card = (page, name) => page.locator('.adm-card--button', { hasText: name });
const saves = (log, table) => log.filter((l) => l.method === 'PATCH' && l.table === table);
const TWO = { ...MANAGER, id: '00000000-0000-0000-0000-0000000000a2', name: '두센터 실장', email: 'two@example.test' };

/** 권한 거두기: off() 뒤에는 자기 계정 줄이 비활성이고 고치기 · 지우기가 오류 없이 0줄이다(실제 RLS 처럼) */
async function revoke(page, log, admin = MANAGER) {
  let gone = false;
  await page.route(/\/rest\/v1\/admins\?/, (r) => (gone ? r.fulfill({ headers: JSON_HEADERS, json: [{ id: admin.id, name: admin.name, role: admin.role, center_id: admin.center_id, is_active: false }] }) : r.fallback()));
  await page.route(/\/rest\/v1\/(?:centers|inquiries|posts|result_entries)\?/, (r) => {
    const m = r.request().method();
    if (!gone || (m !== 'PATCH' && m !== 'DELETE')) return r.fallback();
    log.push({ method: m, table: new URL(r.request().url()).pathname.split('/').pop(), search: '', body: null });
    return new URL(r.request().url()).searchParams.has('select') ? r.fulfill({ headers: JSON_HEADERS, json: [] }) : r.fulfill({ status: 204, headers: JSON_HEADERS, body: '' });
  });
  return () => (gone = true);
}
const LOST = /이 계정은 비활성화되어 저장하지 못했습니다\. 총괄 관리자에게 문의하세요/;

export async function dayWalk2Scenarios({ scenario, newPage, ref, base }) {
  const centersOf = () => fixTables().centers.map((c) => ({ ...c, phone: c.id === 'songdo' ? '032-111-2222' : c.phone, subjects: ['math', 'science'], closed_weekdays: [] }));
  const openCenter = async (page, o = {}) => {
    const tables = { centers: centersOf(), ...o.tables };
    const log = await mock(page, ref, { admin: MANAGER, ...o, tables });
    await page.goto(`${base}/admin/center/`);
    await page.getByRole('button', { name: '센터 정보 저장' }).waitFor();
    return { log, tables, row: tables.centers.find((c) => c.id === 'songdo') };
  };
  const phone = (page) => page.locator('main input[type="tel"]').first();
  const saveCenter = (page) => page.getByRole('button', { name: '센터 정보 저장' }).click();
  const said = async (page) => (await page.locator('main').innerText()) + (await page.locator('.adm-toast').allInnerTexts()).join(' ');

  for (const width of [360, 1280]) {
    await scenario(`줄기4차 ① ${width}px 열어 둔 센터 정보에서 권한이 거두어짐: 저장했다고 하지 않고 까닭을 말한다`, async () => {
      const page = await newPage(width);
      const { log } = await openCenter(page);
      const off = await revoke(page, log);
      await phone(page).fill('032-111-3333');
      off();
      await saveCenter(page);
      await settle(page);
      const text = await said(page);
      assert.doesNotMatch(text, /센터 정보를 저장했습니다/, '저장되지 않았는데 저장했다고 함');
      assert.match(text, LOST);
      assert.equal(await phone(page).inputValue(), '032-111-3333', '적은 값이 사라짐');
      await checkScreen(page, `권한 거둠 센터 정보 ${width}`, width);
      await shot(page, `revoked-center-${width}`);
      await page.context().close();
    });

    await scenario(`줄기4차 ④ ${width}px 센터 정보: 그 사이 다른 관리자가 바꾼 전화를 옛 번호로 되돌리지 않고, 같은 칸이면 먼저 알린다`, async () => {
      const page = await newPage(width);
      const { log, row } = await openCenter(page);
      const hours = page.getByLabel('운영시간').first();
      row.phone = '032-999-0000';
      await hours.fill('월–토 14:00–22:00 운영 (일 휴무)');
      await saveCenter(page);
      await settle(page);
      assert.equal(row.phone, '032-999-0000', '다른 관리자가 바꾼 전화가 옛 번호로 되돌아감');
      assert.deepEqual(Object.keys(saves(log, 'centers').at(-1).body), ['hours']);
      assert.equal(await phone(page).inputValue(), '032-999-0000');
      assert.match(await page.locator('[data-center-note]').innerText(), /그 사이 다른 관리자가 바꾼 칸\(.*전화.*\)은 그대로 두고/);
      row.phone = '032-888-0000';
      await phone(page).fill('032-777-0000');
      await saveCenter(page);
      await settle(page);
      assert.equal(row.phone, '032-888-0000', '묻지 않고 덮어씀');
      assert.match(await said(page), /다른 관리자가 바꾼 칸이 있어 아직 저장하지 않았습니다.*"032-888-0000"/);
      assert.equal(await page.locator('.adm-toast:visible').count(), 0, '저장하지 않았는데 앞서 뜬 "저장했습니다" 알림이 남음');
      await checkScreen(page, `센터 정보 겹침 ${width}`, width);
      await shot(page, `center-clash-${width}`);
      await saveCenter(page);
      await settle(page);
      assert.equal(row.phone, '032-777-0000', '한 번 더 눌렀는데 저장되지 않음');
      await page.context().close();
    });
  }

  await scenario('줄기4차 ① 360px 열어 둔 예약에서 권한이 거두어짐: 메모 · 상태가 저장된 것처럼도, 지워진 것처럼도 말하지 않는다', async () => {
    const page = await newPage(360);
    const t = fixTables();
    const log = await mock(page, ref, { admin: MANAGER, tables: t, counts: seatCounts(t) });
    const off = await revoke(page, log);
    await page.goto(`${base}/admin/inquiries/`);
    await card(page, '가짜학생').click();
    const dlg = page.locator('dialog[open]');
    await dlg.locator('textarea').fill('[가짜] 내일 다시 전화');
    off();
    await dlg.getByRole('button', { name: '메모 저장' }).click();
    await settle(page);
    assert.equal(await page.getByText('메모를 저장했습니다.').locator('visible=true').count(), 0, '저장되지 않은 메모를 저장했다고 함');
    assert.match(await dlg.locator('[data-memo-error]').innerText(), LOST);
    await dlg.locator('.adm-chip', { hasText: '연락함' }).click();
    await settle(page);
    const status = await dlg.locator('[data-status-error]').innerText();
    assert.doesNotMatch(status, /지워진|지워졌/, `지워졌다고 함: ${status}`);
    assert.match(status, LOST);
    await checkScreen(page, '권한 거둠 예약 360', 360);
    await shot(page, 'revoked-inquiry-360');
    await page.context().close();
  });

  await scenario('줄기4차 ① 360px 열어 둔 글에서 권한이 거두어진 뒤 지우기: 지웠다고 하지 않고, 글의 사진도 지우지 않는다', async () => {
    const page = await newPage(360);
    const image = `${process.env.PUBLIC_SUPABASE_URL}/storage/v1/object/public/media/songdo/posts/fake-1.jpg`;
    const row = { id: 8, type: 'story', center_id: 'songdo', category: '센터 이모저모', title: '[가짜] 임시저장 글', status: 'draft', pinned: false, published_at: null, updated_at: '2026-11-22T00:00:00Z', body: `본문\n\n![가짜 사진](${image})`, images: [image], attachments: [], cover_url: image, consent_confirmed: false };
    const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [row] } });
    const off = await revoke(page, log);
    await page.goto(`${base}/admin/stories/#edit-8`);
    const del = page.getByRole('button', { name: '지우기', exact: true });
    await del.waitFor();
    off();
    await del.click();
    await settle(page);
    assert.ok(log.some((l) => l.method === 'DELETE' && l.table === 'posts'));
    assert.equal(log.filter((l) => l.method === 'DELETE' && l.table === 'storage').length, 0, '글은 남았는데 사진을 지움');
    const text = await said(page);
    assert.doesNotMatch(text, /지웠습니다/);
    assert.match(text, LOST);
    await page.context().close();
  });

  await scenario('줄기4차 ① 360px 열어 둔 합격 실적에서 권한이 거두어진 뒤 숨기기: 다른 곳에서 바뀐 것처럼 말하지 않고 까닭을 말한다', async () => {
    const page = await newPage(360);
    const log = await mock(page, ref, { admin: MANAGER, tables: { result_entries: structuredClone(FAKE_RESULT_ENTRIES), result_settings: [] } });
    const off = await revoke(page, log);
    await page.goto(`${base}/admin/results/`);
    const hide = page.locator('[data-row-action="unpublish"]').first();
    await hide.waitFor();
    off();
    page.removeAllListeners('dialog');
    page.on('dialog', (d) => void d.accept());
    await hide.click();
    await settle(page);
    assert.match(await said(page), LOST);
    await page.context().close();
  });

  await scenario('줄기4차 ② 360px 비활성화된 계정: 빈 목록이 아니라 까닭 · Google 로그인이 막혀 돌아오면 "취소"라고 하지 않는다', async () => {
    const page = await newPage(360);
    const log = await mock(page, ref, { admin: MANAGER, tables: { inquiries: [] } });
    const off = await revoke(page, log);
    off();
    await page.goto(`${base}/admin/inquiries/`);
    await settle(page);
    assert.match(await said(page), /비활성화된 계정입니다/, '비활성화된 계정에 빈 목록을 보임');
    await page.getByRole('button', { name: '로그아웃' }).first().waitFor();
    await checkScreen(page, '비활성 계정 360', 360);
    await shot(page, 'disabled-360');
    await page.context().close();
    const login = await newPage(360);
    await mock(login, ref, { admin: null, oauth: { id: MANAGER.id, email: MANAGER.email }, oauthError: { error: 'access_denied', error_code: 'user_banned', error_description: 'User is banned' } });
    await login.goto(`${base}/admin/login/`);
    await login.getByRole('button', { name: /Google/ }).click();
    await settle(login);
    const text = await login.locator('body').innerText();
    assert.doesNotMatch(text, /취소했습니다/, '막힌 계정에 취소했다고 함');
    assert.match(text, /비활성/);
    await login.context().close();
  });

  await scenario('줄기4차 ③ 1280px 관리자 계정: 역할을 총괄로 바꿨다가 센터 관리자로 되돌리면 고른 두 센터가 그대로', async () => {
    const page = await newPage(1280);
    await mock(page, ref, {
      admin: OWNER,
      functions: {
        list: () => ({
          multi_center: true,
          admins: [{ id: TWO.id, email: TWO.email, name: TWO.name, role: 'manager', center_id: 'songdo', center_ids: ['songdo', 'cheongna'], is_active: true, is_master: false }],
          pending: [],
          pre: [],
          requests: [],
          approvals: [],
        }),
      },
    });
    await page.goto(`${base}/admin/accounts/`);
    const one = page.locator(`[data-admin-card="${TWO.email}"]`);
    await one.waitFor();
    const on = () => one.locator('[data-acc-centers] input:checked').evaluateAll((els) => els.map((e) => e.value));
    assert.deepEqual(await on(), ['songdo', 'cheongna']);
    const role = one.locator('select').first();
    await role.selectOption('owner');
    await role.selectOption('manager');
    assert.deepEqual(await on(), ['songdo', 'cheongna'], '역할을 눌러 본 것만으로 맡은 센터가 지워짐');
    await page.context().close();
  });

  await scenario('줄기4차 ④ 360px 센터 정보: 숫자만 적은 전화는 하이픈 꼴로 · 바꾼 것이 없으면 보내지 않음 · 저장하지 않고 떠나면 묻는다', async () => {
    const page = await newPage(360);
    const { log } = await openCenter(page);
    await saveCenter(page);
    await settle(page);
    assert.equal(saves(log, 'centers').length, 0, '바꾼 것이 없는데 저장을 보냄');
    assert.match(await page.locator('[data-center-note]').innerText(), /바꾼 것이 없습니다/);
    await phone(page).fill('0321114444');
    await saveCenter(page);
    await settle(page);
    assert.equal(saves(log, 'centers').at(-1).body.phone, '032-111-4444');
    assert.equal(await phone(page).inputValue(), '032-111-4444');
    const asked = [];
    page.removeAllListeners('dialog');
    page.on('dialog', (d) => {
      asked.push(d.type());
      void d.accept();
    });
    await phone(page).fill('032-111-5555');
    await page.goto(`${base}/admin/`);
    assert.deepEqual(asked, ['beforeunload'], '저장하지 않은 칸이 말없이 사라짐');
    await page.context().close();
  });

  await scenario('줄기4차 ⑤ 360px 예약 상세: 저장하지 않은 메모는 닫을 때 알리고 다시 열면 남아 있음 · 고치던 칸은 닫기 전에 묻는다', async () => {
    const page = await newPage(360);
    const t = fixTables();
    await mock(page, ref, { admin: MANAGER, tables: t, counts: seatCounts(t) });
    const asked = [];
    let answer = false;
    page.removeAllListeners('dialog');
    page.on('dialog', (d) => {
      asked.push(d.message());
      void (answer ? d.accept() : d.dismiss());
    });
    await page.goto(`${base}/admin/inquiries/`);
    await card(page, '가짜학생').click();
    const dlg = page.locator('dialog[open]');
    await dlg.locator('textarea').fill('[가짜] 목요일 뒤에 통화');
    await dlg.getByRole('button', { name: '닫기', exact: true }).click();
    await settle(page);
    assert.match(await said(page), /적던 메모를 저장하지 않았습니다/, '적던 메모가 말없이 사라짐');
    await shot(page, 'memo-left-360');
    await card(page, '가짜학생').click();
    assert.equal(await dlg.locator('textarea').inputValue(), '[가짜] 목요일 뒤에 통화');
    await dlg.locator('textarea').fill('');
    await dlg.locator('[data-edit-open]').click();
    await dlg.locator('[data-edit-form] input[type="tel"]').first().fill('010-0000-9999');
    await dlg.getByRole('button', { name: '닫기', exact: true }).click();
    await settle(page);
    assert.equal(await dlg.count(), 1, '고치던 칸을 묻지 않고 닫음');
    assert.match(asked.at(-1), /고친 예약 내용을 버리고 닫을까요/);
    answer = true;
    await dlg.getByRole('button', { name: '닫기', exact: true }).click();
    await settle(page);
    assert.equal(await dlg.count(), 0);
    await page.context().close();
  });

  await scenario('줄기4차 ⑤ 1280px 메모: 그 사이 다른 관리자가 적은 메모를 덮어쓰지 않고 먼저 보여 준다(창을 닫았다 열어도)', async () => {
    const page = await newPage(1280);
    const t = fixTables();
    const log = await mock(page, ref, { admin: MANAGER, tables: t, counts: seatCounts(t) });
    await page.goto(`${base}/admin/inquiries/`);
    await card(page, '가짜학생').click();
    const dlg = page.locator('dialog[open]');
    await dlg.locator('textarea').fill('[가짜] 내 메모');
    const row = t.inquiries.find((r) => r.student_name === '가짜학생');
    row.admin_memo = '[가짜] 다른 관리자가 통화함';
    await dlg.getByRole('button', { name: '메모 저장' }).click();
    await settle(page);
    assert.deepEqual(saves(log, 'inquiries').map((s) => s.body), [], '다른 관리자의 메모를 보이지 않고 덮어쓰는 저장을 보냄');
    assert.equal(row.admin_memo, '[가짜] 다른 관리자가 통화함', '다른 관리자의 메모를 덮어씀');
    assert.match(await dlg.locator('[data-memo-error]').innerText(), /다른 관리자가 메모를 바꿨습니다.*다른 관리자가 통화함/);
    await checkScreen(page, '메모 겹침 1280', 1280);
    await shot(page, 'memo-clash-1280');
    // 겹쳤다는 안내를 보고 닫았다 다시 열어도 남이 적은 메모를 다시 보여 준다
    await dlg.getByRole('button', { name: '닫기', exact: true }).click();
    await settle(page);
    await card(page, '가짜학생').click();
    assert.equal(await dlg.locator('textarea').inputValue(), '[가짜] 내 메모');
    assert.match(await dlg.locator('[data-memo-restored]').innerText(), /지금 서버 메모: "\[가짜\] 다른 관리자가 통화함"/, '다시 열면 남이 적은 메모를 볼 곳이 없음');
    await dlg.getByRole('button', { name: '메모 저장' }).click();
    await settle(page);
    assert.equal(row.admin_memo, '[가짜] 내 메모');
    await page.context().close();
  });

  await scenario('줄기4차 ⑥ 360px 설명회를 골라 둔 예약함: 한 명을 취소하면 "고른 설명회" 줄의 신청 수도 바뀐다', async () => {
    const page = await newPage(360);
    const t = fixTables();
    await mock(page, ref, { admin: MANAGER, tables: t, counts: seatCounts(t) });
    await page.goto(`${base}/admin/inquiries/?event=ev-1`);
    const seat = page.locator('[data-event-seat]');
    await seat.filter({ hasText: '정원 30명 중 3명' }).waitFor();
    await card(page, '가짜참가일').click();
    await page.locator('dialog[open] .adm-chip', { hasText: '취소' }).first().click();
    await settle(page);
    assert.match(await page.locator('[data-detail-seat]').innerText(), /정원 30명 중 2명/, '예약 창 안의 자리 줄이 옛 신청 수');
    await page.keyboard.press('Escape');
    await settle(page);
    assert.match(await seat.innerText(), /정원 30명 중 2명/, '취소했는데 옛 신청 수');
    await page.context().close();
  });

  await scenario('줄기4차 ⑦ 1280px 합격 실적 인쇄: 건너뛰기 상자가 찍히지 않고, 어두운 띠의 바탕색이 함께 찍힌다', async () => {
    const page = await newPage(1280);
    await mock(page, ref, { admin: null });
    await page.goto(`${base}/results/`);
    await page.emulateMedia({ media: 'print' });
    const got = await page.evaluate(() => ({ skip: getComputedStyle(document.querySelector('.skip-link')).display, color: getComputedStyle(document.querySelector('.res')).printColorAdjust, scope: getComputedStyle(document.querySelector('[data-scope-link][aria-current="page"]')).printColorAdjust }));
    assert.deepEqual(got, { skip: 'none', color: 'exact', scope: 'exact' });
    await page.context().close();
  });
}
