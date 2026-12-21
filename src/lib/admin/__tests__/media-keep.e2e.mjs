/**
 * 글에서 뺀 사진 · 첨부 · 대표 이미지는 공개된 적이 있는 글이라도 저장 직후 보관함에서 바로 지운다 — 가짜 응답 시험.
 * 까닭: 사진은 학생이 찍힌 수업 사진 · 공책 · 명단 그림이다. 학부모가 "내려 달라"고 해서 글에서 빼면 파일도 바로 없어져야 한다.
 * (남기는 규칙을 다시 넣으면 지우기 요청 목록이 비어 이 시험이 실패한다.)
 * editor.e2e.mjs 가 같은 미리보기 서버 · 브라우저로 이어서 부른다. 실제 DB · 보관함에 쓰지 않는다(도구는 mock.mjs).
 *
 * - 원장님 · 공개 글(글쓰기 화면 posts.ts): 옛 사진 1장 · 첨부 · 대표 이미지를 빼고 [고쳐서 공개] → 옛 사진 원본 · 작은 판 · 첨부 지우기 요청.
 *   [빼기]를 누르면 사진 · 첨부 칸 아래 "저장하면 … 바로 지워지고" 한 줄이 보인다(360 사진).
 * - 운영실 · 내린 글(published_at 있음): 대표 이미지(사진 칸에 없는 파일) · 사진을 빼면 한 줄 → 임시저장하면 지움.
 * - 운영실 · 한 번도 공개 안 된 임시저장 글: 한 줄은 없고, 저장하면 지운다.
 * - 글 만들기 화면(write.ts): 내린 틀 글은 한 줄 + 지움, 공개 안 된 틀 글은 한 줄 없이 지움.
 * 시험 글자에는 "[가짜]"를 붙인다.
 */
import assert from 'node:assert/strict';
import path from 'node:path';
import { MANAGER, OWNER, mock } from './mock.mjs';
import { photo } from './fixtures.mjs';
import { confirmMask, waitMask } from './photo-mask.e2e.mjs';

const SUPA = process.env.PUBLIC_SUPABASE_URL ?? 'http://127.0.0.1:54329';
const pub = (p) => `${SUPA}/storage/v1/object/public/media/songdo/posts/2026/${p}`;
const IMG = (n) => ({ url: pub(`old${n}.webp`), thumb: pub(`old${n}.w800.webp`), alt: `[가짜] 옛 사진 ${n}`, width: 1600, height: 1200 });
const PDF = { url: pub('old.pdf'), name: '[가짜] 안내.pdf' };
const OLD2 = ['songdo/posts/2026/old2.w800.webp', 'songdo/posts/2026/old2.webp'];

function row(over = {}) {
  return {
    id: 91, type: 'notice', center_id: 'songdo', category: null, title: '[가짜] 사진 있는 공지', summary: null, body: '[가짜] 본문입니다.',
    images: [IMG(1), IMG(2)], attachments: [PDF], cover_url: IMG(1).url, pinned: false, consent_confirmed: false,
    status: 'published', published_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-05T00:00:00Z', created_at: '2026-12-01T00:00:00Z',
    requested_at: null, reviewed_at: '2026-12-01T00:00:00Z', return_reason: null, template: null,
    // 공지도 사진마다 가림 기록이 있어야 저장된다(원장님 요구 2026-12-22 — template-gate.ts photoGate)
    template_data: { photo_checks: [1, 2].map((n) => ({ url: IMG(n).url, faces: 0, boxes: 0, auto: 0, none: true })) },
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
const note = (page, kind) => page.locator(`[data-media-drop="${kind}"]`);
const shown = async (page) => {
  const out = [];
  for (const kind of ['photos', 'cover', 'files']) if (await note(page, kind).isVisible().catch(() => false)) out.push(kind);
  return out;
};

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

export async function mediaKeepScenarios({ scenario, newPage, ref, base, out }) {
  for (const width of [360, 1440]) {
    await scenario(`보관함 바로 지움 ${width}px 원장님 · 공개 글에서 뺀 사진은 저장 직후 보관함 지우기 요청이 나간다(원본 + 작은 판 · 첨부) — 내려 달라는 요청은 바로 효과가 있어야 함`, async () => {
      const page = await newPage(width);
      const g = gone();
      const log = await mock(page, ref, { admin: OWNER, storage: g.storage, tables: { posts: [row()] } });
      await page.goto(`${base}/admin/notices/#edit-91`);
      await page.locator('.adm-photo').nth(1).waitFor();
      assert.deepEqual(await shown(page), [], '[빼기] 전에는 한 줄 없음');
      // 새로 올렸다 바로 빼는 사진(서버 글에 붙은 적 없음)
      await page.locator('[data-photo-input]').setInputFiles({ name: 'new.jpg', mimeType: 'image/jpeg', buffer: await photo() });
      // 공지 사진도 장마다 가리기 화면을 거친다(원장님 요구 2026-12-22)
      for (let i = 0; i < 1; i++) {
        await waitMask(page);
        await confirmMask(page);
      }
      await page.locator('.adm-photo').nth(2).locator('[data-remove]:not([disabled])').waitFor();
      const uploaded = log.filter((l) => l.table === 'storage' && l.method === 'POST').map((l) => l.search.replace(/^.*\/object\/media\//, '')).sort();
      assert.equal(uploaded.length, 2, '새 사진 원본 · 작은 판');
      await page.locator('.adm-photo').nth(2).locator('[data-remove]').click();
      assert.deepEqual(await shown(page), [], '서버에 저장된 적 없는 새 사진을 빼면 한 줄 없음');
      // 옛 사진 2 · 대표 이미지(사진 1 — 사진 칸에 남음) · 첨부 빼기
      await page.locator('.adm-photo').nth(1).locator('[data-remove]').click();
      await page.getByRole('button', { name: '대표 이미지 빼기' }).click();
      await page.locator('.adm-media__item').filter({ hasText: '첨부 1 이름' }).getByRole('button', { name: '빼기' }).click();
      assert.deepEqual(await shown(page), ['photos', 'files'], '사진 · 첨부 칸 아래 한 줄(대표 이미지는 남은 사진이라 지우지 않음)');
      assert.equal((await note(page, 'photos').innerText()).trim(), '저장하면 뺀 파일은 바로 지워지고 되살릴 수 없습니다. 방문자 화면에서도 바로 보이지 않습니다.');
      if (width === 360 && out) {
        await note(page, 'photos').scrollIntoViewIfNeeded();
        await page.screenshot({ path: path.join(out, 'media-drop-note-360.png') });
      }
      assert.equal(removed(log).length, 0, '저장 전에 지움');
      await press(page, '고쳐서 공개', '고쳐서 공개했습니다');
      const saved = saves(log).at(-1).body;
      assert.equal(saved.status, 'published');
      assert.deepEqual(saved.images.map((i) => i.url), [IMG(1).url], '글에서는 빠짐');
      assert.deepEqual([saved.cover_url, saved.attachments.length], [null, 0]);
      assert.deepEqual([...g.list].sort(), [...uploaded, ...OLD2, 'songdo/posts/2026/old.pdf'].sort(), '공개 글에서 뺀 옛 사진(원본 + 작은 판) · 첨부와 넣지 않은 새 파일을 모두 지움');
      assert.ok(!g.list.includes('songdo/posts/2026/old1.webp'), '남은 사진은 지우지 않음');
    });
  }

  await scenario('보관함 바로 지움 운영실 · 내린 글(공개된 적 있음): 사진 · 대표 이미지를 빼면 한 줄 → 임시저장하면 지운다', async () => {
    const page = await newPage(360);
    const g = gone();
    const log = await mock(page, ref, { admin: MANAGER, storage: g.storage, tables: { posts: [row({ status: 'draft', reviewed_at: null, attachments: [], cover_url: pub('cover.webp') })] } });
    await page.goto(`${base}/admin/notices/#edit-91`);
    await page.locator('.adm-photo').nth(1).waitFor();
    await page.getByRole('button', { name: '대표 이미지 빼기' }).click();
    assert.deepEqual(await shown(page), ['cover'], '대표 이미지 칸 아래 한 줄');
    await page.locator('.adm-photo').nth(1).locator('[data-remove]').click();
    assert.deepEqual(await shown(page), ['photos', 'cover']);
    await press(page, '임시저장', '임시저장했습니다');
    assert.deepEqual(saves(log).at(-1).body.images.map((i) => i.url), [IMG(1).url]);
    assert.deepEqual([...g.list].sort(), ['songdo/posts/2026/cover.webp', ...OLD2].sort(), '내린 글에서 뺀 파일도 바로 지움');
  });

  await scenario('보관함 바로 지움 운영실 · 한 번도 공개 안 된 임시저장 글: 한 줄 없이, 사진 · 첨부를 빼고 임시저장하면 원본 · 작은 판 · 첨부를 지운다', async () => {
    const page = await newPage(360);
    const g = gone();
    const log = await mock(page, ref, { admin: MANAGER, storage: g.storage, tables: { posts: [row({ status: 'draft', published_at: null, reviewed_at: null })] } });
    await page.goto(`${base}/admin/notices/#edit-91`);
    await page.locator('.adm-photo').nth(1).waitFor();
    await page.locator('.adm-photo').nth(1).locator('[data-remove]').click();
    await page.locator('.adm-media__item').filter({ hasText: '첨부 1 이름' }).getByRole('button', { name: '빼기' }).click();
    assert.deepEqual(await shown(page), [], '방문자에게 나간 적 없는 글은 한 줄 없음');
    await press(page, '임시저장', '임시저장했습니다');
    assert.deepEqual(saves(log).at(-1).body.images.map((i) => i.url), [IMG(1).url]);
    assert.deepEqual([...g.list].sort(), ['songdo/posts/2026/old.pdf', ...OLD2].sort());
  });

  // 글 만들기 화면(write.ts): 틀 글(공개 글은 글쓰기 화면이 맡으므로 내린 틀 글)
  const tpl = (over) => row({ id: 92, template: 'general_notice', attachments: [], cover_url: null, ...over });
  for (const [who, over, hint] of [
    ['운영실 · 내린 틀 글(공개된 적 있음)', { status: 'draft', reviewed_at: null }, ['photos']],
    ['운영실 · 한 번도 공개 안 된 틀 글', { status: 'draft', published_at: null, reviewed_at: null }, []],
  ]) {
    await scenario(`보관함 바로 지움 글 만들기 화면 ${who}: 사진 1장 빼면 한 줄 ${hint.length ? '보임' : '없음'} → 저장하면 원본 · 작은 판 지움`, async () => {
      const page = await newPage(360);
      const g = gone();
      const log = await mock(page, ref, { admin: MANAGER, storage: g.storage, tables: { posts: [tpl(over)] } });
      await page.goto(`${base}/admin/write/?id=92`);
      await page.locator('[data-write-step="info"]').waitFor();
      assert.deepEqual(await shown(page), []);
      await page.locator('.adm-photo').nth(1).locator('[data-remove]').click();
      assert.deepEqual(await shown(page), hint);
      await page.getByRole('button', { name: '임시저장' }).click();
      await page.getByText('임시저장했습니다.', { exact: false }).first().waitFor();
      assert.deepEqual(saves(log).at(-1).body.images.map((i) => i.url), [IMG(1).url], '글에서는 빠짐');
      assert.deepEqual([...g.list].sort(), OLD2);
    });
  }

  // 관리자 미리보기(editor/preview.ts — iframe ?preview=1)는 못 불러온 사진을 감추지 않는다(방문자 화면만 감춤 — components/posts/img-hide.ts).
  // 원장님이 사진이 빠진 줄 모르고 공개하지 않게: 사진 주소가 404 여도 figure · 설명이 그대로 남아야 한다.
  await scenario('보관함 바로 지움 관리자 미리보기: 사진 주소가 404 여도 본문 아래 사진 칸 · 설명을 감추지 않는다(방문자 화면만 감춤)', async () => {
    const page = await newPage(360);
    await mock(page, ref, { admin: OWNER, tables: { posts: [row({ status: 'draft', published_at: null, reviewed_at: null })] } });
    await page.route(`${SUPA}/storage/v1/object/public/**`, (route) => route.fulfill({ status: 404, body: '' }));
    await page.goto(`${base}/admin/notices/#edit-91`);
    await page.locator('.adm-photo').nth(1).waitFor();
    await page.getByRole('button', { name: '미리보기' }).click();
    const frame = page.frameLocator('[data-preview-dialog] [data-preview-frame]');
    const article = frame.locator('[data-post-article]:not([aria-busy="true"])');
    await article.waitFor({ timeout: 15_000 });
    const m = await article.evaluate(async (root) => {
      const imgs = [...root.querySelectorAll('[data-f="gallery"] img')];
      for (const img of imgs) img.loading = 'eager';
      await Promise.all(imgs.map((i) => (i.complete ? null : new Promise((r) => {
        i.addEventListener('load', r, { once: true });
        i.addEventListener('error', r, { once: true });
      }))));
      await new Promise((r) => setTimeout(r, 200));
      return {
        failed: imgs.filter((i) => i.complete && i.naturalWidth === 0).length,
        figures: root.querySelectorAll('[data-f="gallery"] figure').length,
        captions: [...root.querySelectorAll('[data-f="gallery"] figcaption')].map((c) => c.textContent),
      };
    });
    assert.equal(m.figures, 2, '관리자 미리보기에서 못 불러온 사진 칸을 감춤');
    assert.deepEqual(m.captions, [IMG(1).alt, IMG(2).alt], '설명 줄도 그대로');
    assert.equal(m.failed, 2, '사진 2장 모두 404(시험 전제)');
    if (out) await page.screenshot({ path: path.join(out, 'media-preview-broken-360.png') });
  });
}
