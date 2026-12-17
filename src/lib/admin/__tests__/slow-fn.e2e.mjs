/**
 * 늦은 서버 함수 응답 시험(2026-12-17) — 자료로 만들기(ai-extract) · AI 대표 이미지(ai-image).
 * 연결(src/lib/supabase.ts)이 모든 요청에 10초를 걸어 실제 AI 호출(60~100초)이 화면에서 10.0초에 끊기던 것(net::ERR_ABORTED)을
 * 다시 못 지나가게, 가짜 응답을 SLOW_MS(12초) 늦게 주고 화면이 결과를 받는지 본다. 학급개설안내 · 수업 살펴보기는
 * ai-write.e2e.mjs · look-write.e2e.mjs 의 "늦은 응답" 걸음. 서버 함수는 가짜 모드 handler 를 그대로 부른다(실제 AI · DB 없음).
 *
 * editor.e2e.mjs 가 같은 미리보기 서버 · 브라우저로 이어서 부른다(CI "글쓰기 시험"). 이 걸음만: EDITOR_ONLY=늦은
 */
import assert from 'node:assert/strict';
import { MANAGER, OWNER, SLOW_MS, mock, slow } from './mock.mjs';
import { handle as extractHandle } from '../../../../supabase/functions/ai-extract/handler.ts';
import { handle as imageHandle } from '../../../../supabase/functions/ai-image/handler.ts';

const NOW = new Date('2026-12-17T03:00:00Z');
const WAIT = { timeout: SLOW_MS + 20_000 };
const base = (now) => ({
  userId: async () => 'u',
  centerName: async (c) => ({ songdo: '송도센터', cheongna: '청라센터' })[c] ?? null,
  finish: async () => ({ error: null }),
  fetch: async () => {
    throw new Error('가짜 모드에서 실제 fetch 를 부름');
  },
  now: () => now.getTime(),
  sleep: async () => {},
  log: () => {},
});

/** 자료 읽기 가짜 모드(make-from.e2e.mjs extractFn 과 같은 deps, 지금 운영 판 — build 없음) */
function extractFn() {
  const deps = {
    ...base(NOW),
    env: { AI_EXTRACT_MODE: 'fake', AI_EXTRACT_FILES: 'on' },
    admin: async () => ({ role: 'manager', center_id: 'songdo' }),
    centerNames: async () => ['송도센터', '청라센터', '시흥배곧센터', '김포한강센터', '산본센터'],
    post: async () => null,
    schoolNames: async () => [],
    begin: async () => ({ data: { run_id: 501, tries_left: null }, error: null }),
  };
  return async (body) => {
    const out = (await extractHandle('POST', 'Bearer t', async () => body, deps)).body;
    if (out && typeof out === 'object') delete out.build;
    return out;
  };
}

/** AI 대표 이미지 가짜 모드(ai-image.e2e.mjs imageFn 과 같은 deps, 부른 사람은 원장님) */
function imageFn() {
  const deps = {
    ...base(NOW),
    env: { AI_IMAGE_MODE: 'fake' },
    admin: async () => ({ role: 'owner', center_id: null }),
    post: async (id) => ({ center_id: 'songdo', id }),
    postImageRuns: async () => 0,
    begin: async () => ({ data: { run_id: 701, tries_left: null }, error: null }),
  };
  return async (body) => (await imageHandle('POST', 'Bearer t', async () => body, deps)).body;
}

const aborted = (log) => log.filter((l) => l.method === 'FN-ABORTED');

export async function slowFnScenarios({ scenario, newPage, ref, base: site }) {
  await scenario(`자료로 만들기 360px 늦은 응답(${SLOW_MS / 1000}초): 자료 읽기를 10초에 끊지 않고 ② 로 간다`, async () => {
    const page = await newPage(360);
    const read = extractFn();
    // 판 확인(빈 요청)은 바로, 자료 읽기만 늦게
    const late = slow(read);
    const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [] }, functions: { 'ai-extract': (b) => (b && 'source' in b ? late(b) : read(b)) } });
    await page.goto(`${site}/admin/make-from/`);
    await page.locator('[data-mf-level="old"]').waitFor();
    await page.getByLabel('메모 붙여넣기').fill('[가짜] 3월 2일 개강 중1 심화수학 화목 5시~7시');
    await page.locator('[data-mf-read]').click();
    // 짧은 메모면 부르기 전에 "빠진 것만 알려 주세요" 를 한 번 묻는다 — 건너뛰면 그때 부른다
    await page.locator('[data-mf-before], [data-mf-wait]').first().waitFor();
    if (await page.locator('[data-mf-before]').count()) await page.locator('[data-mf-before-skip]').click();
    await page.locator('[data-mf-stage="kind"], [data-mf-error]:not([hidden])').first().waitFor(WAIT);
    assert.equal(await page.locator('[data-mf-error]:not([hidden])').count(), 0, (await page.locator('[data-mf-error]').allInnerTexts()).join(' '));
    assert.equal(await page.locator('[data-mf-stage="kind"]').count(), 1);
    assert.equal(aborted(log).length, 0, '화면이 자료 읽기 요청을 먼저 끊음');
  });

  await scenario(`AI 대표 이미지 360px 원장님 늦은 응답(${SLOW_MS / 1000}초): 10초에 끊지 않고 미리보기를 받는다`, async () => {
    const page = await newPage(360);
    const row = {
      id: 93, title: '[가짜] 겨울 수학 안내', type: 'notice', center_id: 'songdo', category: null, summary: null, body: '가짜 시험 본문입니다.', images: [], attachments: [],
      cover_url: null, pinned: false, consent_confirmed: false, status: 'draft', published_at: null, requested_at: null, reviewed_at: null, return_reason: null,
      template: 'general_notice', template_data: null, created_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-05T00:00:00Z',
    };
    const log = await mock(page, ref, { admin: OWNER, tables: { posts: [row] }, functions: { 'ai-image': slow(imageFn()) } });
    await page.goto(`${site}/admin/write/?id=93`);
    await page.locator('[data-ai-image-panel]').waitFor();
    await page.locator('[data-ai-image="make"]').click();
    await page.locator('[data-ai-image-panel][data-ai-image-result]').waitFor(WAIT);
    assert.equal(await page.locator('[data-ai-image-panel]').getAttribute('data-ai-image-result'), 'passed', await page.locator('[data-ai-image-panel]').innerText());
    assert.equal(aborted(log).length, 0, '화면이 AI 대표 이미지 요청을 먼저 끊음');
  });
}
