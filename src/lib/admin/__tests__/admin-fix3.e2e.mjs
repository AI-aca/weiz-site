/**
 * 관리자 화면 걷기 12-23(보고서 admin-walk-1223 mreTp2BVfNfNARk 2절 "고치면 좋은 것") 가짜 응답 시험. 실제 DB 에 닿지 않는다.
 * admin-mock.e2e.mjs 가 같은 미리보기 서버 · 브라우저로 이어서 부른다(CI 의 admin-mock 단계). 일부만: ONLY=걷기1223.
 *   2-1 숨긴 센터 고르기 칸 "(숨김)" · 센터 관리자 거르기에서 빠짐   2-2 센터 관리자 실적 찾기 도움말(없는 내려받기 단추 말 없음 · 1280 폭)
 *   2-3 "옛 방식" 대신 "안내 글 없음"   2-5 예약함 찾기 도움말   2-6 상태 칩 [되돌리기]   2-8 예약함 1280 단추 윗선
 * 문구 · 표시만 본다 — 읽는 줄 · 권한(DB)은 바꾸지 않았다. 캡처: reports/admin-mock/fix3-*.png
 */
import assert from 'node:assert/strict';
import path from 'node:path';
import { CENTERS, MANAGER, OWNER, ROOT, checkScreen, mock } from './mock.mjs';
import { tables as auditTables } from '../../../../scripts/admin-audit/screens.mjs';
import { FAKE_RESULT_ENTRIES } from '../../../../verify/fake-data.mjs';

const OUT = path.join(ROOT, 'reports', 'admin-mock');
const shot = (page, name) => page.screenshot({ path: path.join(OUT, `fix3-${name}.png`), fullPage: true });

/** 산본을 숨긴 센터 표(운영에서 산본센터를 감춘 모양 — 지우지는 않는다) */
const HIDDEN_SANBON = CENTERS.map((c) => (c.id === 'sanbon' ? { ...c, is_visible: false } : { ...c }));

/** 화면의 고르기 칸 · 체크 상자 글 가운데 "산본"이 든 것 */
const sanbonTexts = (page) =>
  page.locator('option, label.adm-check').evaluateAll((els) => els.map((e) => (e.textContent ?? '').trim()).filter((t) => t.includes('산본')));

export async function adminFix3Scenarios({ scenario, newPage, ref, base }) {
  // ── 2-1 숨긴 센터 ──
  for (const width of [360, 1280]) {
    await scenario(`걷기1223 2-1 ${width}px 숨긴 산본: 센터 관리자 실적 "보이는 센터"에는 없고, 총괄 실적 · 계정 · 확인 대기 · 활동 로그 고르기 칸에는 "산본센터 (숨김)"`, async () => {
      const t = { centers: HIDDEN_SANBON, result_entries: structuredClone(FAKE_RESULT_ENTRIES), result_settings: [] };
      const mp = await newPage(width);
      await mock(mp, ref, { admin: MANAGER, tables: structuredClone(t) });
      await mp.goto(`${base}/admin/results/`);
      const filter = mp.getByLabel('보이는 센터');
      await filter.waitFor();
      const opts = await filter.locator('option').allTextContents();
      assert.ok(!opts.some((o) => o.includes('산본')), `센터 관리자 거르기에 숨긴 센터: ${opts.join(' / ')}`);
      assert.ok(opts.includes('송도센터'), opts.join(' / '));
      await checkScreen(mp, `숨긴 산본 실적 센터 관리자 ${width}`, width);
      await shot(mp, `sanbon-results-manager-${width}`);

      const op = await newPage(width);
      await mock(op, ref, {
        admin: OWNER,
        tables: { ...structuredClone(t), audit_logs: [] },
        functions: { list: () => ({ admins: [{ ...OWNER, created_at: null, last_sign_in_at: null, is_master: true, is_active: true, disabled: false }], pending: [], pre_approved: [] }) },
      });
      for (const [where, ready] of [
        ['results', '[data-filter-center]'],
        ['accounts', 'main select'],
        ['review', '[data-queue-center]'],
        ['logs', 'main select'],
      ]) {
        await op.goto(`${base}/admin/${where}/`);
        await op.locator(ready).first().waitFor({ state: 'attached' });
        await op.locator('option, label.adm-check', { hasText: '산본' }).first().waitFor({ state: 'attached' });
        const got = await sanbonTexts(op);
        assert.ok(got.length > 0, `${where}: 산본 고르기 칸이 없음(지우지 않는다)`);
        assert.deepEqual([...new Set(got)], ['산본센터 (숨김)'], `${where}: ${got.join(' / ')}`);
        if (width === 360) await shot(op, `sanbon-${where}-owner-360`);
      }
    });
  }

  // ── 2-2 센터 관리자 실적 찾기 도움말 ──
  for (const width of [360, 1280]) {
    await scenario(`걷기1223 2-2 ${width}px 실적 찾기 도움말: 센터 관리자에게는 내려받기 문장 없음 · "찾고" · 1280 은 한 줄 전체(눌리지 않음), 총괄에게는 내려받기 문장`, async () => {
      const HELP = '학생 이름은 일부만 적어도 됩니다. 실명은 이 관리자 화면에서만 찾고 서버로 보내지 않습니다.';
      const helpOf = async (page) => {
        const id = await page.locator('[data-results-find]').getAttribute('aria-describedby');
        return page.locator(`[id="${id}"]`);
      };
      const mp = await newPage(width);
      await mock(mp, ref, { admin: MANAGER, tables: { result_entries: structuredClone(FAKE_RESULT_ENTRIES), result_settings: [] } });
      await mp.goto(`${base}/admin/results/`);
      await mp.locator('[data-results-find]').waitFor();
      const help = await helpOf(mp);
      assert.equal(await help.textContent(), HELP);
      assert.equal(await mp.locator('[data-results-csv]').count(), 0);
      if (width === 1280) {
        const box = await help.boundingBox();
        assert.ok(box.width >= 400, `도움말 폭 ${box.width}px — 좁은 칸에 눌림`);
        assert.ok(box.height <= 48, `도움말 높이 ${box.height}px`);
      }
      await checkScreen(mp, `실적 찾기 도움말 센터 관리자 ${width}`, width);
      await shot(mp, `results-help-manager-${width}`);

      const op = await newPage(width);
      await mock(op, ref, { admin: OWNER, tables: { result_entries: structuredClone(FAKE_RESULT_ENTRIES), result_settings: [] } });
      await op.goto(`${base}/admin/results/`);
      await op.locator('[data-results-csv]').waitFor();
      assert.equal(await (await helpOf(op)).textContent(), `${HELP} 엑셀용 파일은 찾기와 관계없이 위 거르기 조건대로 내려받습니다.`);
    });
  }

  // ── 2-3 설명회 카드 "옛 방식" ──
  await scenario('걷기1223 2-3 360px 설명회 목록: 안내 글 없는 일정 꼬리표는 "안내 글 없음"(설계 용어 "옛 방식" 없음)', async () => {
    const page = await newPage(360);
    const t = auditTables();
    for (const p of t.posts) delete p.event_id;
    await mock(page, ref, { admin: MANAGER, tables: t });
    await page.goto(`${base}/admin/events/`);
    const tag = page.locator('[data-standalone]').first();
    await tag.waitFor();
    assert.equal(await tag.textContent(), '안내 글 없음');
    assert.ok(!(await page.locator('body').textContent()).includes('옛 방식'), '"옛 방식"이 화면에 남음');
    await shot(page, 'events-standalone-360');
  });

  // ── 2-5 예약함 찾기 도움말 ──
  await scenario('걷기1223 2-5 360px 예약함 찾기 도움말: "찾는 말은 서버로 보내지 않습니다"', async () => {
    const page = await newPage(360);
    await mock(page, ref, { admin: MANAGER, tables: auditTables() });
    await page.goto(`${base}/admin/inquiries/`);
    const help = page.locator('.adm-help', { hasText: '학생 이름, 연락처(뒤 4자리도), 학교로 찾습니다.' }).first();
    await help.waitFor();
    assert.equal(await help.textContent(), '학생 이름, 연락처(뒤 4자리도), 학교로 찾습니다. 찾는 말은 서버로 보내지 않습니다.');
  });

  // ── 2-6 상태 칩 되돌리기 ──
  for (const width of [360, 1280]) {
    await scenario(`걷기1223 2-6 ${width}px 예약 상세 상태 칩: 바꾸면 바꾸기 전 상태 + [되돌리기] → 누르면 원래 상태로 저장 · 단추는 사라지고 초점은 지금 상태 칩`, async () => {
      const page = await newPage(width);
      const t = auditTables();
      const log = await mock(page, ref, { admin: MANAGER, tables: t });
      await page.goto(`${base}/admin/inquiries/`);
      await page.locator('.adm-list .adm-card', { hasText: '가짜학생' }).first().click();
      const dlg = page.locator('dialog[open]');
      await dlg.locator('[data-detail-status]').waitFor();
      await dlg.getByRole('button', { name: '연락함', exact: true }).click();
      const done = dlg.locator('[data-status-done]');
      await done.waitFor();
      assert.equal(await done.textContent(), '상태를 "연락함"으로 바꿨습니다(바꾸기 전: "새 예약").');
      const undo = dlg.getByRole('button', { name: '"새 예약"으로 되돌리기' });
      assert.equal(await undo.count(), 1, '[되돌리기] 단추가 없음');
      assert.equal((await undo.textContent()).trim(), '되돌리기');
      await checkScreen(page, `상태 되돌리기 ${width}`, width);
      await shot(page, `status-undo-${width}`);
      await undo.click();
      await dlg.locator('[data-status-done]', { hasText: '되돌렸습니다' }).waitFor();
      assert.equal(await done.textContent(), '되돌렸습니다. 상태를 "새 예약"으로 바꿨습니다.');
      const patches = log.filter((l) => l.method === 'PATCH' && l.table === 'inquiries').map((l) => l.body.status);
      assert.deepEqual(patches, ['contacted', 'new']);
      assert.equal(await dlg.locator('[data-status-undo]').isHidden(), true, '되돌린 뒤에도 단추가 남음');
      assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('aria-pressed')), 'true', '초점이 지금 상태 칩이 아님');
      assert.equal(await page.evaluate(() => document.activeElement?.textContent), '새 예약');
    });
  }

  // ── PR #337 채점: 새 예약 직접 넣기 센터 칸 · 되돌리기 거절 · 다른 관리자가 그 사이 바꾼 상태 ──
  for (const width of [360, 1280]) {
    await scenario(`채점337 ${width}px 총괄 [새 예약 직접 넣기]: 센터 칸의 숨긴 산본은 "산본센터 (숨김)"`, async () => {
      const page = await newPage(width);
      await mock(page, ref, { admin: OWNER, tables: { ...auditTables(), centers: HIDDEN_SANBON, seats_bundle: {}, inquiry_edit_bundle: {} } });
      await page.goto(`${base}/admin/inquiries/`);
      await page.locator('[data-create-open]:not([disabled])').click();
      const opts = await page.locator('[data-create-dialog] select').first().locator('option').allTextContents();
      assert.deepEqual(opts.filter((o) => o.includes('산본')), ['산본센터 (숨김)']);
      assert.ok(opts.includes('송도센터'), opts.join(' / '));
      await checkScreen(page, `직접 넣기 숨긴 산본 ${width}`, width);
      await shot(page, `create-sanbon-${width}`);
    });

    /** 예약 상세를 열고 상태를 "연락함"으로 바꾼 데까지 */
    const openChanged = async () => {
      const page = await newPage(width);
      const t = auditTables();
      const log = await mock(page, ref, { admin: MANAGER, tables: t });
      await page.goto(`${base}/admin/inquiries/`);
      await page.locator('.adm-list .adm-card', { hasText: '가짜학생' }).first().click();
      const dlg = page.locator('dialog[open]');
      await dlg.getByRole('button', { name: '연락함', exact: true }).click();
      await dlg.locator('[data-status-undo]').waitFor();
      const row = t.inquiries.find((r) => r.student_name === '가짜학생');
      assert.equal(row.status, 'contacted');
      return { page, dlg, row, log };
    };

    await scenario(`채점337 ${width}px 되돌리기를 서버가 거절: 오류 글과 함께 [되돌리기] 단추 · "바꾸기 전" 글이 남고, 다시 누르면 되돌아간다`, async () => {
      const { page, dlg, row } = await openChanged();
      let refuse = true;
      await page.route(/\/rest\/v1\/inquiries\?/, (route) =>
        refuse && route.request().method() === 'PATCH'
          ? route.fulfill({ status: 403, headers: { 'access-control-allow-origin': '*' }, json: { code: '42501', message: 'permission denied', details: null, hint: null } })
          : route.fallback(),
      );
      await dlg.locator('[data-status-undo]').click();
      await dlg.locator('[data-status-error]:not([hidden])').waitFor();
      assert.equal(await dlg.locator('[data-status-undo]').isVisible(), true, '거절 뒤 [되돌리기]가 사라짐');
      assert.equal(await dlg.locator('[data-status-done]').isVisible(), true, '거절 뒤 "바꾸기 전" 글이 사라짐');
      assert.equal(await dlg.locator('[data-status-done]').textContent(), '상태를 "연락함"으로 바꿨습니다(바꾸기 전: "새 예약").');
      await checkScreen(page, `되돌리기 거절 ${width}`, width);
      await shot(page, `undo-refused-${width}`);
      refuse = false;
      await dlg.locator('[data-status-undo]').click();
      await dlg.locator('[data-status-done]', { hasText: '되돌렸습니다' }).waitFor();
      assert.equal(row.status, 'new');
      assert.equal(await dlg.locator('[data-status-error]').isHidden(), true);
    });

    await scenario(`채점337 ${width}px 다른 관리자가 그 사이 바꾼 상태: 되돌리기가 덮어쓰지 않고 알린 뒤 고르게 한다(그대로 두기 · 바꾸기)`, async () => {
      for (const pick of ['keep', 'overwrite']) {
        const { page, dlg, row } = await openChanged();
        row.status = 'canceled'; // 다른 관리자
        await dlg.locator('[data-status-undo]').click();
        const settled = dlg.locator('[data-status-ask]:not([hidden]), [data-status-done]:has-text("되돌렸습니다")').first();
        await settled.waitFor();
        assert.equal(row.status, 'canceled', '알림 없이 덮어씀');
        const ask = dlg.locator('[data-status-ask]');
        assert.equal(await ask.locator('p').textContent(), '그 사이 다른 관리자가 상태를 "취소"로 바꿨습니다. 아직 바꾸지 않았습니다. "새 예약"으로 바꿀지 고르세요.');
        assert.match(await dlg.locator('[data-detail-status]').textContent(), /취소/, '지금 상태가 보이지 않음');
        assert.equal(await page.evaluate(() => Boolean(document.activeElement?.closest('[data-status-ask]'))), true, '초점이 알림에 없음');
        await checkScreen(page, `바뀐 상태 고르기 ${width}`, width);
        if (pick === 'keep') await shot(page, `status-changed-${width}`);
        await dlg.locator(`[data-status-${pick}]`).click();
        await dlg.locator('[data-status-done]', { hasText: pick === 'keep' ? '그대로 두었습니다' : '되돌렸습니다' }).waitFor();
        assert.equal(row.status, pick === 'keep' ? 'canceled' : 'new');
        assert.equal(await ask.isHidden(), true);
        await page.context().close();
      }
    });

    await scenario(`채점337 ${width}px 상태 단추도 같다: 창을 연 뒤 다른 관리자가 바꿨으면 알리고, 제가 잇달아 누른 것은 남이 바꾼 것으로 보지 않는다`, async () => {
      const { dlg, row, log } = await openChanged();
      row.status = 'done';
      await dlg.getByRole('button', { name: '예약확정', exact: true }).click();
      await dlg.locator('[data-status-ask]:not([hidden]), [data-status-done]:has-text("예약확정")').first().waitFor();
      assert.equal(row.status, 'done', '알림 없이 덮어씀');
      await dlg.locator('[data-status-overwrite]').click();
      await dlg.locator('[data-status-undo]').waitFor();
      assert.equal(row.status, 'booked');
      // 응답을 기다리지 않고 잇달아 누름
      const from = log.filter((l) => l.method === 'PATCH').length;
      await dlg.locator('.adm-chips').evaluate((g) => {
        const chip = (name) => [...g.querySelectorAll('button')].find((b) => b.textContent === name);
        chip('연락함').click();
        chip('취소').click();
      });
      await dlg.locator('[data-status-done]', { hasText: '"취소"로 바꿨습니다(바꾸기 전: "연락함")' }).waitFor();
      assert.equal(row.status, 'canceled');
      assert.equal(await dlg.locator('[data-status-ask]').isHidden(), true);
      assert.deepEqual(log.filter((l) => l.method === 'PATCH').slice(from).map((l) => l.body.status), ['contacted', 'canceled']);
    });
  }

  // ── 2-8 예약함 1280 단추 윗선 ──
  await scenario('걷기1223 2-8 1280px 총괄 예약함: [새 예약 직접 넣기] 아래 "준비 중" 안내가 있어도 [엑셀용 파일 내려받기]와 윗선이 같음', async () => {
    const page = await newPage(1280);
    await mock(page, ref, { admin: OWNER, tables: auditTables() });
    await page.goto(`${base}/admin/inquiries/`);
    await page.locator('[data-create-not-ready]').waitFor();
    const create = await page.locator('[data-create-open]').boundingBox();
    const csv = await page.getByRole('button', { name: '엑셀용 파일 내려받기' }).boundingBox();
    assert.ok(Math.abs(create.y - csv.y) <= 1, `윗선 차이 ${csv.y - create.y}px`);
    await shot(page, 'inbox-buttons-1280');
  });
}
