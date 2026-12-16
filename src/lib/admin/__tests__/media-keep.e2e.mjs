/**
 * 공개된 적이 있는 글에서 사진 · 첨부 · 대표 이미지를 빼고 저장해도 보관함에서 바로 지우지 않는다(post-form keepsOldMedia) — 가짜 응답 시험.
 * editor.e2e.mjs 가 같은 미리보기 서버 · 브라우저로 이어서 부른다. 실제 DB · 보관함에 쓰지 않는다(도구는 mock.mjs).
 *
 * - 원장님 · 공개 글(글쓰기 화면 posts.ts): 옛 사진 1장 · 첨부 · 대표 이미지를 빼고 [고쳐서 공개] → 글에서는 빠짐 · 보관함 지우기 0건.
 *   같은 때 새로 올렸다 뺀 사진(글에 붙은 적 없음)은 지금처럼 지운다.
 * - 운영실 · 내린 글(임시저장이지만 published_at 있음): 빼고 임시저장 → 지우기 0건.
 * - 운영실 · 한 번도 공개 안 된 임시저장 글: 빼고 임시저장 → 지금처럼 원본 · 작은 판을 지운다.
 * - 글 만들기 화면(write.ts — 공개 글은 글쓰기 화면이 맡으므로 내린 틀 글): 운영실 · 내린 틀 글은 지우기 0건, 공개 안 된 틀 글은 지움.
 * 시험 글자에는 "[가짜]"를 붙인다.
 */
import assert from 'node:assert/strict';
import { MANAGER, OWNER, mock } from './mock.mjs';
import { photo } from './fixtures.mjs';

const SUPA = process.env.PUBLIC_SUPABASE_URL ?? 'http://127.0.0.1:54329';
const pub = (p) => `${SUPA}/storage/v1/object/public/media/songdo/posts/2026/${p}`;
const IMG = (n) => ({ url: pub(`old${n}.webp`), thumb: pub(`old${n}.w800.webp`), alt: `[가짜] 옛 사진 ${n}`, width: 1600, height: 1200 });
const PDF = { url: pub('old.pdf'), name: '[가짜] 안내.pdf' };

function row(over = {}) {
  return {
    id: 91, type: 'notice', center_id: 'songdo', category: null, title: '[가짜] 사진 있는 공지', summary: null, body: '[가짜] 본문입니다.',
    images: [IMG(1), IMG(2)], attachments: [PDF], cover_url: IMG(1).url, pinned: false, consent_confirmed: false,
    status: 'published', published_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-05T00:00:00Z', created_at: '2026-12-01T00:00:00Z',
    requested_at: null, reviewed_at: '2026-12-01T00:00:00Z', return_reason: null, template: null, template_data: null,
    ...over,
  };
}

const removed = (log) => log.filter((l) => l.table === 'storage' && l.method === 'DELETE');
/** 보관함 지우기 요청의 경로를 모은다(supabase-js 는 DELETE …/object/media 본문 prefixes 로 보낸다) */
function gone() {
  const list = [];
  const storage = (req) => {
    if (req.method() === 'DELETE') list.push(...(JSON.parse(req.postData() || '{}').prefixes ?? []));
    return null;
  };
  return { list, storage };
}
const saves = (log) => log.filter((l) => l.table === 'posts' && (l.method === 'PATCH' || l.method === 'POST'));

/** 글쓰기 화면 버튼 줄의 단추(대괄호 확인 "한 번 더 누르면"까지) */
async function press(page, label, doneText) {
  const button = page.locator('[data-post-actions] button', { hasText: label }).last();
  for (let i = 0; i < 2; i++) {
    await button.click();
    const done = page.getByText(doneText, { exact: false }).first();
    const err = page.locator('[data-post-error]:not([hidden])');
    await Promise.race([done.waitFor(), err.waitFor()]);
    if (await done.isVisible().catch(() => false)) return;
    if (!/한 번 더 누르면/.test(await err.innerText())) throw new Error(`저장 막힘: ${await err.innerText()}`);
  }
  await page.getByText(doneText, { exact: false }).first().waitFor();
}


export async function mediaKeepScenarios({ scenario, newPage, ref, base }) {
  for (const width of [360, 1440]) {
    await scenario(`보관함 남김 ${width}px 원장님 · 공개 글: 옛 사진 · 첨부 · 대표 이미지를 빼고 [고쳐서 공개] → 글에서는 빠지고 보관함 지우기 0건(새로 올렸다 뺀 사진만 지움)`, async () => {
      const page = await newPage(width);
      const g = gone();
      const log = await mock(page, ref, { admin: OWNER, storage: g.storage, tables: { posts: [row()] } });
      await page.goto(`${base}/admin/notices/#edit-91`);
      await page.locator('.adm-photo').nth(1).waitFor();
      // 새로 올렸다 바로 빼는 사진(서버 글에 붙은 적 없음)
      await page.locator('[data-photo-input]').setInputFiles({ name: 'new.jpg', mimeType: 'image/jpeg', buffer: await photo() });
      await page.locator('.adm-photo').nth(2).locator('[data-remove]:not([disabled])').waitFor();
      const uploaded = log.filter((l) => l.table === 'storage' && l.method === 'POST').map((l) => l.search.replace(/^.*\/object\/media\//, '')).sort();
      assert.equal(uploaded.length, 2, '새 사진 원본 · 작은 판');
      await page.locator('.adm-photo').nth(2).locator('[data-remove]').click();
      // 옛 사진 2 · 대표 이미지 · 첨부 빼기
      await page.locator('.adm-photo').nth(1).locator('[data-remove]').click();
      await page.getByRole('button', { name: '대표 이미지 빼기' }).click();
      await page.locator('.adm-media__item').filter({ hasText: '첨부 1 이름' }).getByRole('button', { name: '빼기' }).click();
      assert.equal(removed(log).length, 0, '저장 전에 지움');
      await press(page, '고쳐서 공개', '고쳐서 공개했습니다');
      const saved = saves(log).at(-1).body;
      assert.equal(saved.status, 'published');
      assert.deepEqual(saved.images.map((i) => i.url), [IMG(1).url], '글에서는 빠짐');
      assert.deepEqual([saved.cover_url, saved.attachments.length], [null, 0]);
      assert.deepEqual([...g.list].sort(), uploaded, '공개 글의 옛 파일을 지움(새로 올렸다 뺀 파일만 지워야 함)');
    });
  }

  await scenario('보관함 남김 운영실 · 내린 글(임시저장 · 공개된 적 있음): 사진 · 첨부를 빼고 임시저장 → 보관함 지우기 0건', async () => {
    const page = await newPage(360);
    const g = gone();
    const log = await mock(page, ref, { admin: MANAGER, storage: g.storage, tables: { posts: [row({ status: 'draft', reviewed_at: null })] } });
    await page.goto(`${base}/admin/notices/#edit-91`);
    await page.locator('.adm-photo').nth(1).waitFor();
    await page.locator('.adm-photo').nth(1).locator('[data-remove]').click();
    await page.locator('.adm-media__item').filter({ hasText: '첨부 1 이름' }).getByRole('button', { name: '빼기' }).click();
    await press(page, '임시저장', '임시저장했습니다');
    assert.deepEqual(saves(log).at(-1).body.images.map((i) => i.url), [IMG(1).url]);
    assert.equal(saves(log).at(-1).body.attachments.length, 0);
    assert.deepEqual([...g.list].sort(), [], '공개된 적이 있는 글의 옛 파일을 지움');
  });

  await scenario('보관함 정리 운영실 · 한 번도 공개 안 된 임시저장 글: 사진 · 첨부를 빼고 임시저장 → 지금처럼 원본 · 작은 판 · 첨부를 지운다', async () => {
    const page = await newPage(360);
    const g = gone();
    const log = await mock(page, ref, { admin: MANAGER, storage: g.storage, tables: { posts: [row({ status: 'draft', published_at: null, reviewed_at: null })] } });
    await page.goto(`${base}/admin/notices/#edit-91`);
    await page.locator('.adm-photo').nth(1).waitFor();
    await page.locator('.adm-photo').nth(1).locator('[data-remove]').click();
    await page.locator('.adm-media__item').filter({ hasText: '첨부 1 이름' }).getByRole('button', { name: '빼기' }).click();
    await press(page, '임시저장', '임시저장했습니다');
    assert.deepEqual(saves(log).at(-1).body.images.map((i) => i.url), [IMG(1).url]);
    assert.deepEqual([...g.list].sort(), ['songdo/posts/2026/old.pdf', 'songdo/posts/2026/old2.w800.webp', 'songdo/posts/2026/old2.webp']);
  });

  // 글 만들기 화면(write.ts): 틀 글
  const tpl = (over) => row({ id: 92, template: 'general_notice', attachments: [], cover_url: null, ...over });
  for (const [who, admin, over, expect] of [
    ['운영실 · 내린 틀 글(임시저장 · 공개된 적 있음)', MANAGER, { status: 'draft', reviewed_at: null }, []],
    ['운영실 · 한 번도 공개 안 된 틀 글', MANAGER, { status: 'draft', published_at: null, reviewed_at: null }, ['songdo/posts/2026/old2.w800.webp', 'songdo/posts/2026/old2.webp']],
  ]) {
    await scenario(`보관함 ${expect.length ? '정리' : '남김'} 글 만들기 화면 ${who}: 사진 1장 빼고 저장 → 지우기 ${expect.length}건`, async () => {
      const page = await newPage(360);
      const g = gone();
      const log = await mock(page, ref, { admin, storage: g.storage, tables: { posts: [tpl(over)] } });
      await page.goto(`${base}/admin/write/?id=92`);
      await page.locator('[data-write-step="info"]').waitFor();
      await page.locator('.adm-photo').nth(1).locator('[data-remove]').click();
      await page.getByRole('button', { name: '임시저장' }).click();
      await page.getByText('임시저장했습니다.', { exact: false }).first().waitFor();
      assert.deepEqual(saves(log).at(-1).body.images.map((i) => i.url), [IMG(1).url], '글에서는 빠짐');
      assert.deepEqual([...g.list].sort(), expect);
    });
  }
}
