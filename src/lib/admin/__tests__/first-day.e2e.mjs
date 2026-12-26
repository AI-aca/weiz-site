/**
 * 처음 온 직원 줄기(첫날 따라가기 2026-12-26) — 권한 요청 → 총괄 알림 · 승인 → 첫 글(자료 하나 올려) → 수정 요청 → 예약. 가짜 응답, 실제 DB · AI 없음.
 * admin-mock.e2e.mjs 가 같은 미리보기 서버 · 브라우저로 이어서 부른다. 일부만: ONLY=첫날.
 *   ① 총괄 대시보드 "권한을 기다리는 사람 n명" · 0명이면 없음 · 못 읽으면 그렇게 적음 · 센터 관리자는 묻지도 보이지도 않음
 *   ② 글을 한 번도 쓰지 않은 센터 관리자에게만 "처음 오셨나요?"   ③ 보낸 수정 요청이 대시보드 확인 대기에 들어 있음
 *   ⑥ 공개된 글이 하나도 없는 날의 총괄 대시보드 · ⑦ 빈 목록이 다음에 할 일을 말함
 *   ④ 자료를 읽고 글 종류 없이 넘어오면 가져왔다고 말하고, 떠나면 묻는다   ⑤ 확인 요청 걸음이 누가 확인하는지 말함
 */
import assert from 'node:assert/strict';
import path from 'node:path';
import { MANAGER, OWNER, ROOT, checkScreen, mock } from './mock.mjs';
import { docxWithPics } from './doc-image-fixtures.ts';

const shot = (page, name) => page.screenshot({ path: path.join(ROOT, 'reports', 'admin-mock', `first-${name}.png`) });
const WAITING = [1, 2].map((n) => ({ email: `new${n}@example.test`, name: `[가짜] 새 직원 ${n}`, role: null, center_id: null, created_at: '2026-12-26T00:00:00Z', updated_at: null }));
const LINES = ['[가짜] 겨울방학 과학 특강', '송도센터에서 겨울방학 과학 특강을 엽니다.', '준비물: 필기도구, 실내화'];
const asked = (log) => log.filter((l) => l.method === 'FN' && l.body.action === 'list').length;
/** 대시보드 칸들이 다 그려진 뒤(늦게 붙는 알림이 정말 없는지 보려고 조금 더 기다린다) */
const dash = async (page, base) => {
  await page.goto(`${base}/admin/`);
  await page.locator('[data-stat="새 예약"]').waitFor();
  await page.locator('[data-month-table]').waitFor();
  await page.waitForTimeout(400);
};

export async function firstDayScenarios({ scenario, newPage, ref, base }) {
  for (const width of [360, 1280]) {
    await scenario(`첫날 ① ${width}px 총괄 대시보드: 권한을 기다리는 사람 2명 → 관리자 계정 화면`, async () => {
      const page = await newPage(width);
      await mock(page, ref, { admin: OWNER, functions: { list: () => ({ admins: [], pre_approved: [], pending: WAITING }) } });
      await dash(page, base);
      const box = page.locator('[data-dashboard-access="2"]');
      assert.equal(await box.count(), 1, '권한을 기다리는 사람 알림이 없음');
      assert.match(await box.innerText(), /권한을 기다리는 사람 2명/);
      const gap = await page.evaluate(() => document.querySelector('[data-dashboard-access]').getBoundingClientRect().top - document.querySelector('.adm-stats').getBoundingClientRect().bottom);
      assert.ok(gap >= 12, `위 칸과 붙음(${gap}px)`);
      await checkScreen(page, `권한 알림 ${width}`, width);
      await shot(page, `access-${width}`);
      await box.getByRole('link', { name: '관리자 계정에서 승인하기' }).click();
      await page.locator('[data-pending-card]').first().waitFor();
      assert.equal(await page.locator('[data-pending-card]').count(), 2);
      await page.context().close();
    });

    await scenario(`첫날 ② ${width}px 쓴 글이 없는 센터 관리자: 무엇부터 할지 말하고 첫 글 쓰기로 간다 · 쓴 글이 있으면 없음`, async () => {
      const page = await newPage(width);
      let mine = 0;
      const log = await mock(page, ref, { admin: MANAGER, counts: { posts: (s) => (decodeURIComponent(s).includes(`author_id=eq.${MANAGER.id}`) ? mine : 0) } });
      await dash(page, base);
      const box = page.locator('[data-dashboard-first]');
      assert.equal(await box.count(), 1, '처음 온 사람에게 무엇부터 할지 말하지 않음');
      assert.match(await box.innerText(), /\[확인 요청\]을 누르면 총괄 관리자가 확인해/);
      assert.equal(await page.locator('[data-dashboard-access]').count(), 0, '센터 관리자에게 권한 알림이 보임');
      assert.equal(asked(log), 0, '센터 관리자가 계정 목록을 물음');
      await checkScreen(page, `처음 온 직원 대시보드 ${width}`, width);
      await shot(page, `start-${width}`);
      assert.equal(await box.getByRole('link', { name: '첫 글 쓰기' }).getAttribute('href'), '/admin/write/?from=notice');
      // 글을 쓰지 않는 직원: 닫으면 그 사람에게 다시 보이지 않고, 같은 기기의 다른 직원에게는 보인다(PR 398 채점)
      const close = box.getByRole('button', { name: '닫기' });
      assert.equal(await close.count(), 1, '닫기 단추가 없음');
      if (process.env.FIX_SHOTS) await box.screenshot({ path: `${process.env.FIX_SHOTS}/first-${width}.png` });
      await close.click();
      assert.equal(await box.count(), 0);
      assert.notEqual(await page.evaluate(() => document.activeElement?.tagName), 'BODY', '닫은 뒤 초점이 문서 처음으로');
      await dash(page, base);
      assert.equal(await box.count(), 0, '닫은 안내가 다시 보임');
      const keys = await page.evaluate(() => Object.keys(localStorage).filter((k) => k.includes('first-closed')));
      assert.deepEqual(keys, [`weiz.admin.first-closed:${MANAGER.id}`], '다른 직원에게도 안 보이게 됨');
      await page.evaluate((k) => localStorage.removeItem(k), keys[0]);
      mine = 1;
      await dash(page, base);
      assert.equal(await box.count(), 0, '글을 쓴 뒤에도 처음 안내가 남음');
      await page.context().close();
    });

    await scenario(`첫날 ④ ${width}px 자료를 읽고 [직접 쓰기]: 가져왔다고 말하고, 고르기 전에 떠나면 먼저 묻고, 고르면 본문에 있다`, async () => {
      const page = await newPage(width);
      await mock(page, ref, { admin: MANAGER, tables: { ai_limits: [{ id: 1, enabled: false, per_post_tries: 3 }] } });
      await page.goto(`${base}/admin/make-from/?from=notice`);
      await page.locator('[data-ai-off]').first().waitFor();
      await page.locator('[data-mf-file]').setInputFiles({ name: '[가짜] 특강.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', buffer: Buffer.from(docxWithPics(LINES, [])) });
      await page.getByText(/글자 \d+자/).first().waitFor();
      await page.locator('[data-mf-direct]').click();
      await page.locator('[data-write-step="pick"]').waitFor();
      const box = page.locator('[data-carried]');
      assert.equal(await box.count(), 1, '자료를 가져왔다는 말 없이 처음과 같은 틀 고르기');
      assert.match(await box.innerText(), /넣은 자료의 글자를 본문에 넣어 두었습니다[\s\S]*글 종류를 고르면/);
      await checkScreen(page, `자료 가져옴 틀 고르기 ${width}`, width);
      await shot(page, `carried-${width}`);
      // newPage 가 확인 창을 모두 받아들이지 않게 이 장면의 답을 따로 둔다
      await page.evaluate(() => {
        window.__asked = [];
        window.confirm = (t) => (window.__asked.push(t), false);
      });
      for (const sel of ['[data-direct]', '[data-direct-category]', '[data-make-from-link]', '[data-action="cancel"]']) {
        await page.locator(sel).first().click();
        assert.equal(new URL(page.url()).pathname, '/admin/write/', `${sel}: 묻지 않고 떠나 가져온 자료가 사라짐`);
      }
      const said = await page.evaluate(() => window.__asked);
      assert.equal(said.length, 4, `한 번씩만 묻는다: ${said.length}`);
      assert.match(said[0], /이 화면을 떠나면 사라집니다/);
      // 메뉴 · 새로 고침으로 떠나도 브라우저가 묻는다(PR 398 채점 −1)
      const leaveAsks = () => page.evaluate(() => { const e = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented; });
      assert.equal(await leaveAsks(), true, '메뉴 · 새로 고침으로 떠나면 묻지 않고 가져온 자료가 사라짐');
      await page.locator('[data-template="general_notice"]').click();
      const text = page.locator('[data-write-step="info"] textarea[data-field="body"]');
      await text.waitFor();
      assert.match(await text.inputValue(), /필기도구, 실내화/);
      // ⑤ 확인 요청 걸음
      await page.locator('[data-write-step="info"] [data-field="title"]').fill('겨울방학 과학 특강 여는 날');
      await page.getByRole('button', { name: '다음', exact: true }).click();
      await page.locator('[data-write-step="preview"]').waitFor();
      await page.getByRole('button', { name: '다음', exact: true }).click();
      await page.locator('[data-write-step="request"]').waitFor();
      assert.match(await page.locator('[data-write-step="request"]').innerText(), /총괄 관리자가 공개해야 사이트에 보이고/, '확인 요청 뒤에 무엇이 일어나는지 말하지 않음');
      await checkScreen(page, `확인 요청 걸음 ${width}`, width);
      await page.context().close();
    });
  }

  await scenario('첫날 ① 360px 0명이면 알림 없음 · 못 읽으면 0명처럼 넘기지 않고 그렇게 적는다', async () => {
    const page = await newPage(360);
    let down = false;
    const log = await mock(page, ref, { admin: OWNER, functions: { list: () => (down ? { http: 500, body: { error: '계정 목록을 불러오지 못했습니다.' } } : { admins: [], pre_approved: [], pending: [] }) } });
    await dash(page, base);
    assert.equal(asked(log), 1, '총괄 대시보드가 권한 요청 수를 묻지 않음');
    assert.equal(await page.locator('[data-dashboard-access]').count(), 0);
    down = true;
    await dash(page, base);
    assert.match(await page.locator('[data-dashboard-access="unknown"]').innerText(), /권한을 기다리는 사람이 있는지 확인하지 못했습니다/);
    await checkScreen(page, '권한 알림 못 읽음 360', 360);
    await page.context().close();
  });

  for (const width of [360, 1280]) {
    await scenario(`첫날 ⑥ ${width}px 공개된 글 0건(정식 공개 첫날): 총괄 대시보드가 방문자에게 보이는 것 · 할 일을 말하고 글 만들기로 간다 · 공개 글이 있으면 없음`, async () => {
      const page = await newPage(width);
      let open = 0;
      await mock(page, ref, { admin: OWNER, functions: { list: () => ({ admins: [], pre_approved: [], pending: [] }) }, counts: { posts: (s) => (s.includes('status=eq.published') ? open : 0) } });
      await dash(page, base);
      const box = page.locator('[data-dashboard-open]');
      assert.equal(await box.count(), 1, '공개된 글이 없는데 무엇부터 할지 말하지 않음');
      assert.match(await box.innerText(), /준비 중입니다/);
      assert.equal(await box.getByRole('link', { name: '첫 글 쓰기' }).getAttribute('href'), '/admin/write/');
      await checkScreen(page, `공개 글 0건 대시보드 ${width}`, width);
      await shot(page, `open-${width}`);
      open = 1;
      await dash(page, base);
      assert.equal(await box.count(), 0, '공개 글이 있는데 안내가 남음');
      await page.context().close();
    });
  }

  await scenario('첫날 ⑦ 360px 빈 목록이 다음에 할 일을 말한다(글 · 일정 · 예약) · 걸러서 빈 목록에는 붙지 않는다', async () => {
    const page = await newPage(360);
    await mock(page, ref, { admin: OWNER });
    for (const [at, want] of [['notices', '위 [새 공지사항 쓰기]로 글을 쓰세요.'], ['stories', '위 [새 센터 이야기 쓰기]로 글을 쓰세요.'], ['admission', '위 [새 입시정보 직접 쓰기]로 글을 쓰세요.'], ['events', '위 [새 설명회·간담회·행사 만들기]로 일정을 만드세요.'], ['inquiries', '방문자가 예약하면 이 목록에 나타납니다.']]) {
      await page.goto(`${base}/admin/${at}/`);
      const said = await page.locator('.adm-empty .adm-notice').first().textContent();
      assert.ok(said.endsWith(want), `${at}: "${said}"`);
      const button = /\[(.+?)\]/.exec(want)?.[1];
      if (button) assert.equal(await page.getByRole('link', { name: button, exact: true }).count(), 1, `${at}: 글이 가리키는 [${button}] 단추가 없음`);
      await checkScreen(page, `빈 목록 ${at}`, 360);
    }
    await page.goto(`${base}/admin/notices/`);
    await page.getByLabel('상태').selectOption('draft');
    await page.locator('.adm-empty', { hasText: '조건에 맞는' }).waitFor();
    assert.equal(await page.locator('.adm-empty .adm-notice').first().textContent(), '조건에 맞는 공지사항 글이 없습니다.');
    await page.context().close();
  });

  await scenario('첫날 ③ 360px 센터 관리자: 보낸 수정 요청이 확인 대기 건수와 가는 단추에 들어 있다', async () => {
    const page = await newPage(360);
    await mock(page, ref, { admin: MANAGER, filterState: true, counts: { posts: 0, events: 0, results: 0 }, tables: { posts: [{ id: 41, type: 'notice', template: 'general_notice', center_id: 'songdo', status: 'published', title: '[가짜] 공개 글' }] } });
    await page.route(/\/rest\/v1\/post_edit_requests\?/, (r) => {
      const open = r.request().url().includes('status=eq.open');
      return r.fulfill({ headers: { 'access-control-allow-origin': '*' }, json: open ? [{ post_id: 41 }] : [] });
    });
    await dash(page, base);
    const stat = page.locator('[data-stat="확인 대기"]');
    assert.equal(await stat.locator('.adm-stat__value').textContent(), '1건', '보낸 수정 요청이 첫 화면에서 사라짐');
    assert.deepEqual(await stat.locator('.adm-btn').allTextContents(), ['공지사항 1건 보기']);
    assert.equal(await page.locator('[data-stat="돌려보냄"] .adm-stat__value').textContent(), '0건');
    await page.context().close();
  });
}
