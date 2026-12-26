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
import { EV, NP } from './event.e2e.mjs';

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
    assert.equal(await page.getByLabel(/제목(?! 얹지)/).isDisabled(), true, '제목 칸이 잠기지 않았습니다');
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
      assert.equal(await page.getByLabel(/제목(?! 얹지)/).isDisabled(), false, '공개 글 제목 칸이 잠겼습니다');
      assert.equal(await page.locator('[data-lock-note]').count(), 0, '수정 요청을 받는데 잠긴 이유가 보입니다');
      assert.equal(await page.locator('[data-edit-box]').getAttribute('data-edit-box'), 'none');
      await shot(page, `manager-before-${width}`);
      await page.getByLabel(/제목(?! 얹지)/).fill(NEW_TITLE);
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
      // 대시보드 "확인 대기"와 같은 셈(PR 398 채점 −1: 대시보드 1건인데 목록 위에는 0건)
      const pend = t.posts.filter((p) => p.type === 'notice' && p.status === 'pending').length;
      const head = await page.locator('.adm-count, [role="status"]').filter({ hasText: '확인 대기' }).first().textContent();
      assert.ok(head.includes(`확인 대기 ${pend + 1}건(공개 글 수정 요청 1건 포함)`), `목록 위 셈이 대시보드와 다름: ${head}`);
      await shot(page, `manager-list-${width}`);

      await page.goto(`${base}/admin/notices/#edit-13`);
      await page.reload();
      await page.locator('[data-edit-box="open"]').waitFor();
      assert.equal(await page.getByLabel(/제목(?! 얹지)/).inputValue(), NEW_TITLE, '다시 열면 요청한 값이 보여야 합니다');
      await page.locator('[data-action="edit-withdraw"]').click();
      await page.locator('[data-edit-box="none"]').waitFor();
      assert.equal(t.post_edit_requests.length, 0, '거둔 요청이 남았습니다');
      assert.equal(t.posts.find((p) => p.id === 13).title, OLD_TITLE);
      assert.equal(await page.getByLabel(/제목(?! 얹지)/).inputValue(), OLD_TITLE, '거둔 뒤에는 공개 글 값으로 돌아가야 합니다');
    });
  }

  for (const width of [360, 1280])
    await scenario(`확인 대기 셈 ${width}px: 기다리는 글이 목록 뒤쪽(20건 밖)에 있어도 목록 위 숫자가 대시보드와 같다 · 설명회 안내 글은 따로 적는다`, async () => {
      const page = await newPage(width);
      const t = bundleTables([request()]);
      const base0 = t.posts.find((p) => p.id === 13);
      const row = (id, o) => ({ ...structuredClone(base0), id, title: `[가짜] 글 ${id}`, pinned: false, updated_at: `2026-12-20T00:${String(59 - (id % 60)).padStart(2, '0')}:00Z`, ...o });
      t.posts = [...Array.from({ length: 24 }, (_, i) => row(900 + i)), row(950, { status: 'pending', updated_at: '2026-11-01T00:00:00Z' }), row(951, { status: 'pending', template: 'event_notice', updated_at: '2026-11-01T00:00:00Z' }), { ...base0, pinned: false, updated_at: '2026-10-01T00:00:00Z' }];
      const count = (s) => {
        const q = new URLSearchParams(decodeURIComponent(s));
        const is = (k, v) => !q.get(k) || String(v) === q.get(k).replace(/^eq\./, '');
        if ([...q.keys()].includes('return_reason')) return 0;
        return t.posts.filter((p) => is('type', p.type) && is('status', p.status) && is('template', p.template)).length;
      };
      await mock(page, ref, { admin: MANAGER, tables: t, counts: { posts: count, events: (s) => (/status=eq\.pending/.test(decodeURIComponent(s)) ? 1 : 0), results: () => 0 } });
      // 가짜 서버는 쪽을 나누지 않고 전체 건수도 알려 주지 않는다 — 글 읽기만 실제 서버처럼(상태 · 번호로 거르고, 전체 건수와 함께 잘라서) 답한다
      await page.route('**/rest/v1/posts?*', async (r) => {
        const u = new URL(r.request().url());
        const q = u.searchParams;
        if (r.request().method() !== 'GET' || !q.has('type') || !q.has('limit')) return r.fallback();
        const ids = /^in\.\((.*)\)$/.exec(q.get('id') ?? '')?.[1].split(',');
        const rows = t.posts.filter((p) => q.get('type') === `eq.${p.type}` && (!q.has('status') || q.get('status') === `eq.${p.status}`) && (!ids || ids.includes(String(p.id)))).sort((a, b) => b.updated_at.localeCompare(a.updated_at));
        const from = Number(q.get('offset') ?? 0);
        return r.fulfill({ json: rows.slice(from, from + Number(q.get('limit'))), headers: { 'access-control-allow-origin': '*', 'access-control-expose-headers': 'content-range', 'content-range': `${from}-${from}/${rows.length}` } });
      });
      await page.goto(`${base}/admin/`);
      const stat = page.locator('[data-stat="확인 대기"]');
      await stat.waitFor();
      const dash = (await stat.innerText()).replace(/\s+/g, ' ');
      await page.goto(`${base}/admin/notices/`);
      await page.locator('.adm-card').first().waitFor();
      const head = page.locator('.adm-count').filter({ hasText: '확인 대기' }).first();
      await head.waitFor();
      const said = await head.textContent();
      if (process.env.FIX_SHOTS) {
        await page.evaluate(() => scrollTo(0, 0));
        await page.screenshot({ path: `${process.env.FIX_SHOTS}/waiting-${width}.png` });
      }
      assert.match(said, /^20건 \(더 있음\)/, `시험 전제: ${said}`);
      // 대시보드: 일반 글 1 + 수정 요청 1 + 설명회(짝) 1 = 3
      assert.match(dash, /3건/, dash);
      assert.match(said, /확인 대기 3건\(공개 글 수정 요청 1건 · 설명회 안내 글 1건 포함\)/, `대시보드 "${dash}" 와 다름: ${said}`);
    });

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
      // [← 확인 대기 목록]과 아래 꼬리표 줄 사이가 붙지 않는다(관리자 화면 걷기 12-23 2-8)
      const backBox = await page.getByRole('link', { name: '← 확인 대기 목록' }).boundingBox();
      const headBox = await page.locator('.adm-post-head').first().boundingBox();
      assert.ok(headBox.y - (backBox.y + backBox.height) >= 8, `뒤로 단추와 꼬리표 줄 사이 ${headBox.y - (backBox.y + backBox.height)}px`);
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
    await page.getByLabel('사유 한 줄').fill('[가짜] 제목을 원래대로 두세요');
    await page.locator('[data-action="edit-return"]').click();
    await page.getByText('돌려보냈습니다. 공개 글은 그대로입니다.').waitFor();
    assert.equal(rpcs(log, 'post_edit_request_return').length, 1);
    assert.equal(t.post_edit_requests[0].status, 'returned');
    assert.equal(t.post_edit_requests[0].return_reason, '[가짜] 제목을 원래대로 두세요');
    assert.equal(t.posts.find((p) => p.id === 13).title, OLD_TITLE);
  });

  // ── PR #259 채점 고칠 것(fix1) ────────────────────────────────
  const owner = async (width, t) => {
    const page = await newPage(width);
    const log = await mock(page, ref, { admin: OWNER, tables: t });
    return { page, log };
  };
  const applyTwice = async (page) => {
    // [가짜] 대괄호는 첫 누름에 확인만 받는다 — 두 번째부터 다른 관문이 막는지 본다
    await page.locator('[data-action="edit-apply"]').click();
    await page.locator('[data-edit-error]:not([hidden])').waitFor();
    await page.locator('[data-action="edit-apply"]').click();
    await page.waitForTimeout(300);
  };
  const errorOf = (page) => page.locator('[data-edit-error]').textContent();

  await scenario('묶음 ER 막는 문제 1 총괄 360px: 바꾼 본문의 사람 이름은 이름 검사에 걸려 반영되지 않음', async () => {
    const t = bundleTables([request({ post_values: { body: '김민준 학생이 발표 대회에서 상을 받았습니다.' } })]);
    const { page, log } = await owner(360, t);
    await page.goto(`${base}/admin/review/#edit-13`);
    await page.locator('[data-edit-check="hits"]').waitFor();
    assert.ok(await page.locator('[data-check-kind="person_name"]').count(), '사람 이름 줄이 자동 검사에 없습니다');
    await page.locator('[data-action="edit-apply"]').click();
    await page.waitForTimeout(300);
    await page.locator('[data-action="edit-apply"]').click();
    await page.waitForTimeout(300);
    assert.match(await errorOf(page), /사람 이름으로 보이는 낱말이 있어 반영하지 않았습니다/);
    assert.equal(rpcs(log, 'post_edit_request_apply').length, 0, '이름 검사를 건너뛰고 반영했습니다');
    assert.equal(t.posts.find((p) => p.id === 13).body, '[가짜] 본문입니다.');
    await shot(page, 'fix1-name-360');
  });

  await scenario('묶음 ER 막는 문제 1 총괄 360px: 설명회 일정 칸(장소 전화번호 · 설명 이메일)도 개인정보 검사에 걸려 반영되지 않음', async () => {
    const t = bundleTables([request({ post_id: 801, post_values: {}, event_values: { location: '문의 010-9876-5432', body: '문의 teacher99@example.com' }, base_updated_at: '2026-12-05T00:00:00Z', base_event_updated_at: '2026-12-05T00:00:00Z' })]);
    t.posts = [NP({ status: 'published', published_at: '2026-12-04T00:00:00Z' })];
    t.events = [EV({ status: 'published', is_visible: true, published_at: '2026-12-04T00:00:00Z' })];
    const { page, log } = await owner(360, t);
    await page.goto(`${base}/admin/review/#edit-801`);
    await page.locator('[data-edit-check="hits"]').waitFor();
    const report = await page.locator('[data-edit-check]').textContent();
    assert.match(report, /장소/, '일정 장소가 검사되지 않았습니다');
    assert.match(report, /일정 설명/, '일정 설명이 검사되지 않았습니다');
    await page.locator('[data-action="edit-apply"]').click();
    await page.waitForTimeout(300);
    assert.match(await errorOf(page), /반영하지 않았습니다/);
    assert.equal(rpcs(log, 'post_edit_request_apply').length, 0, '개인정보가 든 일정을 반영했습니다');
    assert.equal(t.events[0].location, '가짜 시험 3층 강의실');
    await shot(page, 'fix1-event-pii-360');
  });

  await scenario('묶음 ER 막는 문제 1 총괄 360px: 센터 이야기의 가림 기록 없는 새 사진은 사진 관문에 걸려 반영되지 않음', async () => {
    const t = bundleTables([request({ post_id: 21, post_values: { images: [{ url: 'https://example.invalid/raw-new.webp', alt: '수업' }] } })]);
    const { page, log } = await owner(360, t);
    await page.goto(`${base}/admin/review/#edit-21`);
    await page.locator('[data-edit-gates="bad"]').waitFor();
    assert.match(await page.locator('[data-edit-gates]').textContent(), /가리기를 거치지 않은 사진/);
    await applyTwice(page);
    assert.match(await errorOf(page), /가리기를 거치지 않은 사진/);
    assert.equal(rpcs(log, 'post_edit_request_apply').length, 0, '가리지 않은 사진을 반영했습니다');
    assert.deepEqual(t.posts.find((p) => p.id === 21).images, []);
  });

  await scenario('묶음 ER 막는 문제 2 총괄 360px: 요청 뒤 공개 글이 바뀌었으면 "다시 보았습니다" 확인 없이 반영하지 않음 · 확인하면 반영', async () => {
    const t = bundleTables([request({ base_updated_at: '2026-12-05T00:00:00Z' })]);
    const { page, log } = await owner(360, t);
    await page.goto(`${base}/admin/review/#edit-13`);
    await page.locator('[data-edit-stale]').waitFor();
    await applyTwice(page);
    assert.match(await errorOf(page), /요청을 만든 뒤 공개 글이 바뀌었습니다/);
    assert.equal(rpcs(log, 'post_edit_request_apply').length, 0, '확인 없이 반영했습니다');
    await shot(page, 'fix1-stale-360');
    await page.locator('[data-edit-stale-ok]').check();
    await page.locator('[data-action="edit-apply"]').click();
    await page.getByText('반영했습니다. 공개 글이 바뀌었습니다.').waitFor();
    const call = rpcs(log, 'post_edit_request_apply')[0].body;
    assert.equal(call.p_stale_ok, true);
    assert.equal(call.p_post_updated_at, '2026-12-06T00:00:00Z', '본 공개 글 시각을 보내야 합니다');
    assert.equal(t.posts.find((p) => p.id === 13).title, NEW_TITLE);
  });

  await scenario('묶음 ER 막는 문제 2 총괄 360px: 비교 화면을 연 뒤 공개 글이 바뀌면 반영하지 않음(조용히 덮어쓰지 않음)', async () => {
    const t = bundleTables([request()]);
    const { page, log } = await owner(360, t);
    await page.goto(`${base}/admin/review/#edit-13`);
    await page.locator('[data-edit-diff]').waitFor();
    // 다른 창에서 총괄이 직접 고침
    Object.assign(t.posts.find((p) => p.id === 13), { title: '[가짜] 다른 창에서 고친 제목', updated_at: '2026-12-07T00:00:00Z' });
    await applyTwice(page);
    assert.match(await errorOf(page), /비교 화면을 연 뒤 공개 글이 바뀌었습니다/);
    assert.equal(rpcs(log, 'post_edit_request_apply').length, 1);
    assert.equal(t.posts.find((p) => p.id === 13).title, '[가짜] 다른 창에서 고친 제목', '총괄이 고친 제목을 덮어썼습니다');
    assert.equal(t.post_edit_requests.length, 1);
  });

  await scenario('묶음 ER 막는 문제 3 총괄 360px: 머리 메뉴 · 대시보드 "확인 대기"에 수정 요청이 들어가고, 반영하면 줄어듦', async () => {
    const badge = async (page) => {
      await page.locator('[data-review-count]:not([hidden])').waitFor();
      return Number.parseInt(await page.locator('[data-review-count]').textContent(), 10);
    };
    const { page: p0 } = await owner(360, bundleTables([]));
    await p0.goto(`${base}/admin/`);
    const n0 = await badge(p0);
    await p0.close();
    const t = bundleTables([request()]);
    const { page } = await owner(360, t);
    await page.goto(`${base}/admin/`);
    assert.equal(await badge(page), n0 + 1, '메뉴 확인 대기 숫자에 수정 요청이 없습니다');
    await page.locator('[data-dash-edit="1"]').waitFor();
    assert.match(await page.locator('.adm-stat--wait').textContent(), new RegExp(`${n0 + 1}건`));
    await shot(page, 'fix1-dashboard-360');
    await page.goto(`${base}/admin/review/#edit-13`);
    await page.locator('[data-edit-diff]').waitFor();
    await page.locator('[data-action="edit-apply"]').click();
    await page.locator('[data-action="edit-apply"]').click();
    await page.getByText('반영했습니다. 공개 글이 바뀌었습니다.').waitFor();
    await page.waitForFunction((n) => Number.parseInt(document.querySelector('[data-review-count]')?.textContent ?? '', 10) === n, n0);
  });

  await scenario('묶음 ER 막는 문제 3 총괄: 확인 대기 글이 없어도 수정 요청이 있으면 대시보드가 "없습니다"라고 하지 않음', async () => {
    const t = bundleTables([request()]);
    t.posts = t.posts.filter((p) => p.status !== 'pending');
    t.events = t.events.filter((e) => e.status !== 'pending');
    t.results = [];
    const { page } = await owner(360, t);
    await page.goto(`${base}/admin/`);
    await page.locator('[data-dash-edit="1"]').waitFor();
    assert.equal(await page.getByText('확인을 기다리는 글이 없습니다.').count(), 0);
  });

  const askPair = () => {
    const t = bundleTables([]);
    t.posts = [NP({ status: 'published', published_at: '2026-12-04T00:00:00Z' })];
    t.events = [EV({ status: 'published', is_visible: true, published_at: '2026-12-04T00:00:00Z' })];
    return t;
  };
  const toRequestStep = async (page) => {
    await page.locator('[data-post-actions] [data-action="next"]').click();
    await page.locator('[data-write-step="preview"]').waitFor();
    await page.locator('[data-post-actions] [data-action="next"]').click();
    await page.locator('[data-write-check]:not([data-write-check="loading"])').waitFor();
  };

  await scenario('묶음 ER 막는 문제 4 센터 관리자 360px: 공개 설명회 수정 요청 중 자동 보관 · 보내기 실패 때 사실대로 안내 · 화면 이름 "공개 글 수정 요청"', async () => {
    const t = askPair();
    const page = await newPage(360);
    const log = await mock(page, ref, { admin: MANAGER, tables: t });
    await page.goto(`${base}/admin/write/?id=801`);
    await page.locator('[data-write-step="info"]').waitFor();
    assert.equal(await page.locator('.adm-h1').textContent(), '공개 글 수정 요청');
    await page.locator('[data-field="ev_location"]').fill('가짜 시험 5층 강의실');
    await page.waitForTimeout(900);
    const kept = await page.evaluate(() => Object.keys(localStorage).filter((k) => k.endsWith(':notice:801')).map((k) => localStorage.getItem(k)));
    assert.equal(kept.length, 1, '수정 요청 중 고친 내용이 이 기기에 보관되지 않았습니다');
    assert.match(kept[0], /가짜 시험 5층 강의실/);
    await toRequestStep(page);
    assert.match(await page.locator('[data-step-nav]').textContent(), /수정 요청/);
    // 그 사이 다른 기기에서 요청이 생김 → 보내기 실패(P0001)
    t.post_edit_requests.push(request({ post_id: 801, post_values: {}, event_values: { location: '가짜 시험 다른 기기' }, updated_at: '2026-12-06T05:00:00Z' }));
    await page.locator('[data-action="edit-request"]').click();
    await page.locator('[data-post-error]:not([hidden])').waitFor();
    assert.match(await page.locator('[data-post-error]').textContent(), /쓰던 내용은 이 기기에 남아 있습니다/);
    assert.equal(rpcs(log, 'post_edit_request_submit').length, 1);
  });

  for (const width of [360, 1280]) {
    await scenario(`묶음 ER 설명회 안내 글 ${width}px: 센터 관리자가 일정 장소를 고쳐 수정 요청 → 일정 그대로 → 총괄이 일정 비교를 보고 반영하면 글 · 일정이 함께 바뀜`, async () => {
      const t = askPair();
      const page = await newPage(width);
      const log = await mock(page, ref, { admin: MANAGER, tables: t });
      await page.goto(`${base}/admin/write/?id=801`);
      await page.locator('[data-write-step="info"]').waitFor();
      await page.locator('[data-edit-box="none"]').waitFor();
      await page.locator('[data-field="ev_location"]').fill('가짜 시험 5층 강의실');
      await page.locator('[data-field="title"]').fill('가짜 시험 겨울 설명회(장소 바뀜)');
      await toRequestStep(page);
      await shot(page, `fix1-event-ask-${width}`);
      await page.locator('[data-action="edit-request"]').click();
      await page.locator('[data-write-done="edit-request"]').waitFor();
      const sent = rpcs(log, 'post_edit_request_submit')[0].body;
      assert.equal(sent.p_event_values.location, '가짜 시험 5층 강의실');
      assert.equal(sent.p_post_values.title, '가짜 시험 겨울 설명회(장소 바뀜)');
      assert.equal(t.events[0].location, '가짜 시험 3층 강의실', '보냈는데 일정이 바로 바뀌었습니다');
      assert.equal(t.posts[0].title, '가짜 시험 겨울 설명회');
      assert.equal(log.filter((l) => l.method === 'POST' && l.table === 'event_notice_update').length, 0);
      await shot(page, `fix1-event-sent-${width}`);
      await checkScreen(page, `설명회 수정 요청 보낸 뒤 ${width}`, width);

      const op = await newPage(width);
      const olog = await mock(op, ref, { admin: OWNER, tables: t });
      await op.goto(`${base}/admin/review/#edit-801`);
      await op.locator('[data-edit-diff]').waitFor();
      const keys = await op.locator('[data-diff]').evaluateAll((els) => els.map((e) => e.getAttribute('data-diff')));
      // 글 제목을 바꾸면 짝 일정 제목도 같이 바뀐다(글쓰기 화면 짝 규칙)
      assert.deepEqual(keys, ['post.title', 'event.title', 'event.location']);
      await shot(op, `fix1-event-diff-${width}`);
      await checkScreen(op, `설명회 수정 요청 비교 ${width}`, width);
      await op.locator('[data-action="edit-apply"]').click();
      await op.getByText('반영했습니다. 공개 글이 바뀌었습니다.').waitFor();
      assert.equal(rpcs(olog, 'post_edit_request_apply').length, 1);
      assert.equal(t.events[0].location, '가짜 시험 5층 강의실');
      assert.equal(t.posts[0].title, '가짜 시험 겨울 설명회(장소 바뀜)');
      assert.equal(t.post_edit_requests.length, 0);
    });
  }

  await scenario('묶음 ER 막는 문제 5 센터 관리자 360px: 수정 요청 화면에서 맨 위 고정은 잠기고 이유가 보임', async () => {
    const page = await newPage(360);
    await mock(page, ref, { admin: MANAGER, tables: bundleTables() });
    await page.goto(`${base}/admin/notices/#edit-13`);
    await page.locator('[data-edit-box="none"]').waitFor();
    assert.equal(await page.locator('[data-field="pinned"]').isDisabled(), true, '맨 위 고정을 고칠 수 있습니다');
    await page.locator('[data-pinned-locked]').waitFor();
  });

  await scenario('묶음 ER 총괄 결정: 글을 내려도 요청은 남고(상자 그대로) 반영만 막힘 · 안내 한 줄 · 총괄 화면에 요청한 사람 이름', async () => {
    const t = bundleTables([request()]);
    t.admins = [
      { id: OWNER.id, name: OWNER.name, role: 'owner', center_id: null },
      { id: MANAGER.id, name: '[가짜] 송도 실장', role: 'manager', center_id: 'songdo' },
    ];
    const page = await newPage(360);
    await mock(page, ref, { admin: MANAGER, tables: t });
    await page.goto(`${base}/admin/notices/#edit-13`);
    await page.locator('[data-edit-box="open"]').waitFor();
    await page.locator('[data-action="unpublish"]').click();
    await page.waitForFunction(() => document.querySelector('[data-admin-toast]')?.textContent);
    await page.locator('[data-edit-box="open"]').waitFor();
    await page.locator('[data-edit-paused]').waitFor();
    assert.equal(t.posts.find((p) => p.id === 13).status, 'draft');
    assert.equal(t.post_edit_requests.length, 1, '내렸는데 요청이 사라졌습니다');
    assert.equal(await page.getByText('[가짜] 송도 실장').count(), 0, '센터 관리자에게 요청한 사람 이름을 보였습니다');
    await shot(page, 'fix1-paused-manager-360');

    const { page: op, log } = await owner(360, t);
    await op.goto(`${base}/admin/review/#edit-13`);
    await op.locator('[data-edit-unpublished]').waitFor();
    assert.equal(await op.locator('[data-action="edit-apply"]').isDisabled(), true);
    assert.match(await op.locator('[data-edit-from]').textContent(), /\[가짜\] 송도 실장 · 요청 /);
    assert.equal(rpcs(log, 'post_edit_request_apply').length, 0);
    await shot(op, 'fix1-paused-owner-360');
  });
  // ── PR #259 재채점 권고(polish-6) ────────────────────────────────
  await scenario('묶음 ER 권고 3 센터 관리자 360px: 공지 수정 요청 보내기가 실패하고 기기 보관도 못 했으면 "이 기기에 남아 있습니다"라고 하지 않음', async () => {
    const t = bundleTables([]);
    const page = await newPage(360);
    // 이 기기 보관(글 보관본)만 실패하게 — 로그인 정보 등 다른 저장은 그대로
    await page.addInitScript(() => {
      const set = Storage.prototype.setItem;
      Storage.prototype.setItem = function (k, v) {
        if (String(k).startsWith('weiz.admin.draft')) throw new DOMException('full', 'QuotaExceededError');
        return set.call(this, k, v);
      };
    });
    const log = await mock(page, ref, { admin: MANAGER, tables: t });
    await page.goto(`${base}/admin/notices/#edit-13`);
    await page.locator('[data-edit-box="none"]').waitFor();
    await page.getByLabel(/제목(?! 얹지)/).fill(NEW_TITLE);
    // 그 사이 다른 기기에서 요청이 생김 → 보내기 실패
    t.post_edit_requests.push(request({ post_values: { title: '[가짜] 다른 기기 제목' }, updated_at: '2026-12-06T05:00:00Z' }));
    await page.locator('[data-action="edit-request"]').click();
    await page.locator('[data-post-error]:not([hidden])').waitFor();
    const msg = await page.locator('[data-post-error]').textContent();
    assert.doesNotMatch(msg, /이 기기에 남아 있습니다/, '보관하지 못했는데 이 기기에 남아 있다고 합니다');
    assert.match(msg, /이 기기에 보관하지 못했습니다/);
    // 두 문장이 다른 행동을 권하지 않는다: 충돌(다시 열어 확인)이면 "따로 복사해 둔 뒤 다시 열어 확인" 하나(PR #261 채점 권고 2)
    assert.doesNotMatch(msg, /닫지 말고 다시 누르세요/, msg);
    assert.match(msg, /쓴 내용을 따로 복사해 둔 뒤 다시 열어 확인하세요\./, msg);
    assert.equal(rpcs(log, 'post_edit_request_submit').length, 1);
    await shot(page, 'p6-notkept-360');
  });

  await scenario('묶음 ER 권고 6 총괄 360px: 가림 기록 없이 공개된 옛 센터 이야기 사진은 제목만 고친 요청을 막지 않음(사진 확인 칸을 보고 반영)', async () => {
    const OLD = 'https://example.invalid/old-story.webp';
    const t = bundleTables([request({ post_id: 21, post_values: { title: '[가짜] 이야기 고친 제목' } })]);
    Object.assign(t.posts.find((p) => p.id === 21), { images: [{ url: OLD, alt: '수업' }], cover_url: OLD, body: `[가짜] 본문입니다.\n![수업](${OLD})`, template_data: null });
    const { page, log } = await owner(360, t);
    await page.goto(`${base}/admin/review/#edit-21`);
    await page.locator('[data-edit-gates="ok"]').waitFor();
    await page.locator('[data-review-photos]').waitFor();
    await shot(page, 'p6-old-story-360');
    // "가리기 안 거침" 옛 사진은 한 번 크게 열어 본 뒤에만 확인 칸이 표시된다(PR #261 채점 권고 3)
    await page.locator('[data-photo-seen]').click();
    assert.equal(await page.locator('[data-photo-seen]').isChecked(), false, '열어 보지 않고 확인 칸이 표시됨');
    assert.equal(await page.locator('[data-photo-seen-hint]').textContent(), '"가리기 안 거침" 사진은 한 번 크게 열어 본 뒤 확인할 수 있습니다: [이미지 1]. 그림을 눌러 확인해 주세요.');
    await shot(page, 'p6-old-story-unopened-360');
    assert.match(await page.locator('[data-review-photos] > .adm-help').first().textContent(), /"가리기 안 거침" · "가린 곳 없음" 사진은 한 번 크게 열어 봐야 확인 · 반영할 수 있습니다/);
    await page.locator('[data-photo-open="1"]').click();
    await page.locator('[data-photo-big][open]').waitFor();
    await page.locator('[data-photo-big-close]').click();
    // 사진을 열면 안내가 바로 지워진다(칸을 다시 누르기 전에도, PR #265 채점 권고 2)
    assert.equal(await page.locator('[data-photo-seen-hint]').textContent(), '', '사진을 연 뒤에도 안내가 남음');
    await page.locator('[data-photo-seen]').check();
    await applyTwice(page);
    assert.equal(rpcs(log, 'post_edit_request_apply').length, 1, '옛 사진 글의 요청을 반영하지 못했습니다');
    await page.getByText('반영했습니다. 공개 글이 바뀌었습니다.').waitFor();
    assert.equal(t.posts.find((p) => p.id === 21).title, '[가짜] 이야기 고친 제목');
  });

  await scenario('PR #267 채점 권고 3 총괄 360px: "가리기 안 거침" 옛 사진이 두 장이면 한 장만 연 뒤 안내가 남은 사진 이름으로 바뀌고, 둘 다 열면 지워짐', async () => {
    const OLD1 = 'https://example.invalid/old-story-1.webp';
    const OLD2 = 'https://example.invalid/old-story-2.webp';
    const t = bundleTables([request({ post_id: 21, post_values: { title: '[가짜] 이야기 고친 제목' } })]);
    Object.assign(t.posts.find((p) => p.id === 21), { images: [{ url: OLD1, alt: '수업' }, { url: OLD2, alt: '실험' }], cover_url: OLD1, body: `[가짜] 본문입니다.\n![수업](${OLD1})\n![실험](${OLD2})`, template_data: null });
    const { page } = await owner(360, t);
    await page.goto(`${base}/admin/review/#edit-21`);
    await page.locator('[data-review-photos]').waitFor();
    await page.locator('[data-photo-seen]').click();
    assert.match(await page.locator('[data-photo-seen-hint]').textContent(), /\[이미지 1\]/);
    await page.locator('[data-photo-open="1"]').click();
    await page.locator('[data-photo-big][open]').waitFor();
    await page.locator('[data-photo-big-close]').click();
    // 한 장만 열었으면 남은 사진 이름으로 바뀐다(지워지지 않음)
    assert.equal(await page.locator('[data-photo-seen-hint]').textContent(), '"가리기 안 거침" 사진은 한 번 크게 열어 본 뒤 확인할 수 있습니다: [이미지 2]. 그림을 눌러 확인해 주세요.');
    await page.locator('[data-photo-open="2"]').click();
    await page.locator('[data-photo-big][open]').waitFor();
    await page.locator('[data-photo-big-close]').click();
    assert.equal(await page.locator('[data-photo-seen-hint]').textContent(), '', '두 장을 다 연 뒤에도 안내가 남음');
    await page.locator('[data-photo-seen]').check();
    assert.equal(await page.locator('[data-photo-seen]').isChecked(), true);
  });

  await scenario('묶음 ER 권고 6 총괄 360px: 옛 이야기라도 요청에 새로 넣은 사진은 가림 기록이 없으면 그대로 막힘', async () => {
    const OLD = 'https://example.invalid/old-story.webp';
    const t = bundleTables([request({ post_id: 21, post_values: { images: [{ url: OLD, alt: '수업' }, { url: 'https://example.invalid/raw-new.webp', alt: '새' }] } })]);
    Object.assign(t.posts.find((p) => p.id === 21), { images: [{ url: OLD, alt: '수업' }], template_data: null });
    const { page, log } = await owner(360, t);
    await page.goto(`${base}/admin/review/#edit-21`);
    await page.locator('[data-edit-gates="bad"]').waitFor();
    assert.match(await page.locator('[data-edit-gates]').textContent(), /이미지 2/);
    assert.equal(rpcs(log, 'post_edit_request_apply').length, 0);
  });

  const eventAsk = (o = {}) => {
    const t = bundleTables([request({ post_id: 801, post_values: {}, event_values: { location: '가짜 시험 5층 강의실' }, base_updated_at: '2026-12-05T00:00:00Z', base_event_updated_at: '2026-12-05T00:00:00Z' })]);
    t.posts = [NP({ status: 'published', published_at: '2026-12-04T00:00:00Z' })];
    t.events = [EV({ status: 'published', is_visible: true, published_at: '2026-12-04T00:00:00Z', ...o })];
    t.audit_logs = [];
    return t;
  };

  await scenario('묶음 ER 권고 1 총괄 360px: 요청 뒤 일정 마감만 했으면 "요청 뒤 바뀜" 확인 없이 반영(목록 카드도 표시 없음)', async () => {
    const t = eventAsk({ is_closed: true, closed_at: '2026-12-06T02:00:00Z', closed_reason: 'manual', updated_at: '2026-12-06T02:00:00Z' });
    t.audit_logs.push({ id: 1, target_type: 'events', target_id: 'ev-a', action: 'event.close', created_at: '2026-12-06T02:00:00Z', meta: { fields: ['closed_reason', 'is_closed'] } });
    const { page, log } = await owner(360, t);
    await page.goto(`${base}/admin/review/`);
    await page.locator('[data-edit-item="801"]').waitFor();
    assert.doesNotMatch(await page.locator('[data-edit-item="801"] [data-edit-from]').textContent(), /요청 뒤 공개 글이 바뀜/, '마감만 했는데 목록이 바뀜이라고 합니다');
    await page.goto(`${base}/admin/review/#edit-801`);
    await page.locator('[data-edit-close-only]').waitFor();
    assert.equal(await page.locator('[data-edit-stale], [data-edit-stale-ok]').count(), 0, '마감만 했는데 "요청 뒤 바뀜" 확인을 묻습니다');
    await shot(page, 'p6-close-only-360');
    await page.locator('[data-action="edit-apply"]').click();
    await page.getByText('반영했습니다. 공개 글이 바뀌었습니다.').waitFor();
    const call = rpcs(log, 'post_edit_request_apply')[0].body;
    assert.equal(call.p_event_updated_at, '2026-12-06T02:00:00Z');
    assert.equal(call.p_stale_ok, true, '일정 시각이 바뀐 반영은 DB 가 "다시 보았음"을 받아야 합니다');
    assert.equal(t.events[0].location, '가짜 시험 5층 강의실');
    assert.equal(t.events[0].is_closed, true, '마감이 풀렸습니다');
  });

  await scenario('묶음 ER 권고 1 총괄 360px: 방문자 신청으로 정원이 차 자동 마감된 것(기록 없음)도 마감뿐으로 봄', async () => {
    const t = eventAsk({ is_closed: true, closed_at: '2026-12-06T02:00:00Z', closed_reason: 'full', updated_at: '2026-12-06T02:00:00Z' });
    const { page } = await owner(360, t);
    await page.goto(`${base}/admin/review/#edit-801`);
    await page.locator('[data-edit-close-only]').waitFor();
    assert.equal(await page.locator('[data-edit-stale-ok]').count(), 0);
  });

  await scenario('묶음 ER 권고 1 · 2 총괄 360px: 마감 뒤 일정 내용(장소)을 고쳤으면 그대로 확인을 묻고, 목록 카드에도 "요청 뒤 공개 글이 바뀜"', async () => {
    const t = eventAsk({ location: '가짜 시험 4층 강의실', updated_at: '2026-12-06T03:00:00Z' });
    t.audit_logs.push(
      { id: 1, target_type: 'events', target_id: 'ev-a', action: 'event.close', created_at: '2026-12-06T02:00:00Z', meta: { fields: ['is_closed'] } },
      { id: 2, target_type: 'events', target_id: 'ev-a', action: 'event.update', created_at: '2026-12-06T03:00:00Z', meta: { fields: ['location'] } },
    );
    const { page } = await owner(360, t);
    await page.goto(`${base}/admin/review/`);
    await page.locator('[data-edit-item="801"]').waitFor();
    assert.match(await page.locator('[data-edit-item="801"] [data-edit-from]').textContent(), /요청 뒤 공개 글이 바뀜/, '일정만 바뀐 요청을 목록이 표시하지 않습니다');
    await shot(page, 'p6-list-event-stale-360');
    await page.goto(`${base}/admin/review/#edit-801`);
    await page.locator('[data-edit-stale]').waitFor();
    assert.equal(await page.locator('[data-edit-close-only]').count(), 0);
  });

  await scenario('묶음 ER 권고 1 총괄 360px: 활동 기록을 못 읽으면 마감뿐인지 모르므로 확인을 물음(안전한 쪽)', async () => {
    const t = eventAsk({ is_closed: true, closed_at: '2026-12-06T02:00:00Z', closed_reason: 'manual', updated_at: '2026-12-06T02:00:00Z' });
    const { page } = await owner(360, t);
    await page.route(/\/rest\/v1\/audit_logs/, (route) => route.fulfill({ status: 500, headers: { 'access-control-allow-origin': '*' }, json: { code: 'XX000', message: 'boom' } }));
    await page.goto(`${base}/admin/review/#edit-801`);
    await page.locator('[data-edit-stale]').waitFor();
    assert.equal(await page.locator('[data-edit-stale-ok]').count(), 1);
  });
}
