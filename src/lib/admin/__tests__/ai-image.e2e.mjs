/**
 * AI 대표 이미지 W-J 가짜 응답 시험(실제 DB · 보관함 · AI 에 닿지 않는다. 도구는 mock.mjs).
 * 서버 함수 ai-image 는 저장소의 실제 흐름(supabase/functions/ai-image/handler.ts handle)을 가짜 모드(AI_IMAGE_MODE=fake — 제미나이 부르지 않음)로
 * 이 시험 안에서 돌려 응답을 만든다 — 요청 · 응답 약속이 화면과 서버에서 같은지 함께 본다. 글 1건당 횟수는 시험 안 기록 수로 센다.
 *
 * - 센터 관리자(원장님 결정 2026-12-21): 자기 센터 글에서 만들기 → 대표로 쓰기(그 센터 폴더 WebP · cover_url), 남의 센터 · 통합 글은 단추 없음,
 *   하루 상한 · 꺼짐 · 고장 안내는 총괄과 같은 글
 * - 원장님: 만들기 → 미리보기(가장자리 네이비 검사 통과) → [이 이미지 대표로 쓰기](WebP 1건 업로드 · 임시저장 cover_url)
 *          → [다시 만들기](남은 1번) → [쓰지 않기](업로드 그대로 1건) → 세 번째(남은 0번 · 단추 잠김) → 새로 열어 네 번째는 서버가 limit_post
 * - 취소 · 불합격: 만들기 → [쓰지 않기] 업로드 0건, [가짜:글자] 제목 → 불합격 안내 · 미리보기 없음 · 업로드 0건
 * 360 · 1280 두 폭, 화면 검사(axe · 가로 스크롤 · 44px · 16px). 캡처: AI_IMAGE_SHOT_DIR(기본 reports/ai-image/)
 *
 * 실행: node scripts/build-fake.mjs 뒤  PUBLIC_SUPABASE_URL=http://127.0.0.1:54329 node --test --test-concurrency=1 src/lib/admin/__tests__/ai-image.e2e.mjs
 */
import { test } from 'node:test';
import { trackPages } from '../../../../scripts/lib/close-pages.mjs'; // 연 창을 장면마다 닫는다
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright';
import { MANAGER, OWNER, ROOT, checkScreen, mock, startPreview, supabaseRef } from './mock.mjs';
import { handle } from '../../../../supabase/functions/ai-image/handler.ts';

const OUT = process.env.AI_IMAGE_SHOT_DIR ? path.resolve(process.env.AI_IMAGE_SHOT_DIR) : path.join(ROOT, 'reports', 'ai-image');
const NOW = new Date('2026-12-12T03:00:00Z');
const LIMIT_TEXT = '이 글의 AI 대표 이미지는 3번까지 만들 수 있습니다. 사진을 직접 올리거나 기본 이미지를 쓰세요.';

/** 서버 함수 가짜 모드 — 부른 사람은 원장님. 글 1건당 횟수는 runs(글 번호 → 기록 수)로 센다 */
function imageFn({ admin = { role: 'owner', center_id: null }, runs = {}, env = { AI_IMAGE_MODE: 'fake' }, beginError = null } = {}) {
  const deps = {
    env,
    userId: async () => 'u',
    admin: async () => admin,
    centerName: async (c) => ({ songdo: '송도센터', cheongna: '청라센터' })[c] ?? null,
    post: async (id) => ({ center_id: 'songdo', id }),
    postImageRuns: async (id) => runs[id] ?? 0,
    begin: async (args) => {
      if (beginError) return { data: null, error: beginError };
      if (args.p_post_id !== null) runs[args.p_post_id] = (runs[args.p_post_id] ?? 0) + 1;
      return { data: { run_id: 700 + Object.values(runs).reduce((a, b) => a + b, 0), tries_left: null }, error: null };
    },
    finish: async () => ({ error: null }),
    fetch: async () => {
      throw new Error('fake 모드에서 실제 fetch 를 부름');
    },
    now: () => NOW.getTime(),
    sleep: async () => {},
    log: () => {},
  };
  return async (body) => (await handle('POST', 'Bearer t', async () => body, deps)).body;
}

const postRow = (o) => ({
  type: 'notice', center_id: 'songdo', category: null, summary: null, body: '가짜 시험 본문입니다.', images: [], attachments: [], cover_url: null, pinned: false,
  consent_confirmed: false, status: 'draft', published_at: null, requested_at: null, reviewed_at: null, return_reason: null, template: 'general_notice', template_data: null,
  created_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-05T00:00:00Z', ...o,
});

async function shot(page, name) {
  await page.evaluate(() => {
    window.scrollTo(0, 0);
    document.querySelector('[data-post-actions]')?.style.setProperty('position', 'static');
  });
  await page.screenshot({ path: path.join(OUT, name), fullPage: true });
  await page.evaluate(() => document.querySelector('[data-post-actions]')?.style.removeProperty('position'));
}

const fnCalls = (log) => log.filter((l) => l.method === 'FN' && l.table === 'ai-image');
const uploads = (log) => log.filter((l) => l.table === 'storage' && l.method === 'POST');
const result = (page, r) => page.locator(`[data-ai-image-panel][data-ai-image-result="${r}"]`).waitFor();
const btn = (page, k) => page.locator(`[data-ai-image="${k}"]`);
const triesLeft = (page) => page.locator('[data-ai-image-tries]').getAttribute('data-ai-image-tries');

let ref;
let server;
let browser;
let pages; // 연 창 — 시험마다(떨어진 때도) 닫는다
let base;

const newPage = async (width, { height = 844 } = {}) => {
  const mobile = width < 1024;
  const context = await browser.newContext({ viewport: { width, height }, isMobile: mobile, hasTouch: mobile, locale: 'ko-KR', timezoneId: 'Asia/Seoul' });
  const page = await context.newPage();
  await page.clock.setFixedTime(NOW);
  page.on('pageerror', (e) => console.error(`  [pageerror] ${e.message}`));
  page.on('dialog', (d) => d.accept());
  return page;
};

test.before(async () => {
  ref = await supabaseRef();
  await mkdir(OUT, { recursive: true });
  server = await startPreview(Number(process.env.AI_IMAGE_MOCK_PORT ?? 0));
  base = server.base;
  browser = await chromium.launch({ args: ['--lang=ko-KR'] });
  pages = trackPages(browser);
});
test.afterEach(() => pages.closeAll());
test.after(async () => {
  await browser?.close();
  server?.kill();
});

const MANAGER_ROW = { role: 'manager', center_id: 'songdo', is_active: true };

for (const width of [360, 1280]) {
  // 원장님 결정 2026-12-21: 센터 관리자도 자기 센터 글에서 AI 대표 이미지(서버 · 하루 상한은 그대로)
  test(`${width}px 센터 관리자: 자기 센터 글에서 만들기 → 미리보기 → 대표로 쓰기(송도 폴더 WebP · cover_url) · 새 글도 단추 있음`, async () => {
    const id = width === 360 ? 81 : 82;
    const runs = {};
    const page = await newPage(width);
    const rows = [postRow({ id, title: '[가짜] 겨울 과학 안내' })];
    const log = await mock(page, ref, { admin: MANAGER, tables: { posts: rows }, functions: { 'ai-image': imageFn({ admin: MANAGER_ROW, runs }) } });
    await page.goto(`${base}/admin/write/?id=${id}`);
    await page.locator('[data-write-step="info"]').waitFor();
    const panel = page.locator('[data-ai-image-panel]');
    await panel.waitFor();
    assert.equal(await panel.locator('.adm-aicover__title').textContent(), 'AI 대표 이미지');
    await btn(page, 'make').click();
    await result(page, 'passed');
    assert.deepEqual(fnCalls(log)[0].body, { center_id: 'songdo', post_id: id, template: 'general_notice', category: '', theme_hint: '[가짜] 겨울 과학 안내' });
    assert.equal(await triesLeft(page), '2');
    await checkScreen(page, `센터 관리자 미리보기 ${width}`, width);
    await panel.scrollIntoViewIfNeeded();
    await shot(page, `1-manager-preview-${width}.png`);
    await btn(page, 'use').click();
    await result(page, 'used');
    const up = uploads(log);
    assert.equal(up.length, 1);
    assert.match(up[0].search, /\/object\/media\/songdo\/posts\/2026\/ai-[0-9a-f-]{36}\.webp$/);
    await page.getByRole('button', { name: '임시저장' }).click();
    await page.getByText('임시저장했습니다.', { exact: false }).waitFor();
    const patch = log.find((l) => l.method === 'PATCH' && l.table === 'posts');
    assert.ok(patch.body.cover_url.endsWith(up[0].search.split('/object/media/')[1]), `cover_url ${patch.body.cover_url}`);
    await panel.scrollIntoViewIfNeeded();
    await shot(page, `1-manager-used-${width}.png`);
    // 새 글(자기 센터로 정해짐)에도 단추
    await page.goto(`${base}/admin/write/?from=notice`);
    await page.locator('[data-template="general_notice"]').click();
    await page.locator('[data-write-step="info"]').waitFor();
    await page.locator('[data-ai-image-panel]').waitFor();
  });

  test(`${width}px 센터 관리자: 남의 센터 글 · 통합 글에는 단추가 없다(부르기 0) · 서버가 막은 응답은 "자기 센터 글에서만" 안내`, async () => {
    const page = await newPage(width);
    const rows = [postRow({ id: 83, title: '[가짜] 청라 안내', center_id: 'cheongna' }), postRow({ id: 84, title: '[가짜] 통합 안내', center_id: null })];
    const log = await mock(page, ref, { admin: MANAGER, tables: { posts: rows }, functions: { 'ai-image': imageFn({ admin: MANAGER_ROW }) } });
    for (const id of [83, 84]) {
      await page.goto(`${base}/admin/write/?id=${id}`);
      await page.waitForLoadState('networkidle');
      await page.waitForTimeout(800);
      assert.equal(await page.locator('[data-ai-image-panel]').count(), 0, `글 ${id}: 단추가 보임`);
    }
    assert.equal(fnCalls(log).length, 0);
    if (width === 360) await shot(page, '1-manager-other-360.png');
  });

  test(`${width}px 센터 관리자: 하루 상한 · 꺼짐 · 고장 안내가 총괄과 같은 글`, async () => {
    const cases = [
      ['하루 상한', { beginError: { code: 'P0001', message: 'ai_limit_center' } }, '[가짜] 겨울 안내', '오늘 AI 대표 이미지 횟수를 다 썼습니다. 밤 12시가 지나면 다시 쓸 수 있습니다. 지금은 사진을 직접 올리거나 기본 이미지를 쓰세요.'],
      ['꺼짐', { env: { AI_IMAGE_MODE: 'off' } }, '[가짜] 겨울 안내', '지금은 AI 대표 이미지를 만들 수 없습니다. 사진을 직접 올리거나 기본 이미지를 쓰세요.'],
      ['고장', {}, '[가짜:고장] 겨울 안내', '그림을 만들지 못했습니다. 다시 누르거나 기본 이미지를 쓰세요.'],
    ];
    for (const [why, opt, title, want] of cases) {
      const got = [];
      for (const [who, admin, row] of [['총괄', OWNER, { role: 'owner', center_id: null }], ['센터 관리자', MANAGER, MANAGER_ROW]]) {
        const page = await newPage(width);
        const log = await mock(page, ref, { admin, tables: { posts: [postRow({ id: 85, title })] }, functions: { 'ai-image': imageFn({ admin: row, ...opt }) } });
        await page.goto(`${base}/admin/write/?id=85`);
        await page.locator('[data-ai-image-panel]').waitFor();
        await btn(page, 'make').click();
        await result(page, 'failed');
        got.push(await page.locator('[data-ai-image-status]').textContent());
        assert.equal(uploads(log).length, 0);
        if (who === '센터 관리자' && why === '하루 상한') {
          await page.locator('[data-ai-image-panel]').scrollIntoViewIfNeeded();
          await shot(page, `1-manager-limit-${width}.png`);
        }
        await page.context().close();
      }
      assert.deepEqual(got, [want, want], `${why}: 총괄 · 센터 관리자 같은 글`);
    }
  });

  test(`${width}px 원장님: 만들기 → 미리보기 → 대표로 쓰기(WebP 1건 · cover_url) → 다시 만들기 → 쓰지 않기 → 3번 소진 → 4번째 limit_post`, async () => {
    const id = width === 360 ? 91 : 92;
    const runs = {};
    const page = await newPage(width);
    const rows = [postRow({ id, title: '[가짜] 겨울 수학 안내' })];
    const log = await mock(page, ref, { admin: OWNER, tables: { posts: rows }, functions: { 'ai-image': imageFn({ runs }) } });
    await page.goto(`${base}/admin/write/?id=${id}`);
    await page.locator('[data-write-step="info"]').waitFor();
    const panel = page.locator('[data-ai-image-panel]');
    await panel.waitFor();
    assert.equal(await btn(page, 'make').textContent(), 'AI 대표 이미지 만들기');
    assert.equal(await page.locator('[data-ai-image-preview]').isVisible(), false);
    await checkScreen(page, `원장님 AI 대표 이미지 ${width}`, width);
    await panel.scrollIntoViewIfNeeded();
    await shot(page, `2-owner-panel-${width}.png`);

    // 1번째: 통과 → 미리보기
    await btn(page, 'make').click();
    await result(page, 'passed');
    const sent = fnCalls(log)[0].body;
    assert.deepEqual(sent, { center_id: 'songdo', post_id: id, template: 'general_notice', category: '', theme_hint: '[가짜] 겨울 수학 안내' });
    assert.equal(await triesLeft(page), '2');
    assert.equal(await btn(page, 'again').textContent(), '다시 만들기(남은 횟수 2번)');
    const img = page.locator('[data-ai-image-preview-img]');
    assert.equal(await img.isVisible(), true);
    assert.match(await img.getAttribute('src'), /^blob:/);
    assert.equal(await img.evaluate((el) => el.complete && el.naturalWidth), 48);
    assert.equal(await panel.getAttribute('data-ai-image-edge'), '36,68,120', '가장자리 평균 색(#244478 — 다듬기 9차 새 톤)');
    assert.equal(uploads(log).length, 0, '미리보기에서 올림');
    await checkScreen(page, `미리보기 ${width}`, width);
    await panel.scrollIntoViewIfNeeded();
    await shot(page, `3-owner-preview-${width}.png`);

    // 대표로 쓰기: 그때만 WebP 로 올린다
    await btn(page, 'use').click();
    await result(page, 'used');
    const up = uploads(log);
    assert.equal(up.length, 1);
    assert.match(up[0].search, /\/object\/media\/songdo\/posts\/2026\/ai-[0-9a-f-]{36}\.webp$/);
    const file = [...log.files.values()][0];
    assert.equal(file.type, 'image/webp');
    assert.equal(file.bytes.subarray(8, 12).toString('latin1'), 'WEBP');
    assert.equal(await page.locator('[data-ai-image-current]').isVisible(), true);
    await panel.scrollIntoViewIfNeeded();
    await shot(page, `4-owner-used-${width}.png`);

    // 임시저장 → posts.cover_url 반영
    await page.getByRole('button', { name: '임시저장' }).click();
    await page.getByText('임시저장했습니다.', { exact: false }).waitFor();
    const patch = log.find((l) => l.method === 'PATCH' && l.table === 'posts');
    assert.ok(patch.body.cover_url.endsWith(up[0].search.split('/object/media/')[1]), `cover_url ${patch.body.cover_url}`);
    assert.equal(await page.locator('[data-ai-image-current]').isVisible(), true, '임시저장 뒤 "지금 대표 이미지(AI)"가 사라짐');

    // 2번째: 다시 만들기 → 쓰지 않기(업로드 그대로)
    await btn(page, 'make').click();
    await result(page, 'passed');
    assert.equal(await triesLeft(page), '1');
    await btn(page, 'cancel').click();
    await result(page, 'cancelled');
    assert.equal(await page.locator('[data-ai-image-preview]').isVisible(), false);
    assert.equal(uploads(log).length, 1, '쓰지 않기인데 올림');

    // 3번째: 남은 0번 → 다시 만들기 잠김
    await btn(page, 'make').click();
    await result(page, 'passed');
    assert.equal(await triesLeft(page), '0');
    assert.equal(await btn(page, 'again').isDisabled(), true);
    assert.equal(await btn(page, 'again').textContent(), '다시 만들기(남은 횟수 없음)');
    await panel.scrollIntoViewIfNeeded();
    await shot(page, `5-owner-third-${width}.png`);
    await btn(page, 'cancel').click();
    assert.equal(await btn(page, 'make').isDisabled(), true, '3번을 쓴 뒤에도 만들기가 열림');
    assert.equal(fnCalls(log).length, 3);
    assert.equal(runs[id], 3);

    // 새로 열면(화면은 남은 수를 모름) 서버가 4번째를 거절
    await page.reload();
    await page.locator('[data-ai-image-panel]').waitFor();
    assert.equal(await page.locator('[data-ai-image-current]').isVisible(), true, '다시 연 뒤 "지금 대표 이미지(AI)"가 사라짐');
    await btn(page, 'make').click();
    await result(page, 'failed');
    assert.equal(await page.locator('[data-ai-image-status]').textContent(), LIMIT_TEXT);
    assert.equal(await triesLeft(page), '0');
    assert.equal(await btn(page, 'make').isDisabled(), true);
    assert.equal(runs[id], 3, '4번째가 기록됨');
    assert.equal(uploads(log).length, 1);
    await checkScreen(page, `4번째 거절 ${width}`, width);
    await page.locator('[data-ai-image-panel]').scrollIntoViewIfNeeded();
    await shot(page, `6-owner-limit-${width}.png`);
  });
}

test('360px 원장님: 새 글 만들기 → [쓰지 않기] 업로드 0건 · [가짜:글자] 불합격은 미리보기 없음 · 업로드 0건', async () => {
  const page = await newPage(360);
  const log = await mock(page, ref, { admin: OWNER, tables: { posts: [] }, functions: { 'ai-image': imageFn() } });
  await page.goto(`${base}/admin/write/?from=notice`);
  await page.locator('[data-template="general_notice"]').click();
  await page.locator('[data-write-step="info"]').waitFor();
  await page.getByLabel(/제목(?! 얹지)/).fill('[가짜] 과학 실험 안내');
  await page.locator('[data-ai-image-panel]').waitFor();
  assert.equal(await triesLeft(page), '3', '저장 전 글은 화면이 센다');
  await btn(page, 'make').click();
  await result(page, 'passed');
  assert.equal(fnCalls(log)[0].body.post_id, null);
  assert.equal(await triesLeft(page), '2');
  await btn(page, 'cancel').click();
  await result(page, 'cancelled');
  assert.equal(await page.locator('[data-ai-image-status]').textContent(), '만든 그림을 쓰지 않았습니다.');

  await page.getByLabel(/제목(?! 얹지)/).fill('[가짜:글자] 안내');
  await btn(page, 'make').click();
  await result(page, 'rejected');
  assert.match(await page.locator('[data-ai-image-status]').textContent(), /자동 검사에서 글자가 보여 이 그림은 쓰지 않았습니다\. \[AI 대표 이미지 만들기\]를 다시 누르세요\./);
  assert.equal(await page.locator('[data-ai-image-preview]').isVisible(), false);
  assert.equal(await triesLeft(page), '1');
  assert.equal(uploads(log).length, 0, '취소 · 불합격인데 올림');
  await checkScreen(page, '불합격 360', 360);
  await page.locator('[data-ai-image-panel]').scrollIntoViewIfNeeded();
  await shot(page, '7-owner-rejected-360.png');
});
