/**
 * 예약 숨기기(Item 160 1단계 — ../inquiry-hide.ts · ../submissions.ts hide) 가짜 응답 시험. 실제 DB 에 닿지 않는다.
 * admin-mock.e2e.mjs 가 같은 미리보기 서버 · 브라우저로 이어서 부른다(CI 의 admin-mock 단계). 일부만: ONLY=예약 숨기기.
 * 자료는 scripts/admin-audit/screens.mjs 의 [가짜] 예약(가짜학생 · 가짜둘 … 모두 송도)과, 다른 센터 칸을 보려고 더한 [가짜] 청라 줄만 쓴다.
 * DB 두 상태를 본다: 묶음 HV 적용 뒤(mock 기본 — 숨김 칸 있음) · 적용 전(inquiryHidden: false — 칸 없음 오류).
 * DB 규칙(센터 관리자 다른 센터 0줄 · 완전 삭제는 총괄만)은 supabase/tests/inquiries-hide-test.sql 이 본다. 여기서는 화면 규칙과 mock 의 같은 RLS 흉내를 본다.
 */
import assert from 'node:assert/strict';
import { MANAGER, OWNER, checkScreen, mock } from './mock.mjs';
import { tables } from '../../../../scripts/admin-audit/screens.mjs';

const TEXT = {
  hidden: (name) => `${name} 님의 예약을 숨겼습니다.`,
  shown: (name) => `${name} 님의 예약을 다시 보이게 했습니다.`,
  notReady: '숨기기는 아직 쓸 수 없습니다. 서버 준비가 끝나면 이곳에 [숨긴 예약 보기]가 생깁니다.',
  denied: '바꾸지 못했습니다. 자기 센터 예약만 숨기거나 다시 보이게 할 수 있습니다.',
};

/** 확인 창이 뜨면 모은다(숨기기는 확인 창이 없어야 한다) — newPage 의 자동 수락을 끈다 */
function dialogs(page, answers = []) {
  const seen = [];
  page.removeAllListeners('dialog');
  page.on('dialog', (d) => {
    seen.push({ type: d.type(), message: d.message() });
    void (answers.length && answers.shift() === false ? d.dismiss() : d.accept());
  });
  return seen;
}

const countText = (page) => page.locator('.adm-count').textContent();
const patches = (log) => log.filter((l) => l.method === 'PATCH' && l.table === 'inquiries');
const cardNames = async (page) => (await page.locator('.adm-card .adm-card__title').allTextContents()).map((t) => t.split(' · ')[0]);

async function openList(page, base) {
  await page.goto(`${base}/admin/inquiries/`);
  await page.locator('.adm-card').first().waitFor();
}
async function openCard(page, name) {
  await page.locator('.adm-card', { hasText: name }).click();
  const dialog = page.locator('dialog[open]');
  await dialog.waitFor();
  return dialog;
}

/** 다른 센터(청라) [가짜] 줄 — mock 은 센터로 거르지 않으므로 목록에 섞여 나온다(화면 규칙이 단추를 감추는지 본다) */
const CHEONGNA = { id: 'inq-c1', center_id: 'cheongna', kind: 'test', event_id: null, subject: 'math', method: null, preferred_date: null, preferred_time: null, student_name: '가짜청라', school: null, grade: '중1', parent_phone: '01022223333', message: null, privacy_agreed: true, status: 'new', admin_memo: null, created_at: '2026-11-24T01:00:00Z', events: null };

export async function inquiryHideScenarios({ scenario, newPage, ref, base }) {
  for (const width of [360, 1280]) {
    await scenario(`예약 숨기기 ${width}px 센터 관리자: 확인 창 없이 바로 숨김 → 목록 · 건수에서 빠짐 → [되돌리기]로 다시 보임, 완전 삭제 단추는 없다`, async () => {
      const page = await newPage(width);
      const t = tables();
      const log = await mock(page, ref, { admin: MANAGER, tables: t });
      const seen = dialogs(page);
      await openList(page, base);
      assert.equal(await countText(page), '5건');
      // [숨긴 예약 보기]는 첫 목록을 읽은 뒤 보인다(칸이 있는 DB)
      const toggle = page.getByRole('button', { name: '숨긴 예약 보기' });
      assert.equal(await toggle.getAttribute('aria-pressed'), 'false');
      assert.equal(await page.locator('[data-hide-not-ready]').count(), 0);

      const dialog = await openCard(page, '가짜둘');
      const btn = dialog.getByRole('button', { name: '숨기기', exact: true });
      assert.equal(await btn.count(), 1);
      assert.equal(await dialog.getByRole('button', { name: '완전히 지우기' }).count(), 0, '센터 관리자에게 완전 삭제 단추');
      assert.equal(await dialog.getByText('완전히 지우기', { exact: false }).count(), 0);
      await dialog.getByText('지워지지 않고, [숨긴 예약 보기]에서 다시 보이게 할 수 있습니다.', { exact: false }).waitFor();
      await dialog.evaluate((d) => d.scrollTo(0, d.scrollHeight));
      await checkScreen(page, `예약 상세(숨기기 단추) 센터 관리자 ${width}`, width);

      await btn.click();
      await page.locator('dialog[open]').waitFor({ state: 'detached' });
      assert.deepEqual(seen, [], '숨기기에 확인 창이 뜸');
      const undo = page.locator('[data-hide-undo]');
      await undo.getByText(TEXT.hidden('가짜둘')).waitFor();
      await page.locator('.adm-card', { hasText: '가짜둘' }).waitFor({ state: 'detached' });
      assert.equal(await countText(page), '4건');
      // 요청: 지금 보이는 줄만(hidden_at=is.null) 고치고 바뀐 줄을 돌려받는다. 시각 · 사람은 DB 가 적는다(mock 도 같게)
      const p = patches(log);
      assert.equal(p.length, 1);
      assert.match(p[0].search, /id=eq\.inq-2/);
      assert.match(p[0].search, /hidden_at=is\.null/);
      assert.match(p[0].search, /select=id/);
      const row = t.inquiries.find((r) => r.id === 'inq-2');
      assert.ok(row.hidden_at, '숨긴 시각 없음');
      assert.equal(row.hidden_by, MANAGER.id);
      // 카드가 사라졌으므로 초점은 [되돌리기]
      await page.waitForFunction(() => document.activeElement?.hasAttribute('data-hide-undo-btn'), null, { timeout: 3000 }).catch(() => null);
      assert.equal(await page.evaluate(() => document.activeElement?.hasAttribute('data-hide-undo-btn')), true, `숨긴 뒤 초점: ${await page.evaluate(() => document.activeElement?.outerHTML.slice(0, 80))}`);
      // [되돌리기] 줄과 아래 건수 줄 사이 12px(PR #242 채점 참고 5)
      const gap = await page.evaluate(() => document.querySelector('.adm-count').getBoundingClientRect().top - document.querySelector('[data-hide-undo]').getBoundingClientRect().bottom);
      assert.equal(Math.round(gap), 12, `되돌리기 줄 아래 틈 ${gap}px`);
      await checkScreen(page, `예약 숨긴 뒤(되돌리기) 센터 관리자 ${width}`, width);

      await undo.getByRole('button', { name: '되돌리기' }).click();
      await undo.getByText(TEXT.shown('가짜둘')).waitFor();
      await page.locator('.adm-card', { hasText: '가짜둘' }).waitFor();
      assert.equal(await countText(page), '5건');
      assert.equal(await undo.getByRole('button').count(), 0, '되돌린 뒤에도 되돌리기 단추');
      assert.equal(row.hidden_at, null);
      assert.equal(row.hidden_by, null);
      assert.match(patches(log)[1].search, /hidden_at=not\.is\.null/);
    });
  }

  await scenario('예약 숨기기 360px 센터 관리자: [숨긴 예약 보기] → 숨긴 것만 · 숨김 꼬리표 · [다시 보이기] → 빈 목록, 거르기를 바꾸면 되돌리기 줄은 닫힌다', async () => {
    const page = await newPage(360);
    const t = tables();
    t.inquiries.find((r) => r.id === 'inq-4').hidden_at = '2026-12-17T01:00:00Z';
    await mock(page, ref, { admin: MANAGER, tables: t });
    dialogs(page);
    await openList(page, base);
    assert.equal(await countText(page), '4건', '숨긴 예약이 기본 건수에 들어감');
    assert.equal((await cardNames(page)).includes('가짜넷'), false);

    const toggle = page.getByRole('button', { name: '숨긴 예약 보기' });
    await toggle.click();
    await page.locator('.adm-count', { hasText: '숨긴 예약 1건' }).waitFor();
    assert.equal(await toggle.getAttribute('aria-pressed'), 'true');
    assert.deepEqual(await cardNames(page), ['가짜넷']);
    assert.equal(await page.locator('.adm-card [data-hidden-badge]').textContent(), '숨김');
    await checkScreen(page, '숨긴 예약 보기 센터 관리자 360', 360);

    const dialog = await openCard(page, '가짜넷');
    assert.equal(await dialog.getByRole('button', { name: '숨기기', exact: true }).count(), 0);
    await dialog.getByRole('button', { name: '다시 보이기' }).click();
    await page.locator('[data-hide-undo]').getByText(TEXT.shown('가짜넷')).waitFor();
    await page.getByText('아직 숨긴 예약이 없습니다.').waitFor();

    // 거르기를 바꾸면(숨긴 것 보기 끔) 되돌리기 줄은 닫히고 가짜넷이 다시 보인다
    await toggle.click();
    await page.locator('.adm-count', { hasText: '5건' }).waitFor();
    assert.equal(await page.locator('[data-hide-undo]').isVisible(), false);
    assert.equal((await cardNames(page)).includes('가짜넷'), true);
  });

  await scenario('예약 숨기기 360px 센터 관리자: 다른 센터 줄에는 숨기기 단추가 없고, DB 가 막으면(0줄) 권한 글', async () => {
    const page = await newPage(360);
    const t = tables();
    t.inquiries.push(structuredClone(CHEONGNA));
    const log = await mock(page, ref, { admin: MANAGER, tables: t });
    dialogs(page);
    let restOrigin = '';
    page.on('request', (r) => {
      if (!restOrigin && r.url().includes('/rest/v1/inquiries')) restOrigin = new URL(r.url()).origin;
    });
    await openList(page, base);
    // 화면 규칙: 다른 센터 줄은 단추 없음
    const other = await openCard(page, '가짜청라');
    assert.equal(await other.locator('[data-hide-row], [data-delete-row]').count(), 0);
    await other.getByRole('button', { name: '닫기' }).click();
    // DB 규칙(mock RLS — can_manage): 화면을 거치지 않고 다른 센터 줄을 고쳐도 0줄 · 줄 그대로
    const res = await page.evaluate(async ([url, key, token]) => {
      const r = await fetch(`${url}/rest/v1/inquiries?id=eq.inq-c1&select=id`, { method: 'PATCH', headers: { apikey: key, authorization: `Bearer ${token}`, 'content-type': 'application/json', prefer: 'return=representation' }, body: JSON.stringify({ hidden_at: '2026-12-18T00:00:00Z' }) });
      return r.json();
    }, [restOrigin, 'anon', 'fake']);
    assert.deepEqual(res, []);
    assert.equal(t.inquiries.find((r) => r.id === 'inq-c1').hidden_at, undefined);
    assert.equal(patches(log).length, 1);
  });

  await scenario('예약 숨기기 1280px 실패: 권한 거절(42501) · 이미 지워짐 · 회선은 서로 다른 쉬운 말로 단추 아래에', async () => {
    // 권한 거절
    {
      const page = await newPage(1280);
      await mock(page, ref, { admin: MANAGER, tables: tables(), reject: ({ table, method }) => (table === 'inquiries' && method === 'PATCH' ? 'permission denied for table inquiries' : null) });
      dialogs(page);
      await openList(page, base);
      const dialog = await openCard(page, '가짜학생');
      await dialog.getByRole('button', { name: '숨기기', exact: true }).click();
      const err = dialog.locator('[data-hide-error]:not([hidden])');
      await err.waitFor();
      assert.equal(await err.textContent(), TEXT.denied);
      assert.equal(await err.getAttribute('role'), 'alert');
      assert.equal(await dialog.getByRole('button', { name: '숨기기', exact: true }).isEnabled(), true);
    }
    // 이미 지워짐: 연 사이 다른 곳에서 완전 삭제
    {
      const page = await newPage(1280);
      const t = tables();
      await mock(page, ref, { admin: MANAGER, tables: t });
      dialogs(page);
      await openList(page, base);
      const dialog = await openCard(page, '가짜다섯');
      t.inquiries.splice(t.inquiries.findIndex((r) => r.id === 'inq-5'), 1);
      const btn = dialog.getByRole('button', { name: '숨기기', exact: true });
      await btn.click();
      await dialog.locator('[data-hide-error]:not([hidden])').waitFor();
      assert.equal(await dialog.locator('[data-hide-error]').textContent(), '이미 지워진 예약입니다. 목록을 새로 불러왔습니다.');
      assert.equal(await btn.isDisabled(), true);
      await page.locator('.adm-card', { hasText: '가짜다섯' }).waitFor({ state: 'detached' });
    }
    // 회선
    {
      const page = await newPage(1280);
      const t = tables();
      await mock(page, ref, { admin: MANAGER, tables: t });
      await page.route(/\/rest\/v1\/inquiries\?/, (route) => (route.request().method() === 'PATCH' ? route.abort('failed') : route.fallback()));
      dialogs(page);
      await openList(page, base);
      const dialog = await openCard(page, '가짜둘');
      await dialog.getByRole('button', { name: '숨기기', exact: true }).click();
      await dialog.locator('[data-hide-error]:not([hidden])').waitFor();
      assert.equal(await dialog.locator('[data-hide-error]').textContent(), '서버에 연결하지 못했습니다. 인터넷 연결을 확인한 뒤 다시 누르세요.');
      assert.equal(t.inquiries.find((r) => r.id === 'inq-2').hidden_at, undefined);
      assert.equal(await page.getByText('Failed to fetch', { exact: false }).count(), 0);
    }
  });

  for (const width of [360, 1280]) {
    await scenario(`예약 숨기기 ${width}px 총괄 관리자: 숨기기 · 완전 삭제 둘 다, 숨긴 예약에서도 완전 삭제(확인 창에 이름 · 접수 일시 · 되돌릴 수 없음)`, async () => {
      const page = await newPage(width);
      const t = tables();
      t.inquiries.push(structuredClone(CHEONGNA));
      await mock(page, ref, { admin: OWNER, tables: t });
      const seen = dialogs(page, [true]);
      await openList(page, base);
      assert.equal(await countText(page), '6건');

      // 다른 센터 줄도 숨긴다(총괄)
      let dialog = await openCard(page, '가짜청라');
      assert.equal(await dialog.getByRole('button', { name: '완전히 지우기' }).count(), 1);
      await dialog.evaluate((d) => d.scrollTo(0, d.scrollHeight));
      await checkScreen(page, `예약 상세(숨기기 · 완전 삭제) 총괄 관리자 ${width}`, width);
      await dialog.getByRole('button', { name: '숨기기', exact: true }).click();
      await page.locator('[data-hide-undo]').getByText(TEXT.hidden('가짜청라')).waitFor();
      await page.locator('.adm-count', { hasText: '5건' }).waitFor();
      assert.equal(t.inquiries.find((r) => r.id === 'inq-c1').hidden_by, OWNER.id);
      assert.deepEqual(seen, [], '숨기기에 확인 창');

      // 숨긴 예약 보기 → 완전 삭제
      await page.getByRole('button', { name: '숨긴 예약 보기' }).click();
      await page.locator('.adm-count', { hasText: '숨긴 예약 1건' }).waitFor();
      dialog = await openCard(page, '가짜청라');
      await dialog.getByRole('button', { name: '다시 보이기' }).waitFor();
      await dialog.getByRole('button', { name: '완전히 지우기' }).click();
      await page.locator('[data-admin-toast]', { hasText: '가짜청라 님의 예약을 완전히 지웠습니다.' }).waitFor();
      assert.equal(seen.length, 1);
      assert.equal(seen[0].type, 'confirm');
      assert.equal(seen[0].message, '가짜청라 님의 예약(접수 2026. 11. 24. 10:00)을 완전히 지웁니다.\n되돌릴 수 없습니다.');
      assert.equal(t.inquiries.some((r) => r.id === 'inq-c1'), false);
      await page.getByText('아직 숨긴 예약이 없습니다.').waitFor();
    });
  }

  for (const width of [360, 1280]) {
    for (const who of [MANAGER, OWNER]) {
      const label = who.role === 'owner' ? '총괄 관리자' : '센터 관리자';
      await scenario(`예약 숨기기 ${width}px ${label}: 숨김 칸이 없는 DB(묶음 HV 미적용)면 모든 예약을 그대로 보이고 숨기기 단추를 감추고 쉬운 말 한 줄`, async () => {
        const page = await newPage(width);
        const t = tables();
        const log = await mock(page, ref, { admin: who, tables: t, inquiryHidden: false });
        const errors = [];
        page.on('pageerror', (e) => errors.push(e.message));
        dialogs(page);
        await openList(page, base);
        await page.locator('[data-hide-not-ready]', { hasText: TEXT.notReady }).waitFor();
        assert.equal(await countText(page), '5건');
        assert.equal(await page.getByRole('button', { name: '숨긴 예약 보기' }).count(), 0);
        assert.equal(await page.locator('.adm-notice--error').count(), 0, '목록 오류가 보임');
        // 처음 한 번 칸으로 걸렀다가(42703) 칸 없이 다시 읽었다
        const gets = log.filter((l) => l.method === 'GET' && l.table === 'inquiries');
        assert.ok(gets.some((l) => l.search.includes('hidden_at=is.null')));
        assert.ok(gets.some((l) => !l.search.includes('hidden_at')));
        const dialog = await openCard(page, '가짜학생');
        assert.equal(await dialog.locator('[data-hide-row]').count(), 0, '칸 없는 DB 에서 숨기기 단추');
        assert.equal(await dialog.getByRole('button', { name: '완전히 지우기' }).count(), who.role === 'owner' ? 1 : 0);
        await dialog.getByRole('button', { name: '닫기' }).click();
        await checkScreen(page, `예약함(숨김 칸 없는 DB) ${label} ${width}`, width);
        assert.deepEqual(errors, []);
      });
    }
  }

  await scenario('예약 숨기기 390px 대시보드 새 예약 수: 숨긴 예약은 빼고 센다 · 칸 없는 DB 면 칸 없이 다시 센다', async () => {
    const counts = { inquiries: (q) => (q.includes('hidden_at=is.null') ? 2 : 7) };
    {
      const page = await newPage(390);
      const log = await mock(page, ref, { admin: MANAGER, counts });
      await page.goto(`${base}/admin/`);
      await page.locator('[data-stat="새 예약"] .adm-stat__value', { hasText: '2건' }).waitFor();
      const head = log.filter((l) => l.method === 'HEAD' && l.table === 'inquiries');
      assert.equal(head.length, 1);
      assert.match(head[0].search, /status=eq\.new/);
      assert.match(head[0].search, /hidden_at=is\.null/);
    }
    {
      const page = await newPage(390);
      const log = await mock(page, ref, { admin: MANAGER, counts, inquiryHidden: false });
      await page.goto(`${base}/admin/`);
      await page.locator('[data-stat="새 예약"] .adm-stat__value', { hasText: '7건' }).waitFor();
      assert.equal(await page.locator('.adm-stats .adm-notice--error').count(), 0, '건수 오류가 보임');
      // 이번 달 예약 표(Item 166 — select=center_id,kind,status)는 따로 센다: 같은 규칙(숨김 칸으로 → 없으면 칸 없이)
      const month = (l) => l.search.includes('select=center_id,kind,status');
      // 표의 새 예약 칸(관리자 점검 1219 A-3 — 처리 전 줄의 center_id, 접수 달과 관계없이)도 같은 규칙
      const fresh = (l) => /select=center_id&/.test(l.search);
      const asked = log.filter((l) => l.table === 'inquiries' && !month(l) && !fresh(l)).map((l) => `${l.method} ${l.search.includes('hidden_at') ? 'hidden' : 'plain'}`);
      assert.deepEqual(asked, ['HEAD hidden', 'GET hidden', 'HEAD plain']);
      const monthAsked = log.filter((l) => l.table === 'inquiries' && month(l)).map((l) => (l.search.includes('hidden_at') ? 'hidden' : 'plain'));
      assert.deepEqual(monthAsked, ['hidden', 'plain'], `이번 달 표 읽기 ${monthAsked}`);
      const freshAsked = log.filter((l) => l.table === 'inquiries' && fresh(l)).map((l) => (l.search.includes('hidden_at') ? 'hidden' : 'plain'));
      assert.deepEqual(freshAsked, ['hidden', 'plain'], `표 새 예약 칸 읽기 ${freshAsked}`);
      await page.locator('[data-month-table]').waitFor();
    }
  });

  await scenario('예약 숨기기 1280px 늦은 응답: 거르기를 바꾸는 사이 늦게 온 옛 목록은 버리고, 숨기기 응답이 늦어 창을 먼저 닫아도 초점을 뺏지 않는다', async () => {
    const page = await newPage(1280);
    const t = tables();
    t.inquiries.find((r) => r.id === 'inq-3').hidden_at = '2026-12-17T01:00:00Z';
    await mock(page, ref, { admin: OWNER, tables: t });
    dialogs(page);
    await openList(page, base);
    assert.equal(await countText(page), '4건');

    // ① 보이는 목록(상태 칩 "완료") 응답을 1.5초 늦추고, 그 사이 [숨긴 예약 보기]를 켠다 → 끝 화면은 숨긴 예약 1건
    let slow = true;
    await page.route(/\/rest\/v1\/inquiries\?/, async (route) => {
      const u = decodeURIComponent(route.request().url());
      if (slow && route.request().method() === 'GET' && u.includes('hidden_at=is.null') && u.includes('status=eq.done')) {
        slow = false;
        await new Promise((r) => setTimeout(r, 1500));
      }
      return route.fallback();
    });
    await page.locator('[data-list-filter] .adm-chip', { hasText: '완료' }).click();
    await page.getByRole('button', { name: '숨긴 예약 보기' }).click();
    await page.locator('.adm-count', { hasText: '숨긴 예약 1건' }).waitFor();
    await page.waitForTimeout(1800);
    assert.equal(await countText(page), '숨긴 예약 1건', '늦게 온 옛 목록이 덮어씀');
    assert.deepEqual(await cardNames(page), ['가짜셋']);

    // ② 숨기기 응답을 1초 늦추고 그 사이 창을 닫는다 → 되돌리기 줄은 보이지만 초점은 닫은 뒤 자리(카드)에 남는다
    await page.getByRole('button', { name: '숨긴 예약 보기' }).click();
    await page.locator('[data-list-filter] .adm-chip', { hasText: '전체' }).click();
    await page.locator('.adm-count', { hasText: '4건' }).waitFor();
    await page.route(/\/rest\/v1\/inquiries\?/, async (route) => {
      if (route.request().method() === 'PATCH') await new Promise((r) => setTimeout(r, 1000));
      return route.fallback();
    });
    const dialog = await openCard(page, '가짜넷');
    await dialog.getByRole('button', { name: '숨기기', exact: true }).click();
    await dialog.getByRole('button', { name: '닫기' }).click();
    await page.locator('dialog[open]').waitFor({ state: 'detached' });
    await page.locator('[data-hide-undo]').getByText(TEXT.hidden('가짜넷')).waitFor();
    await page.locator('.adm-count', { hasText: '3건' }).waitFor();
    assert.equal(await page.evaluate(() => document.activeElement?.hasAttribute('data-hide-undo-btn')), false, '늦은 응답이 초점을 뺏음');
  });
  await scenario('예약함 1280px 늦은 응답: 상태 칩 · 센터를 빠르게 바꾸면 먼저 보낸 늦은 응답은 버리고 나중 목록이 남는다(불러오는 중에 멈추지 않음)', async () => {
    const page = await newPage(1280);
    const t = tables();
    t.inquiries.push(structuredClone(CHEONGNA));
    await mock(page, ref, { admin: OWNER, tables: t, filterState: true });
    dialogs(page);
    await openList(page, base);
    assert.equal(await countText(page), '6건');

    // ① 상태 칩: "새 예약" 응답을 1.5초 늦추고 그 사이 "완료"를 누른다 → 끝 화면은 완료 1건(가짜셋)
    let slowStatus = true;
    await page.route(/\/rest\/v1\/inquiries\?/, async (route) => {
      const u = decodeURIComponent(route.request().url());
      if (slowStatus && route.request().method() === 'GET' && u.includes('status=eq.new')) {
        slowStatus = false;
        await new Promise((r) => setTimeout(r, 1500));
      }
      return route.fallback();
    });
    await page.locator('[data-list-filter] .adm-chip', { hasText: '새 예약' }).click();
    await page.locator('[data-list-filter] .adm-chip', { hasText: '완료' }).click();
    await page.locator('.adm-count', { hasText: '1건' }).waitFor();
    await page.waitForTimeout(1800);
    assert.equal(await countText(page), '1건', '늦게 온 "새 예약" 목록이 덮어씀');
    assert.deepEqual(await cardNames(page), ['가짜셋']);
    assert.equal(await page.locator('.adm-more').isHidden(), true);

    // ② 센터: 송도 응답을 1.5초 늦추고 그 사이 청라로 바꾼다 → 끝 화면은 청라 1건. 센터는 가짜 응답이 거른다(mock 은 센터로 거르지 않음)
    let slowCenter = true;
    await page.route(/\/rest\/v1\/inquiries\?/, async (route) => {
      const req = route.request();
      const url = new URL(req.url());
      const center = url.searchParams.get('center_id');
      if (req.method() !== 'GET' || !center?.startsWith('eq.')) return route.fallback();
      if (slowCenter && center === 'eq.songdo') {
        slowCenter = false;
        await new Promise((r) => setTimeout(r, 1500));
      }
      const rows = t.inquiries.filter((r) => r.center_id === center.slice(3) && r.hidden_at == null);
      return route.fulfill({ json: rows });
    });
    const scope = page.locator('[data-admin-scope-select]');
    await scope.selectOption('songdo');
    await scope.selectOption('cheongna');
    await page.locator('.adm-count', { hasText: '1건' }).waitFor();
    await page.waitForTimeout(1800);
    assert.equal(await countText(page), '1건', '늦게 온 송도 목록이 덮어씀');
    assert.deepEqual(await cardNames(page), ['가짜청라']);
    assert.notEqual(await countText(page), '불러오는 중…');
    assert.equal(await page.locator('[data-show-hidden]').count(), 1, '숨긴 예약 보기 단추가 한 개');
  });

  /** 내려받은 파일 이름 · 내용을 모은다(실제로 내려받지 않음) */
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

  await scenario('예약 숨기기 1280px 내려받기: 숨긴 예약 보기에서는 확인 창 · 파일 이름 · 알림에 "숨긴 예약"(-hidden), 보통 목록은 그대로', async () => {
    const page = await newPage(1280);
    const t = tables();
    t.inquiries.find((r) => r.id === 'inq-3').hidden_at = '2026-12-17T01:00:00Z';
    await mock(page, ref, { admin: OWNER, tables: t });
    const downloads = await catchDownloads(page);
    const seen = dialogs(page, [true, true]);
    await openList(page, base);
    const exportBtn = page.getByRole('button', { name: '엑셀용 파일 내려받기' });

    await exportBtn.click();
    await page.locator('[data-admin-toast]', { hasText: '4건을 내려받았습니다.' }).waitFor();
    assert.match(seen[0].message, /^5개 센터 전체 예약 목록\(지금 고른 조건대로\)/);

    await page.getByRole('button', { name: '숨긴 예약 보기' }).click();
    await page.locator('.adm-count', { hasText: '숨긴 예약 1건' }).waitFor();
    await exportBtn.click();
    await page.locator('[data-admin-toast]', { hasText: '숨긴 예약 1건을 내려받았습니다.' }).waitFor();
    assert.match(seen[1].message, /^5개 센터 전체 숨긴 예약 목록\(지금 고른 조건대로\)/);

    const files = await downloads();
    assert.equal(files.length, 2);
    assert.match(files[0].name, /^inquiries-all-\d{4}-\d{2}-\d{2}\.csv$/);
    assert.match(files[1].name, /^inquiries-hidden-all-\d{4}-\d{2}-\d{2}\.csv$/);
    assert.ok(files[1].text.includes('가짜셋') && !files[1].text.includes('가짜학생'), '숨긴 예약 파일 내용');
    assert.ok(!files[0].text.includes('가짜셋'), '보통 목록 파일에 숨긴 예약');
  });

  await scenario('예약 숨기기 1280px 내려받기: 숨김 칸 없는 DB 에서 첫 목록이 뜨기 전에 눌러도 오류 없이 모든 예약을 내려받고, 목록도 오류 없이 뜬다', async () => {
    const page = await newPage(1280);
    const t = tables();
    const log = await mock(page, ref, { admin: OWNER, tables: t, inquiryHidden: false });
    const downloads = await catchDownloads(page);
    const seen = dialogs(page, [true]);
    // 첫 목록(숨김 칸으로 거른 읽기) 응답을 2초 늦춘다 — 그 사이 내려받기의 읽기가 먼저 칸 없음을 알아낸다
    let slowFirst = true;
    await page.route(/\/rest\/v1\/inquiries\?/, async (route) => {
      const u = decodeURIComponent(route.request().url());
      if (slowFirst && route.request().method() === 'GET' && u.includes('hidden_at=is.null')) {
        slowFirst = false;
        await new Promise((r) => setTimeout(r, 2000));
      }
      return route.fallback();
    });
    await page.goto(`${base}/admin/inquiries/`);
    const exportBtn = page.getByRole('button', { name: '엑셀용 파일 내려받기' });
    await exportBtn.waitFor();
    assert.equal(await page.locator('.adm-card').count(), 0, '첫 목록이 이미 뜸(시험 전제)');
    await exportBtn.click();
    await page.locator('[data-admin-toast]', { hasText: '5건을 내려받았습니다.' }).waitFor();
    assert.match(seen[0].message, /^5개 센터 전체 예약 목록/);
    const files = await downloads();
    assert.equal(files.length, 1);
    assert.match(files[0].name, /^inquiries-all-/);
    await page.locator('[data-hide-not-ready]').waitFor();
    await page.locator('.adm-count', { hasText: '5건' }).waitFor();
    assert.equal(await page.locator('.adm-notice--error').count(), 0, '목록 오류가 보임');
    assert.equal(await page.locator('[data-admin-toast]', { hasText: '불러오지 못했습니다' }).count(), 0);
    const plain = log.filter((l) => l.method === 'GET' && l.table === 'inquiries' && !l.search.includes('hidden_at'));
    assert.ok(plain.length >= 2, '칸 없이 다시 읽기(목록 · 내려받기)');
  });

  await scenario('예약 숨기기 1280px 응답 기다림: 숨기기를 기다리는 동안 완전 삭제도 잠그고(반대도), 창을 먼저 닫은 뒤 실패하면 목록 위에 실패 안내', async () => {
    const page = await newPage(1280);
    const t = tables();
    await mock(page, ref, { admin: OWNER, tables: t });
    let failPatch = true;
    let failDelete = true;
    await page.route(/\/rest\/v1\/inquiries\?/, async (route) => {
      const method = route.request().method();
      if ((method === 'PATCH' && failPatch) || (method === 'DELETE' && failDelete)) {
        await new Promise((r) => setTimeout(r, 1000));
        return route.abort('failed');
      }
      return route.fallback();
    });
    dialogs(page, [true]);
    await openList(page, base);

    // 숨기기 → 기다리는 동안 [숨기기] · [완전 삭제] 둘 다 잠김 → 창을 닫음 → 목록 위에 실패 안내(회선)
    let dialog = await openCard(page, '가짜둘');
    await dialog.getByRole('button', { name: '숨기기', exact: true }).click();
    assert.equal(await dialog.locator('[data-delete-row]').isDisabled(), true, '숨기기를 기다리는 동안 완전 삭제가 눌림');
    assert.equal(await dialog.locator('[data-hide-row]').isDisabled(), true);
    await dialog.getByRole('button', { name: '닫기' }).click();
    const box = page.locator('[data-hide-undo]');
    await box.getByText('서버에 연결하지 못했습니다. 인터넷 연결을 확인한 뒤 다시 누르세요.').waitFor();
    assert.equal(await box.getAttribute('data-tone'), 'error');
    assert.equal(await box.getByRole('button').count(), 0, '실패 안내에 되돌리기 단추');
    assert.equal(t.inquiries.find((r) => r.id === 'inq-2').hidden_at, undefined);
    assert.equal(await countText(page), '5건');

    // 창을 닫지 않으면 실패는 단추 아래, 두 단추는 다시 눌린다
    dialog = await openCard(page, '가짜둘');
    await dialog.getByRole('button', { name: '숨기기', exact: true }).click();
    await dialog.locator('[data-hide-error]:not([hidden])').waitFor();
    assert.equal(await dialog.locator('[data-hide-row]').isEnabled(), true);
    assert.equal(await dialog.locator('[data-delete-row]').isEnabled(), true);

    // 완전 삭제 → 기다리는 동안 [숨기기]도 잠김 → 창을 닫음 → 목록 위에 실패 안내
    await dialog.getByRole('button', { name: '완전히 지우기' }).click();
    assert.equal(await dialog.locator('[data-hide-row]').isDisabled(), true, '완전 삭제를 기다리는 동안 숨기기가 눌림');
    assert.equal(await dialog.locator('[data-delete-row]').isDisabled(), true);
    await dialog.getByRole('button', { name: '닫기' }).click();
    await box.getByText('지워졌는지는 목록을 새로 불러와 확인하세요.', { exact: false }).waitFor();
    assert.equal(await box.getAttribute('data-tone'), 'error');
    assert.equal(t.inquiries.some((r) => r.id === 'inq-2'), true);
    await checkScreen(page, '예약함(창을 닫은 뒤 실패 안내) 1280', 1280);
  });
}
