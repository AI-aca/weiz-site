/**
 * 글마다 "사진 위에 제목 얹지 않기"(원장님 결정 2026-12-25 — 포스터처럼 사진에 글자가 많은 대표 사진) 관리자 화면 가짜 응답 시험. 실제 DB 에 닿지 않는다.
 * admin-mock.e2e.mjs 가 같은 미리보기 서버 · 브라우저로 이어서 부른다. 일부만: ONLY=얹지않기.
 *   글 만들기 화면(일반 공지 · 설명회 안내) · 목록의 글쓰기 화면(공지 · 입시정보): 처음은 꺼짐, 켜면 틀 자료에 cover_plain, 끄면 열쇠가 빠짐
 *   수정 요청: 센터 관리자가 공개 글의 체크를 바꿈 → 공개 글 그대로 → 총괄 비교 화면에 한 줄 → 반영
 *   미리보기의 [목록 카드](PR 396 채점 권고 2): 저장하기 전에 방문자 목록과 같은 카드로 켠 모습 · 끈 모습을 본다. 도움말은 입시정보에만 표 카드 이야기(권고 1)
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
  assert.match((await page.locator('[data-cover-plain]').textContent()) ?? '', /사진 위에 제목 얹지 않기.*포스터처럼 사진에 글자가 많을 때 켭니다/s, label);
  return box;
}
const shotOf = async (page, name) => {
  await page.locator('[data-cover-plain]').scrollIntoViewIfNeeded();
  await page.screenshot({ path: path.join(OUT, `plain-${name}.png`) });
};

export async function coverPlainScenarios({ scenario, newPage, ref, base }) {
  /** 미리보기 iframe 이 다 그려질 때까지 */
  const drawn = (page) => page.waitForFunction(() => { const f = document.querySelector('dialog[open] [data-preview-frame]') ?? document.querySelector('[data-preview-frame]'); return f?.dataset.previewState === 'ready'; }, null, { timeout: 20_000 });
  for (const width of [360, 1280]) {
    await scenario(`얹지않기 ${width}px 미리보기 [목록 카드]: 끈 글은 사진 위에 제목, 켠 글은 종류만 — 저장 전 · [글 화면]으로 되돌아옴 · 눌러도 이동하지 않음`, async () => {
      const page = await newPage(width);
      const t = auditTables();
      const log = await mock(page, ref, { admin: OWNER, tables: t });
      await page.goto(`${base}/admin/notices/#edit-13`);
      await page.locator('[data-post-actions]').waitFor();
      const box = await plainBox(page, '목록의 글쓰기 화면');
      const title = await page.locator('[data-field="title"]').inputValue();
      for (const on of [false, true]) {
        await box.setChecked(on);
        await page.getByRole('button', { name: '미리보기', exact: true }).first().click();
        const dialog = page.locator('[data-preview-dialog]');
        await dialog.waitFor();
        await drawn(page);
        const toCard = dialog.locator('[data-preview-view="card"]');
        assert.equal(await toCard.count(), 1, '[목록 카드] 단추가 없음');
        assert.ok((await toCard.boundingBox()).height >= 44, '누르는 자리 44px');
        await toCard.click();
        await drawn(page);
        const card = page.frameLocator('dialog[open] [data-preview-frame]').locator('main .pcard');
        assert.equal(await card.count(), 1, '고치는 글의 카드 하나만');
        assert.equal(await card.locator('.pcard__title').textContent(), title);
        assert.equal(await card.locator('.pcard__over-kind').count(), 1, '종류는 늘 보인다');
        assert.equal(await card.locator('.pcard__over-title').count(), on ? 0 : 1, on ? '켰는데 사진 위에 제목' : '껐는데 제목이 없음');
        assert.equal(await toCard.getAttribute('aria-pressed'), 'true');
        await page.screenshot({ path: path.join(OUT, `plain-card-${on ? 'on' : 'off'}-${width}.png`) });
        await checkScreen(page, `목록 카드 미리보기 ${width}`, width);
        await card.locator('.pcard__link').click();
        await page.waitForTimeout(400);
        assert.equal(await card.count(), 1, '카드를 눌러 다른 화면으로 갔다');
        await dialog.locator('[data-preview-view="post"]').click();
        await drawn(page);
        assert.equal(await page.frameLocator('dialog[open] [data-preview-frame]').locator('[data-post-article] h1').textContent(), title);
        await dialog.locator('[data-preview-close]').click();
        await dialog.waitFor({ state: 'detached' });
      }
      assert.equal(saves(log).length, 0, '미리보기가 글을 저장했다');
    });

    await scenario(`얹지않기 ${width}px 확인 대기 화면: 카드를 보다가 [크게 보기]를 누르면 카드로, 글 화면을 보다가 누르면 글 화면으로 열림`, async () => {
      const page = await newPage(width);
      const t = auditTables();
      const waiting = t.posts.find((p) => p.type === 'notice' && p.id === 13);
      Object.assign(waiting, { status: 'pending', published_at: null, requested_at: '2026-12-15T01:00:00Z' });
      await mock(page, ref, { admin: OWNER, tables: t });
      await page.goto(`${base}/admin/review/#post-13`);
      const pane = page.locator('[data-preview-pane]').first();
      await pane.waitFor();
      const dialog = page.locator('[data-preview-dialog]');
      for (const view of ['card', 'post']) {
        await pane.locator(`[data-preview-view="${view}"]`).click();
        await pane.locator('[data-preview-big]').click();
        await dialog.waitFor();
        assert.equal(await dialog.locator('[data-preview-view][aria-pressed="true"]').getAttribute('data-preview-view'), view, '[크게 보기]가 보던 화면과 다른 화면을 엶');
        await drawn(page);
        const inside = page.frameLocator('dialog[open] [data-preview-frame]');
        assert.equal(await inside.locator(view === 'card' ? 'main .pcard' : '[data-post-article] h1').count(), 1, `${view} 화면이 그려지지 않음`);
        await dialog.locator('[data-preview-close]').click();
        await dialog.waitFor({ state: 'detached' });
      }
    });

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
    assert.doesNotMatch(await page.locator('[data-cover-plain]').textContent(), /카드에 표가/, '공지에는 표 카드가 없다');
    await page.locator('[data-field="title"]').fill('가짜 시험 겨울 설명회 고침');
    await next(page);
    await page.locator('[data-write-step="preview"]').waitFor();
    // 글 만들기 3걸음의 칸에도 [목록 카드] — 설명회 안내는 짝 일정의 종류까지
    await drawn(page);
    assert.equal(await page.locator('[data-preview-view="card"]').count(), 1, '글 만들기 칸에 [목록 카드] 단추가 없음');
    await page.locator('[data-preview-view="card"]').click();
    await drawn(page);
    const card = page.frameLocator('[data-preview-frame]').locator('main .pcard');
    assert.equal(await card.locator('.pcard__over-title').textContent(), '가짜 시험 겨울 설명회 고침');
    await page.screenshot({ path: path.join(OUT, 'plain-card-write-360.png') });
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
    assert.match(await op.locator('[data-cover-plain]').textContent(), /카드에 표가 보이는 글은 켜도 같습니다/, '입시정보 도움말');
    await op.locator('[data-cover-plain]').scrollIntoViewIfNeeded();
    await op.screenshot({ path: path.join(OUT, 'plain-help-admission-360.png') });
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
