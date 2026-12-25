/**
 * 관리자 점검 1219 고침(admin-fix-1) 가짜 응답 시험 — 실제 DB 에 닿지 않는다(도구 mock.mjs). admin-mock.e2e.mjs 가 이어서 부른다. 일부만: ONLY=점검1219.
 * 이름 · 학교는 모두 지어낸 [가짜].
 *
 * - X2 내신 우수자 글의 본문 표 명단: 실명 · 90점 미만 줄이 있으면 [확인 요청] 막힘(글 저장 없음)
 * - X2 첫 줄(머리 줄 자리)에 학생을 적은 표(PR #266 채점 막는 문제 1): 네 길 — 운영실 [확인 요청] · 총괄 글 화면 [공개] ·
 *   총괄 확인 대기 [공개] · 수정 요청 보내기 · 총괄 [반영] — 모두 막힘(쓰기 · 함수 부름 없음, 알림에 실명 없음)
 * - X1 내신 우수자 직접 쓰기 명단 칸: 이름은 넣는 순간 가린 꼴 · 90점 미만 줄은 그 줄에서 알림 · 엑셀 붙여넣기 · 본문은 명단 문법 · 보내는 값에 실명 없음
 * - C-3 글 만들기 제목 칸은 처음부터 (필수) · R-1 360 상태 줄이 화면 밖으로 넘치지 않음
 * - E-1 이 기기에 남은 글이 서버 글과 다르면 다른 칸(지금 서버 / 내 글)을 보이고 고르게
 * - C-4 한 장 화면의 수정 요청: 걸음 표시 · 고정 줄 [미리보기] [수정 요청 보내기] · [내리기]는 글 아래
 * - C-5 · C-6 글 만들기 화면 수정 요청: 보내기 전 마지막 걸음은 끝남 아님 · 보낸 뒤 "서버에는 저장 전" 없음
 * - C-1 이 기기에 남은 새 글: [서버에 두고 새 글 쓰기] → 서버에 임시저장 → 빈 글 만들기
 * - C-8 손가락 기기에서 가리기 창 키보드 안내 숨김(CSS 규칙 확인)
 * - X2 재채점(PR #266 막는 문제 1): 학교 이름으로 시작하는 줄 · 순번 · 성함 · 학급 머리 칸 표는 통과, 학생 줄 첫 낱말로 막으면 오류 줄 · 검사 목록에 줄 자리 + 고치는 법 두 가지
 * 캡처: reports/admin-mock/fix1-*.png · fix2-*.png
 */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { MANAGER, OWNER, ROOT, checkScreen, mock } from './mock.mjs';
import { tables as auditTables } from '../../../../scripts/admin-audit/screens.mjs';
import { EV, NP } from './event.e2e.mjs';

const OUT = path.join(ROOT, 'reports', 'admin-mock');
async function shot(page, name, prefix = 'fix1') {
  await page.evaluate(() => document.querySelector('[data-post-actions]')?.style.setProperty('position', 'static'));
  await page.screenshot({ path: path.join(OUT, `${prefix}-${name}.png`), fullPage: true });
  await page.evaluate(() => document.querySelector('[data-post-actions]')?.style.removeProperty('position'));
}
const writes = (log, table = 'posts') => log.filter((l) => l.table === table && l.method !== 'GET' && l.method !== 'HEAD');
const DRAFT = 'weiz.admin.draft';

/** 버튼을 누르고(대괄호 글자 확인이 나오면 한 번 더) 오류 또는 끝을 기다린다 */
async function pressUntil(page, button, done) {
  const error = page.locator('[data-post-error]:not([hidden])');
  await button.click();
  await Promise.race([done.waitFor(), error.waitFor()]);
  if (!(await done.count()) && /한 번 더 누르면/.test(await error.innerText())) {
    await button.click();
    await done.waitFor();
  }
}

/** 내신 우수자 새 글(센터 이야기 직접 쓰기) */
async function openHonor(page, base) {
  await page.goto(`${base}/admin/stories/#new`);
  await page.locator('[data-post-actions]').waitFor();
  await page.getByLabel(/제목(?! 얹지)/).fill('[가짜] 2학기 내신 우수자');
  await page.getByLabel('분류').selectOption('내신 우수자');
  await page.locator('[data-consent] input[type="checkbox"]').check();
}

/** 머리 칸 없이 학생 줄부터 쓴 표(본문 문법은 첫 줄을 머리 줄로 그린다) — 채점 고정 묶음 ④-가 */
const HEADLESS = '[가짜] 2학기 내신 우수자입니다.\n\n| 김민수 | [가짜]중 | 2 | 85 |\n| --- | --- | --- | --- |';
/** 내신 우수자 글 한 줄(동의 확인됨) */
const honorRow = (id, status, o = {}) => ({
  id, type: 'story', center_id: 'songdo', category: '내신 우수자', title: '[가짜] 2학기 내신 우수자', summary: '[가짜] 요약입니다.', body: HEADLESS,
  cover_url: null, images: [], attachments: [], pinned: false, consent_confirmed: true, template: null, template_data: null, event_id: null, status,
  published_at: status === 'published' ? '2026-12-01T00:00:00Z' : null, requested_at: status === 'pending' ? '2026-12-06T01:00:00Z' : null,
  requested_by: MANAGER.id, author_id: MANAGER.id, reviewed_at: status === 'published' ? '2026-12-01T00:00:00Z' : null, return_reason: null,
  created_at: '2026-11-30T00:00:00Z', updated_at: '2026-12-06T00:00:00Z', ...o,
});
const rpcCalls = (log, fn) => log.filter((l) => l.method === 'POST' && l.table === fn);
/** 막혔는지: 오류 줄에 막은 까닭 · 실명 없음 */
async function assertBlocked(page, sel, label) {
  const err = page.locator(`${sel}:not([hidden])`);
  await err.waitFor();
  const said = await err.innerText();
  assert.match(said, /가리지 않은 이름|90점 미만/, `${label}: 막은 까닭이 다릅니다 — ${said}`);
  assert.doesNotMatch(said, /김민수/, `${label}: 알림에 실명을 적었습니다`);
}

export async function adminFixScenarios({ scenario, newPage, ref, base }) {
  // ── 막는 문제 1: 첫 줄에 학생을 적은 표 — 네 길 모두
  for (const width of [360, 1280]) {
    await scenario(`점검1219 X2 첫 줄 학생 표 ${width}px 길1 운영실 [확인 요청] 막힘(막는 문제 1)`, async () => {
      const page = await newPage(width);
      const log = await mock(page, ref, { admin: MANAGER, tables: auditTables(), keepInserts: true });
      await openHonor(page, base);
      await page.locator('[data-field="body"]').fill(HEADLESS);
      for (let i = 0; i < 2; i += 1) {
        await page.locator('[data-post-actions] [data-action="request"]').click();
        await assertBlocked(page, '[data-post-error]', '확인 요청');
      }
      await page.waitForTimeout(300);
      assert.equal(writes(log).length, 0, '첫 줄에 실명 · 85점을 적은 글이 저장되었습니다');
      await shot(page, `x2-headless-request-${width}`);
    });
  }

  await scenario('점검1219 X2 첫 줄 학생 표 360px 길2 총괄 글 화면 [공개] 막힘(막는 문제 1)', async () => {
    const page = await newPage(360);
    const t = auditTables();
    t.posts.push(honorRow(61, 'pending'));
    const log = await mock(page, ref, { admin: OWNER, tables: t });
    await page.goto(`${base}/admin/stories/#edit-61`);
    const pub = page.locator('[data-post-actions] [data-action="publish"]');
    await pub.waitFor();
    for (let i = 0; i < 2; i += 1) {
      await pub.click();
      await assertBlocked(page, '[data-post-error]', '총괄 글 화면 공개');
    }
    await page.waitForTimeout(300);
    assert.equal(writes(log).length, 0, `총괄 [공개]가 지나갔습니다 ${JSON.stringify(writes(log))}`);
    assert.equal(t.posts.find((x) => x.id === 61).status, 'pending');
  });

  await scenario('점검1219 X2 첫 줄 학생 표 360px 길3 총괄 확인 대기 [공개] 막힘(막는 문제 1)', async () => {
    const page = await newPage(360);
    const t = auditTables();
    t.posts.push(honorRow(61, 'pending'));
    const log = await mock(page, ref, { admin: OWNER, tables: t });
    await page.goto(`${base}/admin/review/#post-61`);
    await page.locator('[data-review-check] [data-publish-check="blocked"]').waitFor();
    const pub = page.getByRole('button', { name: '공개', exact: true });
    for (let i = 0; i < 2; i += 1) {
      await pub.click();
      await assertBlocked(page, '[data-post-error]', '확인 대기 공개');
    }
    await page.waitForTimeout(300);
    assert.equal(writes(log).length, 0, `확인 대기 [공개]가 지나갔습니다 ${JSON.stringify(writes(log))}`);
    await shot(page, 'x2-headless-review-360');
  });

  await scenario('점검1219 X2 첫 줄 학생 표 360px 길4 센터 관리자 수정 요청 보내기 막힘(막는 문제 1)', async () => {
    const page = await newPage(360);
    const t = auditTables();
    t.posts.push(honorRow(62, 'published', { body: '[가짜] 2학기 내신 우수자입니다.' }));
    t.post_edit_requests = [];
    const log = await mock(page, ref, { admin: MANAGER, tables: t });
    await page.goto(`${base}/admin/stories/#edit-62`);
    await page.locator('[data-action="edit-request"]').waitFor();
    await page.locator('[data-field="body"]').fill(HEADLESS);
    for (let i = 0; i < 2; i += 1) {
      await page.locator('[data-action="edit-request"]').click();
      await assertBlocked(page, '[data-post-error]', '수정 요청 보내기');
    }
    await page.waitForTimeout(300);
    assert.equal(rpcCalls(log, 'post_edit_request_submit').length, 0, '실명이 든 수정 요청을 보냈습니다');
  });

  await scenario('점검1219 X2 첫 줄 학생 표 360px 길4 총괄 수정 요청 [반영] 막힘(막는 문제 1)', async () => {
    const page = await newPage(360);
    const t = auditTables();
    t.posts.push(honorRow(62, 'published', { body: '[가짜] 2학기 내신 우수자입니다.' }));
    t.post_edit_requests = [{
      post_id: 62, status: 'open', post_values: { body: HEADLESS }, event_values: null, base_updated_at: '2026-12-06T00:00:00Z', base_event_updated_at: null,
      requested_by: MANAGER.id, requested_at: '2026-12-06T03:00:00Z', return_reason: null, reviewed_at: null, updated_at: '2026-12-06T03:00:00Z',
    }];
    const log = await mock(page, ref, { admin: OWNER, tables: t });
    await page.goto(`${base}/admin/review/#edit-62`);
    await page.locator('[data-edit-check="hits"]').waitFor();
    for (let i = 0; i < 2; i += 1) {
      await page.locator('[data-action="edit-apply"]').click();
      await page.locator('[data-edit-error]:not([hidden])').waitFor();
      await page.waitForTimeout(200);
    }
    const said = await page.locator('[data-edit-error]').innerText();
    assert.match(said, /가리지 않은 이름|90점 미만/, said);
    assert.doesNotMatch(said, /김민수/);
    assert.equal(rpcCalls(log, 'post_edit_request_apply').length, 0, '실명이 든 수정 요청을 반영했습니다');
    assert.equal(t.posts.find((x) => x.id === 62).body, '[가짜] 2학기 내신 우수자입니다.');
    await shot(page, 'x2-headless-apply-360');
  });

  for (const width of [360, 1280]) {
    await scenario(`점검1219 X2 ${width}px: 내신 우수자 본문 표에 실명 · 85점 줄 → [확인 요청] 막힘 · 글 저장 없음`, async () => {
      const page = await newPage(width);
      const log = await mock(page, ref, { admin: MANAGER, tables: auditTables(), keepInserts: true });
      await openHonor(page, base);
      const table = '| 이름 | 학교 | 점수 |\n| --- | --- | --- |\n| 김민수 | [가짜]중 | 98 |\n| 이O진 | [가짜]중 | 85 |';
      await page.locator('[data-field="body"]').fill(`[가짜] 2학기 내신 우수자입니다.\n\n${table}`);
      await page.locator('[data-post-actions] [data-action="request"]').click();
      const err = page.locator('[data-post-error]:not([hidden])');
      await err.waitFor();
      const said = await err.innerText();
      assert.match(said, /가리지 않은 이름이 1개 있습니다\(본문 1번째 표 1째 줄\)/);
      assert.match(said, /90점 미만 줄이 1개 있습니다\(이O진 85점\)/);
      assert.doesNotMatch(said, /김민수/, '알림에 실명을 적었습니다');
      await page.waitForTimeout(300);
      assert.equal(writes(log).length, 0, '실명 · 90점 미만 명단이 든 글이 저장되었습니다');
      await checkScreen(page, `X2 ${width}`, width);
      await shot(page, `x2-blocked-${width}`);
    });
  }

  // ── 재채점 막는 문제 1: 정상 꼴은 지나가고, 학생 줄 첫 낱말로 막을 때는 고치는 법 두 가지가 화면에 보인다(옛 코드에서 떨어진다)
  await scenario('점검1219 X2 재채점 360px 길1: 학교 이름으로 시작하는 줄 · 순번 · 성함 · 학급 머리 칸 표 → [확인 요청] 지나감', async () => {
    const page = await newPage(360);
    const log = await mock(page, ref, { admin: MANAGER, tables: auditTables(), keepInserts: true });
    await openHonor(page, base);
    const body = [
      '2학기 내신 우수자입니다.',
      '',
      '가짜중학교 수학 95점',
      '신송여중 2학년 수학 98',
      '',
      '| 순번 | 이름 | 학교 | 점수 |',
      '| --- | --- | --- | --- |',
      '| 1 | 김O수 | 가짜중 | 95 |',
      '',
      '| 성함 | 학교 | 점수 |',
      '| --- | --- | --- |',
      '| 이O진 | 가짜중 | 96 |',
      '',
      '| 학급 | 이름 | 점수 |',
      '| --- | --- | --- |',
      '| 2반 | 박O연 | 97 |',
    ].join('\n');
    await page.locator('[data-field="body"]').fill(body);
    await pressUntil(page, page.locator('[data-post-actions] [data-action="request"]'), page.locator('[data-post-state="pending"]'));
    assert.equal(await page.locator('[data-check-kind="roster_name"], [data-check-kind="roster_score"]').count(), 0, '정상 꼴이 명단 줄로 걸렸습니다');
    assert.ok(writes(log).length > 0, '확인 요청이 저장되지 않았습니다');
    await checkScreen(page, 'X2 재채점 통과 360', 360);
    await shot(page, 'pass-360', 'fix2');
  });

  await scenario('점검1219 X2 재채점 360px 길1: 학생 줄 첫 낱말로 막으면 오류 줄 · 검사 목록에 줄 자리 + 고치는 법 두 가지(실명 없음)', async () => {
    const page = await newPage(360);
    const log = await mock(page, ref, { admin: MANAGER, tables: auditTables(), keepInserts: true });
    await openHonor(page, base);
    await page.locator('[data-field="body"]').fill('2학기 내신 우수자입니다.\n\n새봄반 수학 96점');
    for (let i = 0; i < 2; i += 1) {
      await page.locator('[data-post-actions] [data-action="request"]').click();
      const err = page.locator('[data-post-error]:not([hidden])');
      await err.waitFor();
      const said = await err.innerText();
      assert.match(said, /본문 3째 줄 첫 낱말/, `오류 줄에 줄 자리가 없습니다 — ${said}`);
      assert.match(said, /학생 이름이면 가린 꼴\(예: 김O현\)로/, `오류 줄에 가린 꼴 안내가 없습니다 — ${said}`);
      assert.match(said, /이름이 아니면 그 낱말을 줄 앞에서 옮기거나 문장으로/, `오류 줄에 옮기기 안내가 없습니다 — ${said}`);
      assert.doesNotMatch(said, /가리지 않은 이름|새봄반/, `이름이 아닐 수 있는 낱말을 "가리지 않은 이름"이라 했거나 낱말을 적었습니다 — ${said}`);
    }
    const item = page.locator('[data-check-report] [data-check-kind="roster_name"]');
    await item.waitFor();
    assert.match(await item.locator('.adm-progress__t').innerText(), /학생 줄 첫 낱말 1건 확인/);
    assert.match(await item.locator('[data-check-note="honor-first"]').innerText(), /학생 이름이면 가린 꼴.*이름이 아니면 그 낱말을 줄 앞에서 옮기거나 문장으로/);
    assert.equal(await item.locator('[data-check-note=""]').count(), 0, '첫 낱말만 걸렸는데 "O 로 바꾸라" 안내가 나옵니다');
    assert.equal((await item.locator('[data-check-hit]').innerText()).trim(), '본문 3째 줄 첫 낱말');
    assert.doesNotMatch(await item.innerText(), /가리지 않은 이름|새봄반/);
    await page.waitForTimeout(300);
    assert.equal(writes(log).length, 0, '막힌 글이 저장되었습니다');
    await checkScreen(page, 'X2 재채점 안내 360', 360);
    await shot(page, 'guide-360', 'fix2');
  });

  // 관리자 고침 4차 1 · 5차(독립 채점 271 막는 문제 1): 줄 앞 낱말(올해 · 우리) 뒤 실명 + 점수 줄은 main 처럼 첫 낱말로 [확인 요청]에서 막는다("올해 2학기 …"는 4차 코드에서 실패 — pending 으로 나감)
  for (const line of ['올해 김민수 95점', '올해 2학기 김민수 95점', '- 우리 김민수 95점']) {
    await scenario(`점검1219 X2 4차 360px 길1: "${line}" → [확인 요청] 막힘 · 글 저장 없음(실명 없음)`, async () => {
      const page = await newPage(360);
      const log = await mock(page, ref, { admin: MANAGER, tables: auditTables(), keepInserts: true });
      await openHonor(page, base);
      await page.locator('[data-field="body"]').fill(`2학기 내신 우수자입니다.\n\n${line}`);
      for (let i = 0; i < 2; i += 1) {
        await page.locator('[data-post-actions] [data-action="request"]').click();
        const err = page.locator('[data-post-error]:not([hidden])');
        await err.waitFor();
        const said = await err.innerText();
        assert.match(said, /본문 3째 줄 첫 낱말/, `오류 줄에 줄 자리가 없습니다 — ${said}`);
        assert.doesNotMatch(said, /김민수/);
      }
      await page.waitForTimeout(300);
      assert.equal(writes(log).length, 0, '막힌 글이 저장되었습니다');
      await checkScreen(page, 'X2 4차 360', 360);
    });
  }

  // 관리자 고침 3차 3(권고 3) · 4차 가: 내신 우수자 글 본문에서 검사에 걸린 이름 자리만 이 기기 보관본에 가린 꼴로 들어간다 — 학교 이름 속 같은 글자는 그대로,
  // 다시 열면 이어 쓰기 안내에 가린 곳 수 · 줄을 알린다(옛 코드에서 실패 — 송도중학교 → 송O중학교, 안내 없음)
  await scenario('점검1219 X3 360px: 내신 우수자 본문 실명 → 이 기기 보관본에는 걸린 이름 자리만 가린 꼴 · 자동 보관 줄 · 이어 쓰기 안내(칸 글자는 그대로)', async () => {
    const page = await newPage(360);
    const log = await mock(page, ref, { admin: MANAGER, tables: auditTables(), keepInserts: true });
    await openHonor(page, base);
    const body = '2학기 내신 우수자입니다.\n\n| 이름 | 학교 | 점수 |\n| --- | --- | --- |\n| 송도 | 송도중학교 | 98 |\n\n- 정하늘 가짜중 수학 98';
    await page.locator('[data-field="body"]').fill(body);
    await page.locator('[data-autosave]', { hasText: '이 기기에 자동 보관' }).waitFor({ timeout: 15_000 });
    const kept = await page.evaluate((prefix) => Object.keys(localStorage).filter((k) => k.startsWith(prefix)).map((k) => localStorage.getItem(k)).join('\n'), DRAFT);
    assert.ok(kept.length > 0, '보관본이 없습니다');
    assert.doesNotMatch(kept, /\| 송도 \||정하늘/, '이 기기 보관본에 실명이 남았습니다');
    assert.match(kept, /\| 송O \| 송도중학교 \| 98 \|/, '학교 칸의 같은 글자는 그대로 두고 이름 칸만 가립니다');
    assert.match(kept, /정O늘/);
    assert.match(await page.locator('[data-autosave]').innerText(), /이름 2곳은 이 기기에 가린 꼴로 보관\(본문 5째 · 7째 줄\)/);
    assert.equal(await page.locator('[data-field="body"]').inputValue(), body, '칸의 글자가 바뀌었습니다');
    assert.equal(writes(log).length, 0);
    await checkScreen(page, 'X3 360', 360);
    await shot(page, 'x3-keep-360', 'fix3');
    // 다시 열면: 이어 쓰기 안내에 가린 곳 수 · 줄
    await page.reload();
    const note = page.locator('[data-restore] [data-keep-masked]');
    await note.waitFor({ timeout: 15_000 });
    assert.match(await note.innerText(), /^이 기기에는 이름 2곳을 가려 남겼습니다\(본문 5째 · 7째 줄\)/);
    assert.doesNotMatch(await page.locator('[data-restore]').innerText(), /정하늘|송도 /);
    await checkScreen(page, 'X3 이어 쓰기 360', 360);
    await shot(page, 'x3-restore-360', 'fix4');
  });

  // 관리자 고침 3차 2(권고 4): 명단 한 줄을 낮게(360 은 이름 · 점수 · [빼기] 한 줄 + 학교 · 학년 · 과목 한 줄), [줄 더하기]는 학교 · 학년 · 과목을 위 줄 값으로
  // 폭 360 · 540 · 768 · 1024 · 1280(PR #294 채점 B1 — 768 에서 열네 글자 학교 이름이 잘렸는데 360 · 1280 만 돌아 놓쳤다)
  for (const width of [360, 540, 768, 1024, 1280]) {
    await scenario(`점검1219 X4 ${width}px: 명단 20명 붙여넣기 — 한 줄 높이 · 화면 길이를 재고, [줄 더하기]는 학교 · 학년 · 과목을 위 줄 값으로`, async () => {
      const page = await newPage(width);
      await mock(page, ref, { admin: MANAGER, tables: auditTables(), keepInserts: true });
      await openHonor(page, base);
      const panel = page.locator('[data-roster-panel]');
      await panel.waitFor();
      const before = await page.evaluate(() => document.documentElement.scrollHeight);
      const names = ['김도윤', '이서준', '박하준', '최지호', '정은우', '강시우', '조유준', '윤서윤', '장지우', '임하윤', '한지민', '오서연', '서민준', '신예준', '권주원', '황지안', '안수아', '송다은', '류채원', '홍지유'];
      const tsv = names.map((n, i) => `${n}\t가짜중학교\t중${(i % 3) + 1}\t수학\t${90 + (i % 10)}`).join('\n');
      await panel.locator('[data-roster-row="0"] [data-roster-field="name"]').evaluate((el, text) => {
        const dt = new DataTransfer();
        dt.setData('text/plain', text);
        el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
      }, tsv);
      assert.equal(await panel.locator('[data-roster-row]').count(), 20);
      const rowH = await panel.locator('[data-roster-row]').evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().height)));
      const listH = Math.round(await panel.locator('[data-roster-list]').evaluate((e) => e.getBoundingClientRect().height));
      const after = await page.evaluate(() => document.documentElement.scrollHeight);
      console.log(`  X4 ${width}px 한 줄 높이 ${Math.max(...rowH)}px · 명단 20줄 ${listH}px · 화면 길이 ${before}px → ${after}px`);
      await panel.locator('[data-roster-row="0"]').scrollIntoViewIfNeeded();
      await shot(page, `x4-roster20-${width}`, 'fix3');
      // 줄 묶음 폭에 따라 세 줄(360 — 이름 · 학년 · 점수 / 학교 / 과목 · [빼기]) · 두 줄(540 · 768 — 이름 · 학교 · [빼기] / 학년 · 과목 · 점수) · 한 줄(1024 · 1280, 줄 묶음 안 폭 664px).
      // 칸마다 가장 긴 값의 최소 폭 합이 약 619px 라 360(줄 폭 272px)에서 두 줄로는 모두 들어가지 않는다(점검 1221 (2), AdminLayout.astro 명단 주석)
      const gridW = Math.round(await panel.locator('.adm-roster__grid').first().evaluate((el) => el.getBoundingClientRect().width));
      console.log(`  X4 ${width}px 줄 묶음 안 폭 ${gridW}px`);
      const limit = { 360: 290, 540: 210, 768: 210, 1024: 130, 1280: 130 }[width];
      assert.ok(Math.max(...rowH) <= limit, `명단 한 줄이 ${Math.max(...rowH)}px 입니다(${limit}px 이하여야 함)`);
      // [줄 더하기]: 학교 · 학년 · 과목은 위 줄 값, 이름 · 점수는 빈 칸. 아직 이름 · 점수를 넣지 않은 줄은 까닭을 보이지 않는다
      await panel.locator('[data-roster-add]').click();
      const added = panel.locator('[data-roster-row="20"]');
      const v = async (k) => added.locator(`[data-roster-field="${k}"]`).inputValue();
      assert.deepEqual([await v('school'), await v('grade'), await v('subject'), await v('name'), await v('score')], ['가짜중학교', '중2', '수학', '', '']);
      assert.equal(await added.locator('[data-roster-error]').isHidden(), true, '아직 넣지 않은 줄에 까닭이 보입니다');
      assert.doesNotMatch(await panel.locator('[data-roster-status]').innerText(), /넣지 못한 줄/);
      // 학교 칸에 여섯 글자 학교 이름이 잘리지 않는다(고침 4차 권고 4 — 옛 360 학교 칸 100px 에서 실패)
      const school = added.locator('[data-roster-field="school"]');
      await school.fill('가짜고등학교');
      const fit = await school.evaluate((el) => ({ sw: el.scrollWidth, cw: el.clientWidth, w: Math.round(el.getBoundingClientRect().width) }));
      console.log(`  X4 ${width}px 학교 칸 ${fit.w}px(글자 ${fit.sw} · 칸 안 ${fit.cw})`);
      assert.ok(fit.sw <= fit.cw, `학교 칸에서 "가짜고등학교"가 잘립니다(${fit.sw} > ${fit.cw})`);
      // 과목 · 학년 칸도 잘리지 않는다(고침 5차 권고 3 — 4차 360 과목 칸 60px 에서 "공통수학1"이 잘림,
      // 점검 1220 나-4 — 옛 360 학년 칸 44px 에서 "예비중1"이 잘림, PR #284 채점 B1 — 점수 칸 48px 에서 "98.75" · "100.00"(여섯 글자, 칸 최대)이 잘림,
      // 가린 다섯 글자 이름 "제갈O명수"가 잘림)
      // 긴 학교 이름(8 · 10 · 12 · 14자 — 점검 1221 (2), PR #284 채점에서 여덟 글자 "가짜국제고등학교"가 360 에서 잘림)도 칸 안에 다 들어온다
      const longSchools = ['가짜국제고등학교', '가짜과학예술영재학교', '가짜바다과학예술영재학교', '가짜대학교사범대학부설중학교'];
      for (const [k, val] of [['subject', '공통수학1'], ['grade', '중2'], ['grade', '예비중1'], ['score', '100'], ['score', '98.75'], ['score', '100.00'], ['name', '김도윤'], ['name', '제갈O명수'], ...longSchools.map((s) => ['school', s]), ['school', '가짜고등학교']]) {
        const box = added.locator(`[data-roster-field="${k}"]`);
        await box.fill(val);
        assert.equal(await box.inputValue(), val, `${k} 칸 값이 바뀌었습니다`);
        const m = await box.evaluate((el) => ({ sw: el.scrollWidth, cw: el.clientWidth, w: Math.round(el.getBoundingClientRect().width) }));
        console.log(`  X4 ${width}px ${k} 칸 ${m.w}px(글자 ${m.sw} · 칸 안 ${m.cw})`);
        assert.ok(m.sw <= m.cw, `${k} 칸에서 "${val}"가 잘립니다(${m.sw} > ${m.cw})`);
      }
      // 캡처: 열네 글자 학교 이름 + 가린 다섯 글자 이름 · 예비중1 · 100.00 이 한 줄 묶음 안에 모두 보임
      await added.locator('[data-roster-field="name"]').fill('제갈O명수');
      await added.locator('[data-roster-field="grade"]').fill('예비중1');
      await added.locator('[data-roster-field="score"]').fill('100.00');
      await school.fill(longSchools.at(-1));
      await added.scrollIntoViewIfNeeded();
      await shot(page, `x4-long-school-${width}`, 'fix3');
      const dropW = Math.round(await added.locator('.adm-roster__drop').evaluate((el) => el.getBoundingClientRect().width));
      assert.ok(dropW >= (width < 768 ? 48 : 44), `[빼기] 폭 ${dropW}px`);
      // 칸 · [빼기] 누름 자리 44px 이상, 명단 줄이 묶음 밖으로 넘치지 않는다(점검 1220 나-4)
      const small = await added.evaluate((row) => [...row.querySelectorAll('input, button')].map((el) => ({ k: el.getAttribute('data-roster-field') || el.className, w: Math.round(el.getBoundingClientRect().width), h: Math.round(el.getBoundingClientRect().height) })).filter((b) => b.w < 44 || b.h < 44));
      assert.deepEqual(small, [], `누름 자리 44px 미만: ${JSON.stringify(small)}`);
      const over = await added.evaluate((row) => [...row.querySelectorAll('input, select, button')].filter((el) => el.getBoundingClientRect().right > row.getBoundingClientRect().right + 0.5).map((el) => el.getAttribute('data-roster-field') || el.className));
      assert.deepEqual(over, [], `명단 줄 밖으로 넘친 칸: ${over.join(', ')}`);
      await checkScreen(page, `X4 ${width}`, width);
    });
  }

  await scenario('점검1219 X1 360px: 명단 칸 — 이름 가린 꼴 · 85점 줄 알림 · 붙여넣기 · 본문 명단 문법 · 보내는 값에 실명 없음', async () => {
    const page = await newPage(360);
    const log = await mock(page, ref, { admin: MANAGER, tables: auditTables(), keepInserts: true });
    await openHonor(page, base);
    const panel = page.locator('[data-roster-panel]');
    await panel.waitFor();
    const f = (row, k) => panel.locator(`[data-roster-row="${row}"] [data-roster-field="${k}"]`);
    await f(0, 'name').fill('김민수');
    await f(0, 'name').press('Tab');
    assert.equal(await f(0, 'name').inputValue(), '김O수', '이름이 가린 꼴로 바뀌지 않았습니다');
    await f(0, 'school').fill('[가짜]중');
    await f(0, 'grade').fill('2');
    await f(0, 'subject').fill('수학');
    await f(0, 'score').fill('85');
    await panel.locator('[data-roster-row="0"] [data-roster-error]:not([hidden])').waitFor();
    assert.match(await panel.locator('[data-roster-row="0"] [data-roster-error]').innerText(), /90점 미만/);
    await f(0, 'score').fill('98');
    assert.equal(await panel.locator('[data-roster-row="0"] [data-roster-error]').isHidden(), true);
    // 엑셀 붙여넣기(탭으로 나뉜 줄)
    await panel.locator('[data-roster-add]').click();
    const tsv = '이도윤\t[가짜]중\t3\t수학\t95\n박서연\t[가짜]고\t1\t수학\t88';
    await f(1, 'name').evaluate((el, text) => {
      const dt = new DataTransfer();
      dt.setData('text/plain', text);
      el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
    }, tsv);
    assert.equal(await panel.locator('[data-roster-row]').count(), 3);
    assert.equal(await f(1, 'name').inputValue(), '이O윤');
    assert.equal(await f(2, 'name').inputValue(), '박O연');
    await panel.locator('[data-roster-row="2"] [data-roster-error]:not([hidden])').waitFor();
    const bodyText = await page.locator('[data-field="body"]').inputValue();
    assert.match(bodyText, /::: 명단[^\n]*: 수학/);
    assert.match(bodyText, /김O수/);
    assert.doesNotMatch(bodyText, /김민수|이도윤|박서연|박O연/, '실명 또는 90점 미만 줄이 본문에 들어갔습니다');
    await checkScreen(page, 'X1 360', 360);
    await shot(page, 'x1-roster-360');
    const button = page.locator('[data-post-actions] [data-action="request"]');
    await pressUntil(page, button, page.locator('[data-post-state="pending"]'));
    const sent = writes(log).map((l) => JSON.stringify(l.body)).join('\n');
    assert.ok(sent.length > 0, '확인 요청이 저장되지 않았습니다');
    assert.doesNotMatch(sent, /김민수|이도윤|박서연/, '보낸 값에 실명이 있습니다');
  });

  // R-1 단언(상태 줄 넘침)은 이 환경에서 재현되지 않아 고치기 전 코드에서도 통과한다(회귀를 잡지 못함 — 방지 CSS 확인용). 이 시나리오가 옛 코드에서 떨어지는 것은 C-3 단언 때문
  await scenario('점검1219 C-3 · R-1 360px: 글 만들기 제목 칸 (필수) · 상태 줄이 화면 밖으로 넘치지 않음(R-1 은 옛 코드에서도 통과 — 재현 안 됨)', async () => {
    const page = await newPage(360);
    await mock(page, ref, { admin: MANAGER, tables: auditTables() });
    await page.goto(`${base}/admin/write/?from=story`);
    await page.locator('[data-template="class_look"]').click();
    await page.locator('[data-write-step="info"]').waitFor();
    const label = page.locator('[data-write-step="info"] label', { hasText: '제목' }).first();
    assert.match(await label.innerText(), /필수/, '제목 칸이 (필수)가 아닙니다');
    // 글꼴이 조금 넓은 기기(점검 캡처 C07)도 흉내: 글자 사이를 2px 넓혀도 넘치지 않아야 한다
    const over = await page.locator('[data-status-line]').evaluate((line) => {
      for (const c of line.children) c.style.letterSpacing = '2px';
      const box = line.getBoundingClientRect();
      return [...line.children].filter((c) => c.getBoundingClientRect().right > Math.min(box.right, document.documentElement.clientWidth) + 0.5).map((c) => c.textContent);
    });
    assert.deepEqual(over, [], '상태 줄 글자가 오른쪽으로 넘칩니다');
    await page.locator('[data-status-line]').evaluate((line) => { for (const c of line.children) c.style.letterSpacing = ''; });
    await checkScreen(page, 'C-3 R-1 360', 360);
    await shot(page, 'c3-r1-360');
  });

  for (const width of [360, 1280]) {
    await scenario(`점검1219 E-1 ${width}px: 이 기기에 남은 글 · 서버 글이 다르면 다른 칸(지금 서버 / 내 글)을 보이고 고르기`, async () => {
      const page = await newPage(width);
      const t = auditTables();
      const row = t.posts.find((p) => p.id === 11);
      await mock(page, ref, { admin: MANAGER, tables: t });
      const draft = {
        v: 1, savedAt: Date.now() - 60_000, baseUpdatedAt: '2026-12-05T00:00:00Z',
        fields: { center_id: row.center_id, title: '[가짜] 이 기기에서 고친 제목', category: row.category ?? '', summary: '', body: row.body, pinned: false, consent: false },
        cover: null, images: [], files: [], fresh: [],
      };
      await page.addInitScript(([k, v]) => { if (!sessionStorage.getItem('fix1-seeded')) { localStorage.setItem(k, v); sessionStorage.setItem('fix1-seeded', '1'); } }, [`${DRAFT}:${MANAGER.id}:notice:11`, JSON.stringify(draft)]);
      await page.goto(`${base}/admin/notices/#edit-11`);
      const box = page.locator('[data-restore]');
      await box.waitFor();
      const diff = box.locator('[data-kept-diff]');
      await diff.waitFor();
      assert.match(await diff.innerText(), /서버 글과 다른 곳 1곳/);
      const titleRow = diff.locator('[data-diff="post.title"]');
      assert.equal(await titleRow.locator('.adm-diff__label').innerText(), '제목');
      assert.match(await titleRow.locator('[data-side="before"]').innerText(), /지금 서버[\s\S]*\[가짜\] notice 글 11/);
      assert.match(await titleRow.locator('[data-side="after"]').innerText(), /내 글\(이 기기\)[\s\S]*이 기기에서 고친 제목/);
      assert.equal(await box.locator('[data-restore-use]').innerText(), '내 글로 이어 쓰기');
      assert.equal(await box.locator('[data-restore-drop]').innerText(), '서버 글로 열기(내 글 버리기)');
      await checkScreen(page, `E-1 ${width}`, width);
      await shot(page, `e1-kept-diff-${width}`);
      await box.locator('[data-restore-use]').click();
      await page.waitForFunction(() => (document.querySelector('[data-field="title"]'))?.value === '[가짜] 이 기기에서 고친 제목');
    });
  }

  // 관리자 고침 3차 4(권고 8): 설명회 글의 E-1 비교에 일정 칸(장소 · 정원 …)도 든다(옛 코드에서 실패 — 일정 칸 줄 없음)
  for (const width of [360, 1280]) {
    await scenario(`점검1219 E-1 설명회 ${width}px: 글 만들기 화면 충돌 상자에 일정 칸(장소 · 정원)도 "지금 서버 / 내 글"로`, async () => {
      const page = await newPage(width);
      const t = auditTables();
      t.posts = [NP({ status: 'draft' })];
      t.events = [EV({ status: 'draft' })];
      await mock(page, ref, { admin: MANAGER, tables: t });
      const draft = {
        v: 1, savedAt: Date.now() - 60_000, baseUpdatedAt: '2026-12-01T00:00:00Z|2026-12-01T00:00:00Z', step: 'info', template: 'event_notice',
        fields: { center_id: 'songdo', title: t.posts[0].title, category: '', summary: '', body: t.posts[0].body, pinned: false, consent: false },
        templateData: {
          topics: ['가짜 시험 영재원 준비'],
          event: { kind: 'briefing', at: '2099-01-16T10:30', end: '12:00', apply: '2099-01-13', location: '가짜 시험 2층 작은 강의실', target: '중1~중2 학부모', target_grades: [], enrolled_only: false, capacity: '30' },
        },
        cover: null, images: [], files: [], fresh: [],
      };
      await page.addInitScript(([k, v]) => { if (!sessionStorage.getItem('fix3-seeded')) { localStorage.setItem(k, v); sessionStorage.setItem('fix3-seeded', '1'); } }, [`${DRAFT}:${MANAGER.id}:notice:801`, JSON.stringify(draft)]);
      await page.goto(`${base}/admin/write/?id=801`);
      const box = page.locator('[data-conflict]');
      await box.waitFor();
      const diff = box.locator('[data-kept-diff]');
      await diff.waitFor();
      const loc = diff.locator('[data-diff="event.location"]');
      assert.equal(await loc.count(), 1, `일정 장소 칸이 다른 곳 목록에 없습니다 — ${await diff.innerText()}`);
      assert.equal(await loc.locator('.adm-diff__label').innerText(), '장소');
      assert.match(await loc.locator('[data-side="before"]').innerText(), /지금 서버[\s\S]*가짜 시험 3층 강의실/);
      assert.match(await loc.locator('[data-side="after"]').innerText(), /내 글\(이 기기\)[\s\S]*가짜 시험 2층 작은 강의실/);
      const cap = diff.locator('[data-diff="event.capacity"]');
      assert.match(await cap.locator('[data-side="before"]').innerText(), /20명/);
      assert.match(await cap.locator('[data-side="after"]').innerText(), /30명/);
      assert.equal(await diff.locator('[data-diff="post.template_data"]').count(), 0, '주제 목록이 같은데 "표 · 목록 내용이 다릅니다"가 나옵니다');
      await checkScreen(page, `E-1 설명회 ${width}`, width);
      await shot(page, `e1-event-diff-${width}`, 'fix3');
    });
  }

  await scenario('점검1219 C-4 360px: 한 장 화면의 수정 요청 — 걸음 표시 · 고정 줄 [미리보기] [수정 요청 보내기] · [내리기]는 글 아래', async () => {
    const page = await newPage(360);
    const t = auditTables();
    t.post_edit_requests = [];
    await mock(page, ref, { admin: MANAGER, tables: t });
    await page.goto(`${base}/admin/notices/#edit-13`);
    await page.locator('[data-post-actions]').waitFor();
    assert.equal(await page.locator('[data-step-nav] li').allInnerTexts().then((a) => a.join(' · ')), '주요 정보 · 미리보기 · 수정 요청');
    const bar = await page.locator('[data-post-actions] button').allInnerTexts();
    assert.deepEqual(bar, ['미리보기', '수정 요청 보내기']);
    await page.locator('[data-unpublish-box] [data-action="unpublish"]').waitFor();
    await checkScreen(page, 'C-4 360', 360);
    await shot(page, 'c4-ask-360');
  });

  await scenario('점검1219 C-5 · C-6 360px: 설명회 수정 요청 — 보내기 전 마지막 걸음은 끝남 아님 · 보낸 뒤 "서버에는 저장 전" 없음', async () => {
    const t = auditTables();
    t.post_edit_requests = [];
    t.posts = [NP({ status: 'published', published_at: '2026-12-04T00:00:00Z' })];
    t.events = [EV({ status: 'published', is_visible: true, published_at: '2026-12-04T00:00:00Z' })];
    const page = await newPage(360);
    await mock(page, ref, { admin: MANAGER, tables: t });
    await page.goto(`${base}/admin/write/?id=801`);
    await page.locator('[data-write-step="info"]').waitFor();
    await page.locator('[data-field="ev_location"]').fill('가짜 시험 5층 강의실');
    await page.locator('[data-post-actions] [data-action="next"]').click();
    await page.locator('[data-write-step="preview"]').waitFor();
    await page.locator('[data-post-actions] [data-action="next"]').click();
    await page.locator('[data-write-check]:not([data-write-check="loading"])').waitFor();
    const last = page.locator('[data-step-nav] li').last();
    assert.notEqual(await last.getAttribute('data-done'), 'true', '보내기 전인데 수정 요청 걸음이 끝남입니다');
    assert.doesNotMatch(await last.innerText(), /끝남/);
    await page.locator('[data-action="edit-request"]').click();
    await page.getByText('수정 요청을 보냈습니다', { exact: false }).first().waitFor();
    await page.waitForTimeout(300);
    assert.doesNotMatch(await page.locator('[data-admin-body]').innerText(), /서버에는 저장 전/, '보낸 뒤에도 "서버에는 저장 전"이 남았습니다');
    await shot(page, 'c5-sent-360');
  });

  await scenario('점검1219 C-1 360px: 이 기기에 남은 새 글 → [서버에 두고 새 글 쓰기] → 서버에 임시저장 · 빈 글 만들기', async () => {
    const page = await newPage(360);
    const log = await mock(page, ref, { admin: MANAGER, tables: auditTables(), keepInserts: true });
    await page.goto(`${base}/admin/write/?from=notice`);
    await page.locator('[data-template="general_notice"]').click();
    await page.locator('[data-write-step="info"]').waitFor();
    await page.getByLabel(/제목(?! 얹지)/).fill('[가짜] 남겨 둘 공지');
    await page.locator('[data-write-step] [data-field="body"]').fill('[가짜] 본문입니다.');
    await page.locator('[data-autosave]', { hasText: '이 기기에 자동 보관' }).first().waitFor();
    await page.reload();
    const box = page.locator('[data-resume]');
    await box.waitFor();
    await box.locator('[data-resume-other-help]').waitFor();
    await checkScreen(page, 'C-1 360', 360);
    await shot(page, 'c1-resume-360');
    await Promise.all([page.waitForURL((u) => u.pathname === '/admin/write/' && !u.search.includes('id=')), box.locator('[data-resume-other]').click()]);
    const ins = writes(log).filter((l) => l.method === 'POST');
    assert.equal(ins.length, 1, '서버에 임시저장하지 않았습니다');
    assert.equal(ins[0].body.status, 'draft');
    assert.equal(ins[0].body.title, '[가짜] 남겨 둘 공지');
    await page.locator('[data-template]').first().waitFor();
    assert.equal(await page.locator('[data-resume]').count(), 0, '새 글 만들기에 남은 글이 또 열렸습니다');
  });

  await scenario('점검1219 C-8: 손가락 기기(hover:none · pointer:coarse)에서 가리기 창 키보드 안내 숨김 규칙', async () => {
    const css = await readFile(path.join(ROOT, 'src', 'lib', 'admin', 'editor', 'mask', 'mask.css'), 'utf8');
    assert.match(css, /@media \(hover: ?none\) and \(pointer: ?coarse\)\s*\{[^}]*\[data-mask-keys\][^}]*display: ?none/);
  });
}
