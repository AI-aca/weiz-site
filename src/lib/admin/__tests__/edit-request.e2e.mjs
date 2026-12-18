/**
 * 묶음 ER(supabase/edit-requests.sql — Item 166, 원장님 결정 2026-12-18 "글은 그대로 보이고 수정 요청 → 총괄 확인 뒤 바뀜") 관리자 화면 가짜 응답 시험.
 * 실제 DB 에 닿지 않는다. admin-mock.e2e.mjs 가 같은 미리보기 서버 · 브라우저로 이어서 부른다(CI 의 admin-mock 단계). 일부만: ONLY=묶음 ER.
 *   - 묶음 없는 DB: 센터 관리자의 공개 글은 지금처럼 잠김(수정 요청 단추 없음)
 *   - 센터 관리자: 공개 글을 고쳐 [수정 요청 보내기] → 공개 글은 그대로 · 요청만 남음 · 목록 "수정 요청 중" · [수정 요청 거두기]
 *   - 돌려보낸 요청: 편집 화면 · 목록에 사유
 *   - 총괄: 확인 대기 화면의 수정 요청 → 칸마다 지금 · 바꾼 뒤 → [반영](공개 글이 바뀜) / [돌려보내기](사유 필요, 공개 글 그대로)
 * 묶음 있는 DB = tables.post_edit_requests(db-rules.mjs editRequestRest). 권한 · 잠금의 실제 판정은 PGlite 시험(supabase/tests/edit-requests-pglite.test.mjs).
 * 캡처: reports/admin-mock/er-*.png
 */
import assert from 'node:assert/strict';
import path from 'node:path';
import { MANAGER, OWNER, ROOT, checkScreen, mock } from './mock.mjs';
import { tables as auditTables } from '../../../../scripts/admin-audit/screens.mjs';

const OUT = path.join(ROOT, 'reports', 'admin-mock');
const shot = (page, name) => page.screenshot({ path: path.join(OUT, `er-${name}.png`), fullPage: true });
const rpcs = (log, fn) => log.filter((l) => l.method === 'POST' && l.table === fn);
const OLD_TITLE = '[가짜] notice 글 13';
const NEW_TITLE = '[가짜] 고친 공지 제목';

/** 묶음 있는 DB(요청 표가 있음) — rows 는 처음부터 있는 요청 */
function bundleTables(rows = []) {
  const t = auditTables();
  t.post_edit_requests = rows;
  return t;
}

const request = (o = {}) => ({
  post_id: 13, status: 'open', post_values: { title: NEW_TITLE }, event_values: null, base_updated_at: '2026-12-06T00:00:00Z',
  requested_by: MANAGER.id, requested_at: '2026-12-06T03:00:00Z', return_reason: null, reviewed_at: null, updated_at: '2026-12-06T03:00:00Z', ...o,
});

export async function editRequestScenarios({ scenario, newPage, ref, base }) {
  await scenario('묶음 ER 없는 DB 360px: 센터 관리자의 공개 글은 지금처럼 잠김 · 수정 요청 단추 없음 · 목록 꼬리표 없음', async () => {
    const page = await newPage(360);
    const log = await mock(page, ref, { admin: MANAGER, tables: auditTables() });
    await page.goto(`${base}/admin/notices/#edit-13`);
    await page.locator('[data-post-actions]').waitFor();
    assert.equal(await page.getByLabel('제목').isDisabled(), true, '제목 칸이 잠기지 않았습니다');
    assert.equal(await page.locator('[data-lock-note]').count(), 1, '잠긴 이유가 없습니다');
    assert.equal(await page.locator('[data-action="edit-request"]').count(), 0, '묶음 없는 DB 에 수정 요청 단추가 있습니다');
    assert.equal(await page.locator('[data-edit-box]').count(), 0);
    await page.goto(`${base}/admin/notices/`);
    await page.locator('.adm-card').first().waitFor();
    assert.equal(await page.locator('[data-edit-badge]').count(), 0);
    assert.equal(rpcs(log, 'post_edit_request_submit').length, 0);
    await shot(page, 'off-list-360');
    await checkScreen(page, '묶음 ER 없음 목록', 360);
  });

  await scenario('묶음 ER 없는 DB 360px: 총괄 확인 대기 화면에 수정 요청 칸이 없음', async () => {
    const page = await newPage(360);
    await mock(page, ref, { admin: OWNER, tables: auditTables() });
    await page.goto(`${base}/admin/review/`);
    await page.locator('h1').first().waitFor();
    await page.waitForTimeout(300);
    assert.equal(await page.locator('[data-edit-section]:not([hidden])').count(), 0, '묶음 없는 DB 에 수정 요청 칸이 보입니다');
  });

  for (const width of [360, 1280]) {
    await scenario(`묶음 ER 센터 관리자 ${width}px: 공개 글을 고쳐 수정 요청 보내기 → 공개 글 그대로 · 목록 "수정 요청 중" · 거두기`, async () => {
      const page = await newPage(width);
      const t = bundleTables();
      const log = await mock(page, ref, { admin: MANAGER, tables: t });
      await page.goto(`${base}/admin/notices/#edit-13`);
      await page.locator('[data-post-actions]').waitFor();
      assert.equal(await page.getByLabel('제목').isDisabled(), false, '공개 글 제목 칸이 잠겼습니다');
      assert.equal(await page.locator('[data-lock-note]').count(), 0, '수정 요청을 받는데 잠긴 이유가 보입니다');
      assert.equal(await page.locator('[data-edit-box]').getAttribute('data-edit-box'), 'none');
      await shot(page, `manager-before-${width}`);
      await page.getByLabel('제목').fill(NEW_TITLE);
      await page.locator('[data-action="edit-request"]').click();
      await page.locator('[data-edit-box="open"]').waitFor();
      const sent = rpcs(log, 'post_edit_request_submit');
      assert.equal(sent.length, 1, '수정 요청을 한 번 보내야 합니다');
      assert.equal(sent[0].body.p_post, 13);
      assert.equal(sent[0].body.p_post_values.title, NEW_TITLE);
      assert.equal(t.posts.find((p) => p.id === 13).title, OLD_TITLE, '공개 글이 바로 바뀌었습니다');
      assert.equal(t.post_edit_requests.length, 1);
      assert.deepEqual(Object.keys(t.post_edit_requests[0].post_values), ['title'], '바뀐 칸만 요청에 남아야 합니다');
      assert.equal(log.filter((l) => l.method === 'PATCH' && l.table === 'posts').length, 0, '글 표를 직접 고쳤습니다');
      assert.equal(await page.locator('[data-action="edit-request"]').textContent(), '수정 요청 보내기', '열린 요청은 같은 단추로 다시 보냄');
      await shot(page, `manager-sent-${width}`);
      await checkScreen(page, `수정 요청 중 ${width}`, width);

      await page.goto(`${base}/admin/notices/`);
      await page.locator('[data-edit-badge="open"]').waitFor();
      assert.equal(await page.locator('[data-edit-badge]').count(), 1);
      await shot(page, `manager-list-${width}`);

      await page.goto(`${base}/admin/notices/#edit-13`);
      await page.reload();
      await page.locator('[data-edit-box="open"]').waitFor();
      assert.equal(await page.getByLabel('제목').inputValue(), NEW_TITLE, '다시 열면 요청한 값이 보여야 합니다');
      await page.locator('[data-action="edit-withdraw"]').click();
      await page.locator('[data-edit-box="none"]').waitFor();
      assert.equal(t.post_edit_requests.length, 0, '거둔 요청이 남았습니다');
      assert.equal(t.posts.find((p) => p.id === 13).title, OLD_TITLE);
      assert.equal(await page.getByLabel('제목').inputValue(), OLD_TITLE, '거둔 뒤에는 공개 글 값으로 돌아가야 합니다');
    });
  }

  await scenario('묶음 ER 센터 관리자 360px: 바꾼 것 없이 보내면 막힘(요청 안 감)', async () => {
    const page = await newPage(360);
    const log = await mock(page, ref, { admin: MANAGER, tables: bundleTables() });
    await page.goto(`${base}/admin/notices/#edit-13`);
    await page.locator('[data-action="edit-request"]').click();
    await page.getByText('바뀐 내용이 없습니다').first().waitFor();
    assert.equal(rpcs(log, 'post_edit_request_submit').length, 0);
  });

  await scenario('묶음 ER 센터 관리자 360px: 돌려보낸 요청은 편집 화면 · 목록에 사유', async () => {
    const page = await newPage(360);
    await mock(page, ref, { admin: MANAGER, tables: bundleTables([request({ status: 'returned', return_reason: '[가짜] 날짜를 다시 확인해 주세요', reviewed_at: '2026-12-06T04:00:00Z' })]) });
    await page.goto(`${base}/admin/notices/`);
    await page.locator('[data-edit-badge="returned"]').waitFor();
    assert.match(await page.locator('[data-edit-return-reason]').textContent(), /날짜를 다시 확인해 주세요/);
    await shot(page, 'manager-returned-list-360');
    await page.goto(`${base}/admin/notices/#edit-13`);
    await page.locator('[data-edit-box="returned"]').waitFor();
    assert.match(await page.locator('[data-edit-reason]').textContent(), /날짜를 다시 확인해 주세요/);
    assert.equal(await page.locator('[data-action="edit-request"]').textContent(), '고쳐서 다시 보내기');
    await shot(page, 'manager-returned-360');
    await checkScreen(page, '돌려보낸 수정 요청', 360);
  });

  for (const width of [360, 1280]) {
    await scenario(`묶음 ER 총괄 ${width}px: 확인 대기 화면의 수정 요청 → 지금 · 바꾼 뒤 → 반영하면 공개 글이 바뀜`, async () => {
      const page = await newPage(width);
      const t = bundleTables([request({ post_values: { title: NEW_TITLE, summary: '[가짜] 새 요약' } })]);
      const log = await mock(page, ref, { admin: OWNER, tables: t });
      await page.goto(`${base}/admin/review/`);
      await page.locator('[data-edit-item="13"]').waitFor();
      await shot(page, `owner-list-${width}`);
      await page.locator('[data-edit-item="13"] a').click();
      await page.locator('[data-edit-diff]').waitFor();
      assert.deepEqual(await page.locator('[data-diff]').evaluateAll((els) => els.map((e) => e.getAttribute('data-diff'))), ['post.title', 'post.summary']);
      assert.match(await page.locator('[data-diff="post.title"] [data-side="before"]').textContent(), /notice 글 13/);
      assert.match(await page.locator('[data-diff="post.title"] [data-side="after"]').textContent(), /고친 공지 제목/);
      await shot(page, `owner-diff-${width}`);
      await checkScreen(page, `수정 요청 비교 ${width}`, width);
      await page.locator('[data-action="edit-apply"]').click();
      // [가짜] 대괄호: 첫 누름은 자동 검사 확인(반영 안 함), 한 번 더 누르면 반영
      await page.locator('[data-edit-error]').getByText('그대로 반영합니다').waitFor();
      assert.equal(rpcs(log, 'post_edit_request_apply').length, 0, '대괄호 확인 전에 반영했습니다');
      await page.locator('[data-action="edit-apply"]').click();
      await page.getByText('반영했습니다. 공개 글이 바뀌었습니다.').waitFor();
      assert.equal(rpcs(log, 'post_edit_request_apply').length, 1);
      const post = t.posts.find((p) => p.id === 13);
      assert.equal(post.title, NEW_TITLE, '반영했는데 공개 글이 그대로입니다');
      assert.equal(post.summary, '[가짜] 새 요약');
      assert.equal(post.status, 'published');
      assert.equal(t.post_edit_requests.length, 0);
    });
  }

  await scenario('묶음 ER 총괄 360px: 돌려보내기는 사유가 있어야 하고, 보내면 공개 글 그대로 · 요청은 돌려보냄', async () => {
    const page = await newPage(360);
    const t = bundleTables([request()]);
    const log = await mock(page, ref, { admin: OWNER, tables: t });
    await page.goto(`${base}/admin/review/#edit-13`);
    await page.locator('[data-edit-diff]').waitFor();
    await page.locator('[data-action="edit-return"]').click();
    await page.waitForTimeout(200);
    assert.equal(rpcs(log, 'post_edit_request_return').length, 0, '사유 없이 돌려보냈습니다');
    await page.getByLabel('돌려보낼 때 사유(한 줄)').fill('[가짜] 제목을 원래대로 두세요');
    await page.locator('[data-action="edit-return"]').click();
    await page.getByText('돌려보냈습니다. 공개 글은 그대로입니다.').waitFor();
    assert.equal(rpcs(log, 'post_edit_request_return').length, 1);
    assert.equal(t.post_edit_requests[0].status, 'returned');
    assert.equal(t.post_edit_requests[0].return_reason, '[가짜] 제목을 원래대로 두세요');
    assert.equal(t.posts.find((p) => p.id === 13).title, OLD_TITLE);
  });
}
