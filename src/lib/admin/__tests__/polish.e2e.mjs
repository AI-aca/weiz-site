/**
 * 관리자 화면 마무리 고침(Item 131, 관리자 점검 보고 B1 · F2~F11 · N2~N5) 가짜 응답 시험 — 실제 DB · AI 에 닿지 않는다.
 * admin-mock.e2e.mjs 가 같은 미리보기 서버 · 브라우저로 이어서 부른다(CI 의 admin-mock 단계). 일부만: ONLY=마무리 고침.
 * 자료는 scripts/admin-audit/screens.mjs 의 [가짜] 표(점검 화면과 같은 자료)와 시험 안에서 지어낸 [가짜] 값만 쓴다.
 */
import assert from 'node:assert/strict';
import { MANAGER, OWNER, checkScreen, mock } from './mock.mjs';
import { ACCOUNTS, tables } from '../../../../scripts/admin-audit/screens.mjs';

/** 그 표 읽기만 서버 오류 — 알 수 없는 영어 원문(화면은 원문을 보이지 않고 조회용 문구로) */
const failRead = (page, table) =>
  page.route(new RegExp(`/rest/v1/${table}(\\?|$)`), (route) =>
    ['GET', 'HEAD'].includes(route.request().method())
      ? route.fulfill({ status: 500, json: { code: 'XX000', message: 'Internal Server Error', details: null, hint: null } })
      : route.fallback(),
  );

/** 지금 메뉴(aria-current) 글자 · 휴대폰 가로 메뉴 안에 보이는가 */
const navNow = (page) =>
  page.evaluate(() => {
    const a = document.querySelector('.adm-nav__link[aria-current="page"]');
    const n = document.querySelector('[data-admin-nav]');
    if (!a || !n) return { text: null, inView: false };
    const x = a.getBoundingClientRect();
    const y = n.getBoundingClientRect();
    const own = [...a.childNodes].filter((c) => c.nodeType === 3).map((c) => c.textContent).join('').trim();
    return { text: own, all: document.querySelectorAll('.adm-nav__link[aria-current="page"]').length, inView: x.left >= y.left - 1 && x.right <= y.right + 1 };
  });

/** 목록 격자의 열 수와 카드 왼쪽 위치(홀수 끝 카드가 왼쪽 칸인지) */
const listLook = (page, sel) =>
  page.locator(sel).evaluate((ul) => {
    const xs = [...ul.children].map((li) => Math.round(li.getBoundingClientRect().left));
    return { cols: getComputedStyle(ul).gridTemplateColumns.split(' ').filter(Boolean).length, xs };
  });

/** 센터 관리자 대시보드 건수: 공지 확인 대기 2 · 센터 이야기 확인 대기 1 · 일정 돌려보냄 1(짝 없음) */
const MANAGER_COUNTS = {
  posts: (q) => (/template=eq\.event_notice/.test(q) ? 0 : /status=eq\.pending/.test(q) && /type=eq\.notice/.test(q) ? 2 : /status=eq\.pending/.test(q) && /type=eq\.story/.test(q) ? 1 : 0),
  events: (q) => (/status=eq\.draft/.test(q) && /return_reason/.test(q) ? 1 : 0),
};

export async function polishScenarios({ scenario, newPage, ref, base }) {
  for (const width of [360, 1280]) {
    await scenario(`마무리 고침 ${width}px B1 · F8: 조회 실패 문구에 "저장하지 못했습니다"가 없고, 대시보드 건수 오류 알림은 한 줄 전체`, async () => {
      const page = await newPage(width);
      await mock(page, ref, { admin: MANAGER, tables: tables() });
      await failRead(page, 'inquiries');
      await page.goto(`${base}/admin/inquiries/`);
      const err = page.locator('.adm-notice--error');
      await err.waitFor();
      assert.equal(await err.textContent(), '목록을 불러오지 못했습니다. 잠시 뒤 다시 시도하세요.');
      assert.equal(await page.getByText('저장하지 못했습니다', { exact: false }).count(), 0, '조회 실패에 저장 실패 문구');

      const dash = await newPage(width);
      await mock(dash, ref, { admin: OWNER, tables: tables() });
      await failRead(dash, 'inquiries');
      await dash.goto(`${base}/admin/`);
      const box = dash.locator('.adm-stats > .adm-notice--error');
      await box.waitFor();
      assert.equal(await box.textContent(), '건수를 불러오지 못했습니다. 잠시 뒤 다시 시도하세요.');
      const [nw, sw] = await Promise.all([box.evaluate((e) => e.getBoundingClientRect().width), dash.locator('.adm-stats').evaluate((e) => e.getBoundingClientRect().width)]);
      assert.ok(Math.abs(nw - sw) <= 1, `건수 오류 알림 폭 ${nw} · 칸 줄 폭 ${sw}`);
      await checkScreen(dash, `대시보드 건수 오류 ${width}`, width);
    });
  }

  await scenario('마무리 고침 1280px 항목 12: 합격 실적 목록 조회 실패 — 준비 중 칸에 실패 안내 · [다시 시도]로 다시 읽음', async () => {
    const page = await newPage(1280);
    await mock(page, ref, { admin: OWNER, tables: tables() });
    await failRead(page, 'result_entries');
    await page.goto(`${base}/admin/results/`);
    const prep = page.locator('[data-results-preparing="error"]');
    await prep.waitFor();
    assert.equal(await prep.locator('h2').textContent(), '목록을 불러오지 못했습니다');
    assert.equal(await prep.locator('.adm-help').textContent(), '잠시 뒤 다시 시도하세요.');
    assert.equal(await page.getByText('저장하지 못했습니다', { exact: false }).count(), 0);
    assert.equal(await page.locator('[data-results-list]').count(), 0, '실패했는데 빈 목록을 그렸습니다');
    await checkScreen(page, '합격 실적 조회 실패 1280', 1280);
    await page.unroute(/\/rest\/v1\/result_entries(\?|$)/);
    await prep.getByRole('button', { name: '다시 시도' }).click();
    await page.locator('[data-entry-id]').first().waitFor();
    assert.equal(await page.locator('[data-results-preparing]').count(), 0);
  });

  await scenario('마무리 고침 1280px F2 · F3: 짧은 본문은 제목 바로 아래 · 왼쪽 메뉴 칸은 화면 끝까지 · 확인 대기 · 합격 실적도 2열(홀수 끝은 왼쪽)', async () => {
    const page = await newPage(1280);
    await mock(page, ref, { admin: OWNER, tables: tables() });
    await page.goto(`${base}/admin/center/`);
    await page.locator('[data-admin-body] .adm-notice').first().waitFor();
    const look = await page.evaluate(() => {
      const h1 = document.querySelector('.adm-h1').getBoundingClientRect();
      const first = document.querySelector('[data-admin-body] .adm-notice').getBoundingClientRect();
      const nav = document.querySelector('[data-admin-nav]').getBoundingClientRect();
      return { gap: first.top - h1.bottom, navBottom: nav.bottom, vh: innerHeight };
    });
    assert.ok(look.gap < 60, `제목과 본문 사이 ${look.gap}px`);
    assert.ok(look.navBottom >= look.vh - 1, `메뉴 칸 아래 끝 ${look.navBottom} · 화면 ${look.vh}`);

    await page.goto(`${base}/admin/review/`);
    await page.locator('[data-queue-list] .adm-card').first().waitFor();
    const q = await listLook(page, '[data-queue-list]');
    assert.equal(q.cols, 2, '확인 대기 목록 열 수');

    // 합격 실적: 송도 거르기 — 줄 수가 홀수가 되게 [가짜] 줄을 하나 더 하거나 빼지 않고, 열 수와 첫 두 카드 자리만 본다
    await page.goto(`${base}/admin/results/`);
    await page.locator('[data-entry-id]').first().waitFor();
    const r = await listLook(page, '[data-results-list]');
    assert.equal(r.cols, 2, '합격 실적 목록 열 수');
    assert.ok(r.xs[0] < r.xs[1], `첫 카드가 왼쪽 칸이 아닙니다(${r.xs.slice(0, 2)})`);
    if (r.xs.length % 2 === 1) assert.equal(r.xs.at(-1), r.xs[0], '홀수 끝 카드가 왼쪽 칸이 아닙니다');
    await checkScreen(page, '합격 실적 2열 1280', 1280);
  });

  for (const width of [360, 1280]) {
    await scenario(`마무리 고침 ${width}px F4 · F5 · F6: 화면 제목 설명회·간담회 · 자료로 만들기 · 설명회 만들기의 지금 메뉴`, async () => {
      const page = await newPage(width);
      await mock(page, ref, { admin: MANAGER, tables: tables() });
      await page.goto(`${base}/admin/events/`);
      await page.locator('.adm-card').first().waitFor();
      assert.equal(await page.locator('.adm-h1').textContent(), '설명회·간담회·행사');
      assert.match(await page.title(), /^설명회·간담회·행사 \|/);

      // 설명회 만들기(?from=events&template=event_notice): 설명회·간담회 메뉴가 지금 위치, 휴대폰 가로 메뉴에서도 보임
      await page.goto(`${base}/admin/write/?from=events&template=event_notice`);
      await page.locator('[data-write-step="info"]').waitFor();
      assert.deepEqual(await navNow(page), { text: '설명회·간담회·행사', all: 1, inView: true });

      // 글 만들기 틀 고르기(센터 이야기에서 옴) → [자료로 만들기]가 들어온 목록을 넘기고, 자료로 만들기는 그 메뉴를 지금 위치로
      await page.goto(`${base}/admin/write/?from=story`);
      const link = page.locator('[data-make-from-link]');
      await link.waitFor();
      assert.equal(await link.getAttribute('href'), '/admin/make-from/?from=story');
      await link.click();
      await page.locator('[data-mf-stage]').waitFor();
      assert.deepEqual(await navNow(page), { text: '센터 이야기', all: 1, inView: true });
      assert.equal(await page.locator('[data-mf-direct-top]').getAttribute('href'), '/admin/write/?from=story');

      // from 이 없으면(주소를 바로 연 경우) 글 만들기와 같게 공지사항
      await page.goto(`${base}/admin/make-from/`);
      await page.locator('[data-mf-stage]').waitFor();
      assert.deepEqual(await navNow(page), { text: '공지사항', all: 1, inView: true });
      assert.equal(await page.locator('[data-mf-direct-top]').getAttribute('href'), '/admin/write/');
      // 모르는 from 은 받지 않는다
      await page.goto(`${base}/admin/make-from/?from=review`);
      await page.locator('[data-mf-stage]').waitFor();
      assert.equal((await navNow(page)).text, '공지사항');
    });
  }

  for (const width of [360, 1280]) {
    await scenario(`마무리 고침 ${width}px F7 · N4: 센터 관리자 대시보드 — 확인 대기 · 돌려보냄은 그 글이 보이는 목록으로, 이번 주 설명회는 그 일정으로`, async () => {
      const page = await newPage(width);
      await mock(page, ref, { admin: MANAGER, tables: tables(), counts: MANAGER_COUNTS });
      await page.goto(`${base}/admin/`);
      const pending = page.locator('[data-stat="확인 대기"]');
      await pending.locator('.adm-stat__value', { hasText: '3건' }).waitFor();
      const links = (loc) => loc.locator('a.adm-btn').evaluateAll((as) => as.map((a) => `${a.textContent} ${a.getAttribute('href')}`));
      assert.deepEqual(await links(pending), ['공지사항 2건 보기 /admin/notices/', '센터 이야기 1건 보기 /admin/stories/']);
      const returned = page.locator('[data-stat="돌려보냄"]');
      assert.equal(await returned.locator('.adm-stat__value').textContent(), '1건');
      assert.deepEqual(await links(returned), ['설명회·간담회·행사 1건 보기 /admin/events/']);
      // 센터 관리자가 못 들어가는 확인 대기 화면으로는 보내지 않는다
      assert.equal(await page.locator('[data-stat] a[href^="/admin/review/"]').count(), 0);
      const week = page.locator('[data-week-open]').first();
      assert.match(await week.getAttribute('href'), /^\/admin\/events\/#edit-ev-1$/);
      await checkScreen(page, `센터 관리자 대시보드 ${width}`, width);
      await week.click();
      await page.locator('dialog[open], [data-post-actions]').first().waitFor();
      assert.equal(new URL(page.url()).pathname.startsWith('/admin/events/') || new URL(page.url()).pathname.startsWith('/admin/write/'), true);

      // 0건이면 가는 단추가 없다
      const empty = await newPage(width);
      await mock(empty, ref, { admin: MANAGER, tables: tables() });
      await empty.goto(`${base}/admin/`);
      await empty.locator('[data-stat="확인 대기"] .adm-stat__value', { hasText: '0건' }).waitFor();
      assert.equal(await empty.locator('[data-stat="확인 대기"] a, [data-stat="돌려보냄"] a').count(), 0);
    });
  }

  for (const width of [360, 1280]) {
    await scenario(`마무리 고침 ${width}px F9 · F11 · N2 · N3 · N5: 머리글 센터 선택 숨김(합격 실적 · 입시정보) · 새로 만들기 이름 · 쉬운 말 · 같은 글자 두 번 없음 · 빈 대기열 문구`, async () => {
      const page = await newPage(width);
      await mock(page, ref, { admin: OWNER, tables: tables() });
      await page.goto(`${base}/admin/results/`);
      await page.locator('[data-entry-id]').first().waitFor();
      assert.equal(await page.locator('[data-admin-scope]').isVisible(), false, '합격 실적에 머리글 센터 선택이 보입니다');
      assert.deepEqual(await page.locator('[data-list-new] .adm-btn').allTextContents(), ['새 합격 실적 한 건 넣기', '새 합격 실적 여러 건 붙여넣기', '엑셀용 파일 내려받기']);
      // 넣은 센터의 처음 값은 이 화면의 보이는 센터를 따른다
      await page.locator('[data-filter-center]').selectOption('cheongna');
      await page.locator('[data-results-new]').click();
      assert.equal(await page.locator('dialog[open] [data-field="center_id"]').inputValue(), 'cheongna');
      await page.keyboard.press('Escape');

      await page.goto(`${base}/admin/admission/`);
      await page.locator('.adm-card').first().waitFor();
      assert.equal(await page.locator('[data-admin-scope]').isVisible(), false, '입시정보에 머리글 센터 선택이 보입니다');
      assert.deepEqual(await page.locator('[data-list-new] .adm-btn').allTextContents(), ['새 입시정보 AI 로 쓰기', '새 입시정보 직접 쓰기']);
      assert.doesNotMatch(await page.locator('.adm-intro').first().textContent(), /\/admission\//);

      // 공지 목록은 머리글 센터 선택을 그대로 쓴다(거르기)
      await page.goto(`${base}/admin/notices/`);
      await page.locator('.adm-card').first().waitFor();
      assert.equal(await page.locator('[data-admin-scope]').isVisible(), true);

      await page.goto(`${base}/admin/inquiries/`);
      await page.locator('.adm-card').first().waitFor();
      assert.equal(await page.getByRole('button', { name: '엑셀용 파일 내려받기' }).count(), 1);
      assert.equal(await page.getByText('CSV', { exact: false }).count(), 0);

      await mock(page, ref, { admin: OWNER, tables: tables(), functions: { ...ACCOUNTS, list: () => ({ ...ACCOUNTS.list(), pending: [] }) } });
      await page.goto(`${base}/admin/accounts/`);
      await page.locator('[data-acc-pending]').getByText('승인 대기 요청이 없습니다.', { exact: true }).waitFor();
      assert.equal(await page.locator('[data-acc-pending]').getByText('아직', { exact: false }).count(), 0);
      assert.equal(await page.getByPlaceholder('예: 홍길동').count(), 1);

      const m = await newPage(width);
      await mock(m, ref, { admin: MANAGER, tables: tables() });
      await m.goto(`${base}/admin/write/?from=notice`);
      await m.locator('[data-template]').first().waitFor();
      const dup = await m.locator('button[data-template]').evaluateAll((bs) =>
        bs.filter((b) => b.querySelector('.adm-tpl__where')?.textContent === b.querySelector('.adm-tpl__t')?.textContent).map((b) => b.dataset.template),
      );
      assert.deepEqual(dup, [], '틀 이름과 같은 글자가 오른쪽에 또 보입니다');
      // 옛 역할 이름이 화면에 없다(F1)
      assert.doesNotMatch(await m.locator('main').innerText(), /원장|운영실|실장/);
    });
  }

  for (const width of [360, 1280]) {
    await scenario(`마무리 고침 ${width}px PR #244 참고 3: 글 목록 · 공용 목록(설명회) 불러오기 오류 옆 [다시 시도] — 같은 조건으로 다시 읽음 · 360 은 단추가 아래 줄로`, async () => {
      for (const [path, table, ready] of [
        ['/admin/stories/', 'posts', '.adm-list .adm-card'],
        ['/admin/events/', 'events', '.adm-list .adm-card'],
      ]) {
        const page = await newPage(width);
        const log = await mock(page, ref, { admin: OWNER, tables: tables() });
        await failRead(page, table);
        await page.goto(`${base}${path}`);
        const row = page.locator('.adm-list > li.adm-retryrow');
        await row.waitFor();
        assert.equal(await row.locator('.adm-notice--error').textContent(), '목록을 불러오지 못했습니다. 잠시 뒤 다시 시도하세요.', path);
        const btn = row.getByRole('button', { name: '다시 시도' });
        const [n, b] = await Promise.all([row.locator('.adm-notice').boundingBox(), btn.boundingBox()]);
        assert.ok(b.height >= 44 && b.height < 60, `${path} ${width}: 단추 높이 ${b.height}(44 이상 · 글자 한 줄)`);
        assert.ok(b.x + b.width <= width, `${path} ${width}: 단추가 화면 밖`);
        if (width === 360) assert.ok(b.y >= n.y + n.height - 1, `${path} 360: 단추가 안내 아래 줄로 내려가지 않음(안내 ${JSON.stringify(n)} · 단추 ${JSON.stringify(b)})`);
        else assert.ok(b.x >= n.x + n.width - 1 && Math.abs(b.y + b.height / 2 - (n.y + n.height / 2)) < 30, `${path} ${width}: 단추가 안내 옆이 아님(안내 ${JSON.stringify(n)} · 단추 ${JSON.stringify(b)})`);
        await checkScreen(page, `목록 오류 다시 시도 ${path} ${width}`, width);
        const reads = () => log.filter((l) => l.method === 'GET' && l.table === table).length;
        const was = reads();
        await page.unroute(new RegExp(`/rest/v1/${table}(\\?|$)`));
        await btn.click();
        await page.locator(ready).first().waitFor();
        assert.ok(reads() > was, `${path}: [다시 시도] 가 다시 읽지 않음`);
        assert.equal(await page.locator('.adm-retryrow').count(), 0);
        await page.context().close();
      }
    });
  }

  /** 그 표 GET 중 주소(풀어 쓴 것)가 match 에 걸리는 것만 ms 늦게 답한다(늦게 온 앞 응답 시험) */
  const late = (page, table, match, ms) =>
    page.route(new RegExp(`/rest/v1/${table}\\?`), async (route) => {
      if (route.request().method() === 'GET' && match.test(decodeURIComponent(route.request().url()))) await new Promise((r) => setTimeout(r, ms));
      await route.fallback();
    });

  await scenario('마무리 고침 390px 점검 229 권고 1: 글 목록 거르기를 빨리 바꾸면 늦게 온 앞 응답이 새 목록을 덮지 않는다', async () => {
    const page = await newPage(390);
    const row = (id, status, title) => ({ id, type: 'story', center_id: 'songdo', category: '센터 이모저모', title, status, pinned: false, published_at: status === 'published' ? '2026-11-20T00:00:00Z' : null, updated_at: `2026-11-2${id % 10}T00:00:00Z`, body: '[가짜] 본문', images: [], attachments: [], cover_url: null, consent_confirmed: false });
    await mock(page, ref, { admin: MANAGER, tables: { posts: [row(7, 'published', '[가짜] 공개 글'), row(8, 'draft', '[가짜] 임시저장 글')] }, filterState: true });
    await page.goto(`${base}/admin/stories/`);
    await page.getByText('[가짜] 공개 글').waitFor();
    // 임시저장 거르기 응답만 1.5초 늦게 — 그사이 공개로 바꾼다
    await late(page, 'posts', /status=eq\.draft/, 1500);
    await page.getByLabel('상태').selectOption('draft');
    await page.getByLabel('상태').selectOption('published');
    await page.waitForTimeout(2500);
    const titles = await page.locator('.adm-list .adm-card__title').allTextContents();
    assert.deepEqual(titles, ['[가짜] 공개 글'], `늦게 온 임시저장 응답이 공개 목록을 덮음: ${titles.join(' / ')}`);
    assert.match(await page.locator('.adm-count').textContent(), /^1건 · 임시저장 0건/);
  });

  await scenario('마무리 고침 1280px 점검 240 참고: 합격 실적 학년도 보기 설정 범위가 위 "보이는 센터" 거르기를 따라감 · 늦은 앞 범위 응답은 버림 · 고치던 설정은 그대로', async () => {
    const page = await newPage(1280);
    await mock(page, ref, { admin: OWNER, tables: tables() });
    await page.goto(`${base}/admin/results/`);
    await page.locator('[data-settings-form="all"]').waitFor();
    const scope = page.locator('[data-results-settings] [data-field="scope"]');
    const forms = () => page.locator('[data-settings-form]').evaluateAll((fs) => fs.map((f) => f.dataset.settingsForm));
    // 송도 설정 응답만 1.5초 늦게 — 그사이 청라로 바꾼다
    await late(page, 'result_settings', /scope=eq\.songdo/, 1500);
    await page.locator('[data-filter-center]').selectOption('songdo');
    assert.equal(await scope.inputValue(), 'songdo', '보이는 센터를 바꿔도 설정 범위가 그대로');
    await page.locator('[data-filter-center]').selectOption('cheongna');
    await page.waitForTimeout(2500);
    assert.equal(await scope.inputValue(), 'cheongna');
    assert.deepEqual(await forms(), ['cheongna'], '늦게 온 송도 설정이 청라 칸에 붙음');
    // 고치고 저장하지 않은 설정은 거르기를 바꿔도 지우지 않는다
    const form = page.locator('[data-settings-form="cheongna"]');
    await form.getByLabel('켬').check();
    await page.locator('[data-filter-center]').selectOption('gimpo');
    await page.waitForTimeout(500);
    assert.equal(await scope.inputValue(), 'cheongna', '고치던 설정이 있는데 범위가 바뀜');
    assert.equal(await form.getByLabel('켬').isChecked(), true, '고치던 설정이 지워짐');
    // 저장한 뒤에는 다시 따라간다
    await form.getByRole('button', { name: '설정 저장' }).click();
    await page.getByText('설정을 저장했습니다.').waitFor();
    await page.locator('[data-filter-center]').selectOption('');
    await page.locator('[data-settings-form="all"]').waitFor();
    assert.equal(await scope.inputValue(), 'all');
    await checkScreen(page, '학년도 보기 설정 범위 따라감 1280', 1280);
  });
}
