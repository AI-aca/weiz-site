/**
 * 글마다 "사진 위에 제목 얹지 않기"(원장님 결정 2026-12-25 — 포스터처럼 사진에 글자가 많은 대표 사진) 관리자 화면 가짜 응답 시험. 실제 DB 에 닿지 않는다.
 * admin-mock.e2e.mjs 가 같은 미리보기 서버 · 브라우저로 이어서 부른다. 일부만: ONLY=얹지않기.
 *   글 만들기 화면(일반 공지 · 설명회 안내) · 목록의 글쓰기 화면(공지 · 입시정보): 처음은 꺼짐, 켜면 틀 자료에 cover_plain, 끄면 열쇠가 빠짐
 *   수정 요청: 센터 관리자가 공개 글의 체크를 바꿈 → 공개 글 그대로 → 총괄 비교 화면에 한 줄 → 반영
 * 캡처: reports/admin-mock/plain-*.png (SHOTS_DIR 로 바꿈)
 */
import assert from 'node:assert/strict';
import path from 'node:path';
import { MANAGER, OWNER, ROOT, checkScreen, mock } from './mock.mjs';
import { tables as auditTables } from '../../../../scripts/admin-audit/screens.mjs';
import { EV, NP } from './event.e2e.mjs';

const OUT = process.env.SHOTS_DIR ?? path.join(ROOT, 'reports', 'admin-mock');
const LABEL = '사진 위에 제목 얹지 않기';
const BOX = '[data-field="cover_plain"]';
const settle = (page) => page.waitForTimeout(500);
/** 요청이 나갈 때까지(길어야 5초 — 안 나가면 뒤의 단언이 말한다) */
const until = async (page, done) => { for (let i = 0; i < 50 && !done(); i += 1) await page.waitForTimeout(100); };
const rpcs = (log, fn) => log.filter((l) => l.method === 'POST' && l.table === fn);
const saves = (log) => log.filter((l) => l.table === 'posts' && (l.method === 'PATCH' || l.method === 'POST')).map((l) => l.body);
const next = (page) => page.locator('[data-post-actions] [data-action="next"]').click();

/** 체크 상자가 있나(없으면 기다리지 않고 단언으로). 접힌 칸 안이면 펼친다 */
async function plainBox(page, label) {
  await settle(page);
  const box = page.locator(BOX);
  assert.equal(await box.count(), 1, `${label}: [${LABEL}] 체크가 없음`);
  await box.evaluate((el) => { for (let d = el.closest('details'); d; d = d.parentElement?.closest('details')) d.open = true; });
  assert.match((await page.locator('[data-cover-plain]').textContent()) ?? '', /사진 위에 제목 얹지 않기.*포스터처럼 사진에 이미 글자가 많을 때 켭니다/s, label);
  return box;
}
const shotOf = async (page, name) => {
  await page.locator('[data-cover-plain]').scrollIntoViewIfNeeded();
  await page.screenshot({ path: path.join(OUT, `plain-${name}.png`) });
};

export async function coverPlainScenarios({ scenario, newPage, ref, base }) {
  for (const width of [360, 1280]) {
    await scenario(`얹지않기 ${width}px 새 일반 공지: 처음은 꺼짐 · 켜고 임시저장 · 다시 열면 켜져 있음 · 끄면 열쇠가 빠짐`, async () => {
      const page = await newPage(width);
      const t = auditTables();
      const log = await mock(page, ref, { admin: MANAGER, tables: t, keepInserts: true });
      await page.goto(`${base}/admin/write/?from=notice`);
      await page.locator('[data-template="general_notice"]').click();
      await page.locator('[data-write-step="info"]').waitFor();
      await page.getByLabel(/제목(?! 얹지)/).fill('[가짜] 포스터 공지');
      await page.locator('[data-write-step] [data-field="body"]').fill('[가짜] 본문입니다.');
      const box = await plainBox(page, '새 일반 공지');
      assert.equal(await box.isChecked(), false, '처음부터 켜져 있음');
      await box.check();
      const size = await page.locator('[data-cover-plain] label').boundingBox();
      assert.ok(size.height >= 44, `누르는 자리 높이 ${size.height}px`);
      await shotOf(page, `write-${width}`);
      await checkScreen(page, `얹지 않기 글 만들기 ${width}`, width);
      const save = async () => {
        const n = saves(log).length;
        await page.getByRole('button', { name: '임시저장' }).first().click();
        await until(page, () => saves(log).length > n);
        assert.equal(saves(log).length, n + 1, '임시저장이 나가지 않음');
        return saves(log).at(-1);
      };
      assert.equal((await save()).template_data?.cover_plain, true, '켠 값이 저장되지 않음');
      const saved = t.posts.find((p) => p.title === '[가짜] 포스터 공지');
      assert.ok(saved, '시험 전제: 가짜 DB 에 글이 남음');
      await page.goto(`${base}/admin/write/?id=${saved.id}`);
      await page.locator('[data-write-step="info"]').waitFor();
      const again = await plainBox(page, '다시 연 글');
      assert.equal(await again.isChecked(), true, '다시 열었더니 꺼져 있음');
      await again.uncheck();
      assert.ok(!('cover_plain' in ((await save()).template_data ?? {})), '껐는데 열쇠가 남음');
    });

    await scenario(`얹지않기 ${width}px 수정 요청: 센터 관리자가 공개 글의 체크를 켬 → 공개 글 그대로 → 총괄 비교 화면에 한 줄 → 반영`, async () => {
      const t = auditTables();
      t.post_edit_requests = [];
      const page = await newPage(width);
      const log = await mock(page, ref, { admin: MANAGER, tables: t });
      await page.goto(`${base}/admin/notices/#edit-13`);
      await page.locator('[data-post-actions]').waitFor();
      const box = await plainBox(page, '목록의 글쓰기 화면');
      assert.equal(await box.isDisabled(), false, '수정 요청을 받는 글인데 체크가 잠김');
      await box.check();
      await page.locator('[data-action="edit-request"]').click();
      await page.locator('[data-edit-box="open"]').waitFor();
      assert.deepEqual(rpcs(log, 'post_edit_request_submit').map((l) => l.body.p_post_values.template_data), [{ cover_plain: true }]);
      assert.deepEqual(t.post_edit_requests[0].post_values, { template_data: { cover_plain: true } }, '바뀐 칸만 요청에 남아야 함');
      assert.ok(!t.posts.find((p) => p.id === 13).template_data?.cover_plain, '공개 글이 바로 바뀜');

      const op = await newPage(width);
      await mock(op, ref, { admin: OWNER, tables: t });
      await op.goto(`${base}/admin/review/#edit-13`);
      await op.locator('[data-edit-diff]').waitFor();
      assert.deepEqual(await op.locator('[data-diff]').evaluateAll((els) => els.map((e) => e.getAttribute('data-diff'))), ['post.cover_plain']);
      const row = op.locator('[data-diff="post.cover_plain"]');
      assert.match(await row.textContent(), new RegExp(LABEL));
      assert.notEqual(await row.locator('[data-side="before"]').textContent(), await row.locator('[data-side="after"]').textContent());
      await row.scrollIntoViewIfNeeded();
      await op.screenshot({ path: path.join(OUT, `plain-diff-${width}.png`) });
      await checkScreen(op, `얹지 않기 수정 요청 비교 ${width}`, width);
      for (let i = 0; i < 2 && t.post_edit_requests.length; i += 1) {
        await op.locator('[data-action="edit-apply"]').click();
        await until(op, () => t.post_edit_requests.length === 0);
      }
      assert.equal(t.post_edit_requests.length, 0, '반영되지 않음');
      assert.deepEqual(t.posts.find((p) => p.id === 13).template_data, { cover_plain: true });
    });
  }

  await scenario('얹지않기 360px 설명회 안내: 켠 값이 다루는 내용과 함께 저장되고, 이어 쓰기에도 남음', async () => {
    const page = await newPage(360);
    const t = { posts: [NP()], events: [EV()], post_sources: [] };
    const log = await mock(page, ref, { admin: MANAGER, tables: t });
    await page.goto(`${base}/admin/write/?id=801`);
    await page.locator('[data-write-step="info"]').waitFor();
    await (await plainBox(page, '설명회 안내')).check();
    await page.locator('[data-autosave]', { hasText: '이 기기에 자동 보관' }).first().waitFor();
    await page.reload();
    await page.locator('[data-write-step="info"]').waitFor();
    assert.equal(await (await plainBox(page, '이어 쓰기')).isChecked(), true, '이어 쓰기에서 꺼짐');
    await page.getByRole('button', { name: '임시저장' }).first().click();
    await until(page, () => rpcs(log, 'event_notice_update').length > 0);
    const sent = rpcs(log, 'event_notice_update');
    assert.equal(sent.length, 1, '저장이 나가지 않음');
    const values = sent[0].body.p_post_values ?? sent[0].body.p_post;
    assert.deepEqual(values.template_data, { topics: ['가짜 시험 영재원 준비'], cover_plain: true });
  });

  await scenario('얹지않기 360px 켜지 않은 글을 고쳐 저장하면 틀 자료가 예전 그대로 · 센터 이야기에는 체크가 없음 · 입시정보에는 있음', async () => {
    const page = await newPage(360);
    const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [NP()], events: [EV()], post_sources: [] } });
    await page.goto(`${base}/admin/write/?id=801`);
    await page.locator('[data-write-step="info"]').waitFor();
    await plainBox(page, '설명회 안내');
    await page.locator('[data-field="title"]').fill('가짜 시험 겨울 설명회 고침');
    await next(page);
    await page.locator('[data-write-step="preview"]').waitFor();
    await page.getByRole('button', { name: '임시저장' }).first().click();
    await until(page, () => rpcs(log, 'event_notice_update').length > 0);
    const sent = rpcs(log, 'event_notice_update');
    assert.equal(sent.length, 1);
    assert.deepEqual((sent[0].body.p_post_values ?? sent[0].body.p_post).template_data ?? { topics: ['가짜 시험 영재원 준비'] }, { topics: ['가짜 시험 영재원 준비'] });

    const op = await newPage(360);
    await mock(op, ref, { admin: OWNER, tables: auditTables() });
    await op.goto(`${base}/admin/admission/#new`);
    await settle(op);
    if (await op.locator(BOX).count() === 0) {
      await op.goto(`${base}/admin/write/?from=admission`);
      await settle(op);
      await op.locator('[data-template]').first().click().catch(() => {});
    }
    await plainBox(op, '입시정보');
    const st = await newPage(360);
    const tables = auditTables();
    const story = tables.posts.find((p) => p.type === 'story');
    await mock(st, ref, { admin: OWNER, tables });
    await st.goto(`${base}/admin/stories/#edit-${story.id}`);
    await st.locator('[data-post-actions]').waitFor();
    await settle(st);
    assert.equal(await st.locator(BOX).count(), 0, '센터 이야기에도 체크가 있음');
  });
}
