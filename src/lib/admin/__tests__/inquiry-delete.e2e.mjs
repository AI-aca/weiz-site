/**
 * 예약 완전 삭제(Item 160 2단계 — ../inquiry-delete.ts · ../submissions.ts remove) 가짜 응답 시험. 1단계 숨기기는 inquiry-hide.e2e.mjs. 실제 DB 에 닿지 않는다.
 * admin-mock.e2e.mjs 가 같은 미리보기 서버 · 브라우저로 이어서 부른다(CI 의 admin-mock 단계). 일부만: ONLY=예약 지우기.
 * 자료는 scripts/admin-audit/screens.mjs 의 [가짜] 예약(가짜학생 · 가짜둘 …)만 쓴다.
 * DB 두 상태를 모두 본다: 지금 정책 inq_manage(센터 관리자도 자기 센터 지우기 허용 — mock 기본) · 묶음 ID 적용 뒤(지우기는 총괄만 — inquiryDelete 규칙).
 * 화면 규칙 'center'(센터 관리자도 지움)는 빌드에 들어간 상수가 'owner' 라 화면 시험은 기본값만 보고, 'center' 는 단위 시험(inquiry-delete.test.ts)이 본다.
 */
import assert from 'node:assert/strict';
import { MANAGER, OWNER, checkScreen, mock } from './mock.mjs';
import { tables } from '../../../../scripts/admin-audit/screens.mjs';

// 확인 창: 이름 · 접수 일시(한국 시간) · "되돌릴 수 없습니다"
const RECEIVED = { 가짜학생: '2026. 11. 29. 10:00' };
const CONFIRM = (name) => `${name} 님의 예약(접수 ${RECEIVED[name]})을 완전히 지웁니다.\n되돌릴 수 없습니다.`;
const AFTER_ID = (a) => a.role === 'owner';

/** 확인 창을 answers 차례로 답하고(true 수락 · false 취소) 글을 모은다 — newPage 의 자동 수락을 끈다 */
function dialogs(page, answers) {
  const seen = [];
  page.removeAllListeners('dialog');
  page.on('dialog', (d) => {
    seen.push({ type: d.type(), message: d.message() });
    void (answers.length && answers.shift() === false ? d.dismiss() : d.accept());
  });
  return seen;
}

const countText = (page) => page.locator('.adm-count').textContent();
const deletes = (log) => log.filter((l) => l.method === 'DELETE' && l.table === 'inquiries');

async function openDetail(page, base, name) {
  await page.goto(`${base}/admin/inquiries/`);
  await page.locator('.adm-card').first().waitFor();
  await page.locator('.adm-card', { hasText: name }).click();
  const dialog = page.locator('dialog[open]');
  await dialog.waitFor();
  return dialog;
}

export async function inquiryDeleteScenarios({ scenario, newPage, ref, base }) {
  for (const width of [360, 1280]) {
    await scenario(`예약 지우기 ${width}px 총괄 관리자: 상세 맨 아래 작은 단추 → 취소하면 그대로 → 확인하면 목록 · 건수가 줄고 알림`, async () => {
      const page = await newPage(width);
      const t = tables();
      const log = await mock(page, ref, { admin: OWNER, tables: t });
      const seen = dialogs(page, [false, true]);
      const dialog = await openDetail(page, base, '가짜학생');
      const before = await countText(page);
      assert.equal(before, `${t.inquiries.length}건`);

      // 맨 아래: 상세(.adm-detail)의 마지막 칸이고, 작은 단추(adm-btn--small) · 위험 색(adm-btn--danger)
      const btn = dialog.getByRole('button', { name: '완전히 지우기' });
      assert.equal(await btn.count(), 1);
      assert.equal(await dialog.locator('.adm-detail > :last-child [data-delete-row]').count(), 1, '지우기 단추가 상세 맨 아래가 아님');
      assert.match((await btn.getAttribute('class')) ?? '', /adm-btn--small/);
      assert.match((await btn.getAttribute('class')) ?? '', /adm-btn--danger/);
      await checkScreen(page, `예약 상세(지우기 단추) ${width}`, width);

      await btn.click();
      await page.waitForTimeout(100);
      assert.deepEqual(seen, [{ type: 'confirm', message: CONFIRM('가짜학생') }]);
      assert.equal(deletes(log).length, 0, '취소했는데 지우기 요청');
      assert.equal(await dialog.isVisible(), true, '취소했는데 창이 닫힘');

      await btn.click();
      await page.locator('dialog[open]').waitFor({ state: 'detached' });
      await page.locator('[data-admin-toast]', { hasText: '가짜학생 님의 예약을 완전히 지웠습니다.' }).waitFor();
      await page.locator('.adm-card', { hasText: '가짜학생' }).waitFor({ state: 'detached' });
      assert.equal(await countText(page), `${t.inquiries.length}건`);
      assert.equal(t.inquiries.length, 4, '표에서 한 줄만 빠져야 함');
      assert.equal(await page.locator('.adm-card').count(), 4);
      const del = deletes(log);
      assert.equal(del.length, 1);
      assert.match(del[0].search, /id=eq\.inq-1/);
      assert.match(del[0].search, /select=id/);
      // 지운 카드 대신 건수 줄로 초점
      // 창의 open 이 빠진 뒤 닫힘 이벤트가 와서 초점을 옮긴다 — 잠시 기다려 본다(어디 있는지 글로 남김)
      await page.waitForFunction(() => document.activeElement?.classList.contains('adm-count'), null, { timeout: 3000 }).catch(() => null);
      assert.equal(await page.evaluate(() => document.activeElement?.classList.contains('adm-count')), true, `지운 뒤 초점: ${await page.evaluate(() => document.activeElement?.outerHTML.slice(0, 80))}`);
      await checkScreen(page, `예약 지운 뒤 ${width}`, width);
    });
  }

  await scenario('예약 지우기 360px 센터 관리자: 총괄 관리자만이라 상세에 완전 삭제 단추가 없다(숨기기만 있다)', async () => {
    const page = await newPage(360);
    const log = await mock(page, ref, { admin: MANAGER, tables: tables() });
    const dialog = await openDetail(page, base, '가짜둘');
    await dialog.getByRole('button', { name: '메모 저장' }).waitFor();
    assert.equal(await dialog.locator('[data-delete-row], [data-delete-block]').count(), 0);
    assert.equal(await dialog.getByText('지우기', { exact: false }).count(), 0);
    assert.equal(await dialog.getByText('완전히 지우기', { exact: false }).count(), 0, '센터 관리자 화면에 완전 삭제 글이 보임');
    // 숨기기는 센터 관리자도(자기 센터) — inquiry-hide.e2e.mjs 가 자세히 본다
    assert.equal(await dialog.locator('[data-hide-row]').count(), 1);
    assert.equal(deletes(log).length, 0);
  });

  await scenario('예약 지우기 1280px 묶음 ID 적용 뒤 DB(지우기는 총괄만)에서도 총괄 관리자는 지운다', async () => {
    const page = await newPage(1280);
    const t = tables();
    await mock(page, ref, { admin: OWNER, tables: t, inquiryDelete: AFTER_ID });
    dialogs(page, [true]);
    const dialog = await openDetail(page, base, '가짜셋');
    await dialog.getByRole('button', { name: '완전히 지우기' }).click();
    await page.locator('[data-admin-toast]', { hasText: '가짜셋 님의 예약을 완전히 지웠습니다.' }).waitFor();
    assert.equal(t.inquiries.some((r) => r.id === 'inq-3'), false);
    assert.equal(await countText(page), '4건');
  });

  const FAIL = {
    denied: '지우지 못했습니다. 완전히 지우기는 총괄 관리자만 할 수 있습니다.',
    gone: '이미 지워진 예약입니다. 목록을 새로 불러왔습니다.',
    network: '서버에 연결하지 못했습니다. 인터넷 연결을 확인한 뒤 다시 누르세요. 지워졌는지는 목록을 새로 불러와 확인하세요.',
  };
  assert.equal(new Set(Object.values(FAIL)).size, 3);

  for (const width of [360, 1280]) {
    await scenario(`예약 지우기 ${width}px 실패 셋(권한 거절 · 이미 지워짐 · 회선)은 서로 다른 쉬운 말로 단추 아래에`, async () => {
      // ① 권한 거절 — DB 가 0줄로 막음(적용 뒤 DB 의 꺼진 총괄 계정 등): 줄이 아직 읽히므로 권한 글, 창은 열린 채 · 카드 그대로
      {
        const page = await newPage(width);
        const t = tables();
        await mock(page, ref, { admin: OWNER, tables: t, inquiryDelete: () => false });
        dialogs(page, [true]);
        const dialog = await openDetail(page, base, '가짜넷');
        await dialog.getByRole('button', { name: '완전히 지우기' }).click();
        const err = dialog.locator('[data-delete-error]:not([hidden])');
        await err.waitFor();
        assert.equal(await err.textContent(), FAIL.denied);
        assert.equal(await err.getAttribute('role'), 'alert');
        assert.equal(t.inquiries.length, 5);
        assert.equal(await dialog.getByRole('button', { name: '완전히 지우기' }).isEnabled(), true, '권한 거절 뒤 단추가 꺼짐');
        await checkScreen(page, `예약 지우기 권한 거절 ${width}`, width);
      }
      // ① 권한 거절 — 42501 오류로 돌아와도 같은 글
      {
        const page = await newPage(width);
        await mock(page, ref, { admin: OWNER, tables: tables(), reject: ({ table, method }) => (table === 'inquiries' && method === 'DELETE' ? 'permission denied for table inquiries' : null) });
        dialogs(page, [true]);
        const dialog = await openDetail(page, base, '가짜넷');
        await dialog.getByRole('button', { name: '완전히 지우기' }).click();
        assert.equal(await dialog.locator('[data-delete-error]:not([hidden])').textContent(), FAIL.denied);
      }
      // ② 이미 지워짐 — 상세를 연 사이 다른 곳에서 지움(0줄 · 다시 읽어도 없음): 단추를 끄고 뒤 목록을 다시 읽는다
      {
        const page = await newPage(width);
        const t = tables();
        await mock(page, ref, { admin: OWNER, tables: t });
        dialogs(page, [true]);
        const dialog = await openDetail(page, base, '가짜다섯');
        t.inquiries.splice(t.inquiries.findIndex((r) => r.id === 'inq-5'), 1);
        const btn = dialog.getByRole('button', { name: '완전히 지우기' });
        await btn.click();
        await dialog.locator('[data-delete-error]:not([hidden])').waitFor();
        assert.equal(await dialog.locator('[data-delete-error]:not([hidden])').textContent(), FAIL.gone);
        assert.equal(await btn.isDisabled(), true, '이미 지워진 줄인데 단추가 켜짐');
        await page.locator('.adm-card', { hasText: '가짜다섯' }).waitFor({ state: 'detached' });
        assert.equal(await countText(page), '4건');
      }
      // ③ 회선 — 요청이 서버에 닿지 못함: 줄은 그대로, 다시 누를 수 있다
      {
        const page = await newPage(width);
        const t = tables();
        await mock(page, ref, { admin: OWNER, tables: t });
        await page.route(/\/rest\/v1\/inquiries\?/, (route) => (route.request().method() === 'DELETE' ? route.abort('failed') : route.fallback()));
        dialogs(page, [true]);
        const dialog = await openDetail(page, base, '가짜둘');
        await dialog.getByRole('button', { name: '완전히 지우기' }).click();
        await dialog.locator('[data-delete-error]:not([hidden])').waitFor();
        assert.equal(await dialog.locator('[data-delete-error]:not([hidden])').textContent(), FAIL.network);
        assert.equal(t.inquiries.length, 5);
        assert.equal(await dialog.getByRole('button', { name: '완전히 지우기' }).isEnabled(), true);
        assert.equal(await page.getByText('Failed to fetch', { exact: false }).count(), 0, '영어 원문이 보임');
      }
    });
  }
}
