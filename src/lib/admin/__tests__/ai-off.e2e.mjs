/**
 * AI 꺼짐(ai_limits.enabled = false) 미리 알리기 · 자료로 만들기 들어온 목록 가짜 응답 시험(관리자 점검 1218 F1 · N2).
 * 실제 DB · AI 에 닿지 않는다(도구는 mock.mjs). ai_limits 줄은 tables.ai_limits 로 준다(줄이 없으면 못 읽음과 같다 — 지금 화면 그대로).
 *
 * - 꺼짐: 글 만들기(개강반 · 수업 살펴보기 · 입시정보) 주요 정보 맨 위 안내, 만들기 걸음에 메모 · 남은 횟수 · AI 단추 없이 [직접 쓰기] →
 *   주요 정보 본문 칸, [다음]은 미리보기. 틀 고르기의 [자료로 만들기] · 원장님 AI 대표 이미지 단추 없음. 서버 함수(ai-write) 0번.
 * - 꺼짐: 자료로 만들기는 자료 넣기 대신 안내 + [직접 쓰기](들어온 목록의 글 만들기). 입시정보 목록은 [AI 로 쓰기]를 숨기고 [직접 쓰기]를 진하게.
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

/** 자료 읽기 가짜 모드(slow-fn.e2e.mjs extractFn 과 같은 deps — 지금 운영 판, build 없음) */
function extractFn() {
  const deps = {
    env: { AI_EXTRACT_MODE: 'fake', AI_EXTRACT_FILES: 'on' },
    userId: async () => 'u',
    admin: async () => ({ role: 'manager', center_id: 'songdo' }),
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
    if (out && typeof out === 'object') delete out.build;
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
      assert.equal(await page.locator('[data-make-from-link]').count(), 0, '꺼진 동안 틀 고르기에 [자료로 만들기]');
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
      await page.getByLabel('제목').fill('[가짜] 개강 안내');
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
    await scenario(`AI 꺼짐 ${width}px 자료로 만들기(센터 이야기에서): 자료 넣기 대신 안내 + [직접 쓰기](센터 이야기 글 만들기) · 자료 읽기 단추 없음`, async () => {
      const page = await newPage(width);
      const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [], ai_limits: OFF }, functions: { 'ai-extract': extractFn() } });
      await page.goto(`${base}/admin/make-from/?from=story`);
      const box = page.locator('[data-mf-stage="input"] [data-ai-off]');
      await box.waitFor();
      assert.equal(await box.locator('.adm-return-box__t').textContent(), OFF_TITLE);
      assert.equal(await page.locator('[data-mf-read]').count(), 0);
      assert.equal(await page.locator('[data-mf-memo]').count(), 0);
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
      assert.match(await box.locator('p').nth(1).textContent(), /적어 둔 메모는 아래 칸에 그대로/);
      assert.equal(await page.locator('[data-mf-memo]').inputValue(), draft, '늦은 꺼짐 응답이 이미 적은 메모를 덮음');
      assert.equal(await page.locator('[data-mf-read]').count(), 0, '꺼진 뒤에도 [자료 읽기] 단추가 남음');
      assert.match(await page.locator('[data-mf-direct]').getAttribute('class'), /adm-btn--primary/);
      assert.equal(await page.locator('[data-mf-direct]').getAttribute('href'), '/admin/write/?from=story');
      await checkScreen(page, `AI 꺼짐 늦은 응답 자료로 만들기 ${width}`, width);
      await shot(page, `make-from-late-off-${width}.png`);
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
