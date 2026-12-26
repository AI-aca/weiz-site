/**
 * 합격 실적 학생별 줄 관리자 화면(9단계 ④, src/lib/admin/screens/results.ts) 가짜 응답 시험 — 실제 DB 에 쓰지 않는다.
 * admin-mock.e2e.mjs 가 같은 미리보기 서버 · 브라우저로 이어서 부른다(CI 의 admin-mock 단계).
 * 가짜 DB 규칙은 verify/fake-results.mjs(mock.mjs 가 연결): 칸 권한 · RLS · 트리거(운영실 숨김만 · 공개 줄 숨기기만 · 지우기 원장님만) ·
 * 실명 rpc(관리하는 센터 줄만) · 한 요청 한 거래 · 고친 시각 조건 · 표 없음(404 PGRST205).
 * 자료는 verify/fake-data.mjs 의 [가짜] 줄(FAKE_RESULT_ENTRIES)과 시험 안에서 지어낸 [가짜] 값만 쓴다.
 *
 * 시험 이름 앞부분은 scripts/quality/route-map.json 의 admin-results 흐름과 같다(바꾸면 함께 고친다).
 * 캡처: reports/results-admin/*.png
 */
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { MANAGER, OWNER, ROOT, api, checkScreen, mock } from './mock.mjs';
import { FAKE_RESULT_ENTRIES } from '../../../../verify/fake-data.mjs';

const OUT = path.join(ROOT, 'reports', 'results-admin');
const CHEONGNA = { id: '00000000-0000-0000-0000-00000000000c', name: '테스트 청라 실장', role: 'manager', center_id: 'cheongna', email: 'cheongna@example.test' };
const id = (n) => `aaaaaaaa-0000-4000-8000-${String(900 + n).padStart(12, '0')}`;
const tables = () => ({ result_entries: structuredClone(FAKE_RESULT_ENTRIES), result_settings: [] });
const posts = (log) => log.filter((l) => l.method === 'POST' && l.table === 'result_entries');
const patches = (log) => log.filter((l) => l.method === 'PATCH' && l.table === 'result_entries');
const BLOCKED = '자동 검사에 걸려 공개하지 않았습니다.';
const CONFIRM = '같은 버튼을 한 번 더 누르면 그대로 공개합니다.';
const PHONE = '010-1234-5678';
const BEST = String.fromCharCode(0xcd5c, 0xace0);

export async function resultScenarios({ scenario, newPage, ref, base }) {
  await mkdir(OUT, { recursive: true });
  const shot = (page, name) => page.screenshot({ path: path.join(OUT, `${name}.png`), fullPage: true });
  // 대화상자는 화면 크기로 찍는다(전체 페이지로 찍으면 뒤 목록이 길게 함께 찍힘). at 을 화면 가운데로 옮긴 뒤
  const dialogShot = async (page, name, at) => {
    if (at) await at.evaluate((el) => el.scrollIntoView({ block: 'center' }));
    await page.screenshot({ path: path.join(OUT, `${name}.png`) });
  };
  const card = (page, n) => page.locator(`[data-entry-id="${id(n)}"]`);
  const open = async (page, admin, t, extra = {}) => {
    const log = await mock(page, ref, { admin, tables: t, ...extra });
    await page.goto(`${base}/admin/results/`);
    return log;
  };

  for (const width of [360, 390, 1440]) {
    await scenario(`합격 실적 관리 ${width}px: 운영실(송도) 목록 · 실명은 자기 센터 줄만 · 다른 센터 줄은 가린 이름 · 버튼은 권한대로 · 한 줄 넣기(가림 미리보기 · 숨긴 채)`, async () => {
      const page = await newPage(width);
      const t = tables();
      const log = await open(page, MANAGER, t);
      await card(page, 2).waitFor();
      assert.match(await page.locator('.adm-intro').textContent(), /본사 실적 입력 금지/);
      assert.match(await page.locator('.adm-intro').textContent(), /센터 관리자가 넣은 실적은 숨긴 채 저장됩니다/);
      assert.equal(await page.locator('[data-filter-center]').inputValue(), 'songdo', '운영실 기본 거르기 = 자기 센터');
      // 송도에 보이는 줄: 송도 줄 12개(숨김 1 포함) + 다른 센터가 넣고 송도에도 보이는 공개 줄 2개(4 김포 · 10 배곧)
      assert.equal(await page.locator('[data-results-count]').textContent(), '14건 · 공개 13건 · 숨김 1건');
      assert.equal(await card(page, 2).locator('[data-entry-name]').textContent(), '가짜둘', '자기 센터 줄은 실명');
      assert.equal(await card(page, 2).locator('[data-entry-masked]').textContent(), '방문자 화면: 가O둘');
      assert.equal(await card(page, 4).locator('[data-entry-name]').textContent(), '가O넷', '다른 센터 줄은 가린 이름');
      assert.equal(await card(page, 4).locator('[data-entry-masked]').textContent(), '다른 센터가 넣은 실적이라 가린 이름만 보입니다.');
      assert.equal(await card(page, 4).locator('button').count(), 0, '다른 센터 줄에 버튼');
      assert.deepEqual(await card(page, 2).locator('button').allTextContents(), ['열어 보기', '숨기기'], '운영실 공개 줄 = 숨기기만');
      assert.deepEqual(await card(page, 18).locator('button').allTextContents(), ['고치기'], '운영실 숨긴 줄에 공개 버튼');
      assert.equal(await page.locator('[data-results-publish-all]').count(), 0, '운영실에게 모두 공개 버튼');
      assert.equal(await page.locator('[data-results-settings]').count(), 0, '운영실에게 학년도 보기 설정');
      assert.equal(await page.getByText('가짜숨김둘').count(), 0, '다른 센터 숨긴 줄이 보입니다');
      const rpc = log.find((l) => l.table === 'result_entries_private');
      assert.ok(rpc, '실명 rpc 가 없습니다');
      assert.ok(!log.some((l) => l.table === 'result_entries' && l.method === 'GET' && /select=\*|student_name/.test(l.search)), '표에서 실명 칸을 읽었습니다');
      await checkScreen(page, `실적 목록(운영실) ${width}`, width);
      await shot(page, `list-manager-${width}`);

      // 거르기: 구분 · 공개 여부
      await page.locator('[data-filter-category]').selectOption('contest');
      assert.equal(await page.locator('[data-results-count]').textContent(), '2건 · 공개 2건 · 숨김 0건');
      await page.locator('[data-filter-category]').selectOption('');
      await page.locator('[data-filter-visible]').selectOption('hidden');
      assert.equal(await page.locator('[data-results-count]').textContent(), '1건 · 공개 0건 · 숨김 1건');
      await page.locator('[data-filter-visible]').selectOption('');

      // 공개 줄 열어 보기: 칸 잠김 · 숨기기만 · 지우기 없음
      await card(page, 2).getByRole('button', { name: '열어 보기' }).click();
      const locked = page.locator('dialog[open]');
      // 잠긴 창 제목은 "보기"(다듬기 14 — 설명회 창과 같은 꼴)
      assert.equal(await locked.locator('.adm-dialog__title').textContent(), '합격 실적 보기');
      assert.equal(await locked.locator('[data-lock-note]').textContent(), '공개 중인 실적은 총괄 관리자만 고칠 수 있습니다. 숨기기만 할 수 있습니다.');
      assert.deepEqual(await locked.locator('.adm-dialog__footer button').allTextContents(), ['숨기기', '취소']);
      assert.equal(await locked.locator('[data-field="institution"]').isDisabled(), true);
      await locked.getByRole('button', { name: '취소' }).click();

      // 한 줄 넣기
      await page.locator('[data-results-new]').click();
      const d = page.locator('dialog[open]');
      assert.equal(await d.locator('[data-field="center_ids"]').count(), 0, '운영실에게 보일 센터 칸');
      assert.deepEqual(await d.locator('.adm-dialog__footer button').allTextContents(), ['숨긴 채 저장', '취소']);
      // 빈 채 저장: 빈 필수 칸 오류를 한 번에 · 첫 칸으로 초점(재작업 2), 요청 없음
      const sent = posts(log).length;
      await d.getByRole('button', { name: '숨긴 채 저장' }).click();
      await d.locator('.adm-form__error:not([hidden])').waitFor();
      assert.equal(await d.locator('.adm-form__error').textContent(), '합격 학교 · 기관 · 대회를 적으세요. 학년도를 적거나 표기에서 "연도 없음"을 고르세요. 이름(실명)을 적으세요.');
      assert.deepEqual(await d.locator('[aria-invalid="true"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-field'))), ['institution', 'school_year', 'student_name']);
      assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('data-field')), 'institution');
      // 칸마다 바로 아래 오류 글(aria-describedby), 첫 칸과 그 글이 창 안에 보임 · 고치면 그 칸 글만 사라짐(2026-12-15 총괄 결정)
      assert.deepEqual(await d.locator('.adm-field__error').allTextContents(), ['합격 학교 · 기관 · 대회를 적으세요.', '학년도를 적거나 표기에서 "연도 없음"을 고르세요.', '이름(실명)을 적으세요.']);
      const instErr = d.locator(`#${await d.locator('[data-field="institution"]').getAttribute('aria-describedby').then((v) => v.split(' ').pop())}`);
      assert.equal(await instErr.textContent(), '합격 학교 · 기관 · 대회를 적으세요.');
      assert.ok(await instErr.evaluate((el) => { const r = el.getBoundingClientRect(); return r.top >= 0 && r.bottom <= window.innerHeight; }), '첫 오류 글이 창 안에 보이지 않음');
      await d.locator('[data-field="institution"]').fill('x');
      assert.equal(await d.locator('.adm-field__error').count(), 2, '고친 칸의 오류 글은 바로 사라진다');
      await d.locator('[data-field="institution"]').fill('');
      assert.equal(posts(log).length, sent, '빈 칸인데 저장 요청을 보냈습니다');
      await d.locator('[data-field="category"]').selectOption('science_hs');
      await d.locator('[data-field="institution"]').fill('[가짜] 다온과학고');
      await d.locator('[data-field="school_year"]').fill('2027');
      await d.locator('[data-field="student_name"]').fill(' 가짜새학생 ');
      assert.equal(await d.locator('[data-mask-preview]').textContent(), '방문자 화면에는 「가OOO생」으로 보입니다.');
      assert.equal(await d.locator('[data-field="student_name"]').getAttribute('autocomplete'), 'off');
      await d.locator('[data-field="origin_school"]').fill('[가짜]다온중');
      await d.locator('[data-field="origin_grade"]').selectOption('2');
      await d.getByLabel('조기합격').check();
      if (width === 360 || width === 1440) await dialogShot(page, `new-manager-${width}`, d.locator('[data-field="student_name"]'));
      await checkScreen(page, `한 줄 넣기(운영실) ${width}`, width);
      await d.getByRole('button', { name: '숨긴 채 저장' }).click();
      await page.getByText('숨긴 채 저장했습니다.').waitFor();
      // 줄 번호는 화면이 정해 보낸다(답을 잃고 다시 눌러도 같은 줄이 두 번 생기지 않게 — 나쁜 통신 걷기 1226)
      const body = posts(log).pop().body.map(({ id, ...x }) => (assert.match(id, /^[0-9a-f-]{36}$/), x));
      assert.deepEqual(body, [{
        center_id: 'songdo', center_ids: ['songdo'], category: 'science_hs', institution: '[가짜] 다온과학고', detail: null, school_year: 2027, year_before: false,
        student_name: '가짜새학생', origin_school: '[가짜]다온중', origin_grade: 2, is_priority: false, is_early: true, memo: null, sort_key: null, import_batch: null, is_visible: false,
      }]);
      assert.equal(t.result_entries.at(-1).masked_name, '가OOO생', 'DB 가 가린 이름을 만듦');
      assert.equal(await page.locator('[data-results-count]').textContent(), '15건 · 공개 13건 · 숨김 2건');
      const stored = await page.evaluate(() => JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage }));
      assert.ok(!stored.includes('가짜새학생') && !stored.includes('가짜둘'), '실명이 기기 저장소에 남았습니다');
    });
  }

  await scenario('합격 실적 관리 390px: 여러 줄 붙여넣기 — 칸 나눔 미리보기 · 문제 줄 표시(저장 막힘) · 같은 줄 후보 · 서버 거절이면 아무것도 저장 안 됨 · 한 번에 저장', async () => {
    const page = await newPage(390);
    const t = tables();
    await open(page, MANAGER, t);
    await card(page, 2).waitFor();
    await page.locator('[data-results-paste]').click();
    const d = page.locator('dialog[open]');
    assert.match(await d.locator('[data-paste-help]').textContent(), /학년도 · 구분 · 합격 학교 · 세부 · 이름 · 출신 학교 · 학년 · 표시/);
    assert.equal(await d.locator('[data-paste-atomic]').textContent(), '한 번에 저장합니다. 서버가 한 줄이라도 거절하면 아무 줄도 저장되지 않습니다.');
    const good = [
      '학년도\t구분\t합격 학교\t세부\t이름\t출신 학교\t학년\t표시',
      '2027\t영재학교\t[가짜] 가람영재학교\t\t가짜하나\t[가짜]가람중3\t\t우',
      '2026\t과학고\t[가짜] 다온과학고\t\t가짜붙임\t[가짜]다온중\t3\t',
      '\t영재교육원\t[가짜] 사랑대 과학영재교육원\t[가짜] 초등 수학\t가짜붙임둘\t[가짜]사랑초\t5\t',
    ];
    await d.locator('[data-paste-input]').fill([...good, '27\t모르는구분\t[가짜] 학교\t\t가짜틀림\t\t\t'].join('\n'));
    await d.getByRole('button', { name: '미리보기' }).click();
    assert.equal(await d.locator('[data-paste-summary]').textContent(), '4줄 가운데 문제 1줄 · 같은 실적 후보 1줄. 문제 줄을 고쳐 다시 붙여 넣으세요.');
    assert.equal(await d.locator('[data-paste-row="5"]').getAttribute('data-state'), 'bad');
    const bad = await d.locator('[data-paste-row="5"] [data-paste-check]').textContent();
    assert.match(bad, /구분을 알 수 없습니다/);
    assert.match(bad, /학년도는 2027/);
    assert.ok(!bad.includes('가짜틀림'), '문제 문구에 실명');
    assert.equal(await d.locator('[data-paste-row="2"] [data-paste-check]').textContent(), '같은 실적이 이미 있습니다(송도센터)');
    assert.equal(await d.locator('[data-paste-row="3"] td').nth(5).textContent(), '가짜붙임 → 가OO임');
    assert.equal(await d.locator('[data-action="save"]').isDisabled(), true, '문제 줄이 있는데 저장 가능');
    await checkScreen(page, '붙여넣기 미리보기(문제 줄) 390', 390);
    await dialogShot(page, 'paste-problem-390', d.locator('[data-paste-row="5"]'));

    // 글을 바꾸면 미리보기를 다시 해야 한다
    await d.locator('[data-paste-input]').fill(good.join('\n'));
    assert.equal(await d.locator('[data-paste-summary]').textContent(), '붙여 넣은 글이 바뀌었습니다. 다시 [미리보기]를 누르세요.');
    await d.getByRole('button', { name: '미리보기' }).click();
    assert.equal(await d.locator('[data-paste-summary]').textContent(), '3줄 가운데 문제 0줄 · 같은 실적 후보 1줄');
    assert.equal(await d.locator('[data-action="save"]').textContent(), '숨긴 채 3건 저장');

    // 서버가 거절하면(한 요청 = 한 거래) 아무 줄도 저장되지 않음을 알린다
    const before = t.result_entries.length;
    const rest = api('rest');
    const refuse = (route) =>
      route.request().method() === 'POST' && new URL(route.request().url()).pathname.endsWith('/result_entries')
        ? route.fulfill({ status: 400, json: { code: '23514', message: 'new row for relation "result_entries" violates check constraint "result_entries_detail_len"', details: null, hint: null } })
        : route.fallback();
    await page.route(rest, refuse);
    await d.locator('[data-action="save"]').click();
    const err = d.locator('[data-paste-error]');
    await err.waitFor();
    assert.equal(await err.textContent(), '저장하지 못했습니다. 한 줄이라도 거절되면 아무것도 저장되지 않으므로 이번 3건은 하나도 저장되지 않았습니다. 이유: 세부는 40자까지입니다.');
    assert.equal(t.result_entries.length, before);
    await page.unroute(rest, refuse);

    await d.locator('[data-action="save"]').click();
    await page.getByText('3건을 숨긴 채 저장했습니다.').waitFor();
    assert.equal(t.result_entries.length, before + 3);
    const added = t.result_entries.slice(-3);
    assert.ok(added.every((r) => r.center_id === 'songdo' && r.is_visible === false && r.import_batch === null));
    assert.deepEqual(added.map((r) => r.masked_name), ['가OO나', '가OO임', '가OOO둘']);
    assert.deepEqual(added.map((r) => [r.school_year, r.origin_school, r.origin_grade, r.is_priority]), [[2027, '[가짜]가람중', 3, true], [2026, '[가짜]다온중', 3, false], [null, '[가짜]사랑초', 5, false]]);
  });

  await scenario('합격 실적 관리(다른 센터 운영실): 청라 운영실은 청라 줄만 실명 · 송도 줄은 가린 이름 · 다른 센터 줄을 고치는 버튼 없음', async () => {
    const page = await newPage(390);
    const log = await open(page, CHEONGNA, tables());
    await card(page, 9).waitFor();
    assert.equal(await page.locator('[data-filter-center]').inputValue(), 'cheongna');
    assert.equal(await card(page, 9).locator('[data-entry-name]').textContent(), '가짜아홉');
    assert.equal(await card(page, 19).locator('[data-entry-name]').textContent(), '가짜숨김둘', '자기 센터 숨긴 줄은 보임');
    assert.equal(await card(page, 1).locator('[data-entry-name]').textContent(), '가OO나', '송도가 넣고 청라에도 보이는 줄은 가린 이름');
    assert.equal(await card(page, 1).locator('button').count(), 0);
    await page.locator('[data-filter-center]').selectOption('');
    assert.equal(await card(page, 18).count(), 0, '송도 숨긴 줄이 보입니다');
    assert.equal(await card(page, 2).locator('[data-entry-name]').textContent(), '가O둘');
    const rpc = log.filter((l) => l.table === 'result_entries_private');
    assert.equal(rpc.length, 1);
    await shot(page, 'list-cheongna-390');
  });

  for (const width of [360, 1440]) {
    await scenario(`합격 실적 관리(통합 관리자) ${width}px: 실명 모두 · 보일 센터 여러 곳 · 공개(대괄호 확인) · 모두 공개 · 지우기 · 연도 없음 규칙`, async () => {
      const page = await newPage(width);
      const t = tables();
      const log = await open(page, OWNER, t);
      await card(page, 4).waitFor();
      assert.equal(await page.locator('[data-filter-center]').inputValue(), '', '통합 = 전체');
      assert.equal(await page.locator('[data-results-count]').textContent(), '19건 · 공개 17건 · 숨김 2건');
      assert.equal(await card(page, 4).locator('[data-entry-name]').textContent(), '가짜넷', '원장님은 모든 줄 실명');
      assert.equal(await card(page, 10).locator('.adm-card__meta').last().textContent(), '넣은 센터 시흥배곧센터 · 보일 센터 시흥배곧센터 · 송도센터 · 김포한강센터');
      assert.deepEqual(await card(page, 18).locator('button').allTextContents(), ['고치기', '공개']);
      assert.deepEqual(await card(page, 2).locator('button').allTextContents(), ['고치기', '숨기기']);
      assert.equal(await page.locator('[data-results-publish-all]').textContent(), '숨긴 2건 모두 공개');
      await checkScreen(page, `실적 목록(원장님) ${width}`, width);
      await shot(page, `list-owner-${width}`);

      // 붙여넣기 미리보기 캡처(문제 줄 1 · 통과 1)
      await page.locator('[data-results-paste]').click();
      const pd = page.locator('dialog[open]');
      await pd.locator('[data-field="center_id"]').selectOption('songdo');
      await pd.locator('[data-paste-input]').fill(['2027\t과학고\t[가짜] 다온과학고\t\t가짜캡처\t[가짜]다온중3\t\t우', '\t과학고\t[가짜] 다온과학고\t\t가짜캡처둘\t\t\t'].join('\n'));
      await pd.getByRole('button', { name: '미리보기' }).click();
      assert.equal(await pd.locator('[data-paste-summary]').textContent(), '2줄 가운데 문제 1줄. 문제 줄을 고쳐 다시 붙여 넣으세요.');
      await checkScreen(page, `붙여넣기(원장님) ${width}`, width);
      await dialogShot(page, `paste-owner-${width}`, pd.locator('[data-paste-summary]'));
      await pd.getByRole('button', { name: '취소' }).click();

      // 목록 [공개]: [가짜] 대괄호 → 확인 문구, 한 번 더 누르면 공개
      await card(page, 18).getByRole('button', { name: '공개' }).click();
      await page.getByText(CONFIRM, { exact: false }).waitFor();
      assert.equal(patches(log).length, 0, '대괄호 첫 누름에 공개');
      await card(page, 18).getByRole('button', { name: '공개' }).click();
      await page.getByText('공개했습니다.').waitFor();
      assert.deepEqual(patches(log).pop().body, { is_visible: true });
      assert.equal(t.result_entries.find((r) => r.id === id(18)).is_visible, true);

      // 고치기: 보일 센터 더하기(원장님만) · 넣은 센터는 늘 켜짐
      await card(page, 3).getByRole('button', { name: '고치기' }).click();
      const d = page.locator('dialog[open]');
      assert.equal(await d.locator('.adm-dialog__title').textContent(), '합격 실적 고치기', '고칠 수 있는 창은 "고치기"');
      assert.deepEqual(await d.locator('.adm-dialog__footer button').allTextContents(), ['저장', '숨기기', '취소', '지우기']);
      assert.equal(await d.locator('[data-field="student_name"]').inputValue(), '가짜셋');
      assert.equal(await d.locator('[data-field="center_ids"] input[value="songdo"]').isDisabled(), true);
      await d.locator('[data-field="center_ids"]').getByLabel('청라센터').check();
      await d.locator('[data-field="memo"]').fill('[가짜] 원장님 비고');
      await dialogShot(page, `edit-owner-${width}`, d.locator('[data-field="center_ids"]'));
      await checkScreen(page, `고치기(원장님) ${width}`, width);
      await d.getByRole('button', { name: '저장' }).click();
      await page.getByText(CONFIRM.replace('공개합니다', '저장합니다'), { exact: false }).waitFor();
      await d.getByRole('button', { name: '저장' }).click();
      await page.getByText('저장했습니다.').waitFor();
      const p = patches(log).pop();
      assert.deepEqual(p.body.center_ids, ['songdo', 'cheongna']);
      assert.equal(p.body.memo, '[가짜] 원장님 비고');
      assert.ok(p.search.includes('updated_at=eq.'), '고친 시각 조건이 없습니다');

      // 모두 공개(남은 숨긴 줄 1건: 청라 19)
      await page.locator('[data-results-publish-all]').click();
      await page.getByText(CONFIRM, { exact: false }).waitFor();
      await page.locator('[data-results-publish-all]').click();
      await page.getByText('1건을 공개했습니다.').waitFor();
      assert.ok(patches(log).pop().search.includes(`id=in.(${id(19)})`));

      // 지우기
      await card(page, 17).getByRole('button', { name: '고치기' }).click();
      await page.locator('dialog[open]').getByRole('button', { name: '지우기' }).click();
      await page.getByText('지웠습니다.').waitFor();
      assert.equal(t.result_entries.some((r) => r.id === id(17)), false);

      // 새 줄: 연도 없음은 영재교육원 · 경시대회만, 저장하고 공개
      await page.locator('[data-results-new]').click();
      const n = page.locator('dialog[open]');
      assert.deepEqual(await n.locator('.adm-dialog__footer button').allTextContents(), ['숨긴 채 저장', '저장하고 공개', '취소']);
      await n.locator('[data-field="center_id"]').selectOption('gimpo');
      await n.locator('[data-field="institution"]').fill('가짜 시험 영재학교');
      await n.locator('[data-field="student_name"]').fill('가짜공개');
      await n.locator('[data-field="year_mode"]').selectOption('none');
      await n.getByRole('button', { name: '저장하고 공개' }).click();
      await n.locator('[data-field-error]').getByText('연도 없음은 영재교육원 · 경시대회만 고를 수 있습니다.').waitFor();
      await n.locator('[data-field="year_mode"]').selectOption('exact');
      await n.locator('[data-field="school_year"]').fill('2027');
      await n.getByRole('button', { name: '저장하고 공개' }).click();
      await page.getByText('저장하고 공개했습니다.').waitFor();
      const b = posts(log).pop().body[0];
      assert.deepEqual([b.center_id, b.center_ids, b.is_visible, b.school_year], ['gimpo', ['gimpo'], true, 2027]);
    });
  }

  await scenario('합격 실적 관리(통합 관리자): 표가 없으면 준비 중입니다(운영 DB 적용 전) — 360 · 1440', async () => {
    for (const width of [360, 1440]) {
      const page = await newPage(width);
      const log = await open(page, OWNER, {});
      const box = page.locator('[data-results-preparing="missing"]');
      await box.waitFor();
      assert.equal(await box.locator('h2').textContent(), '준비 중입니다');
      assert.equal(await box.locator('.adm-help').textContent(), '합격 실적을 저장하는 자리가 서버에 아직 없습니다(준비 중). 준비가 끝나면 이 화면에서 학생별 실적을 넣을 수 있습니다.');
      assert.equal(await page.locator('[data-results-new]').count(), 0, '표가 없는데 넣기 버튼');
      assert.ok(!log.some((l) => l.method !== 'GET' && l.method !== 'HEAD' && l.table.startsWith('result')), '표가 없는데 쓰기 요청');
      await checkScreen(page, `표 없음 ${width}`, width);
      await shot(page, `missing-${width}`);
    }
  });

  await scenario('합격 실적 확인 흐름(원장님): 학년도 보기 설정 — 기본 끔 · 켜고 기간 고르면 방문자 버튼 미리보기 · 저장(upsert) · 범위마다 따로', async () => {
    const page = await newPage(360);
    const t = tables();
    const log = await open(page, OWNER, t);
    const form = page.locator('[data-settings-form="all"]');
    await form.waitFor();
    assert.equal(await form.getByLabel('끔(역대 누적만)').isChecked(), true);
    assert.deepEqual(await page.locator('[data-settings-preview] li').allTextContents(), ['역대 누적']);
    await form.getByLabel('켬').check();
    await form.locator('[data-field="current_year"]').selectOption('2027');
    await form.locator('[data-period="this_year"]').check();
    await form.locator('[data-period="range"]').check();
    await form.locator('[data-field="range_from"]').selectOption('2025');
    assert.deepEqual(await page.locator('[data-settings-preview] li').allTextContents(), ['역대 누적', '2027학년도', '2025~2027']);
    await page.locator('[data-results-settings]').scrollIntoViewIfNeeded();
    await checkScreen(page, '학년도 보기 설정 360', 360);
    await page.locator('[data-results-settings]').screenshot({ path: path.join(OUT, 'settings-360.png') });
    await form.getByRole('button', { name: '설정 저장' }).click();
    await page.getByText('설정을 저장했습니다.').waitFor();
    const up = log.filter((l) => l.method === 'POST' && l.table === 'result_settings').pop();
    assert.deepEqual(up.body, { scope: 'all', year_view: true, periods: ['this_year', 'range'], current_year: 2027, range_from: 2025 });
    assert.ok(up.search.includes('on_conflict=scope'), up.search);
    assert.equal(t.result_settings.length, 1);
    await page.locator('[data-results-settings] [data-field="scope"]').selectOption('songdo');
    await page.locator('[data-settings-form="songdo"]').waitFor();
    assert.equal(await page.locator('[data-settings-form="songdo"]').getByLabel('끔(역대 누적만)').isChecked(), true, '센터 설정은 따로(기본 끔)');
  });

  await scenario('동시에 고치기 실적: 숨긴 줄을 연 사이 다른 곳에서 고치면 덮어쓰지 않고 알림(updated_at 조건)', async () => {
    const page = await newPage(360);
    const t = tables();
    const log = await open(page, MANAGER, t);
    await card(page, 18).getByRole('button', { name: '고치기' }).click();
    const d = page.locator('dialog[open]');
    await d.locator('[data-field="institution"]').fill('[가짜] 내가 고친 학교');
    const row = t.result_entries.find((r) => r.id === id(18));
    Object.assign(row, { institution: '[가짜] 다른 사람이 고친 학교', updated_at: '2026-12-07T00:00:00Z' });
    await d.getByRole('button', { name: '저장' }).click();
    await d.getByText('다른 곳에서 먼저 바뀌었습니다. 덮어쓰지 않았습니다. 다시 열어 확인하세요.').waitFor();
    assert.equal(row.institution, '[가짜] 다른 사람이 고친 학교', '덮어썼습니다');
    assert.equal(await d.locator('[data-field="institution"]').inputValue(), '[가짜] 내가 고친 학교', '쓰던 값이 사라졌습니다');
    assert.ok(patches(log).pop().search.includes('updated_at=eq.'));
  });

  await scenario('저장 길 실적 [저장](원장님, 공개 중인 줄): 금지 문구 · 전화번호면 막힘(요청 없음) · 숨긴 줄 저장은 검사 없음', async () => {
    const page = await newPage(360);
    const t = tables();
    const log = await open(page, OWNER, t);
    await card(page, 2).getByRole('button', { name: '고치기' }).click();
    const d = page.locator('dialog[open]');
    for (const [label, text, why] of [
      ['금지 문구', `가짜 시험 ${BEST} 학교`, '비교·최상급 표현'],
      ['전화번호', `가짜 시험 학교 ${PHONE}`, '전화번호 모양입니다.'],
    ]) {
      await d.locator('[data-field="institution"]').fill(text);
      for (let i = 0; i < 2; i += 1) {
        await d.getByRole('button', { name: '저장' }).click();
        await d.locator('.adm-form__error').getByText(BLOCKED, { exact: false }).waitFor();
        assert.ok((await d.locator('.adm-form__error').textContent()).includes(why), `${label}: 걸린 이유가 없습니다`);
        assert.equal(patches(log).length, 0, `${label}: 공개 중인 줄이 검사 없이 저장되었습니다`);
      }
    }
    // 고치면 저장: 출신 학교 칸의 [가짜] 대괄호는 확인 문구("그대로 저장합니다") 뒤 한 번 더 누르면 저장
    await d.locator('[data-field="institution"]').fill('가짜 시험 학교');
    await d.getByRole('button', { name: '저장' }).click();
    await d.locator('.adm-form__error').getByText('같은 버튼을 한 번 더 누르면 그대로 저장합니다.', { exact: false }).waitFor();
    assert.equal(patches(log).length, 0, '대괄호 첫 누름에 저장되었습니다');
    await d.getByRole('button', { name: '저장' }).click();
    await page.getByText('저장했습니다.').waitFor();
    assert.equal(patches(log).length, 1);
    // 숨긴 줄은 방문자에게 보이지 않으므로 저장 때 검사하지 않는다(공개할 때 검사)
    await card(page, 18).getByRole('button', { name: '고치기' }).click();
    await page.locator('dialog[open] [data-field="origin_school"]').fill(`가짜 ${PHONE}`);
    await page.locator('dialog[open]').getByRole('button', { name: '저장', exact: true }).click();
    await page.getByText('저장했습니다.').last().waitFor();
    await page.waitForFunction(() => !document.querySelector('dialog[open]'));
    assert.equal(patches(log).length, 2, '숨긴 줄 저장이 막혔습니다');
    await card(page, 18).getByRole('button', { name: '공개' }).click();
    await page.getByText(BLOCKED, { exact: false }).waitFor();
    assert.equal(patches(log).length, 2, '목록 [공개]가 검사 없이 공개했습니다');
  });

  await scenario('저장 길 실적 [고쳐서 공개](원장님, 숨긴 줄): 금지 문구면 막힘 · 대괄호만이면 확인 후 한 번 더 누르면 공개', async () => {
    const page = await newPage(360);
    const t = tables();
    const log = await open(page, OWNER, t);
    await card(page, 18).getByRole('button', { name: '고치기' }).click();
    const d = page.locator('dialog[open]');
    await d.locator('[data-field="detail"]').fill(`가짜 ${BEST} 과정`);
    await d.getByRole('button', { name: '고쳐서 공개' }).click();
    await d.locator('.adm-form__error').getByText(BLOCKED, { exact: false }).waitFor();
    assert.equal(patches(log).length, 0);
    await d.locator('[data-field="detail"]').fill('가짜 시험 과정');
    await d.getByRole('button', { name: '고쳐서 공개' }).click();
    await d.locator('.adm-form__error').getByText(CONFIRM, { exact: false }).waitFor();
    assert.equal(patches(log).length, 0, '대괄호 첫 누름에 공개되었습니다');
    await d.getByRole('button', { name: '고쳐서 공개' }).click();
    await page.getByText('고쳐서 공개했습니다.').waitFor();
    const p = patches(log).pop().body;
    assert.deepEqual([p.is_visible, p.detail], [true, '가짜 시험 과정']);
    assert.equal(t.result_entries.find((r) => r.id === id(18)).is_visible, true);
  });
}
