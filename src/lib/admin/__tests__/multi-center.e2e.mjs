/**
 * 센터 관리자 여러 센터(Item 166 — 묶음 MC supabase/multi-center.sql, ../my-centers.ts · ../boot.ts) 가짜 응답 시험. 실제 DB 에 닿지 않는다.
 * admin-mock.e2e.mjs 가 같은 미리보기 서버 · 브라우저로 이어서 부른다(CI 의 admin-mock 단계). 일부만: ONLY=여러 센터.
 * 보는 것:
 *   ① 두 센터(송도 · 청라)를 맡은 센터 관리자: 머리글 "센터 선택"(맡은 센터 전체 · 송도 · 청라 — 통합 · 남의 센터 없음),
 *      고르면 예약함이 그 센터로 거른다, 새 공지사항의 센터 칸은 맡은 두 센터만(처음 값 = 지금 센터), 헤더 60px.
 *   ② 센터 1곳 관리자 · 표가 없는 DB(admin_centers 없음 — 지금 운영): 지금과 같은 화면(센터 선택 없음, 새 글 센터 칸 없음).
 *   ③ 관리자 계정: 묶음 MC 가 있는 DB(list 의 multi_center)면 맡을 센터 체크 상자 → center_ids 를 보냄,
 *      없는 DB 면 지금처럼 센터 1곳 고르기(center_ids 를 보내지 않음 — 조용히 줄이지 않게 함수도 409, PR #250 방식).
 * DB 규칙(두 센터 관리자가 세 번째 센터는 못 다룸)은 supabase/tests/multi-center-test.sql 이 본다.
 */
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { MANAGER, OWNER, ROOT, checkScreen, mock } from './mock.mjs';
import { tables as fakeTables } from '../../../../scripts/admin-audit/screens.mjs';

const OUT = path.join(ROOT, 'reports', 'multi-center');
const TWO = { ...MANAGER, id: '00000000-0000-0000-0000-0000000000a2', name: '두센터 실장' };
const EXTRA = [{ admin_id: TWO.id, center_id: 'cheongna' }];
/** 표가 없는 DB(묶음 MC 전 — 지금 운영): PostgREST 와 같은 PGRST205 */
const NO_TABLE = { http: 404, body: { code: 'PGRST205', message: "Could not find the table 'public.admin_centers' in the schema cache", details: null, hint: null } };

async function noTable(page) {
  await page.route(/\/rest\/v1\/admin_centers/, (route) =>
    route.fulfill({ status: NO_TABLE.http, headers: { 'access-control-allow-origin': '*' }, json: NO_TABLE.body }),
  );
}

/** 남의 센터(배곧) · 통합 공개 줄을 더한 가짜 자료(공개 글 · 공개 설명회는 DB 가 로그인한 누구에게나 돌려준다 — posts_read · events_read) */
function mixedTables() {
  const t = fakeTables();
  const p13 = t.posts.find((r) => String(r.id) === '13');
  t.posts.push(
    { ...p13, id: 15, center_id: 'cheongna', title: '[가짜] 청라 공지' },
    { ...p13, id: 16, center_id: 'baegot', title: '[가짜] 배곧 공지(남의 센터)' },
    { ...p13, id: 17, center_id: null, title: '[가짜] 통합 공지' },
  );
  const ev = t.events.find((r) => r.id === 'ev-1');
  t.events.push({ ...ev, id: 'ev-c', center_id: 'cheongna', title: '[가짜] 청라 설명회' }, { ...ev, id: 'ev-b', center_id: 'baegot', title: '[가짜] 배곧 설명회(남의 센터)' });
  t.admin_centers = EXTRA;
  return t;
}

const scopeOptions = (page) => page.locator('[data-admin-scope-select] option').allTextContents();

export async function multiCenterScenarios({ scenario, newPage, ref, base }) {
  await mkdir(OUT, { recursive: true });

  for (const width of [360, 1280]) {
    await scenario(`여러 센터 ${width}px 두 센터 관리자: 머리글 센터 선택(맡은 센터 전체 · 송도 · 청라) → 예약함이 고른 센터로 거름 · 헤더 60px`, async () => {
      const page = await newPage(width);
      const log = await mock(page, ref, { admin: TWO, tables: { admin_centers: EXTRA, inquiries: [] } });
      await page.goto(`${base}/admin/inquiries/`);
      const box = page.locator('[data-admin-scope]');
      await box.waitFor();
      assert.equal(await box.isVisible(), true, '두 센터 관리자에게 센터 선택이 없습니다');
      assert.deepEqual(await scopeOptions(page), ['맡은 센터 전체', '송도센터', '청라센터']);
      assert.equal(await page.locator('[data-admin-scope-select]').inputValue(), '');
      const user = page.locator('[data-admin-user]:not([hidden])');
      assert.equal(await user.getAttribute('title'), `${TWO.name} · 송도센터 · 청라센터 관리자`);
      const top = await page.evaluate(() => {
        const el = document.querySelector('.adm-top');
        return { h: el.getBoundingClientRect().height - parseFloat(getComputedStyle(el).borderBottomWidth), w: document.documentElement.scrollWidth };
      });
      assert.ok(top.h <= 60, `헤더 높이 ${top.h}px(60px 이하)`);
      assert.ok(top.w <= width, `가로 스크롤 ${top.w}px`);
      // 맡은 센터 전체: 센터로 거르지 않음(DB 규칙이 맡은 센터만 돌려줌)
      await page.locator('.adm-count').first().waitFor();
      const first = log.filter((l) => l.table === 'inquiries' && l.method === 'GET').at(-1);
      assert.ok(first && !first.search.includes('center_id=eq.'), `전체인데 센터로 걸렀습니다: ${first?.search}`);
      await page.screenshot({ path: path.join(OUT, `scope-all-${width}.png`), clip: { x: 0, y: 0, width, height: Math.min(640, 844) } });
      await checkScreen(page, `여러 센터 예약함 ${width}`, width);
      // 청라를 고르면 예약함이 청라로
      const before = log.length;
      await page.locator('[data-admin-scope-select]').selectOption('cheongna');
      for (let i = 0; i < 100 && !log.slice(before).some((l) => l.table === 'inquiries' && l.method === 'GET'); i += 1) await page.waitForTimeout(50);
      const next = log.slice(before).find((l) => l.table === 'inquiries' && l.method === 'GET');
      assert.ok(next?.search.includes('center_id=eq.cheongna'), `청라를 골랐는데 청라로 거르지 않았습니다: ${next?.search}`);
      await page.context().close();
    });
  }

  await scenario('여러 센터 360px 두 센터 관리자 예약 명단 내려받기(묶음 SX 있는 DB): 맡은 센터 전체면 단추 없이 안내, 청라를 고르면 단추 · 청라로 확인', async () => {
    const page = await newPage(360);
    const log = await mock(page, ref, { admin: { ...TWO, center_ids: ['songdo', 'cheongna'] }, tables: { admin_centers: EXTRA, inquiries: [], seats_bundle: {} } });
    await page.goto(`${base}/admin/inquiries/`);
    await page.locator('[data-export-pick-center]').waitFor();
    assert.equal(await page.getByRole('button', { name: '엑셀용 파일 내려받기' }).count(), 0, '맡은 센터 전체인데 내려받기 단추가 있습니다');
    await page.screenshot({ path: path.join(OUT, 'export-pick-center-360.png'), clip: { x: 0, y: 0, width: 360, height: 520 } });
    await page.locator('[data-admin-scope-select]').selectOption('cheongna');
    await page.getByRole('button', { name: '엑셀용 파일 내려받기' }).waitFor();
    assert.equal(await page.locator('[data-export-pick-center]').count(), 0);
    const checks = log.filter((l) => l.table === 'admin_export_check').map((l) => l.body.p_center);
    assert.deepEqual(checks, [null, 'cheongna']);
    await page.context().close();
  });

  await scenario('여러 센터 360px 두 센터 관리자: 새 공지사항 센터 칸은 맡은 두 센터만(통합 없음) · 처음 값은 지금 센터', async () => {
    const page = await newPage(360);
    await page.addInitScript(() => window.localStorage.setItem('weiz.admin.scope', 'cheongna'));
    await mock(page, ref, { admin: TWO, tables: { admin_centers: EXTRA } });
    await page.goto(`${base}/admin/notices/#new`);
    const center = page.locator('select[data-field="center_id"]');
    await center.waitFor();
    assert.deepEqual(await center.locator('option').allTextContents(), ['센터를 고르세요', '송도센터', '청라센터']);
    assert.equal(await center.inputValue(), 'cheongna', '처음 값이 지금 보는 센터(청라)가 아닙니다');
    await page.screenshot({ path: path.join(OUT, 'new-notice-center-360.png'), fullPage: false });
    await checkScreen(page, '여러 센터 새 공지사항 360', 360);
    await page.context().close();
  });

  await scenario('여러 센터 360px 센터 1곳 관리자 · 표가 없는 DB: 지금과 같은 화면(센터 선택 없음 · 새 글 센터 칸 없음 · 알림 없음)', async () => {
    for (const [label, setup] of [
      ['센터 1곳', async (page) => mock(page, ref, { admin: MANAGER, tables: { admin_centers: [] } })],
      ['표 없는 DB', async (page) => { const log = await mock(page, ref, { admin: MANAGER }); await noTable(page); return log; }],
    ]) {
      const page = await newPage(360);
      const log = await setup(page);
      await page.goto(`${base}/admin/inquiries/`);
      await page.locator('[data-admin-user]:not([hidden])').waitFor();
      await page.locator('.adm-count').first().waitFor();
      assert.equal(await page.locator('[data-admin-scope]').isVisible(), false, `${label}: 센터 선택이 보입니다`);
      assert.equal(await page.locator('[data-centers-failed]').count(), 0, `${label}: 맡은 센터 못 읽음 알림이 떴습니다`);
      assert.equal(await page.locator('[data-admin-user]:not([hidden])').getAttribute('title'), `${MANAGER.name} · 송도센터 관리자`);
      const list = log.filter((l) => l.table === 'inquiries' && l.method === 'GET').at(-1);
      assert.ok(list.search.includes('center_id=eq.songdo'), `${label}: 송도로 거르지 않았습니다`);
      await page.goto(`${base}/admin/notices/#new`);
      await page.locator('[data-field="title"], input#title, .adm-form').first().waitFor();
      assert.equal(await page.locator('select[data-field="center_id"]').count(), 0, `${label}: 센터 1곳인데 센터 칸이 있습니다`);
      await page.context().close();
    }
  });

  for (const width of [360, 1280]) {
    await scenario(`여러 센터 ${width}px 두 센터 관리자 "맡은 센터 전체": 공지 · 설명회 목록 · 예약함 설명회 고르기에 남의 센터(배곧) · 통합 공개 줄이 섞이지 않음(PR #257 채점 막음 2)`, async () => {
      const page = await newPage(width);
      const log = await mock(page, ref, { admin: TWO, tables: mixedTables(), dates: true });
      await page.goto(`${base}/admin/notices/`);
      await page.locator('.adm-card', { hasText: '[가짜] 청라 공지' }).waitFor();
      const notices = await page.locator('.adm-list').first().innerText();
      assert.ok(!notices.includes('배곧 공지') && !notices.includes('통합 공지'), '남의 센터 · 통합 공지가 보입니다');
      const pq = log.filter((l) => l.table === 'posts' && l.method === 'GET').at(-1);
      assert.ok(pq.search.includes('center_id=in.(songdo,cheongna)'), pq.search);
      await page.screenshot({ path: path.join(OUT, `fix1-notices-all-${width}.png`), fullPage: width < 1000 });
      await page.goto(`${base}/admin/events/`);
      await page.locator('.adm-card', { hasText: '[가짜] 청라 설명회' }).waitFor();
      const events = await page.locator('.adm-list').first().innerText();
      assert.ok(!events.includes('배곧 설명회'), '남의 센터 설명회가 보입니다');
      await page.screenshot({ path: path.join(OUT, `fix1-events-all-${width}.png`), fullPage: width < 1000 });
      await page.goto(`${base}/admin/inquiries/`);
      const sel = page.locator('[data-find-event]');
      await sel.locator('option', { hasText: '청라 설명회' }).waitFor({ state: 'attached' });
      const opts = (await sel.locator('option').allTextContents()).join(' | ');
      assert.ok(!opts.includes('배곧 설명회'), `예약함 설명회 고르기에 남의 센터: ${opts}`);
      await page.context().close();
    });
  }

  await scenario('여러 센터 360px 남의 센터 공개 설명회 카드가 오더라도 [마감] · [내리기] 단추가 없다(맡은 센터만 — PR #257 채점 막음 2)', async () => {
    const page = await newPage(360);
    // 거르지 않는 가짜 응답(dates 없음)으로 남의 센터 줄을 일부러 받는다
    await mock(page, ref, { admin: TWO, tables: mixedTables() });
    await page.goto(`${base}/admin/events/`);
    const other = page.locator('.adm-card', { hasText: '[가짜] 배곧 설명회' });
    const mine = page.locator('.adm-card', { hasText: '[가짜] 청라 설명회' });
    await mine.waitFor();
    assert.equal(await mine.locator('[data-row-action="close"]').count(), 1, '맡은 센터 공개 설명회에 [마감]이 없습니다');
    assert.equal(await other.count(), 1, '시험 준비: 남의 센터 줄이 와야 합니다');
    assert.equal(await other.locator('[data-row-action="close"], [data-row-action="unpublish-pair"]').count(), 0, '남의 센터 설명회에 [마감]이 보입니다');
    await page.context().close();
  });

  await scenario('여러 센터 360px 공개 글 수정 요청(묶음 ER): 두 센터 관리자는 맡은 청라의 공개 공지에 요청을 보내고, 맡지 않은 배곧 공지는 요청이 남지 않음', async () => {
    const page = await newPage(360);
    const t = mixedTables();
    t.post_edit_requests = [];
    const log = await mock(page, ref, { admin: { ...TWO, center_ids: ['songdo', 'cheongna'] }, tables: t });
    await page.goto(`${base}/admin/notices/#edit-15`);
    await page.locator('[data-post-actions]').waitFor();
    assert.equal(await page.getByLabel(/제목(?! 얹지)/).isDisabled(), false, '맡은 센터 공개 글 제목 칸이 잠겼습니다');
    // 수정 요청 모드에서 센터는 요청 칸이 아니다 — 고르기 칸이 열려 바꿀 수 있어 보이면 안 된다(PR #257 재채점 권고 2)
    const center = page.locator('[data-field="center_id"]');
    assert.equal(await center.isDisabled(), true, '수정 요청 모드에서 센터 고르기 칸이 열려 있습니다');
    assert.equal(await center.inputValue(), 'cheongna', '글의 센터(청라)로 잠겨야 합니다');
    await page.getByText('공개 중인 글의 센터는 수정 요청으로 바꿀 수 없습니다.').waitFor();
    await page.getByLabel(/제목(?! 얹지)/).fill('[가짜] 청라 공지 고친 제목');
    await page.locator('[data-action="edit-request"]').click();
    await page.locator('[data-edit-box="open"]').waitFor();
    assert.deepEqual(log.filter((l) => l.method === 'POST' && l.table === 'post_edit_request_submit').map((l) => l.body.p_post), [15]);
    assert.equal(t.post_edit_requests.length, 1);
    assert.equal(t.posts.find((p) => p.id === 15).title, '[가짜] 청라 공지', '공개 글이 바로 바뀌었습니다');
    await page.screenshot({ path: path.join(OUT, 'er-multi-cheongna-360.png'), fullPage: true });
    // 맡지 않은 센터(배곧) 글: 목록에는 없고, 주소로 열어 보내도 DB(can_manage)가 막아 요청이 남지 않는다
    await page.goto(`${base}/admin/notices/#edit-16`);
    await page.reload();
    await page.locator('[data-post-actions]').waitFor();
    const btn = page.locator('[data-action="edit-request"]');
    if (await btn.count()) {
      await page.getByLabel(/제목(?! 얹지)/).fill('[가짜] 배곧 공지 고친 제목').catch(() => {});
      await btn.click().catch(() => {});
      await page.waitForTimeout(500);
    }
    assert.equal(t.post_edit_requests.length, 1, '맡지 않은 센터 글에 요청이 남았습니다');
    assert.equal(t.posts.find((p) => p.id === 16).title, '[가짜] 배곧 공지(남의 센터)');
    await page.context().close();
  });

  await scenario('여러 센터 360px 두 센터 관리자 대시보드: 맡은 센터 전체면 확인 대기 건수 · 이번 주 설명회가 맡은 두 센터(in), 청라를 고르면 청라만', async () => {
    const page = await newPage(360);
    const log = await mock(page, ref, { admin: TWO, tables: { admin_centers: EXTRA } });
    await page.goto(`${base}/admin/`);
    await page.locator('[data-admin-scope]:not([hidden])').waitFor();
    for (let i = 0; i < 100 && !log.some((l) => l.method === 'HEAD' && l.table === 'events'); i += 1) await page.waitForTimeout(50);
    const heads = log.filter((l) => l.method === 'HEAD' && ['posts', 'events', 'results'].includes(l.table) && !l.search.includes('author_id='));
    assert.ok(heads.length >= 9, `확인 대기 건수 조회 ${heads.length}건`);
    assert.ok(heads.every((l) => l.search.includes('center_id=in.(songdo,cheongna)')), `맡은 두 센터로 세지 않았습니다: ${heads.map((l) => l.search).join(' | ')}`);
    const week = log.find((l) => l.method === 'GET' && l.table === 'events');
    assert.ok(week.search.includes('center_id.in.(songdo,cheongna)'), `이번 주 설명회가 맡은 센터로 걸러지지 않았습니다: ${week.search}`);
    await page.context().close();
  });

  await scenario('여러 센터 360px 맡은 센터를 못 읽음(표는 있음 · 500): 대표 센터만 · 알림', async () => {
    const page = await newPage(360);
    await mock(page, ref, { admin: TWO });
    await page.route(/\/rest\/v1\/admin_centers/, (route) =>
      route.fulfill({ status: 500, headers: { 'access-control-allow-origin': '*' }, json: { code: 'XX000', message: 'fake', details: null, hint: null } }),
    );
    await page.goto(`${base}/admin/`);
    await page.locator('[data-centers-failed]').waitFor();
    assert.equal(await page.locator('[data-admin-scope]').isVisible(), false);
    await page.context().close();
  });

  const view = (a, extra = {}) => ({ ...a, created_at: null, last_sign_in_at: '2026-12-16T00:00:00Z', is_master: false, is_active: true, disabled: false, ...extra });
  const listOf = (multi) => ({
    admins: [view(OWNER), view(TWO, multi ? { center_ids: ['songdo', 'cheongna'] } : {})],
    pending: [{ email: 'req@example.test', name: '요청 강사', role: null, center_id: null, created_at: '2026-12-16T01:00:00Z', updated_at: '2026-12-16T01:00:00Z' }],
    pre_approved: [{ email: 'pre@example.test', name: '사전 실장', role: 'manager', center_id: 'songdo', ...(multi ? { center_ids: ['songdo', 'baegot'] } : {}), created_at: '2026-12-15T01:00:00Z', updated_at: '2026-12-15T01:00:00Z' }],
    ...(multi ? { multi_center: true } : {}),
  });

  for (const width of [360, 1280]) {
    await scenario(`여러 센터 ${width}px 관리자 계정(묶음 MC 있는 DB): 맡을 센터 체크 상자 → center_ids · 대표 센터 유지 · 바뀐 것 없음 막기 · 꼬리표`, async () => {
      const page = await newPage(width);
      const fn = (action) => log.filter((l) => l.method === 'FN' && l.body.action === action).map((l) => l.body);
      const log = await mock(page, ref, {
        admin: OWNER,
        functions: {
          list: () => listOf(true),
          approve_request: () => ({ status: 'approved', admin: { id: 'n', name: '요청 강사', role: 'manager', center_id: 'cheongna', is_master: false } }),
          pre_approve: () => ({ status: 'pre_approved', email: 'x' }),
          update: () => ({ ok: true }),
        },
      });
      await page.goto(`${base}/admin/accounts/`);
      const card = page.locator(`[data-admin-card="${TWO.email}"]`);
      await card.waitFor();
      await page.locator('[data-pre-form] [data-acc-centers]').waitFor();
      // 꼬리표 · 사전 등록 카드: 맡은 센터 이름을 모두
      assert.match(await card.locator('.adm-badges').innerText(), /송도센터 · 청라센터 관리자/);
      assert.match(await page.locator('[data-pre-card="pre@example.test"] .adm-badges').innerText(), /송도센터 · 시흥배곧센터 관리자/);
      // 관리자 카드: 지금 맡은 두 센터가 체크됨, 그대로 저장하면 막음
      const boxes = card.locator('[data-acc-centers] input[type=checkbox]');
      assert.equal(await boxes.count(), 5);
      // 제목은 한 줄(360 에서 두 줄로 접히면 테두리에 걸친다), 나머지 말은 도움말로 묶음에 이어진다
      const heads = await page.locator('[data-acc-centers]').evaluateAll((els) => els.map((f) => {
        const legend = f.querySelector('legend');
        return { lines: Math.round(legend.getBoundingClientRect().height / parseFloat(getComputedStyle(legend).lineHeight)), help: document.getElementById(f.getAttribute('aria-describedby') ?? '')?.textContent ?? '' };
      }));
      assert.ok(heads.length >= 3);
      assert.deepEqual([...new Set(heads.map((x) => x.lines))], [1], '맡을 센터 제목이 두 줄입니다');
      assert.ok(heads.every((x) => x.help.includes('여러 곳')), JSON.stringify(heads));
      await page.locator('[data-pre-form] [data-acc-centers]').screenshot({ path: path.join(OUT, `access-centers-legend-${width}.png`) });
      assert.deepEqual(await card.locator('[data-acc-centers] input:checked').evaluateAll((els) => els.map((e) => e.value)), ['songdo', 'cheongna']);
      await card.getByRole('button', { name: '권한 저장' }).click();
      await card.getByText('바뀐 권한이 없습니다.').waitFor();
      assert.equal(fn('update').length, 0);
      // 송도를 빼고 배곧을 더함 → 대표 센터는 남은 첫 센터(청라), center_ids 전체
      await card.getByLabel('송도센터').uncheck();
      await card.getByLabel('시흥배곧센터').check();
      await card.getByRole('button', { name: '권한 저장' }).click();
      for (let i = 0; i < 100 && fn('update').length < 1; i += 1) await page.waitForTimeout(50);
      assert.deepEqual(fn('update')[0], { action: 'update', user_id: TWO.id, role: 'manager', center_id: 'cheongna', center_ids: ['cheongna', 'baegot'] });
      await page.locator(`[data-admin-card="${TWO.email}"] [data-acc-centers]`).waitFor();
      // 승인 대기: 0곳이면 칸 아래 글 · 요청 없음, 두 곳 승인
      const req = page.locator('[data-pending-card="req@example.test"]');
      await req.getByRole('button', { name: '승인' }).click();
      await req.locator('.adm-field__error').getByText('맡을 센터를 1곳 이상 고르세요.').waitFor();
      assert.equal(fn('approve_request').length, 0);
      await checkScreen(page, `여러 센터 관리자 계정 ${width}`, width);
      // 권한 고르기 칸은 옆 체크 상자 묶음 높이를 따라 늘지 않는다(입력 칸 52px 안팎 — PR #257 채점 고칠 것 1)
      const roleBox = await req.getByLabel('권한').boundingBox();
      assert.ok(roleBox.height <= 60, `권한 고르기 칸 높이 ${roleBox.height}px`);
      await req.screenshot({ path: path.join(OUT, `accounts-pending-multi-${width}.png`) });
      await req.getByLabel('청라센터').check();
      await req.getByLabel('김포한강센터').check();
      await req.getByRole('button', { name: '승인' }).click();
      for (let i = 0; i < 100 && fn('approve_request').length < 1; i += 1) await page.waitForTimeout(50);
      assert.deepEqual(fn('approve_request')[0], { action: 'approve_request', email: 'req@example.test', role: 'manager', center_id: 'cheongna', center_ids: ['cheongna', 'gimpo'] });
      // 사전 등록: 총괄 관리자를 고르면 체크 상자가 꺼짐(center_ids 를 보내지 않음)
      const form = page.locator('[data-pre-form]');
      await form.getByLabel('Google 계정 이메일').fill('two@example.test');
      await form.getByLabel('이름(화면 표시용)').fill('둘 실장');
      await form.getByLabel('송도센터').check();
      await form.getByLabel('산본센터').check();
      await form.screenshot({ path: path.join(OUT, `accounts-pre-form-multi-${width}.png`) });
      await form.getByRole('button', { name: '사전 등록' }).click();
      for (let i = 0; i < 100 && fn('pre_approve').length < 1; i += 1) await page.waitForTimeout(50);
      assert.deepEqual(fn('pre_approve')[0], { action: 'pre_approve', email: 'two@example.test', name: '둘 실장', role: 'manager', center_id: 'songdo', center_ids: ['songdo', 'sanbon'] });
      // 등록 뒤 칸 비우기(form.reset)가 끝난 다음에 고른다 — 먼저 고르면 비우기가 권한을 센터 관리자로 되돌린다
      await page.getByText('사전 등록했습니다.', { exact: false }).first().waitFor();
      await page.locator('[data-pre-form] [data-acc-centers]').waitFor();
      const form2 = page.locator('[data-pre-form]');
      await form2.getByLabel('권한').selectOption('owner');
      assert.equal(await form2.getByLabel('송도센터').isDisabled(), true, '총괄 관리자인데 센터 상자가 켜져 있음');
      await page.context().close();
    });
  }

  await scenario('여러 센터 360px 관리자 계정(묶음 MC 없는 DB — 지금 운영): 센터 1곳 고르기 그대로 · center_ids 를 보내지 않음', async () => {
    const page = await newPage(360);
    const fn = (action) => log.filter((l) => l.method === 'FN' && l.body.action === action).map((l) => l.body);
    const log = await mock(page, ref, { admin: OWNER, functions: { list: () => listOf(false), approve_request: () => ({ status: 'approved', admin: { id: 'n', name: 'x', role: 'manager', center_id: 'gimpo', is_master: false } }) } });
    await page.goto(`${base}/admin/accounts/`);
    const req = page.locator('[data-pending-card="req@example.test"]');
    await req.waitFor();
    assert.equal(await page.locator('[data-acc-centers]').count(), 0, '묶음 없는 DB 에 체크 상자가 보입니다');
    await req.getByLabel('소속 센터(센터 관리자만)').selectOption('gimpo');
    await req.getByRole('button', { name: '승인' }).click();
    for (let i = 0; i < 100 && fn('approve_request').length < 1; i += 1) await page.waitForTimeout(50);
    assert.deepEqual(fn('approve_request')[0], { action: 'approve_request', email: 'req@example.test', role: 'manager', center_id: 'gimpo' });
    await page.context().close();
  });
}
