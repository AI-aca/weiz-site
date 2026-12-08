/**
 * 글 만들기 "만들기" 걸음(AI, 글 자동화 7단계 W4) 가짜 응답 시험 — 서버 함수 ai-write 를 부르지 않는다.
 * Playwright 가 /functions/v1/ai-write 요청을 가로채 계획서 Ai7Nq4Wd9Kx2Lm6 1-B 모양의 가짜 응답을 돌려준다(mock.mjs functions['ai-write']).
 * 실제 DB · AI API 에 닿지 않는다. 시험 글은 "[가짜]" 값, 가짜 AI 문장은 대괄호를 쓸 수 없어(원칙 1 ⑧) "가짜" 를 붙인다.
 *
 * - 만들기 걸음 → 성공 → [이 문장 쓰기] → 미리보기 → 확인 요청: 보낸 요청(사실 값 없음 · 가린 메모) · 저장 순서(임시저장 → post_sources → 확인 요청)
 * - 메모는 기기에 자동 보관하지 않음(보관본 · 다시 열기)
 * - 실패 화면: 꺼짐(off · 함수 없음 404) · 키(key) · 우리 한도(limit_ours) · 구글 한도(limit_google) · 느린 응답(timeout · HTTP 504) → 계획서 1-F 문구 + [직접 쓰기로 계속]
 * - 자동 검사에 걸림 1 · 2번째(고칠 점 적고 다시 만들기) → 3번째(남은 0번) 화면 → [직접 고쳐 쓰기]
 * - 성공 응답이라도 화면 검사(원칙 1)에 걸리면 걸림으로 보임
 * - 만드는 중: 버튼 잠김 · "문장을 만드는 중입니다(최대 2분)" · 두 번 눌러도 한 번만 부름
 * - 원장님에게만 더 보이는 줄(결제 · 기록 번호)
 * - 원장님 확인 화면의 "AI 가 쓴 문장"(지금 글과 같음 / 운영실이 고침)
 * 화면마다 axe · 가로 스크롤 · 44px · 16px(checkScreen), 360px 고정 줄(checkBar). 캡처 reports/write/ai-*.png (360 · 390)
 *
 * editor.e2e.mjs 가 같은 미리보기 서버 · 브라우저로 이어서 부른다. 혼자 돌리기: npm run build(가짜 주소 빌드) 후
 *   PUBLIC_SUPABASE_URL=http://127.0.0.1:54329 node src/lib/admin/__tests__/ai-write.e2e.mjs
 */
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MANAGER, OWNER, ROOT, checkScreen, mock } from './mock.mjs';
import { checkBar, fillClass, request, shot, stepNow, waitDrawn } from './write.e2e.mjs';

const OUT = path.join(ROOT, 'reports', 'write');
const WIDTHS = [360, 390];
const HEIGHT = 844;

/** 계획서 1-F 문구(화면 ../ai-write.ts FAIL_TEXT 와 같아야 함) */
const FAIL = {
  off: '지금은 AI 문장 만들기를 쓸 수 없습니다. 아래에서 직접 써 주세요.',
  key: '지금은 AI 문장 만들기를 쓸 수 없습니다. 아래에서 직접 써 주세요.',
  billing: '지금은 AI 문장 만들기를 쓸 수 없습니다. 아래에서 직접 써 주세요.',
  limit_ours: '오늘 만들기 횟수를 다 썼습니다. 내일 다시 하거나 직접 써 주세요.',
  limit_google: '요청이 몰려 잠시 쓸 수 없습니다. 잠시 뒤 다시 누르거나 직접 써 주세요.',
  timeout: '응답이 늦어 멈췄습니다. 다시 누르거나 직접 써 주세요.',
  auth: '로그인이 만료되었습니다. 다시 로그인해 주세요.',
};
const POST_LIMIT = '이 글의 만들기 횟수를 다 썼습니다. 아래 문장을 직접 고쳐 쓰거나 새로 써 주세요.';
const FINAL = '자동 검사를 3번 통과하지 못했습니다. 아래 문장을 직접 고쳐 쓰거나 새로 써 주세요.';

const MEMO = '[가짜] 여름 특강 반을 새로 엽니다. 문의 010-1234-5678';
const PASSED = (n, left) => ({
  ok: true,
  run_id: 100 + n,
  title: '가짜 학급 개설 안내',
  summary: '가짜 새 반을 안내합니다.',
  body: '가짜 안내 문장입니다. 반 정보는 아래 표에서 확인해 주세요.\n\n가짜 이어지는 문단입니다.',
  checks: { passed: true, hits: [] },
  tries_left: left,
  masked: 0,
  mode: 'fake',
});
const REJECTED = (n, left) => ({
  ok: false,
  reason: 'rejected',
  run_id: 200 + n,
  draft: { title: '가짜 여름 특강 안내', summary: '가짜 요약입니다.', body: '가짜 안내입니다. 토요일 오전에 시작합니다.' },
  hits: [{ rule: 'day_time', field: 'body', sentence: '가짜 안내입니다. 토요일 오전에 시작합니다.', match: '토요일', why: '원칙 1: AI 문장에는 요일 · 때를 쓰지 않습니다.' }],
  tries_left: left,
  masked: 0,
  mode: 'fake',
});

/** 운영실 새 학급개설안내 → 반 한 줄 → 만들기 걸음 */
async function toMake(page, base) {
  await page.goto(`${base}/admin/write/?from=notice`);
  await page.locator('[data-template="class_open"]').click();
  await page.getByRole('button', { name: '다음: 주요 정보 넣기' }).click();
  await page.locator('[data-write-step="info"]').waitFor();
  await fillClass(page, 1, { name: '[가짜] 반 A', subject: '수학', grade: '초5', days: ['월', '수'], start: '16:00', end: '17:30', date: '2027-06-07' });
  await page.getByRole('button', { name: '다음', exact: true }).click();
  await page.locator('[data-write-step="make"]').waitFor();
  assert.equal(await stepNow(page), 'make');
}

/** 원장님 새 학급개설안내(통합) → 만들기 걸음 */
async function ownerToMake(page, base) {
  await page.goto(`${base}/admin/write/?from=notice`);
  await page.locator('[data-template="class_open"]').click();
  await page.getByRole('button', { name: '다음: 주요 정보 넣기' }).click();
  await fillClass(page, 1, { name: '[가짜] 반 A', subject: '과학', grade: '중1', days: ['토'], start: '10:00', end: '', date: '' });
  await page.getByRole('button', { name: '다음', exact: true }).click();
  await page.locator('[data-write-step="make"]').waitFor();
}

const makeBtn = (page) => page.locator('[data-ai-make]');
const aiCalls = (log) => log.filter((l) => l.method === 'FN' && l.table === 'ai-write');

export async function aiWriteScenarios({ scenario, newPage, ref, base }) {
  await mkdir(OUT, { recursive: true });

  for (const width of WIDTHS) {
    await scenario(`AI 만들기 ${width}px: 메모 → 성공 → [이 문장 쓰기] → 미리보기 → 확인 요청(사실 값 안 보냄 · 가린 메모 · 임시저장 → 원본 기록 → 요청)`, async () => {
      const page = await newPage(width, { height: HEIGHT });
      const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [], post_sources: [] }, keepInserts: true, functions: { 'ai-write': () => PASSED(1, 2) } });
      await toMake(page, base);
      assert.deepEqual(await page.locator('[data-step-nav] li').evaluateAll((els) => els.map((e) => e.dataset.step)), ['pick', 'info', 'make', 'preview', 'request']);
          assert.equal(await page.locator('[data-step-nav] [data-step="make"]').evaluate((e) => e.firstChild.textContent), '만들기');
      await page.getByLabel('더 전할 말(선택)').fill(MEMO);
      await page.locator('[data-ai-masked]', { hasText: '1곳' }).waitFor();
      assert.equal(await page.locator('[data-ai-tries]').getAttribute('data-ai-tries'), '3');
      await checkScreen(page, `만들기 ${width}`, width);
      await checkBar(page, `만들기 ${width}`, width, HEIGHT);
      await shot(page, `ai-make-${width}.png`);
      // 메모는 이 기기 보관본에 들어가지 않는다(자동 보관 0.6초 뒤에도)
      await page.waitForTimeout(900);
      const stored = await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('weiz.admin.draft')).map((k) => localStorage.getItem(k)).join('\n'));
      assert.ok(!stored.includes('여름 특강'), '메모가 기기 보관본에 들어감');

      await makeBtn(page).click();
      await page.locator('[data-ai-result="passed"]').waitFor();
      const sent = aiCalls(log)[0].body;
      assert.equal(sent.template, 'class_open');
      assert.equal(sent.center_id, 'songdo');
      assert.equal(sent.post_id, null);
      assert.deepEqual(sent.data, { classes: [{ subject: '수학', desc: '' }] }, '과목 · 한 줄 설명만 보내야 함');
      for (const fact of ['반 A', '초5', '16:00', '17:30', '2027-06-07']) assert.ok(!JSON.stringify(sent).includes(fact), `사실 값 ${fact} 를 보냄`);
      assert.ok(!sent.memo.includes('010-1234-5678') && sent.memo.includes('[전화번호]'), '메모를 가리지 않고 보냄');
      assert.equal('again_reason' in sent, false);
      assert.equal(await page.locator('[data-ai-tries]').getAttribute('data-ai-tries'), '2');
      assert.equal(await page.locator('[data-ai-draft] dd').first().textContent(), '가짜 학급 개설 안내');
      assert.equal(await page.evaluate(() => document.activeElement?.hasAttribute('data-ai-result-title')), true, '결과 제목으로 초점');
      await checkScreen(page, `만들기 성공 ${width}`, width);
      await checkBar(page, `만들기 성공 ${width}`, width, HEIGHT);
      await shot(page, `ai-passed-${width}.png`);

      await page.getByRole('button', { name: '이 문장 쓰기' }).click();
      await page.locator('[data-write-step="preview"]').waitFor();
      await waitDrawn(page, 0);
      const frame = page.frameLocator('[data-preview-frame]');
      assert.equal(await frame.locator('h1').textContent(), '가짜 학급 개설 안내');
      assert.ok(await frame.locator('.post-table--classes').count(), '반 표가 없습니다');
      assert.equal(await page.locator('[data-write-step="preview"] [data-field="body"]').inputValue(), PASSED(1, 2).body);
      await page.getByRole('button', { name: '다음', exact: true }).click();
      await request(page);
      // 저장 순서: 새 글 임시저장(POST) → post_sources(POST upsert) → 확인 요청(PATCH pending)
      const order = log.filter((l) => (l.table === 'posts' || l.table === 'post_sources') && l.method !== 'GET' && l.method !== 'HEAD').map((l) => `${l.method} ${l.table}${l.body?.status ? ` ${l.body.status}` : ''}`);
      assert.deepEqual(order, ['POST posts draft', 'POST post_sources', 'PATCH posts pending']);
      const src = log.find((l) => l.table === 'post_sources' && l.method === 'POST').body;
      assert.equal(src.post_id, 501);
      assert.deepEqual(src.input, { template: 'class_open', data: { classes: [{ subject: '수학', desc: '' }] } });
      assert.ok(src.memo.includes('[전화번호]') && !src.memo.includes('010-1234-5678'), '원본 기록의 메모를 가리지 않음');
      assert.deepEqual(src.ai_output, { run_id: 101, run_ids: [101], title: '가짜 학급 개설 안내', summary: '가짜 새 반을 안내합니다.', body: PASSED(1, 2).body, passed: true });
      const patch = log.filter((l) => l.method === 'PATCH' && l.table === 'posts').at(-1).body;
      assert.equal(patch.title, '가짜 학급 개설 안내');
      await page.locator('[data-write-done="pending"]').waitFor();
    });
  }

  await scenario('AI 만들기 360px: 메모는 다시 열면 비어 있다(기기 보관 안 함) · 만드는 중 버튼 잠김 · 두 번 눌러도 한 번', async () => {
    const page = await newPage(360, { height: HEIGHT });
    let release;
    const gate = new Promise((r) => (release = r));
    const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [] }, functions: { 'ai-write': async () => (await gate, PASSED(1, 2)) } });
    await toMake(page, base);
    await page.getByLabel('더 전할 말(선택)').fill(MEMO);
    await makeBtn(page).click();
    await page.locator('[data-ai-busy]:not([hidden])', { hasText: '문장을 만드는 중입니다(최대 2분)' }).waitFor();
    assert.equal(await makeBtn(page).isDisabled(), true, '만드는 중 버튼이 잠기지 않음');
    assert.equal(await page.locator('[data-post-actions] [data-action="next"]').isDisabled(), true);
    await makeBtn(page).click({ force: true }).catch(() => {});
    await shot(page, 'ai-busy-360.png');
    release();
    await page.locator('[data-ai-result="passed"]').waitFor();
    assert.equal(aiCalls(log).length, 1, '두 번 불렀습니다');
    // 다시 열기: 걸음 · 반 목록은 이어지지만 메모는 비어 있다
    await page.waitForTimeout(800);
    await page.reload();
    await page.locator('[data-write-step="make"]').waitFor();
    assert.equal(await page.getByLabel('더 전할 말(선택)').inputValue(), '', '메모가 남음');
    assert.equal(await page.locator('[data-ai-result]').count(), 0);
  });

  const FAILS = [
    // 서버(PR #83) 실패 모양: { ok: false, reason, code, message, run_id, tries_left, masked } — HTTP 200, 로그인 실패만 401
    { name: 'off', reply: { ok: false, reason: 'off', code: 'mode_off', message: '[가짜] 서버 문구', run_id: null, tries_left: null, masked: 0 }, retry: false },
    { name: 'off-closed', reason: 'off', reply: { ok: false, reason: 'off', code: 'template_closed', message: '[가짜] 서버 문구', run_id: null, tries_left: null, masked: 0 }, retry: false },
    { name: 'auth', reply: { http: 401, body: { ok: false, reason: 'auth', code: 'auth', message: '[가짜] 서버 문구', run_id: null, tries_left: null, masked: 0 } }, retry: false },
    { name: 'limit-post', reason: 'limit_ours', text: POST_LIMIT, reply: { ok: false, reason: 'limit_ours', code: 'ai_limit_post', message: '[가짜] 서버 문구', run_id: null, tries_left: 0, masked: 0 }, retry: false },
    { name: 'off-404', reason: 'off', reply: null, retry: false },
    { name: 'key', reply: { http: 502, body: { ok: false, reason: 'key', message: '[가짜] 401 authentication', run_id: 31 } }, retry: false },
    { name: 'limit_ours', reply: { http: 429, body: { ok: false, reason: 'limit_ours', message: '[가짜] 오늘 사람별 상한', run_id: null } }, retry: false },
    { name: 'limit_google', reply: { ok: false, reason: 'limit_google', message: '[가짜] 429 rate_limit_exceeded', run_id: 32 }, retry: true },
    { name: 'timeout', reply: { ok: false, reason: 'timeout', message: '[가짜] 110초', run_id: 33 }, retry: true },
    { name: 'timeout-504', reason: 'timeout', reply: { http: 504, body: null }, retry: true },
  ];
  for (const width of WIDTHS) {
    for (const f of FAILS) {
      const reason = f.reason ?? f.name;
      await scenario(`AI 만들기 ${width}px 실패 ${f.name}: 1-F 문구 · ${f.retry ? '다시 누를 수 있음' : '다시 누르기 없음'} · [직접 쓰기로 계속] → 2걸음 본문`, async () => {
        const page = await newPage(width, { height: HEIGHT });
        const functions = f.reply === null ? {} : { 'ai-write': () => f.reply };
        await mock(page, ref, { admin: MANAGER, tables: { posts: [] }, functions });
        await toMake(page, base);
        await makeBtn(page).click();
        const box = page.locator(`[data-ai-result="failed-${reason}"]`);
        await box.waitFor();
        assert.equal(await page.locator('[data-ai-fail]').textContent(), f.text ?? FAIL[reason]);
        assert.ok(!(await page.locator('[data-ai-result]').textContent()).includes('서버 문구'), '서버 message 를 운영실 화면에 씀');
        assert.equal(await page.locator('[data-ai-owner]').count(), 0, '운영실에게 원장님 줄이 보임');
        assert.equal(await makeBtn(page).count(), f.retry ? 1 : 0, '다시 누르기 버튼');
        const real = !f.name.includes('-');
        if (real) {
          await checkScreen(page, `실패 ${f.name} ${width}`, width);
          await checkBar(page, `실패 ${f.name} ${width}`, width, HEIGHT);
          await shot(page, `ai-fail-${f.name}-${width}.png`);
        }
        await page.getByRole('button', { name: '직접 쓰기로 계속' }).click();
        await page.locator('[data-write-step="info"]').waitFor();
        assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('data-field')), 'body', '본문 칸에 초점');
        // 직접 쓴 글로 끝까지 갈 수 있다(만들기 걸음은 [다음]으로 지나감)
        await page.getByLabel('제목').fill('[가짜] 직접 쓴 학급 안내');
        await page.locator('[data-write-step] [data-field="body"]').fill('[가짜] 직접 쓴 안내 문장입니다.');
        await page.getByRole('button', { name: '다음', exact: true }).click();
        await page.locator('[data-write-step="make"]').waitFor();
        await page.getByRole('button', { name: '다음', exact: true }).click();
        await page.locator('[data-write-step="preview"]').waitFor();
      });
    }
  }

  for (const width of WIDTHS) {
    await scenario(`AI 만들기 ${width}px: 자동 검사에 걸림 1 · 2번째(고칠 점) → 3번째 화면 → [직접 고쳐 쓰기]`, async () => {
      const page = await newPage(width, { height: HEIGHT });
      let n = 0;
      const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [] }, functions: { 'ai-write': () => REJECTED(++n, 3 - n) } });
      await toMake(page, base);
      await makeBtn(page).click();
      await page.locator('[data-ai-result="rejected"]').waitFor();
      assert.equal(await page.locator('[data-ai-hits]').getAttribute('data-ai-hits'), '1');
      assert.match(await page.locator('[data-ai-hit]').first().textContent(), /본문 · 요일 · 때: "토요일"/);
      assert.equal(await page.locator('[data-ai-final]').count(), 0);
      assert.equal(await makeBtn(page).textContent(), '고칠 점 적고 다시 만들기(남은 2번)');
      await checkScreen(page, `걸림 1번째 ${width}`, width);
      await checkBar(page, `걸림 1번째 ${width}`, width, HEIGHT);
      await shot(page, `ai-rejected-1-${width}.png`);
      await page.getByLabel('고칠 점(선택)').fill('[가짜] 요일을 빼 주세요');
      await makeBtn(page).click();
      await page.locator('[data-ai-tries="1"]').waitFor();
      assert.equal(aiCalls(log)[1].body.again_reason, '[가짜] 요일을 빼 주세요');
      assert.equal(await makeBtn(page).textContent(), '고칠 점 적고 다시 만들기(남은 1번)');
      await makeBtn(page).click();
      await page.locator('[data-ai-final]').waitFor();
      assert.equal(await page.locator('[data-ai-final]').textContent(), FINAL);
      assert.equal(await makeBtn(page).count(), 0, '3번째 뒤에도 다시 만들기');
      assert.equal(aiCalls(log).length, 3);
      assert.equal('again_reason' in aiCalls(log)[2].body, false, '빈 고칠 점을 보냄');
      await checkScreen(page, `3번째 ${width}`, width);
      await checkBar(page, `3번째 ${width}`, width, HEIGHT);
      await shot(page, `ai-final-${width}.png`);
      await page.getByRole('button', { name: '직접 고쳐 쓰기' }).click();
      await page.locator('[data-write-step="preview"]').waitFor();
      assert.equal(await page.locator('[data-write-step="preview"] [data-field="title"]').inputValue(), '가짜 여름 특강 안내');
      assert.equal(await page.locator('[data-write-step="preview"] [data-field="body"]').inputValue(), '가짜 안내입니다. 토요일 오전에 시작합니다.');
    });
  }

  await scenario('AI 만들기 360px: 성공 응답이라도 화면 검사(원칙 1 숫자)에 걸리면 걸림으로 보인다', async () => {
    const page = await newPage(360, { height: HEIGHT });
    await mock(page, ref, { admin: MANAGER, tables: { posts: [] }, functions: { 'ai-write': () => ({ ...PASSED(1, 2), body: '가짜 안내입니다. 개강은 3월입니다.' }) } });
    await toMake(page, base);
    await makeBtn(page).click();
    await page.locator('[data-ai-result="rejected"]').waitFor();
    assert.equal(await page.getByRole('button', { name: '이 문장 쓰기' }).count(), 0);
    assert.ok((await page.locator('[data-ai-hit]').evaluateAll((els) => els.map((e) => e.dataset.aiHit))).includes('digit'));
  });

  for (const width of WIDTHS) {
    await scenario(`AI 만들기 ${width}px 원장님: 실패(결제)에 원장님에게만 보이는 줄(확인할 곳 · 서버 설명 · 기록 번호)`, async () => {
      const page = await newPage(width, { height: HEIGHT });
      await mock(page, ref, {
        admin: OWNER,
        tables: { posts: [] },
        functions: { 'ai-write': () => ({ ok: false, reason: 'billing', code: 'http_402', message: '[가짜] 402 payment_required', run_id: 41, tries_left: null, masked: 0 }) },
      });
      await ownerToMake(page, base);
      await makeBtn(page).click();
      await page.locator('[data-ai-result="failed-billing"]').waitFor();
      const owner = await page.locator('[data-ai-owner]').textContent();
      assert.match(owner, /구글 결제\(Prepay 잔액 · 결제 연결\)를 확인하세요\./);
      assert.match(owner, /서버 설명: \[가짜\] 402 payment_required/);
      assert.match(owner, /기록 번호 41/);
      assert.match(owner, /코드: http_402/);
      await checkScreen(page, `원장님 결제 ${width}`, width);
      await shot(page, `ai-owner-billing-${width}.png`);
    });
  }

  await scenario('AI 만들기 360px 원장님: 3번째 걸림 화면에 기록 번호 3개', async () => {
    const page = await newPage(360, { height: HEIGHT });
    let n = 0;
    await mock(page, ref, { admin: OWNER, tables: { posts: [] }, functions: { 'ai-write': () => REJECTED(++n, 3 - n) } });
    await ownerToMake(page, base);
    for (let i = 0; i < 3; i += 1) {
      await makeBtn(page).click();
      await page.locator(`[data-ai-tries="${2 - i}"]`).waitFor();
    }
    await page.locator('[data-ai-final]').waitFor();
    assert.match(await page.locator('[data-ai-owner]').textContent(), /기록 번호 201 · 202 · 203/);
  });

  // 원장님 확인 화면: post_sources.ai_output → "AI 가 쓴 문장"(지금 글과 같음 / 운영실이 고침)
  for (const width of WIDTHS) {
    await scenario(`확인 대기 ${width}px: AI 가 쓴 문장 표시 · 칸마다 같음 / 운영실이 고침 · AI 에 보낸 자료 · 메모`, async () => {
      const page = await newPage(width, { height: HEIGHT });
      const post = {
        id: 41, type: 'notice', center_id: 'songdo', category: null, title: '가짜 학급 개설 안내', summary: '[가짜] 운영실이 고친 요약', body: '가짜 안내 문장입니다.', images: [], attachments: [],
        cover_url: null, pinned: false, consent_confirmed: false, status: 'pending', published_at: null, updated_at: '2026-12-08T01:00:00Z', created_at: '2026-12-08T00:00:00Z',
        requested_at: '2026-12-08T01:00:00Z', template: 'class_open',
        template_data: { classes: [{ name: '[가짜] 반 A', subject: '수학', grade: '초5', days: ['월'], start_time: '16:00', end_time: '', start_date: '2027-06-07', desc: '' }] },
      };
      const sources = [{
        post_id: 41,
        input: { template: 'class_open', data: { classes: [{ subject: '수학', desc: '[가짜] 사고력' }] } },
        memo: '[가짜] 여름 특강 안내 [전화번호]',
        ai_output: { run_id: 102, run_ids: [101, 102], title: '가짜 학급 개설 안내', summary: '가짜 새 반을 안내합니다.', body: '가짜 안내 문장입니다.', passed: true },
      }];
      await mock(page, ref, { admin: OWNER, tables: { posts: [post], post_sources: sources } });
      await page.goto(`${base}/admin/review/#post-41`);
      const ai = page.locator('[data-review-ai="passed"]');
      await ai.waitFor();
      assert.deepEqual(await ai.locator('[data-ai-same]').evaluateAll((els) => els.map((e) => e.dataset.aiSame)), ['same', 'changed', 'same']);
      assert.equal(await ai.locator('[data-ai-said="요약"]').textContent(), '가짜 새 반을 안내합니다.');
      assert.equal(await ai.locator('[data-ai-now="요약"]').textContent(), '[가짜] 운영실이 고친 요약');
      assert.match(await ai.locator('[data-ai-runs]').textContent(), /기록 번호 101 · 102/);
      const src = await page.locator('[data-review-source]').textContent();
      assert.match(src, /AI 에 보낸 반 자료/);
      assert.match(src, /수학 · \[가짜\] 사고력/);
      assert.match(src, /\[가짜\] 여름 특강 안내 \[전화번호\]/);
      await checkScreen(page, `확인 대기 AI 문장 ${width}`, width);
      await ai.scrollIntoViewIfNeeded();
      await page.screenshot({ path: path.join(OUT, `ai-review-${width}.png`), fullPage: true });
    });
  }
}

// 혼자 돌릴 때(editor.e2e.mjs 밖)
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { chromium } = await import('playwright');
  const { startPreview, supabaseRef } = await import('./mock.mjs');
  const PORT = Number(process.env.AI_MOCK_PORT ?? 4407);
  const BASE = `http://127.0.0.1:${PORT}`;
  const ref = await supabaseRef();
  const server = await startPreview(PORT);
  const browser = await chromium.launch();
  const results = [];
  const scenario = async (name, fn) => {
    try {
      await fn();
      results.push({ name, ok: true });
      console.log(`✓ ${name}`);
    } catch (err) {
      results.push({ name, ok: false });
      console.error(`✗ ${name}\n  ${err.stack ?? err}`);
    }
  };
  const newPage = async (width, { height = 844 } = {}) => {
    const mobile = width < 1024;
    const context = await browser.newContext({ viewport: { width, height }, isMobile: mobile, hasTouch: mobile, locale: 'ko-KR' });
    const page = await context.newPage();
    page.on('pageerror', (e) => console.error(`  [pageerror] ${e.message}`));
    page.on('dialog', (d) => d.accept());
    return page;
  };
  try {
    await aiWriteScenarios({ scenario, newPage, ref, base: BASE });
  } finally {
    await browser.close();
    server.kill();
  }
  const failed = results.filter((r) => !r.ok);
  console.log(`\nAI 만들기 가짜 응답 시험: ${results.length - failed.length}/${results.length} 통과`);
  if (failed.length) process.exit(1);
}
