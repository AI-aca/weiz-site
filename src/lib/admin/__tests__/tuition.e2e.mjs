/**
 * 교습비 안내(/admin/tuition/, 묶음 TU) 가짜 응답 시험. 실제 DB 에 닿지 않는다.
 * admin-mock.e2e.mjs 가 같은 미리보기 서버 · 브라우저로 이어서 부른다. 일부만: ONLY=교습비. 캡처: reports/admin-mock/tuition-*.png
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { MANAGER, OWNER, ROOT, checkScreen, mock } from './mock.mjs';

const OUT = path.join(ROOT, 'reports', 'admin-mock');
const shot = (page, name, fullPage = true) => page.screenshot({ path: path.join(OUT, `tuition-${name}.png`), fullPage });
const REPO = JSON.parse(readFileSync(path.join(ROOT, 'src/data/tuition.json'), 'utf8'));
const AT = '2026-12-20T01:02:03.123456+00:00';
const row = (o = {}) => ({ center_id: 'songdo', as_of: null, rows: [['[가짜]초등수학A', '160,000'], ['[가짜]초등수학A', '170,000'], ['[가짜]중등과학', '200,000~220,000']], prev_as_of: null, prev_rows: null, updated_at: AT, ...o });

const cells = (loc) => loc.locator('tbody tr').evaluateAll((trs) => trs.map((tr) => [...tr.children].map((c) => c.textContent.trim())));
const view = (rows) => rows.map(([c, f]) => [c, `${f}원`, '월']);

export async function tuitionScenarios({ scenario, newPage, ref, base }) {
  /** 총괄은 센터를 골라 둔다 */
  const open = async (width, { admin = OWNER, tables = { center_tuition: [row()] }, center = 'songdo' } = {}) => {
    const page = await newPage(width);
    if (admin === OWNER && center) await page.addInitScript((c) => localStorage.setItem('weiz.admin.scope', c), center);
    const log = await mock(page, ref, { admin, tables });
    await page.goto(`${base}/admin/tuition/`);
    await page.locator('[data-admin-body] > *').first().waitFor();
    return { page, log, writes: () => log.filter((l) => l.table === 'center_tuition' && l.method !== 'GET') };
  };
  const frameOf = async (page) => {
    await page.locator('[data-tuition-frame="ready"]').waitFor();
    return page.frameLocator('[data-tuition-frame]');
  };

  for (const width of [360, 1280]) {
    await scenario(`교습비 ${width}px 센터 관리자: 자기 센터 표를 보기만(고치기 · 되돌리기 단추 없음)`, async () => {
      const { page } = await open(width, { admin: MANAGER, tables: { center_tuition: [row({ as_of: '2026-12-01', prev_rows: [['X', '1,000']] })] } });
      assert.deepEqual(await cells(page.locator('[data-fee-table]')), view(row().rows));
      assert.match(await page.locator('[data-tuition-count]').textContent(), /^3건 · 기준일 2026\. 12\. 01\./);
      assert.match(await page.locator('[data-tuition-view-only]').textContent(), /총괄 관리자만/);
      assert.equal(await page.locator('[data-admin-body] button').count(), 0);
      assert.equal(await page.locator('.adm-nav [aria-current="page"]').textContent(), '교습비 안내');
      // 범위 금액이 숫자 가운데에서 꺾이지 않는다
      assert.deepEqual(await page.locator('[data-fee-table] td:nth-child(2)').evaluateAll((tds) => tds.map((td) => {
        const r = document.createRange();
        r.selectNodeContents(td);
        return new Set([...r.getClientRects()].map((x) => Math.round(x.top))).size;
      })), [1, 1, 1]);
      await checkScreen(page, `교습비 센터 관리자 ${width}`, width);
      await shot(page, `manager-${width}`);
    });

    await scenario(`교습비 ${width}px 표가 없는 DB: 저장소의 값(지금 방문자 화면)을 그대로 보이고 보기만`, async () => {
      const { page, writes } = await open(width, { tables: {} });
      assert.deepEqual(await cells(page.locator('[data-fee-table]')), REPO.songdo.rows.map(([c, f, u]) => [c, `${f}원`, u]));
      assert.match(await page.locator('[data-tuition-count]').textContent(), /^32건 · 기준일 없음$/);
      assert.match(await page.locator('[data-tuition-not-ready]').textContent(), /준비 중/);
      assert.equal(await page.locator('[data-tuition-edit]').count(), 0);
      assert.deepEqual(writes(), []);
      await checkScreen(page, `교습비 표 없음 ${width}`, width);
      await shot(page, `not-ready-${width}`);
    });

    await scenario(`교습비 ${width}px 총괄: 줄 더하기 · 차례 · 빼기 · 되살리기 → 금액 · 대문자 맞춤 → 방문자 화면 모양 미리보기 → 저장 → 바로 앞 값으로 되돌리기`, async () => {
      const { page, writes } = await open(width);
      assert.equal(await page.locator('[data-tuition-revert]').count(), 0, '고친 적이 없으면 되돌리기 단추가 없다');
      await page.locator('[data-tuition-edit]').click();
      await page.locator('[data-fee-add]').click();
      const last = page.locator('[data-fee-row="4"]');
      await last.locator('[data-fee-course]').fill('  단과초등수학ga ');
      await last.locator('[data-fee-amount]').fill('250000 - 270000원');
      await last.locator('[data-fee-amount]').blur();
      assert.equal(await last.locator('[data-fee-course]').inputValue(), '단과초등수학GA');
      assert.equal(await last.locator('[data-fee-amount]').inputValue(), '250,000~270,000');
      await last.getByRole('button', { name: '4번째 줄 위로' }).click();
      assert.equal(await page.evaluate(() => document.activeElement.getAttribute('aria-label')), '3번째 줄 위로');
      await page.getByRole('button', { name: '1번째 줄 빼기' }).click();
      await page.locator('[data-fee-undrop]').click();
      await page.getByRole('button', { name: '2번째 줄 빼기' }).click();
      await page.locator('[data-tuition-asof]').fill('2026-12-25');
      await checkScreen(page, `교습비 고치기 ${width}`, width);
      await shot(page, `edit-${width}`);
      const rows = [['[가짜]초등수학A', '160,000'], ['단과초등수학GA', '250,000~270,000'], ['[가짜]중등과학', '200,000~220,000']];

      await page.locator('[data-tuition-preview]').click();
      const frame = await frameOf(page);
      assert.deepEqual(await cells(frame.locator('#tuition')), view(rows));
      assert.equal(await frame.locator('.tuition__asof').textContent(), '2026년 12월 25일 기준');
      assert.match(await page.locator('[data-tuition-changes]').textContent(), /^고친 줄 1 · 기준일 바뀜\. 저장해도 바로 바뀌지 않습니다\./);
      assert.deepEqual(writes(), [], '미리보기만으로는 저장하지 않는다');
      await checkScreen(page, `교습비 미리보기 ${width}`, width);
      await shot(page, `preview-${width}`, false);

      await page.locator('[data-tuition-confirm]').click();
      await page.getByText('교습비를 저장했습니다.', { exact: false }).waitFor();
      const [save] = writes();
      assert.equal(save.method, 'PATCH');
      assert.deepEqual(save.body, { as_of: '2026-12-25', rows, updated_at: AT });
      assert.ok(save.search.includes('center_id=eq.songdo'), save.search);
      assert.deepEqual(await cells(page.locator('[data-fee-table]')), view(rows));
      assert.match(await page.locator('[data-tuition-count]').textContent(), /마지막으로 고친 때/);
      await shot(page, `saved-${width}`);

      await page.locator('[data-tuition-revert]').click();
      assert.deepEqual(await cells((await frameOf(page)).locator('#tuition')), view(row().rows));
      assert.equal(await page.frameLocator('[data-tuition-frame]').locator('.tuition__asof').count(), 0);
      await page.locator('[data-tuition-confirm]').click();
      await page.getByText('바로 앞 값으로 되돌렸습니다.', { exact: false }).waitFor();
      const { updated_at: at, ...reverted } = writes()[1].body;
      assert.deepEqual(reverted, { as_of: null, rows: row().rows });
      assert.notEqual(at, AT, '저장 뒤 다시 읽은 시각을 보낸다');
      assert.deepEqual(await cells(page.locator('[data-fee-table]')), view(row().rows));
    });

    await scenario(`교습비 ${width}px 잘못 적은 줄: 빈 이름 · 금액 꼴 · 거꾸로 범위 · 똑같은 줄은 칸 아래에 알리고 미리보기를 열지 않는다`, async () => {
      const { page, writes } = await open(width, { tables: { center_tuition: [row({ rows: [['A', '160,000'], ['A', '170,000'], ['B', '180,000'], ['C', '190,000']] })] } });
      await page.locator('[data-tuition-edit]').click();
      await page.locator('[data-tuition-preview]').click();
      await page.getByText('바뀐 내용이 없습니다.').waitFor();
      const at = (n, k) => page.locator(`[data-fee-row="${n}"] [data-fee-${k}]`);
      await at(2, 'course').fill(' a');
      await at(2, 'amount').fill('160000');
      await at(3, 'course').fill('');
      await at(3, 'amount').fill('16만원');
      await at(4, 'amount').fill('220,000~200,000');
      await page.locator('[data-tuition-preview]').click();
      const errors = await page.locator('[data-fee-rows] .adm-field__error').allTextContents();
      assert.deepEqual(errors, [
        '1번째 줄과 과정 이름과 금액이 똑같습니다. 한 줄을 빼거나 고치세요.',
        '과정 이름을 적으세요.',
        '금액은 160,000 또는 200,000~220,000처럼 원 단위 숫자로 적으세요.',
        '금액 범위는 앞이 뒤보다 작아야 합니다.',
      ]);
      assert.equal(await page.locator('[data-fee-row="2"] [data-fee-course]').evaluate((e) => e === document.activeElement), true);
      assert.equal(await page.locator('dialog').count(), 0);
      assert.deepEqual(writes(), []);
      await checkScreen(page, `교습비 오류 ${width}`, width);
      await shot(page, `error-${width}`);
    });
  }

  await scenario('교습비 360px 미리보기 표 모양이 방문자 화면과 같다(글자 크기 · 칸 자리 · 바탕)', async () => {
    const { page } = await open(360, { tables: { center_tuition: [row({ rows: REPO.songdo.rows.map(([c, f]) => [c, f]).slice(1) })] } });
    await page.locator('[data-tuition-edit]').click();
    await page.locator('[data-tuition-asof]').fill('2026-12-25');
    await page.locator('[data-tuition-preview]').click();
    await frameOf(page);
    const look = (el) =>
      [...el.querySelectorAll('thead th, tbody tr:nth-child(3) > *')].map((c) => {
        const s = getComputedStyle(c);
        const r = c.getBoundingClientRect();
        return [s.fontSize, s.fontWeight, s.color, s.backgroundColor, s.textAlign, s.padding, s.borderBottom, Math.round(r.left), Math.round(r.width), Math.round(r.height)].join('|');
      });
    const drawn = await page.frames().find((f) => f.url().includes('/songdo/tuition/')).locator('#tuition table').evaluate(look);
    const visitor = await newPage(360);
    await visitor.goto(`${base}/songdo/tuition/`);
    // 견주는 줄이 같게: 방문자 화면의 첫 줄(미리보기에는 없는 줄)을 지운 표
    await visitor.locator('#tuition tbody tr').first().evaluate((tr) => tr.remove());
    assert.deepEqual(drawn, await visitor.locator('#tuition table').evaluate(look));
  });

  await scenario('교습비 360px 그 사이 다른 곳에서 고쳤으면 덮어쓰지 않고 알린다 · 취소하면 저장하지 않은 내용을 버릴지 묻는다', async () => {
    const table = [row()];
    const { page } = await open(360, { tables: { center_tuition: table } });
    await page.locator('[data-tuition-edit]').click();
    assert.equal(await page.locator('[data-admin-scope]').isVisible(), false, '고치는 동안 센터 선택을 숨긴다');
    await page.locator('[data-fee-row="1"] [data-fee-amount]').fill('165000');
    table[0].updated_at = '2026-12-21T00:00:00+00:00';
    await page.locator('[data-tuition-preview]').click();
    await frameOf(page);
    await page.locator('[data-tuition-confirm]').click();
    await page.getByText('그 사이 다른 곳에서 먼저 고쳤습니다.', { exact: false }).waitFor();
    assert.deepEqual(table[0].rows, row().rows);
    await page.locator('[data-tuition-dialog]').getByRole('button', { name: '취소' }).click();
    assert.equal(await page.locator('[data-fee-row="1"] [data-fee-amount]').inputValue(), '165,000', '적은 내용이 남아 있다');
    const asked = [];
    let answer = false;
    page.removeAllListeners('dialog');
    page.on('dialog', (d) => (asked.push(d.message()), answer ? d.accept() : d.dismiss()));
    await page.locator('[data-tuition-cancel]').click();
    assert.equal(await page.locator('[data-tuition-form]').count(), 1);
    answer = true;
    await page.locator('[data-tuition-cancel]').click();
    await page.locator('[data-fee-table]').waitFor();
    assert.equal(asked.length, 2);
    assert.match(asked[0], /저장하지 않은 내용이 있습니다/);
    assert.equal(await page.locator('[data-admin-scope]').isVisible(), true);
  });

  for (const width of [360, 1280]) {
    await scenario(`교습비 ${width}px 채점 387: 표의 과정 이름이 한 줄 · 미리보기 안 링크를 눌러도 그 화면 그대로 · 60자 넘는 이름은 자르지 않고 알린다`, async () => {
      const { page } = await open(width, { tables: { center_tuition: [row({ rows: REPO.songdo.rows.map(([c, f]) => [c, f]) })] } });
      const broken = await page.locator('[data-fee-table] tbody th').evaluateAll((ths) => ths.filter((th) => {
        const r = document.createRange();
        r.selectNodeContents(th);
        return new Set([...r.getClientRects()].map((x) => Math.round(x.top))).size > 1;
      }).map((th) => th.textContent));
      assert.deepEqual(broken, [], '두 줄로 꺾인 과정 이름');
      await page.locator('[data-tuition-edit]').click();
      const first = page.locator('[data-fee-row="1"]');
      await first.locator('[data-fee-course]').fill('가'.repeat(61));
      await page.locator('[data-tuition-preview]').click();
      assert.deepEqual(await page.locator('[data-fee-rows] .adm-field__error').allTextContents(), ['과정 이름은 60자까지 적을 수 있습니다.']);
      await first.locator('[data-fee-course]').fill('[가짜]새 과정');
      await page.locator('[data-tuition-preview]').click();
      const frame = await frameOf(page);
      await frame.locator('.tuition__back a').click();
      await page.waitForTimeout(700);
      assert.equal(await page.locator('[data-tuition-plain]').count(), 0, '화면이 아직 없다는 틀린 안내');
      assert.equal((await cells(frame.locator('#tuition')))[0][0], '[가짜]새 과정');
    });
  }

  await scenario('교습비 360px 채점 387: 저장하는 사이 창을 닫고 실패하면 까닭을 화면에 알린다 · 저장됐는데 답만 끊긴 뒤 다시 누르면 저장된 것으로 끝난다', async () => {
    const table = [row()];
    const { page } = await open(360, { tables: { center_tuition: table } });
    let mode = 'fail';
    await page.route('**/rest/v1/center_tuition*', async (route) => {
      if (route.request().method() !== 'PATCH' || mode === 'pass') return route.fallback();
      await new Promise((r) => setTimeout(r, 400));
      // cut: 서버는 저장했고 답만 끊긴다
      if (mode === 'cut') Object.assign(table[0], route.request().postDataJSON(), { updated_at: '2026-12-21T00:00:00+00:00' });
      return route.abort();
    });
    await page.locator('[data-tuition-edit]').click();
    await page.locator('[data-fee-row="1"] [data-fee-amount]').fill('165000');
    await page.locator('[data-tuition-preview]').click();
    await frameOf(page);
    await page.locator('[data-tuition-confirm]').click();
    await page.locator('[data-tuition-dialog]').getByRole('button', { name: '닫기' }).click();
    await page.waitForTimeout(900);
    assert.match((await page.locator('[data-tuition-form] > .adm-form__error').textContent()) ?? '', /서버에 연결하지 못했습니다/);
    assert.equal(await page.locator('[data-fee-row="1"] [data-fee-amount]').inputValue(), '165,000');

    mode = 'cut';
    await page.locator('[data-tuition-preview]').click();
    await frameOf(page);
    await page.locator('[data-tuition-confirm]').click();
    await page.locator('[data-tuition-dialog] .adm-form__error', { hasText: '서버에 연결하지 못했습니다' }).waitFor();
    mode = 'pass';
    await page.locator('[data-tuition-confirm]').click();
    await page.waitForTimeout(900);
    assert.equal(await page.locator('[data-tuition-dialog] .adm-form__error:not([hidden])').count(), 0, '내가 저장한 값을 다른 곳에서 고쳤다고 알림');
    assert.equal((await cells(page.locator('[data-fee-table]')))[0][1], '165,000원');
  });

  await scenario('교습비 360px 총괄: 센터를 고르지 않으면 안내 · 자료가 없는 센터는 빈 상태에서 넣고, 화면이 없는 센터는 표로 미리보기', async () => {
    const none = await open(360, { center: null });
    await none.page.getByText('교습비를 볼 센터를 고르세요.', { exact: false }).waitFor();
    const { page, writes } = await open(360, { center: 'sanbon' });
    await page.getByText('아직 넣은 교습비가 없습니다.').waitFor();
    await page.getByRole('button', { name: '교습비 넣기' }).click();
    await page.locator('[data-tuition-preview]').click();
    await page.getByText('과정을 한 줄 이상 넣으세요.').waitFor();
    await page.locator('[data-fee-add]').click();
    await page.locator('[data-fee-course]').last().fill('[가짜]과정');
    await page.locator('[data-fee-amount]').last().fill('100000');
    await page.locator('[data-tuition-preview]').click();
    await page.locator('[data-tuition-plain]').waitFor();
    assert.deepEqual(await cells(page.locator('[data-tuition-plain]')), view([['[가짜]과정', '100,000']]));
    await checkScreen(page, '교습비 처음 넣기 미리보기 360', 360);
    await page.locator('[data-tuition-confirm]').click();
    await page.getByText('교습비를 저장했습니다.', { exact: false }).waitFor();
    assert.deepEqual([writes()[0].method, writes()[0].body], ['POST', { center_id: 'sanbon', as_of: null, rows: [['[가짜]과정', '100,000']] }]);
  });
}
