/**
 * AI 꺼짐(ai_limits.enabled = false) 미리 알리기 · 자료로 만들기 들어온 목록 가짜 응답 시험(관리자 점검 1218 F1 · N2).
 * 실제 DB · AI 에 닿지 않는다(도구는 mock.mjs). ai_limits 줄은 tables.ai_limits 로 준다(줄이 없으면 못 읽음과 같다 — 지금 화면 그대로).
 *
 * - 꺼짐: 글 만들기(개강반 · 수업 살펴보기 · 입시정보) 주요 정보 맨 위 안내, 만들기 걸음에 메모 · 남은 횟수 · AI 단추 없이 [직접 쓰기] →
 *   주요 정보 본문 칸, [다음]은 미리보기. 틀 고르기의 [자료로 만들기]는 "이 기기에서 읽어" 안내와 함께 남음 · 원장님 AI 대표 이미지 단추 없음. 서버 함수(ai-write) 0번.
 * - 꺼짐: 자료로 만들기는 읽기 단추 없이 안내 + 파일 · 메모(이 기기에서만 읽음) + [직접 쓰기](들어온 목록의 글 만들기 — 읽은 글자를 가져감, 끝까지 걷기는 ai-off-walk.e2e.mjs). 입시정보 목록은 [AI 로 쓰기]를 숨기고 [직접 쓰기]를 진하게.
 * - 늦은 꺼짐(PR #251 채점 권고 #2 · #3): 메모 · 되묻기 답이 있으면 그 칸만 남기고 처음부터 꺼짐과 같은 모양(AI 설명 · 종류 · 파일 · 사진 · 읽기 · 되묻기 단추 없음).
 *   스위치 읽기가 4초를 넘겨 놓친 꺼짐(11초 늦음)은 서버 ai_off 응답으로 같은 화면에 잇는다.
 * - 켜짐 · 못 읽음(500) · 줄 없음: 지금 화면 그대로(만들기 걸음에 AI 단추 · 남은 횟수).
 * - N2: 센터 이야기에서 들어온 자료로 만들기 → [직접 쓰기로 계속] 뒤 글 만들기도 센터 이야기 메뉴 · 주소 ?from=story · 센터 이야기 묶음이 맨 위.
 *
 * editor.e2e.mjs 가 같은 미리보기 서버 · 브라우저로 이어서 부른다(묶음 'ai-off'). 이 걸음만: EDITOR_ONLY="AI 꺼짐|AI 켜짐|AI 스위치|들어온 목록"
 * 캡처: reports/ai-off/*.png
 */
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { MANAGER, OWNER, ROOT, checkScreen, mock } from './mock.mjs';
import { fillClass, stepNow } from './write.e2e.mjs';
import { fakeImages, lookRow } from './look-write.e2e.mjs';
import { handle as extractHandle } from '../../../../supabase/functions/ai-extract/handler.ts';

const OUT = path.join(ROOT, 'reports', 'ai-off');
const OFF = [{ id: 1, enabled: false, per_post_tries: 3 }];
const ON = [{ id: 1, enabled: true, per_post_tries: 3 }];
const OFF_TITLE = '지금은 AI 글 만들기가 꺼져 있습니다.';

async function shot(page, name) {
  await page.evaluate(() => {
    window.scrollTo(0, 0);
    document.querySelector('[data-post-actions]')?.style.setProperty('position', 'static');
  });
  await page.screenshot({ path: path.join(OUT, name), fullPage: true });
  await page.evaluate(() => document.querySelector('[data-post-actions]')?.style.removeProperty('position'));
}

/** 지금 메뉴(aria-current) 글자 */
const navNow = (page) =>
  page.evaluate(() => {
    const a = document.querySelector('.adm-nav__link[aria-current="page"]');
    return a ? [...a.childNodes].filter((c) => c.nodeType === 3).map((c) => c.textContent).join('').trim() : null;
  });

const fnCalls = (log, name) => log.filter((l) => l.method === 'FN' && l.table === name);
/** 자료 읽기 요청(판 확인 probe 는 source 가 없다) */
const extractSends = (log) => fnCalls(log, 'ai-extract').filter((l) => l.body && 'source' in l.body);

/** ai_limits 읽기를 늦춘다(release() 를 부르거나 ms 가 지나면 꺼짐 줄로 답한다) */
async function lateSwitch(page, ms) {
  let release;
  const gate = new Promise((resolve) => (release = resolve));
  await page.route(
    (u) => u.pathname.endsWith('/rest/v1/ai_limits'),
    async (r) => {
      await Promise.race([gate, new Promise((resolve) => setTimeout(resolve, ms))]);
      await r.fulfill({ status: 200, json: OFF[0] });
    },
  );
  return () => release();
}

/** 처음부터 꺼짐과 같은 모양인지: 지금 쓸 수 없는 것(AI 설명 · 읽기 · 되묻기 · 아래 고정 줄)이 없고, 이 기기에서 읽는 파일 고르기는 남는다 */
async function assertClosedShape(page, label) {
  const scope = page.locator('[data-mf-stage="input"]');
  for (const sel of ['.adm-intro', '[data-mf-read]', '[data-mf-before]', '[data-mf-before-send]', '[data-mf-before-skip]', '[data-post-actions]', '[data-mf-error] *'])
    assert.equal(await scope.locator(sel).count(), 0, `${label}: 꺼진 뒤에도 ${sel} 가 보임`);
  assert.doesNotMatch(await scope.innerText(), /AI 가 글 종류를 고르고|모름\(AI 가 고름\)|AI 가 자료를 보고|보내기 전에/, `${label}: 꺼진 뒤에도 쓸 수 없는 안내 · 단추 글자`);
  assert.equal(await scope.locator('[data-mf-file]').count(), 1, `${label}: 파일 넣을 자리가 없음`);
  // [직접 쓰기]는 처음부터 꺼짐과 같은 자리(안내 아래 한 줄) · 같은 진한 단추
  const direct = scope.locator('.adm-mf-actions [data-mf-direct]');
  assert.equal(await direct.count(), 1, `${label}: [직접 쓰기] 자리가 처음부터 꺼짐과 다름`);
  assert.match(await direct.getAttribute('class'), /adm-btn--primary/);
  assert.equal(await direct.getAttribute('href'), '/admin/write/?from=story');
}

/** 짧은 메모로 [자료 읽기] → 되묻기 상자(개강반 칸)를 열고 첫 칸에 답을 적는다 */
export async function openBeforeBox(page, draft, answer) {
  await page.locator('[data-mf-level="old"], [data-mf-level="new"]').first().waitFor();
  await page.locator('[data-mf-hint]').selectOption('class_open');
  await page.locator('[data-mf-memo]').fill(draft);
  await page.locator('[data-mf-read]').click();
  const box = page.locator('[data-mf-before]');
  await box.waitFor();
  const field = box.locator('[data-mf-before-field]').first();
  await field.fill(answer);
  return box;
}

/** 운영실 새 개강반 → 반 한 줄 → 만들기 걸음 */
async function classOpenToMake(page, base) {
  await page.goto(`${base}/admin/write/?from=notice`);
  await page.locator('[data-template="class_open"]').click();
  await page.locator('[data-write-step="info"]').waitFor();
  await fillClass(page, 1, { name: '[가짜] 반 A', subject: '수학', grade: '초5', days: ['월', '수'], start: '16:00', end: '17:30', date: '2027-06-07' });
  await page.getByRole('button', { name: '다음', exact: true }).click();
  await page.locator('[data-write-step="make"]').waitFor();
  assert.equal(await stepNow(page), 'make');
}

/** 자료 읽기 가짜 모드(slow-fn.e2e.mjs extractFn 과 같은 deps — build: 새 판 표시를 남길지) */
export function extractFn(build = false, admin = { role: 'manager', center_id: 'songdo' }) {
  const deps = {
    env: { AI_EXTRACT_MODE: 'fake', AI_EXTRACT_FILES: 'on' },
    userId: async () => 'u',
    admin: async () => admin,
    centerName: async (c) => ({ songdo: '송도센터', cheongna: '청라센터' })[c] ?? null,
    centerNames: async () => ['송도센터', '청라센터', '시흥배곧센터', '김포한강센터', '산본센터'],
    post: async () => null,
    schoolNames: async () => [],
    begin: async () => ({ data: { run_id: 501, tries_left: null }, error: null }),
    finish: async () => ({ error: null }),
    fetch: async () => {
      throw new Error('가짜 모드에서 실제 fetch 를 부름');
    },
    now: () => new Date('2026-12-18T03:00:00Z').getTime(),
    sleep: async () => {},
    log: () => {},
  };
  return async (body) => {
    const out = (await extractHandle('POST', 'Bearer t', async () => body, deps)).body;
    if (!build && out && typeof out === 'object') delete out.build;
    return out;
  };
}

export async function aiOffScenarios({ scenario, newPage, ref, base }) {
  await mkdir(OUT, { recursive: true });

  for (const width of [360, 1280]) {
    await scenario(`AI 꺼짐 ${width}px 개강반(운영실): 주요 정보 맨 위 안내 · 만들기 걸음은 메모 · 남은 횟수 · AI 단추 없이 [직접 쓰기] → 본문 칸 · [다음] 미리보기 · ai-write 0번`, async () => {
      const page = await newPage(width);
      const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [], ai_limits: OFF }, functions: { 'ai-write': () => ({ ok: false, reason: 'off', code: 'ai_off' }) } });
      await page.goto(`${base}/admin/write/?from=notice`);
      await page.locator('[data-write-step="pick"]').waitFor();
      assert.match(await page.locator('[data-write-step="pick"]').innerText(), /AI 없이 이 기기에서 읽어/, '꺼진 동안 틀 고르기의 [자료로 만들기]가 무엇을 하는지 없음');
      await page.locator('[data-template="class_open"]').click();
      const info = page.locator('[data-write-step="info"]');
      await info.waitFor();
      const box = info.locator('[data-ai-off]');
      assert.equal(await box.locator('.adm-return-box__t').textContent(), OFF_TITLE);
      assert.equal(await box.locator('p').nth(1).textContent(), '이 글은 직접 쓰기로 작성합니다. 제목 · 본문을 칸에 직접 써 주세요.');
      assert.doesNotMatch(await info.innerText(), /다음 걸음에서 AI 로/, '제목 칸에 AI 로 만든다는 도움말');
      // 본문 칸이 접혀 있지 않다(직접 쓰기)
      assert.equal(await info.locator('[data-field="body"]').isVisible(), true, '꺼진 동안 본문 칸이 접혀 있음');
      await checkScreen(page, `AI 꺼짐 개강반 주요 정보 ${width}`, width);
      await shot(page, `write-info-off-${width}.png`);

      await fillClass(page, 1, { name: '[가짜] 반 A', subject: '수학', grade: '초5', days: ['월', '수'], start: '16:00', end: '17:30', date: '2027-06-07' });
      await page.getByRole('button', { name: '다음', exact: true }).click();
      const make = page.locator('[data-write-step="make"]');
      await make.waitFor();
      assert.equal(await make.locator('[data-ai-off] .adm-return-box__t').textContent(), OFF_TITLE);
      for (const sel of ['[data-ai-make]', '[data-ai-tries]', '[data-field="memo"]', '[data-ai-intro]']) assert.equal(await make.locator(sel).count(), 0, `꺼진 동안 ${sel}`);
      assert.doesNotMatch(await make.innerText(), /남은 횟수|AI 로 글 만들기/);
      await checkScreen(page, `AI 꺼짐 개강반 만들기 ${width}`, width);
      await shot(page, `write-make-off-${width}.png`);

      await make.locator('[data-action="ai-direct"]').click();
      await page.locator('[data-write-step="info"]').waitFor();
      await page.locator('[data-write-step="info"] [data-field="body"]').fill('[가짜] 직접 쓴 개강 안내 문장입니다.');
      await page.getByLabel(/제목(?! 얹지)/).fill('[가짜] 개강 안내');
      await page.getByRole('button', { name: '다음', exact: true }).click();
      await page.locator('[data-write-step="make"]').waitFor();
      await page.getByRole('button', { name: '다음', exact: true }).click();
      await page.locator('[data-write-step="preview"]').waitFor();
      assert.equal(fnCalls(log, 'ai-write').length, 0, '꺼진 동안 AI 를 부름');
    });
  }

  await scenario('AI 꺼짐 360px 수업 살펴보기(저장한 글): 사진 칸 안내는 "3장 이상"부터 · 본문 도움말에 AI 말 없음 · 만들기 걸음은 [직접 쓰기]만', async () => {
    const page = await newPage(360);
    await fakeImages(page);
    const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [lookRow(9101)], ai_limits: OFF, post_sources: [] } });
    await page.goto(`${base}/admin/write/?id=9101`);
    const info = page.locator('[data-write-step="info"]');
    await info.locator('[data-story-fields]').waitFor();
    assert.equal(await info.locator('[data-ai-off] .adm-return-box__t').textContent(), OFF_TITLE);
    assert.match(await info.locator('[data-photo-help]').textContent(), /^사진이 3장 이상 필요합니다\(12장까지\)\. /);
    assert.doesNotMatch(await info.innerText(), /비워 두면 다음 걸음에서 AI 로/);
    await page.getByRole('button', { name: '다음', exact: true }).click();
    const make = page.locator('[data-write-step="make"]');
    await make.waitFor();
    assert.equal(await make.locator('[data-look-make]').count(), 0, '꺼진 동안 수업 살펴보기 AI 상자');
    assert.equal(await make.locator('[data-ai-tries]').count(), 0);
    assert.equal(await make.locator('[data-action="ai-direct"]').count(), 1);
    await shot(page, 'look-make-off-360.png');
    assert.equal(fnCalls(log, 'ai-write').length, 0);
  });

  for (const width of [360, 1280]) {
    await scenario(`AI 꺼짐 ${width}px 입시정보(원장님): 목록은 [AI 로 쓰기] 숨김 · [직접 쓰기] 진하게 · 안내 한 줄, 글 만들기 주요 정보 안내 · AI 대표 이미지 단추 없음`, async () => {
      const page = await newPage(width);
      await mock(page, ref, { admin: OWNER, tables: { posts: [], ai_limits: OFF } });
      await page.goto(`${base}/admin/admission/`);
      await page.locator('[data-ai-off]').waitFor();
      assert.equal(await page.locator('[data-ai-off] .adm-return-box__t').textContent(), OFF_TITLE);
      assert.equal(await page.locator('[data-new-post="ai"]').count(), 0, '꺼진 동안 [새 입시정보 AI 로 쓰기]');
      assert.match(await page.locator('[data-new-post="direct"]').getAttribute('class'), /adm-btn--primary/);
      await checkScreen(page, `AI 꺼짐 입시정보 목록 ${width}`, width);
      await shot(page, `admission-list-off-${width}.png`);

      await page.goto(`${base}/admin/write/?from=admission`);
      const info = page.locator('[data-write-step="info"]');
      await info.waitFor();
      const box = info.locator('[data-ai-off]');
      assert.equal(await box.locator('.adm-return-box__t').textContent(), OFF_TITLE);
      assert.equal(await box.locator('p').nth(1).textContent(), '이 글은 직접 쓰기로 작성합니다. 아래 본문 칸에 글을 쓰고, 다음 걸음(미리보기)에서 제목을 적어 주세요.');
      assert.doesNotMatch(await info.locator('[data-adm-intro]').textContent(), /AI/);
      assert.equal(await info.locator('[data-ai-image]').count(), 0, '꺼진 동안 AI 대표 이미지 단추');
      // 펼침 칸 안의 일정 · 참고 글 도움말에도 AI 문구가 없다(PR #249 채점 권고 #1)
      const more = info.locator('[data-adm="more"]');
      await more.locator('summary').click();
      assert.doesNotMatch(await info.locator('[data-adm-fields]').innerText(), /AI 가 글을 만듭니다|AI 에게/);
      await more.locator('summary').click();
      await checkScreen(page, `AI 꺼짐 입시정보 주요 정보 ${width}`, width);
      await shot(page, `admission-info-off-${width}.png`);
    });
  }

  for (const width of [360, 1280]) {
    await scenario(`AI 꺼짐 ${width}px 자료로 만들기(센터 이야기에서): 안내 + 파일 · 메모(이 기기에서만) + [직접 쓰기](센터 이야기 글 만들기) · 자료 읽기 단추 없음`, async () => {
      const page = await newPage(width);
      const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [], ai_limits: OFF }, functions: { 'ai-extract': extractFn() } });
      await page.goto(`${base}/admin/make-from/?from=story`);
      const box = page.locator('[data-mf-stage="input"] [data-ai-off]');
      await box.waitFor();
      assert.equal(await box.locator('.adm-return-box__t').textContent(), OFF_TITLE);
      assert.equal(await page.locator('[data-mf-read]').count(), 0);
      assert.match(await box.innerText(), /이 기기에서 읽어 글 만들기로 가져갈 수 있습니다/, '꺼져 있을 때 할 수 있는 일이 없음');
      assert.equal(await page.locator('[data-mf-memo]').count(), 1);
      assert.equal(await page.locator('[data-mf-direct]').getAttribute('href'), '/admin/write/?from=story');
      assert.equal(await navNow(page), '센터 이야기');
      await checkScreen(page, `AI 꺼짐 자료로 만들기 ${width}`, width);
      await shot(page, `make-from-off-${width}.png`);
      assert.equal(log.filter((l) => l.method === 'FN' && l.table === 'ai-extract' && l.body && 'source' in l.body).length, 0);
      await page.locator('[data-mf-direct]').click();
      await page.locator('[data-write-step="pick"]').waitFor();
      assert.equal(await page.locator('[data-tpl-group]').first().getAttribute('data-tpl-group'), 'story');
    });

    await scenario(`AI 꺼짐 늦은 응답 ${width}px 자료로 만들기(PR #249 권고 #2): 이미 적은 메모를 덮지 않고 맨 위 꺼짐 안내만 붙이고 [직접 쓰기]로 잇는다`, async () => {
      const page = await newPage(width);
      await mock(page, ref, { admin: MANAGER, tables: { posts: [], ai_limits: OFF }, functions: { 'ai-extract': extractFn() } });
      await page.route(
        (u) => u.pathname.endsWith('/rest/v1/ai_limits'),
        async (r) => {
          await new Promise((resolve) => setTimeout(resolve, 900));
          await r.fulfill({ status: 200, json: OFF[0] });
        },
      );
      await page.goto(`${base}/admin/make-from/?from=story`);
      const memo = page.locator('[data-mf-memo]');
      await memo.waitFor();
      const draft = '[가짜] 3월 2일 개강 중1 심화수학 화목 5시~7시';
      await memo.fill(draft);
      const box = page.locator('[data-mf-stage="input"] [data-ai-off]');
      await box.waitFor({ timeout: 5000 });
      assert.equal(await box.locator('.adm-return-box__t').textContent(), OFF_TITLE);
      assert.match(await box.locator('p').nth(1).textContent(), /적어 둔 메모는 아래에 그대로/);
      assert.equal(await page.locator('[data-mf-memo]').inputValue(), draft, '늦은 꺼짐 응답이 이미 적은 메모를 덮음');
      assert.equal(await page.locator('[data-mf-read]').count(), 0, '꺼진 뒤에도 [자료 읽기] 단추가 남음');
      // PR #252 권고 #2: 메모 칸에 초점이 남아 안내 상자를 읽지 않으니 화면 읽기 알림 줄에 꺼짐 안내
      assert.equal(await page.evaluate(() => document.activeElement?.hasAttribute('data-mf-memo') ?? false), true, '늦은 꺼짐이 메모 칸 초점을 빼앗음');
      assert.match(await page.locator('[data-mf-announce]').textContent(), /^지금은 AI 글 만들기가 꺼져 있습니다\. .*적어 둔 메모는 아래에 그대로/, '늦은 꺼짐을 화면 읽기에 알리지 않음');
      // PR #251 채점 권고 #3: 안내 아래 AI 설명 · 종류 고르기 · 파일 · 사진이 남지 않고 처음부터 꺼짐과 같은 모양 · 메모 칸은 그대로 써지고 복사된다
      await assertClosedShape(page, `늦은 꺼짐 ${width}`);
      await page.locator('[data-mf-memo]').press('End');
      await page.locator('[data-mf-memo]').pressSequentially(' 더');
      assert.equal(await page.locator('[data-mf-memo]').inputValue(), `${draft} 더`, '꺼진 뒤 메모 칸에 쓸 수 없음');
      await checkScreen(page, `AI 꺼짐 늦은 응답 자료로 만들기 ${width}`, width);
      await shot(page, `make-from-late-off-${width}.png`);
    });

    await scenario(`AI 꺼짐 늦은 응답 ${width}px 자료로 만들기 되묻기 상자(PR #251 권고 #2): 되묻기가 열린 뒤 꺼짐이 오면 [넣고 읽기] · [이대로 읽기]가 사라지고 메모 · 적은 답은 남음 · 자료 읽기 0번`, async () => {
      const page = await newPage(width);
      const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [], ai_limits: OFF }, functions: { 'ai-extract': extractFn() } });
      const release = await lateSwitch(page, 3500);
      const t0 = Date.now();
      await page.goto(`${base}/admin/make-from/?from=story`);
      const draft = '[가짜] 중1 수학';
      const box = await openBeforeBox(page, draft, '[가짜] 중1 심화반');
      assert.ok(await box.locator('[data-mf-before-send]').isEnabled(), '꺼짐 전 되묻기 상자가 열리지 않음');
      assert.ok(Date.now() - t0 < 3500, '되묻기 상자를 여는 데 너무 오래 걸림(스위치 읽기 4초 안에 꺼짐을 보내야 함)');
      await page.locator('[data-mf-before-field]').first().focus();
      release();
      const off = page.locator('[data-mf-stage="input"] [data-ai-off]');
      await off.waitFor({ timeout: 5000 });
      assert.match(await off.locator('p').nth(1).textContent(), /적어 둔 메모는 아래에 그대로/);
      await assertClosedShape(page, `되묻기 뒤 늦은 꺼짐 ${width}`);
      assert.equal(await page.locator('[data-mf-memo]').inputValue(), draft, '늦은 꺼짐이 메모를 지움');
      assert.match(await page.locator('[data-mf-before-keep]').inputValue(), /중1 심화반/, '되묻기에 적은 답이 사라짐');
      assert.equal(await page.locator('[data-mf-before-keep]').getAttribute('readonly'), '');
      // 누르던 되묻기 칸이 사라져도 초점은 꺼짐 안내로(몸통으로 떨어지지 않게)
      assert.equal(await page.evaluate(() => document.activeElement?.hasAttribute('data-ai-off') ?? false), true, '초점이 꺼짐 안내로 가지 않음');
      await page.waitForTimeout(400);
      assert.equal(extractSends(log).length, 0, '꺼진 뒤 자료 읽기를 보냄');
      await checkScreen(page, `AI 꺼짐 되묻기 뒤 늦은 응답 ${width}`, width);
      await shot(page, `make-from-late-off-before-${width}.png`);
    });

    await scenario(`AI 꺼짐 11초 늦은 응답 ${width}px 자료로 만들기 되묻기(PR #251 권고 #2): 스위치 읽기는 4초에 그만두고, [넣고 읽기] 뒤 서버 ai_off 로 꺼짐 화면 · 메모 · 답 그대로 · 11초 뒤 응답이 와도 그대로`, async () => {
      const page = await newPage(width);
      const probe = extractFn();
      const log = await mock(page, ref, {
        admin: MANAGER,
        tables: { posts: [], ai_limits: OFF },
        // 서버 ai_run_begin 이 꺼짐으로 거절하는 모양(supabase/functions/ai-extract/errors.ts — ai_off)
        functions: { 'ai-extract': (b) => (b && 'source' in b ? { ok: false, reason: 'off', code: 'ai_off', message: '[가짜] 서버 문구' } : probe(b)) },
      });
      await lateSwitch(page, 11000);
      const t0 = Date.now();
      await page.goto(`${base}/admin/make-from/?from=story`);
      const draft = '[가짜] 중1 수학';
      const box = await openBeforeBox(page, draft, '[가짜] 중1 심화반');
      // 스위치 읽기가 4초를 넘겨 그만둘 때까지 기다린다(그 사이 꺼짐 화면으로 바뀌지 않음)
      await page.waitForTimeout(Math.max(0, 4600 - (Date.now() - t0)));
      assert.equal(await page.locator('[data-ai-off]').count(), 0, '스위치 응답 전에 꺼짐 화면');
      await box.locator('[data-mf-before-send]').click();
      const off = page.locator('[data-mf-stage="input"] [data-ai-off]');
      await off.waitFor({ timeout: 5000 });
      assert.equal(extractSends(log).length, 1);
      assert.doesNotMatch(await page.locator('[data-mf-stage="input"]').innerText(), /서버 문구|자료 읽기가 지금 꺼져/, '꺼짐 화면 대신 오류 줄');
      // PR #252 권고 #1: [넣고 읽기]가 잠기며 빠진 초점은 몸통이 아니라 꺼짐 안내로
      assert.equal(await page.evaluate(() => document.activeElement?.hasAttribute('data-ai-off') ?? false), true, '서버 ai_off 뒤 초점이 꺼짐 안내로 가지 않음');
      await assertClosedShape(page, `11초 늦은 꺼짐 ${width}`);
      assert.equal(await page.locator('[data-mf-memo]').inputValue(), draft, '서버 꺼짐 응답이 메모를 지움');
      assert.match(await page.locator('[data-mf-before-keep]').inputValue(), /중1 심화반/, '서버 꺼짐 응답이 되묻기 답을 지움');
      // 11초 늦은 스위치 응답이 와도 화면 · 메모 · 답 그대로
      await page.waitForTimeout(Math.max(0, 11800 - (Date.now() - t0)));
      await assertClosedShape(page, `11초 뒤 ${width}`);
      assert.equal(await page.locator('[data-mf-memo]').inputValue(), draft);
      assert.match(await page.locator('[data-mf-before-keep]').inputValue(), /중1 심화반/);
      assert.equal(extractSends(log).length, 1, '꺼진 뒤 자료 읽기를 또 보냄');
      await checkScreen(page, `AI 꺼짐 11초 늦은 응답 ${width}`, width);
      await shot(page, `make-from-late-off-11s-${width}.png`);
    });

    await scenario(`AI 꺼짐 읽는 도중 늦은 응답 ${width}px 자료로 만들기(PR #252 권고 #3): [넣고 읽기] 응답을 기다리는 사이 꺼짐이 오고 서버가 500 으로 끝나도 오류 줄 · 다시 살아난 [자료 읽기] 대신 꺼짐 화면 · 메모 · 답 그대로 · 초점은 꺼짐 안내`, async () => {
      const page = await newPage(width);
      const probe = extractFn();
      let answer;
      const answered = new Promise((resolve) => (answer = resolve));
      const log = await mock(page, ref, {
        admin: MANAGER,
        tables: { posts: [], ai_limits: OFF },
        functions: { 'ai-extract': async (b) => (b && 'source' in b ? (await answered, { http: 500, body: { ok: false, reason: 'error', message: '[가짜] 서버 오류' } }) : probe(b)) },
      });
      const release = await lateSwitch(page, 20000);
      await page.goto(`${base}/admin/make-from/?from=story`);
      const draft = '[가짜] 중1 수학';
      const box = await openBeforeBox(page, draft, '[가짜] 중1 심화반');
      await box.locator('[data-mf-before-send]').click();
      await page.locator('[data-mf-wait]').waitFor();
      release();
      await page.waitForTimeout(400);
      // 읽는 중에는 화면을 바꾸지 않는다(응답을 기다리는 줄 그대로)
      assert.equal(await page.locator('[data-ai-off]').count(), 0, '읽는 도중 화면을 바꿈');
      answer();
      const off = page.locator('[data-mf-stage="input"] [data-ai-off]');
      await off.waitFor({ timeout: 5000 });
      assert.equal(extractSends(log).length, 1);
      await assertClosedShape(page, `읽는 도중 꺼짐 · 500 ${width}`);
      assert.doesNotMatch(await page.locator('[data-mf-stage="input"]').innerText(), /서버 오류|자료를 읽지 못했/, '꺼짐 화면 대신 오류 줄');
      assert.equal(await page.locator('[data-mf-wait]').count(), 0, '기다리는 줄이 남음');
      assert.equal(await page.locator('[data-mf-memo]').inputValue(), draft, '메모가 사라짐');
      assert.match(await page.locator('[data-mf-before-keep]').inputValue(), /중1 심화반/, '되묻기 답이 사라짐');
      assert.equal(await page.evaluate(() => document.activeElement?.hasAttribute('data-ai-off') ?? false), true, '초점이 꺼짐 안내로 가지 않음');
      await checkScreen(page, `AI 꺼짐 읽는 도중 500 ${width}`, width);
      await shot(page, `make-from-late-off-500-${width}.png`);
    });
  }

  // 켜짐 · 못 읽음 · 줄 없음은 지금 화면 그대로(만들기 걸음에 AI 단추 · 남은 횟수, 꺼짐 안내 없음)
  for (const [label, tables, broken] of [
    ['AI 켜짐(enabled true)', { posts: [], ai_limits: ON }, false],
    ['AI 스위치 못 읽음(500)', { posts: [], ai_limits: OFF }, true],
    ['AI 스위치 줄 없음', { posts: [] }, false],
  ]) {
    await scenario(`${label} 360px: 개강반 만들기 걸음 · 자료로 만들기는 지금 그대로`, async () => {
      const page = await newPage(360);
      await mock(page, ref, { admin: MANAGER, tables });
      if (broken) await page.route((u) => u.pathname.endsWith('/rest/v1/ai_limits'), (r) => r.fulfill({ status: 500, json: { code: 'XX000', message: 'fake', details: null, hint: null } }));
      await classOpenToMake(page, base);
      assert.equal(await page.locator('[data-ai-off]').count(), 0);
      assert.equal(await page.locator('[data-ai-make]').count(), 1);
      assert.equal(await page.locator('[data-ai-tries]').getAttribute('data-ai-tries'), '3');
      await page.goto(`${base}/admin/make-from/`);
      await page.locator('[data-mf-memo]').waitFor();
      await page.waitForTimeout(500);
      assert.equal(await page.locator('[data-ai-off]').count(), 0);
    });
  }
  await scenario('AI 스위치 못 읽음(500) 1280px 입시정보(원장님): [새 입시정보 AI 로 쓰기] 그대로 · AI 대표 이미지 단추 그대로', async () => {
    const page = await newPage(1280);
    await mock(page, ref, { admin: OWNER, tables: { posts: [], ai_limits: OFF } });
    await page.route((u) => u.pathname.endsWith('/rest/v1/ai_limits'), (r) => r.fulfill({ status: 500, json: { code: 'XX000', message: 'fake', details: null, hint: null } }));
    await page.goto(`${base}/admin/admission/`);
    await page.locator('[data-new-post="ai"]').waitFor();
    await page.waitForTimeout(500);
    assert.equal(await page.locator('[data-ai-off]').count(), 0);
    await page.goto(`${base}/admin/write/?from=admission`);
    await page.locator('[data-write-step="info"]').waitFor();
    assert.equal(await page.locator('[data-ai-off]').count(), 0);
    assert.ok((await page.locator('[data-ai-image="make"]').count()) > 0, '켜짐 · 못 읽음인데 AI 대표 이미지 단추가 없음');
  });

  // N2: 센터 이야기에서 들어온 자료로 만들기 → [직접 쓰기로 계속] 뒤 글 만들기 화면도 센터 이야기(주소 · 메뉴 · 틀 묶음 차례)
  await scenario('자료로 만들기 들어온 목록 360px(관리자 점검 1218 N2): 센터 이야기에서 온 자료 글을 [직접 쓰기로 계속] → 글 만들기 주소 ?from=story · 메뉴 센터 이야기', async () => {
    const page = await newPage(360);
    await mock(page, ref, { admin: MANAGER, tables: { posts: [] }, functions: { 'ai-extract': extractFn() } });
    await page.goto(`${base}/admin/make-from/?from=story`);
    await page.locator('[data-mf-level="old"]').waitFor();
    assert.equal(await navNow(page), '센터 이야기');
    await page.getByLabel('메모 붙여넣기').fill('[가짜] 3월 2일 개강 중1 심화수학 화목 5시~7시');
    await page.locator('[data-mf-read]').click();
    await page.locator('[data-mf-before], [data-mf-stage="kind"]').first().waitFor();
    if (await page.locator('[data-mf-before]').count()) await page.locator('[data-mf-before-skip]').click();
    await page.locator('[data-mf-stage="kind"]').waitFor();
    await page.locator('[data-mf-keep]').click();
    await page.locator('[data-mf-stage="check"]').waitFor();
    await page.locator('[data-mf-to-direct]').click();
    await page.locator('[data-write-step="pick"]').waitFor();
    const url = new URL(page.url());
    assert.equal(`${url.pathname}${url.search}`, '/admin/write/?from=story');
    assert.equal(await navNow(page), '센터 이야기');
    assert.equal(await page.locator('[data-tpl-group]').first().getAttribute('data-tpl-group'), 'story');
    assert.equal(await page.getByRole('link', { name: '취소' }).getAttribute('href'), '/admin/stories/');
  });
}
