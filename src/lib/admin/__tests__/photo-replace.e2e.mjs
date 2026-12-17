/**
 * 사진 칸 [바꾸기](editor/photos.ts · photo-swap.ts) — 가짜 응답 시험. editor.e2e.mjs 가 같은 미리보기 서버 · 브라우저로 이어서 부른다.
 * 실제 DB · 보관함에 쓰지 않는다(mock.mjs). 시험 글자에는 "[가짜]"를 붙인다.
 *
 * ① 원장님 · 공개된 센터 이야기 글(글쓰기 화면): 2번 사진 [바꾸기] → 같은 가리기 화면 → 확인 → 그 칸만 새 파일(가린 그림 — 원본과 sha256 다름)
 *    → 안내 줄 · 알림 · 초점 → [고쳐서 공개] → images[1] 만 바뀜 · 설명 · 순서 · 본문 [이미지 2] · photo_checks 차례 그대로 · 옛 원본 + 작은 판 지우기 요청.
 * ② 가리기 화면에서 확인 칸 없이 [이 사진 올리기] → 막힘 → [닫기] → 아무것도 안 바뀜 · 보관함 요청 0.
 * ③ 공지(가리기 없는 글): 대표인 사진 바꾸기 → 대표도 새 주소 · 옛 파일 지움.
 * ④ 바꾼 뒤 저장 없이 목록으로 → 서버 글 그대로(쓰기 요청 0 · 지우기 0) · 기기 보관본이 새 파일을 기억(나중 정리).
 * ⑤ 글 만들기 화면(수업 살펴보기 틀): 묶음 줄 [이미지 2 3] 의 2번 사진 바꾸기 → 임시저장 → 묶음 줄 · 설명 그대로, images[1] 만 새 파일.
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { MANAGER, OWNER, mock } from './mock.mjs';
import { photo } from './fixtures.mjs';
import { NEED_CONFIRM } from '../editor/mask/record.ts';
import { confirmMask, fakePhotos, waitMask } from './photo-mask.e2e.mjs';

const SUPA = process.env.PUBLIC_SUPABASE_URL ?? 'http://127.0.0.1:54329';
const DIR = 'songdo/posts/2026/';
const pub = (p) => `${SUPA}/storage/v1/object/public/media/${DIR}${p}`;
const IMG = (n) => ({ url: pub(`old${n}.webp`), thumb: pub(`old${n}.w800.webp`), alt: `[가짜] 옛 사진 ${n} 설명`, width: 1600, height: 1200 });
const OLD2 = [`${DIR}old2.webp`, `${DIR}old2.w800.webp`];
const CHECK = (n) => ({ url: IMG(n).url, faces: 1, boxes: 0, auto: 1, none: false });
const BODY = '[가짜] 첫 문단입니다.\n\n[이미지 2]\n\n[가짜] 둘째 문단입니다.';
const NOTE = '저장하면 뺀 파일은 바로 지워지고 되살릴 수 없습니다. 방문자 화면에서도 바로 보이지 않습니다.';

const sha = (b) => createHash('sha256').update(b).digest('hex');
const saves = (log) => log.filter((l) => l.table === 'posts' && (l.method === 'PATCH' || l.method === 'POST'));
const uploads = (log) => log.filter((l) => l.table === 'storage' && l.method === 'POST').map((l) => l.search.replace(/^.*\/object\/media\//, ''));
/** 보관함 지우기 요청 경로(supabase-js 는 DELETE …/object/media 본문 prefixes) */
function gone() {
  const list = [];
  return {
    list,
    storage: (req) => {
      if (req.method() === 'DELETE') list.push(...(JSON.parse(req.postData() || '{}').prefixes ?? []));
      return null;
    },
  };
}

function row(over = {}) {
  return {
    id: 95, type: 'story', center_id: 'songdo', category: '센터 이모저모', title: '[가짜] 사진 바꾸기 글', summary: null, body: BODY,
    images: [IMG(1), IMG(2), IMG(3)], attachments: [], cover_url: IMG(1).url, pinned: false, consent_confirmed: false,
    status: 'published', published_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-05T00:00:00Z', created_at: '2026-12-01T00:00:00Z',
    requested_at: null, reviewed_at: '2026-12-01T00:00:00Z', return_reason: null, template: null,
    template_data: { photo_checks: [CHECK(1), CHECK(2), CHECK(3)] },
    ...over,
  };
}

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

/** n번 사진 [바꾸기] → 파일 고르기 창에 file */
async function pickSwap(page, n, file) {
  const button = page.getByRole('button', { name: `${n}번 사진 바꾸기`, exact: true });
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), button.click()]);
  assert.equal(chooser.isMultiple(), false, '바꾸기는 한 장만');
  await chooser.setFiles(file);
}
/** 바꾸기가 끝날 때까지(진행 표시가 사라짐) */
const swapDone = (page) => page.waitForFunction(() => !document.querySelector('[data-swap-state=""]'), null, { timeout: 60_000 });
const photoUrls = (page) => page.locator('.adm-photo').evaluateAll((lis) => lis.map((li) => li.querySelector('.adm-photo__name')?.textContent));

/** 사진 칸 단추 줄(사진마다): 넘침 없음 · 한 개만 외따로 줄바꿈되지 않음 · [바꾸기] 높이 · 굵기 · 색이 [빼기]와 같음 */
async function actionRow(page, label) {
  const all = await page.locator('.adm-photo[data-status="ready"]').evaluateAll((lis) =>
    lis.map((li) => {
      const row = li.querySelector('.adm-form__actions');
      const btns = [...row.querySelectorAll('button')].filter((b) => b.checkVisibility());
      const tops = btns.map((b) => Math.round(b.getBoundingClientRect().top));
      const lines = [...new Set(tops)].map((t) => tops.filter((x) => x === t).length);
      const cs = (b) => getComputedStyle(b);
      const rm = btns.find((b) => b.hasAttribute('data-remove'));
      const sw = btns.find((b) => b.hasAttribute('data-swap'));
      return {
        over: row.scrollWidth - row.clientWidth,
        doc: document.documentElement.scrollWidth - innerWidth,
        lines,
        wrapped: btns.filter((b) => b.scrollWidth > b.clientWidth + 1 || b.getBoundingClientRect().height > 60).map((b) => b.textContent),
        same: sw ? ['fontWeight', 'fontSize', 'height', 'borderRadius', 'backgroundColor', 'color', 'paddingLeft'].filter((k) => cs(rm)[k] !== cs(sw)[k]) : ['바꾸기 없음'],
        text: btns.map((b) => b.textContent),
      };
    }),
  );
  assert.ok(all.length >= 2, label);
  for (const [k, f] of all.entries()) {
    const at = `${label} ${k + 1}번 사진`;
    assert.ok(f.over <= 0 && f.doc <= 0, `${at}: 단추 줄 넘침 ${JSON.stringify(f)}`);
    assert.ok(!(f.lines.length > 1 && f.lines.at(-1) === 1), `${at}: 단추 하나만 외따로 줄바꿈 ${JSON.stringify(f)}`);
    assert.deepEqual(f.wrapped, [], `${at}: 단추 글자가 꺾임`);
    assert.deepEqual(f.same, [], `${at}: [바꾸기] 모양이 [빼기]와 다름`);
  }
  return all[1];
}

export async function photoReplaceScenarios({ scenario, newPage, ref, base, out }) {
  const fx = await fakePhotos();
  const shot = async (page, name) => {
    if (!out) return;
    await page.waitForTimeout(120);
    await page.screenshot({ path: path.join(out, name) });
  };

  for (const width of [360, 1280]) {
    await scenario(`사진 바꾸기 ${width}px ① 원장님 · 공개된 센터 이야기 글: 2번 사진 [바꾸기] → 같은 가리기 화면 → 그 칸만 가린 새 파일 → [고쳐서 공개] → images[1] 만 바뀌고 설명 · 순서 · 본문 [이미지 2] 그대로 · 옛 원본 + 작은 판 지움`, async () => {
      const page = await newPage(width);
      page.mobile = width < 1024;
      const g = gone();
      const log = await mock(page, ref, { admin: OWNER, storage: g.storage, tables: { posts: [row()] } });
      await page.goto(`${base}/admin/stories/#edit-95`);
      await page.locator('.adm-photo').nth(2).waitFor();
      const row1 = await actionRow(page, `${width} 단추 줄`);
      assert.ok(row1.text.includes('바꾸기'));
      await page.locator('.adm-photo').nth(1).scrollIntoViewIfNeeded();
      await shot(page, `photo-swap-row-${width}.png`);
      const before = log.length;
      await pickSwap(page, 2, fx.empty);
      await waitMask(page);
      // 가리기 화면이 열린 동안 보관함 요청 없음(원본이 나가지 않음)
      assert.equal(log.slice(before).filter((l) => l.table === 'storage').length, 0, '가리기 전에 올라감');
      await confirmMask(page);
      await swapDone(page);
      const up = uploads(log);
      assert.equal(up.length, 2, `새 파일 원본 + 작은 판 ${up}`);
      for (const p of up) assert.notEqual(sha(log.files.get(p).bytes), sha(fx.empty.buffer), '고른 원본 바이트가 그대로 올라감');
      const fresh = up.find((p) => !p.includes('.w800.'));
      // 알림 · 초점 · 안내 줄
      assert.equal((await page.locator('[data-photo-swap-note]').textContent()).trim(), '2번 사진을 바꿨습니다. 저장하면 반영됩니다.');
      assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('aria-label')), '2번 사진 바꾸기', '바꾼 뒤 초점이 그 사진 칸으로');
      assert.equal(await page.locator('[data-media-drop="photos"]').isVisible(), true, '공개 글에서 옛 파일이 빠지면 [빼기]와 같은 안내 줄');
      assert.equal((await page.locator('[data-media-drop="photos"]').textContent()).trim(), NOTE);
      assert.deepEqual(await photoUrls(page), ['[이미지 1]대표', '[이미지 2]', '[이미지 3]'], '번호 · 대표 표시 그대로');
      assert.equal(await page.locator('.adm-photo').nth(1).locator('[data-alt]').inputValue(), IMG(2).alt, '설명 그대로');
      assert.equal(await page.locator('.adm-photo').nth(1).getAttribute('data-photo-check'), 'none', '새 사진의 가림 기록(사람 없는 사진)');
      await actionRow(page, `${width} 바꾼 뒤 단추 줄`);
      await page.locator('[data-media-drop="photos"]').scrollIntoViewIfNeeded();
      await shot(page, `photo-swap-done-${width}.png`);
      assert.equal(g.list.length, 0, '저장 전에 지움');
      await press(page, '고쳐서 공개', '고쳐서 공개했습니다');
      const saved = saves(log).at(-1).body;
      const newUrl = `${SUPA}/storage/v1/object/public/media/${fresh}`;
      assert.deepEqual(saved.images.map((i) => i.url), [IMG(1).url, newUrl, IMG(3).url], 'images[1] 만 바뀜');
      assert.deepEqual(saved.images.map((i) => i.alt), [IMG(1).alt, IMG(2).alt, IMG(3).alt], '설명 그대로');
      assert.equal(saved.images[1].thumb, newUrl.replace(/\.(webp|jpg)$/, '.w800.$1'), '새 작은 판');
      assert.equal(saved.body, BODY, '본문 [이미지 2] 그대로');
      assert.equal(saved.cover_url, IMG(1).url);
      assert.deepEqual(saved.template_data.photo_checks.map((c) => c.url), saved.images.map((i) => i.url), '가림 기록 차례 = 사진 차례');
      assert.equal(saved.template_data.photo_checks[1].none, true);
      assert.deepEqual([...g.list].sort(), [...OLD2].sort(), '옛 원본 + 작은 판만 지움(새 파일은 남김)');
    });
  }

  await scenario('사진 바꾸기 ② 가리기 화면에서 확인 칸 없이 [이 사진 올리기] → 막힘 → [닫기] → 아무것도 안 바뀜 · 보관함 요청 0', async () => {
    const page = await newPage(360);
    page.mobile = true;
    const g = gone();
    const log = await mock(page, ref, { admin: OWNER, storage: g.storage, tables: { posts: [row()] } });
    await page.goto(`${base}/admin/stories/#edit-95`);
    await page.locator('.adm-photo').nth(2).waitFor();
    await pickSwap(page, 2, fx.four);
    await waitMask(page);
    // aria-disabled 단추라 force(누르면 관문이 까닭을 알린다 — 화면의 실제 동작)
    await page.locator('[data-mask-upload]').click({ force: true });
    await page.locator('[data-mask-msg]', { hasText: NEED_CONFIRM }).waitFor();
    assert.equal(await page.locator('[data-mask-dialog]').count(), 1, '확인 칸 없이 올라감');
    assert.equal(await page.locator('[data-mask-close]').textContent(), '닫기');
    await page.locator('[data-mask-close]').click();
    const ask = page.locator('[data-mask-ask]:not([hidden]) [data-mask-ask-yes]');
    if (await ask.isVisible().catch(() => false)) await ask.click();
    await page.locator('[data-mask-dialog]').waitFor({ state: 'detached' });
    await swapDone(page);
    assert.equal(log.filter((l) => l.table === 'storage').length, 0, '보관함 요청이 나감');
    assert.equal(await page.locator('[data-photo-swap-note]').textContent(), '', '바꿨다는 알림');
    assert.equal(await page.locator('[data-media-drop="photos"]').isVisible(), false, '안 바뀌었는데 안내 줄');
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('aria-label')), '2번 사진 바꾸기', '닫은 뒤 초점이 [바꾸기]로');
    await press(page, '고쳐서 공개', '고쳐서 공개했습니다');
    const saved = saves(log).at(-1).body;
    assert.deepEqual(saved.images.map((i) => i.url), row().images.map((i) => i.url));
    assert.deepEqual(saved.template_data.photo_checks, row().template_data.photo_checks);
    assert.equal(g.list.length, 0);
  });

  await scenario('사진 바꾸기 ③ 공지(가리기 없는 글): 대표인 2번 사진 바꾸기 → 대표도 새 주소 · 옛 원본 + 작은 판 지움', async () => {
    const page = await newPage(360);
    const g = gone();
    const log = await mock(page, ref, { admin: OWNER, storage: g.storage, tables: { posts: [row({ type: 'notice', category: null, cover_url: IMG(2).url, template_data: null })] } });
    await page.goto(`${base}/admin/notices/#edit-95`);
    await page.locator('.adm-photo').nth(2).waitFor();
    await pickSwap(page, 2, { name: 'new.jpg', mimeType: 'image/jpeg', buffer: await photo() });
    await swapDone(page);
    assert.equal(await page.locator('[data-mask-dialog]').count(), 0, '공지는 가리기 화면 없음([사진 고르기]와 같은 길)');
    assert.deepEqual(await photoUrls(page), ['[이미지 1]', '[이미지 2]대표', '[이미지 3]'], '대표 표시가 그 자리에 남음');
    const fresh = uploads(log).find((p) => !p.includes('.w800.'));
    await press(page, '고쳐서 공개', '고쳐서 공개했습니다');
    const saved = saves(log).at(-1).body;
    const newUrl = `${SUPA}/storage/v1/object/public/media/${fresh}`;
    assert.equal(saved.cover_url, newUrl, '대표도 새 사진으로');
    assert.deepEqual(saved.images.map((i) => i.url), [IMG(1).url, newUrl, IMG(3).url]);
    assert.equal(saved.body, BODY);
    assert.deepEqual([...g.list].sort(), [...OLD2].sort(), '옛 대표 = 옛 사진 2(원본 + 작은 판)만 지움');
  });

  await scenario('사진 바꾸기 ④ 바꾼 뒤 저장 없이 목록으로: 서버 글 그대로(쓰기 · 지우기 0) · 기기 보관본이 새 파일을 기억', async () => {
    const page = await newPage(360);
    const g = gone();
    const log = await mock(page, ref, { admin: MANAGER, storage: g.storage, tables: { posts: [row({ type: 'notice', category: null, status: 'draft', reviewed_at: null, template_data: null })] } });
    await page.goto(`${base}/admin/notices/#edit-95`);
    await page.locator('.adm-photo').nth(2).waitFor();
    await pickSwap(page, 2, { name: 'new.jpg', mimeType: 'image/jpeg', buffer: await photo() });
    await swapDone(page);
    const fresh = uploads(log).find((p) => !p.includes('.w800.'));
    assert.ok(fresh);
    await page.evaluate(() => (location.hash = ''));
    await page.locator('.adm-photo').first().waitFor({ state: 'detached' });
    await page.waitForTimeout(300);
    assert.equal(saves(log).length, 0, '서버 글에 씀');
    assert.equal(g.list.length, 0, '기기에 남긴 글이 쓰는 파일을 지움');
    const kept = await page.evaluate((p) => Object.keys(localStorage).filter((k) => (localStorage.getItem(k) ?? '').includes(p)), fresh);
    assert.ok(kept.length >= 1, '기기 보관본이 새 파일을 기억하지 않음(나중 정리 대상)');
    const draft = JSON.parse(await page.evaluate((k) => localStorage.getItem(k), kept[0]));
    assert.ok(draft.fresh.some((u) => u.endsWith(fresh)), '보관본 fresh 목록에 새 파일');
  });

  await scenario('사진 바꾸기 ⑤ 글 만들기 화면(수업 살펴보기 틀): 묶음 줄 [이미지 2 3] 의 2번 사진 바꾸기 → 임시저장 → 묶음 줄 · 설명 그대로, images[1] 만 새 파일', async () => {
    const page = await newPage(360);
    page.mobile = true;
    const g = gone();
    const look = row({
      id: 96, category: '수업 살펴보기', template: 'class_look', status: 'draft', published_at: null, reviewed_at: null,
      body: '[가짜] 수업 첫 단계입니다.\n\n[이미지 2 3]\n\n[가짜] 마무리입니다.\n\n[이미지 1]',
      template_data: { lesson: '[가짜] 지렛대 원리를 익힌 수업', photo_checks: [CHECK(1), CHECK(2), CHECK(3)] },
    });
    const log = await mock(page, ref, { admin: MANAGER, storage: g.storage, tables: { posts: [look] } });
    await page.goto(`${base}/admin/write/?id=96`);
    await page.locator('[data-write-step="info"]').waitFor();
    await page.locator('.adm-photo').nth(2).waitFor();
    await actionRow(page, '글 만들기 360 단추 줄');
    await pickSwap(page, 2, fx.empty);
    await waitMask(page);
    await confirmMask(page);
    await swapDone(page);
    assert.equal(await page.locator('[data-media-drop="photos"]').isVisible(), false, '공개된 적 없는 글은 안내 줄 없음');
    await shot(page, 'photo-swap-write-360.png');
    const fresh = uploads(log).find((p) => !p.includes('.w800.'));
    await page.getByRole('button', { name: '임시저장' }).click();
    await page.getByText('임시저장했습니다.', { exact: false }).first().waitFor();
    const saved = saves(log).at(-1).body;
    const newUrl = `${SUPA}/storage/v1/object/public/media/${fresh}`;
    assert.deepEqual(saved.images.map((i) => i.url), [IMG(1).url, newUrl, IMG(3).url]);
    assert.deepEqual(saved.images.map((i) => i.alt), [IMG(1).alt, IMG(2).alt, IMG(3).alt]);
    assert.match(saved.body, /^\[이미지 2 3\]$/m, '묶음 줄 번호 그대로');
    assert.match(saved.body, /^\[이미지 1\]$/m);
    assert.deepEqual(saved.template_data.photo_checks.map((c) => c.url), saved.images.map((i) => i.url));
    assert.deepEqual([...g.list].sort(), [...OLD2].sort());
  });
}
